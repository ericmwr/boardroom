/**
 * S3.1 simulation support (Assignment 005B.3B, EC-2 only).
 *
 * A simulated "machine": folders keyed by path digest, a process table, a
 * simulated creation helper that implements the H1 to H5 handshake, an
 * in-memory journal store with injected append, flush and crash faults,
 * and builders for the orchestrator's ports. Nothing here touches the
 * file system, starts a process or reads a real clock. Nothing here
 * proves Windows or NTFS behaviour (ADR-002).
 */
import { type C0Observation, type C4Observation, type Checkpoint, type JournalStore, type ResumePreflight, type SessionObservation, type WorkRootPorts, SimulatedCrash, type MarkerWrite, type AttemptsCreate } from '../../../src/workroot/creation.ts';
import { type ContractJEvidence } from '../../../src/workroot/journal.ts';
import { type AncestorIdentity, type CreatedVerify, type FileIdentity, type JournalRecord, type RecordBody, type RecordKind, pathDigestOf, serializeRecord, sha256Hex, common } from '../../../src/workroot/journal-schema.ts';
import { type HelperLauncher, type HelperSession, type OutputCompletion, parseAuthorizationFrame, type ReadLine, type SendGo, type WaitExit } from '../../../src/workroot/helper-protocol.ts';
import { createdLine, readyLine, refusedLine, unverifiableLine } from './protocol-lines.ts';
import type { AttemptsObservation, DiskObservation, MarkerObservation, OracleAnswer, ProcessOracle } from '../../../src/workroot/replay.ts';
import { FakeLockRegistry, type LockProvider } from '../../../src/workroot/writer-lock.ts';

export const USER = sha256Hex('synthetic-user-sid-for-tests');
export const OTHER_USER = sha256Hex('synthetic-other-account-sid');
export const PATH_A = pathDigestOf('C:\\BoardroomRuntime-A');
export const PATH_B = pathDigestOf('C:\\BoardroomRuntime-B');
export const HELPER_PREFIX = '0123456789abcdef';
export const T0 = Date.parse('2026-12-19T12:00:00.000Z');

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

export interface SimFolder {
  identity: FileIdentity;
  ancestors: AncestorIdentity[];
  contractA: 'pass' | 'fail' | 'unknown';
  marker: MarkerObservation;
  attempts: AttemptsObservation;
  otherEntries: number;
}

// ---------------------------------------------------------------- world

export class SimWorld {
  readonly folders = new Map<string, SimFolder>();
  readonly processes = new Map<number, string>();
  ancestors: AncestorIdentity[] = [
    { volumeSerial: 'a1b2c3d4', fileId: '5' },
    { volumeSerial: 'a1b2c3d4', fileId: 'a0' },
  ];
  private nextPid = 4100;
  private nextFile = 0x1000;
  private ticks = 133000000000000000n;
  /** Oracle override: answer for every query, or a throw. */
  oracleAnswer: OracleAnswer | 'throw' | null = null;
  readonly oracleQueries: number[] = [];
  /** Disk observation override (for uncertain inspection). */
  diskOverride: DiskObservation | null = null;
  /** Order of session and resume preflight observations (A-022-03 tests). */
  readonly preflightLog: string[] = [];

  newIdentity(): FileIdentity {
    this.ticks += 10n;
    return { volumeSerial: 'a1b2c3d4', fileId: (this.nextFile++).toString(16), creationTime: this.ticks.toString() };
  }
  newProcess(): { pid: number; creationTime: string } {
    const pid = this.nextPid++;
    this.ticks += 7n;
    const creationTime = this.ticks.toString();
    this.processes.set(pid, creationTime);
    return { pid, creationTime };
  }
  endProcess(pid: number): void {
    this.processes.delete(pid);
  }
  /** Another process now holds a helper's ID (ID reuse) with another creation time. */
  reusePid(pid: number): void {
    this.ticks += 3n;
    this.processes.set(pid, this.ticks.toString());
  }

  createFolder(pathDigest: string): FileIdentity {
    const identity = this.newIdentity();
    this.folders.set(pathDigest, { identity, ancestors: this.ancestors.map((a) => ({ ...a })), contractA: 'pass', marker: { state: 'absent' }, attempts: { state: 'absent' }, otherEntries: 0 });
    return identity;
  }

  observe(pathDigest: string): DiskObservation {
    if (this.diskOverride !== null) return this.diskOverride;
    const f = this.folders.get(pathDigest);
    if (f === undefined) return { path: 'absent' };
    return { path: 'present', identity: { ...f.identity }, ancestors: f.ancestors.map((a) => ({ ...a })), contractA: f.contractA, marker: structuredClone(f.marker), attempts: structuredClone(f.attempts), otherEntries: f.otherEntries };
  }

  oracle(): ProcessOracle {
    return {
      query: (pid: number): OracleAnswer => {
        this.oracleQueries.push(pid);
        if (this.oracleAnswer === 'throw') throw new Error('probe unavailable');
        if (this.oracleAnswer !== null) return this.oracleAnswer;
        const ct = this.processes.get(pid);
        return ct === undefined ? { kind: 'no-process' } : { kind: 'process', creationTime: ct };
      },
    };
  }
}

// ---------------------------------------------------------------- journal store

export interface StoreFaults {
  /** Append failures by record kind: nothing written, or a prefix written (torn), optionally as a crash. */
  appendFail?: Partial<Record<RecordKind, { mode: 'nothing' | 'partial'; bytes?: number; crash?: boolean }>>;
  /** Flush failures by the kind of the record just appended. */
  flushFail?: RecordKind[];
}

export class SimStore implements JournalStore {
  bytes: Buffer | null = null;
  contract: ContractJEvidence = { status: 'holds' };
  foldersPresent = false;
  readonly ops: string[] = [];
  faults: StoreFaults = {};
  /** Simulated last-write time: changes with every successful or partial write. */
  mtimeNs = 1000n;
  private lastKind: RecordKind | null = null;

  async contractJ(): Promise<ContractJEvidence> {
    this.ops.push('contractJ');
    return this.contract;
  }
  async ensureFolders(): Promise<void> {
    this.ops.push('ensureFolders');
    this.foldersPresent = true;
  }
  async read(): Promise<Uint8Array | null> {
    this.ops.push('read');
    return this.bytes === null ? null : Buffer.from(this.bytes);
  }
  async createExclusive(): Promise<void> {
    this.ops.push('create');
    if (this.bytes !== null) throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    this.bytes = Buffer.alloc(0);
  }
  async append(b: Uint8Array): Promise<void> {
    const kind = (JSON.parse(Buffer.from(b).toString('ascii')) as { kind: RecordKind }).kind;
    this.ops.push(`append:${kind}`);
    this.lastKind = kind;
    if (this.bytes === null) throw Object.assign(new Error('no journal'), { code: 'ENOENT' });
    const f = this.faults.appendFail?.[kind];
    if (f !== undefined) {
      if (f.mode === 'partial') {
        this.bytes = Buffer.concat([this.bytes, Buffer.from(b).subarray(0, f.bytes ?? Math.floor(b.length / 2))]);
        this.mtimeNs += 1n;
      }
      if (f.crash === true) throw new SimulatedCrash(`append ${kind}`);
      throw Object.assign(new Error('injected append failure'), { code: 'EIO' });
    }
    this.bytes = Buffer.concat([this.bytes, Buffer.from(b)]);
    this.mtimeNs += 1n;
  }
  async flush(): Promise<void> {
    this.ops.push('flush');
    if (this.lastKind !== null && this.faults.flushFail?.includes(this.lastKind)) throw Object.assign(new Error('injected flush failure'), { code: 'EIO' });
  }

  writes(): string[] {
    return this.ops.filter((o) => o.startsWith('append') || o === 'create' || o === 'flush');
  }
  records(): JournalRecord[] {
    if (this.bytes === null) return [];
    return this.bytes.toString('ascii').split('\n').filter((l) => l.length > 0).map((l) => JSON.parse(l) as JournalRecord);
  }
  kinds(): string[] {
    return this.records().map((r) => r.kind.replace('workroot-', ''));
  }
  /** Simulated later loss of one whole line (for example a record whose flush failed, lost at power loss). */
  dropLine(kind: RecordKind, rootId?: string): void {
    const lines = (this.bytes ?? Buffer.alloc(0)).toString('ascii').split('\n');
    const i = lines.findIndex((l) => l.length > 0 && (JSON.parse(l) as JournalRecord).kind === kind && (rootId === undefined || (JSON.parse(l) as JournalRecord).rootId === rootId));
    if (i === -1) throw new Error(`no ${kind} line to drop`);
    lines.splice(i, 1);
    this.bytes = Buffer.from(lines.join('\n'), 'ascii');
  }
  /** Appends a record directly (building histories for replay tests). */
  put(body: RecordBody): void {
    this.bytes = Buffer.concat([this.bytes ?? Buffer.alloc(0), serializeRecord(body)]);
  }
}

// ---------------------------------------------------------------- simulated helper

export interface HelperScript {
  ready?: 'ok' | 'eof' | 'timeout' | 'malformed' | 'extra-field' | 'oversize' | 'wrong-pid' | 'violation' | 'result-first';
  onGo?: 'create' | 'suspend' | { refuse: string } | 'malformed' | 'unknown-field' | 'unknown-code' | 'oversize' | 'no-line' | 'duplicate-ready' | 'unverifiable' | 'contradictory' | 'violation' | 'exit-before-go';
  /** Output completion after the exit (A-023-02): clean (default), another line, a stream violation, standard-error output, a stream error, or never finished. */
  trailing?: 'none' | 'extra-line' | 'violation' | 'no-end' | 'stderr' | 'stream-error';
  /** The chain the helper finds when it pins the ancestors (A-023-01; default: the world's). */
  pinned?: AncestorIdentity[];
  /** Delivery of the authorization frame (A-023-03): delivered (default) or failed. */
  sendGo?: 'ok' | 'fail';
  verify?: CreatedVerify;
  helperAncestors?: AncestorIdentity[];
  exitCode?: number;
  /** normal: exits after its result; never: never exits; after-terminate: exits only when terminated. */
  exit?: 'normal' | 'never' | 'after-terminate';
  /** The process ID the launcher reports for the started process (default: the helper's own). */
  spawnedPid?: number | null;
}

export class SimHelperSession implements HelperSession {
  readonly pid: number;
  readonly creationTime: string;
  readonly spawnedPid: number | null;
  go = false;
  /** The authorization frame received, if any. */
  frame: string | null = null;
  inputClosed = false;
  exited = false;
  created = false;
  private lines = 0;
  private resultRead = false;
  readonly log: string[] = [];
  private result: string | null = null;

  private readonly world: SimWorld;
  private readonly pathDigest: string;
  private readonly script: HelperScript;

  constructor(world: SimWorld, pathDigest: string, script: HelperScript) {
    this.world = world;
    this.pathDigest = pathDigest;
    this.script = script;
    const p = world.newProcess();
    this.pid = p.pid;
    this.creationTime = p.creationTime;
    this.spawnedPid = script.spawnedPid === undefined ? p.pid : script.spawnedPid;
  }

  private exit(): void {
    if (!this.exited) {
      this.exited = true;
      this.world.endProcess(this.pid);
    }
  }

  private readyText(): string {
    return readyLine({ pid: this.pid, creationTime: this.creationTime });
  }

  async readLine(): Promise<ReadLine> {
    this.lines++;
    if (this.lines === 1) {
      const r = this.script.ready ?? 'ok';
      if (r === 'eof') return { kind: 'eof' };
      if (r === 'timeout') return { kind: 'timeout' };
      if (r === 'violation') return { kind: 'violation', detail: 'stderr-output' };
      if (r === 'malformed') return { kind: 'line', text: '{"protocol":1,"phase":"ready","pid":' };
      if (r === 'extra-field') return { kind: 'line', text: this.readyText().replace('{"protocol"', '{"path":"x","protocol"') };
      if (r === 'oversize') return { kind: 'line', text: this.readyText() + ' '.repeat(5000) };
      if (r === 'wrong-pid') return { kind: 'line', text: readyLine({ pid: this.pid + 1, creationTime: this.creationTime }) };
      if (r === 'result-first') return { kind: 'line', text: refusedLine('exists') };
      return { kind: 'line', text: this.readyText() };
    }
    if (!this.go) return { kind: 'eof' };
    if (this.resultRead) return { kind: 'eof' };
    if (this.result === null) return this.exited ? { kind: 'eof' } : { kind: 'timeout' };
    this.resultRead = true;
    if (this.result === '<violation>') return { kind: 'violation', detail: 'line-too-long' };
    return { kind: 'line', text: this.result };
  }

  /** Performs the creation of a suspended helper (it was paused after its last check). */
  resume(): void {
    this.doCreate();
  }

  private doCreate(): void {
    if (this.world.folders.has(this.pathDigest)) {
      this.result = refusedLine('exists', 183);
      return;
    }
    const identity = this.world.createFolder(this.pathDigest);
    this.created = true;
    this.result = createdLine({ identity, ancestors: this.script.helperAncestors ?? this.world.ancestors, verify: this.script.verify ?? 'ok' });
  }

  async sendGo(frame: string): Promise<SendGo> {
    this.log.push('go');
    if (this.go || this.inputClosed || this.exited) return { kind: 'failed', detail: 'stdin-unavailable' }; // a helper that exited reads nothing
    if ((this.script.sendGo ?? 'ok') === 'fail') {
      this.inputClosed = true;
      return { kind: 'failed', detail: 'stdin-error' };
    }
    this.go = true;
    this.frame = frame;
    this.inputClosed = true; // the frame is followed by end of input
    // H5 and A-023-01 as the native helper does them: one complete frame, then the pinned chain must equal it.
    const parsed = parseAuthorizationFrame(Buffer.from(frame, 'latin1'));
    if (parsed.kind !== 'ok') {
      this.result = null;
      this.notAuthorized = true;
      this.exit();
      return { kind: 'sent' };
    }
    const pinned = this.script.pinned ?? this.world.ancestors;
    if (parsed.ancestors.length !== pinned.length || parsed.ancestors.some((a, i) => a.volumeSerial !== pinned[i]!.volumeSerial || a.fileId !== pinned[i]!.fileId)) {
      this.result = refusedLine('ancestor-identity-mismatch');
      if ((this.script.exit ?? 'normal') === 'normal') this.exit();
      return { kind: 'sent' };
    }
    const g = this.script.onGo ?? 'create';
    if (g === 'create') this.doCreate();
    else if (g === 'suspend' || g === 'no-line') this.result = null;
    else if (g === 'malformed') this.result = '{"protocol":1,"phase":"result","outcome":';
    else if (g === 'unknown-field') {
      this.doCreate();
      this.result = this.result!.replace('{"protocol"', '{"extra":1,"protocol"');
    } else if (g === 'unknown-code') this.result = refusedLine('not-a-known-code');
    else if (g === 'oversize') {
      this.doCreate();
      this.result = `${this.result!.slice(0, -1)},"pad":"${'p'.repeat(5000)}"}`;
    } else if (g === 'duplicate-ready') this.result = this.readyText();
    else if (g === 'unverifiable') {
      this.world.createFolder(this.pathDigest);
      this.created = true;
      this.result = unverifiableLine(5);
    } else if (g === 'contradictory') {
      // Created, but the reported identity names a file ID of one of its own ancestors.
      const identity = this.world.createFolder(this.pathDigest);
      this.created = true;
      this.result = createdLine({ identity: { ...identity, fileId: this.world.ancestors[0]!.fileId }, ancestors: this.world.ancestors });
    } else if (g === 'violation') {
      this.doCreate();
      this.result = '<violation>';
    } else if (g === 'exit-before-go') this.result = null;
    else this.result = refusedLine(g.refuse);
    if ((this.script.exit ?? 'normal') === 'normal' && g !== 'suspend') this.exit();
    return { kind: 'sent' };
  }

  private notAuthorized = false;

  async completion(): Promise<OutputCompletion> {
    if (!this.exited) return { kind: 'unresolved', detail: 'exit-not-observed' };
    const t = this.script.trailing ?? 'none';
    if (t === 'extra-line') return { kind: 'violation', detail: 'unexpected-output' };
    if (t === 'violation') return { kind: 'violation', detail: 'unterminated-line' };
    if (t === 'stderr') return { kind: 'violation', detail: 'stderr-output' };
    if (t === 'stream-error') return { kind: 'violation', detail: 'stdout-error' };
    if (t === 'no-end') return { kind: 'unresolved', detail: 'stdout-not-ended' };
    return { kind: 'clean' };
  }

  async closeInput(): Promise<void> {
    this.log.push('close-input');
    this.inputClosed = true;
    if (!this.go && (this.script.exit ?? 'normal') !== 'never') this.exit(); // H5: end of input before go: exit without creating
  }

  async waitExit(): Promise<WaitExit> {
    return this.exited ? { kind: 'exited', code: this.script.exitCode ?? (this.go && !this.notAuthorized ? 0 : 3) } : { kind: 'timeout' };
  }

  async terminate(): Promise<void> {
    this.log.push('terminate');
    if ((this.script.exit ?? 'normal') !== 'never') this.exit();
  }

  /** The writer died: its end of the pipe closes. A helper without go exits; one with go carries on. */
  writerDied(): void {
    this.inputClosed = true;
    if (!this.go) this.exit();
  }

  /** The helper ends on its own after its ready line, before any go (exit-before-go scenario). */
  exitNow(): void {
    this.exit();
  }
}

export class SimHelperLauncher implements HelperLauncher {
  readonly sessions: SimHelperSession[] = [];
  private readonly world: SimWorld;
  private readonly pathDigest: string;
  private readonly script: HelperScript;
  constructor(world: SimWorld, pathDigest: string, script: HelperScript = {}) {
    this.world = world;
    this.pathDigest = pathDigest;
    this.script = script;
  }
  async spawn(): Promise<HelperSession> {
    const s = new SimHelperSession(this.world, this.pathDigest, this.script);
    this.sessions.push(s);
    if (this.script.onGo === 'exit-before-go') s.exitNow();
    return s;
  }
  get last(): SimHelperSession {
    return this.sessions[this.sessions.length - 1]!;
  }
}

// ---------------------------------------------------------------- ports

export interface SimOptions {
  pathDigest?: string;
  lock?: LockProvider;
  registry?: FakeLockRegistry;
  helper?: HelperScript;
  c0?: Partial<C0Observation>;
  /** Current-session evidence at bootstrap (A-022-03); defaults to a non-elevated token of the configured user. */
  session?: Partial<SessionObservation>;
  /** Resume preflight overrides (A-022-03); defaults derive from the world. */
  resume?: Partial<ResumePreflight>;
  c4?: Partial<C4Observation>;
  marker?: 'ok' | 'partial-crash' | 'write-failed';
  attempts?: 'ok' | 'contract-b-failed' | 'mkdir-failed';
  checkpoint?: (name: Checkpoint) => void | Promise<void>;
  crashAt?: Checkpoint;
  user?: string;
  clock?: { now: number };
  rootIds?: { next: number };
}

export interface Sim {
  ports: WorkRootPorts;
  helper: SimHelperLauncher;
  sleeps: number[];
}

export function simPorts(world: SimWorld, store: SimStore, o: SimOptions = {}): Sim {
  const pathDigest = o.pathDigest ?? PATH_A;
  const registry = o.registry ?? new FakeLockRegistry();
  const lock = o.lock ?? registry.provider('journal');
  const helper = new SimHelperLauncher(world, pathDigest, o.helper ?? {});
  const clock = o.clock ?? { now: T0 };
  const ids = o.rootIds ?? { next: 1 };
  const sleeps: number[] = [];
  const ports: WorkRootPorts = {
    store,
    lock,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    now: () => new Date(clock.now),
    newRootId: () => uuid(ids.next++),
    currentUserSidDigest: o.user ?? USER,
    observeSession: async () => {
      world.preflightLog.push('session');
      return { tokenElevated: false, userSidDigest: o.user ?? USER, ...o.session };
    },
    observeResume: async () => {
      world.preflightLog.push('resume');
      return {
        target: world.folders.has(pathDigest) ? 'exists' : 'absent',
        tokenElevated: false,
        userSidDigest: o.user ?? USER,
        chain: 'pass',
        ancestorOwners: 'allowed',
        parentRights: 'safe',
        separation: 'pass',
        volume: 'ntfs-fixed',
        ancestorIdentities: world.ancestors.map((a) => ({ ...a })),
        ...o.resume,
      };
    },
    observeC0: async () => ({
      target: world.folders.has(pathDigest) ? 'exists' : 'absent',
      tokenElevated: false,
      userSidDigest: o.user ?? USER,
      helper: 'pinned',
      chain: 'pass',
      ancestorOwners: 'allowed',
      parentRights: 'safe',
      separation: 'pass',
      volume: 'ntfs-fixed',
      ancestorIdentities: world.ancestors.map((a) => ({ ...a })),
      helperSha256Prefix: HELPER_PREFIX,
      ...o.c0,
    }),
    observeDisk: async () => world.observe(pathDigest),
    oracle: world.oracle(),
    helper,
    verify: async () => {
      const f = world.folders.get(pathDigest);
      return {
        identity: f === undefined ? null : { ...f.identity },
        ancestors: f === undefined ? [] : f.ancestors.map((a) => ({ ...a })),
        contractAHelper: 'pass',
        contractAProbe: f?.contractA ?? 'unknown',
        entries: f === undefined ? 0 : f.otherEntries + (f.marker.state === 'absent' ? 0 : 1) + (f.attempts.state === 'absent' ? 0 : 1),
        ...o.c4,
      };
    },
    writeMarker: async (rootId): Promise<MarkerWrite> => {
      const f = world.folders.get(pathDigest);
      if (f === undefined) return { ok: false, reason: 'write-failed' };
      if (f.marker.state !== 'absent') return { ok: false, reason: 'exists' };
      if (o.marker === 'partial-crash') {
        f.marker = { state: 'unproven', reason: 'partial' };
        throw new SimulatedCrash('marker write');
      }
      if (o.marker === 'write-failed') return { ok: false, reason: 'write-failed' };
      const content = JSON.stringify({ schema: 1, rootId });
      const identity = world.newIdentity();
      f.marker = { state: 'complete', identity, digest: sha256Hex(content), size: content.length, rootId };
      return { ok: true, identity, digest: sha256Hex(content), size: content.length };
    },
    createAttempts: async (): Promise<AttemptsCreate> => {
      const f = world.folders.get(pathDigest);
      if (f === undefined || o.attempts === 'mkdir-failed') return { ok: false, reason: 'mkdir-failed' };
      if (f.attempts.state !== 'absent') return { ok: false, reason: 'exists' };
      const identity = world.newIdentity();
      if (o.attempts === 'contract-b-failed') {
        f.attempts = { state: 'present', identity, plainDirectory: true, empty: true, contractB: 'fail' };
        return { ok: false, reason: 'contract-b-failed' };
      }
      f.attempts = { state: 'present', identity, plainDirectory: true, empty: true, contractB: 'pass' };
      return { ok: true, identity, contractB: 'pass' };
    },
    checkpoint: async (name) => {
      if (o.checkpoint !== undefined) await o.checkpoint(name);
      if (o.crashAt === name) throw new SimulatedCrash(name);
    },
  };
  return { ports, helper, sleeps };
}

// ---------------------------------------------------------------- history builders (replay tests)

export class History {
  private t = T0;
  readonly store: SimStore;
  readonly world: SimWorld;
  constructor(store: SimStore, world: SimWorld) {
    this.store = store;
    this.world = world;
  }
  private at(rootId: string) {
    this.t += 1000;
    return common(rootId, new Date(this.t));
  }
  intent(rootId: string, pathDigest = PATH_A, user = USER): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-intent', pathDigest, parentIdentity: this.world.ancestors[this.world.ancestors.length - 1]!, ancestorIdentities: this.world.ancestors, helperSha256Prefix: HELPER_PREFIX, userSidDigest: user });
    return this;
  }
  helper(rootId: string, pid: number, creationTime: string): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-helper', pid, creationTime });
    return this;
  }
  refused(rootId: string, reason: 'exists' | 'parent-missing' = 'exists'): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-refused', reason });
    return this;
  }
  created(rootId: string, identity: FileIdentity, verify: CreatedVerify = 'ok'): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-created', identity, sddlDigest: sha256Hex('sddl'), ancestorIdentities: this.world.ancestors, verify });
    return this;
  }
  verified(rootId: string, identity: FileIdentity): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-verified', result: 'passed', identity, contractA: { helper: 'PASS', probe: 'PASS' }, entries: 0 });
    return this;
  }
  verifyFailed(rootId: string): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-verified', result: 'failed', check: 'contract-a-probe' });
    return this;
  }
  marker(rootId: string, m: { identity: FileIdentity; digest: string; size: number }): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-marker', markerIdentity: m.identity, markerDigest: m.digest, markerSize: m.size });
    return this;
  }
  ready(rootId: string, identity: FileIdentity): this {
    this.store.put({ ...this.at(rootId), kind: 'workroot-ready', attemptsIdentity: identity, contractB: 'PASS' });
    return this;
  }
  /** Full successful history for rootId at a path, with the folder created in the world. */
  full(rootId: string, pathDigest = PATH_A): this {
    const id = this.world.createFolder(pathDigest);
    const p = this.world.newProcess();
    this.world.endProcess(p.pid);
    const f = this.world.folders.get(pathDigest)!;
    const mid = this.world.newIdentity();
    const content = JSON.stringify({ schema: 1, rootId });
    f.marker = { state: 'complete', identity: mid, digest: sha256Hex(content), size: content.length, rootId };
    const aid = this.world.newIdentity();
    f.attempts = { state: 'present', identity: aid, plainDirectory: true, empty: true, contractB: 'pass' };
    return this.intent(rootId, pathDigest).helper(rootId, p.pid, p.creationTime).created(rootId, id).verified(rootId, id).marker(rootId, { identity: mid, digest: sha256Hex(content), size: content.length }).ready(rootId, aid);
  }
}

/** A finished helper process (ended), for helper records in histories. */
export function endedProcess(world: SimWorld): { pid: number; creationTime: string } {
  const p = world.newProcess();
  world.endProcess(p.pid);
  return p;
}

/**
 * S3.1 test-only ports backed by a disposable fixture folder (Assignment
 * 005B.3B, EC-2, Linux multi-process tests S3-L42, S3-L43, S3-L70).
 *
 * Confinement: every path is inside one fixture folder that is a direct
 * child of the temporary folder and whose name starts with "br-s3-"; the
 * constructor refuses anything else. Nothing is created outside it, no
 * permission or attribute is changed, and nothing is ever deleted here
 * (the test removes the fixture with removeFixtureSafely, W29 lessons).
 *
 * The "helper" is simulated in-process: its creation is Node's exclusive,
 * non-recursive mkdir (as matrix S3-L05 describes). Contract J, contract A
 * and contract B are injected as holding: this is a concurrency and
 * ordering harness, not a permission test, and it proves nothing about
 * Windows or NTFS.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { C0Observation, C4Observation, JournalStore, MarkerWrite, AttemptsCreate, ResumePreflight, WorkRootPorts } from '../../../src/workroot/creation.ts';
import type { ContractJEvidence } from '../../../src/workroot/journal.ts';
import { type AncestorIdentity, ancestorsEqual, type FileIdentity, pathDigestOf, sha256Hex } from '../../../src/workroot/journal-schema.ts';
import { type HelperLauncher, type HelperSession, type OutputCompletion, parseAuthorizationFrame, type ReadLine, type SendGo, type WaitExit } from '../../../src/workroot/helper-protocol.ts';
import { createdLine, readyLine, refusedLine } from './protocol-lines.ts';
import type { DiskObservation, MarkerObservation, AttemptsObservation } from '../../../src/workroot/replay.ts';
import type { LockProvider } from '../../../src/workroot/writer-lock.ts';

/** 005B.3F.3A: br-s3t- (cloud test fixture), never the native suite's br-s3- prefix, which stage E counts as a legacy fixture. */
export const FIXTURE_PREFIX = 'br-s3t-';
const MARKER = 'boardroom-work-root.json';

/** Refuses any fixture that is not a br-s3- folder directly inside the temporary folder. */
export function assertFixture(fixture: string): void {
  if (path.dirname(fixture) !== os.tmpdir() || !path.basename(fixture).startsWith(FIXTURE_PREFIX)) throw new Error('not a disposable S3 fixture folder (refused)');
  const st = fs.lstatSync(fixture);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('the fixture is not a plain folder (refused)');
}

function identityOf(p: string): FileIdentity {
  const st = fs.lstatSync(p, { bigint: true });
  return { volumeSerial: st.dev.toString(16), fileId: st.ino.toString(16), creationTime: st.birthtimeNs.toString() };
}
function ancestorOf(p: string): AncestorIdentity {
  const { volumeSerial, fileId } = identityOf(p);
  return { volumeSerial, fileId };
}

/** Journal file at <fixture>/state/work-root.jsonl. */
export class FixtureJournalStore implements JournalStore {
  readonly dir: string;
  readonly file: string;
  private fd: number | null = null;
  constructor(fixture: string) {
    assertFixture(fixture);
    this.dir = path.join(fixture, 'state');
    this.file = path.join(this.dir, 'work-root.jsonl');
  }
  async contractJ(): Promise<ContractJEvidence> {
    return { status: 'holds' };
  }
  async ensureFolders(): Promise<void> {
    try {
      fs.mkdirSync(this.dir); // non-recursive
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  async read(): Promise<Uint8Array | null> {
    try {
      return fs.readFileSync(this.file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  async createExclusive(): Promise<void> {
    fs.closeSync(fs.openSync(this.file, 'wx'));
  }
  async append(bytes: Uint8Array): Promise<void> {
    if (this.fd === null) this.fd = fs.openSync(this.file, 'a');
    const n = fs.writeSync(this.fd, bytes);
    if (n !== bytes.length) throw Object.assign(new Error('short write'), { code: 'EIO' });
  }
  async flush(): Promise<void> {
    if (this.fd === null) throw new Error('nothing appended');
    fs.fsyncSync(this.fd);
  }
  close(): void {
    if (this.fd !== null) fs.closeSync(this.fd);
    this.fd = null;
  }
}

let fakePid = 0;

class MkdirHelperSession implements HelperSession {
  private go = false;
  private result: string | null = null;
  private delivered = 0;
  private readonly target: string;
  private readonly ancestors: AncestorIdentity[];
  private readonly pid: number;
  constructor(target: string, ancestors: AncestorIdentity[]) {
    this.target = target;
    this.ancestors = ancestors;
    this.pid = 1_000_000 + process.pid * 100 + ++fakePid;
  }
  get spawnedPid(): number {
    return this.pid;
  }
  async readLine(): Promise<ReadLine> {
    if (!this.go) return { kind: 'line', text: readyLine({ pid: this.pid, creationTime: '1' }) };
    if (this.result === null) return { kind: 'timeout' };
    return this.delivered++ === 0 ? { kind: 'line', text: this.result } : { kind: 'eof' };
  }
  async sendGo(frame: string): Promise<SendGo> {
    if (this.go) return { kind: 'failed', detail: 'already-sent' };
    this.go = true;
    const parsed = parseAuthorizationFrame(Buffer.from(frame, 'latin1'));
    if (parsed.kind !== 'ok' || !ancestorsEqual(parsed.ancestors, this.ancestors)) {
      this.result = refusedLine('ancestor-identity-mismatch');
      return { kind: 'sent' };
    }
    try {
      fs.mkdirSync(this.target); // exclusive, non-recursive
      this.result = createdLine({ identity: identityOf(this.target), ancestors: this.ancestors });
    } catch (e) {
      this.result = refusedLine((e as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'access-denied');
    }
    return { kind: 'sent' };
  }
  async completion(): Promise<OutputCompletion> {
    return { kind: 'clean' };
  }
  async closeInput(): Promise<void> {}
  async waitExit(): Promise<WaitExit> {
    return { kind: 'exited', code: 0 };
  }
  async terminate(): Promise<void> {}
}

export function fixturePorts(fixture: string, name: string, lock: LockProvider, store: FixtureJournalStore): { ports: WorkRootPorts; pathDigest: string } {
  assertFixture(fixture);
  if (!/^[a-z0-9-]{1,32}$/.test(name)) throw new Error('bad root name');
  const rootsDir = path.join(fixture, 'roots');
  const target = path.join(rootsDir, name);
  const pathDigest = pathDigestOf(target);
  const ancestors = (): AncestorIdentity[] => [ancestorOf(fixture), ancestorOf(rootsDir)];
  const exists = (p: string): boolean => {
    try {
      fs.lstatSync(p);
      return true;
    } catch {
      return false;
    }
  };
  const helper: HelperLauncher = { spawn: async () => new MkdirHelperSession(target, ancestors()) };
  const markerObs = (): MarkerObservation => {
    const p = path.join(target, MARKER);
    if (!exists(p)) return { state: 'absent' };
    try {
      const text = fs.readFileSync(p, 'utf8');
      const o = JSON.parse(text) as { rootId?: unknown };
      if (typeof o.rootId !== 'string') return { state: 'unproven', reason: 'invalid' };
      return { state: 'complete', identity: identityOf(p), digest: sha256Hex(text), size: Buffer.byteLength(text), rootId: o.rootId };
    } catch {
      return { state: 'unproven', reason: 'partial' };
    }
  };
  const attemptsObs = (): AttemptsObservation => {
    const p = path.join(target, 'attempts');
    if (!exists(p)) return { state: 'absent' };
    const st = fs.lstatSync(p);
    return { state: 'present', identity: identityOf(p), plainDirectory: st.isDirectory() && !st.isSymbolicLink(), empty: fs.readdirSync(p).length === 0, contractB: 'pass' };
  };
  let ids = 0;
  const ports: WorkRootPorts = {
    store,
    lock,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => new Date(),
    newRootId: () => {
      const h = sha256Hex(`${process.pid}-${Date.now()}-${++ids}-${Math.random()}`);
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
    },
    currentUserSidDigest: sha256Hex('fixture-user'),
    // Synthetic session and permission evidence (EC-2): no token is read on this host.
    observeSession: async () => ({ tokenElevated: false, userSidDigest: sha256Hex('fixture-user') }),
    observeC0: async (): Promise<C0Observation> => {
      // Read-only: the test creates <fixture>/roots before any writer starts.
      if (!exists(rootsDir)) return { target: 'uncertain', tokenElevated: false, userSidDigest: sha256Hex('fixture-user'), helper: 'pinned', chain: { failed: 'V1' }, ancestorOwners: 'unknown', parentRights: 'unknown', separation: 'unknown', volume: 'unknown', ancestorIdentities: [], helperSha256Prefix: '0123456789abcdef' };
      return { target: exists(target) ? 'exists' : 'absent', tokenElevated: false, userSidDigest: sha256Hex('fixture-user'), helper: 'pinned', chain: 'pass', ancestorOwners: 'allowed', parentRights: 'safe', separation: 'pass', volume: 'ntfs-fixed', ancestorIdentities: ancestors(), helperSha256Prefix: '0123456789abcdef' };
    },
    observeResume: async (): Promise<ResumePreflight> => ({ target: exists(target) ? 'exists' : 'absent', tokenElevated: false, userSidDigest: sha256Hex('fixture-user'), chain: 'pass', ancestorOwners: 'allowed', parentRights: 'safe', separation: 'pass', volume: 'ntfs-fixed', ancestorIdentities: ancestors() }),
    observeDisk: async (): Promise<DiskObservation> => {
      if (!exists(target)) return { path: 'absent' };
      const names = fs.readdirSync(target);
      return { path: 'present', identity: identityOf(target), ancestors: ancestors(), contractA: 'pass', marker: markerObs(), attempts: attemptsObs(), otherEntries: names.filter((n) => n !== MARKER && n !== 'attempts').length };
    },
    oracle: { query: () => ({ kind: 'no-process' }) },
    helper,
    verify: async (): Promise<C4Observation> => ({ identity: exists(target) ? identityOf(target) : null, ancestors: ancestors(), contractAHelper: 'pass', contractAProbe: 'pass', entries: exists(target) ? fs.readdirSync(target).length : 0 }),
    writeMarker: async (rootId): Promise<MarkerWrite> => {
      const p = path.join(target, MARKER);
      const text = JSON.stringify({ schema: 1, rootId });
      let fd: number;
      try {
        fd = fs.openSync(p, 'wx');
      } catch {
        return { ok: false, reason: 'exists' };
      }
      fs.writeSync(fd, text);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      const back = fs.readFileSync(p, 'utf8');
      if (sha256Hex(back) !== sha256Hex(text)) return { ok: false, reason: 'readback-mismatch' };
      return { ok: true, identity: identityOf(p), digest: sha256Hex(text), size: Buffer.byteLength(text) };
    },
    createAttempts: async (): Promise<AttemptsCreate> => {
      const p = path.join(target, 'attempts');
      try {
        fs.mkdirSync(p);
      } catch (e) {
        return { ok: false, reason: (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'mkdir-failed' };
      }
      return { ok: true, identity: identityOf(p), contractB: 'pass' };
    },
  };
  return { ports, pathDigest };
}

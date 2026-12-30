/**
 * One case's bench (Assignment 010D): the production attempt code
 * (src/attempts/, src/m0/) on a fixture work root, with observation around it.
 *
 * Nothing in the production code is replaced. Its own test hooks receive
 * wrappers that call the real parts and record what happened:
 *   - file-system calls: a folder the code makes is registered with the fixture
 *     base, and an object the code removes is released from it
 *   - the probe: counted and timed
 *   - the attempt journal and the isolation port: step boundaries (timing), and
 *     the exact moments at which a case changes something
 *
 * A case changes things only at such a boundary (after the attempt's processes
 * are proven ended, or directly before the removal begins), never after a delay.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptFolders } from '../../../src/attempts/attempt-folders.ts';
import { type AttemptFs, type AttemptHooks, errorCode } from '../../../src/attempts/root.ts';
import { AttemptRegistry, type WorkdirEvent } from '../../../src/m0/attempt-registry.ts';
import { buildChildEnv } from '../../../src/m0/child-env.ts';
import { resolveExplicit } from '../../../src/m0/resolve-executable.ts';
import { type AttemptIsolation, type HarnessContext, type ProcessSettlement, runAttempt, stopAllAttempts } from '../../../src/m0/spawn-attempt.ts';
import { type AttemptResult, DEFAULT_LIMITS, type LaunchSpec } from '../../../src/m0/types.ts';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import { type BaseSnapshot, parseIdentityText, sameIdentity } from '../../native-s3/support/boundary.ts';
import { HarnessError } from '../../native-s3/support/case.ts';
import { exclusiveCreate, identityOfStats, writeAll } from '../../native-s3/support/exclusive-file.ts';
import { parseEvidenceLine } from '../../native-s3/support/native-env.ts';
import { childProcessTracked, currentLedger, oracleTracked, type TrackedProcess } from '../../native-s3/support/processes.ts';
import { type AttemptBase, KEEP } from './base.ts';
import type { Claims } from './claims.ts';
import type { Platform } from './platform.ts';
import { type Marks, type ProbeRun, type Sample, sampleOf } from './timing.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PROVIDER = path.join(REPO_ROOT, 'test', 'native-attempts', 'children', 'attempt-provider.ts');
/** Bound of every wait for a signal another process sends. A missed bound is a failure, never evidence. */
export const SIGNAL_TIMEOUT_MS = 240_000;
const PROVIDER_DEADLINE_MS = 120_000;
export const ATTEMPTS = 'wr\\attempts';
let evidenceFiles = 0;
export const folderRel = (attemptId: string): string => `${ATTEMPTS}\\a-${attemptId}`;

export interface ProviderLine {
  t: string;
  pid: number;
  at: number;
  role?: string;
  rel?: string;
  kind?: 'file' | 'dir';
  identity?: string;
  temp?: boolean;
  tmp?: boolean;
  attemptFolder?: boolean;
}

export interface RunOptions {
  scenario?: string;
  deadlineMs?: number;
  /** Runs while the provider waits; the attempt is cancelled when it returns. */
  whenReady?: (lines: ProviderLine[]) => Promise<void> | void;
  /** Another start than the usual one, for the investigation suite (016D-1): the finished specification and what observes the attempt. */
  spec?: (s: LaunchSpec) => LaunchSpec;
  observe?: Pick<HarnessContext, 'onOutput' | 'onStage' | 'redactLiterals'>;
  /** The provider's evidence file, when another process chose it. */
  evidence?: string;
  /** After prepare(), before dispatch: the folder exists and is empty except for tmp. */
  prepared?: (folder: string) => Promise<void> | void;
  /** The attempt's processes are proven ended, nothing has been read or removed yet. */
  settled?: (folder: string) => Promise<void> | void;
  /** Directly before the first removal, after a complete inventory without a finding. */
  removing?: (folder: string) => void;
}

export interface Ran {
  r: AttemptResult;
  id: string;
  folder: string;
  lines: ProviderLine[];
  sample: Sample | null;
}

/** What the crash child needs (see children/crash-child.ts). */
export interface CrashRequest {
  runDir: string;
  token: string;
  mode: 'before-dispatch' | 'during-execution' | 'during-removal';
  base: BaseSnapshot;
  platform: unknown;
  journal: string;
  runId: string;
  evidence: string;
}

export interface BenchOptions {
  base: AttemptBase;
  platform: Platform;
  /** The run's output folder and token (never inside a fixture). */
  runDir: string;
  token: string;
  /** The attempt journal of this case; an existing one is replayed, as a new process would. */
  journal: string;
  claims?: Claims;
  /** Another fake provider of this repository (016D-1); the fake-only policy then names that one. */
  provider?: string;
}

export class Bench {
  readonly base: AttemptBase;
  readonly p: Platform;
  readonly folders: AttemptFolders;
  readonly registry: AttemptRegistry;
  readonly runId: string;
  readonly probes: ProbeRun[] = [];
  /** File-system changes the production code made, as "op name result" (names are this suite's own). */
  readonly ops: string[] = [];
  /** Links the production inventory listed, per attempt. */
  readonly linksListed = new Map<string, number>();
  readonly #o: BenchOptions;
  readonly #ctx: HarnessContext;
  #marks: Marks = {};
  #hooks: RunOptions = {};
  /** What a case's own step threw. The production code catches everything, so it is kept and thrown again after the attempt. */
  #hookError: unknown = null;
  #settlement: ProcessSettlement | null = null;
  #evidence = '';
  #folder = '';
  /** Replaces one removal call of the production code (delete-pending, crash). Return true when handled. */
  intercept: ((op: 'unlink' | 'rmdir', p: string) => boolean) | null = null;

  constructor(o: BenchOptions) {
    this.#o = o;
    this.base = o.base;
    this.p = o.platform;
    const replay = fs.existsSync(o.journal);
    this.registry = replay ? AttemptRegistry.recover(o.journal).registry : new AttemptRegistry({ journalPath: o.journal });
    this.runId = `native-attempts-${path.basename(o.journal, '.jsonl')}`;
    if (this.registry.getRun(this.runId) === undefined) this.registry.createRun(this.runId, 60);
    this.#watchJournal();
    const hooks: AttemptHooks = { probe: this.#watchedProbe(), workRootIo: this.p.workRootIo, writerPresence: this.p.writerPresence, fs: this.#watchedFs(), processPath: (x) => this.p.host(x) };
    this.folders = new AttemptFolders({ workRoot: this.p.workRoot, platform: 'win32', env: this.p.env, homeDir: this.p.homeDir, repoRoot: REPO_ROOT, registry: this.registry }, hooks);
    this.#ctx = {
      registry: this.registry,
      policy: { mode: 'fake-only', fakeProviderScript: o.provider ?? PROVIDER, nodeExecutable: process.execPath },
      workRoot: o.runDir, // unused with isolation
      platform: 'win32',
      isolation: this.#watchedIsolation(),
      ...this.p.harness,
    };
    if (o.claims !== undefined) o.claims.explain = () => this.trace();
  }

  /** A new process after this one: the journal as it is on disk, the same folders. */
  restart(): Bench {
    const b = new Bench(this.#o);
    b.probes.push(...this.probes);
    return b;
  }

  abs(rel: string): string {
    return this.base.abs(rel);
  }
  host(rel: string): string {
    return this.p.host(this.base.abs(rel));
  }

  // ------------------------------------------------------------ observation

  #watchedProbe(): MetadataProbe {
    const inner = this.p.probe;
    return {
      name: inner.name,
      available: inner.available,
      probe: async (files, security) => {
        const at = Date.now();
        try {
          return await inner.probe(files, security);
        } finally {
          this.probes.push({ at, ms: Date.now() - at });
        }
      },
    };
  }

  #watchedFs(): AttemptFs {
    const raw = this.p.fs;
    const remove = (op: 'unlink' | 'rmdir', p: string): void => {
      const rel = this.base.rel(p);
      const name = path.win32.basename(p).replace(/^a-.*/, 'a-<id>');
      try {
        if (this.#step(() => this.intercept?.(op, p)) !== true) raw[op](p);
      } catch (e) {
        this.ops.push(`${op} ${name} ${errorCode(e)}`);
        throw e;
      }
      this.ops.push(`${op} ${name} ok`);
      this.base.release(rel); // only when the name is really gone
    };
    return {
      lstat: (p) => raw.lstat(p),
      readdir: (p) => raw.readdir(p),
      mkdir: (p) => {
        const r = this.base.mkdir(this.base.rel(p), { mkdir: (x) => raw.mkdir(x) });
        this.ops.push(`mkdir ${path.win32.basename(p).replace(/^a-.*/, 'a-<id>')} ${r.ok ? 'ok' : r.reason}`);
        if (!r.ok) throw Object.assign(new Error(r.reason), { code: 'EBOUNDARY' });
      },
      unlink: (p) => remove('unlink', p),
      rmdir: (p) => remove('rmdir', p),
    };
  }

  /** Runs a case's step; its error also ends the attempt, as a fault would. */
  #step<T>(f: () => T): T {
    const keep = (e: unknown): never => {
      this.#hookError ??= e;
      throw e;
    };
    try {
      const r = f();
      return r instanceof Promise ? (r.catch(keep) as T) : r;
    } catch (e) {
      return keep(e);
    }
  }

  #mark(k: keyof Marks, at = Date.now()): void {
    this.#marks[k] ??= at;
  }

  #watchJournal(): void {
    const record = this.registry.recordWorkdir.bind(this.registry);
    this.registry.recordWorkdir = (ev: WorkdirEvent) => {
      record(ev);
      if (ev.e === 'workdir-integrity') {
        this.#mark('inventoried');
        this.linksListed.set(ev.attemptId, ev.links);
      }
      if (ev.e === 'workdir-removed') this.#mark('removed');
      if (ev.e === 'workdir-cleanup') this.#step(() => this.#hooks.removing?.(this.#folder));
    };
    const dispatch = this.registry.recordDispatch.bind(this.registry);
    this.registry.recordDispatch = (id) => {
      dispatch(id);
      this.#mark('dispatched');
    };
  }

  #watchedIsolation(): AttemptIsolation {
    const inner = this.folders;
    return {
      admit: async () => {
        this.#mark('admit');
        const r = await inner.admit();
        this.#mark('admitted');
        return r;
      },
      prepare: async (id) => {
        this.#folder = folderRel(id);
        const r = await inner.prepare(id);
        if (!('refused' in r)) await this.#step(() => this.#hooks.prepared?.(this.#folder));
        return r;
      },
      finish: async (id, o) => {
        this.#mark('settled');
        this.#settlement = o.settlement;
        this.#step(() => this.adoptProvided(this.#folder, this.#evidence));
        if (o.settlement === 'job-empty') await this.#step(() => this.#hooks.settled?.(this.#folder));
        this.#mark('finish');
        return inner.finish(id, o);
      },
      fault: () => inner.fault(),
    };
  }

  /** Fixed words for a failed claim: what the journal and the file system went through. */
  trace(): string {
    const last = this.registry.attempts().at(-1);
    const w = last?.workdir;
    const f = (x: { class: string; reason: string } | null | undefined): string => (x === null || x === undefined ? '-' : `${x.class} ${x.reason}`);
    return `last attempt: state ${last?.state ?? '-'}, outcome ${last?.outcome ?? '-'}; folder verified ${String(w?.verified ?? '-')}, integrity ${f(w?.integrity)}, deferred ${f(w?.deferred)}, quarantined ${f(w?.quarantined)}, removed ${String(w?.removed ?? '-')}, eligibility ${w?.eligibility === null || w === null || w === undefined ? '-' : `${String(w.eligibility.eligible)} ${w.eligibility.reason}`}; journal ${this.registry.integrity().status}, unresolved ${this.registry.unresolved().map((u) => u.reason).join('+') || 'none'}; calls: ${this.ops.slice(-14).join(', ') || 'none'}`;
  }

  // ------------------------------------------------------------ attempts

  newEvidence(): string {
    const f = path.join(this.#o.runDir, `provider-${path.basename(this.#o.journal, '.jsonl')}-${++evidenceFiles}.jsonl`);
    fs.writeFileSync(f, '', { flag: 'wx' });
    return f;
  }

  lines(evidence: string): ProviderLine[] {
    return fs
      .readFileSync(evidence, 'utf8')
      .split('\n')
      .flatMap((l) => {
        try {
          return l === '' ? [] : [JSON.parse(l) as ProviderLine];
        } catch {
          return []; // a line cut short when the process was ended
        }
      });
  }

  /** Registers what the provider made and is still there, from its own creation evidence. */
  adoptProvided(folder: string, evidence: string): void {
    for (const l of this.lines(evidence)) {
      const identity = parseIdentityText(l.identity ?? '');
      if (l.t === 'made' && l.rel !== undefined && l.kind !== undefined && identity !== null) this.base.adoptMade(`${folder}\\${l.rel.replaceAll('/', '\\')}`, l.kind, { kind: 'child-record', identity });
    }
  }

  spec(scenario: string, evidence: string, deadlineMs: number, signal?: AbortSignal): LaunchSpec {
    const parentEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && ['SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT', 'USERPROFILE', 'HOME'].includes(k.toUpperCase())) parentEnv[k] = v;
    const exe = resolveExplicit('node', process.execPath);
    return {
      runId: this.runId,
      turnKey: `turn-${this.registry.attempts().length}`,
      provider: 'fake',
      outputFormat: 'claude',
      executable: this.p.kind === 'simulated' ? { ...exe, launcherKind: 'exe' } : exe,
      args: [PROVIDER, scenario, evidence],
      env: buildChildEnv({ parentEnv, provider: 'fake', pathOverride: path.dirname(process.execPath) }),
      parentEnvNames: Object.keys(parentEnv),
      deadlineMs,
      maxStdinBytes: DEFAULT_LIMITS.maxStdinBytes,
      maxStdoutBytes: DEFAULT_LIMITS.maxStdoutBytes,
      maxStderrBytes: DEFAULT_LIMITS.maxStderrBytes,
      stdinText: 'question',
      ...(signal !== undefined ? { signal } : {}),
    };
  }

  /** One launch through the production harness. */
  async run(o: RunOptions = {}): Promise<Ran> {
    const stop = new AbortController();
    this.#marks = {};
    this.#settlement = null;
    this.#hooks = o;
    this.#folder = '';
    this.#evidence = o.evidence ?? this.newEvidence();
    const evidence = this.#evidence;
    const probesBefore = this.probes.length;
    /** What proves that every process of this attempt has ended; null while nothing does. */
    let proof: string | null = null;
    // Registered before the start: no cleanup begins while this attempt's processes are not proven ended.
    let end!: () => void;
    const ended = new Promise<void>((r) => (end = r));
    currentLedger().track(attemptTracked(ended, () => proof));
    this.#mark('called');
    const usual = this.spec(o.scenario ?? 'files', evidence, o.deadlineMs ?? PROVIDER_DEADLINE_MS, stop.signal);
    const running = runAttempt(o.spec?.(usual) ?? usual, { ...this.#ctx, ...o.observe });
    let over = false;
    void running.finally(() => (over = true)).catch(() => undefined);
    if (o.whenReady !== undefined) {
      await this.until(() => over || this.lines(evidence).some((l) => l.t === 'ready'));
      try {
        if (!over) await o.whenReady(this.lines(evidence));
      } finally {
        stop.abort();
      }
    }
    let r: AttemptResult;
    try {
      r = await running;
      this.#mark('returned');
      proof = processesEnded(r, this.registry);
    } catch (e) {
      // An error inside the isolation steps: they run before the start, or after the harness proved the job empty.
      proof = this.#marks.dispatched === undefined ? 'no process was started' : this.#settlement === 'job-empty' ? 'the harness had proven the job empty' : null;
      throw this.#hookError ?? e;
    } finally {
      end();
    }
    if (r.diagnostics.exitObservedAt !== null) this.#mark('exited', Date.parse(r.diagnostics.exitObservedAt));
    this.#hooks = {};
    if (this.#hookError !== null) throw this.#hookError; // reported by the harness as an outcome
    const id = r.attemptId ?? '';
    return { r, id, folder: folderRel(id), lines: this.lines(evidence), sample: sampleOf(this.#marks, this.probes.slice(probesBefore)) };
  }

  /** Waits for a condition another process brings about. */
  async until(done: () => boolean): Promise<boolean> {
    for (const limit = Date.now() + SIGNAL_TIMEOUT_MS; !done(); ) {
      if (Date.now() > limit) return false;
      await new Promise((r) => setTimeout(r, 25));
    }
    return true;
  }

  /**
   * The end of a process that said it had started at `startedMs`: positively
   * observed (no process has the ID, or a later one has it now). false when it
   * runs or could not be observed; elapsed time never counts.
   */
  async gone(pid: number, startedMs: number): Promise<boolean> {
    for (const limit = Date.now() + 15_000; ; ) {
      const l = await this.p.look(pid);
      if (l.state === 'ended' || (l.createdMs !== null && l.createdMs > startedMs + 5_000)) return true;
      if (l.state === 'unknown' || Date.now() > limit) return false;
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /** The end of one exact process, known by its creation time. */
  async ended(pid: number, created: string): Promise<boolean> {
    for (const limit = Date.now() + 15_000; ; ) {
      const l = await this.p.look(pid);
      if (l.state === 'ended' || (l.created !== null && l.created !== created)) return true;
      if (l.state === 'unknown' || Date.now() > limit) return false;
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /** The processes that reported their start in these lines and are not proven ended, by role. */
  async stillThere(lines: readonly ProviderLine[]): Promise<string[]> {
    const out: string[] = [];
    for (const l of lines) if (l.t === 'start' && !(await this.gone(l.pid, l.at))) out.push(l.role ?? '?');
    return out;
  }

  // ------------------------------------------------------------ fixture objects

  /** A new file of this run with known content. */
  file(rel: string, text: string): void {
    const r = this.base.createFile(rel, (abs, created) => {
      exclusiveCreate(this.p.host(abs), created, (fd) => writeAll(fd, Buffer.from(text)));
    });
    if (!r.ok) throw new HarnessError(`fixture file: ${r.reason}`);
  }

  /** A folder beside the work root for objects that must survive an attempt. */
  keep(name: string): string {
    if (this.base.find(KEEP) === undefined) this.base.folder(KEEP);
    return `${KEEP}\\${name}`;
  }

  /** Moves a registered object away and leaves its name free. */
  moveAway(rel: string, to: string): void {
    // Windows replaces an existing file at the new name, so that name must be free at every try too.
    const free = (): string | null => this.base.checkBeforeMutation(to) ?? (this.base.absent(to) ? null : 'the new name is taken');
    let why = '';
    const r = this.base.renameRegistered(rel, to, (_from, abs) => {
      try {
        this.base.change(rel, (from) => fs.renameSync(this.p.host(from), this.p.host(abs)), free);
      } catch (e) {
        if (e instanceof HarnessError) why = `: ${e.message}`;
        throw e;
      }
    });
    if (!r.ok) throw new HarnessError(`fixture move: ${r.reason}${why}`);
  }

  /** Locks a registered file against everybody. */
  lock(rel: string): () => void {
    return this.base.change(rel, (abs) => this.p.lock(this.p.host(abs)));
  }
  /** Keeps a registered file open the ordinary way. */
  hold(rel: string): () => void {
    return this.base.change(rel, (abs) => this.p.hold(this.p.host(abs)));
  }
  /** Marks a registered file for deletion at its last close. */
  deleteOnClose(rel: string): void {
    this.base.change(rel, (abs) => this.p.deleteOnClose(this.p.host(abs)));
  }

  /**
   * Sets or clears the read-only attribute of one registered file (A-049-02).
   * After the check by path the file is opened, and the attribute is changed
   * through that handle, only when the open file itself is the registered one
   * and has no second name. A file put there in between is never changed.
   */
  setReadOnly(rel: string, on: boolean): void {
    const want = this.base.find(rel)?.identity ?? null;
    this.base.change(rel, (abs) => {
      const fd = fs.openSync(this.p.host(abs), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const st = fs.fstatSync(fd, { bigint: true });
        if (!st.isFile() || st.nlink !== 1n || !sameIdentity(identityOfStats(st), want)) this.base.doubt(rel, 'the opened file is not the registered one, or has a second name');
        fs.fchmodSync(fd, on ? 0o444 : 0o666);
      } finally {
        fs.closeSync(fd);
      }
    });
  }

  isReadOnly(rel: string): boolean {
    try {
      const st = fs.lstatSync(this.host(rel));
      return st.isFile() && (st.mode & 0o222) === 0;
    } catch {
      return false;
    }
  }

  text(rel: string): string | null {
    try {
      return fs.readFileSync(this.host(rel), 'utf8');
    } catch {
      return null;
    }
  }

  names(rel: string): string[] {
    return this.p.fs.readdir(this.abs(rel)).sort();
  }

  /** What an operator does with a kept folder: remove it by hand, then acknowledge it. */
  async clearByHand(id: string): Promise<string | null> {
    const why = this.base.removeOwn(folderRel(id), this.p.removePorts);
    if (why !== null) return why;
    const w = this.registry.getAttempt(id)?.workdir;
    if (w === null || w === undefined || w.removed || w.acknowledged) return null;
    const a = await this.folders.acknowledge(id, 'removed by the verification suite');
    return a.ok ? null : a.reason;
  }

  /**
   * Between independent parts of a case: true when launches are allowed again.
   * After a failed claim the kept folders are cleared as an operator would.
   */
  async ready(): Promise<boolean> {
    if ((await this.folders.status()).blocker === null) return true;
    for (const k of (await this.folders.status()).kept) await this.clearByHand(k.attemptId);
    return (await this.folders.status()).blocker === null;
  }

  // ------------------------------------------------------------ a crashing process

  /** Starts a second process that runs one attempt and stops, waiting to be ended, at a named point. */
  async crash(mode: CrashRequest['mode'], evidence: string): Promise<CrashChild> {
    const req: CrashRequest = { runDir: this.#o.runDir, token: this.#o.token, mode, base: this.base.snapshot(), platform: this.p.child.spec, journal: this.#o.journal, runId: this.runId, evidence };
    const child = spawn(process.execPath, [this.p.child.script, JSON.stringify(req)], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true });
    let over = false;
    const exited = new Promise<void>((r) => child.once('exit', () => ((over = true), r())));
    currentLedger().track(childProcessTracked(`crash child (${mode})`, child, exited, () => over));
    let buf = '';
    const said: CrashLine[] = [];
    const made: { rel: string; kind: 'dir' | 'file'; identity: NonNullable<ReturnType<typeof parseIdentityText>> }[] = [];
    child.stdout.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      for (let i = buf.indexOf('\n'); i !== -1; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const ev = parseEvidenceLine(line);
        // Registered at once: whatever this process made is accounted for before anything else happens.
        if (ev !== null && ev.kind !== 'helper-dir') made.push({ rel: ev.rel, kind: ev.kind, identity: ev.identity });
        else if (line.startsWith('{"id"') || line.startsWith('{"refused"')) said.push(JSON.parse(line) as CrashLine);
      }
    });
    let errors = '';
    child.stderr.on('data', (d: Buffer) => (errors = (errors + d.toString('utf8')).slice(0, 2_000)));
    await this.until(() => over || said.length > 0);
    const at = said[0];
    const kill = async (): Promise<boolean> => {
      child.kill(); // this run's own handle
      return this.until(() => over);
    };
    const adopt = (id: string): void => {
      for (const m of made) this.base.adoptMade(m.rel, m.kind, { kind: 'child-record', identity: m.identity });
      this.adoptProvided(folderRel(id), evidence);
    };
    if (at === undefined || at.at !== mode) {
      if (await kill()) adopt(path.win32.basename(made.find((m) => m.rel.startsWith(`${ATTEMPTS}\\a-`))?.rel ?? '').slice(2));
      throw new HarnessError(`the crash child did not reach its point (${at?.refused ?? (errors.split('\n').find((l) => /Error/.test(l)) ?? 'no line').slice(0, 200)})`);
    }
    return { line: at, kill, adopt: () => adopt(at.id) };
  }

  /** Watches a process that a second process of this run started; only observed, never ended here. Its creation time; null when it is not running. */
  async track(role: string, pid: number): Promise<string | null> {
    const { created } = await this.p.look(pid);
    if (created === null) return null;
    currentLedger().track(
      oracleTracked(role, pid, created, {
        query: async (x) => {
          const l = await this.p.look(x);
          return l.state === 'alive' ? { kind: 'process', creationTime: l.created ?? '0' } : l.state === 'ended' ? { kind: 'no-process' } : { kind: 'error', code: 'query' };
        },
      }),
    );
    return created;
  }
}

export interface CrashLine {
  id: string;
  at?: CrashRequest['mode'];
  refused?: string;
  launcherPid?: number;
  providerPid?: number;
}
export interface CrashChild {
  line: CrashLine;
  kill(): Promise<boolean>;
  adopt(): void;
}

/** The harness's own evidence that every process of an attempt has ended; null when it has none. */
export function processesEnded(r: AttemptResult, registry: AttemptRegistry): string | null {
  if (r.attemptId !== null && registry.unresolved().some((u) => u.attemptId === r.attemptId)) return null;
  if (!r.dispatched) return 'no process was started';
  const c = r.diagnostics.containment;
  return c?.basis === 'job-empty' && r.diagnostics.termination?.status === 'contained' ? 'the job was reported empty and the launcher exited' : null;
}

function attemptTracked(ended: Promise<void>, how: () => string | null): TrackedProcess {
  return {
    role: 'attempt (launcher and provider)',
    waitEnded: async (ms) => {
      const over = await Promise.race([ended.then(() => true), new Promise<false>((r) => void setTimeout(() => r(false), ms).unref())]);
      if (!over) return { state: 'alive', how: 'the attempt has not returned' };
      const h = how();
      return h === null ? { state: 'unknown', how: 'the harness could not prove that every process ended' } : { state: 'ended', how: h };
    },
    terminate: async () => void stopAllAttempts(),
  };
}

/**
 * Node wrapper for the native work-root creation helper (Assignment
 * 005B.3C, step S3.2; E-12 option A; proposal sections 4.3, 4.4, 9.2 and
 * 23; protocol: native/win-workroot-helper/PROTOCOL.md).
 *
 * This is the only module in src/workroot/ that touches the file system or
 * starts a process, and it does exactly two things:
 *
 *   1. verifies a helper binary before C1: it exists at a fixed absolute
 *      path inside the repository (never found through PATH), it is a
 *      regular file (not a link), and its SHA-256 equals the pin of the
 *      expected variant. The production and test-variant pins are separate;
 *      each variant's verifier names the other's hash as a substitution;
 *   2. starts a verified helper for one target with the go-handshake:
 *      non-detached, standard input/output/error as pipes, no shell, the
 *      exact command line `"<helper>" create "<target>"` (test variant:
 *      plus a fixed descriptor and fault name), a minimal environment, and
 *      a HelperSession that enforces the line rules of protocol 2.
 *
 * Since 009B (S4) the only production user is production.ts, behind
 * `npm run workroot`; the readiness tool never uses it (005B.3D). Nothing here runs on the cloud host except
 * with an injected spawn function in tests: a Windows binary is never
 * executed in the cloud, and no emulator is used.
 *
 * Remaining replacement window (residual R-H2, documented in
 * native/win-workroot-helper/README.md): the file is hashed, then started
 * by path. A process that can write to the repository folder (Eric's own
 * account or an administrator, outside the threat model) could swap the
 * file between the hash and CreateProcess. The wrapper narrows the window
 * by hashing again immediately before spawning and by requiring the
 * started helper to report the expected variant and protocol version; it
 * cannot close it without opening the image itself.
 */
import { type ChildProcess, spawn as nodeSpawn, type SpawnOptions } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lexicalCheck } from '../readiness/work-root.ts';
import { AUTH_SEND_TIMEOUT_MS, EXIT_NOT_STARTED, EXIT_SIGNALLED, HELPER_LINE_MAX_BYTES, HELPER_STDOUT_MAX_BYTES, type HelperLauncher, type HelperSession, type HelperVariant, type OutputCompletion, parseReady, type ReadLine, readyContradiction, type SendGo, type WaitExit } from './helper-protocol.ts';

/** SHA-256 of native/win-workroot-helper/bin/boardroom-workroot.exe (production). */
export const PINNED_WORKROOT_HELPER_SHA256 = 'b3c3bc096e9c416b3ba1a7f62e850f5181f9e4c2d0e221f2b2d58f51f8ee4768';
/** SHA-256 of test/fixtures/win-workroot-helper/boardroom-workroot-testvariant.exe (test only). */
export const PINNED_WORKROOT_TESTVARIANT_SHA256 = 'd3feebed9e15dec8c4ae027ad4550c00e23e76148f817609ed713af45a425e34';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PRODUCTION_HELPER_PATH = path.join(REPO_ROOT, 'native', 'win-workroot-helper', 'bin', 'boardroom-workroot.exe');
export const TEST_VARIANT_HELPER_PATH = path.join(REPO_ROOT, 'test', 'fixtures', 'win-workroot-helper', 'boardroom-workroot-testvariant.exe');
/** The helper is about 20 KB; anything above this is not the helper. */
export const MAX_HELPER_BYTES = 1024 * 1024;

export interface HelperBinarySpec {
  readonly variant: HelperVariant;
  readonly path: string;
  readonly sha256: string;
}
export const PRODUCTION_HELPER: HelperBinarySpec = Object.freeze({ variant: 'production', path: PRODUCTION_HELPER_PATH, sha256: PINNED_WORKROOT_HELPER_SHA256 });
export const TEST_VARIANT_HELPER: HelperBinarySpec = Object.freeze({ variant: 'test', path: TEST_VARIANT_HELPER_PATH, sha256: PINNED_WORKROOT_TESTVARIANT_SHA256 });

export type HelperBinaryRefusal =
  | 'helper-pin-not-for-variant'
  | 'helper-path-not-absolute'
  | 'helper-missing'
  | 'helper-not-regular-file'
  | 'helper-too-large'
  | 'helper-unreadable'
  | 'helper-test-variant-under-production-pin'
  | 'helper-production-binary-as-test-variant'
  | 'helper-hash-mismatch';

/** File access for verification (injected in tests; the default uses node:fs). */
export interface BinaryIo {
  /** lstat without following links; null when absent. */
  lstat(p: string): { kind: 'file' | 'link' | 'other'; size: number } | null;
  read(p: string): Uint8Array;
}
export const NODE_BINARY_IO: BinaryIo = {
  lstat(p) {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(p);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR') return null;
      throw e;
    }
    return { kind: st.isSymbolicLink() ? 'link' : st.isFile() ? 'file' : 'other', size: st.size };
  },
  read: (p) => fs.readFileSync(p),
};

const VERIFIED = Symbol('verified-helper');
/** A helper binary whose hash matched its variant's pin. Only verifyHelperBinary creates one. */
export interface VerifiedHelper {
  readonly variant: HelperVariant;
  readonly path: string;
  readonly sha256: string;
  readonly [VERIFIED]: true;
}

export type HelperVerification = { ok: true; helper: VerifiedHelper } | { ok: false; reason: HelperBinaryRefusal; sha256: string | null };

/**
 * Verifies a helper binary against its variant's independent pin
 * (S3-L35). Refuses before C1: missing, not a regular file, too large,
 * unreadable, a hash other than the pin, the test variant offered under
 * the production pin, the production binary offered as the test variant,
 * and a specification whose pin is not its variant's.
 */
export function verifyHelperBinary(spec: HelperBinarySpec, io: BinaryIo = NODE_BINARY_IO): HelperVerification {
  const own = spec.variant === 'production' ? PINNED_WORKROOT_HELPER_SHA256 : PINNED_WORKROOT_TESTVARIANT_SHA256;
  if (spec.sha256 !== own) return { ok: false, reason: 'helper-pin-not-for-variant', sha256: null };
  if (!path.isAbsolute(spec.path) || path.normalize(spec.path) !== spec.path || spec.path.includes('"')) return { ok: false, reason: 'helper-path-not-absolute', sha256: null };
  let st: ReturnType<BinaryIo['lstat']>;
  try {
    st = io.lstat(spec.path);
  } catch {
    return { ok: false, reason: 'helper-unreadable', sha256: null };
  }
  if (st === null) return { ok: false, reason: 'helper-missing', sha256: null };
  if (st.kind !== 'file') return { ok: false, reason: 'helper-not-regular-file', sha256: null };
  if (st.size > MAX_HELPER_BYTES) return { ok: false, reason: 'helper-too-large', sha256: null };
  let bytes: Uint8Array;
  try {
    bytes = io.read(spec.path);
  } catch {
    return { ok: false, reason: 'helper-unreadable', sha256: null };
  }
  if (bytes.length > MAX_HELPER_BYTES) return { ok: false, reason: 'helper-too-large', sha256: null };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (spec.variant === 'production' && sha256 === PINNED_WORKROOT_TESTVARIANT_SHA256) return { ok: false, reason: 'helper-test-variant-under-production-pin', sha256 };
  if (spec.variant === 'test' && sha256 === PINNED_WORKROOT_HELPER_SHA256) return { ok: false, reason: 'helper-production-binary-as-test-variant', sha256 };
  if (sha256 !== spec.sha256) return { ok: false, reason: 'helper-hash-mismatch', sha256 };
  return { ok: true, helper: Object.freeze({ variant: spec.variant, path: spec.path, sha256, [VERIFIED]: true as const }) };
}

/** The C0 observation for the creation routine: a refusal here stops before C1 (S3-L02, S3-L35). */
export function c0HelperObservation(v: HelperVerification): { helper: 'pinned' | 'missing' | 'hash-mismatch'; helperSha256Prefix: string } {
  if (v.ok) return { helper: 'pinned', helperSha256Prefix: v.helper.sha256.slice(0, 16) };
  return { helper: v.reason === 'helper-missing' ? 'missing' : 'hash-mismatch', helperSha256Prefix: (v.sha256 ?? '0'.repeat(64)).slice(0, 16) };
}

// ---------------------------------------------------------------- test variant arguments (fixed lists)

export const TEST_DESCRIPTORS = ['private', 'extra-users-read', 'not-protected', 'null-dacl', 'empty-dacl', 'deny-user-ea', 'owner-rights', 'no-user-entry'] as const;
export const TEST_FAULTS = ['none', 'exit-after-create', 'pause-after-pin', 'bad-output', 'signal-after-pin'] as const;
/**
 * Test-variant arguments: a descriptor and a fault from the fixed lists,
 * and nothing else. 005B.3F.2 (design R): there is deliberately no field
 * that names a fixture root. The root is the Local application data folder
 * of the environment the wrapper is given (LOCALAPPDATA), and the helper
 * natively requires that value to equal the known-folder API's answer, so
 * a caller can neither pick an arbitrary anchor here nor through the
 * helper's environment. An object with any other key is refused.
 */
export interface TestVariantOptions {
  descriptor: (typeof TEST_DESCRIPTORS)[number];
  fault: (typeof TEST_FAULTS)[number];
}
const TEST_OPTION_KEYS = ['descriptor', 'fault'] as const;

/** The three design R target shapes (005B.3F.2; plan 005B.3F.1A section 1.4). */
export type FixtureTargetShape = 'container' | 'base' | 'leaf';
/** Container and case-base random parts: exactly 24 of [A-Za-z0-9_-] (144 bits). */
export const FIXTURE_RANDOM = /^[A-Za-z0-9_-]{24}$/;
export const FIXTURE_CONTAINER_PREFIX = 'br-s3-';
export const FIXTURE_BASE_PREFIX = 'b-';
const FIXTURE_LEAF = /^[A-Za-z0-9_-]{1,32}$/;

/** <local> as the native rule accepts it: X:\..., no trailing separator, no empty, "." or ".." component, no / " : or control character after the drive. */
export function fixtureLocalOk(local: string): boolean {
  if (local.length < 4 || local.length > 259 || !/^[A-Za-z]:\\/.test(local) || local.endsWith('\\')) return false;
  const rest = local.slice(3);
  if (/[\u0000-\u001f/":]/.test(rest)) return false;
  return rest.split('\\').every((c) => c !== '' && c !== '.' && c !== '..');
}

/**
 * Node mirror of the test variant's native boundary (hp_fixture_shape):
 * the shape of a target under <local>, or null. ASCII letters of <local>
 * compare case-insensitively, everything else exactly.
 */
export function fixtureTargetShape(local: string, target: string): FixtureTargetShape | null {
  if (!fixtureLocalOk(local) || target.length <= local.length + 1) return null;
  const fold = (x: string): string => x.replace(/[a-z]/g, (c) => c.toUpperCase());
  if (fold(target.slice(0, local.length)) !== fold(local) || target[local.length] !== '\\') return null;
  const parts = target.slice(local.length + 1).split('\\');
  const c = parts[0]!;
  if (!c.startsWith(FIXTURE_CONTAINER_PREFIX) || !FIXTURE_RANDOM.test(c.slice(FIXTURE_CONTAINER_PREFIX.length))) return null;
  if (parts.length === 1) return 'container';
  const b = parts[1]!;
  if (!b.startsWith(FIXTURE_BASE_PREFIX) || !FIXTURE_RANDOM.test(b.slice(FIXTURE_BASE_PREFIX.length))) return null;
  if (parts.length === 2) return 'base';
  return parts.length === 3 && FIXTURE_LEAF.test(parts[2]!) ? 'leaf' : null;
}

/** Node mirror of hp_fixture_descriptor_ok: container and base private only; never the null DACL. */
export function fixtureDescriptorOk(shape: FixtureTargetShape, descriptor: string): boolean {
  if (!(TEST_DESCRIPTORS as readonly string[]).includes(descriptor) || descriptor === 'null-dacl') return false;
  return shape === 'leaf' || descriptor === 'private';
}

/** LOCALAPPDATA of an environment record (names compare case-insensitively, as on Windows). */
function localOf(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const k = Object.keys(env).find((x) => x.toUpperCase() === 'LOCALAPPDATA');
  return k === undefined ? undefined : env[k];
}

// ---------------------------------------------------------------- command line and spawn options

export interface HelperSpawnSpec {
  file: string;
  args: string[];
  options: SpawnOptions & { argv0: string; windowsVerbatimArguments: true; shell: false; detached: false; windowsHide: true; stdio: ['pipe', 'pipe', 'pipe'] };
  /** The full command line the helper receives (libuv joins argv0 and args with one space when windowsVerbatimArguments is set). */
  commandLine: string;
  /** Lines the helper may write: 2, or 3 for the test variant's `signal-after-pin` fault, which adds one `pinned` line (008D). */
  maxLines: 2 | 3;
}
export type SpawnSpecResult =
  | { ok: true; spec: HelperSpawnSpec }
  | { ok: false; reason: 'target-not-lexically-valid' | 'test-options-for-production' | 'test-options-missing' | 'test-option-unknown' | 'target-outside-fixture-base' | 'fixture-local-unavailable' | 'fixture-descriptor-not-allowed' };

/**
 * The exact process start for one target. No shell, no PATH lookup (the
 * file is the verified absolute path), no detached process, verbatim
 * arguments so the helper's strict tokenizer sees exactly this shape.
 */
export function buildHelperSpawn(helper: VerifiedHelper, target: string, env: Readonly<Record<string, string | undefined>>, test?: TestVariantOptions): SpawnSpecResult {
  const lex = lexicalCheck(target, 'win32');
  if (!lex.ok || target.includes('"')) return { ok: false, reason: 'target-not-lexically-valid' };
  const args = ['create', `"${target}"`];
  const childEnv: Record<string, string> = {};
  if (typeof env.SystemRoot === 'string') childEnv.SystemRoot = env.SystemRoot;
  if (helper.variant === 'production') {
    if (test !== undefined) return { ok: false, reason: 'test-options-for-production' };
  } else {
    if (test === undefined) return { ok: false, reason: 'test-options-missing' };
    if (Object.keys(test).some((k) => !(TEST_OPTION_KEYS as readonly string[]).includes(k))) return { ok: false, reason: 'test-option-unknown' };
    if (!(TEST_DESCRIPTORS as readonly string[]).includes(test.descriptor) || !(TEST_FAULTS as readonly string[]).includes(test.fault)) return { ok: false, reason: 'test-option-unknown' };
    // 005B.3F.2 (design R): the root is this environment's LOCALAPPDATA, never a caller-chosen folder; the helper
    // natively requires it to equal the known-folder API's answer.
    const local = localOf(env);
    if (local === undefined || !fixtureLocalOk(local)) return { ok: false, reason: 'fixture-local-unavailable' };
    const shape = fixtureTargetShape(local, target);
    if (shape === null) return { ok: false, reason: 'target-outside-fixture-base' };
    if (!fixtureDescriptorOk(shape, test.descriptor)) return { ok: false, reason: 'fixture-descriptor-not-allowed' };
    args.push(test.descriptor, test.fault);
    childEnv.LOCALAPPDATA = local;
  }
  const argv0 = `"${helper.path}"`;
  return {
    ok: true,
    spec: {
      file: helper.path,
      args,
      options: { argv0, windowsVerbatimArguments: true, shell: false, detached: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: path.dirname(helper.path), env: childEnv },
      commandLine: [argv0, ...args].join(' '),
      maxLines: helper.variant === 'test' && test?.fault === 'signal-after-pin' ? 3 : 2,
    },
  };
}

// ---------------------------------------------------------------- the session

type Waiter = () => void;

/** Lifecycle of one output stream (A-023-02). */
interface StreamState {
  ended: boolean;
  closed: boolean;
}

/**
 * One helper process, read under protocol 2's line rules (S3-L14):
 * printable ASCII lines of at most 4096 bytes ending in a line feed, at
 * most two of them (three only for the test variant's signal-after-pin
 * fault, 008D), nothing on standard error, the first one the ready
 * line of the expected variant naming the started process.
 *
 * Output completion is tracked separately from the process exit
 * (A-023-02): both streams must end and close without error, standard
 * error must stay empty and no line may be left unread. The first
 * violation is kept and reported by both readLine and completion.
 */
export class NativeHelperSession implements HelperSession {
  readonly spawnedPid: number | null;
  private readonly child: ChildProcess | null;
  private readonly queue: ReadLine[] = [];
  private partial: Buffer = Buffer.alloc(0);
  private total = 0;
  private lineCount = 0;
  private ended = false;
  private violation: string | null = null;
  private exitCode: number | null = null;
  private goSent = false;
  private readonly out: StreamState = { ended: false, closed: false };
  private readonly err: StreamState = { ended: false, closed: false };
  private readonly waiters = new Set<Waiter>();
  private readonly expect: { variant: HelperVariant; spawnCalledMs: number; maxLines?: 2 | 3 };
  private readonly now: () => number;

  constructor(child: ChildProcess | null, expect: { variant: HelperVariant; spawnCalledMs: number; maxLines?: 2 | 3 }, now: () => number, notStartedDetail = 'spawn-failed') {
    this.child = child;
    this.expect = expect;
    this.now = now;
    this.spawnedPid = child !== null && typeof child.pid === 'number' && child.pid > 0 ? child.pid : null;
    if (child === null || this.spawnedPid === null) {
      this.fail(notStartedDetail);
      this.ended = true;
      this.exitCode = EXIT_NOT_STARTED;
      child?.on('error', () => undefined);
      return;
    }
    child.on('error', () => {
      // A spawn error after a process ID was assigned does not prove the process ended; only 'exit' does.
      this.fail('child-error');
    });
    child.on('exit', (code, signal) => {
      this.exitCode = typeof code === 'number' ? code : signal !== null ? EXIT_SIGNALLED : EXIT_SIGNALLED;
      this.notify();
    });
    child.stdin?.on('error', () => undefined); // reported through sendGo's own completion, never as success
    const stdout = child.stdout;
    const stderr = child.stderr;
    if (stdout === null || stdout === undefined) {
      this.fail('stdout-missing');
      this.ended = true;
    } else {
      stdout.on('data', (b: Buffer) => this.onStdout(b));
      stdout.on('end', () => this.onStdoutEnd());
      stdout.on('error', () => {
        this.fail('stdout-error');
        this.ended = true;
        this.notify();
      });
      stdout.on('close', () => {
        if (!this.out.ended) this.fail('stdout-closed-before-end');
        this.out.closed = true;
        this.ended = true;
        this.notify();
      });
    }
    if (stderr === null || stderr === undefined) {
      this.fail('stderr-missing');
    } else {
      stderr.on('data', () => this.fail('stderr-output'));
      stderr.on('end', () => {
        this.err.ended = true;
        this.notify();
      });
      stderr.on('error', () => this.fail('stderr-error'));
      stderr.on('close', () => {
        if (!this.err.ended) this.fail('stderr-closed-before-end');
        this.err.closed = true;
        this.notify();
      });
    }
  }

  private notify(): void {
    for (const w of [...this.waiters]) w();
  }

  private fail(detail: string): void {
    if (this.violation !== null) return; // one violation is enough; nothing after it is trusted
    this.violation = detail;
    this.queue.push({ kind: 'violation', detail });
    this.notify();
  }

  private onStdout(b: Buffer): void {
    if (this.violation !== null) return;
    this.total += b.length;
    if (this.total > HELPER_STDOUT_MAX_BYTES) {
      this.fail('stdout-too-large');
      return;
    }
    this.partial = Buffer.concat([this.partial, b]);
    for (let i = this.partial.indexOf(0x0a); i !== -1 && this.violation === null; i = this.partial.indexOf(0x0a)) {
      const raw = this.partial.subarray(0, i);
      this.partial = this.partial.subarray(i + 1);
      this.onLine(raw);
    }
    if (this.violation === null && this.partial.length > HELPER_LINE_MAX_BYTES) this.fail('line-too-long');
  }

  private onLine(raw: Buffer): void {
    if (raw.length > HELPER_LINE_MAX_BYTES) return this.fail('line-too-long');
    for (const c of raw) if (c < 0x20 || c > 0x7e) return this.fail('non-ascii-or-control');
    this.lineCount++;
    if (this.lineCount > (this.expect.maxLines ?? 2)) return this.fail('too-many-lines');
    const text = raw.toString('ascii');
    if (this.lineCount === 1) {
      // H2: the ready line must name this process, this variant, and a creation time inside the spawn window.
      const ready = parseReady(text);
      if (ready !== null) {
        const c = readyContradiction(ready, { variant: this.expect.variant, spawnedPid: this.spawnedPid, spawnCalledMs: this.expect.spawnCalledMs, readyReceivedMs: this.now() });
        if (c !== null) return this.fail(c);
      }
    }
    this.queue.push({ kind: 'line', text });
    this.notify();
  }

  private onStdoutEnd(): void {
    if (this.partial.length > 0) this.fail('unterminated-line');
    this.out.ended = true;
    this.ended = true;
    this.notify();
  }

  private wait(ready: () => boolean, timeoutMs: number): Promise<boolean> {
    if (ready()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const w: Waiter = () => {
        if (ready()) {
          clearTimeout(timer);
          this.waiters.delete(w);
          resolve(true);
        }
      };
      const timer = setTimeout(() => {
        this.waiters.delete(w);
        resolve(ready());
      }, timeoutMs);
      this.waiters.add(w);
    });
  }

  async readLine(timeoutMs: number): Promise<ReadLine> {
    await this.wait(() => this.queue.length > 0 || this.ended, timeoutMs);
    const next = this.queue.shift();
    if (next !== undefined) return next;
    return this.ended ? { kind: 'eof' } : { kind: 'timeout' };
  }

  /**
   * H4 (A-023-03): writes the one authorization frame and closes standard
   * input. 'sent' only when the write completed and the stream finished
   * (flushed to the pipe and ended) without error within the bound.
   */
  async sendGo(frame: string): Promise<SendGo> {
    if (this.goSent) return { kind: 'failed', detail: 'already-sent' };
    this.goSent = true; // at most one attempt, whatever its outcome
    if (this.child === null || this.spawnedPid === null) return { kind: 'failed', detail: 'not-started' };
    const stdin = this.child.stdin;
    if (stdin === null || stdin === undefined || stdin.destroyed || !stdin.writable) return { kind: 'failed', detail: 'stdin-unavailable' };
    return new Promise<SendGo>((resolve) => {
      let done = false;
      const finish = (r: SendGo): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };
      const timer = setTimeout(() => finish({ kind: 'failed', detail: 'stdin-timeout' }), AUTH_SEND_TIMEOUT_MS);
      stdin.once('error', () => finish({ kind: 'failed', detail: 'stdin-error' }));
      stdin.once('finish', () => finish({ kind: 'sent' })); // every byte handed to the pipe, then the pipe closed
      stdin.once('close', () => finish(stdin.writableFinished ? { kind: 'sent' } : { kind: 'failed', detail: 'stdin-closed' }));
      try {
        stdin.write(frame, 'ascii', (e) => {
          if (e) finish({ kind: 'failed', detail: 'stdin-error' });
        });
        stdin.end();
      } catch {
        finish({ kind: 'failed', detail: 'stdin-error' });
      }
    });
  }

  async closeInput(): Promise<void> {
    // destroy() closes the pipe handle, so the helper reads end of input without a frame (H5).
    this.child?.stdin?.destroy();
  }

  async waitExit(timeoutMs: number): Promise<WaitExit> {
    await this.wait(() => this.exitCode !== null, timeoutMs);
    return this.exitCode !== null ? { kind: 'exited', code: this.exitCode } : { kind: 'timeout' };
  }

  private streamsDone(): boolean {
    return this.out.ended && this.out.closed && this.err.ended && this.err.closed;
  }

  async completion(timeoutMs: number): Promise<OutputCompletion> {
    await this.wait(() => this.violation !== null || (this.streamsDone() && this.exitCode !== null), timeoutMs);
    if (this.violation !== null) return { kind: 'violation', detail: this.violation };
    if (this.queue.length > 0) return { kind: 'violation', detail: 'unexpected-output' };
    if (this.exitCode === null) return { kind: 'unresolved', detail: 'exit-not-observed' };
    const open: string[] = [];
    if (!this.out.ended) open.push('stdout-not-ended');
    else if (!this.out.closed) open.push('stdout-not-closed');
    if (!this.err.ended) open.push('stderr-not-ended');
    else if (!this.err.closed) open.push('stderr-not-closed');
    return open.length === 0 ? { kind: 'clean' } : { kind: 'unresolved', detail: open.join(',') };
  }

  async terminate(): Promise<void> {
    if (this.child !== null && this.spawnedPid !== null && this.exitCode === null) this.child.kill();
  }
}

// ---------------------------------------------------------------- launchers

export type SpawnFunction = (file: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface LauncherDeps {
  /** Tests only: replaces child_process.spawn (the cloud never starts a Windows binary). */
  spawn?: SpawnFunction;
  io?: BinaryIo;
  now?: () => number;
}

/** Starts the verified helper for one fixed target. Re-verifies the binary immediately before every start. */
export class NativeHelperLauncher implements HelperLauncher {
  private readonly helper: VerifiedHelper;
  private readonly spec: HelperSpawnSpec;
  private readonly deps: Required<LauncherDeps>;
  constructor(helper: VerifiedHelper, spec: HelperSpawnSpec, deps: LauncherDeps = {}) {
    this.helper = helper;
    this.spec = spec;
    this.deps = { spawn: deps.spawn ?? nodeSpawn, io: deps.io ?? NODE_BINARY_IO, now: deps.now ?? Date.now };
  }
  async spawn(): Promise<HelperSession> {
    const again = verifyHelperBinary({ variant: this.helper.variant, path: this.helper.path, sha256: this.helper.variant === 'production' ? PINNED_WORKROOT_HELPER_SHA256 : PINNED_WORKROOT_TESTVARIANT_SHA256 }, this.deps.io);
    const expect = { variant: this.helper.variant, spawnCalledMs: this.deps.now(), maxLines: this.spec.maxLines };
    if (!again.ok) return new NativeHelperSession(null, expect, this.deps.now, `binary-changed: ${again.reason}`);
    let child: ChildProcess;
    try {
      child = this.deps.spawn(this.spec.file, this.spec.args, this.spec.options);
    } catch {
      return new NativeHelperSession(null, expect, this.deps.now, 'spawn-failed');
    }
    return new NativeHelperSession(child, expect, this.deps.now);
  }
}

export type LauncherResult = { ok: true; launcher: NativeHelperLauncher; c0: ReturnType<typeof c0HelperObservation>; commandLine: string } | { ok: false; reason: HelperBinaryRefusal | Exclude<SpawnSpecResult, { ok: true }>['reason']; c0: ReturnType<typeof c0HelperObservation> };

/**
 * The production helper for one target. There is no parameter that can
 * select the test variant, a different binary or a different pin.
 */
export function createProductionHelperLauncher(target: string, env: Readonly<Record<string, string | undefined>>, deps: LauncherDeps = {}): LauncherResult {
  const v = verifyHelperBinary(PRODUCTION_HELPER, deps.io);
  const c0 = c0HelperObservation(v);
  if (!v.ok) return { ok: false, reason: v.reason, c0 };
  const s = buildHelperSpawn(v.helper, target, env);
  if (!s.ok) return { ok: false, reason: s.reason, c0 };
  return { ok: true, launcher: new NativeHelperLauncher(v.helper, s.spec, deps), c0, commandLine: s.spec.commandLine };
}

/** Tests only (S3.4 and later native fixture runs): the separately pinned test variant, design R fixture targets only (005B.3F.2; root: `env`'s LOCALAPPDATA). */
export function createTestVariantHelperLauncher(target: string, test: TestVariantOptions, env: Readonly<Record<string, string | undefined>>, deps: LauncherDeps = {}): LauncherResult {
  const v = verifyHelperBinary(TEST_VARIANT_HELPER, deps.io);
  const c0 = c0HelperObservation(v);
  if (!v.ok) return { ok: false, reason: v.reason, c0 };
  const s = buildHelperSpawn(v.helper, target, env, test);
  if (!s.ok) return { ok: false, reason: s.reason, c0 };
  return { ok: true, launcher: new NativeHelperLauncher(v.helper, s.spec, deps), c0, commandLine: s.spec.commandLine };
}

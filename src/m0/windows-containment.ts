/**
 * Windows process containment through the per-attempt Job Object launcher
 * (Assignment 004A; approved design 003A option B1; protocol in
 * native/win-job-launcher/PROTOCOL.md).
 *
 * This module never creates a process. It
 *   - decides whether containment is available (check 4b: Windows build,
 *     launcher file present, SHA-256 equal to the pinned value) before any
 *     reservation is made;
 *   - builds the launcher invocation (program, arguments, four pipes);
 *   - speaks the control-channel protocol on file descriptor 3 (strictly
 *     validated JSON lines from the launcher, one fixed "terminate" line to it).
 *
 * spawn-attempt.ts remains the only module that starts a process. On Windows
 * it starts the launcher and never the provider itself; the launcher creates
 * the provider inside a Job Object. There is no uncontained fallback: when
 * containment is unavailable or its setup fails, the attempt ends with the
 * existing outcome 'unsupported' and a reason code.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { buildWindowsCommandLine, MAX_WINDOWS_CMDLINE_UNITS } from './windows-cmdline.ts';

export const LAUNCHER_PROTOCOL = 1;
export const LAUNCHER_VERSION = '1.1.0';
export const LAUNCHER_FILE_NAME = 'boardroom-job-launcher.exe';
/**
 * SHA-256 of native/win-job-launcher/bin/boardroom-job-launcher.exe, built by
 * native/win-job-launcher/build.sh (see BUILD-INFO.md). Must equal bin/SHA256SUMS
 * (test T40 checks both). A launcher with any other hash is never started.
 */
export const PINNED_LAUNCHER_SHA256 = '85abf9ff63c85e26a24000ca05d5da261ecced9e2742c8a7dfa5d09fe4e30c09';
/** PROC_THREAD_ATTRIBUTE_JOB_LIST needs Windows 10 (build 10240) or later. */
export const MIN_WINDOWS_BUILD = 10_240;

export const CONTAINMENT_LIMITS = {
  /** Bound for the launcher's 'ready' or 'setup-failed' report. */
  readyTimeoutMs: 10_000,
  /** Bound for 'job-empty' / 'job-not-empty' after 'terminate' (the launcher's own bound is 5 s). */
  terminateTimeoutMs: 8_000,
  /** Bound for the launcher process to exit after it was ended through its handle. */
  launcherExitTimeoutMs: 5_000,
  /** Maximum length of one control message line, in bytes. */
  maxLineBytes: 1_024,
} as const;

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_LAUNCHER_PATH = path.resolve(here, '..', '..', 'native', 'win-job-launcher', 'bin', LAUNCHER_FILE_NAME);

export type LauncherVariant = 'production' | 'faults' | 'cloud-fake';

export interface ContainmentConfig {
  /** Absolute path of the launcher file whose SHA-256 is verified before every attempt. */
  launcherPath: string;
  expectedSha256: string;
  /** The variant the launcher must report in 'ready'. */
  expectedVariant: LauncherVariant;
  /**
   * TEST ONLY (cloud): run launcherPath through this program, for the
   * protocol-faithful fake launcher (test/fixtures/fake-launcher.mjs). Only
   * accepted with expectedVariant 'cloud-fake', and never on real Windows.
   */
  interpreter?: string;
  /** TEST ONLY: extra launcher arguments (fault-injection build: --fault <name>; fake launcher: --fake-mode <name>). */
  extraArgs?: readonly string[];
  /** TEST ONLY: replaces os.release() for the Windows build check. */
  osRelease?: string;
  readyTimeoutMs?: number;
  terminateTimeoutMs?: number;
}

export function defaultContainmentConfig(): ContainmentConfig {
  return { launcherPath: DEFAULT_LAUNCHER_PATH, expectedSha256: PINNED_LAUNCHER_SHA256, expectedVariant: 'production' };
}

export function sha256File(file: string): string {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Windows build number from an os.release() string such as "10.0.22631"; null when unreadable. */
export function windowsBuild(release: string): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(release);
  if (m === null) return null;
  const major = Number(m[1]);
  return major < 10 ? 0 : Number(m[3]);
}

export type Availability = { ok: true; sha256: string } | { ok: false; reason: string };

/**
 * Check 4b (before any reservation): containment must be possible, or the
 * attempt is refused with 'unsupported' and nothing is started.
 */
export function checkContainmentAvailable(cfg: ContainmentConfig, hostPlatform: NodeJS.Platform = process.platform): Availability {
  const build = windowsBuild(cfg.osRelease ?? os.release());
  if (build === null) return { ok: false, reason: 'windows-build-unreadable' };
  if (build < MIN_WINDOWS_BUILD) return { ok: false, reason: `windows-build-unsupported (${build} < ${MIN_WINDOWS_BUILD})` };
  if (cfg.interpreter !== undefined || cfg.expectedVariant === 'cloud-fake') {
    if (cfg.expectedVariant !== 'cloud-fake' || cfg.interpreter === undefined) return { ok: false, reason: 'launcher-config-invalid' };
    if (hostPlatform === 'win32') return { ok: false, reason: 'launcher-config-invalid (the cloud fake launcher is never used on Windows)' };
    if (!path.isAbsolute(cfg.interpreter)) return { ok: false, reason: 'launcher-config-invalid' };
  }
  if (!path.isAbsolute(cfg.launcherPath)) return { ok: false, reason: 'launcher-path-not-absolute' };
  let st: fs.Stats;
  try {
    st = fs.statSync(cfg.launcherPath);
  } catch {
    return { ok: false, reason: 'launcher-missing' };
  }
  if (!st.isFile()) return { ok: false, reason: 'launcher-missing' };
  let actual: string;
  try {
    actual = sha256File(cfg.launcherPath);
  } catch {
    return { ok: false, reason: 'launcher-unreadable' };
  }
  if (actual !== cfg.expectedSha256.toLowerCase()) return { ok: false, reason: 'launcher-hash-mismatch' };
  return { ok: true, sha256: actual };
}

export interface LauncherInvocation {
  file: string;
  args: string[];
  /** Standard handles plus the control channel (fd 3). */
  stdio: ['pipe', 'pipe', 'pipe', 'pipe'];
  /** Base name recorded in the launch log. */
  launcherBaseName: string;
}

function b64(text: string): string {
  return Buffer.from(text, 'utf16le').toString('base64url');
}

/** UUID-shaped attempt ids only (the launcher accepts [A-Za-z0-9-]{1,64}). */
const ATTEMPT_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Launcher program and arguments for one attempt. The provider's absolute
 * path and complete command line travel base64url-encoded (UTF-16LE), so the
 * launcher never parses or re-quotes provider arguments. Returns a refusal
 * reason instead when a limit is exceeded.
 */
export function buildLauncherInvocation(cfg: ContainmentConfig, providerExe: string, providerArgs: readonly string[], attemptId: string): LauncherInvocation | { refused: string } {
  if (!ATTEMPT_ID.test(attemptId)) return { refused: 'attempt id not representable' };
  const cmdline = buildWindowsCommandLine(providerExe, providerArgs);
  if (cmdline.length > MAX_WINDOWS_CMDLINE_UNITS) return { refused: 'provider command line too long' };
  const launcherArgs = ['--protocol', String(LAUNCHER_PROTOCOL), '--app', b64(providerExe), '--cmdline', b64(cmdline), '--attempt', attemptId, ...(cfg.extraArgs ?? [])];
  const file = cfg.interpreter ?? cfg.launcherPath;
  const args = cfg.interpreter !== undefined ? [cfg.launcherPath, ...launcherArgs] : launcherArgs;
  if (buildWindowsCommandLine(file, args).length > MAX_WINDOWS_CMDLINE_UNITS) return { refused: 'launcher command line too long' };
  return { file, args, stdio: ['pipe', 'pipe', 'pipe', 'pipe'], launcherBaseName: path.basename(cfg.launcherPath) };
}

// ---------------------------------------------------------------------------
// Control-channel messages (launcher -> Boardroom), strictly validated.
// ---------------------------------------------------------------------------

export interface ReadyMsg {
  t: 'ready';
  protocol: number;
  v: string;
  variant: string;
  attempt: string;
  pid: number;
  /** Provider creation time, Windows FILETIME (100 ns units since 1601), as a decimal string. */
  created: string;
  limits: string;
  inJob: boolean;
  launcherInJob: boolean;
}
export interface SetupFailedMsg {
  t: 'setup-failed';
  stage: string;
  win32: number;
  simulated: boolean;
}
export interface ExitedMsg {
  t: 'exited';
  code: number;
  active: number;
}
export interface TerminatingMsg {
  t: 'terminating';
  reason: string;
  active: number;
  pids: number[];
  pidsTotal: number | null;
  /** True only when every job member is listed (004A.3, C-1). */
  pidsComplete: boolean;
}
export interface JobEmptyMsg {
  t: 'job-empty';
  activeBefore: number;
  ms: number;
}
export interface JobNotEmptyMsg {
  t: 'job-not-empty';
  active: number;
  ms: number;
  /** Members still in the job at the bound, as the kernel lists them (004A.3, C-2). */
  pids: number[];
  pidsTotal: number | null;
  pidsComplete: boolean;
}
export interface ProtocolErrorMsg {
  t: 'protocol-error';
  detail: string;
}
export type LauncherMsg = ReadyMsg | SetupFailedMsg | ExitedMsg | TerminatingMsg | JobEmptyMsg | JobNotEmptyMsg | ProtocolErrorMsg;

const isU32 = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffff_ffff;
const isToken = (v: unknown, max = 64): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9._,-]+$/.test(v);
const hasOnly = (o: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(o).every((k) => keys.includes(k)) && keys.every((k) => k in o);

/**
 * A job member list (004A.3, C-1): at most 64 distinct valid PIDs; a null
 * total only with an incomplete list; a complete list holds exactly the
 * total. Anything else is malformed.
 */
function pidList(o: Record<string, unknown>): { pids: number[]; pidsTotal: number | null; pidsComplete: boolean } | null {
  const { pids, pidsTotal, pidsComplete } = o;
  if (!Array.isArray(pids) || pids.length > 64 || !pids.every((p) => isU32(p) && p > 0)) return null;
  if (new Set(pids).size !== pids.length) return null;
  if (typeof pidsComplete !== 'boolean') return null;
  if (pidsTotal === null) return pidsComplete || pids.length > 0 ? null : { pids: [], pidsTotal: null, pidsComplete: false };
  if (!isU32(pidsTotal)) return null;
  if (pidsComplete && pids.length !== pidsTotal) return null;
  return { pids: pids as number[], pidsTotal, pidsComplete };
}

/**
 * Parses and validates one line. Returns null for anything that is not
 * exactly one of the protocol messages (unknown type, missing or extra
 * fields, wrong types). The numeric 'created' field is kept as a string
 * because a FILETIME exceeds the exact integer range of a JavaScript number.
 */
export function parseLauncherLine(line: string): LauncherMsg | null {
  const createdMatch = /"created":(\d{1,20})[,}]/.exec(line);
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  switch (o.t) {
    case 'ready':
      if (!hasOnly(o, ['t', 'protocol', 'v', 'variant', 'attempt', 'pid', 'created', 'limits', 'inJob', 'launcherInJob'])) return null;
      if (!isU32(o.protocol) || !isToken(o.v) || !isToken(o.variant) || !isToken(o.attempt) || !isU32(o.pid) || o.pid === 0) return null;
      if (createdMatch === null || typeof o.created !== 'number' || !isToken(o.limits, 128) || typeof o.inJob !== 'boolean' || typeof o.launcherInJob !== 'boolean') return null;
      return { t: 'ready', protocol: o.protocol, v: o.v, variant: o.variant, attempt: o.attempt, pid: o.pid, created: createdMatch[1]!, limits: o.limits, inJob: o.inJob, launcherInJob: o.launcherInJob };
    case 'setup-failed':
      if (!hasOnly(o, ['t', 'stage', 'win32', 'simulated']) || !isToken(o.stage) || !isU32(o.win32) || typeof o.simulated !== 'boolean') return null;
      return { t: 'setup-failed', stage: o.stage, win32: o.win32, simulated: o.simulated };
    case 'exited':
      if (!hasOnly(o, ['t', 'code', 'active']) || !isU32(o.code) || !isU32(o.active)) return null;
      return { t: 'exited', code: o.code, active: o.active };
    case 'terminating':
    {
      if (!hasOnly(o, ['t', 'reason', 'active', 'pids', 'pidsTotal', 'pidsComplete']) || !isToken(o.reason) || !isU32(o.active)) return null;
      const list = pidList(o);
      if (list === null) return null;
      return { t: 'terminating', reason: o.reason, active: o.active, ...list };
    }
    case 'job-empty':
      if (!hasOnly(o, ['t', 'activeBefore', 'ms']) || !isU32(o.activeBefore) || !isU32(o.ms)) return null;
      return { t: 'job-empty', activeBefore: o.activeBefore, ms: o.ms };
    case 'job-not-empty':
    {
      if (!hasOnly(o, ['t', 'active', 'ms', 'pids', 'pidsTotal', 'pidsComplete']) || !isU32(o.active) || o.active === 0 || !isU32(o.ms)) return null;
      const list = pidList(o);
      if (list === null) return null;
      return { t: 'job-not-empty', active: o.active, ms: o.ms, ...list };
    }
    case 'protocol-error':
      if (!hasOnly(o, ['t', 'detail']) || !isToken(o.detail)) return null;
      return { t: 'protocol-error', detail: o.detail };
    default:
      return null;
  }
}

export type TerminateReason = 'cancelled' | 'timed_out' | 'attempt-end' | 'shutdown';

/**
 * Client side of the control channel. Bytes are split into lines of at most
 * CONTAINMENT_LIMITS.maxLineBytes; a longer line, invalid UTF-8 framing or
 * any message that fails validation makes the channel 'violated' (the caller
 * then ends the launcher through its handle: fail closed). 'terminate' is
 * sent at most once.
 */
export class LauncherChannel {
  readonly messages: { at: string; msg: LauncherMsg }[] = [];
  #buf = Buffer.alloc(0);
  #ended = false;
  #violation: string | null = null;
  #terminateSent: TerminateReason | null = null;
  #terminateSentAt: string | null = null;
  #waiters: (() => void)[] = [];
  readonly #out: Writable | null;
  readonly #onMessage: ((m: LauncherMsg) => void) | undefined;

  constructor(stream: (Readable & Writable) | Readable | Writable | null | undefined, onMessage?: (m: LauncherMsg) => void) {
    this.#onMessage = onMessage;
    const s = stream as (Readable & Writable) | null | undefined;
    this.#out = s ?? null;
    if (s === null || s === undefined) {
      this.#ended = true;
      this.#violation = 'no control channel';
      return;
    }
    s.on('data', (chunk: Buffer) => this.#onData(chunk));
    s.on('end', () => this.#end());
    s.on('close', () => this.#end());
    s.on('error', () => this.#end());
  }

  #notify(): void {
    const w = this.#waiters;
    this.#waiters = [];
    for (const f of w) f();
  }

  #end(): void {
    if (this.#ended) return;
    this.#ended = true;
    if (this.#buf.length > 0 && this.#violation === null) this.#violation = 'incomplete final message';
    this.#notify();
  }

  #onData(chunk: Buffer): void {
    if (this.#violation !== null) return;
    this.#buf = Buffer.concat([this.#buf, chunk]);
    for (;;) {
      const nl = this.#buf.indexOf(0x0a);
      if (nl < 0) {
        if (this.#buf.length > CONTAINMENT_LIMITS.maxLineBytes) this.#violate('message exceeds the line limit');
        break;
      }
      if (nl > CONTAINMENT_LIMITS.maxLineBytes) {
        this.#violate('message exceeds the line limit');
        break;
      }
      let line = this.#buf.subarray(0, nl).toString('utf8');
      this.#buf = this.#buf.subarray(nl + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      const msg = parseLauncherLine(line);
      if (msg === null) {
        this.#violate('malformed or unknown message');
        break;
      }
      this.messages.push({ at: new Date().toISOString(), msg });
      this.#onMessage?.(msg);
    }
    this.#notify();
  }

  #violate(reason: string): void {
    this.#violation = reason;
    this.#buf = Buffer.alloc(0);
  }

  get violation(): string | null {
    return this.#violation;
  }

  get ended(): boolean {
    return this.#ended;
  }

  get terminateSent(): TerminateReason | null {
    return this.#terminateSent;
  }

  get terminateSentAt(): string | null {
    return this.#terminateSentAt;
  }

  find<T extends LauncherMsg['t']>(t: T): Extract<LauncherMsg, { t: T }> | undefined {
    return this.messages.find((m) => m.msg.t === t)?.msg as Extract<LauncherMsg, { t: T }> | undefined;
  }

  findAt(t: LauncherMsg['t']): string | null {
    return this.messages.find((m) => m.msg.t === t)?.at ?? null;
  }

  /**
   * Resolves when `pick` returns a value, the channel ends or is violated,
   * or the bound passes (null).
   */
  waitFor<T>(pick: () => T | undefined, timeoutMs: number): Promise<T | null> {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => finish(null), timeoutMs);
      const finish = (v: T | null): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      };
      const check = (): void => {
        const v = pick();
        if (v !== undefined) return finish(v);
        if (this.#ended || this.#violation !== null) return finish(null);
        this.#waiters.push(check);
      };
      check();
    });
  }

  /** Sends the single terminate message. Returns false when already sent or the channel is gone. */
  sendTerminate(reason: TerminateReason): boolean {
    if (this.#terminateSent !== null || this.#out === null || this.#ended) return false;
    this.#terminateSent = reason;
    this.#terminateSentAt = new Date().toISOString();
    try {
      this.#out.write(`{"t":"terminate","reason":"${reason}"}\n`);
      return true;
    } catch {
      return false;
    }
  }

  /** Closes Boardroom's end: the launcher treats end-of-file as terminate. */
  close(): void {
    try {
      this.#out?.end();
    } catch {
      /* already closed */
    }
  }
}

/** Evidence of one contained attempt, recorded in the result diagnostics. */
export interface ContainmentEvidence {
  mechanism: 'windows-job-object';
  launcherVariant: string | null;
  /**
   * The launcher file's full SHA-256 matched the pinned value before launch
   * (check 4b). Only a 16-character prefix is recorded here (004A.3, C-5): a
   * full 64-character digest in results is indistinguishable from a secret
   * to the credential scanner, which stays unchanged.
   */
  launcherHashVerified: boolean;
  launcherSha256Prefix: string;
  launcherPid: number | null;
  providerPid: number | null;
  /** Provider creation time as Windows FILETIME (decimal string), from the launcher. */
  providerCreatedFiletime: string | null;
  limits: string | null;
  providerInJob: boolean | null;
  launcherInJob: boolean | null;
  setupFailedStage: string | null;
  setupFailedWin32: number | null;
  /** Job members reported by the launcher just before termination (at most 64 PIDs). */
  jobMembersAtTermination: number[];
  jobMembersTotal: number | null;
  /** The termination member list was complete (every member listed). */
  jobMembersComplete: boolean | null;
  /** job-not-empty: members still present at the launcher's bound (C-2). */
  remainingMembers: number[];
  remainingMembersTotal: number | null;
  remainingMembersComplete: boolean | null;
  activeAtProviderExit: number | null;
  terminateReason: string | null;
  /**
   * job-empty: the launcher confirmed the kernel's live count reached zero.
   * kill-on-close: the launcher ended (it held the only job handle), so the
   *   kernel terminated every job member; members are not individually confirmed.
   * job-not-empty: the count did not reach zero within the launcher's bound.
   * protocol-violation: the launcher sent something outside the protocol
   *   (004A.3, C-3). Boardroom ended it, so kill-on-close applies, but the
   *   evidence is not trusted: status unknown, unresolved work.
   * none: no containment evidence.
   */
  basis: 'job-empty' | 'kill-on-close' | 'job-not-empty' | 'protocol-violation' | 'none';
  jobEmptyMs: number | null;
  protocolViolation: string | null;
  messages: string[];
}

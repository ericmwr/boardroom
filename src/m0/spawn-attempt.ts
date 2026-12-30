/**
 * The single launch path (proposal 7.2; tests T2 to T6, T9 to T18, T23).
 *
 * Order of checks, all before any process is created:
 *   1. input bounds            -> rejected_input
 *   2. billing guard           -> blocked_billing
 *   3. executable resolved     -> unavailable
 *   4. execution policy        -> unsupported (the fake provider, or under
 *      011A the one approved command, which also needs attempt isolation)
 *   5. registry reservation    -> rejected_duplicate / blocked_unresolved_work /
 *                                 budget_exhausted / run_paused
 *   4b. Windows only (004A): containment available -> unsupported
 *      (launcher present, SHA-256 pinned, Windows 10 or later)
 *   4c. With attempt isolation (010B, ADR-007 section 9): the work root is
 *      verified now and no earlier folder blocks -> blocked_isolation
 * Then: empty per-attempt cwd, spawn with shell: false and an allowlisted env,
 * bounded stdin/stdout/stderr, a deadline, manual Stop, descendant tracking,
 * tree termination with verification, late-output rejection, and one result.
 *
 * Windows (Assignment 004A): the process started here is the reviewed Job
 * Object launcher, never the provider. The launcher creates the provider
 * suspended inside a per-attempt job (kill-on-close, no breakaway), verifies
 * membership, reports 'ready', and only then lets it run. Stop, the deadline
 * and the end of the attempt terminate the whole job through the control
 * channel; if the launcher does not answer, it is ended through its own
 * process handle and kill-on-close ends the job. Containment that cannot be
 * established fails closed with 'unsupported' and a reason code: there is no
 * uncontained fallback and no Windows PID-based kill on this path.
 *
 * Attempt isolation (010B): with ctx.isolation the attempt runs in its own
 * verified folder with its own TEMP and TMP. After the attempt the folder is
 * released only by finish(), which gets this module's process-settlement
 * evidence, and the reply is returned only after a durable 'eligible' entry.
 * Without it (M0A tests and diagnostics) a plain folder is made in workRoot.
 *
 * Approved provider (011A): directly before dispatch the executable's full
 * SHA-256 is checked again and the policy's own last check must pass.
 *
 * There is no retry and no provider switching anywhere in this module.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AttemptRegistry } from './attempt-registry.ts';
import { checkBillingGuard } from './billing-guard.ts';
import { withAttemptTemp } from './child-env.ts';
import { READER_TICKET_VARIABLE } from './claude-investigation.ts';
import { classifyOutcome, parseOutput } from './output-parse.ts';
import { errorSigns, outputShape } from './output-signs.ts';
import { DescendantTracker, getIdentity, pidExists, probeStates, terminateTree, type InspectDeps, type TerminateDeps } from './process-tree.ts';
import { verifyIdentityBeforeExecution } from '../readiness/identity.ts';
import { excerpt, redact } from './redact.ts';
import { isDispatchableKind } from './resolve-executable.ts';
import {
  DEFAULT_LIMITS,
  isUncertainState,
  type ApprovedProviderPolicy,
  type AttemptResult,
  type AttemptStage,
  type ExecutionPolicy,
  type LaunchSpec,
  type Outcome,
  type ProcessIdentity,
  type ProcessState,
  type RedactedDiagnostics,
  type TerminationTarget,
  type TreeTerminationEvidence,
  type WorkdirResult,
} from './types.ts';
import {
  buildLauncherInvocation,
  checkContainmentAvailable,
  CONTAINMENT_LIMITS,
  defaultContainmentConfig,
  LAUNCHER_PROTOCOL,
  LAUNCHER_VERSION,
  LauncherChannel,
  type ContainmentConfig,
  type ContainmentEvidence,
  type LauncherInvocation,
  type LauncherMsg,
  type ReadyMsg,
  type TerminateReason,
} from './windows-containment.ts';

/**
 * How the attempt's processes ended, as far as this process can prove it:
 * no-process (none was ever created), job-empty (the launcher reported the
 * job empty and every observed process is gone), unresolved (the registry
 * holds unresolved work) or unproven (anything else). Never inferred from
 * elapsed time.
 */
export type ProcessSettlement = 'no-process' | 'job-empty' | 'unresolved' | 'unproven';

export interface AttemptFolder {
  readonly cwd: string;
  readonly tempDir: string;
  /** Last, synchronous check directly before dispatch: a refusal code or null. */
  confirm(): string | null;
}

/** The attempt-folder lifecycle (010B); implemented by src/attempts/attempt-folders.ts. */
export interface AttemptIsolation {
  /** Step 4c, before anything is reserved: a refusal code or null. */
  admit(): Promise<string | null>;
  /** Steps 5a to 5c for a reserved attempt. A refusal still needs finish(). */
  prepare(attemptId: string): Promise<AttemptFolder | { refused: string }>;
  /** Steps 8 to 11, once per prepared attempt, after it is closed. */
  finish(attemptId: string, o: { settlement: ProcessSettlement; replyCandidate: boolean; stopRequested: () => boolean }): Promise<WorkdirResult>;
  /** An unexpected error left an attempt undecided: refuse launches until a new process replayed the journal. */
  fault(): void;
}

export interface HarnessContext {
  registry: AttemptRegistry;
  policy: ExecutionPolicy;
  /** Verified attempt folders (010B). Any use beyond the M0A tests and diagnostics must supply it. */
  isolation?: AttemptIsolation;
  /** Directory under which a new empty working directory is created per attempt; not used with isolation. */
  workRoot: string;
  /** Told about each real step of the attempt (013C); never decides anything. */
  onStage?: (stage: AttemptStage) => void;
  /** Sees standard output while the program runs (016D-1); never changes or decides anything here. */
  onOutput?: (chunk: Buffer) => void;
  /** Optional JSON-lines event log (redacted; never prompts, arguments or env values). */
  logPath?: string;
  /** Extra literals to redact (tests pass synthetic sentinels). */
  redactLiterals?: readonly string[];
  terminateDeps?: TerminateDeps;
  trackerIntervalMs?: number;
  graceMs?: number;
  verifyTimeoutMs?: number;
  platform?: NodeJS.Platform;
  /**
   * Windows containment (004A). Default: the pinned production launcher.
   * Tests inject the fault-injection build (native Windows) or the
   * protocol-faithful fake launcher (cloud).
   */
  containment?: ContainmentConfig;
  /**
   * Fault injection for tests only (T27). Each hook runs synchronously at a
   * point where a parent crash would leave the journal in a specific state.
   * A hook that ends the process simulates that crash.
   */
  faultHooks?: {
    /** After the 'dispatch' journal entry, before the process is created. */
    afterDispatch?: () => void;
    /** After the process is created, before its PID is journaled. */
    afterSpawnBeforeRecord?: (pid: number) => void;
    /** After the PID is journaled, before its start token is journaled. */
    afterSpawnRecordedBeforeIdentity?: (pid: number) => void;
    /**
     * Windows (004A, W6): after 'ready', receives a function that ends the
     * launcher through its own process handle, as an external kill would.
     */
    onLauncherReady?: (endLauncher: () => void) => void;
  };
}

export interface LaunchRecord {
  at: string;
  provider: string;
  /** Base name of the target program (the provider; in M0A the Node runtime running the fake). */
  executableBaseName: string;
  scenario: string | null;
  /** Windows (004A): base name of the containment launcher that started the target; null on POSIX. */
  launcher: string | null;
}

const launchLog: LaunchRecord[] = [];

/** Every process this module has created in the current Node process (for T23 evidence). */
export function getLaunchLog(): readonly LaunchRecord[] {
  return launchLog;
}

/** Stop functions of attempts that are running in this process (application shutdown). */
const liveAttempts = new Map<string, () => void>();
/** Counts shutdown requests, so an isolated attempt that has no process yet (or no more) sees them too (010B). */
let shutdownRequests = 0;

/**
 * Application termination: stops every running attempt (outcome 'cancelled').
 * On Windows each launcher receives terminate("shutdown") and ends its job.
 * Returns the number of attempts asked to stop. (If the application dies
 * instead, kill-on-close ends every job without any cooperation.)
 */
export function stopAllAttempts(): number {
  shutdownRequests++;
  const stops = [...liveAttempts.values()];
  for (const s of stops) s();
  return stops.length;
}

const REAL_PROVIDER_BASENAMES = /^(codex|claude|grok)(\.(exe|cmd|bat|ps1|com))?$/i;

function samePath(a: string, b: string, platform: NodeJS.Platform): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/** The one reviewed command, and nothing near it (011A). Fixed codes, never a path. */
function approvedProviderProblem(spec: LaunchSpec, policy: ApprovedProviderPolicy, platform: NodeJS.Platform, isolated: boolean): string | null {
  if (!isolated) return 'provider-needs-attempt-isolation';
  if (platform !== 'win32') return 'provider-needs-windows-containment';
  // An investigation has its own answer rule and needs the Reader's secret; an ordinary question must not carry one (016D-1).
  const investigation = policy.provider === 'claude' && spec.outputFormat === 'claude-investigation';
  if (investigation !== Object.hasOwn(spec.env.env, READER_TICKET_VARIABLE)) return 'provider-not-approved';
  const format = investigation ? 'claude-investigation' : policy.provider === 'claude' ? 'claude-live' : policy.provider === 'codex' ? 'codex-live' : policy.provider === 'grok' ? 'grok-live' : null;
  if (format === null || spec.provider !== policy.provider || spec.outputFormat !== format) return 'provider-not-approved';
  const exe = spec.executable.absolutePath;
  if (exe === null || spec.executable.launcherKind !== 'exe' || !samePath(exe, policy.executablePath, platform)) return 'executable-not-approved';
  if (!/^[0-9a-f]{64}$/.test(policy.sha256)) return 'approved-identity-invalid';
  if (spec.args.length !== policy.args.length || spec.args.some((a, i) => a !== policy.args[i])) return 'arguments-not-approved';
  return null;
}

/**
 * Fake-only policy: the only process that may be started is the policy's Node
 * runtime running the fake provider script. Approved-provider policy: see
 * approvedProviderProblem. Returns a refusal reason or null.
 */
export function checkExecutionPolicy(spec: Pick<LaunchSpec, 'executable' | 'args'>, policy: ExecutionPolicy, platform: NodeJS.Platform = process.platform): string | null {
  if (policy.mode !== 'fake-only') return 'unknown execution policy';
  const exe = spec.executable.absolutePath;
  if (exe === null) return 'executable not resolved';
  if (REAL_PROVIDER_BASENAMES.test(path.basename(exe))) return 'genuine provider executable refused in M0A';
  if (!isDispatchableKind(spec.executable.launcherKind, platform)) return `launcher kind ${spec.executable.launcherKind} is not dispatchable without a shell`;
  if (!samePath(exe, policy.nodeExecutable, platform)) return 'only the fake provider may be launched in M0A';
  const script = spec.args[0];
  if (script === undefined || !samePath(script, policy.fakeProviderScript, platform)) return 'first argument must be the fake provider script';
  return null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function emptyDiagnostics(spec: LaunchSpec): RedactedDiagnostics {
  const promptBytes = spec.stdinText === undefined ? 0 : Buffer.byteLength(spec.stdinText, 'utf8');
  return {
    promptBytes,
    promptSha256Prefix: spec.stdinText === undefined ? null : createHash('sha256').update(spec.stdinText, 'utf8').digest('hex').slice(0, 12),
    argCount: spec.args.length,
    stdoutBytes: 0,
    stderrBytes: 0,
    stdoutTruncated: false,
    stderrTruncated: false,
    stderrExcerpt: '',
    lateChunksDiscarded: 0,
    lateBytesDiscarded: 0,
    cancelRequestedAt: null,
    deadlineReachedAt: null,
    exitObservedAt: null,
    observedDescendants: 0,
    termination: null,
    containment: null,
    reasons: [],
    parseNote: null,
    activity: { processStartedAt: null, inputClosedAt: null, firstOutputAt: null, lastOutputAt: null, events: {}, terminalEventSeen: false, answerText: 'none', errorSigns: [] },
  };
}

/** An observer never affects the attempt. */
function stage(ctx: HarnessContext, s: AttemptStage): void {
  try {
    ctx.onStage?.(s);
  } catch {
    // ignored on purpose
  }
}

function writeLog(ctx: HarnessContext, event: Record<string, unknown>): void {
  if (ctx.logPath === undefined) return;
  const line = redact(JSON.stringify({ at: nowIso(), ...event }), { literals: ctx.redactLiterals ?? [] });
  fs.appendFileSync(ctx.logPath, line + '\n');
}

class BoundedBuffer {
  readonly #max: number;
  readonly #chunks: Buffer[] = [];
  #stored = 0;
  total = 0;
  truncated = false;
  constructor(max: number) {
    this.#max = max;
  }
  push(chunk: Buffer): void {
    this.total += chunk.length;
    const room = this.#max - this.#stored;
    if (room <= 0) {
      this.truncated = true;
      return;
    }
    const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
    if (part.length < chunk.length) this.truncated = true;
    this.#chunks.push(part);
    this.#stored += part.length;
  }
  text(): string {
    return Buffer.concat(this.#chunks).toString('utf8');
  }
}

function waitFor(emitterDone: Promise<void>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    emitterDone.then(
      () => {
        clearTimeout(t);
        resolve(true);
      },
      () => {
        clearTimeout(t);
        resolve(false);
      },
    );
  });
}

function emptyContainment(sha256: string): ContainmentEvidence {
  return {
    mechanism: 'windows-job-object',
    launcherVariant: null,
    // C-5: the full hash was compared before launch; only a short prefix is recorded.
    launcherHashVerified: /^[0-9a-f]{64}$/.test(sha256),
    launcherSha256Prefix: sha256.slice(0, 16),
    launcherPid: null,
    providerPid: null,
    providerCreatedFiletime: null,
    limits: null,
    providerInJob: null,
    launcherInJob: null,
    setupFailedStage: null,
    setupFailedWin32: null,
    jobMembersAtTermination: [],
    jobMembersTotal: null,
    jobMembersComplete: null,
    remainingMembers: [],
    remainingMembersTotal: null,
    remainingMembersComplete: null,
    activeAtProviderExit: null,
    terminateReason: null,
    basis: 'none',
    jobEmptyMs: null,
    protocolViolation: null,
    messages: [],
  };
}

const EXPECTED_LIMITS = 'kill-on-close,die-on-unhandled-exception,no-breakaway';

/** Why a 'ready' report is not acceptable, or null when it is. */
function readyProblem(r: ReadyMsg, cfg: ContainmentConfig, attemptId: string): string | null {
  if (r.protocol !== LAUNCHER_PROTOCOL) return 'ready-protocol-mismatch';
  if (r.v !== LAUNCHER_VERSION) return 'ready-version-mismatch';
  if (r.variant !== cfg.expectedVariant) return 'ready-variant-mismatch';
  if (r.attempt !== attemptId) return 'ready-attempt-mismatch';
  if (!r.inJob || r.limits !== EXPECTED_LIMITS) return 'ready-limits-mismatch';
  return null;
}

function summarizeMessage(m: LauncherMsg): string {
  switch (m.t) {
    case 'ready':
      return `ready variant=${m.variant} inJob=${m.inJob} launcherInJob=${m.launcherInJob}`;
    case 'setup-failed':
      return `setup-failed stage=${m.stage} win32=${m.win32}${m.simulated ? ' (simulated)' : ''}`;
    case 'exited':
      return `exited code=${m.code} active=${m.active}`;
    case 'terminating':
      return `terminating reason=${m.reason} active=${m.active} members=${m.pidsTotal ?? 'unknown'} listed=${m.pids.length}${m.pidsComplete ? '' : ' (list incomplete)'}`;
    case 'job-empty':
      return `job-empty activeBefore=${m.activeBefore} ms=${m.ms}`;
    case 'job-not-empty':
      return `job-not-empty active=${m.active} ms=${m.ms} remaining=${m.pidsTotal ?? 'unknown'} listed=${m.pids.length}${m.pidsComplete ? '' : ' (list incomplete)'}`;
    case 'protocol-error':
      return `protocol-error ${m.detail}`;
  }
}

/**
 * Termination evidence for a contained Windows attempt (004A).
 *
 * Job membership is the ownership evidence (decision D7): every member of
 * the attempt's job is covered by the launcher's kernel count, observed or
 * not. Processes the tracker observed are checked independently as well;
 * one still running after the job emptied was outside the job and is a
 * survivor. Nothing is ever signalled here by PID.
 */
async function jobEvidence(o: {
  channel: LauncherChannel;
  containment: ContainmentEvidence;
  known: readonly ProcessIdentity[];
  launcherPid: number;
  launcherExited: boolean;
  endedThroughHandle: boolean;
  startedAt: string;
  startedMs: number;
  verifyTimeoutMs: number;
  platform: NodeJS.Platform;
  /** Optional process-inspection override (tests), as for terminateTree. */
  inspect?: InspectDeps;
}): Promise<TreeTerminationEvidence> {
  const { channel, containment } = o;
  const ready = channel.find('ready');
  const terminating = channel.find('terminating');
  const empty = channel.find('job-empty');
  const notEmpty = channel.find('job-not-empty');
  const emptyAt = channel.findAt('job-empty');
  const actions: string[] = [];
  if (channel.terminateSent !== null) actions.push(`terminate(${channel.terminateSent}) sent on the control channel`);
  for (const m of channel.messages) actions.push(`launcher: ${summarizeMessage(m.msg)}`);
  if (o.endedThroughHandle) actions.push('launcher ended through its own process handle (kill-on-close ends the job)');
  if (channel.violation !== null) actions.push(`control channel violation: ${channel.violation}`);

  // C-3 (004A.3): any protocol violation overrides every other basis. The
  // launcher was ended (kill-on-close applies), but its reports are not trusted.
  const basis: ContainmentEvidence['basis'] =
    channel.violation !== null
      ? 'protocol-violation'
      : empty !== undefined && o.launcherExited
        ? 'job-empty'
        : notEmpty !== undefined
          ? 'job-not-empty'
          : o.launcherExited && ready !== undefined
            ? 'kill-on-close'
            : 'none';
  containment.basis = basis;
  containment.jobEmptyMs = empty?.ms ?? null;
  containment.jobMembersAtTermination = terminating?.pids ?? [];
  containment.jobMembersTotal = terminating?.pidsTotal ?? null;
  containment.jobMembersComplete = terminating?.pidsComplete ?? null;
  containment.remainingMembers = notEmpty?.pids ?? [];
  containment.remainingMembersTotal = notEmpty?.pidsTotal ?? null;
  containment.remainingMembersComplete = notEmpty?.pidsComplete ?? null;
  containment.terminateReason = terminating?.reason ?? channel.terminateSent;
  containment.protocolViolation = channel.violation;
  containment.messages = channel.messages.map((m) => summarizeMessage(m.msg));

  const targets = new Map<number, TerminationTarget & { member: boolean; observed: boolean }>();
  const add = (pid: number, role: TerminationTarget['role'], startToken: string | null, member: boolean, observed: boolean): void => {
    if (pid <= 1 || pid === process.pid) return;
    const t = targets.get(pid);
    if (t === undefined) {
      targets.set(pid, { pid, role, startToken, finalState: 'inspection-failed', goneObservedAt: null, member, observed });
      return;
    }
    t.member = t.member || member;
    t.observed = t.observed || observed;
    if (t.startToken === null && startToken !== null) t.startToken = startToken;
  };
  if (ready !== undefined) add(ready.pid, 'root', null, true, false);
  for (const pid of terminating?.pids ?? []) add(pid, 'job-member', null, true, false);
  for (const pid of notEmpty?.pids ?? []) add(pid, 'job-member', null, true, false);
  for (const k of o.known) add(k.pid, 'descendant', k.startToken, false, true);

  const list = [...targets.values()];
  const now = (): string => new Date().toISOString();
  if (basis === 'job-empty') {
    // Kernel evidence: the job's live process count reached zero.
    for (const t of list) {
      if (t.member) {
        t.finalState = 'dead';
        t.goneObservedAt = emptyAt;
      }
    }
  }
  // Independent check of everything not already settled by the job count.
  const verifyEnd = Date.now() + o.verifyTimeoutMs;
  for (;;) {
    const open = list.filter((t) => !(basis === 'job-empty' && t.member));
    let pending = 0;
    if (open.length > 0) {
      const states = await probeStates(open.map((t) => ({ pid: t.pid, startToken: t.startToken })), o.platform, o.inspect ?? {});
      for (const t of open) {
        let st: ProcessState = states.get(t.pid) ?? 'inspection-failed';
        // A job member without a start token that no longer exists is confirmed gone.
        if (t.startToken === null && !pidExists(t.pid)) st = 'dead';
        t.finalState = st;
        if ((st === 'dead' || st === 'reused') && t.goneObservedAt === null) t.goneObservedAt = now();
        if (st === 'alive' || st === 'unverified') pending++;
      }
    }
    if (pending === 0 || basis === 'job-not-empty' || Date.now() >= verifyEnd) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  // C-2: on job-not-empty the members the kernel still listed at the launcher's
  // bound are survivors, even if they ended afterwards (when the launcher
  // exited and kill-on-close applied). The list is evidence for the record and
  // for blocking further launches only; nothing is ever terminated by these PIDs.
  const remaining = new Set(notEmpty?.pids ?? []);
  const survivors = list
    .filter((t) => t.finalState === 'alive' || remaining.has(t.pid) || (basis === 'job-not-empty' && t.member && t.finalState !== 'dead' && t.finalState !== 'reused'))
    .map((t) => t.pid);
  const uncertain = list.filter((t) => isUncertainState(t.finalState) && !survivors.includes(t.pid)).map((t) => t.pid);
  let status: TreeTerminationEvidence['status'];
  if (basis === 'job-not-empty' || survivors.length > 0) status = 'survivors';
  else if (basis === 'none' || basis === 'protocol-violation' || uncertain.length > 0) status = 'unknown';
  else status = 'contained';
  const endedMs = Date.now();
  return {
    platform: 'win32',
    method: 'windows-job-object',
    startedAt: o.startedAt,
    endedAt: now(),
    durationMs: endedMs - o.startedMs,
    rootPid: ready?.pid ?? o.launcherPid,
    targets: list.map(({ member: _m, observed: _o, ...t }) => t),
    survivors,
    status,
    uncertain,
    rootAuthority: 'owned-handle',
    coverage: 'job-object',
    actions,
  };
}

/** Launcher setup stages that end before the provider process is created (PROTOCOL.md). */
const STAGES_WITHOUT_PROVIDER: readonly string[] = ['control-channel', 'arguments', 'create-job', 'set-limits', 'verify-limits', 'stdio', 'attributes', 'create-process'];

function settlementOf(r: AttemptResult, registry: AttemptRegistry): ProcessSettlement {
  if (registry.unresolved().some((u) => u.attemptId === r.attemptId)) return 'unresolved';
  if (!r.dispatched) return 'no-process';
  const c = r.diagnostics.containment;
  if (c === null || c.protocolViolation !== null) return 'unproven';
  if (c.setupFailedStage === 'launcher-start') return 'no-process'; // the launcher itself was never created
  // setupFailedWin32 is set only from the launcher's own report; 'not-needed' means its exit was observed.
  if (c.setupFailedStage !== null) return c.setupFailedWin32 !== null && STAGES_WITHOUT_PROVIDER.includes(c.setupFailedStage) && r.treeTerminated === 'not-needed' ? 'no-process' : 'unproven';
  return c.basis === 'job-empty' && c.launcherHashVerified && c.providerInJob === true && r.diagnostics.termination?.status === 'contained' ? 'job-empty' : 'unproven';
}

interface IsolatedRun {
  isolation: AttemptIsolation;
  stopRequested: () => boolean;
  begun: boolean;
}

export async function runAttempt(spec: LaunchSpec, ctx: HarnessContext): Promise<AttemptResult> {
  const isolation = ctx.isolation;
  if (isolation === undefined) return launchAttempt(spec, ctx, null);
  const before = shutdownRequests;
  const run: IsolatedRun = { isolation, stopRequested: () => spec.signal?.aborted === true || shutdownRequests !== before, begun: false };
  try {
    const r = await launchAttempt(spec, ctx, run);
    if (!run.begun) return r;
    const { replyText, ...rest } = r;
    const workdir = await isolation.finish(r.attemptId!, { settlement: settlementOf(r, ctx.registry), replyCandidate: r.accepted && replyText !== undefined, stopRequested: run.stopRequested });
    writeLog(ctx, { event: 'workdir', attemptId: r.attemptId, runId: r.runId, ...workdir });
    return { ...rest, accepted: workdir.eligible, ...(workdir.eligible && replyText !== undefined ? { replyText } : {}), workdir };
  } catch (e) {
    isolation.fault();
    throw e;
  }
}

async function launchAttempt(spec: LaunchSpec, ctx: HarnessContext, isolated: IsolatedRun | null): Promise<AttemptResult> {
  const platform = ctx.platform ?? process.platform;
  const startedAt = nowIso();
  const diagnostics = emptyDiagnostics(spec);
  const base = {
    runId: spec.runId,
    turnKey: spec.turnKey,
    provider: spec.provider,
    accepted: false,
    dispatched: false,
    pid: null,
    exitCode: null,
    signal: null,
    startedAt,
    treeTerminated: 'not-needed' as const,
    cwd: null,
  };
  const refuse = (outcome: Outcome, reasons: string[], attemptId: string | null = null): AttemptResult => {
    diagnostics.reasons = reasons;
    writeLog(ctx, { event: 'refused', runId: spec.runId, turnKey: spec.turnKey, provider: spec.provider, outcome, reasons });
    return { ...base, attemptId, outcome, endedAt: nowIso(), diagnostics };
  };

  // 1. Input bounds.
  if (diagnostics.promptBytes > spec.maxStdinBytes) {
    return refuse('rejected_input', [`stdin prompt is ${diagnostics.promptBytes} bytes; limit is ${spec.maxStdinBytes}`]);
  }
  if (spec.signal?.aborted) return refuse('cancelled', ['stop requested before dispatch']);

  // 2. Billing guard.
  const guard = checkBillingGuard({
    provider: spec.provider,
    args: spec.args,
    parentEnvNames: spec.parentEnvNames,
    childEnv: spec.env,
    ...(spec.providerHome !== undefined ? { providerHome: spec.providerHome } : {}),
  });
  if (!guard.ok) return refuse('blocked_billing', guard.reasons);

  // 3. Executable.
  if (spec.executable.absolutePath === null) {
    return refuse('unavailable', [spec.executable.rejectedReason ?? `executable ${spec.executable.name} not found`]);
  }
  const exe = spec.executable.absolutePath;

  // 4. Execution policy (the fake provider, or the one approved command).
  const policy = ctx.policy;
  const policyRefusal = policy.mode === 'approved-provider' ? approvedProviderProblem(spec, policy, platform, isolated !== null) : checkExecutionPolicy(spec, policy, platform);
  if (policyRefusal !== null) return refuse('unsupported', [policyRefusal]);

  // 4b. Windows containment must be available before anything is reserved (004A).
  let containment: ContainmentConfig | null = null;
  let launcherSha256 = '';
  if (platform === 'win32') {
    containment = ctx.containment ?? defaultContainmentConfig();
    const avail = checkContainmentAvailable(containment);
    if (!avail.ok) return refuse('unsupported', [`containment-unavailable: ${avail.reason}`]);
    launcherSha256 = avail.sha256;
    const probe = buildLauncherInvocation(containment, exe, spec.args, '00000000-0000-0000-0000-000000000000');
    if ('refused' in probe) return refuse('unsupported', [`containment-unavailable: ${probe.refused}`]);
  }

  // 4c. The work root and earlier attempt folders allow a launch now (010B).
  if (isolated !== null) {
    stage(ctx, 'preparing');
    const blocked = await isolated.isolation.admit();
    if (isolated.stopRequested()) return refuse('cancelled', ['stop requested before dispatch']);
    if (blocked !== null) return refuse('blocked_isolation', [blocked]);
  }

  // 5. Reservation (journaled before dispatch).
  const reservation = ctx.registry.reserve(spec.runId, spec.turnKey);
  if (!reservation.ok) return refuse(reservation.outcome, [reservation.reason]);
  const attemptId = reservation.attemptId;

  let cwd: string;
  let env = spec.env.env;
  let folder: AttemptFolder | null = null;
  const abandon = (outcome: 'unsupported' | 'cancelled', reason: string): AttemptResult => {
    ctx.registry.close(attemptId, outcome);
    return refuse(outcome, [reason], attemptId);
  };
  if (isolated === null) cwd = fs.mkdtempSync(path.join(ctx.workRoot, 'attempt-'));
  else {
    // 5a to 5c: the attempt's own folder, never retried under another name.
    isolated.begun = true;
    const prepared = await isolated.isolation.prepare(attemptId);
    if ('refused' in prepared) return abandon('unsupported', prepared.refused);
    folder = prepared;
    cwd = prepared.cwd;
    env = withAttemptTemp(spec.env, prepared.tempDir).env;
  }
  const posixGroup = platform !== 'win32';

  let invocation: LauncherInvocation | null = null;
  if (containment !== null) {
    const inv = buildLauncherInvocation(containment, exe, spec.args, attemptId);
    if ('refused' in inv) {
      ctx.registry.close(attemptId, 'unsupported');
      return refuse('unsupported', [`containment-unavailable: ${inv.refused}`], attemptId);
    }
    invocation = inv;
    diagnostics.containment = emptyContainment(launcherSha256);
  }
  const containmentEv = diagnostics.containment;

  const stdout = new BoundedBuffer(spec.maxStdoutBytes);
  const stderr = new BoundedBuffer(spec.maxStderrBytes);
  let outputClosed = false; // set when Stop or the deadline fires: later output is discarded
  let stopReason: 'cancelled' | 'timed_out' | null = null;
  let termination: Promise<TreeTerminationEvidence> | null = null;
  let trackerRef: DescendantTracker | null = null;

  if (isolated !== null && folder !== null) {
    if (isolated.stopRequested()) return abandon('cancelled', 'stop requested before dispatch');
    const problem = folder.confirm();
    if (problem !== null) return abandon('unsupported', problem);
  }
  if (policy.mode === 'approved-provider') {
    // Nothing is awaited between these checks and the launch.
    if (!verifyIdentityBeforeExecution(exe, policy.sha256).ok) return abandon('unsupported', 'executable-identity-changed');
    const problem = policy.revalidate();
    if (problem !== null) return abandon('unsupported', problem);
    if (isolated?.stopRequested() === true) return abandon('cancelled', 'stop requested before dispatch');
  }

  // Durable marker: from here on a process may exist (F-003). Recovery treats an
  // attempt with this entry but no PID entry as possibly launched.
  ctx.registry.recordDispatch(attemptId);
  ctx.faultHooks?.afterDispatch?.();
  stage(ctx, 'starting');

  // The single process-creation call of the harness. On Windows the target is
  // the containment launcher, which creates the provider inside a Job Object.
  const child = spawn(invocation?.file ?? exe, invocation?.args ?? [...spec.args], {
    shell: false,
    windowsHide: true,
    cwd,
    env,
    stdio: invocation?.stdio ?? ['pipe', 'pipe', 'pipe'],
    detached: posixGroup,
  });
  launchLog.push({
    at: nowIso(),
    provider: spec.provider,
    executableBaseName: path.basename(exe),
    scenario: policy.mode === 'fake-only' ? (spec.args[1] ?? null) : null,
    launcher: invocation?.launcherBaseName ?? null,
  });

  let exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  let spawnError: NodeJS.ErrnoException | null = null;
  const exited = new Promise<void>((resolve) => {
    child.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      if (invocation === null) diagnostics.exitObservedAt = nowIso();
      resolve();
    });
    child.once('error', (err) => {
      spawnError = err as NodeJS.ErrnoException;
      resolve();
    });
  });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));

  // Windows: the provider's own exit, reported by the launcher.
  let providerExit: { code: number; at: string } | null = null;
  let endedThroughHandle = false;
  const endLauncher = (): void => {
    if (exitInfo !== null) return;
    endedThroughHandle = true;
    child.kill(); // TerminateProcess on this process's own handle to its child (never a PID lookup)
  };
  let attemptEndTimer: NodeJS.Timeout | null = null;
  const channel: LauncherChannel | null =
    invocation === null
      ? null
      : new LauncherChannel(child.stdio[3] as never, (m) => {
          if (m.t === 'exited' && providerExit === null) {
            if (stopReason === null) stage(ctx, 'ending');
            providerExit = { code: m.code, at: nowIso() };
            diagnostics.exitObservedAt = providerExit.at;
            if (containmentEv !== null) containmentEv.activeAtProviderExit = m.active;
            // The job lives exactly as long as the attempt.
            channel?.sendTerminate('attempt-end');
            attemptEndTimer = setTimeout(endLauncher, containment?.terminateTimeoutMs ?? CONTAINMENT_LIMITS.terminateTimeoutMs);
          }
        });

  const onData = (buf: BoundedBuffer) => (chunk: Buffer) => {
    if (outputClosed) {
      diagnostics.lateChunksDiscarded++;
      diagnostics.lateBytesDiscarded += chunk.length;
      return;
    }
    buf.push(chunk);
  };
  const { activity } = diagnostics;
  child.stdout!.on('data', () => {
    if (outputClosed) return;
    activity.lastOutputAt = nowIso();
    activity.firstOutputAt ??= activity.lastOutputAt;
  });
  child.stdout!.on('data', onData(stdout));
  if (ctx.onOutput !== undefined) {
    child.stdout!.on('data', (chunk: Buffer) => {
      if (outputClosed) return;
      try {
        ctx.onOutput!(chunk);
      } catch {
        // an observer never affects the attempt
      }
    });
  }
  child.stderr!.on('data', onData(stderr));
  child.stdin!.on('error', () => {
    /* child closed stdin early; recorded through exit status */
  });
  const handOver = (input: Buffer | undefined): void => {
    child.stdin!.once('finish', () => (activity.inputClosedAt = nowIso()));
    child.stdin!.end(input);
    stage(ctx, 'waiting');
  };

  if (child.pid === undefined) {
    await exited;
    const code = (spawnError as NodeJS.ErrnoException | null)?.code ?? 'unknown';
    if (invocation !== null) {
      // The launcher could not be started (for example blocked by security software): fail closed.
      ctx.registry.close(attemptId, 'unsupported');
      if (containmentEv !== null) containmentEv.setupFailedStage = 'launcher-start';
      return { ...base, attemptId, outcome: 'unsupported', endedAt: nowIso(), cwd, diagnostics: { ...diagnostics, reasons: [`containment-setup-failed:launcher-start (${code})`] } };
    }
    ctx.registry.close(attemptId, 'unavailable');
    return { ...base, attemptId, outcome: 'unavailable', endedAt: nowIso(), cwd, diagnostics: { ...diagnostics, reasons: [`spawn failed: ${code}`] } };
  }

  const pid = child.pid;
  if (channel === null) activity.processStartedAt = nowIso(); // Windows: the launcher only; the provider starts with 'ready'
  ctx.faultHooks?.afterSpawnBeforeRecord?.(pid);
  // Journal the PID at once (synchronously, before anything else is awaited),
  // so a parent crash leaves the PID on record. The start token follows.
  // On Windows this is the launcher's PID: ending the launcher ends the job.
  ctx.registry.recordSpawn(attemptId, pid, posixGroup);
  ctx.faultHooks?.afterSpawnRecordedBeforeIdentity?.(pid);
  if (containmentEv !== null) containmentEv.launcherPid = pid;
  /** True while this process holds the child's unreaped handle (ownership evidence, F-002). */
  const rootHandleLive = (): boolean => exitInfo === null && child.exitCode === null && child.signalCode === null;
  const promptBuffer = spec.stdinText === undefined ? undefined : Buffer.from(spec.stdinText, 'utf8');
  // POSIX: deliver the prompt on stdin now. Windows: only after the launcher
  // reported the provider contained (the prompt never leaves for an uncontained process).
  if (channel === null) handOver(promptBuffer);
  // Identity (start time) is read without delaying the deadline or Stop handling.
  const identityReady: Promise<ProcessIdentity> = getIdentity(pid, platform).then(
    (id) => id ?? { pid, startToken: null },
    () => ({ pid, startToken: null }),
  );
  writeLog(ctx, { event: 'spawned', attemptId, runId: spec.runId, provider: spec.provider, argCount: spec.args.length, promptBytes: diagnostics.promptBytes, contained: channel !== null });

  const deadline = setTimeout(() => stop('timed_out'), spec.deadlineMs);
  const onAbort = (): void => stop('cancelled');
  spec.signal?.addEventListener('abort', onAbort, { once: true });
  liveAttempts.set(attemptId, () => stop('cancelled', 'shutdown'));

  // Windows: containment must be confirmed before the attempt proceeds.
  if (channel !== null && containment !== null && containmentEv !== null) {
    type First = LauncherMsg | 'stopped';
    const first = await channel.waitFor<First>(() => {
      const m0 = channel.messages[0]?.msg;
      if (m0 !== undefined) return m0;
      return stopReason !== null && exitInfo !== null ? 'stopped' : undefined;
    }, containment.readyTimeoutMs ?? CONTAINMENT_LIMITS.readyTimeoutMs);
    let problem: string | null = null;
    if (first === null) problem = channel.violation !== null ? 'protocol' : channel.ended ? 'launcher-ended' : 'ready-timeout';
    else if (first === 'stopped') problem = null;
    else if (first.t === 'setup-failed') {
      problem = first.stage;
      containmentEv.setupFailedWin32 = first.win32;
    } else if (first.t === 'ready') problem = readyProblem(first, containment, attemptId);
    else if (stopReason === null) problem = 'protocol';
    const ready = first !== null && first !== 'stopped' && first.t === 'ready' ? first : null;
    if (ready !== null) {
      containmentEv.launcherVariant = ready.variant;
      containmentEv.providerPid = ready.pid;
      containmentEv.providerCreatedFiletime = ready.created;
      containmentEv.limits = ready.limits;
      containmentEv.providerInJob = ready.inJob;
      containmentEv.launcherInJob = ready.launcherInJob;
    }
    if (problem !== null && stopReason === null) {
      // Fail closed: no retry, no other launch path. The provider either never
      // existed or is suspended inside the job; ending the launcher ends the job.
      outputClosed = true;
      clearTimeout(deadline);
      spec.signal?.removeEventListener('abort', onAbort);
      liveAttempts.delete(attemptId);
      containmentEv.setupFailedStage = problem;
      containmentEv.protocolViolation = channel.violation;
      containmentEv.messages = channel.messages.map((m) => summarizeMessage(m.msg));
      if (ready !== null && channel.sendTerminate('attempt-end')) {
        await channel.waitFor(() => channel.find('job-empty') ?? channel.find('job-not-empty'), containment.terminateTimeoutMs ?? CONTAINMENT_LIMITS.terminateTimeoutMs);
      }
      channel.close();
      endLauncher();
      const gone = await waitFor(exited, CONTAINMENT_LIMITS.launcherExitTimeoutMs);
      ctx.registry.close(attemptId, 'unsupported');
      const reasons = [`containment-setup-failed:${problem}`];
      // C-3 (004A.3): a protocol violation before or at ready is unexpected
      // launcher behaviour. The launcher was ended through its own handle, so
      // kill-on-close applies, but no report from it is trusted: the attempt
      // stays unresolved (containment unknown) until an operator accounts for it.
      const violated = channel.violation !== null || problem === 'protocol';
      if (violated) {
        containmentEv.basis = 'protocol-violation';
        const pids = [...new Set([pid, ...(ready !== null ? [ready.pid] : [])])];
        ctx.registry.markUnresolved(attemptId, pids, 'containment-evidence-invalid');
        reasons.push('containment status unknown: the launcher broke the control protocol; unresolved work recorded and further launches are blocked');
      } else if (!gone) {
        ctx.registry.markUnresolved(attemptId, [pid], 'survivors');
        reasons.push('unresolved work: the containment launcher could not be confirmed ended; further launches are blocked');
      }
      if (!(await waitFor(closed, 2_000))) {
        child.stdout!.destroy();
        child.stderr!.destroy();
      }
      writeLog(ctx, { event: 'containment-failed', attemptId, runId: spec.runId, stage: problem });
      return { ...base, attemptId, outcome: 'unsupported', dispatched: true, endedAt: nowIso(), treeTerminated: gone && !violated ? 'not-needed' : 'unknown', cwd, diagnostics: { ...diagnostics, reasons } };
    }
    if (ready !== null && stopReason === null) {
      ctx.registry.recordContainment(attemptId, { mode: 'windows-job', providerPid: ready.pid, providerCreated: ready.created });
      activity.processStartedAt = nowIso();
      handOver(promptBuffer);
      ctx.faultHooks?.onLauncherReady?.(endLauncher);
    } else {
      child.stdin!.end();
    }
  }

  const rootIdentity = await identityReady;
  ctx.registry.recordIdentity(attemptId, rootIdentity);

  const tracker = new DescendantTracker({
    rootPid: pid,
    platform,
    posixGroup,
    ...(ctx.trackerIntervalMs !== undefined ? { intervalMs: ctx.trackerIntervalMs } : {}),
    onNew: (ids) => ctx.registry.recordDescendants(attemptId, ids),
  });
  trackerRef = tracker;
  if (stopReason === null) tracker.start();

  /** Windows: terminate the job through the launcher; end the launcher through its handle if it does not answer. */
  async function terminateJob(reason: TerminateReason): Promise<TreeTerminationEvidence> {
    const startedMs = Date.now();
    const started = nowIso();
    const ch = channel!;
    ch.sendTerminate(reason);
    const report = await ch.waitFor(() => ch.find('job-empty') ?? ch.find('job-not-empty'), containment?.terminateTimeoutMs ?? CONTAINMENT_LIMITS.terminateTimeoutMs);
    const known = trackerRef === null ? [] : (await trackerRef.stop()).slice();
    if (report === null) endLauncher();
    const launcherExited = await waitFor(exited, CONTAINMENT_LIMITS.launcherExitTimeoutMs);
    return jobEvidence({
      channel: ch,
      containment: containmentEv!,
      known,
      launcherPid: pid,
      launcherExited,
      endedThroughHandle,
      startedAt: started,
      startedMs,
      verifyTimeoutMs: ctx.verifyTimeoutMs ?? DEFAULT_LIMITS.verifyTimeoutMs,
      platform,
      ...(ctx.terminateDeps?.snapshot !== undefined ? { inspect: { snapshot: ctx.terminateDeps.snapshot } } : {}),
    });
  }

  function stop(reason: 'cancelled' | 'timed_out', terminateReason?: TerminateReason): void {
    if (stopReason !== null || exitInfo !== null) return;
    // Windows: once the provider reported its own exit, its result stands.
    if (channel !== null && providerExit !== null) return;
    stopReason = reason;
    outputClosed = true;
    if (reason === 'cancelled') diagnostics.cancelRequestedAt = nowIso();
    else diagnostics.deadlineReachedAt = nowIso();
    // Close the reservation now: any result or output for this attempt is late from here on.
    ctx.registry.close(attemptId, reason);
    stage(ctx, 'ending');
    if (channel !== null) {
      termination = terminateJob(terminateReason ?? reason);
      return;
    }
    termination = (async () => {
      const root = await identityReady;
      const known = trackerRef === null ? [] : (await trackerRef.stop()).slice();
      return terminateTree({
        root,
        known,
        posixGroup,
        rootHandleLive,
        graceMs: ctx.graceMs ?? DEFAULT_LIMITS.terminationGraceMs,
        verifyTimeoutMs: ctx.verifyTimeoutMs ?? DEFAULT_LIMITS.verifyTimeoutMs,
        platform,
        ...(ctx.terminateDeps !== undefined ? { deps: ctx.terminateDeps } : {}),
      });
    })();
  }

  // Windows: a protocol violation after 'ready' ends the launcher (fail closed).
  const violationWatch = channel === null ? null : setInterval(() => {
    if (channel.violation !== null && exitInfo === null) endLauncher();
  }, 50);

  // Wait for exit. If Stop or the deadline fired, wait for the termination to finish too.
  for (;;) {
    if (await waitFor(exited, 50)) break;
    if (termination !== null) {
      await termination;
      await waitFor(exited, 2_000);
      break;
    }
  }
  clearTimeout(deadline);
  if (attemptEndTimer !== null) clearTimeout(attemptEndTimer);
  if (violationWatch !== null) clearInterval(violationWatch);
  spec.signal?.removeEventListener('abort', onAbort);
  liveAttempts.delete(attemptId);

  let evidence: TreeTerminationEvidence | null = null;
  if (termination !== null) {
    evidence = await termination;
  } else if (channel !== null) {
    // Windows, no Stop: the provider ended (attempt-end terminated the job) or the launcher ended unexpectedly.
    // The launcher's last report can arrive after its exit event: wait for it, or for the channel to end.
    await channel.waitFor(() => channel.find('job-empty') ?? channel.find('job-not-empty'), 2_000);
    const observed = await tracker.stop();
    evidence = await jobEvidence({
      channel,
      containment: containmentEv!,
      known: observed,
      launcherPid: pid,
      launcherExited: exitInfo !== null,
      endedThroughHandle,
      startedAt: channel.terminateSentAt ?? nowIso(),
      startedMs: channel.terminateSentAt === null ? Date.now() : Date.parse(channel.terminateSentAt),
      verifyTimeoutMs: ctx.verifyTimeoutMs ?? DEFAULT_LIMITS.verifyTimeoutMs,
      platform,
      ...(ctx.terminateDeps?.snapshot !== undefined ? { inspect: { snapshot: ctx.terminateDeps.snapshot } } : {}),
    });
    const empty = channel.find('job-empty');
    if (providerExit === null) {
      diagnostics.reasons.push('containment launcher ended before the provider reported its exit; the job was closed (kill-on-close)');
    } else if (empty !== undefined && empty.activeBefore > 0) {
      diagnostics.reasons.push(`lingering processes in the job at attempt end: ${empty.activeBefore} (terminated with the job)`);
    }
    if (channel.violation !== null) diagnostics.reasons.push(`containment protocol violation: ${channel.violation}`);
  } else {
    // Normal exit: look for lingering descendants and terminate them.
    const observed = await tracker.stop();
    const states = await probeStates(observed, platform);
    const lingering = observed.filter((o) => states.get(o.pid) === 'alive');
    const uncertainObserved = observed.filter((o) => isUncertainState(states.get(o.pid)));
    let groupAlive = false;
    if (posixGroup) {
      try {
        process.kill(-pid, 0);
        groupAlive = true;
      } catch {
        groupAlive = false;
      }
    }
    if (lingering.length > 0 || uncertainObserved.length > 0 || groupAlive) {
      evidence = await terminateTree({
        root: rootIdentity,
        known: observed,
        posixGroup,
        rootHandleLive,
        graceMs: ctx.graceMs ?? DEFAULT_LIMITS.terminationGraceMs,
        verifyTimeoutMs: ctx.verifyTimeoutMs ?? DEFAULT_LIMITS.verifyTimeoutMs,
        platform,
        ...(ctx.terminateDeps !== undefined ? { deps: ctx.terminateDeps } : {}),
      });
      diagnostics.reasons.push(
        `lingering descendants after exit: ${lingering.length}${uncertainObserved.length > 0 ? `, unverifiable: ${uncertainObserved.length}` : ''}${groupAlive ? ' (process group still populated)' : ''}`,
      );
    }
  }
  diagnostics.observedDescendants = tracker.observed().length;
  diagnostics.termination = evidence;

  // Streams: bounded wait for close (a surviving descendant may hold a pipe open).
  if (!(await waitFor(closed, 2_000))) {
    child.stdout!.destroy();
    child.stderr!.destroy();
  }
  if (stopReason === null) outputClosed = true;

  const exitData = exitInfo as { code: number | null; signal: NodeJS.Signals | null } | null;
  // Windows: the provider's exit code comes from the launcher, never from the launcher's own exit.
  const exitCode = channel !== null ? ((providerExit as { code: number } | null)?.code ?? null) : (exitData?.code ?? null);
  const signal = channel !== null ? null : (exitData?.signal ?? null);
  diagnostics.stdoutBytes = stdout.total;
  diagnostics.stderrBytes = stderr.total;
  diagnostics.stdoutTruncated = stdout.truncated;
  diagnostics.stderrTruncated = stderr.truncated;
  Object.assign(activity, outputShape(stdout.text()), { errorSigns: errorSigns(stderr.text()) });
  diagnostics.stderrExcerpt = excerpt(redact(stderr.text(), { literals: ctx.redactLiterals ?? [] }), 2_000);

  let outcome: Outcome;
  let replyText: string | undefined;
  let reportedModels: readonly string[] | undefined;
  let reportedCalls: AttemptResult['reportedCalls'];
  let accepted = false;
  if (stopReason !== null) {
    outcome = stopReason;
  } else {
    const parsed = parseOutput(spec.outputFormat, stdout.text());
    if (parsed.kind === 'reply' || parsed.kind === 'invalid') reportedCalls = parsed.calls;
    diagnostics.parseNote = parsed.kind === 'invalid' || parsed.kind === 'error' ? parsed.note : null;
    outcome = classifyOutcome({ parse: parsed, exitCode, externalSignal: signal, stdoutTruncated: stdout.truncated, stdoutBytes: stdout.total });
    if ((outcome === 'success' || outcome === 'refusal') && (parsed.kind === 'reply' || parsed.kind === 'refusal')) {
      accepted = ctx.registry.acceptResult(spec.runId, attemptId);
      if (accepted) {
        replyText = parsed.text;
        if (parsed.kind === 'reply') reportedModels = parsed.models;
      }
    }
    ctx.registry.close(attemptId, outcome);
  }

  let treeTerminated: AttemptResult['treeTerminated'] = 'not-needed';
  if (evidence !== null) {
    if (evidence.status === 'contained') treeTerminated = true;
    else if (evidence.status === 'survivors') treeTerminated = false;
    else treeTerminated = 'unknown';
    if (evidence.status !== 'contained') {
      // C-3: a protocol violation keeps the provider root on record until it is independently confirmed gone.
      const violated = containmentEv?.basis === 'protocol-violation';
      const rootPids = violated && containmentEv?.providerPid != null ? [containmentEv.providerPid] : [];
      const pids = [...new Set([...evidence.survivors, ...evidence.uncertain, ...rootPids])];
      ctx.registry.markUnresolved(attemptId, pids, violated ? 'containment-evidence-invalid' : evidence.status === 'survivors' ? 'survivors' : 'identity-uncertain');
      if (violated) diagnostics.reasons.push('containment status unknown: the launcher broke the control protocol (its reports are not trusted)');
      diagnostics.reasons.push(`unresolved work: ${pids.length} process(es) not confirmed terminated; further launches are blocked`);
    }
  }

  // Quota or login problems pause the run: no retry, no provider switch.
  if (outcome === 'quota_reached' || outcome === 'login_required') ctx.registry.pauseRun(spec.runId, outcome);

  writeLog(ctx, { event: 'ended', attemptId, runId: spec.runId, outcome, exitCode, signal, accepted, treeTerminated });

  return {
    ...base,
    attemptId,
    outcome,
    accepted,
    dispatched: true,
    pid: channel !== null ? (containmentEv?.providerPid ?? null) : pid,
    exitCode,
    signal,
    endedAt: nowIso(),
    treeTerminated,
    ...(replyText !== undefined ? { replyText } : {}),
    ...(reportedModels !== undefined ? { reportedModels } : {}),
    ...(reportedCalls !== undefined ? { reportedCalls } : {}),
    cwd,
    diagnostics,
  };
}

/**
 * The single launch path (proposal 7.2; tests T2 to T6, T9 to T18, T23).
 *
 * Order of checks, all before any process is created:
 *   1. input bounds            -> rejected_input
 *   2. billing guard           -> blocked_billing
 *   3. executable resolved     -> unavailable
 *   4. M0A execution policy    -> unsupported (only the fake provider may run)
 *   5. registry reservation    -> rejected_duplicate / blocked_unresolved_work /
 *                                 budget_exhausted / run_paused
 * Then: empty per-attempt cwd, spawn with shell: false and an allowlisted env,
 * bounded stdin/stdout/stderr, a deadline, manual Stop, descendant tracking,
 * tree termination with verification, late-output rejection, and one result.
 *
 * There is no retry and no provider switching anywhere in this module.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AttemptRegistry } from './attempt-registry.ts';
import { checkBillingGuard } from './billing-guard.ts';
import { classifyOutcome, parseOutput } from './output-parse.ts';
import { DescendantTracker, getIdentity, probeStates, terminateTree, type TerminateDeps } from './process-tree.ts';
import { excerpt, redact } from './redact.ts';
import { isDispatchableKind } from './resolve-executable.ts';
import {
  DEFAULT_LIMITS,
  isUncertainState,
  type AttemptResult,
  type ExecutionPolicy,
  type LaunchSpec,
  type Outcome,
  type ProcessIdentity,
  type RedactedDiagnostics,
  type TreeTerminationEvidence,
} from './types.ts';

export interface HarnessContext {
  registry: AttemptRegistry;
  policy: ExecutionPolicy;
  /** Directory under which a new empty working directory is created per attempt. */
  workRoot: string;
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
  };
}

export interface LaunchRecord {
  at: string;
  provider: string;
  executableBaseName: string;
  scenario: string | null;
}

const launchLog: LaunchRecord[] = [];

/** Every process this module has created in the current Node process (for T23 evidence). */
export function getLaunchLog(): readonly LaunchRecord[] {
  return launchLog;
}

const REAL_PROVIDER_BASENAMES = /^(codex|claude|grok)(\.(exe|cmd|bat|ps1|com))?$/i;

function samePath(a: string, b: string, platform: NodeJS.Platform): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/**
 * M0A policy: the only process that may be started is the policy's Node
 * runtime running the fake provider script. Returns a refusal reason or null.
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
    reasons: [],
    parseNote: null,
  };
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

export async function runAttempt(spec: LaunchSpec, ctx: HarnessContext): Promise<AttemptResult> {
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

  // 4. Execution policy (M0A: fake provider only).
  const policyRefusal = checkExecutionPolicy(spec, ctx.policy, platform);
  if (policyRefusal !== null) return refuse('unsupported', [policyRefusal]);

  // 5. Reservation (journaled before dispatch).
  const reservation = ctx.registry.reserve(spec.runId, spec.turnKey);
  if (!reservation.ok) return refuse(reservation.outcome, [reservation.reason]);
  const attemptId = reservation.attemptId;

  const cwd = fs.mkdtempSync(path.join(ctx.workRoot, 'attempt-'));
  const posixGroup = platform !== 'win32';

  const stdout = new BoundedBuffer(spec.maxStdoutBytes);
  const stderr = new BoundedBuffer(spec.maxStderrBytes);
  let outputClosed = false; // set when Stop or the deadline fires: later output is discarded
  let stopReason: 'cancelled' | 'timed_out' | null = null;
  let termination: Promise<TreeTerminationEvidence> | null = null;
  let trackerRef: DescendantTracker | null = null;

  // Durable marker: from here on a process may exist (F-003). Recovery treats an
  // attempt with this entry but no PID entry as possibly launched.
  ctx.registry.recordDispatch(attemptId);
  ctx.faultHooks?.afterDispatch?.();

  const child = spawn(spec.executable.absolutePath, [...spec.args], {
    shell: false,
    windowsHide: true,
    cwd,
    env: spec.env.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: posixGroup,
  });
  launchLog.push({
    at: nowIso(),
    provider: spec.provider,
    executableBaseName: path.basename(spec.executable.absolutePath),
    scenario: spec.args[1] ?? null,
  });

  let exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  let spawnError: NodeJS.ErrnoException | null = null;
  const exited = new Promise<void>((resolve) => {
    child.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      diagnostics.exitObservedAt = nowIso();
      resolve();
    });
    child.once('error', (err) => {
      spawnError = err as NodeJS.ErrnoException;
      resolve();
    });
  });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));

  const onData = (buf: BoundedBuffer) => (chunk: Buffer) => {
    if (outputClosed) {
      diagnostics.lateChunksDiscarded++;
      diagnostics.lateBytesDiscarded += chunk.length;
      return;
    }
    buf.push(chunk);
  };
  child.stdout.on('data', onData(stdout));
  child.stderr.on('data', onData(stderr));
  child.stdin.on('error', () => {
    /* child closed stdin early; recorded through exit status */
  });

  if (child.pid === undefined) {
    await exited;
    ctx.registry.close(attemptId, 'unavailable');
    return { ...base, attemptId, outcome: 'unavailable', endedAt: nowIso(), cwd, diagnostics: { ...diagnostics, reasons: [`spawn failed: ${(spawnError as NodeJS.ErrnoException | null)?.code ?? 'unknown'}`] } };
  }

  const pid = child.pid;
  ctx.faultHooks?.afterSpawnBeforeRecord?.(pid);
  // Journal the PID at once (synchronously, before anything else is awaited),
  // so a parent crash leaves the PID on record. The start token follows.
  ctx.registry.recordSpawn(attemptId, pid, posixGroup);
  ctx.faultHooks?.afterSpawnRecordedBeforeIdentity?.(pid);
  /** True while this process holds the child's unreaped handle (ownership evidence, F-002). */
  const rootHandleLive = (): boolean => exitInfo === null && child.exitCode === null && child.signalCode === null;
  // Deliver the prompt on stdin and close it.
  child.stdin.end(spec.stdinText === undefined ? undefined : Buffer.from(spec.stdinText, 'utf8'));
  // Identity (start time) is read without delaying the deadline or Stop handling.
  const identityReady: Promise<ProcessIdentity> = getIdentity(pid, platform).then(
    (id) => id ?? { pid, startToken: null },
    () => ({ pid, startToken: null }),
  );
  writeLog(ctx, { event: 'spawned', attemptId, runId: spec.runId, provider: spec.provider, argCount: spec.args.length, promptBytes: diagnostics.promptBytes });

  const deadline = setTimeout(() => stop('timed_out'), spec.deadlineMs);
  const onAbort = (): void => stop('cancelled');
  spec.signal?.addEventListener('abort', onAbort, { once: true });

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


  function stop(reason: 'cancelled' | 'timed_out'): void {
    if (stopReason !== null || exitInfo !== null) return;
    stopReason = reason;
    outputClosed = true;
    if (reason === 'cancelled') diagnostics.cancelRequestedAt = nowIso();
    else diagnostics.deadlineReachedAt = nowIso();
    // Close the reservation now: any result or output for this attempt is late from here on.
    ctx.registry.close(attemptId, reason);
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
  spec.signal?.removeEventListener('abort', onAbort);

  let evidence: TreeTerminationEvidence | null = null;
  if (termination !== null) {
    evidence = await termination;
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
    child.stdout.destroy();
    child.stderr.destroy();
  }
  if (stopReason === null) outputClosed = true;

  const exitData = exitInfo as { code: number | null; signal: NodeJS.Signals | null } | null;
  const exitCode = exitData?.code ?? null;
  const signal = exitData?.signal ?? null;
  diagnostics.stdoutBytes = stdout.total;
  diagnostics.stderrBytes = stderr.total;
  diagnostics.stdoutTruncated = stdout.truncated;
  diagnostics.stderrTruncated = stderr.truncated;
  diagnostics.stderrExcerpt = excerpt(redact(stderr.text(), { literals: ctx.redactLiterals ?? [] }), 2_000);

  let outcome: Outcome;
  let replyText: string | undefined;
  let accepted = false;
  if (stopReason !== null) {
    outcome = stopReason;
  } else {
    const parsed = parseOutput(spec.outputFormat, stdout.text());
    diagnostics.parseNote = parsed.kind === 'invalid' || parsed.kind === 'error' ? parsed.note : null;
    outcome = classifyOutcome({ parse: parsed, exitCode, externalSignal: signal, stdoutTruncated: stdout.truncated, stdoutBytes: stdout.total });
    if ((outcome === 'success' || outcome === 'refusal') && (parsed.kind === 'reply' || parsed.kind === 'refusal')) {
      accepted = ctx.registry.acceptResult(spec.runId, attemptId);
      if (accepted) replyText = parsed.text;
    }
    ctx.registry.close(attemptId, outcome);
  }

  let treeTerminated: AttemptResult['treeTerminated'] = 'not-needed';
  if (evidence !== null) {
    if (evidence.status === 'contained') treeTerminated = true;
    else if (evidence.status === 'survivors') treeTerminated = false;
    else treeTerminated = 'unknown';
    if (evidence.status !== 'contained') {
      const pids = [...new Set([...evidence.survivors, ...evidence.uncertain])];
      ctx.registry.markUnresolved(attemptId, pids, evidence.status === 'survivors' ? 'survivors' : 'identity-uncertain');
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
    pid,
    exitCode,
    signal,
    endedAt: nowIso(),
    treeTerminated,
    ...(replyText !== undefined ? { replyText } : {}),
    cwd,
    diagnostics,
  };
}

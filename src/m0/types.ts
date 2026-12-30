/**
 * Shared types for the M0A offline execution harness.
 *
 * Provider labels ('codex', 'claude', 'grok') select billing-guard rules and
 * output parsers. Under the 'fake-only' policy (M0A tests and diagnostics)
 * every launch is executed by the fake provider fixture. The
 * 'approved-provider' policy (011A) admits one exact, reviewed command of one
 * approved executable, always with attempt isolation (see ExecutionPolicy).
 */

import type { ContainmentEvidence } from './windows-containment.ts';

export type ProviderId = 'codex' | 'claude' | 'grok' | 'fake';

/** Parser selected for a launch's stdout. */
/**
 * 'claude' is the historical harness rule for Claude Code's JSON output.
 * 'claude-live' adds the requirements of a live reply (011A.1); an approved
 * provider can be started only with it. 'codex-live' is the same for Codex (012A), 'grok-live' for Grok Build (013A).
 * 'claude-investigation' is the separate rule for an investigation through the Reader (016D-1); it never applies to an ordinary question.
 */
export type OutputFormat = 'claude' | 'claude-live' | 'claude-investigation' | 'codex' | 'codex-live' | 'grok' | 'grok-live';

/**
 * How an executable is launched.
 * - exe:    Windows native executable (.exe / .com)
 * - native: POSIX binary (ELF or Mach-O)
 * - script: POSIX file starting with "#!" (interpreter script; may be a shim)
 * - cmd / bat / ps1: Windows script launchers (shims); refused for dispatch
 * - other:  anything else that was found but not recognised
 * - missing: not found
 */
export type LauncherKind = 'exe' | 'native' | 'script' | 'cmd' | 'bat' | 'ps1' | 'other' | 'missing';

export interface ResolvedExecutable {
  /** Requested command name, e.g. "codex". */
  name: string;
  /** Absolute path, or null when missing / rejected. */
  absolutePath: string | null;
  launcherKind: LauncherKind;
  /** Where the path came from. */
  source: 'explicit' | 'path-search' | 'none';
  /** True when the launcher is a shim or script rather than a native binary (where identifiable). */
  isShim: boolean | 'unknown';
  /** Other matches seen on PATH (absolute paths), for diagnostics only. */
  otherCandidates: string[];
  /** Set when resolution refused the request (for example a relative explicit path). */
  rejectedReason?: string;
}

/** Result of building a child environment from the allowlist. Never contains denylisted names. */
export interface ChildEnvPlan {
  env: Record<string, string>;
  /** Names copied from the parent (values are not recorded here). */
  passedNames: string[];
  /** Names present in the parent that were dropped. Names only. */
  droppedNames: string[];
  /** Names explicitly added by Boardroom (provider home, channel marker...). */
  addedNames: string[];
}

export type Outcome =
  | 'success'
  | 'refusal'
  | 'invalid_output'
  | 'timed_out'
  | 'cancelled'
  | 'login_required'
  | 'quota_reached'
  | 'unavailable'
  | 'unsupported'
  | 'blocked_billing'
  | 'interrupted'
  | 'unknown_failure'
  // Added in Assignment 002 (documented deviation): refusals decided by the
  // attempt registry or input validation before any process is created.
  | 'rejected_duplicate'
  | 'blocked_unresolved_work'
  | 'budget_exhausted'
  | 'run_paused'
  | 'rejected_input'
  // Added in Assignment 010B (ADR-007 section 9, step 4c): the runtime work root
  // or an earlier attempt folder does not allow a launch; nothing is reserved.
  | 'blocked_isolation';

/** Outcomes decided before dispatch: no process was created for them. */
export const PRE_DISPATCH_OUTCOMES: readonly Outcome[] = [
  'blocked_billing',
  'unsupported',
  'unavailable',
  'rejected_duplicate',
  'blocked_unresolved_work',
  'budget_exhausted',
  'run_paused',
  'rejected_input',
  'blocked_isolation',
];

export interface ProcessIdentity {
  pid: number;
  /**
   * Platform start token used to detect PID reuse
   * (Linux: /proc starttime; macOS: ps lstart; Windows: CIM CreationDate).
   * null when it could not be read.
   */
  startToken: string | null;
}

/**
 * What is known about one process identity (Assignment 002.1, F-002).
 * - alive: confirmed to be the original process (start token matches), still running.
 * - dead: confirmed terminated (no process holds the PID, or only a zombie).
 * - reused: the PID now belongs to a different process; the original is gone.
 * - unverified: a process holds the PID but its identity cannot be compared
 *   (no recorded start token, or none readable). Never authorizes a signal.
 * - inspection-failed: the process list could not be read. Never authorizes a signal.
 */
export type ProcessState = 'alive' | 'dead' | 'reused' | 'unverified' | 'inspection-failed';

/** States that leave a process unaccounted for (not confirmed gone, not confirmed killable). */
export function isUncertainState(s: ProcessState | undefined): boolean {
  return s === undefined || s === 'unverified' || s === 'inspection-failed';
}

export interface TerminationTarget {
  pid: number;
  /** job-member (Windows, 004A): reported by the launcher as a member of the attempt's Job Object. */
  role: 'root' | 'descendant' | 'group-member' | 'job-member';
  startToken: string | null;
  finalState: ProcessState;
  /** ISO time the process was first observed gone, if observed. */
  goneObservedAt: string | null;
}

export interface TreeTerminationEvidence {
  platform: NodeJS.Platform;
  /** windows-job-object (004A): Windows provider attempts; windows-taskkill remains for recovery of journaled processes only. */
  method: 'posix-process-group' | 'windows-taskkill' | 'windows-job-object' | 'none';
  startedAt: string;
  endedAt: string;
  durationMs: number;
  rootPid: number;
  targets: TerminationTarget[];
  survivors: number[];
  /**
   * contained: every observed target is gone.
   * survivors: at least one observed target is still alive.
   * unknown: identity or liveness could not be established for at least one
   *   target (unverified or inspection-failed); nothing was signalled on that
   *   uncertain evidence and the target is reported as unresolved.
   */
  status: 'contained' | 'survivors' | 'unknown';
  /** PIDs whose state is unverified or inspection-failed at the end (F-002). */
  uncertain: number[];
  /** How the root was judged safe to signal (F-002 evidence). */
  rootAuthority: 'identity-match' | 'owned-handle' | 'none';
  /**
   * observed-processes-only: processes never observed cannot be claimed (POSIX,
   *   and Windows recovery of journaled processes).
   * job-object (004A): every process created inside the attempt's Job Object is
   *   covered by kernel job membership, observed or not. Processes created
   *   outside the job (for example through WMI) are not covered.
   */
  coverage: 'observed-processes-only' | 'job-object';
  /** taskkill exit codes (Windows) or signals sent (POSIX), for evidence. */
  actions: string[];
}

export interface RedactedDiagnostics {
  promptBytes: number;
  /** First 12 hex chars of SHA-256 of the stdin prompt; never the prompt itself. */
  promptSha256Prefix: string | null;
  argCount: number;
  stdoutBytes: number;
  stderrBytes: number;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  /** Redacted, length-limited stderr excerpt. Never used as a reply. */
  stderrExcerpt: string;
  lateChunksDiscarded: number;
  lateBytesDiscarded: number;
  cancelRequestedAt: string | null;
  deadlineReachedAt: string | null;
  exitObservedAt: string | null;
  observedDescendants: number;
  termination: TreeTerminationEvidence | null;
  /** Windows Job Object containment evidence (004A); null on POSIX. */
  containment: ContainmentEvidence | null;
  /** Names-only reasons from the billing guard or registry. */
  reasons: string[];
  parseNote: string | null;
  /** How far the program got (013C): times, counts and fixed codes only. */
  activity: AttemptActivity;
}

/** 'none': only other lines; 'started': an unfinished line or piece of it; 'printed': at least one complete line with answer text. */
export type AnswerText = 'none' | 'started' | 'printed';

/** Null or empty: not observed. Never holds anything the program wrote. */
export interface AttemptActivity {
  processStartedAt: string | null;
  /** The whole question was handed over and standard input was closed. */
  inputClosedAt: string | null;
  firstOutputAt: string | null;
  lastOutputAt: string | null;
  /** Lines per recognized type (output-signs.ts). */
  events: Record<string, number>;
  terminalEventSeen: boolean;
  /** Text of the answer itself, as far as it was printed (014B). */
  answerText: AnswerText;
  /** Fixed codes for what standard error is about. */
  errorSigns: string[];
}

/** Real steps of one attempt, reported as they happen (013C). None of them says that a model is working. */
export type AttemptStage = 'preparing' | 'starting' | 'waiting' | 'ending';

/** One use of a Reader tool as the provider's program reported it (016D-1). Hashes only; compared with Boardroom's own ledger. */
export interface ReportedCall {
  tool: string;
  argumentsSha256: string;
  /** Null when the program reported no readable result for it. */
  resultSha256: string | null;
  /** Bytes of the reported result, so a shortened one can be named (A-078-01); null with resultSha256. */
  resultBytes: number | null;
}

export interface AttemptResult {
  /** null when the launch was refused before a reservation was made. */
  attemptId: string | null;
  runId: string;
  turnKey: string;
  provider: ProviderId;
  outcome: Outcome;
  /** True only when the registry accepted this result for its live reservation. */
  accepted: boolean;
  /** True when a child process was created for this attempt. */
  dispatched: boolean;
  pid: number | null;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  endedAt: string;
  treeTerminated: boolean | 'unknown' | 'not-needed';
  /** Parsed reply (success) or refusal text. Absent for every other outcome. */
  replyText?: string;
  /** Every model name the provider reported for this attempt, never shortened ('claude-live' only). A report, not proof. */
  reportedModels?: readonly string[];
  /** 'claude-investigation' only: every tool call the program reported, in its order. */
  reportedCalls?: readonly ReportedCall[];
  cwd: string | null;
  /**
   * Attempt-folder verdict (010B). Absent when the launch ran without attempt
   * isolation (M0A tests and diagnostics) or no folder was begun. With
   * isolation, accepted and replyText exist only when eligible is true, which
   * is durable in the attempt journal before this result is returned.
   */
  workdir?: WorkdirResult;
  diagnostics: RedactedDiagnostics;
}

/** Identity of an attempt folder: volume serial, file ID and creation time (hex, hex, FILETIME). */
export interface WorkdirIdentity {
  volumeSerial: string;
  fileId: string;
  creationTime: string;
}

/**
 * Condition of an attempt folder (ADR-007 section 12):
 * A1 locked, A2 read-only, A3 other deletion error; U1 inventory bound, U2
 * unreadable or unclassifiable entry; B1 identity, B2 permissions, B3 reparse,
 * B4 hard link, B5 unverifiable; C1 unbound folder, C4 unresolved processes.
 */
export const WORKDIR_CLASSES = ['none', 'A1', 'A2', 'A3', 'U1', 'U2', 'B1', 'B2', 'B3', 'B4', 'B5', 'C1', 'C4'] as const;
export type WorkdirClass = (typeof WORKDIR_CLASSES)[number];
export type WorkdirVerdict = 'verified' | 'failed' | 'unknown';

export interface WorkdirResult {
  verdict: WorkdirVerdict;
  class: WorkdirClass;
  /** Fixed reason code; never a name or path. */
  reason: string;
  /** The attempt folder was removed. */
  removed: boolean;
  eligible: boolean;
  eligibilityReason: string;
}

/** What the harness may start. There is no other mode and no default that starts a provider. */
export type ExecutionPolicy = FakeOnlyPolicy | ApprovedProviderPolicy;

/**
 * One reviewed command of one approved provider executable (011A). Built only
 * by src/live/ after its gate passed. Windows only, always with attempt
 * isolation, and the argument list must equal the reviewed one exactly, so no
 * question text can ever reach the command line.
 */
export interface ApprovedProviderPolicy {
  mode: 'approved-provider';
  provider: 'claude' | 'codex' | 'grok';
  /** Absolute path of the approved native executable. */
  executablePath: string;
  /** Full approved SHA-256; the file is hashed again directly before the launch. */
  sha256: string;
  /** The complete reviewed argument list. */
  args: readonly string[];
  /** Last synchronous check directly before the launch: a fixed refusal code or null. */
  revalidate: () => string | null;
}

/**
 * M0A execution policy: the harness refuses to start any executable other
 * than the Node runtime running the fake provider script.
 */
export interface FakeOnlyPolicy {
  mode: 'fake-only';
  /** Absolute path of test/fixtures/fake-provider.mjs. */
  fakeProviderScript: string;
  /** Absolute path of the Node runtime allowed to run it (normally process.execPath). */
  nodeExecutable: string;
}

export interface LaunchSpec {
  runId: string;
  /** Identifies the turn within the run; one attempt per (runId, turnKey). */
  turnKey: string;
  provider: ProviderId;
  /** Which parser reads stdout. */
  outputFormat: OutputFormat;
  executable: ResolvedExecutable;
  /** Argument array. Never a command string; never passed through a shell. */
  args: readonly string[];
  stdinText?: string;
  env: ChildEnvPlan;
  /**
   * Names (only) of variables present in the parent environment, used by the
   * billing guard. Values are never needed or read.
   */
  parentEnvNames: readonly string[];
  /** Dedicated (simulated in M0A) provider home directory, if any. */
  providerHome?: string;
  deadlineMs: number;
  maxStdinBytes: number;
  maxStdoutBytes: number;
  maxStderrBytes: number;
  signal?: AbortSignal;
}

export const DEFAULT_LIMITS = {
  /** v0.3: 120 seconds per launch. */
  deadlineMs: 120_000,
  maxStdinBytes: 256 * 1024,
  maxStdoutBytes: 1024 * 1024,
  maxStderrBytes: 64 * 1024,
  /** SIGTERM grace before SIGKILL on POSIX. */
  terminationGraceMs: 500,
  /** How long to keep checking that terminated processes are gone. */
  verifyTimeoutMs: 10_000,
} as const;

/** v0.3 Council execution budget (preserved unchanged; no recovery functionality). */
export const COUNCIL_ATTEMPT_LIMIT = 6;

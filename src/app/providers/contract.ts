/**
 * Application-facing provider contract (Assignment 006A, M1).
 *
 * Spec v0.3: each adapter exposes probe, invoke and cancel. Invoke receives a
 * server-assigned attempt ID, bounded text, a deadline and a cancellation
 * signal, and returns reply text, the provider-reported model if available and
 * an outcome. Cancellation is the AbortSignal passed to invoke.
 *
 * This folder holds only simulated adapters. The one production adapter (011A,
 * src/live/adapter.ts) wraps the harness (src/m0/spawn-attempt.ts) and
 * fills IntegrityEvidence from its execution and containment evidence.
 */

export type ProviderId = 'codex' | 'claude' | 'grok';
export const PROVIDERS: readonly ProviderId[] = ['codex', 'claude', 'grok'];
export const PROVIDER_LABELS: Readonly<Record<ProviderId, string>> = { codex: 'Codex', claude: 'Claude Code', grok: 'Grok Build' };

export function isProviderId(x: unknown): x is ProviderId {
  return x === 'codex' || x === 'claude' || x === 'grok';
}

export type TurnRole = 'ask' | 'independent' | 'critique' | 'rebuttal' | 'summary';

/** Outcomes an adapter may report (v0.3 list, plus the refusal and integrity cases M1 needs). */
export type AdapterOutcome =
  | 'success'
  | 'refusal'
  | 'failed'
  | 'timed_out'
  | 'cancelled'
  | 'quota_reached'
  | 'login_required'
  | 'unavailable'
  | 'unsupported'
  | 'invalid_response'
  /** The provider answered, but what was checked afterwards does not allow the answer (013C). */
  | 'integrity_failed'
  | 'unknown_failure';

/**
 * Real steps of a live attempt, in this order (013C). They describe what
 * Boardroom does. None of them says that the provider's model is working.
 */
export const ATTEMPT_STAGES = ['checking', 'preparing', 'starting', 'waiting', 'ending'] as const;
export type AttemptStageName = (typeof ATTEMPT_STAGES)[number];

/** Something found next to the outcome, which it never replaces (A-056-03). Fixed code and fixed sentence. */
export interface AttemptFinding {
  code: string;
  text: string;
}

/** What a live attempt showed: times, counts and fixed codes; never provider text, a path or a name from a folder (013C). */
export interface AttemptEvidence {
  primary: string;
  code: string | null;
  findings: AttemptFinding[];
  launched: boolean;
  processStartedAt: string | null;
  /** Milliseconds after the start of the provider's process; null when it was not observed. */
  questionHandedOverMs: number | null;
  firstOutputMs: number | null;
  lastOutputMs: number | null;
  endedMs: number | null;
  endedByItself: boolean;
  exitCode: number | null;
  outputBytes: number;
  errorBytes: number;
  events: Record<string, number>;
  terminalEventSeen: boolean;
  /** Answer text that was printed, whatever became of it; absent before 014B. */
  answerText?: 'none' | 'started' | 'printed';
  errorSigns: string[];
  /** Connection setting Boardroom asked the program for, never proof of what was used (013D). Null: none; absent before 013D. */
  requestedTransport?: string | null;
  /** Processes of the attempt when the program ended or was stopped, launcher not included. */
  processesAtEnd: number | null;
  processesSettled: boolean;
  workFolderRemoved: boolean | null;
}

/**
 * Execution and containment evidence supplied by the adapter for one attempt.
 * - source 'simulated': produced in-process by a simulated adapter; it can
 *   never establish real process or Windows containment.
 * - source 'process': reserved for M2 production adapters (job-object
 *   containment, process-tree termination, launcher protocol).
 */
export interface IntegrityEvidence {
  source: 'simulated' | 'process';
  /** Process tree state after the attempt; 'not-applicable' only for simulated evidence. */
  processTree: 'terminated' | 'survivors' | 'unknown' | 'not-applicable';
  /** 'simulated' only for simulated evidence; 'job-object-contained' required for production. */
  containment: 'job-object-contained' | 'not-contained' | 'unknown' | 'simulated';
  /** Work the adapter could not confirm finished (for example a child still running). */
  unresolvedWork: boolean;
  /** The adapter or launcher broke its protocol (unexpected frames, malformed result...). */
  protocolViolation: boolean;
  /** Output was cut at the adapter's bound. */
  outputTruncated: boolean;
}

/** One item of the bounded input given to an adapter, with its source for audit and tests. */
export interface ContextItem {
  kind: 'history' | 'question' | 'turn';
  /** Message ID (history, question) or attempt ID (earlier turn). */
  sourceId: string;
  /** 'human' or provider of the item. */
  author: 'human' | ProviderId;
  /** Council turn number for kind 'turn'. */
  turn?: number;
  role?: TurnRole;
  text: string;
}

/**
 * One turn before a live provider's own form is applied (013D). Boardroom's
 * rendered text, and the parts it was rendered from.
 */
export interface OutboundTurn {
  /** The rendered turn. A provider without a form of its own sends exactly this. */
  text: string;
  /** Boardroom's fixed instruction for the turn. */
  instruction: string;
  items: readonly ContextItem[];
  omittedHistory: number;
}

export interface InvokeRequest {
  attemptId: string;
  runId: string;
  mode: 'ask' | 'council';
  turn: number;
  role: TurnRole;
  /** Rendered, bounded prompt text: exactly what a real client would receive on stdin. */
  prompt: string;
  /** The structured items the prompt was rendered from. */
  items: readonly ContextItem[];
  /** Milliseconds the coordinator allows before it aborts the attempt. */
  deadlineMs: number;
  /** Aborted on manual stop or deadline. */
  signal: AbortSignal;
  /** Live adapters only: called when a step really begins, also after Stop while the attempt is being ended. */
  onStage?: (stage: AttemptStageName) => void;
  /** A live Council turn that runs under the approval of the whole Council (015A). */
  automatic?: boolean;
}

export interface InvokeResult {
  /** Must echo the request's attempt and run IDs; a mismatch makes the reply ineligible. */
  attemptId: string;
  runId: string;
  outcome: AdapterOutcome;
  replyText?: string;
  reportedModel?: string | null;
  integrity: IntegrityEvidence;
  /** A plain sentence chosen by the adapter that explains the outcome (011A). Never provider text. */
  note?: string;
  /** Live adapters only (013C). */
  evidence?: AttemptEvidence;
}

export interface ProbeResult {
  available: boolean;
  /** Plain-language reason when unavailable. */
  reason?: string;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  /** True for in-process simulations. A real adapter is accepted only as the coordinator's `live` option. */
  readonly simulated: boolean;
  probe(): Promise<ProbeResult>;
  invoke(request: InvokeRequest): Promise<InvokeResult>;
}

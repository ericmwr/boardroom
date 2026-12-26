/**
 * Application-facing provider contract (Assignment 006A, M1).
 *
 * Spec v0.3: each adapter exposes probe, invoke and cancel. Invoke receives a
 * server-assigned attempt ID, bounded text, a deadline and a cancellation
 * signal, and returns reply text, the provider-reported model if available and
 * an outcome. Cancellation is the AbortSignal passed to invoke.
 *
 * This folder holds only simulated adapters. The one production adapter (011A,
 * src/live/claude-adapter.ts) wraps the harness (src/m0/spawn-attempt.ts) and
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
  | 'unknown_failure';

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

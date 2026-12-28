/**
 * The initial live-call policy (Assignment 011A) and the authorizations it
 * waits for.
 *
 * Everything here is a reviewed constant. There is no setting, environment
 * variable, command-line option or browser control that raises a limit or
 * grants an authorization: options may only make the policy stricter.
 * LIVE_AUTHORIZATION and APPROVED_EXECUTABLE_IDENTITIES
 * (src/readiness/identity.ts) change only in a reviewed change made under a
 * separately authorized assignment. Filled in by Assignments 011B (Claude),
 * 012B (Codex) and 013B (Grok).
 */

export interface LivePolicy {
  /** The provider program's own time, measured by the harness from its launch. */
  providerTimeoutMs: number;
  /** Everything together: isolation checks before, the provider's time, verification and cleanup after. */
  overallTimeoutMs: number;
  maxPromptBytes: number;
  maxStdoutBytes: number;
  maxStderrBytes: number;
  /** The first verification call shares no earlier messages. */
  sharedHistoryAllowed: boolean;
}

/** Time for the isolation checks around the provider (each is one or more PowerShell runs). A proposal, not a measurement. */
export const ISOLATION_ALLOWANCE_MS = 240_000;
export const MAX_PROVIDER_TIMEOUT_MS = 120_000;
export const MIN_PROVIDER_TIMEOUT_MS = 5_000;

export const LIVE_POLICY: Readonly<LivePolicy> = {
  providerTimeoutMs: MAX_PROVIDER_TIMEOUT_MS,
  overallTimeoutMs: MAX_PROVIDER_TIMEOUT_MS + ISOLATION_ALLOWANCE_MS,
  maxPromptBytes: 256 * 1024,
  maxStdoutBytes: 1024 * 1024,
  maxStderrBytes: 64 * 1024,
  sharedHistoryAllowed: false,
};

/** The policy with a shorter provider timeout. Throws for anything that is not stricter. */
export function tightenedPolicy(providerTimeoutMs: number | null): LivePolicy {
  if (providerTimeoutMs === null) return { ...LIVE_POLICY };
  if (!Number.isInteger(providerTimeoutMs) || providerTimeoutMs < MIN_PROVIDER_TIMEOUT_MS || providerTimeoutMs > MAX_PROVIDER_TIMEOUT_MS) {
    throw new Error(`the live provider timeout must be ${MIN_PROVIDER_TIMEOUT_MS} to ${MAX_PROVIDER_TIMEOUT_MS} ms`);
  }
  return { ...LIVE_POLICY, providerTimeoutMs, overallTimeoutMs: providerTimeoutMs + ISOLATION_ALLOWANCE_MS };
}

export interface LiveAuthorization {
  /** Lifetime number of launches of this provider Eric has authorized, counted in the attempt journal. */
  callBudget: number;
  /** The accepted record of the 010D Windows run, or null while it is pending. */
  nativeIsolationRecord: string | null;
  /** Eric signed in and confirmed it, following the reviewed procedure. Never inferred from files. */
  signInConfirmed: boolean;
  /** The full model name to request; without a pinned name a fallback could not be noticed. */
  model: string | null;
}

/**
 * Approved by Eric in Assignment 011B. The budget is a lifetime maximum: it
 * counts every launch ever made and never replenishes.
 */
export const LIVE_AUTHORIZATION: Readonly<LiveAuthorization> = {
  callBudget: 3,
  nativeIsolationRecord: 'docs/reviews/M0B-prep/011B-windows-evidence-record.md, run 20261227T004030-649Z',
  signInConfirmed: true,
  model: 'claude-sonnet-4-6',
};

/**
 * Codex, approved by Eric in Assignment 012B. Its lifetime budget is its own:
 * no launch of Claude counts here and the other way round. The isolation
 * record is the accepted one: attempt folders, launcher and cleanup are the
 * same code for every provider.
 */
export const CODEX_LIVE_AUTHORIZATION: Readonly<LiveAuthorization> = {
  callBudget: 3,
  nativeIsolationRecord: LIVE_AUTHORIZATION.nativeIsolationRecord,
  signInConfirmed: true,
  model: 'gpt-6.2-sol',
};

/**
 * Grok, approved by Eric in Assignment 013B. A lifetime budget of its own, as
 * for the two others; the isolation record is about Boardroom's own launch
 * path, which is the same code for every provider.
 */
export const GROK_LIVE_AUTHORIZATION: Readonly<LiveAuthorization> = {
  callBudget: 3,
  nativeIsolationRecord: LIVE_AUTHORIZATION.nativeIsolationRecord,
  signInConfirmed: true,
  model: 'grok-4.7',
};

/** A full model name; aliases such as "opus" can change their meaning and are refused. */
export const MODEL_NAME = /^claude-[a-z0-9]+(?:-[a-z0-9]+)+$/;
/** The same for Codex: a version and a variant, for example the form gpt-1.2-name. */
export const CODEX_MODEL_NAME = /^gpt-\d+(?:\.\d+)?(?:-[a-z0-9]+)+$/;
/** The same for Grok, only its own models: others in Grok Build use paid credit from the first use. Fast variants use up more of the plan. */
export const GROK_MODEL_NAME = /^grok-\d+\.\d+(?!.*fast)(?:-[a-z0-9]+)*$/;

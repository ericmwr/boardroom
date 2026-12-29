/**
 * JSON shapes of the local application API (Assignment 007A, M3).
 *
 * Shared by the server (src/server/) and the browser client (web/src/), so this
 * file imports nothing. Everything here is a read model of stored state; the
 * browser never decides turn order, budgets or eligibility.
 */

export type ApiProviderId = 'codex' | 'claude' | 'grok';
export type ApiRunStatus = 'running' | 'paused' | 'stopping' | 'completed' | 'incomplete' | 'cancelled' | 'interrupted';
export type ApiTurnRole = 'ask' | 'independent' | 'critique' | 'rebuttal' | 'summary';

export interface ApiSession {
  /** Sent back in the X-Boardroom-CSRF header with every command. */
  csrf: string;
  instanceId: string;
  userName: string;
  /** Simulated mode is always available and is the default; ApiAppState.live describes live mode. */
  simulated: true;
  version: string;
  providers: ApiProvider[];
  limits: { maxTextChars: number; maxContextMessages: number };
  /** The project functions are part of this Boardroom (016C). Whether they can be used on this PC is in ProjectsView. */
  projects: boolean;
}

export interface ApiProvider {
  id: ApiProviderId;
  label: string;
  available: boolean;
  simulated: boolean;
  /** Plain-language reason when unavailable. */
  reason: string | null;
}

export interface ApiChannelSummary {
  id: string;
  name: string;
  createdAt: string;
  messageCount: number;
  runCount: number;
  lastActivityAt: string;
  hasActiveRun: boolean;
}

export interface ApiRecentRun {
  id: string;
  channelId: string;
  channelName: string;
  title: string;
  mode: 'ask' | 'council';
  status: ApiRunStatus;
  createdAt: string;
  execution: 'simulated' | 'live';
}

export interface ApiLiveCheck {
  id: string;
  label: string;
  state: 'ok' | 'missing' | 'blocked' | 'not-checked';
  detail: string;
}

/** Providers that can be asked live. */
export type ApiLiveProvider = 'claude' | 'codex' | 'grok';

/** The live Ask of one provider (011A, 012A). Reading it is passive; only POST /api/live/check runs the checks. */
export interface ApiLive {
  /** False when Boardroom was started without --work-root. */
  configured: boolean;
  ready: boolean;
  /** Why a live Ask cannot start now; null when ready. */
  reason: string | null;
  checking: boolean;
  checkedAt: string | null;
  checks: ApiLiveCheck[];
  callBudget: number;
  callsUsed: number | null;
  /** The approved model, or null while none is approved. */
  model: string | null;
  /** Requested reasoning effort; null when Boardroom sets none. */
  reasoning: string | null;
  /** Fixed instructions sent together with the approved text; empty when they are part of that text (Grok, 013D). */
  instructions: string;
  providerTimeoutMs: number;
  overallTimeoutMs: number;
  sharedHistoryAllowed: boolean;
}

/** The live Council (014A). Reading it is passive. Launches are each provider's own lifetime budget. */
export interface ApiCouncil {
  configured: boolean;
  /** True when a live Council could start now. */
  available: boolean;
  /** Why it cannot, most important first. */
  reasons: string[];
  /** Eric's recorded decisions. */
  decisions: { id: string; label: string; question: string; recorded: boolean }[];
  /** The one more that a Council under one approval needs (015A); null when live mode is not configured. */
  automatic: { id: string; label: string; question: string; recorded: boolean } | null;
  providers: {
    provider: ApiProviderId;
    authorized: number;
    /** Null until the attempt record has been read. */
    used: number | null;
    remaining: number | null;
    /** Launches one complete Council needs. */
    needed: number;
    /** Of the remaining ones, held for turns the active Council has not sent yet. */
    reserved: number;
    ready: boolean;
  }[];
}

export interface ApiAppState {
  council: ApiCouncil;
  live: Record<ApiLiveProvider, ApiLive>;
  instanceId: string;
  channels: ApiChannelSummary[];
  recentRuns: ApiRecentRun[];
  activeRun: { id: string; channelId: string; status: ApiRunStatus } | null;
  reviewRequired: { id: string; channelId: string }[];
  unresolvedWork: boolean;
}

export interface ApiMessage {
  id: string;
  seq: number;
  authorKind: 'human' | 'agent';
  provider: ApiProviderId | null;
  text: string;
  runId: string | null;
  attemptId: string | null;
  simulated: boolean;
  createdAt: string;
  /** Set on a human message that is the question of a run. */
  questionOf: string | null;
}

export type ApiTurnState = 'completed' | 'active' | 'pending' | 'failed';

export type ApiAttemptStage = 'checking' | 'preparing' | 'starting' | 'waiting' | 'ending';

/** What a live attempt showed besides its outcome: times, counts and fixed codes (013C). */
export interface ApiAttemptEvidence {
  primary: string;
  code: string | null;
  findings: { code: string; text: string }[];
  launched: boolean;
  processStartedAt: string | null;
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
  /** Absent for attempts from before 014B. */
  answerText?: 'none' | 'started' | 'printed';
  errorSigns: string[];
  requestedTransport?: string | null;
  processesAtEnd: number | null;
  processesSettled: boolean;
  workFolderRemoved: boolean | null;
}

export interface ApiAttempt {
  id: string;
  attemptNo: number;
  turn: number;
  speaker: ApiProviderId;
  role: ApiTurnRole;
  status: 'dispatched' | 'settled';
  outcome: string | null;
  eligible: boolean;
  reason: string | null;
  messageId: string | null;
  lateResultRejected: boolean;
  dispatchedAt: string;
  settledAt: string | null;
  /** The provider call behind this attempt has ended (it can end after Stop). */
  adapterSettled: boolean;
  reportedModel: string | null;
  /** Live only: the real steps so far, in order, each with the time it began. */
  stages: { stage: ApiAttemptStage; at: string }[];
  /** Live only; null until the provider call has ended, and for attempts from before 013C. */
  evidence: ApiAttemptEvidence | null;
}

export interface ApiPlannedTurn {
  turn: number;
  speaker: ApiProviderId;
  role: ApiTurnRole;
  sees: number[];
  state: ApiTurnState;
}

/** The exact text of one live Council turn that waits for Eric's decision (014A). */
export interface ApiApproval {
  id: string;
  turn: number;
  speaker: ApiProviderId;
  role: ApiTurnRole;
  text: string;
  sha256: string;
  expiresAt: string;
  /** The earlier answers inside that text. */
  shares: { turn: number; speaker: ApiProviderId; role: ApiTurnRole; text: string }[];
}

export type ApiCouncilApprovalMode = 'automatic' | 'manual';

/** What the final synthesis says about itself; Boardroom judges nothing (014A). */
export interface ApiSynthesis {
  disagreement: 'yes' | 'none-reported' | 'not-stated';
  missingSections: string[];
}

export interface ApiRun {
  id: string;
  channelId: string;
  mode: 'ask' | 'council';
  execution: 'simulated' | 'live';
  askProvider: ApiProviderId | null;
  status: ApiRunStatus;
  statusReason: string | null;
  pauseRequested: boolean;
  attemptLimit: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  nextTurn: number;
  totalTurns: number;
  questionMessageId: string;
  question: string;
  createdAt: string;
  endedAt: string | null;
  reviewRequired: boolean;
  reviewedAt: string | null;
  plan: ApiPlannedTurn[];
  attempts: ApiAttempt[];
  /** A running live Council only: checking the next speaker, waiting for Eric, or a turn is on its way. */
  phase: 'checking' | 'approval' | 'sending' | null;
  approval: ApiApproval | null;
  /** A live Council only: working time of its launches; waiting for Eric does not count. */
  working: { usedMs: number; limitMs: number } | null;
  /** A live Council only: how it was started, and Eric's approval of the whole of it (015A). */
  councilApproval: ApiCouncilApprovalMode | null;
  /** Null for a Council approved turn by turn. Once ended, every remaining turn waits for Eric. */
  wholeApproval: { active: boolean; approvedAt: string; expiresAt: string; endReason: string | null } | null;
  synthesis: ApiSynthesis | null;
  context: { position: number; messageId: string; authorKind: 'human' | 'agent'; provider: ApiProviderId | null; text: string }[];
  missingTurns: number[];
}

export interface ApiChannelView {
  channel: { id: string; name: string; createdAt: string };
  messages: ApiMessage[];
  runs: ApiRun[];
}

export type ApiCommandResult =
  | { ok: true; channelId?: string; messageId?: string; runId?: string; note?: string }
  | { ok: false; code: string; message: string; runId?: string };

export type ApiStartPreview =
  | {
      ok: true;
      mode: 'ask' | 'council';
      execution: 'simulated' | 'live';
      inputSha256: string;
      provider: ApiProviderId | null;
      attemptLimit: number;
      blockers: { code: string; message: string; runId?: string }[];
      context: { messageId: string; seq: number; author: 'human' | ApiProviderId; text: string }[];
      question: string;
      plan: { turn: number; speaker: ApiProviderId; role: string; sees: number[]; instruction: string }[];
      firstTurnInput: string;
      sharedChars: number;
      maxInputChars: number;
      omittedHistory: number;
      tooLarge: string | null;
      /** Live Council only (015A). */
      council: {
        approval: ApiCouncilApprovalMode;
        requested: { provider: ApiProviderId; model: string | null; reasoning: string | null; answerTimeMs: number }[];
        maxLaunches: number;
        workingLimitMs: number;
        approvalValidMs: number;
      } | null;
    }
  | { ok: false; code: string; message: string };

/** Server-sent event payloads (event name "update"). */
export type ApiStreamEvent =
  | { type: 'hello'; instanceId: string }
  | { type: 'run'; runId: string; channelId: string | null; event: string; seq: number }
  | { type: 'change'; scope: 'channels' | 'channel'; channelId: string | null }
  /** Projects (016C); null: the list of projects. */
  | { type: 'change'; scope: 'projects'; projectId: string | null };

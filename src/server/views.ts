/**
 * Read models for the browser (Assignment 007A, M3). Reads only: building a
 * view never starts, resumes or retries work.
 */
import { activeLimitMs, activeUsedMs, type Coordinator, turnsLeft } from '../app/coordinator.ts';
import type { Db } from '../app/db.ts';
import { planFor } from '../app/plan.ts';
import { PROVIDERS } from '../app/providers/contract.ts';
import { startLinesOnly } from '../app/evidence.ts';
import { store, type AttemptRow, type RunRow } from '../app/store.ts';
import { readSynthesis } from '../app/synthesis.ts';
import type { ApiAppState, ApiLive, ApiAttempt, ApiAttemptEvidence, ApiAttemptStage, ApiChannelSummary, ApiChannelView, ApiCouncil, ApiMessage, ApiPlannedTurn, ApiRecentRun, ApiRun, ApiTurnState } from './api-types.ts';

const ACTIVE = new Set(['running', 'paused', 'stopping']);

export function title(question: string, max = 72): string {
  const one = question.replace(/\s+/g, ' ').trim();
  return one.length <= max ? one : `${one.slice(0, max - 1).trimEnd()}…`;
}

/** Live mode when Boardroom was started without a work root: visible, explained and off. */
export const LIVE_NOT_CONFIGURED: ApiLive = {
  configured: false, ready: false, reason: 'Boardroom was started without its work folder (--work-root), so live mode is off.', checking: false, checkedAt: null, checks: [],
  callBudget: 0, callsUsed: null, model: null, reasoning: null, instructions: '', providerTimeoutMs: 0, overallTimeoutMs: 0, sharedHistoryAllowed: false,
};

function councilView(db: Db, coord: Coordinator, live: ApiAppState['live'], decisions: ApiCouncil['decisions'], automatic: ApiCouncil['automatic']): ApiCouncil {
  const active = store.activeRun(db);
  const council = active?.execution === 'live' && active.mode === 'council' ? active : undefined;
  const sending = council !== undefined && store.attempts(db, council.id).some((a) => a.status === 'dispatched');
  const next = council === undefined ? 7 : council.next_turn + (sending ? 1 : 0);
  const problems = coord.liveCouncilProblems();
  return {
    configured: PROVIDERS.every((p) => live[p].configured), available: problems.length === 0, reasons: problems.map((p) => p.message), decisions, automatic,
    providers: PROVIDERS.map((p) => {
      const { callBudget, callsUsed, ready } = live[p];
      return { provider: p, authorized: callBudget, used: callsUsed, remaining: callsUsed === null ? null : Math.max(0, callBudget - callsUsed), needed: turnsLeft(p, 1), reserved: turnsLeft(p, next), ready };
    }),
  };
}

export function appState(db: Db, coord: Coordinator, instanceId: string, live: ApiAppState['live'] = { claude: LIVE_NOT_CONFIGURED, codex: LIVE_NOT_CONFIGURED, grok: LIVE_NOT_CONFIGURED }, decisions: ApiCouncil['decisions'] = [], automatic: ApiCouncil['automatic'] = null): ApiAppState {
  const channels: ApiChannelSummary[] = (db.prepare(
    `SELECT c.id, c.name, c.created_at,
       (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id) AS message_count,
       (SELECT COUNT(*) FROM runs r WHERE r.channel_id = c.id) AS run_count,
       COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.channel_id = c.id), c.created_at) AS last_activity,
       EXISTS (SELECT 1 FROM runs r WHERE r.channel_id = c.id AND r.status IN ('running', 'paused', 'stopping')) AS active
     FROM channels c ORDER BY c.created_at, c.name`,
  ).all() as unknown as { id: string; name: string; created_at: string; message_count: number; run_count: number; last_activity: string; active: number }[]).map((r) => ({
    id: r.id, name: r.name, createdAt: r.created_at, messageCount: Number(r.message_count), runCount: Number(r.run_count), lastActivityAt: r.last_activity, hasActiveRun: Number(r.active) === 1,
  }));
  const recentRuns: ApiRecentRun[] = (db.prepare(
    `SELECT r.id, r.channel_id, c.name AS channel_name, r.question, r.mode, r.status, r.created_at, r.execution
     FROM runs r JOIN channels c ON c.id = r.channel_id ORDER BY r.created_at DESC LIMIT 12`,
  ).all() as unknown as { id: string; channel_id: string; channel_name: string; question: string; mode: 'ask' | 'council'; status: RunRow['status']; created_at: string; execution: RunRow['execution'] }[]).map((r) => ({
    id: r.id, channelId: r.channel_id, channelName: r.channel_name, title: title(r.question, 48), mode: r.mode, status: r.status, createdAt: r.created_at, execution: r.execution,
  }));
  const active = store.activeRun(db);
  return {
    live,
    council: councilView(db, coord, live, decisions, automatic),
    instanceId,
    channels,
    recentRuns,
    activeRun: active === undefined ? null : { id: active.id, channelId: active.channel_id, status: active.status },
    reviewRequired: store.unreviewedInterrupted(db).map((r) => ({ id: r.id, channelId: r.channel_id })),
    unresolvedWork: coord.hasUnresolvedWork(),
  };
}

/**
 * A record from before 014B called every timeout with some output "during the answer" (A-063-01). The stored record
 * is never changed; what its own line counts disprove is corrected when it is read.
 */
export function readEvidence(e: ApiAttemptEvidence): ApiAttemptEvidence {
  return e.answerText === undefined && e.primary === 'timeout-during-the-answer' && startLinesOnly(e.events) ? { ...e, primary: 'timeout-after-start-lines-only', answerText: 'none' } : e;
}

/** Steps and evidence of a live run's attempts, from its append-only events (013C). */
function liveDetails(db: Db, run: RunRow): Map<string, Pick<ApiAttempt, 'stages' | 'evidence'>> {
  const out = new Map<string, Pick<ApiAttempt, 'stages' | 'evidence'>>();
  if (run.execution !== 'live') return out;
  for (const e of store.events(db, run.id)) {
    if (e.type !== 'attempt_stage' && e.type !== 'attempt_evidence') continue;
    const { attemptId, ...data } = JSON.parse(e.data) as { attemptId: string } & Record<string, unknown>;
    const d = out.get(attemptId) ?? { stages: [], evidence: null };
    if (e.type === 'attempt_stage') d.stages.push({ stage: data.stage as ApiAttemptStage, at: e.at });
    else d.evidence = readEvidence(data as unknown as ApiAttemptEvidence);
    out.set(attemptId, d);
  }
  return out;
}

function attemptView(a: AttemptRow, messageByAttempt: Map<string, string>, details: Map<string, Pick<ApiAttempt, 'stages' | 'evidence'>>): ApiAttempt {
  return {
    ...(details.get(a.id) ?? { stages: [], evidence: null }),
    id: a.id, attemptNo: a.attempt_no, turn: a.turn, speaker: a.speaker, role: a.role, status: a.status, outcome: a.outcome,
    eligible: a.eligible === 1, reason: a.ineligible_reason, messageId: messageByAttempt.get(a.id) ?? null,
    lateResultRejected: a.late_result_at !== null, dispatchedAt: a.dispatched_at, settledAt: a.settled_at,
    adapterSettled: a.adapter_settled === 1, reportedModel: a.reported_model,
  };
}

/** What only a live Council has: where it stands between Eric and the providers. */
function councilState(db: Db, run: RunRow, attempts: readonly AttemptRow[]): Pick<ApiRun, 'phase' | 'approval' | 'working' | 'councilApproval' | 'wholeApproval'> {
  if (run.execution !== 'live' || run.mode !== 'council') return { phase: null, approval: null, working: null, councilApproval: null, wholeApproval: null };
  const c = store.councilApproval(db, run.id);
  const a = store.openApproval(db, run.id);
  const planned = a === undefined ? undefined : planFor('council', null)[a.turn - 1]!;
  return {
    phase: run.status !== 'running' ? null : attempts.some((x) => x.status === 'dispatched') ? 'sending' : a !== undefined ? 'approval' : 'checking',
    approval: a === undefined ? null : {
      id: a.id, turn: a.turn, speaker: a.speaker, role: a.role, text: a.input_text, sha256: a.input_sha256, expiresAt: a.expires_at,
      shares: attempts.filter((x) => x.eligible === 1 && planned!.sees.includes(x.turn)).map((x) => ({ turn: x.turn, speaker: x.speaker, role: x.role, text: x.reply_text! })),
    },
    working: { usedMs: activeUsedMs(attempts, Date.now()), limitMs: activeLimitMs(db, run) },
    councilApproval: c === undefined ? 'manual' : 'automatic',
    wholeApproval: c === undefined ? null : { active: c.ended_at === null && Date.now() < Date.parse(c.expires_at), approvedAt: c.created_at, expiresAt: c.expires_at, endReason: c.end_reason },
  };
}

export function runView(db: Db, run: RunRow, messageByAttempt?: Map<string, string>): ApiRun {
  const byAttempt = messageByAttempt ?? new Map(store.messages(db, run.channel_id).filter((m) => m.attempt_id !== null && m.run_id === run.id).map((m) => [m.attempt_id!, m.id]));
  const attempts = store.attempts(db, run.id);
  const details = liveDetails(db, run);
  const plan = planFor(run.mode, run.ask_provider);
  const turns: ApiPlannedTurn[] = plan.map((p) => {
    const mine = attempts.filter((a) => a.turn === p.turn);
    let state: ApiTurnState = 'pending';
    if (mine.some((a) => a.eligible === 1)) state = 'completed';
    else if (mine.some((a) => a.status === 'dispatched') && ACTIVE.has(run.status)) state = 'active';
    else if (mine.length > 0) state = 'failed';
    return { turn: p.turn, speaker: p.speaker, role: p.role, sees: [...p.sees], state };
  });
  const last = run.mode === 'council' ? attempts.find((a) => a.role === 'summary' && a.eligible === 1) : undefined;
  const missing = turns.filter((t) => t.state !== 'completed').map((t) => t.turn);
  return {
    id: run.id, channelId: run.channel_id, mode: run.mode, execution: run.execution, askProvider: run.ask_provider, status: run.status, statusReason: run.status_reason,
    pauseRequested: run.pause_requested === 1, attemptLimit: run.attempt_limit, attemptsUsed: run.attempts_used,
    attemptsRemaining: run.attempt_limit - run.attempts_used, nextTurn: run.next_turn, totalTurns: plan.length,
    questionMessageId: run.question_message_id, question: run.question, createdAt: run.created_at, endedAt: run.ended_at,
    reviewRequired: run.status === 'interrupted' && run.reviewed_at === null, reviewedAt: run.reviewed_at,
    plan: turns, attempts: attempts.map((a) => attemptView(a, byAttempt, details)),
    context: store.context(db, run.id).map((c) => ({ position: c.position, messageId: c.message_id, authorKind: c.author_kind, provider: c.provider, text: c.text })),
    ...councilState(db, run, attempts), synthesis: last === undefined ? null : readSynthesis(last.reply_text!),
    missingTurns: missing,
  };
}

export function channelView(db: Db, channelId: string): ApiChannelView | undefined {
  const ch = store.channel(db, channelId);
  if (ch === undefined) return undefined;
  const rows = store.messages(db, channelId);
  const runs = store.runs(db, channelId);
  const questionOf = new Map(runs.map((r) => [r.question_message_id, r.id]));
  const byAttempt = new Map(rows.filter((m) => m.attempt_id !== null).map((m) => [m.attempt_id!, m.id]));
  const messages: ApiMessage[] = rows.map((m) => ({
    id: m.id, seq: m.seq, authorKind: m.author_kind, provider: m.provider, text: m.text, runId: m.run_id, attemptId: m.attempt_id,
    simulated: m.simulated === 1, createdAt: m.created_at, questionOf: questionOf.get(m.id) ?? null,
  }));
  return { channel: { id: ch.id, name: ch.name, createdAt: ch.created_at }, messages, runs: runs.map((r) => runView(db, r, byAttempt)) };
}

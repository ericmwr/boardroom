/**
 * Plain-text views of stored channels and runs (Assignment 006A).
 * Reads only; rendering never starts or resumes work.
 */
import type { Db } from './db.ts';
import { planFor } from './plan.ts';
import { PROVIDER_LABELS } from './providers/contract.ts';
import { store, type RunRow } from './store.ts';

export const SIMULATED_LABEL = 'SIMULATED';

function who(kind: 'human' | 'agent', provider: string | null, simulated: number): string {
  if (kind === 'human') return 'Eric';
  const name = PROVIDER_LABELS[provider as keyof typeof PROVIDER_LABELS] ?? String(provider);
  return simulated === 1 ? `${name} [${SIMULATED_LABEL}]` : name;
}

export function describeRun(run: RunRow): string {
  const what = run.mode === 'ask' ? `Ask (${PROVIDER_LABELS[run.ask_provider!]})` : 'Council';
  return `${what} | status: ${run.status}${run.status_reason !== null ? ` (${run.status_reason})` : ''} | attempts ${run.attempts_used} of ${run.attempt_limit}`;
}

export function renderChannel(db: Db, channelId: string): string[] {
  const lines: string[] = [];
  for (const m of store.messages(db, channelId)) lines.push(`#${m.seq} ${who(m.author_kind, m.provider, m.simulated)}: ${m.text}`);
  return lines;
}

export function renderRun(db: Db, runId: string): string[] {
  const run = store.run(db, runId);
  if (run === undefined) return ['(unknown run)'];
  const plan = planFor(run.mode, run.ask_provider);
  const lines = [`Run ${run.id}`, describeRun(run), `Started ${run.created_at}${run.ended_at !== null ? `, ended ${run.ended_at}` : ''}`];
  const live = run.execution === 'live';
  lines.push(live ? `This run was LIVE: real requests to ${run.mode === 'council' ? 'Codex, Claude Code and Grok Build' : PROVIDER_LABELS[run.ask_provider!]}.` : 'All provider replies in this run are SIMULATED fixtures. Simulated integrity checks establish no real process or Windows containment.');
  const ctx = store.context(db, runId);
  lines.push('', `Frozen context (${ctx.length} selected message(s)):`);
  for (const c of ctx) lines.push(`  - ${who(c.author_kind, c.provider, store.message(db, c.message_id)?.simulated ?? 1)}: ${c.text}`);
  lines.push('', `Question: ${run.question}`);
  for (const a of store.attempts(db, runId)) {
    const head = `Turn ${a.turn} of ${plan.length} | ${PROVIDER_LABELS[a.speaker]} [${live ? 'LIVE' : SIMULATED_LABEL}] | ${a.role} | attempt ${a.attempt_no}`;
    lines.push('', head);
    if (a.eligible === 1) lines.push(a.reply_text!);
    else lines.push(`[${a.outcome ?? 'in progress'}${a.ineligible_reason !== null ? `: ${a.ineligible_reason}` : ''}; not part of the discussion or any later context]`);
    if (a.late_result_at !== null) lines.push(`[a late result arrived at ${a.late_result_at} and was rejected]`);
  }
  const missing = plan.filter((p) => !store.attempts(db, runId).some((a) => a.turn === p.turn && a.eligible === 1));
  if (missing.length > 0 && run.status !== 'running') {
    lines.push('', `Missing required turns: ${missing.map((p) => `${p.turn} (${PROVIDER_LABELS[p.speaker]}, ${p.role})`).join(', ')}. This discussion is INCOMPLETE; no verdict is reported.`);
  }
  return lines;
}

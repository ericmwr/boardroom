/**
 * Helpers for the live Council tests (Assignment 014A). Simulated programs only.
 * Eric's decisions are synthetic here; the repository's own values are checked in LC-01, LC-23 and LC-27.
 */
import assert from 'node:assert/strict';
import { PROVIDERS, type ProviderId } from '../../src/app/providers/contract.ts';
import { type ApprovalRow, store } from '../../src/app/store.ts';
import type { CouncilAuthorization } from '../../src/live/council-policy.ts';
import type { LiveHooks } from '../../src/live/gate.ts';
import type { LivePolicies, LivePolicy } from '../../src/live/policy.ts';
import { appOn, AUTHORIZED, type Bench, CODEX_AUTHORIZED, GROK_AUTHORIZED, liveWorld, type LiveWorld } from './support.ts';

const YES = 'synthetic decision, test only';
export const DECIDED: CouncilAuthorization = { execution: YES, integration: YES, terms: YES, shareWithGrok: YES, shareWithClaude: YES, shareWithCodex: YES, automatic: YES };
/** The state before Assignment 014C: nothing decided, the live Council is switched off. */
export const UNDECIDED: CouncilAuthorization = { execution: null, integration: null, terms: null, shareWithGrok: null, shareWithClaude: null, shareWithCodex: null, automatic: null };
export const ALLOWED: Partial<LiveHooks> = { codexAuthorization: CODEX_AUTHORIZED, grokAuthorization: GROK_AUTHORIZED, councilAuthorization: DECIDED };
/** Exactly one Council. */
export const EXACT: Partial<LiveHooks> = { ...ALLOWED, authorization: { ...AUTHORIZED, callBudget: 2 }, codexAuthorization: { ...CODEX_AUTHORIZED, callBudget: 2 }, grokAuthorization: { ...GROK_AUTHORIZED, callBudget: 2 } };

export type Faults = Record<number, string>;
export interface CouncilBench extends Bench { w: LiveWorld; faults: Faults }

export const answer = (turn: number): string => `SYNTHETIC ANSWER OF TURN ${turn}`;

/** The simulated launcher gets each turn's speaker and answer the moment the turn is dispatched. */
export function councilOn(w: LiveWorld, o: { policies?: LivePolicies; hooks?: Partial<LiveHooks>; policy?: Partial<LivePolicy>; dbFile?: string; channelId?: string; replies?: Record<number, string> } = {}): CouncilBench {
  const { replies, ...rest } = o;
  const b = appOn(w, { ...rest, hooks: { ...ALLOWED, ...o.hooks } });
  const faults: Faults = {};
  b.coord.onEvent((e) => {
    if (e.type !== 'attempt_dispatched') return;
    const turn = e.data.turn as number;
    Object.assign(w.plan, { provider: e.data.speaker, scenario: faults[turn] ?? 'success', reply: replies?.[turn] ?? answer(turn) });
  });
  return Object.assign(b, { w, faults });
}

export async function councilBench(prefix: string, o: Parameters<typeof councilOn>[1] = {}): Promise<CouncilBench> {
  return councilOn(await liveWorld(`lc-${prefix}`, { codex: 'home', grok: 'parts' }), o);
}

export async function checkAll(b: Bench): Promise<void> {
  for (const p of PROVIDERS) await b.live[p].check();
}

let n = 0;
export const requestId = (): string => `council-request-${process.pid}-${n++}`;
export const start = (b: Bench, question: string) => ({ channelId: b.channelId, mode: 'council', question, contextMessageIds: [] as string[], execution: 'live' });

/** Checks all three, previews, starts and waits until turn 1 is shown for approval. */
export async function startCouncil(b: Bench, question = 'Should we buy or rent?'): Promise<string> {
  await checkAll(b);
  const p = b.coord.previewStart(start(b, question));
  assert.ok(p.ok, JSON.stringify(p));
  assert.deepEqual(p.blockers, []);
  const r = b.coord.execute({ kind: 'start-run', actor: 'human', requestId: requestId(), ...start(b, question), confirmedInputSha256: p.inputSha256 });
  assert.ok(r.ok, JSON.stringify(r));
  await b.coord.quiesce();
  return r.runId!;
}

export const automatic = (b: Bench, question: string) => ({ ...start(b, question), councilApproval: 'automatic' });
/** Eric's one approval of a whole Council (015A). Returns at once; the six turns follow by themselves. */
export async function approveWhole(b: Bench, question = 'Should we buy or rent?'): Promise<string> {
  await checkAll(b);
  const p = b.coord.previewStart(automatic(b, question));
  assert.ok(p.ok, JSON.stringify(p));
  assert.deepEqual(p.blockers, []);
  const r = b.coord.execute({ kind: 'start-run', actor: 'human', requestId: requestId(), ...automatic(b, question), confirmedInputSha256: p.inputSha256 });
  assert.ok(r.ok, JSON.stringify(r));
  return r.runId!;
}

export const open = (b: Bench, runId: string): ApprovalRow => {
  const a = store.openApproval(b.db, runId);
  assert.ok(a, JSON.stringify(store.run(b.db, runId)));
  return a;
};
export const approval = (a: ApprovalRow, over: Record<string, unknown> = {}) => ({ kind: 'approve-turn', actor: 'human', runId: a.run_id, approvalId: a.id, turn: a.turn, provider: a.speaker as ProviderId, confirmedInputSha256: a.input_sha256, ...over });

/** Eric reads and approves turn after turn, until `turn` has ended and the next one is shown (or the run ended). */
export async function approveThrough(b: Bench, runId: string, turn: number): Promise<void> {
  while (store.openApproval(b.db, runId) !== undefined && open(b, runId).turn <= turn) {
    const r = b.coord.execute(approval(open(b, runId)));
    assert.ok(r.ok, JSON.stringify(r));
    await b.coord.quiesce();
  }
}

export const status = (b: Bench, runId: string): string => store.run(b.db, runId)!.status;
export const reason = (b: Bench, runId: string): string => store.run(b.db, runId)!.status_reason ?? '';
export const agentTexts = (b: Bench): string[] => store.messages(b.db, b.channelId).filter((m) => m.author_kind === 'agent').map((m) => m.text);
/** Used launches in the order Codex, Claude, Grok. */
export const used = (b: Bench): (number | null)[] => PROVIDERS.map((p) => b.live[p].view().callsUsed);
export const code = (r: { ok: boolean; code?: string }): string => (r.ok ? 'ok' : r.code!);

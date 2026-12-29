/**
 * Live suite, part 13 (Assignment 014B): a time limit per provider, 13 launches per provider with the launches already
 * used, a launch that only the attempt record knows, and what a timed-out program had printed. Simulated programs only.
 *
 * Minutes are not waited for: fastClock shortens every timer of a minute or more by the same factor and notes what was
 * asked for, so the whole real path (coordinator, adapter, harness, launcher protocol) runs with the approved values.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { activeLimitMs, Coordinator } from '../../src/app/coordinator.ts';
import { COUNCIL_PLAN } from '../../src/app/plan.ts';
import type { AttemptEvidence, InvokeRequest, InvokeResult } from '../../src/app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { COUNCIL_AUTHORIZATION } from '../../src/live/council-policy.ts';
import { composeGrokPrompt } from '../../src/live/grok-prompt.ts';
import { CODEX_LIVE_AUTHORIZATION, GROK_LIVE_AUTHORIZATION, LIVE_AUTHORIZATION, livePolicies } from '../../src/live/policy.ts';
import { LIVE_PROVIDERS } from '../../src/live/profile.ts';
import { recordedLaunches } from '../../src/live/service.ts';
import { outputShape } from '../../src/m0/output-signs.ts';
import type { ApiAttemptEvidence } from '../../src/server/api-types.ts';
import { readEvidence, runView } from '../../src/server/views.ts';
import { tempDir } from '../readiness/helpers.ts';
import { answer, approval, approveThrough, checkAll, councilBench, councilOn, open, requestId, start, startCouncil, status } from './council-support.ts';
import { appOn, askLive, AUTHORIZED, type Bench, CODEX_AUTHORIZED, GROK_AUTHORIZED, liveWorld, MODEL, outcome, service, SKIP, startLive } from './support.ts';

const ALL = { hooks: { codexAuthorization: CODEX_AUTHORIZED, grokAuthorization: GROK_AUTHORIZED } };
const THREE = { codex: 'home', grok: 'parts' } as const;
const FACTOR = 60;

/** One real second stands for one minute, for long timers only. */
function fastClock(t: TestContext): number[] {
  const real = globalThis.setTimeout;
  const asked: number[] = [];
  t.mock.method(globalThis, 'setTimeout', ((f: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => {
    if (ms < 60_000) return real(f, ms, ...a);
    asked.push(Math.round(ms / 1000) * 1000); // a deadline measured from the clock may be a millisecond short
    return real(f, ms / FACTOR, ...a);
  }) as typeof setTimeout);
  return asked;
}
const evidence = (b: Bench, runId: string): AttemptEvidence => JSON.parse(store.events(b.db, runId).find((e) => e.type === 'attempt_evidence')!.data) as AttemptEvidence;

test('LV-115 Grok may answer after 195 seconds; nothing shorter than its own 300 seconds ends it', { skip: SKIP }, async (t) => {
  const w = await liveWorld('gk-195', { grok: 'parts' });
  Object.assign(w.plan, { scenario: 'slow-success', delayMs: 195_000 / FACTOR });
  const b = appOn(w, ALL);
  const asked = fastClock(t);
  const r = await askLive(b, undefined, 'grok');
  assert.deepEqual([r.run.status, r.replies.length], ['completed', 1], String(r.attempt.ineligible_reason));
  assert.deepEqual(asked.filter((ms) => ms !== 540_000), [300_000], 'the program\'s own limit; the only other long timer is the whole operation');
  assert.ok(asked.includes(540_000));
  const e = evidence(b, r.run.id);
  assert.deepEqual([e.primary, e.answerText, e.processesSettled, e.workFolderRemoved, e.endedByItself], ['answered', 'printed', true, true, true]);
  assert.equal(Math.round((Date.parse(r.attempt.deadline_at) - Date.parse(r.attempt.dispatched_at)) / 1000), 540);
  await b.close();
});

test('LV-116 at 300 seconds Grok is stopped, cleaned up and the launch counts; an answer it would have given later never arrives', { skip: SKIP }, async (t) => {
  const w = await liveWorld('gk-300', { grok: 'parts' });
  Object.assign(w.plan, { scenario: 'slow-success', delayMs: 330_000 / FACTOR });
  const b = appOn(w, ALL);
  fastClock(t);
  const r = await askLive(b, undefined, 'grok');
  assert.deepEqual([r.attempt.outcome, r.attempt.reply_text, r.replies.length], ['timed_out', null, 0]);
  assert.match(String(r.attempt.ineligible_reason), /^Grok Build did not finish within 300 seconds and was stopped\./);
  const e = evidence(b, r.run.id);
  assert.deepEqual([e.primary, e.findings, e.processesSettled, e.workFolderRemoved], ['timeout-without-any-output', [], true, true]);
  assert.equal(b.live.grok.view().callsUsed, 1);
  await b.close();
});

for (const provider of ['claude', 'codex'] as const) {
  test(`LV-117 ${provider} is still stopped at 120 seconds`, { skip: SKIP }, async (t) => {
    const w = await liveWorld(`limit-${provider}`, THREE);
    w.plan.scenario = 'hang';
    const b = appOn(w, ALL);
    const asked = fastClock(t);
    const r = await askLive(b, undefined, provider);
    assert.equal(r.attempt.outcome, 'timed_out');
    assert.match(String(r.attempt.ineligible_reason), /did not finish within 120 seconds/);
    assert.deepEqual([...new Set(asked)].sort((x, y) => x - y), [120_000, 360_000]);
    await b.close();
  });
}

test('LV-118 Stop after 200 seconds of a Grok question ends its processes at once and nothing is accepted', { skip: SKIP }, async (t) => {
  const w = await liveWorld('gk-stop-long', { grok: 'parts' });
  Object.assign(w.plan, { provider: 'grok', scenario: 'partial-hang' });
  const b = appOn(w, ALL);
  await b.live.grok.check();
  fastClock(t);
  const s = startLive(b, 'q', { provider: 'grok' });
  assert.ok(s.ok);
  for (let i = 0; i < 500 && w.launches().length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 200_000 / FACTOR));
  assert.equal(store.run(b.db, s.runId!)!.status, 'running', 'still allowed to work');
  assert.ok(b.coord.execute({ kind: 'stop-run', actor: 'human', runId: s.runId! }).ok);
  await b.coord.quiesce();
  const r = outcome(b, s.runId!);
  assert.deepEqual([r.run.status, r.attempt.outcome, r.replies.length, r.attempt.adapter_settled], ['cancelled', 'cancelled', 0, 1]);
  const e = evidence(b, s.runId!);
  assert.deepEqual([e.primary, e.processesSettled, e.workFolderRemoved, e.answerText], ['stopped', true, true, 'none']);
  await b.close();
});

test('LV-119 by the coordinator\'s own clock an answer counts until 540 seconds after the start and is late from then on', { skip: SKIP }, async () => {
  for (const [ms, want, replies] of [[195_000, 'success', 1], [539_999, 'success', 1], [540_000, 'timed_out', 0], [900_000, 'timed_out', 0]] as const) {
    const w = await liveWorld('gk-clock', { grok: 'parts' });
    const b = appOn(w, ALL);
    await b.live.grok.check();
    let ahead = 0;
    const base = Date.parse('2026-12-29T00:00:00Z');
    const adapter = {
      ...b.live.grok.option.adapter, id: 'grok' as const, simulated: false, probe: async () => ({ available: true as const }),
      invoke: async (q: InvokeRequest): Promise<InvokeResult> => {
        ahead = ms;
        return { attemptId: q.attemptId, runId: q.runId, outcome: 'success', replyText: 'synthetic', reportedModel: 'grok-0.1-test', integrity: { source: 'process', processTree: 'terminated', containment: 'job-object-contained', unresolvedWork: false, protocolViolation: false, outputTruncated: false } };
      },
    };
    const coord = new Coordinator({ db: b.db, adapters: simulatedAdapters(newSimulationControl()), live: { ...b.live.options, grok: { ...b.live.grok.option, adapter } }, now: () => new Date(base + ahead) });
    const s = startLive({ ...b, coord }, 'q', { provider: 'grok' });
    assert.ok(s.ok, JSON.stringify(s));
    await coord.quiesce();
    const r = outcome(b, s.runId!);
    assert.deepEqual([r.attempt.outcome, r.replies.length], [want, replies], String(ms));
    await b.close();
  }
});

test('LV-120 the increase adds launches and gives none back: 2, 1 and 3 used become 11, 12 and 10 left, across new versions, new databases and restarts; a launch without a discussion counts', { skip: SKIP }, async () => {
  const w = await liveWorld('budget-013', THREE);
  const now = { authorization: { ...LIVE_AUTHORIZATION, model: MODEL }, codexAuthorization: CODEX_LIVE_AUTHORIZATION, grokAuthorization: GROK_LIVE_AUTHORIZATION };
  const old = { authorization: { ...now.authorization, callBudget: 3 }, codexAuthorization: { ...now.codexAuthorization, callBudget: 3 }, grokAuthorization: { ...now.grokAuthorization, callBudget: 3 } };
  const left = async (b: Bench): Promise<(number | null)[]> => {
    for (const p of LIVE_PROVIDERS) await b.live[p].check();
    return LIVE_PROVIDERS.map((p) => b.live[p].gate.remaining());
  };
  const dbFile = path.join(tempDir('live-budget-db'), 'boardroom.sqlite');
  // The position on the PC: two Claude answers, one Codex answer, two Grok questions that ended without an answer ...
  const a = appOn(w, { hooks: old, dbFile });
  for (const p of ['claude', 'claude', 'codex'] as const) assert.equal((await askLive(a, undefined, p)).run.status, 'completed');
  w.plan.scenario = 'crash';
  for (let i = 0; i < 2; i++) assert.equal((await askLive(a, undefined, 'grok')).run.status, 'incomplete');
  // ... and one launch of Grok through the same adapter, without a discussion.
  Object.assign(w.plan, { provider: 'grok', scenario: 'success' });
  const text = '23 x 31?';
  const prompt = composeGrokPrompt({ text, instruction: 'Answer.', items: [{ kind: 'question', sourceId: 'x', author: 'human', text }], omittedHistory: 0 } as Parameters<typeof composeGrokPrompt>[0]);
  const alone = await a.live.grok.option.adapter.invoke({ attemptId: 'diagnostic-attempt', runId: 'diagnostic-run', mode: 'ask', turn: 1, role: 'ask', prompt, items: [], deadlineMs: 1000, signal: new AbortController().signal });
  assert.equal(alone.outcome, 'success', alone.note);
  assert.deepEqual(LIVE_PROVIDERS.map((p) => recordedLaunches(a.db, p)), [2, 1, 2], 'the database does not know it, and nothing is invented for it');
  assert.deepEqual(await left(a), [1, 2, 0]);
  assert.match(a.live.grok.view().reason!, /All 3 authorized call\(s\) are used/);
  const { channelId } = a;
  await a.close();

  const journal = fs.readFileSync(w.journal, 'utf8');
  const b = appOn(w, { hooks: now, dbFile, channelId }); // the new version on the same database
  assert.deepEqual(await left(b), [11, 12, 10]);
  assert.ok(fs.readFileSync(w.journal, 'utf8').startsWith(journal), 'the record is kept as it was');
  assert.equal((await askLive(b, undefined, 'grok')).run.status, 'completed');
  assert.deepEqual(LIVE_PROVIDERS.map((p) => b.live[p].gate.remaining()), [11, 12, 9]);
  await b.close();
  const c = appOn(w, { hooks: now }); // extracted again, with an empty database
  assert.deepEqual(await left(c), [11, 12, 9]);
  await c.close();
  assert.equal(w.launches().length, 7);
});

test('LV-121 only text of the answer counts as an answer: start-up lines, reasoning and other lines do not (A-063-01)', () => {
  const line = (o: object): string => JSON.stringify(o);
  const says = (content: object[]): string => line({ type: 'assistant', message: { content } });
  const thinking = { type: 'thinking', thinking: 'x' };
  const cases: [string, string][] = [
    ['', 'none'], [line({ type: 'system' }), 'none'], [says([thinking]), 'none'], [says([{ type: 'text', text: ' ' }]), 'none'], [says([{ type: 'tool_use' }]), 'none'],
    [says([thinking, { type: 'text', text: 'Yes' }]), 'printed'], [`${says([{ type: 'text', text: 'Yes' }])}\n${line({ type: 'system' })}`, 'printed'],
    [says([thinking, { type: 'text', text: 'Yes' }]).slice(0, -6), 'started'], [says([{ type: 'thinking', thinking: 'long reasoning' }]).slice(0, -8), 'none'],
    [line({ type: 'stream_event', event: { type: 'message_start' } }), 'none'], [line({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Y' } } }), 'started'],
    [line({ type: 'item.completed', item: { type: 'reasoning', text: 'x' } }), 'none'], [line({ type: 'item.updated', item: { type: 'agent_message', text: 'Y' } }), 'started'],
    [line({ type: 'item.completed', item: { type: 'agent_message', text: 'Yes' } }), 'printed'], ['Here is your answer', 'none'], ['null\n[]\n{"type":"assistant","message":null}', 'none'],
  ];
  for (const [out, want] of cases) assert.equal(outputShape(out).answerText, want, out);
});

test('LV-122 the stored record of the second Grok question is shown correctly and stays unchanged; other records are shown as they are (A-063-01)', () => {
  const stored = { primary: 'timeout-during-the-answer', events: { system: 1 }, terminalEventSeen: false, findings: [{ code: 'x', text: 'y' }] } as unknown as ApiAttemptEvidence;
  const copy = structuredClone(stored);
  assert.deepEqual(readEvidence(stored), { ...stored, primary: 'timeout-after-start-lines-only', answerText: 'none' }, 'the finding beside it is kept');
  assert.deepEqual(stored, copy);
  for (const other of [{ ...stored, events: { system: 1, assistant: 1 } }, { ...stored, events: {} }, { ...stored, answerText: 'started' }, { ...stored, primary: 'answered' }] as ApiAttemptEvidence[]) assert.equal(readEvidence(other), other);
});

test('LC-25 every Council turn gets its own provider\'s limit, two Grok turns at their maximum included; the sum bounds the work and reading time does not count (014B)', { skip: SKIP }, async () => {
  const w = await liveWorld('lc-limits', THREE);
  const b = councilOn(w);
  await checkAll(b);
  let ahead = 0;
  const coord = new Coordinator({ db: b.db, adapters: simulatedAdapters(newSimulationControl()), live: b.live.options, liveCouncil: b.live.council, now: () => new Date(Date.now() + ahead) });
  // Reading for 25 minutes before every turn, and almost all of the allowed time inside it.
  const limits = COUNCIL_PLAN.map((p) => (p.speaker === 'grok' ? 540_000 : 360_000));
  coord.onEvent((e) => {
    if (e.type !== 'attempt_dispatched') return;
    const turn = e.data.turn as number;
    Object.assign(w.plan, { provider: e.data.speaker, scenario: 'success', reply: answer(turn) });
    ahead += limits[turn - 1]! - 60_000;
  });
  const p = coord.previewStart(start(b, 'q'));
  assert.ok(p.ok);
  const s = coord.execute({ kind: 'start-run', actor: 'human', requestId: 'council-limits-0001', ...start(b, 'q'), confirmedInputSha256: p.inputSha256 });
  assert.ok(s.ok, JSON.stringify(s));
  const run = s.runId!;
  await coord.quiesce();
  for (const turn of COUNCIL_PLAN) {
    ahead += 25 * 60_000;
    // A check that Eric's own reading made old is repeated by the launch itself.
    const r = coord.execute(approval(open(b, run)));
    assert.ok(r.ok, `turn ${turn.turn}: ${JSON.stringify(r)}`);
    await coord.quiesce();
  }
  assert.equal(status(b, run), 'completed');
  const attempts = store.attempts(b.db, run);
  assert.deepEqual(attempts.map((a) => Math.round((Date.parse(a.deadline_at) - Date.parse(a.dispatched_at)) / 1000) * 1000), limits);
  assert.equal(activeLimitMs(b.db, store.run(b.db, run)!), 2_520_000);
  const view = runView(b.db, store.run(b.db, run)!);
  assert.equal(view.working!.limitMs, 42 * 60_000);
  assert.ok(view.working!.usedMs < view.working!.limitMs && view.working!.usedMs > 35 * 60_000);
  await b.close();
});

test('LC-26 a shorter limit chosen at the start applies to every turn; a Council from before 014B keeps its old bound', { skip: SKIP }, async () => {
  const w = await liveWorld('lc-short', THREE);
  const b = councilOn(w, { policies: livePolicies(30_000) });
  const run = await startCouncil(b);
  await approveThrough(b, run, 6);
  assert.deepEqual([...new Set(store.attempts(b.db, run).map((a) => Math.round((Date.parse(a.deadline_at) - Date.parse(a.dispatched_at)) / 1000) * 1000))], [270_000]);
  assert.equal(activeLimitMs(b.db, store.run(b.db, run)!), 6 * 270_000);
  assert.equal(activeLimitMs(b.db, { id: 'run_without_event', turn_deadline_ms: 360_000, attempt_limit: 6 }), 2_160_000);
  await b.close();
});

test('LC-27 with the repository\'s own decisions and 13 launches each a live Council is available; any missing decision, check or launch still refuses it, and no value longer than the approved one is accepted', { skip: SKIP }, async () => {
  const w = await liveWorld('lc-delivered', THREE);
  const full = { authorization: { ...AUTHORIZED, callBudget: 13 }, codexAuthorization: { ...CODEX_AUTHORIZED, callBudget: 13 }, grokAuthorization: { ...GROK_AUTHORIZED, callBudget: 13 }, councilAuthorization: COUNCIL_AUTHORIZATION };
  const key = { claude: 'authorization', codex: 'codexAuthorization', grok: 'grokAuthorization' } as const;
  const problems = async (hooks: Partial<typeof full>, checked: readonly (typeof LIVE_PROVIDERS)[number][]): Promise<string[]> => {
    const c = councilOn(w, { hooks: { ...full, ...hooks } });
    for (const p of checked) await c.live[p].check();
    const pv = c.coord.previewStart(start(c, 'q'));
    assert.ok(pv.ok);
    const codes = pv.blockers.map((x) => x.code);
    const r = c.coord.execute({ kind: 'start-run', actor: 'human', requestId: requestId(), ...start(c, 'q'), confirmedInputSha256: pv.inputSha256 });
    assert.equal(r.ok, codes.length === 0);
    if (r.ok) c.coord.execute({ kind: 'stop-run', actor: 'human', runId: r.runId! });
    await c.coord.quiesce();
    await c.close();
    return codes;
  };
  assert.deepEqual(await problems({}, LIVE_PROVIDERS), []);
  for (const id of Object.keys(COUNCIL_AUTHORIZATION).filter((x) => x !== 'automatic')) assert.deepEqual(await problems({ councilAuthorization: { ...COUNCIL_AUTHORIZATION, [id]: null } }, LIVE_PROVIDERS), ['live_council_not_authorized'], id);
  for (const p of LIVE_PROVIDERS) {
    assert.deepEqual(await problems({}, LIVE_PROVIDERS.filter((x) => x !== p)), ['live_not_ready'], `${p} not checked`);
    assert.deepEqual(await problems({ [key[p]]: { ...full[key[p]], callBudget: 1 } }, LIVE_PROVIDERS), ['live_budget'], `${p} with one launch`);
  }
  assert.equal(w.launches().length, 0);
  const b = councilOn(w, { hooks: full });
  for (const p of LIVE_PROVIDERS) assert.throws(() => service(b.w, b.db, { policies: { ...livePolicies(), [p]: { ...livePolicies()[p], providerTimeoutMs: livePolicies()[p].providerTimeoutMs + 1 } } }), /longer than the approved one/);
  assert.equal(b.w.launches().length, 0);
  await b.close();
});

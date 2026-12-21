/**
 * M1 (Assignment 006A): successful Ask and six-turn Council, independent first
 * round, critique and rebuttal context, frozen context and persistence.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNCIL_PLAN } from '../../src/app/plan.ts';
import { PAINTING_EXAMPLE } from '../../src/app/providers/fixtures.ts';
import { store } from '../../src/app/store.ts';
import { renderRun } from '../../src/app/transcript.ts';
import { eventTypes, makeWorld, ok, post, startAsk, startCouncil } from './helpers.ts';

test('M1-01 Ask: one attempt to the selected provider; request, attempt, eligible reply and outcome persisted; no follow-up', async () => {
  const w = makeWorld();
  const ctx = post(w, 'Background for the question.');
  const runId = ok(startAsk(w, 'grok', 'Should we hire?', [ctx])).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'completed');
  assert.equal(run.attempts_used, 1);
  assert.equal(run.attempt_limit, 1);
  const attempts = store.attempts(w.db, runId);
  assert.equal(attempts.length, 1);
  assert.deepEqual([attempts[0]!.speaker, attempts[0]!.role, attempts[0]!.outcome, attempts[0]!.eligible], ['grok', 'ask', 'success', 1]);
  assert.equal(w.control.calls.length, 1, 'exactly one adapter call');
  assert.equal(w.control.calls[0]!.attemptId, attempts[0]!.id);
  const msgs = store.messages(w.db, w.channelId);
  assert.deepEqual(msgs.map((m) => [m.author_kind, m.provider, m.simulated]), [['human', null, 0], ['human', null, 0], ['agent', 'grok', 1]]);
  assert.equal(msgs[1]!.text, 'Should we hire?');
  assert.equal(msgs[2]!.attempt_id, attempts[0]!.id);
  assert.deepEqual(eventTypes(w, runId), ['run_started', 'attempt_dispatched', 'turn_completed', 'run_completed']);
  await w.coord.quiesce();
  assert.equal(w.control.calls.length, 1, 'no automatic follow-up');
});

test('M1-02 Council: six turns in the approved order, all eligible, completed only after the sixth', async () => {
  const w = makeWorld();
  const h1 = post(w, PAINTING_EXAMPLE.history[0]);
  const h2 = post(w, PAINTING_EXAMPLE.history[1]);
  const runId = ok(startCouncil(w, PAINTING_EXAMPLE.question, [h1, h2])).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'completed');
  assert.equal(run.attempts_used, 6);
  const attempts = store.attempts(w.db, runId);
  assert.deepEqual(attempts.map((a) => [a.turn, a.speaker, a.role]), COUNCIL_PLAN.map((p) => [p.turn, p.speaker, p.role]));
  assert.deepEqual(attempts.map((a) => [a.turn, a.speaker, a.role]), [
    [1, 'codex', 'independent'], [2, 'claude', 'independent'], [3, 'grok', 'independent'],
    [4, 'grok', 'critique'], [5, 'claude', 'rebuttal'], [6, 'codex', 'summary'],
  ]);
  assert.ok(attempts.every((a) => a.eligible === 1 && a.outcome === 'success'));
  assert.deepEqual(w.control.calls.map((c) => c.turn), [1, 2, 3, 4, 5, 6]);
  const agentMsgs = store.messages(w.db, w.channelId).filter((m) => m.author_kind === 'agent');
  assert.equal(agentMsgs.length, 6);
  // The example has disagreement, critique, rebuttal and a recommendation, and claims no consensus.
  assert.match(agentMsgs[0]!.text, /hire the fourth painter/);
  assert.match(agentMsgs[1]!.text, /buy the equipment first/);
  assert.match(agentMsgs[3]!.text, /Critique of Codex[\s\S]*Critique of Claude/);
  assert.match(agentMsgs[4]!.text, /I concede[\s\S]*I still hold/);
  assert.match(agentMsgs[5]!.text, /Agreements:[\s\S]*Disagreements:[\s\S]*Decision for Eric:/);
  assert.match(agentMsgs[5]!.text, /did not reach a unanimous view/);
  const ev = eventTypes(w, runId);
  assert.equal(ev.filter((t) => t === 'attempt_dispatched').length, 6);
  assert.equal(ev.at(-1), 'run_completed');
  assert.ok(renderRun(w.db, runId).some((l) => /SIMULATED/.test(l)));
});

test('M1-03 independent first round: turns 1 to 3 receive identical shared content and no peer answer', async () => {
  const w = makeWorld();
  const h = post(w, 'Shared history line.');
  const runId = ok(startCouncil(w, 'Independent?', [h])).runId!;
  await w.coord.settled(runId);
  const [c1, c2, c3] = w.control.calls;
  for (const c of [c1!, c2!, c3!]) {
    assert.deepEqual(c.items.map((i) => i.kind), ['history', 'question']);
    assert.ok(!c.items.some((i) => i.kind === 'turn'), 'no peer answer');
    for (const m of store.messages(w.db, w.channelId).filter((x) => x.author_kind === 'agent')) assert.ok(!c.prompt.includes(m.text), 'no agent reply text in a first-round prompt');
  }
  assert.deepEqual(c1!.items, c2!.items);
  assert.deepEqual(c2!.items, c3!.items);
  const a = store.attempts(w.db, runId);
  assert.equal(a[0]!.input_sha256, a[1]!.input_sha256);
  assert.equal(a[1]!.input_sha256, a[2]!.input_sha256);
  assert.notEqual(a[2]!.input_sha256, a[3]!.input_sha256);
});

test('M1-04 critique, rebuttal and summary receive exactly the required eligible turns', async () => {
  const w = makeWorld();
  const runId = ok(startCouncil(w, 'Context rules?')).runId!;
  await w.coord.settled(runId);
  const attempts = store.attempts(w.db, runId);
  const idOf = (turn: number): string => attempts.find((a) => a.turn === turn)!.id;
  const turnsSeen = (turn: number): string[] => w.control.calls[turn - 1]!.items.filter((i) => i.kind === 'turn').map((i) => i.sourceId);
  assert.deepEqual(turnsSeen(4), [idOf(1), idOf(2), idOf(3)], 'critique sees the three independent answers');
  assert.deepEqual(turnsSeen(5), [idOf(2), idOf(4)], 'rebuttal sees Claude\'s own answer and the critique');
  assert.deepEqual(turnsSeen(6), [1, 2, 3, 4, 5].map(idOf), 'summary sees every earlier turn');
  // The texts given are the stored eligible replies.
  for (const t of [4, 5, 6]) for (const item of w.control.calls[t - 1]!.items.filter((i) => i.kind === 'turn')) {
    assert.equal(item.text, attempts.find((a) => a.id === item.sourceId)!.reply_text);
  }
  assert.match(w.control.calls[3]!.prompt, /\[Turn 1 \| Codex \| independent\][\s\S]*\[Turn 2 \| Claude Code \| independent\]/);
});

test('M1-05 frozen context: only selected same-channel messages; later messages and other channels never reach a turn; copies are immutable', async () => {
  const w = makeWorld({ delayMs: 20 });
  const keep = post(w, 'Selected message.');
  post(w, 'Not selected message.');
  const other = ok(w.coord.execute({ kind: 'create-channel', actor: 'human', name: 'other' })).channelId!;
  const foreign = post(w, 'Other channel secret.', other);
  const refused = startCouncil(w, 'Leak?', [keep, foreign]);
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.code, 'invalid_context');
  const runId = ok(startCouncil(w, 'Frozen?', [keep])).runId!;
  await w.coord.settled(runId);
  for (const c of w.control.calls) {
    assert.ok(c.prompt.includes('Selected message.'));
    assert.ok(!c.prompt.includes('Not selected'));
    assert.ok(!c.prompt.includes('Other channel secret'));
  }
  assert.throws(() => w.db.prepare("UPDATE run_context SET text = 'changed' WHERE run_id = ?").run(runId), /immutable/);
  assert.throws(() => w.db.prepare('DELETE FROM run_context WHERE run_id = ?').run(runId), /immutable/);
  assert.throws(() => w.db.prepare("UPDATE runs SET question = 'changed' WHERE id = ?").run(runId), /immutable/);
  assert.throws(() => w.db.prepare("UPDATE messages SET text = 'changed' WHERE id = ?").run(keep), /immutable/);
});

test('M1-06 a human message during a run pauses further turns; resume continues from the next turn with the original snapshot', async () => {
  const w = makeWorld({ delayMs: 30 });
  const runId = ok(startCouncil(w, 'Pause by message?')).runId!;
  await new Promise((r) => setTimeout(r, 10));
  const r = w.coord.execute({ kind: 'post-message', actor: 'human', requestId: 'late-human-msg-1', channelId: w.channelId, text: 'New information arrives.' });
  assert.ok(r.ok && r.note !== undefined);
  let run = await w.coord.settled(runId);
  assert.equal(run.status, 'paused');
  assert.equal(run.attempts_used, 1, 'the in-flight turn finished; no further dispatch');
  ok(w.coord.execute({ kind: 'resume-run', actor: 'human', runId }));
  run = await w.coord.settled(runId);
  assert.equal(run.status, 'completed');
  for (const c of w.control.calls) assert.ok(!c.prompt.includes('New information arrives.'), 'the snapshot is not updated mid-run');
});

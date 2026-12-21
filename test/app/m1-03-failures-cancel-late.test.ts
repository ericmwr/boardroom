/**
 * M1 (Assignment 006A): refusal, failure, timeout, quota, integrity failures,
 * cancellation (including races with a result) and late results.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InvokeRequest, InvokeResult, ProviderAdapter } from '../../src/app/providers/contract.ts';
import { SIMULATED_EVIDENCE } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { renderRun } from '../../src/app/transcript.ts';
import { eventTypes, makeWorld, ok, post, startAsk, startCouncil, tick, type World } from './helpers.ts';

function agentMessages(w: World): number {
  return store.messages(w.db, w.channelId).filter((m) => m.author_kind === 'agent').length;
}

test('M1-20 Ask outcomes: refusal, failure, quota, login, invalid response and adapter crash end the run without a reply or retry', async () => {
  const expected: [Parameters<typeof makeWorld>[0] & object, string][] = [
    [{ faults: { 1: 'refusal' } }, 'refusal'],
    [{ faults: { 1: 'failure' } }, 'failed'],
    [{ faults: { 1: 'quota' } }, 'quota_reached'],
    [{ faults: { 1: 'login-required' } }, 'login_required'],
    [{ faults: { 1: 'invalid-response' } }, 'invalid_response'],
    [{ faults: { 1: 'throw' } }, 'unknown_failure'],
  ];
  for (const [opts, outcome] of expected) {
    const w = makeWorld(opts);
    const runId = ok(startAsk(w, 'codex')).runId!;
    const run = await w.coord.settled(runId);
    assert.equal(run.status, 'incomplete', outcome);
    assert.equal(run.attempts_used, 1);
    const [a] = store.attempts(w.db, runId);
    assert.equal(a!.outcome, outcome);
    assert.equal(a!.eligible, 0);
    assert.equal(agentMessages(w), 0, `${outcome}: nothing enters the discussion`);
    assert.equal(w.control.calls.length, 1, `${outcome}: no retry`);
    assert.ok(renderRun(w.db, runId).some((l) => /INCOMPLETE; no verdict/.test(l)));
  }
});

test('M1-21 refusal text is kept on the attempt but never becomes a message', async () => {
  const w = makeWorld({ faults: { 1: 'refusal' } });
  const runId = ok(startAsk(w, 'claude')).runId!;
  await w.coord.settled(runId);
  const [a] = store.attempts(w.db, runId);
  assert.match(a!.reply_text!, /Simulated refusal/);
  assert.equal(agentMessages(w), 0);
});

test('M1-22 quota on a Council turn stops the run; no other provider is substituted', async () => {
  const w = makeWorld({ faults: { 3: 'quota' } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'incomplete');
  assert.match(run.status_reason!, /quota reached; no provider switch/);
  assert.deepEqual(w.control.calls.map((c) => c.turn), [1, 2, 3]);
});

test('M1-23 timeout: the turn deadline aborts the attempt; it counts, ends timed_out, and the run is incomplete', async () => {
  const w = makeWorld({ faults: { 2: 'hang' }, coordinator: { turnDeadlineMs: 40 } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'incomplete');
  const attempts = store.attempts(w.db, runId);
  assert.deepEqual(attempts.map((a) => a.outcome), ['success', 'timed_out']);
  assert.match(attempts[1]!.ineligible_reason!, /deadline/);
  assert.equal(w.control.calls[1]!.signal.aborted, true);
  await w.coord.quiesce();
  assert.ok(eventTypes(w, runId).includes('adapter_settled_after_abort'));
});

test('M1-24 the run deadline bounds every turn and ends the run', async () => {
  const w = makeWorld({ delayMs: 30, coordinator: { runDeadlineMs: 70 } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'incomplete');
  assert.ok(run.attempts_used < 6);
  assert.match(run.status_reason!, /deadline/);
});

test('M1-25 integrity failure: the attempt counts, its reply is withheld and never reaches the transcript or a later turn', async () => {
  for (const fault of ['integrity-failure', 'id-mismatch'] as const) {
    const w = makeWorld({ faults: { 1: fault } });
    const runId = ok(startCouncil(w)).runId!;
    const run = await w.coord.settled(runId);
    assert.equal(run.status, 'incomplete', fault);
    assert.equal(run.attempts_used, 1);
    const [a] = store.attempts(w.db, runId);
    assert.equal(a!.outcome, 'integrity_failed', fault);
    assert.equal(a!.eligible, 0);
    assert.ok(a!.reply_text !== null && a!.reply_text.length > 0, 'stored on the attempt (withheld)');
    assert.equal(agentMessages(w), 0);
    assert.ok(!renderRun(w.db, runId).includes(a!.reply_text!), 'not shown as part of the discussion');
    // A fresh run selecting the whole channel history cannot include the withheld reply.
    w.control.faults.clear();
    const all = store.messages(w.db, w.channelId).map((m) => m.id);
    const next = ok(startCouncil(w, 'Again', all)).runId!;
    await w.coord.settled(next);
    for (const c of w.control.calls.slice(1)) assert.ok(!c.prompt.includes(a!.reply_text!), 'withheld reply never in downstream context');
  }
});

test('M1-26 integrity evidence is checked field by field; simulated evidence can never claim real containment', async () => {
  const bad: Partial<typeof SIMULATED_EVIDENCE>[] = [
    { unresolvedWork: true }, { protocolViolation: true }, { outputTruncated: true },
    { containment: 'job-object-contained' }, { processTree: 'terminated' }, { source: 'process' },
  ];
  for (const patch of bad) {
    const adapter: ProviderAdapter = {
      id: 'grok', simulated: true, probe: async () => ({ available: true }),
      invoke: async (req: InvokeRequest): Promise<InvokeResult> => ({ attemptId: req.attemptId, runId: req.runId, outcome: 'success', replyText: 'text', integrity: { ...SIMULATED_EVIDENCE, ...patch } as typeof SIMULATED_EVIDENCE }),
    };
    const w = makeWorld({ adapters: { grok: adapter } });
    const runId = ok(startAsk(w, 'grok')).runId!;
    await w.coord.settled(runId);
    assert.equal(store.attempts(w.db, runId)[0]!.outcome, 'integrity_failed', JSON.stringify(patch));
    assert.equal(agentMessages(w), 0);
  }
  const big = makeWorld({ coordinator: { maxReplyChars: 10 } });
  const r = ok(startAsk(big, 'codex')).runId!;
  await big.coord.settled(r);
  assert.equal(store.attempts(big.db, r)[0]!.outcome, 'invalid_response');
});

test('M1-27 manual Stop during an attempt cancels it; nothing from it enters the discussion', async () => {
  const w = makeWorld({ faults: { 3: 'hang' }, coordinator: { turnDeadlineMs: 10_000 } });
  const runId = ok(startCouncil(w)).runId!;
  while (store.attempts(w.db, runId).length < 3) await tick(2);
  ok(w.coord.execute({ kind: 'stop-run', actor: 'human', runId }));
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'cancelled');
  const attempts = store.attempts(w.db, runId);
  assert.deepEqual(attempts.map((a) => a.outcome), ['success', 'success', 'cancelled']);
  assert.equal(agentMessages(w), 2);
  await w.coord.quiesce();
  assert.equal(w.coord.execute({ kind: 'stop-run', actor: 'human', runId }).ok, false, 'a second Stop is refused');
});

/** An adapter whose result the test releases by hand. */
function controlled(id: 'codex' | 'claude' | 'grok'): { adapter: ProviderAdapter; release: (text: string) => void; started: Promise<void> } {
  let release!: (text: string) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((r) => (markStarted = r));
  const adapter: ProviderAdapter = {
    id, simulated: true, probe: async () => ({ available: true }),
    invoke: (req: InvokeRequest) => new Promise<InvokeResult>((resolve) => {
      release = (text) => resolve({ attemptId: req.attemptId, runId: req.runId, outcome: 'success', replyText: text, integrity: { ...SIMULATED_EVIDENCE } });
      markStarted();
    }),
  };
  return { adapter, release: (t) => release(t), started };
}

test('M1-28 cancellation race: a result resolved in the same tick as Stop, but settled after it, is discarded', async () => {
  const c = controlled('codex');
  const w = makeWorld({ adapters: { codex: c.adapter } });
  const runId = ok(startCouncil(w)).runId!;
  await c.started;
  c.release('reply racing with stop');
  ok(w.coord.execute({ kind: 'stop-run', actor: 'human', runId })); // same synchronous tick
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'cancelled');
  const [a] = store.attempts(w.db, runId);
  assert.equal(a!.outcome, 'cancelled');
  assert.equal(a!.eligible, 0);
  assert.equal(a!.reply_text, null, 'late output is discarded, not stored');
  assert.equal(agentMessages(w), 0);
});

test('M1-29 cancellation race: a result settled before Stop is kept; Stop then cancels the next turn', async () => {
  const c = controlled('codex');
  const w = makeWorld({ adapters: { codex: c.adapter }, faults: { 2: 'hang' }, coordinator: { turnDeadlineMs: 10_000 } });
  const runId = ok(startCouncil(w)).runId!;
  await c.started;
  c.release('reply before stop');
  while (store.attempts(w.db, runId).length < 2) await tick(1);
  ok(w.coord.execute({ kind: 'stop-run', actor: 'human', runId }));
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'cancelled');
  assert.deepEqual(store.attempts(w.db, runId).map((a) => a.outcome), ['success', 'cancelled']);
  assert.equal(agentMessages(w), 1);
  await w.coord.quiesce();
});

test('M1-30 late result after the deadline is rejected by run and attempt ID and blocks new launches until it settles', async () => {
  const w = makeWorld({ faults: { 1: 'late' }, lateMs: 80, coordinator: { turnDeadlineMs: 20 } });
  const runId = ok(startAsk(w, 'codex')).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'incomplete');
  assert.equal(store.attempts(w.db, runId)[0]!.outcome, 'timed_out');
  assert.equal(w.coord.hasUnresolvedWork(), true);
  w.control.faults.clear();
  const blocked = startAsk(w, 'claude');
  assert.equal(!blocked.ok && blocked.code, 'blocked_unresolved_work');
  await w.coord.quiesce();
  const [a] = store.attempts(w.db, runId);
  assert.notEqual(a!.late_result_at, null);
  assert.equal(a!.outcome, 'timed_out', 'the late result never overwrites the outcome');
  assert.equal(a!.reply_text, null);
  assert.equal(agentMessages(w), 0);
  assert.ok(eventTypes(w, runId).includes('late_result_rejected'));
  assert.equal(w.control.lateDeliveries, 1);
  assert.throws(() => w.db.prepare("UPDATE attempts SET outcome = 'success', eligible = 1, reply_text = 'x' WHERE id = ?").run(a!.id), /final/);
  ok(startAsk(w, 'claude'));
  await w.coord.quiesce();
});

test('M1-31 late result after Stop is rejected; the run reports the unresolved work until it settles', async () => {
  const w = makeWorld({ faults: { 1: 'late' }, lateMs: 60, coordinator: { turnDeadlineMs: 10_000 } });
  const runId = ok(startCouncil(w)).runId!;
  await tick(5);
  ok(w.coord.execute({ kind: 'stop-run', actor: 'human', runId }));
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'cancelled');
  assert.match(run.status_reason!, /has not settled yet/);
  await w.coord.quiesce();
  assert.ok(eventTypes(w, runId).includes('late_result_rejected'));
  assert.equal(agentMessages(w), 0);
});

test('M1-32 pause and resume by Eric; Stop while paused cancels without dispatch', async () => {
  const w = makeWorld({ delayMs: 15 });
  const runId = ok(startCouncil(w)).runId!;
  await tick(3);
  ok(w.coord.execute({ kind: 'pause-run', actor: 'human', runId }));
  let run = await w.coord.settled(runId);
  assert.equal(run.status, 'paused');
  const used = run.attempts_used;
  await tick(30);
  assert.equal(store.run(w.db, runId)!.attempts_used, used, 'no dispatch while paused');
  const busy = startAsk(w, 'codex');
  assert.equal(!busy.ok && busy.code, 'run_active', 'a paused run is still the active run');
  ok(w.coord.execute({ kind: 'resume-run', actor: 'human', runId }));
  await tick(3);
  ok(w.coord.execute({ kind: 'pause-run', actor: 'human', runId }));
  run = await w.coord.settled(runId);
  assert.equal(run.status, 'paused');
  ok(w.coord.execute({ kind: 'stop-run', actor: 'human', runId }));
  assert.equal(store.run(w.db, runId)!.status, 'cancelled');
  post(w, 'after');
  ok(startAsk(w, 'codex'));
  await w.coord.quiesce();
});

/** An adapter that moves the injected clock forward, then answers successfully, before any real timer can fire. */
function clockJumpingAdapter(id: 'codex' | 'claude' | 'grok', clock: { t: number }, jumpMs: number, onInvoke?: (req: InvokeRequest) => void): ProviderAdapter {
  return {
    id, simulated: true, probe: async () => ({ available: true }),
    invoke: async (req: InvokeRequest): Promise<InvokeResult> => {
      onInvoke?.(req);
      clock.t += jumpMs;
      return { attemptId: req.attemptId, runId: req.runId, outcome: 'success', replyText: 'answer after the deadline', integrity: { ...SIMULATED_EVIDENCE } };
    },
  };
}

test('M1-33 A-039-01: a success settling past its absolute turn deadline, before the timeout callback runs, is timed out and withheld', async () => {
  const clock = { t: Date.parse('2026-12-21T12:00:00Z') };
  const w = makeWorld({ adapters: { codex: clockJumpingAdapter('codex', clock, 5_000) }, coordinator: { now: () => new Date(clock.t), turnDeadlineMs: 1_000 } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  const [a] = store.attempts(w.db, runId);
  assert.equal(a!.outcome, 'timed_out');
  assert.match(a!.ineligible_reason!, /after the turn deadline/);
  assert.equal(a!.eligible, 0);
  assert.equal(a!.reply_text, null, 'late output is discarded');
  assert.notEqual(a!.late_result_at, null);
  assert.equal(run.attempts_used, 1, 'still counted against the budget');
  assert.equal(run.status, 'incomplete');
  assert.equal(agentMessages(w), 0, 'never enters the shared history');
  assert.equal(w.control.calls.length, 0, 'no later turn was dispatched, so no later context received it');
  assert.ok(eventTypes(w, runId).includes('late_result_rejected'));
});

test('M1-34 A-039-01: the absolute run deadline is enforced the same way; a later turn never receives the expired reply', async () => {
  const clock = { t: Date.parse('2026-12-21T12:00:00Z') };
  // Turn 1 answers in time; turn 2 jumps past the run deadline (the turn deadline is far away).
  const w = makeWorld({ adapters: { claude: clockJumpingAdapter('claude', clock, 3_000) }, coordinator: { now: () => new Date(clock.t), turnDeadlineMs: 60_000, runDeadlineMs: 2_000 } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  const attempts = store.attempts(w.db, runId);
  assert.deepEqual(attempts.map((a) => a.outcome), ['success', 'timed_out']);
  assert.match(attempts[1]!.ineligible_reason!, /after the run deadline/);
  assert.equal(run.attempts_used, 2);
  assert.equal(run.status, 'incomplete');
  assert.equal(agentMessages(w), 1);
  for (const c of w.control.calls) assert.ok(!c.prompt.includes('answer after the deadline'));
});

test('M1-35 A-039-01: Stop recorded before an expired result settles keeps the cancellation semantics', async () => {
  const clock = { t: Date.parse('2026-12-21T12:00:00Z') };
  let w!: World;
  const adapter = clockJumpingAdapter('codex', clock, 5_000, (req) => queueMicrotask(() => w.coord.execute({ kind: 'stop-run', actor: 'human', runId: req.runId })));
  w = makeWorld({ adapters: { codex: adapter }, coordinator: { now: () => new Date(clock.t), turnDeadlineMs: 1_000 } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'cancelled');
  const [a] = store.attempts(w.db, runId);
  assert.equal(a!.outcome, 'cancelled');
  assert.equal(a!.reply_text, null);
  assert.equal(agentMessages(w), 0);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLaunchLog, runAttempt } from '../../src/m0/spawn-attempt.ts';
import { COUNCIL_ATTEMPT_LIMIT } from '../../src/m0/types.ts';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { IS_WINDOWS, fakeSpec, harness, newRunId, sleep } from './helpers.ts';

test('T16 interrupted execution: crash mid-output -> interrupted, no retry, budget consumed', async () => {
  const runId = newRunId('t16');
  const ctx = harness({ runIds: [runId], budget: 3 });
  const before = getLaunchLog().length;
  const r = await runAttempt(fakeSpec({ scenario: 'crash', runId }), ctx);
  assert.equal(r.outcome, 'interrupted');
  assert.equal(r.replyText, undefined);
  assert.equal(r.accepted, false);
  assert.ok(r.diagnostics.stdoutBytes > 0, 'partial output was produced');
  if (!IS_WINDOWS) assert.equal(r.signal, 'SIGKILL');
  await sleep(300);
  assert.equal(getLaunchLog().length - before, 1, 'exactly one launch: no automatic retry');
  assert.equal(ctx.registry.getRun(runId)?.attemptsReserved, 1, 'the failed attempt consumed budget');
  // The same turn cannot simply be started again.
  const again = await runAttempt(fakeSpec({ scenario: 'echo', runId, stdinText: 'x' }), ctx);
  assert.equal(again.outcome, 'rejected_duplicate');
});

test('T17 late output rejection', async (t) => {
  await t.test('output after Stop is discarded by attempt and no reply is stored', { skip: IS_WINDOWS ? 'POSIX: the fake traps SIGTERM to write late output; Windows stop is immediate hard termination' : false }, async () => {
    const runId = newRunId('t17');
    const ctx = harness({ runIds: [runId], graceMs: 600 });
    const ac = new AbortController();
    const p = runAttempt(fakeSpec({ scenario: 'late-output', runId, signal: ac.signal, deadlineMs: 30_000 }), ctx);
    await sleep(400);
    ac.abort();
    const r = await p;
    t.diagnostic(`late chunks discarded=${r.diagnostics.lateChunksDiscarded} bytes=${r.diagnostics.lateBytesDiscarded}`);
    assert.equal(r.outcome, 'cancelled');
    assert.ok(r.diagnostics.lateChunksDiscarded > 0, 'late output arrived and was discarded');
    assert.equal(r.replyText, undefined, 'the late, well-formed result was not stored');
    assert.equal(r.accepted, false);
  });

  await t.test('output after the deadline is discarded the same way', { skip: IS_WINDOWS ? 'POSIX-only late writer' : false }, async () => {
    const runId = newRunId('t17d');
    const ctx = harness({ runIds: [runId], graceMs: 600 });
    const r = await runAttempt(fakeSpec({ scenario: 'late-output', runId, deadlineMs: 400 }), ctx);
    assert.equal(r.outcome, 'timed_out');
    assert.ok(r.diagnostics.lateChunksDiscarded > 0);
    assert.equal(r.replyText, undefined);
  });

  await t.test('a result delivered for a closed, unknown or mismatched attempt is rejected', () => {
    const reg = new AttemptRegistry();
    reg.createRun('r1', 6);
    reg.createRun('r2', 6);
    const res = reg.reserve('r1', 'turn');
    assert.ok(res.ok);
    if (!res.ok) return;
    reg.recordDispatch(res.attemptId);
    reg.recordSpawn(res.attemptId, 999_999, false);
    assert.equal(reg.acceptResult('r2', res.attemptId), false, 'wrong run id');
    assert.equal(reg.acceptResult('r1', 'not-an-attempt'), false, 'unknown attempt id');
    reg.close(res.attemptId, 'cancelled');
    assert.equal(reg.acceptResult('r1', res.attemptId), false, 'late: attempt already closed');
  });

  await t.test('a result is accepted at most once', () => {
    const reg = new AttemptRegistry();
    reg.createRun('r', 6);
    const res = reg.reserve('r', 'turn');
    if (!res.ok) throw new Error('reserve failed');
    reg.recordDispatch(res.attemptId);
    reg.recordSpawn(res.attemptId, 999_998, false);
    assert.equal(reg.acceptResult('r', res.attemptId), true);
    assert.equal(reg.acceptResult('r', res.attemptId), false);
  });
});

test('T18 duplicate execution prevention', async (t) => {
  await t.test('second start of the same run turn is refused; refusal does not consume budget', async () => {
    const runId = newRunId('t18');
    const ctx = harness({ runIds: [runId], budget: COUNCIL_ATTEMPT_LIMIT });
    const first = await runAttempt(fakeSpec({ scenario: 'echo', runId, stdinText: 'a' }), ctx);
    assert.equal(first.outcome, 'success');
    const before = getLaunchLog().length;
    const dup = await runAttempt(fakeSpec({ scenario: 'echo', runId, stdinText: 'a' }), ctx);
    assert.equal(dup.outcome, 'rejected_duplicate');
    assert.equal(dup.dispatched, false);
    assert.equal(getLaunchLog().length, before);
    assert.equal(ctx.registry.getRun(runId)?.attemptsReserved, 1);
  });

  await t.test('parallel starts of the same turn: exactly one launches', async () => {
    const runId = newRunId('t18p');
    const ctx = harness({ runIds: [runId] });
    const before = getLaunchLog().length;
    const results = await Promise.all(Array.from({ length: 8 }, () => runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'same', stdinText: 'p' }), ctx)));
    const outcomes = results.map((r) => r.outcome).sort();
    assert.deepEqual(outcomes.filter((o) => o === 'success').length, 1);
    assert.equal(outcomes.filter((o) => o === 'rejected_duplicate').length, 7);
    assert.equal(getLaunchLog().length - before, 1);
    const ids = new Set(results.map((r) => r.attemptId).filter((x) => x !== null));
    assert.equal(ids.size, 1);
  });

  await t.test(`attempt ids are unique, and the Council budget of ${COUNCIL_ATTEMPT_LIMIT} is enforced`, () => {
    const reg = new AttemptRegistry();
    reg.createRun('council', COUNCIL_ATTEMPT_LIMIT);
    const ids = new Set<string>();
    for (let i = 0; i < COUNCIL_ATTEMPT_LIMIT; i++) {
      const r = reg.reserve('council', `turn-${i}`);
      assert.ok(r.ok, `turn ${i}`);
      if (r.ok) ids.add(r.attemptId);
    }
    assert.equal(ids.size, COUNCIL_ATTEMPT_LIMIT);
    const seventh = reg.reserve('council', 'turn-6');
    assert.equal(seventh.ok, false);
    assert.equal(!seventh.ok && seventh.outcome, 'budget_exhausted');
    assert.equal(COUNCIL_ATTEMPT_LIMIT, 6, 'approved six-attempt limit preserved');
  });
});

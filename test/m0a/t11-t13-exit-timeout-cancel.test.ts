import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import { IS_WINDOWS, fakeSpec, harness, newRunId, sleep } from './helpers.ts';

test('T11 exit codes mapped to outcomes', async (t) => {
  const runId = newRunId('t11');
  const ctx = harness({ runIds: [runId], budget: 10 });
  await t.test('exit 0 with valid reply -> success', async () => {
    const r = await runAttempt(fakeSpec({ scenario: 'exit-code', scenarioArgs: ['--exit', '0'], runId, turnKey: 'e0' }), ctx);
    assert.equal(r.exitCode, 0);
    assert.equal(r.outcome, 'success');
  });
  await t.test('non-zero exit with a reply-shaped body -> unknown_failure (never success)', async () => {
    const r = await runAttempt(fakeSpec({ scenario: 'exit-code', scenarioArgs: ['--exit', '3'], runId, turnKey: 'e3' }), ctx);
    assert.equal(r.exitCode, 3);
    assert.equal(r.outcome, 'unknown_failure');
    assert.equal(r.replyText, undefined);
    assert.equal(r.accepted, false);
  });
  await t.test('exit with an unknown scenario (usage error, no stdout) -> unknown_failure', async () => {
    const r = await runAttempt(fakeSpec({ scenario: 'no-such-scenario', runId, turnKey: 'e64' }), ctx);
    assert.equal(r.exitCode, 64);
    assert.equal(r.outcome, 'unknown_failure');
  });
  await t.test('signal exit not caused by the harness -> interrupted', { skip: IS_WINDOWS ? 'Windows has no POSIX signal exits (see T16 for the Windows crash path)' : false }, async () => {
    const r = await runAttempt(fakeSpec({ scenario: 'crash', runId, turnKey: 'sig' }), ctx);
    assert.equal(r.signal, 'SIGKILL');
    assert.equal(r.exitCode, null);
    assert.equal(r.outcome, 'interrupted');
  });
});

test('T12 timeout: deadline exceeded, tree terminated, timed_out with timestamps', async () => {
  const runId = newRunId('t12');
  const ctx = harness({ runIds: [runId] });
  const t0 = Date.now();
  const r = await runAttempt(fakeSpec({ scenario: 'slow', runId, deadlineMs: 700 }), ctx);
  const elapsed = Date.now() - t0;
  assert.equal(r.outcome, 'timed_out');
  assert.equal(r.treeTerminated, true);
  assert.ok(r.diagnostics.deadlineReachedAt !== null);
  assert.ok(r.diagnostics.termination !== null);
  assert.equal(r.diagnostics.termination!.status, 'contained');
  assert.ok(r.diagnostics.termination!.targets.every((x) => x.finalState === 'dead' || x.finalState === 'reused'));
  assert.ok(elapsed >= 650, `waited for the deadline (${elapsed} ms)`);
  assert.ok(elapsed < 15_000, `bounded (${elapsed} ms)`);
  assert.equal(r.replyText, undefined);
  assert.equal(ctx.registry.getAttempt(r.attemptId!)?.outcome, 'timed_out');
});

test('T13 manual cancellation via AbortSignal', async () => {
  const runId = newRunId('t13');
  const ctx = harness({ runIds: [runId] });
  const ac = new AbortController();
  const p = runAttempt(fakeSpec({ scenario: 'stream-forever', runId, signal: ac.signal, deadlineMs: 30_000 }), ctx);
  await sleep(500);
  const stopAt = Date.now();
  ac.abort();
  const r = await p;
  assert.equal(r.outcome, 'cancelled');
  assert.equal(r.treeTerminated, true);
  assert.ok(r.diagnostics.cancelRequestedAt !== null);
  const ev = r.diagnostics.termination!;
  assert.equal(ev.status, 'contained');
  assert.ok(Date.parse(ev.startedAt) >= stopAt - 50, 'termination starts after Stop');
  assert.ok(Date.parse(ev.endedAt) >= Date.parse(ev.startedAt));
  assert.ok(ev.actions.length > 0, 'termination actions recorded');
  assert.equal(r.replyText, undefined, 'partial streamed output is not a reply');

  // Stop before dispatch: nothing is launched.
  const ac2 = new AbortController();
  ac2.abort();
  const r2 = await runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'pre', signal: ac2.signal }), ctx);
  assert.equal(r2.outcome, 'cancelled');
  assert.equal(r2.dispatched, false);
});

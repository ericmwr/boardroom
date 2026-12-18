import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { runAttempt, getLaunchLog } from '../../src/m0/spawn-attempt.ts';
import { SENTINELS, fakeSpec, harness, newRunId, parseReplyJson } from './helpers.ts';

test('T4 standard input: prompt delivered on stdin, stdin closed, size cap enforced', async (t) => {
  await t.test('prompt arrives intact and stdin is closed (the fake only replies after end-of-input)', async () => {
    const runId = newRunId('t4');
    const ctx = harness({ runIds: [runId] });
    const prompt = 'Reply with exactly: BRM-ECHO-TEST1234\nSecond line with "quotes" & symbols | 漢字';
    const r = await runAttempt(fakeSpec({ scenario: 'echo', runId, stdinText: prompt, deadlineMs: 10_000 }), ctx);
    assert.equal(r.outcome, 'success');
    assert.equal(r.replyText, prompt);
    assert.equal(r.diagnostics.promptBytes, Buffer.byteLength(prompt));
    assert.equal(r.diagnostics.promptSha256Prefix, createHash('sha256').update(prompt).digest('hex').slice(0, 12));
  });

  await t.test('large prompt within the cap is delivered byte-exact', async () => {
    const runId = newRunId('t4big');
    const ctx = harness({ runIds: [runId] });
    const prompt = 'abcdefghij'.repeat(20_000); // 200 KB
    const r = await runAttempt(fakeSpec({ scenario: 'stdin-stats', runId, stdinText: prompt, maxStdinBytes: 256 * 1024 }), ctx);
    assert.equal(r.outcome, 'success');
    const stats = parseReplyJson<{ bytes: number; sha256: string }>(r.replyText);
    assert.equal(stats.bytes, 200_000);
    assert.equal(stats.sha256, createHash('sha256').update(prompt).digest('hex'));
  });

  await t.test('prompt over the cap is refused before dispatch', async () => {
    const runId = newRunId('t4cap');
    const ctx = harness({ runIds: [runId] });
    const before = getLaunchLog().length;
    const r = await runAttempt(fakeSpec({ scenario: 'echo', runId, stdinText: 'x'.repeat(1025), maxStdinBytes: 1024 }), ctx);
    assert.equal(r.outcome, 'rejected_input');
    assert.equal(r.dispatched, false);
    assert.equal(getLaunchLog().length, before, 'no process was created');
    assert.equal(ctx.registry.getRun(runId)?.attemptsReserved, 0, 'no budget consumed');
  });
});

test('T5 standard output: captured, capped, omission marked', async () => {
  const runId = newRunId('t5');
  const ctx = harness({ runIds: [runId] });
  const r = await runAttempt(fakeSpec({ scenario: 'big-output', scenarioArgs: ['--bytes', '300000'], runId, maxStdoutBytes: 64 * 1024 }), ctx);
  assert.equal(r.diagnostics.stdoutBytes, 300_000, 'total bytes counted');
  assert.equal(r.diagnostics.stdoutTruncated, true, 'omission marked');
  assert.equal(r.outcome, 'invalid_output', 'truncated output is never parsed into a reply');
  assert.equal(r.replyText, undefined);

  const run2 = newRunId('t5ok');
  const ctx2 = harness({ runIds: [run2] });
  const ok = await runAttempt(fakeSpec({ scenario: 'echo', runId: run2, stdinText: 'small' }), ctx2);
  assert.equal(ok.diagnostics.stdoutTruncated, false);
  assert.ok(ok.diagnostics.stdoutBytes > 0);
});

test('T6 standard error: captured separately, redacted, never used as the reply', async () => {
  const runId = newRunId('t6');
  const ctx = harness({ runIds: [runId] });
  const noisy = `warning: config at /home/someone/.claude/settings.json token=${SENTINELS.ANTHROPIC_API_KEY} key sk-ant-abcdefghijklmnop1234`;
  const r = await runAttempt(fakeSpec({ scenario: 'stderr-noise', scenarioArgs: ['--stderr-text', noisy], runId }), ctx);
  assert.equal(r.outcome, 'success');
  assert.equal(r.replyText, 'stdout reply', 'reply comes from stdout only');
  assert.ok(r.diagnostics.stderrBytes > 0);
  const ex = r.diagnostics.stderrExcerpt;
  assert.match(ex, /warning: config/);
  assert.doesNotMatch(ex, /SENTINEL/);
  assert.doesNotMatch(ex, /sk-ant-abcdefghijklmnop1234/);
  assert.doesNotMatch(ex, /\/home\/someone/);
  assert.match(ex, /\/home\/<user>/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { classifyOutcome, parseClaude, parseCodex, parseGrok, parseOutput } from '../../src/m0/output-parse.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import { FIXTURE_DIR, fakeSpec, harness, newRunId } from './helpers.ts';

function fx(name: string): string {
  return fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8').split('{{TEXT}}').join('hello from fixture');
}

test('T7 structured output parsing', async (t) => {
  await t.test('Claude JSON: is_error honoured before result', () => {
    assert.deepEqual(parseClaude(fx('claude-success.json')), { kind: 'reply', text: 'hello from fixture' });
    const auth = parseClaude(fx('claude-auth-error.json'));
    assert.equal(auth.kind, 'error');
    assert.equal(auth.kind === 'error' && auth.category, 'login_required');
    const quota = parseClaude(fx('claude-quota-error.json'));
    assert.equal(quota.kind === 'error' && quota.category, 'quota_reached');
    // Documented case: subtype "success" while is_error is true must not be a reply.
    const apiErr = parseClaude(fx('claude-api-error.json'));
    assert.equal(apiErr.kind, 'error');
    assert.equal(apiErr.kind === 'error' && apiErr.category, 'provider_error');
    assert.equal(parseClaude(fx('claude-refusal.json')).kind, 'refusal');
  });

  await t.test('Codex JSONL: agent message after turn.completed; failures typed', () => {
    assert.deepEqual(parseCodex(fx('codex-success.jsonl')), { kind: 'reply', text: 'hello from fixture' });
    const q = parseCodex(fx('codex-quota-error.jsonl'));
    assert.equal(q.kind === 'error' && q.category, 'quota_reached');
    const a = parseCodex(fx('codex-auth-error.jsonl'));
    assert.equal(a.kind === 'error' && a.category, 'login_required');
    assert.equal(parseCodex(fx('codex-noisy.jsonl')).kind, 'invalid', 'non-JSON lines are rejected, not skipped');
    assert.equal(parseCodex('{"type":"turn.completed"}\n').kind, 'invalid', 'no agent message');
  });

  await t.test('Grok JSON (provisional field names)', () => {
    assert.deepEqual(parseGrok(fx('grok-success.json')), { kind: 'reply', text: 'hello from fixture' });
    assert.equal(parseGrok(fx('grok-unknown-shape.json')).kind, 'invalid');
    const q = parseGrok(fx('grok-quota-error.json'));
    assert.equal(q.kind === 'error' && q.category, 'quota_reached');
  });

  await t.test('malformed and empty output returns invalid for every parser', () => {
    for (const fmt of ['claude', 'codex', 'grok'] as const) {
      assert.equal(parseOutput(fmt, '').kind, 'invalid', fmt);
      assert.equal(parseOutput(fmt, 'plain text reply').kind, 'invalid', fmt);
      assert.equal(parseOutput(fmt, '[1,2,3]').kind, 'invalid', fmt);
    }
    assert.equal(parseClaude(fx('claude-truncated.json')).kind, 'invalid');
    assert.equal(parseClaude('{"type":"result","result":"no is_error"}').kind, 'invalid');
  });

  await t.test('end to end through the launcher: malformed JSON gives invalid_output; refusal gives refusal', async () => {
    const runId = newRunId('t7');
    const ctx = harness({ runIds: [runId] });
    const bad = await runAttempt(fakeSpec({ scenario: 'invalid-json', runId, turnKey: 'a' }), ctx);
    assert.equal(bad.outcome, 'invalid_output');
    assert.equal(bad.replyText, undefined);
    assert.equal(bad.accepted, false);
    const refusal = await runAttempt(fakeSpec({ scenario: 'refusal', runId, turnKey: 'b' }), ctx);
    assert.equal(refusal.outcome, 'refusal');
    for (const fmt of ['codex', 'grok'] as const) {
      const r = await runAttempt(fakeSpec({ scenario: 'echo', scenarioArgs: ['--format', fmt], outputFormat: fmt, runId, turnKey: `fmt-${fmt}`, stdinText: `via ${fmt}` }), ctx);
      assert.equal(r.outcome, 'success', fmt);
      assert.equal(r.replyText, `via ${fmt}`);
    }
  });

  await t.test('classification table', () => {
    const reply = { kind: 'reply', text: 'x' } as const;
    const invalid = { kind: 'invalid', note: 'n' } as const;
    const base = { externalSignal: null, stdoutTruncated: false, stdoutBytes: 10 };
    assert.equal(classifyOutcome({ ...base, parse: reply, exitCode: 0 }), 'success');
    assert.equal(classifyOutcome({ ...base, parse: reply, exitCode: 2 }), 'unknown_failure');
    assert.equal(classifyOutcome({ ...base, parse: invalid, exitCode: 0 }), 'invalid_output');
    assert.equal(classifyOutcome({ ...base, parse: invalid, exitCode: 1 }), 'interrupted');
    assert.equal(classifyOutcome({ ...base, parse: invalid, exitCode: 1, stdoutBytes: 0 }), 'unknown_failure');
    assert.equal(classifyOutcome({ ...base, parse: reply, exitCode: null, externalSignal: 'SIGKILL' }), 'interrupted');
    assert.equal(classifyOutcome({ ...base, parse: reply, exitCode: 0, stdoutTruncated: true }), 'invalid_output');
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { checkBillingGuard } from '../../src/m0/billing-guard.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { getLaunchLog, runAttempt } from '../../src/m0/spawn-attempt.ts';
import { fakeSpec, harness, newRunId, parseReplyJson, tempDir } from './helpers.ts';

interface WhoAmI {
  cwd: string;
  cwdEntries: string[];
  env: Record<string, string>;
  argv: string[];
}

test('T19 cross-session isolation (fake providers; actual provider session isolation is NOT proven here)', async (t) => {
  await t.test('two concurrent runs get separate empty directories, markers and simulated provider homes', async () => {
    const runA = newRunId('t19a');
    const runB = newRunId('t19b');
    const ctx = harness({ runIds: [runA, runB] });
    const homeA = tempDir('t19-claude-home');
    const homeB = tempDir('t19-grok-home');
    const [a, b] = await Promise.all([
      runAttempt(fakeSpec({ scenario: 'whoami', runId: runA, provider: 'claude', providerHome: homeA, extraEnv: { BOARDROOM_CHANNEL_MARKER: 'CH-ALPHA-7f3a' }, scenarioArgs: ['--channel', 'alpha'] }), ctx),
      runAttempt(fakeSpec({ scenario: 'whoami', runId: runB, provider: 'grok', providerHome: homeB, extraEnv: { BOARDROOM_CHANNEL_MARKER: 'CH-BRAVO-91c2' }, scenarioArgs: ['--channel', 'bravo'] }), ctx),
    ]);
    assert.equal(a.outcome, 'success');
    assert.equal(b.outcome, 'success');
    const wa = parseReplyJson<WhoAmI>(a.replyText);
    const wb = parseReplyJson<WhoAmI>(b.replyText);
    assert.notEqual(wa.cwd, wb.cwd);
    assert.deepEqual(wa.cwdEntries, []);
    assert.deepEqual(wb.cwdEntries, []);
    assert.deepEqual(wa.env, { BOARDROOM_CHANNEL_MARKER: 'CH-ALPHA-7f3a', CLAUDE_CONFIG_DIR: homeA });
    assert.deepEqual(wb.env, { BOARDROOM_CHANNEL_MARKER: 'CH-BRAVO-91c2', GROK_HOME: homeB });
    const textA = JSON.stringify(wa);
    const textB = JSON.stringify(wb);
    for (const leak of ['CH-BRAVO-91c2', homeB, wb.cwd, 'bravo']) assert.ok(!textA.includes(leak), `A must not see ${leak}`);
    for (const leak of ['CH-ALPHA-7f3a', homeA, wa.cwd, 'alpha']) assert.ok(!textB.includes(leak), `B must not see ${leak}`);
    assert.notEqual(a.attemptId, b.attemptId);
    // Simulated provider homes were not written to by the fake (no real sign-in is created).
    assert.deepEqual(fs.readdirSync(homeA), []);
    assert.deepEqual(fs.readdirSync(homeB), []);
  });

  await t.test('resume and session-reuse flags are refused for every provider label', () => {
    const home = tempDir('t19flags');
    const cases: [('codex' | 'claude' | 'grok'), string[]][] = [
      ['claude', ['-p', '--resume', '00000000-0000-4000-8000-000000000000']],
      ['claude', ['-p', '-r', 'abc']],
      ['claude', ['-p', '-c']],
      ['claude', ['-p', '--continue']],
      ['claude', ['-p', '--fork-session']],
      ['codex', ['exec', 'resume', '--last']],
      ['codex', ['exec', '--last']],
      ['grok', ['-p', 'hello', '-r', 'abc']],
      ['grok', ['-p', 'hello', '-c']],
      ['grok', ['-p', 'hello', '--continue']],
    ];
    for (const [provider, args] of cases) {
      const plan = buildChildEnv({ provider, parentEnv: {}, providerHome: home });
      const g = checkBillingGuard({ provider, args, parentEnvNames: [], childEnv: plan, providerHome: home });
      assert.equal(g.ok, false, `${provider} ${args.join(' ')}`);
    }
  });
});

test('T20 rate-limit simulation: quota_reached, run paused, no retry, no provider switch', async () => {
  for (const fmt of ['claude', 'codex', 'grok'] as const) {
    const runId = newRunId(`t20${fmt}`);
    const ctx = harness({ runIds: [runId] });
    const before = getLaunchLog().length;
    const r = await runAttempt(fakeSpec({ scenario: 'rate-limit', scenarioArgs: ['--format', fmt], outputFormat: fmt, runId, provider: 'fake' }), ctx);
    assert.equal(r.outcome, 'quota_reached', fmt);
    assert.equal(r.replyText, undefined);
    const launches = getLaunchLog().slice(before);
    assert.equal(launches.length, 1, 'exactly one launch: no retry');
    assert.deepEqual(launches.map((l) => l.provider), ['fake'], 'no other provider was launched');
    assert.equal(ctx.registry.getRun(runId)?.paused, 'quota_reached');
    const next = await runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'turn-2', stdinText: 'x' }), ctx);
    assert.equal(next.outcome, 'run_paused', 'the run is paused until a human acts');
    assert.equal(getLaunchLog().length - before, 1);
  }
});

test('T21 authentication failure maps to login_required, including exit-0 output', async () => {
  for (const [fmt, exit] of [['claude', '1'], ['claude', '0'], ['codex', '1']] as const) {
    const runId = newRunId(`t21${fmt}${exit}`);
    const ctx = harness({ runIds: [runId] });
    const r = await runAttempt(fakeSpec({ scenario: 'auth-fail', scenarioArgs: ['--format', fmt, '--exit', exit], outputFormat: fmt, runId }), ctx);
    assert.equal(r.exitCode, Number(exit));
    assert.equal(r.outcome, 'login_required', `${fmt} exit ${exit}`);
    assert.equal(r.replyText, undefined, 'the "Not logged in" text is never stored as a reply');
    assert.equal(ctx.registry.getRun(runId)?.paused, 'login_required');
  }
});

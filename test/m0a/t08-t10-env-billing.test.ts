import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkBillingGuard, CREDENTIAL_VARIABLE_NAMES, isDenylistedName } from '../../src/m0/billing-guard.ts';
import { buildChildEnv, classifyChildEnvName, ENV_ALLOWLIST, WINDOWS_RUNTIME_ADDED_NAMES } from '../../src/m0/child-env.ts';
import { scanForSecrets } from '../../src/m0/redact.ts';
import { getLaunchLog, runAttempt } from '../../src/m0/spawn-attempt.ts';
import { IS_WINDOWS, SENTINELS, SENTINEL_VALUES, fakeSpec, harness, newRunId, parseReplyJson, syntheticParentEnv, tempDir } from './helpers.ts';

interface EnvDump {
  names: string[];
  sentinelValueCount: number;
}

test('T8 environment allowlist: only allowlisted names reach the child on every launch', async (t) => {
  const runId = newRunId('t8');
  const ctx = harness({ runIds: [runId] });
  const parent = syntheticParentEnv({
    RANDOM_APP_SETTING: 'x',
    NODE_OPTIONS: '--require /tmp/evil.js',
    GIT_ASKPASS: '/bin/true',
    HTTPS_PROXY: 'http://proxy.invalid:8080',
    SSH_AUTH_SOCK: '/tmp/agent.sock',
  });
  const allowedUpper = new Set([...ENV_ALLOWLIST, 'BOARDROOM_CHANNEL_MARKER', 'CLAUDE_CONFIG_DIR']);
  const home = tempDir('t8home');
  for (let i = 0; i < 3; i++) {
    const r = await runAttempt(
      fakeSpec({ scenario: 'env-dump-names', runId, turnKey: `t${i}`, parentEnv: parent, provider: 'claude', providerHome: home, extraEnv: { BOARDROOM_CHANNEL_MARKER: `m-${i}` } }),
      ctx,
    );
    assert.equal(r.outcome, 'success');
    const dump = parseReplyJson<EnvDump>(r.replyText);
    // Platform-specific expectation (002.3): on Windows, libuv adds a fixed set of
    // process-level names when the block lacks them (WINDOWS_RUNTIME_ADDED_NAMES,
    // from deps/uv/src/win/process.c). Nothing else may appear, and on other
    // platforms nothing at all may appear beyond the allowlist.
    const runtimeAdded = dump.names.filter((n) => !allowedUpper.has(n.toUpperCase()) && IS_WINDOWS && (WINDOWS_RUNTIME_ADDED_NAMES.includes(n.toUpperCase()) || n.startsWith('=')));
    const unexpected = dump.names.filter((n) => !allowedUpper.has(n.toUpperCase()) && !runtimeAdded.includes(n));
    assert.deepEqual(unexpected, [], `launch ${i}: unexpected names`);
    for (const n of dump.names) {
      const kind = classifyChildEnvName(n, process.platform);
      assert.notEqual(kind, 'unexpected', `launch ${i}: ${n} is classified`);
    }
    if (i === 0) t.diagnostic(`runtime-added names (Windows only): ${runtimeAdded.length === 0 ? '(none)' : runtimeAdded.sort().join(', ')}`);
    for (const forbidden of ['RANDOM_APP_SETTING', 'NODE_OPTIONS', 'GIT_ASKPASS', 'HTTPS_PROXY', 'SSH_AUTH_SOCK']) {
      assert.ok(!dump.names.includes(forbidden), forbidden);
    }
    assert.ok(dump.names.includes('CLAUDE_CONFIG_DIR'), 'dedicated provider home is provided');
    assert.ok(!dump.names.includes('CODEX_HOME') && !dump.names.includes('GROK_HOME'), 'other providers\' homes are not provided');
  }
  // The Windows runtime-added names are never credential or paid-routing names,
  // and they are not part of the allowlist (Boardroom never copies them on purpose).
  for (const n of WINDOWS_RUNTIME_ADDED_NAMES) {
    assert.equal(isDenylistedName(n), false, `${n} is not a credential name`);
    assert.equal(classifyChildEnvName(n, 'linux') === 'runtime-added', false, 'runtime-added only applies on Windows');
  }
  for (const n of ['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'USERDOMAIN', 'USERNAME', 'SYSTEMDRIVE']) {
    assert.ok(!ENV_ALLOWLIST.includes(n), `${n} was not added to the allowlist`);
    assert.equal(buildChildEnv({ provider: 'fake', parentEnv: { [n]: 'synthetic' } }).env[n], undefined, `${n} is not copied by Boardroom`);
  }
  assert.equal(classifyChildEnvName('OPENAI_API_KEY', 'win32'), 'unexpected', 'a credential name is never runtime-added');
  assert.throws(() => buildChildEnv({ provider: 'fake', parentEnv: {}, extra: { ANTHROPIC_API_KEY: 'x' } }), /refusing/);
  assert.throws(() => buildChildEnv({ provider: 'fake', parentEnv: {}, extra: { NODE_OPTIONS: 'x' } }), /refusing/);
});

async function runLeakCheck(parentEnv: Record<string, string>, label: string): Promise<void> {
  const runId = newRunId(label);
  const logPath = path.join(tempDir(`${label}log`), 'harness.jsonl');
  const ctx = harness({ runIds: [runId], logPath });
  const plan = buildChildEnv({ provider: 'fake', parentEnv });
  for (const v of SENTINEL_VALUES) assert.ok(!Object.values(plan.env).includes(v), 'sentinel not in planned child env');
  for (const name of Object.keys(SENTINELS)) assert.ok(plan.droppedNames.includes(name), `${name} dropped`);

  const dumpRun = await runAttempt(fakeSpec({ scenario: 'env-dump-names', runId, turnKey: 'dump', parentEnv }), ctx);
  assert.equal(dumpRun.outcome, 'success');
  const dump = parseReplyJson<EnvDump>(dumpRun.replyText);
  assert.equal(dump.sentinelValueCount, 0, 'no env value in the child contains a sentinel');
  for (const name of Object.keys(SENTINELS)) assert.ok(!dump.names.includes(name), `${name} not in child`);

  const noisy = await runAttempt(
    fakeSpec({ scenario: 'stderr-noise', scenarioArgs: ['--stderr-text', `leak attempt ${SENTINELS.OPENAI_API_KEY}`], runId, turnKey: 'noise', parentEnv }),
    ctx,
  );
  const reportFile = path.join(tempDir(`${label}rep`), 'attempts.json');
  fs.writeFileSync(reportFile, JSON.stringify([dumpRun, noisy], null, 2));
  const artifacts = {
    'attempt results': JSON.stringify([dumpRun, noisy]),
    'harness log': fs.readFileSync(logPath, 'utf8'),
    'report file': fs.readFileSync(reportFile, 'utf8'),
    'journal-free registry dump': JSON.stringify(ctx.registry.attempts()),
  };
  for (const [what, text] of Object.entries(artifacts)) {
    for (const v of SENTINEL_VALUES) assert.ok(!text.includes(v), `${what} must not contain a sentinel value`);
    assert.deepEqual(scanForSecrets(text, SENTINEL_VALUES), [], `${what} secret scan`);
  }
}

test('T9 synthetic credential leakage', async (t) => {
  await t.test('sentinels in a synthetic parent environment never reach child, output, logs or reports', async () => {
    await runLeakCheck(syntheticParentEnv(SENTINELS), 't9synthetic');
  });

  // Only names that are not already set are added, so an existing variable is
  // never overwritten (its value is not read either). Pre-existing names are
  // still checked for being dropped.
  const preexisting = Object.keys(SENTINELS).filter((n) => n in process.env);
  const toSet = Object.keys(SENTINELS).filter((n) => !(n in process.env));
  await t.test(
    `sentinels set in the test process environment (process.env) never leak${preexisting.length > 0 ? ` (already present, not overwritten: ${preexisting.join(', ')})` : ''}`,
    { skip: toSet.length === 0 ? 'every credential name already exists in this environment; not overwriting them' : false },
    async () => {
      for (const k of toSet) process.env[k] = SENTINELS[k]!;
      try {
        const parent: Record<string, string> = {};
        for (const [k, v] of Object.entries(process.env)) if (v !== undefined) parent[k] = v;
        await runLeakCheck(parent, 't9process');
      } finally {
        for (const k of toSet) delete process.env[k];
      }
    },
  );
});

test('T10 billing fallback prevention: ambiguous configuration blocks before spawn', async (t) => {
  const home = tempDir('t10home');
  const cases: { name: string; provider: 'claude' | 'codex' | 'grok' | 'fake'; extra?: Record<string, string>; args?: string[]; noHome?: boolean }[] = [
    { name: 'ANTHROPIC_API_KEY present for claude', provider: 'claude', extra: { ANTHROPIC_API_KEY: SENTINELS.ANTHROPIC_API_KEY! } },
    { name: 'CLAUDE_CODE_OAUTH_TOKEN present for claude', provider: 'claude', extra: { CLAUDE_CODE_OAUTH_TOKEN: SENTINELS.CLAUDE_CODE_OAUTH_TOKEN! } },
    { name: 'CLAUDE_CODE_USE_BEDROCK present for claude', provider: 'claude', extra: { CLAUDE_CODE_USE_BEDROCK: '1' } },
    { name: 'ANTHROPIC_BASE_URL (paid endpoint) for claude', provider: 'claude', extra: { ANTHROPIC_BASE_URL: SENTINELS.ANTHROPIC_BASE_URL! } },
    { name: 'empty ANTHROPIC_API_KEY is still ambiguous', provider: 'claude', extra: { ANTHROPIC_API_KEY: '' } },
    { name: 'OPENAI_API_KEY present for codex', provider: 'codex', extra: { OPENAI_API_KEY: SENTINELS.OPENAI_API_KEY! } },
    { name: 'CODEX_API_KEY present for codex', provider: 'codex', extra: { CODEX_API_KEY: SENTINELS.CODEX_API_KEY! } },
    { name: 'OPENAI_BASE_URL present for codex', provider: 'codex', extra: { OPENAI_BASE_URL: SENTINELS.OPENAI_BASE_URL! } },
    { name: 'XAI_API_KEY present for grok', provider: 'grok', extra: { XAI_API_KEY: SENTINELS.XAI_API_KEY! } },
    { name: 'GROK_* setting present for grok', provider: 'grok', extra: { GROK_SANDBOX: 'off' } },
    { name: 'no dedicated provider home', provider: 'claude', noHome: true },
    { name: 'forbidden flag --dangerously-skip-permissions', provider: 'claude', args: ['--dangerously-skip-permissions'] },
    { name: 'forbidden flag --always-approve', provider: 'grok', args: ['--always-approve'] },
    { name: 'forbidden sandbox danger-full-access', provider: 'codex', args: ['--sandbox', 'danger-full-access'] },
    { name: 'forbidden --yolo', provider: 'codex', args: ['--yolo'] },
    { name: 'forbidden API-key login', provider: 'codex', args: ['login', '--with-api-key'] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const runId = newRunId('t10');
      const ctx = harness({ runIds: [runId] });
      const before = getLaunchLog().length;
      const r = await runAttempt(
        fakeSpec({
          scenario: 'echo',
          runId,
          provider: c.provider,
          parentEnv: syntheticParentEnv(c.extra ?? {}),
          ...(c.noHome ? {} : { providerHome: home }),
          ...(c.args ? { scenarioArgs: c.args } : {}),
        }),
        ctx,
      );
      assert.equal(r.outcome, 'blocked_billing');
      assert.equal(r.dispatched, false);
      assert.equal(r.pid, null);
      assert.equal(getLaunchLog().length, before, 'spawn count unchanged: no process was created');
      assert.equal(ctx.registry.getRun(runId)?.attemptsReserved, 0, 'budget unchanged');
      assert.ok(r.diagnostics.reasons.length > 0);
      for (const v of SENTINEL_VALUES) assert.ok(!JSON.stringify(r).includes(v), 'reasons are names only');
    });
  }

  await t.test('child environment containing a denylisted name is blocked', () => {
    const plan = buildChildEnv({ provider: 'fake', parentEnv: {} });
    plan.env.ANTHROPIC_API_KEY = 'SENTINEL-x';
    const g = checkBillingGuard({ provider: 'fake', args: [], parentEnvNames: [], childEnv: plan });
    assert.equal(g.ok, false);
  });

  await t.test('unknown provider label is blocked', () => {
    const g = checkBillingGuard({ provider: 'gemini', args: [], parentEnvNames: [], childEnv: buildChildEnv({ provider: 'fake', parentEnv: {} }) });
    assert.equal(g.ok, false);
  });

  await t.test('Grok prompt value after -p is not mistaken for a flag', () => {
    const plan = buildChildEnv({ provider: 'grok', parentEnv: {}, providerHome: home });
    const g = checkBillingGuard({ provider: 'grok', args: ['-p', '--resume please', '--output-format', 'json'], parentEnvNames: [], childEnv: plan, providerHome: home });
    assert.equal(g.ok, true);
  });

  await t.test('control: clean configuration with a dedicated home launches (fake)', async () => {
    const runId = newRunId('t10ok');
    const ctx = harness({ runIds: [runId] });
    const r = await runAttempt(fakeSpec({ scenario: 'echo', runId, provider: 'claude', providerHome: home, stdinText: 'ok' }), ctx);
    assert.equal(r.outcome, 'success');
    // A credential for a different provider is stripped, reported as a warning, and does not block.
    const runId2 = newRunId('t10cross');
    const ctx2 = harness({ runIds: [runId2] });
    const r2 = await runAttempt(fakeSpec({ scenario: 'echo', runId: runId2, provider: 'codex', providerHome: home, stdinText: 'ok', parentEnv: syntheticParentEnv({ ANTHROPIC_API_KEY: SENTINELS.ANTHROPIC_API_KEY! }) }), ctx2);
    assert.equal(r2.outcome, 'success');
  });

  await t.test('denylist covers every documented credential name', () => {
    for (const n of CREDENTIAL_VARIABLE_NAMES) assert.equal(isDenylistedName(n), true, n);
    for (const n of ['GROK_ANYTHING', 'CODEX_HOME', 'CLAUDE_CODE_X', 'anthropic_api_key']) assert.equal(isDenylistedName(n), true, n);
    for (const n of ['PATH', 'HOME', 'BOARDROOM_CHANNEL_MARKER']) assert.equal(isDenylistedName(n), false, n);
  });
});

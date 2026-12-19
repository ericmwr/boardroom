import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkBillingGuard, isDenylistedName } from '../../src/m0/billing-guard.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView, NON_SECRET_VALUE_NAMES } from '../../src/readiness/env-access.ts';
import { buildProbeInvocation, createWindowsProbe, PROBE_INPUT_VARIABLE, type ProcessRunner } from '../../src/readiness/metadata-probe.ts';
import { TEMPLATES } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS } from '../../src/readiness/types.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { emulatedProbe, fakeWindows, installFakeClaudeNpm, IS_WINDOWS, REPO_ROOT, SENTINELS, tempDir, withProcessRecorder, writeFile } from './helpers.ts';

test('R10 environment variables: names only, conflicts classified, OPENAI_API_KEY preserved, guard unchanged', async (t) => {
  await t.test('the value of a non-allowlisted variable can never be read', () => {
    const view = createEnvView({ OPENAI_API_KEY: SENTINELS.OPENAI_API_KEY!, PATH: '/x' }, 'win32');
    assert.equal(view.get('PATH'), '/x');
    assert.equal(view.has('openai_api_key'), true);
    assert.throws(() => view.get('OPENAI_API_KEY'), /refusing to read/);
    for (const n of NON_SECRET_VALUE_NAMES) assert.equal(isDenylistedName(n), false, `${n} is not a credential name`);
  });

  await t.test('a full assessment never reads a credential value (trapped environment)', async () => {
    const w = fakeWindows('r10', { ...SENTINELS, CODEX_HOME: 'C:\\personal\\codex', HTTPS_PROXY: 'http://proxy.invalid' });
    const reads: string[] = [];
    const trapped = new Proxy(w.env, {
      get(target, key) {
        if (typeof key === 'string') reads.push(key);
        return Reflect.get(target, key);
      },
    });
    const a = await assessReadiness({ platform: 'win32', env: trapped, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe() });
    const readUpper = new Set(reads.map((r) => r.toUpperCase()));
    for (const name of Object.keys(SENTINELS)) assert.equal(readUpper.has(name), false, `value of ${name} was read`);
    assert.ok(!JSON.stringify(a).includes('SENTINEL'), 'no sentinel value in the assessment');

    const codex = a.providers.find((p) => p.provider === 'codex')!;
    assert.equal(codex.billing.status, 'CONFLICT');
    assert.deepEqual(codex.billing.blockingNames, ['OPENAI_API_KEY']);
    assert.equal(codex.billing.homeVariableSetGlobally, true);
    assert.ok(codex.billing.notes.some((n) => /preserved/.test(n) && /guard is unchanged/.test(n)));
    const cats = new Map(a.environment.envFindings.map((f) => [f.name, f.category]));
    assert.equal(cats.get('OPENAI_API_KEY'), 'credential-or-routing');
    assert.equal(cats.get('GROK_CLAUDE_SKILLS_ENABLED'), 'grok-compat-override');
    assert.equal(cats.get('CODEX_HOME'), 'provider-home');
    assert.equal(cats.get('HTTPS_PROXY'), 'proxy');
    assert.equal(a.providers.find((p) => p.provider === 'grok')!.billing.status, 'CONFLICT');
  });

  await t.test('process.env is not modified', async () => {
    const before = JSON.stringify(Object.keys(process.env).sort());
    const w = fakeWindows('r10b', SENTINELS);
    await assessReadiness({ platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe() });
    assert.equal(JSON.stringify(Object.keys(process.env).sort()), before);
    assert.equal(w.env.OPENAI_API_KEY, SENTINELS.OPENAI_API_KEY, 'fixture environment unchanged');
  });

  await t.test('the M0A billing guard still blocks Codex while OPENAI_API_KEY is in the parent environment', () => {
    const home = 'C:\\boardroom\\providers\\codex';
    const childEnv = buildChildEnv({ provider: 'codex', parentEnv: { PATH: 'C:\\x', OPENAI_API_KEY: SENTINELS.OPENAI_API_KEY! }, providerHome: home });
    const r = checkBillingGuard({ provider: 'codex', args: [], parentEnvNames: ['PATH', 'OPENAI_API_KEY'], childEnv, providerHome: home });
    assert.equal(r.ok, false);
  });

  await t.test('templates contain no credential, API-key or routing setting', () => {
    for (const p of READINESS_PROVIDERS) {
      for (const tf of TEMPLATES[p]) {
        // Comments may explain what is deliberately absent; settings may not contain it.
        const settings = tf.content.split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
        assert.doesNotMatch(settings, /api_key|apiKey|env_key|auth_token|OPENAI_|ANTHROPIC_|XAI_|_BASE_URL|SENTINEL/i, tf.id);
        assert.doesNotMatch(tf.content, /[A-Za-z]:\\Users\\|\/home\/|\/Users\//, `${tf.id} has no user-specific path`);
      }
    }
  });
});

test('R11 no genuine provider client is launched and readiness failures never install anything', async (t) => {
  await t.test('discovery, preview and initialization start no process on a non-Windows platform', { skip: IS_WINDOWS ? 'POSIX shell-script stand-ins' : false }, async () => {
    const dir = tempDir('r11');
    const bin = path.join(dir, 'bin');
    const marker = path.join(dir, 'RAN');
    for (const name of ['codex', 'claude', 'grok', 'npm', 'winget', 'git', 'powershell']) {
      writeFile(path.join(bin, name), `#!/bin/sh\necho ${name} >> "${marker}"\n`);
      fs.chmodSync(path.join(bin, name), 0o755);
    }
    const env = { PATH: bin, HOME: path.join(dir, 'home'), ...SENTINELS };
    fs.mkdirSync(env.HOME);
    const io = { stdout: () => {}, stderr: () => {} };
    const root = path.join(dir, 'data-x', 'providers');
    const out = path.join(dir, 'out');
    const { result, calls } = await withProcessRecorder(async () => {
      const codes = [];
      codes.push(await runReadiness(['--root', root, '--out', out], io, { env, platform: 'linux', homeDir: env.HOME }));
      codes.push(await runReadiness(['--init', '--root', root], io, { env, platform: 'linux', homeDir: env.HOME }));
      codes.push(await runReadiness(['--init', '--apply', '--root', root, '--out', out], io, { env, platform: 'linux', homeDir: env.HOME }));
      return codes;
    });
    assert.deepEqual(result, [0, 0, 0]);
    assert.deepEqual(calls, [], 'no child_process function was called');
    assert.equal(fs.existsSync(marker), false, 'no stand-in executable ran (provider, npm, winget, git or powershell)');
  });

  await t.test('on Windows the only process is Windows PowerShell from its system path, given paths as data', async () => {
    const w = fakeWindows('r11w', SENTINELS);
    const exe = installFakeClaudeNpm(w);
    const runs: { exe: string; args: readonly string[]; env: Record<string, string> }[] = [];
    const runner: ProcessRunner = async (executable, args, env) => {
      runs.push({ exe: executable, args, env });
      const files = (JSON.parse(env[PROBE_INPUT_VARIABLE]!) as { files: string[] }).files;
      return { code: 0, timedOut: false, spawnError: null, stdout: JSON.stringify({ files: files.map(() => ({ signatureStatus: 'NotSigned' })), system: { elevated: false, smartAppControlRaw: 2 } }) };
    };
    const probe = createWindowsProbe({ systemRoot: w.systemRoot, parentEnv: w.env, runner });
    const { calls } = await withProcessRecorder(() => assessReadiness({ platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe }));
    assert.deepEqual(calls, []);
    assert.equal(runs.length, 1, 'exactly one probe process for the whole assessment');
    const run = runs[0]!;
    assert.equal(run.exe, path.win32.join(w.systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
    assert.deepEqual(run.args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
    const script = Buffer.from(run.args[4]!, 'base64').toString('utf16le');
    assert.ok(!script.includes(exe) && !script.includes(w.root), 'no path is spliced into the script');
    assert.match(script, /Get-AuthenticodeSignature/);
    assert.doesNotMatch(script, /Start-Process|Invoke-Expression|&\s*\$p|--version|whoami|login/i, 'the script never runs a candidate');
    assert.deepEqual(JSON.parse(run.env[PROBE_INPUT_VARIABLE]!).files, [exe]);
    for (const name of Object.keys(run.env)) assert.equal(isDenylistedName(name), false, `${name} passed to the probe`);
    assert.ok(!Object.values(run.env).some((v) => v.includes('SENTINEL')), 'no credential value passed to the probe');
  });

  await t.test('the probe invocation never names a provider executable as the program', () => {
    const inv = buildProbeInvocation({ systemRoot: 'C:\\Windows', parentEnv: {} }, ['C:\\x\\claude.exe', 'C:\\y\\codex.exe', 'C:\\z\\grok.exe']);
    assert.equal(inv.executable, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.doesNotMatch(inv.args.join(' '), /claude|codex|grok/i);
  });

  await t.test('unavailable providers produce advice only, never an install step', async () => {
    const w = fakeWindows('r11n');
    const a = await assessReadiness({ platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe() });
    for (const p of a.providers) {
      assert.equal(p.readiness, 'UNAVAILABLE');
      assert.ok(p.nextActions.some((n) => /approv|D1/.test(n)));
    }
    assert.ok(a.initPlan.steps.every((s) => ['create-directory', 'create-file', 'keep', 'skip'].includes(s.action)));
  });
});

test('R12 reports are sanitized; initialization is explicit', async (t) => {
  const w = fakeWindows('r12', SENTINELS);
  installFakeClaudeNpm(w);
  const root = path.join(w.localAppData, 'Boardroom', 'providers');
  const out = tempDir('r12-out');
  const lines: string[] = [];
  const io = { stdout: (s: string) => lines.push(s), stderr: (s: string) => lines.push(s) };
  const deps = { env: w.env, platform: 'win32' as const, homeDir: w.profile, probe: emulatedProbe() };

  await t.test('usage errors fail closed', async () => {
    assert.equal(await runReadiness(['--apply'], io, deps), 1);
    assert.equal(await runReadiness(['--bogus'], io, deps), 1);
    assert.equal(await runReadiness(['--root', 'relative'], io, deps), 1);
    assert.equal(await runReadiness(['--exe', 'claude=relative.exe'], io, deps), 1);
    assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom')), false);
  });

  await t.test('default mode is read-only and writes sanitized Markdown and JSON reports', async () => {
    assert.equal(await runReadiness(['--out', out], io, deps), 0);
    assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom')), false, 'discovery created no provider directory');
    const files = fs.readdirSync(out);
    const md = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.md'))!), 'utf8');
    const json = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.json'))!), 'utf8');
    for (const text of [md, json, lines.join('')]) {
      assert.ok(!text.includes('SENTINEL'), 'no credential value');
      assert.ok(!text.includes(w.root), 'no absolute fixture path');
      assert.ok(!text.includes('tester'), 'no user name from the profile path');
    }
    assert.match(md, /%APPDATA%[\\/]npm[\\/]node_modules[\\/]@anthropic-ai[\\/]claude-code[\\/]bin[\\/]claude\.exe/);
    assert.match(md, /%LOCALAPPDATA%[\\/]Boardroom[\\/]providers/);
    assert.match(md, /OPENAI_API_KEY/);
    assert.match(md, /NOT VERIFIED/);
    const report = JSON.parse(json) as { selfCheck: { status: string }; summary: { readiness: string }[]; assessment: { providers: { authentication: string }[] }; initialization: { applied: boolean } };
    assert.equal(report.selfCheck.status, 'PASS');
    assert.equal(report.initialization.applied, false);
    assert.ok(report.assessment.providers.every((p) => p.authentication === 'NOT_VERIFIED'));
  });

  await t.test('--init alone is a preview that writes nothing', async () => {
    lines.length = 0;
    const before = fs.readdirSync(out).length;
    assert.equal(await runReadiness(['--init'], io, deps), 0);
    assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom')), false);
    assert.equal(fs.readdirSync(out).length, before, 'no report written by the preview');
    const text = lines.join('');
    assert.match(text, /PREVIEW/);
    assert.match(text, /create-file\s+<providers-root>[\\/]claude[\\/]settings\.json/);
    assert.ok(!text.includes(w.root));
  });

  await t.test('--init --apply creates the homes and reports them', async () => {
    lines.length = 0;
    assert.equal(await runReadiness(['--init', '--apply', '--out', out], io, deps), 0);
    for (const p of READINESS_PROVIDERS) assert.ok(fs.existsSync(path.join(root, p)));
    const latest = fs.readdirSync(out).filter((f) => f.endsWith('.json')).sort().at(-1)!;
    const report = JSON.parse(fs.readFileSync(path.join(out, latest), 'utf8')) as { initialization: { applied: boolean; result: { failed: number } }; assessment: { providers: { home: { status: string } }[] } };
    assert.equal(report.initialization.applied, true);
    assert.equal(report.initialization.result.failed, 0);
    assert.ok(report.assessment.providers.every((p) => p.home.status === 'INITIALIZED'));
  });
});

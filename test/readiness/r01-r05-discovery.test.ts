import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { collectCandidates, launcherTarget, signatureVerdict } from '../../src/readiness/discovery.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { PROVIDER_SPECS } from '../../src/readiness/providers.ts';
import { ANTHROPIC_VALID, OPENAI_VALID, emulatedProbe, fakeWindows, installFakeClaudeNpm, simulatedDrive, mockProbe, npmCmdShim, probeResult, REPO_ROOT, writeFakeExe, writeFile } from './helpers.ts';

function opts(w: ReturnType<typeof fakeWindows>, extra: Partial<Parameters<typeof assessReadiness>[0]> = {}): Parameters<typeof assessReadiness>[0] {
  return { platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe(), osRelease: '10.0.26100', workRootIo: simulatedDrive(w.root), approvedIdentities: [], ...extra };
}

test('R01 npm-installed Claude: the native executable behind the npm launcher is found and de-duplicated', async (t) => {
  const w = fakeWindows('r01');
  const exe = installFakeClaudeNpm(w);

  await t.test('launcher targets are parsed from cmd-shim and PowerShell launchers', () => {
    assert.equal(launcherTarget(path.join(w.npmPrefix, 'claude.cmd')), exe);
    assert.equal(launcherTarget(path.join(w.npmPrefix, 'claude.ps1')), exe);
  });

  await t.test('one usable native candidate; launchers reported but unusable', () => {
    const { candidates, pathMatches } = collectCandidates('claude', { platform: 'win32', env: createEnvView(w.env, 'win32') });
    const natives = candidates.filter((c) => c.usable);
    assert.equal(natives.length, 1, 'same file found three ways counts once');
    const n = natives[0]!;
    assert.equal(n.path, exe);
    assert.equal(n.kind, 'native-exe');
    assert.equal(n.installMethod, 'npm');
    assert.ok(n.sources.includes('launcher-target') && n.sources.includes('known-location'), n.sources.join(','));
    assert.deepEqual(n.version, { value: '2.1.322', basis: 'confirmed', source: 'npm package manifest (@anthropic-ai/claude-code)' });
    assert.equal(n.executed, false);
    const kinds = candidates.filter((c) => !c.usable).map((c) => c.kind).sort();
    assert.deepEqual(kinds, ['cmd-launcher', 'ps1-launcher']);
    assert.equal(path.basename(pathMatches[0]!), 'claude.cmd', 'PATH search order recorded');
  });

  await t.test('without a signature reading the executable stays unverified (no Windows probe)', async () => {
    const a = await assessReadiness(opts(w));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'NATIVE_UNVERIFIED');
    assert.equal(c.executable.selected, exe);
    assert.equal(c.readiness, 'PREREQUISITES_MISSING');
    assert.ok(c.executable.conflicts.some((x) => /cmd-launcher first on PATH/.test(x)));
  });

  await t.test('a valid Anthropic, PBC signature verifies it; the probe is asked only about native files', async () => {
    const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null), { elevated: false, smartAppControlRaw: 0, currentBuild: '26100', ubr: 4061, displayVersion: '24H2', editionId: 'Core' });
    const a = await assessReadiness(opts(w, { probe }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'NATIVE_VERIFIED');
    const sel = c.executable.candidates.find((x) => x.path === exe)!;
    assert.equal(sel.signature.publisher, 'Anthropic, PBC');
    assert.equal(sel.fileMetadata?.fileVersion, '2.1.322.0');
    assert.equal(probe.calls.length, 1, 'one probe run for everything');
    for (const f of probe.calls[0]!) assert.match(f, /\.exe$/i);
    assert.ok(!probe.calls[0]!.some((f) => /\.(cmd|ps1)$/i.test(f)));
    assert.equal(c.authentication, 'NOT_VERIFIED');
    assert.equal(c.subscriptionEligibility, 'NOT_VERIFIED');
    assert.equal(c.billingBehaviour, 'NOT_VERIFIED');
  });
});

test('R02 ambiguous executable candidates are reported and never resolved by guessing', async (t) => {
  const w = fakeWindows('r02');
  const npmExe = installFakeClaudeNpm(w);
  const nativeExe = writeFakeExe(path.join(w.profile, '.local', 'bin', 'claude.exe'));

  await t.test('two native installations: AMBIGUOUS, nothing selected, readiness BLOCKED', async () => {
    const a = await assessReadiness(opts(w));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'AMBIGUOUS');
    assert.equal(c.executable.selected, null);
    assert.equal(c.readiness, 'BLOCKED');
    assert.ok(c.executable.conflicts.some((x) => /2 different native executables/.test(x)));
    assert.ok(c.nextActions.some((x) => /--exe claude=/.test(x)));
  });

  await t.test('an explicit native path resolves the ambiguity', async () => {
    const probe = mockProbe((f) => (f === nativeExe ? ANTHROPIC_VALID : probeResult({ signatureStatus: 'Valid', signerSubject: 'CN="Anthropic, PBC"' })));
    const a = await assessReadiness(opts(w, { probe, explicitExecutables: { claude: nativeExe } }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.selected, nativeExe);
    assert.equal(c.executable.status, 'NATIVE_VERIFIED');
    assert.notEqual(c.executable.selected, npmExe);
  });

  await t.test('an explicit launcher or missing path is refused without a fallback', async () => {
    const a = await assessReadiness(opts(w, { explicitExecutables: { claude: path.join(w.npmPrefix, 'claude.cmd') } }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'EXPLICIT_INVALID');
    assert.equal(c.executable.selected, null);
    const b = await assessReadiness(opts(w, { explicitExecutables: { claude: path.join(w.root, 'nope.exe') } }));
    assert.equal(b.providers.find((p) => p.provider === 'claude')!.executable.status, 'EXPLICIT_INVALID');
  });
});

test('R03 missing providers stay unavailable; launcher-only installs are blocked', async (t) => {
  await t.test('nothing installed: every provider UNAVAILABLE', async () => {
    const w = fakeWindows('r03a');
    const a = await assessReadiness(opts(w));
    for (const p of a.providers) {
      assert.equal(p.executable.status, 'NOT_FOUND', p.provider);
      assert.equal(p.readiness, 'UNAVAILABLE', p.provider);
      assert.equal(p.executable.candidates.length, 0);
    }
  });

  await t.test('a launcher whose target is missing is LAUNCHER_ONLY / BLOCKED', async () => {
    const w = fakeWindows('r03b');
    writeFile(path.join(w.npmPrefix, 'claude.cmd'), npmCmdShim('node_modules/@anthropic-ai/claude-code/bin/claude.exe'));
    const a = await assessReadiness(opts(w));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'LAUNCHER_ONLY');
    assert.equal(c.readiness, 'BLOCKED');
  });
});

test('R04 Codex npm layout: the Node launcher is unsupported, the vendor executable is found', async () => {
  const w = fakeWindows('r04');
  const pkg = path.join(w.npmPrefix, 'node_modules', '@openai', 'codex');
  writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version: '0.179.0', bin: { codex: 'bin/codex.js' } }));
  writeFile(path.join(pkg, 'bin', 'codex.js'), '#!/usr/bin/env node\n');
  writeFile(path.join(w.npmPrefix, 'codex.cmd'), npmCmdShim('node_modules/@openai/codex/bin/codex.js', true));
  const platformPkg = path.join(pkg, 'node_modules', '@openai', 'codex-win32-x64');
  writeFile(path.join(platformPkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version: '0.179.0-win32-x64' }));
  const exe = writeFakeExe(path.join(platformPkg, 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe'));

  const probe = mockProbe((f) => (f === exe ? probeResult({ signatureStatus: 'Valid', signerSubject: 'CN=Example Publisher, O=Example' }) : null));
  const a = await assessReadiness(opts(w, { probe }));
  const c = a.providers.find((p) => p.provider === 'codex')!;
  assert.equal(c.executable.selected, exe);
  assert.equal(c.executable.status, 'NATIVE_REJECTED', 'a valid signature by somebody else is refused (012A)');
  const genuine = await assessReadiness(opts(w, { probe: mockProbe((f) => (f === exe ? OPENAI_VALID : null)) }));
  assert.equal(genuine.providers.find((p) => p.provider === 'codex')!.executable.status, 'NATIVE_VERIFIED');
  const kinds = new Map(c.executable.candidates.map((x) => [path.basename(x.path), x.kind]));
  assert.equal(kinds.get('codex.js'), 'node-script');
  assert.equal(kinds.get('codex.cmd'), 'cmd-launcher');
  assert.equal(c.executable.candidates.find((x) => x.path === exe)!.version.value, '0.179.0-win32-x64');
});

test('R05 signature verdicts', () => {
  const claude = PROVIDER_SPECS.claude;
  const grok = PROVIDER_SPECS.grok;
  const sig = (status: string | null, publisher: string | null) => ({ status, publisher, timestamped: true, basis: 'confirmed' as const, source: 't' });
  assert.equal(signatureVerdict(claude, sig('Valid', 'Anthropic, PBC')).status, 'NATIVE_VERIFIED');
  assert.equal(signatureVerdict(claude, sig('Valid', 'Someone Else')).status, 'NATIVE_REJECTED');
  assert.equal(signatureVerdict(claude, sig('NotSigned', null)).status, 'NATIVE_REJECTED');
  assert.equal(signatureVerdict(claude, sig('HashMismatch', 'Anthropic, PBC')).status, 'NATIVE_REJECTED');
  assert.equal(signatureVerdict(claude, sig(null, null)).status, 'NATIVE_UNVERIFIED');
  assert.equal(signatureVerdict(grok, sig('Valid', 'X Corp.')).status, 'NATIVE_VERIFIED');
  for (const other of ['Any Publisher', 'xAI', 'X Corp']) assert.equal(signatureVerdict(grok, sig('Valid', other)).status, 'NATIVE_REJECTED', other);
  assert.equal(signatureVerdict(grok, sig('NotSigned', null)).status, 'NATIVE_REJECTED');
  assert.equal(signatureVerdict(grok, sig('NotTrusted', null)).status, 'NATIVE_REJECTED');
  assert.ok(fs.existsSync(REPO_ROOT));
});

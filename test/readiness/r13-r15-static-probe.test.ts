import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createWindowsProbe, parseProbeOutput, publisherFromSubject } from '../../src/readiness/metadata-probe.ts';
import { smartAppControlFact } from '../../src/readiness/environment.ts';
import { IS_WINDOWS, REPO_ROOT } from './helpers.ts';

const READINESS_DIRS = ['src/readiness', 'tools/readiness'];

function sources(): { rel: string; text: string }[] {
  return READINESS_DIRS.flatMap((d) =>
    fs
      .readdirSync(path.join(REPO_ROOT, d))
      .filter((f) => f.endsWith('.ts'))
      .map((f) => ({ rel: `${d}/${f}`, text: fs.readFileSync(path.join(REPO_ROOT, d, f), 'utf8') })),
  );
}

test('R13 static safety of the readiness sources', async (t) => {
  await t.test('no network module is imported', () => {
    const net = /from\s+['"](?:node:)?(?:https?|http2|net|tls|dgram|dns|undici)['"]|\bfetch\s*\(|WebSocket/;
    for (const s of sources()) assert.doesNotMatch(s.text, net, s.rel);
  });

  await t.test('only the metadata probe module can start a process', () => {
    const offenders = sources().filter((s) => /node:child_process|['"]child_process['"]/.test(s.text)).map((s) => s.rel);
    assert.deepEqual(offenders, ['src/readiness/metadata-probe.ts']);
  });

  await t.test('no source contains an install, update, sign-in or version command invocation', () => {
    const cmd = /\b(?:npm|winget|choco|scoop)\s+(?:install|i|uninstall|update|upgrade)\b|install\.ps1['"]?\s*\|\s*iex|\bspawn\(\s*['"](?:claude|codex|grok)/i;
    for (const s of sources()) {
      const code = s.text.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
      assert.doesNotMatch(code, cmd, s.rel);
    }
  });

  await t.test('the M0A harness, diagnostics and native-launcher areas are not modified by this assignment', () => {
    // Readiness code imports from src/m0 and tools/diagnostics but lives in its own folders.
    for (const s of sources()) assert.doesNotMatch(s.text, /fs\.(?:write|append|rm|unlink|rename)\w*\([^)]*(?:src[\\/]m0|tools[\\/]diagnostics)/, s.rel);
  });
});

test('R14 probe output parsing and publisher extraction', () => {
  assert.equal(publisherFromSubject('CN="Anthropic, PBC", O="Anthropic, PBC", L=San Francisco, C=US'), 'Anthropic, PBC');
  assert.equal(publisherFromSubject('CN=Example Corp, O=Example Corp'), 'Example Corp');
  assert.equal(publisherFromSubject(null), null);
  const single = parseProbeOutput(JSON.stringify({ files: { signatureStatus: 'Valid' }, system: { elevated: true, smartAppControlRaw: 1, currentBuild: '26100', ubr: 1 } }), 1);
  assert.equal(single.files[0]?.signatureStatus, 'Valid', 'a single-object files value (PowerShell unwrapping) is accepted');
  assert.equal(single.system?.elevated, true);
  const bad = parseProbeOutput('not json', 2);
  assert.deepEqual(bad.files, [null, null]);
  assert.match(bad.error ?? '', /not valid JSON/);
  assert.equal(smartAppControlFact('win32', { elevated: null, smartAppControlRaw: 0, currentBuild: null, ubr: null, displayVersion: null, editionId: null }).value, 'off');
  assert.equal(smartAppControlFact('win32', { elevated: null, smartAppControlRaw: 2, currentBuild: null, ubr: null, displayVersion: null, editionId: null }).basis, 'inferred');
  assert.equal(smartAppControlFact('win32', null).basis, 'unavailable');
});

test('R15 native Windows probe reads metadata of a non-provider file (Node.js itself)', { skip: IS_WINDOWS ? false : 'Windows only' }, async () => {
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const probe = createWindowsProbe({ systemRoot, parentEnv: process.env, timeoutMs: 90_000 });
  const r = await probe.probe([process.execPath]);
  assert.equal(r.error, null, r.error ?? '');
  assert.ok(r.files[0] !== null);
  assert.ok(r.files[0]!.signatureStatus !== null, 'a signature status was read');
  assert.equal(typeof r.system?.elevated, 'boolean');
});

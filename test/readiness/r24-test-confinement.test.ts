/**
 * Assignment 004B.6 (004B.5 root cause RC-T1): fixture confinement is a
 * test-only device. It keeps the real machine's folders above the temporary
 * directory (on Windows, %TEMP% lies inside the real user profile) out of
 * synthetic tests, and it never weakens the production parent-folder scan.
 *
 * Test isolation (this file) is not runtime isolation: the production scan
 * and the readiness command always inspect every real parent folder.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { resolveProvidersRoot } from '../../src/readiness/homes.ts';
import { inspectWorkingDirectory } from '../../src/readiness/isolation.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { ANTHROPIC_VALID, fakeOpts, fakeWindows, fixtureOnlyLstat, installFakeClaudeNpm, mockProbe, REPO_ROOT, tempDir, writeFile } from './helpers.ts';

type W = ReturnType<typeof fakeWindows>;

/**
 * A synthetic Windows fixture nested inside an "outer" folder that plays the
 * part of the real machine above the temporary directory. The outer folder
 * holds an unrelated CLAUDE.md, as Eric's profile does.
 */
function nestedFixture(prefix: string): { outer: string; w: W } {
  const outer = tempDir(`${prefix}-outer`);
  writeFile(path.join(outer, 'CLAUDE.md'), 'unrelated host instructions\n');
  const src = fakeWindows(prefix);
  const root = path.join(outer, 'fixture');
  fs.cpSync(src.root, root, { recursive: true });
  const move = (p: string): string => path.join(root, path.relative(src.root, p));
  const w: W = {
    root,
    profile: move(src.profile),
    appData: move(src.appData),
    localAppData: move(src.localAppData),
    npmPrefix: move(src.npmPrefix),
    systemRoot: move(src.systemRoot),
    env: { ...src.env, PATH: [move(src.npmPrefix), path.join(move(src.systemRoot), 'System32')].join(';'), APPDATA: move(src.appData), LOCALAPPDATA: move(src.localAppData), USERPROFILE: move(src.profile), SystemRoot: move(src.systemRoot) },
  };
  return { outer, w };
}

function workOptions(w: W) {
  const env = createEnvView(w.env, 'win32');
  const root = resolveProvidersRoot({ platform: 'win32', env, homeDir: w.profile, repoRoot: REPO_ROOT });
  return { platform: 'win32' as const, profileDir: w.profile, repoRoot: REPO_ROOT, root };
}

test('R24 fixture confinement is test-only and never weakens the production scan', async (t) => {
  await t.test('1. production-default scanning finds an instruction file above a simulated fixture', async () => {
    const { outer, w } = nestedFixture('r24-prod');
    const wd = inspectWorkingDirectory(workOptions(w));
    assert.ok(wd.findings.some((f) => f.directory === outer && f.name === 'CLAUDE.md' && f.classification === 'contamination'), 'the real scan reaches the outer folder');
    assert.equal(wd.isolation, 'CONTAMINATED');
    // The same through the readiness assessment when no hook is supplied.
    const a = await assessReadiness({ ...fakeOpts(w), isolationLstat: undefined });
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED');
    for (const p of a.providers) assert.equal(p.stages[2]!.status, 'BLOCKED');
  });

  await t.test('2. test-only confinement keeps unrelated host entries out of synthetic tests', async () => {
    const { outer, w } = nestedFixture('r24-confined');
    const wd = inspectWorkingDirectory({ ...workOptions(w), lstat: fixtureOnlyLstat(w) });
    assert.ok(!wd.findings.some((f) => f.directory === outer), 'nothing above the fixture is observed');
    assert.equal(wd.isolation, 'NO_CONTAMINATION_FOUND');
    const a = await assessReadiness(fakeOpts(w));
    assert.equal(a.environment.workingDirectory.isolation, 'NO_CONTAMINATION_FOUND', 'fakeOpts confines by default');
  });

  await t.test('3. production readiness and reporting paths never supply the test-only confinement', async () => {
    // Static: the command and the report never name the hook; production modules never name the helper.
    for (const f of fs.readdirSync(path.join(REPO_ROOT, 'tools', 'readiness'))) {
      assert.doesNotMatch(fs.readFileSync(path.join(REPO_ROOT, 'tools', 'readiness', f), 'utf8'), /isolationLstat|fixtureOnlyLstat/, f);
    }
    for (const f of fs.readdirSync(path.join(REPO_ROOT, 'src', 'readiness'))) {
      const s = fs.readFileSync(path.join(REPO_ROOT, 'src', 'readiness', f), 'utf8');
      assert.doesNotMatch(s, /fixtureOnlyLstat/, f);
      // The option is only declared and passed through in assess.ts; no module assigns it.
      assert.doesNotMatch(s, /isolationLstat\s*:\s*(?!\()/, `${f} must not set isolationLstat`);
    }
    // Behavioural: the readiness command on the same nested fixture reports the outer contamination.
    const { w } = nestedFixture('r24-cli');
    installFakeClaudeNpm(w);
    const out = tempDir('r24-cli-out');
    const io = { stdout: () => undefined, stderr: () => undefined };
    assert.equal(await runReadiness(['--out', out], io, { env: w.env, platform: 'win32', homeDir: w.profile, probe: mockProbe(() => ANTHROPIC_VALID) }), 0);
    const json = JSON.parse(fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith('.json'))!), 'utf8')) as { summary: { provider: string; readiness: string; isolation: string }[] };
    for (const s of json.summary) assert.equal(s.isolation, 'CONTAMINATED', s.provider);
    assert.equal(json.summary.find((s) => /Claude/.test(s.provider))!.readiness, 'BLOCKED');
  });

  await t.test('4. contamination inside the fixture is still detected with confinement on', async () => {
    for (const [name, where] of [['CLAUDE.md', 'localAppData'], ['AGENTS.md', 'root'], ['.cursor', 'localAppData']] as const) {
      const { w } = nestedFixture('r24-inside');
      const dir = where === 'root' ? w.root : w.localAppData;
      if (name.startsWith('.')) fs.mkdirSync(path.join(dir, name));
      else writeFile(path.join(dir, name), 'planted\n');
      const wd = inspectWorkingDirectory({ ...workOptions(w), lstat: fixtureOnlyLstat(w) });
      assert.deepEqual(wd.findings.map((f) => `${f.name}:${f.classification}`), [`${name}:contamination`], name);
      assert.equal(wd.isolation, 'CONTAMINATED', name);
    }
    // Personal provider folders in the fixture profile stay UNCERTAIN, not contamination.
    const { w } = nestedFixture('r24-personal');
    fs.mkdirSync(path.join(w.profile, '.claude'));
    const wd = inspectWorkingDirectory({ ...workOptions(w), lstat: fixtureOnlyLstat(w) });
    assert.deepEqual(wd.findings.map((f) => `${f.name}:${f.classification}`), ['.claude:personal-home']);
    assert.equal(wd.isolation, 'UNCERTAIN');
  });
});

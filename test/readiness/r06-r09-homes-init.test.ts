import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { inspectHome, resolveProvidersRoot } from '../../src/readiness/homes.ts';
import { HOME_MARKER_FILE } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS } from '../../src/readiness/types.ts';
import { buildHomes, fakeWindows, makeDirLink, PERSONAL_SENTINEL, REPO_ROOT, snapshotTree, tempDir, writeFile, nodeGuard, emulatedProbe } from './helpers.ts';

function baseOpts(w: ReturnType<typeof fakeWindows>, override?: string): Parameters<typeof assessReadiness>[0] {
  return { platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe(), ...(override !== undefined ? { providersRootOverride: override } : {}) };
}

test('R06 default location, read-only discovery and inspection', async (t) => {
  const w = fakeWindows('r06');
  const root = path.join(w.localAppData, 'Boardroom', 'providers');

  await t.test('the default root is %LOCALAPPDATA%\\Boardroom\\providers, outside the repository', () => {
    const r = resolveProvidersRoot({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT }, nodeGuard());
    assert.equal(r.path, root);
    assert.equal(r.status, 'OK');
    assert.equal(r.exists, false);
    assert.deepEqual(r.missingAncestors, [path.join(w.localAppData, 'Boardroom')]);
  });

  await t.test('discovery creates nothing', async () => {
    const before = snapshotTree(w.root);
    const a = await assessReadiness(baseOpts(w));
    assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom')), false);
    assert.deepEqual(snapshotTree(w.root), before);
    for (const p of a.providers) assert.equal(p.home.status, 'ABSENT');
  });

  await t.test('complete homes are INITIALIZED, and inspecting them changes nothing', async () => {
    buildHomes(root);
    const before = snapshotTree(w.root);
    for (const p of (await assessReadiness(baseOpts(w))).providers) assert.equal(p.home.status, 'INITIALIZED', p.provider);
    assert.deepEqual(snapshotTree(w.root), before);
  });

  await t.test('entries added later (for example a sign-in store) are counted, never read', async () => {
    writeFile(path.join(root, 'claude', '.credentials.json'), `{"x":"${PERSONAL_SENTINEL}"}`);
    const h = inspectHome(resolveProvidersRoot({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT }, nodeGuard()), 'claude', nodeGuard());
    assert.equal(h.status, 'INITIALIZED');
    assert.equal(h.otherEntryCount, 1);
    assert.doesNotMatch(JSON.stringify(h), /SENTINEL|credentials/);
  });
});

test('R07 existing configuration and existing Boardroom directories are reported, never changed by the assessment', async (t) => {
  await t.test('a pre-existing home with foreign content is left untouched', async () => {
    const w = fakeWindows('r07a');
    const root = path.join(w.localAppData, 'Boardroom', 'providers');
    writeFile(path.join(root, 'grok', 'config.toml'), `# personal ${PERSONAL_SENTINEL}\n`);
    const before = snapshotTree(root);
    const a = await assessReadiness(baseOpts(w));
    const g = a.providers.find((p) => p.provider === 'grok')!;
    assert.equal(g.home.status, 'FOREIGN');
    assert.equal(g.readiness === 'BLOCKED' || g.readiness === 'UNAVAILABLE', true);
    assert.deepEqual(snapshotTree(root), before);
  });

  await t.test('a Boardroom home whose template was edited is MODIFIED', async () => {
    const w = fakeWindows('r07b');
    const opts = baseOpts(w);
    buildHomes(path.join(w.localAppData, 'Boardroom', 'providers'));
    const settings = path.join(w.localAppData, 'Boardroom', 'providers', 'claude', 'settings.json');
    fs.writeFileSync(settings, '{"edited": true}\n');
    const a = await assessReadiness(opts);
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.home.status, 'MODIFIED');
  });

  await t.test('a missing template file makes a Boardroom home MODIFIED', async () => {
    const w = fakeWindows('r07c');
    const opts = baseOpts(w);
    buildHomes(path.join(w.localAppData, 'Boardroom', 'providers'));
    const cfg = path.join(w.localAppData, 'Boardroom', 'providers', 'codex', 'config.toml');
    fs.rmSync(cfg);
    const a = await assessReadiness(opts);
    assert.equal(a.providers.find((p) => p.provider === 'codex')!.home.status, 'MODIFIED');
  });

  await t.test('an empty pre-existing home is EMPTY', async () => {
    const w = fakeWindows('r07e');
    fs.mkdirSync(path.join(w.localAppData, 'Boardroom', 'providers', 'codex'), { recursive: true });
    const a = await assessReadiness(baseOpts(w));
    assert.equal(a.providers.find((p) => p.provider === 'codex')!.home.status, 'EMPTY');
  });
});

test('R08 personal provider configuration is noticed by presence only (that initialization never imports it: R38)', async () => {
  const w = fakeWindows('r08');
  const personal = [
    path.join(w.profile, '.claude', 'settings.json'),
    path.join(w.profile, '.claude', 'CLAUDE.md'),
    path.join(w.profile, '.claude.json'),
    path.join(w.profile, '.codex', 'auth.json'),
    path.join(w.profile, '.codex', 'config.toml'),
    path.join(w.profile, '.grok', 'auth.json'),
    path.join(w.profile, '.grok', 'config.toml'),
    path.join(w.appData, 'Anthropic', 'profiles.json'),
  ];
  for (const p of personal) writeFile(p, `{"secret":"${PERSONAL_SENTINEL}"}\n`);
  const before = snapshotTree(w.profile);
  const opts = baseOpts(w);
  const a = await assessReadiness(opts);
  assert.ok(a.environment.personalConfigurations.every((x) => x.present));
  assert.equal(a.environment.anthropicProfilesDirectory.value, 'present');
  assert.deepEqual(snapshotTree(w.profile), before);
  assert.ok(!JSON.stringify(a).includes(PERSONAL_SENTINEL), 'no personal content in the assessment');
});

test('R09 the providers root must be outside the repository, Git work trees, personal homes and links', async (t) => {
  const w = fakeWindows('r09');
  const view = createEnvView(w.env, 'win32');
  const resolve = (override?: string) => resolveProvidersRoot({ platform: 'win32', env: view, homeDir: w.profile, repoRoot: REPO_ROOT, ...(override !== undefined ? { override } : {}) }, nodeGuard());

  await t.test('inside the repository', () => assert.equal(resolve(path.join(REPO_ROOT, 'provider-homes')).status, 'INVALID'));
  await t.test('inside another Git work tree', () => {
    const repo = tempDir('r09-git');
    fs.mkdirSync(path.join(repo, '.git'));
    assert.equal(resolve(path.join(repo, 'providers')).status, 'INVALID');
  });
  await t.test('inside a personal provider home', () => assert.equal(resolve(path.join(w.profile, '.claude', 'boardroom')).status, 'INVALID'));
  await t.test('relative path', () => assert.equal(resolve('relative/providers').status, 'INVALID'));
  await t.test('a symbolic link (a junction on Windows, 004B.2)', () => {
    const target = tempDir('r09-target');
    const link = path.join(tempDir('r09-link'), 'providers');
    makeDirLink(target, link);
    assert.equal(resolve(link).status, 'INVALID');
  });
  await t.test('LOCALAPPDATA missing', () => {
    const env = { ...w.env };
    delete env.LOCALAPPDATA;
    assert.equal(resolveProvidersRoot({ platform: 'win32', env: createEnvView(env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT }, nodeGuard()).status, 'UNAVAILABLE');
  });
  await t.test('an invalid root is never ready and nothing is written', async () => {
    const bad = path.join(REPO_ROOT, 'provider-homes');
    const a = await assessReadiness(baseOpts(w, bad));
    assert.equal(fs.existsSync(bad), false);
    for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
  });
});

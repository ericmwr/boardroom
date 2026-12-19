import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness, refreshHomes } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyInitialization, inspectHome, planInitialization, resolveProvidersRoot } from '../../src/readiness/homes.ts';
import { HOME_MARKER_FILE, markerContent, TEMPLATES } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS } from '../../src/readiness/types.ts';
import { fakeWindows, makeDirLink, PERSONAL_SENTINEL, REPO_ROOT, snapshotTree, tempDir, writeFile, nodeGuard, emulatedProbe } from './helpers.ts';

function baseOpts(w: ReturnType<typeof fakeWindows>, override?: string): Parameters<typeof assessReadiness>[0] {
  return { platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe(), ...(override !== undefined ? { providersRootOverride: override } : {}) };
}

test('R06 default location, read-only discovery and the initialization preview', async (t) => {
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

  await t.test('the preview lists every proposed change exactly (005B.2B: no working-directory step; RW-L28 count falls by one)', async () => {
    const a = await assessReadiness(baseOpts(w));
    const steps = a.initPlan.steps.map((s) => `${s.action} ${path.relative(w.localAppData, s.path)}`);
    const expected = [
      `create-directory Boardroom`,
      `create-directory ${path.join('Boardroom', 'providers')}`,
    ];
    for (const p of READINESS_PROVIDERS) {
      expected.push(`create-directory ${path.join('Boardroom', 'providers', p)}`);
      expected.push(`create-file ${path.join('Boardroom', 'providers', p, HOME_MARKER_FILE)}`);
      for (const tf of TEMPLATES[p]) expected.push(`create-file ${path.join('Boardroom', 'providers', p, tf.fileName)}`);
    }
    assert.deepEqual(steps, expected);
    assert.equal(steps.filter((x) => x.startsWith('create-')).length, 2 + READINESS_PROVIDERS.reduce((n, p) => n + 2 + TEMPLATES[p].length, 0));
    assert.ok(!a.initPlan.steps.some((x) => /[\\/]work$/.test(x.path)), 'the legacy Boardroom\\work directory is never planned');
    assert.equal(a.initPlan.blocked.length, 0);
    assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom')), false, 'planning wrote nothing');
  });

  await t.test('explicit initialization creates exactly the plan, then reports INITIALIZED; a second run changes nothing', async () => {
    const opts = baseOpts(w);
    const a = await assessReadiness(opts);
    const r = applyInitialization(a.initPlan);
    assert.equal(r.failed, 0);
    assert.equal(r.created, a.initPlan.steps.length);
    for (const p of READINESS_PROVIDERS) {
      const home = path.join(root, p);
      assert.equal(fs.readFileSync(path.join(home, HOME_MARKER_FILE), 'utf8'), markerContent(p));
      for (const tf of TEMPLATES[p]) assert.equal(fs.readFileSync(path.join(home, tf.fileName), 'utf8'), tf.content);
      assert.deepEqual(fs.readdirSync(home).sort(), [HOME_MARKER_FILE, ...TEMPLATES[p].map((x) => x.fileName)].sort());
    }
    const after = (await refreshHomes(a, opts));
    for (const p of after.providers) assert.equal(p.home.status, 'INITIALIZED', p.provider);
    const before2 = snapshotTree(w.root);
    const a2 = await assessReadiness(opts);
    assert.ok(a2.initPlan.steps.every((s) => s.action === 'keep'), 'nothing left to create');
    const r2 = applyInitialization(a2.initPlan);
    assert.equal(r2.created, 0);
    assert.deepEqual(snapshotTree(w.root), before2, 'second initialization changed nothing');
  });

  await t.test('entries added later (for example a sign-in store) are counted, never read', async () => {
    writeFile(path.join(root, 'claude', '.credentials.json'), `{"x":"${PERSONAL_SENTINEL}"}`);
    const h = inspectHome(resolveProvidersRoot({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT }, nodeGuard()), 'claude', nodeGuard());
    assert.equal(h.status, 'INITIALIZED');
    assert.equal(h.otherEntryCount, 1);
    assert.doesNotMatch(JSON.stringify(h), /SENTINEL|credentials/);
  });
});

test('R07 existing configuration and existing Boardroom directories are never overwritten', async (t) => {
  await t.test('a pre-existing home with foreign content is left untouched', async () => {
    const w = fakeWindows('r07a');
    const root = path.join(w.localAppData, 'Boardroom', 'providers');
    writeFile(path.join(root, 'grok', 'config.toml'), `# personal ${PERSONAL_SENTINEL}\n`);
    const before = snapshotTree(root);
    const a = await assessReadiness(baseOpts(w));
    const g = a.providers.find((p) => p.provider === 'grok')!;
    assert.equal(g.home.status, 'FOREIGN');
    assert.equal(g.readiness === 'BLOCKED' || g.readiness === 'UNAVAILABLE', true);
    assert.ok(a.initPlan.blocked.some((b) => b.provider === 'grok'));
    const r = applyInitialization(a.initPlan);
    assert.equal(r.failed, 0);
    const after = snapshotTree(root);
    for (const [p, e] of before) assert.deepEqual(after.get(p), e, `unchanged: ${p}`);
    assert.equal(fs.existsSync(path.join(root, 'grok', HOME_MARKER_FILE)), false, 'no marker added to a foreign directory');
    assert.equal(fs.existsSync(path.join(root, 'claude', HOME_MARKER_FILE)), true, 'other providers still initialized');
  });

  await t.test('a Boardroom home whose template was edited is MODIFIED and the edit is kept', async () => {
    const w = fakeWindows('r07b');
    const opts = baseOpts(w);
    applyInitialization((await assessReadiness(opts)).initPlan);
    const settings = path.join(w.localAppData, 'Boardroom', 'providers', 'claude', 'settings.json');
    fs.writeFileSync(settings, '{"edited": true}\n');
    const st = fs.statSync(settings);
    const a = await assessReadiness(opts);
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.home.status, 'MODIFIED');
    assert.ok(a.initPlan.steps.some((s) => s.action === 'skip' && s.path === settings));
    applyInitialization(a.initPlan);
    assert.equal(fs.readFileSync(settings, 'utf8'), '{"edited": true}\n');
    assert.equal(fs.statSync(settings).mtimeMs, st.mtimeMs);
  });

  await t.test('a missing template file in a Boardroom home is recreated; nothing else changes', async () => {
    const w = fakeWindows('r07c');
    const opts = baseOpts(w);
    applyInitialization((await assessReadiness(opts)).initPlan);
    const cfg = path.join(w.localAppData, 'Boardroom', 'providers', 'codex', 'config.toml');
    fs.rmSync(cfg);
    const a = await assessReadiness(opts);
    assert.equal(a.providers.find((p) => p.provider === 'codex')!.home.status, 'MODIFIED');
    const creates = a.initPlan.steps.filter((s) => s.action === 'create-file' || s.action === 'create-directory');
    assert.deepEqual(creates.map((s) => s.path), [cfg]);
    applyInitialization(a.initPlan);
    assert.equal(fs.readFileSync(cfg, 'utf8'), TEMPLATES.codex[0]!.content);
  });

  await t.test('a file that appears between preview and initialization is not overwritten (004B.2: revalidation stops everything)', async () => {
    const w = fakeWindows('r07d');
    const a = await assessReadiness(baseOpts(w));
    const target = a.initPlan.steps.find((s) => s.action === 'create-file' && s.provider === 'grok' && s.template === 'grok-config-v1')!.path;
    writeFile(target, 'appeared later\n');
    const r = applyInitialization(a.initPlan);
    const step = r.steps.find((s) => s.path === target)!;
    assert.equal(r.preflight.ok, false);
    assert.equal(step.outcome, 'not-attempted');
    assert.equal(r.created, 0, 'fail closed: nothing written once conditions changed');
    assert.equal(fs.readFileSync(target, 'utf8'), 'appeared later\n');
  });

  await t.test('an empty pre-existing home is filled, not replaced', async () => {
    const w = fakeWindows('r07e');
    fs.mkdirSync(path.join(w.localAppData, 'Boardroom', 'providers', 'codex'), { recursive: true });
    const a = await assessReadiness(baseOpts(w));
    assert.equal(a.providers.find((p) => p.provider === 'codex')!.home.status, 'EMPTY');
    assert.ok(!a.initPlan.steps.some((s) => s.action === 'create-directory' && s.provider === 'codex'));
    const r = applyInitialization(a.initPlan);
    assert.equal(r.failed, 0);
  });
});

test('R08 personal provider configuration is preserved and never imported', async () => {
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
  applyInitialization(a.initPlan);
  const after = snapshotTree(w.profile);
  for (const p of personal) assert.deepEqual(after.get(p), before.get(p), `personal file unchanged: ${p}`);
  const root = path.join(w.localAppData, 'Boardroom', 'providers');
  for (const [p, e] of snapshotTree(root)) assert.ok(!e.content.includes(PERSONAL_SENTINEL), `no personal content copied into ${p}`);
  assert.ok(!JSON.stringify((await refreshHomes(a, opts))).includes(PERSONAL_SENTINEL), 'no personal content in the assessment');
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
  await t.test('an invalid root blocks every write', async () => {
    const bad = path.join(REPO_ROOT, 'provider-homes');
    const a = await assessReadiness(baseOpts(w, bad));
    assert.equal(a.initPlan.steps.length, 0);
    assert.ok(a.initPlan.blocked.length > 0);
    applyInitialization(a.initPlan);
    assert.equal(fs.existsSync(bad), false);
    for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
  });
  await t.test('planning on an invalid root yields no steps', () => {
    const r = resolve(path.join(REPO_ROOT, 'x'));
    assert.equal(planInitialization(r, READINESS_PROVIDERS.map((p) => inspectHome(r, p, nodeGuard())), nodeGuard()).steps.length, 0);
  });
});

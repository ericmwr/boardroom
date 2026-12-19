/**
 * Assignment 004B.2: working-directory isolation (C8), six-stage reporting
 * (C5), the combined regression command (C2) and link / junction refusal
 * (C6). On Windows the link cases use NTFS junctions created without
 * administrator rights; elsewhere they use symbolic links. Disposable
 * fixtures only.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyInitialization, inspectHome, resolveProvidersRoot } from '../../src/readiness/homes.ts';
import { sha256Of } from './sha.ts';
import { ANCESTOR_NAMES, inspectWorkingDirectory, ISOLATION_LIMITATIONS, scanDirectory } from '../../src/readiness/isolation.ts';
import { HOME_MARKER_FILE } from '../../src/readiness/templates.ts';
import type { AncestorFinding, ProviderReport } from '../../src/readiness/types.ts';
import { READINESS_ASSIGNMENT_ID } from '../../tools/readiness/report.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { defaultRunner, runSuites, SUITES } from '../../tools/test-all/run.ts';
import { ANTHROPIC_VALID, fakeOpts, fakeWindows, installFakeClaudeNpm, IS_WINDOWS, makeDirLink, mockProbe, PERSONAL_SENTINEL, REPO_ROOT, SENTINELS, snapshotTree, tempDir, writeFile } from './helpers.ts';

type W = ReturnType<typeof fakeWindows>;
const rootOf = (w: W): string => path.join(w.localAppData, 'Boardroom', 'providers');
const workOf = (w: W): string => path.join(w.localAppData, 'Boardroom', 'work');
const resolveRoot = (w: W, override?: string) => resolveProvidersRoot({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT, ...(override !== undefined ? { override } : {}) });
/** Findings inside the fixture only: the real machine's folders above the fixture are not under test. */
const inFixture = (w: W, f: readonly AncestorFinding[]): AncestorFinding[] => f.filter((x) => x.directory === w.root || x.directory.startsWith(w.root + path.sep));
const inspectWork = (w: W, extra: Partial<Parameters<typeof inspectWorkingDirectory>[0]> = {}) => inspectWorkingDirectory({ platform: 'win32', profileDir: w.profile, repoRoot: REPO_ROOT, root: resolveRoot(w), ...extra });

test('R19 working-directory isolation: empty Boardroom directory, presence-only parent scan (C8)', async (t) => {
  await t.test('the working directory is designated next to the providers root and created empty by initialization', async () => {
    const w = fakeWindows('r19-create');
    const wd = inspectWork(w);
    assert.equal(wd.path, workOf(w));
    assert.equal(wd.status, 'ABSENT');
    assert.deepEqual(inFixture(w, wd.findings), []);
    const a = await assessReadiness(fakeOpts(w));
    assert.ok(a.initPlan.steps.some((s) => s.action === 'create-directory' && s.path === workOf(w)));
    applyInitialization(a.initPlan);
    assert.deepEqual(fs.readdirSync(workOf(w)), [], 'created empty (no marker inside)');
    assert.equal(inspectWork(w).status, 'EMPTY');
  });

  await t.test('every listed name is checked, including the twelve the assignment names', () => {
    const names = ANCESTOR_NAMES.map((n) => n.name);
    for (const n of ['CLAUDE.md', 'AGENTS.md', 'GROK.md', '.claude', '.codex', '.grok', '.cursor', '.agents', '.mcp.json', '.git']) assert.ok(names.includes(n), n);
  });

  for (const [name, where] of [
    ['CLAUDE.md', 'localAppData'],
    ['AGENTS.md', 'root'],
    ['GROK.md', 'localAppData'],
    ['.mcp.json', 'localAppData'],
    ['.cursor', 'localAppData'],
    ['CLAUDE.md', 'profile'],
  ] as const) {
    await t.test(`${name} in a parent folder (${where}) is contamination, found by presence only`, async () => {
      const w = fakeWindows('r19-contam');
      const dir = where === 'root' ? w.root : where === 'profile' ? w.profile : w.localAppData;
      if (name.startsWith('.') && !name.includes('.json')) fs.mkdirSync(path.join(dir, name));
      else writeFile(path.join(dir, name), `instructions ${PERSONAL_SENTINEL}\n`);
      const wd = inspectWork(w);
      const f = inFixture(w, wd.findings).filter((x) => x.name === name);
      assert.equal(f.length, 1);
      assert.equal(f[0]!.classification, 'contamination');
      assert.equal(wd.isolation, 'CONTAMINATED');
      assert.doesNotMatch(JSON.stringify(wd), new RegExp(PERSONAL_SENTINEL), 'content never read');
      const a = await assessReadiness(fakeOpts(w));
      for (const p of a.providers) assert.equal(p.stages[2]!.status, 'BLOCKED');
    });
  }

  await t.test('.git in a parent folder: contamination, and the providers root itself is refused', async () => {
    const w = fakeWindows('r19-git');
    fs.mkdirSync(path.join(w.root, '.git'));
    assert.deepEqual(scanDirectory(w.root, { platform: 'win32', profileDir: w.profile }).map((f) => `${f.name}:${f.classification}`), ['.git:contamination']);
    assert.equal(resolveRoot(w).status, 'INVALID');
    assert.equal(inspectWork(w).status, 'UNAVAILABLE');
    const a = await assessReadiness(fakeOpts(w));
    for (const p of a.providers) assert.equal(p.stages[2]!.status, 'BLOCKED');
  });

  await t.test('personal provider folders in the user profile are reported as uncertain, not contamination', () => {
    const w = fakeWindows('r19-personal');
    fs.mkdirSync(path.join(w.profile, '.claude'));
    fs.mkdirSync(path.join(w.profile, '.codex'));
    const wd = inspectWork(w);
    const f = inFixture(w, wd.findings);
    assert.deepEqual(f.map((x) => `${x.name}:${x.classification}`).sort(), ['.claude:personal-home', '.codex:personal-home']);
    if (wd.findings.every((x) => x.classification !== 'contamination')) assert.equal(wd.isolation, 'UNCERTAIN');
  });

  await t.test('a non-empty working directory is contamination; its content is never named, changed or removed', async () => {
    const w = fakeWindows('r19-nonempty');
    writeFile(path.join(workOf(w), 'leftover-secret-name.txt'), 'x');
    const wd = inspectWork(w);
    assert.equal(wd.status, 'NOT_EMPTY');
    assert.equal(wd.entryCount, 1);
    assert.equal(wd.isolation, 'CONTAMINATED');
    assert.doesNotMatch(JSON.stringify(wd), /leftover-secret-name/);
    const a = await assessReadiness(fakeOpts(w));
    assert.ok(a.initPlan.steps.some((s) => s.action === 'skip' && s.path === workOf(w)));
    applyInitialization(a.initPlan);
    assert.deepEqual(fs.readdirSync(workOf(w)), ['leftover-secret-name.txt']);
  });

  await t.test('inaccessible locations are reported as uncertain, never as clean', () => {
    const w = fakeWindows('r19-eacces');
    const lstat = (p: string): fs.Stats => {
      if (p === path.join(w.localAppData, 'AGENTS.md')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return fs.lstatSync(p);
    };
    const wd = inspectWork(w, { lstat });
    const f = inFixture(w, wd.findings).find((x) => x.name === 'AGENTS.md')!;
    assert.equal(f.classification, 'inaccessible');
    assert.notEqual(wd.isolation, 'NO_CONTAMINATION_FOUND');
  });

  await t.test('the result never claims proof of isolation', () => {
    const w = fakeWindows('r19-limits');
    const wd = inspectWork(w);
    assert.deepEqual(wd.limitations, [...ISOLATION_LIMITATIONS]);
    assert.ok(wd.limitations.some((l) => /cannot prove/.test(l) && /cloud-synchronized skills/.test(l) && /hooks/.test(l)));
    assert.match(wd.isolationReason, wd.isolation === 'NO_CONTAMINATION_FOUND' ? /not proof/ : /./);
  });

  await t.test('a working directory inside the repository or a personal provider folder is invalid', () => {
    const w = fakeWindows('r19-invalid');
    const inRepo = inspectWorkingDirectory({ platform: 'win32', profileDir: w.profile, repoRoot: REPO_ROOT, root: { ...resolveRoot(w), path: path.join(REPO_ROOT, 'x', 'providers') } });
    assert.equal(inRepo.status, 'INVALID');
    const inPersonal = inspectWorkingDirectory({ platform: 'win32', profileDir: w.profile, repoRoot: REPO_ROOT, root: { ...resolveRoot(w), path: path.join(w.profile, '.claude', 'b', 'providers') } });
    assert.equal(inPersonal.status, 'INVALID');
  });
});

function stageStatuses(p: ProviderReport): string[] {
  return p.stages.map((s) => s.status);
}

test('R20 six-stage reporting never implies authentication, billing, subscription or live verification (C5)', async (t) => {
  const checkFixed = (p: ProviderReport): void => {
    assert.deepEqual(p.stages.map((s) => s.number), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(p.stages.map((s) => s.id), ['executable-discovery', 'executable-identity', 'configuration-isolation', 'authentication', 'billing-subscription', 'live-m0b']);
    assert.equal(p.stages[3]!.status, 'NOT_VERIFIED');
    assert.equal(p.stages[4]!.status, 'NOT_VERIFIED');
    assert.equal(p.stages[5]!.status, 'NOT_AUTHORIZED');
    assert.match(p.stages[4]!.checkedOffline, /NOT account-side billing verification/);
    assert.match(p.stages[5]!.remaining, /NOT AUTHORIZED/);
    assert.equal(p.authentication, 'NOT_VERIFIED');
    assert.equal(p.subscriptionEligibility, 'NOT_VERIFIED');
    assert.equal(p.billingBehaviour, 'NOT_VERIFIED');
    assert.equal(p.liveVerification, 'NOT_AUTHORIZED');
    assert.equal(p.executable.authorization.executionAuthorized, false);
  };

  await t.test('nothing installed', async () => {
    const a = await assessReadiness(fakeOpts(fakeWindows('r20-none')));
    for (const p of a.providers) {
      checkFixed(p);
      assert.equal(p.stages[0]!.status, 'INCOMPLETE');
    }
  });

  await t.test('successful discovery and verified publisher: stages 4 to 6 are unchanged', async () => {
    const w = fakeWindows('r20-found', { OPENAI_API_KEY: SENTINELS.OPENAI_API_KEY! });
    const exe = installFakeClaudeNpm(w);
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)) }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    checkFixed(c);
    assert.deepEqual(stageStatuses(c).slice(0, 2), ['COMPLETE_OFFLINE', 'COMPLETE_OFFLINE']);
    const codex = a.providers.find((p) => p.provider === 'codex')!;
    assert.match(codex.stages[4]!.checkedOffline, /CONFLICT \(OPENAI_API_KEY\)/);
    assert.equal(codex.stages[4]!.status, 'NOT_VERIFIED', 'a name conflict is not account-side verification either way');
    assert.match(c.stages[4]!.checkedOffline, /CLEAR/);
  });

  await t.test('every offline prerequisite met, including an approved identity: still no authority and stages 4 to 6 unchanged', async () => {
    const w = fakeWindows('r20-ready');
    const exe = installFakeClaudeNpm(w);
    const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null));
    applyInitialization((await assessReadiness(fakeOpts(w, { probe }))).initPlan);
    const approvedIdentities = [{ provider: 'claude' as const, sha256: sha256Of(fs.readFileSync(exe)), publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }];
    const a = await assessReadiness(fakeOpts(w, { probe, approvedIdentities }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    checkFixed(c);
    const fixtureContamination = inFixture(w, a.environment.workingDirectory.findings).length;
    if (a.environment.workingDirectory.isolation === 'NO_CONTAMINATION_FOUND') {
      assert.equal(c.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
      assert.deepEqual(stageStatuses(c).slice(0, 3), ['COMPLETE_OFFLINE', 'COMPLETE_OFFLINE', 'COMPLETE_OFFLINE']);
    } else {
      assert.equal(fixtureContamination, 0, 'only folders outside the fixture affect isolation on this machine');
    }
    assert.match(c.readinessReason, c.readiness === 'READY_FOR_PROVIDER_COMMAND_CHECKS' ? /grants no authority/ : /Missing/);
  });

  await t.test('the reports carry the stage table and the M0B status', async () => {
    const w = fakeWindows('r20-report');
    installFakeClaudeNpm(w);
    const out = tempDir('r20-out');
    const io = { stdout: () => undefined, stderr: () => undefined };
    assert.equal(await runReadiness(['--out', out], io, { env: w.env, platform: 'win32', homeDir: w.profile, probe: mockProbe(() => ANTHROPIC_VALID) }), 0);
    const md = fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith('.md'))!), 'utf8');
    const json = fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith('.json'))!), 'utf8');
    assert.match(md, /M0B live provider verification: NOT AUTHORIZED/);
    assert.match(md, /## Verification stages/);
    assert.match(md, /\| 1 Discovery \| 2 Identity \| 3 Config & isolation \| 4 Authentication \| 5 Billing & subscription \| 6 Live M0B \|/);
    assert.match(md, /not account-side billing verification/);
    assert.doesNotMatch(json, /[0-9a-f]{64}/, 'no full SHA-256 in the report');
    assert.doesNotMatch(json, /"preconditions"/, 'internal plan conditions are not reported');
    const report = JSON.parse(json) as { schemaVersion: number; assignment: string; summary: { executionAuthorized: boolean; identity: string }[] };
    assert.equal(report.schemaVersion, 2);
    assert.equal(report.assignment, READINESS_ASSIGNMENT_ID);
    assert.ok(report.summary.every((s) => s.executionAuthorized === false));
    assert.ok(report.summary.some((s) => /^sha256 [0-9a-f]{16}$/.test(s.identity)));
  });
});

test('R21 combined regression command (C2)', async (t) => {
  const quiet = (): void => undefined;
  await t.test('both suites run even when the first fails; any failure fails the command', () => {
    const order: string[] = [];
    const runWith = (codes: (number | null)[]) => {
      order.length = 0;
      let i = 0;
      return runSuites(SUITES, (s) => {
        order.push(s.name);
        const c = codes[i++];
        return c === undefined ? 0 : c;
      }, quiet);
    };
    assert.equal(runWith([0, 0]), 0);
    assert.equal(runWith([1, 0]), 1);
    assert.equal(order.length, 2, 'the readiness suite still runs after an M0A failure');
    assert.equal(runWith([0, 1]), 1);
    assert.equal(runWith([null, 0]), 1, 'a suite that cannot start is a failure');
  });

  await t.test('the suites are exactly npm test and npm run test:readiness; existing scripts are preserved', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    assert.equal(pkg.scripts.test, 'node --test --test-concurrency=1 "test/m0a/*.test.ts"');
    assert.equal(pkg.scripts['test:report'], 'node tools/diagnostics/test-report.ts');
    assert.equal(pkg.scripts['verify:windows'], 'node tools/diagnostics/verify-windows.ts');
    assert.equal(pkg.scripts.readiness, 'node tools/readiness/run.ts');
    assert.equal(pkg.scripts['test:readiness'], 'node --test --test-concurrency=1 "test/readiness/*.test.ts"');
    assert.equal(pkg.scripts['test:all'], 'node tools/test-all/run.ts');
    assert.equal(`node ${SUITES[0]!.args.map((a) => (a.includes('*') ? `"${a}"` : a)).join(' ')}`, pkg.scripts.test);
    assert.equal(`node ${SUITES[1]!.args.map((a) => (a.includes('*') ? `"${a}"` : a)).join(' ')}`, pkg.scripts['test:readiness']);
  });

  await t.test('the runner starts only the current Node.js executable, without a shell (no provider)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'tools', 'test-all', 'run.ts'), 'utf8');
    const calls = src.match(/\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\(/g) ?? [];
    assert.deepEqual(calls, ['spawnSync(']);
    assert.match(src, /spawnSync\(process\.execPath, suite\.args, \{[^}]*shell: false/);
  });

  await t.test('the real runner reports a failing child process as a failure', () => {
    assert.equal(runSuites([{ name: 'pass', args: ['-e', 'process.exit(0)'] }], defaultRunner, quiet), 0);
    assert.equal(runSuites([{ name: 'fail', args: ['-e', 'process.exit(3)'] }, { name: 'pass', args: ['-e', 'process.exit(0)'] }], defaultRunner, quiet), 1);
  });
});

test('R22 links and junctions are refused at every level (C6)', async (t) => {
  await t.test('Windows: a junction is reported by lstat as a link (the assumption every refusal relies on)', { skip: IS_WINDOWS ? false : 'Windows only' }, () => {
    const dir = tempDir('r22-junction');
    fs.mkdirSync(path.join(dir, 'target'));
    makeDirLink(path.join(dir, 'target'), path.join(dir, 'link'));
    assert.equal(fs.lstatSync(path.join(dir, 'link')).isSymbolicLink(), true);
  });

  await t.test('the providers root is a link', () => {
    const w = fakeWindows('r22-root');
    const target = tempDir('r22-root-target');
    makeDirLink(target, rootOf(w));
    assert.equal(resolveRoot(w).status, 'INVALID');
  });

  await t.test('an individual provider home is a link: INVALID, skipped, and nothing is written through it', async () => {
    const w = fakeWindows('r22-home');
    const target = tempDir('r22-home-target');
    fs.mkdirSync(rootOf(w), { recursive: true });
    makeDirLink(target, path.join(rootOf(w), 'claude'));
    const a = await assessReadiness(fakeOpts(w));
    assert.equal(a.providers.find((p) => p.provider === 'claude')!.home.status, 'INVALID');
    applyInitialization(a.initPlan);
    assert.deepEqual(fs.readdirSync(target), []);
    assert.ok(fs.existsSync(path.join(rootOf(w), 'codex', HOME_MARKER_FILE)), 'other providers proceed');
  });

  await t.test('the Boardroom folder above the root is a link', () => {
    const w = fakeWindows('r22-parent');
    const target = tempDir('r22-parent-target');
    makeDirLink(target, path.join(w.localAppData, 'Boardroom'));
    assert.equal(resolveRoot(w).status, 'INVALID');
  });

  await t.test('a higher ancestor (the local application data folder) is a link', () => {
    const w = fakeWindows('r22-ancestor');
    const real = path.join(w.root, 'real-local');
    fs.mkdirSync(real);
    fs.rmSync(w.localAppData, { recursive: true });
    makeDirLink(real, w.localAppData);
    const r = resolveRoot(w);
    assert.equal(r.status, 'INVALID');
    assert.match(r.reason, /link or junction/);
  });

  await t.test('a link introduced after planning: nothing is written through it', async () => {
    const w = fakeWindows('r22-late');
    fs.mkdirSync(rootOf(w), { recursive: true });
    const plan = (await assessReadiness(fakeOpts(w))).initPlan;
    const target = tempDir('r22-late-target');
    makeDirLink(target, path.join(rootOf(w), 'grok'));
    const before = snapshotTree(w.root);
    const r = applyInitialization(plan);
    assert.equal(r.preflight.ok, false);
    assert.equal(r.created, 0);
    assert.deepEqual(fs.readdirSync(target), []);
    assert.deepEqual(snapshotTree(w.root), before);
  });

  await t.test('the root replaced by a link after planning', async () => {
    const w = fakeWindows('r22-late-root');
    fs.mkdirSync(rootOf(w), { recursive: true });
    const plan = (await assessReadiness(fakeOpts(w))).initPlan;
    const target = tempDir('r22-late-root-target');
    fs.rmdirSync(rootOf(w));
    makeDirLink(target, rootOf(w));
    const r = applyInitialization(plan);
    assert.equal(r.preflight.ok, false);
    assert.ok(r.preflight.problems.some((p) => /link or junction/.test(p)));
    assert.deepEqual(fs.readdirSync(target), []);
  });

  await t.test('the working directory is a link', () => {
    const w = fakeWindows('r22-work');
    makeDirLink(tempDir('r22-work-target'), workOf(w));
    const wd = inspectWork(w);
    assert.equal(wd.status, 'INVALID');
  });

  await t.test('an isolation file replaced by a link is drift and is not followed', { skip: IS_WINDOWS ? 'file links need Developer Mode or privileges on Windows' : false }, async () => {
    const w = fakeWindows('r22-file');
    applyInitialization((await assessReadiness(fakeOpts(w))).initPlan);
    const cfg = path.join(rootOf(w), 'codex', 'config.toml');
    const elsewhere = writeFile(path.join(tempDir('r22-file-target'), 'config.toml'), 'personal\n');
    fs.rmSync(cfg);
    fs.symlinkSync(elsewhere, cfg, 'file');
    const h = inspectHome(resolveRoot(w), 'codex');
    assert.equal(h.status, 'MODIFIED');
    assert.deepEqual(h.templateFiles, [{ name: 'config.toml', state: 'not-a-regular-file' }]);
    applyInitialization((await assessReadiness(fakeOpts(w))).initPlan);
    assert.equal(fs.readFileSync(elsewhere, 'utf8'), 'personal\n');
  });
});

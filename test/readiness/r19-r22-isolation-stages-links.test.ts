/**
 * Assignment 004B.2: working-directory isolation (C8), six-stage reporting
 * (C5), the combined regression command (C2) and link / junction refusal
 * (C6). On Windows the link cases use NTFS junctions created without
 * administrator rights; elsewhere they use symbolic links. Disposable
 * fixtures only.
 *
 * 005B.2B: the working directory is the runtime work root (--work-root),
 * validated on a simulated drive inside the fixture; nothing is derived from
 * the providers root and initialization never creates a working directory.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyInitialization, inspectHome, resolveProvidersRoot } from '../../src/readiness/homes.ts';
import { sha256Of } from './sha.ts';
import { ANCESTOR_NAMES, ISOLATION_LIMITATIONS, scanDirectory } from '../../src/readiness/isolation.ts';
import { HOME_MARKER_FILE } from '../../src/readiness/templates.ts';
import type { ProviderReport } from '../../src/readiness/types.ts';
import { READINESS_ASSIGNMENT_ID } from '../../tools/readiness/report.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { defaultRunner, runSuites, SUITES } from '../../tools/test-all/run.ts';
import { ANTHROPIC_VALID, buildWorkRoot, driveOf, fakeOpts, fakeWindows, installFakeClaudeNpm, IS_WINDOWS, makeDirLink, mockProbe, PERSONAL_SENTINEL, readyOptions, REPO_ROOT, securityFixture, SENTINELS, snapshotTree, tempDir, WORK_ROOT, writeFile, nodeGuard } from './helpers.ts';

type W = ReturnType<typeof fakeWindows>;
const rootOf = (w: W): string => path.join(w.localAppData, 'Boardroom', 'providers');
const resolveRoot = (w: W, override?: string) => resolveProvidersRoot({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT, ...(override !== undefined ? { override } : {}) }, nodeGuard());
/** Assessment with a configured work root on the simulated drive and synthetic security data. */
const withWorkRoot = (w: W, extra: Parameters<typeof fakeOpts>[1] = {}) => assessReadiness(fakeOpts(w, { workRootIo: driveOf(w), workRootOverride: WORK_ROOT, probe: mockProbe(() => null, null, securityFixture()), ...extra }));
const PARENT_WORK_ROOT = 'C:\\Parent\\BoardroomRuntime';

test('R19 working-directory isolation: derived from the runtime work root, presence-only parent scan (C8, 005B.2B)', async (t) => {
  await t.test('the working directory is the runtime work root; initialization neither plans nor creates it', async () => {
    const w = fakeWindows('r19-create');
    const a = await withWorkRoot(w);
    assert.equal(a.environment.workingDirectory.source, 'work-root');
    assert.equal(a.environment.workingDirectory.path, WORK_ROOT);
    assert.equal(a.environment.workingDirectory.status, 'ABSENT');
    assert.equal(a.environment.workingDirectory.isolation, 'NO_CONTAMINATION_FOUND');
    assert.ok(!a.initPlan.steps.some((s) => /BoardroomRuntime|[\\/]work$/.test(s.path)), 'no working-directory step');
    applyInitialization(a.initPlan);
    assert.equal(fs.existsSync(driveOf(w).hostOf(WORK_ROOT)), false, 'initialization never creates the work root');
    assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom', 'work')), false, 'nor the legacy directory');
  });

  await t.test('every listed name is checked, including the twelve the assignment names', () => {
    const names = ANCESTOR_NAMES.map((n) => n.name);
    for (const n of ['CLAUDE.md', 'AGENTS.md', 'GROK.md', '.claude', '.codex', '.grok', '.cursor', '.agents', '.mcp.json', '.git']) assert.ok(names.includes(n), n);
  });

  for (const [name, where] of [
    ['CLAUDE.md', 'C:\\'],
    ['AGENTS.md', 'C:\\Parent'],
    ['GROK.md', 'C:\\Parent'],
    ['.mcp.json', 'C:\\'],
    ['.cursor', 'C:\\Parent'],
  ] as const) {
    await t.test(`${name} in a parent folder of the work root (${where}) is contamination, found by presence only`, async () => {
      const w = fakeWindows('r19-contam');
      const drive = driveOf(w);
      fs.mkdirSync(drive.hostOf('C:\\Parent'), { recursive: true });
      if (name.startsWith('.') && !name.includes('.json')) fs.mkdirSync(path.join(drive.hostOf(where), name));
      else writeFile(path.join(drive.hostOf(where), name), `instructions ${PERSONAL_SENTINEL}\n`);
      const a = await withWorkRoot(w, { workRootOverride: PARENT_WORK_ROOT });
      const wd = a.environment.workingDirectory;
      const f = wd.findings.filter((x) => x.name === name);
      assert.equal(f.length, 1);
      assert.equal(f[0]!.classification, 'contamination');
      assert.equal(wd.isolation, 'CONTAMINATED');
      assert.equal(a.environment.workRoot.status, 'INVALID');
      assert.doesNotMatch(JSON.stringify(a.environment), new RegExp(PERSONAL_SENTINEL), 'content never read');
      for (const p of a.providers) assert.equal(p.stages[2]!.status, 'BLOCKED');
    });
  }

  await t.test('(RW-W02 shape) an instruction file and personal provider folders in the user profile no longer drive the verdict', async () => {
    const w = fakeWindows('r19-profile');
    writeFile(path.join(w.profile, 'CLAUDE.md'), 'personal instructions\n');
    fs.mkdirSync(path.join(w.profile, '.claude'));
    fs.mkdirSync(path.join(w.profile, '.codex'));
    const a = await assessReadiness(fakeOpts(w));
    assert.equal(a.environment.workRoot.status, 'NOT_CONFIGURED');
    assert.equal(a.environment.workingDirectory.isolation, 'UNAVAILABLE');
    assert.deepEqual(a.environment.workingDirectory.findings, []);
    for (const p of a.providers) assert.equal(p.stages[2]!.status, 'INCOMPLETE', p.provider);
  });

  await t.test('.git in a parent folder: contamination, and the work root is refused (inside a Git work tree)', async () => {
    const w = fakeWindows('r19-git');
    const drive = driveOf(w);
    fs.mkdirSync(path.join(drive.hostOf('C:\\Parent'), '.git'), { recursive: true });
    assert.deepEqual(scanDirectory(drive.hostOf('C:\\Parent'), { platform: 'win32', profileDir: w.profile }).map((f) => `${f.name}:${f.classification}`), ['.git:contamination']);
    const a = await withWorkRoot(w, { workRootOverride: PARENT_WORK_ROOT });
    assert.equal(a.environment.workRoot.status, 'INVALID');
    assert.match(a.environment.workRoot.reason, /V8: .*\.git.*Git work tree/);
    for (const p of a.providers) assert.equal(p.stages[2]!.status, 'BLOCKED');
  });

  await t.test('a non-empty, unmarked work root is FOREIGN; its content is never named, changed or removed', async () => {
    const w = fakeWindows('r19-nonempty');
    const drive = driveOf(w);
    writeFile(path.join(drive.hostOf(WORK_ROOT), 'leftover-secret-name.txt'), 'x');
    const a = await withWorkRoot(w);
    assert.equal(a.environment.workRoot.status, 'FOREIGN');
    assert.equal(a.environment.workRoot.entryCount, 1);
    assert.doesNotMatch(JSON.stringify(a), /leftover-secret-name/);
    applyInitialization(a.initPlan);
    assert.deepEqual(fs.readdirSync(drive.hostOf(WORK_ROOT)), ['leftover-secret-name.txt']);
  });

  await t.test('inaccessible locations are reported as uncertain, never as clean', async () => {
    const w = fakeWindows('r19-eacces');
    const drive = driveOf(w);
    const io = { ...drive, lstat: (p: string): fs.Stats => (/[\\/]AGENTS\.md$/.test(p) ? (() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); })() : drive.lstat(p)) };
    const a = await withWorkRoot(w, { workRootIo: io });
    const f = a.environment.workingDirectory.findings.find((x) => x.name === 'AGENTS.md')!;
    assert.equal(f.classification, 'inaccessible');
    assert.equal(a.environment.workingDirectory.isolation, 'UNCERTAIN');
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
  });

  await t.test('the result never claims proof of isolation', async () => {
    const w = fakeWindows('r19-limits');
    const wd = (await withWorkRoot(w)).environment.workingDirectory;
    assert.deepEqual(wd.limitations, [...ISOLATION_LIMITATIONS]);
    assert.ok(wd.limitations.some((l) => /cannot prove/.test(l) && /cloud-synchronized skills/.test(l) && /hooks/.test(l)));
    assert.equal(wd.isolation, 'NO_CONTAMINATION_FOUND');
    assert.match(wd.isolationReason, /not proof/);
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

  await t.test('every offline prerequisite met (synthetic work-root evidence), including an approved identity: still no authority and stages 4 to 6 unchanged', async () => {
    const w = fakeWindows('r20-ready');
    const exe = installFakeClaudeNpm(w);
    const opts = readyOptions(w, exe, sha256Of(fs.readFileSync(exe)));
    applyInitialization((await assessReadiness(opts)).initPlan);
    const a = await assessReadiness(opts);
    assert.equal(a.environment.workRoot.status, 'OK');
    const c = a.providers.find((p) => p.provider === 'claude')!;
    checkFixed(c);
    assert.equal(a.environment.workingDirectory.isolation, 'NO_CONTAMINATION_FOUND');
    assert.equal(c.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
    assert.deepEqual(stageStatuses(c).slice(0, 3), ['COMPLETE_OFFLINE', 'COMPLETE_OFFLINE', 'COMPLETE_OFFLINE']);
    assert.match(c.readinessReason, /grants no authority/);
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
    const report = JSON.parse(json) as { schemaVersion: number; assignment: string; summary: { executionAuthorized: boolean; identity: string; workRoot: string }[] };
    assert.equal(report.schemaVersion, 6);
    assert.ok(report.summary.every((s) => s.workRoot === 'NOT_CONFIGURED'));
    assert.match(md, /## Runtime work root/);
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
    assert.equal(order.length, SUITES.length, 'the readiness suite (and, since 005B.3B, the S3 suite) still runs after an M0A failure');
    assert.equal(SUITES.length, 5, '005B.3B: M0A, readiness and S3; 005B.3F.3E: plus the CI workflow static suite; 010B: plus the attempt-folder suite');
    assert.equal(runWith([0, 1]), 1);
    assert.equal(runWith([0, 0, 1]), 1, '005B.3B: an S3 failure fails the command');
    assert.equal(runWith([null, 0]), 1, 'a suite that cannot start is a failure');
  });

  await t.test('the suites are exactly npm test, npm run test:readiness and (005B.3B) npm run test:s3; existing scripts are preserved', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    assert.equal(pkg.scripts.test, 'node --test --test-concurrency=1 "test/m0a/*.test.ts"');
    assert.equal(pkg.scripts['test:report'], 'node tools/diagnostics/test-report.ts');
    assert.equal(pkg.scripts['verify:windows'], 'node tools/diagnostics/verify-windows.ts');
    assert.equal(pkg.scripts.readiness, 'node tools/readiness/run.ts');
    assert.equal(pkg.scripts['test:readiness'], 'node --test --test-concurrency=1 "test/readiness/*.test.ts"');
    assert.equal(pkg.scripts['test:all'], 'node tools/test-all/run.ts');
    assert.equal(`node ${SUITES[0]!.args.map((a) => (a.includes('*') ? `"${a}"` : a)).join(' ')}`, pkg.scripts.test);
    assert.equal(`node ${SUITES[1]!.args.map((a) => (a.includes('*') ? `"${a}"` : a)).join(' ')}`, pkg.scripts['test:readiness']);
    assert.equal(pkg.scripts['test:s3'], 'node --test --test-concurrency=1 "test/s3/*.test.ts"');
    assert.equal(`node ${SUITES[2]!.args.map((a) => (a.includes('*') ? `"${a}"` : a)).join(' ')}`, pkg.scripts['test:s3']);
    assert.equal(pkg.scripts['test:ci'], 'node --test --test-concurrency=1 "test/ci/*.test.ts"');
    assert.equal(`node ${SUITES[3]!.args.map((a) => (a.includes('*') ? `"${a}"` : a)).join(' ')}`, pkg.scripts['test:ci'], '005B.3F.3E');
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

  await t.test('the work root, attempts\\ or an ancestor is a link (RW-L08)', async () => {
    for (const [what, link] of [['work root', WORK_ROOT], ['ancestor', 'C:\\Parent'], ['attempts', `${WORK_ROOT}\\attempts`]] as const) {
      const w = fakeWindows('r22-work');
      const drive = driveOf(w);
      if (what === 'attempts') fs.mkdirSync(drive.hostOf(WORK_ROOT), { recursive: true });
      const target = tempDir('r22-work-target');
      makeDirLink(target, drive.hostOf(link));
      const a = await withWorkRoot(w, { workRootOverride: what === 'ancestor' ? PARENT_WORK_ROOT : WORK_ROOT });
      assert.equal(a.environment.workRoot.status, 'INVALID', what);
      assert.match(a.environment.workRoot.reason, /V7: .*link or junction/, what);
      assert.deepEqual(fs.readdirSync(target), [], `${what}: nothing written through the link`);
    }
  });

  await t.test('an isolation file replaced by a link is drift and is not followed', { skip: IS_WINDOWS ? 'file links need Developer Mode or privileges on Windows' : false }, async () => {
    const w = fakeWindows('r22-file');
    applyInitialization((await assessReadiness(fakeOpts(w))).initPlan);
    const cfg = path.join(rootOf(w), 'codex', 'config.toml');
    const elsewhere = writeFile(path.join(tempDir('r22-file-target'), 'config.toml'), 'personal\n');
    fs.rmSync(cfg);
    fs.symlinkSync(elsewhere, cfg, 'file');
    const h = inspectHome(resolveRoot(w), 'codex', nodeGuard());
    assert.equal(h.status, 'MODIFIED');
    assert.deepEqual(h.templateFiles, [{ name: 'config.toml', state: 'not-a-regular-file' }]);
    applyInitialization((await assessReadiness(fakeOpts(w))).initPlan);
    assert.equal(fs.readFileSync(elsewhere, 'utf8'), 'personal\n');
  });
});

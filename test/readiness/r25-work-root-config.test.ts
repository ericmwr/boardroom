/**
 * Assignment 005B.2B (S2, E-10 option A): how the runtime work root is
 * configured and the checks that need no file system (RW-L01 to RW-L05,
 * RW-L29). The work root comes only from --work-root: no default, no
 * environment variable, no configuration file. Everything runs in confined
 * fixtures; nothing outside them is read and nothing is created.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { lexicalCheck, separationCheck, validateWorkRootOffline, type WorkRootInputs } from '../../src/readiness/work-root.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { ANTHROPIC_VALID, buildWorkRoot, driveOf, fakeOpts, fakeWindows, installFakeClaudeNpm, mockProbe, readyOptions, REPARSE, REPO_ROOT, securityFixture, syntheticEvidence, tempDir, WORK_ROOT } from './helpers.ts';
import { sha256Of } from './sha.ts';

test('R25 work root is configured only with --work-root (RW-L01, E-10)', async (t) => {
  await t.test('absent: NOT_CONFIGURED, isolation UNAVAILABLE, a listed missing prerequisite, nothing at the top level', async () => {
    const w = fakeWindows('r25-absent');
    const exe = installFakeClaudeNpm(w);
    const opts = readyOptions(w, exe, sha256Of(fs.readFileSync(exe)));
    delete (opts as { workRootOverride?: string }).workRootOverride;
    const a = await assessReadiness(opts);
    assert.equal(a.environment.workRoot.status, 'NOT_CONFIGURED');
    assert.equal(a.environment.workRoot.configured, false);
    assert.equal(a.environment.workingDirectory.isolation, 'UNAVAILABLE');
    const claude = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(claude.readiness, 'PREREQUISITES_MISSING');
    assert.ok(claude.missingPrerequisites.some((m) => /NOT_CONFIGURED/.test(m)));
    assert.equal(claude.stages[2]!.status, 'INCOMPLETE');
    for (const p of a.providers) assert.notEqual(p.readiness, 'READY');
  });

  await t.test('no environment variable or configuration file supplies a work root', async () => {
    const w = fakeWindows('r25-env', { BOARDROOM_WORK_ROOT: WORK_ROOT, BOARDROOM_RUNTIME_WORK_ROOT: WORK_ROOT, WORK_ROOT });
    buildWorkRoot(driveOf(w), WORK_ROOT);
    fs.writeFileSync(path.join(w.profile, 'boardroom.json'), JSON.stringify({ workRoot: WORK_ROOT }));
    const a = await assessReadiness(fakeOpts(w));
    assert.equal(a.environment.workRoot.status, 'NOT_CONFIGURED');
    const sources = ['src/readiness', 'tools/readiness'].flatMap((d) => fs.readdirSync(path.join(REPO_ROOT, d)).map((f) => fs.readFileSync(path.join(REPO_ROOT, d, f), 'utf8')));
    for (const s of sources) assert.doesNotMatch(s, /get\(\s*'[A-Z_]*WORK_ROOT'|env\.[A-Z_]*WORK_ROOT/);
  });

  await t.test('--work-root usage errors fail closed', async () => {
    const w = fakeWindows('r25-usage');
    const io = { stdout: () => undefined, stderr: () => undefined };
    const deps = { env: w.env, platform: 'win32' as const, homeDir: w.profile, workRootIo: driveOf(w) };
    assert.equal(await runReadiness(['--work-root'], io, deps), 1);
    assert.equal(await runReadiness(['--work-root', '--init'], io, deps), 1);
    assert.equal(await runReadiness(['--work-root', WORK_ROOT, '--work-root', 'D:\\Other'], io, deps), 1);
  });
});

test('R25 lexical rules V1 to V3 (RW-L02, RW-L29 volume GUID form)', () => {
  const cases: [string, string, RegExp][] = [
    ['relative\\folder', 'V1', /drive-letter/],
    ['BoardroomRuntime', 'V1', /drive-letter/],
    ['\\\\server\\share\\x', 'V1', /UNC/],
    ['\\\\?\\C:\\BoardroomRuntime', 'V1', /UNC, device/],
    ['\\\\.\\C:\\BoardroomRuntime', 'V1', /device/],
    ['\\\\?\\Volume{3f2c8a4e-1b7d-4c2a-9e5f-0a1b2c3d4e5f}\\Runtime', 'V1', /volume GUID/],
    ['C:/BoardroomRuntime', 'V1', /drive-letter|forward/],
    ['C:\\Boardroom/Runtime', 'V1', /forward slashes/],
    ['C:\\', 'V2', /drive root/],
    ['C:\\Boardroom\\..\\Runtime', 'V2', /"\." and "\.\."/],
    ['C:\\Boardroom\\.\\Runtime', 'V2', /"\." and "\.\."/],
    ['C:\\Boardroom\\\\Runtime', 'V2', /Empty path segment/],
    ['C:\\BoardroomRuntime\\', 'V2', /Empty path segment/],
    ['C:\\BoardroomRuntime.', 'V2', /dot or a space/],
    ['C:\\BoardroomRuntime ', 'V2', /dot or a space/],
    ['C:\\BoardroomRuntime:stream', 'V2', /alternate data stream/],
    ['C:\\Boardroom*', 'V2', /Wildcard/],
    ['C:\\CON', 'V2', /reserved device name/],
    ['C:\\nul.txt', 'V2', /reserved device name/],
    ['C:\\Runtime\\COM1', 'V2', /reserved device name/],
    [`C:\\${'r'.repeat(120)}`, 'V3', /longer than 100/],
  ];
  for (const [p, rule, re] of cases) {
    const r = lexicalCheck(p, 'win32');
    assert.equal(r.ok, false, p);
    assert.equal(r.rule, rule, p);
    assert.match(r.reason, re, p);
  }
  const ok = lexicalCheck('D:\\Boardroom Runtime\\v1', 'win32');
  assert.ok(ok.ok);
  assert.deepEqual(ok.chain, ['D:\\', 'D:\\Boardroom Runtime', 'D:\\Boardroom Runtime\\v1']);
});

test('R25 INVALID reasons reach the report, before any file-system access (RW-L02)', async () => {
  const w = fakeWindows('r25-invalid');
  const drive = driveOf(w);
  let touched = 0;
  const counting = { ...drive, lstat: (p: string) => { touched += 1; return drive.lstat(p); } };
  for (const p of ['relative', '\\\\?\\C:\\x', 'C:\\CON', 'C:\\a\\..\\b']) {
    const a = await assessReadiness(fakeOpts(w, { workRootIo: counting, workRootOverride: p }));
    assert.equal(a.environment.workRoot.status, 'INVALID', p);
    assert.match(a.environment.workRoot.reason, /^V[12]: /, p);
    for (const pr of a.providers.filter((x) => x.executable.status !== 'NOT_FOUND')) assert.equal(pr.readiness, 'BLOCKED', p);
  }
  assert.equal(touched, 0, 'lexical failures never reach the file system');
});

test('R25 --root sets only the providers root (RW-L03)', async () => {
  const w = fakeWindows('r25-root');
  installFakeClaudeNpm(w);
  const altRoot = path.join(w.root, 'alt-providers');
  const outA = tempDir('r25-root-a');
  const outB = tempDir('r25-root-b');
  const io = { stdout: () => undefined, stderr: () => undefined };
  const deps = { env: w.env, platform: 'win32' as const, homeDir: w.profile, probe: mockProbe(() => ANTHROPIC_VALID, null, null), workRootIo: driveOf(w) };
  assert.equal(await runReadiness(['--root', altRoot, '--out', outA], io, deps), 0);
  assert.equal(await runReadiness(['--root', altRoot, '--work-root', WORK_ROOT, '--out', outB], io, deps), 0);
  const read = (d: string) => JSON.parse(fs.readFileSync(path.join(d, fs.readdirSync(d).find((f) => f.endsWith('.json'))!), 'utf8')) as { assessment: { environment: { providersRoot: { path: string }; workRoot: { status: string; path: string | null } } } };
  const a = read(outA);
  const b = read(outB);
  assert.equal(a.assessment.environment.workRoot.status, 'NOT_CONFIGURED', '--root alone never configures a work root');
  assert.equal(a.assessment.environment.providersRoot.path, b.assessment.environment.providersRoot.path, 'the providers root is the same with or without --work-root');
  assert.equal(b.assessment.environment.workRoot.path, '<work-root>');
  // The mock probe answers no security section here, so Windows-only checks stay open.
  assert.equal(b.assessment.environment.workRoot.status, 'UNCERTAIN');
});

/** Windows-form environment for separation checks (V5), paths simulated. */
function windowsEnv(): Record<string, string> {
  return {
    USERPROFILE: 'C:\\Users\\tester',
    LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local',
    APPDATA: 'C:\\Users\\tester\\AppData\\Roaming',
    TEMP: 'C:\\Users\\tester\\AppData\\Local\\Temp',
    TMP: 'C:\\Users\\tester\\AppData\\Local\\Temp',
    PUBLIC: 'C:\\Users\\Public',
    SystemDrive: 'C:',
    SystemRoot: 'C:\\Windows',
    windir: 'C:\\Windows',
    ProgramFiles: 'C:\\Program Files',
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    ProgramW6432: 'C:\\Program Files',
    ProgramData: 'C:\\ProgramData',
  };
}

function sepInputs(over: Partial<WorkRootInputs> = {}): WorkRootInputs {
  return {
    platform: 'win32',
    env: createEnvView(windowsEnv(), 'win32'),
    profileDir: 'C:\\Users\\tester',
    repoRoot: 'D:\\src\\boardroom',
    providersRoot: 'C:\\Users\\tester\\AppData\\Local\\Boardroom\\providers',
    homePaths: ['C:\\Users\\tester\\AppData\\Local\\Boardroom\\providers\\claude', 'E:\\Homes\\codex'],
    configured: undefined,
    ...over,
  };
}

test('R25 separation V5 (RW-L04, Windows paths simulated)', () => {
  const refused: [string, RegExp][] = [
    ['C:\\Users\\tester\\BoardroomRuntime', /inside the user profile/],
    ['C:\\Users', /contains the user profile/],
    ['C:\\Users\\Other\\Runtime', /Users folder/],
    ['C:\\Users\\Public\\Runtime', /Users folder/],
    ['C:\\Users\\tester\\AppData\\Local\\BoardroomRuntime', /inside the user profile|LOCALAPPDATA/],
    ['D:\\src\\boardroom\\runtime', /inside the Boardroom repository/],
    ['D:\\src', /contains the Boardroom repository/],
    ['E:\\Homes\\codex\\work', /inside a dedicated provider home/],
    ['E:\\Homes', /contains a dedicated provider home/],
    ['C:\\Windows\\Temp\\Runtime', /%windir%|%SystemRoot%/],
    ['C:\\Program Files\\Boardroom', /%ProgramFiles%/],
    ['C:\\ProgramData\\Boardroom', /%ProgramData%/],
    ['c:\\users\\TESTER\\runtime', /inside the user profile/],
  ];
  for (const [p, re] of refused) {
    const r = separationCheck(p, sepInputs());
    assert.equal(r.result, 'FAIL', p);
    assert.match(r.reason, re, p);
  }
  // Providers root on another drive: containment checked there too.
  assert.equal(separationCheck('F:\\Providers\\x', sepInputs({ providersRoot: 'F:\\Providers' })).result, 'FAIL');
  // A personal provider folder is inside the profile, so it is refused as such.
  assert.equal(separationCheck('C:\\Users\\tester\\.claude\\runtime', sepInputs()).result, 'FAIL');
  assert.equal(separationCheck('C:\\BoardroomRuntime', sepInputs()).result, 'PASS');
  assert.equal(separationCheck('D:\\Runtime', sepInputs()).result, 'PASS');
  // A required anchor unknown: UNCERTAIN, not PASS.
  const env = windowsEnv();
  delete (env as Record<string, string | undefined>).LOCALAPPDATA;
  const r = separationCheck('C:\\BoardroomRuntime', sepInputs({ env: createEnvView(env, 'win32') }));
  assert.equal(r.result, 'UNCERTAIN');
  assert.match(r.reason, /LOCALAPPDATA/);
});

test('R25 V5 failure gives INVALID without touching the file system', () => {
  let touched = 0;
  const io = { lstat: () => { touched += 1; throw new Error('no'); }, identity: () => null, realpath: () => '', readdir: () => [], leafIdentity: () => null, openRead: () => null };
  const out = validateWorkRootOffline({ ...sepInputs(), configured: 'C:\\Users\\tester\\Runtime', io });
  assert.equal(out.report.status, 'INVALID');
  assert.match(out.report.reason, /^V5: /);
  assert.equal(touched, 0);
});

test('R25 real path differs from the lexical path (RW-L05)', async () => {
  for (const real of ['C:\\BOARDR~1', 'D:\\Elsewhere\\BoardroomRuntime']) {
    const w = fakeWindows('r25-real');
    const drive = driveOf(w);
    buildWorkRoot(drive, WORK_ROOT);
    const io = { ...drive, realpath: (p: string) => (p.toLowerCase() === WORK_ROOT.toLowerCase() ? real : drive.realpath(p)) };
    const a = await assessReadiness(fakeOpts(w, { workRootIo: io, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: syntheticEvidence(), probe: mockProbe(() => null, null, securityFixture()) }));
    assert.equal(a.environment.workRoot.status, 'INVALID', real);
    assert.match(a.environment.workRoot.reason, /^V6: /, real);
  }
  // Case differences only are the same path on Windows.
  const w = fakeWindows('r25-case');
  const drive = driveOf(w);
  buildWorkRoot(drive, WORK_ROOT);
  const io = { ...drive, realpath: (p: string) => (p.toLowerCase() === WORK_ROOT.toLowerCase() ? WORK_ROOT.toUpperCase() : drive.realpath(p)) };
  const a = await assessReadiness(fakeOpts(w, { workRootIo: io, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: syntheticEvidence(), probe: mockProbe(() => null, null, securityFixture()) }));
  assert.equal(a.environment.workRoot.status, 'OK');
});

test('R25 mount points and volumes (RW-L29, V4, V7)', async (t) => {
  await t.test('a folder-mounted volume (mount point) as ancestor or work root: INVALID, no access list read through it', async () => {
    for (const where of ['C:\\Mount', WORK_ROOT === 'C:\\BoardroomRuntime' ? 'C:\\Mount\\BoardroomRuntime' : '']) {
      const w = fakeWindows('r25-mount');
      const drive = driveOf(w);
      const wr = 'C:\\Mount\\BoardroomRuntime';
      buildWorkRoot(drive, wr);
      const security = securityFixture({ workRootPath: wr, paths: { [where]: REPARSE } });
      const probe = mockProbe(() => null, null, security);
      const a = await assessReadiness(fakeOpts(w, { probe, workRootIo: drive, workRootOverride: wr, workRootOwnershipEvidence: syntheticEvidence() }));
      const r = a.environment.workRoot;
      assert.equal(r.status, 'INVALID', where);
      assert.match(r.reason, /^V7: .*ReparsePoint/, where);
      assert.equal(r.rules.find((x) => x.id === 'V6')!.result, 'NOT_EVALUATED', 'realpath never resolves an unverified reparse point');
      assert.equal(r.marker.state, 'not-inspected');
      assert.ok(r.contractA === null, 'no access list evaluated for or below the mount point');
      // The probe itself inspects nothing below the mount point (005B.2C tree walk).
      const req = probe.securityCalls[0]!;
      const answer = security(req, drive.hostOf)!;
      const below = req.nodes.map((_, j) => j).filter((j) => req.nodes[j]!.path.toLowerCase().startsWith(`${where.toLowerCase()}\\`));
      assert.ok(below.length > 0, 'nodes below the mount point were requested');
      for (const j of below) assert.equal(answer.paths[j]!.error, 'skipped-unverified-parent');
    }
  });

  await t.test('a removable, network or non-NTFS volume fails V4; unknown type is UNCERTAIN', async () => {
    const cases: [{ driveType: string; driveFormat: string | null }, string][] = [
      [{ driveType: 'Removable', driveFormat: 'NTFS' }, 'INVALID'],
      [{ driveType: 'Network', driveFormat: 'NTFS' }, 'INVALID'],
      [{ driveType: 'Fixed', driveFormat: 'FAT32' }, 'INVALID'],
      [{ driveType: 'Fixed', driveFormat: 'exFAT' }, 'INVALID'],
      [{ driveType: 'Unknown', driveFormat: null }, 'UNCERTAIN'],
      [{ driveType: 'Fixed', driveFormat: null }, 'UNCERTAIN'],
    ];
    for (const [volume, status] of cases) {
      const w = fakeWindows('r25-volume');
      const probe = mockProbe(() => null, null, securityFixture({ volume }));
      const a = await assessReadiness(fakeOpts(w, { probe, workRootOverride: WORK_ROOT }));
      assert.equal(a.environment.workRoot.status, status, JSON.stringify(volume));
      assert.notEqual(a.environment.workRoot.rules.find((x) => x.id === 'V4')!.result, 'PASS');
    }
  });
});

/**
 * Assignment 004B.6 (004B.5 root cause RC-T1), revised for 005B.2B: fixture
 * confinement is a test-only device. Since 005B.2B the only parent-folder
 * scan is the scan of the runtime work root's ancestors, and tests confine
 * it with a simulated drive inside the fixture (`workRootIo`). Production
 * code never supplies that hook, and there is no production hook for
 * ownership evidence at all.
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
import { prepareWorkRoot, validateWorkRootOffline, type PreparedWorkRoot, type ProbeAnswer } from '../../src/readiness/work-root.ts';
import { buildProbeTree } from '../../src/readiness/fs-guard.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { ANTHROPIC_VALID, driveOf, fakeOpts, fakeWindows, installFakeClaudeNpm, mockProbe, REPO_ROOT, securityFixture, tempDir, WORK_ROOT, writeFile, bindDrive, withFsRecorder, type HostOf } from './helpers.ts';

/**
 * Probe evidence for a prepared work-root validation (005B.2F): the emulated
 * probe answers the request tree (physical paths from the real file system,
 * simulated drive paths through hostOf). null when no probe applies (POSIX).
 */
function probeEvidence(prepared: PreparedWorkRoot, hostOf: HostOf | null = null): ProbeAnswer | null {
  if (prepared.needs === null) return null;
  const nodes = buildProbeTree(prepared.needs.targets);
  return { nodes, result: securityFixture()({ nodes, volumeRoot: prepared.needs.volumeRoot }, hostOf) };
}

type W = ReturnType<typeof fakeWindows>;

/**
 * A synthetic layout nested inside an "outer" folder that plays the part of
 * the real machine above the fixture. The outer folder holds an unrelated
 * CLAUDE.md, as Eric's profile does.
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

/** A work root on the host's own file system (POSIX form in the cloud), below the fixture. */
function hostWorkRoot(w: W): string {
  return path.join(w.root, 'w');
}

test('R24 fixture confinement is test-only and never weakens the production scan', async (t) => {
  await t.test('1. production-default scanning (no hook) finds an instruction file above the work root', async () => {
    // A short work-root name keeps the real temporary path within V3 on Windows too.
    const { w } = nestedFixture('r24p');
    const wr = hostWorkRoot(w);
    const platform = process.platform === 'win32' ? 'win32' : 'linux';
    const sep = platform === 'win32' ? '\\' : '/';
    const env = createEnvView(w.env, platform);
    // Default file-system implementation (no io hook, no simulated drive): the real folders above the fixture are scanned.
    const prepared = prepareWorkRoot({ platform, env, profileDir: w.profile, repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured: wr });
    // 005B.2F (A-020-02): on Windows nothing is inspected without probe evidence, so the positive case supplies it:
    // the emulated probe answers the real paths from the real file system (physical fixture paths and the host
    // folders above them; 005B.2E registry). On POSIX hosts lstat is the only detection and no probe applies.
    const out = prepared.finish(probeEvidence(prepared));
    assert.equal(platform === 'win32', prepared.needs !== null, 'probe evidence is needed exactly on Windows');
    assert.equal(out.report.rules.find((r) => r.id === 'V5')?.result !== 'FAIL', true, 'the fixture work root is outside every anchor');
    // The outer folder is two levels above the work root (fixture, then outer). Real folders above it may add findings.
    const outerFindings = out.findings.filter((f) => f.directory === `<work-root>${sep}..${sep}..` && f.name === 'CLAUDE.md');
    assert.equal(outerFindings.length, 1, 'the real scan reaches the outer folder');
    assert.equal(outerFindings[0]!.classification, 'contamination');
    assert.equal(out.report.status, 'INVALID');
    assert.ok(out.report.rules.some((r) => r.id === 'V8' && r.result === 'FAIL'));
    // The same through the readiness assessment when no hook is supplied (fakeOpts' emulated probe supplies the
    // evidence; workRootIo is removed, so the default file-system implementation reads the real folders).
    const a = await assessReadiness({ ...fakeOpts(w), platform, workRootIo: undefined, workRootOverride: wr });
    assert.ok(a.environment.workingDirectory.findings.some((f) => f.directory === `<work-root>${sep}..${sep}..` && f.name === 'CLAUDE.md'), 'the assessment reaches the outer folder too');
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED');
    for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
    for (const p of a.providers) assert.equal(p.stages[2]!.status, 'BLOCKED', p.provider);
  });

  await t.test('1b. (A-020-02) Windows rules without probe evidence: nothing is listed or entered, the result is never clean', async () => {
    // Windows path rules on every host: the same nested layout on a simulated drive (confined; the positive
    // counterpart below shows the same layout is detected once evidence exists).
    const { w } = nestedFixture('r24n');
    const drive = driveOf(w);
    const WR = 'C:\\Outer\\fixture\\w';
    writeFile(path.join(drive.hostOf('C:\\Outer'), 'CLAUDE.md'), 'planted\n');
    fs.mkdirSync(drive.hostOf('C:\\Outer\\fixture'), { recursive: true });
    const env = createEnvView(w.env, 'win32');
    const inputs = { platform: 'win32' as const, env, profileDir: 'C:\\Users\\tester', repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured: WR, io: drive };
    const { result: none, ops } = await withFsRecorder(async () => prepareWorkRoot(inputs).finish(null));
    assert.deepEqual(none.findings, [], 'no name scan without evidence');
    assert.equal(none.ancestorsComplete, false);
    assert.equal(none.report.status, 'UNCERTAIN');
    assert.match(none.report.reason, /^V4: Volume not read/, 'the first unverified fact decides; nothing is inferred');
    assert.deepEqual(ops.filter((o) => o.path.startsWith(drive.hostOf('C:\\'))), [], 'no file-system operation on the drive at all');
    // Positive counterpart: with evidence the planted file is found.
    const prepared = prepareWorkRoot(inputs);
    const ok = prepared.finish(probeEvidence(prepared, drive.hostOf));
    assert.deepEqual(ok.findings.map((f) => `${f.directory}|${f.name}`), ['<work-root>\\..\\..|CLAUDE.md']);
    assert.equal(ok.report.status, 'INVALID');
  });

  await t.test('1c. (A-020-02) native Windows, default file system, no probe evidence: no descent into the real folders', { skip: process.platform === 'win32' ? false : 'Windows only: native paths and the default file-system implementation (1b covers the rule on every host)' }, async () => {
    const { w } = nestedFixture('r24w');
    const wr = hostWorkRoot(w);
    const inputs = { platform: 'win32' as const, env: createEnvView(w.env, 'win32'), profileDir: w.profile, repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured: wr };
    const { result: out, ops } = await withFsRecorder(async () => validateWorkRootOffline(inputs));
    assert.deepEqual(out.findings, [], 'the planted CLAUDE.md is not reached without evidence');
    assert.equal(out.ancestorsComplete, false);
    assert.equal(out.report.status, 'UNCERTAIN');
    assert.deepEqual(ops.filter((o) => o.op !== 'lstat'), [], 'nothing is listed, resolved or opened');
    assert.deepEqual(ops, [], 'not even metadata is taken: every component stays unverified');
  });

  await t.test('2. test-only confinement keeps unrelated host entries out of synthetic tests', async () => {
    const { w } = nestedFixture('r24-confined');
    // The simulated drive lives inside the fixture; nothing above w.root is ever read.
    const a = await assessReadiness(fakeOpts(w, { workRootOverride: WORK_ROOT }));
    assert.equal(a.environment.workRoot.status, 'ABSENT', 'the emulated probe answers from the simulated drive only');
    assert.ok(!a.environment.workingDirectory.findings.some((f) => f.name === 'CLAUDE.md'), 'the outer CLAUDE.md is not observed');
    assert.equal(a.environment.workingDirectory.isolation, 'NO_CONTAMINATION_FOUND', 'fakeOpts confines by default');
    // Reads that leave the simulated drive are refused by the fixture io itself.
    const io = driveOf(w);
    assert.throws(() => io.lstat('relative\\path'), /outside the simulated drive/);
  });

  await t.test('3. production readiness and reporting paths never supply the test-only hooks', async () => {
    // Static: tools only pass the CLI's own test dependency through; nothing constructs fixture io or evidence.
    for (const f of fs.readdirSync(path.join(REPO_ROOT, 'tools', 'readiness'))) {
      const s = fs.readFileSync(path.join(REPO_ROOT, 'tools', 'readiness', f), 'utf8');
      assert.doesNotMatch(s, /fixtureOnlyLstat|simulatedDrive|fixtureDriveIo|syntheticEvidence|synthetic-test-only|workRootOwnershipEvidence|isolationLstat/, f);
      const sets = [...s.matchAll(/workRootIo\s*:\s*([^,}\n]+)/g)].map((m) => m[1]!.trim());
      for (const v of sets) assert.ok(v === 'deps.workRootIo' || v === 'WorkRootIo;', `${f}: workRootIo may only pass through the CLI's test dependency (found "${v}")`);
      // 005B.3D: the writer-presence hook likewise only passes through.
      const pres = [...s.matchAll(/journalWriterPresence\s*[:?]+\s*([^,}\n]+)/g)].map((m) => m[1]!.trim());
      for (const v of pres) assert.ok(v === 'deps.journalWriterPresence' || v === '() => Promise<Presence>;', `${f}: journalWriterPresence may only pass through the CLI's test dependency (found "${v}")`);
    }
    for (const f of fs.readdirSync(path.join(REPO_ROOT, 'src', 'readiness'))) {
      const s = fs.readFileSync(path.join(REPO_ROOT, 'src', 'readiness', f), 'utf8');
      assert.doesNotMatch(s, /fixtureOnlyLstat|simulatedDrive|fixtureDriveIo|syntheticEvidence/, f);
      // The hooks are only declared and passed through; no module assigns a value of its own.
      assert.doesNotMatch(s, /workRootIo\s*:\s*(?!WorkRootIo;|o\.workRootIo)/, `${f} must not set workRootIo`);
      assert.doesNotMatch(s, /workRootOwnershipEvidence\s*:\s*(?!WorkRootOwnershipEvidence;|o\.workRootOwnershipEvidence)/, `${f} must not set ownership evidence`);
      // 005B.3D: the writer-presence test hook is only declared and passed through.
      assert.doesNotMatch(s, /journalWriterPresence\s*:\s*(?!\(\) => Promise<Presence>;|o\.journalWriterPresence)/, `${f} must not set the writer-presence hook`);
      // 'synthetic-test-only' appears only as the type and the report label.
      for (const m of s.matchAll(/'synthetic-test-only'/g)) {
        const line = s.slice(s.lastIndexOf('\n', m.index) + 1, s.indexOf('\n', m.index));
        if (/^\s*(\*|\/\/)/.test(line)) continue; // documentation
        // 005B.3D adds one runtime check: evidence of any other kind is ignored (production evidence never travels through the option).
        assert.match(line, /kind: 'synthetic-test-only'|'none' \| 'synthetic-test-only'|\? 'synthetic-test-only' : 'none'|\.kind === 'synthetic-test-only' \? i\.ownershipEvidence : undefined/, `${f}: unexpected use: ${line.trim()}`);
      }
    }
    // The command's entry point passes only env, platform and home directory.
    const run = fs.readFileSync(path.join(REPO_ROOT, 'tools', 'readiness', 'run.ts'), 'utf8');
    assert.match(run, /runReadiness\(process\.argv\.slice\(2\), \{[^}]*\}, \{ env: process\.env, platform: process\.platform, homeDir: os\.homedir\(\) \}\)/);
  });

  await t.test('4. contamination inside the fixture is still detected with confinement on', async () => {
    for (const [name, where] of [['CLAUDE.md', 'C:\\'], ['AGENTS.md', 'C:\\Parent'], ['.cursor', 'C:\\Parent'], ['.claude', 'C:\\']] as const) {
      const { w } = nestedFixture('r24-inside');
      const io = driveOf(w);
      const dir = io.hostOf(where);
      fs.mkdirSync(dir, { recursive: true });
      if (name.startsWith('.')) fs.mkdirSync(path.join(dir, name));
      else writeFile(path.join(dir, name), 'planted\n');
      const a = await assessReadiness(fakeOpts(w, { workRootIo: io, workRootOverride: 'C:\\Parent\\BoardroomRuntime' }));
      const wd = a.environment.workingDirectory;
      // Outside the profile, a personal provider folder name is contamination too.
      assert.deepEqual(wd.findings.map((f) => `${f.name}:${f.classification}`), [`${name}:contamination`], name);
      assert.equal(wd.isolation, 'CONTAMINATED', name);
      assert.equal(a.environment.workRoot.status, 'INVALID', name);
    }
  });

  await t.test('5. the readiness command with the CLI test dependency stays inside the fixture', async () => {
    const { w } = nestedFixture('r24-cli');
    installFakeClaudeNpm(w);
    const out = tempDir('r24-cli-out');
    const io = { stdout: () => undefined, stderr: () => undefined };
    assert.equal(await runReadiness(['--out', out, '--work-root', WORK_ROOT], io, { env: w.env, platform: 'win32', homeDir: w.profile, probe: bindDrive(mockProbe(() => ANTHROPIC_VALID), driveOf(w)), workRootIo: driveOf(w) }), 0);
    const json = JSON.parse(fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith('.json'))!), 'utf8')) as { assessment: { environment: { workRoot: { status: string; ownershipEvidence: string } } }; summary: { isolation: string }[] };
    assert.equal(json.assessment.environment.workRoot.ownershipEvidence, 'none', 'the command never has ownership evidence');
    for (const s of json.summary) assert.equal(s.isolation, 'NO_CONTAMINATION_FOUND');
  });
});

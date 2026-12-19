/**
 * Assignment 005B.2C: file-system inspection ordering (Architect findings
 * A-019-01, A-019-02 and A-019-03).
 *
 * Every synchronous file-system call made during an assessment is recorded
 * in order (withFsRecorder), together with the probe run. The tests assert
 * the order itself, not only the final classification:
 *   - no Node operation on the work root's drive or the providers' folder
 *     happens before the single probe run;
 *   - a path is touched only after every folder above it (inside the
 *     fixture) had its own metadata taken and was established by the probe
 *     as a plain directory;
 *   - listing, resolving or opening a path needs its own metadata first;
 *   - beneath a component that is a reparse point, unreadable or not
 *     answered, nothing is touched.
 * Confined fixtures only (R24): a simulated drive inside the fixture for
 * the work root and a fake profile for the homes; the emulated probe
 * answers from the fixture.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { NULL_PROBE, type SecurityPathResult, type SecurityProbeRequest } from '../../src/readiness/metadata-probe.ts';
import { validateWorkRootOffline } from '../../src/readiness/work-root.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import {
  buildWorkRoot,
  driveOf,
  fakeOpts,
  fakeWindows,
  IS_WINDOWS,
  makeDirLink,
  mockProbe,
  REPARSE,
  REPO_ROOT,
  securityFixture,
  syntheticEvidence,
  tempDir,
  withFsRecorder,
  writeFile,
  type FakeWindows,
  type FsOp,
  type MockProbe,
  type SecurityFixtureOptions,
} from './helpers.ts';

const WR = 'C:\\Parent\\BoardroomRuntime';
const UNREADABLE: Partial<SecurityPathResult> = { attributes: null, sddl: null, error: 'attributes-unavailable' };

interface Region {
  /** Host folder of the region (its own metadata counts as the region root's). */
  host: string;
  /** Host path to the probe node path. */
  toNode: (h: string) => string;
}

function within(p: string, base: string): boolean {
  return p === base || p.startsWith(base + path.sep);
}

/** The probe's answer per node path (lower case), recomputed from the recorded request. */
function answerMap(probe: MockProbe, fixture: SecurityFixtureOptions): Map<string, SecurityPathResult | null> {
  const m = new Map<string, SecurityPathResult | null>();
  const req: SecurityProbeRequest | undefined = probe.securityCalls[0];
  if (req === undefined) return m;
  const ans = securityFixture(fixture)(req, probe.drive);
  req.nodes.forEach((n, i) => m.set(n.path.toLowerCase(), ans?.paths[i] ?? null));
  return m;
}

const plainDir = (r: SecurityPathResult | null | undefined): boolean => r !== null && r !== undefined && r.attributes !== null && (r.attributes & 0x10) !== 0 && (r.attributes & 0x400) === 0 && (r.error === null || r.error === 'acl-unavailable');
const clean = (r: SecurityPathResult | null | undefined): boolean => r !== null && r !== undefined && r.attributes !== null && (r.attributes & 0x400) === 0 && (r.error === null || r.error === 'acl-unavailable');

/**
 * The ordering invariant (A-019-01, A-019-03). answers = null: no probe
 * applies (non-Windows); then only the Node order is checked.
 */
function assertOrdered(ops: readonly FsOp[], regions: readonly Region[], answers: Map<string, SecurityPathResult | null> | null): void {
  const probeAt = ops.findIndex((o) => o.op === 'probe');
  const seen = new Set<string>();
  ops.forEach((o, i) => {
    const reg = regions.find((r) => within(o.path, r.host));
    if (reg === undefined) return;
    if (answers !== null) assert.ok(probeAt >= 0 && i > probeAt, `${o.op} ${o.path} happened before the probe`);
    for (let a = path.dirname(o.path); within(a, reg.host); a = path.dirname(a)) {
      assert.ok(seen.has(a), `${o.op} ${o.path} before the folder above it (${a}) had its own metadata taken`);
      if (answers !== null) assert.ok(plainDir(answers.get(reg.toNode(a).toLowerCase())), `${o.op} ${o.path} beneath ${a}, which the probe did not establish as a plain directory`);
      if (a === reg.host) break;
    }
    if (o.op !== 'lstat') {
      assert.ok(seen.has(o.path), `${o.op} ${o.path} before its own metadata was taken`);
      if (answers !== null) assert.ok(clean(answers.get(reg.toNode(o.path).toLowerCase())), `${o.op} ${o.path}: the probe did not clear it`);
    }
    if (o.op === 'lstat') seen.add(o.path);
  });
}

function opsUnder(ops: readonly FsOp[], host: string, strict = true): FsOp[] {
  return ops.filter((o) => (strict ? o.path.startsWith(host + path.sep) : within(o.path, host)));
}

/** Host-to-node mapping of the simulated drive C:. */
function driveRegion(w: FakeWindows): Region {
  const host = driveOf(w).hostOf('C:\\');
  return { host, toNode: (h) => `C:\\${path.relative(host, h).split(path.sep).filter((x) => x.length > 0).join('\\')}` };
}

/** The Boardroom folder above the providers root (executable discovery, which also looks below %LOCALAPPDATA%, is outside these findings). */
function homesRegion(w: FakeWindows): Region {
  return { host: path.join(w.localAppData, 'Boardroom'), toNode: (h) => h };
}

async function run(w: FakeWindows, fixture: SecurityFixtureOptions, extra: Parameters<typeof fakeOpts>[1] = {}) {
  const probe = mockProbe(() => null, null, securityFixture(fixture));
  const opts = fakeOpts(w, { probe, workRootIo: driveOf(w), ...extra });
  const { result, ops } = await withFsRecorder(() => assessReadiness(opts));
  return { a: result, ops, probe, answers: answerMap(probe, fixture) };
}

test('R31 A: an ancestor that lstat reports as plain but the probe reports as a reparse point (A-019-01)', async () => {
  const w = fakeWindows('r31-a');
  const drive = driveOf(w);
  buildWorkRoot(drive, WR);
  writeFile(path.join(drive.hostOf(WR), 'unrelated.txt'), 'x');
  writeFile(path.join(drive.hostOf('C:\\Parent'), 'CLAUDE.md'), 'planted\n');
  const fixture = { workRootPath: WR, paths: { 'C:\\Parent': REPARSE } };
  const { a, ops, answers } = await run(w, fixture, { workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
  const r = a.environment.workRoot;
  assert.equal(r.status, 'INVALID');
  assert.match(r.reason, /^V7: An ancestor of the work root is a reparse point/);
  assert.equal(r.exists, null);
  assert.equal(r.marker.state, 'not-inspected');
  assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  // Nothing beneath the reparse point: no name scan, no lstat of the work root or attempts\, no listing, no realpath, no marker.
  assert.deepEqual(opsUnder(ops, drive.hostOf('C:\\Parent')), [], 'no operation beneath the reparse point');
  // Its own metadata may be taken (once its parent passed); nothing else.
  assert.ok(opsUnder(ops, drive.hostOf('C:\\Parent'), false).every((o) => o.op === 'lstat'));
  assert.ok(!a.environment.workingDirectory.findings.some((f) => f.name === 'CLAUDE.md' && f.directory === '<work-root>\\..'), 'no name scan inside the reparse point');
});

test('R31 B: ancestor attributes unavailable, or the drive root itself (A-019-01)', async (t) => {
  await t.test('an unreadable ancestor: UNCERTAIN, nothing beneath it, not even its own lstat', async () => {
    const w = fakeWindows('r31-b');
    const drive = driveOf(w);
    buildWorkRoot(drive, WR);
    const fixture = { workRootPath: WR, paths: { 'C:\\Parent': UNREADABLE } };
    const { a, ops, answers } = await run(w, fixture, { workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
    assert.match(a.environment.workRoot.rules.find((x) => x.id === 'V7')!.detail, /could not be verified/);
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
    assert.deepEqual(opsUnder(ops, drive.hostOf('C:\\Parent'), false), []);
    assert.equal(a.environment.workingDirectory.isolation === 'NO_CONTAMINATION_FOUND', false, 'not clean: the chain was not inspected');
  });
  await t.test('the drive root unreadable: no Node operation on the drive at all', async () => {
    const w = fakeWindows('r31-b-root');
    const drive = driveOf(w);
    buildWorkRoot(drive, WR);
    const { a, ops } = await run(w, { workRootPath: WR, paths: { 'C:\\': UNREADABLE } }, { workRootOverride: WR });
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
    assert.deepEqual(opsUnder(ops, drive.hostOf('C:\\'), false), []);
  });
});

test('R31 C: an existing work root without trusted ownership evidence and a marker-shaped file (A-019-02)', async (t) => {
  await t.test('presence only: the marker is never opened or read; EXISTS_NOT_OWNED kept', async () => {
    const w = fakeWindows('r31-c');
    const drive = driveOf(w);
    buildWorkRoot(drive, WR); // a perfectly valid marker text
    const markerHost = path.join(drive.hostOf(WR), 'boardroom-work-root.json');
    const { a, ops, answers } = await run(w, { workRootPath: WR }, { workRootOverride: WR });
    const r = a.environment.workRoot;
    assert.equal(r.status, 'EXISTS_NOT_OWNED');
    assert.equal(r.ownershipEvidence, 'none');
    assert.equal(r.marker.state, 'present-not-read');
    assert.match(r.marker.reason, /not read/);
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
    assert.deepEqual(ops.filter((o) => o.path === markerHost), [], 'not even its metadata: presence comes from the listing');
    assert.ok(!ops.some((o) => (o.op === 'open' || o.op === 'readFile') && within(o.path, drive.hostOf(WR))), 'nothing inside the work root is opened');
    for (const p of a.providers) assert.equal(p.readiness === 'READY_FOR_PROVIDER_COMMAND_CHECKS', false);
  });
  await t.test('content without a marker stays FOREIGN; nothing inside is named or read', async () => {
    const w = fakeWindows('r31-c-foreign');
    const drive = driveOf(w);
    buildWorkRoot(drive, WR, { marker: null });
    writeFile(path.join(drive.hostOf(WR), 'notes.txt'), 'x');
    const { a, ops } = await run(w, { workRootPath: WR }, { workRootOverride: WR });
    assert.equal(a.environment.workRoot.status, 'FOREIGN');
    assert.equal(a.environment.workRoot.marker.state, 'absent');
    assert.ok(!ops.some((o) => o.op !== 'readdir' && o.op !== 'lstat' && o.op !== 'realpath' && within(o.path, drive.hostOf(WR))));
    assert.deepEqual(ops.filter((o) => o.path === path.join(drive.hostOf(WR), 'notes.txt')), []);
  });
  await t.test('with synthetic evidence: a marker that is a link, a folder or unverified is never opened', async () => {
    // A file symbolic link needs a privilege on Windows; the probe-reported cases cover it there.
    for (const kind of (IS_WINDOWS ? ['folder', 'probe-reparse', 'probe-unreadable'] : ['link', 'folder', 'probe-reparse', 'probe-unreadable']) as readonly ('link' | 'folder' | 'probe-reparse' | 'probe-unreadable')[]) {
      const w = fakeWindows(`r31-c-${kind}`);
      const drive = driveOf(w);
      buildWorkRoot(drive, WR, { marker: kind === 'probe-reparse' || kind === 'probe-unreadable' ? undefined : null });
      const markerHost = path.join(drive.hostOf(WR), 'boardroom-work-root.json');
      const outside = writeFile(path.join(w.root, 'elsewhere.json'), '{}');
      if (kind === 'link') fs.symlinkSync(outside, markerHost);
      if (kind === 'folder') fs.mkdirSync(markerHost);
      const markerNode = `${WR}\\boardroom-work-root.json`;
      const fixture: SecurityFixtureOptions = { workRootPath: WR, paths: kind === 'probe-reparse' ? { [markerNode]: { attributes: 0x420, sddl: null, error: 'reparse-point' as const } } : kind === 'probe-unreadable' ? { [markerNode]: UNREADABLE } : {} };
      const { a, ops, answers } = await run(w, fixture, { workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
      const r = a.environment.workRoot;
      assert.equal(r.marker.state, 'malformed', kind);
      assert.match(r.marker.reason, /not a verified regular file/, kind);
      assert.notEqual(r.status, 'OK', kind);
      assert.ok(!ops.some((o) => (o.op === 'open' || o.op === 'readFile') && (o.path === markerHost || o.path === outside)), `${kind}: never opened`);
      assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
    }
  });
  await t.test('with synthetic evidence: a verified regular file is read once, after its own metadata (valid marker: OK)', async () => {
    const w = fakeWindows('r31-c-valid');
    const drive = driveOf(w);
    buildWorkRoot(drive, WR);
    const markerHost = path.join(drive.hostOf(WR), 'boardroom-work-root.json');
    const { a, ops, answers } = await run(w, { workRootPath: WR }, { workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
    assert.equal(a.environment.workRoot.status, 'OK', a.environment.workRoot.reason);
    assert.equal(a.environment.workRoot.marker.state, 'valid');
    const opens = ops.filter((o) => o.op === 'open' && o.path === markerHost);
    assert.equal(opens.length, 1);
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  });
});

test('R31 D: provider homes and the providers root are inspected only after the probe and through verified folders (A-019-03)', async (t) => {
  const prepareHomes = (w: FakeWindows): string => {
    const root = path.join(w.localAppData, 'Boardroom', 'providers');
    for (const p of ['codex', 'claude', 'grok']) writeFile(path.join(root, p, 'notes.txt'), 'x');
    return root;
  };
  await t.test('a home the probe reports as a reparse point: INVALID, never listed', async () => {
    const w = fakeWindows('r31-d');
    const root = prepareHomes(w);
    const home = path.join(root, 'claude');
    const { a, ops, answers } = await run(w, { paths: { [home]: REPARSE } });
    const h = a.providers.find((p) => p.provider === 'claude')!.home;
    assert.equal(h.status, 'INVALID');
    assert.match(h.reason, /reparse point/);
    assert.deepEqual(opsUnder(ops, home), [], 'nothing inside the home');
    assert.ok(!ops.some((o) => o.op === 'readdir' && o.path === home));
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  });
  await t.test('a home whose attributes cannot be read: UNVERIFIED, a missing prerequisite (not BLOCKED), skipped by initialization', async () => {
    const w = fakeWindows('r31-d-unread');
    const root = prepareHomes(w);
    const home = path.join(root, 'codex');
    const { a, ops, answers } = await run(w, { paths: { [home]: UNREADABLE } });
    const pr = a.providers.find((p) => p.provider === 'codex')!;
    assert.equal(pr.home.status, 'UNVERIFIED');
    assert.equal(pr.home.privacy.privacy, 'NOT_EVALUATED', 'unverified permission evidence never establishes success');
    assert.deepEqual(opsUnder(ops, home, false), [], 'not even its own lstat');
    assert.ok(a.initPlan.steps.some((s) => s.provider === 'codex' && s.action === 'skip'));
    assert.ok(!a.initPlan.steps.some((s) => s.provider === 'codex' && (s.action === 'create-file' || s.action === 'create-directory')));
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  });
  await t.test('the providers root\'s parent unreadable: every home UNVERIFIED, nothing beneath it', async () => {
    const w = fakeWindows('r31-d-root');
    prepareHomes(w);
    const boardroom = path.join(w.localAppData, 'Boardroom');
    const { a, ops } = await run(w, { paths: { [boardroom]: UNREADABLE } });
    assert.equal(a.environment.providersRoot.status, 'UNVERIFIED');
    for (const p of a.providers) assert.equal(p.home.status, 'UNVERIFIED');
    assert.deepEqual(opsUnder(ops, boardroom, false), []);
    assert.ok(a.initPlan.blocked.length > 0 && !a.initPlan.steps.some((s) => s.action === 'create-file' || s.action === 'create-directory'));
  });
  await t.test('a home that is a real link (lstat and probe): INVALID, its target never touched', async () => {
    const w = fakeWindows('r31-d-link');
    const root = path.join(w.localAppData, 'Boardroom', 'providers');
    fs.mkdirSync(root, { recursive: true });
    const target = tempDir('r31-d-target');
    writeFile(path.join(target, 'boardroom-home.json'), '{}');
    makeDirLink(target, path.join(root, 'grok'));
    const { a, ops, answers } = await run(w, {});
    assert.equal(a.providers.find((p) => p.provider === 'grok')!.home.status, 'INVALID');
    assert.ok(!ops.some((o) => within(o.path, target)), 'the link target is never touched');
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  });
  await t.test('preserved: an absent home is a missing prerequisite; an initialized home is still read (marker, templates) after the probe', async () => {
    const w = fakeWindows('r31-d-keep');
    const a0 = await assessReadiness(fakeOpts(w));
    for (const p of a0.providers) assert.equal(p.home.status, 'ABSENT');
    const { applyInitialization } = await import('../../src/readiness/homes.ts');
    assert.equal(applyInitialization(a0.initPlan).failed, 0);
    const { a, ops, answers } = await run(w, {});
    for (const p of a.providers) assert.equal(p.home.status, 'INITIALIZED', p.provider);
    assert.ok(ops.some((o) => o.op === 'open' && o.path.endsWith('boardroom-home.json')), 'markers read through the verified read');
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  });
});

test('R31 E: a refused work root never has attempts\\ or anything inside it inspected (A-019-01)', async (t) => {
  await t.test('the work root itself is a reparse point (probe only)', async () => {
    const w = fakeWindows('r31-e');
    const drive = driveOf(w);
    buildWorkRoot(drive, WR);
    const { a, ops, answers } = await run(w, { workRootPath: WR, paths: { [WR]: REPARSE } }, { workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
    assert.equal(a.environment.workRoot.status, 'INVALID');
    assert.equal(a.environment.workRoot.attempts.state, 'not-inspected');
    assert.deepEqual(opsUnder(ops, drive.hostOf(WR)), [], 'no lstat of attempts\\, no listing, no marker');
    assert.ok(!ops.some((o) => o.op === 'realpath' && within(o.path, drive.hostOf('C:\\'))), 'no realpath');
    assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  });
  await t.test('lexical (V1 to V3) and separation (V5) refusals touch nothing at all', async () => {
    for (const wr of ['relative\\attempts', 'C:\\a\\..\\attempts', 'C:\\Users\\tester\\Runtime']) {
      const w = fakeWindows('r31-e-lex');
      const out = await withFsRecorder(async () => validateWorkRootOffline({ platform: 'win32', env: createEnvView({ USERPROFILE: 'C:\\Users\\tester', LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' }, 'win32'), profileDir: 'C:\\Users\\tester', repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured: wr, io: driveOf(w) }));
      assert.equal(out.result.report.status, 'INVALID', wr);
      assert.deepEqual(out.ops, [], wr);
    }
  });
  await t.test('a missing parent: nothing below it is looked up', async () => {
    const w = fakeWindows('r31-e-missing');
    const drive = driveOf(w);
    const wr = 'C:\\Missing\\BoardroomRuntime';
    const { a, ops } = await run(w, { workRootPath: wr }, { workRootOverride: wr });
    assert.equal(a.environment.workRoot.status, 'INVALID');
    assert.deepEqual(opsUnder(ops, drive.hostOf('C:\\Missing')), []);
  });
});

test('R31 F: a valid synthetic work root is inspected strictly root to leaf after the single probe', async () => {
  const w = fakeWindows('r31-f');
  const drive = driveOf(w);
  buildWorkRoot(drive, WR);
  const { a, ops, probe, answers } = await run(w, { workRootPath: WR }, { workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
  assert.equal(a.environment.workRoot.status, 'OK', a.environment.workRoot.reason);
  assert.equal(probe.securityCalls.length, 1, 'one probe run');
  assert.equal(ops.filter((o) => o.op === 'probe').length, 1);
  assertOrdered(ops, [driveRegion(w), homesRegion(w)], answers);
  // The expected sequence on the drive: each component's own lstat, the name scan inside it, then W's own checks.
  const host = (p: string): string => drive.hostOf(p);
  const first = (op: FsOp['op'], p: string): number => ops.findIndex((o) => o.op === op && o.path === host(p));
  assert.ok(first('lstat', 'C:\\') < first('lstat', 'C:\\Parent'));
  assert.ok(first('lstat', 'C:\\Parent') < ops.findIndex((o) => o.path === path.join(host('C:\\Parent'), 'CLAUDE.md')), 'own metadata before the name scan inside it');
  assert.ok(first('lstat', 'C:\\Parent') < first('lstat', WR));
  assert.ok(first('lstat', WR) < first('lstat', `${WR}\\attempts`));
  assert.ok(first('lstat', `${WR}\\attempts`) < first('realpath', WR), 'realpath only after every component passed');
  assert.ok(first('realpath', WR) < first('readdir', WR));
  assert.ok(first('readdir', WR) < first('open', `${WR}\\boardroom-work-root.json`));
});

test('R31 G: a missing or malformed probe answer never lets Node inspect beneath (A-019-01)', async (t) => {
  const cases: [string, (w: FakeWindows) => MockProbe][] = [
    ['no probe (unavailable)', () => NULL_PROBE as unknown as MockProbe],
    ['no security answer', () => mockProbe(() => null, null, null)],
    ['answer with no entries', () => mockProbe(() => null, null, () => ({ token: null, volume: null, paths: [], error: 'path results missing or of the wrong count' }))],
    ['malformed entry for the work root', () => mockProbe(() => null, null, securityFixture({ workRootPath: WR, paths: { [WR]: null } }))],
  ];
  for (const [name, make] of cases) {
    await t.test(name, async () => {
      const w = fakeWindows('r31-g');
      const drive = driveOf(w);
      buildWorkRoot(drive, WR);
      const probe = make(w);
      const opts = fakeOpts(w, { probe, workRootIo: drive, workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() });
      const { result: a, ops } = await withFsRecorder(() => assessReadiness(opts));
      assert.equal(a.environment.workRoot.status, 'UNCERTAIN', name);
      for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
      const below = name === 'malformed entry for the work root' ? drive.hostOf(WR) : drive.hostOf('C:\\');
      assert.deepEqual(opsUnder(ops, below, name !== 'malformed entry for the work root'), [], `${name}: nothing beneath the unanswered component`);
      if (name !== 'malformed entry for the work root') {
        for (const p of a.providers) assert.equal(p.home.status, 'UNVERIFIED', `${name}: homes not inspected without an answer`);
        assert.deepEqual(opsUnder(ops, path.join(w.localAppData, 'Boardroom'), false), []);
      }
    });
  }
});

test('R31 H: non-Windows fixtures (POSIX rule: lstat alone; links refused before anything beneath)', { skip: IS_WINDOWS ? 'POSIX fixtures (Windows is covered by R31 A to G and R30)' : false }, async (t) => {
  await t.test('the ordering holds on the host file system without a probe', async () => {
    const w = fakeWindows('r31-h');
    const wr = path.join(w.root, 'run', 'wr');
    fs.mkdirSync(path.join(wr, 'attempts'), { recursive: true });
    writeFile(path.join(wr, 'boardroom-work-root.json'), '{}');
    const opts = { ...fakeOpts(w), platform: 'linux' as const, workRootIo: undefined, workRootOverride: wr, probe: NULL_PROBE };
    const { result: a, ops } = await withFsRecorder(() => assessReadiness(opts));
    assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
    assert.equal(a.environment.workRoot.marker.state, 'not-inspected', 'not listed without the Windows attribute detection');
    assert.ok(!ops.some((o) => o.op === 'readdir' || o.op === 'open' || o.op === 'realpath' ? within(o.path, wr) : false));
    assertOrdered(ops, [{ host: path.join(w.root, 'run'), toNode: (h) => h }], null);
  });
  await t.test('a linked ancestor: INVALID, nothing beneath it', async () => {
    const w = fakeWindows('r31-h-link');
    const target = tempDir('r31-h-target');
    fs.mkdirSync(path.join(target, 'wr', 'attempts'), { recursive: true });
    const link = path.join(w.root, 'linked');
    makeDirLink(target, link);
    const opts = { ...fakeOpts(w), platform: 'linux' as const, workRootIo: undefined, workRootOverride: path.join(link, 'wr'), probe: NULL_PROBE };
    const { result: a, ops } = await withFsRecorder(() => assessReadiness(opts));
    assert.equal(a.environment.workRoot.status, 'INVALID');
    assert.match(a.environment.workRoot.reason, /^V7: .*symbolic link or junction/);
    assert.deepEqual(opsUnder(ops, link), []);
    assert.ok(!ops.some((o) => within(o.path, target)));
  });
});

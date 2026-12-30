/**
 * Assignment 005B.2B (S2): existing and missing work roots, ownership
 * evidence, elevated runs (I-2), home confidentiality (I-3), readiness
 * mapping and precedence (I-1), no implicit creation, and the schema 3
 * report (RW-L11, RW-L12). Confined fixtures only.
 *
 * Production has no ownership evidence before step S3 (there is no
 * work-root journal), so an existing folder can never be OK there. Only the
 * synthetic, test-only evidence below lets these fixtures reach OK.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness, type ReadinessOptions } from '../../src/readiness/assess.ts';
import { NULL_PROBE } from '../../src/readiness/metadata-probe.ts';
import { readinessSelfCheck } from '../../tools/readiness/report.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { buildHomes, providersRootOf, ANTHROPIC_VALID, buildWorkRoot, driveOf, fakeOpts, fakeWindows, installFakeClaudeNpm, mockProbe, readyOptions, SDDL_A, SDDL_DEFAULT_INHERITED, securityFixture, SID, syntheticEvidence, tempDir, TOKEN, WORK_ROOT, type SecurityFixtureOptions, bindDrive } from './helpers.ts';
import { sha256Of } from './sha.ts';

type W = ReturnType<typeof fakeWindows>;

async function withRoot(prefix: string, opts: { marker?: string | null; attempts?: boolean; evidence?: boolean | null; security?: SecurityFixtureOptions; extraFile?: boolean; build?: boolean } = {}) {
  const w = fakeWindows(prefix);
  const drive = driveOf(w);
  if (opts.build !== false) buildWorkRoot(drive, WORK_ROOT, { ...(opts.marker !== undefined ? { marker: opts.marker } : {}), ...(opts.attempts !== undefined ? { attempts: opts.attempts } : {}) });
  if (opts.extraFile === true) fs.writeFileSync(path.join(drive.hostOf(WORK_ROOT), 'notes.txt'), 'x');
  const probe = mockProbe(() => null, null, securityFixture(opts.security ?? {}));
  const evidence = opts.evidence === null || opts.evidence === undefined ? {} : { workRootOwnershipEvidence: syntheticEvidence(opts.evidence) };
  const a = await assessReadiness(fakeOpts(w, { probe, workRootIo: drive, workRootOverride: WORK_ROOT, ...evidence }));
  return { w, drive, a, r: a.environment.workRoot };
}

test('R28 production evidence versus synthetic evidence (V10 to V12)', async (t) => {
  await t.test('without evidence (production): a perfectly Boardroom-shaped root is EXISTS_NOT_OWNED, never OK', async () => {
    const { r } = await withRoot('r28-prod');
    assert.equal(r.status, 'EXISTS_NOT_OWNED');
    assert.equal(r.ownershipEvidence, 'none');
    assert.equal(r.contractA?.outcome, 'MET', 'permissions alone never prove ownership');
    assert.equal(r.rules.find((x) => x.id === 'V11')!.result, 'FAIL');
    assert.equal(r.rules.find((x) => x.id === 'V10')!.result, 'NOT_APPLICABLE');
  });

  await t.test('evidence that does not prove creation is the same as none', async () => {
    const { r } = await withRoot('r28-noproof', { evidence: false });
    assert.equal(r.status, 'EXISTS_NOT_OWNED');
  });

  await t.test('with synthetic evidence: OK, every rule passes, contracts A and B met', async () => {
    const { r } = await withRoot('r28-ok', { evidence: true });
    assert.equal(r.status, 'OK', r.reason);
    assert.equal(r.ownershipEvidence, 'synthetic-test-only');
    for (const id of ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10', 'V11', 'V12']) assert.equal(r.rules.find((x) => x.id === id)?.result, 'PASS', id);
    assert.equal(r.attempts.contract?.outcome, 'MET');
    assert.equal(r.confidentiality, 'PRIVATE');
    assert.equal(r.usability, 'USABLE');
    assert.equal(r.owner, 'CURRENT_USER');
  });
});

test('R28 existing work roots (RW-L12)', async (t) => {
  await t.test('empty unmarked root: EXISTS_NOT_OWNED; non-empty unmarked root: FOREIGN (no ADOPTABLE)', async () => {
    const empty = await withRoot('r28-empty', { marker: null, attempts: false });
    assert.equal(empty.r.status, 'EXISTS_NOT_OWNED');
    const foreign = await withRoot('r28-foreign', { marker: null, attempts: false, extraFile: true });
    assert.equal(foreign.r.status, 'FOREIGN');
    assert.doesNotMatch(JSON.stringify(foreign.r), /notes\.txt/, 'content never named');
    assert.ok(fs.existsSync(path.join(foreign.drive.hostOf(WORK_ROOT), 'notes.txt')), 'nothing removed');
  });

  await t.test('marker missing, malformed, other schema, unknown field (with evidence): INCOMPLETE, strict', async () => {
    const good = { schema: 'boardroom-work-root', version: 1, rootId: '3f2c8a4e-1b7d-4c2a-9e5f-0a1b2c3d4e5f', createdBy: 'test fixture', note: 'synthetic' };
    const markers: [string | null, string][] = [
      [null, 'absent'],
      ['{not json', 'malformed'],
      [JSON.stringify({ ...good, schema: 'boardroom-home' }), 'malformed'],
      [JSON.stringify({ ...good, extra: 1 }), 'malformed'],
      [JSON.stringify({ ...good, version: 2 }), 'unsupported-version'],
      [JSON.stringify({ ...good, rootId: 'x' }), 'malformed'],
    ];
    for (const [marker, state] of markers) {
      const { r } = await withRoot('r28-marker', { marker, evidence: true });
      assert.equal(r.status, 'INCOMPLETE', `${marker}`);
      assert.equal(r.marker.state, state, `${marker}`);
    }
    const noAttempts = await withRoot('r28-noattempts', { attempts: false, evidence: true });
    assert.equal(noAttempts.r.status, 'INCOMPLETE');
  });

  await t.test('with evidence: an unexpected entry or an unmet contract is INVALID', async () => {
    assert.equal((await withRoot('r28-extra', { evidence: true, extraFile: true })).r.status, 'INVALID');
    const notPrivate = await withRoot('r28-contract', { evidence: true, security: { workRoot: SDDL_DEFAULT_INHERITED } });
    assert.equal(notPrivate.r.status, 'INVALID');
    assert.equal(notPrivate.r.confidentiality, 'NOT_PRIVATE');
    const badAttempts = await withRoot('r28-contractb', { evidence: true, security: { attempts: `${SDDL_A}` } });
    assert.equal(badAttempts.r.status, 'INVALID', 'a protected attempts\\ breaks contract B');
  });
});

test('R28 missing paths, read errors and probe failure (RW-L11)', async (t) => {
  await t.test('work root absent with every ancestor verified: ABSENT', async () => {
    const { r, drive } = await withRoot('r28-absent', { build: false });
    assert.equal(r.status, 'ABSENT', r.reason);
    assert.equal(r.owner, 'NOT_APPLICABLE');
    assert.equal(fs.existsSync(drive.hostOf(WORK_ROOT)), false, 'never created');
  });

  await t.test('parent missing, or more than one level missing: INVALID (V9)', async () => {
    for (const wr of ['C:\\Missing\\BoardroomRuntime', 'C:\\Missing\\Deeper\\BoardroomRuntime']) {
      const w = fakeWindows('r28-parent');
      const a = await assessReadiness(fakeOpts(w, { probe: mockProbe(() => null, null, securityFixture({ workRootPath: wr })), workRootOverride: wr }));
      assert.equal(a.environment.workRoot.status, 'INVALID', wr);
      assert.match(a.environment.workRoot.reason, /^V9: /, wr);
    }
  });

  await t.test('lstat error on the work root: UNCERTAIN', async () => {
    const w = fakeWindows('r28-lstat');
    const drive = driveOf(w);
    buildWorkRoot(drive, WORK_ROOT);
    const io = { ...drive, lstat: (p: string): fs.Stats => (p === WORK_ROOT ? (() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); })() : drive.lstat(p)) };
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe(() => null, null, securityFixture()), workRootIo: io, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: syntheticEvidence() }));
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
  });

  await t.test('probe unavailable (null probe): UNCERTAIN, nothing beneath the drive root is inspected, never adopted (A-019-01)', async () => {
    const w = fakeWindows('r28-null');
    const drive = driveOf(w);
    buildWorkRoot(drive, WORK_ROOT);
    const absent = await assessReadiness(fakeOpts(w, { probe: NULL_PROBE, workRootOverride: 'C:\\Other' }));
    assert.equal(absent.environment.workRoot.status, 'UNCERTAIN');
    const existing = await assessReadiness(fakeOpts(w, { probe: NULL_PROBE, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: syntheticEvidence() }));
    // 005B.2B reported EXISTS_NOT_OWNED here from lstat alone; without the second detection the folder is not inspected at all.
    assert.equal(existing.environment.workRoot.status, 'UNCERTAIN');
    assert.equal(existing.environment.workRoot.exists, null, 'existence not established without both detections');
    assert.equal(existing.environment.workRoot.marker.state, 'not-inspected', 'not listed without both detections');
    assert.equal(existing.environment.workRoot.entryCount, null);
    assert.match(existing.environment.workRoot.rules.find((x) => x.id === 'V7')!.detail, /^The drive root could not be verified/);
    for (const p of existing.providers) assert.equal(p.home.status, 'UNVERIFIED', 'homes are not inspected without the probe either (A-019-03)');
  });
});

test('R28 elevated run (I-2): reported, owner and access UNCERTAIN, never OK', async () => {
  const elevated = { token: { ...TOKEN, elevated: true } };
  const ok = await withRoot('r28-elev', { evidence: true, security: elevated });
  assert.equal(ok.r.status, 'UNCERTAIN');
  assert.equal(ok.r.elevated, true);
  assert.equal(ok.r.owner, 'UNCERTAIN');
  assert.equal(ok.r.confidentiality, 'UNCERTAIN');
  assert.equal(ok.r.usability, 'UNCERTAIN');
  assert.match(ok.r.reason, /I-2/);
  const absent = await withRoot('r28-elev-absent', { build: false, security: elevated });
  assert.equal(absent.r.status, 'UNCERTAIN');
  // Precedence: a definite failure still wins over the elevated uncertainty.
  const foreign = await withRoot('r28-elev-foreign', { marker: null, attempts: false, extraFile: true, security: elevated });
  assert.equal(foreign.r.status, 'FOREIGN');
  // Homes too: contract D is not evaluated under an elevated token.
  for (const p of ok.a.providers) assert.notEqual(p.home.privacy.privacy, 'PRIVATE');
});

test('R28 status precedence INVALID > FOREIGN > EXISTS_NOT_OWNED > INCOMPLETE > UNCERTAIN, with multiple conditions', async () => {
  // Contamination (INVALID) together with a foreign root.
  const w = fakeWindows('r28-prec');
  const drive = driveOf(w);
  buildWorkRoot(drive, WORK_ROOT, { marker: null, attempts: false });
  fs.writeFileSync(path.join(drive.hostOf(WORK_ROOT), 'x.txt'), 'x');
  fs.writeFileSync(path.join(drive.hostOf('C:\\'), 'AGENTS.md'), 'x');
  const a = await assessReadiness(fakeOpts(w, { probe: mockProbe(() => null, null, securityFixture()), workRootIo: drive, workRootOverride: WORK_ROOT }));
  assert.equal(a.environment.workRoot.status, 'INVALID');
  // FOREIGN together with an unreadable ancestor access list (UNCERTAIN).
  const b = await withRoot('r28-prec2', { marker: null, attempts: false, extraFile: true, security: { paths: { 'C:\\': { sddl: null, error: 'acl-unavailable' } } } });
  assert.equal(b.r.status, 'FOREIGN');
  // INCOMPLETE together with an unknown volume format (UNCERTAIN).
  const c = await withRoot('r28-prec3', { marker: null, evidence: true, security: { volume: { driveType: 'Fixed', driveFormat: null } } });
  assert.equal(c.r.status, 'INCOMPLETE');
});

async function prepared(prefix: string, security: SecurityFixtureOptions = {}, extra: Partial<ReadinessOptions> = {}) {
  const w: W = fakeWindows(prefix);
  const exe = installFakeClaudeNpm(w);
  const base = readyOptions(w, exe, sha256Of(fs.readFileSync(exe)), extra, security);
  buildHomes(providersRootOf(w));
  return assessReadiness(base);
}

test('R28 home confidentiality (I-3, contract D) is per provider', async (t) => {
  await t.test('a NOT_PRIVATE home blocks that provider only', async () => {
    const b = await prepared('r28-home2');
    assert.equal(b.providers.find((p) => p.provider === 'claude')!.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS', 'baseline: private home');
    const w: W = fakeWindows('r28-home3');
    const exe = installFakeClaudeNpm(w);
    const opts = readyOptions(w, exe, sha256Of(fs.readFileSync(exe)));
    buildHomes(providersRootOf(w));
    const first = await assessReadiness(opts);
    const home = first.providers.find((p) => p.provider === 'claude')!.home.path!;
    const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null), null, securityFixture({ paths: { [home]: { sddl: SDDL_DEFAULT_INHERITED } } }));
    const c = await assessReadiness({ ...opts, probe });
    const claude = c.providers.find((p) => p.provider === 'claude')!;
    assert.equal(claude.home.privacy.privacy, 'NOT_PRIVATE');
    assert.equal(claude.readiness, 'BLOCKED');
    assert.equal(claude.stages[2]!.status, 'BLOCKED');
    assert.match(claude.readinessReason, /contract D, I-3/);
    for (const p of c.providers.filter((x) => x.provider !== 'claude')) assert.equal(p.home.privacy.privacy, 'PRIVATE', `${p.provider} is independent`);
  });

  await t.test('unverifiable home permissions stay an unresolved prerequisite (not READY, not BLOCKED)', async () => {
    const w: W = fakeWindows('r28-home-unread');
    const exe = installFakeClaudeNpm(w);
    const opts = readyOptions(w, exe, sha256Of(fs.readFileSync(exe)));
    buildHomes(providersRootOf(w));
    const home = (await assessReadiness(opts)).providers.find((p) => p.provider === 'claude')!.home.path!;
    const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null), null, securityFixture({ paths: { [home]: { sddl: null, error: 'acl-unavailable' } } }));
    const claude = (await assessReadiness({ ...opts, probe })).providers.find((p) => p.provider === 'claude')!;
    assert.equal(claude.home.privacy.privacy, 'UNCERTAIN');
    assert.equal(claude.readiness, 'PREREQUISITES_MISSING');
    assert.ok(claude.missingPrerequisites.some((m) => /contract D/.test(m)));
  });

  await t.test('homes that do not exist are not checked (NOT_APPLICABLE)', async () => {
    const w = fakeWindows('r28-home-absent');
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe(() => null, null, securityFixture()), workRootOverride: WORK_ROOT }));
    for (const p of a.providers) assert.equal(p.home.privacy.privacy, 'NOT_APPLICABLE');
  });
});

test('R28 nothing is created implicitly; initialization refuses before the private Boardroom folder exists', async () => {
  const w = fakeWindows('r28-create');
  installFakeClaudeNpm(w);
  const drive = driveOf(w);
  const out = tempDir('r28-create-out');
  const lines: string[] = [];
  const io = { stdout: (s: string) => lines.push(s), stderr: (s: string) => lines.push(s) };
  const deps = { env: w.env, platform: 'win32' as const, homeDir: w.profile, probe: bindDrive(mockProbe(() => ANTHROPIC_VALID, null, securityFixture()), drive), workRootIo: drive };
  assert.equal(await runReadiness(['--work-root', WORK_ROOT, '--out', out], io, deps), 0);
  const init = ['--init', '--provider', 'claude', '--work-root', WORK_ROOT];
  const test010 = { ...deps, fingerprint: () => '0123456789abcdef' };
  assert.equal(await runReadiness(init, io, test010), 3);
  assert.equal(await runReadiness([...init, '--apply', '--confirm=0123456789abcdef', '--out', out], io, test010), 3);
  assert.match(lines.join(''), /never created by initialization/);
  assert.match(lines.join(''), /\[app-folder-missing\]/);
  assert.equal(fs.existsSync(path.join(w.localAppData, 'Boardroom')), false);
  assert.equal(fs.existsSync(drive.hostOf(WORK_ROOT)), false, 'the work root is never created');
  assert.deepEqual(fs.readdirSync(drive.hostOf('C:\\')), [], 'nothing written on the simulated drive');
});

test('R28 schema 4 report: work-root and journal sections, consistent JSON and Markdown, sanitized', async () => {
  const w = fakeWindows('r28-report');
  installFakeClaudeNpm(w);
  const drive = driveOf(w);
  const wr = 'C:\\tester-runtime';
  buildWorkRoot(drive, wr);
  const out = tempDir('r28-report-out');
  const lines: string[] = [];
  const io = { stdout: (s: string) => lines.push(s), stderr: (s: string) => lines.push(s) };
  const deps = { env: w.env, platform: 'win32' as const, homeDir: w.profile, probe: bindDrive(mockProbe(() => ANTHROPIC_VALID, null, securityFixture({ workRootPath: wr })), drive), workRootIo: drive, journalWriterPresence: async () => ({ kind: 'none' as const }) };
  assert.equal(await runReadiness(['--work-root', wr, '--out', out], io, deps), 0);
  const files = fs.readdirSync(out);
  const md = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.md'))!), 'utf8');
  const jsonText = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.json'))!), 'utf8');
  const json = JSON.parse(jsonText) as { schemaVersion: number; toolVersion: string; assignment: string; selfCheck: { status: string }; summary: { workRoot: string; homePermissions: string }[]; assessment: { environment: { workRoot: { status: string; path: string }; workRootJournal: { evaluation: string; trust: string; location: string } } } };
  assert.equal(json.schemaVersion, 7);
  assert.equal(json.toolVersion, '0.7.7');
  assert.equal(json.assignment, '016D-1B');
  assert.equal(json.assessment.environment.workRootJournal.evaluation, 'evaluated');
  assert.equal(json.assessment.environment.workRootJournal.trust, 'ABSENT', 'no journal: S2 behaviour');
  assert.equal(json.assessment.environment.workRootJournal.location, '%LOCALAPPDATA%\\Boardroom\\state\\work-root.jsonl');
  assert.match(md, /## Work-root journal/);
  assert.equal(json.selfCheck.status, 'PASS');
  assert.equal(json.assessment.environment.workRoot.status, 'EXISTS_NOT_OWNED');
  assert.equal(json.assessment.environment.workRoot.path, '<work-root>');
  for (const s of json.summary) assert.equal(s.workRoot, 'EXISTS_NOT_OWNED');
  assert.match(md, /## Runtime work root/);
  assert.match(md, /EXISTS_NOT_OWNED/);
  for (const text of [md, jsonText, lines.join('')]) {
    assert.ok(!text.includes('tester'), 'no user name, including inside the work-root path');
    assert.ok(!text.includes(w.root), 'no absolute fixture path');
    assert.doesNotMatch(text, /S-1-\d+(-\d+)+/, 'no raw SID');
    assert.doesNotMatch(text, /[0-9a-f]{64}/, 'no full hash');
  }
  // The self-check catches a raw SID if one ever slipped through.
  const findings = readinessSelfCheck([`owner ${SID.user}`], []);
  assert.ok(findings.some((f) => /SID/.test(f)));
});

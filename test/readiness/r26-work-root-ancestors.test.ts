/**
 * Assignment 005B.2B (S2): the parent folders of the runtime work root
 * (RW-L06, RW-L07, RW-L09, G9 through the assessment). Confined fixtures on
 * a simulated drive (R24 pattern); injected probe answers stand in for the
 * Windows attributes and access lists.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { ANCESTOR_NAMES } from '../../src/readiness/isolation.ts';
import { buildWorkRoot, classifyFixturePath, driveOf, fakeOpts, fakeWindows, mockProbe, PERSONAL_SENTINEL, physicalFixtureRoots, REPARSE, SDDL_DRIVE_ROOT, securityFixture, syntheticEvidence, writeFile, type SecurityFixtureOptions } from './helpers.ts';

const WR = 'C:\\Parent\\BoardroomRuntime';

async function assess(prefix: string, prepare: (host: (p: string) => string) => void, security: SecurityFixtureOptions = {}) {
  const w = fakeWindows(prefix);
  const drive = driveOf(w);
  fs.mkdirSync(drive.hostOf('C:\\Parent'), { recursive: true });
  prepare(drive.hostOf);
  const probe = mockProbe(() => null, null, securityFixture({ workRootPath: WR, ...security }));
  return { a: await assessReadiness(fakeOpts(w, { probe, workRootIo: drive, workRootOverride: WR })), probe, drive };
}

test('R26 every listed name in an ancestor is contamination, never personal-home outside the profile (RW-L06)', async (t) => {
  assert.equal(ANCESTOR_NAMES.length, 14);
  for (const n of ANCESTOR_NAMES) {
    await t.test(n.name, async () => {
      const { a } = await assess('r26-name', (host) => {
        const at = path.join(host('C:\\Parent'), n.name);
        if (n.name.startsWith('.') && !/\.(json|md)$/.test(n.name) && n.name !== '.cursorrules' && n.name !== '.envrc') fs.mkdirSync(at);
        else writeFile(at, `${PERSONAL_SENTINEL}\n`);
      });
      const wd = a.environment.workingDirectory;
      assert.deepEqual(wd.findings.map((f) => `${f.directory}|${f.name}|${f.classification}`), [`<work-root>\\..|${n.name}|contamination`]);
      assert.equal(wd.isolation, 'CONTAMINATED');
      assert.equal(a.environment.workRoot.status, 'INVALID');
      assert.doesNotMatch(JSON.stringify(a), new RegExp(PERSONAL_SENTINEL), 'presence only; content never read');
    });
  }
});

test('R26 .git folder and .git file in an ancestor (RW-L07)', async () => {
  for (const kind of ['folder', 'file'] as const) {
    const { a } = await assess('r26-git', (host) => {
      const at = path.join(host('C:\\'), '.git');
      if (kind === 'folder') fs.mkdirSync(at);
      else writeFile(at, 'gitdir: elsewhere\n');
    });
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED', kind);
    assert.equal(a.environment.workRoot.status, 'INVALID', kind);
    assert.match(a.environment.workRoot.reason, /V8: .*Git work tree/, kind);
  }
});

test('R26 injected ReparsePoint attribute on an ancestor that lstat reports as a plain folder (RW-L09)', async () => {
  const { a, probe, drive } = await assess('r26-reparse', () => undefined, { paths: { 'C:\\Parent': REPARSE } });
  const r = a.environment.workRoot;
  assert.equal(r.status, 'INVALID');
  assert.match(r.reason, /^V7: An ancestor of the work root is a reparse point \(the probe reports the ReparsePoint attribute/);
  const parent = r.ancestors.find((x) => x.label === '<work-root>\\..')!;
  assert.equal(parent.reparse, 'reparse-point');
  assert.equal(parent.rights, 'NOT_EVALUATED', 'no access list evaluated for that path');
  assert.equal(r.rules.find((x) => x.id === 'V6')!.result, 'NOT_EVALUATED');
  // The probe was asked once (one tree, root to leaf) and inspected nothing below the reparse point.
  assert.equal(probe.securityCalls.length, 1);
  const req = probe.securityCalls[0]!;
  // The simulated drive's nodes (005B.2E: told apart from the physical fixture's nodes by the registry; on Windows both have drive letters).
  const simulated = req.nodes.filter((n) => n.path === 'C:\\' || classifyFixturePath(n.path, physicalFixtureRoots(), true).kind === 'simulated');
  assert.deepEqual(simulated.map((n) => n.path), ['C:\\', 'C:\\Parent', WR, `${WR}\\attempts`, `${WR}\\boardroom-work-root.json`]);
  const answer = securityFixture({ workRootPath: WR, paths: { 'C:\\Parent': REPARSE } })(req, drive.hostOf)!;
  req.nodes.forEach((n, j) => {
    if (n.path.toLowerCase().startsWith('c:\\parent\\')) assert.equal(answer.paths[j]!.error, 'skipped-unverified-parent', n.path);
  });
});

test('R26 attributes unreadable or the probe result missing for an ancestor: UNCERTAIN', async () => {
  for (const over of [{ attributes: null, sddl: null, error: 'attributes-unavailable' as const }, null]) {
    const { a } = await assess('r26-unread', () => undefined, { paths: { 'C:\\Parent': over } });
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN', JSON.stringify(over));
    assert.match(a.environment.workRoot.reason, /^V7: /);
  }
});

test('R26 G9 through the assessment: another principal may delete or replace an ancestor', async (t) => {
  await t.test('documented drive-root defaults on every ancestor: G9 passes and the work root can be ABSENT', async () => {
    const { a } = await assess('r26-g9-ok', () => undefined);
    const r = a.environment.workRoot;
    assert.equal(r.status, 'ABSENT', r.reason);
    assert.ok(r.ancestors.every((x) => x.rights === 'PASS'));
    assert.ok(r.ancestors.every((x) => x.owner === null || !/S-1-/.test(x.owner)), 'owners shown by class only');
  });

  await t.test('Users with DELETE, or Authenticated Users with Modify on the parent: INVALID (G9)', async () => {
    for (const ace of ['(A;;SD;;;BU)', '(A;ID;0x1301bf;;;AU)', '(A;;DT;;;WD)', '(A;;WO;;;AU)']) {
      const { a } = await assess('r26-g9-fail', () => undefined, { paths: { 'C:\\Parent': { sddl: `${SDDL_DRIVE_ROOT}${ace}` } } });
      assert.equal(a.environment.workRoot.status, 'INVALID', ace);
      assert.match(a.environment.workRoot.reason, /^G9: /, ace);
      assert.equal(a.environment.workRoot.confidentiality, 'NOT_PRIVATE');
    }
  });

  await t.test('an unreadable ancestor access list: UNCERTAIN, never PASS', async () => {
    const { a } = await assess('r26-g9-unread', () => undefined, { paths: { 'C:\\Parent': { sddl: null, error: 'acl-unavailable' } } });
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
    assert.equal(a.environment.workRoot.ancestors.find((x) => x.label === '<work-root>\\..')!.rights, 'UNCERTAIN');
  });
});

test('R26 an existing work root below a reparse-point ancestor is never listed or evaluated', async () => {
  const w = fakeWindows('r26-below');
  const drive = driveOf(w);
  buildWorkRoot(drive, WR);
  fs.writeFileSync(path.join(drive.hostOf(WR), 'unrelated.txt'), 'x');
  let listed = 0;
  const io = { ...drive, readdir: (p: string) => { listed += 1; return drive.readdir(p); } };
  const probe = mockProbe(() => null, null, securityFixture({ workRootPath: WR, paths: { 'C:\\Parent': REPARSE } }));
  const a = await assessReadiness(fakeOpts(w, { probe, workRootIo: io, workRootOverride: WR, workRootOwnershipEvidence: syntheticEvidence() }));
  assert.equal(a.environment.workRoot.status, 'INVALID');
  assert.equal(listed, 0, 'the work root is not listed');
  assert.equal(a.environment.workRoot.contractA, null);
  assert.equal(a.environment.workRoot.entryCount, null);
});

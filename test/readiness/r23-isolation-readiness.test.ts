/**
 * Assignment 004B.3, F-011: uncertain working-directory isolation must
 * prevent the highest readiness level, contamination stays blocked, and the
 * overall classification stays consistent with stage 3.
 *
 * The parent-folder scan is confined to the fixture with the isolationLstat
 * test hook (folders above the temporary directory belong to the machine
 * running the tests and are reported as absent), so results do not depend on
 * the developer's or Eric's own profile. Synthetic executables only.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness, classifyProvider, type ReadinessOptions } from '../../src/readiness/assess.ts';
import { applyInitialization } from '../../src/readiness/homes.ts';
import { stageTable } from '../../src/readiness/stages.ts';
import type { ProviderReport, ReadinessAssessment, WorkingDirectoryReport, WorkRootReport } from '../../src/readiness/types.ts';
import { ANTHROPIC_VALID, driveOf, fakeOpts, fakeWindows, installFakeClaudeNpm, mockProbe, readyOptions, withProcessRecorder, WORK_ROOT, writeFile } from './helpers.ts';
import { sha256Of } from './sha.ts';

type W = ReturnType<typeof fakeWindows>;

/** An ancestor name check of the work root that cannot be completed (EACCES): isolation UNCERTAIN. */
function uncertainIo(w: W) {
  const drive = driveOf(w);
  return { ...drive, lstat: (p: string): fs.Stats => (/[\\/]AGENTS\.md$/.test(p) ? (() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); })() : drive.lstat(p)) };
}

/**
 * Every offline prerequisite met except, possibly, isolation: verified
 * publisher (mock probe), approved identity (test hook), initialized home,
 * a Boardroom-shaped work root with synthetic ownership evidence (confined
 * fixture only), no blocking variable names for Claude.
 */
async function fullyPrepared(prefix: string, arrange: (w: W) => Partial<ReadinessOptions> | void = () => undefined): Promise<{ w: W; a: ReadinessAssessment; claude: ProviderReport; opts: ReadinessOptions }> {
  const w = fakeWindows(prefix);
  const exe = installFakeClaudeNpm(w);
  const base = readyOptions(w, exe, sha256Of(fs.readFileSync(exe)));
  applyInitialization((await assessReadiness(base)).initPlan);
  const extra = arrange(w) ?? {};
  const opts = { ...base, ...extra };
  const a = await assessReadiness(opts);
  return { w, a, opts, claude: a.providers.find((p) => p.provider === 'claude')! };
}

function assertPreconditionsMet(c: ProviderReport): void {
  assert.equal(c.executable.status, 'NATIVE_VERIFIED');
  assert.equal(c.executable.authorization.approval, 'MATCHES_APPROVED_IDENTITY');
  assert.equal(c.home.status, 'INITIALIZED');
  assert.equal(c.home.privacy.privacy, 'PRIVATE');
  assert.equal(c.billing.status, 'CLEAR');
}

function assertFixedRestrictions(c: ProviderReport): void {
  assert.equal(c.executable.authorization.executionAuthorized, false);
  assert.deepEqual(c.stages.slice(3).map((s) => s.status), ['NOT_VERIFIED', 'NOT_VERIFIED', 'NOT_AUTHORIZED']);
  assert.equal(c.authentication, 'NOT_VERIFIED');
  assert.equal(c.subscriptionEligibility, 'NOT_VERIFIED');
  assert.equal(c.billingBehaviour, 'NOT_VERIFIED');
  assert.equal(c.liveVerification, 'NOT_AUTHORIZED');
}

/** Invariant (F-011 item 4): the top level only with stages 1 to 3 complete offline, and stage 3 BLOCKED only with an overall BLOCKED. */
function assertConsistent(c: ProviderReport): void {
  const s123 = c.stages.slice(0, 3).map((s) => s.status);
  if (c.readiness === 'READY_FOR_PROVIDER_COMMAND_CHECKS') assert.deepEqual(s123, ['COMPLETE_OFFLINE', 'COMPLETE_OFFLINE', 'COMPLETE_OFFLINE']);
  if (s123.some((s) => s !== 'COMPLETE_OFFLINE')) assert.notEqual(c.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
  if (c.stages[2]!.status === 'BLOCKED') assert.equal(c.readiness, 'BLOCKED');
}

test('R23 uncertain isolation prevents the highest readiness level (F-011; 005B.2B work root)', async (t) => {
  await t.test('1. approved identity, initialized private home, verified work root and UNCERTAIN isolation: not READY', async () => {
    const { a, claude } = await fullyPrepared('r23-uncertain', (w) => ({ workRootIo: uncertainIo(w) }));
    const wd = a.environment.workingDirectory;
    assertPreconditionsMet(claude);
    assert.equal(wd.isolation, 'UNCERTAIN');
    assert.deepEqual(wd.findings.map((f) => `${f.name}:${f.classification}`), ['AGENTS.md:inaccessible']);
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN', 'an incomplete ancestor scan never verifies the work root');
    assert.equal(claude.readiness, 'PREREQUISITES_MISSING');
    assert.deepEqual(claude.missingPrerequisites, [
      'Verified runtime work root (now UNCERTAIN)',
      'Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a --work-root whose parent folders can all be inspected, Option B)',
    ]);
    assert.ok(claude.nextActions.some((n) => /UNCERTAIN/.test(n) && /separately authorized, narrowly scoped isolation diagnostic/.test(n)));
    assert.equal(claude.stages[2]!.status, 'INCOMPLETE');
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('2. CONTAMINATED isolation stays blocked from the highest level (and is BLOCKED, like stage 3)', async () => {
    const { a, claude } = await fullyPrepared('r23-contaminated', (w) => void writeFile(path.join(driveOf(w).hostOf('C:\\'), 'CLAUDE.md'), 'x\n'));
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED');
    assert.equal(a.environment.workRoot.status, 'INVALID');
    assert.equal(claude.readiness, 'BLOCKED');
    assert.equal(claude.stages[2]!.status, 'BLOCKED');
    assert.match(claude.readinessReason, /CONTAMINATED|V8/);
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('2b. UNCERTAIN and CONTAMINATED stay distinct classifications', async () => {
    const u = (await fullyPrepared('r23-distinct-u', (w) => ({ workRootIo: uncertainIo(w) }))).claude;
    const c = (await fullyPrepared('r23-distinct-c', (w) => void fs.mkdirSync(path.join(driveOf(w).hostOf('C:\\'), '.codex')))).claude;
    assert.equal(u.readiness, 'PREREQUISITES_MISSING');
    assert.equal(c.readiness, 'BLOCKED', '.codex above the work root is contamination');
  });

  await t.test('3. resolved offline isolation with every other prerequisite: READY, execution still not authorized', async () => {
    const { a, claude } = await fullyPrepared('r23-resolved');
    const wd = a.environment.workingDirectory;
    assertPreconditionsMet(claude);
    assert.equal(a.environment.workRoot.status, 'OK');
    assert.equal(a.environment.workRoot.ownershipEvidence, 'synthetic-test-only');
    assert.equal(wd.isolation, 'NO_CONTAMINATION_FOUND');
    assert.equal(claude.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
    assert.deepEqual(claude.missingPrerequisites, []);
    assert.match(claude.readinessReason, /grants no authority/);
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('4. classifier and stage 3 agree for every isolation state (same provider facts)', async () => {
    const { a, claude } = await fullyPrepared('r23-matrix');
    const base = a.environment.workingDirectory;
    const wr = a.environment.workRoot;
    const states: [WorkingDirectoryReport['isolation'], string, string][] = [
      ['NO_CONTAMINATION_FOUND', 'READY_FOR_PROVIDER_COMMAND_CHECKS', 'COMPLETE_OFFLINE'],
      ['UNCERTAIN', 'PREREQUISITES_MISSING', 'INCOMPLETE'],
      ['CONTAMINATED', 'BLOCKED', 'BLOCKED'],
    ];
    for (const [isolation, readiness, stage3] of states) {
      const wd: WorkingDirectoryReport = { ...base, isolation, isolationReason: `test ${isolation}` };
      const cls = classifyProvider(claude.executable, claude.home, claude.billing, wd, wr);
      const stages = stageTable(claude.executable, claude.home, wd, claude.billing, wr);
      assert.equal(cls.readiness, readiness, isolation);
      assert.equal(stages[2]!.status, stage3, isolation);
      assertConsistent({ ...claude, readiness: cls.readiness, stages });
    }
  });

  await t.test('4b. (I-1) classifier and stage 3 agree for every work-root status', async () => {
    const { a, claude } = await fullyPrepared('r23-wr-matrix');
    const wd = a.environment.workingDirectory;
    const base = a.environment.workRoot;
    const map: [WorkRootReport['status'], string, string][] = [
      ['OK', 'READY_FOR_PROVIDER_COMMAND_CHECKS', 'COMPLETE_OFFLINE'],
      ['NOT_CONFIGURED', 'PREREQUISITES_MISSING', 'INCOMPLETE'],
      ['ABSENT', 'PREREQUISITES_MISSING', 'INCOMPLETE'],
      ['UNCERTAIN', 'PREREQUISITES_MISSING', 'INCOMPLETE'],
      ['INCOMPLETE', 'BLOCKED', 'BLOCKED'],
      ['EXISTS_NOT_OWNED', 'BLOCKED', 'BLOCKED'],
      ['FOREIGN', 'BLOCKED', 'BLOCKED'],
      ['INVALID', 'BLOCKED', 'BLOCKED'],
    ];
    for (const [status, readiness, stage3] of map) {
      const wr: WorkRootReport = { ...base, status, reason: `test ${status}.` };
      const cls = classifyProvider(claude.executable, claude.home, claude.billing, wd, wr);
      const stages = stageTable(claude.executable, claude.home, wd, claude.billing, wr);
      assert.equal(cls.readiness, readiness, status);
      assert.equal(stages[2]!.status, stage3, status);
      if (status !== 'OK') assert.ok(cls.missing.some((m) => m.includes(`now ${status}`)), `${status} is listed`);
      assertConsistent({ ...claude, readiness: cls.readiness, stages });
    }
  });

  await t.test('6. (O-1) CONTAMINATED stays BLOCKED but still lists every other outstanding offline prerequisite', async () => {
    // Verified executable, no dedicated home, no approved identity, and an instruction file above the work root.
    const w = fakeWindows('r23-o1');
    const exe = installFakeClaudeNpm(w);
    writeFile(path.join(driveOf(w).hostOf('C:\\'), 'CLAUDE.md'), 'unrelated instructions\n');
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)), workRootOverride: WORK_ROOT }));
    const claude = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED');
    assert.equal(claude.executable.status, 'NATIVE_VERIFIED');
    assert.equal(claude.readiness, 'BLOCKED');
    assert.equal(claude.stages[2]!.status, 'BLOCKED');
    assert.match(claude.readinessReason, /INVALID/);
    assert.deepEqual(claude.missingPrerequisites, [
      'A usable runtime work root (now INVALID)',
      'A work root whose parent folders hold no instruction or configuration entries (now CONTAMINATED)',
      'Initialized dedicated home (CLAUDE_CONFIG_DIR)',
      'Approved execution identity (a separate, reviewed authorization; F-010)',
    ]);
    // Next actions: protective refusal; never advise changing personal files.
    const isolationAction = claude.nextActions.find((n) => /CONTAMINATED/.test(n))!;
    assert.match(isolationAction, /protective refusal/);
    assert.match(isolationAction, /do not need to change your own instruction or configuration files/);
    assert.match(isolationAction, /never reads, changes, moves or deletes/);
    assert.match(isolationAction, /Choose a --work-root/);
    const warning = 'Do not move the providers root (--root)';
    for (const n of claude.nextActions) {
      assert.doesNotMatch(n, /(remove|delete|move|rename|edit) (or move )?(the|these|your) (entries|files)/i, n);
      assert.doesNotMatch(n.split(warning).join(''), /--root/, 'choosing another root would also move the credential homes');
    }
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('7. (O-1) the classifier lists the same prerequisites with and without contamination, apart from isolation', async () => {
    const { a, claude } = await fullyPrepared('r23-o1-matrix');
    const base = a.environment.workingDirectory;
    const wr = a.environment.workRoot;
    // Remove the approval and the home so that other prerequisites are outstanding.
    const exec = { ...claude.executable, authorization: { ...claude.executable.authorization, approval: 'NO_APPROVED_IDENTITY' as const } };
    const home = { ...claude.home, status: 'ABSENT' as const };
    const clean = classifyProvider(exec, home, claude.billing, base, wr);
    const contaminated = classifyProvider(exec, home, claude.billing, { ...base, isolation: 'CONTAMINATED', isolationReason: 'test' }, wr);
    assert.equal(clean.readiness, 'PREREQUISITES_MISSING');
    assert.equal(contaminated.readiness, 'BLOCKED');
    assert.deepEqual(contaminated.missing.slice(1), clean.missing);
    assert.match(contaminated.missing[0]!, /now CONTAMINATED/);
  });

  await t.test('8. (RW-L26, 005B.2B) UNCERTAIN next actions never recommend --root as an isolation remedy; they name --work-root', async () => {
    // Verified executable, no dedicated home, no approved identity, and an ancestor name check above the work root
    // that cannot be completed.
    const w = fakeWindows('r23-ta1');
    const exe = installFakeClaudeNpm(w);
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)), workRootOverride: WORK_ROOT, workRootIo: uncertainIo(w) }));
    const claude = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(a.environment.workingDirectory.isolation, 'UNCERTAIN');
    assert.equal(claude.executable.status, 'NATIVE_VERIFIED');
    // UNCERTAIN still prevents the highest level.
    assert.equal(claude.readiness, 'PREREQUISITES_MISSING');
    assert.notEqual(claude.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
    assert.equal(claude.stages[2]!.status, 'INCOMPLETE');
    assert.deepEqual(claude.missingPrerequisites, [
      'Initialized dedicated home (CLAUDE_CONFIG_DIR)',
      'Verified runtime work root (now UNCERTAIN)',
      'Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a --work-root whose parent folders can all be inspected, Option B)',
      'Approved execution identity (a separate, reviewed authorization; F-010)',
    ]);
    for (const m of claude.missingPrerequisites) assert.doesNotMatch(m.replace(/--work-root/g, ''), /another root|--root/, m);
    const isolationActions = claude.nextActions.filter((n) => /isolation is UNCERTAIN/.test(n));
    assert.equal(isolationActions.length, 1);
    const isolationAction = isolationActions[0]!;
    assert.match(isolationAction, /separately authorized, narrowly scoped isolation diagnostic/);
    assert.match(isolationAction, /configuring --work-root with a runtime work root outside the user profile/);
    assert.match(isolationAction, /Option B/);
    assert.match(isolationAction, /Do not move the providers root \(--root\) for this/);
    // Inverted for --work-root (S2 makes it available); unchanged for --root: the only permitted
    // occurrence of --root in any next action is the explicit warning.
    assert.ok(claude.nextActions.some((n) => /--work-root/.test(n)), 'the next actions name --work-root');
    const warning = 'Do not move the providers root (--root)';
    for (const n of claude.nextActions) {
      assert.doesNotMatch(n.split(warning).join('').replace(/--work-root/g, ''), /--root/, n);
      assert.doesNotMatch(n, /choos(e|ing) (a|another) root/i, n);
    }
    assert.match(isolationAction, /never moves or changes personal provider folders/);
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('8b. (RW-L26) NOT_CONFIGURED: the next action names --work-root and warns against moving --root', async () => {
    const w = fakeWindows('r23-ta1-nc');
    const exe = installFakeClaudeNpm(w);
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)) }));
    const claude = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(a.environment.workRoot.status, 'NOT_CONFIGURED');
    const action = claude.nextActions.find((n) => /--work-root/.test(n))!;
    assert.match(action, /Configure the runtime work root/);
    assert.match(action, /no default location/);
    assert.match(action, /never creates it/);
    assert.match(action, /Do not move the providers root \(--root\) for this/);
    for (const n of claude.nextActions) assert.doesNotMatch(n.split('Do not move the providers root (--root)').join('').replace(/--work-root/g, ''), /--root/, n);
  });

  await t.test('5. no genuine provider command (or any process) is started', async () => {
    const { result, calls } = await withProcessRecorder(() => fullyPrepared('r23-noproc', (w) => ({ workRootIo: uncertainIo(w) })));
    assert.equal(calls.length, 0);
    assert.equal(result.claude.executable.candidates.every((c) => c.executed === false), true);
  });
});

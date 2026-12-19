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
import type { ProviderReport, ReadinessAssessment, WorkingDirectoryReport } from '../../src/readiness/types.ts';
import { ANTHROPIC_VALID, fakeOpts, fakeWindows, fixtureOnlyLstat, installFakeClaudeNpm, mockProbe, withProcessRecorder, writeFile } from './helpers.ts';
import { sha256Of } from './sha.ts';

type W = ReturnType<typeof fakeWindows>;

/**
 * Every offline prerequisite met except, possibly, isolation: verified
 * publisher (mock probe), approved identity (test hook), initialized home,
 * empty working directory, no blocking variable names for Claude.
 */
async function fullyPrepared(prefix: string, arrange: (w: W) => void = () => undefined): Promise<{ w: W; a: ReadinessAssessment; claude: ProviderReport; opts: ReadinessOptions }> {
  const w = fakeWindows(prefix);
  const exe = installFakeClaudeNpm(w);
  const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null));
  const isolationLstat = fixtureOnlyLstat(w);
  applyInitialization((await assessReadiness(fakeOpts(w, { probe, isolationLstat }))).initPlan);
  arrange(w);
  const approvedIdentities = [{ provider: 'claude' as const, sha256: sha256Of(fs.readFileSync(exe)), publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }];
  const opts = fakeOpts(w, { probe, isolationLstat, approvedIdentities });
  const a = await assessReadiness(opts);
  return { w, a, opts, claude: a.providers.find((p) => p.provider === 'claude')! };
}

function assertPreconditionsMet(c: ProviderReport, wd: WorkingDirectoryReport): void {
  assert.equal(c.executable.status, 'NATIVE_VERIFIED');
  assert.equal(c.executable.authorization.approval, 'MATCHES_APPROVED_IDENTITY');
  assert.equal(c.home.status, 'INITIALIZED');
  assert.equal(wd.status, 'EMPTY');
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

test('R23 uncertain isolation prevents the highest readiness level (F-011)', async (t) => {
  await t.test('1. approved identity, initialized home, empty working directory, clear billing names and UNCERTAIN isolation: not READY', async () => {
    const { a, claude } = await fullyPrepared('r23-uncertain', (w) => fs.mkdirSync(path.join(w.profile, '.claude')));
    const wd = a.environment.workingDirectory;
    assertPreconditionsMet(claude, wd);
    assert.equal(wd.isolation, 'UNCERTAIN');
    assert.deepEqual(wd.findings.map((f) => `${f.name}:${f.classification}`), ['.claude:personal-home'], 'personal folder still classified as personal-home, not contamination');
    assert.equal(claude.readiness, 'PREREQUISITES_MISSING');
    assert.deepEqual(claude.missingPrerequisites, ['Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a separate runtime work root, Option B)']);
    assert.ok(claude.nextActions.some((n) => /UNCERTAIN/.test(n) && /separately authorized, narrowly scoped isolation diagnostic/.test(n)));
    assert.equal(claude.stages[2]!.status, 'INCOMPLETE');
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('2. CONTAMINATED isolation stays blocked from the highest level (and is BLOCKED, like stage 3)', async () => {
    const { a, claude } = await fullyPrepared('r23-contaminated', (w) => writeFile(path.join(w.localAppData, 'CLAUDE.md'), 'x\n'));
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED');
    assert.equal(claude.readiness, 'BLOCKED');
    assert.equal(claude.stages[2]!.status, 'BLOCKED');
    assert.match(claude.readinessReason, /CONTAMINATED/);
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('2b. UNCERTAIN and CONTAMINATED stay distinct classifications', async () => {
    const u = (await fullyPrepared('r23-distinct-u', (w) => fs.mkdirSync(path.join(w.profile, '.codex')))).claude;
    const c = (await fullyPrepared('r23-distinct-c', (w) => fs.mkdirSync(path.join(w.localAppData, '.codex')))).claude;
    assert.equal(u.readiness, 'PREREQUISITES_MISSING');
    assert.equal(c.readiness, 'BLOCKED', '.codex outside the profile itself is contamination');
  });

  await t.test('3. resolved offline isolation with every other prerequisite: READY, execution still not authorized', async () => {
    const { a, claude } = await fullyPrepared('r23-resolved');
    const wd = a.environment.workingDirectory;
    assertPreconditionsMet(claude, wd);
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
    const states: [WorkingDirectoryReport['isolation'], string, string][] = [
      ['NO_CONTAMINATION_FOUND', 'READY_FOR_PROVIDER_COMMAND_CHECKS', 'COMPLETE_OFFLINE'],
      ['UNCERTAIN', 'PREREQUISITES_MISSING', 'INCOMPLETE'],
      ['CONTAMINATED', 'BLOCKED', 'BLOCKED'],
    ];
    for (const [isolation, readiness, stage3] of states) {
      const wd: WorkingDirectoryReport = { ...base, isolation, isolationReason: `test ${isolation}` };
      const cls = classifyProvider(claude.executable, claude.home, claude.billing, wd);
      const stages = stageTable(claude.executable, claude.home, wd, claude.billing);
      assert.equal(cls.readiness, readiness, isolation);
      assert.equal(stages[2]!.status, stage3, isolation);
      assertConsistent({ ...claude, readiness: cls.readiness, stages });
    }
  });

  await t.test('6. (O-1, 004B.6) CONTAMINATED stays BLOCKED but still lists every other outstanding offline prerequisite', async () => {
    // Windows readiness run 1 shape: verified executable, no dedicated home, no approved
    // identity, and an instruction file in the user profile above the working directory.
    const w = fakeWindows('r23-o1');
    const exe = installFakeClaudeNpm(w);
    writeFile(path.join(w.profile, 'CLAUDE.md'), 'personal instructions\n');
    fs.mkdirSync(path.join(w.profile, '.claude'));
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)), isolationLstat: fixtureOnlyLstat(w) }));
    const claude = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(a.environment.workingDirectory.isolation, 'CONTAMINATED');
    assert.equal(claude.executable.status, 'NATIVE_VERIFIED');
    assert.equal(claude.readiness, 'BLOCKED');
    assert.equal(claude.stages[2]!.status, 'BLOCKED');
    assert.match(claude.readinessReason, /CONTAMINATED/);
    assert.deepEqual(claude.missingPrerequisites, [
      'A working directory whose parent folders hold no instruction or configuration entries (now CONTAMINATED)',
      'Initialized dedicated home (CLAUDE_CONFIG_DIR)',
      'Empty Boardroom working directory',
      'Approved execution identity (a separate, reviewed authorization; F-010)',
    ]);
    // Next actions: protective refusal; never advise changing personal files or applying initialization now.
    const isolationAction = claude.nextActions.find((n) => /CONTAMINATED/.test(n))!;
    assert.match(isolationAction, /protective refusal/);
    assert.match(isolationAction, /do not need to change your own instruction or configuration files/);
    assert.match(isolationAction, /never reads, changes, moves or deletes/);
    for (const n of claude.nextActions) {
      assert.doesNotMatch(n, /(remove|delete|move|rename|edit) (or move )?(the|these|your) (entries|files)/i, n);
      assert.doesNotMatch(n, /--root/, 'choosing another root would also move the credential homes');
    }
    assert.ok(claude.nextActions.some((n) => /Do not apply initialization \(--init --apply\) until the working-directory location is resolved/.test(n)));
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('7. (O-1) the classifier lists the same prerequisites with and without contamination, apart from isolation', async () => {
    const { a, claude } = await fullyPrepared('r23-o1-matrix');
    const base = a.environment.workingDirectory;
    // Remove the approval and the home so that other prerequisites are outstanding.
    const exec = { ...claude.executable, authorization: { ...claude.executable.authorization, approval: 'NO_APPROVED_IDENTITY' as const } };
    const home = { ...claude.home, status: 'ABSENT' as const };
    const clean = classifyProvider(exec, home, claude.billing, base);
    const contaminated = classifyProvider(exec, home, claude.billing, { ...base, isolation: 'CONTAMINATED', isolationReason: 'test' });
    assert.equal(clean.readiness, 'PREREQUISITES_MISSING');
    assert.equal(contaminated.readiness, 'BLOCKED');
    assert.deepEqual(contaminated.missing.slice(1), clean.missing);
    assert.match(contaminated.missing[0]!, /now CONTAMINATED/);
  });

  await t.test('8. (RW-L26, 005B.1 TA-1) UNCERTAIN next actions never recommend --root as an isolation remedy; they name the separate runtime work root', async () => {
    // Fixture in the style of subtest 6: verified executable, no dedicated home, no approved
    // identity, and only a personal provider folder (no instruction file) in the user profile.
    const w = fakeWindows('r23-ta1');
    const exe = installFakeClaudeNpm(w);
    fs.mkdirSync(path.join(w.profile, '.claude'));
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)), isolationLstat: fixtureOnlyLstat(w) }));
    const claude = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(a.environment.workingDirectory.isolation, 'UNCERTAIN');
    assert.equal(claude.executable.status, 'NATIVE_VERIFIED');
    // UNCERTAIN still prevents the highest level; classification and prerequisite order unchanged.
    assert.equal(claude.readiness, 'PREREQUISITES_MISSING');
    assert.notEqual(claude.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
    assert.equal(claude.stages[2]!.status, 'INCOMPLETE');
    assert.deepEqual(claude.missingPrerequisites, [
      'Initialized dedicated home (CLAUDE_CONFIG_DIR)',
      'Empty Boardroom working directory',
      'Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a separate runtime work root, Option B)',
      'Approved execution identity (a separate, reviewed authorization; F-010)',
    ]);
    for (const m of claude.missingPrerequisites) assert.doesNotMatch(m, /another root|--root/, m);
    const isolationActions = claude.nextActions.filter((n) => /UNCERTAIN/.test(n));
    assert.equal(isolationActions.length, 1);
    const isolationAction = isolationActions[0]!;
    assert.match(isolationAction, /separately authorized, narrowly scoped isolation diagnostic/);
    assert.match(isolationAction, /separately configured runtime work root outside the user profile/);
    assert.match(isolationAction, /Option B/);
    assert.match(isolationAction, /Do not move the providers root \(--root\) for this/);
    // The only permitted occurrence of --root in any next action is that explicit warning.
    const warning = 'Do not move the providers root (--root)';
    for (const n of claude.nextActions) {
      assert.doesNotMatch(n.split(warning).join(''), /--root/, n);
      assert.doesNotMatch(n, /choos(e|ing) (a|another) root/i, n);
      // --work-root is not implemented yet (step S2); nothing may present it as available.
      assert.doesNotMatch(n, /--work-root/, n);
    }
    assert.match(isolationAction, /never moves or changes personal provider folders/);
    assertFixedRestrictions(claude);
    assertConsistent(claude);
  });

  await t.test('5. no genuine provider command (or any process) is started', async () => {
    const { result, calls } = await withProcessRecorder(() => fullyPrepared('r23-noproc', (w) => fs.mkdirSync(path.join(w.profile, '.claude'))));
    assert.equal(calls.length, 0);
    assert.equal(result.claude.executable.candidates.every((c) => c.executed === false), true);
  });
});

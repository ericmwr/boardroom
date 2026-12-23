/**
 * S3 suite s42 (Assignment 008A): the approved 4C corrections of the S3
 * native suite, checked in the cloud. Nothing native runs: pure decisions,
 * synthetic SDDL, scripted W24 ports and source inspection only.
 *
 *   4C-1, 4C-2  `empty-dacl` and `no-user-entry` are never created natively;
 *               their evaluator verdicts stay covered by simulation; the one
 *               native W10 read-back is kept as history.
 *   4C-3        structural cleanability screen of every native descriptor
 *               (effective rights, explicit denies, owner rights, parent
 *               rights). A structural screen, never removal evidence.
 *   4C-4 (P-b)  W12 part a and W14 are simulation-only; W24 is the only
 *               declared preservation and runs last; its claims are credited
 *               one by one, only when observed; exit 6 keeps its meaning.
 *   Recurrence  a descriptor that fails the screen cannot enter the native
 *               set silently: the cloud suite fails and the descriptor guard
 *               refuses it before any helper starts.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateContractA } from '../../src/readiness/sddl.ts';
import { TEST_DESCRIPTORS } from '../../src/workroot/helper-native.ts';
import { listInventory, markDeclared, orderStageD, preservationPlanProblem, STAGE_CASES, stopReason } from '../../tools/native-s3/run.ts';
import { STAGE_D_HELPER_CASES } from '../native-s3/cases/stage-d-helper.ts';
import { STAGE_D_LAST_CASE, STAGE_D_ROUTINE_CASES } from '../native-s3/cases/stage-d-routine.ts';
import { INVENTORY, inventoryCounts } from '../native-s3/inventory.ts';
import type { NativeCase } from '../native-s3/support/case.ts';
import { CLEANABILITY_EVIDENCE_CLASS, expandFileMask, nativeCreationProblem, REQUIRED_RIGHTS, SCREEN_USER, screenCleanability, screenDescriptor, screenNativeDescriptors } from '../native-s3/support/cleanability.ts';
import { type BaseAccount, decideCompletion, type InventoryResult, reconcileInventory } from '../native-s3/support/completion.ts';
import { activateDescriptorPolicy, guardDescriptor, resetDescriptorPolicy, STAGE_DESCRIPTORS } from '../native-s3/support/descriptor-guard.ts';
import { descriptor, DESCRIPTORS, type DescriptorName, NATIVE_DESCRIPTORS, syntheticSddl } from '../native-s3/support/descriptors.ts';
import { type AssertionRecord, type CaseRecord, emptyAccounting, type LeftItem } from '../native-s3/support/evidence.ts';
import { evaluateGate, NATIVE_COMMAND, NATIVE_SCRIPT, type NativeAuthorization } from '../native-s3/support/gate.ts';
import { testVariantLauncher } from '../native-s3/support/native-env.ts';
import { CLAIM_PREFIX, claimAssertion, creditW24Claims, type HelperObservation, runW24Scenario, type TxView, W24_CLAIM_WORDING, type W24Point, type W24Setup, withdrawUnsettledClaims } from '../native-s3/support/w24-evidence.ts';
import { TOKEN, USER } from './support/native-fixture-ports.ts';
import { readSourceText } from './support/source-text.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const U = SCREEN_USER;
const PRIVATE_PARENT = syntheticSddl('private', U);
const screen = (sddl: string, parent = PRIVATE_PARENT) => screenCleanability(sddl, parent, U);
const src = (...parts: string[]): string => readSourceText(path.join(REPO, ...parts));

function stageDAuth(): NativeAuthorization {
  const fp = '0123456789abcdef';
  const g = evaluateGate({ platform: 'win32', argv: ['--stage', 'D', `--confirm-native-run=${fp}`, `--e2ii-approved=${fp}`], env: { npm_lifecycle_event: NATIVE_SCRIPT, npm_lifecycle_script: NATIVE_COMMAND }, fingerprint: fp, stageCPassed: () => ({ ok: true }), testHelper: { sha256Prefix: '1111222233334444', pinMatches: true } });
  assert.ok(g.ok && !g.list);
  return g.auth;
}

// ---------------------------------------------------------------- 4C-1, 4C-2: excluded native descriptors

test('4C-1/4C-2 the native set is exactly five descriptors; empty-dacl and no-user-entry are simulation-only, null-dacl stays excluded', () => {
  assert.deepEqual([...NATIVE_DESCRIPTORS], ['private', 'extra-users-read', 'not-protected', 'deny-user-ea', 'owner-rights']);
  assert.deepEqual(DESCRIPTORS.filter((d) => d.native === 'simulation-only').map((d) => d.name), ['empty-dacl', 'no-user-entry']);
  assert.deepEqual(DESCRIPTORS.filter((d) => d.native === 'excluded').map((d) => d.name), ['null-dacl']);
  assert.deepEqual([...STAGE_DESCRIPTORS.D], [...NATIVE_DESCRIPTORS]);
  // The binary still knows all eight names (unchanged, pinned); the suite's own policy is what retires them.
  assert.equal(TEST_DESCRIPTORS.length, 8);
});

test('4C-1/4C-2 no launcher, stage policy or gate option creates a retired descriptor', () => {
  resetDescriptorPolicy();
  try {
    activateDescriptorPolicy(stageDAuth());
    for (const d of ['empty-dacl', 'no-user-entry'] as const) {
      assert.throws(() => guardDescriptor(d), /stage D may not create the .* descriptor .*nothing was started/, d);
      assert.throws(() => testVariantLauncher('C:\\x', d as never, 'none'), /retired from native creation \(008A, 4C-1 and 4C-2/, d);
      assert.match(nativeCreationProblem(d) ?? '', /retired from native creation/);
    }
    assert.throws(() => testVariantLauncher('C:\\x', 'null-dacl' as never, 'none'), /excluded from native execution \(A-025-03\)/);
    for (const d of NATIVE_DESCRIPTORS) guardDescriptor(d);
  } finally {
    resetDescriptorPolicy();
  }
  const fp = '0123456789abcdef';
  for (const o of ['--with-empty-dacl', '--empty-dacl', '--include-no-user-entry', '--allow-uncleanable', '--skip-cleanability']) {
    const g = evaluateGate({ platform: 'win32', argv: ['--stage', 'D', `--confirm-native-run=${fp}`, `--e2ii-approved=${fp}`, o], env: { npm_lifecycle_event: NATIVE_SCRIPT, npm_lifecycle_script: NATIVE_COMMAND }, fingerprint: fp, stageCPassed: () => ({ ok: true }), testHelper: { sha256Prefix: '1111222233334444', pinMatches: true } });
    assert.ok(!g.ok && /unknown option/.test(g.reason), o);
  }
});

test('4C-1/4C-2 no native case, child or runner source names a retired descriptor or a retired fault for creation', () => {
  const dirs = [['test', 'native-s3', 'cases'], ['test', 'native-s3', 'children']];
  const files = [...dirs.flatMap((d) => fs.readdirSync(path.join(REPO, ...d)).map((f) => [...d, f])), ['tools', 'native-s3', 'run.ts']];
  assert.ok(files.length >= 8);
  for (const f of files) {
    const text = src(...f);
    assert.doesNotMatch(text, /['"`](empty-dacl|no-user-entry|null-dacl)['"`]/, `${f.join('/')}: a retired descriptor literal`);
    assert.doesNotMatch(text, /['"`](exit-after-create|bad-output)['"`]/, `${f.join('/')}: a fault moved to simulation`);
  }
  assert.doesNotMatch(src('test', 'native-s3', 'cases', 'stage-d-helper.ts'), /id: 'S3-W10'/);
  assert.doesNotMatch(src('test', 'native-s3', 'cases', 'stage-d-routine.ts'), /id: 'S3-W14'|w12a/);
});

// ---------------------------------------------------------------- preserved simulated evaluator coverage

test('4C-1/4C-2 the evaluator verdicts of the retired descriptors stay covered by simulation, with the table unchanged', () => {
  for (const [name, expected] of [['empty-dacl', ['NOT_MET', 'PRIVATE', 'NOT_USABLE']], ['no-user-entry', ['NOT_MET', 'PRIVATE', 'NOT_USABLE']], ['null-dacl', ['NOT_MET', 'NOT_PRIVATE', 'NOT_EVALUATED']]] as const) {
    const spec = descriptor(name);
    assert.deepEqual([spec.contractA, spec.confidentiality, spec.usability], expected, `${name}: table expectation kept`);
    const r = evaluateContractA(syntheticSddl(name, USER), { token: TOKEN });
    assert.deepEqual([r.outcome, r.confidentiality, r.usability], expected, `${name}: evaluator verdict on the synthetic form`);
  }
  // The two verdicts are distinct evaluator paths (no entries versus no user entry); neither stands in for the other.
  assert.notEqual(syntheticSddl('empty-dacl', USER), syntheticSddl('no-user-entry', USER));
  for (const id of ['S3-W10', 'S3-W11']) assert.ok(INVENTORY.find((r) => r.id === id)!.simulated.includes('S3-L25'), `${id} names its simulated coverage`);
});

test('4C-1 the historical W10 read-back is preserved as history only, and its removal is never credited', () => {
  const w10 = INVENTORY.find((r) => r.id === 'S3-W10')!;
  assert.deepEqual([w10.stage, w10.cls, w10.requirement], ['-', 'none', 'simulation-only']);
  assert.match(w10.historicalNative ?? '', /Stage D Run 2 \(fingerprint eb87528b14a1811e/);
  assert.match(w10.historicalNative ?? '', /NOT_MET, confidentiality PRIVATE, usability NOT_USABLE/);
  assert.match(w10.historicalNative ?? '', /created-unverifiable \(win32 5\)/);
  assert.match(w10.historicalNative ?? '', /never removed the folder/);
  assert.match(w10.expected, /Removal is never credited/);
  assert.match(descriptor('empty-dacl').nativeHistory ?? '', /its removal was never observed by the suite/);
  assert.deepEqual(INVENTORY.filter((r) => r.historicalNative !== undefined).map((r) => r.id), ['S3-W10']);
  assert.match(listInventory(), /Historical native observation \(never gate evidence for another fingerprint\): S3-W10:/);
  // No text of the suite claims a removal "through the base's delete-child right" any more (F-3F4C-2).
  for (const f of [['test', 'native-s3', 'inventory.ts'], ['test', 'native-s3', 'cases', 'stage-d-helper.ts']]) assert.doesNotMatch(src(...f), /delete-child right/, f.join('/'));
});

// ---------------------------------------------------------------- 4C-3: structural cleanability

test('4C-3 every native descriptor passes the structural screen, automatically, and the retired ones fail it', () => {
  const native = screenNativeDescriptors();
  assert.deepEqual(native.map((x) => x.name), [...NATIVE_DESCRIPTORS], 'every native descriptor is screened; none is skipped');
  for (const { name, result } of native) {
    assert.deepEqual([result.cleanable, result.missing, result.refusals], [true, [], []], name);
    assert.equal(nativeCreationProblem(name), null, name);
    assert.equal(result.evidenceClass, CLEANABILITY_EVIDENCE_CLASS);
  }
  // Section 14.5 of the investigation record.
  const expected: Record<Exclude<DescriptorName, 'null-dacl'>, boolean> = { private: true, 'extra-users-read': true, 'not-protected': true, 'deny-user-ea': true, 'owner-rights': true, 'empty-dacl': false, 'no-user-entry': false };
  for (const [name, ok] of Object.entries(expected)) assert.equal(screenDescriptor(name as DescriptorName).cleanable, ok, name);
  for (const d of ['empty-dacl', 'no-user-entry'] as const) {
    const r = screenDescriptor(d);
    assert.deepEqual(r.missing, ['SYNCHRONIZE'], `${d}: the owner keeps read-control implicitly and the parent supplies attributes and delete, but nothing supplies SYNCHRONIZE`);
  }
  const nul = screenDescriptor('null-dacl');
  assert.equal(nul.cleanable, false);
  assert.match(nul.refusals.join(' '), /null DACL is never screened/);
});

test('4C-3 effective rights are computed: text, groups, Administrators and inherit-only entries never count as access', () => {
  assert.equal(screen(`O:${U}D:PAI(A;OICI;FA;;;${U})`).cleanable, true);
  assert.equal(screen(`O:${U}D:PAI(A;;GA;;;${U})`).cleanable, true, 'generic all maps to full file access');
  for (const [what, sddl] of [
    ['Users only', `O:${U}D:PAI(A;OICI;FA;;;BU)`],
    ['Everyone only', `O:${U}D:PAI(A;OICI;FA;;;WD)`],
    ['Authenticated Users only', `O:${U}D:PAI(A;OICI;FA;;;AU)`],
    ['Administrators and SYSTEM only', `O:${U}D:PAI(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)`],
    ['inherit-only user entry', `O:${U}D:PAI(A;OICIIO;FA;;;${U})`],
    ['another user', `O:${U}D:PAI(A;OICI;FA;;;S-1-5-21-1-2-3-1002)`],
  ] as const) {
    const r = screen(sddl);
    assert.equal(r.cleanable, false, what);
    assert.ok(r.missing.includes('SYNCHRONIZE'), `${what}: SYNCHRONIZE is not available`);
  }
});

test('4C-3 explicit denies remove rights whatever their principal and position, including through generic mappings', () => {
  const full = `(A;OICI;FA;;;${U})`;
  assert.equal(screen(`O:${U}D:PAI(D;;0x10;;;${U})${full}`).cleanable, true, 'a deny of write-EA only leaves every required right');
  for (const [what, deny, missing] of [
    ['SYNCHRONIZE to the user', `(D;;0x100000;;;${U})`, 'SYNCHRONIZE'],
    ['SYNCHRONIZE to Everyone', '(D;;0x100000;;;WD)', 'SYNCHRONIZE'],
    ['SYNCHRONIZE to Users, listed after the allow', '', 'SYNCHRONIZE'],
    ['generic write to Authenticated Users', '(D;;GW;;;AU)', 'SYNCHRONIZE'],
    ['generic read to Interactive', '(D;;GR;;;IU)', 'SYNCHRONIZE'],
    ['read-control to an unknown principal', '(D;;RC;;;S-1-5-21-9-9-9-500)', 'READ_CONTROL'],
    ['delete to the user (the parent may not override an explicit deny)', `(D;;SD;;;${U})`, 'DELETE'],
    ['read-attributes to Administrators (deny-only groups still deny)', '(D;;0x80;;;BA)', 'FILE_READ_ATTRIBUTES'],
  ] as const) {
    const sddl = what.includes('listed after') ? `O:${U}D:PAI${full}(D;;0x100000;;;BU)` : `O:${U}D:PAI${deny}${full}`;
    const r = screen(sddl);
    assert.equal(r.cleanable, false, what);
    assert.ok(r.missing.includes(missing), `${what}: ${missing} missing (got ${r.missing.join(',')})`);
  }
});

test('4C-3 owner rights: implicit read-control only without an OWNER RIGHTS entry, and only for an owner that is the user', () => {
  // No OWNER RIGHTS entry: the owner keeps READ_CONTROL implicitly, but never SYNCHRONIZE.
  assert.deepEqual(screen(`O:${U}D:PAI`).missing, ['SYNCHRONIZE']);
  // An OWNER RIGHTS entry replaces the implicit rights by exactly what it grants.
  const narrow = screen(`O:${U}D:PAI(A;;0x80;;;OW)`);
  assert.equal(narrow.cleanable, false);
  assert.deepEqual(narrow.missing, ['READ_CONTROL', 'SYNCHRONIZE'], 'the implicit read-control is gone');
  // OWNER RIGHTS granting read access counts for the owner; delete then comes from the private parent.
  const viaOw = screen(`O:${U}D:PAI(A;;0x1200a9;;;OW)`);
  assert.equal(viaOw.cleanable, true);
  assert.deepEqual(viaOw.sources, { READ_CONTROL: 'object', SYNCHRONIZE: 'object', FILE_READ_ATTRIBUTES: 'object', DELETE: 'parent' });
  // The same entry is worth nothing when the owner is someone else.
  assert.equal(screen(`O:BAD:PAI(A;;0x1200a9;;;OW)`).cleanable, false);
  assert.equal(screen(`O:BAD:PAI`).missing.includes('READ_CONTROL'), true, 'no implicit right for a non-owner');
  // A deny to OWNER RIGHTS removes the owner's rights too.
  assert.equal(screen(`O:${U}D:PAI(D;;0x100000;;;OW)(A;OICI;FA;;;${U})`).cleanable, false);
  // The native owner-rights variant keeps the user's own full entry, which is what makes it cleanable.
  assert.deepEqual(screenDescriptor('owner-rights').sources, { READ_CONTROL: 'object', SYNCHRONIZE: 'object', FILE_READ_ATTRIBUTES: 'object', DELETE: 'object' });
});

test('4C-3 parent rights: stated assumption checked; only attributes and delete may come from the parent; unprotected descriptors inherit', () => {
  // Unprotected with no own entries: the private base's inheritable user entry applies.
  assert.equal(screen(`O:${U}D:AI`).cleanable, true);
  // Protected with no entries: nothing is inherited.
  assert.equal(screen(`O:${U}D:PAI`).cleanable, false);
  // A parent that is not the private base is refused, never guessed.
  for (const [what, parent, re] of [
    ['unprotected parent', `O:${U}D:AI(A;OICI;FA;;;${U})`, /assumed protected/],
    ['parent owned by another principal', `O:BAD:PAI(A;OICI;FA;;;${U})`, /assumed to be owned by the current user/],
    ['null-DACL parent', `O:${U}D:NO_ACCESS_CONTROL`, /parent: a null DACL/],
    ['unparseable parent', 'not sddl', /parent: the strict parser refused/],
  ] as const) {
    const r = screen(`O:${U}D:PAI(A;OICI;FA;;;${U})`, parent);
    assert.equal(r.cleanable, false, what);
    assert.match(r.refusals.join(' '), re, what);
  }
  // A parent without delete-child or list rights supplies nothing.
  const weakParent = `O:${U}D:PAI(A;OICI;0x100080;;;${U})`;
  assert.deepEqual(screen(`O:${U}D:PAI(A;;0x120000;;;${U})`, weakParent).missing, ['FILE_READ_ATTRIBUTES', 'DELETE']);
  assert.equal(screen(`O:${U}D:PAI(A;;0x120000;;;${U})`).cleanable, true, 'the private base supplies both');
  // A parent deny is inherited by an unprotected child.
  assert.equal(screen(`O:${U}D:AI(A;OICI;FA;;;${U})`, `O:${U}D:PAI(D;OICI;0x100000;;;WD)(A;OICI;FA;;;${U})`).cleanable, false);
});

test('4C-3 unknown effects fail the screen; the mask expansion refuses what it does not understand', () => {
  for (const [what, sddl] of [
    ['object entry', `O:${U}D:PAI(OA;;FA;00000000-0000-0000-0000-000000000000;;${U})(A;OICI;FA;;;${U})`],
    ['callback entry type', `O:${U}D:PAI(XA;;FA;;;${U})(A;OICI;FA;;;${U})`],
    ['maximum allowed', `O:${U}D:PAI(A;;0x2000000;;;${U})(A;OICI;FA;;;${U})`],
    ['unparseable text', `O:${U}D:PAI(A;OICI;FA;;;${U}`],
    ['no access list part', `O:${U}`],
  ] as const) {
    const r = screen(sddl);
    assert.equal(r.cleanable, false, what);
    assert.ok(r.refusals.length > 0, `${what}: refused with a reason`);
  }
  assert.equal(expandFileMask(0x10000000), 0x1f01ff);
  assert.equal(expandFileMask(0x80000000), 0x120089);
  assert.equal(expandFileMask(0x40000000), 0x120116);
  assert.equal(expandFileMask(0x2000000), null);
  assert.equal(expandFileMask(0x1000000), null);
  assert.equal(expandFileMask(0x00200000), null, 'an undefined bit');
  assert.deepEqual(REQUIRED_RIGHTS.map((r) => [r.name, r.mask]), [['READ_CONTROL', 0x20000], ['SYNCHRONIZE', 0x100000], ['FILE_READ_ATTRIBUTES', 0x80], ['DELETE', 0x10000]]);
});

test('4C-3 the screen is a pure structural derivation and is labelled as never being removal evidence', () => {
  const text = src('test', 'native-s3', 'support', 'cleanability.ts');
  assert.doesNotMatch(text, /from 'node:|process\.env|child_process|import\(/, 'no file system, process or environment access');
  assert.match(CLEANABILITY_EVIDENCE_CLASS, /structural screen of synthetic descriptors/);
  assert.match(CLEANABILITY_EVIDENCE_CLASS, /never Windows removal evidence/);
  assert.match(text, /It is NOT Windows removal evidence/);
  // No native row text presents the screen as an observed removal.
  assert.match(INVENTORY.find((r) => r.id === 'S3-W11')!.expected, /removal is observed by the run, never assumed/);
});

// ---------------------------------------------------------------- recurrence prevention

test('recurrence: a descriptor that fails the screen cannot be made native without the guard and this suite refusing it', () => {
  const table = DESCRIPTORS as unknown as { name: string; native: string }[];
  const empty = table.find((d) => d.name === 'empty-dacl')!;
  const noUser = table.find((d) => d.name === 'no-user-entry')!;
  const saved = [empty.native, noUser.native];
  resetDescriptorPolicy();
  try {
    // Simulate the mistake this assignment must prevent: someone marks the known inaccessible descriptors as native again.
    empty.native = 'included';
    noUser.native = 'included';
    for (const d of ['empty-dacl', 'no-user-entry'] as const) {
      assert.match(nativeCreationProblem(d) ?? '', /fails the structural cleanability screen .*would lack SYNCHRONIZE.*may not be created natively/, d);
      assert.equal(screenDescriptor(d).cleanable, false);
    }
    activateDescriptorPolicy(stageDAuth());
    // Even a stage policy that listed them (NATIVE_DESCRIPTORS is computed once, so the guard's own check is what refuses here).
    for (const d of ['empty-dacl', 'no-user-entry'] as const) assert.throws(() => guardDescriptor(d), /nothing was started/, d);
  } finally {
    empty.native = saved[0]!;
    noUser.native = saved[1]!;
    resetDescriptorPolicy();
  }
  assert.match(nativeCreationProblem('no-such-descriptor') ?? '', /unknown descriptor/);
  // The guard consults the screen on every start (source check), after the stage policy.
  const guard = src('test', 'native-s3', 'support', 'descriptor-guard.ts');
  assert.match(guard, /nativeCreationProblem\(descriptor\)/);
  assert.match(src('test', 'native-s3', 'support', 'native-env.ts'), /guardDescriptor\(descriptor\)/);
  // Every native descriptor has a synthetic form the strict parser accepts (a new one without it fails here).
  for (const d of NATIVE_DESCRIPTORS) assert.deepEqual(screenDescriptor(d).refusals, [], d);
});

test('recurrence: no permission repair, ownership change, adoption or new native binary was introduced', () => {
  const suite = [...fs.readdirSync(path.join(REPO, 'test', 'native-s3', 'support')).map((f) => ['test', 'native-s3', 'support', f]), ...fs.readdirSync(path.join(REPO, 'test', 'native-s3', 'cases')).map((f) => ['test', 'native-s3', 'cases', f]), ['tools', 'native-s3', 'run.ts']];
  for (const f of suite) {
    const text = src(...f);
    assert.doesNotMatch(text, /icacls|takeown|Set-Acl|SetNamedSecurityInfo|SetSecurityInfo|chmodSync|chownSync|rmSync\(/i, `${f.join('/')}: no permission, ownership or recursive operation`);
  }
  // The one-time recovery tooling stays separate: the native suite never imports it.
  // (The tool's name is assembled here so that this file is not itself counted as a user of it by s40.)
  const recoveryTool = new RegExp(['recovery', 'w10'].join('-'));
  for (const f of suite) assert.doesNotMatch(src(...f), recoveryTool, f.join('/'));
  assert.deepEqual(fs.readdirSync(path.join(REPO, 'native')).sort(), ['win-job-launcher', 'win-workroot-helper'], 'no new native binary project');
});

// ---------------------------------------------------------------- remaining W11 variants

test('4C-2 S3-W11 creates exactly deny-user-ea and owner-rights and reports no-user-entry as excluded', () => {
  const helper = src('test', 'native-s3', 'cases', 'stage-d-helper.ts');
  const w11 = helper.slice(helper.indexOf("id: 'S3-W11'"), helper.indexOf("id: 'S3-W16'"));
  assert.match(w11, /\[\['w11d', 'deny-user-ea'\], \['w11o', 'owner-rights'\]\] as const/);
  assert.doesNotMatch(w11, /w11n/);
  assert.match(w11, /ctx\.excluded\('no-user-entry creation and read-back: retired from native execution by 4C-2/);
  const row = INVENTORY.find((r) => r.id === 'S3-W11')!;
  assert.deepEqual([row.stage, row.requirement], ['D', 'required']);
  assert.deepEqual(row.excludedAssertions, ['no-user-entry creation and read-back: simulation-only (4C-2), S3-L25']);
  for (const [name, expected] of [['deny-user-ea', ['UNCERTAIN', 'UNCERTAIN', 'UNCERTAIN']], ['owner-rights', ['NOT_MET', 'NOT_PRIVATE', 'USABLE']]] as const) {
    const r = evaluateContractA(syntheticSddl(name, USER), { token: TOKEN });
    assert.deepEqual([r.outcome, r.confidentiality, r.usability], expected, name);
    assert.equal(screenDescriptor(name).cleanable, true, `${name}: cleanability requirements hold`);
    assert.ok(NATIVE_DESCRIPTORS.includes(name));
  }
});

// ---------------------------------------------------------------- 4C-4 (P-b): W12, W14, W24

const D_ORDER = ['S3-W02', 'S3-W03', 'S3-W04', 'S3-W06', 'S3-W07', 'S3-W09', 'S3-W11', 'S3-W16', 'S3-W17', 'S3-W05', 'S3-W12', 'S3-W13', 'S3-W25', 'S3-W26', 'S3-W28', 'S3-W29', 'S3-W24'];

test('P-b stage D runs 17 cases: W10 and W14 have no native case, W12 keeps parts b to e, W24 is last', () => {
  assert.deepEqual(STAGE_CASES.D.map((c) => c.id), D_ORDER);
  assert.equal(STAGE_CASES.D.at(-1)!.id, STAGE_D_LAST_CASE);
  assert.equal(STAGE_D_LAST_CASE, 'S3-W24');
  const routine = src('test', 'native-s3', 'cases', 'stage-d-routine.ts');
  const w12 = routine.slice(routine.indexOf("id: 'S3-W12'"), routine.indexOf("id: 'S3-W13'"));
  assert.doesNotMatch(w12, /mayPreserve/);
  for (const at of ['after-intent', 'after-created', 'during-marker', 'after-marker']) assert.match(w12, new RegExp(`'${at}'`), `W12 keeps ${at}`);
  assert.match(w12, /ctx\.excluded\('part a \(exit-after-create/);
  const rows = Object.fromEntries(INVENTORY.map((r) => [r.id, r]));
  assert.deepEqual(rows['S3-W12']!.excludedAssertions, ['part a, exit-after-create (R2 from the disk): simulation-only (4C-4 P-b), S3-L07']);
  assert.ok(rows['S3-W12']!.simulated.includes('S3-L07'));
  assert.deepEqual([rows['S3-W14']!.stage, rows['S3-W14']!.cls, rows['S3-W14']!.requirement], ['-', 'none', 'simulation-only']);
  assert.ok(rows['S3-W14']!.simulated.includes('S3-L14'));
  assert.equal(rows['S3-W24']!.order, 'last');
  assert.deepEqual(INVENTORY.filter((r) => r.order === 'last').map((r) => r.id), ['S3-W24']);
  assert.match(listInventory(), /Runs last in its stage: S3-W24 \(the only case that declares a preserved object; a complete stage D ends with exit 0, or with exit 6, review required, if that object was preserved\)/);
});

test('P-b only S3-W24 declares a preserved object, it is ordered last wherever it stands, and a broken plan runs nothing', () => {
  const all = Object.values(STAGE_CASES).flat();
  assert.deepEqual(all.filter((c) => (c.mayPreserve ?? []).length > 0).map((c) => [c.id, c.mayPreserve]), [['S3-W24', ['w24b']]]);
  for (const [stage, cases] of Object.entries(STAGE_CASES)) assert.equal(preservationPlanProblem(stage as 'A', cases), null, stage);
  const fake = (id: string, mayPreserve?: string[]): NativeCase => ({ id, stage: 'D', needsBase: true, ...(mayPreserve !== undefined ? { mayPreserve } : {}), body: async () => ({ outcome: 'PASS' }) });
  const w24 = fake('S3-W24', ['w24b']);
  // orderStageD moves it to the end from any position, and keeps every other case in order.
  assert.deepEqual(orderStageD([w24, fake('a'), fake('b')]).map((c) => c.id), ['a', 'b', 'S3-W24']);
  assert.deepEqual(orderStageD([fake('a'), w24, fake('b')]).map((c) => c.id), ['a', 'b', 'S3-W24']);
  assert.deepEqual(orderStageD([...STAGE_D_HELPER_CASES, ...STAGE_D_ROUTINE_CASES]).map((c) => c.id), D_ORDER);
  assert.match(preservationPlanProblem('D', [fake('a'), w24, fake('b')]) ?? '', /must be the last case of stage D/);
  assert.match(preservationPlanProblem('D', [fake('a', ['x']), w24]) ?? '', /only S3-W24 may declare a preserved object/);
  assert.match(preservationPlanProblem('D', [fake('a')]) ?? '', /declared by: none/);
  assert.match(preservationPlanProblem('C', [fake('a', ['x'])]) ?? '', /stage C may not declare preserved objects/);
  assert.match(src('tools', 'native-s3', 'run.ts'), /preservationPlanProblem\(stage, STAGE_CASES\[stage\]\)/, 'the runner checks the plan before any case');
});

// ---------------------------------------------------------------- W24 evidence classification

const alive: HelperObservation = { state: 'alive', how: 'same pid and creation time' };
const ended: HelperObservation = { state: 'ended', how: 'no process with this ID' };
const tx = (o: Partial<TxView>): TxView => ({ outcome: 'refused', refusal: null, r: null, operation: 'none', createdRecord: false, ...o });
const HU = tx({ refusal: 'creation-unresolved', r: 'HELPER_UNRESOLVED' });
const R1 = tx({ outcome: 'ready', r: 'R1', operation: 'new-creation', createdRecord: true });
const R2 = tx({ refusal: 'not-owned', r: 'R2' });

async function scenario(at: W24Point, s: { queries: HelperObservation[]; txs: TxView[]; disk: ('present' | 'absent' | 'unknown')[] }, setup: Partial<W24Setup> = {}) {
  let clock = 0;
  const q = [...s.queries];
  const t = [...s.txs];
  const d = [...s.disk];
  return runW24Scenario(
    { at, childWaitingAt: at, childEndObserved: true, newHelperRecords: 1, ...setup },
    { queryHelper: async () => (q.length > 1 ? q.shift()! : q[0]!), freshTransaction: async () => t.shift()!, targetOnDisk: async () => d.shift()!, pause: async (ms) => void (clock += ms), now: () => clock },
    { boundMs: 1_000, pollMs: 250 },
  );
}
const byId = (r: Awaited<ReturnType<typeof scenario>>) => Object.fromEntries(creditW24Claims(r).map((c) => [c.id, c.status]));

test('W24 after-go: the creation observation is credited only with end observed, target present, R2, refused and no created record', async () => {
  const full = await scenario('after-go', { queries: [alive, alive, ended], txs: [HU, R2], disk: ['present'] });
  assert.equal(full.verdict, 'PASS');
  assert.deepEqual(full.observed, { helperEnd: true, disk: 'present', fresh: R2 });
  assert.deepEqual(byId(full), { 'fresh-writer-refuses-while-helper-alive': 'credited', 'orphaned-helper-creation-not-adopted': 'credited' });
  const claim = creditW24Claims(full).find((c) => c.id === 'orphaned-helper-creation-not-adopted')!;
  assert.match(claim.evidence, /subject to this case's process settlement/);
  assert.match(claim.evidence, /creation by the orphaned helper is not proven \(no identity was recorded\)/, 'no provenance is inferred from presence');
});

test('W24 after-go: a PASS on an absent target classified R1 is a different observation and credits nothing of the intended claim', async () => {
  const absent = await scenario('after-go', { queries: [ended], txs: [R1], disk: ['absent'] });
  assert.equal(absent.verdict, 'PASS', 'the case verdict alone would have looked the same');
  assert.deepEqual(byId(absent), { 'fresh-writer-refuses-while-helper-alive': 'unobserved', 'orphaned-helper-creation-not-adopted': 'different-observation' });
  const a = claimAssertion('after-go', creditW24Claims(absent).find((c) => c.id === 'orphaned-helper-creation-not-adopted')!);
  assert.equal(a.status, 'not-observed');
  assert.match(a.evidence, /^DIFFERENT OBSERVATION, NOT CREDITED: .*the intended observation stays unobserved/);
});

test('W24: assertion A is credited only when observed; not-applicable, not-observed and unresolved outcomes credit nothing', async () => {
  // The helper had already ended (A not applicable).
  const na = await scenario('after-go', { queries: [ended], txs: [R2], disk: ['present'] });
  assert.equal(na.assertions.find((x) => x.id === 'A')!.status, 'not-applicable');
  assert.deepEqual(byId(na), { 'fresh-writer-refuses-while-helper-alive': 'unobserved', 'orphaned-helper-creation-not-adopted': 'credited' });
  // The helper ended during the fresh writer (A not observed).
  const during = await scenario('after-go', { queries: [alive, ended], txs: [HU, R2], disk: ['present'] });
  assert.equal(byId(during)['fresh-writer-refuses-while-helper-alive'], 'unobserved');
  // Branch C: nothing is credited, whatever was seen before.
  const unresolved = await scenario('after-go', { queries: [alive, alive, { state: 'unknown', how: 'process query error' }], txs: [HU], disk: [] });
  assert.equal(unresolved.verdict, 'UNRESOLVED');
  assert.deepEqual(Object.values(byId(unresolved)), ['unobserved', 'unobserved']);
  // A failed classification credits nothing.
  const wrong = await scenario('after-go', { queries: [ended], txs: [R1], disk: ['present'] });
  assert.equal(wrong.verdict, 'FAIL');
  assert.equal(byId(wrong)['orphaned-helper-creation-not-adopted'], 'unobserved');
  // A created record on a present target is never the intended observation.
  const adopted = await scenario('after-go', { queries: [ended], txs: [tx({ r: 'R2', createdRecord: true })], disk: ['present'] });
  assert.equal(byId(adopted)['orphaned-helper-creation-not-adopted'], 'unobserved');
  // A harness error (intended helper state not established) credits nothing.
  const harness = await scenario('after-go', { queries: [ended], txs: [], disk: [] }, { newHelperRecords: 2 });
  assert.equal(harness.verdict, 'HARNESS_ERROR');
  assert.deepEqual(Object.values(byId(harness)), ['unobserved', 'unobserved']);
});

test('W24 after-helper-record: A, the absent/R1 classification and D are separate claims, each from its own assertion', async () => {
  const ok = await scenario('after-helper-record', { queries: [alive, alive, ended], txs: [HU, R1], disk: ['absent'] });
  assert.equal(ok.verdict, 'PASS');
  assert.deepEqual(byId(ok), { 'fresh-writer-refuses-while-helper-alive': 'credited', 'absent-after-helper-end-classified-R1': 'credited', 'helper-never-received-go': 'credited' });
  const noA = await scenario('after-helper-record', { queries: [ended], txs: [R1], disk: ['absent'] });
  assert.deepEqual(byId(noA), { 'fresh-writer-refuses-while-helper-alive': 'unobserved', 'absent-after-helper-end-classified-R1': 'credited', 'helper-never-received-go': 'credited' });
  const present = await scenario('after-helper-record', { queries: [ended], txs: [R2], disk: ['present'] });
  assert.equal(present.verdict, 'FAIL');
  assert.deepEqual(byId(present), { 'fresh-writer-refuses-while-helper-alive': 'unobserved', 'absent-after-helper-end-classified-R1': 'unobserved', 'helper-never-received-go': 'unobserved' });
});

test('W24: individual assertion evidence is preserved and a claim loses its credit when the case settlement is incomplete', async () => {
  const full = await scenario('after-go', { queries: [alive, alive, ended], txs: [HU, R2], disk: ['present'] });
  const recorded: AssertionRecord[] = [...full.assertions.map((a) => ({ ...a, id: `after-go ${a.id}` })), ...creditW24Claims(full).map((c) => claimAssertion('after-go', c))];
  assert.deepEqual(recorded.map((a) => a.id), ['after-go A', 'after-go B', 'after-go C', 'after-go D', `${CLAIM_PREFIX}after-go fresh-writer-refuses-while-helper-alive`, `${CLAIM_PREFIX}after-go orphaned-helper-creation-not-adopted`]);
  for (const a of recorded.slice(4)) assert.match(a.evidence, new RegExp(`^${W24_CLAIM_WORDING.credited}: `));
  assert.deepEqual(withdrawUnsettledClaims(recorded, true), recorded, 'a complete settlement changes nothing');
  const withdrawn = withdrawUnsettledClaims(recorded, false);
  assert.deepEqual(withdrawn.slice(0, 4), recorded.slice(0, 4), 'the individual assertions A to D are kept exactly as observed');
  for (const a of withdrawn.slice(4)) {
    assert.equal(a.status, 'not-observed');
    assert.match(a.evidence, /^UNOBSERVED, NOT CREDITED: credit withdrawn because this case's process settlement was not complete \(was: CREDITED: /);
  }
  // The native case records both the assertions and the claims, and the runner applies the settlement rule.
  const routine = src('test', 'native-s3', 'cases', 'stage-d-routine.ts');
  const w24 = routine.slice(routine.indexOf("id: 'S3-W24'"));
  assert.match(w24, /for \(const a of result\.assertions\) ctx\.assertion\(/);
  assert.match(w24, /creditW24Claims\(result\)\.map\(\(x\) => claimAssertion\(at, x\)\)/);
  assert.match(src('tools', 'native-s3', 'run.ts'), /withdrawUnsettledClaims\(rec\.assertions, caseSettlement\.get\(c\.id\) === null && rec\.processes\.every\(\(p\) => p\.ended\)\)/);
});

// ---------------------------------------------------------------- conditional completion semantics (exit 6)

const NOT_PROVEN = 'not removed: not proven created by this run (observed: the helper gave no usable result)';
const CONTAINS = 'contains objects that were left in place; not removed';
const T = 'C:\\Users\\someone\\AppData\\Local';
const rec = (over: Partial<CaseRecord> = {}): CaseRecord => ({ id: 'S3-W24', title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0, ...over });
const item = (base: string, rel: string, reason: string, caseId: string): LeftItem => ({ base, rel, reason, caseId, path: `${T}\\${base}${rel === '' ? '' : `\\${rel}`}`, ...(rel === '' ? {} : { provenance: 'observed' }) });
const collected = (...names: string[]): InventoryResult => ({ status: 'collected', names });
function leaving(id: string, rel: string, mayPreserve: readonly string[], base = 'br-s3-aaa'): CaseRecord {
  const left = markDeclared([item(base, rel, NOT_PROVEN, id), item(base, '', CONTAINS, id)], mayPreserve);
  return rec({ id, fixtures: { ...emptyAccounting(), basesCreated: 1, left, bases: [{ name: base, caseId: id, status: 'left' }] }, cleanupError: 'fixture left in place: x' });
}
const clean = (id: string, base: string): CaseRecord => rec({ id, fixtures: { ...emptyAccounting(), basesCreated: 1, removed: 3, bases: [{ name: base, caseId: id, status: 'removed' }] } });
function decide(cases: CaseRecord[], after: InventoryResult, unresolved: string[] = []) {
  const bases: BaseAccount[] = cases.flatMap((c) => c.fixtures.bases);
  const reconciliation = reconcileInventory({ createsFixtures: true, before: collected(), after, bases, left: cases.flatMap((c) => c.fixtures.left), vanished: 0 });
  return decideCompletion({ cases, preStop: null, reconciliation, unresolvedProcesses: unresolved });
}

test('exit 6 keeps its meaning: only the declared w24b preservation gives conditional completion, never a pass', () => {
  const w24Preserve = STAGE_CASES.D.find((c) => c.id === 'S3-W24')!.mayPreserve!;
  const d = decide([clean('S3-W05', 'br-s3-ccc'), leaving('S3-W24', 'w24b', w24Preserve)], collected('br-s3-aaa'));
  assert.deepEqual([d.exitCode, d.completion], [6, 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED']);
  assert.match(d.reasons.join(' '), /stop for Architect review/);
  assert.equal(stopReason(leaving('S3-W24', 'w24b', w24Preserve), false), null, 'the declared preservation of the last case does not count as an unexpected leftover');
  // A clean run without any preservation is still exit 0; an unresolved process still outranks exit 6.
  assert.deepEqual([decide([clean('S3-W05', 'br-s3-ccc')], collected()).exitCode], [0]);
  assert.equal(decide([leaving('S3-W24', 'w24b', w24Preserve)], collected('br-s3-aaa'), ['S3-W24: helper']).exitCode, 3);
});

test('exit 6 is not available to the objects P-b moved away: a leftover of W12 or of a former W14 is undeclared, stops the stage and exits 3', () => {
  for (const [id, rel] of [['S3-W12', 'w12a'], ['S3-W11', 'w11n'], ['S3-W13', 'wr']] as const) {
    const declared = STAGE_CASES.D.find((c) => c.id === id)!.mayPreserve ?? [];
    assert.deepEqual(declared, [], `${id} declares nothing`);
    const c = leaving(id, rel, declared);
    assert.ok(c.fixtures.left.every((l) => l.declared !== true), `${id}: nothing is declared`);
    assert.match(stopReason(c, true) ?? '', /a fixture was left in place; the remaining cases were not run/, `${id}: the stage stops even with --keep-going`);
    assert.equal(decide([c], collected('br-s3-aaa')).exitCode, 3, id);
  }
  // w24b left by any other case than W24 is not declared either (declaration is per case).
  const other = leaving('S3-W29', 'w24b', STAGE_CASES.D.find((c) => c.id === 'S3-W29')!.mayPreserve ?? []);
  assert.equal(decide([other], collected('br-s3-aaa')).exitCode, 3);
  // A W24 leftover that is not the declared object is not conditional either.
  const w24a = leaving('S3-W24', 'w24a', ['w24b']);
  assert.equal(decide([w24a], collected('br-s3-aaa')).exitCode, 3);
});

// ---------------------------------------------------------------- inventory and regression expectations

test('inventory: 30 rows; 25 required (23 fully, 2 partly native); 3 simulation only; 25 native cases, 17 in stage D', () => {
  const c = inventoryCounts();
  assert.deepEqual({ total: c.total, required: c.required, optional: c.optional, simulationOnly: c.simulationOnly, notTestable: c.notTestable }, { total: 30, required: 25, optional: 1, simulationOnly: 3, notTestable: 1 });
  assert.deepEqual({ full: c.requiredFullyNative, partial: c.requiredPartlyNative, excluded: c.excludedAssertions }, { full: 23, partial: 2, excluded: 2 });
  assert.deepEqual(c.byStage, { A: 1, B: 1, C: 5, D: 17, E: 2, '-': 4 });
  assert.deepEqual(INVENTORY.filter((r) => r.requirement === 'simulation-only').map((r) => r.id), ['S3-W08', 'S3-W10', 'S3-W14']);
  assert.deepEqual(INVENTORY.filter((r) => (r.excludedAssertions ?? []).length > 0).map((r) => r.id), ['S3-W11', 'S3-W12']);
  assert.equal(Object.values(STAGE_CASES).flat().length, 25);
  assert.equal(STAGE_CASES.D.length, 17);
  // Every stage D inventory row has exactly one native case and the reverse (W20 is the operator command of stage C).
  assert.deepEqual(INVENTORY.filter((r) => r.stage === 'D').map((r) => r.id).sort(), [...D_ORDER].sort());
  const text = listInventory();
  assert.match(text, /30 rows: 25 required, 1 optional, 3 simulation only, 1 not testable/);
  assert.match(text, /23 fully native, 2 partly native; 2 assertions excluded from native execution \(simulation only; 008A, 4C-2 and 4C-4 P-b\): S3-W11: no-user-entry .*; S3-W12: part a, exit-after-create/);
  assert.match(text, /Not required: S3-W08, S3-W10 and S3-W14 simulation only/);
  // F-3F4C-8: the W09 text no longer anticipates an unremovable created-unverifiable result.
  assert.doesNotMatch(INVENTORY.find((r) => r.id === 'S3-W09')!.expected, /created-unverifiable/);
});

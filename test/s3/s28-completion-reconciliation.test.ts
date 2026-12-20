/**
 * S3 suite s28 (Assignment 005B.3E.2): conditional completion (exit 6,
 * CONDITIONAL_COMPLETION_REVIEW_REQUIRED) and A-025-07 final inventory
 * reconciliation. Pure decisions over synthetic case records and synthetic
 * inventories; the stage E classification reads synthetic run folders in a
 * private host scratch folder (proven-ownership teardown, 005B.3F.3A). Nothing native runs.
 */
import assert from 'node:assert/strict';
import nodePath from 'node:path';
import test from 'node:test';
import { markDeclared } from '../../tools/native-s3/run.ts';
import { classifyLeftovers, localFixtureInventory } from '../native-s3/cases/stage-e.ts';
import { type FakeWinNode, fakeWinInventory, winChain } from './support/native-fixture-ports.ts';
import { type BaseAccount, conditionalBlockers, decideCompletion, type InventoryResult, reconcileInventory } from '../native-s3/support/completion.ts';
import { type CaseRecord, emptyAccounting, type LeftItem, type NativeReport, renderMarkdown, sanitizeContext, sanitizeValue } from '../native-s3/support/evidence.ts';
import { OwnedTree } from './support/owned-tree.ts';

const T = 'C:\\Users\\someone\\AppData\\Local\\Temp';
const NOT_PROVEN = 'not removed: not proven created by this run (observed: the helper gave no usable result)';
const CONTAINS = 'contains objects that were left in place; not removed';

function rec(over: Partial<CaseRecord> = {}): CaseRecord {
  return { id: 'S3-W12', title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0, ...over };
}

const item = (base: string, rel: string, reason: string, over: Partial<LeftItem> = {}): LeftItem => ({ base, rel, reason, caseId: 'S3-W12', path: `${T}\\${base}${rel === '' ? '' : `\\${rel}`}`, ...(rel === '' ? {} : { provenance: 'observed' }), ...over });

/** A case that preserved declared helper output w12a in base `b`, as the runner records it. */
function preservingCase(base = 'br-s3-aaa', over: Partial<CaseRecord> = {}): CaseRecord {
  const left = markDeclared([item(base, 'w12a', NOT_PROVEN), item(base, '', CONTAINS)], ['w12a']);
  return rec({ fixtures: { ...emptyAccounting(), basesCreated: 1, left, bases: [{ name: base, caseId: 'S3-W12', status: 'left' }] }, cleanupError: 'fixture left in place: w12a: ...; <base>: ...', ...over });
}

function cleanCase(base = 'br-s3-ccc', id = 'S3-W05'): CaseRecord {
  return rec({ id, fixtures: { ...emptyAccounting(), basesCreated: 1, removed: 3, bases: [{ name: base, caseId: id, status: 'removed' }] } });
}

const collected = (...names: string[]): InventoryResult => ({ status: 'collected', names });

function decide(cases: CaseRecord[], inv: { before?: InventoryResult; after: InventoryResult }, o: { unresolved?: string[]; createsFixtures?: boolean } = {}) {
  const bases: BaseAccount[] = cases.flatMap((c) => c.fixtures.bases);
  const reconciliation = reconcileInventory({ createsFixtures: o.createsFixtures ?? true, before: inv.before ?? collected(), after: inv.after, bases, left: cases.flatMap((c) => c.fixtures.left), vanished: cases.reduce((n, c) => n + c.fixtures.vanished, 0) });
  return { reconciliation, ...decideCompletion({ cases, preStop: null, reconciliation, unresolvedProcesses: o.unresolved ?? [] }) };
}

test('A-025-07 regression 1: fully clean final inventory -> PASS, exit 0', () => {
  const d = decide([cleanCase()], { after: collected() });
  assert.equal(d.reconciliation.ok, true);
  assert.deepEqual([d.exitCode, d.completion], [0, 'PASS']);
});

test('A-025-07 regression 2: expected declared preservation -> CONDITIONAL_COMPLETION_REVIEW_REQUIRED, exit 6 (never PASS)', () => {
  const d = decide([cleanCase(), preservingCase()], { after: collected('br-s3-aaa') });
  assert.equal(d.reconciliation.ok, true, d.reconciliation.problems.join('; '));
  assert.deepEqual(d.reconciliation.preserved, ['br-s3-aaa']);
  assert.deepEqual([d.exitCode, d.completion], [6, 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED']);
  assert.match(d.reasons.join(' '), /stop for Architect review/);
  assert.match(d.reasons.join(' '), /never remove them before review/);
});

test('A-025-07 regression 3: an unexpected additional fixture base -> exit 3, never 0 or 6, and it is never adopted', () => {
  for (const cases of [[cleanCase()], [cleanCase(), preservingCase()]]) {
    const after = cases.length === 1 ? collected('br-s3-zzz') : collected('br-s3-aaa', 'br-s3-zzz');
    const d = decide(cases, { after });
    assert.equal(d.reconciliation.ok, false);
    assert.match(d.reconciliation.problems.join(' '), /unexpected fixture base br-s3-zzz.*never adopted or removed/);
    assert.equal(d.exitCode, 3);
    assert.equal(d.completion, 'FAIL');
    assert.ok(!d.reconciliation.preserved.includes('br-s3-zzz') && !d.reconciliation.historical.includes('br-s3-zzz'), 'not claimed as this run\'s or as historical');
  }
});

test('A-025-07 regression 4: a declared preserved base unexpectedly missing -> exit 3', () => {
  const d = decide([preservingCase()], { after: collected() });
  assert.match(d.reconciliation.problems.join(' '), /recorded as preserved but is missing from the final inventory/);
  assert.deepEqual([d.exitCode, d.completion], [3, 'FAIL']);
});

/** 005B.3F.3D: the inventory also carries the classification; these assertions concern the blocking names only. */
const namesOf = (r: InventoryResult) => (r.status === 'collected' ? { status: r.status, names: r.names } : r);

test('A-025-07 regression 5: inventory unavailable -> HARNESS_ERROR, exit 1 (never "nothing left")', async () => {
  for (const inv of [{ after: { status: 'unavailable', reason: 'EACCES' } as InventoryResult }, { before: { status: 'unavailable', reason: 'EIO' } as InventoryResult, after: collected() }, { after: { status: 'not-applicable' } as InventoryResult }]) {
    for (const cases of [[cleanCase()], [preservingCase()]]) {
      const d = decide(cases, inv);
      assert.equal(d.reconciliation.inventoryUnavailable, true);
      assert.deepEqual([d.exitCode, d.completion], [1, 'HARNESS_ERROR'], JSON.stringify(inv));
    }
  }
  // The runner's own listing: a failing listing is "unavailable", not an empty list.
  const L = 'C:\\Users\\u\\AppData\\Local';
  const T = 'C:\\Windows\\Temp';
  const ports = (local: FakeWinNode) => fakeWinInventory({ ...winChain(L, local), ...winChain(T) }, { env: L, known: L, temp: T });
  assert.deepEqual(await localFixtureInventory(ports({ readdirError: 'EACCES' })), { status: 'unavailable', reason: 'the Local folder: listing failed (EACCES)' });
  assert.deepEqual(namesOf(await localFixtureInventory(ports({ entries: ['br-s3-b', 'other', 'br-s3-a'] }))), { status: 'collected', names: ['br-s3-a', 'br-s3-b'] });
  // Before the run (stages C and D): refused, nothing run.
  const pre = decideCompletion({ cases: [], preStop: { kind: 'inventory-unavailable', detail: 'x' }, reconciliation: reconcileInventory({ createsFixtures: true, before: { status: 'unavailable', reason: 'x' }, after: collected(), bases: [], left: [], vanished: 0 }), unresolvedProcesses: [] });
  assert.deepEqual([pre.exitCode, pre.completion], [1, 'HARNESS_ERROR']);
});

test('A-025-07 regression 6: incomplete fixture accounting -> exit 3', () => {
  const unaccounted = rec({ fixtures: { ...emptyAccounting(), basesCreated: 1, bases: [{ name: 'br-s3-u', caseId: 'S3-W12', status: 'unaccounted' }] } });
  for (const after of [collected(), collected('br-s3-u')]) {
    const d = decide([unaccounted], { after });
    assert.match(d.reconciliation.problems.join(' '), /incomplete fixture accounting/);
    assert.equal(d.exitCode, 3);
  }
  // A left object whose base is accounted as removed, and a base accounted as left with no object recorded.
  const mixed = rec({ fixtures: { ...emptyAccounting(), left: [item('br-s3-m', 'x', NOT_PROVEN, { declared: true })], bases: [{ name: 'br-s3-m', caseId: 'S3-W12', status: 'removed' }] } });
  assert.match(decide([mixed], { after: collected() }).reconciliation.problems.join(' '), /not accounted as left/);
  const empty = rec({ fixtures: { ...emptyAccounting(), bases: [{ name: 'br-s3-e', caseId: 'S3-W12', status: 'left' }] } });
  const d = decide([empty], { after: collected('br-s3-e') });
  assert.match(d.reconciliation.problems.join(' '), /no left object of it is recorded/);
  assert.equal(d.exitCode, 3);
  // A removed base still physically present.
  const still = decide([cleanCase('br-s3-r')], { after: collected('br-s3-r') });
  assert.match(still.reconciliation.problems.join(' '), /recorded as removed but is still present/);
  assert.equal(still.exitCode, 3);
});

test('A-025-07 regression 7: an unresolved process plus expected preservation -> exit 3 (overrides conditional completion)', () => {
  const settled = preservingCase('br-s3-aaa', { settlement: [{ role: 'helper', outcome: 'unresolved', how: 'x' }] });
  assert.equal(decide([settled], { after: collected('br-s3-aaa') }, { unresolved: ['S3-W12: helper'] }).exitCode, 3);
  // Even if the run-level list were empty, the case's own settlement blocks exit 6.
  assert.equal(decide([settled], { after: collected('br-s3-aaa') }).exitCode, 3);
  const bodyAccount = preservingCase('br-s3-aaa', { processes: [{ role: 'writer', ended: false }] });
  assert.equal(decide([bodyAccount], { after: collected('br-s3-aaa') }).exitCode, 3);
});

test('A-025-07 regression 8: a cleanup exception plus expected preservation -> exit 3', () => {
  const thrown = preservingCase('br-s3-aaa', { cleanupError: 'cleanup could not run: probe unavailable' });
  assert.equal(decide([thrown], { after: collected('br-s3-aaa') }).exitCode, 3);
  const skipped = preservingCase('br-s3-aaa', { cleanupSkipped: 'unresolved process: helper' });
  assert.equal(decide([skipped], { after: collected('br-s3-aaa') }).exitCode, 3);
  // As the runner records a thrown cleanup: every object preserved with markDeclared(..., []) -> undeclared.
  const all = markDeclared([item('br-s3-aaa', 'w12a', 'preserved: the cleanup did not complete its run'), item('br-s3-aaa', '', 'preserved: the cleanup did not complete its run')], []);
  assert.ok(all.every((l) => l.declared === false));
});

test('exit 6 conditions: each missing condition prevents conditional completion', () => {
  const after = collected('br-s3-aaa');
  const base = preservingCase();
  const variants: [string, CaseRecord, number][] = [
    ['an undeclared second object', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, left: [...base.fixtures.left, item('br-s3-aaa', 'other', NOT_PROVEN, { declared: false })] } }), 3],
    ['a declared object that is proven created', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, left: base.fixtures.left.map((l) => (l.rel === 'w12a' ? { ...l, provenance: 'created' } : l)) } }), 3],
    ['a nested object marked declared', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, left: base.fixtures.left.map((l) => (l.rel === 'w12a' ? { ...l, rel: 'w12a\\attempts' } : l)) } }), 3],
    ['left for a boundary or identity reason', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, left: base.fixtures.left.map((l) => (l.rel === 'w12a' ? { ...l, reason: 'identity changed since creation' } : l)) } }), 3],
    ['no local evidence path', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, left: base.fixtures.left.map((l) => (l.rel === 'w12a' ? { ...l, path: undefined } : l)) } }), 3],
    ['the base left for another reason', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, left: base.fixtures.left.map((l) => (l.rel === '' ? { ...l, reason: 'removal failed (EBUSY)', declared: true } : l)) } }), 3],
    ['a removal failure', preservingCase('br-s3-aaa', { cleanupError: 'removal failed: EPERM' }), 3],
    ['vanished objects', preservingCase('br-s3-aaa', { fixtures: { ...base.fixtures, vanished: 1 } }), 3],
    ['the case failed', preservingCase('br-s3-aaa', { outcome: 'FAIL' }), 1],
  ];
  for (const [name, c, code] of variants) {
    const d = decide([c], { after });
    assert.equal(d.exitCode, code, name);
    assert.notEqual(d.completion, 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED', name);
  }
  assert.deepEqual(conditionalBlockers([base], decide([base], { after }).reconciliation), []);
  // markDeclared never declares a proven-created object.
  assert.deepEqual(markDeclared([item('b', 'w12a', NOT_PROVEN, { provenance: 'created' })], ['w12a']).map((l) => l.declared), [false]);
});

test('result classes: PASS, FAIL, BLOCKED, SKIP, HARNESS_ERROR, CONDITIONAL_COMPLETION_REVIEW_REQUIRED are distinct', () => {
  const after = collected();
  const none = reconcileInventory({ createsFixtures: false, before: after, after, bases: [], left: [], vanished: 0 });
  const d = (cases: CaseRecord[]) => decideCompletion({ cases, preStop: null, reconciliation: none, unresolvedProcesses: [] });
  assert.deepEqual([d([rec()]).exitCode, d([rec()]).completion], [0, 'PASS']);
  assert.deepEqual([d([rec({ outcome: 'FAIL' })]).exitCode, d([rec({ outcome: 'FAIL' })]).completion], [1, 'FAIL']);
  assert.deepEqual([d([rec({ outcome: 'HARNESS_ERROR' })]).exitCode, d([rec({ outcome: 'HARNESS_ERROR' })]).completion], [1, 'HARNESS_ERROR']);
  assert.deepEqual([d([rec(), rec({ outcome: 'BLOCKED' })]).exitCode, d([rec({ outcome: 'BLOCKED' })]).completion], [4, 'BLOCKED']);
  assert.deepEqual([d([rec({ outcome: 'SKIP' })]).exitCode, d([rec({ outcome: 'SKIP' })]).completion], [4, 'SKIP'], 'nothing observed is not a clean completion');
  const pre = decideCompletion({ cases: [], preStop: { kind: 'earlier-fixtures', detail: 'x' }, reconciliation: none, unresolvedProcesses: [] });
  assert.deepEqual([pre.exitCode, pre.completion], [5, 'BLOCKED']);
});

test('stage E keeps reporting earlier runs\' bases without claiming them; historical bases reconcile', () => {
  // Stage E (creates nothing): bases present before and after are historical, never this run's.
  const r = reconcileInventory({ createsFixtures: false, before: collected('br-s3-old'), after: collected('br-s3-old'), bases: [], left: [], vanished: 0 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.historical, ['br-s3-old']);
  assert.deepEqual(r.preserved, []);
  const gone = reconcileInventory({ createsFixtures: false, before: collected('br-s3-old'), after: collected(), bases: [], left: [], vanished: 0 });
  assert.match(gone.problems.join(' '), /historical fixture base br-s3-old disappeared/);

  // Run folders are host evidence read by the runner's own file code: a host scratch tree (A-028-01, A-028-05).
  const t = OwnedTree.create('br-s3ev-');
  const root = t.root;
  try {
    const run = (name: string, ledger: object[], local: object | null) => {
      const dir = nodePath.join(root, name);
      t.mkdir(dir);
      t.createFile(nodePath.join(dir, 'ledger.jsonl'), ledger.map((e) => `${JSON.stringify(e)}\n`).join(''));
      if (local !== null) t.createFile(nodePath.join(dir, 'local-detail.json'), JSON.stringify(local));
    };
    run('D-20261220T100000Z', [{ event: 'base-intent', base: 'br-s3-dec' }], { exitCode: 6, fixtures: { left: [{ base: 'br-s3-dec', rel: 'w24b', declared: true }, { base: 'br-s3-dec', rel: '', declared: true }] } });
    run('D-20261220T110000Z', [{ event: 'base-intent', base: 'br-s3-lft' }], { exitCode: 3, fixtures: { left: [{ base: 'br-s3-lft', rel: 'x', declared: false }] } });
    const c = classifyLeftovers(['br-s3-dec', 'br-s3-lft', 'br-s3-unk'], root, null);
    assert.deepEqual(c.map((x) => [x.name, x.account, x.run]), [
      ['br-s3-dec', 'declared', 'D-20261220T100000Z'],
      ['br-s3-lft', 'left', 'D-20261220T110000Z'],
      ['br-s3-unk', 'unrecorded', null],
    ]);
  } finally {
    t.settle();
  }
});

test('reports: the conditional class is labelled, excluded assertions are never shown as observed, retained objects carry exact local evidence that sanitizes for sharing', () => {
  const pc = preservingCase('br-s3-aaa');
  const w10 = rec({ id: 'S3-W10', excluded: ['null-DACL descriptor (A-025-03)'], assertions: [{ id: 'excluded', status: 'excluded', evidence: 'null-DACL descriptor (A-025-03)' }] });
  const recn = reconcileInventory({ createsFixtures: true, before: collected(), after: collected('br-s3-aaa'), bases: pc.fixtures.bases, left: pc.fixtures.left, vanished: 0 });
  const dec = decideCompletion({ cases: [w10, pc], preStop: null, reconciliation: recn, unresolvedProcesses: [] });
  const report: NativeReport = {
    schemaVersion: 3, tool: 't', toolVersion: 'v', assignment: 'a', stage: 'D', tier: 'ec3b', startedAt: 's', endedAt: 'e',
    source: { gitRevision: null, sourceFingerprint: 'f' }, environment: { platform: 'win32', node: '24', powershell: '5.1', osRelease: '10' },
    binaries: { productionHelper: 'p', testVariantHelper: 't', launcher: 'l', pinsMatch: { productionHelper: true, testVariantHelper: true, launcher: true } },
    cases: [w10, pc], totals: { PASS: 2, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 },
    fixtures: { ...emptyAccounting(), left: pc.fixtures.left, bases: pc.fixtures.bases }, leftovers: { before: [], after: ['br-s3-aaa'] },
    inventory: { before: 'collected', after: 'collected' }, reconciliation: recn, completion: dec.completion, completionReasons: dec.reasons,
    unresolvedProcesses: [], stop: null, excludedAssertions: ['S3-W10: null-DACL descriptor (A-025-03)'], exitCode: dec.exitCode, sanitization: { status: 'PASS', findings: [] }, notice: [],
  };
  assert.equal(report.exitCode, 6);
  const md = renderMarkdown(report);
  assert.match(md, /\*\*CONDITIONAL_COMPLETION_REVIEW_REQUIRED\*\* \(not a clean pass and not native acceptance/);
  assert.match(md, /\| S3-W10 \| native \| PASS \(native assertions only; excluded assertion NOT observed\)/);
  assert.match(md, /assertion excluded: EXCLUDED/);
  assert.match(md, /S3-W12: C:\\Users\\someone\\AppData\\Local\\Temp\\br-s3-aaa\\w12a .*\(provenance observed\) \[declared by the case: preserved helper output\]/);
  assert.match(md, /do not remove anything before the Architect has reviewed/);
  const ctx = sanitizeContext({ TEMP: T, USERPROFILE: 'C:\\Users\\someone' }, '/repo', true);
  const shared = renderMarkdown(sanitizeValue(report, ctx));
  assert.match(shared, /S3-W12: %TEMP%\\br-s3-aaa\\w12a/);
  assert.doesNotMatch(shared, /someone/);
});

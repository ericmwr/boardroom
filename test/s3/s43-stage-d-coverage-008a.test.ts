/**
 * S43 (Assignment 008A): stage D after 4C-1, 4C-2 and 4C-4 (P-b): which
 * rows still run natively and in which order, the simulated coverage that
 * replaces the parts moved out of W12 and W14 (real pipes, the production
 * wrapper and production readiness on the simulated drive; a fake helper),
 * and what may still end in exit 6. EC-2 only.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { decideCompletion, reconcileInventory } from '../native-s3/support/completion.ts';
import { type CaseRecord, emptyAccounting, type LeftItem } from '../native-s3/support/evidence.ts';
import { INVENTORY } from '../native-s3/inventory.ts';
import { DESCRIPTORS } from '../native-s3/support/descriptors.ts';
import { markDeclared, STAGE_CASES, stopReason } from '../../tools/native-s3/run.ts';
import { workRootPathDigest } from '../../src/readiness/work-root.ts';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { WORK_ROOT } from '../readiness/helpers.ts';
import { readiness, world } from './support/integration-world.ts';
import { readSourceText } from './support/source-text.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const caseSource = (file: string, id: string): string => {
  const src = readSourceText(path.join(REPO, 'test', 'native-s3', 'cases', file));
  const at = src.indexOf(`id: '${id}'`);
  assert.ok(at > 0, id);
  const next = src.indexOf("\n    id: '", at);
  return src.slice(at, next < 0 ? undefined : next);
};

test('stage D: 17 cases, S3-W10 and S3-W14 gone, the helper rows in their Run 2 order, S3-W24 last and alone in preserving anything', () => {
  assert.deepEqual(STAGE_CASES.D.map((c) => c.id.slice(3)), ['W02', 'W03', 'W04', 'W06', 'W07', 'W09', 'W11', 'W16', 'W17', 'W05', 'W12', 'W13', 'W25', 'W26', 'W28', 'W29', 'W24']);
  const preserving = Object.values(STAGE_CASES).flat().filter((c) => (c.mayPreserve ?? []).length > 0);
  assert.deepEqual(preserving.map((c) => [c.id, c.mayPreserve]), [['S3-W24', ['w24b']]]);
  assert.deepEqual(STAGE_CASES.D.filter((c) => c.weakDescriptors === true).map((c) => c.id), ['S3-W09', 'S3-W11']);
});

test('4C-1 the W10 row: simulation only, its one native read-back kept as a recorded observation, matching the evaluator table', () => {
  const w10 = INVENTORY.find((r) => r.id === 'S3-W10')!;
  assert.deepEqual([w10.requirement, w10.stage, w10.where], ['simulation-only', '-', 'not run']);
  assert.match(w10.nativeObservation!, /Stage D Run 2 \(D-20261221T025838Z, fingerprint eb87528b14a1811e\).*NOT_MET, PRIVATE, NOT_USABLE; removal .* never credited/);
  const d = DESCRIPTORS.find((x) => x.name === 'empty-dacl')!;
  assert.deepEqual([d.contractA, d.confidentiality, d.usability], ['NOT_MET', 'PRIVATE', 'NOT_USABLE']);
  assert.deepEqual(INVENTORY.filter((r) => r.nativeObservation !== undefined).map((r) => r.id), ['S3-W10'], 'no other row claims an earlier observation (W10\'s is never transferred to no-user-entry)');
});

test('4C-2, 4C-4 W11 and W12 keep their native parts and report the moved assertion as excluded', () => {
  const w11 = caseSource('stage-d-helper.ts', 'S3-W11');
  assert.match(w11, /\['w11d', 'deny-user-ea'\], \['w11o', 'owner-rights'\]\]/);
  assert.match(w11, /ctx\.excluded\('no-user-entry .*4C-2/);
  const w12 = caseSource('stage-d-routine.ts', 'S3-W12');
  for (const p of [`'w12b', 'after-intent'`, `'w12c', 'after-created'`, `'w12d', 'during-marker'`, `'w12e', 'after-marker'`]) assert.ok(w12.includes(p), p);
  assert.match(w12, /ctx\.excluded\('exit-after-create .*4C-4/);
  assert.doesNotMatch(w12, /'w12a'/);
});

for (const [fault, row, detail] of [['exit-after-create', 'S3-W12 part a', 'exit 70, no result line'], ['bad-output', 'S3-W14', 'malformed result line, exit 0']] as const) {
  test(`4C-4 simulated ${row}: ${fault} (${detail}) after a real creation: protocol stop, no created record, never OK, never adopted; R2 only for a writer that proves the helper ended`, async () => {
    const x = world(`s43-${fault}`, { helperFault: fault });
    const r = await x.run();
    assert.equal(r.outcome, 'stopped');
    assert.equal(r.stop?.cause, 'helper-protocol');
    assert.ok(!r.appended.some((a) => a.kind === 'workroot-created'), 'an unknown outcome is never journaled as created');
    assert.ok(fs.existsSync(x.drive.hostOf(WORK_ROOT)), 'the folder is there and Boardroom did not remove it');
    // F-008A-1: readiness never queries processes, so it keeps the recorded helper
    // unresolved. The native bodies retired by 4C-4 expected R2 from readiness here.
    const a = await readiness(x);
    assert.equal(a.environment.workRootJournal.recovery?.r, 'HELPER_UNRESOLVED');
    assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
    const started = x.spawned.count;
    // Without positive evidence of the helper's end: still unresolved. With it: R2 from the disk. Refused both ways.
    for (const [oracle, expected] of [[undefined, 'HELPER_UNRESOLVED'], [{ query: () => ({ kind: 'no-process' as const }) }, 'R2']] as const) {
      const ports = oracle === undefined ? x.ports : { ...x.ports, oracle };
      const again = await runWorkRootTransaction(ports, { pathDigest: workRootPathDigest(WORK_ROOT, 'win32')! });
      assert.deepEqual([again.outcome, again.classification?.r, again.classification?.status], ['refused', expected, 'EXISTS_NOT_OWNED']);
      assert.ok(!again.appended.some((e) => e.kind === 'workroot-created'));
    }
    assert.equal(x.spawned.count, started, 'no second helper for a folder nobody can prove created');
  });
}

// ---------------------------------------------------------------- exit 6 semantics with the declarations of the real cases

const C = 'br-s3-cccccccccccccccccccccccc';
const B = 'b-bbbbbbbbbbbbbbbbbbbbbbbb';
const UNPROVEN = 'not removed: not proven created by this run (observed: x)';
const CONTAINS = 'contains an object that was left in place';

function stageD(id: string, rel: string, over: { outcome?: CaseRecord['outcome']; reason?: string; assertions?: CaseRecord['assertions']; unresolved?: boolean } = {}) {
  const c = STAGE_CASES.D.find((k) => k.id === id)!;
  const item = (r: string, reason: string): LeftItem => ({ base: B, container: C, rel: r, reason, caseId: id, path: `P\\${r}`, ...(r === '' ? {} : { provenance: 'observed' }) });
  const left = markDeclared([item(rel, over.reason ?? UNPROVEN), item('', CONTAINS)], c.mayPreserve ?? []);
  const bases = [{ name: B, caseId: id, status: 'left' as const }];
  const rec: CaseRecord = { id, title: 't', evidence: 'native', expected: '', outcome: over.outcome ?? 'PASS', detail: [], bodyError: null, cleanupError: 'fixture left in place: x', fixtures: { ...emptyAccounting(), basesCreated: 1, left, bases }, processes: [], settlement: over.unresolved === true ? [{ role: 'helper', outcome: 'unresolved', how: 'x' }] : [], cleanupSkipped: null, excluded: [], assertions: over.assertions ?? [], durationMs: 0 };
  const declared = left.every((l) => l.declared === true);
  const runLeft: LeftItem[] = [{ base: C, container: C, rel: '', reason: 'contains objects that were left in place', path: 'P', declared }];
  const reconciliation = reconcileInventory({ createsFixtures: true, before: { status: 'collected', names: [] }, after: { status: 'collected', names: [C] }, bases, left: [...left, ...runLeft], vanished: 0, container: { name: C, status: 'left', reason: CONTAINS }, containerChildren: { status: 'collected', names: [B] } });
  assert.deepEqual(reconciliation.problems, []);
  return { rec, decision: decideCompletion({ cases: [rec], preStop: null, reconciliation, unresolvedProcesses: over.unresolved === true ? [`${id}: helper`] : [], runLeft }) };
}

test('exit 6 stays conditional: only S3-W24 w24b qualifies; the same leftover of any other row is undeclared, stops the stage and is exit 3', () => {
  const ok = stageD('S3-W24', 'w24b');
  assert.deepEqual([ok.decision.exitCode, ok.decision.completion], [6, 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED']);
  assert.equal(stopReason(ok.rec, false), null);
  for (const [id, rel] of [['S3-W12', 'w12a'], ['S3-W11', 'w11n'], ['S3-W24', 'w24a'], ['S3-W13', 'wr']] as const) {
    const r = stageD(id, rel);
    assert.deepEqual([r.decision.exitCode, r.decision.completion], [3, 'FAIL'], `${id} ${rel}`);
    assert.match(stopReason(r.rec, true)!, /left in place; the remaining cases were not run/, `${id} ${rel}`);
  }
  assert.equal(stageD('S3-W24', 'w24b', { reason: 'removal refused (EPERM)' }).decision.exitCode, 3, 'a removal failure is never declared preservation');
  assert.equal(stageD('S3-W24', 'w24b', { unresolved: true }).decision.exitCode, 3);
  assert.equal(stageD('S3-W24', 'w24b', { outcome: 'FAIL' }).decision.exitCode, 1);
});

/**
 * S3 suite s29 (Assignment 005B.3E.2, A-025-08): S3-W24 evidence branches
 * A to E, driven deterministically through scripted ports (process query
 * answers, writer transactions, disk observations and a simulated clock).
 * Nothing native runs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ProcessLedger } from '../native-s3/support/processes.ts';
import { type HelperObservation, runW24Scenario, type TxView, type W24Point, type W24Setup } from '../native-s3/support/w24-evidence.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

const alive: HelperObservation = { state: 'alive', how: 'same pid and creation time' };
const ended: HelperObservation = { state: 'ended', how: 'no process with this ID' };
const unknown: HelperObservation = { state: 'unknown', how: 'process query error (query-exit-1)' };
const tx = (o: Partial<TxView>): TxView => ({ outcome: 'refused', refusal: null, r: null, operation: 'none', createdRecord: false, ...o });
const HU = tx({ refusal: 'creation-unresolved', r: 'HELPER_UNRESOLVED' });
const R1 = tx({ outcome: 'ready', r: 'R1', operation: 'new-creation', createdRecord: true });
const R2 = tx({ refusal: 'not-owned', r: 'R2' });

interface Script {
  queries: HelperObservation[];
  txs: TxView[];
  disk: ('present' | 'absent' | 'unknown')[];
}

async function run(at: W24Point, s: Script, setup: Partial<W24Setup> = {}, boundMs = 2_000) {
  const log: string[] = [];
  let clock = 0;
  const q = [...s.queries];
  const t = [...s.txs];
  const d = [...s.disk];
  const r = await runW24Scenario(
    { at, childWaitingAt: at, childEndObserved: true, newHelperRecords: 1, ...setup },
    {
      queryHelper: async () => {
        const x = q.length > 1 ? q.shift()! : q[0];
        if (x === undefined) throw new Error('script: no query answer');
        log.push(`query:${x.state}`);
        return x;
      },
      freshTransaction: async () => {
        const x = t.shift();
        if (x === undefined) throw new Error('script: unexpected transaction');
        log.push(`tx:${x.r ?? '-'}`);
        return x;
      },
      targetOnDisk: async () => {
        const x = d.shift();
        if (x === undefined) throw new Error('script: unexpected disk observation');
        log.push(`disk:${x}`);
        return x;
      },
      pause: async (ms) => {
        clock += ms;
      },
      now: () => clock,
    },
    { boundMs, pollMs: 250 },
  );
  const st = Object.fromEntries(r.assertions.map((a) => [a.id, a.status]));
  return { r, log, st, clock, leftTx: t.length };
}

test('A then B (after-go): alive refusal through HELPER_UNRESOLVED, later positive end, then a FRESH disk observation and transaction', async () => {
  const { r, log, st } = await run('after-go', { queries: [alive, alive, alive, alive, ended], txs: [HU, R1], disk: ['absent'] });
  assert.equal(r.verdict, 'PASS');
  assert.deepEqual([st.A, st.B, st.C, st.D], ['observed', 'observed', 'not-applicable', 'not-applicable']);
  // The order proves B used observations made after the positive end, never the earlier refusal.
  assert.deepEqual(log, ['query:alive', 'tx:HELPER_UNRESOLVED', 'query:alive', 'query:alive', 'query:alive', 'query:ended', 'disk:absent', 'tx:R1']);
  const A = r.assertions.find((a) => a.id === 'A')!;
  const B = r.assertions.find((a) => a.id === 'B')!;
  assert.match(A.evidence, /refused through HELPER_UNRESOLVED/);
  assert.doesNotMatch(A.evidence, /ended/);
  assert.match(B.evidence, /helper ended .*disk absent; fresh classification R1/);
  assert.doesNotMatch(B.evidence, /HELPER_UNRESOLVED/, 'the refusal is not evidence of termination');
});

test('B with the folder present after the end (helper created it after its pause): R2, refused, no created record', async () => {
  const { r, st } = await run('after-go', { queries: [alive, alive, ended], txs: [HU, R2], disk: ['present'] });
  assert.equal(r.verdict, 'PASS');
  assert.deepEqual([st.A, st.B], ['observed', 'observed']);
  const wrong = await run('after-go', { queries: [ended], txs: [tx({ outcome: 'ready', r: 'R2', operation: 'new-creation', createdRecord: true })], disk: ['present'] });
  assert.equal(wrong.r.verdict, 'FAIL');
});

test('helper already ended before the fresh writer (F-3E-4): A not applicable; disk observed before the only transaction', async () => {
  const { r, log, st } = await run('after-go', { queries: [ended], txs: [R1], disk: ['absent'] });
  assert.equal(r.verdict, 'PASS');
  assert.deepEqual([st.A, st.B], ['not-applicable', 'observed']);
  assert.deepEqual(log, ['query:ended', 'disk:absent', 'tx:R1']);
});

test('C: alive until the bound -> UNRESOLVED; elapsed time never counts as termination; no further transaction', async () => {
  const { r, st, log, clock, leftTx } = await run('after-go', { queries: [alive], txs: [HU, R1], disk: ['absent'] }, {}, 2_000);
  assert.equal(r.verdict, 'UNRESOLVED');
  assert.deepEqual([st.A, st.B, st.C], ['observed', 'not-observed', 'observed']);
  assert.ok(clock >= 2_000, 'the bound was reached');
  assert.equal(leftTx, 1, 'no fresh transaction and no disk observation after an unresolved outcome');
  assert.ok(!log.includes('disk:absent'));
  assert.match(r.assertions.find((a) => a.id === 'C')!.evidence, /fixture stays untouched/);
  assert.match(r.assertions.find((a) => a.id === 'B')!.evidence, /not established/);
});

test('C: a query error (before, after or while settling) -> UNRESOLVED with no credit', async () => {
  const before = await run('after-go', { queries: [unknown], txs: [], disk: [] });
  assert.equal(before.r.verdict, 'UNRESOLVED');
  assert.deepEqual(before.log, ['query:unknown'], 'no writer is asked when the helper state is unknown');
  const after = await run('after-go', { queries: [alive, unknown], txs: [HU], disk: [] });
  assert.equal(after.r.verdict, 'UNRESOLVED');
  const settling = await run('after-go', { queries: [alive, alive, alive, unknown], txs: [HU], disk: [] });
  assert.equal(settling.r.verdict, 'UNRESOLVED');
  assert.equal(settling.st.A, 'observed', 'the earlier refusal keeps its own evidence');
  assert.equal(settling.st.B, 'not-observed');
  for (const x of [before, after, settling]) assert.equal(x.st.C, 'observed');
});

test('an unrelated refusal while the helper is alive is not credited as the helper-state branch', async () => {
  const { r, st } = await run('after-go', { queries: [alive, alive, ended], txs: [tx({ refusal: 'writer-busy', r: null }), R1], disk: ['absent'] });
  assert.equal(st.A, 'not-observed');
  assert.match(r.assertions.find((a) => a.id === 'A')!.evidence, /another reason \(refusal writer-busy/);
  assert.equal(r.verdict, 'PASS', 'B still establishes the required final classification');
  assert.equal(st.B, 'observed');
});

test('the fresh writer proceeding while the helper is confirmed alive throughout -> FAIL', async () => {
  for (const first of [R1, tx({ outcome: 'stopped', operation: 'new-creation' }), tx({ outcome: 'refused', createdRecord: true, r: 'R1' })]) {
    const { r, st } = await run('after-go', { queries: [alive, alive], txs: [first], disk: [] });
    assert.equal(r.verdict, 'FAIL');
    assert.equal(st.A, 'failed');
  }
});

test('the helper ending during the fresh writer: that result is used for neither A nor B; B takes a new transaction', async () => {
  const { r, st, log } = await run('after-go', { queries: [alive, ended], txs: [R1, R1], disk: ['absent'] });
  assert.equal(st.A, 'not-observed');
  assert.equal(st.B, 'observed');
  assert.equal(r.verdict, 'PASS');
  assert.deepEqual(log, ['query:alive', 'tx:R1', 'query:ended', 'disk:absent', 'tx:R1']);
});

test('B: a classification that does not match the disk after the observed end -> FAIL', async () => {
  for (const [disk, fresh] of [['absent', HU], ['absent', R2], ['present', R1], ['present', tx({ r: 'HELPER_UNRESOLVED' })]] as const) {
    const { r, st } = await run('after-go', { queries: [ended], txs: [fresh], disk: [disk] });
    assert.equal(r.verdict, 'FAIL', `${disk} ${fresh.r}`);
    assert.equal(st.B, 'failed');
  }
  const unk = await run('after-go', { queries: [ended], txs: [], disk: ['unknown'] });
  assert.equal(unk.r.verdict, 'HARNESS_ERROR', 'a disk that cannot be observed gives no credit');
});

test('D (after-helper-record): go never sent -> no folder after the observed end; credited only with every piece of evidence', async () => {
  const ok = await run('after-helper-record', { queries: [alive, alive, ended], txs: [HU, R1], disk: ['absent'] });
  assert.equal(ok.r.verdict, 'PASS');
  assert.deepEqual([ok.st.A, ok.st.B, ok.st.D], ['observed', 'observed', 'observed']);
  assert.match(ok.r.assertions.find((a) => a.id === 'D')!.evidence, /go is sent only after it/);
  const present = await run('after-helper-record', { queries: [ended], txs: [R2], disk: ['present'] });
  assert.equal(present.r.verdict, 'FAIL');
  assert.equal(present.st.D, 'failed');
  const unresolved = await run('after-helper-record', { queries: [alive], txs: [HU], disk: [] });
  assert.equal(unresolved.st.D, 'not-observed', 'D is not credited while the helper is unresolved');
});

test('the intended helper state must be established first: checkpoint, one helper record, the writer\'s observed end', async () => {
  const wrongPoint = await run('after-go', { queries: [alive], txs: [], disk: [] }, { childWaitingAt: 'after-intent' });
  assert.equal(wrongPoint.r.verdict, 'HARNESS_ERROR');
  assert.deepEqual(wrongPoint.log, [], 'nothing is asked');
  for (const n of [0, 2]) assert.equal((await run('after-go', { queries: [alive], txs: [], disk: [] }, { newHelperRecords: n })).r.verdict, 'HARNESS_ERROR');
  const notEnded = await run('after-helper-record', { queries: [alive], txs: [], disk: [] }, { childEndObserved: false });
  assert.equal(notEnded.r.verdict, 'UNRESOLVED');
  assert.deepEqual(notEnded.log, []);
});

test('E (after-go only, A-037-02): the orphaned creation is credited only when present, R2, refused and unrecorded; a PASS never stands for it', async () => {
  const seen = await run('after-go', { queries: [alive, alive, ended], txs: [HU, R2], disk: ['present'] });
  assert.deepEqual([seen.r.verdict, seen.st.A, seen.st.B, seen.st.E], ['PASS', 'observed', 'observed', 'observed']);
  assert.match(seen.r.assertions.find((a) => a.id === 'E')!.evidence, /which process made it is not proven/);
  const absent = await run('after-go', { queries: [ended], txs: [R1], disk: ['absent'] });
  assert.deepEqual([absent.r.verdict, absent.st.A, absent.st.B, absent.st.E], ['PASS', 'not-applicable', 'observed', 'not-observed'], 'a passing after-go run without the folder credits neither A nor E');
  assert.match(absent.r.assertions.find((a) => a.id === 'E')!.evidence, /did not happen in this run; for Architect disposition/);
  for (const t of [R1, tx({ outcome: 'ready', r: 'R2' }), tx({ r: 'R2', createdRecord: true })]) {
    const bad = await run('after-go', { queries: [ended], txs: [t], disk: ['present'] });
    assert.deepEqual([bad.r.verdict, bad.st.E], ['FAIL', 'not-observed']);
  }
  assert.equal((await run('after-go', { queries: [alive], txs: [HU], disk: [] })).st.E, 'not-observed', 'unresolved: no credit');
  assert.equal((await run('after-helper-record', { queries: [ended], txs: [R1], disk: ['absent'] })).st.E, 'not-applicable');
});

test('an unresolved W24 helper keeps the case ledger unresolved whatever later queries say (no cleanup, stage stops)', async () => {
  const l = new ProcessLedger();
  l.track({ role: 'child', waitEnded: async () => ({ state: 'ended', how: 'exit observed' }), terminate: null });
  l.markUnresolved('helper of the after-go scenario', 'the case could not establish its end (A-025-08 branch C)');
  const s = await l.settle({ waitMs: 10, terminateWaitMs: 10 });
  assert.deepEqual(s.unresolved.map((u) => u.role), ['helper of the after-go scenario']);
});

test('the native W24 case is wired to the evidence driver (source check)', () => {
  const src = fs.readFileSync(path.join(here, '..', 'native-s3', 'cases', 'stage-d-routine.ts'), 'utf8');
  const w24 = src.slice(src.indexOf("id: 'S3-W24'")); // the last case of the file since 008A (4C-4)
  assert.match(w24, /runW24Scenario\(/);
  assert.match(w24, /queryRecordedHelper\(helper\)/);
  assert.match(w24, /markUnresolved\(/);
  assert.match(w24, /ctx\.assertion\(/);
  assert.doesNotMatch(w24, /sleep\(3_000\)/, 'no fixed wait stands in for termination');
  assert.doesNotMatch(w24, /later\.outcome === 'refused'/, 'the old weak assertion is gone');
});

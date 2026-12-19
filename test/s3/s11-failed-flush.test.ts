/**
 * F-3B-3 (Architect disposition, Review 022): failed flush, later
 * observation, later loss or damage (Assignment 005B.3B.1).
 *
 * Proven here, with injected stores only: the writer stops at once after a
 * failed flush and never reports the record as durable; a later reader
 * that finds the record whole classifies its content (it does not, and
 * cannot, prove the record will stay); after a later loss or damage of
 * that record every outcome is classified safely (earlier, blocked stage,
 * CORRUPT, or tail unresolved), never OK and never a continuation that the
 * remaining history does not allow; no writer repairs, rewrites or adopts.
 * Not proven (storage durability assumption, implementation record
 * section F-3B-3): that a record a reader once saw is still there later.
 * EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { classifyPath, type Classification, selectPath } from '../../src/workroot/replay.ts';
import { PATH_A, simPorts, type SimOptions, SimStore, SimWorld, T0, USER } from './support/sim.ts';

const NOW = new Date(T0 + 3_600_000);

async function classify(bytes: Buffer | null, world: SimWorld): Promise<Classification> {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: USER, now: NOW });
  return classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle());
}

async function run(world: SimWorld, store: SimStore, o: SimOptions = {}) {
  const sim = simPorts(world, store, o);
  return runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
}

/** A writer attempt that must change nothing at all (no record, no marker, no attempts). */
async function assertWriterChangesNothing(world: SimWorld, store: SimStore, refusal: string): Promise<void> {
  const before = Buffer.from(store.bytes!);
  const f = world.folders.get(PATH_A)!;
  const disk = structuredClone({ marker: f.marker, attempts: f.attempts });
  const r = await run(world, store, { clock: { now: T0 + 120_000 }, rootIds: { next: 9 } });
  assert.equal(r.refusal, refusal);
  assert.deepEqual(store.bytes, before, 'no repair, rewrite or append');
  assert.deepEqual({ marker: f.marker, attempts: f.attempts }, disk, 'no adoption step on disk');
}

test('F-3B-3 failed flush of workroot-verified', async (t) => {
  await t.test('the writer stops immediately: no C5, verification reported as not durable', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    const r = await run(world, store);
    assert.equal(r.stop!.cause, 'flush-failed');
    assert.deepEqual(r.appended.at(-1), { kind: 'workroot-verified', written: true, flushed: false });
    assert.equal(world.folders.get(PATH_A)!.marker.state, 'absent');
  });
  await t.test('later loss of that record before any further write: R3a INCOMPLETE, no continuation, writer changes nothing', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    await run(world, store);
    store.faults = {};
    store.dropLine('workroot-verified');
    const c = await classify(store.bytes, world);
    assert.deepEqual([c.r, c.status, c.continuation, c.verification], ['R3a', 'INCOMPLETE', 'none', 'unknown']);
    await assertWriterChangesNothing(world, store, 'not-continuable');
  });
  await t.test('visible but unconfirmed record, resumed, then lost after later records: CORRUPT, writer changes nothing, never OK', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    await run(world, store);
    store.faults = {};
    const r2 = await run(world, store, { clock: { now: T0 + 60_000 }, rootIds: { next: 2 } });
    assert.equal(r2.operation, 'resume-c5');
    store.dropLine('workroot-verified');
    const c = await classify(store.bytes, world);
    assert.equal(c.finding, 'journal-corrupt');
    assert.notEqual(c.status, 'OK');
    await assertWriterChangesNothing(world, store, 'journal-corrupt');
  });
  await t.test('visible, resumed, then damaged (torn) in the tail region after later records: never OK, writer changes nothing', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    await run(world, store);
    store.faults = {};
    await run(world, store, { clock: { now: T0 + 60_000 }, rootIds: { next: 2 } });
    store.bytes = Buffer.from(store.bytes!.subarray(0, store.bytes!.length - 3));
    const c = await classify(store.bytes, world);
    assert.equal(c.finding, 'journal-tail-unresolved');
    assert.notEqual(c.status, 'OK');
    await assertWriterChangesNothing(world, store, 'journal-tail-unresolved');
  });
});

test('F-3B-3 failed flush of workroot-ready', async (t) => {
  await t.test('the writer stops and reports INCOMPLETE, never OK', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-ready'] };
    const r = await run(world, store);
    assert.equal(r.stop!.cause, 'flush-failed');
    assert.equal(r.reportedStatus, 'INCOMPLETE');
    assert.notEqual(r.outcome, 'ready');
  });
  await t.test('a later reader observes the complete ready record: content classifies R6 OK (not a durability proof)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-ready'] };
    await run(world, store);
    const c = await classify(store.bytes, world);
    assert.deepEqual([c.r, c.status], ['R6', 'OK']);
    assert.ok(!('durable' in c));
  });
  await t.test('subsequent loss of the ready record: R4 D11, blocked, writer changes nothing (attempts never re-created or adopted)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-ready'] };
    await run(world, store);
    store.faults = {};
    store.dropLine('workroot-ready');
    const c = await classify(store.bytes, world);
    assert.deepEqual([c.r, c.d, c.status, c.continuation], ['R4', 'D11', 'INCOMPLETE', 'none']);
    await assertWriterChangesNothing(world, store, 'not-continuable');
  });
  await t.test('subsequent damage of the ready record (torn): tail unresolved, never OK, writer changes nothing', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-ready'] };
    await run(world, store);
    store.faults = {};
    store.bytes = Buffer.from(store.bytes!.subarray(0, store.bytes!.length - 10));
    const c = await classify(store.bytes, world);
    assert.equal(c.finding, 'journal-tail-unresolved');
    assert.notEqual(c.status, 'OK');
    await assertWriterChangesNothing(world, store, 'journal-tail-unresolved');
  });
  await t.test('subsequent damage of the ready record (bytes changed in place, digest broken): never OK, writer changes nothing', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-ready'] };
    await run(world, store);
    store.faults = {};
    const b = Buffer.from(store.bytes!);
    const i = b.lastIndexOf('"PASS"');
    b.write('"FAIL"', i, 'ascii');
    store.bytes = b;
    const c = await classify(store.bytes, world);
    assert.notEqual(c.status, 'OK');
    await assertWriterChangesNothing(world, store, 'journal-tail-unresolved');
  });
});

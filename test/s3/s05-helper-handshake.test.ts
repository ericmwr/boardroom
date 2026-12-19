/**
 * S3.1 helper go-handshake H1 to H7 and positive termination (Assignment
 * 005B.3B; proposal section 23). Matrix rows: S3-L47, S3-L71, S3-L72.
 * Simulated helper and injected process-existence oracle only; elapsed
 * time never establishes termination. EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction, SimulatedCrash } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { classifyPath, helperTermination, selectPath, type Classification } from '../../src/workroot/replay.ts';
import { PATH_A, simPorts, type SimOptions, SimStore, SimWorld, T0, USER } from './support/sim.ts';

async function classifyNow(store: SimStore, world: SimWorld): Promise<Classification> {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: new Date(T0 + 60_000) });
  return classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle());
}

/** Starts a creation that crashes (the writer dies) at a point; returns the helper session. */
async function writerDiesAt(world: SimWorld, store: SimStore, o: SimOptions) {
  const sim = simPorts(world, store, o);
  await assert.rejects(runWorkRootTransaction(sim.ports, { pathDigest: PATH_A }), SimulatedCrash);
  const s = sim.helper.sessions[0];
  return s;
}

test('S3-L47 writer terminated at each point of the handshake', async (t) => {
  await t.test('before the ready line is read, and after it but before the helper record: no record, helper never got go, disk decides at once', async () => {
    for (const at of ['after-spawn', 'after-ready-line'] as const) {
      const world = new SimWorld();
      const store = new SimStore();
      const s = await writerDiesAt(world, store, { crashAt: at });
      assert.ok(s !== undefined);
      s.writerDied(); // the pipe closes: the helper reads end of input and exits without creating
      assert.equal(s.go, false);
      assert.equal(s.created, false);
      assert.deepEqual(store.kinds(), ['intent']);
      const c = await classifyNow(store, world);
      assert.equal(c.r, 'R1');
      assert.equal(world.oracleQueries.length, 0, 'no termination query is needed without a helper record');
    }
  });

  await t.test('torn helper record (crash during its append): tail unresolved, every write refused', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { appendFail: { 'workroot-helper': { mode: 'partial', crash: true } } };
    const s = await writerDiesAt(world, store, {});
    s!.writerDied();
    assert.equal(s!.go, false);
    store.faults = {};
    const r = await runWorkRootTransaction(simPorts(world, store, { rootIds: { next: 2 } }).ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'journal-tail-unresolved');
  });

  await t.test('helper record flushed, go not sent: helper exits on end of input; terminated -> disk decides (R1)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const s = await writerDiesAt(world, store, { crashAt: 'after-helper-record' });
    assert.equal(s!.go, false);
    // Before the helper has noticed end of input, its process still exists: blocked.
    const before = await classifyNow(store, world);
    assert.equal(before.r, 'HELPER_UNRESOLVED');
    assert.equal(before.finding, 'creation-unresolved');
    s!.writerDied();
    const after = await classifyNow(store, world);
    assert.equal(after.r, 'R1');
  });

  await t.test('go sent, helper created the folder and exited: terminated -> disk decides (R2); the fresh writer never writes created for the old intent', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await writerDiesAt(world, store, { crashAt: 'after-go' });
    assert.equal(world.folders.size, 1);
    const c = await classifyNow(store, world);
    assert.equal(c.r, 'R2');
    assert.equal(c.status, 'EXISTS_NOT_OWNED');
    const r = await runWorkRootTransaction(simPorts(world, store, { rootIds: { next: 2 } }).ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'not-continuable');
    assert.deepEqual(store.kinds(), ['intent', 'helper']);
  });

  await t.test('process ID reused by another process (other creation time): terminated', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const s = await writerDiesAt(world, store, { crashAt: 'after-go', helper: { onGo: 'suspend' } });
    assert.equal((await classifyNow(store, world)).r, 'HELPER_UNRESOLVED');
    world.endProcess(s!.pid);
    world.reusePid(s!.pid);
    const c = await classifyNow(store, world);
    assert.equal(c.r, 'R1', 'same ID, other creation time: the helper is gone');
  });

  await t.test('oracle unavailable, throwing, or answering something unexpected: unknown -> blocked', async () => {
    for (const answer of ['throw', { kind: 'error', code: 'EACCES' }, { kind: 'weird' }] as const) {
      const world = new SimWorld();
      const store = new SimStore();
      const s = await writerDiesAt(world, store, { crashAt: 'after-helper-record' });
      s!.writerDied(); // the helper actually exited, but the oracle cannot show it
      world.oracleAnswer = answer as never;
      const c = await classifyNow(store, world);
      assert.equal(c.r, 'HELPER_UNRESOLVED');
      const r = await runWorkRootTransaction(simPorts(world, store, { rootIds: { next: 2 } }).ports, { pathDigest: PATH_A });
      assert.equal(r.refusal, 'not-continuable');
      assert.equal(store.kinds().length, 2, 'creation refused for that path');
    }
  });

  await t.test('helperTermination: positive answers only', async () => {
    const rec = { pid: 10, creationTime: '5' } as Parameters<typeof helperTermination>[0];
    assert.equal(await helperTermination(rec, { query: () => ({ kind: 'no-process' }) }), 'terminated');
    assert.equal(await helperTermination(rec, { query: () => ({ kind: 'process', creationTime: '6' }) }), 'terminated');
    assert.equal(await helperTermination(rec, { query: () => ({ kind: 'process', creationTime: '5' }) }), 'alive');
    assert.equal(await helperTermination(rec, { query: () => ({ kind: 'error', code: 'x' }) }), 'unknown');
    assert.equal(await helperTermination(rec, { query: () => Promise.reject(new Error('timeout')) }), 'unknown');
    assert.equal(await helperTermination(rec, { query: () => null as never }), 'unknown');
  });
});

test('S3-L71 helper suspended after its last check, writer dies: blocked at every later time until positive termination', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  const clock = { now: T0 };
  const s = await writerDiesAt(world, store, { crashAt: 'after-go', helper: { onGo: 'suspend' }, clock });
  s!.writerDied();
  assert.equal(world.folders.size, 0, 'suspended before creating');
  let next = 2;
  for (const later of [1_000, 60_000, 3_600_000, 86_400_000, 30 * 86_400_000]) {
    clock.now = T0 + later;
    const r = await runWorkRootTransaction(simPorts(world, store, { clock, rootIds: { next: next++ } }).ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'not-continuable', `after ${later} ms`);
    assert.equal(r.classification!.finding, 'creation-unresolved');
  }
  // The helper resumes, creates, and exits: the oracle now shows termination and the disk decides.
  s!.resume();
  world.endProcess(s!.pid);
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R2', 'a folder of unknown provenance, never attributed to the old intent');
  assert.deepEqual(store.kinds(), ['intent', 'helper']);
});

test('S3-L72 helper exit never observed (10 s wait, terminate, 5 s more): the writer stops without classifying; the next writer blocks', async (t) => {
  await t.test('exit never arrives', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const sim = simPorts(world, store, { helper: { exit: 'never' } });
    const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    assert.equal(r.outcome, 'stopped');
    assert.equal(r.stop!.cause, 'helper-exit-unobserved');
    assert.deepEqual(store.kinds(), ['intent', 'helper'], 'no created or refused record although the helper reported creation');
    assert.deepEqual(sim.helper.last.log, ['go', 'terminate']);
    assert.equal(r.lock.released, true);
    const next = await runWorkRootTransaction(simPorts(world, store, { rootIds: { next: 2 } }).ports, { pathDigest: PATH_A });
    assert.equal(next.refusal, 'not-continuable');
    assert.equal(next.classification!.finding, 'creation-unresolved');
    world.oracleAnswer = { kind: 'error', code: 'ETIMEDOUT' };
    assert.equal((await classifyNow(store, world)).r, 'HELPER_UNRESOLVED');
    world.oracleAnswer = null;
    world.endProcess(sim.helper.last.pid);
    assert.equal((await classifyNow(store, world)).r, 'R2');
  });
  await t.test('exit arrives only after terminate: observed, but the outcome is not trusted only if the line or code is wrong', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const sim = simPorts(world, store, { helper: { exit: 'after-terminate' } });
    const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    assert.deepEqual(sim.helper.last.log, ['go', 'terminate']);
    assert.equal(r.outcome, 'ready', 'the exit was positively observed (code 0) and the result line was valid');
  });
  await t.test('ready-line failure with a helper that never exits: stop as exit unobserved', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const r = await runWorkRootTransaction(simPorts(world, store, { helper: { ready: 'malformed', exit: 'never' } }).ports, { pathDigest: PATH_A });
    assert.equal(r.stop!.cause, 'helper-exit-unobserved');
    assert.deepEqual(store.kinds(), ['intent']);
  });
});

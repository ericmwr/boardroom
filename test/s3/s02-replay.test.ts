/**
 * S3.1 path-level replay and classification (Assignment 005B.3B): P1 to P7,
 * R1 to R8, D1 to D17, verification states. Matrix rows: S3-L15, S3-L17,
 * S3-L21, S3-L58, S3-L61, S3-L63, S3-L64, S3-L65, S3-L66. EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { type Classification, classifyPath, type DiskObservation, operatorMessage, selectPath } from '../../src/workroot/replay.ts';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { sha256Hex } from '../../src/workroot/journal-schema.ts';
import { endedProcess, History, PATH_A, simPorts, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

const NOW = new Date(T0 + 3_600_000);

async function classify(store: SimStore, world: SimWorld, path = PATH_A, disk?: DiskObservation): Promise<Classification> {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: NOW });
  return classifyPath(selectPath(a, path), disk ?? world.observe(path), world.oracle());
}

function setup(): { store: SimStore; world: SimWorld; h: History } {
  const store = new SimStore();
  const world = new SimWorld();
  return { store, world, h: new History(store, world) };
}

test('S3-L64 P1: live owner, then a refused request for the same path: the owner stands', async () => {
  const { store, world, h } = setup();
  h.full(uuid(1));
  const p = endedProcess(world);
  h.intent(uuid(2)).helper(uuid(2), p.pid, p.creationTime).refused(uuid(2), 'exists');
  const c = await classify(store, world);
  assert.equal(c.r, 'R6');
  assert.equal(c.status, 'OK');
  assert.equal(c.rootIdPrefix, uuid(1).replace(/-/g, '').slice(0, 8));
  assert.deepEqual(c.history, { refused: 1, dangling: 0 });
  assert.doesNotMatch(operatorMessage(c), /remov|delet/i, 'no instruction about the folder');
});

test('S3-L65 P5 two live rootIds and P7 a dangling intent after a live created: R8, fail closed', async (t) => {
  await t.test('P5', async () => {
    const { store, world, h } = setup();
    h.full(uuid(1));
    const id2 = world.newIdentity();
    const p = endedProcess(world);
    h.intent(uuid(2)).helper(uuid(2), p.pid, p.creationTime).created(uuid(2), id2);
    for (const disk of [world.observe(PATH_A), { path: 'absent' } as const]) {
      const c = await classify(store, world, PATH_A, disk);
      assert.equal(c.r, 'R8');
      assert.equal(c.finding, 'journal-contradictory');
      assert.equal(c.continuation, 'none');
      assert.notEqual(c.status, 'OK');
      assert.equal(c.readiness, disk.path === 'absent' ? 'PREREQUISITES_MISSING' : 'BLOCKED');
    }
    const r = await runWorkRootTransaction(simPorts(world, store).ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'journal-contradictory');
  });
  await t.test('P7', async () => {
    const { store, world, h } = setup();
    h.full(uuid(1));
    h.intent(uuid(3));
    const c = await classify(store, world);
    assert.equal(c.r, 'R8');
    assert.deepEqual(selectPath(analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: NOW }), PATH_A), { kind: 'contradictory', reason: 'intent-after-live' });
  });
});

test('S3-L66 P2, P3, P3b, P4 and P6 (section 19.2; P6 as replaced by section 23)', async (t) => {
  await t.test('P2: A dangling (helper terminated), then B created: B owns; A ignored', async () => {
    const { store, world, h } = setup();
    const pa = endedProcess(world);
    h.intent(uuid(1)).helper(uuid(1), pa.pid, pa.creationTime);
    h.full(uuid(2));
    const c = await classify(store, world);
    assert.equal(c.r, 'R6');
    assert.equal(c.rootIdPrefix, uuid(2).replace(/-/g, '').slice(0, 8));
    assert.deepEqual(c.history, { refused: 0, dangling: 1 });
    assert.equal(world.oracleQueries.length, 0, 'a dangling intent before a live owner needs no termination query');
  });
  await t.test('P3 and P3b: three refusals: R2 with the folder, R1 without', async () => {
    const { store, world, h } = setup();
    for (const n of [1, 2, 3]) {
      const p = endedProcess(world);
      h.intent(uuid(n)).helper(uuid(n), p.pid, p.creationTime).refused(uuid(n));
    }
    const absent = await classify(store, world);
    assert.equal(absent.r, 'R1');
    assert.equal(absent.d, 'D1');
    assert.equal(absent.continuation, 'new-creation');
    assert.equal(absent.finding, 'interrupted-or-refused-attempt');
    world.createFolder(PATH_A);
    const present = await classify(store, world);
    assert.equal(present.r, 'R2');
    assert.equal(present.d, 'D2');
    assert.equal(present.status, 'EXISTS_NOT_OWNED');
    assert.equal(present.readiness, 'BLOCKED');
    assert.deepEqual(present.history, { refused: 3, dangling: 0 });
  });
  await t.test('P4: abandonment is deferred in S3; a workroot-abandoned record is an unknown kind (CORRUPT)', async () => {
    const { store, world, h } = setup();
    h.full(uuid(1));
    const rec = { schema: 1, kind: 'workroot-abandoned', rootId: uuid(1), at: new Date(T0 + 99_000).toISOString(), tool: 'boardroom-s3.1-005B.3B', reason: 'operator', observed: 'path-absent' };
    const { canonicalJson, recordDigest } = await import('../../src/workroot/journal-schema.ts');
    store.bytes = Buffer.concat([store.bytes!, Buffer.from(`${canonicalJson({ ...rec, digest: recordDigest(rec) })}\n`)]);
    const c = await classify(store, world);
    assert.equal(c.finding, 'journal-corrupt');
    assert.notEqual(c.status, 'OK');
  });
  await t.test('P6 (section 23): A dangling with a live helper blocks B, however much time passes; positive termination unblocks', async () => {
    const { store, world, h } = setup();
    const p = world.newProcess(); // alive
    h.intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime);
    const clock = { now: T0 + 1000 };
    for (const later of [0, 60_000, 3_600_000, 30 * 86_400_000]) {
      clock.now = T0 + 10_000 + later;
      const r = await runWorkRootTransaction(simPorts(world, store, { clock }).ports, { pathDigest: PATH_A });
      assert.equal(r.refusal, 'not-continuable');
      assert.equal(r.classification!.finding, 'creation-unresolved');
    }
    world.endProcess(p.pid);
    const r = await runWorkRootTransaction(simPorts(world, store, { clock, rootIds: { next: 2 } }).ports, { pathDigest: PATH_A });
    assert.equal(r.outcome, 'ready', 'after positive termination B proceeds (P2)');
  });
});

test('S3-L15 identity changes after R6: other file ID, same file ID with another birth time, other volume', async () => {
  for (const change of ['fileId', 'creationTime', 'volumeSerial'] as const) {
    const { store, world, h } = setup();
    h.full(uuid(1));
    const f = world.folders.get(PATH_A)!;
    f.identity = { ...f.identity, [change]: change === 'creationTime' ? '1' : 'ff' };
    const c = await classify(store, world);
    assert.equal(c.r, 'R5', change);
    assert.equal(c.status, 'INVALID');
    assert.equal(c.readiness, 'BLOCKED');
    assert.equal(c.finding, 'identity-differs');
  }
  const { store, world, h } = setup();
  h.full(uuid(1));
  world.folders.get(PATH_A)!.ancestors[0] = { volumeSerial: 'a1b2c3d4', fileId: '6' };
  assert.equal((await classify(store, world)).finding, 'ancestor-differs');
});

test('S3-L17 R6, then the path is absent without abandonment: R7 ABSENT, creation refused (abandonment deferred)', async () => {
  const { store, world, h } = setup();
  h.full(uuid(1));
  world.folders.delete(PATH_A);
  const c = await classify(store, world);
  assert.equal(c.r, 'R7');
  assert.equal(c.d, 'D15');
  assert.equal(c.status, 'ABSENT');
  assert.equal(c.readiness, 'PREREQUISITES_MISSING');
  assert.equal(c.finding, 'journaled-root-missing');
  assert.equal(c.continuation, 'none');
  const r = await runWorkRootTransaction(simPorts(world, store, { rootIds: { next: 9 } }).ports, { pathDigest: PATH_A });
  assert.equal(r.refusal, 'not-continuable');
  assert.equal(store.records().length, 6, 'nothing appended');
});

test('S3-L21 two live rootIds with created for one path: R8, blocked if the folder exists, creation refused', async () => {
  const { store, world, h } = setup();
  const id1 = world.createFolder(PATH_A);
  const id2 = world.newIdentity();
  const p1 = endedProcess(world);
  const p2 = endedProcess(world);
  h.intent(uuid(1)).helper(uuid(1), p1.pid, p1.creationTime).created(uuid(1), id1);
  h.intent(uuid(2)).helper(uuid(2), p2.pid, p2.creationTime).created(uuid(2), id2);
  const c = await classify(store, world);
  assert.equal(c.r, 'R8');
  assert.equal(c.status, 'EXISTS_NOT_OWNED');
  assert.equal(c.readiness, 'BLOCKED');
  world.folders.delete(PATH_A);
  const c2 = await classify(store, world);
  assert.equal(c2.status, 'ABSENT');
  assert.equal(c2.readiness, 'PREREQUISITES_MISSING');
  const r = await runWorkRootTransaction(simPorts(world, store).ports, { pathDigest: PATH_A });
  assert.equal(r.refusal, 'journal-contradictory');
});

test('S3-L58 a recorded verification failure is permanent: no replay or later record makes it owned', async () => {
  // created with verify not ok
  const a = setup();
  const id = a.world.createFolder(PATH_A);
  const p = endedProcess(a.world);
  a.h.intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id, 'extra-entry');
  for (let i = 0; i < 3; i++) {
    const c = await classify(a.store, a.world);
    assert.equal(c.r, 'R5');
    assert.equal(c.d, 'D14');
    assert.equal(c.verification, 'failed');
  }
  // any later record for that rootId is an impossible sequence (CORRUPT), never ownership
  a.h.verified(uuid(1), id);
  assert.equal((await classify(a.store, a.world)).finding, 'journal-corrupt');

  // verified with result failed
  const b = setup();
  const id2 = b.world.createFolder(PATH_A);
  const p2 = endedProcess(b.world);
  b.h.intent(uuid(1)).helper(uuid(1), p2.pid, p2.creationTime).created(uuid(1), id2).verifyFailed(uuid(1));
  const c = await classify(b.store, b.world);
  assert.equal(c.r, 'R5');
  assert.equal(c.verification, 'failed');
  b.world.folders.delete(PATH_A);
  assert.equal((await classify(b.store, b.world)).r, 'R5', 'even with the folder gone');
  const r = await runWorkRootTransaction(simPorts(b.world, b.store).ports, { pathDigest: PATH_A });
  assert.equal(r.refusal, 'not-continuable');
  b.h.marker(uuid(1), { identity: id2, digest: sha256Hex('m'), size: 10 });
  assert.equal((await classify(b.store, b.world)).finding, 'journal-corrupt');
});

test('S3-L61 D7: a partial or foreign marker is never overwritten, completed or removed; resume refused', async () => {
  for (const marker of [{ state: 'unproven', reason: 'partial' }, { state: 'unproven', reason: 'invalid' }, { state: 'complete', identity: { volumeSerial: '1', fileId: '2', creationTime: '3' }, digest: sha256Hex('x'), size: 9, rootId: uuid(77) }] as const) {
    const { store, world, h } = setup();
    const id = world.createFolder(PATH_A);
    const p = endedProcess(world);
    h.intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id).verified(uuid(1), id);
    world.folders.get(PATH_A)!.marker = structuredClone(marker);
    const c = await classify(store, world);
    assert.equal(c.d, 'D7');
    assert.equal(c.status, 'INCOMPLETE');
    assert.equal(c.readiness, 'BLOCKED');
    assert.equal(c.continuation, 'none');
    const sim = simPorts(world, store);
    const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'not-continuable');
    assert.deepEqual(world.folders.get(PATH_A)!.marker, marker, 'the marker file is untouched');
  }
});

test('S3-L63 D4, D8, D9, D12, D13, D14: R5 each; nothing recreated or removed', async (t) => {
  const base = (stage: 'created' | 'verified' | 'marker' | 'ready') => {
    const s = setup();
    s.h.full(uuid(1));
    // trim the history back to the stage
    const keep = { created: 3, verified: 4, marker: 5, ready: 6 }[stage];
    const lines = s.store.bytes!.toString('ascii').split('\n').filter((l) => l.length > 0).slice(0, keep);
    s.store.bytes = Buffer.from(`${lines.join('\n')}\n`);
    const f = s.world.folders.get(PATH_A)!;
    if (stage === 'created' || stage === 'verified') f.marker = { state: 'absent' };
    if (stage !== 'ready') f.attempts = { state: 'absent' };
    return s;
  };
  const cases: [string, ReturnType<typeof base>, (f: ReturnType<typeof base>) => void, string, string][] = [
    ['D4 entry before verification', base('created'), (s) => { s.world.folders.get(PATH_A)!.otherEntries = 0; s.world.folders.get(PATH_A)!.marker = { state: 'unproven', reason: 'partial' }; }, 'D4', 'unexpected-entry'],
    ['D8 marker missing', base('marker'), (s) => { s.world.folders.get(PATH_A)!.marker = { state: 'absent' }; }, 'D8', 'marker-missing'],
    ['D9 marker digest differs', base('marker'), (s) => { const m = s.world.folders.get(PATH_A)!.marker; if (m.state === 'complete') m.digest = sha256Hex('other'); }, 'D9', 'marker-differs'],
    ['D12 attempts missing', base('ready'), (s) => { s.world.folders.get(PATH_A)!.attempts = { state: 'absent' }; }, 'D12', 'attempts-missing-or-differs'],
    ['D12 attempts identity differs', base('ready'), (s) => { const a = s.world.folders.get(PATH_A)!.attempts; if (a.state === 'present') a.identity = { ...a.identity, fileId: 'eeee' }; }, 'D12', 'attempts-missing-or-differs'],
    ['D13 unexpected entry', base('ready'), (s) => { s.world.folders.get(PATH_A)!.otherEntries = 1; }, 'D13', 'unexpected-entry'],
  ];
  for (const [name, s, mutate, d, finding] of cases) {
    await t.test(name, async () => {
      mutate(s);
      const snapshot = structuredClone(s.world.folders.get(PATH_A));
      const c = await classify(s.store, s.world);
      assert.equal(c.r, 'R5');
      assert.equal(c.d, d);
      assert.equal(c.finding, finding);
      const before = s.store.bytes!.length;
      const r = await runWorkRootTransaction(simPorts(s.world, s.store, { rootIds: { next: 30 } }).ports, { pathDigest: PATH_A });
      assert.equal(r.refusal, 'not-continuable');
      assert.equal(s.store.bytes!.length, before);
      assert.deepEqual(s.world.folders.get(PATH_A), snapshot, 'nothing recreated or removed');
    });
  }
  await t.test('D14 is covered by S3-L58; contract A or B failing now is R5 too', async () => {
    const s = base('ready');
    s.world.folders.get(PATH_A)!.contractA = 'fail';
    assert.equal((await classify(s.store, s.world)).finding, 'contract-a-failed');
    const s2 = base('ready');
    const a = s2.world.folders.get(PATH_A)!.attempts;
    if (a.state === 'present') a.contractB = 'fail';
    assert.equal((await classify(s2.store, s2.world)).finding, 'contract-b-failed');
  });
});

test('S3.1 classification table: R1 to R8 and every D row reachable in S3 (diagnostic reference)', async (t) => {
  await t.test('D1/R1 journal absent and path absent: new creation allowed', async () => {
    const world = new SimWorld();
    const c = await classifyPath(selectPath(analyzeJournal({ contractJ: { status: 'holds' }, bytes: null, currentUserSidDigest: USER, now: NOW }), PATH_A), { path: 'absent' }, world.oracle());
    assert.equal(c.r, 'R1');
    assert.equal(c.continuation, 'new-creation');
    assert.equal(c.finding, 'none');
  });
  await t.test('journal absent and folder present: EXISTS_NOT_OWNED (no adoption, marker never decides)', async () => {
    const world = new SimWorld();
    world.createFolder(PATH_A);
    world.folders.get(PATH_A)!.marker = { state: 'complete', identity: world.newIdentity(), digest: sha256Hex('m'), size: 5, rootId: uuid(1) };
    const c = await classifyPath(selectPath(analyzeJournal({ contractJ: { status: 'holds' }, bytes: null, currentUserSidDigest: USER, now: NOW }), PATH_A), world.observe(PATH_A), world.oracle());
    assert.equal(c.status, 'EXISTS_NOT_OWNED');
    assert.equal(c.continuation, 'none');
  });
  await t.test('D3/R3a, D5/R3b, D6, D10/R4, D11, R6', async () => {
    const s = setup();
    const id = s.world.createFolder(PATH_A);
    const p = endedProcess(s.world);
    s.h.intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id);
    let c = await classify(s.store, s.world);
    assert.deepEqual([c.r, c.d, c.status, c.verification, c.continuation], ['R3a', 'D3', 'INCOMPLETE', 'unknown', 'none']);
    s.h.verified(uuid(1), id);
    c = await classify(s.store, s.world);
    assert.deepEqual([c.r, c.d, c.verification, c.continuation], ['R3b', 'D5', 'passed', 'resume-c5']);
    const mid = s.world.newIdentity();
    const content = JSON.stringify({ schema: 1, rootId: uuid(1) });
    s.world.folders.get(PATH_A)!.marker = { state: 'complete', identity: mid, digest: sha256Hex(content), size: content.length, rootId: uuid(1) };
    c = await classify(s.store, s.world);
    assert.deepEqual([c.d, c.finding, c.continuation], ['D6', 'marker-not-journaled', 'none']);
    s.h.marker(uuid(1), { identity: mid, digest: sha256Hex(content), size: content.length });
    c = await classify(s.store, s.world);
    assert.deepEqual([c.r, c.d, c.continuation], ['R4', 'D10', 'resume-c6']);
    const aid = s.world.newIdentity();
    s.world.folders.get(PATH_A)!.attempts = { state: 'present', identity: aid, plainDirectory: true, empty: true, contractB: 'pass' };
    c = await classify(s.store, s.world);
    assert.deepEqual([c.d, c.finding, c.continuation], ['D11', 'attempts-not-journaled', 'none']);
    s.h.ready(uuid(1), aid);
    c = await classify(s.store, s.world);
    assert.deepEqual([c.r, c.status, c.readiness], ['R6', 'OK', 'MET']);
  });
  await t.test('inspection uncertain or contract A unknown: UNCERTAIN, never OK', async () => {
    const s = setup();
    s.h.full(uuid(1));
    assert.equal((await classify(s.store, s.world, PATH_A, { path: 'uncertain', reason: 'probe-timeout' })).status, 'UNCERTAIN');
    s.world.folders.get(PATH_A)!.contractA = 'unknown';
    assert.equal((await classify(s.store, s.world)).status, 'UNCERTAIN');
  });
  await t.test('D16: tail unresolved or corrupt: existing folder EXISTS_NOT_OWNED, absent ABSENT', async () => {
    const s = setup();
    s.h.full(uuid(1));
    s.store.bytes = s.store.bytes!.subarray(0, s.store.bytes!.length - 3);
    const c = await classify(s.store, s.world);
    assert.deepEqual([c.d, c.status, c.finding, c.readiness], ['D16', 'EXISTS_NOT_OWNED', 'journal-tail-unresolved', 'BLOCKED']);
    s.world.folders.delete(PATH_A);
    const c2 = await classify(s.store, s.world);
    assert.deepEqual([c2.status, c2.readiness], ['ABSENT', 'PREREQUISITES_MISSING']);
  });
});

test('S3-L08 (operator text, library level) no message recommends removing a folder', async () => {
  const s = setup();
  s.world.createFolder(PATH_A);
  const c = await classify(s.store, s.world);
  const text = operatorMessage(c);
  assert.match(text, /no proof that it created it/);
  assert.match(text, /does not recommend removing it/);
  assert.doesNotMatch(text, /abandon/i, 'the abandonment sentence is dropped in S3');
});

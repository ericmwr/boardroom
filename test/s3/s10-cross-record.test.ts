/**
 * A-022-05 (Architect, Review 022): cross-record identity consistency
 * (Assignment 005B.3B.1).
 *
 * Each case starts from a correct history, changes one field of one
 * record and re-digests it, so every record is individually valid and
 * correctly digested, yet the records no longer identify the same objects.
 * The selected outcome is the one already used for impossible sequences:
 * the whole journal is CORRUPT (reason cross-record-inconsistent), which
 * gives R8 / D16 for the path (never OK, never a continuation), refuses
 * every writer with journal-corrupt, and leaves the journal byte for byte
 * unchanged. Recorded failures that describe the mismatch that caused them
 * stay TRUSTED. EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { type JournalRecord, type RecordBody, type RecordKind, serializeRecord, sha256Hex } from '../../src/workroot/journal-schema.ts';
import { classifyPath, selectPath } from '../../src/workroot/replay.ts';
import { readinessView, type ReadinessObserver } from '../../src/workroot/readiness-view.ts';
import { endedProcess, History, PATH_A, PATH_B, simPorts, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

const NOW = new Date(T0 + 3_600_000);
const analyze = (bytes: Buffer | null) => analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: USER, now: NOW });

/** Rewrites the first record of `kind` (optionally of `rootId`) through `mutate`, re-digested: individually valid. */
function tamper(store: SimStore, kind: RecordKind, mutate: (r: Record<string, unknown>) => void, rootId?: string): void {
  const lines = store.bytes!.toString('ascii').split('\n').filter((l) => l.length > 0);
  const i = lines.findIndex((l) => {
    const r = JSON.parse(l) as JournalRecord;
    return r.kind === kind && (rootId === undefined || r.rootId === rootId);
  });
  assert.ok(i >= 0, `no ${kind}`);
  const r = JSON.parse(lines[i]!) as Record<string, unknown>;
  delete r.digest;
  mutate(r);
  lines[i] = serializeRecord(r as unknown as RecordBody).toString('ascii').trimEnd();
  store.bytes = Buffer.from(`${lines.join('\n')}\n`, 'ascii');
  assert.equal(analyze(store.bytes).validLineCount, lines.length, 'every record still individually valid');
}

function fullWorld(): { world: SimWorld; store: SimStore } {
  const world = new SimWorld();
  const store = new SimStore();
  new History(store, world).full(uuid(1));
  return { world, store };
}

function r3bWorld(): { world: SimWorld; store: SimStore; h: History } {
  const world = new SimWorld();
  const store = new SimStore();
  const id = world.createFolder(PATH_A);
  const p = endedProcess(world);
  const h = new History(store, world).intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id).verified(uuid(1), id);
  return { world, store, h };
}

function r4World(): { world: SimWorld; store: SimStore } {
  const { world, store, h } = r3bWorld();
  const f = world.folders.get(PATH_A)!;
  const mid = world.newIdentity();
  const content = JSON.stringify({ schema: 1, rootId: uuid(1) });
  f.marker = { state: 'complete', identity: mid, digest: sha256Hex(content), size: content.length, rootId: uuid(1) };
  h.marker(uuid(1), { identity: mid, digest: sha256Hex(content), size: content.length });
  return { world, store };
}

function staticObserver(world: SimWorld, store: SimStore): ReadinessObserver {
  return {
    writerPresence: async () => ({ kind: 'none' }),
    generation: async () => ({ kind: 'present', dev: '1', ino: '2', size: store.bytes!.length, mtimeNs: '1' }),
    contractJ: async () => ({ status: 'holds' }),
    readJournal: async () => ({ kind: 'bytes', bytes: Buffer.from(store.bytes!) }),
    inspect: async () => world.observe(PATH_A),
  };
}

const bump = (hex: string): string => (hex === 'f' ? 'e' : `${hex.slice(0, -1)}${hex.endsWith('f') ? '0' : 'f'}`);
const bumpDec = (d: string): string => (BigInt(d) + 1n).toString();

/** Asserts the fail-closed outcome through analysis, replay, readiness and an attempted writer. */
async function assertFailClosed(world: SimWorld, store: SimStore, code: string): Promise<void> {
  const a = analyze(store.bytes);
  assert.equal(a.state, 'CORRUPT');
  assert.equal(a.reason, 'cross-record-inconsistent');
  assert.equal(a.inconsistency, code);
  const c = await classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle());
  assert.deepEqual([c.r, c.d, c.continuation], ['R8', 'D16', 'none']);
  assert.notEqual(c.status, 'OK');
  const v = await readinessView(staticObserver(world, store), { pathDigest: PATH_A, currentUserSidDigest: USER, now: NOW, tokenElevated: false, oracle: world.oracle() });
  assert.notEqual(v.status, 'OK');
  assert.equal(v.classification!.r, 'R8');
  const before = Buffer.from(store.bytes!);
  const sim = simPorts(world, store, { clock: { now: NOW.getTime() } });
  const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
  assert.equal(r.refusal, 'journal-corrupt');
  assert.equal(r.refusalDetail, 'cross-record-inconsistent');
  assert.deepEqual(store.bytes, before, 'preserved byte for byte');
  assert.equal(sim.helper.sessions.length, 0);
}

test('A-022-05 baseline: the untampered histories are TRUSTED (R6 OK, R3b resume-c5, R4 resume-c6)', async () => {
  for (const [w, expect] of [[fullWorld(), 'OK'], [r3bWorld(), 'resume-c5'], [r4World(), 'resume-c6']] as const) {
    const a = analyze(w.store.bytes);
    assert.equal(a.state, 'TRUSTED');
    const c = await classifyPath(selectPath(a, PATH_A), w.world.observe(PATH_A), w.world.oracle());
    assert.equal(expect === 'OK' ? c.status : c.continuation, expect);
  }
});

test('A-022-05 contradictory records from an otherwise OK history: CORRUPT, R8, never OK', async (t) => {
  const cases: [string, RecordKind, (r: Record<string, unknown>) => void, string][] = [
    ['verified identity: volume serial differs from created', 'workroot-verified', (r) => ((r.identity as { volumeSerial: string }).volumeSerial = bump((r.identity as { volumeSerial: string }).volumeSerial)), 'X3-verified-identity'],
    ['verified identity: directory file ID differs from created', 'workroot-verified', (r) => ((r.identity as { fileId: string }).fileId = bump((r.identity as { fileId: string }).fileId)), 'X3-verified-identity'],
    ['verified identity: creation time differs from created', 'workroot-verified', (r) => ((r.identity as { creationTime: string }).creationTime = bumpDec((r.identity as { creationTime: string }).creationTime)), 'X3-verified-identity'],
    ['intent parent identity differs from its final ancestor', 'workroot-intent', (r) => (r.parentIdentity = { volumeSerial: 'a1b2c3d4', fileId: 'beef' }), 'X1-intent-parent'],
    ['created ancestor chain differs from the intent (verification passed)', 'workroot-created', (r) => ((r.ancestorIdentities as unknown[]).unshift({ volumeSerial: 'a1b2c3d4', fileId: '1' })), 'X3-created-ancestors'],
    ['created ancestor chain: one ancestor volume serial differs', 'workroot-created', (r) => ((r.ancestorIdentities as { volumeSerial: string }[])[0]!.volumeSerial = '99'), 'X3-created-ancestors'],
    ['marker on another volume than the root', 'workroot-marker', (r) => ((r.markerIdentity as { volumeSerial: string }).volumeSerial = '99'), 'X4-marker-binding'],
    ['ready attempts identity equals the marker', 'workroot-ready', () => {}, 'X5-ready-binding'],
  ];
  for (const [name, kind, mutate, code] of cases) {
    await t.test(name, async () => {
      const { world, store } = fullWorld();
      if (code === 'X5-ready-binding') {
        const marker = store.records().find((x) => x.kind === 'workroot-marker') as unknown as { markerIdentity: unknown };
        tamper(store, kind, (r) => (r.attemptsIdentity = structuredClone(marker.markerIdentity)));
      } else tamper(store, kind, mutate);
      await assertFailClosed(world, store, code);
    });
  }
  await t.test('marker identity equals the root itself', async () => {
    const { world, store } = fullWorld();
    const created = store.records().find((x) => x.kind === 'workroot-created') as unknown as { identity: unknown };
    tamper(store, 'workroot-marker', (r) => (r.markerIdentity = structuredClone(created.identity)));
    await assertFailClosed(world, store, 'X4-marker-binding');
  });
  await t.test('the same directory recorded as created by two rootIds (two paths)', async () => {
    const { world, store } = fullWorld();
    const h = new History(store, world);
    (h as unknown as { t: number }).t = T0 + 100_000;
    const a = store.records().find((x) => x.kind === 'workroot-created') as unknown as { identity: { volumeSerial: string; fileId: string; creationTime: string } };
    const p = endedProcess(world);
    h.intent(uuid(2), PATH_B).helper(uuid(2), p.pid, p.creationTime).created(uuid(2), { ...a.identity, creationTime: bumpDec(a.identity.creationTime) });
    await assertFailClosed(world, store, 'X2-created-identity-reused');
  });
});

test('A-022-05 contradictions at a resumable stage never yield resume-c5 or resume-c6', async (t) => {
  await t.test('R3b with a verified identity that differs from created: no resume-c5, no marker', async () => {
    const { world, store } = r3bWorld();
    tamper(store, 'workroot-verified', (r) => ((r.identity as { fileId: string }).fileId = bump((r.identity as { fileId: string }).fileId)));
    await assertFailClosed(world, store, 'X3-verified-identity');
    assert.equal(world.folders.get(PATH_A)!.marker.state, 'absent');
  });
  await t.test('R3b with created ancestors that differ from the intent and a passed verification: no resume-c5', async () => {
    const { world, store } = r3bWorld();
    tamper(store, 'workroot-created', (r) => ((r.ancestorIdentities as { fileId: string }[])[1]!.fileId = 'b0'));
    await assertFailClosed(world, store, 'X3-created-ancestors');
  });
  await t.test('R3b with a mismatched intent parent: no resume-c5', async () => {
    const { world, store } = r3bWorld();
    tamper(store, 'workroot-intent', (r) => (r.parentIdentity = { volumeSerial: 'a1b2c3d4', fileId: '5' }));
    await assertFailClosed(world, store, 'X1-intent-parent');
  });
  await t.test('R4 with a marker on another volume: no resume-c6, no attempts', async () => {
    const { world, store } = r4World();
    tamper(store, 'workroot-marker', (r) => ((r.markerIdentity as { volumeSerial: string }).volumeSerial = '77'));
    await assertFailClosed(world, store, 'X4-marker-binding');
    assert.equal(world.folders.get(PATH_A)!.attempts.state, 'absent');
  });
});

test('A-022-05 legitimate recorded failures that describe the mismatch stay TRUSTED', async (t) => {
  await t.test('helper reported other ancestors: verified failed helper-ancestor-differs is written and replays as R5 INVALID (D14)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const sim = simPorts(world, store, { helper: { helperAncestors: [{ volumeSerial: 'a1b2c3d4', fileId: '5' }, { volumeSerial: 'a1b2c3d4', fileId: 'b1' }] } });
    const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    assert.equal(r.stop!.detail, 'helper-ancestor-differs');
    const a = analyze(store.bytes);
    assert.equal(a.state, 'TRUSTED');
    const c = await classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle());
    assert.deepEqual([c.r, c.d, c.status, c.verification], ['R5', 'D14', 'INVALID', 'failed']);
  });
  await t.test('created with other ancestors and no verification on record (crash before C4 record): TRUSTED, R3a, blocked', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const id = world.createFolder(PATH_A);
    const p = endedProcess(world);
    new History(store, world).intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id);
    tamper(store, 'workroot-created', (r) => ((r.ancestorIdentities as { fileId: string }[])[1]!.fileId = 'b1'));
    const a = analyze(store.bytes);
    assert.equal(a.state, 'TRUSTED');
    const c = await classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle());
    assert.deepEqual([c.r, c.continuation], ['R3a', 'none']);
  });
  await t.test('helper verify identity-mismatch at creation: TRUSTED, R5 INVALID', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const sim = simPorts(world, store, { helper: { verify: 'identity-mismatch' } });
    await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    const a = analyze(store.bytes);
    assert.equal(a.state, 'TRUSTED');
    const c = await classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle());
    assert.deepEqual([c.r, c.status], ['R5', 'INVALID']);
  });
  await t.test('crossRecordViolation accepts every history the writer itself produced in this file', async () => {
    const m = await import('../../src/workroot/journal.ts');
    const { store } = fullWorld();
    assert.equal(m.crossRecordViolation(store.records()), null);
  });
});

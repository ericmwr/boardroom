/**
 * A-022-04 (Architect, Review 022): writer-side journal capacity
 * (Assignment 005B.3B.1).
 *
 * The reader rejects a journal over MAX_JOURNAL_BYTES as UNTRUSTED. Before
 * an operation that commits records, the writer reserves a conservative
 * bound for every record the operation may still append (the exact intent
 * line, then MAX_RECORD_BYTES plus its line feed for each later record,
 * over the longest branch) and refuses with `journal-capacity` before the
 * first mutation when the journal would exceed the bound. Each append is
 * checked again (defensive). Nothing is truncated, rotated, compacted or
 * repaired; a refusal leaves the journal byte for byte as it was and
 * creates no folder.
 *
 * Fixtures: synthetic TRUSTED journals of an exact byte size, built from
 * dangling intents for other paths whose ancestor file IDs are sized to
 * the byte. EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { type AncestorIdentity, canonicalJson, common, MAX_JOURNAL_BYTES, MAX_RECORD_BYTES, pathDigestOf, serializeRecord, sha256Hex } from '../../src/workroot/journal-schema.ts';
import { endedProcess, History, PATH_A, simPorts, type SimOptions, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

const RESERVED = MAX_RECORD_BYTES + 1;

// ---------------------------------------------------------------- exact-size filler

let fillerSeq = 0;
function fillerLine(n: number, extra: number): Buffer {
  // n ancestors; all but the last carry file IDs of length 1 + their share of `extra` (max 32).
  const anc: AncestorIdentity[] = [];
  let left = extra;
  for (let i = 0; i < n; i++) {
    const add = i === n - 1 ? 0 : Math.min(31, left);
    left -= add;
    anc.push({ volumeSerial: 'f', fileId: 'a'.repeat(1 + add) });
  }
  if (left !== 0) throw new Error('extra too large');
  const k = fillerSeq++;
  return serializeRecord({ ...common(uuid(100000 + k), new Date(T0 - 3_600_000 + k)), kind: 'workroot-intent', pathDigest: pathDigestOf(`C:\\Filler-${k}`), parentIdentity: anc[n - 1]!, ancestorIdentities: anc, helperSha256Prefix: '0123456789abcdef', userSidDigest: USER });
}
const baseSize = (n: number): number => {
  const save = fillerSeq;
  const b = fillerLine(n, 0).length;
  fillerSeq = save;
  return b;
};
const BASE = Array.from({ length: 41 }, (_, n) => (n === 0 ? 0 : baseSize(n)));
const BIG = BASE[40]! + 31 * 39;

/** One record of exactly `size` bytes, line feed included. */
function exactLine(size: number): Buffer {
  for (let n = 1; n <= 40; n++) {
    if (BASE[n]! <= size && size <= BASE[n]! + 31 * (n - 1)) {
      const l = fillerLine(n, size - BASE[n]!);
      assert.equal(l.length, size);
      return l;
    }
  }
  throw new Error(`no exact filler line of ${size} bytes`);
}

/** A TRUSTED journal of exactly `size` bytes (size 0 or at least two minimum lines). */
function filler(size: number): Buffer {
  fillerSeq = 0;
  const parts: Buffer[] = [];
  let left = size;
  while (left > 2 * BIG) {
    parts.push(exactLine(BIG));
    left -= BIG;
  }
  if (left > 0) {
    const a = Math.floor(left / 2);
    parts.push(exactLine(a), exactLine(left - a));
  }
  const b = Buffer.concat(parts);
  assert.equal(b.length, size);
  return b;
}

// ---------------------------------------------------------------- helpers

async function run(world: SimWorld, store: SimStore, o: SimOptions = {}) {
  const sim = simPorts(world, store, { clock: { now: T0 + 60_000 }, rootIds: { next: 1 }, ...o });
  const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
  return { r, sim };
}

const analyze = (bytes: Buffer | null) => analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: USER, now: new Date(T0 + 3_600_000) });

/** The new-creation reservation for rootId uuid(1) at T0 + 60 s (deterministic). */
async function newCreationReservation(): Promise<number> {
  const { r } = await run(new SimWorld(), new SimStore());
  assert.equal(r.outcome, 'ready');
  return r.capacity!.reservedBytes;
}

/** Store holding `fillerBytes` of filler followed by the R3b (and optionally R4) history of path A. */
function resumeStore(stage: 'c5' | 'c6', fillerBytes: number): { world: SimWorld; store: SimStore } {
  const world = new SimWorld();
  const store = new SimStore();
  store.bytes = filler(fillerBytes);
  const id = world.createFolder(PATH_A);
  const p = endedProcess(world);
  const h = new History(store, world).intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id).verified(uuid(1), id);
  if (stage === 'c6') {
    const f = world.folders.get(PATH_A)!;
    const mid = world.newIdentity();
    const content = JSON.stringify({ schema: 1, rootId: uuid(1) });
    f.marker = { state: 'complete', identity: mid, digest: sha256Hex(content), size: content.length, rootId: uuid(1) };
    h.marker(uuid(1), { identity: mid, digest: sha256Hex(content), size: content.length });
  }
  return { world, store };
}
function historyBytes(stage: 'c5' | 'c6'): number {
  const { store } = resumeStore(stage, 0);
  return store.bytes!.length;
}

// ---------------------------------------------------------------- tests

test('A-022-04 filler fixtures are TRUSTED journals of exact size', () => {
  for (const size of [0, 2 * BASE[1]!, 4097, 100_000, MAX_JOURNAL_BYTES]) {
    const b = filler(size);
    assert.equal(b.length, size);
    assert.equal(analyze(b).state, 'TRUSTED');
  }
  assert.equal(analyze(filler(MAX_JOURNAL_BYTES + 1)).reason, 'journal-oversize');
});

test('A-022-04 new creation: reservation, exact boundary, one byte over, room for the intent only', async (t) => {
  const R = await newCreationReservation();
  const intentLine = R - 5 * RESERVED;

  await t.test('empty journal: reservation is the exact intent line plus five maximal records; the run stays far inside the bound', async () => {
    const { r } = await run(new SimWorld(), new SimStore());
    assert.deepEqual(r.capacity, { existingBytes: 0, reservedBytes: R });
    assert.ok(intentLine > 0 && intentLine <= RESERVED);
  });

  await t.test('exact permitted boundary (existing + reservation = MAX_JOURNAL_BYTES): proceeds to ready, journal stays readable', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.bytes = filler(MAX_JOURNAL_BYTES - R);
    const { r } = await run(world, store);
    assert.equal(r.outcome, 'ready');
    assert.ok(store.bytes!.length <= MAX_JOURNAL_BYTES);
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });

  await t.test('one byte over the boundary: refused before C1, no record, no helper, no folder, journal unchanged', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.bytes = filler(MAX_JOURNAL_BYTES - R + 1);
    const before = Buffer.from(store.bytes);
    const { r, sim } = await run(world, store);
    assert.equal(r.refusal, 'journal-capacity');
    assert.equal(r.operation, 'none');
    assert.deepEqual(store.bytes, before);
    assert.equal(sim.helper.sessions.length, 0);
    assert.equal(world.folders.size, 0);
    assert.ok(!store.ops.some((o) => o.startsWith('append') || o === 'flush'));
  });

  await t.test('room for the intent but not for the rest of the operation: refused before the intent', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.bytes = filler(MAX_JOURNAL_BYTES - intentLine - 10);
    const before = Buffer.from(store.bytes);
    const { r, sim } = await run(world, store);
    assert.ok(store.bytes.length + intentLine <= MAX_JOURNAL_BYTES, 'the intent alone would fit');
    assert.equal(r.refusal, 'journal-capacity');
    assert.deepEqual(store.bytes, before);
    assert.equal(sim.helper.sessions.length, 0);
    assert.equal(world.folders.size, 0, 'no unjournaled directory from predictable lack of space');
  });

  await t.test('refusal branch at the exact boundary: the journal stays within the bound and readable', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.bytes = filler(MAX_JOURNAL_BYTES - R);
    const { r } = await run(world, store, { helper: { onGo: { refuse: 'access-denied' } } });
    assert.equal(r.stop!.cause, 'helper-refused');
    assert.ok(store.bytes!.length <= MAX_JOURNAL_BYTES);
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });

  await t.test('failed-verification branch at the exact boundary: within the bound and readable', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.bytes = filler(MAX_JOURNAL_BYTES - R);
    const { r } = await run(world, store, { c4: { contractAProbe: 'fail' } });
    assert.equal(r.stop!.cause, 'verification-failed');
    assert.ok(store.bytes!.length <= MAX_JOURNAL_BYTES);
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });

  await t.test('failed creation verify branch at the exact boundary: within the bound and readable', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.bytes = filler(MAX_JOURNAL_BYTES - R);
    const { r } = await run(world, store, { helper: { verify: 'not-protected' } });
    assert.equal(r.stop!.cause, 'created-verify-failed');
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });
});

for (const stage of ['c5', 'c6'] as const) {
  test(`A-022-04 resume ${stage.toUpperCase()}: exact boundary and one byte over`, async (t) => {
    const reserve = (stage === 'c5' ? 2 : 1) * RESERVED;
    const hist = historyBytes(stage);
    await t.test('exact boundary: resumes to ready, journal within the bound and readable', async () => {
      const { world, store } = resumeStore(stage, MAX_JOURNAL_BYTES - reserve - hist);
      assert.equal(store.bytes!.length + reserve, MAX_JOURNAL_BYTES);
      const { r } = await run(world, store);
      assert.equal(r.operation, `resume-${stage}`);
      assert.equal(r.outcome, 'ready');
      assert.deepEqual(r.capacity, { existingBytes: MAX_JOURNAL_BYTES - reserve, reservedBytes: reserve });
      assert.ok(store.bytes!.length <= MAX_JOURNAL_BYTES);
      assert.equal(analyze(store.bytes).state, 'TRUSTED');
    });
    await t.test('one byte over: refused before the marker write or mkdir, journal and disk unchanged', async () => {
      const { world, store } = resumeStore(stage, MAX_JOURNAL_BYTES - reserve - hist + 1);
      const before = Buffer.from(store.bytes!);
      const f = world.folders.get(PATH_A)!;
      const markerBefore = structuredClone(f.marker);
      const { r } = await run(world, store);
      assert.equal(r.refusal, 'journal-capacity');
      assert.deepEqual(store.bytes, before);
      assert.deepEqual(f.marker, markerBefore);
      assert.equal(f.attempts.state, 'absent');
    });
  });
}

test('A-022-04 existing oversized journal: refused as untrusted, preserved byte for byte, nothing created', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  store.bytes = filler(MAX_JOURNAL_BYTES + 1);
  assert.equal(store.bytes.length, MAX_JOURNAL_BYTES + 1);
  const before = Buffer.from(store.bytes);
  const { r, sim } = await run(world, store);
  assert.equal(r.refusal, 'journal-untrusted');
  assert.equal(r.refusalDetail, 'journal-oversize');
  assert.deepEqual(store.bytes, before);
  assert.equal(sim.helper.sessions.length, 0);
  assert.equal(world.folders.size, 0);
});

test('A-022-04 multibyte content: not representable in a record (ASCII only), so UTF-8 length equals the counted length', async () => {
  assert.throws(() => canonicalJson('caf\u00e9'), TypeError);
  assert.throws(() => canonicalJson('\u{1F600}'), TypeError);
  const line = serializeRecord({ ...common(uuid(1), new Date(T0)), kind: 'workroot-refused', reason: 'exists' });
  assert.equal(Buffer.byteLength(line.toString('latin1'), 'utf8'), line.length);
  const m = await import('../../src/workroot/creation.ts');
  // the bound counts bytes, line feeds included; equality is permitted (the reader rejects only larger files)
  assert.equal(m.withinCapacity(MAX_JOURNAL_BYTES - 10, 10), true);
  assert.equal(m.withinCapacity(MAX_JOURNAL_BYTES - 10, 11), false);
  assert.equal(m.reservationBytes('resume-c5'), 2 * RESERVED);
  assert.equal(m.reservationBytes('resume-c6'), RESERVED);
  assert.equal(m.reservationBytes('new-creation', 700), 700 + 5 * RESERVED);
});

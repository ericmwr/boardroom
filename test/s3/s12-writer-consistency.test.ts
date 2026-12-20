/**
 * A-022-06 (Architect, 005B.3B.2): writer/read consistency.
 *
 * Invariant: a successful writer result never depends on a journal
 * history that the same implementation's reader classifies as CORRUPT or
 * UNTRUSTED. Each candidate record is checked against the authoritative
 * history (the T3 replay plus this transaction's own records) with the
 * reader's own functions (parseLine, sequenceViolation,
 * crossRecordViolation) before it is appended; a contradiction stops the
 * transaction with `record-inconsistent`, appends nothing and runs no
 * later step.
 *
 * Each case injects an otherwise successful port result (marker write,
 * attempts mkdir, helper creation) that carries a contradictory identity.
 * EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { type FileIdentity, sha256Hex } from '../../src/workroot/journal-schema.ts';
import { classifyPath, type Classification, selectPath } from '../../src/workroot/replay.ts';
import { endedProcess, History, PATH_A, PATH_B, simPorts, type SimOptions, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

const NOW = new Date(T0 + 3_600_000);
const analyze = (bytes: Buffer | null) => analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: USER, now: NOW });

async function classify(world: SimWorld, store: SimStore, path = PATH_A): Promise<Classification> {
  return classifyPath(selectPath(analyze(store.bytes), path), world.observe(path), world.oracle());
}

type Tweak = (p: ReturnType<typeof simPorts>['ports'], world: SimWorld, calls: string[]) => void;

async function run(world: SimWorld, store: SimStore, o: SimOptions = {}, tweak?: Tweak) {
  const sim = simPorts(world, store, { clock: { now: T0 + 60_000 }, rootIds: { next: 50 }, ...o });
  const calls: string[] = [];
  const p = sim.ports;
  const wm = p.writeMarker;
  const ca = p.createAttempts;
  p.writeMarker = async (rootId) => {
    calls.push('writeMarker');
    return wm(rootId);
  };
  p.createAttempts = async () => {
    calls.push('createAttempts');
    return ca();
  };
  tweak?.(p, world, calls);
  const r = await runWorkRootTransaction(p, { pathDigest: PATH_A });
  return { r, sim, calls };
}

/** Wraps writeMarker so the marker on disk and the reported identity are `f(root, real)`. */
const markerAs = (f: (root: FileIdentity, real: FileIdentity) => FileIdentity): Tweak => (p, world) => {
  const inner = p.writeMarker;
  p.writeMarker = async (rootId) => {
    const m = await inner(rootId);
    if (!m.ok) return m;
    const fo = world.folders.get(PATH_A)!;
    const identity = f(fo.identity, m.identity);
    if (fo.marker.state === 'complete') fo.marker = { ...fo.marker, identity };
    return { ...m, identity };
  };
};

/** Wraps createAttempts so the attempts folder on disk and the reported identity are `f(root, marker, real)`. */
const attemptsAs = (f: (root: FileIdentity, marker: FileIdentity, real: FileIdentity) => FileIdentity): Tweak => (p, world) => {
  const inner = p.createAttempts;
  p.createAttempts = async () => {
    const a = await inner();
    if (!a.ok) return a;
    const fo = world.folders.get(PATH_A)!;
    const marker = fo.marker.state === 'complete' ? fo.marker.identity : a.identity;
    const identity = f(fo.identity, marker, a.identity);
    if (fo.attempts.state === 'present') fo.attempts = { ...fo.attempts, identity };
    return { ...a, identity };
  };
};

/** Path A stopped at R3b. */
function atR3b(): { world: SimWorld; store: SimStore; h: History } {
  const world = new SimWorld();
  const store = new SimStore();
  const id = world.createFolder(PATH_A);
  const p = endedProcess(world);
  const h = new History(store, world).intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id).verified(uuid(1), id);
  return { world, store, h };
}
/** Path A stopped at R4. */
function atR4(): { world: SimWorld; store: SimStore } {
  const { world, store, h } = atR3b();
  const f = world.folders.get(PATH_A)!;
  const mid = world.newIdentity();
  const content = JSON.stringify({ schema: 1, rootId: uuid(1) });
  f.marker = { state: 'complete', identity: mid, digest: sha256Hex(content), size: content.length, rootId: uuid(1) };
  h.marker(uuid(1), { identity: mid, digest: sha256Hex(content), size: content.length });
  return { world, store };
}

const otherVolume = (x: FileIdentity): FileIdentity => ({ ...x, volumeSerial: '99' });

/** Common proof for a refused contradictory record. */
async function assertStoppedSafely(o: { r: Awaited<ReturnType<typeof run>>['r']; calls: string[]; world: SimWorld; store: SimStore; before: Buffer; kind: string; laterStep?: string }): Promise<Classification> {
  const { r, calls, world, store, before, kind, laterStep } = o;
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stop!.cause, 'record-inconsistent');
  assert.notEqual(r.reportedStatus, 'OK');
  assert.deepEqual(r.appended.at(-1), { kind: `workroot-${kind}`, written: false, flushed: false });
  if (laterStep !== undefined) assert.ok(!calls.includes(laterStep), `${laterStep} never ran after the refusal`);
  assert.deepEqual(store.bytes!.subarray(0, before.length), before, 'earlier evidence intact');
  const a = analyze(store.bytes);
  assert.equal(a.state, 'TRUSTED', 'the journal the writer leaves is accepted by its own reader');
  const c = await classify(world, store);
  assert.notEqual(c.status, 'OK');
  assert.equal(c.continuation, 'none', 'the remaining objects are blocked, not continued');
  // A later writer changes nothing: no repair, adoption or deletion.
  const kept = Buffer.from(store.bytes!);
  const disk = structuredClone(world.observe(PATH_A));
  const again = await runWorkRootTransaction(simPorts(world, store, { clock: { now: T0 + 120_000 }, rootIds: { next: 90 } }).ports, { pathDigest: PATH_A });
  assert.notEqual(again.outcome, 'ready');
  assert.deepEqual(store.bytes, kept);
  assert.deepEqual(world.observe(PATH_A), disk);
  return c;
}

test('A-022-06 new creation: contradictory marker or attempts identities are never appended', async (t) => {
  const cases: [string, Tweak, 'marker' | 'ready', string | undefined][] = [
    ['marker on a different volume from the root', markerAs((_r, m) => otherVolume(m)), 'marker', 'createAttempts'],
    ['marker identity equal to the work root', markerAs((root) => ({ ...root })), 'marker', 'createAttempts'],
    ['attempts directory on a different volume', attemptsAs((_r, _m, a) => otherVolume(a)), 'ready', undefined],
    ['attempts identity equal to the root', attemptsAs((root) => ({ ...root })), 'ready', undefined],
    ['attempts identity equal to the marker', attemptsAs((_r, m) => ({ ...m })), 'ready', undefined],
  ];
  for (const [name, tweak, kind, laterStep] of cases) {
    await t.test(name, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      const { r, calls } = await run(world, store, { clock: { now: T0 } }, tweak);
      const expected = kind === 'marker' ? ['intent', 'helper', 'created', 'verified'] : ['intent', 'helper', 'created', 'verified', 'marker'];
      assert.deepEqual(store.kinds(), expected, 'no contradictory record appended');
      const c = await assertStoppedSafely({ r, calls, world, store, before: Buffer.alloc(0), kind, ...(laterStep === undefined ? {} : { laterStep }) });
      assert.equal(c.status, 'INCOMPLETE');
    });
  }
});

test('A-022-06 new creation: a created identity already recorded for another rootId is never appended', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  new History(store, world).full(uuid(1), PATH_B);
  const bIdentity = world.folders.get(PATH_B)!.identity;
  const before = Buffer.from(store.bytes!);
  const { r, calls } = await run(world, store, { clock: { now: T0 + 60_000 } }, (_p, w) => {
    const orig = w.newIdentity.bind(w);
    let first = true;
    w.newIdentity = () => {
      if (first) {
        first = false;
        // The helper "creates" a folder that reports B's volume serial and file ID. 005B.3C: its creation
        // time is a fresh one, so the helper protocol's own consistency rule (a folder is never older than
        // the helper process) does not stop it first and the writer's reader-rule check is what refuses it.
        return { ...bIdentity, creationTime: orig().creationTime };
      }
      return orig();
    };
  });
  assert.equal(r.stop!.cause, 'record-inconsistent');
  assert.equal(r.stop!.afterRecord, 'workroot-created', 'the created record is the one refused');
  assert.deepEqual(store.kinds().slice(-2), ['intent', 'helper'], 'no created record');
  assert.ok(!calls.includes('writeMarker'), 'no C4 or later step');
  assert.deepEqual(store.bytes!.subarray(0, before.length), before);
  assert.equal(analyze(store.bytes).state, 'TRUSTED');
  // Path A's folder exists without trusted evidence: not owned, blocked; path B is untouched and still OK.
  const a = await classify(world, store, PATH_A);
  assert.deepEqual([a.status, a.continuation], ['EXISTS_NOT_OWNED', 'none']);
  assert.equal((await classify(world, store, PATH_B)).status, 'OK');
  assert.ok(world.folders.has(PATH_A), 'no automatic deletion');
});

test('A-022-06 resume C5: contradictory marker identities are never appended', async (t) => {
  for (const [name, tweak] of [
    ['marker on a different volume from the root', markerAs((_r, m) => otherVolume(m))],
    ['marker identity equal to the work root', markerAs((root) => ({ ...root }))],
  ] as const) {
    await t.test(name, async () => {
      const { world, store } = atR3b();
      const before = Buffer.from(store.bytes!);
      const { r, calls } = await run(world, store, {}, tweak);
      assert.equal(r.operation, 'resume-c5');
      assert.deepEqual(store.bytes, before, 'nothing appended');
      const c = await assertStoppedSafely({ r, calls, world, store, before, kind: 'marker', laterStep: 'createAttempts' });
      assert.deepEqual([c.r, c.d], ['R3b', 'D6'], 'marker on disk but not journaled: blocked, not attested');
    });
  }
});

test('A-022-06 resume C6: contradictory attempts identities are never appended', async (t) => {
  for (const [name, tweak] of [
    ['attempts directory on a different volume', attemptsAs((_r, _m, a) => otherVolume(a))],
    ['attempts identity equal to the root', attemptsAs((root) => ({ ...root }))],
    ['attempts identity equal to the marker', attemptsAs((_r, m) => ({ ...m }))],
  ] as const) {
    await t.test(name, async () => {
      const { world, store } = atR4();
      const before = Buffer.from(store.bytes!);
      const { r, calls } = await run(world, store, {}, tweak);
      assert.equal(r.operation, 'resume-c6');
      assert.deepEqual(store.bytes, before, 'nothing appended');
      const c = await assertStoppedSafely({ r, calls, world, store, before, kind: 'ready' });
      assert.deepEqual([c.r, c.d], ['R4', 'D11'], 'attempts on disk but not journaled: blocked');
    });
  }
});

test('A-022-06 legitimate failure evidence stays recordable; X1 and X3 cannot be violated by the writer', async (t) => {
  await t.test('helper reports other ancestors: the failed verification describing the discrepancy is appended', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const { r } = await run(world, store, { clock: { now: T0 }, helper: { helperAncestors: [{ volumeSerial: 'a1b2c3d4', fileId: '5' }, { volumeSerial: 'a1b2c3d4', fileId: 'b1' }] } });
    assert.equal(r.stop!.cause, 'verification-failed');
    assert.equal(store.records().at(-1)!.kind, 'workroot-verified');
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });
  await t.test('C4 observes another identity: verified failed identity-differs is appended, not a contradictory passed record', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const { r } = await run(world, store, { clock: { now: T0 }, c4: { identity: { volumeSerial: 'a1b2c3d4', fileId: 'ffff', creationTime: '1' } } });
    assert.equal(r.stop!.detail, 'identity-differs');
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });
});

test('A-022-06 positive: creation and authorized resumes leave histories the reader accepts', async (t) => {
  await t.test('new creation to ready', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const { r } = await run(world, store, { clock: { now: T0 } });
    assert.equal(r.outcome, 'ready');
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
    assert.equal((await classify(world, store)).status, 'OK');
  });
  await t.test('resume C5 to ready', async () => {
    const { world, store } = atR3b();
    const { r } = await run(world, store);
    assert.deepEqual([r.operation, r.outcome], ['resume-c5', 'ready']);
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
    assert.equal((await classify(world, store)).status, 'OK');
  });
  await t.test('resume C6 to ready', async () => {
    const { world, store } = atR4();
    const { r } = await run(world, store);
    assert.deepEqual([r.operation, r.outcome], ['resume-c6', 'ready']);
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
    assert.equal((await classify(world, store)).status, 'OK');
  });
  await t.test('a second path after a first one (distinct identities) is accepted', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    new History(store, world).full(uuid(1), PATH_B);
    const { r } = await run(world, store);
    assert.equal(r.outcome, 'ready');
    assert.equal(analyze(store.bytes).state, 'TRUSTED');
  });
});

test('A-022-06 (005B.3C) the same reuse with B\'s old creation time is stopped earlier, by the helper protocol: nothing appended', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  new History(store, world).full(uuid(1), PATH_B);
  const bIdentity = world.folders.get(PATH_B)!.identity;
  const { r, calls } = await run(world, store, { clock: { now: T0 + 60_000 } }, (_p, w) => {
    const orig = w.newIdentity.bind(w);
    let first = true;
    w.newIdentity = () => {
      if (first) {
        first = false;
        return { ...bIdentity }; // older than the helper process that reports it
      }
      return orig();
    };
  });
  assert.equal(r.stop!.cause, 'helper-protocol');
  assert.match(r.stop!.detail!, /contradictory evidence: folder-older-than-helper/);
  assert.deepEqual(store.kinds().slice(-2), ['intent', 'helper'], 'no created record');
  assert.ok(!calls.includes('writeMarker'));
  assert.equal(analyze(store.bytes).state, 'TRUSTED');
});

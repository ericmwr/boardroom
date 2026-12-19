/**
 * Architect clarifications for 005B.3B:
 *   A-022-01 failed flush semantics (S3-L54 reconciled with S3-L55);
 *   A-022-02 consistent readiness observations G1 to G6 (pure function,
 *            the pure part of S3-L45; S3-L69 readiness part).
 * EC-2 only; injected observations; no production readiness change.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction, SimulatedCrash, type Checkpoint } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import type { RecordKind } from '../../src/workroot/journal-schema.ts';
import { classifyPath, type Classification, type DiskObservation, selectPath } from '../../src/workroot/replay.ts';
import { type Generation, type ReadinessObserver, readinessView } from '../../src/workroot/readiness-view.ts';
import type { Presence } from '../../src/workroot/writer-lock.ts';
import { PATH_A, PATH_B, simPorts, type SimOptions, SimStore, SimWorld, T0, USER } from './support/sim.ts';

const NOW = new Date(T0 + 3_600_000);

async function classifyBytes(bytes: Buffer | null, world: SimWorld, disk?: DiskObservation): Promise<Classification> {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: USER, now: NOW });
  return classifyPath(selectPath(a, PATH_A), disk ?? world.observe(PATH_A), world.oracle());
}

async function run(world: SimWorld, store: SimStore, o: SimOptions = {}) {
  const sim = simPorts(world, store, o);
  return runWorkRootTransaction(sim.ports, { pathDigest: o.pathDigest ?? PATH_A });
}

// ---------------------------------------------------------------- A-022-01

const FLUSH_CASES: { kind: RecordKind; present: [string, string]; lost: [string, string] }[] = [
  // [r, status] as a later reader classifies it with the record present (case B) and after its loss (case C)
  { kind: 'workroot-intent', present: ['R1', 'ABSENT'], lost: ['R1', 'ABSENT'] },
  { kind: 'workroot-helper', present: ['R1', 'ABSENT'], lost: ['R1', 'ABSENT'] },
  { kind: 'workroot-created', present: ['R3a', 'INCOMPLETE'], lost: ['R2', 'EXISTS_NOT_OWNED'] },
  { kind: 'workroot-verified', present: ['R3b', 'INCOMPLETE'], lost: ['R3a', 'INCOMPLETE'] },
  { kind: 'workroot-marker', present: ['R4', 'INCOMPLETE'], lost: ['R3b', 'INCOMPLETE'] },
  { kind: 'workroot-ready', present: ['R6', 'OK'], lost: ['R4', 'INCOMPLETE'] },
];

test('A-022-01 / S3-L54 a complete record whose flush failed, at every record of C1 to C6', async (t) => {
  for (const c of FLUSH_CASES) {
    await t.test(c.kind, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      store.faults = { flushFail: [c.kind] };
      const r = await run(world, store);
      // A. The writer's directly observed failure: stop at once, no retry, no next step, no durability claim.
      assert.equal(r.outcome, 'stopped');
      assert.equal(r.stop!.cause, 'flush-failed');
      assert.equal(r.stop!.afterRecord, c.kind);
      assert.notEqual(r.reportedStatus, 'OK', 'the writer never reports success after a failed flush');
      assert.deepEqual(r.appended[r.appended.length - 1], { kind: c.kind, written: true, flushed: false });
      assert.equal(store.ops.filter((o) => o === 'flush').length, r.appended.length, 'no flush retry');
      assert.equal(store.ops[store.ops.length - 1], 'flush', 'nothing after the failed flush');
      assert.equal(r.lock.released, true);
      store.faults = {};
      if (c.kind === 'workroot-helper') {
        // the helper never got go; it exits on end of input
        assert.equal(world.folders.size, 0);
      }
      // B. A later reader sees a clean, valid record: its content is established (truthful), not its durability.
      const b = await classifyBytes(store.bytes, world);
      assert.deepEqual([b.r, b.status], c.present);
      // C. The record later lost (for example at power loss): regression to an earlier, more blocked row, never OK.
      const lost = new SimStore();
      lost.bytes = Buffer.from(store.bytes!);
      lost.dropLine(c.kind);
      const l = await classifyBytes(lost.bytes, world);
      assert.deepEqual([l.r, l.status], c.lost);
      assert.notEqual(l.status, 'OK');
      // D. A partial or damaged record: tail unresolved, no evidence at all.
      const torn = Buffer.from(store.bytes!.subarray(0, store.bytes!.length - 5));
      const d = await classifyBytes(torn, world);
      assert.equal(d.finding, 'journal-tail-unresolved');
      assert.notEqual(d.status, 'OK');
    });
  }
});

test('A-022-01 explicit: a complete workroot-verified record whose flush failed', async (t) => {
  await t.test('the writer stops before C5 and reports the flush failure, never a durable verification', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    const r = await run(world, store);
    assert.equal(r.stop!.cause, 'flush-failed');
    assert.equal(r.reportedStatus, 'INCOMPLETE');
    assert.equal(world.folders.get(PATH_A)!.marker.state, 'absent', 'C5 never ran in the failing transaction');
    assert.ok(!r.appended.some((a) => a.kind === 'workroot-verified' && a.flushed));
  });
  await t.test('a later writer reads the record whole (section 22.3) and resumes C5; content is truthful, durability is not inferred', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    await run(world, store);
    store.faults = {};
    const c = await classifyBytes(store.bytes, world);
    assert.deepEqual([c.r, c.verification, c.continuation], ['R3b', 'passed', 'resume-c5']);
    assert.ok(!('durable' in c) && !('flushed' in c), 'the classification carries no durability claim');
    const r2 = await run(world, store, { rootIds: { next: 2 } });
    assert.equal(r2.operation, 'resume-c5');
    assert.equal(r2.outcome, 'ready');
  });
  await t.test('if that record is lost after the resume made later records durable: CORRUPT or regression, never OK', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    await run(world, store);
    store.faults = {};
    await run(world, store, { rootIds: { next: 2 } });
    assert.equal((await classifyBytes(store.bytes, world)).status, 'OK');
    // only the verified line lost (its pages dropped, later pages stored): impossible sequence -> CORRUPT
    const s1 = new SimStore();
    s1.bytes = Buffer.from(store.bytes!);
    s1.dropLine('workroot-verified');
    const c1 = await classifyBytes(s1.bytes, world);
    assert.equal(c1.finding, 'journal-corrupt');
    assert.notEqual(c1.status, 'OK');
    const again = await run(world, s1, { rootIds: { next: 3 } });
    assert.equal(again.refusal, 'journal-corrupt', 'no write and no continuation from incomplete history');
  });
});

test('A-022-01 no ownership upgrade from incomplete history: every subset of a complete history that is not the whole is never OK', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  await run(world, store);
  const lines = store.bytes!.toString('ascii').split('\n').filter((l) => l.length > 0);
  assert.equal(lines.length, 6);
  let ok = 0;
  for (let mask = 0; mask < 1 << lines.length; mask++) {
    const kept = lines.filter((_, i) => (mask & (1 << i)) !== 0);
    const bytes = kept.length === 0 ? Buffer.alloc(0) : Buffer.from(`${kept.join('\n')}\n`);
    const c = await classifyBytes(bytes, world);
    if (c.status === 'OK') {
      ok++;
      assert.equal(kept.length, lines.length, 'OK only with every record');
    }
  }
  assert.equal(ok, 1);
});

// ---------------------------------------------------------------- A-022-02

type Step = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6';

/** Readiness observer over the simulated machine; `after` runs an action after a step (round, step). */
function observer(world: SimWorld, store: SimStore, o: { presence?: (step: 'G1' | 'G5', round: number) => Presence | 'throw' | undefined; generation?: (step: 'G2' | 'G6', round: number) => Generation | 'throw' | undefined; read?: () => 'error' | 'throw' | undefined; inspect?: () => 'throw' | undefined; after?: (step: Step, round: number) => Promise<void> | void } = {}): ReadinessObserver & { calls: string[] } {
  let round = 0;
  const calls: string[] = [];
  let presenceCount = 0;
  let generationCount = 0;
  const after = async (s: Step): Promise<void> => {
    if (o.after !== undefined) await o.after(s, round);
  };
  return {
    calls,
    async writerPresence(): Promise<Presence> {
      const step = presenceCount++ % 2 === 0 ? 'G1' : 'G5';
      if (step === 'G1') round++;
      calls.push(`${step}:${round}`);
      const v = o.presence?.(step, round);
      await after(step);
      if (v === 'throw') throw new Error('pipe');
      return v ?? { kind: 'none' };
    },
    async generation(): Promise<Generation> {
      const step = generationCount++ % 2 === 0 ? 'G2' : 'G6';
      calls.push(`${step}:${round}`);
      const v = o.generation?.(step, round);
      const g: Generation = store.bytes === null ? { kind: 'absent' } : { kind: 'present', dev: '1', ino: '2', size: store.bytes.length, mtimeNs: store.mtimeNs.toString() };
      await after(step);
      if (v === 'throw') throw new Error('lstat');
      return v ?? g;
    },
    async contractJ() {
      return { status: 'holds' } as const;
    },
    async readJournal() {
      calls.push(`G3:${round}`);
      const v = o.read?.();
      if (v === 'throw') throw new Error('read');
      if (v === 'error') return { kind: 'error', code: 'EIO' } as const;
      const b = store.bytes === null ? ({ kind: 'absent' } as const) : ({ kind: 'bytes', bytes: Buffer.from(store.bytes) } as const);
      await after('G3');
      return b;
    },
    async inspect() {
      calls.push(`G4:${round}`);
      if (o.inspect?.() === 'throw') throw new Error('probe');
      const d = world.observe(PATH_A);
      await after('G4');
      return d;
    },
  };
}

const ctx = (world: SimWorld, tokenElevated: boolean | 'unknown' = false) => ({ pathDigest: PATH_A, currentUserSidDigest: USER, now: NOW, tokenElevated, oracle: world.oracle() });

/** A world whose path A stopped at R3b (resume C5 pending). */
async function r3b(): Promise<{ world: SimWorld; store: SimStore }> {
  const world = new SimWorld();
  const store = new SimStore();
  await assert.rejects(run(world, store, { crashAt: 'after-verified' }), SimulatedCrash);
  return { world, store };
}

test('A-022-02 / S3-L45 (pure part) G1 to G6 consistent readiness view', async (t) => {
  await t.test('quiet system: a ready root is OK in one round', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    const v = await readinessView(observer(world, store), ctx(world));
    assert.deepEqual([v.status, v.reason, v.rounds], ['OK', 'consistent', 1]);
  });

  await t.test('a whole transaction between G3 and G5, both presence checks seeing no writer: generation differs, one repeat, then consistent', async () => {
    const { world, store } = await r3b();
    let ran = false;
    const obs = observer(world, store, {
      after: async (s, round) => {
        if (s === 'G3' && round === 1 && !ran) {
          ran = true;
          const r = await run(world, store, { rootIds: { next: 5 } }); // the resume C5 and C6 completes entirely here
          assert.equal(r.outcome, 'ready');
        }
      },
    });
    const v = await readinessView(obs, ctx(world));
    assert.equal(v.rounds, 2, 'the first, mixed view (old journal, new disk) was discarded');
    assert.deepEqual([v.status, v.reason], ['OK', 'consistent']);
    assert.deepEqual(obs.calls.slice(0, 6), ['G1:1', 'G2:1', 'G3:1', 'G4:1', 'G5:1', 'G6:1']);
  });

  await t.test('the mixed view that was discarded is itself never OK (old journal R3b, new disk ready)', async () => {
    const { world, store } = await r3b();
    const old = Buffer.from(store.bytes!);
    await run(world, store, { rootIds: { next: 5 } });
    const c = await classifyBytes(old, world);
    assert.notEqual(c.status, 'OK');
    assert.equal(c.status, 'INVALID', 'a more restrictive outcome, never OK');
  });

  await t.test('transactions in both rounds: UNCERTAIN "journal changed during inspection"', async () => {
    const { world, store } = await r3b();
    let next = 10;
    const obs = observer(world, store, {
      after: async (s) => {
        if (s === 'G4') await run(world, store, { pathDigest: `${next.toString(16).padStart(2, '0')}${'0'.repeat(62)}`, rootIds: { next: next++ } });
      },
    });
    const v = await readinessView(obs, ctx(world));
    assert.deepEqual([v.status, v.reason, v.rounds], ['UNCERTAIN', 'journal-changed-during-inspection', 2]);
  });

  await t.test('a transaction between G2 and G3 (read size differs from the recorded generation): repeat', async () => {
    const { world, store } = await r3b();
    let ran = false;
    const obs = observer(world, store, {
      after: async (s) => {
        if (s === 'G2' && !ran) {
          ran = true;
          await run(world, store, { pathDigest: PATH_B, rootIds: { next: 7 } });
        }
      },
    });
    const v = await readinessView(obs, ctx(world));
    assert.equal(v.rounds, 2);
    assert.equal(v.status, 'INCOMPLETE');
  });

  await t.test('resumed C5 marker write that crashes before its record, between G3 and G4: generation unchanged, still never OK', async () => {
    const { world, store } = await r3b();
    let gen: string | null = null;
    const obs = observer(world, store, {
      after: async (s) => {
        if (s === 'G2') gen = store.mtimeNs.toString();
        if (s === 'G3') await assert.rejects(run(world, store, { crashAt: 'after-marker-write', rootIds: { next: 5 } }), SimulatedCrash);
      },
    });
    const v = await readinessView(obs, ctx(world));
    assert.equal(store.mtimeNs.toString(), gen, 'the disk changed but the journal generation did not');
    assert.equal(v.rounds, 1, 'the generation check did not detect it (stated limitation)');
    assert.equal(v.classification!.d, 'D6');
    assert.equal(v.status, 'INCOMPLETE');
  });

  await t.test('resumed C6 attempts mkdir that crashes before its record, between G3 and G4: generation unchanged, never OK', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await assert.rejects(run(world, store, { crashAt: 'after-marker' }), SimulatedCrash);
    const obs = observer(world, store, {
      after: async (s) => {
        if (s === 'G3') await assert.rejects(run(world, store, { crashAt: 'after-attempts', rootIds: { next: 5 } }), SimulatedCrash);
      },
    });
    const v = await readinessView(obs, ctx(world));
    assert.equal(v.rounds, 1);
    assert.equal(v.classification!.d, 'D11');
    assert.notEqual(v.status, 'OK');
  });

  await t.test('a resumed operation that changes the disk and crashes, then another read: same blocked state, never OK', async () => {
    const { world, store } = await r3b();
    await assert.rejects(run(world, store, { crashAt: 'after-marker-write', rootIds: { next: 5 } }), SimulatedCrash);
    const v = await readinessView(observer(world, store), ctx(world));
    assert.deepEqual([v.status, v.classification!.d], ['INCOMPLETE', 'D6']);
  });

  await t.test('writer active or busy at G1 or G5: UNCERTAIN', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    for (const step of ['G1', 'G5'] as const) {
      for (const kind of ['active', 'busy'] as const) {
        const v = await readinessView(observer(world, store, { presence: (s) => (s === step ? { kind } : undefined) }), ctx(world));
        assert.deepEqual([v.status, v.reason], ['UNCERTAIN', 'writer-active'], `${step} ${kind}`);
      }
    }
  });

  await t.test('S3-L69 (readiness part) unexpected lock and metadata errors: UNCERTAIN, never OK', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    const variants: [string, Parameters<typeof observer>[2], string][] = [
      ['presence error EACCES at G1', { presence: (s) => (s === 'G1' ? { kind: 'error', code: 'EACCES' } : undefined) }, 'synchronization-error'],
      ['presence error ETIMEDOUT at G5', { presence: (s) => (s === 'G5' ? { kind: 'error', code: 'ETIMEDOUT' } : undefined) }, 'synchronization-error'],
      ['presence throws', { presence: (s) => (s === 'G1' ? 'throw' : undefined) }, 'synchronization-error'],
      ['presence answers something unknown', { presence: () => ({ kind: 'maybe' }) as never }, 'synchronization-error'],
      ['generation error at G2', { generation: (s) => (s === 'G2' ? { kind: 'error', code: 'EACCES' } : undefined) }, 'metadata-error'],
      ['generation throws at G6', { generation: (s) => (s === 'G6' ? 'throw' : undefined) }, 'metadata-error'],
      ['read error (access denied, short read)', { read: () => 'error' }, 'read-failed'],
      ['read throws', { read: () => 'throw' }, 'read-failed'],
      ['inspection throws (probe timeout)', { inspect: () => 'throw' }, 'inspection-error'],
    ];
    for (const [name, o, reason] of variants) {
      const v = await readinessView(observer(world, store, o), ctx(world));
      assert.deepEqual([v.status, v.reason], ['UNCERTAIN', reason], name);
    }
  });

  await t.test('elevated or unknown token with a perfect root: UNCERTAIN, never OK (I-2)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    for (const tok of [true, 'unknown'] as const) {
      const v = await readinessView(observer(world, store), ctx(world, tok));
      assert.deepEqual([v.status, v.reason], ['UNCERTAIN', 'elevated-token']);
    }
  });

  await t.test('unresolved tail, corrupt journal and unresolved helper: never OK through the view', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    store.bytes = Buffer.concat([store.bytes!, Buffer.from('{"x"')]);
    assert.equal((await readinessView(observer(world, store), ctx(world))).status, 'EXISTS_NOT_OWNED');
    const w2 = new SimWorld();
    const s2 = new SimStore();
    await assert.rejects(run(w2, s2, { crashAt: 'after-go', helper: { onGo: 'suspend' } }), SimulatedCrash);
    const v = await readinessView(observer(w2, s2), ctx(w2));
    assert.equal(v.classification!.finding, 'creation-unresolved');
    assert.notEqual(v.status, 'OK');
  });

  await t.test('every pairing of a journal snapshot with an equal or later disk snapshot (no generation check at all): OK only for the final journal', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const snaps: { bytes: Buffer; disk: DiskObservation; final: boolean }[] = [];
    const snap = (): void => {
      snaps.push({ bytes: Buffer.from(store.bytes ?? Buffer.alloc(0)), disk: world.observe(PATH_A), final: false });
    };
    const points: Checkpoint[] = ['after-intent', 'after-ready-line', 'after-helper-record', 'after-go', 'after-result', 'after-created', 'after-c4', 'after-verified', 'after-marker-write', 'after-marker', 'after-attempts', 'after-ready'];
    // A creation that stops after verification, then a resume to the end; snapshots at every checkpoint of both.
    await assert.rejects(run(world, store, { crashAt: 'after-verified', checkpoint: (n) => (points.includes(n) ? snap() : undefined) }), SimulatedCrash);
    await run(world, store, { rootIds: { next: 2 }, checkpoint: (n) => (points.includes(n) ? snap() : undefined) });
    snaps[snaps.length - 1]!.final = true;
    let pairs = 0;
    for (let i = 0; i < snaps.length; i++) {
      for (let j = i; j < snaps.length; j++) {
        pairs++;
        const c = await classifyBytes(snaps[i]!.bytes, world, snaps[j]!.disk);
        if (c.status === 'OK') assert.ok(snaps[i]!.final, `journal snapshot ${i} with disk snapshot ${j} gave OK`);
      }
    }
    assert.ok(pairs > 50);
  });
});

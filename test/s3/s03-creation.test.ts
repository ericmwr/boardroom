/**
 * S3.1 creation orchestrator C0 to C6 in the writer transaction, against
 * the simulated helper (Assignment 005B.3B). Matrix rows: S3-L01 (library
 * part), S3-L02, S3-L04, S3-L06, S3-L07, S3-L08, S3-L09, S3-L10, S3-L11,
 * S3-L13, S3-L14 (state part), S3-L16, S3-L25, S3-L26, S3-L29, S3-L31,
 * S3-L55, S3-L59, S3-L62, S3-L68. EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { type Checkpoint, evaluateC0, runWorkRootTransaction, SimulatedCrash, type C0Observation } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { classifyPath, type Classification, operatorMessage, selectPath } from '../../src/workroot/replay.ts';
import type { RecordKind } from '../../src/workroot/journal-schema.ts';
import { HELPER_PREFIX, PATH_A, simPorts, type SimOptions, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

async function classifyNow(store: SimStore, world: SimWorld, path = PATH_A): Promise<Classification> {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: new Date(T0 + 60_000) });
  return classifyPath(selectPath(a, path), world.observe(path), world.oracle());
}

async function run(world: SimWorld, store: SimStore, o: SimOptions = {}) {
  const sim = simPorts(world, store, o);
  return { r: await runWorkRootTransaction(sim.ports, { pathDigest: o.pathDigest ?? PATH_A }), sim };
}

/** Runs and expects an injected crash; the lock is released either way. */
async function crash(world: SimWorld, store: SimStore, o: SimOptions) {
  const sim = simPorts(world, store, o);
  await assert.rejects(runWorkRootTransaction(sim.ports, { pathDigest: o.pathDigest ?? PATH_A }), SimulatedCrash);
  for (const s of sim.helper.sessions) s.writerDied();
  return sim;
}

test('S3-L01 C0 to C6 with the simulated helper: records in order, R6, lock released', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  const { r, sim } = await run(world, store);
  assert.equal(r.outcome, 'ready');
  assert.equal(r.operation, 'new-creation');
  assert.equal(r.reportedStatus, 'OK');
  assert.deepEqual(store.kinds(), ['intent', 'helper', 'created', 'verified', 'marker', 'ready']);
  assert.ok(r.appended.every((a) => a.written === true && a.flushed === true));
  assert.equal(r.lock.released, true);
  // every append is followed by its flush before anything else
  const ops = store.ops.filter((o) => o.startsWith('append') || o === 'flush');
  for (let i = 0; i < ops.length; i += 2) assert.equal(ops[i + 1], 'flush', `flush after ${ops[i]}`);
  assert.deepEqual(sim.helper.last.log, ['go']);
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R6');
  assert.equal(c.status, 'OK');
  assert.equal(c.readiness, 'MET');
});

test('S3-L02 C0 refusals: refused before C1, no record, no helper call, nothing created', async (t) => {
  const cases: [string, Partial<C0Observation>, string][] = [
    ['target exists', { target: 'exists' }, 'c0-target-exists'],
    ['target uncertain', { target: 'uncertain' }, 'c0-target-uncertain'],
    ['token elevated', { tokenElevated: true }, 'c0-token-elevated'],
    ['token elevation unknown', { tokenElevated: 'unknown' }, 'c0-token-unknown'],
    ['helper missing', { helper: 'missing' }, 'c0-helper-missing'],
    ['helper hash mismatch', { helper: 'hash-mismatch' }, 'c0-helper-hash-mismatch'],
    ...(['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'G9'] as const).map((v): [string, Partial<C0Observation>, string] => [`chain ${v}`, { chain: { failed: v } }, 'c0-chain-failed']),
    ['ancestor owner outside the allowed set (A-3A-1)', { ancestorOwners: 'outside-allowed-set' }, 'c0-ancestor-owner'],
    ['ancestor owner unknown', { ancestorOwners: 'unknown' }, 'c0-ancestor-owner'],
  ];
  for (const [name, c0, code] of cases) {
    await t.test(name, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      const { r, sim } = await run(world, store, { c0 });
      assert.equal(r.refusal, code);
      assert.equal(store.records().length, 0);
      assert.equal(sim.helper.sessions.length, 0, 'no helper call');
      assert.equal(world.folders.size, 0);
      assert.equal(r.lock.released, true);
    });
  }
  await t.test('journal UNTRUSTED, CORRUPT, UNCERTAIN, and a live rootId for the path: refused before C1', async () => {
    // (UNTRUSTED and UNCERTAIN: S3-L27; CORRUPT: S3-L52; live rootId: S3-L06.) A live rootId whose folder vanished:
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    world.folders.delete(PATH_A);
    const { r, sim } = await run(world, store, { rootIds: { next: 5 } });
    assert.equal(r.refusal, 'not-continuable');
    assert.equal(sim.helper.sessions.length, 0);
  });
  await t.test('evaluateC0 accepts only an absent target with every check established', () => {
    const ok: C0Observation = { target: 'absent', tokenElevated: false, userSidDigest: USER, helper: 'pinned', chain: 'pass', ancestorOwners: 'allowed', parentRights: 'safe', separation: 'pass', volume: 'ntfs-fixed', ancestorIdentities: [{ volumeSerial: '1', fileId: '2' }], helperSha256Prefix: HELPER_PREFIX };
    assert.deepEqual(evaluateC0(ok), { ok: true });
    assert.equal((evaluateC0({ ...ok, ancestorIdentities: [] }) as { reason: string }).reason, 'c0-no-ancestors');
  });
});

test('S3-L31 V4 refusals before C1: FAT, exFAT, ReFS, removable, network, RAM disk, unknown volume', async () => {
  for (const volume of ['fat', 'exfat', 'refs', 'removable', 'network', 'ram-disk', 'unknown'] as const) {
    const world = new SimWorld();
    const store = new SimStore();
    const { r, sim } = await run(world, store, { c0: { volume } });
    assert.equal(r.refusal, 'c0-unsupported-volume');
    assert.equal(r.refusalDetail, volume);
    assert.equal(store.records().length, 0);
    assert.equal(sim.helper.sessions.length, 0);
  }
});

test('S3-L04 the helper returns exists after C1 (race): workroot-refused, EXISTS_NOT_OWNED, nothing written into the folder', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  world.createFolder(PATH_A);
  const snapshot = structuredClone(world.folders.get(PATH_A));
  world.diskOverride = { path: 'absent' }; // T6 saw the path absent; the folder appears before C2
  const { r } = await run(world, store, { c0: { target: 'absent' } });
  world.diskOverride = null;
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stop!.cause, 'helper-refused');
  assert.equal(r.stop!.detail, 'exists');
  assert.equal(r.reportedStatus, 'EXISTS_NOT_OWNED');
  assert.deepEqual(store.kinds(), ['intent', 'helper', 'refused']);
  assert.deepEqual(world.folders.get(PATH_A), snapshot);
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R2');
  assert.equal(c.status, 'EXISTS_NOT_OWNED');
});

test('S3-L29 helper refusals ancestor-reparse, path-not-canonical, unsupported-volume: workroot-refused, nothing created', async () => {
  for (const reason of ['ancestor-reparse', 'path-not-canonical', 'unsupported-volume', 'parent-missing', 'deadline-exceeded', 'token-elevated', 'access-denied']) {
    const world = new SimWorld();
    const store = new SimStore();
    const { r } = await run(world, store, { helper: { onGo: { refuse: reason } } });
    assert.equal(r.stop!.cause, 'helper-refused');
    assert.equal(r.stop!.detail, reason);
    assert.deepEqual(store.kinds(), ['intent', 'helper', 'refused']);
    assert.equal(world.folders.size, 0);
    assert.equal((await classifyNow(store, world)).r, 'R1');
  }
});

test('S3-L06 repeated request after R6; resume after R3 and R4; never a second folder', async (t) => {
  await t.test('after R6: no-op with report', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await run(world, store);
    const before = store.bytes!.length;
    const { r, sim } = await run(world, store, { rootIds: { next: 9 } });
    assert.equal(r.outcome, 'already-ready');
    assert.equal(r.reportedStatus, 'OK');
    assert.equal(store.bytes!.length, before);
    assert.equal(sim.helper.sessions.length, 0);
    assert.equal(world.folders.size, 1);
  });
  await t.test('R3b (verified, no marker): resume C5 then C6, same rootId', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await crash(world, store, { crashAt: 'after-verified' });
    assert.equal((await classifyNow(store, world)).r, 'R3b');
    const { r, sim } = await run(world, store, { rootIds: { next: 9 } });
    assert.equal(r.outcome, 'ready');
    assert.equal(r.operation, 'resume-c5');
    assert.equal(sim.helper.sessions.length, 0, 'no second helper call, no second folder');
    assert.deepEqual(store.kinds(), ['intent', 'helper', 'created', 'verified', 'marker', 'ready']);
    assert.equal(new Set(store.records().map((x) => x.rootId)).size, 1);
  });
  await t.test('R4 (marker, no attempts): resume C6', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await crash(world, store, { crashAt: 'after-marker' });
    assert.equal((await classifyNow(store, world)).r, 'R4');
    const { r } = await run(world, store, { rootIds: { next: 9 } });
    assert.equal(r.outcome, 'ready');
    assert.equal(r.operation, 'resume-c6');
    assert.equal(world.folders.size, 1);
  });
  await t.test('R3a stays blocked in S3 (no re-verify)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await crash(world, store, { crashAt: 'after-created' });
    const { r, sim } = await run(world, store, { rootIds: { next: 9 } });
    assert.equal(r.refusal, 'not-continuable');
    assert.equal(r.classification!.r, 'R3a');
    assert.equal(sim.helper.sessions.length, 0);
  });
});

test('S3-L07 fault after C1 (path absent): R1; a new creation proceeds with a new rootId', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  await crash(world, store, { crashAt: 'after-intent' });
  assert.deepEqual(store.kinds(), ['intent']);
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R1');
  assert.equal(c.status, 'ABSENT');
  assert.equal(c.continuation, 'new-creation');
  const { r } = await run(world, store, { rootIds: { next: 2 } });
  assert.equal(r.outcome, 'ready');
  assert.deepEqual(new Set(store.records().map((x) => x.rootId)), new Set([uuid(1), uuid(2)]));
});

test('S3-L08 fault after C2 before C3: R2, EXISTS_NOT_OWNED, no deletion, section 19.3 guidance', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  await crash(world, store, { crashAt: 'after-result' });
  assert.deepEqual(store.kinds(), ['intent', 'helper']);
  assert.equal(world.folders.size, 1, 'the helper created the folder');
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R2');
  assert.equal(c.status, 'EXISTS_NOT_OWNED');
  assert.equal(c.readiness, 'BLOCKED');
  assert.match(operatorMessage(c), /does not recommend removing it/);
  const { r } = await run(world, store, { rootIds: { next: 2 } });
  assert.equal(r.refusal, 'not-continuable');
  assert.equal(world.folders.size, 1, 'nothing deleted');
});

test('S3-L09 fault after C3: R3a blocked (verification unknown); after a durable passed record: R3b, resume allowed', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  await crash(world, store, { crashAt: 'after-created' });
  let c = await classifyNow(store, world);
  assert.deepEqual([c.r, c.verification, c.continuation, c.readiness], ['R3a', 'unknown', 'none', 'BLOCKED']);
  const w2 = new SimWorld();
  const s2 = new SimStore();
  await crash(w2, s2, { crashAt: 'after-verified' });
  c = await classifyNow(s2, w2);
  assert.deepEqual([c.r, c.verification, c.continuation], ['R3b', 'passed', 'resume-c5']);
});

test('S3-L10 partial marker (fault during C5): INCOMPLETE, resume refused, marker never overwritten', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  await crash(world, store, { marker: 'partial-crash' });
  assert.deepEqual(store.kinds(), ['intent', 'helper', 'created', 'verified']);
  const c = await classifyNow(store, world);
  assert.equal(c.status, 'INCOMPLETE');
  assert.equal(c.d, 'D7');
  const { r } = await run(world, store, { rootIds: { next: 2 } });
  assert.equal(r.refusal, 'not-continuable');
  assert.deepEqual(world.folders.get(PATH_A)!.marker, { state: 'unproven', reason: 'partial' });
});

test('S3-L11 fault after C5, before C6: R4; resume of C6 allowed', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  await crash(world, store, { crashAt: 'after-marker' });
  const c = await classifyNow(store, world);
  assert.deepEqual([c.r, c.d, c.continuation], ['R4', 'D10', 'resume-c6']);
});

test('S3-L13 append or flush failure at C1, C3, C5, C6 (and the helper and verified records): stop, no further write, no retry', async (t) => {
  const kinds: RecordKind[] = ['workroot-intent', 'workroot-helper', 'workroot-created', 'workroot-verified', 'workroot-marker', 'workroot-ready'];
  for (const kind of kinds) {
    for (const mode of ['append-nothing', 'append-partial', 'flush'] as const) {
      await t.test(`${kind}: ${mode}`, async () => {
        const world = new SimWorld();
        const store = new SimStore();
        store.faults = mode === 'flush' ? { flushFail: [kind] } : { appendFail: { [kind]: { mode: mode === 'append-nothing' ? 'nothing' : 'partial' } } };
        const { r, sim } = await run(world, store);
        assert.equal(r.outcome, 'stopped');
        assert.equal(r.stop!.cause, mode === 'flush' ? 'flush-failed' : 'append-failed');
        assert.equal(r.stop!.afterRecord, kind);
        const appendsOfKind = store.ops.filter((o) => o === `append:${kind}`).length;
        assert.equal(appendsOfKind, 1, 'no retry');
        assert.equal(store.ops[store.ops.length - 1], mode === 'flush' ? 'flush' : `append:${kind}`, 'nothing after the failed step');
        const last = r.appended[r.appended.length - 1]!;
        assert.equal(last.kind, kind);
        assert.equal(last.flushed, false, 'never reported as flushed');
        assert.equal(r.lock.released, true);
        if (kind === 'workroot-helper') assert.equal(sim.helper.last.go, false, 'go is never sent without a flushed helper record');
        // The next transaction classifies the tail and the state.
        const next = await run(world, store, { rootIds: { next: 9 } });
        if (mode === 'append-partial') assert.equal(next.r.refusal, 'journal-tail-unresolved');
        else assert.notEqual(next.r.refusal, 'journal-tail-unresolved');
      });
    }
  }
});

test('S3-L14 (state part) helper protocol violations: outcome unknown, no created, R1 or R2 from the disk', async (t) => {
  const cases: [string, SimOptions['helper'], 'R1' | 'R2'][] = [
    ['no ready line (end of output)', { ready: 'eof' }, 'R1'],
    ['ready line timeout', { ready: 'timeout' }, 'R1'],
    ['malformed ready line', { ready: 'malformed' }, 'R1'],
    ['unknown field in ready line', { ready: 'extra-field' }, 'R1'],
    ['oversize ready line', { ready: 'oversize' }, 'R1'],
    ['no result line after go (timeout)', { onGo: 'no-line' }, 'R1'],
    ['malformed result line', { onGo: 'malformed' }, 'R1'],
    ['unknown field in result line (after creating)', { onGo: 'unknown-field' }, 'R2'],
    ['unknown refusal code', { onGo: 'unknown-code' }, 'R1'],
    ['oversize result line (after creating)', { onGo: 'oversize' }, 'R2'],
    ['non-zero exit after creating', { exitCode: 3 }, 'R2'],
  ];
  for (const [name, helper, expected] of cases) {
    await t.test(name, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      const { r } = await run(world, store, { helper: { exit: 'normal', ...helper } });
      assert.equal(r.outcome, 'stopped');
      assert.equal(r.stop!.cause, 'helper-protocol');
      assert.ok(!store.kinds().includes('created'));
      assert.ok(!store.kinds().includes('refused'));
      const c = await classifyNow(store, world);
      assert.equal(c.r, expected);
    });
  }
});

test('S3-L16 helper ancestor identity differs from C0: R5 after C3; stop', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  const { r } = await run(world, store, { helper: { helperAncestors: [{ volumeSerial: 'a1b2c3d4', fileId: '5' }, { volumeSerial: 'a1b2c3d4', fileId: 'bad' }] } });
  assert.equal(r.stop!.cause, 'verification-failed');
  assert.equal(r.stop!.detail, 'helper-ancestor-differs');
  assert.equal(r.reportedStatus, 'INVALID');
  assert.deepEqual(store.kinds(), ['intent', 'helper', 'created', 'verified']);
  assert.equal(store.records()[3]!.kind === 'workroot-verified' && (store.records()[3] as { result: string }).result, 'failed');
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R5');
  assert.equal(c.d, 'D14');
});

test('S3-L25 helper read-back verdicts (extra entry, not protected, wrong owner, IO/NP flag, missing entry) and C4 failures: R5; stop', async (t) => {
  for (const verify of ['extra-entry', 'not-protected', 'wrong-owner', 'inherit-flags', 'missing-entry'] as const) {
    await t.test(`verify ${verify}`, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      const { r } = await run(world, store, { helper: { verify } });
      assert.equal(r.stop!.cause, 'created-verify-failed');
      assert.deepEqual(store.kinds(), ['intent', 'helper', 'created']);
      assert.equal((await classifyNow(store, world)).r, 'R5');
    });
  }
  const c4: [string, SimOptions['c4'], string][] = [
    ['identity differs (lstat)', { identity: { volumeSerial: 'a1b2c3d4', fileId: 'dead', creationTime: '1' } }, 'identity-differs'],
    ['ancestor differs now', { ancestors: [{ volumeSerial: '9', fileId: '9' }] }, 'ancestor-differs'],
    ['contract A from the handle read fails', { contractAHelper: 'fail' }, 'contract-a-helper'],
    ['contract A from the probe fails', { contractAProbe: 'fail' }, 'contract-a-probe'],
    ['folder not empty', { entries: 1 }, 'not-empty'],
  ];
  for (const [name, o, check] of c4) {
    await t.test(`C4: ${name}`, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      const { r } = await run(world, store, { c4: o });
      assert.equal(r.stop!.cause, 'verification-failed');
      assert.equal(r.stop!.detail, check);
      const c = await classifyNow(store, world);
      assert.equal(c.r, 'R5');
      assert.equal(c.verification, 'failed');
    });
  }
});

test('S3-L26 attempts\\ with an explicit or extra inherited entry at C6 (contract B fails): R5', async () => {
  const world = new SimWorld();
  const store = new SimStore();
  const { r } = await run(world, store, { attempts: 'contract-b-failed' });
  assert.equal(r.stop!.cause, 'contract-b-failed');
  assert.equal(r.reportedStatus, 'INVALID');
  assert.ok(!store.kinds().includes('ready'));
  const c = await classifyNow(store, world);
  assert.equal(c.r, 'R5');
  assert.equal(c.finding, 'contract-b-failed');
});

test('S3-L55 interrupted C4 with no durable outcome (crash, failed append, failed flush and later loss): R3a, unknown, blocked; C5 refused', async (t) => {
  const check = async (store: SimStore, world: SimWorld): Promise<void> => {
    const c = await classifyNow(store, world);
    assert.equal(c.r, 'R3a');
    assert.equal(c.verification, 'unknown', 'reported as unknown, never as "did not fail"');
    assert.equal(c.continuation, 'none');
    const { r, sim } = await run(world, store, { rootIds: { next: 9 } });
    assert.equal(r.refusal, 'not-continuable');
    assert.equal(world.folders.get(PATH_A)!.marker.state, 'absent', 'C5 never ran');
    assert.equal(sim.helper.sessions.length, 0);
  };
  await t.test('crash during C4', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    await crash(world, store, { crashAt: 'after-c4' });
    await check(store, world);
  });
  await t.test('failed append of workroot-verified (nothing written)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { appendFail: { 'workroot-verified': { mode: 'nothing' } } };
    const { r } = await run(world, store);
    assert.equal(r.stop!.cause, 'append-failed');
    store.faults = {};
    await check(store, world);
  });
  await t.test('probe gives no answer at C4: nothing recorded, unknown', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const { r } = await run(world, store, { c4: { contractAProbe: 'unknown' } });
    assert.equal(r.stop!.cause, 'verification-unknown');
    assert.deepEqual(store.kinds(), ['intent', 'helper', 'created']);
    await check(store, world);
  });
  await t.test('failed flush of workroot-verified, record later lost (A-022-01 case C)', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = { flushFail: ['workroot-verified'] };
    const { r } = await run(world, store);
    assert.equal(r.stop!.cause, 'flush-failed');
    assert.equal(world.folders.get(PATH_A)!.marker.state, 'absent', 'the writer itself never runs C5 after a failed flush');
    store.faults = {};
    store.dropLine('workroot-verified');
    await check(store, world);
  });
});

test('S3-L59 D6: complete marker written, workroot-marker append fails: INCOMPLETE "marker not journaled", blocked', async () => {
  for (const fault of [{ appendFail: { 'workroot-marker': { mode: 'nothing' as const } } }, { flushFail: ['workroot-marker' as const] }]) {
    const world = new SimWorld();
    const store = new SimStore();
    store.faults = fault;
    await run(world, store);
    store.faults = {};
    if (store.kinds().includes('marker')) store.dropLine('workroot-marker'); // flush failed and the record was lost later
    const c = await classifyNow(store, world);
    assert.equal(c.d, 'D6');
    assert.equal(c.finding, 'marker-not-journaled');
    assert.equal(c.continuation, 'none');
    const { r } = await run(world, store, { rootIds: { next: 9 } });
    assert.equal(r.refusal, 'not-continuable');
  }
});

test('S3-L62 D11: attempts\\ created, then contract B interrupted or ready append fails: INCOMPLETE "attempts not journaled", blocked', async () => {
  const cases: SimOptions[] = [{ crashAt: 'after-attempts' }];
  for (const o of cases) {
    const world = new SimWorld();
    const store = new SimStore();
    await crash(world, store, o);
    const c = await classifyNow(store, world);
    assert.deepEqual([c.d, c.finding, c.continuation], ['D11', 'attempts-not-journaled', 'none']);
  }
  const world = new SimWorld();
  const store = new SimStore();
  store.faults = { appendFail: { 'workroot-ready': { mode: 'nothing' } } };
  await run(world, store);
  store.faults = {};
  const c = await classifyNow(store, world);
  assert.equal(c.d, 'D11');
  const { r } = await run(world, store, { rootIds: { next: 9 } });
  assert.equal(r.refusal, 'not-continuable');
});

test('S3-L68 clock: a record time more than 5 minutes in the future, or times going backwards: clock-inconsistent, refused', async (t) => {
  await t.test('future', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const clock = { now: T0 + 3_600_000 };
    await crash(world, store, { crashAt: 'after-intent', clock });
    clock.now = T0; // the clock went back an hour: the recorded intent now lies in the future
    const { r } = await run(world, store, { clock, rootIds: { next: 2 } });
    assert.equal(r.refusal, 'clock-inconsistent');
    assert.equal(store.records().length, 1);
  });
  await t.test('within the 5-minute tolerance: allowed', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const clock = { now: T0 + 240_000 };
    await crash(world, store, { crashAt: 'after-intent', clock });
    clock.now = T0;
    const { r } = await run(world, store, { clock, rootIds: { next: 2 } });
    assert.notEqual(r.refusal, 'clock-inconsistent');
  });
  await t.test('backwards between records', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const clock = { now: T0 + 10_000 };
    await crash(world, store, { crashAt: 'after-intent', clock, pathDigest: 'e'.repeat(64) });
    clock.now = T0;
    await crash(world, store, { crashAt: 'after-intent', clock, pathDigest: 'f'.repeat(64), rootIds: { next: 2 } });
    clock.now = T0 + 20_000;
    const { r } = await run(world, store, { clock, rootIds: { next: 3 } });
    assert.equal(r.refusal, 'clock-inconsistent');
  });
});

test('S3.1 crash at every checkpoint leaves a classifiable state that is never OK and never adopted', async () => {
  const points: Checkpoint[] = ['after-lock', 'after-bootstrap', 'after-replay', 'after-preflight', 'after-intent', 'after-spawn', 'after-ready-line', 'after-helper-record', 'after-go', 'after-result', 'after-created', 'after-c4', 'after-verified', 'after-marker-write', 'after-marker', 'after-attempts'];
  for (const p of points) {
    const world = new SimWorld();
    const store = new SimStore();
    await crash(world, store, { crashAt: p });
    const c = await classifyNow(store, world);
    assert.notEqual(c.status, 'OK', p);
    if (world.folders.size > 0 && c.rootIdPrefix === null) assert.equal(c.status, 'EXISTS_NOT_OWNED', `${p}: an unattributed folder is never owned`);
  }
});

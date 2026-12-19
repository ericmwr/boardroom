/**
 * A-022-03 (Architect, Review 022): current authorization before every
 * mutation (Assignment 005B.3B.1).
 *
 *   - Current-session evidence (known, non-elevated token of the configured
 *     user) is established under the lock before any journal bootstrap
 *     mutation (folders or journal file).
 *   - Both resume paths (C5 from R3b/D5, C6 from R4/D10) re-establish the
 *     common mutation conditions (token, user, chain V1 to V9 and G9,
 *     ancestor owners, parent replacement rights, separation, volume) plus
 *     resume-specific ones (target present, ancestor identities equal to
 *     the intent's, the root bound to the configured user, an unchanged
 *     classification on a fresh disk observation) before the marker write
 *     or the attempts mkdir. A resume does not need the helper.
 *
 * Every refusal is shown to happen before the prohibited mutation through
 * the recorded order of injected operations. EC-2 only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction, type ResumePreflight, type SessionObservation } from '../../src/workroot/creation.ts';
import { sha256Hex } from '../../src/workroot/journal-schema.ts';
import { endedProcess, History, PATH_A, simPorts, type SimOptions, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

const LATER = { now: T0 + 60_000 };

/** Runs one transaction with a shared log of every injected operation, in order. */
async function run(world: SimWorld, store: SimStore, o: SimOptions = {}, tweak?: (log: string[], ports: ReturnType<typeof simPorts>['ports']) => void) {
  const sim = simPorts(world, store, { clock: { ...LATER }, rootIds: { next: 50 }, ...o });
  const log: string[] = [];
  const p = sim.ports;
  const wrap = <K extends 'observeSession' | 'observeResume' | 'observeC0' | 'observeDisk' | 'writeMarker' | 'createAttempts'>(k: K): void => {
    const f = p[k] as (...a: unknown[]) => Promise<unknown>;
    (p as unknown as Record<string, unknown>)[k] = async (...a: unknown[]) => {
      log.push(k);
      return f(...a);
    };
  };
  for (const k of ['observeSession', 'observeResume', 'observeC0', 'observeDisk', 'writeMarker', 'createAttempts'] as const) wrap(k);
  const s = p.store as SimStore;
  const opsBefore = s.ops.length;
  const spawn = sim.helper.spawn.bind(sim.helper);
  sim.helper.spawn = async () => {
    log.push('helper.spawn');
    return spawn();
  };
  tweak?.(log, p);
  const r = await runWorkRootTransaction(p, { pathDigest: PATH_A });
  return { r, sim, log, storeOps: s.ops.slice(opsBefore) };
}

/** Path A stopped at R3b (verified passed, no marker): resume C5 pending. */
function atR3b(): { world: SimWorld; store: SimStore; h: History } {
  const world = new SimWorld();
  const store = new SimStore();
  const id = world.createFolder(PATH_A);
  const p = endedProcess(world);
  const h = new History(store, world).intent(uuid(1)).helper(uuid(1), p.pid, p.creationTime).created(uuid(1), id).verified(uuid(1), id);
  return { world, store, h };
}

/** Path A stopped at R4 (marker recorded, no attempts): resume C6 pending. */
function atR4(): { world: SimWorld; store: SimStore; h: History } {
  const { world, store, h } = atR3b();
  const f = world.folders.get(PATH_A)!;
  const mid = world.newIdentity();
  const content = JSON.stringify({ schema: 1, rootId: uuid(1) });
  f.marker = { state: 'complete', identity: mid, digest: sha256Hex(content), size: content.length, rootId: uuid(1) };
  h.marker(uuid(1), { identity: mid, digest: sha256Hex(content), size: content.length });
  return { world, store, h };
}

const RESUMES = [
  { name: 'resume C5 (R3b/D5)', setup: atR3b, op: 'resume-c5' as const, mutation: 'writeMarker' },
  { name: 'resume C6 (R4/D10)', setup: atR4, op: 'resume-c6' as const, mutation: 'createAttempts' },
];

function assertNothingMutated(world: SimWorld, store: SimStore, before: Buffer, log: string[], storeOps: string[], mutation: string): void {
  assert.ok(!log.includes(mutation), `${mutation} never called`);
  assert.ok(!log.includes('helper.spawn'), 'no helper');
  assert.ok(!storeOps.some((o) => o.startsWith('append') || o === 'flush' || o === 'create'), 'no journal write');
  assert.deepEqual(store.bytes, before, 'journal unchanged byte for byte');
  const f = world.folders.get(PATH_A)!;
  if (mutation === 'writeMarker') assert.equal(f.marker.state, 'absent');
  assert.equal(f.attempts.state, 'absent');
}

test('A-022-03 bootstrap: unsafe or unknown session evidence refuses before any folder or journal creation', async (t) => {
  const cases: [string, Partial<SessionObservation>, string][] = [
    ['elevated token', { tokenElevated: true }, 'session-token-elevated'],
    ['unknown token', { tokenElevated: 'unknown' }, 'session-token-unknown'],
    ['user SID digest unknown', { userSidDigest: 'unknown' }, 'session-user-unknown'],
    ['token of another user', { userSidDigest: sha256Hex('another-account') }, 'session-user-mismatch'],
  ];
  for (const [name, session, code] of cases) {
    await t.test(name, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      const { r, log, storeOps } = await run(world, store, { session });
      assert.equal(r.refusal, code);
      assert.deepEqual(log, ['observeSession'], 'refused right after the session observation');
      assert.deepEqual(storeOps, [], 'no contract J read, no ensureFolders, no journal creation');
      assert.equal(store.foldersPresent, false);
      assert.equal(store.bytes, null);
      assert.equal(world.folders.size, 0);
      assert.equal(r.lock.released, true);
    });
  }
  await t.test('a failing session observation is refused the same way', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const { r, storeOps } = await run(world, store, {}, (_l, p) => {
      p.observeSession = async () => {
        throw new Error('token query failed');
      };
    });
    assert.equal(r.refusal, 'session-token-unknown');
    assert.deepEqual(storeOps, []);
    assert.equal(store.bytes, null);
  });
  await t.test('safe session: bootstrap proceeds, session observed before any store operation', async () => {
    const world = new SimWorld();
    const store = new SimStore();
    const { r, log, storeOps } = await run(world, store, { clock: { now: T0 } });
    assert.equal(r.outcome, 'ready');
    assert.equal(log[0], 'observeSession');
    assert.equal(storeOps[0], 'contractJ');
    assert.ok(storeOps.indexOf('ensureFolders') > 0);
  });
});

for (const R of RESUMES) {
  test(`A-022-03 ${R.name}: current safety conditions re-established before the mutation`, async (t) => {
    await t.test('baseline: a safe resume proceeds, with the resume preflight and a fresh classification before the mutation, and no helper', async () => {
      const { world, store } = R.setup();
      const { r, log } = await run(world, store);
      assert.equal(r.operation, R.op);
      assert.equal(r.outcome, 'ready');
      const iPre = log.indexOf('observeResume');
      const iMut = log.indexOf(R.mutation);
      assert.ok(iPre > 0 && iMut > iPre, `observeResume before ${R.mutation}: ${log.join(',')}`);
      assert.ok(log.slice(iPre, iMut).includes('observeDisk'), 'fresh disk observation between preflight and mutation');
      assert.ok(!log.includes('helper.spawn') && !log.includes('observeC0'), 'a resume needs no helper and no C0');
    });

    const bootstrap: [string, Partial<SessionObservation>, string][] = [
      ['elevated token at bootstrap', { tokenElevated: true }, 'session-token-elevated'],
      ['unknown token at bootstrap', { tokenElevated: 'unknown' }, 'session-token-unknown'],
    ];
    for (const [name, session, code] of bootstrap) {
      await t.test(name, async () => {
        const { world, store } = R.setup();
        const before = Buffer.from(store.bytes!);
        const { r, log, storeOps } = await run(world, store, { session });
        assert.equal(r.refusal, code);
        assertNothingMutated(world, store, before, log, storeOps, R.mutation);
      });
    }

    const preflight: [string, Partial<ResumePreflight>, string][] = [
      ['elevated token at the resume preflight', { tokenElevated: true }, 'resume-token-elevated'],
      ['unknown token at the resume preflight', { tokenElevated: 'unknown' }, 'resume-token-unknown'],
      ['invalid current-session evidence: user unknown', { userSidDigest: 'unknown' }, 'resume-user-unknown'],
      ['invalid current-session evidence: another user', { userSidDigest: sha256Hex('another-account') }, 'resume-user-mismatch'],
      ['ancestor ownership changed (outside the allowed set)', { ancestorOwners: 'outside-allowed-set' }, 'resume-ancestor-owner'],
      ['ancestor ownership no longer established', { ancestorOwners: 'unknown' }, 'resume-ancestor-owner'],
      ['relevant permissions changed: G9 on the chain', { chain: { failed: 'G9' } }, 'resume-chain-failed'],
      ['relevant permissions changed: parent replacement rights granted', { parentRights: 'unsafe' }, 'resume-parent-rights'],
      ['parent replacement rights unknown', { parentRights: 'unknown' }, 'resume-parent-rights'],
      ['separation rules no longer hold', { separation: 'fail' }, 'resume-separation'],
      ['volume no longer supported', { volume: 'network' }, 'resume-unsupported-volume'],
      ['ancestor identity chain changed', { ancestorIdentities: [{ volumeSerial: 'a1b2c3d4', fileId: '5' }, { volumeSerial: 'a1b2c3d4', fileId: 'b1' }] }, 'resume-ancestor-differs'],
      ['target presence uncertain', { target: 'uncertain' }, 'resume-target-uncertain'],
    ];
    for (const [name, resume, code] of preflight) {
      await t.test(name, async () => {
        const { world, store } = R.setup();
        const before = Buffer.from(store.bytes!);
        const { r, log, storeOps } = await run(world, store, { resume });
        assert.equal(r.refusal, code);
        assert.equal(r.operation, 'none');
        assert.equal(r.classification!.continuation, R.op, 'the journal still allows the resume: only the current conditions refuse it');
        assertNothingMutated(world, store, before, log, storeOps, R.mutation);
      });
    }

    await t.test('previously valid journal, newly unsafe disk: contract A fails at T6 (refused, never resumed)', async () => {
      const { world, store } = R.setup();
      world.folders.get(PATH_A)!.contractA = 'fail';
      const before = Buffer.from(store.bytes!);
      const { r, log, storeOps } = await run(world, store);
      assert.equal(r.refusal, 'not-continuable');
      assertNothingMutated(world, store, before, log, storeOps, R.mutation);
    });

    await t.test('previously valid journal, disk changes between T6 and the resume re-check: resume-state-changed', async () => {
      const { world, store } = R.setup();
      const before = Buffer.from(store.bytes!);
      const { r, log, storeOps } = await run(world, store, {}, (_l, p) => {
        let n = 0;
        const obs = p.observeDisk;
        p.observeDisk = async () => {
          n++;
          if (n === 2) world.folders.get(PATH_A)!.contractA = 'unknown'; // changed right after the preflight
          return obs();
        };
      });
      assert.equal(r.refusal, 'resume-state-changed');
      assertNothingMutated(world, store, before, log, storeOps, R.mutation);
    });

    await t.test('previously valid journal, the root was replaced by another folder: identity differs (refused)', async () => {
      const { world, store } = R.setup();
      world.folders.get(PATH_A)!.identity = world.newIdentity();
      const before = Buffer.from(store.bytes!);
      const { r, log, storeOps } = await run(world, store);
      assert.equal(r.refusal, 'not-continuable');
      assertNothingMutated(world, store, before, log, storeOps, R.mutation);
    });
  });
}

test('A-022-03 pure evaluations: evaluateSession, evaluateMutationCommon, evaluateResume', async () => {
  const m = await import('../../src/workroot/creation.ts');
  assert.deepEqual(m.evaluateSession({ tokenElevated: false, userSidDigest: USER }, USER), { ok: true });
  assert.deepEqual(m.evaluateSession({ tokenElevated: false, userSidDigest: USER }, 'not-a-digest'), { ok: false, reason: 'session-user-unknown' });
  const common: ResumePreflight = { target: 'exists', tokenElevated: false, userSidDigest: USER, chain: 'pass', ancestorOwners: 'allowed', parentRights: 'safe', separation: 'pass', volume: 'ntfs-fixed', ancestorIdentities: [{ volumeSerial: '1', fileId: '2' }] };
  assert.deepEqual(m.evaluateMutationCommon(common, USER), { ok: true });
  assert.equal((m.evaluateMutationCommon({ ...common, ancestorIdentities: [] }, USER) as { failure: string }).failure, 'no-ancestors');
  const intent = { userSidDigest: USER, ancestorIdentities: [{ volumeSerial: '1', fileId: '2' }] } as never;
  assert.deepEqual(m.evaluateResume(common, { intent }, USER), { ok: true });
  assert.equal((m.evaluateResume({ ...common, target: 'absent' }, { intent }, USER) as { reason: string }).reason, 'resume-target-absent');
  assert.equal((m.evaluateResume(common, { intent: { ...(intent as object), userSidDigest: sha256Hex('x') } as never }, USER) as { reason: string }).reason, 'resume-user-mismatch');
});

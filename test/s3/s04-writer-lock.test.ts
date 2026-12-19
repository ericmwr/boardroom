/**
 * S3.1 writer synchronization and the T1 to T8 transaction (Assignment
 * 005B.3B). Matrix rows: S3-L42, S3-L43, S3-L44, S3-L48, S3-L69 (writer
 * part), S3-L70; plus the guaranteed release.
 *
 * Every in-process scenario runs against both lock implementations (the
 * in-process fake and the Linux abstract socket, S3-L70). The
 * multi-process scenarios use the Linux abstract socket and a journal in a
 * disposable fixture folder. None of this establishes Windows named-pipe
 * behaviour (S3-W22 to S3-W27 do).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runWorkRootTransaction, type TransactionResult } from '../../src/workroot/creation.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { acquireBounded, FakeLockRegistry, LinuxAbstractSocketLock, LOCK_ATTEMPTS, LOCK_INTERVAL_MS, type LockProvider } from '../../src/workroot/writer-lock.ts';
import { withDisposableFixture } from '../readiness/helpers.ts';
import { FIXTURE_PREFIX } from './support/fs-ports.ts';
import { PATH_A, PATH_B, simPorts, SimStore, SimWorld, T0, USER } from './support/sim.ts';

const IS_LINUX = process.platform === 'linux';
const here = path.dirname(fileURLToPath(import.meta.url));
const CHILD = path.join(here, 'support', 'writer-child.ts');

/** Two providers of one lock (two "processes"), per implementation. */
function lockPair(kind: 'fake' | 'abstract-socket'): [LockProvider, LockProvider] {
  if (kind === 'fake') {
    const reg = new FakeLockRegistry();
    return [reg.provider('journal'), reg.provider('journal')];
  }
  const name = `br-s3-${randomBytes(6).toString('hex')}`;
  return [new LinuxAbstractSocketLock(name), new LinuxAbstractSocketLock(name)];
}

const IMPLEMENTATIONS = [
  { kind: 'fake' as const, skip: false as const },
  { kind: 'abstract-socket' as const, skip: IS_LINUX ? (false as const) : 'Linux abstract sockets only' },
];

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

function trustedAndWhole(store: SimStore): void {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: new Date(T0 + 3_600_000) });
  assert.equal(a.state, 'TRUSTED', 'journal TRUSTED, every line whole');
  assert.equal(a.tail, 'TC0');
}

for (const impl of IMPLEMENTATIONS) {
  test(`S3-L70 writer-transaction suite on the ${impl.kind} lock`, { skip: impl.skip }, async (t) => {
    await t.test('S3-L42 concurrent same-path writers: one at a time, at most one created, the other writer-busy or a no-op', async () => {
      const [l1, l2] = lockPair(impl.kind);
      const world = new SimWorld();
      const store = new SimStore();
      const gate = deferred();
      const ids = { next: 1 };
      // Writer 1 pauses inside its transaction (after C1) until writer 2 has exhausted its bounded acquisition.
      const w1 = runWorkRootTransaction(simPorts(world, store, { lock: l1, rootIds: ids, checkpoint: (n) => (n === 'after-intent' ? gate.promise : undefined) }).ports, { pathDigest: PATH_A });
      await new Promise((r) => setTimeout(r, 20));
      const s2 = simPorts(world, store, { lock: l2, rootIds: ids });
      const r2 = await runWorkRootTransaction(s2.ports, { pathDigest: PATH_A });
      gate.resolve();
      const r1 = await w1;
      assert.equal(r1.outcome, 'ready');
      assert.equal(r2.refusal, 'writer-busy');
      assert.equal(r2.lock.attempts, LOCK_ATTEMPTS);
      assert.deepEqual(s2.sleeps, Array(LOCK_ATTEMPTS - 1).fill(LOCK_INTERVAL_MS));
      // After writer 1 finished, the same request is a no-op (the live rootId is R6), never a second created.
      const r3 = await runWorkRootTransaction(simPorts(world, store, { lock: l2, rootIds: ids }).ports, { pathDigest: PATH_A });
      assert.equal(r3.outcome, 'already-ready');
      assert.equal(store.kinds().filter((k) => k === 'created').length, 1);
      assert.equal(world.folders.size, 1);
      trustedAndWhole(store);
    });

    await t.test('S3-L43 concurrent different-path writers sharing one journal: serialized, both complete', async () => {
      const [l1, l2] = lockPair(impl.kind);
      const world = new SimWorld();
      const store = new SimStore();
      const ids = { next: 1 };
      const done1 = deferred();
      const w1 = runWorkRootTransaction(simPorts(world, store, { lock: l1, rootIds: ids }).ports, { pathDigest: PATH_A }).finally(done1.resolve);
      // Writer 2 waits (bounded) while writer 1 holds the lock, then proceeds with a fresh replay.
      const s2 = simPorts(world, store, { lock: l2, rootIds: ids, pathDigest: PATH_B });
      s2.ports.sleep = () => done1.promise;
      const r2 = await runWorkRootTransaction(s2.ports, { pathDigest: PATH_B });
      const r1 = await w1;
      assert.equal(r1.outcome, 'ready');
      assert.equal(r2.outcome, 'ready');
      const recs = store.records();
      const firstB = recs.findIndex((r) => r.kind === 'workroot-intent' && r.pathDigest === PATH_B);
      assert.ok(recs.slice(0, firstB).some((r) => r.kind === 'workroot-ready'), "writer 2's records come after writer 1's whole transaction");
      trustedAndWhole(store);
    });

    await t.test('S3-L44 creation concurrent with a resume: serialized; each sees the other in its fresh replay', async () => {
      const [l1, l2] = lockPair(impl.kind);
      const world = new SimWorld();
      const store = new SimStore();
      const ids = { next: 1 };
      // Path A stops at R3b (resume C5 pending).
      await assert.rejects(runWorkRootTransaction(simPorts(world, store, { lock: l1, rootIds: ids, crashAt: 'after-verified' }).ports, { pathDigest: PATH_A }));
      const gate = deferred();
      const reads: number[] = [];
      const sA = simPorts(world, store, { lock: l1, rootIds: ids, checkpoint: (n) => (n === 'after-marker' ? gate.promise : undefined) });
      const resume = runWorkRootTransaction(sA.ports, { pathDigest: PATH_A });
      await new Promise((r) => setTimeout(r, 20));
      const sB = simPorts(world, store, { lock: l2, rootIds: ids, pathDigest: PATH_B });
      sB.ports.sleep = async () => {
        gate.resolve();
        await resume;
      };
      const origRead = store.read.bind(store);
      store.read = async () => {
        const b = await origRead();
        reads.push(b?.length ?? -1);
        return b;
      };
      const rB = await runWorkRootTransaction(sB.ports, { pathDigest: PATH_B });
      const rA = await resume;
      assert.equal(rA.operation, 'resume-c5');
      assert.equal(rA.outcome, 'ready');
      assert.equal(rB.outcome, 'ready');
      assert.ok(reads.length >= 1 && reads[0]! > 0, "creation B read the journal afresh under the lock (after the resume's records)");
      const recs = store.records();
      const firstB = recs.findIndex((r) => r.kind === 'workroot-intent' && r.pathDigest === PATH_B);
      assert.equal(recs.filter((r, i) => i < firstB && r.kind === 'workroot-ready').length, 1, "creation B's replay included the resume's ready record");
      trustedAndWhole(store);
    });

    await t.test('S3-L48 lock held beyond the bound: writer-busy after 10 attempts about 500 ms apart; nothing read or written', async () => {
      const [l1, l2] = lockPair(impl.kind);
      const held = await l1.tryAcquire();
      assert.equal(held.kind, 'acquired');
      const store = new SimStore();
      const s = simPorts(new SimWorld(), store, { lock: l2 });
      const r = await runWorkRootTransaction(s.ports, { pathDigest: PATH_A });
      assert.equal(r.refusal, 'writer-busy');
      assert.equal(r.lock.attempts, 10);
      assert.deepEqual(s.sleeps, Array(9).fill(500), 'no wait beyond the bound (about 4.5 s of sleeps between 10 attempts)');
      assert.deepEqual(store.ops, [], 'nothing read or written');
      if (held.kind === 'acquired') await held.release();
      const again = await runWorkRootTransaction(simPorts(new SimWorld(), store, { lock: l2 }).ports, { pathDigest: PATH_A });
      assert.equal(again.outcome, 'ready', 'the released lock is available at once');
    });
  });
}

test('S3-L69 (writer part) squatted lock and unexpected synchronization errors: writer-lock-unavailable, nothing read', async () => {
  for (const code of ['EACCES', 'EPERM', 'ENAMETOOLONG', 'EINVAL', 'EUNKNOWN']) {
    const reg = new FakeLockRegistry();
    const store = new SimStore();
    const r = await runWorkRootTransaction(simPorts(new SimWorld(), store, { lock: reg.provider('journal', { acquire: [{ kind: 'error', code }] }) }).ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'writer-lock-unavailable');
    assert.equal(r.refusalDetail, code);
    assert.equal(r.lock.attempts, 1, 'an error stops at once');
    assert.deepEqual(store.ops, []);
  }
  const throwing: LockProvider = { tryAcquire: () => Promise.reject(Object.assign(new Error('x'), { code: 'EBADF' })), probe: async () => ({ kind: 'none' }) };
  const b = await acquireBounded(throwing, async () => undefined);
  assert.deepEqual(b, { kind: 'writer-lock-unavailable', attempts: 1, code: 'EBADF' });
  // A squatter that holds the name forever: bounded busy, never proceeds.
  const reg = new FakeLockRegistry();
  const squat = await reg.provider('journal').tryAcquire();
  assert.equal(squat.kind, 'acquired');
  const store = new SimStore();
  const r = await runWorkRootTransaction(simPorts(new SimWorld(), store, { registry: reg }).ports, { pathDigest: PATH_A });
  assert.equal(r.refusal, 'writer-busy');
  assert.deepEqual(store.ops, []);
});

test('S3.1 T8 guaranteed release: after success, refusal, stop, crash and a failing release', async () => {
  const reg = new FakeLockRegistry();
  const results: TransactionResult[] = [];
  const store = new SimStore();
  const world = new SimWorld();
  results.push(await runWorkRootTransaction(simPorts(world, store, { registry: reg }).ports, { pathDigest: PATH_A }));
  assert.equal(reg.isHeld('journal'), false);
  results.push(await runWorkRootTransaction(simPorts(world, store, { registry: reg, c0: { tokenElevated: true }, pathDigest: PATH_B }).ports, { pathDigest: PATH_B }));
  assert.equal(reg.isHeld('journal'), false);
  await assert.rejects(runWorkRootTransaction(simPorts(world, store, { registry: reg, crashAt: 'after-intent', pathDigest: PATH_B, rootIds: { next: 7 } }).ports, { pathDigest: PATH_B }));
  assert.equal(reg.isHeld('journal'), false, 'released after a crash');
  const r = await runWorkRootTransaction(simPorts(new SimWorld(), new SimStore(), { lock: reg.provider('journal', { releaseThrows: true }) }).ports, { pathDigest: PATH_A });
  assert.equal(r.outcome, 'ready');
  assert.equal(r.lock.released, false, 'a failing release is reported, not hidden');
  assert.ok(results.every((x) => x.lock.released === true));
});

// ---------------------------------------------------------------- multi-process (Linux abstract socket)

function newFixture(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `${FIXTURE_PREFIX}mp-`));
  fs.mkdirSync(path.join(d, 'roots'));
  return d;
}

function runChild(cfg: object): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [CHILD, JSON.stringify(cfg)], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    c.stdout.on('data', (d: Buffer) => (out += d.toString()));
    c.stderr.on('data', (d: Buffer) => (err += d.toString()));
    c.on('close', (code) => resolve({ code, out, err }));
  });
}

function journalOf(fixture: string): Buffer {
  return fs.readFileSync(path.join(fixture, 'state', 'work-root.jsonl'));
}

function assertWholeTrusted(bytes: Buffer): ReturnType<typeof analyzeJournal> {
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: (JSON.parse(bytes.toString().split('\n')[0]!) as { userSidDigest: string }).userSidDigest, now: new Date(Date.now() + 60_000) });
  assert.equal(a.state, 'TRUSTED');
  assert.equal(a.tail, 'TC0');
  return a;
}

test('S3-L42 and S3-L43 multi-process writers (Linux abstract-socket lock, fixture journal)', { skip: IS_LINUX ? false : 'Linux abstract sockets only' }, async (t) => {
  await t.test('S3-L42 four processes race on one path: at most one created; journal TRUSTED; no interleaved line', async () => {
    await withDisposableFixture(newFixture(), async (fixture) => {
      const lock = `br-s3-${randomBytes(6).toString('hex')}`;
      const runs = await Promise.all([1, 2, 3, 4].map(() => runChild({ fixture, lock, name: 'same', mode: 'create' })));
      for (const r of runs) assert.equal(r.code, 0, r.err);
      const results = runs.map((r) => JSON.parse(r.out) as { outcome: string; refusal: string | null; stop: { cause: string } | null; released: boolean });
      assert.equal(results.filter((r) => r.outcome === 'ready').length, 1, JSON.stringify(results));
      for (const r of results.filter((x) => x.outcome !== 'ready')) {
        assert.ok(r.outcome === 'already-ready' || r.refusal === 'writer-busy' || r.refusal === 'not-continuable' || r.stop?.cause === 'helper-refused', JSON.stringify(r));
      }
      assert.ok(results.every((r) => r.released));
      const a = assertWholeTrusted(journalOf(fixture));
      assert.equal(a.records.filter((r) => r.kind === 'workroot-created').length, 1);
    });
  });
  await t.test('S3-L43 four processes, four paths, one journal: all complete in turn; every line whole', async () => {
    await withDisposableFixture(newFixture(), async (fixture) => {
      const lock = `br-s3-${randomBytes(6).toString('hex')}`;
      const runs = await Promise.all(['p1', 'p2', 'p3', 'p4'].map((name) => runChild({ fixture, lock, name, mode: 'create' })));
      const results = runs.map((r) => JSON.parse(r.out) as { outcome: string });
      assert.deepEqual(results.map((r) => r.outcome), ['ready', 'ready', 'ready', 'ready'], runs.map((r) => r.err).join('\n'));
      const a = assertWholeTrusted(journalOf(fixture));
      assert.equal(a.records.length, 24);
      // Each rootId's six records are contiguous: transactions never interleave.
      const ids = a.records.map((r) => r.rootId);
      for (let i = 0; i < 24; i += 6) assert.equal(new Set(ids.slice(i, i + 6)).size, 1);
    });
  });
  await t.test('a lock-holding process killed by the test: the lock is free at once and no file is left (Linux analogue of S3-W23)', async () => {
    await withDisposableFixture(newFixture(), async (fixture) => {
      const lock = `br-s3-${randomBytes(6).toString('hex')}`;
      const holder = spawn(process.execPath, [CHILD, JSON.stringify({ fixture, lock, name: 'x', mode: 'hold' })], { shell: false, stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise<void>((resolve) => holder.stdout.once('data', () => resolve()));
      const probe = new LinuxAbstractSocketLock(lock);
      assert.equal((await probe.probe()).kind, 'active');
      assert.equal((await probe.tryAcquire()).kind, 'busy');
      holder.kill('SIGKILL');
      await new Promise((r) => holder.once('close', r));
      assert.equal((await probe.probe()).kind, 'none');
      const again = await probe.tryAcquire();
      assert.equal(again.kind, 'acquired');
      if (again.kind === 'acquired') await again.release();
      assert.deepEqual(fs.readdirSync(fixture), ['roots'], 'no lock file anywhere in the fixture');
    });
  });
});

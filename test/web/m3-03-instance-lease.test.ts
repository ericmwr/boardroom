/**
 * Application instance ownership (Assignment 007A; resolves A-039-02): a second
 * instance never treats a live instance's discussion as crashed, a crashed
 * instance's lease is taken over before recovery, and an instance that lost
 * the lease can never write again.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Coordinator } from '../../src/app/coordinator.ts';
import { openDatabase } from '../../src/app/db.ts';
import { acquireInstanceLease, InstanceActiveError, LeaseLostError, instanceLabel, runningInstanceText } from '../../src/app/instance-lease.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { REPO, channel, cmd, rid, startApp, tempDir, until } from './helpers.ts';

test('M3-17 a second instance is refused while the first holds a live lease, before any restart recovery', async () => {
  const t = tempDir();
  const a = await startApp({ dbFile: t.file, faults: { 1: 'hang' }, turnDeadlineMs: 60_000 });
  try {
    const ch = await channel(a);
    const r = (await cmd(a, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Live', contextMessageIds: [] })).runId;
    await until(() => a.control.calls.length === 1);
    const db2 = openDatabase(t.file);
    try {
      assert.throws(() => acquireInstanceLease(db2, { label: 'second' }), (e: unknown) => e instanceof InstanceActiveError && e.label === 'test');
      assert.equal(store.run(db2, r)!.status, 'running', 'the live run was not marked interrupted');
      assert.equal(store.dispatchedAttempts(db2).length, 1);
    } finally {
      db2.close();
    }
    assert.equal((await cmd(a, { kind: 'stop-run', runId: r })).ok, true, 'the owner keeps working');
    assert.equal(store.run(a.db, r)!.status, 'cancelled');
  } finally {
    await a.close();
    t.cleanup();
  }
});

test('M3-18 an expired lease is taken over first; recovery then marks the old run interrupted and the old instance can no longer write', async () => {
  const t = tempDir();
  const a = await startApp({ dbFile: t.file, faults: { 1: 'hang' }, turnDeadlineMs: 400 });
  try {
    const ch = await channel(a);
    const r = (await cmd(a, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Crash', contextMessageIds: [] })).runId;
    await until(() => a.control.calls.length === 1);

    // Instance B starts after A's lease expired (A froze or crashed without releasing).
    const db2 = openDatabase(t.file);
    const later = (): Date => new Date(Date.now() + 60_000);
    const lease2 = acquireInstanceLease(db2, { label: 'second', now: later });
    assert.equal(lease2.tookOver, true);
    const control2 = newSimulationControl();
    const coord2 = new Coordinator({ db: db2, adapters: simulatedAdapters(control2), now: later, instanceGuard: () => lease2.assertHeld() });
    assert.equal(store.run(db2, r)!.status, 'interrupted');
    assert.equal(control2.calls.length, 0);

    // A wakes up: every command and every pending write of A is refused without a change.
    const before = store.events(db2, r).length;
    const stop = await cmd(a, { kind: 'stop-run', runId: r });
    assert.equal(stop.ok, false, 'A cannot stop a run it no longer owns');
    assert.equal((await cmd(a, { kind: 'create-channel', name: 'Late writer' })).code, 'instance_lost');
    await until(() => a.backgroundErrors.length > 0, 3000); // A's deadline fired; its settlement transaction was refused.
    await a.coord.quiesce();
    assert.ok(a.backgroundErrors.every((e) => (e as { code?: string }).code === 'instance_lost'));
    assert.equal(store.events(db2, r).length, before, 'A wrote nothing after losing the lease');
    assert.equal(store.channelByName(db2, 'Late writer'), undefined);
    assert.throws(() => a.lease.renew(), LeaseLostError);
    a.lease.release();
    assert.equal(db2.prepare('SELECT holder FROM app_instance').get()!.holder, lease2.holder, 'the loser cannot release the new owner\'s lease');

    assert.equal(coord2.execute({ kind: 'acknowledge-interrupted', actor: 'human', runId: r }).ok, true);
    lease2.release();
    db2.close();
  } finally {
    await a.server.close();
    a.db.close();
    t.cleanup();
  }
});

test('M3-19 a released lease lets the next instance start at once; renewal extends the lease', () => {
  const t = tempDir();
  try {
    const db = openDatabase(t.file);
    let now = Date.parse('2026-12-21T12:00:00Z');
    const l1 = acquireInstanceLease(db, { label: 'one', ttlMs: 5000, now: () => new Date(now) });
    now += 4000;
    l1.renew();
    now += 4000;
    assert.throws(() => acquireInstanceLease(db, { label: 'two', ttlMs: 5000, now: () => new Date(now) }), InstanceActiveError, 'renewed lease is still live');
    l1.release();
    const l2 = acquireInstanceLease(db, { label: 'two', ttlMs: 5000, now: () => new Date(now) });
    assert.equal(l2.tookOver, false, 'a clean release is not a takeover');
    l2.release();
    db.close();
  } finally {
    t.cleanup();
  }
});

test('M3-20 both entry points own the database before constructing the coordinator', () => {
  for (const f of ['src/server/main.ts', 'src/app/cli/demo.ts']) {
    const text = fs.readFileSync(path.join(REPO, f), 'utf8');
    const lease = text.indexOf('acquireInstanceLease(db');
    const coord = text.indexOf('new Coordinator(');
    assert.ok(lease > 0 && coord > lease, `${f}: lease before coordinator`);
    assert.match(text.slice(coord, coord + 300), /instanceGuard: \(\) => lease\.assertHeld\(\)/, f);
  }
});

test('M3-32 a second start names the Boardroom that holds the database and how to close exactly that one (014B)', () => {
  const t = tempDir();
  try {
    const db = openDatabase(t.file);
    const refused = (label: string): string => {
      const l = acquireInstanceLease(db, { label });
      try {
        acquireInstanceLease(db, { label: 'second' });
      } catch (e) {
        assert.ok(e instanceof InstanceActiveError);
        l.release();
        return runningInstanceText(e).join('\n');
      }
      throw new Error('the second start was not refused');
    };
    const text = refused(instanceLabel(4800, 4321));
    assert.match(text, /http:\/\/127\.0\.0\.1:4800\//);
    assert.match(text, /Get-Process -Id 4321\n.*Only if it says "node": {2}Stop-Process -Id 4321 /s);
    const older = refused('browser application, port 4801');
    assert.match(older, /127\.0\.0\.1:4801/);
    assert.doesNotMatch(older, /Stop-Process|Process number/, 'an older version does not say its number, and none is guessed');
    const foreign = refused('browser application, port 1; Remove-Item x');
    assert.doesNotMatch(foreign, /Stop-Process|http:/);
    db.close();
  } finally {
    t.cleanup();
  }
});

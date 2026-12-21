/**
 * A-040-02 (Assignment 007A.1, Architect Review 040): a channel holding an
 * unreviewed interrupted discussion cannot be deleted. The coordinator enforces
 * it, independently of the browser; the existing acknowledge-interrupted
 * command makes deletion possible again.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Coordinator } from '../../src/app/coordinator.ts';
import { openDatabase } from '../../src/app/db.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { makeWorld, ok, post, startCouncil, tempDb } from '../app/helpers.ts';
import { channel, cmd, get, rid, startApp, tempDir, until } from './helpers.ts';

test('M3-24 an unreviewed interrupted discussion blocks deletion of its channel only; acknowledgement permits it', async () => {
  const t = tempDb();
  try {
    // Instance 1 crashes in the middle of a Council in channel "Crashed".
    const w = makeWorld({ db: openDatabase(t.file), faults: { 1: 'hang' }, coordinator: { turnDeadlineMs: 150 }, channelName: 'Crashed' });
    const other = ok(w.coord.execute({ kind: 'create-channel', actor: 'human', name: 'Unrelated' })).channelId!;
    post(w, 'Unrelated note', other);
    const runId = ok(startCouncil(w, 'Interrupted?')).runId!;
    await until(() => w.control.calls.length === 1);

    // Instance 2 starts: recovery marks the run interrupted, review required.
    const db2 = openDatabase(t.file);
    const coord2 = new Coordinator({ db: db2, adapters: simulatedAdapters(newSimulationControl()) });
    assert.equal(store.run(db2, runId)!.status, 'interrupted');

    // The typed-name confirmation is still checked first.
    const wrong = coord2.execute({ kind: 'delete-channel', actor: 'human', channelId: w.channelId, confirmName: 'crashed' });
    assert.equal(!wrong.ok && wrong.code, 'confirmation_mismatch');

    // Unreviewed interrupted discussion: refused, with a clear reason, and nothing removed.
    const before = { events: store.events(db2, runId).length, attempts: store.attempts(db2, runId).length, messages: store.messages(db2, w.channelId).length };
    const refused = coord2.execute({ kind: 'delete-channel', actor: 'human', channelId: w.channelId, confirmName: 'Crashed' });
    assert.equal(refused.ok, false);
    assert.equal(!refused.ok && refused.code, 'review_required');
    assert.equal(!refused.ok && refused.runId, runId);
    assert.match(!refused.ok ? refused.message : '', /interrupted discussion.*review it before deleting/);
    assert.ok(store.channel(db2, w.channelId) !== undefined, 'the channel remains');
    const kept = store.run(db2, runId)!;
    assert.equal(kept.status, 'interrupted');
    assert.equal(kept.reviewed_at, null);
    assert.deepEqual({ events: store.events(db2, runId).length, attempts: store.attempts(db2, runId).length, messages: store.messages(db2, w.channelId).length }, before, 'the interrupted record is untouched');

    // Unrelated channels are unaffected: renaming and deleting them still works.
    ok(coord2.execute({ kind: 'rename-channel', actor: 'human', channelId: other, name: 'Unrelated two' }));
    ok(coord2.execute({ kind: 'delete-channel', actor: 'human', channelId: other, confirmName: 'Unrelated two' }));
    assert.equal(store.channel(db2, other), undefined);
    assert.equal(store.run(db2, runId)!.status, 'interrupted', 'deleting another channel does not touch the interrupted run');

    // Acknowledgement (the existing review workflow) permits deletion.
    ok(coord2.execute({ kind: 'acknowledge-interrupted', actor: 'human', runId }));
    await w.coord.quiesce(); // the crashed instance's late settlement is ignored, as in M1-40
    ok(coord2.execute({ kind: 'delete-channel', actor: 'human', channelId: w.channelId, confirmName: 'Crashed' }));
    assert.equal(store.channel(db2, w.channelId), undefined);
    assert.equal(store.run(db2, runId), undefined);
    w.db.close();
    db2.close();
  } finally {
    t.cleanup();
  }
});

test('M3-25 the same refusal through the local API; the browser state names the run to review', async () => {
  const t = tempDir();
  try {
    const a = await startApp({ dbFile: t.file, faults: { 1: 'hang' }, turnDeadlineMs: 300 });
    const ch = await channel(a, 'Crashed');
    const r = (await cmd(a, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Crash', contextMessageIds: [] })).runId;
    await until(() => a.control.calls.length === 1);
    // Simulate a crash: the lease is released without settling (the next start would also take an expired one over).
    a.lease.release();
    await a.server.close();
    const b = await startApp({ dbFile: t.file });
    try {
      const state = (await get(b, '/api/state')).json() as { reviewRequired: { id: string; channelId: string }[] };
      assert.deepEqual(state.reviewRequired, [{ id: r, channelId: ch }]);
      const refused = await cmd(b, { kind: 'delete-channel', channelId: ch, confirmName: 'Crashed' });
      assert.equal(refused.ok, false);
      assert.equal(refused.code, 'review_required');
      assert.equal((await cmd(b, { kind: 'acknowledge-interrupted', runId: r })).ok, true);
      assert.equal((await cmd(b, { kind: 'delete-channel', channelId: ch, confirmName: 'Crashed' })).ok, true);
    } finally {
      await b.close();
      await a.coord.quiesce(); // the old instance's deadline settlement is refused (lease gone), never written
      a.db.close();
    }
  } finally {
    t.cleanup();
  }
});

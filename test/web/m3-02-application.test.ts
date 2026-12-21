/**
 * M3 application behaviour through the local API (Assignment 007A): Ask and
 * Council, two tabs, preview, channel isolation, pause/resume/stop, rename and
 * deletion, refresh and restart, all on the real coordinator with simulated
 * adapters.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Coordinator } from '../../src/app/coordinator.ts';
import { openDatabase } from '../../src/app/db.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { channel, cmd, get, post, rid, startApp, stream, tempDir, until } from './helpers.ts';

test('M3-10 Ask and Council through HTTP; both tabs receive live events and read identical stored state', async () => {
  const app = await startApp({ delayMs: 5 });
  const tab1 = await stream(app);
  const tab2 = await stream(app);
  try {
    assert.equal(app.server.streamCount(), 2);
    const ch = await channel(app);
    const ask = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'ask', provider: 'grok', question: 'One?', contextMessageIds: [] });
    assert.equal(ask.ok, true);
    await tab1.waitFor((e) => e.type === 'run' && e.runId === ask.runId && e.event === 'run_completed');
    await tab2.waitFor((e) => e.type === 'run' && e.runId === ask.runId && e.event === 'run_completed');
    const council = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Six?', contextMessageIds: [] });
    for (const t of [tab1, tab2]) await t.waitFor((e) => e.type === 'run' && e.runId === council.runId && e.event === 'run_completed');
    const turns = tab2.events.filter((e) => e.type === 'run' && e.runId === council.runId && e.event === 'turn_completed');
    assert.equal(turns.length, 6);
    const a = (await get(app, `/api/channels/${ch}`)).json();
    const b = (await get(app, `/api/channels/${ch}`)).json();
    assert.deepEqual(a, b);
    const run = a.runs.find((r: { id: string }) => r.id === council.runId);
    assert.equal(run.status, 'completed');
    assert.deepEqual(run.plan.map((t: { speaker: string; role: string; state: string }) => `${t.speaker}:${t.role}:${t.state}`), [
      'codex:independent:completed', 'claude:independent:completed', 'grok:independent:completed', 'grok:critique:completed', 'claude:rebuttal:completed', 'codex:summary:completed',
    ]);
    assert.equal(run.attemptsRemaining, 0);
    assert.equal(a.messages.filter((m: { simulated: boolean; authorKind: string }) => m.authorKind === 'agent' && m.simulated).length, 7);
    // A duplicate submission (double click, second tab) never starts a second run.
    const dup = await post(app, '/api/commands', { kind: 'start-run', actor: 'human', requestId: 'dup-request-0001', channelId: ch, mode: 'ask', provider: 'codex', question: 'Once', contextMessageIds: [] });
    const dup2 = await post(app, '/api/commands', { kind: 'start-run', actor: 'human', requestId: 'dup-request-0001', channelId: ch, mode: 'ask', provider: 'codex', question: 'Once', contextMessageIds: [] });
    assert.equal(dup.json().ok, true);
    assert.equal(dup2.status, 409);
    assert.equal(dup2.json().code, 'duplicate_request');
  } finally {
    tab1.close();
    tab2.close();
    await app.close();
  }
});

test('M3-11 preview shows exactly what would be shared, reports blockers, and never starts anything', async () => {
  const app = await startApp({ faults: { 1: 'hang' } });
  try {
    const ch = await channel(app);
    const m1 = (await cmd(app, { kind: 'post-message', requestId: rid(), channelId: ch, text: 'First note' })).messageId;
    const m2 = (await cmd(app, { kind: 'post-message', requestId: rid(), channelId: ch, text: 'Second note' })).messageId;
    const p = (await post(app, '/api/preview', { channelId: ch, mode: 'council', question: 'What now?', contextMessageIds: [m2, m1] })).json();
    assert.equal(p.ok, true);
    assert.deepEqual(p.blockers, []);
    assert.deepEqual(p.context.map((c: { text: string }) => c.text), ['First note', 'Second note'], 'channel order, as the run will freeze it');
    assert.equal(p.attemptLimit, 6);
    assert.deepEqual(p.plan.map((t: { sees: number[] }) => t.sees), [[], [], [], [1, 2, 3], [2, 4], [1, 2, 3, 4, 5]]);
    assert.match(p.firstTurnInput, /- Eric: First note\n- Eric: Second note\n\nQuestion from Eric: What now\?/);
    assert.equal(store.runs(app.db, ch).length, 0);
    assert.equal(app.control.calls.length, 0);
    // The preview's first-turn input is exactly what the adapter receives.
    const r = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'What now?', contextMessageIds: [m1, m2] });
    await until(() => app.control.calls.length === 1);
    assert.equal(app.control.calls[0]!.prompt.replace(/\| turn 1 of 6/, ''), p.firstTurnInput.replace(/\| turn 1 of 6/, ''));
    const blocked = (await post(app, '/api/preview', { channelId: ch, mode: 'ask', provider: 'codex', question: 'Another?', contextMessageIds: [] })).json();
    assert.ok(blocked.blockers.some((b: { code: string }) => b.code === 'run_active'));
    const bad = await post(app, '/api/preview', { channelId: ch, mode: 'ask', question: 'x', contextMessageIds: [] });
    assert.equal(bad.status, 400);
    assert.equal((await post(app, '/api/preview', { channelId: ch, mode: 'council', question: 'x', contextMessageIds: [], requestId: 'sneak-0000001' })).json().code, 'invalid_command');
    await cmd(app, { kind: 'stop-run', runId: r.runId });
  } finally {
    await app.close();
  }
});

test('M3-12 channel isolation: views, context selection and previews never cross channels', async () => {
  const app = await startApp();
  try {
    const a = await channel(app, 'Alpha');
    const b = await channel(app, 'Beta');
    const secret = (await cmd(app, { kind: 'post-message', requestId: rid(), channelId: a, text: 'ALPHA-ONLY marker' })).messageId;
    const vb = (await get(app, `/api/channels/${b}`)).json();
    assert.equal(vb.messages.length, 0);
    assert.equal((await post(app, '/api/preview', { channelId: b, mode: 'ask', provider: 'codex', question: 'Q', contextMessageIds: [secret] })).json().code, 'invalid_context');
    const r = await post(app, '/api/commands', { kind: 'start-run', actor: 'human', requestId: rid(), channelId: b, mode: 'ask', provider: 'codex', question: 'Q', contextMessageIds: [secret] });
    assert.equal(r.json().code, 'invalid_context');
    const ok = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: b, mode: 'council', question: 'Fresh start', contextMessageIds: [] });
    await app.coord.settled(ok.runId);
    for (const c of app.control.calls) assert.ok(!c.prompt.includes('ALPHA-ONLY'), 'no prompt carries another channel');
    assert.equal((await get(app, `/api/channels/${a}`)).json().runs.length, 0);
  } finally {
    await app.close();
  }
});

test('M3-13 pause, resume and stop through HTTP; Stop also ends a paused run', async () => {
  const app = await startApp({ delayMs: 40 });
  try {
    const ch = await channel(app);
    const r = (await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Pause me', contextMessageIds: [] })).runId;
    const p = await cmd(app, { kind: 'pause-run', runId: r });
    assert.equal(p.ok, true);
    await until(() => store.run(app.db, r)!.status === 'paused');
    const run = (await get(app, `/api/runs/${r}`)).json();
    assert.equal(run.attemptsUsed, 1, 'the current turn finished; no further turn was dispatched');
    assert.equal((await cmd(app, { kind: 'resume-run', runId: r })).ok, true);
    await until(() => store.attempts(app.db, r).length >= 2);
    assert.equal((await cmd(app, { kind: 'stop-run', runId: r })).ok, true);
    const ended = await app.coord.settled(r);
    assert.equal(ended.status, 'cancelled');
    const v = (await get(app, `/api/runs/${r}`)).json();
    assert.ok(v.missingTurns.length > 0, 'a stopped Council reports missing turns, no verdict');
    const r2 = (await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Again', contextMessageIds: [] })).runId;
    await cmd(app, { kind: 'pause-run', runId: r2 });
    await until(() => store.run(app.db, r2)!.status === 'paused');
    assert.equal((await cmd(app, { kind: 'stop-run', runId: r2 })).ok, true);
    assert.equal(store.run(app.db, r2)!.status, 'cancelled');
    assert.equal((await post(app, '/api/commands', { kind: 'stop-run', actor: 'human', runId: r2 })).status, 409, 'Stop on an ended run is refused');
  } finally {
    await app.close();
  }
});

test('M3-14 rename and confirmed deletion: refused while active, removes every row of the channel only, immutability holds elsewhere', async () => {
  const app = await startApp({ faults: { 2: 'hang' } });
  try {
    const keep = await channel(app, 'Keep');
    const gone = await channel(app, 'Gone soon');
    const kept = (await cmd(app, { kind: 'post-message', requestId: rid(), channelId: keep, text: 'stay' })).messageId;
    await cmd(app, { kind: 'post-message', requestId: rid(), channelId: gone, text: 'bye' });
    assert.equal((await cmd(app, { kind: 'rename-channel', channelId: gone, name: 'Keep' })).code, 'channel_exists');
    assert.equal((await cmd(app, { kind: 'rename-channel', channelId: gone, name: 'Renamed' })).ok, true);
    assert.equal(store.channel(app.db, gone)!.name, 'Renamed');

    const run = (await cmd(app, { kind: 'start-run', requestId: rid(), channelId: gone, mode: 'council', question: 'Q', contextMessageIds: [] })).runId;
    await until(() => store.attempts(app.db, run).some((a) => a.turn === 2 && a.status === 'dispatched'));
    assert.equal((await cmd(app, { kind: 'delete-channel', channelId: gone, confirmName: 'Renamed' })).code, 'run_active');
    await cmd(app, { kind: 'pause-run', runId: run });
    assert.equal((await cmd(app, { kind: 'delete-channel', channelId: gone, confirmName: 'Renamed' })).code, 'run_active');
    await cmd(app, { kind: 'stop-run', runId: run });
    await app.coord.settled(run);
    assert.equal((await cmd(app, { kind: 'delete-channel', channelId: gone, confirmName: 'renamed' })).code, 'confirmation_mismatch');
    assert.ok(store.channel(app.db, gone) !== undefined);
    const del = await cmd(app, { kind: 'delete-channel', channelId: gone, confirmName: 'Renamed' });
    assert.equal(del.ok, true);
    for (const [t, col] of [['runs', 'channel_id'], ['messages', 'channel_id']] as const) {
      assert.equal(Number(app.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = ?`).get(gone)!.n), 0, t);
    }
    for (const t of ['attempts', 'run_context', 'run_events']) assert.equal(Number(app.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE run_id = ?`).get(run)!.n), 0, t);
    assert.equal(Number(app.db.prepare('SELECT COUNT(*) AS n FROM channel_deletions').get()!.n), 0, 'the marker never outlives the deletion');
    assert.equal((await get(app, `/api/channels/${gone}`)).status, 404);
    assert.equal(store.message(app.db, kept)!.text, 'stay');
    // Outside the delete command, every immutability rule still holds.
    assert.throws(() => app.db.prepare('DELETE FROM messages WHERE id = ?').run(kept), /removed only with their channel/);
    assert.throws(() => app.db.prepare('DELETE FROM channels WHERE id = ?').run(keep), /delete-channel command/);
    const r2 = (await cmd(app, { kind: 'start-run', requestId: rid(), channelId: keep, mode: 'ask', provider: 'codex', question: 'Q', contextMessageIds: [kept] })).runId;
    await app.coord.settled(r2);
    assert.throws(() => app.db.prepare('DELETE FROM run_context WHERE run_id = ?').run(r2), /frozen context is immutable/);
    assert.throws(() => app.db.prepare('DELETE FROM run_events WHERE run_id = ?').run(r2), /append-only/);
    assert.throws(() => app.db.prepare('DELETE FROM runs WHERE id = ?').run(r2), /only with their channel/);
  } finally {
    await app.close();
  }
});

test('M3-15 deletion waits for unsettled adapter work of that channel', async () => {
  const app = await startApp({ faults: { 1: 'late' } });
  try {
    const ch = await channel(app, 'Late');
    const r = (await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'ask', provider: 'codex', question: 'Q', contextMessageIds: [] })).runId;
    await until(() => app.control.calls.length === 1);
    await cmd(app, { kind: 'stop-run', runId: r });
    assert.equal(store.run(app.db, r)!.status, 'cancelled');
    assert.equal(app.coord.hasUnresolvedWork(), true);
    assert.equal((await cmd(app, { kind: 'delete-channel', channelId: ch, confirmName: 'Late' })).code, 'blocked_unresolved_work');
    await app.coord.quiesce();
    assert.equal((await cmd(app, { kind: 'delete-channel', channelId: ch, confirmName: 'Late' })).ok, true);
  } finally {
    await app.close();
  }
});

test('M3-16 refresh and restart: reconnecting reads stored state only; a restarted server shows the same history and calls no provider', async () => {
  const t = tempDir();
  try {
    const app = await startApp({ dbFile: t.file, delayMs: 5 });
    const ch = await channel(app);
    const r = (await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Persist?', contextMessageIds: [] })).runId;
    // "Refresh" mid-run: a new stream and fresh reads while the run is going.
    const s1 = await stream(app);
    s1.close();
    const mid = await stream(app);
    await mid.waitFor((e) => e.type === 'run' && e.runId === r && e.event === 'run_completed');
    mid.close();
    const before = (await get(app, `/api/channels/${ch}`)).json();
    const calls = app.control.calls.length;
    for (let i = 0; i < 3; i++) await get(app, `/api/channels/${ch}`);
    assert.equal(app.control.calls.length, calls, 'reads start nothing');
    await app.close();

    const again = await startApp({ dbFile: t.file });
    try {
      const s = await stream(again);
      assert.deepEqual((await get(again, `/api/channels/${ch}`)).json(), before);
      assert.equal(again.control.calls.length, 0, 'starting and reconnecting call no provider');
      s.close();
    } finally {
      await again.close();
    }
  } finally {
    t.cleanup();
  }
});

/**
 * Live updates of the browser client (Assignment 013C, A-056-04): no single
 * event, read or connection matters for reaching the final state. The rules in
 * web/src/sync.ts run here with a simulated clock, stream and server.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ReadResult, Sync, SYNC } from '../../web/src/sync.ts';
import { startApp, stream } from './helpers.ts';

/** A clock that only moves when told to, and a server whose state and faults the test sets. */
function world() {
  let now = 1_000_000;
  let timers: { at: number; f: () => void }[] = [];
  const w = {
    server: 'running', shown: '', working: true, fail: 0, answer: null as ReadResult | null, reads: 0, active: 0, most: 0, connection: 'connecting',
    streams: [] as { on: { alive: () => void; news: () => void; lost: () => void }; closed: boolean; dead: boolean }[],
    gate: null as Promise<void> | null,
    /** Lets time pass in small steps; the stream sends a sign of life every 10 s unless `silent`. */
    async pass(ms: number, silent = false) {
      for (const end = now + ms; now < end;) {
        now += 20;
        if (!silent && now % 10_000 === 0) for (const s of w.streams) if (!s.closed && !s.dead) s.on.alive();
        const due = timers.filter((t) => t.at <= now);
        timers = timers.filter((t) => t.at > now);
        for (const t of due) t.f();
        await new Promise((r) => setImmediate(r));
      }
    },
  };
  const sync = new Sync({
    now: () => now,
    after: (ms, f) => { const t = { at: now + ms, f }; timers.push(t); return t; },
    cancel: (t) => { timers = timers.filter((x) => x !== t); },
    working: () => w.working,
    connection: (c) => { w.connection = c; },
    read: async () => {
      w.reads++;
      w.most = Math.max(w.most, ++w.active);
      const seen = w.server;
      if (w.gate !== null) await w.gate;
      await null;
      w.active--;
      if (w.answer !== null) return w.answer;
      if (w.fail > 0) { w.fail--; return 'again'; }
      w.shown = seen;
      w.working = seen === 'running';
      return 'ok';
    },
    open: (on) => {
      const s = { on, closed: false, dead: false };
      w.streams.push(s);
      return { close: () => { s.closed = true; }, ended: () => s.dead };
    },
  });
  sync.start();
  return { w, sync, last: () => w.streams.at(-1)! };
}

test('M3-26 events are gathered, reads never overlap, and a request during a read leads to one more read', async () => {
  const { w, sync, last } = world();
  for (let i = 0; i < 5; i++) last().on.news();
  await w.pass(SYNC.gatherMs + 20);
  assert.equal(w.reads, 1);
  let open = (): void => {};
  w.gate = new Promise((r) => { open = r; });
  const reading = sync.refresh(); // sees "running"
  w.server = 'timed out';
  last().on.news();
  await w.pass(200);
  w.gate = null;
  open();
  await reading;
  assert.deepEqual([w.shown, w.most], ['timed out', 1], 'the state after the event is shown, not the one read before it');
  sync.close();
});

test('M3-27 the final state arrives although the read after the last event failed', async () => {
  const { w, sync, last } = world();
  await w.pass(100);
  w.server = 'timed out';
  w.working = false;
  w.fail = 3;
  last().on.news();
  await w.pass(SYNC.gatherMs + 20);
  assert.deepEqual([w.shown, w.connection], ['', 'reconnecting']);
  await w.pass(500 + 1000 + 2000 + 200);
  assert.deepEqual([w.shown, w.connection], ['timed out', 'live']);
  sync.close();
});

test('M3-28 an event missed during an interruption is made up for by the next connection', async () => {
  const { w, sync, last } = world();
  await sync.refresh();
  last().on.lost();
  assert.equal(w.connection, 'reconnecting');
  w.server = 'failed'; // its event went nowhere
  last().dead = true; // the browser gave the connection up for good
  await w.pass(SYNC.tickMs + 200);
  assert.equal(w.streams.length, 2);
  assert.equal(w.streams[0]!.closed, true);
  assert.equal(w.shown, 'failed');
  last().on.news();
  await w.pass(100);
  assert.equal(w.connection, 'live');
  w.streams[0]!.on.lost();
  assert.equal(w.connection, 'live', 'an old connection has no say any more');
  sync.close();
});

test('M3-29 a stream that falls silent without an error is replaced, and running work is followed without any event', async () => {
  const { w, sync } = world();
  await sync.refresh();
  w.server = 'timed out';
  await w.pass(SYNC.pollMs + SYNC.tickMs + 100, true);
  assert.equal(w.shown, 'timed out', 'no event was needed');
  assert.equal(w.streams.length, 1);
  w.server = 'next';
  await w.pass(SYNC.silentMs + SYNC.tickMs, true);
  assert.equal(w.streams.length, 2);
  assert.equal(w.shown, 'next');
  sync.close();
});

test('M3-30 nothing is read while nothing runs and the stream is alive; waking up reads once; closing ends everything', async () => {
  const { w, sync } = world();
  w.server = 'completed';
  await sync.refresh();
  const before = w.reads;
  await w.pass(60_000);
  assert.deepEqual([w.reads, w.streams.length, w.connection], [before, 1, 'live']);
  sync.wake();
  await w.pass(100);
  assert.equal(w.reads, before + 1);
  w.answer = 'stop';
  await sync.refresh();
  await w.pass(10_000);
  assert.equal(w.reads, before + 2, 'a refusal is not repeated');
  sync.close();
  await sync.refresh();
  await w.pass(60_000, true);
  assert.deepEqual([w.reads, w.streams.at(-1)!.closed], [before + 2, true]);
});

test('M3-31 the server sends a sign of life the browser can see, well before the browser gives up', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const app = await startApp();
  try {
    const s = await stream(app);
    t.mock.timers.tick(10_000);
    for (let i = 0; i < 100 && s.events.length < 2; i++) await new Promise((r) => setImmediate(r));
    assert.deepEqual(s.events.slice(1), [{}], 'an event without any content');
    assert.ok(SYNC.silentMs > 2 * 10_000);
    s.close();
  } finally {
    t.mock.timers.reset();
    await app.close();
  }
});

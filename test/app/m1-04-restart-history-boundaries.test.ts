/**
 * M1 (Assignment 006A): interrupted restart, persistent history, migrations,
 * and the boundary that no real provider can be launched.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Coordinator } from '../../src/app/coordinator.ts';
import { openDatabase, SchemaTooNewError } from '../../src/app/db.ts';
import { type Migration, MIGRATIONS } from '../../src/app/schema.ts';
import type { ProviderAdapter } from '../../src/app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { renderChannel, renderRun } from '../../src/app/transcript.ts';
import { eventTypes, makeWorld, ok, post, startCouncil, tempDb, tick } from './helpers.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('M1-40 restart during a run: the run and its dispatched attempt are marked interrupted, nothing is resumed, review is required', async () => {
  const t = tempDb();
  try {
    const w = makeWorld({ db: openDatabase(t.file), faults: { 2: 'hang' }, coordinator: { turnDeadlineMs: 150 } });
    const runId = ok(startCouncil(w)).runId!;
    while (store.attempts(w.db, runId).length < 2) await tick(2);
    // Simulated crash: a second application instance opens the same database while the first one is mid-turn.
    const control2 = newSimulationControl();
    const db2 = openDatabase(t.file);
    const coord2 = new Coordinator({ db: db2, adapters: simulatedAdapters(control2) });
    const run = store.run(db2, runId)!;
    assert.equal(run.status, 'interrupted');
    assert.match(run.status_reason!, /review required/);
    assert.deepEqual(store.attempts(db2, runId).map((a) => a.outcome), ['success', 'interrupted']);
    assert.equal(control2.calls.length, 0, 'restart launches nothing');
    // The old instance's result for the interrupted attempt is ignored.
    await w.coord.quiesce();
    assert.equal(store.attempts(db2, runId)[1]!.outcome, 'interrupted');
    assert.ok(eventTypes(w, runId).includes('stale_result_ignored'));
    assert.equal(store.run(db2, runId)!.status, 'interrupted');
    // A new run waits for Eric's review.
    const blocked = coord2.execute({ kind: 'start-run', actor: 'human', requestId: 'after-crash-1', channelId: w.channelId, mode: 'ask', provider: 'codex', question: 'q', contextMessageIds: [] });
    assert.equal(!blocked.ok && blocked.code, 'review_required');
    assert.equal(coord2.execute({ kind: 'resume-run', actor: 'human', runId }).ok, false, 'an interrupted run is never resumed');
    ok(coord2.execute({ kind: 'acknowledge-interrupted', actor: 'human', runId }));
    const next = ok(coord2.execute({ kind: 'start-run', actor: 'human', requestId: 'after-crash-2', channelId: w.channelId, mode: 'ask', provider: 'codex', question: 'q', contextMessageIds: [] })).runId!;
    assert.equal((await coord2.settled(next)).status, 'completed');
    w.db.close();
    db2.close();
  } finally {
    t.cleanup();
  }
});

test('M1-41 history persists across restarts; reopening and reading never starts work', async () => {
  const t = tempDb();
  try {
    const w = makeWorld({ db: openDatabase(t.file) });
    const h = post(w, 'Persistent context.');
    const runId = ok(startCouncil(w, 'Persist?', [h])).runId!;
    await w.coord.settled(runId);
    const before = { channel: renderChannel(w.db, w.channelId), run: renderRun(w.db, runId), events: store.events(w.db, runId) };
    w.db.close();

    const control = newSimulationControl();
    const db = openDatabase(t.file);
    const coord = new Coordinator({ db, adapters: simulatedAdapters(control) });
    assert.deepEqual(renderChannel(db, w.channelId), before.channel);
    assert.deepEqual(renderRun(db, runId), before.run);
    assert.deepEqual(store.events(db, runId), before.events);
    assert.equal(store.run(db, runId)!.status, 'completed');
    await coord.quiesce();
    assert.equal(control.calls.length, 0, 'no model call while idle or on reconnect');
    assert.deepEqual(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version), MIGRATIONS.map((m) => m.version));
    db.close();
  } finally {
    t.cleanup();
  }
});

test('M1-42 a paused run survives restart as paused and resumes only on Eric\'s command', async () => {
  const t = tempDb();
  try {
    const w = makeWorld({ db: openDatabase(t.file), delayMs: 10 });
    const runId = ok(startCouncil(w)).runId!;
    ok(w.coord.execute({ kind: 'pause-run', actor: 'human', runId }));
    await w.coord.settled(runId);
    w.db.close();
    const control = newSimulationControl();
    const db = openDatabase(t.file);
    const coord = new Coordinator({ db, adapters: simulatedAdapters(control) });
    assert.equal(store.run(db, runId)!.status, 'paused');
    await tick(20);
    assert.equal(control.calls.length, 0);
    ok(coord.execute({ kind: 'resume-run', actor: 'human', runId }));
    assert.equal((await coord.settled(runId)).status, 'completed');
    assert.equal(store.attempts(db, runId).length, 6);
    db.close();
  } finally {
    t.cleanup();
  }
});

test('M1-43 migrations are recorded once and a database from a newer version is refused', () => {
  const t = tempDb();
  try {
    openDatabase(t.file).close();
    const db = openDatabase(t.file);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get()!.n, MIGRATIONS.length);
    db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (99, 'future', 'x')").run();
    db.close();
    assert.throws(() => openDatabase(t.file), SchemaTooNewError);
  } finally {
    t.cleanup();
  }
});

/** Connections of this process to one file (Linux); null where the system cannot say it this way. */
function connections(file: string): number | null {
  if (process.platform !== 'linux') return null;
  return fs.readdirSync('/proc/self/fd').filter((n) => {
    try {
      return fs.readlinkSync(`/proc/self/fd/${n}`) === file;
    } catch {
      return false;
    }
  }).length;
}

test('M1-48 a database that cannot be made ready is released at once, and the original error stays (A-073-01)', () => {
  const t = tempDb();
  const close = DatabaseSync.prototype.close;
  const extra: string[] = [];
  try {
    const file = fs.realpathSync(path.dirname(t.file)) + path.sep + path.basename(t.file);
    openDatabase(file).close();
    const bad = `${file}.bad`;
    fs.writeFileSync(bad, 'this is no database, only a text that is long enough to be read as one\n'.repeat(20));
    extra.push(bad);
    const next = (sql: string): readonly Migration[] => [...MIGRATIONS, { version: MIGRATIONS.length + 1, name: 'invented', sql }];
    const other = MIGRATIONS.map((m) => (m.version === 2 ? { ...m, name: 'another-name' } : m));
    const cases: [string, string, () => unknown, (e: Error) => boolean][] = [
      ['newer form', file, () => openDatabase(file, MIGRATIONS.slice(0, 6)), (e) => e instanceof SchemaTooNewError],
      ['another history', file, () => openDatabase(file, other), (e) => /expected "another-name"/.test(e.message)],
      ['failing migration', file, () => openDatabase(file, next('SELECT no_such_function()')), (e) => /no_such_function/.test(e.message)],
      // SQLite itself ends the transaction here: the cause must not become "no transaction is active".
      ['transaction ended by SQLite', file, () => openDatabase(file, next('CREATE TABLE z (a UNIQUE); INSERT INTO z VALUES (1); INSERT OR ROLLBACK INTO z VALUES (1)')), (e) => /UNIQUE constraint failed: z\.a/.test(e.message)],
      ['no database (first settings)', bad, () => openDatabase(bad), (e) => /not a database/.test(e.message)],
    ];
    for (const closeFails of [false, true]) {
      for (const [what, name, open, expected] of cases) {
        let closed = 0;
        DatabaseSync.prototype.close = function (this: DatabaseSync): void {
          closed++;
          close.call(this);
          if (closeFails) throw new Error('invented: closing failed');
        };
        try {
          assert.throws(open, expected, what);
        } finally {
          DatabaseSync.prototype.close = close;
        }
        assert.equal(closed, 1, what);
        assert.ok([0, null].includes(connections(name)), what);
        // One try, no waiting: on Windows this fails while a connection is open.
        fs.renameSync(name, `${name}.moved`);
        fs.renameSync(`${name}.moved`, name);
      }
    }
    const db = openDatabase(file);
    assert.equal(connections(file) ?? 1, 1, 'the count does see an open connection');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get()!.n, MIGRATIONS.length);
    db.close();
  } finally {
    DatabaseSync.prototype.close = close;
    for (const f of extra) fs.unlinkSync(f);
    t.cleanup();
  }
});

test('M1-44 no real provider: only simulated adapters are accepted and the application code cannot start processes or open connections', () => {
  const control = newSimulationControl();
  const real: ProviderAdapter = { ...simulatedAdapters(control).codex, id: 'codex', simulated: false, probe: async () => ({ available: true }), invoke: async () => { throw new Error('never'); } };
  assert.throws(() => new Coordinator({ db: openDatabase(':memory:'), adapters: { ...simulatedAdapters(control), codex: real } }), /simulated adapters only/);
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(path.join(REPO, 'src', 'app')).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 10);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    for (const i of imports) {
      assert.ok(!/^node:(child_process|net|http|https|http2|tls|dgram|dns|worker_threads|cluster|vm)$/.test(i), `${f}: ${i}`);
      assert.ok(!/(^|\/)m0\/|readiness\/|workroot\/|native/.test(i), `${f}: the application does not import the harness, readiness or native code (${i})`);
    }
    assert.doesNotMatch(text, /process\.env|\bfetch\(|\bspawn(Sync)?\(|(?<![.\w])exec(Sync|File)?\(|execFile|new WebSocket/, f);
  }
  // The schema stores no credentials or provider configuration.
  for (const m of MIGRATIONS) assert.doesNotMatch(m.sql, /token|secret|password|api_?key|credential/i);
});

test('M1-45 adapter requests carry only bounded text: the question is always kept and omissions are shown', async () => {
  const w = makeWorld({ coordinator: { maxInputChars: 400 } });
  const ids = Array.from({ length: 8 }, (_, i) => post(w, `History item ${i} ${'x'.repeat(60)}`));
  const runId = ok(w.coord.execute({ kind: 'start-run', actor: 'human', requestId: 'bounded-1', channelId: w.channelId, mode: 'ask', provider: 'codex', question: 'Keep me', contextMessageIds: ids })).runId!;
  await w.coord.settled(runId);
  const p = w.control.calls[0]!.prompt;
  assert.match(p, /Question from Eric: Keep me/);
  assert.match(p, /earlier selected message\(s\) omitted/);
  assert.ok(!p.includes('History item 0'), 'oldest omitted first');
  assert.ok(p.includes('History item 7'));
  const huge = makeWorld({ coordinator: { maxInputChars: 50 } });
  const r = ok(huge.coord.execute({ kind: 'start-run', actor: 'human', requestId: 'bounded-2', channelId: huge.channelId, mode: 'ask', provider: 'codex', question: 'q'.repeat(200), contextMessageIds: [] })).runId!;
  const run = await huge.coord.settled(r);
  assert.equal(run.status, 'incomplete');
  assert.equal(run.attempts_used, 0, 'nothing dispatched when the question cannot fit');
});

/** PJ-37 to PJ-41 (Assignment 016C): migration 8 from the forms of 014C (6) and 015A (7), failure, going back, and the safety copy. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDatabase, type Db } from '../../src/app/db.ts';
import { acquireInstanceLease, InstanceActiveError } from '../../src/app/instance-lease.ts';
import { contentDigest, copyBeforeUpdate } from '../../src/app/safety-copy.ts';
import { MIGRATIONS } from '../../src/app/schema.ts';
import { store } from '../../src/app/store.ts';
import { tempDir } from '../readiness/helpers.ts';
import { REPO } from '../web/helpers.ts';

const T = '2026-12-29T03:00:00.000Z';
const TABLES = ['channels', 'runs', 'run_context', 'attempts', 'messages', 'run_events', 'live_approvals', 'council_approvals'];
const rows = (db: Db): unknown[] => TABLES.filter((t) => db.prepare('SELECT 1 FROM sqlite_schema WHERE name = ?').get(t) !== undefined).map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]);
const versions = (db: Db): unknown[] => db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version);

/** Discussions, a live launch, its approval and its record, in the form of an older Boardroom. */
function older(prefix: string, form: 6 | 7): string {
  const file = path.join(tempDir(`pj-${prefix}`), 'boardroom.sqlite');
  const db = openDatabase(file, MIGRATIONS.slice(0, form));
  db.exec("INSERT INTO channels VALUES ('ch_00000001', 'Old', 't')");
  const q = store.insertMessage(db, { channel_id: 'ch_00000001', author_kind: 'human', provider: null, text: 'Buy or rent? 🥖', request_id: 'r0', run_id: null, attempt_id: null, simulated: 0, created_at: T });
  const run = { channel_id: 'ch_00000001', question_message_id: q.id, question: 'Buy or rent?', status_reason: null, pause_requested: 0, turn_deadline_ms: 540_000, run_deadline_at: '9999-12-31T23:59:59.999Z', created_at: T, reviewed_at: null, attempts_used: 0, next_turn: 1, ended_at: null };
  store.insertRun(db, { ...run, id: 'run_live', request_id: 'r1', mode: 'ask', ask_provider: 'grok', status: 'running', attempt_limit: 1, execution: 'live' });
  db.exec("INSERT INTO attempts (id, run_id, attempt_no, turn, speaker, role, status, input_sha256, input_sources, input_chars, dispatched_at, deadline_at) VALUES ('att_1', 'run_live', 1, 1, 'grok', 'ask', 'dispatched', 'x', '[]', 1, 't', 't'); UPDATE attempts SET status = 'settled', outcome = 'timed_out'; UPDATE runs SET status = 'incomplete', ended_at = 't'");
  store.insertRun(db, { ...run, id: 'run_council', request_id: 'r2', mode: 'council', ask_provider: null, status: 'running', attempt_limit: 6, execution: 'live' });
  store.appendEvent(db, 'run_council', 'run_started', { workingLimitMs: 2_520_000 }, T);
  db.prepare("INSERT INTO live_approvals (id, run_id, turn, speaker, role, input_text, input_sha256, state, created_at, expires_at) VALUES ('apr_old', 'run_council', 1, 'codex', 'independent', 'x', ?, 'open', ?, ?)").run('0'.repeat(64), T, T);
  db.close();
  return file;
}

for (const form of [6, 7] as const) {
  test(`PJ-${form + 31} form ${form} is updated to ${MIGRATIONS.length} after a checked copy; every discussion, launch and approval stays; the way back works`, () => {
    const file = older(`up${form}`, form);
    const old = openDatabase(file, MIGRATIONS.slice(0, form));
    const before = rows(old);
    const digest = contentDigest(old);
    old.close();
    const copy = copyBeforeUpdate(file, new Date(T))!;
    assert.deepEqual([copy.from, copy.to, path.basename(copy.file)], [form, 9, `boardroom.sqlite.before-update-${form}-to-9-20261229T030000Z.copy`]);
    const up = openDatabase(file);
    // Migration 7 adds one column to the approvals; everything else is compared exactly.
    const plain = (r: unknown[]): unknown => JSON.parse(JSON.stringify(r.filter((t) => (t as [string])[0] !== 'council_approvals'), (k, v: unknown) => (k === 'automatic' ? undefined : v)));
    assert.deepEqual(plain(rows(up)), plain(before));
    assert.deepEqual(versions(up), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(up.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(up.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
    up.exec("INSERT INTO channels VALUES ('ch_new', 'Written later', 't')");
    up.close();
    assert.equal(copyBeforeUpdate(file, new Date(T)), null, 'no copy without an update');
    // The older version refuses the updated file, and works with the copy in its place.
    assert.throws(() => openDatabase(file, MIGRATIONS.slice(0, form)), /does not know/);
    fs.renameSync(file, `${file}.updated`);
    fs.renameSync(copy.file, file);
    const back = openDatabase(file, MIGRATIONS.slice(0, form));
    assert.equal(contentDigest(back), digest);
    back.close();
  });
}

test('PJ-39 a failing update leaves the database as it was, from both forms, and the next start succeeds', () => {
  for (const form of [6, 7] as const) {
    const file = older(`fail${form}`, form);
    const broken = MIGRATIONS.map((m) => (m.version === 8 ? { ...m, sql: `${m.sql}\nSELECT no_such_function();` } : m));
    const before = (() => {
      const db = new DatabaseSync(file);
      const r = JSON.stringify(db.prepare('SELECT * FROM messages').all());
      db.close();
      return r;
    })();
    assert.throws(() => openDatabase(file, broken));
    const db = openDatabase(file, MIGRATIONS.slice(0, 7));
    assert.deepEqual(versions(db), [1, 2, 3, 4, 5, 6, 7], 'migration 7 is complete, migration 8 left nothing');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name LIKE 'project%'").get()!.n, 0);
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM messages').all()), before);
    db.close();
    openDatabase(file).close();
  }
});

test('PJ-40 without a good copy nothing is updated: an open older window, an existing copy name, a damaged file', () => {
  const file = older('guard', 7);
  const db = openDatabase(file, MIGRATIONS.slice(0, 7));
  const lease = acquireInstanceLease(db, { label: 'older window' });
  assert.throws(() => copyBeforeUpdate(file, new Date()), InstanceActiveError);
  lease.release();
  db.close();
  const copy = copyBeforeUpdate(file, new Date(T))!;
  const bytes = fs.readFileSync(copy.file);
  assert.throws(() => copyBeforeUpdate(file, new Date(T)), 'an earlier copy is never replaced');
  assert.deepEqual(fs.readFileSync(copy.file), bytes);
  const bad = fs.readFileSync(file);
  bad.fill(0xff, bad.length - 4096 * 3);
  const damaged = path.join(path.dirname(file), 'damaged.sqlite');
  fs.writeFileSync(damaged, bad);
  assert.throws(() => copyBeforeUpdate(damaged, new Date(T)));
  assert.deepEqual(fs.readFileSync(damaged), bad);
  assert.equal(copyBeforeUpdate(path.join(path.dirname(file), 'new.sqlite'), new Date(T)), null);
});

test('PJ-41 the real program updates a 014C database, names the copy, and starts without projects where they cannot be used', async () => {
  const file = older('main', 6);
  const child = spawn(process.execPath, [path.join(REPO, 'src/server/main.ts'), '--port', String(20_000 + (process.pid % 20_000)), '--db', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  const gone = new Promise((r) => child.once('exit', r));
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (out += c));
  try {
    const end = Date.now() + 15_000;
    while (!/http:\/\/127\.0\.0\.1:\d+/.test(out)) {
      if (Date.now() > end || child.exitCode !== null) throw new Error(`not started: ${out}`);
      await new Promise((r) => setTimeout(r, 30));
    }
  } finally {
    child.kill('SIGINT');
    await gone;
  }
  assert.match(out, /new form \(6 to 9\)/);
  const copies = fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.copy'));
  assert.equal(copies.length, 1);
  const db = openDatabase(file);
  assert.deepEqual(versions(db), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM projects').get()!.n, 0);
  db.close();
});

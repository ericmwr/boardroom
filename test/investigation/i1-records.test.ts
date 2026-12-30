/** IN-01 to IN-08 (Assignment 016D-1): migration 9, frozen facts, ledger rules, permission A4, update with safety copy and the way back. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../src/app/db.ts';
import { contentDigest, copyBeforeUpdate } from '../../src/app/safety-copy.ts';
import { MIGRATIONS } from '../../src/app/schema.ts';
import { LIMITS } from '../../src/investigation/limits.ts';
import { begin, beginMarkSearch, closeInterrupted, endMarkSearch, finish, get, insertCall, launched, ledger, markSearches, sendingGiven } from '../../src/investigation/records.ts';
import { recordedLaunches } from '../../src/live/service.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { tempDir } from '../readiness/helpers.ts';
import { activeProject, given, projectId, sha } from './support.ts';

const AT = new Date('2026-12-30T09:00:00.000Z');
const start = (db: ReturnType<typeof openDatabase>, project: string, over: Record<string, unknown> = {}): string =>
  begin(db, { projectId: project, snapshotNumber: 1, snapshotIdentity: 'a'.repeat(64), sendingId: sendingGiven(db, project, 'claude') ?? 1, provider: 'claude', model: 'm', question: 'q', approvalText: 't', approvedAt: AT.toISOString(), limits: LIMITS, secretSha256: sha(String(Math.random())), ...over } as Parameters<typeof begin>[1]);
const row = (bytes: number, refusal: string | null = null) => ({ tool: 'read_lines', arguments: '{}', argumentsSha256: 'b'.repeat(64), places: [], contentSha256: 'c'.repeat(64), bytes, refusal });
const ending = { outcome: 'answered', reason: null, limitReached: false, reportedModel: null, answer: 'A', evidence: '{"started":true}' } as const;

test('IN-01 what was approved never changes, a launch happens once and an ended investigation is final', () => {
  const db = openDatabase(':memory:');
  const p = projectId();
  activeProject(db, p);
  given(db, p);
  const id = start(db, p);
  for (const [c, v] of Object.entries({ question: 'x', approval_text: 'x', model: 'x', max_steps: 1, max_text_bytes: 1, max_result_bytes: 1, max_seconds: 1, snapshot_number: 2, snapshot_identity: 'd'.repeat(64), ticket_sha256: 'e'.repeat(64), provider: 'grok', project_id: 'x', sending_id: 5 }))
    assert.throws(() => db.prepare(`UPDATE investigations SET ${c} = ? WHERE id = ?`).run(v, id), /never changes/, c);
  launched(db, id, AT);
  assert.equal(get(db, id)!.deadlineAt, '2026-12-30T09:10:00.000Z');
  assert.throws(() => launched(db, id, AT), /launched once/);
  assert.throws(() => start(db, p), /UNIQUE/, 'one at a time');
  assert.throws(() => db.prepare("UPDATE projects SET state = 'deleting' WHERE id = ?").run(p), /using this project/);
  finish(db, id, ending, AT);
  assert.throws(() => finish(db, id, ending, AT), /already ended/);
  assert.throws(() => db.prepare("UPDATE investigations SET answer = 'other' WHERE id = ?").run(id), /final/);
  assert.throws(() => db.prepare('DELETE FROM investigations').run(), /kept/);
  db.prepare("UPDATE projects SET state = 'deleting' WHERE id = ?").run(p);
  db.close();
});

test('IN-02 the database refuses limits above the approved ones, an answer without a passed check, and a second use of a secret', () => {
  const db = openDatabase(':memory:');
  const p = projectId();
  activeProject(db, p);
  given(db, p);
  for (const l of [{ steps: 41 }, { textBytes: 409_601 }, { resultBytes: 16_385 }, { seconds: 901 }, { steps: 0 }]) assert.throws(() => start(db, p, { limits: { ...LIMITS, ...l } }), /CHECK/);
  const id = start(db, p, { secretSha256: sha('one') });
  assert.throws(() => finish(db, id, { ...ending, outcome: 'withheld' }, AT), /CHECK/, 'a withheld investigation has no answer');
  finish(db, id, { ...ending, outcome: 'withheld', answer: null }, AT);
  assert.throws(() => start(db, p, { secretSha256: sha('one') }), /UNIQUE/);
  db.close();
});

test('IN-03 sending needs its own permission for this project and this company; every step is kept', () => {
  const db = openDatabase(':memory:');
  const [a, b] = [projectId(), projectId()];
  activeProject(db, a, 'A');
  activeProject(db, b, 'B');
  assert.throws(() => start(db, a), /permission|FOREIGN/);
  given(db, b);
  given(db, a, 'codex');
  assert.equal(sendingGiven(db, a, 'claude'), null, 'neither another project nor another company counts');
  assert.throws(() => start(db, a, { sendingId: 1 }), /permission/);
  assert.throws(() => start(db, a, { sendingId: 2 }), /permission/);
  const first = given(db, a);
  given(db, a, 'claude', 'withdrawn');
  assert.throws(() => start(db, a, { sendingId: first }), /permission/, 'an old step does not count after a withdrawal');
  const again = given(db, a);
  assert.throws(() => start(db, a, { sendingId: first }), /permission/);
  start(db, a, { sendingId: again });
  assert.throws(() => db.exec("UPDATE project_sending SET action = 'given'"), /never changes/);
  assert.throws(() => db.exec('DELETE FROM project_sending'), /kept/);
  db.close();
});

test('IN-04 a ledger row needs a launched, running investigation in time, the next number and room below every limit; rows never change', () => {
  const db = openDatabase(':memory:');
  const p = projectId();
  activeProject(db, p);
  given(db, p);
  const id = start(db, p, { limits: { steps: 3, textBytes: 100, resultBytes: 60, seconds: 60 } });
  const at = AT.toISOString();
  const refused = (f: () => void): void => assert.throws(f, /limits of this investigation/);
  refused(() => insertCall(db, id, 1, at, row(1)));
  launched(db, id, AT);
  refused(() => insertCall(db, id, 2, at, row(1)));
  refused(() => insertCall(db, id, 1, at, row(61)));
  refused(() => insertCall(db, id, 1, '2026-12-30T09:01:00.000Z', row(1)));
  insertCall(db, id, 1, '2026-12-30T09:00:59.999Z', row(60));
  refused(() => insertCall(db, id, 2, at, row(41)));
  insertCall(db, id, 2, at, row(40));
  refused(() => insertCall(db, id, 3, at, row(1)));
  insertCall(db, id, 3, at, row(70, 'text-limit'));
  refused(() => insertCall(db, id, 4, at, row(0)));
  insertCall(db, id, 4, at, row(70, 'step-limit'));
  assert.throws(() => insertCall(db, id, 5, at, { ...row(1, 'x'), places: [['a']] }), /CHECK/, 'a refusal gave nothing');
  assert.throws(() => db.exec('UPDATE investigation_calls SET bytes = 0'), /never changes/);
  assert.throws(() => db.exec('DELETE FROM investigation_calls'), /kept/);
  finish(db, id, { ...ending, outcome: 'stopped', answer: null }, AT);
  refused(() => insertCall(db, id, 5, at, row(1, 'x')));
  assert.equal(ledger(db, id).length, 4);
  db.close();
});

test('IN-05 after a crash an investigation is closed as interrupted with its ledger; a launch counts for the budget unless no process was created', () => {
  const db = openDatabase(':memory:');
  const p = projectId();
  activeProject(db, p);
  given(db, p);
  const id = start(db, p);
  assert.equal(recordedLaunches(db, 'claude'), 0);
  launched(db, id, AT);
  insertCall(db, id, 1, AT.toISOString(), row(5));
  assert.equal(recordedLaunches(db, 'claude'), 1, 'a running one counts');
  assert.equal(closeInterrupted(db, AT), 1);
  assert.equal(get(db, id)!.outcome, 'interrupted');
  assert.equal(ledger(db, id)[0]!.deliveredAt, null, 'not confirmed');
  assert.equal(recordedLaunches(db, 'claude'), 1);
  assert.equal(recordedLaunches(db, 'codex'), 0);
  const second = start(db, p);
  launched(db, second, AT);
  finish(db, second, { ...ending, outcome: 'failed', answer: null, evidence: '{"started":false}' }, AT);
  assert.equal(recordedLaunches(db, 'claude'), 1, 'no process was created');
  db.close();
});

test('IN-06 the update from form 8 keeps every row, makes a checked copy first, and the copy is the way back', () => {
  const file = path.join(tempDir('inv-db'), 'boardroom.sqlite');
  const old = MIGRATIONS.filter((m) => m.version <= 8);
  let db = openDatabase(file, old);
  const p = projectId();
  activeProject(db, p, 'Kept');
  db.exec("INSERT INTO project_permissions (project_id, permission, action, wording, at) SELECT id, 'A1', 'given', 'w', created_at FROM projects");
  const before = contentDigest(db);
  db.close();

  // A failing update changes nothing.
  copyBeforeUpdate(file, AT);
  const broken = MIGRATIONS.map((m) => (m.version === 9 ? { ...m, sql: `${m.sql}\nSELECT no_such_function();` } : m));
  assert.throws(() => openDatabase(file, broken));
  db = openDatabase(file, old);
  assert.equal(contentDigest(db), before);
  db.close();

  const copy = copyBeforeUpdate(file, new Date('2026-12-30T10:00:00.000Z'))!;
  assert.deepEqual([copy.from, copy.to], [8, 9]);
  db = openDatabase(file);
  assert.equal((db.prepare('SELECT name FROM projects').get() as { name: string }).name, 'Kept');
  assert.equal((db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
  given(db, p);
  db.close();
  assert.throws(() => openDatabase(file, old), 'an older version refuses the newer form');

  // The way back of the recovery procedure.
  fs.renameSync(file, `${file}.form-9`);
  fs.copyFileSync(copy.file, file);
  db = openDatabase(file, old);
  assert.equal(contentDigest(db), before, 'every row is as before');
  db.close();
  const kept = new DatabaseSync(`${file}.form-9`, { readOnly: true });
  assert.equal((kept.prepare('SELECT COUNT(*) AS n FROM project_sending').get() as { n: number }).n, 1);
  kept.close();
});

test('IN-07 a crash between the ledger row and the release leaves the row and "not confirmed"', async () => {
  const file = path.join(tempDir('inv-crash'), 'x.sqlite');
  const child = `
    const { bench } = await import(${JSON.stringify(path.join(REPO_ROOT, 'test/investigation/support.ts'))});
    const { openDatabase } = await import(${JSON.stringify(path.join(REPO_ROOT, 'src/app/db.ts'))});
    const http = await import('node:http');
    // The process dies exactly when the reply would be written, after the transaction.
    http.ServerResponse.prototype.end = function () { process.kill(process.pid, 'SIGKILL'); return this; };
    const b = await bench({ db: openDatabase(${JSON.stringify(file)}) });
    b.call('project_overview', {}).catch(() => {});
    setTimeout(() => process.exit(9), 10000);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', child], { encoding: 'utf8', timeout: 20_000 });
  assert.notEqual(r.status, 9, r.stderr);
  const db = openDatabase(file);
  assert.equal(closeInterrupted(db, AT), 1);
  const id = (db.prepare('SELECT id FROM investigations').get() as { id: string }).id;
  const [c] = ledger(db, id);
  assert.equal(c!.tool, 'project_overview');
  assert.equal(c!.deliveredAt, null);
  db.close();
});

test('IN-08 a marker search belongs to one ended, launched investigation, is used up when it begins and never changes (A-078-03)', () => {
  const db = openDatabase(':memory:');
  const p = projectId();
  activeProject(db, p);
  given(db, p);
  const at = AT.toISOString();
  const search = (investigationId: string, permitted = 1): number | null => beginMarkSearch(db, { investigationId, decidedOn: '2026-12-31', permitted, at });
  const never = start(db, p);
  assert.throws(() => search(never), /ended investigation/, 'still running');
  finish(db, never, { ...ending, outcome: 'failed', answer: null }, AT);
  assert.throws(() => search(never), /ended investigation/, 'never launched');
  const id = start(db, p);
  launched(db, id, AT);
  finish(db, id, ending, AT);
  assert.equal(search(id, 0), null, 'nothing permitted');
  assert.equal(search(id), 1);
  assert.equal(search(id), null, 'begun is used');
  assert.throws(() => db.prepare("INSERT INTO investigation_mark_searches (number, investigation_id, decided_on, permitted, started_at) VALUES (2, ?, 'x', 1, ?)").run(id, at), /CHECK/, 'also for the database itself');
  assert.throws(() => db.exec('UPDATE investigation_mark_searches SET permitted = 2'), /never changes/);
  endMarkSearch(db, 1, '{"found":false}', at);
  assert.throws(() => endMarkSearch(db, 1, '{"found":true}', at), /already ended/);
  assert.throws(() => db.exec("UPDATE investigation_mark_searches SET result = '{}'"), /never changes/);
  assert.throws(() => db.exec('DELETE FROM investigation_mark_searches'), /kept/);
  assert.equal(search(id), null);
  assert.deepEqual(markSearches(db).map((s) => s.result), ['{"found":false}']);
  db.close();
});

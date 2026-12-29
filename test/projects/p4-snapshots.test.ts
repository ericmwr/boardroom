/** PJ-24 to PJ-36 (Assignment 016C): projects, snapshots, refresh, deletion, damage and separation, through the service the browser uses. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WORDING } from '../../src/projects/registry.ts';
import { LIMITS } from '../../src/projects/rules.ts';
import { WITHHELD_LINE } from '../../src/projects/screening.ts';
import { SnapshotStore } from '../../src/projects/snapshot-store.ts';
import { snapshotTree, writeFile } from '../readiness/helpers.ts';
import { bakery, connected, databaseOf, done, look, PLANTED, run, serviceWorld, snapshot, view, watchedFs } from './support.ts';

const bytesContain = (file: string, text: string): boolean => fs.readFileSync(file).includes(Buffer.from(text));
const code = async (p: Promise<{ ok: boolean; code?: string }>): Promise<string | undefined> => (await p).code;

test('PJ-24 create, connect, look, confirm: a snapshot appears only at the last step', async () => {
  const x = await serviceWorld('flow');
  assert.equal(x.service.overview().available, true);
  const before = snapshotTree(x.folder);
  const id = await done(x, { kind: 'create-project', name: 'Bakery planner' });
  assert.equal(await code(run(x, { kind: 'create-project', name: 'BAKERY planner' })), 'name_taken');
  assert.equal(await code(run(x, { kind: 'inspect', projectId: id })), 'no_folder');
  assert.equal(await code(run(x, { kind: 'connect-folder', projectId: id, path: x.w.profile })), 'profile');
  await done(x, { kind: 'connect-folder', projectId: id, path: x.folder });
  // Connecting looks at the folder itself and at nothing in it (PRJ-7).
  let v = await view(x, id);
  assert.deepEqual([v.source!.name, v.source!.path, v.snapshots, v.preview, v.notice!.code], ['bakery-planner', x.folder, [], null, 'connected']);
  assert.deepEqual(v.permissions.map((p) => [p.permission, p.action, p.wording]), [['A1', 'given', WORDING.A1]]);

  await done(x, { kind: 'inspect', projectId: id });
  v = await view(x, id);
  assert.deepEqual([v.preview!.files, v.preview!.listed, v.preview!.withheldCount, v.snapshots.length], [10, 23, 1, 0]);
  assert.equal(v.preview!.leftOut.reduce((n, r) => n + r.count, 0) + v.preview!.files, v.preview!.listed);
  assert.deepEqual(v.preview!.withheld, [{ path: 'src/config.ts', line: 2, kind: 'Password or secret value' }]);
  assert.ok(!bytesContain(databaseOf(x, id), 'OVEN'), 'the preview stores no text');
  assert.equal(await code(run(x, { kind: 'capture', projectId: id, confirmedDigest: '0'.repeat(64) })), 'no_preview');

  await done(x, { kind: 'capture', projectId: id, confirmedDigest: v.preview!.digest });
  v = await view(x, id);
  assert.deepEqual([v.notice!.code, v.preview, v.snapshots.map((s) => [s.number, s.files, s.leftOut, s.withheld])], ['ready', null, [[1, 10, 13, 1]]]);
  assert.equal(v.snapshots[0]!.identity, (await look(x.folder)).identity, 'the stored number is the one of the content');
  assert.deepEqual(v.permissions.map((p) => `${p.permission} ${p.action}`), ['A2 given', 'A1 given']);
  assert.deepEqual(snapshotTree(x.folder), before, 'the source is untouched');
  assert.equal(x.attributes.opened, x.attributes.closed, 'the helper ends with each piece of work');
  // Neither a name nor a path nor text is ever written to the log (SEC-8).
  assert.doesNotMatch(x.log.join('\n'), /bakery|orders|Users|tester|oven|\.ts/i);
  await x.service.close();
});

test('PJ-25 browse, open, search names and text; secrets stay withheld; no path leads out of the list', async () => {
  const x = await serviceWorld('browse');
  const id = await connected(x);
  await snapshot(x, id);
  const root = (await x.service.folder(id, 1, ''))!;
  assert.deepEqual(root.folders.map((f) => [f.name, f.files, f.leftOut]), [['data', 0, 2], ['docs', 2, 0], ['keys', 0, 1], ['src', 3, 0]]);
  assert.ok(root.leftOut.some((e) => e.name === '.git' && e.kind === 'dir' && /not read/.test(e.text)));
  assert.deepEqual((await x.service.folder(id, 1, 'src/oven'))!.files.map((f) => [f.name, f.lines]), [['plan.ts', 5]]);
  const f = (await x.service.file(id, 1, 'src/config.ts'))!;
  assert.deepEqual([f.lines, f.text.split('\n')[1], f.withheld.map((w) => w.line)], [3, WITHHELD_LINE, [2]]);
  for (const p of ['../config.ts', 'src/../README.md', '/etc/passwd', 'C:\\Windows\\win.ini', '.env', 'src', '', 'README.md\0']) assert.equal(await x.service.file(id, 1, p), null, p);
  assert.equal(await x.service.file(id, 2, 'README.md'), null);
  assert.deepEqual(await x.service.searchNames(id, 1, 'OVEN ts'), { paths: ['src/oven/plan.ts'], count: 1 });
  const t = (await x.service.searchText(id, 1, 'oven', false))!;
  assert.deepEqual([...new Set(t.hits.map((h) => h.path))], ['docs/decisions/0001-one-oven.md', 'src/oven/plan.ts']);
  assert.deepEqual(t.hits.at(-1), { path: 'src/oven/plan.ts', line: 4, before: '  return Math.ceil(loaves / ', hit: 'OVEN', after: ');' });
  assert.equal((await x.service.searchText(id, 1, 'oven', true))!.hits.length, 3);
  assert.deepEqual((await x.service.searchText(id, 1, PLANTED.password, false))!.hits, []);
  assert.deepEqual((await x.service.searchText(id, 1, '.*(', false))!.hits, [], 'words, not an expression');
  assert.deepEqual((await x.service.leftOut(id, 1))!.find((g) => g.reason === 'database')!.entries.map((e) => e.path), ['data/export.txt', 'data/orders.sqlite']);
  await x.service.close();
});

test('PJ-26 refresh: a new snapshot with its differences; older ones never change; nothing new without a change', async () => {
  const x = await serviceWorld('refresh');
  const id = await connected(x);
  await snapshot(x, id);
  const old = (await x.service.file(id, 1, 'src/orders.ts'))!.text;
  await done(x, { kind: 'inspect', projectId: id });
  assert.deepEqual([(await view(x, id)).preview!.changes!.added, (await view(x, id)).preview!.changes!.changed], [0, 0]);
  assert.equal(await snapshot(x, id), 'unchanged');
  assert.equal((await view(x, id)).snapshots.length, 1);

  fs.appendFileSync(path.join(x.folder, 'src', 'orders.ts'), '// new\n');
  writeFile(path.join(x.folder, 'src', 'flour.ts'), 'export const FLOUR = 1;\n');
  fs.unlinkSync(path.join(x.folder, 'README.md'));
  await done(x, { kind: 'inspect', projectId: id });
  const v = await view(x, id);
  assert.deepEqual(v.preview!.changes, { since: 1, added: 1, changed: 1, removed: 1, names: { added: ['src/flour.ts'], changed: ['src/orders.ts'], removed: ['README.md'] } });
  await done(x, { kind: 'capture', projectId: id, confirmedDigest: v.preview!.digest });
  assert.deepEqual((await view(x, id)).snapshots.map((s) => s.number), [2, 1]);
  assert.equal((await x.service.file(id, 1, 'src/orders.ts'))!.text, old);
  assert.match((await x.service.file(id, 2, 'src/orders.ts'))!.text, /new/);
  assert.equal(await x.service.file(id, 2, 'README.md'), null);
  assert.ok((await x.service.file(id, 1, 'README.md')) !== null);
  // Back to the first content: the same number again, and the running number goes on.
  await x.service.close();
});

test('PJ-27 a folder that changes between confirmation and capture, or is exchanged, gives nothing', async () => {
  const x = await serviceWorld('late');
  const id = await connected(x);
  await done(x, { kind: 'inspect', projectId: id });
  const digest = (await view(x, id)).preview!.digest;
  writeFile(path.join(x.folder, 'late.ts'), 'export const late = 1;\n');
  await done(x, { kind: 'capture', projectId: id, confirmedDigest: digest });
  let v = await view(x, id);
  assert.deepEqual([v.notice!.code, v.snapshots, v.preview], ['changed-since-preview', [], null]);
  assert.ok(!bytesContain(databaseOf(x, id), 'export const'), 'what was already copied is gone');
  assert.equal(await code(run(x, { kind: 'capture', projectId: id, confirmedDigest: digest })), 'no_preview', 'one preview, one confirmation');

  assert.equal(await snapshot(x, id), 'ready');
  assert.equal((await view(x, id)).snapshots[0]!.number, 2, 'a discarded number is not used again');
  fs.renameSync(x.folder, `${x.folder}-old`);
  bakery(x.folder);
  await done(x, { kind: 'inspect', projectId: id });
  v = await view(x, id);
  assert.deepEqual([v.notice!.code, v.preview, v.snapshots.length], ['replaced', null, 1]);
  fs.renameSync(x.folder, `${x.folder}-new`);
  await done(x, { kind: 'inspect', projectId: id });
  assert.equal((await view(x, id)).notice!.code, 'missing');
  await x.service.close();
});

test('PJ-28 withdrawing the folder ends new snapshots only; settings make the old preview invalid', async () => {
  const x = await serviceWorld('withdraw');
  const id = await connected(x);
  await snapshot(x, id);
  await done(x, { kind: 'inspect', projectId: id });
  const digest = (await view(x, id)).preview!.digest;
  assert.equal(await code(run(x, { kind: 'set-scope', projectId: id, include: ['credentials'], patterns: [] })), 'invalid_scope');
  await done(x, { kind: 'set-scope', projectId: id, include: ['build'], patterns: ['docs/'] });
  assert.equal(await code(run(x, { kind: 'capture', projectId: id, confirmedDigest: digest })), 'no_preview');
  await done(x, { kind: 'inspect', projectId: id });
  assert.ok((await view(x, id)).preview!.leftOut.some((r) => r.reason === 'owner' && r.count === 1));
  await done(x, { kind: 'disconnect-folder', projectId: id });
  const v = await view(x, id);
  assert.deepEqual([v.source, v.preview, v.snapshots.length], [null, null, 1]);
  assert.equal(await code(run(x, { kind: 'inspect', projectId: id })), 'no_folder');
  assert.ok((await x.service.file(id, 1, 'README.md')) !== null, 'the snapshot stays');
  assert.deepEqual(v.permissions.map((p) => `${p.permission} ${p.action}`), ['A1 withdrawn', 'A2 given', 'A1 given']);
  assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM project_sources WHERE path <> ''").get()!.n, 0, 'the path is not kept');
  assert.throws(() => x.db.exec('DELETE FROM project_permissions'), /kept/);
  assert.throws(() => x.db.exec("UPDATE project_permissions SET wording = 'x'"), /never changes/);
  assert.ok(fs.existsSync(path.join(x.folder, 'README.md')), 'the folder itself is untouched');
  await done(x, { kind: 'connect-folder', projectId: id, path: x.folder });
  await x.service.close();
});

test('PJ-29 Stop ends the work and leaves nothing usable; one piece of work at a time', async () => {
  const x = await serviceWorld('stop');
  const id = await connected(x);
  for (let i = 0; i < 300; i++) writeFile(path.join(x.folder, 'many', `f${i}.txt`), `Zeile ${i}\n`);
  await done(x, { kind: 'inspect', projectId: id });
  const digest = (await view(x, id)).preview!.digest;
  let stop: (() => void) | null = null;
  await x.restart({ fs: watchedFs({ onOpen: (p) => { if (p.endsWith('f200.txt')) stop?.(); } }) });
  await done(x, { kind: 'inspect', projectId: id });
  stop = () => assert.equal(x.service.execute({ actor: 'human', kind: 'stop-work', projectId: id }).ok, true);
  const r = x.service.execute({ actor: 'human', kind: 'capture', projectId: id, confirmedDigest: digest });
  assert.equal(r.ok, true);
  for (const c of [{ kind: 'inspect', projectId: id }, { kind: 'delete-project', projectId: id, confirmName: 'Bakery planner' }, { kind: 'create-project', name: 'Other' }]) assert.equal((x.service.execute({ actor: 'human', ...c }) as { code: string }).code, 'busy');
  await x.service.idle();
  const v = await view(x, id);
  assert.deepEqual([v.notice!.code, v.snapshots.length, v.work], ['cancelled', 0, null]);
  assert.ok(!bytesContain(databaseOf(x, id), 'Zeile'));
  assert.equal(await code(run(x, { kind: 'stop-work', projectId: id })), 'nothing_running');
  await x.service.close();
});

test('PJ-30 a capture that was cut off is never offered and is removed the next time', async () => {
  const x = await serviceWorld('cut');
  const id = await connected(x);
  await snapshot(x, id);
  const facts = { source: 'x', settings: { include: [], patterns: [] }, identity: '1'.repeat(64), digest: '2'.repeat(64), files: 2, textBytes: 10, listed: 2, withheld: 0 };
  const file = { path: 'a.txt', size: 9, hash: '', lines: 1, withheld: [] };
  // The state after an end at each step: begun, partly filled, deletion begun.
  for (const step of ['begin', 'add', 'delete'] as const) {
    await x.service.close();
    const s = SnapshotStore.open(databaseOf(x, id), id, { create: false });
    const n = s.begin(facts, '2026-12-29T10:00:00.000Z');
    if (step !== 'begin') {
      const { createHash } = await import('node:crypto');
      s.add(n, [{ fact: { ...file, hash: createHash('sha256').update('UNFINISHD').digest('hex') }, text: 'UNFINISHD' }]);
      assert.throws(() => s.finish(n, []), /not complete/, 'the database refuses an incomplete snapshot');
    }
    assert.equal(s.get(n), null);
    s.close();
    if (step === 'delete') {
      const raw = new DatabaseSync(databaseOf(x, id));
      raw.exec(`UPDATE snapshots SET state = 'deleting' WHERE number = ${n}`);
      raw.close();
    }
    await x.restart();
    const v = await view(x, id);
    assert.deepEqual([v.snapshots.map((q) => q.number), v.notice!.code, v.problem], [[1], 'interrupted', null], step);
    assert.ok(!bytesContain(databaseOf(x, id), 'UNFINISHD'));
  }
  assert.ok((await x.service.file(id, 1, 'README.md')) !== null);
  await x.service.close();
});

test('PJ-31 a finished snapshot cannot be changed in the database, and every block is checked when it is read', async () => {
  const x = await serviceWorld('damage');
  const id = await connected(x);
  const other = await connected(x, 'Second', bakery(path.join(x.w.root, 'Projects', 'second')));
  await snapshot(x, id);
  await snapshot(x, other);
  await x.service.close();
  const raw = new DatabaseSync(databaseOf(x, id));
  for (const sql of ["UPDATE snapshots SET files = 1", "UPDATE files SET size = 1", "DELETE FROM files", "INSERT INTO files SELECT number, 'x', size, lines, hash, withheld FROM files LIMIT 1", "UPDATE left_out SET reason = 'x'", 'DELETE FROM left_out', "UPDATE blobs SET content = x'00'", 'DELETE FROM snapshots', "UPDATE snapshots SET state = 'capturing'"]) assert.throws(() => raw.exec(sql), /never change|only a snapshot|not a step/, sql);
  assert.throws(() => raw.exec('PRAGMA foreign_keys = ON; DELETE FROM blobs'), /FOREIGN KEY/);
  raw.close();

  const file = databaseOf(x, id);
  const good = fs.readFileSync(file);
  const damage = async (change: (b: Buffer) => void, ask: () => Promise<unknown>): Promise<void> => {
    const b = Buffer.from(good);
    change(b);
    fs.writeFileSync(file, b);
    await x.restart();
    assert.equal(await ask(), null);
    const v = await view(x, id);
    assert.equal(v.problem!.code, 'store-damaged');
    assert.equal(await x.service.file(id, 1, 'README.md'), null, 'nothing more is shown from it');
    assert.equal(await code(run(x, { kind: 'inspect', projectId: id })), 'project_blocked');
    assert.ok((await x.service.file(other, 1, 'README.md')) !== null, 'the other project works');
  };
  await damage((b) => (b[b.indexOf('Plans how much')] = 0x70), () => x.service.file(id, 1, 'README.md'));
  await damage((b) => (b[b.indexOf('Plans how much')] = 0x70), () => x.service.searchText(id, 1, 'bread', false));
  await damage((b) => b.write('src/orderz.ts', b.indexOf('src/orders.ts')), () => x.service.folder(id, 1, ''));
  await damage((b) => b.fill(0xff, 0, 100), () => x.service.folder(id, 1, ''));
  await damage((b) => b.fill(0, 0, b.length), () => x.service.folder(id, 1, ''));
  // Damaged storage can still be deleted.
  await done(x, { kind: 'delete-project', projectId: id, confirmName: 'Bakery planner' });
  assert.ok(!fs.existsSync(file));
  await x.service.close();
});

test('PJ-32 projects are separate: another project, its number or its database gives nothing', async () => {
  const x = await serviceWorld('separate');
  const a = await connected(x);
  const folder = path.join(x.w.root, 'Projects', 'cafe');
  writeFile(path.join(folder, 'menu.md'), 'MARKER-CAFE\n');
  const b = await connected(x, 'Cafe', folder);
  await snapshot(x, a);
  await snapshot(x, a);
  await snapshot(x, b);
  assert.equal(await x.service.file(a, 1, 'menu.md'), null);
  assert.deepEqual((await x.service.searchText(a, 1, 'MARKER', false))!.hits, []);
  assert.equal(await x.service.file(`proj_${'0'.repeat(32)}`, 1, 'menu.md'), null);
  assert.ok(!bytesContain(databaseOf(x, a), 'MARKER-CAFE'));
  // One project's file in the place of the other is recognized, both by its identity and by its content.
  await x.service.close();
  const copy = fs.readFileSync(databaseOf(x, b));
  fs.writeFileSync(databaseOf(x, a), copy);
  await x.restart();
  assert.equal(await x.service.file(a, 1, 'menu.md'), null);
  assert.equal((await view(x, a)).problem!.code, 'store-damaged');
  // The conversation database holds no text of a project, and nothing else on the disk does.
  const everything = [...snapshotTree(x.w.root).keys()].filter((p) => !p.includes('cafe') && !p.includes('snapshots.sqlite'));
  for (const p of everything) {
    const f = path.isAbsolute(p) ? p : path.join(x.w.root, p);
    if (fs.lstatSync(f).isFile()) assert.ok(!bytesContain(f, 'MARKER-CAFE'), p);
  }
  await x.service.close();
});

test('PJ-33 deletion needs its number or name, removes the text from the file, and keeps the rest', async () => {
  const x = await serviceWorld('delete');
  const id = await connected(x);
  writeFile(path.join(x.folder, 'big.txt'), 'ONLY-IN-FIRST\n'.repeat(20_000));
  await snapshot(x, id);
  fs.unlinkSync(path.join(x.folder, 'big.txt'));
  await snapshot(x, id);
  const size = fs.statSync(databaseOf(x, id)).size;
  assert.equal(await code(run(x, { kind: 'delete-snapshot', projectId: id, number: 1, confirm: 'S-2' })), 'not_confirmed');
  await done(x, { kind: 'delete-snapshot', projectId: id, number: 1, confirm: 'S-1' });
  assert.deepEqual((await view(x, id)).snapshots.map((s) => s.number), [2]);
  assert.ok(!bytesContain(databaseOf(x, id), 'ONLY-IN-FIRST'));
  assert.ok(fs.statSync(databaseOf(x, id)).size < size - 200_000, 'the file gets smaller');
  assert.ok((await x.service.file(id, 2, 'README.md')) !== null, 'text that both had stays');

  const ch = (await import('../../src/app/store.ts')).newId('ch');
  x.db.prepare('INSERT INTO channels (id, name, created_at) VALUES (?, ?, ?)').run(ch, 'Ovens', '2026-12-29T10:00:00.000Z');
  await done(x, { kind: 'connect-channel', projectId: id, channelId: ch });
  assert.equal(await code(run(x, { kind: 'delete-project', projectId: id, confirmName: 'bakery planner' })), 'not_confirmed');
  const source = snapshotTree(x.folder);
  await done(x, { kind: 'delete-project', projectId: id, confirmName: 'Bakery planner' });
  assert.equal(await x.service.project(id), null);
  assert.deepEqual(x.service.overview().projects, []);
  assert.deepEqual(fs.readdirSync(path.join(x.app, 'projects')), []);
  assert.deepEqual(snapshotTree(x.folder), source);
  const rows = JSON.stringify([x.db.prepare('SELECT * FROM projects').all(), x.db.prepare('SELECT * FROM project_sources').all(), x.db.prepare('SELECT * FROM project_permissions').all()]);
  assert.doesNotMatch(rows, /bakery|tester/i, 'neither name nor path stays');
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM channels').get()!.n, 1, 'the channel stays');
  await done(x, { kind: 'create-project', name: 'Bakery planner' });
  await x.service.close();
});

test('PJ-34 a creation or deletion that was cut off is finished at the next start', async () => {
  const x = await serviceWorld('restart');
  const id = await connected(x);
  await snapshot(x, id);
  await x.restart({ hooks: { before: (s) => {
    if (s === 'remove directory') throw new Error('ended');
  } } });
  await run(x, { kind: 'delete-project', projectId: id, confirmName: 'Bakery planner' });
  assert.deepEqual(x.service.overview().projects.map((p) => p.state), ['deleting']);
  assert.equal(await code(run(x, { kind: 'inspect', projectId: id })), 'project_busy');
  await x.restart();
  assert.deepEqual([x.service.overview().projects, fs.readdirSync(path.join(x.app, 'projects'))], [[], []]);

  let n = 0;
  await x.restart({ hooks: { before: () => {
    if (++n === 5) throw new Error('ended');
  } } });
  await run(x, { kind: 'create-project', name: 'Half' });
  assert.deepEqual(x.service.overview().projects.map((p) => p.state), ['creating']);
  await x.restart();
  assert.deepEqual(x.service.overview().projects, []);
  await done(x, { kind: 'create-project', name: 'Half' });
  await x.service.close();
});

test('PJ-35 a channel has at most one project, and channels never share anything through it', async () => {
  const x = await serviceWorld('channels');
  const a = await connected(x);
  const b = await done(x, { kind: 'create-project', name: 'Cafe' });
  for (const c of ['ch_aaaaaaaa', 'ch_bbbbbbbb']) x.db.prepare('INSERT INTO channels (id, name, created_at) VALUES (?, ?, ?)').run(c, c, '2026-12-29T10:00:00.000Z');
  await done(x, { kind: 'connect-channel', projectId: a, channelId: 'ch_aaaaaaaa' });
  await done(x, { kind: 'connect-channel', projectId: a, channelId: 'ch_bbbbbbbb' });
  assert.equal(await code(run(x, { kind: 'connect-channel', projectId: b, channelId: 'ch_aaaaaaaa' })), 'channel_connected');
  assert.equal(await code(run(x, { kind: 'connect-channel', projectId: a, channelId: 'ch_unknown1' })), 'unknown_channel');
  assert.deepEqual((await view(x, a)).channels.map((c) => c.id), ['ch_aaaaaaaa', 'ch_bbbbbbbb']);
  await done(x, { kind: 'disconnect-channel', channelId: 'ch_aaaaaaaa' });
  assert.equal(await code(run(x, { kind: 'disconnect-channel', channelId: 'ch_aaaaaaaa' })), 'not_connected');
  await done(x, { kind: 'connect-channel', projectId: b, channelId: 'ch_aaaaaaaa' });
  // The way the delete-channel command does it: with its marker.
  x.db.prepare("INSERT INTO channel_deletions (channel_id) VALUES ('ch_bbbbbbbb')").run();
  x.db.prepare("DELETE FROM channels WHERE id = 'ch_bbbbbbbb'").run();
  assert.deepEqual((await view(x, a)).channels, [], 'deleting a channel ends its connection');
  await x.service.close();
});

test('PJ-36 limits, reminder, lost instance, unavailable storage and strict commands', async () => {
  const x = await serviceWorld('rest', { limits: { ...LIMITS, files: 5 } });
  const id = await connected(x);
  await done(x, { kind: 'inspect', projectId: id });
  let v = await view(x, id);
  assert.deepEqual([v.preview!.over, v.preview!.digest], ['files', null]);
  assert.ok(v.preview!.largest.length > 0);
  await x.restart();
  await snapshot(x, id);
  x.clock.now = new Date('2027-01-27T10:00:00.000Z');
  assert.equal((await view(x, id)).snapshots[0]!.remind, false);
  x.clock.now = new Date('2027-01-28T10:00:00.000Z');
  v = await view(x, id);
  assert.deepEqual([v.snapshots[0]!.remind, v.snapshots[0]!.unusedDays, v.snapshots.length], [true, 30, 1], 'a reminder, never a deletion');
  await x.service.file(id, 1, 'README.md');
  assert.equal((await view(x, id)).snapshots[0]!.remind, false);

  // Another Boardroom took over the database: nothing is written any more.
  writeFile(path.join(x.folder, 'more.txt'), 'more\n');
  let lost = false;
  await x.restart({ guard: () => {
    if (lost) throw Object.assign(new Error('gone'), { code: 'instance_lost' });
  }, fs: watchedFs({ onOpen: (p) => { if (p.endsWith('more.txt') && x.service.overview().work?.kind === 'capture') lost = true; } }) });
  await done(x, { kind: 'inspect', projectId: id });
  const digest = (await view(x, id)).preview!.digest;
  await run(x, { kind: 'capture', projectId: id, confirmedDigest: digest });
  lost = false;
  await x.restart();
  assert.equal((await view(x, id)).snapshots.length, 1);
  await x.service.close();

  const none = await serviceWorld('unavailable', { hooks: { realpath: (p) => `${p}x` } });
  assert.equal(none.service.overview().reason!.code, 'private-folder-refused');
  assert.equal(await code(run(none, { kind: 'create-project', name: 'X' })), 'projects_unavailable');
  for (const c of [null, [], { kind: 'x', actor: 'human' }, { kind: 'inspect', actor: 'human' }, { kind: 'inspect', actor: 'human', projectId: '../../x' }, { kind: 'create-project', actor: 'human', name: 'a', force: true }, { kind: 'create-project', actor: 'human', name: ' a' }, { kind: 'create-project', actor: 'human', name: 'a\u202eb' }, { kind: 'delete-snapshot', actor: 'human', projectId: id, number: 1.5, confirm: 'S-1' }]) assert.equal((none.service.execute(c) as { code: string }).code, 'invalid_command', JSON.stringify(c));
  assert.equal((none.service.execute({ kind: 'create-project', actor: 'agent', name: 'a' }) as { code: string }).code, 'forged_actor');
  await none.service.close();
});

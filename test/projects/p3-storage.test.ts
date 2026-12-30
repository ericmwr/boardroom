/** PJ-18 to PJ-23 (Assignment 016C): private storage on a simulated Windows profile. No Windows result is claimed. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createdLine, databaseKey, intentLine, parseStorageRecord, PROJECTS_RECORD_FILE, removedLine, startLine } from '../../src/projects/storage-record.ts';
import { StorageRefusal, STORAGE_PROBLEMS } from '../../src/projects/storage.ts';
import { NODE_HOME_WRITE_IO } from '../../src/readiness/home-init.ts';
import { makeDirLink, REPARSE, SDDL_A, SDDL_HOME, snapshotTree, TOKEN, writeFile } from '../readiness/helpers.ts';
import { databaseOf, projectWorld, type ProjectWorld } from './support.ts';

const A = `proj_${'a'.repeat(32)}`;
const B = `proj_${'b'.repeat(32)}`;
const refuses = (p: Promise<unknown>, code: keyof typeof STORAGE_PROBLEMS): Promise<void> => assert.rejects(p, (e) => e instanceof StorageRefusal && (assert.equal(e.code, code), true));
const record = (x: ProjectWorld): string => fs.readFileSync(path.join(x.app, PROJECTS_RECORD_FILE), 'utf8');

test('PJ-18 storage is created once, recorded object by object, and found again only as itself', async () => {
  const x = projectWorld('create');
  const s = x.storage();
  assert.equal(await s.problem(), null);
  assert.deepEqual(fs.readdirSync(x.app), ['state'], 'looking creates nothing');
  const file = await s.create(A);
  assert.equal(file, databaseOf(x, A));
  assert.equal(fs.statSync(file).size, 0);
  assert.deepEqual(record(x).trim().split('\n').map((l) => { const j = JSON.parse(l); return [j.seq, j.kind, j.object]; }), [[0, 'start', undefined], [1, 'created', 'projects'], [2, 'intent', A], [3, 'created', A], [4, 'created', databaseKey(A)]]);
  assert.doesNotMatch(record(x), /Users|tester|bakery/i, 'no path or name');
  await s.create(B);
  assert.equal(await x.storage().verify(A), file, 'a later start finds it');
  assert.equal(x.locks.isHeld('writer'), false);
  const complete = snapshotTree(x.app);
  await refuses(s.create(A), 'not-recorded');
  assert.deepEqual(snapshotTree(x.app), complete, 'a number is used once');
  await refuses(s.verify(`proj_${'c'.repeat(32)}`), 'not-recorded');
  await assert.rejects(async () => s.verify('../x'), /invalid/);

  const before = snapshotTree(path.join(x.app, 'projects', B));
  await s.remove(A);
  assert.ok(!fs.existsSync(path.dirname(file)));
  assert.deepEqual(snapshotTree(path.join(x.app, 'projects', B)), before);
  await s.remove(A);
  await refuses(s.verify(A), 'missing');
});

test('PJ-19 a private folder that is missing, open to others, linked or read as administrator is refused', async () => {
  const none = projectWorld('none', { app: false });
  await refuses(none.storage().create(A), 'no-private-folder');
  assert.ok(!fs.existsSync(none.app), 'the private folder is never made here');
  const refusedBy = async (change: (x: ProjectWorld) => void, code: keyof typeof STORAGE_PROBLEMS): Promise<void> => {
    const x = projectWorld('refused');
    change(x);
    const before = snapshotTree(x.w.root);
    assert.equal((await x.storage().problem())?.code, code);
    await refuses(x.storage().create(A), code);
    assert.deepEqual(snapshotTree(x.w.root), before);
  };
  await refusedBy((x) => (x.sec.paths[x.app] = { sddl: SDDL_HOME }), 'private-folder-refused');
  await refusedBy((x) => (x.sec.paths[x.app] = { sddl: `${SDDL_A}(A;OICI;FR;;;WD)` }), 'private-folder-refused');
  await refusedBy((x) => (x.sec.paths[x.w.localAppData] = REPARSE), 'private-folder-refused');
  await refusedBy((x) => (x.sec.token = { ...TOKEN, elevated: true }), 'elevated');
  await refusedBy((x) => (x.sec.token = null), 'check-unavailable');
  await refusedBy((x) => writeFile(path.join(x.app, PROJECTS_RECORD_FILE), 'x\n'), 'record-damaged');
  await refusedBy((x) => fs.mkdirSync(path.join(x.app, 'projects')), 'not-recorded');
  assert.equal((await projectWorld('final').storage({ realpath: (p) => `${p}x` }).problem())?.code, 'private-folder-refused');
  const x = projectWorld('busy');
  const held = await x.locks.provider('writer').tryAcquire();
  await refuses(x.storage().create(A), 'busy');
  assert.equal(held.kind, 'acquired');
});

test('PJ-20 an unknown, replaced, linked or opened project folder is refused and left as it is', async () => {
  const world = async (): Promise<ProjectWorld> => {
    const x = projectWorld('objects');
    await x.storage().create(A);
    await x.storage().create(B);
    return x;
  };
  const refusedBy = async (change: (x: ProjectWorld, folder: string) => void, code: keyof typeof STORAGE_PROBLEMS, other: keyof typeof STORAGE_PROBLEMS | null = null): Promise<void> => {
    const x = await world();
    change(x, path.dirname(databaseOf(x, A)));
    const before = snapshotTree(x.app);
    await refuses(x.storage().verify(A), code);
    if (code !== 'missing') await refuses(x.storage().remove(A), code);
    // Another project is only affected when the common folder itself is in doubt.
    if (other === null) await x.storage().verify(B);
    else await refuses(x.storage().verify(B), other);
    if (code !== 'missing') assert.deepEqual(snapshotTree(x.app), before);
  };
  await refusedBy((x) => void fs.mkdirSync(path.join(x.app, 'projects', 'other')), 'unknown-entry', 'unknown-entry');
  await refusedBy((_, f) => writeFile(path.join(f, 'x.txt'), 'x'), 'unknown-entry');
  await refusedBy((x) => { fs.renameSync(databaseOf(x, A), path.join(x.w.root, 'old')); writeFile(databaseOf(x, A), ''); }, 'replaced');
  await refusedBy((x) => fs.linkSync(databaseOf(x, A), path.join(x.w.root, 'second')), 'replaced');
  await refusedBy((x, f) => { fs.renameSync(f, path.join(x.w.root, 'moved')); makeDirLink(path.join(x.w.root, 'moved'), f); }, 'link-found');
  await refusedBy((x) => (x.sec.paths[databaseOf(x, A)] = { sddl: SDDL_HOME }), 'permissions-differ');
  await refusedBy((x, f) => (x.sec.paths[f] = { sddl: `${SDDL_HOME}(A;OICIID;FR;;;WD)` }), 'permissions-differ');
  await refusedBy((x) => fs.unlinkSync(databaseOf(x, A)), 'missing');
});

test('PJ-21 an end after every step of creation: never adopted, other projects go on, and a new one works', async () => {
  const steps: string[] = [];
  await projectWorld('steps').storage({ before: (n) => void steps.push(n) }).create(A);
  assert.equal(steps.length, 8);
  for (let k = 0; k < steps.length; k++) {
    const x = projectWorld(`cut${k}`);
    let n = 0;
    await assert.rejects(x.storage({ before: () => {
      if (n++ === k) throw new Error('ended here');
    } }).create(A), /ended here/);
    const s = x.storage();
    const problem = await s.problem();
    // The very first folder without its line needs a person: it could be anyone's.
    if (problem !== null) {
      assert.deepEqual([problem.code, steps[k]], ['not-recorded', 'record']);
      continue;
    }
    await assert.rejects(s.verify(A), (e) => e instanceof StorageRefusal && ['not-recorded', 'missing'].includes(e.code));
    await s.create(B);
    await s.verify(B);
  }
});

test('PJ-22 an end after every step of removal: it can be repeated until everything is gone', async () => {
  const steps: string[] = [];
  const first = projectWorld('remove');
  await first.storage().create(A);
  await first.storage({ before: (n) => void steps.push(n) }).remove(A);
  assert.deepEqual(steps, ['remove file', 'record', 'remove directory', 'record']);
  for (let k = 0; k < steps.length; k++) {
    const x = projectWorld(`rcut${k}`);
    await x.storage().create(A);
    writeFile(`${databaseOf(x, A)}-journal`, 'left by SQLite');
    let n = 0;
    await assert.rejects(x.storage({ before: () => {
      if (n++ === k) throw new Error('ended here');
    } }).remove(A), /ended here/);
    await x.storage().remove(A);
    assert.deepEqual(fs.readdirSync(path.join(x.app, 'projects')), []);
    assert.equal(parseStorageRecord(Buffer.from(record(x)))!.created.size, 1);
  }
});

test('PJ-23 the record accepts exactly what Boardroom writes, and a failed write is reported', async () => {
  const id = { volumeSerial: '1f', fileId: 'a1', creationTime: '133' };
  const good = [startLine(id), createdLine(1, 'projects', id), intentLine(2, A), createdLine(3, A, id), createdLine(4, databaseKey(A), id), removedLine(5, databaseKey(A)), removedLine(6, A)];
  const parse = (l: string[]): ReturnType<typeof parseStorageRecord> => parseStorageRecord(Buffer.from(l.join('')));
  assert.equal(parse(good)!.created.size, 1);
  const bad: [string, string[]][] = [
    ['cut line', [...good.slice(0, 2), intentLine(2, A).slice(0, -1)]], ['order', [good[0]!, createdLine(1, A, id)]], ['number', [good[0]!, createdLine(2, 'projects', id)]], ['twice', [...good.slice(0, 2), createdLine(2, 'projects', id)]],
    ['without announcement', [...good.slice(0, 2), createdLine(2, A, id)]], ['folder before its file', [...good.slice(0, 5), removedLine(5, A)]], ['projects removed', [...good.slice(0, 2), removedLine(2, 'projects')]],
    ['other name', [...good.slice(0, 2), intentLine(2, '../x')]], ['extra field', [good[0]!.replace('"seq":0', '"seq":0,"x":1')]], ['no start', good.slice(1)], ['empty', []],
  ];
  for (const [what, l] of bad) assert.equal(parse(l), null, what);
  const x = projectWorld('fails');
  await refuses(x.storage({ write: { ...NODE_HOME_WRITE_IO, append: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } } }).create(A), 'write-failed');
  await refuses(x.storage().create(B), 'not-recorded');
});

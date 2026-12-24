/**
 * s46 (Assignment 009B, S4-2): the private Boardroom folder and the
 * production journal bootstrap, through the real creation function with a
 * simulated helper process and synthetic access lists (EC-2 only; nothing
 * here is Windows or NTFS evidence).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { NODE_JOURNAL_FS } from '../../src/workroot/journal-file.ts';
import { createWorkRoot, type CreationOutcome, previewWorkRoot } from '../../src/workroot/production.ts';
import type { TransactionResult } from '../../src/workroot/creation.ts';
import { REPARSE, SDDL_A, SDDL_B, SDDL_DEFAULT_INHERITED, SDDL_HOME, SID, WORK_ROOT } from '../readiness/helpers.ts';
import { GROUP, LOCAL_SDDL, type ProductionWorld, productionWorld } from './support/production-world.ts';

const create = (x: ProductionWorld): Promise<CreationOutcome> => createWorkRoot(x.input, () => true, x.hooks);
function transaction(o: CreationOutcome): TransactionResult {
  assert.ok(o.started, JSON.stringify(o.preview, null, 1));
  return o.result;
}
const rootExists = (x: ProductionWorld): boolean => fs.existsSync(x.drive.hostOf(WORK_ROOT));
const app = (x: ProductionWorld): string => x.loc.folders[0]!;

test('S4-A1 absent Boardroom folder: the helper creates it, and nothing beneath it exists before it is verified', async () => {
  const x = productionWorld('s46-a1');
  let probesAtMkdir = -1;
  let probes = 0;
  const inner = x.hooks.probe!;
  x.hooks.probe = { name: inner.name, available: true, probe: (f, s) => (probes++, inner.probe(f, s)) };
  let atStart = -1;
  const l = x.hooks.appFolderLauncher!;
  x.hooks.appFolderLauncher = (t) => ({ spawn: () => ((atStart = probes), l(t)!.spawn()) });
  x.hooks.journalFs = {
    ...NODE_JOURNAL_FS,
    mkdir: (p) => {
      probesAtMkdir = probes;
      assert.equal(p, x.loc.stateDir, 'the store itself makes the state folder only, never the Boardroom folder');
      NODE_JOURNAL_FS.mkdir(p);
    },
  };
  const r = transaction(await create(x));
  assert.equal(r.outcome, 'ready', JSON.stringify(r));
  assert.deepEqual(x.started, ['app', 'root']);
  assert.ok(probesAtMkdir >= atStart + 2, 'two fresh observations between the helper and the first child');
  assert.deepEqual(fs.readdirSync(app(x)), ['state']);
  assert.ok(fs.statSync(x.loc.file).size > 0);
  assert.equal(r.lock.released, true);
});

test('S4-A2 an existing private Boardroom folder is used without the helper; other contents stay untouched', async () => {
  const x = productionWorld('s46-a2');
  fs.mkdirSync(app(x));
  fs.mkdirSync(path.join(app(x), 'providers'));
  fs.writeFileSync(path.join(app(x), 'providers', 'keep'), 'synthetic');
  assert.equal(transaction(await create(x)).outcome, 'ready');
  assert.deepEqual(x.started, ['root']);
  assert.equal(fs.readFileSync(path.join(app(x), 'providers', 'keep'), 'utf8'), 'synthetic');
});

test('S4-A3 an existing Boardroom or state folder with any other permissions is refused and left as it is', async (t) => {
  const own = (aces: string, head = 'D:PAI') => `O:${SID.user}G:${SID.user}${head}${aces}`;
  const FA = (f: string) => `(A;${f};FA;;;${SID.user})(A;${f};FA;;;SY)(A;${f};FA;;;BA)`;
  const cases: [string, 'app' | 'state', string][] = [
    ['ordinary folder: inherits a foreign read right', 'app', LOCAL_SDDL],
    ['private today, but nothing is inheritable by children', 'app', own(FA(''))],
    ['private, but only files would inherit', 'app', own(FA('OI'))],
    ['private, but inheritance from Local is not blocked', 'app', SDDL_HOME],
    ['an extra inherit-only entry for another group', 'app', own(`${FA('OICI')}(A;OICIIO;0x1200a9;;;${GROUP})`)],
    ['CREATOR OWNER would pass rights to children', 'app', own(`${FA('OICI')}(A;OICIIO;GA;;;CO)`)],
    ['owned by SYSTEM', 'app', SDDL_A.replace(`O:${SID.user}`, 'O:SY')],
    ['unreadable', 'app', 'not a descriptor'],
    ['state folder readable by others', 'state', LOCAL_SDDL],
    ['state folder with default permissions', 'state', SDDL_DEFAULT_INHERITED],
    ['state folder detached from the Boardroom folder', 'state', SDDL_A],
  ];
  for (const [name, which, sddl] of cases) {
    await t.test(name, async () => {
      const x = productionWorld('s46-a3');
      fs.mkdirSync(app(x));
      if (which === 'state') fs.mkdirSync(x.loc.stateDir);
      x.security.paths[which === 'app' ? app(x) : x.loc.stateDir] = { sddl };
      const o = await create(x);
      assert.equal(o.started, false, name);
      assert.equal(o.preview.state, 'REFUSED');
      assert.deepEqual(x.started, []);
      assert.ok(!fs.existsSync(x.loc.file) && !rootExists(x));
    });
  }
});

test('S4-A4 permissions that change after the preview are caught by the transaction itself, before the next write', async (t) => {
  // The source confirmation is the last step before the transaction: the change happens there.
  const late = (x: ProductionWorld, change: () => void) => createWorkRoot(x.input, () => (change(), true), x.hooks);
  await t.test('the folder created by the helper does not read back private', async () => {
    const x = productionWorld('s46-a4a');
    const r = transaction(await late(x, () => (x.security.paths[app(x)] = { sddl: LOCAL_SDDL })));
    assert.deepEqual([r.outcome, r.refusal, r.refusalDetail], ['refused', 'bootstrap-failed', 'contract-j-not-holding']);
    assert.deepEqual(fs.readdirSync(app(x)), [], 'nothing beneath it, and it is not removed');
    assert.ok(!rootExists(x));
  });
  await t.test('private but not inheritable', async () => {
    const x = productionWorld('s46-a4b');
    const r = transaction(await late(x, () => (x.security.paths[app(x)] = { sddl: SDDL_A.replaceAll('OICI', '') })));
    assert.deepEqual([r.refusal, r.refusalDetail], ['bootstrap-failed', 'app-folder-not-private-inheriting']);
    assert.deepEqual(fs.readdirSync(app(x)), []);
  });
  await t.test('the state folder does not inherit as expected', async () => {
    const x = productionWorld('s46-a4c');
    const r = transaction(await late(x, () => (x.security.paths[x.loc.stateDir] = { sddl: SDDL_A })));
    assert.deepEqual([r.refusal, r.refusalDetail], ['bootstrap-failed', 'state-folder-not-inheriting']);
    assert.ok(!fs.existsSync(x.loc.file));
  });
  await t.test('the journal file is readable by others', async () => {
    const x = productionWorld('s46-a4d');
    const r = transaction(await late(x, () => (x.security.paths[x.loc.file] = { sddl: `O:${SID.user}D:AI(A;ID;FA;;;${SID.user})(A;ID;FR;;;${GROUP})` })));
    assert.deepEqual([r.refusal, r.refusalDetail], ['bootstrap-failed', 'contract-j-not-holding']);
    assert.equal(fs.statSync(x.loc.file).size, 0, 'no record was written');
  });
  await t.test('another principal gains a creation right on Local', async () => {
    const x = productionWorld('s46-a4e');
    const r = transaction(await late(x, () => (x.security.paths[x.loc.anchor] = { sddl: `${LOCAL_SDDL}(A;;0x4;;;${GROUP})` })));
    assert.deepEqual([r.refusal, r.refusalDetail], ['journal-untrusted', 'foreign-create-rights']);
    assert.ok(!fs.existsSync(app(x)));
    assert.deepEqual(x.started, []);
  });
  await t.test('a folder in the chain becomes a reparse point', async () => {
    const x = productionWorld('s46-a4f');
    const r = transaction(await late(x, () => (x.security.paths[path.dirname(x.loc.anchor)] = { ...REPARSE })));
    assert.deepEqual([r.refusal, r.refusalDetail], ['journal-untrusted', 'reparse-point']);
    assert.ok(!fs.existsSync(app(x)));
  });
  await t.test('the session becomes elevated', async () => {
    const x = productionWorld('s46-a4g');
    const r = transaction(await late(x, () => (x.security.token = { userSid: SID.user, groupSids: [], elevated: true })));
    assert.equal(r.refusal, 'session-token-elevated');
    assert.ok(!fs.existsSync(app(x)));
  });
});

test('S4-A5 changed identities around the folder creation stop the bootstrap; nothing is adopted or removed', async (t) => {
  const io = { bigLstat: (p: string) => fs.lstatSync(p, { bigint: true }), readdir: (p: string) => fs.readdirSync(p) };
  /** A stats object reporting another file ID. */
  const other = (st: fs.BigIntStats): fs.BigIntStats => Object.assign(Object.create(Object.getPrototypeOf(st)) as fs.BigIntStats, st, { ino: st.ino + 1n });
  await t.test('an ancestor differs from the authorized chain: the helper refuses and creates nothing', async () => {
    const x = productionWorld('s46-a5a');
    x.hooks.appFolderIo = { ...io, bigLstat: (p) => (p === x.loc.anchor ? other(io.bigLstat(p)) : io.bigLstat(p)) };
    const r = transaction(await create(x));
    assert.deepEqual([r.refusal, r.refusalDetail], ['bootstrap-failed', 'app-folder-helper-refused']);
    assert.ok(!fs.existsSync(app(x)));
  });
  await t.test('an ancestor is replaced after the creation', async () => {
    const x = productionWorld('s46-a5b');
    x.hooks.appFolderIo = { ...io, bigLstat: (p) => (p === x.loc.anchor && fs.existsSync(app(x)) ? other(io.bigLstat(p)) : io.bigLstat(p)) };
    assert.equal(transaction(await create(x)).refusalDetail, 'app-folder-ancestor-differs');
    assert.deepEqual(fs.readdirSync(app(x)), []);
  });
  await t.test('the created folder is replaced by another one', async () => {
    const x = productionWorld('s46-a5c');
    x.hooks.appFolderIo = { ...io, bigLstat: (p) => (p === app(x) ? other(io.bigLstat(p)) : io.bigLstat(p)) };
    assert.equal(transaction(await create(x)).refusalDetail, 'app-folder-identity-differs');
  });
  await t.test('something appears inside the new folder', async () => {
    const x = productionWorld('s46-a5d');
    x.hooks.appFolderIo = { ...io, readdir: () => ['unexpected'] };
    assert.equal(transaction(await create(x)).refusalDetail, 'app-folder-not-empty');
  });
  await t.test('the folder appears between the check and the creation: the helper reports it, it is not adopted', async () => {
    const x = productionWorld('s46-a5e');
    const l = x.hooks.appFolderLauncher!;
    x.hooks.appFolderLauncher = (target) => ({
      spawn: async () => {
        fs.mkdirSync(target);
        return l(target)!.spawn();
      },
    });
    const r = transaction(await create(x));
    assert.deepEqual([r.refusal, r.refusalDetail], ['bootstrap-failed', 'app-folder-helper-refused']);
    assert.ok(!fs.existsSync(x.loc.stateDir) && !rootExists(x));
  });
  await t.test('the state folder appears between the check and the creation', async () => {
    const x = productionWorld('s46-a5f');
    x.hooks.journalFs = { ...NODE_JOURNAL_FS, mkdir: (p) => (fs.mkdirSync(p), NODE_JOURNAL_FS.mkdir(p)) };
    assert.deepEqual([transaction(await create(x)).refusalDetail, fs.existsSync(x.loc.file)], ['EEXIST', false]);
  });
});

test('S4-A6 the helper run for the folder: a wrong descriptor, a dead helper or an unavailable helper gives no usable folder', async (t) => {
  await t.test('the helper reports another descriptor than contract A', async () => {
    const x = productionWorld('s46-a6a', { appSddl: SDDL_B });
    assert.match(transaction(await create(x)).refusalDetail!, /^app-folder-/);
    assert.ok(!fs.existsSync(x.loc.stateDir));
  });
  await t.test('the helper dies before it is authorized', async () => {
    const x = productionWorld('s46-a6b', {
      spawn: (which, normal) => {
        const c = normal();
        if (which === 'app') c.kill();
        return c;
      },
    });
    assert.equal(transaction(await create(x)).refusalDetail, 'app-folder-helper-protocol');
    assert.ok(!fs.existsSync(app(x)));
  });
  await t.test('the helper file could not be verified', async () => {
    const x = productionWorld('s46-a6c');
    const l = x.hooks.appFolderLauncher!;
    x.hooks.appFolderLauncher = () => null;
    assert.equal((await previewWorkRoot(x.input, x.hooks)).state, 'REFUSED', 'the preview already says so');
    let n = 0;
    x.hooks.appFolderLauncher = (target) => (n++ === 0 ? l(target) : null); // lost after the preview
    assert.equal(transaction(await create(x)).refusalDetail, 'app-folder-helper-unavailable');
  });
});

test('S4-A7 the folder path must be its own final path before the helper is offered', async () => {
  const x = productionWorld('s46-a7');
  x.hooks.realpath = (p) => `${p}-elsewhere`;
  const p = await previewWorkRoot(x.input, x.hooks);
  assert.equal(p.state, 'REFUSED');
  assert.ok(p.checks.some((c) => c.name === 'Local folder path' && c.result === 'REFUSED'));
});

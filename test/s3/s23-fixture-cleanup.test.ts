/**
 * S23: S3-L40, identity-verified, deepest-first, non-recursive cleanup of
 * S3 native fixtures, and leftover accounting after an interrupted run
 * (Assignment 005B.3E, S3.4; W29 lessons). EC-2 only: real POSIX folders,
 * simulated probe facts and injected faults (EACCES, EPERM, ENOTEMPTY,
 * identity changes, unexpected reparse points, interrupted runs). The
 * historical RW-W29 volume-junction scenario is never recreated: every
 * link here points to a sibling inside the simulation folder.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { createFixtureBase, type FixtureBase, NO_LEDGER, verifyTemp } from '../native-s3/support/boundary.ts';
import { cleanupBase, type RemovePorts, runWithBase } from '../native-s3/support/cleanup.ts';
import { FileLedger, unfinishedBasesFromLedgers } from '../native-s3/support/evidence.ts';
import { type Call, errno, fakeTemp, faults, posixPorts, removeTemp } from './support/native-fixture-ports.ts';
import { exclusiveWrite } from '../native-s3/support/exclusive-file.ts';
import { OwnedTree } from './support/owned-tree.ts';
import { sfs, simCreator } from './support/sim-namespace.ts';
import { readSourceText } from './support/source-text.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

const ALLOWED_CLEANUP_OPS = new Set(['lstat', 'attributes', 'linkFacts', 'rmdir', 'unlink']);

async function world(): Promise<{ b: FixtureBase; f: ReturnType<typeof faults>; calls: Call[]; io: ReturnType<typeof posixPorts>; temp: string; done: () => void }> {
  const temp = fakeTemp();
  const f = faults();
  const calls: Call[] = [];
  const io = posixPorts(temp, f, calls);
  const v = await verifyTemp(io);
  assert.ok(v.ok);
  const r = await createFixtureBase(io, v.temp, NO_LEDGER);
  assert.ok(r.ok);
  return { b: r.base, f, calls, io, temp, done: () => removeTemp(temp) };
}

/** A typical fixture: dirs, a file, a junction (POSIX stand-in: a directory symlink) to a registered sibling with content. */
function populate(b: FixtureBase): void {
  const mk = (rel: string) => assert.equal(b.mkdir(rel).ok, true, rel);
  mk('wr');
  mk('wr/attempts');
  assert.equal(b.createFile('wr/attempts/a.txt', simCreator(exclusiveWrite('a'))).ok, true);
  mk('sib');
  assert.equal(b.createFile('sib/keep.txt', simCreator(exclusiveWrite('k'))).ok, true);
  assert.equal(b.junction('j', 'sib', (t, l) => sfs.symlinkSync(t, l, 'dir')).ok, true);
}

function cleanupOps(calls: Call[], from: number): Call[] {
  return calls.slice(from);
}

test('S3-L40 complete cleanup: registry only, deepest then newest first, one non-recursive call per object, base last', async () => {
  const w = await world();
  try {
    populate(w.b);
    const mark = w.calls.length;
    const r = await cleanupBase(w.b, w.io);
    assert.equal(r.complete, true);
    assert.deepEqual(r.left, []);
    assert.deepEqual(
      r.removed.map((x) => `${x.op} ${x.rel}`),
      ['unlink wr/attempts/a.txt', 'unlink sib/keep.txt', 'rmdir wr/attempts', 'rmdir j', 'rmdir sib', 'rmdir wr'],
    );
    const ops = cleanupOps(w.calls, mark);
    assert.ok(ops.every((c) => ALLOWED_CLEANUP_OPS.has(c.op)), `only lstat, probe attributes, link facts, rmdir and unlink: ${[...new Set(ops.map((c) => c.op))].join(',')}`);
    assert.equal(ops.at(-1)!.op, 'rmdir');
    assert.equal(ops.at(-1)!.path, w.b.path, 'the base is removed last');
    assert.equal(sfs.existsSync(w.b.path), false);
  } finally {
    w.done();
  }
});

test('S3-L40 a junction is removed as an entry: its target and the target\'s content are untouched until their own turn', async () => {
  const w = await world();
  try {
    populate(w.b);
    // Leave the target's file in place (simulated EACCES on it) so the target survives cleanup.
    const keep = w.b.abs('sib/keep.txt');
    w.f.lstatError.set(keep, 'EACCES');
    const r = await cleanupBase(w.b, w.io);
    assert.equal(r.complete, false);
    assert.ok(r.removed.some((x) => x.rel === 'j' && x.op === 'rmdir'));
    assert.equal(sfs.readFileSync(keep, 'utf8'), 'k', 'removing the junction never touched the target content');
    assert.deepEqual(r.left.map((l) => l.rel).sort(), ['', 'sib', 'sib/keep.txt']);
    assert.match(r.left.find((l) => l.rel === 'sib/keep.txt')!.reason, /cannot be inspected \(EACCES\); not entered, not listed, not changed/);
    assert.match(r.left.find((l) => l.rel === 'sib')!.reason, /contains an object that was left/);
    assert.ok(!w.calls.some((c) => (c.op === 'unlink' || c.op === 'rmdir') && c.path === keep));
  } finally {
    w.done();
  }
});

test('S3-L40 unregistered entries are never removed, whatever their name; ENOTEMPTY is reported, never emptied', async () => {
  const w = await world();
  try {
    populate(w.b);
    sfs.writeFileSync(w.b.abs('wr/attempts/br-s3-looks-like-ours'), 'x'); // prefix match proves nothing
    sfs.mkdirSync(w.b.abs('stranger'));
    const r = await cleanupBase(w.b, w.io);
    assert.equal(r.complete, false);
    const left = new Map(r.left.map((l) => [l.rel, l.reason]));
    assert.match(left.get('wr/attempts')!, /not empty: it holds entries this run did not create/);
    assert.match(left.get('wr')!, /contains an object that was left/);
    assert.match(left.get('')!, /contains objects that were left/);
    assert.ok(sfs.existsSync(w.b.abs('wr/attempts/br-s3-looks-like-ours')));
    assert.ok(sfs.existsSync(w.b.abs('stranger')), 'an unregistered folder is not touched');
    assert.ok(r.removed.some((x) => x.rel === 'sib'), 'independent registered siblings are still removed');
    assert.ok(!w.calls.some((c) => c.path === w.b.abs('stranger')), 'an unregistered entry is not even inspected');
  } finally {
    w.done();
  }
});

test('S3-L40 EACCES / EPERM on removal: reported, never retried, permissions and attributes never changed', async () => {
  for (const code of ['EACCES', 'EPERM', 'EBUSY']) {
    const w = await world();
    try {
      populate(w.b);
      const target = w.b.abs('wr/attempts/a.txt');
      const io: RemovePorts = { ...w.io, unlink: (p) => (p === target ? (w.calls.push({ op: 'unlink', path: p }), (() => { throw errno(code); })()) : w.io.unlink(p)) };
      const r = await cleanupBase(w.b, io);
      assert.equal(r.complete, false);
      const l = r.left.find((x) => x.rel === 'wr/attempts/a.txt')!;
      assert.match(l.reason, code === 'EBUSY' ? /removal failed \(EBUSY\)/ : new RegExp(`removal refused \\(${code}\\); permissions and attributes are never changed`));
      assert.equal(w.calls.filter((c) => c.op === 'unlink' && c.path === target).length, 1, 'one attempt, no retry');
      assert.ok(sfs.existsSync(target));
    } finally {
      w.done();
    }
  }
});

test('S3-L40 identity change: an object replaced since creation is left in place, never removed', async () => {
  const w = await world();
  try {
    populate(w.b);
    sfs.unlinkSync(w.b.abs('wr/attempts/a.txt'));
    sfs.writeFileSync(w.b.abs('wr/attempts/a.txt'), 'replacement'); // same name, new object
    const r = await cleanupBase(w.b, w.io);
    assert.match(r.left.find((l) => l.rel === 'wr/attempts/a.txt')!.reason, /identity changed since creation/);
    assert.equal(sfs.readFileSync(w.b.abs('wr/attempts/a.txt'), 'utf8'), 'replacement');
    assert.equal(r.complete, false);
  } finally {
    w.done();
  }
});

test('S3-L40 unexpected reparse points: never followed, entered or removed (either detection suffices)', async (t) => {
  await t.test('a registered folder replaced by a link to a folder with content (lstat detection)', async () => {
    const w = await world();
    try {
      populate(w.b);
      const outside = path.join(w.temp, 'outside');
      sfs.mkdirSync(outside);
      sfs.writeFileSync(path.join(outside, 'canary'), 'c');
      sfs.rmSync(w.b.abs('wr/attempts/a.txt'));
      sfs.rmdirSync(w.b.abs('wr/attempts'));
      sfs.symlinkSync(outside, w.b.abs('wr/attempts'), 'dir');
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      assert.match(r.left.find((l) => l.rel === 'wr/attempts')!.reason, /unexpected link or reparse point; never followed or entered/);
      // A-025-01: nothing registered beneath an unverified parent is inspected (not even lstat through the link).
      assert.match(r.left.find((l) => l.rel === 'wr/attempts/a.txt')!.reason, /not inspected: its parent was not verified/);
      assert.ok(!w.calls.slice(mark).some((c) => c.path === w.b.abs('wr/attempts/a.txt')), 'the registered child is not looked for through the link');
      assert.equal(sfs.readFileSync(path.join(outside, 'canary'), 'utf8'), 'c');
      assert.ok(!w.calls.some((c) => c.path.startsWith(outside)), 'nothing beyond the link is touched');
      sfs.unlinkSync(w.b.abs('wr/attempts'));
      sfs.unlinkSync(path.join(outside, 'canary'));
      sfs.rmdirSync(outside);
    } finally {
      w.done();
    }
  });
  await t.test('the probe alone reports a reparse point on a registered folder', async () => {
    const w = await world();
    try {
      populate(w.b);
      w.f.reparse.add(w.b.abs('wr'));
      const r = await cleanupBase(w.b, w.io);
      assert.match(r.left.find((l) => l.rel === 'wr')!.reason, /unexpected reparse point/);
      assert.ok(sfs.existsSync(w.b.abs('wr')));
    } finally {
      w.done();
    }
  });
  await t.test('a registered junction replaced by a plain folder is left (neither detection reports a reparse point)', async () => {
    const w = await world();
    try {
      populate(w.b);
      sfs.unlinkSync(w.b.abs('j'));
      sfs.mkdirSync(w.b.abs('j'));
      const r = await cleanupBase(w.b, w.io);
      assert.match(r.left.find((l) => l.rel === 'j')!.reason, /a junction must be a link by lstat/);
    } finally {
      w.done();
    }
  });
  await t.test('the second detection missing leaves the object', async () => {
    const w = await world();
    try {
      populate(w.b);
      w.f.noAttributes.add(w.b.abs('sib/keep.txt'));
      const r = await cleanupBase(w.b, w.io);
      assert.match(r.left.find((l) => l.rel === 'sib/keep.txt')!.reason, /second detection missing/);
    } finally {
      w.done();
    }
  });
});

test('S3-L40 an object without a recorded identity is never removed; a vanished object is reported', async () => {
  const w = await world();
  try {
    populate(w.b);
    sfs.mkdirSync(w.b.abs('noid'));
    w.f.lstatError.set(w.b.abs('noid'), 'EACCES');
    w.b.registerHelperResult('noid', 'empty-dacl', null); // cannot be inspected: registered without identity
    w.f.lstatError.clear();
    sfs.unlinkSync(w.b.abs('sib/keep.txt'));
    const r = await cleanupBase(w.b, w.io);
    const noid = r.left.find((l) => l.rel === 'noid')!;
    assert.match(noid.reason, /no identity was recorded/);
    assert.equal(noid.descriptor, 'empty-dacl', 'the leftover names its descriptor for the operator guidance');
    assert.deepEqual(r.vanished, ['sib/keep.txt']);
    assert.equal(r.complete, false);
  } finally {
    w.done();
  }
});

test('S3-L40 runWithBase keeps the test failure and the cleanup failure apart', async (t) => {
  await t.test('body fails, cleanup completes', async () => {
    const w = await world();
    try {
      const r = await runWithBase(w.b, w.io, async (b) => {
        assert.equal(b.mkdir('wr').ok, true);
        throw new Error('case failed');
      });
      assert.equal(r.bodyError, 'case failed');
      assert.equal(r.cleanupError, null);
      assert.equal(r.cleanup?.complete, true);
    } finally {
      w.done();
    }
  });
  await t.test('body fails and cleanup leaves an object: both reported', async () => {
    const w = await world();
    try {
      const r = await runWithBase(w.b, w.io, async (b) => {
        assert.equal(b.mkdir('wr').ok, true);
        sfs.writeFileSync(b.abs('wr/unregistered'), 'x');
        throw new Error('case failed');
      });
      assert.equal(r.bodyError, 'case failed');
      assert.match(r.cleanupError ?? '', /fixture left in place: wr: not empty/);
    } finally {
      w.done();
    }
  });
  await t.test('body passes, cleanup port throws: the pass is kept and the cleanup failure reported', async () => {
    const w = await world();
    try {
      const io: RemovePorts = { ...w.io, attributes: async () => { throw new Error('probe unavailable'); } };
      const r = await runWithBase(w.b, io, async () => 'passed');
      assert.equal(r.value, 'passed');
      assert.equal(r.bodyError, null);
      assert.match(r.cleanupError ?? '', /cleanup could not run: probe unavailable/);
      await cleanupBase(w.b, w.io);
    } finally {
      w.done();
    }
  });
});

test('S3-L40 interrupted run: the next run reports the earlier base from the ledger and removes nothing', async () => {
  const w = await world();
  // The run folders are host evidence read by the runner's own file code: a host scratch tree (A-028-01), not the simulated namespace.
  const ev = OwnedTree.create('br-s3ev-');
  const out = ev.root;
  try {
    ev.mkdir(nodePath.join(out, 'C-1'));
    ev.mkdir(nodePath.join(out, 'C-2'));
    // The ledger files are created exclusively by the test (creation evidence); the ledger only appends to them.
    ev.createFile(nodePath.join(out, 'C-1', 'ledger.jsonl'));
    const l1 = new FileLedger(nodePath.join(out, 'C-1', 'ledger.jsonl'));
    l1.append({ event: 'base-intent', base: w.b.name });
    l1.append({ event: 'base-registered', base: w.b.name, identity: 'x' });
    ev.appendOwned(l1.file, '{"event":"object-int'); // torn last line: the run was killed mid-write
    assert.equal(w.b.mkdir('wr').ok, true);
    ev.createFile(nodePath.join(out, 'C-2', 'ledger.jsonl'));
    const l2 = new FileLedger(nodePath.join(out, 'C-2', 'ledger.jsonl'));
    l2.append({ event: 'base-intent', base: 'br-s3-cleanedupcleanedupclean' });
    l2.append({ event: 'cleanup', base: 'br-s3-cleanedupcleanedupclean', removed: 3, left: 0 });
    l2.append({ event: 'base-intent', base: 'br-s3-leftleftleftleftleftle' });
    l2.append({ event: 'cleanup', base: 'br-s3-leftleftleftleftleftle', removed: 1, left: 2 });
    const before = w.calls.length;
    assert.deepEqual(unfinishedBasesFromLedgers(out, null), [w.b.name, 'br-s3-leftleftleftleftleftle'].sort());
    assert.deepEqual(unfinishedBasesFromLedgers(out, 'C-1'), ['br-s3-leftleftleftleftleftle']);
    assert.equal(w.calls.length, before, 'reporting performs no file-system operation through the ports');
    assert.ok(sfs.existsSync(w.b.abs('wr')), 'an interrupted run\'s objects stay in place for the operator');
    assert.equal((await cleanupBase(w.b, w.io)).complete, true);
  } finally {
    ev.settle();
    w.done();
  }
});

test('S3-L40 source rules: the cleanup and boundary modules hold no recursive, wildcard, listing, permission or attribute operation', () => {
  const dir = nodePath.join(import.meta.dirname, '..', 'native-s3', 'support');
  for (const f of ['cleanup.ts', 'boundary.ts']) {
    // 005B.3F.3G (A-032-03): LF-normalized, so a CRLF checkout is inspected exactly like an LF one.
    const code = readSourceText(nodePath.join(dir, f)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const re of [/recursive/, /\brmSync\b/, /\breaddir/, /\bopendir/, /\bchmod/, /\bchown/, /\butimes/, /\battrib\b/, /\bicacls\b/, /\btakeown\b/, /\bglob\b/, /\*\.\*/, /\bremoveFixtureSafely\b/]) assert.doesNotMatch(code, re, `${f}: ${re}`);
  }
  // The native removal ports: rmdir and unlink only, never with options.
  const env = readSourceText(nodePath.join(dir, 'native-env.ts'));
  const m = /export function windowsRemovePorts[\s\S]*?\n}\n/.exec(env);
  assert.ok(m !== null);
  assert.doesNotMatch(m[0], /recursive|rmSync|readdir|chmod|chown|\battrib\b|force/);
  assert.match(m[0], /fs\.rmdirSync\(p\)/);
  assert.match(m[0], /fs\.unlinkSync\(p\)/);
});

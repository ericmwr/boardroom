/**
 * S3 suite, file 35: Review 028 corrections of the cloud fixture lifecycle
 * (Assignment 005B.3F.3B; Architect findings A-028-06 and A-028-07).
 *
 * A-028-06: cleanup establishes the chain from the file-system root down to
 * every object's parent before it inspects or removes the object; nothing
 * beneath a missing, replaced, unverified or redirected component is
 * touched. A-028-07: only affirmative creation evidence (exclusive creation
 * bound to the created object, or a creator's own descriptor identity)
 * makes an object eligible for automatic removal; writes, appends,
 * non-exclusive opens, names and existence never adopt anything, and a
 * foreign object is refused before it is modified.
 *
 * Every OwnedTree here runs through tracedOps, so the tests prove from the
 * operation trace which file-system calls never happened. Stand-in
 * "foreign" objects are made by this test with the host's fs and removed by
 * name at the end of each test (manual()), one non-recursive call each.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import type { Identity } from '../native-s3/support/boundary.ts';
import { exclusiveWrite } from '../native-s3/support/exclusive-file.ts';
import { fakeTemp, removeTemp } from './support/native-fixture-ports.ts';
import { HOST_OPS, OwnedTree, takeDeferredProblems, type TraceEntry, tracedOps, type TreeOps } from './support/owned-tree.ts';
import { sfs, simCreator, where } from './support/sim-namespace.ts';
import { NODE_JOURNAL_FS } from '../../src/workroot/journal-file.ts';

const C = hostFs.constants;
/** Simulated paths are POSIX paths on every host (A-028-01); host paths use nodePath. */
const path = nodePath.posix;

function traced(wrap?: (o: TreeOps) => TreeOps): { t: OwnedTree; trace: TraceEntry[]; R: string } {
  const trace: TraceEntry[] = [];
  const base = tracedOps(HOST_OPS, trace);
  const t = OwnedTree.create('br-s3t-s35-', { ops: wrap === undefined ? base : wrap(base) });
  return { t, trace, R: t.root };
}

/** Removes the named stand-ins this test made, deepest first, one non-recursive call each (a link as itself). */
function manual(paths: string[]): void {
  for (const p of paths) {
    const st = hostFs.lstatSync(p);
    if (st.isDirectory() && !st.isSymbolicLink()) hostFs.rmdirSync(p);
    else hostFs.unlinkSync(p);
  }
}

const touched = (trace: TraceEntry[], p: string) => trace.filter((e) => e.path === p || e.path.startsWith(`${p}${nodePath.sep}`));
const mutations = (trace: TraceEntry[]) => trace.filter((e) => ['rmdir', 'unlink', 'rename', 'ftruncate', 'write'].includes(e.op));

/** A stats object with selected fields or methods replaced (the original's prototype kept). */
function patched(st: hostFs.BigIntStats, p: Partial<Record<string, unknown>>): hostFs.BigIntStats {
  return Object.assign(Object.create(Object.getPrototypeOf(st)) as hostFs.BigIntStats, st, p);
}

/** Ops whose lstat/fstat results for selected paths are rewritten (fstat by the path a descriptor was opened from). */
function rewriteStats(base: TreeOps, f: (p: string, st: hostFs.BigIntStats) => hostFs.BigIntStats): TreeOps {
  const fdPath = new Map<number, string>();
  return {
    ...base,
    lstat: (p) => f(p, base.lstat(p)),
    open: (p, fl, m) => {
      const fd = base.open(p, fl, m);
      fdPath.set(fd, p);
      return fd;
    },
    fstat: (fd) => f(fdPath.get(fd) ?? '', base.fstat(fd)),
  };
}

// ------------------------------------------------------------------ A-028-06

test('A-028-06 a registered parent replaced before cleanup: nothing beneath it is inspected or removed', () => {
  const { t, trace, R } = traced();
  const a = nodePath.join(R, 'a');
  t.mkdir(a);
  t.createFile(nodePath.join(a, 'f'), 'ours');
  hostFs.renameSync(a, `${a}-old`); // someone moves our folder away ...
  hostFs.mkdirSync(a); // ... and puts a new one with a same-named file in its place
  hostFs.writeFileSync(nodePath.join(a, 'f'), 'foreign');
  trace.length = 0;
  const r = t.dispose();
  assert.deepEqual(touched(trace, nodePath.join(a, 'f')), [], 'the file beneath the replaced parent is never inspected');
  assert.deepEqual(mutations(trace).filter((e) => e.path !== R), [], 'nothing removed but (an attempt at) the root');
  assert.ok(r.left.some((l) => /a\/f: not inspected: its parent is not established \(a folder on the way was replaced/.test(l)), r.left.join('; '));
  assert.ok(r.left.some((l) => /\/a: not removed: the object there is not the one this test created \(identity differs\)/.test(l)), r.left.join('; '));
  assert.equal(hostFs.readFileSync(nodePath.join(a, 'f'), 'utf8'), 'foreign');
  assert.equal(hostFs.readFileSync(nodePath.join(`${a}-old`, 'f'), 'utf8'), 'ours');
  manual([nodePath.join(a, 'f'), a, nodePath.join(`${a}-old`, 'f'), `${a}-old`, R]);
});

test('A-028-06 a registered ancestor replaced by a link: never traversed, never followed, the link is not removed as a folder', () => {
  const { t, trace, R } = traced();
  const a = nodePath.join(R, 'a');
  const b = nodePath.join(a, 'b');
  t.mkdir(a);
  t.mkdir(b);
  t.createFile(nodePath.join(b, 'f'), 'ours');
  hostFs.renameSync(a, `${a}-real`);
  hostFs.symlinkSync(`${a}-real`, a, process.platform === 'win32' ? 'junction' : 'dir'); // the same objects, now reached through a link
  trace.length = 0;
  const r = t.dispose();
  assert.deepEqual(trace.filter((e) => e.path.startsWith(`${a}${nodePath.sep}`)), [], 'nothing beneath the link is inspected (the objects there even carry the recorded identities)');
  assert.deepEqual(mutations(trace).filter((e) => e.path !== R), []);
  assert.ok(r.left.some((l) => /\/a: not removed: the object there is not the one this test created \(a link, registered as a dir\)/.test(l)), r.left.join('; '));
  assert.ok(hostFs.existsSync(nodePath.join(`${a}-real`, 'b', 'f')), 'the target and its content are untouched');
  manual([a, nodePath.join(`${a}-real`, 'b', 'f'), nodePath.join(`${a}-real`, 'b'), `${a}-real`, R]);
});

test('A-028-06 the root replaced before descendant inspection: only the chain down to the root is looked at', () => {
  const { t, trace, R } = traced();
  t.createFile(nodePath.join(R, 'f'), 'ours');
  hostFs.renameSync(R, `${R}-moved`);
  hostFs.mkdirSync(R);
  hostFs.writeFileSync(nodePath.join(R, 'f'), 'foreign');
  trace.length = 0;
  const r = t.dispose();
  assert.deepEqual(touched(trace, nodePath.join(R, 'f')), []);
  assert.deepEqual(mutations(trace), [], 'nothing removed at all');
  assert.equal(r.left.length, 1);
  assert.match(r.left[0]!, /nothing inspected or removed beneath it: the fixture root was replaced \(identity differs\)/);
  assert.ok(trace.every((e) => e.op === 'lstat'), 'only lstat of the chain down to the root');
  manual([nodePath.join(R, 'f'), R, nodePath.join(`${R}-moved`, 'f'), `${R}-moved`]);
});

test('A-028-06 a missing or inaccessible ancestor stops everything beneath it', () => {
  let deny: string | null = null;
  const { t, trace, R } = traced((o) => ({ ...o, lstat: (p) => {
    if (p === deny) throw Object.assign(new Error('EACCES (injected)'), { code: 'EACCES' });
    return o.lstat(p);
  } }));
  const a = nodePath.join(R, 'a');
  t.mkdir(a);
  t.createFile(nodePath.join(a, 'f'), 'ours');
  // 1. an intermediate registered folder cannot be inspected
  deny = a;
  trace.length = 0;
  assert.match(t.establish(a) ?? '', /not established \(EACCES\)/);
  assert.throws(() => t.createFile(nodePath.join(a, 'g')), /the parent is not established/);
  assert.deepEqual(trace.filter((e) => e.op !== 'lstat' && e.op !== 'realpath'), [], 'no open, no mkdir, nothing changed');
  // 2. the temporary folder above the root cannot be inspected
  deny = nodePath.dirname(R);
  trace.length = 0;
  const r = t.dispose();
  assert.match(r.left.join('; '), /nothing inspected or removed beneath it: not established \(EACCES\)/);
  assert.deepEqual(trace.filter((e) => e.path.startsWith(R)), [], 'nothing at or beneath the root inspected');
  deny = null;
  manual([nodePath.join(a, 'f'), a, R]);
});

test('A-028-06 unknown reparse metadata: a folder that resolves elsewhere, or an object of unknown type, is never entered or removed', () => {
  const redirected = new Set<string>();
  const unknown = new Set<string>();
  const { t, trace, R } = traced((o) => ({
    ...o,
    realpath: (p) => (redirected.has(p) ? nodePath.join(nodePath.dirname(R), 'somewhere-else') : o.realpath(p)),
    lstat: (p) => (unknown.has(p) ? patched(o.lstat(p), { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => false }) : o.lstat(p)),
  }));
  const a = nodePath.join(R, 'a');
  const u = nodePath.join(R, 'u');
  t.mkdir(a);
  t.createFile(nodePath.join(a, 'f'));
  t.createFile(u);
  redirected.add(a); // lstat says a plain folder; the second detection (realpath) says it redirects
  unknown.add(u);
  trace.length = 0;
  const r = t.dispose();
  assert.deepEqual(touched(trace, nodePath.join(a, 'f')), [], 'nothing beneath a redirecting folder');
  assert.ok(!mutations(trace).some((e) => e.path === a || e.path === u));
  assert.match(r.left.join('; '), /a\/f: not inspected: its parent is not established \(the folder resolves elsewhere/);
  assert.match(r.left.join('; '), /\/a: not removed: the folder resolves elsewhere/);
  assert.match(r.left.join('; '), /\/u: not removed: unknown object type/);
  manual([nodePath.join(a, 'f'), a, u, R]);
});

// ------------------------------------------------------------------ A-028-07

test('A-028-07 a foreign object at an expected name: exclusive creation fails, nothing is changed or adopted', () => {
  const { t, trace, R } = traced();
  const f = nodePath.join(R, 'x');
  hostFs.writeFileSync(f, 'foreign');
  trace.length = 0;
  assert.throws(() => t.createFile(f, 'mine'), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  assert.deepEqual(mutations(trace), []);
  assert.equal(t.registered(f), false);
  assert.equal(hostFs.readFileSync(f, 'utf8'), 'foreign');
  assert.throws(() => t.mkdir(f), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  assert.throws(() => t.symlink(R, f), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  const r = t.dispose();
  assert.deepEqual(r.removed, []);
  assert.equal(hostFs.readFileSync(f, 'utf8'), 'foreign', 'kept');
  manual([f, R]);
});

test('A-028-07 an unregistered file is never written, appended or opened for writing, and is refused before any change', () => {
  const { t, trace, R } = traced();
  const f = nodePath.join(R, 'x');
  hostFs.writeFileSync(f, 'foreign');
  trace.length = 0;
  assert.throws(() => t.writeOwned(f, 'mine'), /not a file this test created/);
  assert.throws(() => t.appendOwned(f, 'mine'), /not a file this test created/);
  assert.throws(() => t.openOwned(f, 'r+'), /not a file this test created/);
  assert.deepEqual(trace.filter((e) => e.op === 'open' || e.op === 'ftruncate' || e.op === 'write'), [], 'refused before opening');
  // A registered name now holding a different object: the identity is compared on the opened descriptor BEFORE truncation.
  const g = nodePath.join(R, 'g');
  t.createFile(g, 'ours');
  hostFs.unlinkSync(g);
  hostFs.writeFileSync(g, 'replacement');
  trace.length = 0;
  assert.throws(() => t.writeOwned(g, 'mine'), /identity differs\); nothing written/);
  assert.throws(() => t.appendOwned(g, 'mine'), /identity differs\); nothing written/);
  assert.deepEqual(trace.filter((e) => e.op === 'ftruncate' || e.op === 'write'), []);
  assert.equal(hostFs.readFileSync(g, 'utf8'), 'replacement', 'content untouched');
  assert.equal(hostFs.readFileSync(f, 'utf8'), 'foreign', 'content untouched');
  const r = t.dispose();
  assert.ok(!r.removed.some((x) => /\/(x|g)$/.test(x)));
  manual([f, g, R]);
});

test('A-028-07 the simulation facade: write, append and non-exclusive opens never adopt an existing unregistered object', () => {
  const root = fakeTemp();
  const w = where(root);
  assert.equal(w.kind, 'real');
  const backing = (w as { world: { tree: OwnedTree } }).world.tree.root;
  const p = `${root}/foreign.txt`;
  const hp = nodePath.join(backing, 'foreign.txt');
  hostFs.writeFileSync(hp, 'foreign'); // made behind the facade's back: not registered
  try {
    assert.throws(() => sfs.writeFileSync(p, 'x'), (e: NodeJS.ErrnoException) => e.code === 'EEXIST', "'w' never truncates an unregistered file");
    assert.throws(() => sfs.appendFileSync(p, 'x'), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
    assert.throws(() => sfs.openSync(p, 'w'), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
    assert.throws(() => sfs.openSync(p, 'a'), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
    assert.throws(() => sfs.openSync(p, 'r+'), /not a file this test created/);
    assert.throws(() => sfs.unlinkSync(p), (e: NodeJS.ErrnoException) => e.code === 'EPERM', 'never removed by the facade either');
    assert.equal(hostFs.readFileSync(hp, 'utf8'), 'foreign');
    // A registered file written through the facade keeps working (modification of our own object).
    sfs.writeFileSync(`${root}/ours.txt`, 'a');
    sfs.appendFileSync(`${root}/ours.txt`, 'b');
    sfs.writeFileSync(`${root}/ours.txt`, 'c');
    assert.equal(sfs.readFileSync(`${root}/ours.txt`, 'utf8'), 'c');
  } finally {
    const problems = removeTemp(root);
    assert.ok(problems.some((x) => /not removed \((ENOTEMPTY|EEXIST)/.test(x)), problems.join('; '));
    takeDeferredProblems();
    assert.equal(hostFs.readFileSync(hp, 'utf8'), 'foreign', 'the world teardown kept it');
    manual([hp, backing]);
  }
});

test('A-028-07 journal operations: only O_CREAT | O_EXCL is creation evidence; a plain O_CREAT open of an existing file adopts nothing', () => {
  const { t, R } = traced();
  const f = nodePath.join(R, 'existing.jsonl');
  hostFs.writeFileSync(f, 'foreign\n');
  const ops = t.journalOps(NODE_JOURNAL_FS);
  const fd = ops.open(f, C.O_WRONLY | C.O_CREAT | C.O_APPEND, 0o600); // opens the existing file
  ops.close(fd);
  assert.equal(t.registered(f), false, 'not adopted');
  const g = nodePath.join(R, 'new.jsonl');
  const fd2 = ops.open(g, C.O_WRONLY | C.O_CREAT | C.O_EXCL, 0o600);
  ops.close(fd2);
  assert.equal(t.registered(g), true, 'exclusive creation is evidence');
  assert.throws(() => ops.open(g, C.O_WRONLY | C.O_CREAT | C.O_EXCL, 0o600), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  const r = t.dispose();
  assert.ok(r.removed.some((x) => x.endsWith('/new.jsonl')));
  assert.equal(hostFs.readFileSync(f, 'utf8'), 'foreign\n', 'kept');
  manual([f, R]);
});

test('A-028-07 exclusive creation collision: the existing registration and content are unchanged', () => {
  const { t, R } = traced();
  const f = nodePath.join(R, 'f');
  t.createFile(f, 'first');
  assert.throws(() => t.createFile(f, 'second'), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  assert.equal(hostFs.readFileSync(f, 'utf8'), 'first');
  assert.equal(t.registered(f), true);
  assert.deepEqual(t.dispose().left, []);
});

test('A-028-07 a wrapped creator that returns without creating: an existing object is never registered', () => {
  const root = fakeTemp();
  const backing = (where(root) as { world: { tree: OwnedTree } }).world.tree.root;
  const hp = nodePath.join(backing, 'x');
  hostFs.writeFileSync(hp, 'foreign');
  try {
    const seen: Identity[] = [];
    simCreator(() => undefined)(`${root}/x`, (id) => seen.push(id)); // "succeeds" without creating or reporting
    assert.equal(seen.length, 0);
    assert.throws(() => simCreator(exclusiveWrite('mine'))(`${root}/x`, (id) => seen.push(id)), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
    assert.equal(seen.length, 0, 'an exclusive creator reports nothing for an existing name');
    // A creator that reports an identity that is not the object at the name: refused, not registered.
    assert.throws(() => simCreator((_abs, created) => created({ dev: 1n, ino: 2n, birth: null }))(`${root}/x`, () => undefined), /not the one the creator reported/);
    // The genuine exclusive creator: registered from its own descriptor identity.
    simCreator(exclusiveWrite('mine'))(`${root}/y`, (id) => seen.push(id));
    assert.equal(seen.length, 1);
  } finally {
    const problems = removeTemp(root);
    assert.ok(!problems.some((x) => /\/y/.test(x)), 'y (proven) was removed');
    takeDeferredProblems();
    assert.equal(hostFs.readFileSync(hp, 'utf8'), 'foreign', 'x was never registered, so never removed');
    manual([hp, backing]);
  }
});

test('A-028-07 a deliberate rename keeps identity continuity; renaming foreign or replaced objects, or over an unregistered name, is refused', () => {
  const { t, trace, R } = traced();
  const a = nodePath.join(R, 'a');
  t.mkdir(a);
  t.createFile(nodePath.join(a, 'f'), 'ours');
  t.rename(a, nodePath.join(R, 'b'));
  assert.equal(t.registered(nodePath.join(R, 'b', 'f')), true, 'descendants move with their folder');
  assert.equal(t.registered(nodePath.join(a, 'f')), false, 'no stale registration at the old name');
  hostFs.writeFileSync(nodePath.join(R, 'stranger'), 's');
  assert.throws(() => t.rename(nodePath.join(R, 'stranger'), nodePath.join(R, 's2')), /only an object this test created can be renamed/);
  t.createFile(nodePath.join(R, 'c'), 'c');
  assert.throws(() => t.rename(nodePath.join(R, 'c'), nodePath.join(R, 'stranger')), /the new name exists and is not a registered object/);
  hostFs.unlinkSync(nodePath.join(R, 'c'));
  hostFs.writeFileSync(nodePath.join(R, 'c'), 'replacement');
  trace.length = 0;
  assert.throws(() => t.rename(nodePath.join(R, 'c'), nodePath.join(R, 'd')), /not the one this test created/);
  assert.deepEqual(trace.filter((e) => e.op === 'rename'), [], 'refused before renaming');
  const r = t.dispose();
  assert.ok(r.removed.some((x) => x.endsWith('/b/f')) && r.removed.some((x) => x.endsWith('/b')), r.removed.join(', '));
  manual([nodePath.join(R, 'stranger'), nodePath.join(R, 'c'), R]);
});

test('A-028-07 unexpected historical identity reuse: a stale registration never adopts a later object with the same identity', () => {
  let reuse: { from: string; to: string[] } | null = null;
  let original: hostFs.BigIntStats | null = null;
  const { t, trace, R } = traced((o) => rewriteStats(o, (p, st) => (reuse !== null && original !== null && reuse.to.includes(p) ? patched(st, { dev: original.dev, ino: original.ino, birthtimeNs: original.birthtimeNs }) : st)));
  const a = nodePath.join(R, 'a');
  const b = nodePath.join(R, 'b');
  t.createFile(a, 'ours');
  original = hostFs.lstatSync(a, { bigint: true });
  hostFs.unlinkSync(a); // removed behind the tree's back: the registration of a is now stale
  reuse = { from: a, to: [b] }; // the file system hands the same identity to the next new file
  t.createFile(b, 'ours too');
  hostFs.writeFileSync(a, 'foreign'); // a foreign object later appears at the old name ...
  reuse.to.push(a); // ... and reports the very identity a once had
  trace.length = 0;
  const r = t.dispose();
  assert.ok(r.notes.some((n) => /\/a: registration dropped: its identity was created anew/.test(n)), r.notes.join('; '));
  assert.deepEqual(touched(trace, a), [], 'the old name is not even inspected');
  assert.equal(hostFs.readFileSync(a, 'utf8'), 'foreign', 'never adopted, never removed');
  assert.ok(r.removed.some((x) => x.endsWith('/b')));
  manual([a, R]);
});

test('A-028-07 hard links: a second name only for a registered file, by exclusive link; both names removed, the first not dropped', () => {
  const { t, R } = traced();
  const f = nodePath.join(R, 'f');
  const g = nodePath.join(R, 'g');
  t.createFile(f, 'ours');
  t.hardlink(f, g);
  assert.equal(hostFs.lstatSync(f).nlink, 2);
  assert.equal(t.registered(f) && t.registered(g), true, 'a hard link is not identity reuse');
  hostFs.writeFileSync(nodePath.join(R, 'stranger'), 's');
  assert.throws(() => t.hardlink(nodePath.join(R, 'stranger'), nodePath.join(R, 'h')), /a hard link only to a file this test created/);
  assert.throws(() => t.hardlink(f, nodePath.join(R, 'stranger')), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  const r = t.dispose();
  assert.ok(r.removed.some((x) => x.endsWith('/f')) && r.removed.some((x) => x.endsWith('/g')), r.removed.join(', '));
  manual([nodePath.join(R, 'stranger'), R]);
});

test('A-028-07 cross-world link targets: a simulated link may point only inside its own world; nothing is created otherwise', () => {
  const one = fakeTemp();
  const two = fakeTemp();
  try {
    sfs.mkdirSync(path.join(one, 'in'));
    sfs.mkdirSync(`${two}/other`);
    for (const target of [`${two}/other`, '/br-sim', '/', '../..', `../${two.split('/').pop()}/other`, '/etc']) {
      assert.throws(() => sfs.symlinkSync(target, `${one}/j`, 'dir'), (e: NodeJS.ErrnoException) => e.code === 'EXDEV' || e.code === 'ESIMLEAK', target);
      assert.equal(sfs.existsSync(`${one}/j`), false, `${target}: no link created`);
    }
    sfs.symlinkSync(`${one}/in`, `${one}/j`, 'dir'); // inside its own world: allowed (absolute)
    sfs.symlinkSync('in', `${one}/k`, 'dir'); // inside its own world: allowed (relative)
    assert.equal(sfs.readlinkSync(`${one}/j`), `${one}/in`);
  } finally {
    // '/etc' was a namespace leak attempt: refused and reported by every live world; nothing else is left in either.
    for (const p of [removeTemp(two), removeTemp(one)]) assert.deepEqual(p, ['namespace leak: /etc']);
    takeDeferredProblems();
  }
});

test('A-028-06 a cleanup failure never suppresses the original assertion failure (it is reported afterwards)', () => {
  const { t, R } = traced();
  const f = nodePath.join(R, 'f');
  hostFs.writeFileSync(f, 'stranger'); // makes the root impossible to remove
  let thrown: unknown = null;
  try {
    try {
      assert.equal(1, 2, 'the original assertion');
    } finally {
      t.settle(); // never throws
    }
  } catch (e) {
    thrown = e;
  }
  assert.ok(thrown instanceof assert.AssertionError, 'the test still fails with its own assertion');
  assert.match((thrown as Error).message, /the original assertion/);
  const deferred = takeDeferredProblems();
  assert.ok(deferred.some((d) => /not removed \((ENOTEMPTY|EEXIST): contains objects this test did not create\)/.test(d)), deferred.join('; '));
  // The simulated namespace's teardown behaves the same way.
  const root = fakeTemp();
  let leaked: unknown = null;
  try {
    try {
      sfs.lstatSync('relative/leak');
    } finally {
      removeTemp(root); // does not throw: the ESIMLEAK error is what the caller sees
    }
  } catch (e) {
    leaked = e;
  }
  assert.equal((leaked as NodeJS.ErrnoException).code, 'ESIMLEAK');
  assert.ok(takeDeferredProblems().some((d) => /namespace leak/.test(d)));
  manual([f, R]);
});

test('A-028-06/07 source rules: the tree has no listing, recursion, permission or attribute operation, and the tests adopt nothing by name', () => {
  const REPO = nodePath.resolve(import.meta.dirname, '..', '..');
  const tree = hostFs.readFileSync(nodePath.join(REPO, 'test', 's3', 'support', 'owned-tree.ts'), 'utf8');
  const code = tree.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const re of [/readdir/, /opendir/, /recursive/, /\brmSync\b/, /\bchmod/, /\bchown/, /\butimes/, /\bglob\b/]) assert.doesNotMatch(code, re, `owned-tree.ts: ${re}`);
  for (const f of hostFs.readdirSync(nodePath.join(REPO, 'test', 's3')).filter((x) => x.endsWith('.ts'))) {
    const text = hostFs.readFileSync(nodePath.join(REPO, 'test', 's3', f), 'utf8');
    assert.doesNotMatch(text, /\.record\(|\.moved\(|recordAt\(/, `${f}: no registration without creation evidence`);
    assert.doesNotMatch(text, /\bt\.disposeOrThrow\(\);\s*\n\s*\}\s*$/m, `${f}: no throwing teardown in a finally`);
  }
});

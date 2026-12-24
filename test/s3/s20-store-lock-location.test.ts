/**
 * S20: the S3.3 file journal store, the Windows writer lock's platform
 * abstraction and the journal location (Assignment 005B.3D). EC-2 only:
 * the store runs on a disposable fixture folder; the named-pipe lock runs
 * only against an injected NetApi (the cloud has no named pipes); nothing
 * here proves Windows behaviour (S3-W evidence is listed in the
 * implementation record, section 9).
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { FileJournalStore, JournalStoreError, NODE_JOURNAL_FS, type JournalFsOps } from '../../src/workroot/journal-file.ts';
import { journalLocationAt, productionJournalLocation } from '../../src/workroot/journal-location.ts';
import { MAX_RECORD_BYTES } from '../../src/workroot/journal-schema.ts';
import { OwnedTree } from './support/owned-tree.ts';
import { LinuxAbstractSocketLock, NamedPipeWriterLock, productionWriterLock, UnavailableWriterLock, writerLockName, writerPipePath, type NetApi } from '../../src/workroot/writer-lock.ts';

const DIGEST = 'ab'.repeat(32);

/**
 * 005B.3F.3A (A-028-05): each fixture is an OwnedTree (prefix br-s3t-s20-,
 * which can never be mistaken for a native br-s3-* fixture); every folder
 * and file the test or the store creates is recorded at its creation and
 * removed after the file's tests by proven identity only. Before this
 * assignment these fixtures had no teardown at all (5 left per run, on
 * Linux and on Eric's PC alike).
 */
const TREES = new Map<string, OwnedTree>();
const STORES: FileJournalStore[] = [];
after(() => {
  for (const s of STORES) s.close();
  const left: string[] = [];
  for (const t of TREES.values()) left.push(...t.dispose().left);
  TREES.clear();
  if (left.length > 0) throw new Error(`s20 fixture objects left in place:\n  ${left.join('\n  ')}`);
});

function fixture(): { root: string; profile: string; local: string; tree: OwnedTree } {
  const tree = OwnedTree.create('br-s3t-s20-');
  const root = tree.root;
  const profile = path.join(root, 'Users', 'tester');
  const local = path.join(profile, 'AppData', 'Local');
  tree.mkdirChain(local); // one recorded non-recursive mkdir per component
  TREES.set(local, tree);
  return { root, profile, local, tree };
}

function store(local: string, profile: string, o: { mayCreateFolders?: boolean; fsOps?: JournalFsOps } = {}): { s: FileJournalStore; file: string; stateDir: string } {
  const l = journalLocationAt(local, profile, 'win32');
  assert.ok(l.ok);
  const tree = TREES.get(local)!;
  const s = new FileJournalStore({ location: l.location, chainVerdict: async () => ({ status: 'holds' }), ...o, fsOps: tree.journalOps(o.fsOps ?? NODE_JOURNAL_FS) });
  STORES.push(s);
  return { s, file: l.location.file, stateDir: l.location.stateDir };
}

const code = (e: unknown): string => (e as JournalStoreError).code;

test('journal location: derived from the injected anchor only; outside the profile refused; labels carry no path', () => {
  const l = journalLocationAt('/x/Users/u/AppData/Local', '/x/Users/u', 'win32');
  assert.ok(l.ok);
  assert.equal(path.basename(l.location.file), 'work-root.jsonl');
  assert.deepEqual(l.location.folders.map((f) => path.basename(f)), ['Boardroom', 'state']);
  assert.deepEqual(l.location.chain.map((c) => c.role), ['ancestor', 'ancestor', 'ancestor', 'ancestor', 'ancestor', 'anchor', 'private', 'private']);
  for (const c of l.location.chain) assert.doesNotMatch(c.label, /Users|\/x\b/);
  assert.deepEqual(journalLocationAt('/elsewhere/Local', '/x/Users/u', 'win32'), { ok: false, reason: 'outside-profile' });
  assert.deepEqual(journalLocationAt('relative', '/x/Users/u', 'win32'), { ok: false, reason: 'not-absolute' });
  assert.deepEqual(productionJournalLocation('win32', () => undefined, '/h'), { ok: false, reason: 'localappdata-unset' });
  assert.deepEqual(productionJournalLocation('win32', (n) => (n === 'LOCALAPPDATA' ? '/x/Users/u/AppData/Local' : undefined), '/h'), { ok: false, reason: 'userprofile-unset' });
  // Windows comparisons fold case.
  assert.ok(journalLocationAt('/X/USERS/U/AppData/Local', '/x/users/u', 'win32').ok);
  assert.equal(journalLocationAt('/X/USERS/U/AppData/Local', '/x/users/u', 'linux').ok, false);
});

test('file store: no folder is created unless the caller allows it; bootstrap is non-recursive and exclusive', async () => {
  const f = fixture();
  const { s, stateDir, file } = store(f.local, f.profile);
  await assert.rejects(s.ensureFolders(), (e) => code(e) === 'state-folder-absent');
  assert.equal(fs.existsSync(path.dirname(stateDir)), false, 'nothing created');
  const w = store(f.local, f.profile, { mayCreateFolders: true });
  await w.s.ensureFolders();
  assert.ok(fs.statSync(stateDir).isDirectory());
  assert.equal(await w.s.read(), null);
  await w.s.createExclusive();
  await assert.rejects(w.s.createExclusive(), /EEXIST/);
  assert.equal(fs.statSync(file).size, 0);
  // The anchor itself is never created.
  const g = fixture();
  fs.rmdirSync(g.local);
  const n = store(g.local, g.profile, { mayCreateFolders: true });
  await assert.rejects(n.s.ensureFolders(), (e) => code(e) === 'anchor-missing');
  assert.equal(fs.existsSync(g.local), false);
});

test('file store: ordered append and flush, bounded records, identity pinned across reads and appends', async () => {
  const f = fixture();
  const { s, file } = store(f.local, f.profile, { mayCreateFolders: true });
  await s.ensureFolders();
  await s.createExclusive();
  await assert.rejects(s.append(Buffer.from('x\n')), (e) => code(e) === 'journal-not-read', 'append needs a pinned read first');
  assert.equal((await s.read())?.length, 0);
  await s.append(Buffer.from('one\n'));
  await assert.rejects(s.append(Buffer.from('two\n')), (e) => code(e) === 'append-unflushed', 'one record at a time');
  await s.flush();
  await assert.rejects(s.flush(), (e) => code(e) === 'nothing-to-flush');
  await assert.rejects(s.append(Buffer.alloc(MAX_RECORD_BYTES + 2, 0x61)), (e) => code(e) === 'record-over-bound');
  await s.append(Buffer.from('two\n'));
  await s.flush();
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\ntwo\n');
  // Another writer appended behind the store's back: the expected size no longer matches.
  f.tree.appendOwned(file, 'sneaky\n');
  await assert.rejects(s.append(Buffer.from('three\n')), (e) => code(e) === 'journal-changed');
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\ntwo\nsneaky\n', 'nothing written after the change');
  // Replaced file (new identity): refused, never adopted.
  await s.read();
  f.tree.rename(file, path.join(f.root, 'old.jsonl')); // a deliberate rename of a registered file: its identity moves with it
  f.tree.createFile(file, 'one\ntwo\nsneaky\n');
  await assert.rejects(s.append(Buffer.from('three\n')), (e) => code(e) === 'journal-changed');
});

test('file store: links, hard links and non-regular journals are refused before any read; contract J is checked first', async () => {
  const f = fixture();
  const { s, file, stateDir } = store(f.local, f.profile, { mayCreateFolders: true });
  await s.ensureFolders();
  f.tree.createFile(path.join(f.root, 'elsewhere.jsonl'), '');
  f.tree.symlink(path.join(f.root, 'elsewhere.jsonl'), file); // the link object itself is registered, never its target
  assert.equal((await s.contractJ()).status, 'fails');
  await assert.rejects(s.read(), (e) => code(e) === 'journal-not-regular');
  f.tree.remove(file);
  f.tree.createFile(file, '');
  f.tree.hardlink(file, path.join(stateDir, 'second-name'));
  assert.deepEqual(await s.contractJ(), { status: 'fails', reason: 'hard-link' });
  await assert.rejects(s.read(), (e) => code(e) === 'journal-hard-linked');
  const u = store(f.local, f.profile);
  const failing = new FileJournalStore({ location: (journalLocationAt(f.local, f.profile, 'win32') as { ok: true; location: never }).location, chainVerdict: async () => ({ status: 'fails', reason: 'not-private' }) });
  assert.deepEqual(await failing.contractJ(), { status: 'fails', reason: 'not-private' });
  assert.ok(u.s.log.every((l) => !l.startsWith('open')), 'no file opened by a store that was only constructed');
});

test('file store: a short read, a short write and a failed flush are explicit outcomes, never success', async () => {
  const f = fixture();
  // The file ends early (the read returns 0 before the size fstat reported): never a partial journal.
  const shortRead: JournalFsOps = { ...NODE_JOURNAL_FS, read: (fd, buf, off, len, pos) => (pos >= 1 ? 0 : Math.min(1, NODE_JOURNAL_FS.read(fd, buf, off, len, pos))) };
  const a = store(f.local, f.profile, { mayCreateFolders: true, fsOps: shortRead });
  await a.s.ensureFolders();
  await a.s.createExclusive();
  f.tree.writeOwned(a.file, 'abc\n'); // created exclusively by the store (registered from its descriptor)
  await assert.rejects(a.s.read(), (e) => code(e) === 'journal-short-read');
  const shortWrite: JournalFsOps = { ...NODE_JOURNAL_FS, write: () => 0 };
  const b = store(f.local, f.profile, { fsOps: shortWrite });
  await b.s.read();
  await assert.rejects(b.s.append(Buffer.from('x\n')), (e) => code(e) === 'short-write');
  const failFlush: JournalFsOps = { ...NODE_JOURNAL_FS, fsync: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); } };
  const c = store(f.local, f.profile, { fsOps: failFlush });
  await c.s.read();
  await c.s.append(Buffer.from('y\n'));
  await assert.rejects(c.s.flush(), /EIO/);
});

class FakeServer extends EventEmitter {
  maxConnections = 1;
  listening: string | null = null;
  private readonly onListen: (path: string) => NodeJS.ErrnoException | null;
  constructor(onListen: (path: string) => NodeJS.ErrnoException | null) {
    super();
    this.onListen = onListen;
  }
  listen(o: { path: string }, cb: () => void): this {
    const e = this.onListen(o.path);
    if (e === null) {
      this.listening = o.path;
      queueMicrotask(cb);
    } else queueMicrotask(() => this.emit('error', e));
    return this;
  }
  close(cb: () => void): this {
    this.listening = null;
    queueMicrotask(cb);
    return this;
  }
}

function fakeNet(o: { listen?: (p: string) => NodeJS.ErrnoException | null; connect?: (p: string) => 'connect' | string } = {}): NetApi & { listened: string[]; connected: string[] } {
  const listened: string[] = [];
  const connected: string[] = [];
  return {
    listened,
    connected,
    createServer: () => new FakeServer((p) => (listened.push(p), o.listen?.(p) ?? null)) as unknown as net.Server,
    connect: ({ path: p }) => {
      connected.push(p);
      const sock = Object.assign(new EventEmitter(), { destroy: () => undefined });
      const r = o.connect?.(p) ?? 'ENOENT';
      queueMicrotask(() => (r === 'connect' ? sock.emit('connect') : sock.emit('error', Object.assign(new Error(r), { code: r }))));
      return sock as unknown as net.Socket;
    },
  };
}

test('writer lock: the named pipe is derived from the user SID digest; busy, presence and errors map explicitly (injected net only)', async () => {
  assert.equal(writerLockName(DIGEST), `boardroom-workroot-writer-${DIGEST.slice(0, 16)}`);
  assert.equal(writerPipePath(DIGEST), `\\\\.\\pipe\\boardroom-workroot-writer-${DIGEST.slice(0, 16)}`);
  assert.throws(() => writerLockName('S-1-5-21-1'), /64-hex/);
  const n = fakeNet();
  const lock = new NamedPipeWriterLock(DIGEST, n);
  const got = await lock.tryAcquire();
  assert.equal(got.kind, 'acquired');
  assert.deepEqual(n.listened, [writerPipePath(DIGEST)]);
  if (got.kind === 'acquired') await got.release();
  assert.deepEqual(await new NamedPipeWriterLock(DIGEST, fakeNet({ listen: () => Object.assign(new Error('in use'), { code: 'EADDRINUSE' }) })).tryAcquire(), { kind: 'busy' });
  assert.deepEqual(await new NamedPipeWriterLock(DIGEST, fakeNet({ listen: () => Object.assign(new Error('denied'), { code: 'EACCES' }) })).tryAcquire(), { kind: 'error', code: 'EACCES' });
  assert.deepEqual(await new NamedPipeWriterLock(DIGEST, fakeNet()).probe(), { kind: 'none' });
  assert.deepEqual(await new NamedPipeWriterLock(DIGEST, fakeNet({ connect: () => 'connect' })).probe(), { kind: 'active' });
  assert.deepEqual(await new NamedPipeWriterLock(DIGEST, fakeNet({ connect: () => 'EBUSY' })).probe(), { kind: 'busy' });
  assert.deepEqual(await new NamedPipeWriterLock(DIGEST, fakeNet({ connect: () => 'EPERM' })).probe(), { kind: 'error', code: 'EPERM' });
});

test('writer lock: production selection never falls back; unavailable synchronization is an explicit error', async () => {
  assert.ok(productionWriterLock('win32', DIGEST) instanceof NamedPipeWriterLock);
  for (const [platform, digest, c] of [['linux', DIGEST, 'no-production-lock-on-this-platform'], ['win32', null, 'user-unknown'], ['win32', 'xyz', 'user-unknown']] as const) {
    const l = productionWriterLock(platform, digest);
    assert.ok(l instanceof UnavailableWriterLock);
    assert.deepEqual(await l.tryAcquire(), { kind: 'error', code: c });
    assert.deepEqual(await l.probe(), { kind: 'error', code: c });
  }
});

test('writer lock: the Linux abstract-socket lock keeps its 005B.3B behaviour (real sockets, Linux only)', { skip: process.platform === 'linux' ? false : 'Linux test hosts only' }, async () => {
  const name = `br-s20-${process.pid}`;
  const a = new LinuxAbstractSocketLock(name);
  const b = new LinuxAbstractSocketLock(name);
  assert.deepEqual(await b.probe(), { kind: 'none' });
  const got = await a.tryAcquire();
  assert.equal(got.kind, 'acquired');
  assert.deepEqual(await b.tryAcquire(), { kind: 'busy' });
  assert.equal((await b.probe()).kind, 'active');
  if (got.kind === 'acquired') await got.release();
  assert.deepEqual(await b.probe(), { kind: 'none' });
});

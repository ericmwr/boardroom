/**
 * S21: regressions for the Architect's Review 024 findings (Assignment
 * 005B.3D.1). EC-2 only: simulated helper, simulated C:\ inside the
 * fixture, emulated probe; faults are injected through the ports' own
 * file-system, probe and write interfaces, and every post-creation
 * operation is recorded.
 *
 *   A-024-01  post-creation inspection order (C4 verify, attempts\)
 *   A-024-02  marker bytes and identity from the same verified file
 *   A-024-03  opened journal file validation (writer store and readiness)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { FsGuard, NATIVE_OPENED_FILE_OPS, readVerifiedBytes } from '../../src/readiness/fs-guard.ts';
import type { MetadataProbe, SecurityPathResult } from '../../src/readiness/metadata-probe.ts';
import type { WorkRootIo } from '../../src/readiness/work-root.ts';
import { fileIdentityFromStats } from '../../src/workroot/file-identity.ts';
import { FileJournalStore, type JournalFsOps, JournalStoreError, NODE_JOURNAL_FS } from '../../src/workroot/journal-file.ts';
import { journalLocationAt } from '../../src/workroot/journal-location.ts';
import { MAX_JOURNAL_BYTES } from '../../src/workroot/journal-schema.ts';
import { type OpenedFileOps, type OpenedStats, readOpenedFile, recordingOps } from '../../src/workroot/opened-file.ts';
import type { WorkRootWriteIo } from '../../src/workroot/integration.ts';
import { REPARSE, WORK_ROOT } from '../readiness/helpers.ts';
import { readiness, readinessOptions, type World, world, type WorldWrap } from './support/integration-world.ts';
import { OwnedTree } from './support/owned-tree.ts';
import { assessReadiness } from '../../src/readiness/assess.ts';

const W = WORK_ROOT.toLowerCase();
const RP: SecurityPathResult = { attributes: 0x410, sddl: null, error: 'reparse-point', ...REPARSE };
const MARKER = `${WORK_ROOT}\\boardroom-work-root.json`;
const label = (p: string): string => (p.toLowerCase().startsWith(W) ? `<W>${p.slice(WORK_ROOT.length)}` : p);

// ---------------------------------------------------------------- recording and fault wrappers

type Faults = {
  lstat?: (p: string) => fs.Stats | undefined;
  bigStat?: (p: string) => fs.BigIntStats | null | undefined;
  opened?: Partial<OpenedFileOps>;
};

/** Records every read-only file-system call the ports make after the helper started; applies faults then. */
function recordIo(log: string[], faults: Faults = {}): NonNullable<WorldWrap['io']> {
  return (io, after) => {
    const rec = (op: string, p: string): void => {
      if (after()) log.push(`${op} ${label(p)}`);
    };
    const base = io.openedFile!;
    const opened: OpenedFileOps = {
      lstat: (p) => (rec('opened-lstat', p), (after() ? faults.opened?.lstat : undefined) ?? base.lstat)(p),
      openRead: (p) => (rec('opened-open', p), (after() ? faults.opened?.openRead : undefined) ?? base.openRead)(p),
      fstat: (fd) => (after() ? faults.opened?.fstat : undefined)?.(fd) ?? base.fstat(fd),
      read: (fd, b, o, l, pos) => (after() ? faults.opened?.read : undefined)?.(fd, b, o, l, pos) ?? base.read(fd, b, o, l, pos),
      close: (fd) => base.close(fd),
    };
    const wrapped: WorkRootIo = {
      ...io,
      lstat: (p) => {
        rec('lstat', p);
        const f = after() ? faults.lstat?.(p) : undefined;
        return f ?? io.lstat(p);
      },
      identity: (p) => (rec('identity', p), io.identity(p)),
      realpath: (p) => (rec('realpath', p), io.realpath(p)),
      readdir: (p) => (rec('readdir', p), io.readdir(p)),
      leafIdentity: (p) => (rec('leafIdentity', p), io.leafIdentity(p)),
      openRead: (p, m) => (rec('openRead', p), io.openRead(p, m)),
      bigStat: (p) => {
        rec('bigStat', p);
        const f = after() ? faults.bigStat?.(p) : undefined;
        return f !== undefined ? f : io.bigStat!(p);
      },
      openedFile: opened,
    };
    return wrapped;
  };
}

/** Changes the probe's answers after the helper started. */
function probeFault(change: (nodePath: string, res: SecurityPathResult | null) => SecurityPathResult | null | undefined, whole?: 'no-answer'): NonNullable<WorldWrap['probe']> {
  return (probe, after): MetadataProbe => ({
    name: probe.name,
    available: probe.available,
    probe: async (files, req) => {
      const out = await probe.probe(files, req);
      if (!after() || req === undefined || out.security === undefined || out.security === null) return out;
      if (whole === 'no-answer') return { ...out, security: null, error: 'probe failed (injected)' };
      const paths = out.security.paths.map((r, i) => {
        const c = change(req.nodes[i]!.path, r);
        return c === undefined ? r : c;
      });
      return { ...out, security: { ...out.security, paths } };
    },
  });
}

function recordWrite(log: string[]): NonNullable<WorldWrap['write']> {
  return (write, after): WorkRootWriteIo => ({
    mkdirExclusive: (p) => {
      if (after()) log.push(`mkdir ${label(p)}`);
      write.mkdirExclusive(p);
    },
    createExclusiveFile: (p, b) => {
      if (after()) log.push(`create ${label(p)}`);
      return write.createExclusiveFile(p, b);
    },
  });
}

const kinds = (r: { appended: { kind: string }[] }): string[] => r.appended.map((a) => a.kind);
const is = (p: string, q: string): boolean => p.toLowerCase() === q.toLowerCase();
const markerHost = (x: World): string => path.join(x.drive.hostOf(WORK_ROOT), 'boardroom-work-root.json');
const attemptsHost = (x: World): string => path.join(x.drive.hostOf(WORK_ROOT), 'attempts');

/** Operations the ports must never perform after a refused or unverified C4 observation. */
function assertNoProhibited(log: string[], o: { ownLstatAllowed: boolean }): void {
  for (const op of log) {
    assert.doesNotMatch(op, /^(readdir|bigStat|identity|realpath|leafIdentity|openRead|opened-\w+) <W>$/, `prohibited inspection of the work root: ${op}`);
    assert.doesNotMatch(op, /<W>\\/, `prohibited inspection beneath the work root: ${op}`);
    if (!o.ownLstatAllowed) assert.notEqual(op, 'lstat <W>', 'the work root\'s own metadata is taken only after its parent passed');
  }
}

// ---------------------------------------------------------------- A-024-01

test('A-024-01: C4 verification takes every fact from the guarded observation; a failed or incomplete guard stops all descent', async (t) => {
  const cases: { name: string; wrap: (io: string[], wr: string[]) => WorldWrap; expect: 'unverified' | { failed: string }; ownLstatAllowed: boolean }[] = [
    { name: 'ancestor reparse point (probe: ReparsePoint on C:\\)', wrap: (io, wr) => ({ io: recordIo(io), write: recordWrite(wr), probe: probeFault((p) => (is(p, 'C:\\') ? RP : undefined)) }), expect: { failed: 'ancestor-differs' }, ownLstatAllowed: false },
    { name: 'work-root reparse point (probe: ReparsePoint on the work root)', wrap: (io, wr) => ({ io: recordIo(io), write: recordWrite(wr), probe: probeFault((p) => (is(p, WORK_ROOT) ? RP : undefined)) }), expect: { failed: 'identity-differs' }, ownLstatAllowed: true },
    { name: 'missing probe response for the work root', wrap: (io, wr) => ({ io: recordIo(io), write: recordWrite(wr), probe: probeFault((p) => (is(p, WORK_ROOT) ? null : undefined)) }), expect: 'unverified', ownLstatAllowed: false },
    { name: 'unverified parent (the probe could not read C:\\)', wrap: (io, wr) => ({ io: recordIo(io), write: recordWrite(wr), probe: probeFault((p) => (is(p, 'C:\\') ? { attributes: null, sddl: null, error: 'attributes-unavailable' } : undefined)) }), expect: 'unverified', ownLstatAllowed: false },
    {
      name: 'access denied on the work root (lstat EACCES)',
      wrap: (io, wr) => ({ io: recordIo(io, { lstat: (p) => (is(p, WORK_ROOT) ? (() => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); })() : undefined) }), write: recordWrite(wr) }),
      expect: 'unverified',
      ownLstatAllowed: true,
    },
    { name: 'unexpected file type (the probe sees a file where the folder was created)', wrap: (io, wr) => ({ io: recordIo(io), write: recordWrite(wr), probe: probeFault((p) => (is(p, WORK_ROOT) ? { attributes: 0x20, sddl: null, error: null } : undefined)) }), expect: 'unverified', ownLstatAllowed: true },
    { name: 'probe failure after the helper reported success', wrap: (io, wr) => ({ io: recordIo(io), write: recordWrite(wr), probe: probeFault(() => undefined, 'no-answer') }), expect: 'unverified', ownLstatAllowed: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const ioLog: string[] = [];
      const wrLog: string[] = [];
      const x = world(`s21-c4-${cases.indexOf(c)}`, { wrap: c.wrap(ioLog, wrLog) });
      const r = await x.run();
      assert.equal(x.spawned.count, 1, 'the helper ran and created the folder');
      assert.equal(r.outcome, 'stopped', JSON.stringify(r));
      if (c.expect === 'unverified') {
        assert.equal(r.stop?.cause, 'verification-unknown');
        assert.deepEqual(kinds(r), ['workroot-intent', 'workroot-helper', 'workroot-created'], 'the creation evidence stays; nothing is recorded for C4');
      } else {
        assert.equal(r.stop?.cause, 'verification-failed');
        assert.equal(r.stop?.detail, c.expect.failed);
        assert.deepEqual(kinds(r), ['workroot-intent', 'workroot-helper', 'workroot-created', 'workroot-verified']);
      }
      assertNoProhibited(ioLog, { ownLstatAllowed: c.ownLstatAllowed });
      assert.deepEqual(wrLog, [], 'no marker and no attempts\\ after a C4 that did not pass');
      assert.equal(fs.existsSync(markerHost(x)), false);
      assert.equal(fs.existsSync(attemptsHost(x)), false);
    });
  }
  await t.test('identity change after creation: the guarded identity differs from the helper\'s -> verification failed; no marker, no attempts\\', async () => {
    const ioLog: string[] = [];
    const wrLog: string[] = [];
    const x = world('s21-c4-identity', {
      wrap: {
        io: recordIo(ioLog, { bigStat: (p) => (is(p, WORK_ROOT) ? statWith(fs.lstatSync(x.drive.hostOf(WORK_ROOT), { bigint: true }), { ino: 999999999n }) : undefined) }),
        write: recordWrite(wrLog),
      },
    });
    const r = await x.run();
    assert.equal(r.stop?.cause, 'verification-failed');
    assert.equal(r.stop?.detail, 'identity-differs');
    assert.deepEqual(wrLog, []);
    // The identity was taken only after the guard verified the folder: lstat of the work root precedes its bigStat and its listing.
    const lst = ioLog.indexOf('lstat <W>');
    assert.ok(lst >= 0 && lst < ioLog.indexOf('bigStat <W>') && lst < ioLog.indexOf('readdir <W>'), ioLog.join(' | '));
  });
  await t.test('the interrupted creation keeps its evidence: readiness reports R3a INCOMPLETE after an unverified C4', async () => {
    const x = world('s21-c4-r3a', { wrap: { probe: probeFault(() => undefined, 'no-answer') } });
    const r = await x.run();
    assert.equal(r.stop?.cause, 'verification-unknown');
    const a = await readiness(x);
    assert.equal(a.environment.workRoot.status, 'INCOMPLETE');
    assert.deepEqual([a.environment.workRootJournal.recovery?.r, a.environment.workRootJournal.recovery?.finding], ['R3a', 'verification-unknown']);
  });
  await t.test('attempts\\ (C6): identity and contract B come from the guarded observation; a reparse point there is refused without inspecting it', async () => {
    const ioLog: string[] = [];
    const x = world('s21-c6-reparse', { wrap: { io: recordIo(ioLog), probe: probeFault((p) => (is(p, `${WORK_ROOT}\\attempts`) && fs.existsSync(path.join(x.drive.hostOf(WORK_ROOT), 'attempts')) ? RP : undefined)) } });
    const r = await x.run();
    assert.equal(r.outcome, 'stopped', JSON.stringify(r));
    assert.equal(r.stop?.cause, 'contract-b-failed', 'the earlier classification (INVALID) is kept');
    assert.equal(r.reportedStatus, 'INVALID');
    assert.ok(!kinds(r).includes('workroot-ready'));
    for (const op of ioLog) assert.doesNotMatch(op, /^(bigStat|readdir|identity|realpath) <W>\\attempts$/, `attempts\\ inspected after the guard refused it: ${op}`);
  });
});

// ---------------------------------------------------------------- A-024-02

function statWith(st: fs.BigIntStats, patch: Partial<Record<'dev' | 'ino' | 'birthtimeNs' | 'nlink' | 'size' | 'mtimeNs' | 'ctimeNs', bigint>>): fs.BigIntStats {
  return Object.assign(Object.create(Object.getPrototypeOf(st)) as fs.BigIntStats, st, patch);
}

test('A-024-02: the marker\'s bytes and the identity recorded for it are one verified file', async (t) => {
  await t.test('normal creation: the journaled marker identity is the created file\'s own, and read-back took no separate identity lookup', async () => {
    const ioLog: string[] = [];
    const x = world('s21-m-normal', { wrap: { io: recordIo(ioLog) } });
    const r = await x.run();
    assert.equal(r.outcome, 'ready', JSON.stringify(r));
    const rec = r.appended.find((a) => a.kind === 'workroot-marker') as unknown as { record: { markerIdentity: unknown } } | undefined;
    const line = fs.readFileSync(x.loc.file, 'utf8').split('\n').find((l) => l.includes('"workroot-marker"'))!;
    assert.deepEqual(JSON.parse(line).markerIdentity, fileIdentityFromStats(fs.lstatSync(markerHost(x), { bigint: true })));
    void rec;
    assert.ok(!ioLog.includes('bigStat <W>\\boardroom-work-root.json'), 'no path-based identity lookup of the marker');
    assert.ok(ioLog.includes('opened-open <W>\\boardroom-work-root.json'), 'the marker was read through the opened-file validation');
  });
  await t.test('replacement between read-back and identity lookup (a lookup that would name another object) cannot change the recorded identity', async () => {
    const x = world('s21-m-lookup', { wrap: { io: recordIo([], { bigStat: (p) => (is(p, MARKER) ? statWith(fs.lstatSync(markerHost(x), { bigint: true }), { ino: 424242n }) : undefined) }) } });
    const r = await x.run();
    assert.equal(r.outcome, 'ready', JSON.stringify(r));
    const line = fs.readFileSync(x.loc.file, 'utf8').split('\n').find((l) => l.includes('"workroot-marker"'))!;
    assert.deepEqual(JSON.parse(line).markerIdentity, fileIdentityFromStats(fs.lstatSync(markerHost(x), { bigint: true })), 'the recorded identity is the created file\'s, never a later lookup\'s');
    assert.notEqual(JSON.parse(line).markerIdentity.fileId, (424242).toString(16));
  });
  await t.test('replacement with identical marker contents before the read-back: refused, nothing recorded, no attempts\\', async () => {
    const wrLog: string[] = [];
    const x = world('s21-m-replaced', {
      wrap: {
        write: (write, after) => ({
          mkdirExclusive: (p) => {
            if (after()) wrLog.push('mkdir');
            write.mkdirExclusive(p);
          },
          createExclusiveFile: (p, b) => {
            const st = write.createExclusiveFile(p, b);
            // Another object with the same bytes takes the marker's name (rename over it, inside the fixture).
            const host = x.drive.hostOf(p);
            fs.writeFileSync(`${host}.other`, b);
            fs.renameSync(`${host}.other`, host);
            return st;
          },
        }),
      },
    });
    const r = await x.run();
    assert.equal(r.outcome, 'stopped', JSON.stringify(r));
    assert.equal(r.stop?.cause, 'marker-failed');
    assert.equal(r.stop?.detail, 'readback-mismatch');
    assert.ok(!kinds(r).includes('workroot-marker'), 'the replacement\'s identity is never journaled as the marker');
    assert.deepEqual(wrLog, [], 'no attempts\\ created');
  });
  const openedFault = (name: string, fault: Partial<OpenedFileOps>, prefix: string) =>
    t.test(name, async () => {
      const wrLog: string[] = [];
      const markerOnly = (f: Partial<OpenedFileOps>): Partial<OpenedFileOps> => f;
      const x = world(prefix, { wrap: { io: recordIo([], { opened: markerOnly(fault) }), write: recordWrite(wrLog) } });
      const r = await x.run();
      assert.equal(r.outcome, 'stopped', JSON.stringify(r));
      assert.equal(r.stop?.cause, 'marker-failed');
      assert.equal(r.stop?.detail, 'readback-mismatch');
      assert.ok(!kinds(r).includes('workroot-marker'));
      assert.deepEqual(wrLog.filter((l) => l.startsWith('mkdir')), [], 'no attempts\\ created');
    });
  await openedFault('same volume, different file ID on the opened file', { fstat: (fd) => statWith(NATIVE_OPENED_FILE_OPS.fstat(fd) as fs.BigIntStats, { ino: 7n }) }, 's21-m-ino');
  await openedFault('different creation time on the opened file', { fstat: (fd) => { const s = NATIVE_OPENED_FILE_OPS.fstat(fd) as fs.BigIntStats; return statWith(s, { birthtimeNs: s.birthtimeNs + 100n }); } }, 's21-m-birth');
  await openedFault('missing identity evidence (creation time unavailable)', { fstat: (fd) => statWith(NATIVE_OPENED_FILE_OPS.fstat(fd) as fs.BigIntStats, { birthtimeNs: 0n }) }, 's21-m-noid');
  await openedFault('unreadable identity evidence (lstat fails)', { lstat: () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); } }, 's21-m-eacces');
  await t.test('reparse-point replacement of the marker (probe: ReparsePoint on the marker): not read, refused', async () => {
    const ioLog: string[] = [];
    const x = world('s21-m-reparse', { wrap: { io: recordIo(ioLog), probe: probeFault((p) => (is(p, MARKER) && fs.existsSync(markerHost(x)) ? { attributes: 0x420, sddl: null, error: 'reparse-point' } : undefined)) } });
    const r = await x.run();
    assert.equal(r.stop?.cause, 'marker-failed');
    assert.ok(!kinds(r).includes('workroot-marker'));
    assert.ok(!ioLog.some((l) => l.startsWith('opened-open <W>\\boardroom-work-root.json')), 'a reparse point is never opened');
  });
  await t.test('readiness: a legitimate journal-owned marker is recognized from its opened file (R6, OK)', async () => {
    const x = world('s21-m-ready');
    assert.equal((await x.run()).outcome, 'ready');
    const log: string[] = [];
    const io = recordIo(log)(x.drive, () => true);
    const a = await assessReadiness(readinessOptions(x, { workRootIo: io }));
    assert.equal(a.environment.workRoot.status, 'OK', a.environment.workRoot.reason);
    assert.equal(a.environment.workRootJournal.recovery?.r, 'R6');
    assert.ok(log.includes('opened-open <W>\\boardroom-work-root.json'));
    assert.ok(!log.includes('bigStat <W>\\boardroom-work-root.json'), 'no separate identity lookup of the marker');
  });
  await t.test('readiness: bytes from a replacement and a lookup that names the journaled object never give OK', async () => {
    const x = world('s21-m-ready-race');
    assert.equal((await x.run()).outcome, 'ready');
    const journaled = fs.lstatSync(markerHost(x), { bigint: true });
    const bytes = fs.readFileSync(markerHost(x));
    fs.writeFileSync(`${markerHost(x)}.other`, bytes);
    fs.renameSync(`${markerHost(x)}.other`, markerHost(x));
    // A path-based lookup that still answers with the journaled marker's identity (the race the finding names).
    const io = recordIo([], { bigStat: (p) => (is(p, MARKER) ? journaled : undefined) })(x.drive, () => true);
    const a = await assessReadiness(readinessOptions(x, { workRootIo: io }));
    assert.notEqual(a.environment.workRoot.status, 'OK');
    assert.equal(a.environment.workRootJournal.recovery?.r, 'R5');
  });
});

// ---------------------------------------------------------------- A-024-03

/**
 * 005B.3F.3A (A-028-05): each journal fixture is an OwnedTree (prefix
 * br-s3t-s21-, never mistaken for a native br-s3-* fixture); what the test
 * or the store creates is recorded at its creation and removed after the
 * file's tests by proven identity only. Before this assignment these
 * fixtures had no teardown at all (15 left per run).
 */
const TREES: OwnedTree[] = [];
const STORES: FileJournalStore[] = [];
after(() => {
  for (const s of STORES) s.close();
  const left: string[] = [];
  for (const t of TREES) left.push(...t.dispose().left);
  TREES.length = 0;
  if (left.length > 0) throw new Error(`s21 fixture objects left in place:\n  ${left.join('\n  ')}`);
});

function journalFixture(): { file: string; local: string; profile: string; tree: OwnedTree } {
  const tree = OwnedTree.create('br-s3t-s21-');
  TREES.push(tree);
  const root = tree.root;
  const profile = path.join(root, 'Users', 'tester');
  const local = path.join(profile, 'AppData', 'Local');
  tree.mkdirChain(path.join(local, 'Boardroom', 'state'));
  const file = path.join(local, 'Boardroom', 'state', 'work-root.jsonl');
  tree.writeFile(file, '{"a":1}\n', 'wx');
  return { file, local, profile, tree };
}

function writerStore(f: { local: string; profile: string; tree: OwnedTree }, fsOps: JournalFsOps): FileJournalStore {
  const l = journalLocationAt(f.local, f.profile, 'win32');
  assert.ok(l.ok);
  const s = new FileJournalStore({ location: l.location, chainVerdict: async () => ({ status: 'holds' }), fsOps: f.tree.journalOps(fsOps) });
  STORES.push(s);
  return s;
}

const code = (e: unknown): string => (e as JournalStoreError).code;

type Fault = { name: string; journal: Partial<JournalFsOps>; opened: Partial<OpenedFileOps>; store: string; reader: string };

function faults(): Fault[] {
  let fstats = 0;
  const second = <T>(f: (fd: number) => T, g: (s: OpenedStats) => OpenedStats) => (fd: number) => {
    fstats += 1;
    const s = f(fd) as unknown as OpenedStats;
    return (fstats % 2 === 0 ? g(s) : s) as unknown as T;
  };
  const patch = (s: OpenedStats, p: Partial<Record<keyof OpenedStats, unknown>>): OpenedStats => Object.assign(Object.create(Object.getPrototypeOf(s)) as OpenedStats, s, p);
  const fst = (g: (s: OpenedStats) => OpenedStats) => (fd: number) => g(NATIVE_OPENED_FILE_OPS.fstat(fd));
  return [
    { name: 'path reports one link, the opened descriptor reports two', journal: { fstat: (fd) => patch(NODE_JOURNAL_FS.fstat(fd) as unknown as OpenedStats, { nlink: 2n }) as unknown as fs.BigIntStats }, opened: { fstat: fst((s) => patch(s, { nlink: 2n })) }, store: 'journal-hard-linked', reader: 'hard-linked' },
    { name: 'link count unavailable or malformed on the opened descriptor', journal: { fstat: (fd) => patch(NODE_JOURNAL_FS.fstat(fd) as unknown as OpenedStats, { nlink: undefined }) as unknown as fs.BigIntStats }, opened: { fstat: fst((s) => patch(s, { nlink: 0n })) }, store: 'journal-link-count-unavailable', reader: 'link-count-unavailable' },
    { name: 'identity changes before opening', journal: { fstat: (fd) => patch(NODE_JOURNAL_FS.fstat(fd) as unknown as OpenedStats, { ino: 77n }) as unknown as fs.BigIntStats }, opened: { fstat: fst((s) => patch(s, { ino: 77n })) }, store: 'journal-changed', reader: 'changed-before-open' },
    {
      name: 'metadata changes during the read',
      journal: { fstat: second((fd) => NODE_JOURNAL_FS.fstat(fd), (s) => patch(s, { mtimeNs: s.mtimeNs + 1n })) },
      opened: { fstat: second((fd) => NATIVE_OPENED_FILE_OPS.fstat(fd), (s) => patch(s, { mtimeNs: s.mtimeNs + 1n })) },
      store: 'journal-changed',
      reader: 'changed-during-read',
    },
    { name: 'size beyond the permitted bound on the opened descriptor', journal: { fstat: (fd) => patch(NODE_JOURNAL_FS.fstat(fd) as unknown as OpenedStats, { size: BigInt(MAX_JOURNAL_BYTES + 1) }) as unknown as fs.BigIntStats }, opened: { fstat: fst((s) => patch(s, { size: BigInt(MAX_JOURNAL_BYTES + 1) })) }, store: 'journal-over-bound', reader: 'over-bound' },
    { name: 'short or incomplete read', journal: { read: () => 0 }, opened: { read: () => 0 }, store: 'journal-short-read', reader: 'short-read' },
  ];
}

test('A-024-03: the opened journal file itself is validated before any content is read (writer store and read-only readiness)', async (t) => {
  for (const f of faults()) {
    await t.test(`writer store: ${f.name}`, async () => {
      const fx = journalFixture();
      const s = writerStore(fx, { ...NODE_JOURNAL_FS, ...f.journal });
      await assert.rejects(s.read(), (e) => code(e) === f.store, f.store);
      const firstRead = s.log.indexOf('read');
      if (!['short or incomplete read', 'metadata changes during the read'].includes(f.name)) assert.equal(firstRead, -1, `no content read: ${s.log.join(' | ')}`);
      await assert.rejects(s.append(Buffer.from('x\n')), (e) => code(e) === 'journal-not-read', 'nothing pinned after a refused read');
    });
    await t.test(`readiness read: ${f.name}`, () => {
      const fx = journalFixture();
      const log: string[] = [];
      const ops = recordingOps({ ...NATIVE_OPENED_FILE_OPS, ...f.opened }, log);
      const guard = new FsGuard({ api: path.posix, caseInsensitive: false, lstat: (p) => fs.lstatSync(p) });
      const got = readVerifiedBytes(guard, fx.file, MAX_JOURNAL_BYTES, { openedFile: ops }, { singleLink: true });
      assert.equal(got.bytes, null);
      assert.equal(got.reason, f.reader);
      if (!['short or incomplete read', 'metadata changes during the read'].includes(f.name)) assert.ok(!log.includes('read'), `no content read: ${log.join(' | ')}`);
    });
  }
  await t.test('a valid single-link journal: both paths read it, in the recorded order', async () => {
    const fx = journalFixture();
    const s = writerStore(fx, NODE_JOURNAL_FS);
    assert.equal(Buffer.from((await s.read())!).toString(), '{"a":1}\n');
    assert.deepEqual(s.log.map((l) => l.split(' ')[0]), ['lstat', 'open-read', 'fstat', 'read', 'fstat', 'close']);
    const log: string[] = [];
    const guard = new FsGuard({ api: path.posix, caseInsensitive: false, lstat: (p) => fs.lstatSync(p) });
    const got = readVerifiedBytes(guard, fx.file, MAX_JOURNAL_BYTES, { openedFile: recordingOps(NATIVE_OPENED_FILE_OPS, log) }, { singleLink: true });
    assert.equal(got.reason, 'ok');
    assert.deepEqual(log.map((l) => l.split(' ')[0]), ['lstat', 'open', 'fstat', 'read', 'fstat', 'close']);
    assert.deepEqual(fileIdentityFromStats(got.stats!), fileIdentityFromStats(fs.lstatSync(fx.file, { bigint: true })));
  });
  await t.test('a path-level second hard link is refused by both before anything is opened', async () => {
    const fx = journalFixture();
    fs.linkSync(fx.file, `${fx.file}.second`);
    fx.tree.record(`${fx.file}.second`);
    const s = writerStore(fx, NODE_JOURNAL_FS);
    await assert.rejects(s.read(), (e) => code(e) === 'journal-hard-linked');
    assert.ok(!s.log.some((l) => l.startsWith('open')));
    const log: string[] = [];
    const guard = new FsGuard({ api: path.posix, caseInsensitive: false, lstat: (p) => fs.lstatSync(p) });
    assert.equal(readVerifiedBytes(guard, fx.file, MAX_JOURNAL_BYTES, { openedFile: recordingOps(NATIVE_OPENED_FILE_OPS, log) }, { singleLink: true }).reason, 'hard-linked');
    assert.deepEqual(log, []);
  });
  await t.test('readOpenedFile: an over-bound path is refused before opening', () => {
    const fx = journalFixture();
    const log: string[] = [];
    assert.deepEqual(readOpenedFile(recordingOps(NATIVE_OPENED_FILE_OPS, log), fx.file, { max: 3, singleLink: true }), { ok: false, reason: 'over-bound' });
    assert.deepEqual(log.map((l) => l.split(' ')[0]), ['lstat']);
  });
});

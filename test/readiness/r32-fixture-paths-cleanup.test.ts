/**
 * Assignment 005B.2E: corrections after native Windows S2 run 1.
 *
 * 1. Fixture path classification. On native Windows the physical fixture
 *    folders (under %TEMP%) have drive letters, exactly like the simulated
 *    drive's paths. Until 005B.2E the emulated probe decided by the path's
 *    form alone, so on Windows it answered physical home paths from the
 *    simulated drive (not found or unreadable): homes became UNVERIFIED and
 *    53 readiness checks failed. The emulated probe now uses an explicit
 *    registry of physical fixture roots. These tests use Windows-form
 *    physical paths on any host (mapped to a fixture folder), next to
 *    simulated paths, so the cloud run covers what failed on Windows.
 * 2. RW-W29 cleanup. Node's lstat on Windows does not report a junction to
 *    a volume GUID path as a link (libuv only treats \??\X:\ junction
 *    targets as links, then retries the stat following the target). The
 *    old cleanup trusted lstat alone and would otherwise have removed the
 *    tree recursively. The native volume-junction fixture is withdrawn;
 *    the refusal is proven here with simulated lstat behaviour, and fixture
 *    removal never enters a reparse point (removeFixtureSafely).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import type { SecurityProbeRequest } from '../../src/readiness/metadata-probe.ts';
import {
  classifyFixturePath,
  driveOf,
  fakeOpts,
  fakeWindows,
  mockProbe,
  physicalFixtureRoots,
  REPARSE,
  removeFixtureSafely,
  SDDL_A,
  SDDL_DRIVE_ROOT,
  SDDL_HOME,
  securityFixture,
  simulatedDrive,
  tempDir,
  withDisposableFixture,
  writeFile,
  type SafeRemoveIo,
} from './helpers.ts';

/** A physical fixture root as it looks on native Windows (under the user's temporary folder). */
const WIN_PHYSICAL = 'C:\\Users\\tester\\AppData\\Local\\Temp\\br-ready-r32-abc123';
const WIN_HOME = `${WIN_PHYSICAL}\\Users\\tester\\AppData\\Local\\Boardroom\\providers\\claude`;
const SIM_WR = 'C:\\BoardroomRuntime';

/** The rule used up to 5022389: decided by the path's form alone. */
function legacyKind(p: string, driveBound: boolean): 'physical' | 'simulated' | 'unmapped' {
  return /^[A-Za-z]:\\/.test(p) ? (driveBound ? 'simulated' : 'unmapped') : 'physical';
}

test('R32 fixture path classification: physical and simulated paths are told apart by registry, not by form (005B.2E)', async (t) => {
  const roots = [WIN_PHYSICAL, '/tmp/br-ready-r32-posix'];
  const cases: [string, 'physical' | 'simulated' | 'unmapped', boolean][] = [
    // Windows-form physical fixture paths (native Windows).
    [WIN_PHYSICAL, 'physical', false],
    [WIN_HOME, 'physical', false],
    [WIN_HOME.toUpperCase(), 'physical', false],
    ['c:/users/tester/appdata/local/temp/br-ready-r32-abc123/x', 'physical', false],
    // Host folders above a physical root (the real probe reads them too).
    ['C:\\', 'physical', true],
    ['C:\\Users\\tester\\AppData\\Local\\Temp', 'physical', true],
    // Simulated drive paths.
    [SIM_WR, 'simulated', false],
    [`${SIM_WR}\\attempts`, 'simulated', false],
    ['C:\\Users\\tester\\AppData\\Local\\Temp\\br-ready-r32-other', 'simulated', false],
    ['D:\\Parent\\BoardroomRuntime', 'simulated', false],
    // POSIX fixture paths (cloud).
    ['/tmp/br-ready-r32-posix/Users/tester', 'physical', false],
    ['/tmp', 'physical', true],
    ['/elsewhere', 'physical', false],
  ];
  await t.test('table', () => {
    for (const [p, kind, above] of cases) assert.deepEqual(classifyFixturePath(p, roots, true), { kind, aboveFixture: above }, p);
    assert.equal(classifyFixturePath(SIM_WR, roots, false).kind, 'unmapped', 'no simulated drive bound');
    assert.equal(classifyFixturePath(WIN_HOME, [], true).kind, 'simulated', 'an unregistered drive-letter path is never treated as physical');
  });
  await t.test('previous behaviour: Windows-form physical fixture paths were routed to the simulated drive', () => {
    const misrouted = cases.filter(([p, kind]) => kind === 'physical' && legacyKind(p, true) !== 'physical').map(([p]) => p);
    assert.deepEqual(misrouted, [WIN_PHYSICAL, WIN_HOME, WIN_HOME.toUpperCase(), 'C:\\', 'C:\\Users\\tester\\AppData\\Local\\Temp']);
    // POSIX hosts never had the problem: their physical paths have no drive letter.
    assert.ok(cases.filter(([p]) => p.startsWith('/')).every(([p, kind]) => legacyKind(p, true) === kind));
  });
  await t.test('every folder tempDir() creates is registered', () => {
    const d = tempDir('r32-reg');
    assert.ok(physicalFixtureRoots().includes(d));
    assert.equal(classifyFixturePath(path.join(d, 'x'), physicalFixtureRoots(), true).kind, 'physical');
  });
});

/** A tree request mixing a simulated work root and a Windows-form physical home, as on native Windows. */
function mixedRequest(): SecurityProbeRequest {
  const chain = WIN_HOME.split('\\').slice(1);
  const nodes: SecurityProbeRequest['nodes'] = [{ path: 'C:\\', parent: -1, acl: true }, { path: SIM_WR, parent: 0, acl: true }, { path: `${SIM_WR}\\attempts`, parent: 1, acl: true }];
  let parent = 0;
  let acc = 'C:';
  chain.forEach((c, i) => {
    acc = `${acc}\\${c}`;
    nodes.push({ path: acc, parent, acl: i === chain.length - 1 });
    parent = nodes.length - 1;
  });
  return { nodes, volumeRoot: 'C:\\' };
}

test('R32 emulated probe with Windows-form physical fixture paths beside simulated paths (005B.2E)', async (t) => {
  // The "real C:" of an emulated Windows host and the simulated drive are two separate fixture folders.
  const physicalC = tempDir('r32-physical-c');
  const hostOfPhysical = (p: string): string => path.join(physicalC, ...p.slice(3).split('\\').filter((x) => x.length > 0));
  fs.mkdirSync(hostOfPhysical(WIN_HOME), { recursive: true });
  const simRoot = tempDir('r32-sim');
  const drive = simulatedDrive(simRoot);
  fs.mkdirSync(path.join(drive.hostOf(SIM_WR), 'attempts'), { recursive: true });
  const req = mixedRequest();
  const home = req.nodes.findIndex((n) => n.path === WIN_HOME);

  await t.test('corrected: the physical home is answered from the host, the work root from the simulated drive', () => {
    const ans = securityFixture({ physicalRoots: [WIN_PHYSICAL], physicalHostOf: hostOfPhysical })(req, drive.hostOf)!;
    assert.deepEqual(ans.paths[home], { attributes: 0x10, sddl: SDDL_HOME, error: null }, 'contract D role for the home');
    assert.deepEqual(ans.paths[1], { attributes: 0x10, sddl: SDDL_A, error: null }, 'contract A role for the simulated work root');
    assert.equal(ans.paths[2]!.error, null, 'attempts\\ from the simulated drive');
    req.nodes.forEach((n, i) => {
      if (i > 2 && i !== home) assert.deepEqual([n.path, ans.paths[i]!.attributes, ans.paths[i]!.error], [n.path, 0x10, null], 'every physical folder of the chain is a plain folder');
    });
  });

  await t.test('previous behaviour reproduced: without the registry the physical chain is looked up on the simulated drive', () => {
    const ans = securityFixture({ physicalRoots: [], physicalHostOf: hostOfPhysical })(req, drive.hostOf)!;
    const users = req.nodes.findIndex((n) => n.path === 'C:\\Users');
    assert.equal(ans.paths[users]!.error, 'not-found', 'C:\\Users does not exist on the simulated drive');
    assert.equal(ans.paths[home]!.error, 'skipped-unverified-parent', 'the home is never inspected: UNVERIFIED in the assessment');
    assert.equal(ans.paths[home]!.sddl, null);
  });

  await t.test('a folder above the fixture that the simulated drive also holds is refused as ambiguous', () => {
    fs.mkdirSync(drive.hostOf('C:\\Users\\tester'), { recursive: true });
    try {
      assert.throws(() => securityFixture({ physicalRoots: [WIN_PHYSICAL], physicalHostOf: hostOfPhysical })(req, drive.hostOf), /ambiguous fixture path C:\\Users/);
    } finally {
      fs.rmdirSync(drive.hostOf('C:\\Users\\tester'));
      fs.rmdirSync(drive.hostOf('C:\\Users'));
    }
  });

  await t.test('the drive root itself is shared by both trees and is not ambiguous', () => {
    const ans = securityFixture({ physicalRoots: [WIN_PHYSICAL], physicalHostOf: hostOfPhysical })(req, drive.hostOf)!;
    assert.deepEqual(ans.paths[0], { attributes: 0x10, sddl: SDDL_DRIVE_ROOT, error: null });
  });
});

/** Recording remove io over the real file system, with injected per-path behaviour. */
function recordingIo(over: { listingLink?: Set<string>; lstat?: (p: string) => fs.Stats | null } = {}): SafeRemoveIo & { listed: string[] } {
  const listed: string[] = [];
  return {
    listed,
    readdir: (p) => {
      listed.push(p);
      return fs.readdirSync(p, { withFileTypes: true }).map((d) => {
        if (over.listingLink?.has(path.join(p, d.name))) return Object.assign(Object.create(Object.getPrototypeOf(d) as object) as fs.Dirent, d, { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false });
        return d;
      });
    },
    lstat: (p) => over.lstat?.(p) ?? fs.lstatSync(p),
    rmdir: (p) => fs.rmdirSync(p),
    unlink: (p) => fs.unlinkSync(p),
  };
}

const eisdir = (): never => {
  throw Object.assign(new Error('EISDIR: illegal operation on a directory, lstat'), { code: 'EISDIR' });
};

test('R32 fixture removal never enters a link or reparse point (RW-W29 cleanup, 005B.2E)', async (t) => {
  /** A fixture with an entry standing in for a junction to a volume: a folder whose content must survive. */
  function volumeLike(prefix: string): { root: string; entry: string; precious: string } {
    const root = tempDir(prefix);
    const entry = path.join(root, 'volume-junction');
    fs.mkdirSync(entry);
    const precious = writeFile(path.join(entry, 'system-file.txt'), 'must never be removed\n');
    writeFile(path.join(root, 'plain', 'a.txt'), 'x');
    return { root, entry, precious };
  }

  await t.test('lstat fails with EISDIR (as observed on Windows) while the listing reports a reparse point: the entry itself is removed, never entered', () => {
    const { root, entry } = volumeLike('r32-eisdir');
    // Stand-in for RemoveDirectory on the reparse point: the entry goes, its "target" content is never touched.
    const io = recordingIo({ listingLink: new Set([entry]), lstat: (p) => (p === entry ? eisdir() : null) });
    const removedLinks: string[] = [];
    const r = removeFixtureSafely(root, { io: { ...io, rmdir: (p) => (p === entry ? (removedLinks.push(p), fs.renameSync(entry, `${root}-kept-target`)) : fs.rmdirSync(p)) } });
    assert.equal(r.removed, true, JSON.stringify(r.left));
    assert.deepEqual(removedLinks, [entry]);
    assert.ok(!io.listed.includes(entry), 'the reparse point was never listed');
    assert.ok(fs.existsSync(path.join(`${root}-kept-target`, 'system-file.txt')), 'its target content is untouched');
    assert.ok(r.ops.some((o) => o.path === entry && o.link));
  });

  await t.test('lstat follows the junction and reports a plain directory, the listing still reports the reparse point: not entered', () => {
    const { root, entry } = volumeLike('r32-follow');
    const io = recordingIo({ listingLink: new Set([entry]) });
    let entered = false;
    const r = removeFixtureSafely(root, { io: { ...io, readdir: (p) => { if (p === entry) entered = true; return io.readdir(p); }, rmdir: (p) => (p === entry ? fs.renameSync(entry, `${root}-kept-target`) : fs.rmdirSync(p)) } });
    assert.equal(entered, false);
    assert.equal(r.removed, true);
    assert.ok(fs.existsSync(path.join(`${root}-kept-target`, 'system-file.txt')));
  });

  await t.test('an entry neither detection can classify is left in place; nothing beneath or above it is forced', () => {
    const { root, entry, precious } = volumeLike('r32-left');
    const io = recordingIo({ lstat: (p) => (p === entry ? eisdir() : null) });
    const r = removeFixtureSafely(root, { io });
    assert.equal(r.removed, false);
    assert.deepEqual(r.left.map((l) => l.path), [entry]);
    assert.match(r.left[0]!.reason, /lstat failed \(EISDIR\); not entered/);
    assert.ok(fs.existsSync(precious), 'nothing beneath the unclassified entry was removed');
    assert.ok(fs.existsSync(root), 'the fixture root is kept because it is not empty');
    assert.ok(!fs.existsSync(path.join(root, 'plain')), 'other plain content is removed');
    assert.ok(!io.listed.includes(entry));
  });

  await t.test('previous cleanup: lstat alone decided; it threw EISDIR (as on Windows) or, had lstat followed the junction, removed recursively through it', () => {
    const legacy = (root: string, io: SafeRemoveIo, rmRecursive: (p: string) => void): void => {
      for (const d of io.readdir(root)) {
        const p = path.join(root, d.name);
        if (io.lstat(p).isSymbolicLink()) io.rmdir(p);
      }
      rmRecursive(root);
    };
    const a = volumeLike('r32-legacy-a');
    assert.throws(() => legacy(a.root, recordingIo({ listingLink: new Set([a.entry]), lstat: (p) => (p === a.entry ? eisdir() : null) }), () => assert.fail('not reached')), /EISDIR/);
    const b = volumeLike('r32-legacy-b');
    const recursive: string[] = [];
    legacy(b.root, recordingIo({ listingLink: new Set([b.entry]) }), (p) => recursive.push(p));
    assert.deepEqual(recursive, [b.root], 'the old cleanup would remove a tree still holding the unresolved reparse point recursively');
    assert.ok(fs.existsSync(b.precious));
  });

  await t.test('real symbolic links (POSIX hosts) and junctions to fixture folders: the link goes, its target stays', { skip: process.platform === 'win32' ? 'covered natively by R30 W08/W10 cleanup' : false }, () => {
    const outside = tempDir('r32-outside');
    const kept = writeFile(path.join(outside, 'kept.txt'), 'kept\n');
    const root = tempDir('r32-link');
    fs.symlinkSync(outside, path.join(root, 'dir-link'), 'dir');
    fs.symlinkSync(kept, path.join(root, 'file-link'));
    writeFile(path.join(root, 'sub', 'f.txt'), 'x');
    const r = removeFixtureSafely(root);
    assert.equal(r.removed, true, JSON.stringify(r.left));
    assert.ok(!fs.existsSync(root));
    assert.ok(fs.existsSync(kept), 'the link target is untouched');
  });

  await t.test('only a disposable br- folder directly in the temporary folder is ever removed', () => {
    assert.equal(removeFixtureSafely(os.tmpdir()).removed, false);
    assert.equal(removeFixtureSafely(path.join(os.tmpdir(), 'not-a-fixture')).left[0]!.reason, 'not a disposable fixture folder (refused)');
    const inner = path.join(tempDir('r32-nested'), 'br-inner');
    assert.equal(removeFixtureSafely(inner).removed, false);
  });

  await t.test('a failing test body is reported first and is never hidden by the cleanup', async () => {
    const root = tempDir('r32-body');
    await assert.rejects(withDisposableFixture(root, () => assert.fail('the original assertion')), /the original assertion/);
    assert.ok(!fs.existsSync(root));
    const stuck = volumeLike('r32-stuck');
    const io = recordingIo({ lstat: (p) => (p === stuck.entry ? eisdir() : null) });
    await assert.rejects(withDisposableFixture(stuck.root, () => undefined, io), /fixture left in place .*volume-junction: lstat failed \(EISDIR\)/);
    const both = volumeLike('r32-both');
    const io2 = recordingIo({ lstat: (p) => (p === both.entry ? eisdir() : null) });
    await assert.rejects(withDisposableFixture(both.root, () => assert.fail('the original assertion'), io2), (e: Error) => /^the original assertion/.test(e.message) && /cleanup also reported: fixture left in place/.test(e.message));
    assert.ok(fs.existsSync(stuck.precious) && fs.existsSync(both.precious));
  });
});

test('R32 production refusal of a volume-GUID-style junction ancestor without any real volume (RW-W29 equivalent, EC-2)', async (t) => {
  const MOUNT = 'C:\\Mount';
  const WR = `${MOUNT}\\BoardroomRuntime`;
  for (const behaviour of ['lstat fails with EISDIR', 'lstat follows and reports a plain directory'] as const) {
    await t.test(behaviour, async () => {
      const w = fakeWindows('r32-w29');
      const drive = driveOf(w);
      writeFile(path.join(drive.hostOf(WR), 'unrelated.txt'), 'x');
      const touched: string[] = [];
      const io = {
        ...drive,
        lstat: (p: string) => {
          touched.push(`lstat ${p}`);
          if (p.toLowerCase() === MOUNT.toLowerCase() && behaviour === 'lstat fails with EISDIR') return eisdir();
          return drive.lstat(p);
        },
        readdir: (p: string) => {
          touched.push(`readdir ${p}`);
          return drive.readdir(p);
        },
      };
      const probe = mockProbe(() => null, null, securityFixture({ workRootPath: WR, paths: { [MOUNT]: REPARSE } }));
      const a = await assessReadiness(fakeOpts(w, { probe, workRootIo: io, workRootOverride: WR }));
      const r = a.environment.workRoot;
      assert.equal(r.status, 'INVALID');
      assert.match(r.reason, /^V7: /);
      assert.equal(r.exists, null);
      assert.deepEqual(touched.filter((x) => x.toLowerCase().includes(`${MOUNT.toLowerCase()}\\`)), [], 'nothing beneath the reparse point is touched');
      assert.ok(!touched.some((x) => x.startsWith(`readdir ${MOUNT}`)));
    });
  }
  await t.test('no probe answer: never OK (UNCERTAIN)', async () => {
    const w = fakeWindows('r32-w29-noprobe');
    const drive = driveOf(w);
    writeFile(path.join(drive.hostOf(WR), 'unrelated.txt'), 'x');
    const io = { ...drive, lstat: (p: string) => (p.toLowerCase() === MOUNT.toLowerCase() ? eisdir() : drive.lstat(p)) };
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe(() => null, null, null), workRootIo: io, workRootOverride: WR }));
    assert.notEqual(a.environment.workRoot.status, 'OK');
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
  });
});

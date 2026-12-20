/**
 * The S3.3 integration world (Assignment 005B.3D, EC-2 only): one
 * disposable fixture holding a fake Windows profile and %LOCALAPPDATA%, a
 * simulated C:\ drive, the emulated probe, the real file journal store,
 * and the S3.2 production wrapper whose process start runs the simulated
 * mkdir helper (the committed production binary is only hashed). Used by
 * s18 to s20 and r33. Nothing here proves anything about Windows or NTFS.
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { after } from 'node:test';
import { assessReadiness } from '../../../src/readiness/assess.ts';
import { createEnvView } from '../../../src/readiness/env-access.ts';
import { probeContractJ } from '../../../src/readiness/journal-evidence.ts';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import { type WorkRootIo, workRootPathDigest } from '../../../src/readiness/work-root.ts';
import { runWorkRootTransaction, type TransactionResult, type WorkRootPorts } from '../../../src/workroot/creation.ts';
import { createProductionHelperLauncher, type SpawnFunction } from '../../../src/workroot/helper-native.ts';
import { buildWorkRootPorts, NODE_WORK_ROOT_WRITE_IO, type WorkRootWriteIo } from '../../../src/workroot/integration.ts';
import { FileJournalStore } from '../../../src/workroot/journal-file.ts';
import { journalLocationAt, type JournalLocation } from '../../../src/workroot/journal-location.ts';
import { sha256Hex } from '../../../src/workroot/journal-schema.ts';
import { FakeLockRegistry } from '../../../src/workroot/writer-lock.ts';
import { bindDrive, driveOf, emulatedProbe, fakeOpts, fakeWindows, type FakeWindows, removeFixtureSafely, REPO_ROOT, SDDL_A, SID, type SecurityFixtureOptions, WORK_ROOT } from '../../readiness/helpers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FAKE_MKDIR_HELPER = path.join(HERE, 'fake-mkdir-helper.ts');
export const USER_DIGEST = sha256Hex(SID.user);
export const ROOT_ID = '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e';

export interface World {
  w: FakeWindows;
  drive: ReturnType<typeof driveOf>;
  loc: JournalLocation;
  store: FileJournalStore;
  ports: WorkRootPorts;
  /** Runs one writer transaction with these ports (a checkpoint may be set on ports). */
  run: () => Promise<TransactionResult>;
  locks: FakeLockRegistry;
  spawned: { count: number };
}

/** A complete integration world inside one disposable fixture. */
/**
 * 005B.3D.1: hooks that wrap the ports' read-only file-system access, probe
 * and writes (operation recording and fault injection). `after()` is true
 * once the helper process has been started (post-creation observations).
 * The journal store keeps the unwrapped probe.
 */
export interface WorldWrap {
  io?: (io: WorkRootIo, after: () => boolean) => WorkRootIo;
  probe?: (probe: MetadataProbe, after: () => boolean) => MetadataProbe;
  write?: (write: WorkRootWriteIo, after: () => boolean) => WorkRootWriteIo;
}

/**
 * 005B.3F.3A (A-028-05): the integration worlds of s18, s19 and s21 had no
 * teardown (on Linux every run left about 60 br-ready-s18/s19/s21-* folders
 * in the temporary folder; on Eric's PC the same is inferred, not
 * observed). Each world root this process created (mkdtemp, registered by
 * tempDir) is recorded with its identity at creation; after the file's
 * tests the journal stores are closed and each root whose identity is
 * unchanged is removed with the readiness suite's existing safe remover
 * (removeFixtureSafely: non-recursive removals, never through a link or
 * junction, a link removed as itself, nothing outside the root, anything
 * it cannot remove left and reported). A failure to remove fails the file.
 */
const WORLD_ROOTS = new Map<string, string>();
const WORLD_STORES: FileJournalStore[] = [];
const rootIdentity = (p: string): string => {
  const s = fs.lstatSync(p, { bigint: true });
  return `${s.dev}:${s.ino}:${s.birthtimeNs}`;
};
after(() => {
  for (const s of WORLD_STORES) s.close();
  const left: string[] = [];
  for (const [root, id] of WORLD_ROOTS) {
    let now: string;
    try {
      now = rootIdentity(root);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
      left.push(`${path.basename(root)}: not inspected`);
      continue;
    }
    if (now !== id) {
      left.push(`${path.basename(root)}: not removed: not the folder this test created (identity differs)`);
      continue;
    }
    const r = removeFixtureSafely(root);
    if (!r.removed) left.push(...r.left.map((l) => `${path.basename(root)}: ${l.reason}`));
  }
  WORLD_ROOTS.clear();
  if (left.length > 0) throw new Error(`integration world fixtures left in place:\n  ${left.join('\n  ')}`);
});

export function world(prefix: string, o: { security?: SecurityFixtureOptions; helperSddl?: string; workRoot?: string; helperChain?: (w: FakeWindows) => string[]; shareWith?: World; rootId?: string; wrap?: WorldWrap } = {}): World {
  const w = o.shareWith?.w ?? fakeWindows(prefix);
  if (o.shareWith === undefined) WORLD_ROOTS.set(w.root, rootIdentity(w.root));
  const drive = driveOf(w);
  const workRoot = o.workRoot ?? WORK_ROOT;
  const probe = bindDrive(emulatedProbe({ ...(o.security ?? {}), workRootPath: workRoot }), drive);
  const l = journalLocationAt(w.localAppData, w.profile, 'win32');
  assert.ok(l.ok);
  const loc = l.location;
  const store = new FileJournalStore({ location: loc, chainVerdict: () => probeContractJ(probe, loc), mayCreateFolders: true });
  WORLD_STORES.push(store);
  const spawned = { count: 0 };
  const locks = o.shareWith?.locks ?? new FakeLockRegistry();
  const hostChain = o.helperChain?.(w) ?? [drive.hostOf('C:\\')];
  const fakeSpawn: SpawnFunction = () => {
    spawned.count++;
    return spawn(process.execPath, [FAKE_MKDIR_HELPER, JSON.stringify({ hostTarget: drive.hostOf(workRoot), hostChain, sddl: o.helperSddl ?? SDDL_A })], { stdio: ['pipe', 'pipe', 'pipe'] }) as ChildProcess;
  };
  const launcher = createProductionHelperLauncher(workRoot, { SystemRoot: 'C:\\Windows' }, { spawn: fakeSpawn });
  assert.ok(launcher.ok, 'the committed production binary verifies (hashed only)');
  const write: WorkRootWriteIo = {
    mkdirExclusive: (p) => NODE_WORK_ROOT_WRITE_IO.mkdirExclusive(drive.hostOf(p)),
    createExclusiveFile: (p, b) => NODE_WORK_ROOT_WRITE_IO.createExclusiveFile(drive.hostOf(p), b),
  };
  const after = () => spawned.count > 0;
  const ports = buildWorkRootPorts({
    workRoot,
    env: createEnvView(w.env, 'win32'),
    profileDir: w.profile,
    repoRoot: REPO_ROOT,
    providersRoot: null,
    homePaths: [],
    probe: o.wrap?.probe?.(probe, after) ?? probe,
    io: o.wrap?.io?.(drive, after) ?? drive,
    write: o.wrap?.write?.(write, after) ?? write,
    store,
    lock: locks.provider('writer'),
    helper: launcher.launcher,
    helperC0: launcher.c0,
    currentUserSidDigest: USER_DIGEST,
    newRootId: () => o.rootId ?? ROOT_ID,
    sleep: async () => undefined,
  });
  return { w, drive, loc, store, spawned, ports, locks, run: () => runWorkRootTransaction(ports, { pathDigest: workRootPathDigest(workRoot, 'win32')! }) };
}

/** Production readiness options for the world (fixture hooks only: simulated drive, emulated probe, no writer). */
export function readinessOptions(x: World, extra: Parameters<typeof fakeOpts>[1] = {}, security: SecurityFixtureOptions = {}) {
  return fakeOpts(x.w, { probe: emulatedProbe(security), workRootIo: x.drive, workRootOverride: WORK_ROOT, ...extra });
}

export async function readiness(x: World, extra: Parameters<typeof fakeOpts>[1] = {}, security: SecurityFixtureOptions = {}) {
  return assessReadiness(readinessOptions(x, extra, security));
}


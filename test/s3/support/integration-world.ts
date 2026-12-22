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
import { after } from 'node:test';
import { assessReadiness } from '../../../src/readiness/assess.ts';
import { createEnvView } from '../../../src/readiness/env-access.ts';
import { probeContractJ } from '../../../src/readiness/journal-evidence.ts';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import { type WorkRootIo, workRootPathDigest } from '../../../src/readiness/work-root.ts';
import { runWorkRootTransaction, type TransactionResult, type WorkRootPorts } from '../../../src/workroot/creation.ts';
import type { HelperFault } from './fake-mkdir-helper.ts';
import { createProductionHelperLauncher, type SpawnFunction } from '../../../src/workroot/helper-native.ts';
import { buildWorkRootPorts, NODE_WORK_ROOT_WRITE_IO, type WorkRootWriteIo } from '../../../src/workroot/integration.ts';
import { FileJournalStore } from '../../../src/workroot/journal-file.ts';
import { journalLocationAt, type JournalLocation } from '../../../src/workroot/journal-location.ts';
import { sha256Hex } from '../../../src/workroot/journal-schema.ts';
import { FakeLockRegistry } from '../../../src/workroot/writer-lock.ts';
import { bindDrive, driveOf, emulatedProbe, fakeOpts, fakeWindows, type FakeWindows, REPO_ROOT, SDDL_A, SID, type SecurityFixtureOptions, WORK_ROOT } from '../../readiness/helpers.ts';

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
 * Integration worlds (s18, s19, s21) are readiness fixtures: `fakeWindows`
 * (test/readiness/helpers.ts) makes each world under a `br-ready-<prefix>-`
 * root and fills it, and the production code under test creates objects
 * inside it through its own ports. 005B.3F.3A removed them afterwards with
 * the readiness suite's listing-based remover; 005B.3F.3B (A-028-06,
 * A-028-07) WITHDRAWS that removal: it deleted every object it listed
 * beneath the root, including objects this test never proved it created
 * (on Windows the root inherits %TEMP%'s access list, which lets foreign
 * principals add entries), and it did not establish the temporary folder's
 * chain first. Recording creation evidence for everything `fakeWindows`
 * and the production ports make would mean changing the shared readiness
 * helpers, which this assignment keeps out of scope. These roots therefore
 * stay in place after the run, like the readiness suite's own br-ready-*
 * fixtures: the separate maintenance issue F-3F3A-3. They never use the
 * native suite's br-s3- namespace. The journal stores are still closed
 * after the file's tests.
 */
const WORLD_STORES: FileJournalStore[] = [];
after(() => {
  for (const s of WORLD_STORES) s.close();
});

export function world(prefix: string, o: { security?: SecurityFixtureOptions; helperSddl?: string; workRoot?: string; helperChain?: (w: FakeWindows) => string[]; shareWith?: World; rootId?: string; wrap?: WorldWrap; helperFault?: HelperFault } = {}): World {
  const w = o.shareWith?.w ?? fakeWindows(prefix);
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
    return spawn(process.execPath, [FAKE_MKDIR_HELPER, JSON.stringify({ hostTarget: drive.hostOf(workRoot), hostChain, sddl: o.helperSddl ?? SDDL_A, scenario: o.helperFault ?? 'none' })], { stdio: ['pipe', 'pipe', 'pipe'] }) as ChildProcess;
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


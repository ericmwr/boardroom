/**
 * The production-command world (Assignment 009B, EC-2 only): a disposable
 * fake Windows profile and simulated C:\ drive (integration-world.ts
 * describes both), with every operating-system part of
 * src/workroot/production.ts replaced through its test-only hooks. The
 * access lists follow the shape observed on Windows (005B.3F): others may
 * read the profile chain, an ordinary folder in Local would inherit that,
 * and only a folder made by the helper is private. Both helper runs go
 * through the real wrapper with the simulated helper process; the committed
 * binary is hashed, never run.
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProductionHelperLauncher, type SpawnFunction } from '../../../src/workroot/helper-native.ts';
import { NODE_WORK_ROOT_WRITE_IO } from '../../../src/workroot/integration.ts';
import { journalLocationAt, type JournalLocation } from '../../../src/workroot/journal-location.ts';
import type { ProductionHooks, WorkRootInputs } from '../../../src/workroot/production.ts';
import { FakeLockRegistry } from '../../../src/workroot/writer-lock.ts';
import { bindDrive, driveOf, emulatedProbe, type FakeWindows, fakeWindows, REPO_ROOT, SDDL_A, SDDL_B, SID, type SecurityFixtureOptions, WORK_ROOT } from '../../readiness/helpers.ts';
import { ROOT_ID } from './integration-world.ts';

const HELPER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-mkdir-helper.ts');

/** Another local group (stands in for a sandbox group): just another principal. */
export const GROUP = 'S-1-5-21-4444444444-5555555555-6666666666-1010';
const OWN = `(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;${SID.user})`;
export const PROFILE_SDDL = `O:SYG:SYD:P${OWN}(A;OICI;0x1200a9;;;${GROUP})`;
/** Also what an ordinary folder created in Local inherits. */
export const LOCAL_SDDL = `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${SID.user})(A;OICIID;0x1200a9;;;${GROUP})`;

export interface ProductionWorld {
  w: FakeWindows;
  drive: ReturnType<typeof driveOf>;
  loc: JournalLocation;
  input: WorkRootInputs;
  hooks: ProductionHooks;
  security: SecurityFixtureOptions & { paths: NonNullable<SecurityFixtureOptions['paths']> };
  locks: FakeLockRegistry;
  /** Every helper process started: 'app' (Boardroom folder) or 'root' (work root). */
  started: ('app' | 'root')[];
  /** Ends helper processes a simulated crash left waiting (this world's own children only). */
  settle: () => Promise<void>;
}

export interface ProductionWorldOptions {
  workRoot?: string;
  /** Descriptor each simulated helper reports. */
  appSddl?: string;
  rootSddl?: string;
  /** Replaces the simulated helper's start for one target. */
  spawn?: (which: 'app' | 'root', normal: () => ChildProcess) => ChildProcess;
}

export function productionWorld(prefix: string, o: ProductionWorldOptions = {}): ProductionWorld {
  const w = fakeWindows(prefix);
  const drive = driveOf(w);
  const workRoot = o.workRoot ?? WORK_ROOT;
  const l = journalLocationAt(w.localAppData, w.profile, 'win32');
  assert.ok(l.ok);
  const loc = l.location;
  const security: ProductionWorld['security'] = {
    paths: {
      [w.profile]: { sddl: PROFILE_SDDL },
      [path.dirname(loc.anchor)]: { sddl: LOCAL_SDDL },
      [loc.anchor]: { sddl: LOCAL_SDDL },
      [loc.folders[0]!]: { sddl: SDDL_A },
      [loc.folders[1]!]: { sddl: SDDL_B },
    },
  };
  const locks = new FakeLockRegistry();
  const started: ProductionWorld['started'] = [];
  const children: ChildProcess[] = [];
  const spawner = (which: 'app' | 'root', hostTarget: string, hostChain: string[], sddl: string): SpawnFunction => () => {
    started.push(which);
    const normal = (): ChildProcess => spawn(process.execPath, [HELPER, JSON.stringify({ hostTarget, hostChain, sddl })], { stdio: ['pipe', 'pipe', 'pipe'] });
    const c = o.spawn === undefined ? normal() : o.spawn(which, normal);
    children.push(c);
    return c;
  };
  const env = { SystemRoot: 'C:\\Windows' };
  const hooks: ProductionHooks = {
    // Reads `security` at every call, so a test may change an access list between two runs.
    probe: bindDrive(emulatedProbe({ get paths() { return security.paths; }, get token() { return security.token; }, get volume() { return security.volume; }, get workRoot() { return security.workRoot; }, get attempts() { return security.attempts; }, workRootPath: workRoot } as SecurityFixtureOptions), drive),
    workRootIo: drive,
    write: {
      mkdirExclusive: (p) => NODE_WORK_ROOT_WRITE_IO.mkdirExclusive(drive.hostOf(p)),
      createExclusiveFile: (p, b) => NODE_WORK_ROOT_WRITE_IO.createExclusiveFile(drive.hostOf(p), b),
    },
    lock: () => locks.provider('writer'),
    spawn: spawner('root', drive.hostOf(workRoot), [drive.hostOf('C:\\')], o.rootSddl ?? SDDL_A),
    // The host path is no Windows path on the cloud host, so the wrapper gets a nominal target; the simulated helper gets the real one.
    appFolderLauncher: (target) => {
      const r = createProductionHelperLauncher('C:\\Nominal\\Boardroom', env, { spawn: spawner('app', target, loc.chain.filter((c) => c.role !== 'private').map((c) => c.path), o.appSddl ?? SDDL_A) });
      assert.ok(r.ok);
      return r.launcher;
    },
    realpath: (p) => p,
    sleep: async () => undefined,
    newRootId: () => ROOT_ID,
  };
  return {
    w,
    drive,
    loc,
    security,
    locks,
    started,
    hooks,
    input: { workRoot, platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, nodeVersion: 'v24.0.0' },
    settle: async () => {
      for (const c of children) {
        if (c.exitCode !== null || c.signalCode !== null || c.pid === undefined) continue;
        await new Promise<void>((resolve) => {
          c.once('exit', () => resolve());
          c.stdin?.destroy();
          c.kill();
        });
      }
    },
  };
}

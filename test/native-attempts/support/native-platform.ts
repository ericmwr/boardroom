/**
 * The Windows side of the attempt verification suite (Assignment 010D).
 * Nothing here runs on import, and nothing in it is exercised in the cloud.
 *
 * Reused as accepted: the S3 fixture world (its own profile, journal and
 * random writer-lock name), the pinned production helper and the production
 * creation transaction for the work root, the read-only probe, the V8 fixture
 * rule (fixture-io.ts) and the read-only process query.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_ATTEMPT_FS } from '../../../src/attempts/root.ts';
import { buildProbeTree } from '../../../src/readiness/fs-guard.ts';
import { createWindowsProbe } from '../../../src/readiness/metadata-probe.ts';
import { NATIVE_WORK_ROOT_IO, workRootPathDigest } from '../../../src/readiness/work-root.ts';
import { runWorkRootTransaction } from '../../../src/workroot/creation.ts';
import { createProductionHelperLauncher } from '../../../src/workroot/helper-native.ts';
import { NamedPipeWriterLock } from '../../../src/workroot/writer-lock.ts';
import { HarnessError } from '../../native-s3/support/case.ts';
import { fixtureWorkRootIo } from '../../native-s3/support/fixture-io.ts';
import { adoptWorldObjects, fixtureReadiness, type FixtureWorld, prepareWorld, registerJournaledRoot, rememberOwnPid, runProbe, TEST_PROCESS_ORACLE, windowsRemovePorts, worldPorts } from '../../native-s3/support/native-env.ts';
import { type AttemptBase, patiently } from './base.ts';
import type { Platform } from './platform.ts';

/** UV_FS_O_EXLOCK (libuv, include/uv/win.h): the file is opened with share mode 0. */
const O_EXCLUSIVE_LOCK = 0x10000000;
/** O_TEMPORARY (_O_TEMPORARY, fcntl.h): FILE_FLAG_DELETE_ON_CLOSE. */
const O_DELETE_ON_CLOSE = 0x40;

/** What a second process of this run needs to work on the same fixture. */
export interface NativeSpec {
  workRoot: string;
  env: Record<string, string>;
  lockDigest: string;
  /** The folders above the run container (V8 is not evaluated there for a fixture). */
  above: string[];
}

export const CRASH_CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'children', 'crash-child.ts');

export function nativePlatform(s: NativeSpec, explain: () => Promise<string> = async () => 'not read'): Platform {
  if (process.platform !== 'win32') throw new Error('the native platform exists on Windows only');
  const systemRoot = s.env.SystemRoot!;
  return {
    kind: 'native',
    workRoot: s.workRoot,
    env: s.env,
    homeDir: s.env.USERPROFILE!,
    host: (p) => p,
    fs: NATIVE_ATTEMPT_FS,
    // The probe's own environment is the real one, so PowerShell never writes into the fixture profile.
    probe: createWindowsProbe({ systemRoot, parentEnv: process.env }),
    workRootIo: fixtureWorkRootIo(NATIVE_WORK_ROOT_IO, s.above),
    writerPresence: () => new NamedPipeWriterLock(s.lockDigest).probe(),
    harness: {},
    launcherVariant: 'production',
    removePorts: windowsRemovePorts(),
    security: async (items) => {
      const nodes = buildProbeTree(items.map((i) => ({ path: i.path, api: path.win32, caseInsensitive: true, acl: i.file ? 'none' : 'leaf', ...(i.file ? { fileAcl: true } : {}) })));
      const sec = await runProbe(nodes, `${s.workRoot.slice(0, 2)}\\`);
      return {
        token: sec?.token ?? null,
        entries: items.map((i) => {
          const r = sec?.paths[nodes.findIndex((n) => n.path.toLowerCase() === i.path.toLowerCase())];
          return r === undefined || r === null ? null : { sddl: r.sddl, attributes: r.attributes };
        }),
      };
    },
    look: async (pid) => {
      rememberOwnPid(pid);
      const a = await TEST_PROCESS_ORACLE.query(pid);
      return a.kind === 'process' ? { state: 'alive', created: a.creationTime, createdMs: Number(BigInt(a.creationTime) / 10_000n - 11_644_473_600_000n) } : { state: a.kind === 'no-process' ? 'ended' : 'unknown', created: null, createdMs: null };
    },
    lock: (p) => {
      const fd = patiently(() => fs.openSync(p, fs.constants.O_RDONLY | O_EXCLUSIVE_LOCK));
      return () => fs.closeSync(fd);
    },
    hold: (p) => {
      const fd = fs.openSync(p, 'r');
      return () => fs.closeSync(fd);
    },
    deleteOnClose: (p) => fs.closeSync(fs.openSync(p, fs.constants.O_RDWR | O_DELETE_ON_CLOSE)),
    explain,
    shortDeadlineMs: 10_000,
    child: { script: CRASH_CHILD, spec: s },
  };
}

/** One fixture world with a work root made by the production transaction (C0 to C6) and the pinned production helper. */
export async function openNative(base: AttemptBase): Promise<Platform> {
  const w: FixtureWorld = await prepareWorld(base);
  const name = path.win32.basename(w.workRoot);
  const l = createProductionHelperLauncher(w.workRoot, process.env);
  const pathDigest = workRootPathDigest(w.workRoot, 'win32');
  if (!l.ok || pathDigest === null) throw new HarnessError(`the production helper is not usable (${l.ok ? 'no path digest' : l.reason})`);
  const ports = worldPorts(w, l.launcher, l.c0, {
    checkpoint: (n) => {
      if (n === 'after-created') registerJournaledRoot(w, name, 'private');
    },
  });
  try {
    const r = await runWorkRootTransaction(ports, { pathDigest });
    // The accepted S3 code is a precondition here, not the subject.
    if (r.outcome !== 'ready') throw new HarnessError(`the fixture work root was not created (${r.outcome} ${r.refusal ?? r.stop?.cause ?? '-'}: ${(r.refusalDetail ?? r.stop?.detail ?? '-').slice(0, 300)})`);
  } finally {
    registerJournaledRoot(w, name, 'private');
    adoptWorldObjects(w, [name]);
  }
  return nativePlatform({ workRoot: w.workRoot, env: w.env, lockDigest: w.lockDigest, above: base.temp.chain.map((c) => c.path) }, async () => {
    const f = await fixtureReadiness(w);
    return `${f.status}, journal ${f.trust}, ${f.r ?? '-'} ${f.d ?? '-'}, finding ${f.finding ?? 'none'}: ${f.reason}`;
  });
}

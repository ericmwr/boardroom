/**
 * The simulated Windows side of the attempt verification suite (Assignment
 * 010D). CLOUD REHEARSAL ONLY: a simulated C:\ drive, an emulated probe, the
 * protocol-only fake launcher and imitated locks. It shows that the case
 * bodies, their claims and their cleanup work; it proves nothing about NTFS,
 * Windows permissions, sharing modes or real containment.
 *
 * Also loaded by the rehearsal's crash child, so it imports no test framework
 * hooks and rebuilds everything from a small serializable spec.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { AttemptFs } from '../../../src/attempts/root.ts';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import type { AttributeFact, BoundaryPorts, SecurityFact, StatFact } from '../../native-s3/support/boundary.ts';
import type { RemovePorts } from '../../native-s3/support/cleanup.ts';
import type { Platform } from '../../native-attempts/support/platform.ts';
import { cloudContainment, HOST_INSPECTION } from '../../m0a/helpers.ts';
import { bindDrive, driveOf, emulatedProbe, type FakeWindows, SDDL_A, SDDL_B, SDDL_DRIVE_ROOT, SDDL_HOME, SDDL_PRIVATE_FILE, TOKEN } from '../../readiness/helpers.ts';

export const SIM_LOCAL = 'C:\\L';
export const SIM_TEMP = 'C:\\T';

export interface SimSpec {
  /** The disposable host folder that holds the simulated drive, and the one with this case's profile. */
  root: string;
  profileRoot: string;
  workRoot: string;
  env: Record<string, string>;
  profile: string;
  /** How a deletion behaves while another handle is open: at once, or pending until the last close. */
  deletion: 'posix' | 'pending';
}

const fail = (code: string): never => {
  throw Object.assign(new Error(code), { code });
};

/** Locks and pending deletions of this process, imitated around the real calls. */
export class SimHandles {
  readonly locked = new Set<string>();
  readonly #open = new Map<string, number>();
  readonly #pending = new Set<string>();

  open(p: string): () => void {
    this.#open.set(p, (this.#open.get(p) ?? 0) + 1);
    return () => {
      this.#open.set(p, this.#open.get(p)! - 1);
      if (this.#open.get(p) === 0 && this.#pending.delete(p)) fs.unlinkSync(p);
    };
  }
  deleteOnClose(p: string, mode: SimSpec['deletion']): void {
    if (mode === 'pending' && (this.#open.get(p) ?? 0) > 0) this.#pending.add(p);
    else fs.unlinkSync(p);
  }
  /** Any access to a name whose deletion is pending is refused. */
  touch(p: string): string {
    return this.#pending.has(p) ? fail('EPERM') : p;
  }
}

export function simBoundary(hostOf: (p: string) => string, handles = new SimHandles()): BoundaryPorts {
  const stat = (p: string): StatFact => {
    const st = fs.lstatSync(handles.touch(hostOf(p)), { bigint: true });
    return { kind: st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other', identity: { dev: st.dev, ino: st.ino, birth: st.birthtimeNs } };
  };
  const tryStat = (p: string): StatFact | null => {
    try {
      return stat(p);
    } catch {
      return null;
    }
  };
  return {
    platform: 'win32',
    tmpdir: () => SIM_TEMP,
    env: (n) => (n === 'LOCALAPPDATA' ? SIM_LOCAL : undefined),
    realpath: (p) => (stat(p), p),
    lstat: stat,
    attributes: async (ps) =>
      ps.map((p): AttributeFact | null => {
        const s = tryStat(p);
        return s === null ? null : { directory: s.kind === 'dir', reparsePoint: s.kind === 'link' };
      }),
    security: async (ps) =>
      ps.map((p): SecurityFact | null => {
        const name = path.win32.basename(p);
        return tryStat(p) === null ? null : { sddl: name === '' ? SDDL_DRIVE_ROOT : /^(br-s3|b)-/.test(name) ? SDDL_A : SDDL_HOME, token: TOKEN };
      }),
    mkdir: (p) => fs.mkdirSync(hostOf(p)),
    randomSuffix: () => Array.from({ length: 24 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''),
  };
}

export function simRemovePorts(b: BoundaryPorts, hostOf: (p: string) => string, winOf: (h: string) => string): RemovePorts {
  return {
    lstat: b.lstat,
    attributes: b.attributes,
    linkFacts: async (ps) => ps.map((p) => ({ type: 'junction' as const, target: winOf(fs.readlinkSync(hostOf(p))) })),
    // A junction is a folder link: Windows removes it with rmdir.
    rmdir: (p) => (fs.lstatSync(hostOf(p)).isSymbolicLink() ? fs.unlinkSync(hostOf(p)) : fs.rmdirSync(hostOf(p))),
    unlink: (p) => fs.unlinkSync(hostOf(p)),
  };
}

/** State and start time of a process from /proc. */
function look(pid: number): Awaited<ReturnType<Platform['look']>> {
  try {
    const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ');
    return f[0] === 'Z' || f[0] === 'X' ? { state: 'ended', created: null, createdMs: null } : { state: 'alive', created: f[19]!, createdMs: null };
  } catch {
    return { state: 'ended', created: null, createdMs: null };
  }
}

export function simDrive(root: string): ReturnType<typeof driveOf> {
  return driveOf({ root } as FakeWindows);
}

export function simPlatform(s: SimSpec, crashChild: string, o: { probe?: (inner: MetadataProbe) => MetadataProbe; fs?: (inner: AttemptFs) => AttemptFs } = {}): Platform {
  const drive = simDrive(s.root);
  const host = (p: string): string => drive.hostOf(p);
  const handles = new SimHandles();
  const top = host('C:\\');
  const attempts = `${s.workRoot}\\attempts\\`.toLowerCase();
  const inner = bindDrive(emulatedProbe({ workRootPath: s.workRoot, ancestor: SDDL_HOME, physicalRoots: [s.root, s.profileRoot] }), drive);
  const probe: MetadataProbe = {
    name: 'emulated (rehearsal)',
    available: true,
    probe: async (files, security) => {
      const out = await inner.probe(files, security);
      out.security?.paths.forEach((r, k) => {
        const n = security!.nodes[k]!;
        // Below attempts\ everything inherits the private entries; the emulated probe does not know that.
        if (r !== null && r.sddl !== null && n.path.toLowerCase().startsWith(attempts)) r.sddl = n.fileAcl === true ? SDDL_PRIVATE_FILE : SDDL_B;
      });
      return out;
    },
  };
  const touch = (p: string): string => handles.touch(host(p));
  const io: AttemptFs = {
    lstat: (p) => fs.lstatSync(touch(p), { bigint: true }),
    readdir: (p) => fs.readdirSync(host(p)),
    mkdir: (p) => fs.mkdirSync(host(p)),
    unlink: (p) => (handles.locked.has(touch(p)) ? fail('EBUSY') : fs.unlinkSync(host(p))),
    rmdir: (p) => fs.rmdirSync(host(p)),
  };
  return {
    kind: 'simulated',
    workRoot: s.workRoot,
    env: s.env,
    homeDir: s.profile,
    host,
    fs: o.fs?.(io) ?? io,
    probe: o.probe?.(probe) ?? probe,
    workRootIo: { ...drive, lstat: (p: string) => (handles.touch(host(p)), drive.lstat(p)) },
    writerPresence: async () => ({ kind: 'none' }),
    harness: { containment: cloudContainment({ terminateTimeoutMs: 5_000, readyTimeoutMs: 10_000 }), terminateDeps: HOST_INSPECTION },
    launcherVariant: 'cloud-fake',
    removePorts: simRemovePorts(simBoundary(host, handles), host, (h) => `C:\\${path.relative(top, h).replaceAll('/', '\\')}`),
    security: async (items) => ({ token: TOKEN, entries: items.map((i) => (fs.existsSync(host(i.path)) ? { sddl: i.file ? SDDL_PRIVATE_FILE : SDDL_B, attributes: i.file ? 0x20 : 0x10 } : null)) }),
    look: async (pid) => look(pid),
    lock: (h) => {
      handles.locked.add(h);
      return () => void handles.locked.delete(h);
    },
    hold: (h) => handles.open(h),
    deleteOnClose: (h) => handles.deleteOnClose(h, s.deletion),
    explain: async () => 'simulated',
    shortDeadlineMs: 1_500,
    child: { script: crashChild, spec: s },
  };
}

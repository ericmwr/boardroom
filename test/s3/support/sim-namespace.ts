/**
 * The simulated POSIX namespace of the S3 native-fixture simulations
 * (Assignment 005B.3F.3A, A-028-01).
 *
 * Native Windows Regression Run 1 showed that the POSIX simulations of
 * s22 to s33 handed the HOST's real temporary folder (on Windows
 * `C:\Users\...\AppData\Local\Temp\br-s3sim-*`) to ports that declare
 * `platform: 'posix'`, and built paths with the host's `path` module. The
 * code under test (correctly) refused those paths as "not a plain absolute
 * path", and every assertion downstream failed. On Linux the host path
 * happened to be a POSIX path, so the confusion was invisible.
 *
 * The fix separates the two namespaces:
 *
 *   - simulated paths are POSIX paths under SIM_ROOT (`/br-sim`), built only
 *     with `path.posix`; the code under test only ever sees these;
 *   - each world's backing storage is an OwnedTree (a fresh host folder,
 *     proven-ownership teardown); host paths never leave this module and
 *     the ports in native-fixture-ports.ts.
 *
 * `/` and `/br-sim` are VIRTUAL directories: they are answered by the
 * simulation (plain directories with synthetic identities) and are never
 * created, read or written on any real drive root. A path below `/br-sim`
 * that belongs to no live world does not exist (ENOENT; creation EACCES).
 * Any other path (a host path, a relative path, a non-normalized path, a
 * Windows-form path) reaching the simulation's file-system layer is a
 * namespace LEAK: it throws ESIMLEAK and is recorded, and the world's
 * teardown fails the test. That makes the Windows defect reproducible on
 * any host: a host path handed to the simulation is refused on Linux too.
 *
 * `sfs` is the file-system facade the simulation tests use for their own
 * direct setup (mkdir, symlink, rename...): it takes simulated paths only,
 * records every creation in the world's OwnedTree, and maps a directory
 * link to a junction on a Windows host (no symbolic-link privilege needed;
 * a junction is what the native fixtures use).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OwnedTree } from './owned-tree.ts';

const P = path.posix;
export const SIM_ROOT = '/br-sim';
const VIRTUAL = new Map<string, bigint>([
  ['/', 0x7ffffffffff0001n],
  [SIM_ROOT, 0x7ffffffffff0002n],
]);

const WORLDS = new Map<string, SimWorld>();
/** Every leak seen in this process (path form only: a sanitized description, never content). */
export const LEAKS: string[] = [];

export function simErr(code: string, what: string): NodeJS.ErrnoException {
  const e = new Error(`${code}: ${what} (simulated namespace)`) as NodeJS.ErrnoException;
  e.code = code;
  return e;
}

/** Is this string a well-formed simulated path (absolute POSIX, normalized, no backslash, no drive)? */
export function isSimForm(p: string): boolean {
  return typeof p === 'string' && p.startsWith('/') && !p.includes('\\') && !p.includes('\0') && P.normalize(p) === p && (p === '/' || !p.endsWith('/'));
}

/** The host's path rules (the backing storage side only). */
export interface HostPathRules {
  api: typeof path.posix;
  caseInsensitive: boolean;
}
const HOST: HostPathRules = { api: path, caseInsensitive: process.platform === 'win32' };

/**
 * Pure translation simulated -> host (exported so the cloud tests can run
 * it with Windows rules, path.win32, on any host).
 */
export function hostPathFor(simRoot: string, backing: string, simPath: string, rules: HostPathRules): string {
  if (simPath === simRoot) return backing;
  if (!simPath.startsWith(`${simRoot}/`)) throw simErr('ESIMLEAK', 'outside the world');
  return rules.api.join(backing, ...simPath.slice(simRoot.length + 1).split('/'));
}

/**
 * Pure translation host -> simulated: null when outside the backing. A
 * Windows junction target may carry a \\?\ or \??\ prefix; Windows
 * comparisons fold case.
 */
export function simPathFor(simRoot: string, backing: string, hostPath: string, rules: HostPathRules): string | null {
  const h = hostPath.replace(/^\\\\\?\\|^\\\?\?\\/, '');
  const same = (a: string, b: string) => (rules.caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (same(h, backing)) return simRoot;
  const sep = rules.api.sep;
  if (h.length > backing.length + 1 && same(h.slice(0, backing.length + 1), backing + sep)) {
    const rest = h.slice(backing.length + 1).split(sep === '\\' ? /[\\/]/ : /\//).filter((x) => x.length > 0);
    if (rest.some((x) => x === '..' || x === '.')) return null;
    return P.join(simRoot, ...rest);
  }
  return null;
}

export class SimWorld {
  /** The simulated path of this world's root (stands in for %TEMP% or a Local chain). */
  readonly root: string;
  /** The backing storage on the host (never shown to the code under test). */
  readonly tree: OwnedTree;
  readonly leaks: string[] = [];
  private constructor(tree: OwnedTree) {
    this.tree = tree;
    this.root = P.join(SIM_ROOT, path.basename(tree.root));
  }
  static create(): SimWorld {
    const w = new SimWorld(OwnedTree.create('br-s3sim-'));
    WORLDS.set(w.root, w);
    return w;
  }
  /** Host path of a simulated path inside this world. */
  host(simPath: string): string {
    return hostPathFor(this.root, this.tree.root, simPath, HOST);
  }
  /** Simulated path of a host path inside this world's backing (null when outside it). */
  sim(hostPath: string): string | null {
    return simPathFor(this.root, this.tree.root, hostPath, HOST);
  }
  /** Teardown: removes only what the world recorded; throws on a leak or anything left. */
  dispose(): void {
    WORLDS.delete(this.root);
    const r = this.tree.dispose();
    const problems = [...this.leaks.map((l) => `namespace leak: ${l}`), ...r.left];
    if (problems.length > 0) throw new Error(`simulation world teardown:\n  ${problems.join('\n  ')}`);
  }
}

export type Where = { kind: 'virtual'; ino: bigint } | { kind: 'absent' } | { kind: 'real'; world: SimWorld; host: string };

/** Classifies a simulated path; throws ESIMLEAK for anything that is not one. */
export function where(p: string): Where {
  if (!isSimForm(p)) return leak(p);
  const v = VIRTUAL.get(p);
  if (v !== undefined) return { kind: 'virtual', ino: v };
  if (!p.startsWith(`${SIM_ROOT}/`)) return leak(p);
  const top = p.split('/').slice(0, 3).join('/');
  const w = WORLDS.get(top);
  if (w === undefined) return { kind: 'absent' };
  return { kind: 'real', world: w, host: w.host(p) };
}

function leak(p: string): never {
  const shown = typeof p === 'string' ? (p.length > 80 ? `${p.slice(0, 80)}...` : p) : String(p);
  LEAKS.push(shown);
  for (const w of WORLDS.values()) w.leaks.push(shown);
  throw simErr('ESIMLEAK', `not a simulated path: ${JSON.stringify(shown)}`);
}

/** Host path of a simulated path that must be real storage (ENOENT for an absent one, EACCES for a virtual one when `write`). */
export function hostOf(p: string, op: string, write = false): string {
  const w = where(p);
  if (w.kind === 'real') return w.host;
  if (w.kind === 'absent') throw simErr(write ? 'EACCES' : 'ENOENT', `${op} ${p}`);
  throw simErr(write ? 'EACCES' : 'EISDIR', `${op} on a virtual folder ${p}`);
}

/** Simulated path of a host path that came back from the host (realpath, readlink); a marker when outside every world. */
export function simOf(hostPath: string): string {
  for (const w of WORLDS.values()) {
    const s = w.sim(hostPath);
    if (s !== null) return s;
  }
  return '(outside the simulated namespace)';
}

function worldOf(p: string): SimWorld {
  const w = where(p);
  if (w.kind !== 'real') throw simErr('EACCES', `not writable: ${p}`);
  return w.world;
}

function recordAt(p: string): void {
  const w = worldOf(p);
  w.tree.record(w.host(p));
}

/**
 * The volume of the virtual folders: the volume of the worlds' backing
 * storage (every world lives in the host temporary folder), so a simulated
 * chain is on one volume like a real drive's chain.
 */
const VIRTUAL_DEV = fs.statSync(fs.realpathSync(os.tmpdir()), { bigint: true }).dev;

/** A virtual folder's stats-like facts (directory, synthetic file ID on the backing volume, no birth time). */
export function virtualStat(ino: bigint): { dev: bigint; ino: bigint; birthtimeNs: bigint; isDirectory: () => true; isSymbolicLink: () => false; isFile: () => false } {
  return { dev: VIRTUAL_DEV, ino, birthtimeNs: 0n, isDirectory: () => true, isSymbolicLink: () => false, isFile: () => false };
}

/**
 * The simulation tests' file-system facade: simulated paths in, simulated
 * paths out. Creations are recorded for the proven-ownership teardown.
 * Only non-recursive operations exist.
 */
export const sfs = {
  existsSync(p: string): boolean {
    const w = where(p);
    if (w.kind === 'virtual') return true;
    if (w.kind === 'absent') return false;
    return fs.existsSync(w.host);
  },
  lstatSync: ((p: string, o?: { bigint?: boolean }) => fs.lstatSync(hostOf(p, 'lstat'), o as { bigint: false })) as {
    (p: string): fs.Stats;
    (p: string, o: { bigint: true }): fs.BigIntStats;
  },
  mkdirSync(p: string, o?: { recursive?: boolean }): void {
    if (o?.recursive === true) throw new Error('recursive mkdir is not available in the simulation');
    fs.mkdirSync(hostOf(p, 'mkdir', true));
    recordAt(p);
  },
  rmdirSync(p: string): void {
    fs.rmdirSync(hostOf(p, 'rmdir', true));
  },
  unlinkSync(p: string): void {
    fs.unlinkSync(hostOf(p, 'unlink', true));
  },
  /** Removes one file (no options: never recursive, never forced). */
  rmSync(p: string): void {
    const h = hostOf(p, 'rm', true);
    if (fs.lstatSync(h).isDirectory()) throw new Error('rmSync of a folder is not available in the simulation');
    fs.unlinkSync(h);
  },
  writeFileSync(p: string, data: string | Uint8Array, o?: { flag?: string }): void {
    fs.writeFileSync(hostOf(p, 'write', true), data, o);
    recordAt(p);
  },
  appendFileSync(p: string, data: string | Uint8Array): void {
    fs.appendFileSync(hostOf(p, 'append', true), data);
    recordAt(p);
  },
  readFileSync(p: string, enc: BufferEncoding): string {
    return fs.readFileSync(hostOf(p, 'read'), enc);
  },
  readdirSync(p: string): string[] {
    const w = where(p);
    if (w.kind === 'virtual') throw simErr('EACCES', `listing a virtual folder ${p}`);
    if (w.kind === 'absent') throw simErr('ENOENT', `readdir ${p}`);
    return fs.readdirSync(w.host);
  },
  renameSync(from: string, to: string): void {
    const a = hostOf(from, 'rename', true);
    const b = hostOf(to, 'rename', true);
    const wa = worldOf(from);
    if (wa !== worldOf(to)) throw simErr('EXDEV', 'rename across worlds');
    fs.renameSync(a, b);
    wa.tree.moved(a, b);
  },
  /** A directory link: a junction on a Windows host, a symbolic link elsewhere (the stand-in for a junction). */
  symlinkSync(target: string, link: string, type?: 'dir' | 'file'): void {
    const t = P.isAbsolute(target) ? hostOf(target, 'symlink target') : target;
    fs.symlinkSync(t, hostOf(link, 'symlink', true), process.platform === 'win32' && type !== 'file' ? 'junction' : type);
    recordAt(link);
  },
  readlinkSync(p: string): string {
    const t = fs.readlinkSync(hostOf(p, 'readlink'));
    return path.isAbsolute(t) || /^\\\\\?\\|^\\\?\?\\/.test(t) ? simOf(t) : t;
  },
  realpathSync(p: string): string {
    const w = where(p);
    if (w.kind === 'virtual') return p;
    if (w.kind === 'absent') throw simErr('ENOENT', `realpath ${p}`);
    return simOf(fs.realpathSync(w.host));
  },
  openSync(p: string, flags: string): number {
    const fd = fs.openSync(hostOf(p, 'open', flags !== 'r'), flags);
    if (flags !== 'r') recordAt(p);
    return fd;
  },
  fstatSync: fs.fstatSync,
  closeSync: fs.closeSync,
};

/** Wraps a host-path creator (exclusiveWrite and the like) so it can be given a simulated path. */
export function simCreator<A extends unknown[]>(fn: (abs: string, ...rest: A) => void): (abs: string, ...rest: A) => void {
  return (abs, ...rest) => {
    fn(hostOf(abs, 'create', true), ...rest);
    if (sfs.existsSync(abs)) recordAt(abs);
  };
}

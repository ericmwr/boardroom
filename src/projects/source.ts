/**
 * The only access to a connected folder (Assignment 016C; specification 0.4,
 * SNP-2, SNP-3, PRJ-6). It lists, looks and reads; it has no operation that
 * changes, creates or removes anything.
 *
 * Every folder from the drive down passes two detections before anything in it
 * is looked at: the Windows attributes (windows-lister.ts) and Node's lstat. A
 * folder that is not plain by both is never entered. Each file is read through
 * the shared opened-file check: the opened file must be the listed one, with
 * one name, and unchanged after reading.
 *
 * A listing is old the moment it is made. So the Windows attributes of an entry
 * are asked again directly before it is used: a folder before it is listed, a
 * file before every try to open it (A-071-02). What remains: Windows can change
 * an entry between that answer and the opening. Node cannot open a file with
 * "do not follow, do not download", so this gap is short but not closed. A file
 * that changed in it is not taken; a download started by it is not prevented.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NATIVE_OPENED_FILE_OPS } from '../readiness/fs-guard.ts';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT } from '../readiness/metadata-probe.ts';
import { fileIdentityFromStats } from '../workroot/file-identity.ts';
import { type FileIdentity, identityEquals } from '../workroot/journal-schema.ts';
import { type OpenedFileOps, readOpenedFile } from '../workroot/opened-file.ts';
import { protectedName, type Reason } from './rules.ts';
import { ATTRIBUTE_ONLINE_ONLY, type AttributeSource } from './windows-lister.ts';

export const PLACE_PROBLEMS = {
  'not-a-path': 'This is not the full path of a folder. Copy it from the address bar of the Explorer, for example C:\\Projects\\bakery-planner.',
  network: 'Folders on another computer or a network drive are not accepted. Choose a folder on a drive of this PC.',
  drive: 'A whole drive is not accepted. Choose the project folder itself.',
  profile: 'Your user folder, or a folder above it, is not accepted. Choose the project folder itself.',
  system: 'Windows and program folders are not accepted.',
  'boardroom-place': "This folder is, or contains, one of Boardroom's own private folders or a provider's folder.",
  protected: 'This folder is, or lies inside, a protected folder: version-control data such as .git, or a known folder for passwords and keys. It is never read. Choose the project folder itself.',
  missing: 'There is no folder with this path.',
  'not-plain': 'This folder, or one above it, is a link, junction or other special entry. Boardroom does not follow one.',
  'online-only': 'This folder, or one above it, is not completely on this PC. Looking into it could download it. Choose a folder that is stored on this PC.',
  'not-final': 'This path is a short or substitute name of another folder. Use the full path.',
  unverified: 'Windows did not answer the check of this folder, so it is not used.',
  replaced: 'There is a different folder at this path now. Disconnect it and connect it again if this is intended.',
} as const;
export type PlaceProblem = keyof typeof PLACE_PROBLEMS;

export interface PlaceContext {
  platform: NodeJS.Platform;
  /** The user's profile. */
  profile: string;
  /** Windows and program folders. */
  system: readonly string[];
  /** Never accepted: the folder itself, anything in it and anything that contains it. */
  own: readonly string[];
  /** Never accepted themselves, nor anything in them; left out when a project contains them (conversation database, reports). */
  data: readonly string[];
}

const apiOf = (platform: NodeJS.Platform): typeof path.posix => (platform === 'win32' ? path.win32 : path.posix);

const inside = (child: string, parent: string, api: typeof path.posix): boolean => {
  const r = api.relative(parent.toLowerCase(), child.toLowerCase());
  return r === '' || (!r.startsWith('..') && !api.isAbsolute(r));
};

/** Protected folder names count for the chosen folder and everything above it, not only for what is found inside (A-071-01). By text only. */
const underProtected = (p: string, api: typeof path.posix): boolean => p.slice(api.parse(p).root.length).split(api.sep).some((n) => protectedName(n, 'dir') !== null);

/** The path in its plain form, or why this place is not accepted. By text only; nothing is touched. */
export function acceptPlace(input: string, c: PlaceContext): { path: string } | { problem: PlaceProblem } {
  const api = apiOf(c.platform);
  const raw = input.trim().replace(/^"(.*)"$/, '$1');
  // eslint-disable-next-line no-control-regex
  if (raw === '' || raw.length > 1000 || /[\u0000-\u001f]/.test(raw) || !raw.isWellFormed()) return { problem: 'not-a-path' };
  if (c.platform === 'win32') {
    if (/^[\\/]{2}/.test(raw)) return { problem: 'network' };
    if (!/^[A-Za-z]:[\\/]/.test(raw) || /[:*?"<>|]/.test(raw.slice(2))) return { problem: 'not-a-path' };
    if (raw.slice(3).split(/[\\/]+/).some((s) => /[. ]$/.test(s))) return { problem: 'not-a-path' };
  } else if (!raw.startsWith('/') || raw.split('/').some((s) => s === '..' || s === '.')) return { problem: 'not-a-path' };
  let p = api.normalize(raw);
  if (p.length > api.parse(p).root.length) p = p.replace(/[\\/]+$/, '');
  if (c.platform === 'win32') p = p[0]!.toUpperCase() + p.slice(1);
  if (p === api.parse(p).root) return { problem: 'drive' };
  if (inside(c.profile, p, api)) return { problem: 'profile' };
  if (c.system.some((s) => inside(p, s, api) || inside(s, p, api))) return { problem: 'system' };
  if (c.own.some((o) => inside(p, o, api) || inside(o, p, api)) || c.data.some((d) => inside(p, d, api))) return { problem: 'boardroom-place' };
  if (underProtected(p, api)) return { problem: 'protected' };
  return { path: p };
}

export interface SourceEntry {
  name: string;
  kind: 'dir' | 'file';
  /** Set when the entry is left out for what it is; it is then never opened. */
  problem: Reason | null;
}

export interface FolderFacts {
  path: string;
  identity: FileIdentity;
}

/** Why a folder was not listed. */
export type ListRefusal = 'link' | 'online-only' | 'unreadable' | 'changed' | 'unverified' | 'too-many';

export interface SourceIo {
  /** Checks every folder from the drive down to the source. */
  establish(root: string): Promise<{ chain: FolderFacts[] } | { problem: PlaceProblem }>;
  /** Entries of a folder that is plain now, at most `max`. */
  list(dir: string, max: number): Promise<{ folder: FolderFacts; entries: SourceEntry[] } | { refused: ListRefusal }>;
  /** All folders are still plain folders with the same identity, by Node's check alone. */
  unchanged(chain: readonly FolderFacts[]): boolean;
  /** The same, and Windows is asked again. */
  still(chain: readonly FolderFacts[]): Promise<boolean>;
  read(file: string, max: number): Promise<{ bytes: Uint8Array } | { reason: Reason }>;
  join(dir: string, name: string): string;
  close(): void;
}

/** Read-only file-system calls. Replaced only by tests. */
export interface SourceFs {
  lstat(p: string): fs.BigIntStats;
  /** Null: more than `max` names. No more than that are ever held. */
  readdir(p: string, max: number): string[] | null;
  realpath(p: string): string;
  opened: OpenedFileOps;
}
export const NODE_SOURCE_FS: SourceFs = {
  lstat: (p) => fs.lstatSync(p, { bigint: true }),
  readdir: (p, max) => {
    const d = fs.opendirSync(p, { bufferSize: 256 });
    try {
      const names: string[] = [];
      for (let e = d.readSync(); e !== null; e = d.readSync()) {
        if (names.length === max) return null;
        names.push(e.name);
      }
      return names;
    } finally {
      d.closeSync();
    }
  },
  realpath: (p) => fs.realpathSync.native(p),
  opened: NATIVE_OPENED_FILE_OPS,
};

export interface SourceOptions {
  /** Path rules. 'win32' needs an attribute source; without one nothing is read. */
  platform: NodeJS.Platform;
  attributes: AttributeSource | null;
  fs?: SourceFs;
}

export function openSource(o: SourceOptions): SourceIo {
  const io = o.fs ?? NODE_SOURCE_FS;
  // Real files belong to the host; only their comparison follows the rules of the platform.
  const api = path;
  const attributes = o.attributes;
  if (o.platform === 'win32' && attributes === null) throw new Error('Windows attributes are required');

  const folder = (p: string): FolderFacts | null => {
    try {
      const st = io.lstat(p);
      return st.isDirectory() && !st.isSymbolicLink() ? { path: p, identity: fileIdentityFromStats(st) } : null;
    } catch {
      return null;
    }
  };
  const missing = (p: string): boolean => {
    try {
      io.lstat(p);
      return false;
    } catch (e) {
      return ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '');
    }
  };
  const chainOf = (p: string): string[] => {
    const out = [p];
    for (let d = api.dirname(p); d !== out[0]; d = api.dirname(d)) out.unshift(d);
    return out;
  };
  type Special = 'online-only' | 'link';
  const special = (a: number): Special | null => ((a & ATTRIBUTE_ONLINE_ONLY) !== 0 ? 'online-only' : (a & ATTRIBUTE_REPARSE_POINT) !== 0 ? 'link' : null);
  /** What Windows says about a folder now. Null: a plain folder. */
  const folderNow = async (p: string): Promise<Special | 'not-a-folder' | 'silent' | null> => {
    if (attributes === null) return null;
    const a = api.dirname(p) === p ? await attributes.attributes(p) : await attributes.entry(p);
    if (a === null) return 'silent';
    return special(a) ?? ((a & ATTRIBUTE_DIRECTORY) === 0 ? 'not-a-folder' : null);
  };
  const unchanged = (chain: readonly FolderFacts[]): boolean =>
    chain.every((c) => {
      const f = folder(c.path);
      return f !== null && identityEquals(f.identity, c.identity);
    });

  /** One try: what Windows says now, then the shared opened-file check, bound to the state the answer was about. */
  const readOnce = async (file: string, max: number): Promise<{ bytes: Uint8Array } | { reason: Reason }> => {
    let before: fs.BigIntStats | null = null;
    if (attributes !== null) {
      try {
        before = io.lstat(file);
      } catch {
        return { reason: missing(file) ? 'changed' : 'unreadable' };
      }
      const a = await attributes.entry(file);
      if (a === null) return { reason: missing(file) ? 'changed' : 'unverified' };
      const s = special(a);
      if (s !== null) return { reason: s };
      if ((a & ATTRIBUTE_DIRECTORY) !== 0) return { reason: 'changed' };
    }
    const r = readOpenedFile(io.opened, file, { max, singleLink: true });
    if (r.ok) {
      // The change time also moves when only an attribute changes.
      const same = before === null || (before.dev === r.stats.dev && before.ino === r.stats.ino && before.birthtimeNs === r.stats.birthtimeNs && before.ctimeNs === r.stats.ctimeNs);
      return same ? { bytes: r.bytes } : { reason: 'changed' };
    }
    switch (r.reason) {
      case 'over-bound':
        return { reason: 'too-large' };
      case 'hard-linked':
        return { reason: 'hard-link' };
      case 'not-regular':
        return { reason: 'link' };
      case 'open-failed':
      case 'identity-unavailable':
      case 'link-count-unavailable':
        return { reason: 'unreadable' };
      case 'absent':
      case 'changed-before-open':
      case 'changed-during-read':
      case 'short-read':
        return { reason: 'changed' };
    }
  };

  return {
    async establish(root) {
      if (underProtected(root, api)) return { problem: 'protected' };
      const parts = chainOf(root);
      if (attributes !== null) {
        const v = await attributes.volume(parts[0]!);
        if (v === null) return { problem: 'unverified' };
        if (v.type !== 'Fixed') return { problem: 'network' };
      }
      const chain: FolderFacts[] = [];
      for (const p of parts) {
        const now = await folderNow(p);
        if (now === 'silent') return { problem: missing(p) ? 'missing' : 'unverified' };
        if (now !== null) return { problem: now === 'online-only' ? 'online-only' : 'not-plain' };
        const f = folder(p);
        if (f === null) return { problem: missing(p) ? 'missing' : 'not-plain' };
        chain.push(f);
      }
      let real: string;
      try {
        real = io.realpath(root);
      } catch {
        return { problem: 'unverified' };
      }
      const same = o.platform === 'win32' ? real.toLowerCase() === root.toLowerCase() : real === root;
      if (!same) return { problem: 'not-final' };
      return { chain };
    },

    async list(dir, max) {
      const now = await folderNow(dir);
      if (now === 'silent') return { refused: missing(dir) ? 'changed' : 'unverified' };
      if (now !== null) return { refused: now === 'not-a-folder' ? 'changed' : now };
      const before = folder(dir);
      if (before === null) return { refused: 'changed' };
      const listed = attributes === null ? null : await attributes.list(dir, max);
      if (listed === 'too-many') return { refused: 'too-many' };
      if (attributes !== null && listed === null) return { refused: 'unreadable' };
      let read: string[] | null;
      try {
        read = io.readdir(dir, max);
      } catch {
        return { refused: 'unreadable' };
      }
      if (read === null) return { refused: 'too-many' };
      const after = folder(dir);
      if (after === null || !identityEquals(before.identity, after.identity)) return { refused: 'changed' };

      const names = new Set(read);
      const flags = listed === null ? null : new Map(listed.map((e) => [e.name, e.attributes]));
      const all = new Set([...names, ...(flags?.keys() ?? [])]);
      const entries = [...all].map((name): SourceEntry => {
        const a = flags?.get(name);
        // Attributes first: what they call special is not touched any further.
        const s = a === undefined ? null : special(a);
        if (a !== undefined && s !== null) return { name, kind: (a & ATTRIBUTE_DIRECTORY) !== 0 ? 'dir' : 'file', problem: s };
        let st: fs.BigIntStats;
        try {
          st = io.lstat(api.join(dir, name));
        } catch (e) {
          return { name, kind: 'file', problem: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'changed' : 'unreadable' };
        }
        const isDir = st.isDirectory();
        const kind = isDir ? 'dir' : 'file';
        if (st.isSymbolicLink() || (!isDir && !st.isFile())) return { name, kind, problem: 'link' };
        if (flags !== null && (a === undefined || !names.has(name) || ((a & ATTRIBUTE_DIRECTORY) !== 0) !== isDir)) return { name, kind, problem: 'unverified' };
        if (!isDir && st.nlink !== 1n) return { name, kind, problem: 'hard-link' };
        return { name, kind, problem: null };
      });
      return { folder: after, entries };
    },

    unchanged,
    async still(chain) {
      for (const c of chain) if ((await folderNow(c.path)) !== null) return false;
      return unchanged(chain);
    },

    async read(file, max) {
      // One more try, with every check again, for a file that changed in this moment, for example while an editor saves it.
      const first = await readOnce(file, max);
      return 'reason' in first && first.reason === 'changed' ? readOnce(file, max) : first;
    },
    join: (d, n) => api.join(d, n),
    close: () => attributes?.close(),
  };
}

/** The part of the project that belongs to Boardroom itself, as folders inside it. */
export function ownDataInside(root: string, c: PlaceContext): (p: string) => boolean {
  const api = apiOf(c.platform);
  const inner = [...c.data, ...c.own].filter((d) => inside(d, root, api)).map((d) => d.toLowerCase());
  return (p) => inner.includes(p.toLowerCase());
}

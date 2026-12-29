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
 */
import fs from 'node:fs';
import path from 'node:path';
import { NATIVE_OPENED_FILE_OPS } from '../readiness/fs-guard.ts';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT } from '../readiness/metadata-probe.ts';
import { fileIdentityFromStats } from '../workroot/file-identity.ts';
import { type FileIdentity, identityEquals } from '../workroot/journal-schema.ts';
import { type OpenedFileOps, readOpenedFile } from '../workroot/opened-file.ts';
import type { Reason } from './rules.ts';
import { ATTRIBUTE_ONLINE_ONLY, type AttributeSource } from './windows-lister.ts';

export const PLACE_PROBLEMS = {
  'not-a-path': 'This is not the full path of a folder. Copy it from the address bar of the Explorer, for example C:\\Projects\\bakery-planner.',
  network: 'Folders on another computer or a network drive are not accepted. Choose a folder on a drive of this PC.',
  drive: 'A whole drive is not accepted. Choose the project folder itself.',
  profile: 'Your user folder, or a folder above it, is not accepted. Choose the project folder itself.',
  system: 'Windows and program folders are not accepted.',
  'boardroom-place': "This folder is, or contains, one of Boardroom's own private folders or a provider's folder.",
  missing: 'There is no folder with this path.',
  'not-plain': 'This folder, or one above it, is a link, junction or other special entry. Boardroom does not follow one.',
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

export interface SourceIo {
  /** Checks every folder from the drive down to the source. */
  establish(root: string): Promise<{ chain: FolderFacts[] } | { problem: PlaceProblem }>;
  /** Entries of a folder that is still the given one; null when it cannot be listed or is not plain. */
  list(dir: string): Promise<{ folder: FolderFacts; entries: SourceEntry[] } | null>;
  /** All folders are still plain folders with the same identity. */
  unchanged(chain: readonly FolderFacts[]): boolean;
  read(file: string, max: number): { bytes: Uint8Array } | { reason: Reason };
  join(dir: string, name: string): string;
  close(): void;
}

/** Read-only file-system calls. Replaced only by tests. */
export interface SourceFs {
  lstat(p: string): fs.BigIntStats;
  readdir(p: string): string[];
  realpath(p: string): string;
  opened: OpenedFileOps;
}
export const NODE_SOURCE_FS: SourceFs = {
  lstat: (p) => fs.lstatSync(p, { bigint: true }),
  readdir: (p) => fs.readdirSync(p),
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
  const plainFolder = (a: number): boolean => (a & ATTRIBUTE_DIRECTORY) !== 0 && (a & ATTRIBUTE_REPARSE_POINT) === 0;

  return {
    async establish(root) {
      const parts = chainOf(root);
      if (attributes !== null) {
        const v = await attributes.volume(parts[0]!);
        if (v === null) return { problem: 'unverified' };
        if (v.type !== 'Fixed') return { problem: 'network' };
      }
      const chain: FolderFacts[] = [];
      for (const p of parts) {
        if (attributes !== null) {
          const a = await attributes.attributes(p);
          if (a === null) return { problem: missing(p) ? 'missing' : 'unverified' };
          if (!plainFolder(a)) return { problem: 'not-plain' };
        }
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

    async list(dir) {
      const before = folder(dir);
      if (before === null) return null;
      const listed = attributes === null ? null : await attributes.list(dir);
      if (attributes !== null && listed === null) return null;
      let names: string[];
      try {
        names = io.readdir(dir);
      } catch {
        return null;
      }
      const after = folder(dir);
      if (after === null || !identityEquals(before.identity, after.identity)) return null;

      const flags = listed === null ? null : new Map(listed.map((e) => [e.name, e.attributes]));
      const all = new Set([...names, ...(flags?.keys() ?? [])]);
      const entries = [...all].map((name): SourceEntry => {
        const a = flags?.get(name);
        // Attributes first: what they call special is not touched any further.
        if (a !== undefined && (a & ATTRIBUTE_ONLINE_ONLY) !== 0) return { name, kind: (a & ATTRIBUTE_DIRECTORY) !== 0 ? 'dir' : 'file', problem: 'online-only' };
        if (a !== undefined && (a & ATTRIBUTE_REPARSE_POINT) !== 0) return { name, kind: (a & ATTRIBUTE_DIRECTORY) !== 0 ? 'dir' : 'file', problem: 'link' };
        let st: fs.BigIntStats;
        try {
          st = io.lstat(api.join(dir, name));
        } catch (e) {
          return { name, kind: 'file', problem: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'changed' : 'unreadable' };
        }
        const isDir = st.isDirectory();
        const kind = isDir ? 'dir' : 'file';
        if (st.isSymbolicLink() || (!isDir && !st.isFile())) return { name, kind, problem: 'link' };
        if (flags !== null && (a === undefined || !names.includes(name) || ((a & ATTRIBUTE_DIRECTORY) !== 0) !== isDir)) return { name, kind, problem: 'unverified' };
        if (!isDir && st.nlink !== 1n) return { name, kind, problem: 'hard-link' };
        return { name, kind, problem: null };
      });
      return { folder: after, entries };
    },

    unchanged(chain) {
      return chain.every((c) => {
        const f = folder(c.path);
        return f !== null && identityEquals(f.identity, c.identity);
      });
    },

    read(file, max) {
      // One more try for a file that changed in this moment, for example while an editor saves it.
      for (let i = 0; ; i++) {
        const r = readOpenedFile(io.opened, file, { max, singleLink: true });
        if (r.ok) return { bytes: r.bytes };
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
            if (i === 1) return { reason: 'changed' };
        }
      }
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

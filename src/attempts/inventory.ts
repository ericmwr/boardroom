/**
 * Contents of one attempt folder (Assignment 010B; ADR-007 sections 9 and
 * 12): the complete read-only inventory (phase 1) and the removal of exactly
 * the inventoried objects (phase 2).
 *
 * Phase 1 walks level by level. The probe reads the attributes of a level
 * before Node touches it, and a folder is listed only after it passed both
 * reparse-point detections. A link is recorded as a link and never entered.
 *
 * Phase 2 removes children before their folder, one `unlink` or `rmdir` at a
 * time. Directly before each one, the chain from the drive root to the object
 * must still consist of the recorded objects. A link is removed as a name; its
 * target is never opened. Nothing is retried, no attribute or permission is
 * changed, and the first condition that is not proven stops everything.
 *
 * Reasons are fixed codes. No name from inside an attempt folder leaves this
 * module.
 */
import path from 'node:path';
import type { WorkdirClass, WorkdirIdentity } from '../m0/types.ts';
import { fileIdentityFromStats } from '../workroot/file-identity.ts';
import { identityEquals } from '../workroot/journal-schema.ts';
import { type AttemptFs, type AttemptRoot, chainUnchanged, errorCode, folderIdentity, type VerifiedRoot } from './root.ts';

/** ADR-007 section 12. */
export const MAX_ENTRIES = 10_000;
export const MAX_DEPTH = 32;
/** Longer paths are not reachable by ordinary calls on every Windows setup. */
const MAX_PATH = 259;

const ATTR_READ_ONLY = 0x1;
/** Offline, recall-on-open, recall-on-data-access: placeholders of a storage filter, never plain local objects. */
const ATTR_PLACEHOLDER = 0x1000 | 0x40000 | 0x400000;
const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[0-9\u00b9\u00b2\u00b3]|LPT[0-9\u00b9\u00b2\u00b3]|CONIN\$|CONOUT\$)$/i;

export interface Entry {
  path: string;
  kind: 'file' | 'folder' | 'link';
  identity: WorkdirIdentity;
  size: bigint;
  mtimeNs: bigint;
}

export interface Finding {
  class: WorkdirClass;
  reason: string;
}

export interface Inventory {
  /** Parents before children; the attempt folder itself is not listed. */
  entries: Entry[];
  /** null: complete, and every entry may be removed. */
  finding: Finding | null;
}

/** A name every ordinary call resolves to exactly this entry. */
export function isPlainName(name: string): boolean {
  if (name.length === 0 || /[\x00-\x1f<>:"/\\|?*\ufffd]/.test(name) || /[. ]$/.test(name)) return false;
  return !RESERVED.test(name.split('.')[0]!.trimEnd());
}

const worse = (a: Finding | null, b: Finding): Finding => {
  const rank = (f: Finding): number => 'AUB'.indexOf(f.class[0]!);
  return a === null || rank(b) > rank(a) ? b : a;
};

export async function takeInventory(root: AttemptRoot, io: AttemptFs, folder: string, rootId: string): Promise<Inventory> {
  const entries: Entry[] = [];
  let finding: Finding | null = null;
  const note = (c: WorkdirClass, reason: string): void => {
    finding = worse(finding, { class: c, reason });
  };
  const stop = (c: WorkdirClass, reason: string): Inventory => ({ entries, finding: worse(finding, { class: c, reason }) });

  let level = [folder];
  for (let depth = 1; level.length > 0; depth++) {
    const found: string[] = [];
    for (const dir of level) {
      let names: string[];
      try {
        names = io.readdir(dir);
      } catch (e) {
        if (errorCode(e) === 'ENOENT') return stop('B1', 'entry-vanished');
        note('U2', 'folder-not-listed');
        continue;
      }
      if (names.length > 0 && depth > MAX_DEPTH) return stop('U1', 'bounded-depth');
      if (entries.length + found.length + names.length > MAX_ENTRIES) return stop('U1', 'bounded-entries');
      const seen = new Set<string>();
      for (const n of names) {
        const p = path.win32.join(dir, n);
        const key = n.toLowerCase();
        if (!isPlainName(n) || seen.has(key)) note('U2', 'entry-name');
        else if (p.length > MAX_PATH) note('U2', 'entry-path-length');
        else found.push(p);
        seen.add(key);
      }
    }
    level = [];
    for (let rest = found; rest.length > 0; ) {
      const n = root.fits(rest);
      if (n === 0) return stop('U2', 'entry-not-probed');
      const seen = await root.observe([], rest.slice(0, n));
      if (!seen.ok || seen.rootId !== rootId) return stop('B5', 'work-root-unverified');
      for (const p of rest.slice(0, n)) {
        const f = inspect(seen, io, p, entries);
        if (f !== null) note(f.class, f.reason);
        const last = entries.at(-1);
        if (last?.path === p && last.kind === 'folder') level.push(p);
      }
      if (finding !== null && (finding as Finding).class[0] === 'B') return { entries, finding };
      rest = rest.slice(n);
    }
  }
  return { entries, finding };
}

/** Adds the entry and returns null, or says what is wrong with it. */
function inspect(seen: VerifiedRoot, io: AttemptFs, p: string, entries: Entry[]): Finding | null {
  const v = seen.guard.leaf(p);
  const attributes = v.probe?.attributes ?? null;
  if (v.state === 'absent') return { class: 'B1', reason: 'entry-vanished' };
  if (v.state === 'reparse-point') return { class: 'B3', reason: 'unknown-reparse-point' };
  if (v.state === 'link' && v.probe?.error !== 'reparse-point') return { class: 'B3', reason: 'link-detections-disagree' };
  if (v.state !== 'file' && v.state !== 'directory' && v.state !== 'link') return { class: 'U2', reason: 'entry-not-classified' };
  if (attributes === null) return { class: 'U2', reason: 'entry-attributes' };
  if ((attributes & ATTR_PLACEHOLDER) !== 0) return { class: 'B3', reason: 'placeholder-entry' };
  let st;
  try {
    st = io.lstat(p);
  } catch (e) {
    return errorCode(e) === 'ENOENT' ? { class: 'B1', reason: 'entry-vanished' } : { class: 'U2', reason: 'entry-not-read' };
  }
  const kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'folder' : st.isFile() ? 'file' : null;
  if (kind !== (v.state === 'directory' ? 'folder' : v.state)) return { class: 'B1', reason: 'entry-changed' };
  if (kind === 'file' && st.nlink !== 1n) return { class: 'B4', reason: 'hard-linked-file' };
  // A read-only entry is listed too (its folder is still walked), but its finding prevents every removal.
  entries.push({ path: p, kind, identity: fileIdentityFromStats(st), size: st.size, mtimeNs: st.mtimeNs });
  const readOnly = (attributes & ATTR_READ_ONLY) !== 0 || (kind !== 'link' && (st.mode & 0o222n) === 0n);
  return readOnly ? { class: 'A2', reason: 'read-only-entry' } : null;
}

export type Removal = { removed: number; finding: Finding | null };

/**
 * Phase 2. `entries` must come from a complete inventory of `folder`, taken
 * in this pass. Synchronous, so nothing in this process runs in between.
 */
export function removeContents(root: VerifiedRoot, io: AttemptFs, folder: string, identity: WorkdirIdentity, entries: readonly Entry[]): Removal {
  let removed = 0;
  const folders = new Map(entries.filter((e) => e.kind === 'folder').map((e) => [e.path, e.identity]));
  folders.set(folder, identity);
  const b1 = (reason: string): Removal => ({ removed, finding: { class: 'B1', reason } });

  /** Every folder from the drive root down to `dir` is the recorded object. */
  const parentsUnchanged = (dir: string): boolean => {
    for (let d = dir; ; d = path.win32.dirname(d)) {
      const want = folders.get(d);
      const now = folderIdentity(io, d);
      if (want === undefined || now === null || !identityEquals(now, want)) return false;
      if (d === folder) return chainUnchanged(io, root);
    }
  };
  const same = (e: Entry): boolean => {
    try {
      const st = io.lstat(e.path);
      const kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'folder' : st.isFile() ? 'file' : null;
      if (kind !== e.kind || !identityEquals(fileIdentityFromStats(st), e.identity)) return false;
      if (kind !== 'link' && (st.mode & 0o222n) === 0n) return false;
      return kind !== 'file' || (st.nlink === 1n && st.size === e.size && st.mtimeNs === e.mtimeNs);
    } catch {
      return false;
    }
  };
  const self: Entry = { path: folder, kind: 'folder', identity, size: 0n, mtimeNs: 0n };
  for (const e of [self, ...entries].reverse()) {
    if (!(e === self ? chainUnchanged(io, root) : parentsUnchanged(path.win32.dirname(e.path))) || !same(e)) return b1('changed-before-removal');
    try {
      if (e.kind === 'folder') {
        if (io.readdir(e.path).length > 0) return b1('new-entry');
        io.rmdir(e.path);
      } else io.unlink(e.path);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'ENOTEMPTY' || code === 'EEXIST') return b1('new-entry');
      if (!same(e)) return b1('changed-before-removal');
      return { removed, finding: code === 'EBUSY' ? { class: 'A1', reason: 'locked-entry' } : { class: 'A3', reason: 'removal-refused' } };
    }
    // The name must be gone. On Windows another open handle can delay that (delete pending).
    try {
      io.lstat(e.path);
      return same(e) ? { removed, finding: { class: 'A1', reason: 'removal-pending' } } : b1('changed-during-removal');
    } catch (err) {
      if (errorCode(err) !== 'ENOENT') return { removed, finding: { class: 'A1', reason: 'removal-pending' } };
    }
    removed++;
  }
  return { removed, finding: null };
}

/**
 * Ordered, root-to-leaf file-system inspection (Assignment 005B.2C,
 * Architect finding A-019-01 and A-019-03).
 *
 * Invariant: nothing beneath a path component is inspected until that
 * component has passed every reparse-point detection available on the
 * platform. Obtaining a component's own metadata (lstat of the component,
 * the probe's attributes of the component) is allowed once its parent has
 * passed; listing it, scanning names inside it, resolving it, reading a
 * file in it or taking its identity is allowed only once the component
 * itself has passed.
 *
 * Two independent detections on Windows, in this order:
 *   1. The single batched PowerShell probe reads FileAttributes root to
 *      leaf (ReparsePoint = 0x400) and never inspects a child of a node it
 *      could not establish as a plain directory (probe tree, below).
 *   2. Node's lstat, component by component, only below components that
 *      already passed both detections.
 * Without a usable probe answer for a component on Windows, the component
 * is "unverified" and nothing beneath it is inspected (fail closed).
 *
 * On other platforms (cloud runs) there is no attribute probe; POSIX has
 * no reparse points other than symbolic links, which lstat reports, so
 * lstat alone is the detection there.
 */
import fs from 'node:fs';
import type path from 'node:path';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT, type SecurityPathResult, type SecurityProbeResult } from './metadata-probe.ts';

type PathApi = typeof path.posix;

/** One node of the probe tree: the probe inspects a node only when its parent node is a plain directory. */
export interface ProbeNode {
  path: string;
  /** Index of the parent node, or -1 for a root (drive root). */
  parent: number;
  /** Read the access list (a plain directory only). Only where a rule needs it: the work-root chain, attempts\\ and the homes. */
  acl: boolean;
  /** 005B.3D: read the access list of a plain file (contract J: the work-root journal only). */
  fileAcl?: boolean;
}

/** Root-to-leaf components of an absolute path ("C:\\", "C:\\a", "C:\\a\\b"). */
export function componentsOf(p: string, api: PathApi): string[] {
  const out: string[] = [];
  let cur = api.resolve(p);
  for (;;) {
    out.unshift(cur);
    const parent = api.dirname(cur);
    if (parent === cur) return out;
    cur = parent;
  }
}

export interface ProbeTarget {
  path: string;
  api: PathApi;
  /** Case-insensitive comparison (Windows). */
  caseInsensitive: boolean;
  /** Which access lists are needed: every component (chain), the target itself (leaf), or none (attributes only). */
  acl: 'chain' | 'leaf' | 'none';
  /** 005B.3D: the target is a file whose own access list is needed (contract J). */
  fileAcl?: boolean;
}

function keyOf(p: string, caseInsensitive: boolean): string {
  return caseInsensitive ? p.toLowerCase() : p;
}

/**
 * Builds the probe tree for a set of targets: every component of every
 * target, each once, parents before children. Pure (no file-system access).
 */
export function buildProbeTree(targets: readonly ProbeTarget[]): ProbeNode[] {
  const nodes: ProbeNode[] = [];
  const index = new Map<string, number>();
  for (const t of targets) {
    let parent = -1;
    const comps = componentsOf(t.path, t.api);
    comps.forEach((c, j) => {
      const acl = t.acl === 'chain' || (t.acl === 'leaf' && j === comps.length - 1);
      const k = keyOf(c, t.caseInsensitive);
      let i = index.get(k);
      const fileAcl = t.fileAcl === true && j === comps.length - 1;
      if (i === undefined) {
        i = nodes.length;
        nodes.push(fileAcl ? { path: c, parent, acl, fileAcl } : { path: c, parent, acl });
        index.set(k, i);
      } else {
        if (acl) nodes[i]!.acl = true;
        if (fileAcl) nodes[i]!.fileAcl = true;
      }
      parent = i;
    });
  }
  return nodes;
}

/** What a component (or leaf) turned out to be, after the detections that apply. */
export type GuardState =
  | 'directory' // passed every detection; descendants may be inspected
  | 'file' // a regular file that passed every detection (leaves only)
  | 'absent'
  | 'link' // Node lstat: symbolic link or junction
  | 'reparse-point' // probe: ReparsePoint attribute (Node did not report a link)
  | 'not-a-directory'
  | 'unverified' // a detection could not be completed, or the detections disagree
  | 'parent-not-verified'; // an ancestor did not pass; this path was not inspected at all

export interface GuardVerdict {
  state: GuardState;
  reason: string;
  /** The component that decided a non-directory verdict (the path itself or an ancestor). */
  at: string;
  /** Node's lstat of the path itself, when taken. */
  stats: fs.Stats | null;
  /** The probe's answer for the path itself, when one exists. */
  probe: SecurityPathResult | null;
}

export interface GuardOptions {
  api: PathApi;
  caseInsensitive: boolean;
  lstat: (p: string) => fs.Stats;
  /**
   * Windows: the probe tree that was sent and the probe's answer (null when
   * the probe was unavailable, failed or timed out). Absent on other
   * platforms, where lstat is the only detection.
   */
  probe?: { nodes: readonly ProbeNode[]; result: SecurityProbeResult | null };
}

/**
 * The ordered inspector. Every Node file-system operation of the work-root
 * validation and of the home inspection asks it first.
 */
export class FsGuard {
  private readonly cache = new Map<string, GuardVerdict>();
  private readonly probeIndex: Map<string, number> | null;
  private readonly o: GuardOptions;

  constructor(o: GuardOptions) {
    this.o = o;
    if (o.probe === undefined) this.probeIndex = null;
    else {
      this.probeIndex = new Map();
      o.probe.nodes.forEach((n, i) => this.probeIndex!.set(keyOf(n.path, o.caseInsensitive), i));
    }
  }

  /** True when a second, attribute-based detection applies (Windows). */
  get usesProbe(): boolean {
    return this.probeIndex !== null;
  }

  private probeFor(p: string): { requested: boolean; result: SecurityPathResult | null } {
    if (this.probeIndex === null) return { requested: false, result: null };
    const i = this.probeIndex.get(keyOf(p, this.o.caseInsensitive));
    if (i === undefined) return { requested: false, result: null };
    const res = this.o.probe!.result;
    return { requested: true, result: res === null ? null : (res.paths[i] ?? null) };
  }

  private lstatOf(p: string): { st: fs.Stats | null; code: string | null } {
    try {
      return { st: this.o.lstat(p), code: null };
    } catch (e) {
      return { st: null, code: (e as NodeJS.ErrnoException).code ?? 'error' };
    }
  }

  /**
   * The verdict for one path whose parent already passed (or that is a
   * root). Takes only the path's own metadata.
   */
  private own(p: string, leaf: boolean): GuardVerdict {
    const v = (state: GuardState, reason: string, stats: fs.Stats | null = null, probe: SecurityPathResult | null = null): GuardVerdict => ({ state, reason, at: p, stats, probe });
    let pr: SecurityPathResult | null = null;
    if (this.probeIndex !== null) {
      const q = this.probeFor(p);
      if (!q.requested) return v('unverified', 'Not part of this run\'s attribute probe; not inspected.');
      pr = q.result;
      if (pr === null) return v('unverified', 'The attribute probe gave no usable answer (unavailable, failed, timed out or malformed); not inspected.');
      if (pr.error === 'reparse-point') {
        // The component's own metadata may still be taken (its parent passed); nothing beneath it is.
        const n = this.lstatOf(p);
        if (n.st !== null && n.st.isSymbolicLink()) return v('link', 'A symbolic link or junction (lstat and the ReparsePoint attribute); Boardroom does not follow links.', n.st, pr);
        return v('reparse-point', 'The probe reports the ReparsePoint attribute; nothing beneath it is inspected.', n.st, pr);
      }
      if (pr.error === 'skipped-unverified-parent') return v('unverified', 'The probe skipped it below an unverified folder.', null, pr);
      if (pr.error === 'attributes-unavailable') return v('unverified', 'The probe could not read its attributes.', null, pr);
      if (pr.error === 'not-found') {
        // Confirm with Node (the parent already passed both detections).
        const n = this.lstatOf(p);
        if (n.code === 'ENOENT' || n.code === 'ENOTDIR') return v('absent', 'Does not exist (probe and lstat agree).', null, pr);
        return v('unverified', 'The probe reports it absent, but lstat disagrees.', n.st, pr);
      }
    }
    const n = this.lstatOf(p);
    if (n.st === null) {
      if (n.code === 'ENOENT' || n.code === 'ENOTDIR') return this.probeIndex === null ? v('absent', 'Does not exist.') : v('unverified', 'lstat reports it absent, but the probe found it.', null, pr);
      return v('unverified', `lstat failed (${n.code}).`, null, pr);
    }
    if (n.st.isSymbolicLink()) return v('link', 'A symbolic link or junction (lstat); Boardroom does not follow links.', n.st, pr);
    if (pr !== null && pr.attributes !== null && (pr.attributes & ATTRIBUTE_REPARSE_POINT) !== 0) return v('reparse-point', 'The probe reports the ReparsePoint attribute.', n.st, pr);
    const probeDir = pr === null || pr.attributes === null ? null : (pr.attributes & ATTRIBUTE_DIRECTORY) !== 0;
    if (n.st.isDirectory()) {
      if (probeDir === false) return v('unverified', 'lstat and the probe disagree about the folder type.', n.st, pr);
      return v('directory', 'A plain directory (every detection passed).', n.st, pr);
    }
    if (probeDir === true) return v('unverified', 'lstat and the probe disagree about the folder type.', n.st, pr);
    if (leaf && n.st.isFile()) return v('file', 'A regular file (every detection passed).', n.st, pr);
    return v('not-a-directory', n.st.isFile() ? 'A file, not a directory.' : 'Neither a regular file nor a directory.', n.st, pr);
  }

  /**
   * Walks root to leaf. Each component's own metadata is taken only after
   * its parent passed; the first component that is not a plain directory
   * decides, and nothing beneath it is touched.
   */
  dir(p: string): GuardVerdict {
    const comps = componentsOf(p, this.o.api);
    let last: GuardVerdict | null = null;
    for (let i = 0; i < comps.length; i++) {
      const c = comps[i]!;
      const k = keyOf(c, this.o.caseInsensitive);
      let verdict = this.cache.get(k);
      if (verdict === undefined) {
        verdict = this.own(c, false);
        this.cache.set(k, verdict);
      }
      if (verdict.state !== 'directory') {
        if (i === comps.length - 1) return verdict;
        return { ...verdict, state: verdict.state === 'absent' ? 'absent' : 'parent-not-verified', reason: `${verdict.reason} (an ancestor)`, stats: null, probe: null };
      }
      last = verdict;
    }
    return last!;
  }

  /**
   * A path that may be a file: its parent must be a verified directory;
   * then only its own metadata is taken. Reading the file is a separate,
   * later step (readVerifiedFile).
   */
  leaf(p: string): GuardVerdict {
    const parent = this.dir(this.o.api.dirname(p));
    if (parent.state !== 'directory') return { ...parent, state: parent.state === 'absent' ? 'absent' : 'parent-not-verified', reason: `Not inspected: ${parent.reason}`, at: parent.at, stats: null, probe: null };
    const k = keyOf(p, this.o.caseInsensitive);
    let verdict = this.cache.get(`leaf:${k}`);
    if (verdict === undefined) {
      verdict = this.own(p, true);
      this.cache.set(`leaf:${k}`, verdict);
    }
    return verdict;
  }
}

/** The file-system operations a verified read needs (injectable for confined tests). */
export interface VerifiedReadIo {
  /** "dev:ino" of the path itself (not following a link) when it is a regular file, or null. */
  leafIdentity(p: string): string | null;
  /** Opens and reads at most `max` bytes; returns the text and the opened file's own "dev:ino", or null. */
  openRead(p: string, max: number): { text: string; identity: string } | null;
}

export const NATIVE_VERIFIED_READ_IO: VerifiedReadIo = {
  leafIdentity: (p) => {
    try {
      const st = fs.lstatSync(p, { bigint: true });
      return st.isFile() ? `${st.dev}:${st.ino}` : null;
    } catch {
      return null;
    }
  },
  openRead: (p, max) => {
    let fd: number | null = null;
    try {
      fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      const st = fs.fstatSync(fd, { bigint: true });
      if (!st.isFile() || st.size > BigInt(max)) return null;
      const buf = Buffer.alloc(Number(st.size));
      let off = 0;
      while (off < buf.length) {
        const n = fs.readSync(fd, buf, off, buf.length - off, off);
        if (n === 0) break;
        off += n;
      }
      return { text: buf.subarray(0, off).toString('utf8'), identity: `${st.dev}:${st.ino}` };
    } catch {
      return null;
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
  },
};

/**
 * Reads a file only after the guard established it as a regular file that
 * passed every detection, and only when the opened file is the same object
 * (device and file ID, compared before and after opening) and within the
 * size limit. Returns the verdict and the text (null when not read).
 */
export function readVerifiedFile(guard: FsGuard, p: string, max: number, io: VerifiedReadIo): { verdict: GuardVerdict; text: string | null } {
  const verdict = guard.leaf(p);
  if (verdict.state !== 'file' || verdict.stats === null || verdict.stats.size > max) return { verdict, text: null };
  const before = io.leafIdentity(p);
  if (before === null) return { verdict, text: null };
  const got = io.openRead(p, max);
  if (got === null || got.identity !== before) return { verdict, text: null };
  return { verdict, text: got.text };
}

/** File operations of a verified byte read (injectable for confined tests). */
export interface VerifiedBytesIo {
  /** "dev:ino" of the path itself (not following a link) when it is a regular file, or null. */
  leafIdentity(p: string): string | null;
  /** Opens and reads at most `max` bytes; returns the bytes, the opened file's own "dev:ino" and its size, or null. */
  openReadBytes(p: string, max: number): { bytes: Uint8Array; identity: string; size: number } | null;
}

export const NATIVE_VERIFIED_BYTES_IO: VerifiedBytesIo = {
  leafIdentity: NATIVE_VERIFIED_READ_IO.leafIdentity,
  openReadBytes: (p, max) => {
    let fd: number | null = null;
    try {
      fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      const st = fs.fstatSync(fd, { bigint: true });
      if (!st.isFile() || st.size > BigInt(max)) return null;
      const buf = Buffer.alloc(Number(st.size));
      let off = 0;
      while (off < buf.length) {
        const n = fs.readSync(fd, buf, off, buf.length - off, off);
        if (n === 0) break;
        off += n;
      }
      return { bytes: buf.subarray(0, off), identity: `${st.dev}:${st.ino}`, size: Number(st.size) };
    } catch {
      return null;
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
  },
};

/**
 * 005B.3D: the bytes of a file, read only after the guard established it as
 * a regular file that passed every detection, and only when the opened file
 * is the same object (device and file ID before and after opening), within
 * the bound, and read completely (bytes read equal its size). Used for the
 * work-root journal (G3); nothing else.
 */
export function readVerifiedBytes(guard: FsGuard, p: string, max: number, io: VerifiedBytesIo): { verdict: GuardVerdict; bytes: Uint8Array | null; reason: 'ok' | 'not-a-verified-file' | 'over-bound' | 'identity' | 'short-read' } {
  const verdict = guard.leaf(p);
  if (verdict.state !== 'file' || verdict.stats === null) return { verdict, bytes: null, reason: 'not-a-verified-file' };
  if (verdict.stats.size > max) return { verdict, bytes: null, reason: 'over-bound' };
  const before = io.leafIdentity(p);
  if (before === null) return { verdict, bytes: null, reason: 'identity' };
  const got = io.openReadBytes(p, max);
  if (got === null) return { verdict, bytes: null, reason: 'identity' };
  if (got.identity !== before) return { verdict, bytes: null, reason: 'identity' };
  if (got.bytes.length !== got.size) return { verdict, bytes: null, reason: 'short-read' };
  return { verdict, bytes: got.bytes, reason: 'ok' };
}

/**
 * Shared opened-file validation for every verified read of a file Boardroom
 * relies on: the work-root journal (writer store and read-only readiness)
 * and the work-root marker (writer read-back and readiness). Assignment
 * 005B.3D.1, Architect findings A-024-02 and A-024-03.
 *
 * The path's own metadata (lstat, never following a link) only names a
 * candidate. The source of truth for the bytes is the opened file: its
 * descriptor's metadata (fstat) must establish every invariant before a
 * byte is read, and again after the read:
 *
 *   before opening   lstat: regular file (not a link), identity readable,
 *                    single link where required, size within the bound;
 *   after opening    fstat: regular file, the same volume, file ID and
 *                    creation time as the lstat (no replacement between),
 *                    link count readable and single where required, size
 *                    within the bound and equal to the lstat size;
 *   the read         exactly `size` bytes, read completely;
 *   after the read   fstat again: identity, link count, size, modification
 *                    and change times unchanged (no change during the read).
 *
 * Any failure refuses with a fixed reason and returns no bytes. Identities
 * come from the opened file's fstat (file-identity.ts converts them), so
 * the bytes verified and the identity recorded are one object.
 *
 * Pure: no file-system access here; every operation goes through the
 * injected OpenedFileOps, in the order listed above (tests record it).
 */

/** The metadata fields the checks use (bigint stats in production). */
export interface OpenedStats {
  dev: bigint;
  ino: bigint;
  birthtimeNs: bigint;
  nlink: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
  isFile(): boolean;
  isSymbolicLink(): boolean;
}

/** File operations of a verified read (the Node file-system module in production; injected by fault tests). */
export interface OpenedFileOps {
  /** lstat of the path itself; throws ENOENT when absent. */
  lstat(p: string): OpenedStats;
  /** Opens for reading without following a final link where the platform supports it. */
  openRead(p: string): number;
  fstat(fd: number): OpenedStats;
  read(fd: number, buf: Uint8Array, offset: number, length: number, position: number): number;
  close(fd: number): void;
}

export type OpenedReadRefusal =
  | 'absent'
  | 'not-regular'
  | 'identity-unavailable'
  | 'link-count-unavailable'
  | 'hard-linked'
  | 'over-bound'
  | 'open-failed'
  | 'changed-before-open'
  | 'changed-during-read'
  | 'short-read';

export type OpenedRead = { ok: true; bytes: Uint8Array; stats: OpenedStats } | { ok: false; reason: OpenedReadRefusal };

export interface OpenedReadOptions {
  /** Largest permitted size in bytes; a larger file is refused before any byte is read. */
  max: number;
  /** Require exactly one hard link (journal, marker). */
  singleLink: boolean;
}

function isBig(x: unknown): x is bigint {
  return typeof x === 'bigint';
}

/** The identity fields are present and well formed (volume, file ID, creation time). */
function identityReadable(s: OpenedStats): boolean {
  return isBig(s.dev) && isBig(s.ino) && isBig(s.birthtimeNs) && s.ino > 0n && s.birthtimeNs > 0n;
}

function sameIdentity(a: OpenedStats, b: OpenedStats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
}

/** Link-count verdict: null when acceptable. */
function linkVerdict(s: OpenedStats, singleLink: boolean): OpenedReadRefusal | null {
  if (!isBig(s.nlink) || s.nlink < 1n) return 'link-count-unavailable';
  if (singleLink && s.nlink !== 1n) return 'hard-linked';
  return null;
}

function sizeVerdict(s: OpenedStats, max: number): OpenedReadRefusal | null {
  if (!isBig(s.size) || s.size < 0n) return 'identity-unavailable';
  if (s.size > BigInt(max)) return 'over-bound';
  return null;
}

/** Validates the path, opens it, validates the opened file, reads it completely, validates again. */
export function readOpenedFile(ops: OpenedFileOps, p: string, o: OpenedReadOptions): OpenedRead {
  let pre: OpenedStats;
  try {
    pre = ops.lstat(p);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'identity-unavailable' };
  }
  if (pre.isSymbolicLink() || !pre.isFile()) return { ok: false, reason: 'not-regular' };
  if (!identityReadable(pre)) return { ok: false, reason: 'identity-unavailable' };
  const preLink = linkVerdict(pre, o.singleLink);
  if (preLink !== null) return { ok: false, reason: preLink };
  const preSize = sizeVerdict(pre, o.max);
  if (preSize !== null) return { ok: false, reason: preSize };

  let fd: number;
  try {
    fd = ops.openRead(p);
  } catch {
    return { ok: false, reason: 'open-failed' };
  }
  try {
    let a: OpenedStats;
    try {
      a = ops.fstat(fd);
    } catch {
      return { ok: false, reason: 'identity-unavailable' };
    }
    if (!a.isFile() || a.isSymbolicLink()) return { ok: false, reason: 'not-regular' };
    if (!identityReadable(a)) return { ok: false, reason: 'identity-unavailable' };
    if (!sameIdentity(a, pre)) return { ok: false, reason: 'changed-before-open' };
    const link = linkVerdict(a, o.singleLink);
    if (link !== null) return { ok: false, reason: link };
    const size = sizeVerdict(a, o.max);
    if (size !== null) return { ok: false, reason: size };
    if (a.size !== pre.size) return { ok: false, reason: 'changed-before-open' };

    const want = Number(a.size);
    const buf = new Uint8Array(want);
    let off = 0;
    while (off < want) {
      let n: number;
      try {
        n = ops.read(fd, buf, off, want - off, off);
      } catch {
        return { ok: false, reason: 'short-read' };
      }
      if (n <= 0) break;
      off += n;
    }
    if (off !== want) return { ok: false, reason: 'short-read' };

    let b: OpenedStats;
    try {
      b = ops.fstat(fd);
    } catch {
      return { ok: false, reason: 'identity-unavailable' };
    }
    if (!b.isFile() || !identityReadable(b) || !sameIdentity(a, b) || b.nlink !== a.nlink || b.size !== a.size || b.mtimeNs !== a.mtimeNs || b.ctimeNs !== a.ctimeNs) return { ok: false, reason: 'changed-during-read' };
    return { ok: true, bytes: buf, stats: a };
  } finally {
    try {
      ops.close(fd);
    } catch {
      // closing a read-only descriptor changes nothing; the verdict above stands
    }
  }
}

/** Wraps ops so that every call is recorded (tests); content is never recorded. */
export function recordingOps(ops: OpenedFileOps, log: string[]): OpenedFileOps {
  return {
    lstat: (p) => {
      log.push(`lstat ${p}`);
      return ops.lstat(p);
    },
    openRead: (p) => {
      log.push(`open ${p}`);
      return ops.openRead(p);
    },
    fstat: (fd) => {
      log.push('fstat');
      return ops.fstat(fd);
    },
    read: (fd, buf, offset, length, position) => {
      log.push('read');
      return ops.read(fd, buf, offset, length, position);
    },
    close: (fd) => {
      log.push('close');
      ops.close(fd);
    },
  };
}

/**
 * File-backed work-root journal store (Assignment 005B.3D, step S3.3;
 * proposal sections 6.2, 6.5, 15.3 T2, 22).
 *
 * Implements the JournalStore port of the S3.1 writer transaction
 * (creation.ts) on a real file at an injected location
 * (journal-location.ts). It is used only by a writer that holds the
 * exclusive writer lock; readiness never uses it (readiness reads through
 * the ordered guard in src/readiness/journal-evidence.ts and never writes).
 *
 * Guarantees, each enforced here and tested in test/s3/s18 to s20:
 *   - bootstrap: the anchor (%LOCALAPPDATA%) must already exist and is
 *     never created; Boardroom\ and state\ are created one at a time with a
 *     non-recursive mkdir, only when the store was constructed with
 *     mayCreateFolders (fixtures only), and each must be a plain folder
 *     afterwards; the journal file is created exclusively (wx);
 *   - production bootstrap (S4-2, 009B): with a JournalBootstrap the store
 *     never makes Boardroom\ itself (an ordinary mkdir there would inherit
 *     foreign read rights): the bootstrap creates it privately with the
 *     verified helper, and every folder is verified by it before anything
 *     is created beneath it, and the journal right after its creation;
 *   - contract J: the injected chain verdict (the probe's access lists in
 *     production) and, as the second detection, Node's lstat of every
 *     existing component (plain folder, not a link) and of the file
 *     (regular, not a link, one link, at most 1 MiB);
 *   - bounded reads (005B.3D.1, A-024-03): through the shared opened-file
 *     validation (opened-file.ts), the same rules readiness uses: the
 *     opened descriptor itself must be a regular file with one link,
 *     within MAX_JOURNAL_BYTES, the object lstat named (volume, file ID,
 *     creation time), read completely, and unchanged after the read; a
 *     journal over the bound is refused before any byte is read;
 *   - file identity: the identity read at T3 is pinned; every append opens
 *     the file again and refuses unless it is the same object, still has
 *     one link and still has exactly the size this writer expects
 *     (nothing else wrote to it);
 *   - ordered append and flush: one append write per record, bounded to
 *     one record line, then a flush (fsync; FlushFileBuffers on Windows)
 *     before the next append may start; a second append before the flush
 *     is refused;
 *   - explicit failures: every refusal throws an error with a fixed code;
 *     the transaction turns it into append-failed, flush-failed or
 *     bootstrap-failed and stops without retry.
 * Nothing here truncates, rewrites, renames, rotates, seals, repairs or
 * deletes the journal or a folder.
 */
import fs from 'node:fs';
import type { JournalStore } from './creation.ts';
import type { ContractJEvidence } from './journal.ts';
import type { JournalLocation } from './journal-location.ts';
import { MAX_JOURNAL_BYTES, MAX_RECORD_BYTES } from './journal-schema.ts';
import { type OpenedFileOps, type OpenedReadRefusal, readOpenedFile } from './opened-file.ts';

/** File operations the store uses (injected by fault tests; production uses node:fs). */
export interface JournalFsOps {
  lstat(p: string): fs.BigIntStats;
  mkdir(p: string): void;
  open(p: string, flags: number, mode?: number): number;
  fstat(fd: number): fs.BigIntStats;
  read(fd: number, buf: Uint8Array, offset: number, length: number, position: number): number;
  write(fd: number, buf: Uint8Array, offset: number, length: number): number;
  fsync(fd: number): void;
  close(fd: number): void;
}

export const NODE_JOURNAL_FS: JournalFsOps = {
  lstat: (p) => fs.lstatSync(p, { bigint: true }),
  mkdir: (p) => fs.mkdirSync(p), // never recursive
  open: (p, flags, mode) => fs.openSync(p, flags, mode),
  fstat: (fd) => fs.fstatSync(fd, { bigint: true }),
  read: (fd, buf, offset, length, position) => fs.readSync(fd, buf, offset, length, position),
  write: (fd, buf, offset, length) => fs.writeSync(fd, buf, offset, length),
  fsync: (fd) => fs.fsyncSync(fd),
  close: (fd) => fs.closeSync(fd),
};

const C = fs.constants;
/** O_NOFOLLOW where the platform has it (not on Windows; there the identity comparison covers a swapped link). */
const NOFOLLOW = C.O_NOFOLLOW ?? 0;
export const READ_FLAGS = C.O_RDONLY | NOFOLLOW;
export const CREATE_FLAGS = C.O_WRONLY | C.O_CREAT | C.O_EXCL | NOFOLLOW;
export const APPEND_FLAGS = C.O_WRONLY | C.O_APPEND | NOFOLLOW;

export type JournalStoreErrorCode =
  | 'anchor-missing'
  | 'state-folder-absent'
  | 'state-folder-not-plain'
  | 'journal-not-regular'
  | 'journal-hard-linked'
  | 'journal-link-count-unavailable'
  | 'journal-identity-unavailable'
  | 'journal-over-bound'
  | 'journal-open-failed'
  | 'journal-changed'
  | 'journal-short-read'
  | 'journal-not-read'
  | 'record-over-bound'
  | 'append-unflushed'
  | 'short-write'
  | 'nothing-to-flush';

export class JournalStoreError extends Error {
  readonly code: JournalStoreErrorCode;
  constructor(code: JournalStoreErrorCode) {
    super(`journal store: ${code}`);
    this.code = code;
  }
}

function errno(e: unknown): string {
  return (e as NodeJS.ErrnoException).code ?? 'error';
}

/**
 * The production bootstrap (app-folder.ts, 009B). Every call throws a coded
 * error on anything but full success; nothing is repaired or removed.
 */
export interface JournalBootstrap {
  /** Boardroom\ is absent: create it privately with the verified helper and verify it. */
  createApplicationFolder(): Promise<void>;
  /** Fresh verification of what exists, before (folders) or after (journal) the next creation. */
  verify(stage: 'application-folder' | 'state-folder' | 'journal'): Promise<void>;
}

export interface FileJournalStoreOptions {
  location: JournalLocation;
  /**
   * The chain's access-list verdict (contract J; the probe in production,
   * a fixture evaluator in tests). Called before every bootstrap step and
   * read, as the transaction requires.
   */
  chainVerdict: () => Promise<ContractJEvidence>;
  /** Creates Boardroom\ and state\ when absent. False by default: no folder is ever created. */
  mayCreateFolders?: boolean;
  /** Production only (009B); replaces mayCreateFolders. */
  bootstrap?: JournalBootstrap;
  fsOps?: JournalFsOps;
}

/** Opened-file refusals as store error codes (absent is not an error: the journal does not exist). */
const STORE_CODE: Record<Exclude<OpenedReadRefusal, 'absent'>, JournalStoreErrorCode> = {
  'not-regular': 'journal-not-regular',
  'identity-unavailable': 'journal-identity-unavailable',
  'link-count-unavailable': 'journal-link-count-unavailable',
  'hard-linked': 'journal-hard-linked',
  'over-bound': 'journal-over-bound',
  'open-failed': 'journal-open-failed',
  'changed-before-open': 'journal-changed',
  'changed-during-read': 'journal-changed',
  'short-read': 'journal-short-read',
};

export class FileJournalStore implements JournalStore {
  private readonly loc: JournalLocation;
  private readonly fsx: JournalFsOps;
  private readonly chainVerdict: () => Promise<ContractJEvidence>;
  private readonly mayCreateFolders: boolean;
  private readonly bootstrap: JournalBootstrap | null;
  private pinned: { dev: bigint; ino: bigint; birthtimeNs: bigint } | null = null;
  private expectedSize = 0n;
  private fd: number | null = null;
  /** Every file-system operation, in order (for ordering tests; never contains content). */
  readonly log: string[] = [];

  constructor(o: FileJournalStoreOptions) {
    this.loc = o.location;
    this.fsx = o.fsOps ?? NODE_JOURNAL_FS;
    this.chainVerdict = o.chainVerdict;
    this.mayCreateFolders = o.mayCreateFolders === true;
    this.bootstrap = o.bootstrap ?? null;
  }

  private lstatOrNull(p: string): fs.BigIntStats | null {
    this.log.push(`lstat ${p}`);
    try {
      return this.fsx.lstat(p);
    } catch (e) {
      if (errno(e) === 'ENOENT' || errno(e) === 'ENOTDIR') return null;
      throw e;
    }
  }

  /** Contract J: the chain verdict, then Node's second detection on every existing component and the file. */
  async contractJ(): Promise<ContractJEvidence> {
    const v = await this.chainVerdict();
    if (v.status !== 'holds') return v;
    let missing = false;
    for (const c of [this.loc.anchor, ...this.loc.folders]) {
      if (missing) break;
      let st: fs.BigIntStats | null;
      try {
        st = this.lstatOrNull(c);
      } catch {
        return { status: 'uncertain', reason: 'probe-unavailable' };
      }
      if (st === null) {
        if (c === this.loc.anchor) return { status: 'uncertain', reason: 'probe-unavailable' };
        missing = true;
        continue;
      }
      if (st.isSymbolicLink()) return { status: 'fails', reason: 'reparse-point' };
      if (!st.isDirectory()) return { status: 'fails', reason: 'not-regular-file' };
    }
    if (missing) return { status: 'holds' };
    let f: fs.BigIntStats | null;
    try {
      f = this.lstatOrNull(this.loc.file);
    } catch {
      return { status: 'uncertain', reason: 'probe-unavailable' };
    }
    if (f === null) return { status: 'holds' };
    if (f.isSymbolicLink()) return { status: 'fails', reason: 'reparse-point' };
    if (!f.isFile()) return { status: 'fails', reason: 'not-regular-file' };
    if (f.nlink !== 1n) return { status: 'fails', reason: 'hard-link' };
    if (f.size > BigInt(MAX_JOURNAL_BYTES)) return { status: 'fails', reason: 'oversize' };
    return { status: 'holds' };
  }

  /** T2: Boardroom\ and state\, each non-recursively, only when allowed. The anchor is never created. */
  async ensureFolders(): Promise<void> {
    const a = this.lstatOrNull(this.loc.anchor);
    if (a === null || a.isSymbolicLink() || !a.isDirectory()) throw new JournalStoreError('anchor-missing');
    if (this.bootstrap !== null) return this.ensureFoldersVerified(this.bootstrap);
    for (const dir of this.loc.folders) {
      let st = this.lstatOrNull(dir);
      if (st === null) {
        if (!this.mayCreateFolders) throw new JournalStoreError('state-folder-absent');
        this.log.push(`mkdir ${dir}`);
        try {
          this.fsx.mkdir(dir);
        } catch (e) {
          if (errno(e) !== 'EEXIST') throw e;
        }
        st = this.lstatOrNull(dir);
      }
      if (st === null || st.isSymbolicLink() || !st.isDirectory()) throw new JournalStoreError('state-folder-not-plain');
    }
  }

  /** Production (009B): Boardroom\ only through the helper; state\ by mkdir only beneath a verified private Boardroom\. */
  private async ensureFoldersVerified(b: JournalBootstrap): Promise<void> {
    const [app, state] = this.loc.folders;
    const plain = (dir: string): boolean => {
      const st = this.lstatOrNull(dir);
      if (st === null) return false;
      if (st.isSymbolicLink() || !st.isDirectory()) throw new JournalStoreError('state-folder-not-plain');
      return true;
    };
    if (!plain(app!)) {
      this.log.push(`helper-create ${app}`);
      await b.createApplicationFolder();
      if (!plain(app!)) throw new JournalStoreError('state-folder-absent');
    }
    await b.verify('application-folder');
    if (!plain(state!)) {
      this.log.push(`mkdir ${state}`);
      this.fsx.mkdir(state!); // EEXIST (it appeared meanwhile) stops the bootstrap
      if (!plain(state!)) throw new JournalStoreError('state-folder-absent');
    }
    await b.verify('state-folder');
  }

  /** The store's file operations as the shared opened-file validation needs them (every call logged). */
  private openedOps(): OpenedFileOps {
    return {
      lstat: (p) => {
        this.log.push(`lstat ${p}`);
        return this.fsx.lstat(p);
      },
      openRead: (p) => {
        this.log.push(`open-read ${p}`);
        return this.fsx.open(p, READ_FLAGS);
      },
      fstat: (fd) => {
        this.log.push('fstat');
        return this.fsx.fstat(fd);
      },
      read: (fd, buf, offset, length, position) => {
        this.log.push('read');
        return this.fsx.read(fd, buf, offset, length, position);
      },
      close: (fd) => {
        this.log.push('close');
        this.fsx.close(fd);
      },
    };
  }

  /**
   * T3: bounded, identity-checked read of the whole journal; null when it
   * does not exist. Pins the opened file's identity and size (A-024-03).
   */
  async read(): Promise<Uint8Array | null> {
    const r = readOpenedFile(this.openedOps(), this.loc.file, { max: MAX_JOURNAL_BYTES, singleLink: true });
    if (!r.ok) {
      this.pinned = null;
      if (r.reason === 'absent') return null;
      throw new JournalStoreError(STORE_CODE[r.reason]);
    }
    this.pinned = { dev: r.stats.dev, ino: r.stats.ino, birthtimeNs: r.stats.birthtimeNs };
    this.expectedSize = r.stats.size;
    return r.bytes;
  }

  /** T2: the empty journal, created exclusively; flushed before it is used. */
  async createExclusive(): Promise<void> {
    if (this.bootstrap !== null) await this.bootstrap.verify('state-folder');
    this.log.push(`create ${this.loc.file}`);
    const fd = this.fsx.open(this.loc.file, CREATE_FLAGS, 0o600);
    try {
      this.fsx.fsync(fd);
    } finally {
      this.fsx.close(fd);
    }
    if (this.bootstrap !== null) await this.bootstrap.verify('journal');
  }

  /** One append write of one record line, to the pinned file only. */
  async append(bytes: Uint8Array): Promise<void> {
    if (this.pinned === null) throw new JournalStoreError('journal-not-read');
    if (this.fd !== null) throw new JournalStoreError('append-unflushed');
    if (bytes.length === 0 || bytes.length > MAX_RECORD_BYTES + 1) throw new JournalStoreError('record-over-bound');
    this.log.push(`open-append ${this.loc.file}`);
    const fd = this.fsx.open(this.loc.file, APPEND_FLAGS);
    try {
      const fst = this.fsx.fstat(fd);
      if (fst.dev !== this.pinned.dev || fst.ino !== this.pinned.ino || fst.birthtimeNs !== this.pinned.birthtimeNs || !fst.isFile()) throw new JournalStoreError('journal-changed');
      if (fst.nlink !== 1n) throw new JournalStoreError('journal-hard-linked');
      if (fst.size !== this.expectedSize) throw new JournalStoreError('journal-changed');
      let off = 0;
      while (off < bytes.length) {
        const n = this.fsx.write(fd, bytes, off, bytes.length - off);
        if (n <= 0) throw new JournalStoreError('short-write');
        off += n;
      }
      this.log.push(`write ${bytes.length}`);
    } catch (e) {
      this.fsx.close(fd);
      throw e;
    }
    this.expectedSize += BigInt(bytes.length);
    this.fd = fd;
  }

  /** Flush of the last append, then close. A failed flush is reported, never retried. */
  async flush(): Promise<void> {
    const fd = this.fd;
    if (fd === null) throw new JournalStoreError('nothing-to-flush');
    this.fd = null;
    this.log.push('fsync');
    try {
      this.fsx.fsync(fd);
    } finally {
      this.fsx.close(fd);
    }
  }

  /** Releases an open descriptor after a stopped transaction (no write, no flush). */
  close(): void {
    if (this.fd !== null) {
      try {
        this.fsx.close(this.fd);
      } finally {
        this.fd = null;
      }
    }
  }
}

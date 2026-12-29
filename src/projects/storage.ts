/**
 * Private storage of projects (Assignment 016C; specification 0.4, SNP-7,
 * SEC-10; ADR-015):
 *
 *   %LOCALAPPDATA%\Boardroom\projects\<project number>\snapshots.sqlite
 *
 * Each project has its own folder and its own database file. Folders and file
 * are created once, exclusively, below the existing private Boardroom folder,
 * and recorded with their identity (storage-record.ts). The rules are those of
 * the provider homes (src/readiness/home-init.ts): the chain of folders passes
 * contract J, the Boardroom folder contract A, and every object of a project
 * must be plain by both detections, be the recorded one, and have exactly the
 * inherited private permissions. Whatever is unknown, replaced or different is
 * refused; nothing is adopted, repaired, renamed or overwritten, and no
 * permission is changed.
 *
 * Removal takes only recorded objects with their recorded identity, one by one
 * (the database file, then its empty folder), never a list of what is there.
 *
 * The Boardroom folder itself is a precondition: it is created only by the
 * work-root creation (npm run workroot).
 *
 * Remaining limit: a folder cannot be held while something is created in it.
 * A change between a check and the next step is found by the next check. The
 * private permissions leave that window only to the user's own programs,
 * SYSTEM and Administrators.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EnvView } from '../readiness/env-access.ts';
import { buildProbeTree, FsGuard, NATIVE_VERIFIED_BYTES_IO, type ProbeTarget, readVerifiedBytes } from '../readiness/fs-guard.ts';
import { type HomeWriteIo, NODE_HOME_WRITE_IO } from '../readiness/home-init.ts';
import { evaluateInheritedFile } from '../readiness/inherited-file.ts';
import { evaluateContractJ } from '../readiness/journal-evidence.ts';
import type { MetadataProbe } from '../readiness/metadata-probe.ts';
import { evaluateContractA, evaluateInheritedContract } from '../readiness/sddl.ts';
import { fileIdentityFromStats, type IdentityStats } from '../workroot/file-identity.ts';
import { type JournalLocation, productionJournalLocation } from '../workroot/journal-location.ts';
import { type FileIdentity, identityEquals, sha256Hex } from '../workroot/journal-schema.ts';
import { acquireBounded, type LockProvider, productionWriterLock } from '../workroot/writer-lock.ts';
import { createdLine, databaseKey, intentLine, MAX_RECORD_BYTES, parseStorageRecord, PROJECT_ID, PROJECTS_FOLDER, PROJECTS_RECORD_FILE, removedLine, SNAPSHOT_DATABASE, startLine, type StorageRecord } from './storage-record.ts';

/** Fixed sentences without a path, a name found on disk or an account. */
export const STORAGE_PROBLEMS = {
  'windows-only': 'Projects need the private storage that Boardroom sets up on Windows. It is not available on this system.',
  'no-private-folder': "Boardroom's private folder does not exist yet. It is created once, together with the work folder (npm run workroot).",
  'private-folder-refused': "Boardroom's private folder, or a folder above it, did not pass the check of its permissions and links. Nothing was read or written there.",
  'check-unavailable': 'Windows did not answer the check of the private storage. Try again.',
  elevated: 'This window runs as administrator. Close Boardroom and start it in a normal window.',
  'record-damaged': 'The record of project storage is damaged. It is left as it is, and no project is opened.',
  'unknown-entry': 'The projects folder holds something that Boardroom did not create. No project is opened until that is explained.',
  'not-recorded': 'The storage of this project was not created by Boardroom. It is not used.',
  missing: 'The storage of this project no longer exists. Its snapshots are lost; the project can be deleted.',
  replaced: 'The storage of this project was replaced by something else. It is not used.',
  'permissions-differ': 'The storage of this project no longer has the private permissions. It is not used and not repaired.',
  'link-found': 'The storage of this project is a link or another special entry. It is not used.',
  busy: 'Another Boardroom is setting up its storage. Try again in a moment.',
  'write-failed': 'The private storage could not be written completely. What exists stays as it is.',
} as const;
export type StorageCode = keyof typeof STORAGE_PROBLEMS;

export class StorageRefusal extends Error {
  readonly code: StorageCode;
  /** Fixed or numeric detail, never a name or path. */
  readonly detail: string | null;
  constructor(code: StorageCode, detail: string | null = null) {
    super(`project storage: ${code}`);
    this.code = code;
    this.detail = detail;
  }
}

export interface StorageOptions {
  platform: NodeJS.Platform;
  env: EnvView;
  homeDir: string;
  probe: MetadataProbe;
  /** Tests only. */
  hooks?: {
    realpath?: (p: string) => string;
    lock?: (userSidDigest: string) => LockProvider;
    write?: HomeWriteIo;
    /** Called before every change, with its name. */
    before?: (step: string) => void;
  };
}

interface Seen {
  loc: JournalLocation;
  app: string;
  appIdentity: FileIdentity;
  userSidDigest: string;
  record: { content: StorageRecord; identity: FileIdentity; bytes: Buffer } | null;
}

type Pending = { key: string; identity: FileIdentity } | null;

export interface ProjectStorage {
  /** Null when projects can be used here, else the reason. Read-only. */
  problem(): Promise<StorageRefusal | null>;
  /** Creates folder and empty database file; returns the file. */
  create(projectId: string): Promise<string>;
  /** Checks a project's storage and returns its database file. Read-only. */
  verify(projectId: string): Promise<string>;
  /** The checked file is still the same object. Cheap; between two uses. */
  same(projectId: string): boolean;
  /** Removes the recorded storage. Can be repeated after an interruption. */
  remove(projectId: string): Promise<void>;
}

export function createProjectStorage(o: StorageOptions): ProjectStorage {
  const hooks = o.hooks ?? {};
  const write = hooks.write ?? NODE_HOME_WRITE_IO;
  const before = hooks.before ?? (() => undefined);
  const known = new Map<string, { file: string; identity: FileIdentity }>();

  const locate = (): JournalLocation => {
    if (o.platform !== 'win32') throw new StorageRefusal('windows-only');
    const l = productionJournalLocation(o.platform, (n) => o.env.get(n), o.homeDir);
    if (!l.ok) throw new StorageRefusal('private-folder-refused', l.reason);
    return l.location;
  };
  const pathOf = (app: string, key: string): string => (key === PROJECTS_FOLDER ? path.join(app, PROJECTS_FOLDER) : path.join(app, PROJECTS_FOLDER, ...key.split('/')));
  const lstat = (p: string): fs.BigIntStats | null => {
    try {
      return fs.lstatSync(p, { bigint: true });
    } catch (e) {
      if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return null;
      throw new StorageRefusal('check-unavailable', (e as NodeJS.ErrnoException).code ?? 'error');
    }
  };

  /**
   * One complete fresh check: the chain, the Boardroom folder, the record, the projects folder and, when given, one project.
   * `gone`: objects of that project may be missing (an interrupted removal).
   */
  const observe = async (projectId: string | null, opts: { pending?: Pending; gone?: boolean } = {}): Promise<Seen> => {
    const loc = locate();
    const app = loc.folders[0]!;
    const base = { api: loc.api, caseInsensitive: loc.caseInsensitive };
    const recordFile = path.join(app, PROJECTS_RECORD_FILE);
    const targets: ProbeTarget[] = [
      { ...base, path: loc.file, acl: 'chain', fileAcl: true },
      { ...base, path: recordFile, acl: 'none', fileAcl: true },
      { ...base, path: pathOf(app, PROJECTS_FOLDER), acl: 'leaf' },
      ...(projectId === null ? [] : [{ ...base, path: pathOf(app, projectId), acl: 'leaf' as const }, { ...base, path: pathOf(app, databaseKey(projectId)), acl: 'none' as const, fileAcl: true }]),
    ];
    const nodes = buildProbeTree(targets);
    const answer = o.probe.available ? ((await o.probe.probe([], { nodes, volumeRoot: null })).security ?? null) : null;
    if (answer === null || answer.token === null) throw new StorageRefusal('check-unavailable');
    const token = answer.token;
    if (token.elevated) throw new StorageRefusal('elevated');
    const guard = new FsGuard({ ...base, lstat: (p) => fs.lstatSync(p), probe: { nodes, result: answer } });

    const j = evaluateContractJ(loc, guard, token);
    if (j.evidence.status !== 'holds') throw new StorageRefusal('private-folder-refused', j.evidence.reason);
    const appState = guard.dir(app).state;
    if (appState === 'absent') throw new StorageRefusal('no-private-folder');
    if (appState !== 'directory') throw new StorageRefusal('private-folder-refused', appState);
    if (evaluateContractA(guard.dir(app).probe?.sddl ?? null, { token }).outcome !== 'MET') throw new StorageRefusal('private-folder-refused', 'permissions');
    let real: string;
    try {
      real = (hooks.realpath ?? fs.realpathSync.native)(app);
    } catch {
      throw new StorageRefusal('check-unavailable');
    }
    if (real.toLowerCase() !== app.toLowerCase()) throw new StorageRefusal('private-folder-refused', 'path-not-final');
    const appIdentity = fileIdentityFromStats(lstat(app)!);

    const plain = (p: string, type: 'directory' | 'file'): boolean => {
      const v = type === 'directory' ? guard.dir(p) : guard.leaf(p);
      if (v.state === 'absent') return false;
      if (v.state === type) return true;
      throw new StorageRefusal(v.state === 'link' || v.state === 'reparse-point' ? 'link-found' : v.state === 'directory' || v.state === 'not-a-directory' ? 'replaced' : 'check-unavailable');
    };
    const inherited = (p: string, type: 'directory' | 'file'): void => {
      const sddl = (type === 'directory' ? guard.dir(p) : guard.leaf(p)).probe?.sddl ?? null;
      const verdict = type === 'directory' ? evaluateInheritedContract('C', sddl, { token }).outcome : evaluateInheritedFile(sddl, { token });
      if (verdict !== 'MET') throw new StorageRefusal(verdict === 'NOT_MET' ? 'permissions-differ' : 'check-unavailable');
    };

    let record: Seen['record'] = null;
    if (plain(recordFile, 'file')) {
      inherited(recordFile, 'file');
      const r = readVerifiedBytes(guard, recordFile, MAX_RECORD_BYTES, NATIVE_VERIFIED_BYTES_IO, { singleLink: true });
      const content = r.bytes === null ? null : parseStorageRecord(r.bytes);
      if (content === null || !identityEquals(content.appFolder, appIdentity)) throw new StorageRefusal('record-damaged');
      record = { content, identity: fileIdentityFromStats(r.stats as IdentityStats), bytes: Buffer.from(r.bytes!) };
    }
    const seen: Seen = { loc, app, appIdentity, userSidDigest: sha256Hex(token.userSid), record };
    const created = new Map(record?.content.created);
    if (opts.pending != null) created.set(opts.pending.key, opts.pending.identity);

    /** The recorded object, plain, unchanged and private. False: neither recorded nor present. */
    const check = (key: string, type: 'directory' | 'file', gone = false): boolean => {
      const p = pathOf(app, key);
      const want = created.get(key);
      if (!plain(p, type)) {
        if (want === undefined || gone) return false;
        throw new StorageRefusal('missing');
      }
      if (want === undefined) throw new StorageRefusal('not-recorded');
      const st = lstat(p);
      if (st === null || !identityEquals(fileIdentityFromStats(st), want)) throw new StorageRefusal('replaced');
      if (type === 'file' && st.nlink !== 1n) throw new StorageRefusal('replaced', 'second-name');
      inherited(p, type);
      return true;
    };
    if (check(PROJECTS_FOLDER, 'directory')) {
      const foreign = fs.readdirSync(pathOf(app, PROJECTS_FOLDER)).filter((e) => !created.has(e) && !(record?.content.announced.has(e) ?? false)).length;
      if (foreign > 0) throw new StorageRefusal('unknown-entry', String(foreign));
      if (projectId !== null && check(projectId, 'directory', opts.gone)) {
        const extra = fs.readdirSync(pathOf(app, projectId)).filter((e) => e !== SNAPSHOT_DATABASE && e !== `${SNAPSHOT_DATABASE}-journal`).length;
        if (extra > 0) throw new StorageRefusal('unknown-entry', String(extra));
        check(databaseKey(projectId), 'file', opts.gone);
      }
    }
    return seen;
  };

  const locked = async <T>(f: (first: Seen) => Promise<T>): Promise<T> => {
    const first = await observe(null);
    const lock = await acquireBounded((hooks.lock ?? ((d: string) => productionWriterLock(o.platform, d)))(first.userSidDigest), (ms) => new Promise((r) => setTimeout(r, ms)));
    if (lock.kind !== 'held') throw new StorageRefusal('busy', lock.kind);
    try {
      return await f(await observe(null));
    } finally {
      await lock.release();
    }
  };
  /** Adds one line to the record that was just checked; the opened file must still be that record, with that size. */
  const append = (s: Seen, line: (seq: number) => string): Seen => {
    const r = s.record;
    if (r === null) throw new StorageRefusal('record-damaged');
    const bytes = Buffer.from(line(r.content.lines), 'utf8');
    const next = Buffer.concat([r.bytes, bytes]);
    if (next.length > MAX_RECORD_BYTES) throw new StorageRefusal('write-failed', 'record-full');
    // Never writes a line that its own reader would refuse.
    const content = parseStorageRecord(next);
    if (content === null) throw new StorageRefusal('not-recorded', 'line-refused');
    try {
      write.append(path.join(s.app, PROJECTS_RECORD_FILE), bytes, (st) => {
        if (!identityEquals(fileIdentityFromStats(st), r.identity) || Number(st.size) !== r.bytes.length || st.nlink !== 1n) throw new StorageRefusal('record-damaged', 'changed');
      });
    } catch (e) {
      throw e instanceof StorageRefusal ? e : new StorageRefusal('write-failed', (e as NodeJS.ErrnoException).code ?? 'error');
    }
    return { ...s, record: { ...r, bytes: next, content } };
  };
  /** Creates one object exclusively, checks everything again and then writes its line. */
  const make = async (s: Seen, projectId: string | null, key: string, type: 'directory' | 'file'): Promise<Seen> => {
    before(`create ${type}`);
    const p = pathOf(s.app, key);
    let identity: FileIdentity;
    try {
      if (type === 'file') identity = fileIdentityFromStats(write.createFile(p, new Uint8Array(0)));
      else {
        write.mkdir(p);
        identity = fileIdentityFromStats(fs.lstatSync(p, { bigint: true }));
      }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? 'error';
      throw new StorageRefusal(code === 'EEXIST' ? 'not-recorded' : 'write-failed', code);
    }
    const now = await observe(projectId, { pending: { key, identity } });
    before('record');
    return append(now, (seq) => createdLine(seq, key, identity));
  };
  const remember = (s: Seen, projectId: string): string => {
    const file = pathOf(s.app, databaseKey(projectId));
    known.set(projectId, { file, identity: s.record!.content.created.get(databaseKey(projectId))! });
    return file;
  };
  const requireId = (projectId: string): void => {
    if (!PROJECT_ID.test(projectId)) throw new Error('invalid project number');
  };

  return {
    problem: async () => {
      try {
        await observe(null);
        return null;
      } catch (e) {
        if (e instanceof StorageRefusal) return e;
        throw e;
      }
    },
    create: (projectId) => {
      requireId(projectId);
      return locked(async (first) => {
        let s = first;
        if (s.record === null) {
          before('create record');
          try {
            write.createFile(path.join(s.app, PROJECTS_RECORD_FILE), Buffer.from(startLine(s.appIdentity), 'utf8'));
          } catch (e) {
            throw new StorageRefusal('write-failed', (e as NodeJS.ErrnoException).code ?? 'error');
          }
          s = await observe(null);
        }
        if (!s.record!.content.created.has(PROJECTS_FOLDER)) s = await make(s, null, PROJECTS_FOLDER, 'directory');
        before('record');
        s = append(s, (seq) => intentLine(seq, projectId));
        s = await make(s, projectId, projectId, 'directory');
        await make(s, projectId, databaseKey(projectId), 'file');
        return remember(await observe(projectId), projectId);
      });
    },
    verify: async (projectId) => {
      requireId(projectId);
      known.delete(projectId);
      const s = await observe(projectId);
      const c = s.record?.content.created;
      if (c === undefined || !c.has(databaseKey(projectId))) throw new StorageRefusal(s.record?.content.announced.has(projectId) ? 'missing' : 'not-recorded');
      return remember(s, projectId);
    },
    same: (projectId) => {
      const k = known.get(projectId);
      const st = k === undefined ? null : lstat(k.file);
      return st !== null && st.isFile() && st.nlink === 1n && identityEquals(fileIdentityFromStats(st), k!.identity);
    },
    remove: (projectId) => {
      requireId(projectId);
      known.delete(projectId);
      return locked(async () => {
        let s = await observe(projectId, { gone: true });
        const drop = async (key: string, type: 'directory' | 'file'): Promise<void> => {
          const want = s.record?.content.created.get(key);
          if (want === undefined) return;
          const p = pathOf(s.app, key);
          const st = lstat(p);
          if (st !== null) {
            if (!identityEquals(fileIdentityFromStats(st), want) || (type === 'file' ? !st.isFile() || st.nlink !== 1n : !st.isDirectory())) throw new StorageRefusal('replaced');
            before(`remove ${type}`);
            try {
              if (type === 'file') fs.unlinkSync(p);
              else fs.rmdirSync(p);
            } catch (e) {
              throw new StorageRefusal('write-failed', (e as NodeJS.ErrnoException).code ?? 'error');
            }
          }
          before('record');
          s = append(s, (seq) => removedLine(seq, key));
        };
        // SQLite's own journal of an interrupted change belongs to the recorded database and goes with it.
        if (s.record?.content.created.has(projectId) === true && s.record.content.created.has(databaseKey(projectId))) {
          const jp = `${pathOf(s.app, databaseKey(projectId))}-journal`;
          const st = lstat(jp);
          if (st !== null) {
            if (!st.isFile() || st.nlink !== 1n) throw new StorageRefusal('link-found');
            fs.unlinkSync(jp);
          }
        }
        await drop(databaseKey(projectId), 'file');
        await drop(projectId, 'directory');
      });
    },
  };
}

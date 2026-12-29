/**
 * The snapshots of one project, in that project's own database file
 * (Assignment 016C; specification 0.4, SNP-1, SNP-6 to SNP-12; ADR-015).
 *
 * The caller has checked the file (storage.ts). Text is stored once for each
 * different content, under its SHA-256, and every block is checked against it
 * whenever it is read. A snapshot is written as "capturing" and becomes
 * "ready" in one last change that also compares its counts; the database
 * itself refuses any later change of it. "capturing" and "deleting" snapshots
 * are never offered and are removed the next time the project is opened.
 *
 * Paths in here are names in a table. No operation of this module reaches a
 * source folder, and none writes project text into another file.
 */
import { DatabaseSync } from 'node:sqlite';
import { sha256Hex } from '../workroot/journal-schema.ts';
import type { StoredFile, TextHit } from './api-types.ts';
import { byPath, type FileFact, identityOf, type LeftOut, pacer } from './inspect.ts';
import { RULES_VERSION, type ScopeSettings } from './rules.ts';
import { screenText, type WithheldLine } from './screening.ts';

export const STORE_VERSION = 1;

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE snapshots (
  number      INTEGER PRIMARY KEY,
  state       TEXT NOT NULL CHECK (state IN ('capturing', 'ready', 'deleting')),
  made_at     TEXT NOT NULL,
  used_at     TEXT NOT NULL,
  source      TEXT NOT NULL,
  rules       INTEGER NOT NULL,
  settings    TEXT NOT NULL,
  identity    TEXT NOT NULL CHECK (length(identity) = 64),
  digest      TEXT NOT NULL CHECK (length(digest) = 64),
  files       INTEGER NOT NULL,
  text_bytes  INTEGER NOT NULL,
  listed      INTEGER NOT NULL,
  withheld    INTEGER NOT NULL,
  CHECK (state <> 'ready' OR listed >= files)
) STRICT;
CREATE UNIQUE INDEX one_capture ON snapshots(state) WHERE state = 'capturing';
CREATE TABLE blobs (hash TEXT PRIMARY KEY CHECK (length(hash) = 64), content BLOB NOT NULL) STRICT, WITHOUT ROWID;
CREATE TABLE files (
  number   INTEGER NOT NULL REFERENCES snapshots(number),
  path     TEXT NOT NULL,
  size     INTEGER NOT NULL,
  lines    INTEGER NOT NULL,
  hash     TEXT NOT NULL REFERENCES blobs(hash),
  withheld TEXT,
  PRIMARY KEY (number, path)
) STRICT, WITHOUT ROWID;
CREATE INDEX files_by_hash ON files(hash);
CREATE TABLE left_out (
  number INTEGER NOT NULL REFERENCES snapshots(number),
  seq    INTEGER NOT NULL,
  path   TEXT NOT NULL,
  kind   TEXT NOT NULL CHECK (kind IN ('dir', 'file')),
  reason TEXT NOT NULL,
  PRIMARY KEY (number, seq)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER snapshots_begin BEFORE INSERT ON snapshots WHEN NEW.state <> 'capturing'
BEGIN SELECT RAISE(ABORT, 'a snapshot begins as capturing'); END;
CREATE TRIGGER snapshots_fixed BEFORE UPDATE OF number, made_at, source, rules, settings, identity, digest, files, text_bytes, listed, withheld ON snapshots
BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER snapshots_state BEFORE UPDATE OF state ON snapshots
WHEN NOT (OLD.state = 'capturing' AND NEW.state IN ('ready', 'deleting') OR OLD.state = 'ready' AND NEW.state = 'deleting')
BEGIN SELECT RAISE(ABORT, 'not a step of a snapshot'); END;
CREATE TRIGGER snapshots_complete BEFORE UPDATE OF state ON snapshots
WHEN NEW.state = 'ready' AND (
  (SELECT COUNT(*) FROM files f WHERE f.number = NEW.number) <> NEW.files
  OR (SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.number = NEW.number) <> NEW.text_bytes
  OR (SELECT COUNT(*) FROM left_out l WHERE l.number = NEW.number) + NEW.files <> NEW.listed)
BEGIN SELECT RAISE(ABORT, 'the snapshot is not complete'); END;
CREATE TRIGGER snapshots_removed BEFORE DELETE ON snapshots WHEN OLD.state <> 'deleting'
BEGIN SELECT RAISE(ABORT, 'only a snapshot being deleted is removed'); END;

CREATE TRIGGER files_add BEFORE INSERT ON files WHEN COALESCE((SELECT state FROM snapshots s WHERE s.number = NEW.number), '') <> 'capturing'
BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER files_fixed BEFORE UPDATE ON files BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER files_removed BEFORE DELETE ON files WHEN COALESCE((SELECT state FROM snapshots s WHERE s.number = OLD.number), '') <> 'deleting'
BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER left_out_add BEFORE INSERT ON left_out WHEN COALESCE((SELECT state FROM snapshots s WHERE s.number = NEW.number), '') <> 'capturing'
BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER left_out_fixed BEFORE UPDATE ON left_out BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER left_out_removed BEFORE DELETE ON left_out WHEN COALESCE((SELECT state FROM snapshots s WHERE s.number = OLD.number), '') <> 'deleting'
BEGIN SELECT RAISE(ABORT, 'a snapshot never changes'); END;
CREATE TRIGGER blobs_fixed BEFORE UPDATE ON blobs BEGIN SELECT RAISE(ABORT, 'stored text never changes'); END;
`;

/** The store cannot be trusted any more: the project is blocked, nothing is repaired. */
export class StoreDamaged extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(`snapshot store damaged: ${detail}`);
    this.detail = detail;
  }
}

export interface SnapshotFacts {
  number: number;
  madeAt: string;
  usedAt: string;
  source: string;
  rules: number;
  settings: ScopeSettings;
  identity: string;
  files: number;
  textBytes: number;
  listed: number;
  withheld: number;
}

type Row = Record<string, unknown>;

/** SQLite's own signs of damage; everything else is an ordinary error. */
function damageOf(e: unknown): string | null {
  const c = (e as { errcode?: number } | null)?.errcode;
  if (c === undefined) return null;
  return [11, 26].includes(c & 0xff) ? `sqlite-${c & 0xff}` : null;
}

export class SnapshotStore {
  readonly #db: DatabaseSync;
  #index: { number: number; files: FileFact[]; leftOut: LeftOut[] } | null = null;

  private constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Opens a checked file. An empty one, just created, gets its tables. */
  static open(file: string, projectId: string, o: { create: boolean }): SnapshotStore {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(file, { allowExtension: false });
      // auto_vacuum must be chosen before the first table; deleted text is overwritten and the file gets smaller.
      if (o.create) db.exec('PRAGMA auto_vacuum = INCREMENTAL');
      db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY; PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 2000');
      const version = Number((db.prepare('PRAGMA user_version').get() as Row).user_version);
      const tables = Number((db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type = 'table'").get() as Row).n);
      if (version === 0 && tables === 0 && o.create) {
        db.exec('BEGIN IMMEDIATE');
        db.exec(SCHEMA);
        db.prepare("INSERT INTO meta (key, value) VALUES ('project', ?), ('next', '1')").run(projectId);
        db.exec(`PRAGMA user_version = ${STORE_VERSION}`);
        db.exec('COMMIT');
      } else if (version !== STORE_VERSION) throw new StoreDamaged(version > STORE_VERSION ? 'newer-form' : 'no-form');
      const owner = (db.prepare("SELECT value FROM meta WHERE key = 'project'").get() as Row | undefined)?.value;
      if (owner !== projectId) throw new StoreDamaged('other-project');
      const s = new SnapshotStore(db);
      s.list();
      return s;
    } catch (e) {
      try {
        db?.close();
      } catch {
        // The first problem is the one that counts.
      }
      if (e instanceof StoreDamaged) throw e;
      throw new StoreDamaged(damageOf(e) ?? 'not-readable');
    }
  }

  close(): void {
    this.#index = null;
    this.#db.close();
  }

  #run<T>(f: () => T): T {
    try {
      return f();
    } catch (e) {
      const d = damageOf(e);
      if (d !== null) throw new StoreDamaged(d);
      throw e;
    }
  }
  #change<T>(f: () => T): T {
    return this.#run(() => {
      this.#db.exec('BEGIN IMMEDIATE');
      try {
        const r = f();
        this.#db.exec('COMMIT');
        return r;
      } catch (e) {
        if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
        throw e;
      }
    });
  }

  #facts(r: Row): SnapshotFacts {
    return {
      number: Number(r.number), madeAt: String(r.made_at), usedAt: String(r.used_at), source: String(r.source), rules: Number(r.rules), settings: JSON.parse(String(r.settings)) as ScopeSettings,
      identity: String(r.identity), files: Number(r.files), textBytes: Number(r.text_bytes), listed: Number(r.listed), withheld: Number(r.withheld),
    };
  }
  /** Usable snapshots, newest first. */
  list(): SnapshotFacts[] {
    return this.#run(() => (this.#db.prepare("SELECT * FROM snapshots WHERE state = 'ready' ORDER BY number DESC").all() as Row[]).map((r) => this.#facts(r)));
  }
  get(number: number): SnapshotFacts | null {
    const r = this.#run(() => this.#db.prepare("SELECT * FROM snapshots WHERE number = ? AND state = 'ready'").get(number)) as Row | undefined;
    return r === undefined ? null : this.#facts(r);
  }
  /** Snapshots that were never finished or whose deletion was interrupted. */
  unfinished(): number {
    return Number((this.#run(() => this.#db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE state <> 'ready'").get()) as Row).n);
  }

  /** Begins a snapshot with everything that was confirmed. Its number is never used again. */
  begin(f: { source: string; settings: ScopeSettings; identity: string; digest: string; files: number; textBytes: number; listed: number; withheld: number }, now: string): number {
    return this.#change(() => {
      const n = Number((this.#db.prepare("SELECT value FROM meta WHERE key = 'next'").get() as Row).value);
      this.#db.prepare("UPDATE meta SET value = ? WHERE key = 'next'").run(String(n + 1));
      this.#db
        .prepare("INSERT INTO snapshots (number, state, made_at, used_at, source, rules, settings, identity, digest, files, text_bytes, listed, withheld) VALUES (?, 'capturing', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(n, now, now, f.source, RULES_VERSION, JSON.stringify(f.settings), f.identity, f.digest, f.files, f.textBytes, f.listed, f.withheld);
      return n;
    });
  }
  add(number: number, batch: readonly { fact: FileFact; text: string }[]): void {
    this.#change(() => {
      const find = this.#db.prepare('SELECT content FROM blobs WHERE hash = ?');
      const blob = this.#db.prepare('INSERT INTO blobs (hash, content) VALUES (?, ?)');
      const file = this.#db.prepare('INSERT INTO files (number, path, size, lines, hash, withheld) VALUES (?, ?, ?, ?, ?, ?)');
      for (const { fact, text } of batch) {
        const bytes = Buffer.from(text, 'utf8');
        const old = find.get(fact.hash) as Row | undefined;
        if (old === undefined) blob.run(fact.hash, bytes);
        else if (!bytes.equals(old.content as Uint8Array)) throw new StoreDamaged('content');
        file.run(number, fact.path, fact.size, fact.lines, fact.hash, fact.withheld.length === 0 ? null : JSON.stringify(fact.withheld));
      }
    });
  }
  /** Adds what was left out and makes the snapshot usable, all in one change. */
  finish(number: number, leftOut: readonly LeftOut[]): void {
    this.#change(() => {
      const add = this.#db.prepare('INSERT INTO left_out (number, seq, path, kind, reason) VALUES (?, ?, ?, ?, ?)');
      leftOut.forEach((x, i) => add.run(number, i, x.path, x.kind, x.reason));
      this.#db.prepare("UPDATE snapshots SET state = 'ready' WHERE number = ? AND state = 'capturing'").run(number);
    });
  }

  /** Removes one snapshot's content for good, in small steps. Can be continued after an interruption. */
  async remove(number: number): Promise<void> {
    this.#index = null;
    this.#change(() => this.#db.prepare("UPDATE snapshots SET state = 'deleting' WHERE number = ? AND state <> 'deleting'").run(number));
    await this.clean();
  }
  /** Finishes interrupted captures and deletions; returns how many there were. */
  async clean(): Promise<number> {
    const pace = pacer();
    this.#change(() => this.#db.exec("UPDATE snapshots SET state = 'deleting' WHERE state = 'capturing'"));
    const list = this.#run(() => this.#db.prepare("SELECT number FROM snapshots WHERE state = 'deleting'").all()) as Row[];
    for (const { number } of list) {
      for (const table of ['files', 'left_out'] as const) {
        const key = table === 'files' ? 'path' : 'seq';
        const some = this.#db.prepare(`DELETE FROM ${table} WHERE number = ? AND ${key} IN (SELECT ${key} FROM ${table} WHERE number = ? LIMIT 500)`);
        while (Number(this.#change(() => some.run(Number(number), Number(number))).changes) > 0) await pace();
      }
      this.#change(() => this.#db.prepare('DELETE FROM snapshots WHERE number = ?').run(Number(number)));
    }
    if (list.length === 0) return 0;
    const free = this.#db.prepare('DELETE FROM blobs WHERE hash IN (SELECT b.hash FROM blobs b WHERE NOT EXISTS (SELECT 1 FROM files f WHERE f.hash = b.hash) LIMIT 50)');
    while (Number(this.#change(() => free.run()).changes) > 0) await pace();
    const pages = (): number => Number((this.#db.prepare('PRAGMA freelist_count').get() as Row).freelist_count);
    for (let n = pages(); n > 0; ) {
      this.#run(() => this.#db.prepare('PRAGMA incremental_vacuum(1000)').all());
      const left = pages();
      if (left >= n) break;
      n = left;
      await pace();
    }
    return list.length;
  }

  used(number: number, now: string): void {
    const s = this.get(number);
    if (s !== null && s.usedAt.slice(0, 10) !== now.slice(0, 10)) this.#change(() => this.#db.prepare('UPDATE snapshots SET used_at = ? WHERE number = ?').run(now, number));
  }

  /** The list of a usable snapshot, in order. */
  index(number: number): { files: FileFact[]; leftOut: LeftOut[] } {
    if (this.#index?.number === number) return this.#index;
    const files = byPath(
      (this.#run(() => this.#db.prepare('SELECT path, size, lines, hash, withheld FROM files WHERE number = ?').all(number)) as Row[]).map((r): FileFact => ({
        path: String(r.path), size: Number(r.size), lines: Number(r.lines), hash: String(r.hash), withheld: r.withheld === null ? [] : (JSON.parse(String(r.withheld)) as WithheldLine[]),
      })),
    );
    const leftOut = (this.#run(() => this.#db.prepare('SELECT path, kind, reason FROM left_out WHERE number = ? ORDER BY seq').all(number)) as Row[]).map((r) => ({ path: String(r.path), kind: r.kind, reason: r.reason }) as LeftOut);
    this.#index = { number, files, leftOut };
    return this.#index;
  }
  /** Does the stored list still give the snapshot's own number? */
  intact(s: SnapshotFacts): boolean {
    return s.rules !== RULES_VERSION || identityOf(s.source, s.settings, this.index(s.number).files) === s.identity;
  }

  /** Stored text after its check, and after a second screening with today's rules. */
  #text(hash: string): { text: string; lines: number; withheld: WithheldLine[] } {
    const r = this.#run(() => this.#db.prepare('SELECT content FROM blobs WHERE hash = ?').get(hash)) as Row | undefined;
    if (r === undefined || sha256Hex(r.content as Uint8Array) !== hash) throw new StoreDamaged('content');
    return screenText(Buffer.from(r.content as Uint8Array).toString('utf8'));
  }
  file(number: number, path: string): StoredFile | null {
    const f = this.index(number).files.find((x) => x.path === path);
    if (f === undefined) return null;
    const t = this.#text(f.hash);
    return { path, text: t.text, lines: t.lines, withheld: [...f.withheld, ...t.withheld].sort((a, b) => a.line - b.line) };
  }

  /** Finds text line by line in the order of the files. Stops at `max` hits and says so. */
  async search(number: number, words: string, o: { max: number; matchCase: boolean; cancelled: () => boolean }): Promise<{ hits: TextHit[]; more: boolean; files: number }> {
    const pace = pacer();
    const hits: TextHit[] = [];
    const want = o.matchCase ? words : words.toLowerCase();
    let files = 0;
    for (const f of this.index(number).files) {
      await pace();
      if (o.cancelled()) break;
      files++;
      const text = this.#text(f.hash).text;
      const seen = o.matchCase ? text : text.toLowerCase();
      if (!seen.includes(want)) continue;
      for (const [i, raw] of text.split('\n').entries()) {
        const line = raw.replace(/\r$/, '');
        const low = o.matchCase ? line : line.toLowerCase();
        const at = low.indexOf(want);
        if (at < 0) continue;
        if (hits.length === o.max) return { hits, more: true, files };
        // Lower case can change a length in rare languages; then the place in the line is only approximate.
        hits.push({ path: f.path, line: i + 1, before: line.slice(Math.max(0, at - 60), at), hit: line.slice(at, at + words.length), after: line.slice(at + words.length, at + words.length + 120) });
      }
    }
    return { hits, more: false, files };
  }
}

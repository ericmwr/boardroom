/**
 * SQLite access for the M1 application (Assignment 006A).
 *
 * Uses Node.js's built-in node:sqlite module (no new dependency). The caller
 * chooses the database path; tests use ':memory:' or a file in their own
 * temporary folder.
 */
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, type Migration } from './schema.ts';

export type Db = DatabaseSync;

export class SchemaTooNewError extends Error {}

/** Returns a ready connection or none: when anything fails after the opening, the file is released before the original error is passed on (A-073-01). */
export function openDatabase(location: string, migrations: readonly Migration[] = MIGRATIONS): Db {
  const db = new DatabaseSync(location);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    // DELETE journal mode keeps the database a single file between runs.
    db.exec('PRAGMA journal_mode = DELETE');
    db.exec('PRAGMA synchronous = FULL');
    db.exec('PRAGMA busy_timeout = 2000');
    migrate(db, migrations);
    return db;
  } catch (e) {
    try {
      db.close();
    } catch {
      // The first problem is the one that counts.
    }
    throw e;
  }
}

export function migrate(db: Db, migrations: readonly Migration[]): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const applied = new Map<number, string>();
  for (const row of db.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all()) {
    applied.set(Number(row.version), String(row.name));
  }
  const known = new Map(migrations.map((m) => [m.version, m]));
  for (const [version, name] of applied) {
    const m = known.get(version);
    if (m === undefined) throw new SchemaTooNewError(`database has migration ${version} (${name}) that this version of Boardroom does not know`);
    if (m.name !== name) throw new Error(`database migration ${version} is "${name}", expected "${m.name}"`);
  }
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (applied.has(m.version)) continue;
    transaction(db, () => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(m.version, m.name, new Date().toISOString());
    });
  }
}

/** Runs fn inside one IMMEDIATE transaction; rolls back on any exception. Not re-entrant. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try {
      // SQLite ends the transaction itself after some errors; a second ROLLBACK would then hide the cause (A-073-01).
      if (db.isTransaction) db.exec('ROLLBACK');
    } catch {
      // The first problem is the one that counts.
    }
    throw e;
  }
}

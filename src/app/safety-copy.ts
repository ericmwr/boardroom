/**
 * A checked copy of the database before its form is updated (Assignment 016C).
 *
 * An update of the form cannot be taken back by an older Boardroom: it refuses
 * a newer database instead of damaging it. So before the first new migration
 * is applied, SQLite itself writes a complete copy beside the database, and
 * the copy is opened again and compared table by table. Without a good copy
 * nothing is updated.
 *
 * Going back: close Boardroom, keep the updated file under another name, give
 * the copy the database's name, and start the older version. What was written
 * after the update is then only in the updated file.
 */
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { InstanceActiveError } from './instance-lease.ts';
import { type Migration, MIGRATIONS } from './schema.ts';

export interface SafetyCopy {
  from: number;
  to: number;
  file: string;
}

type Row = Record<string, unknown>;
const hasTable = (db: DatabaseSync, name: string): boolean => db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name) !== undefined;

/** Name, form and every row of every table. */
export function contentDigest(db: DatabaseSync): string {
  const h = createHash('sha256');
  const objects = db.prepare("SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all() as Row[];
  for (const o of objects) h.update(`${JSON.stringify([o.type, o.name, o.sql])}\n`);
  for (const o of objects.filter((x) => x.type === 'table')) {
    const rows: string[] = [];
    for (const r of db.prepare(`SELECT * FROM "${String(o.name)}"`).iterate()) rows.push(JSON.stringify(Object.values(r), (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)));
    h.update(`${JSON.stringify([o.name, rows.length])}\n`);
    for (const r of rows.sort()) h.update(`${r}\n`);
  }
  return h.digest('hex');
}

/** Null when the database needs no update. Throws without a verified copy, and then nothing has been changed. */
export function copyBeforeUpdate(location: string, now: Date, migrations: readonly Migration[] = MIGRATIONS): SafetyCopy | null {
  const db = new DatabaseSync(location);
  try {
    if (!hasTable(db, 'schema_migrations')) return null;
    const from = Number((db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as Row).v ?? 0);
    const to = Math.max(...migrations.map((m) => m.version));
    if (from === 0 || from >= to) return null;
    // Another Boardroom window, perhaps an older version, may still be using it.
    if (hasTable(db, 'app_instance')) {
      const l = db.prepare('SELECT label, expires_at, acquired_at FROM app_instance WHERE slot = 1').get() as Row | undefined;
      if (l !== undefined && Date.parse(String(l.expires_at)) > now.getTime()) throw new InstanceActiveError(String(l.label), String(l.expires_at), String(l.acquired_at));
    }
    const file = `${location}.before-update-${from}-to-${to}-${now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.copy`;
    // Refuses an existing file, so an earlier copy is never replaced.
    db.prepare('VACUUM INTO ?').run(file);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      const ok = String(Object.values(copy.prepare('PRAGMA integrity_check').get() as Row)[0]);
      if (ok !== 'ok' || contentDigest(copy) !== contentDigest(db)) throw new Error('the safety copy differs from the database, so the database was not updated');
    } finally {
      copy.close();
    }
    return { from, to, file };
  } finally {
    db.close();
  }
}

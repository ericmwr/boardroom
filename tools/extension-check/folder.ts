/**
 * The own folder of one start (Assignment 016D-1E): made new, looked through
 * after every process has ended, and removed one object at a time.
 *
 * What the program made is known only from this listing, so everything
 * depends on the root: it is created exclusively under a random name by this run, and
 * nothing is removed unless root and every folder on the way still have
 * the identity seen before. A link, a second name of a file, an unknown kind, too many
 * entries or any difference means: nothing (more) is removed. No recursive
 * call, no second try, no change of permissions or attributes. No file is opened.
 */
import fs from 'node:fs';
import path from 'node:path';
import { FOLDERS } from './setup.ts';

export const LIMIT = { entries: 2_000, depth: 16 } as const;
/** Names that may be reported. They are public names of Claude Code; any other is only counted. */
const REPORTED = ['.claude.json', '.credentials.json', 'backups', 'cache', 'debug', 'file-history', 'logs', 'plugins', 'projects', 'sessions', 'settings.json', 'shell-snapshots', 'skills', 'statsig', 'telemetry', 'todos'] as const;

interface Seen { rel: string; dir: boolean; dev: bigint; ino: bigint }
export interface Made {
  /** Files and folders beyond the ones Boardroom made, per area. */
  home: number;
  user: number;
  temp: number;
  work: number;
  /** Known names directly in the program's folder. */
  names: string[];
  /** Other names directly there. */
  otherNames: number;
}
export type FolderProblem = 'not-listed' | 'link-or-unknown-kind' | 'too-many-entries' | 'changed' | 'not-removed';

export class CheckFolder {
  readonly root: string;
  readonly #id: Seen;
  #seen: Seen[] | null = null;

  constructor(parent: string, name: string) {
    const above = fs.lstatSync(parent);
    if (!above.isDirectory() || above.isSymbolicLink()) throw new Error('parent-not-a-folder');
    this.root = path.join(parent, name);
    fs.mkdirSync(this.root);
    this.#id = this.#look('')!;
    for (const f of FOLDERS) fs.mkdirSync(this.at(f));
  }

  at(rel: string): string {
    return rel === '' ? this.root : path.join(this.root, ...rel.split('/'));
  }

  /** Null: not a plain folder or a plain file with one name. */
  #look(rel: string): Seen | null {
    const s = fs.lstatSync(this.at(rel), { bigint: true });
    if (s.isSymbolicLink() || !(s.isDirectory() || (s.isFile() && s.nlink === 1n))) return null;
    return { rel, dir: s.isDirectory(), dev: s.dev, ino: s.ino };
  }

  #same(a: Seen): boolean {
    try {
      const b = this.#look(a.rel);
      return b !== null && b.dir === a.dir && b.dev === a.dev && b.ino === a.ino;
    } catch {
      return false;
    }
  }

  /** Only after every process has ended. */
  list(): Made | FolderProblem {
    this.#seen = null;
    if (!this.#same(this.#id)) return 'changed';
    const seen: Seen[] = [];
    const open: Seen[] = [this.#id];
    try {
      for (let d = open.pop(); d !== undefined; d = open.pop()) {
        if (!this.#same(d)) return 'changed';
        for (const n of fs.readdirSync(this.at(d.rel))) {
          const rel = d.rel === '' ? n : `${d.rel}/${n}`;
          if (seen.length >= LIMIT.entries || rel.split('/').length > LIMIT.depth) return 'too-many-entries';
          const s = this.#look(rel);
          if (s === null) return 'link-or-unknown-kind';
          seen.push(s);
          if (s.dir) open.push(s);
        }
      }
    } catch {
      return 'not-listed';
    }
    this.#seen = seen;
    const own = new Set<string>(FOLDERS);
    const made: Made = { home: 0, user: 0, temp: 0, work: 0, names: [], otherNames: 0 };
    for (const s of seen) {
      if (own.has(s.rel)) continue;
      const [area, name, ...deeper] = s.rel.split('/');
      if (area === 'home' || area === 'user' || area === 'temp' || area === 'work') made[area]++;
      else return 'changed'; // something directly beside the four areas
      if (area === 'home' && deeper.length === 0) {
        const known = REPORTED.find((k) => k === name);
        if (known === undefined) made.otherNames++;
        else made.names.push(known);
      }
    }
    made.names.sort();
    return made;
  }

  /** Removes exactly what `list` saw. Null: everything is gone, and this was looked at again. */
  remove(): FolderProblem | null {
    if (this.#seen === null) return 'not-listed';
    const byRel = new Map(this.#seen.map((s) => [s.rel, s]));
    const deepest = [...this.#seen].sort((a, b) => b.rel.split('/').length - a.rel.split('/').length);
    try {
      for (const s of [...deepest, this.#id]) {
        const parts = s.rel === '' ? [] : s.rel.split('/');
        const way = [this.#id, ...parts.slice(0, -1).map((_, i) => byRel.get(parts.slice(0, i + 1).join('/'))!)];
        if (![...way, s].every((x) => this.#same(x))) return 'changed';
        if (s.dir) fs.rmdirSync(this.at(s.rel));
        else fs.unlinkSync(this.at(s.rel));
      }
    } catch {
      return 'not-removed';
    }
    return fs.existsSync(this.root) ? 'not-removed' : null;
  }
}

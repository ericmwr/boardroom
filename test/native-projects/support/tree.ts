/**
 * The invented source files of one X0 case (Assignment 016C).
 *
 * They live in one registered folder of the case base and are too many for the
 * base's own registry, so this table holds them. The rules are the same: an
 * object is made exclusively and recorded with its identity, and only a
 * recorded object that still has that identity is ever changed or removed, one
 * by one, after the folders above it have been looked at again. Nothing is
 * ever listed to decide what to remove, and there is no recursive call. At the
 * first doubt everything stays where it is; the folder is then not empty, so
 * the case base stays too and the session ends with exit 3 and a report.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileIdentityFromStats } from '../../../src/workroot/file-identity.ts';
import { type FileIdentity, identityEquals } from '../../../src/workroot/journal-schema.ts';
import { HarnessError } from '../../native-s3/support/case.ts';
import { patiently } from '../../native-attempts/support/base.ts';
import type { World } from './world.ts';

type Kind = 'dir' | 'file' | 'folder-link' | 'file-link';
interface Entry {
  kind: Kind;
  identity: FileIdentity;
}

const code = (e: unknown): string => (e as NodeJS.ErrnoException | null)?.code ?? 'error';

export class Tree {
  readonly #w: World;
  readonly #top: string;
  readonly #made = new Map<string, Entry>();
  readonly root: string;
  made = 0;
  removed = 0;

  constructor(w: World, name: string) {
    this.#w = w;
    this.#top = name;
    w.base.folder(name);
    this.root = w.use(w.base.abs(name));
  }

  /** `rel` with "/" below the source folder. */
  at(rel: string): string {
    return rel === '' ? this.root : path.join(this.root, ...rel.split('/'));
  }
  get files(): string[] {
    return [...this.#made].filter(([, e]) => e.kind === 'file').map(([r]) => r);
  }

  #stat(rel: string): fs.BigIntStats {
    return fs.lstatSync(this.at(rel), { bigint: true });
  }
  #record(rel: string, kind: Kind, st: fs.BigIntStats): void {
    this.#made.set(rel, { kind, identity: fileIdentityFromStats(st) });
    this.made++;
  }
  /** Why the recorded object at `rel` may not be touched now, or null. */
  #problem(rel: string): string | null {
    const e = this.#made.get(rel);
    if (e === undefined) return 'the object is not recorded';
    let st: fs.BigIntStats;
    try {
      st = this.#stat(rel);
    } catch (x) {
      return `the object cannot be inspected (${code(x)})`;
    }
    const kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : 'file';
    if (kind !== (e.kind === 'dir' || e.kind === 'file' ? e.kind : 'link')) return 'the object has another type now';
    return identityEquals(fileIdentityFromStats(st), e.identity) ? null : 'the object is not the recorded one any more';
  }
  /** The folder holding `rel`: every step from the drive down to it is still the recorded plain folder. */
  #above(rel: string): void {
    const why = this.#w.base.changeProblem(this.#top);
    if (why !== null) throw new HarnessError(`fixture folder: ${why}`);
    const parts = rel.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const up = parts.slice(0, i).join('/');
      const p = this.#made.get(up)?.kind === 'dir' ? this.#problem(up) : 'a folder above it is not recorded';
      if (p !== null) throw new HarnessError(`fixture folder: ${p}`);
    }
  }
  #own(rel: string): Entry {
    const why = this.#problem(rel);
    if (why !== null) throw new HarnessError(`fixture object left as it is: ${why}`);
    return this.#made.get(rel)!;
  }

  dir(rel: string): void {
    if (this.#made.has(rel) || rel === '') return;
    const up = rel.split('/').slice(0, -1).join('/');
    this.dir(up);
    this.#above(rel);
    fs.mkdirSync(this.at(rel));
    this.#record(rel, 'dir', this.#stat(rel));
  }
  file(rel: string, content: string | Uint8Array): void {
    this.dir(rel.split('/').slice(0, -1).join('/'));
    this.#above(rel);
    this.#write(rel, content);
  }
  #write(rel: string, content: string | Uint8Array): void {
    const fd = fs.openSync(this.at(rel), 'wx');
    try {
      this.#record(rel, 'file', fs.fstatSync(fd, { bigint: true }));
      fs.writeFileSync(fd, content);
    } finally {
      fs.closeSync(fd);
    }
  }
  /** Many files of one new folder: the folders above are looked at once per folder. */
  many(dir: string, files: readonly [name: string, content: string][]): void {
    this.dir(dir);
    this.#above(`${dir}/x`);
    for (const [name, content] of files) this.#write(`${dir}/${name}`, content);
  }
  /** New content for an own file; the file stays the same object. */
  rewrite(rel: string, content: string): void {
    this.#above(rel);
    this.#own(rel);
    const fd = fs.openSync(this.at(rel), 'r+');
    try {
      if (!identityEquals(fileIdentityFromStats(fs.fstatSync(fd, { bigint: true })), this.#made.get(rel)!.identity)) throw new HarnessError('fixture object left as it is: another file was opened');
      fs.ftruncateSync(fd, 0);
      fs.writeSync(fd, content, 0);
    } finally {
      fs.closeSync(fd);
    }
  }
  /** A link to another object of this tree. */
  folderLink(rel: string, target: string): void {
    this.#above(rel);
    this.#own(target);
    fs.symlinkSync(this.at(target), this.at(rel), 'junction');
    this.#record(rel, 'folder-link', this.#stat(rel));
  }
  fileLink(rel: string, target: string): void {
    this.#above(rel);
    this.#own(target);
    fs.symlinkSync(this.at(target), this.at(rel), 'file');
    this.#record(rel, 'file-link', this.#stat(rel));
  }
  secondName(rel: string, target: string): void {
    this.#above(rel);
    this.#own(target);
    fs.linkSync(this.at(target), this.at(rel));
    this.#record(rel, 'file', this.#stat(rel));
  }

  #drop(rel: string): void {
    // A virus scanner may hold a new file for a moment; the object is looked at again before every single try.
    patiently(() => {
      const e = this.#own(rel);
      const p = this.at(rel);
      if (e.kind === 'dir') fs.rmdirSync(p);
      else if (e.kind === 'folder-link') this.#w.removeFolderLink(p);
      else fs.unlinkSync(p);
    });
    this.#made.delete(rel);
    this.removed++;
  }
  /** Removes `rel` and what this run made below it, deepest first. */
  remove(rel = ''): void {
    const mine = [...this.#made.keys()].filter((r) => rel === '' || r === rel || r.startsWith(`${rel}/`));
    const depth = (r: string): number => r.split('/').length;
    const folder = (r: string): string => r.slice(0, Math.max(0, r.lastIndexOf('/')));
    mine.sort((a, b) => depth(b) - depth(a) || (folder(a) < folder(b) ? -1 : folder(a) > folder(b) ? 1 : 0));
    let checked: string | null = null;
    for (const r of mine) {
      if (checked !== folder(r)) this.#above(r);
      checked = folder(r);
      this.#drop(r);
    }
  }

  /** Size, change time and identity of every own file, as one text. */
  facts(): string {
    return this.files.map((r) => {
      const st = this.#stat(r);
      return [r, st.size, st.mtimeNs, st.dev, st.ino, st.nlink].join(' ');
    }).join('\n');
  }
  /** One line for the report. */
  account(): string {
    return `invented source files: ${this.made} objects made, ${this.removed} removed, ${this.#made.size} left`;
  }
}

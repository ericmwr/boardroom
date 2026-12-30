/**
 * Looks at one connected folder and decides what a snapshot of it contains
 * (Assignment 016C; specification 0.4, SNP-1 to SNP-6, SNP-13).
 *
 * The preview and the capture are the same walk with the same rules. The
 * preview keeps no text. The capture hands every file to the store, and its
 * result counts only when its digest equals the one Eric confirmed.
 *
 * Nothing disappears silently: every entry that a listing returned is either a
 * folder that was entered, a file that was taken, or a line in `leftOut` with
 * its reason. A folder that is left out is one line; what it contains was not
 * looked at. Above a limit nothing is cut: the walk goes on counting by name
 * and size, and the result says that no snapshot can be made.
 */
import { createHash } from 'node:crypto';
import { sha256Hex } from '../workroot/journal-schema.ts';
import { binaryName, databaseBytes, decodeText, defaultGroup, type Group, ignored, type IgnoreFile, type Limits, LIMITS, parseIgnoreFile, parsePattern, type Pattern, patternMatches, protectedName, type Reason, RULES_VERSION, type ScopeSettings, specialName } from './rules.ts';
import { screenText, type WithheldLine } from './screening.ts';
import type { FolderFacts, SourceEntry, SourceIo } from './source.ts';

export interface FileFact {
  /** Folders and name with "/", relative to the source. */
  path: string;
  /** Size of the stored text in bytes. */
  size: number;
  /** SHA-256 of the stored text, so of the text without withheld lines. */
  hash: string;
  lines: number;
  withheld: WithheldLine[];
}
export interface LeftOut {
  path: string;
  kind: 'dir' | 'file';
  reason: Reason;
}
export type LimitName = 'files' | 'textBytes' | 'entries' | 'depth';

export interface Inspection {
  files: FileFact[];
  leftOut: LeftOut[];
  /** Entries returned by listings, without the folders that were entered. Equals files plus leftOut. */
  listed: number;
  folders: number;
  textBytes: number;
  /** The limit that was passed: no snapshot is possible, and the numbers are counts by name and size. */
  over: LimitName | null;
  /** Files that would be taken, by first folder ("" = directly in the source), largest first. Helps to choose what to leave out. */
  largest: { folder: string; files: number }[];
  /** The snapshot's number: content, origin and rules. Null above a limit. */
  identity: string | null;
  /** What Eric confirms: the identity, everything left out and every withheld line. */
  digest: string | null;
}

export class InspectionStopped extends Error {
  readonly code: 'cancelled' | 'source-changed';
  constructor(code: 'cancelled' | 'source-changed') {
    super(code);
    this.code = code;
  }
}

export interface InspectOptions {
  io: SourceIo;
  chain: readonly FolderFacts[];
  sourceName: string;
  settings: ScopeSettings;
  /** Boardroom's own folders inside the project. */
  own: (absolute: string) => boolean;
  /** Receives the text of files that were read, checked and screened. */
  take?: (batch: { fact: FileFact; text: string }[]) => void;
  progress?: (p: { listed: number; files: number; textBytes: number }) => void;
  cancelled?: () => boolean;
  limits?: Limits;
}

const utf8 = (a: string, b: string): number => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
export const byPath = <T extends { path: string }>(list: T[]): T[] => {
  const ascii = list.every((x) => /^[\x20-\x7e]*$/.test(x.path));
  return list.sort(ascii ? (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) : (a, b) => utf8(a.path, b.path));
};

/** Long work gives the rest of Boardroom its turn (the browser, a running discussion, the lease). */
export function pacer(everyMs = 20): () => Promise<void> | undefined {
  let last = performance.now();
  return () => {
    if (performance.now() - last < everyMs) return undefined;
    return new Promise((r) =>
      setImmediate(() => {
        last = performance.now();
        r();
      }),
    );
  };
}

export function identityOf(sourceName: string, settings: ScopeSettings, files: readonly FileFact[]): string {
  const h = createHash('sha256');
  h.update(`${JSON.stringify(['boardroom.snapshot', 1, RULES_VERSION, 'folder', sourceName, settings.include, settings.patterns, files.length])}\n`);
  for (const f of files) h.update(`${JSON.stringify([f.path, f.size, f.hash])}\n`);
  return h.digest('hex');
}

export function digestOf(identity: string, files: readonly FileFact[], leftOut: readonly LeftOut[]): string {
  const h = createHash('sha256').update(`${identity}\n`);
  for (const x of leftOut) h.update(`${JSON.stringify([x.path, x.kind, x.reason])}\n`);
  for (const f of files) if (f.withheld.length > 0) h.update(`${JSON.stringify([f.path, f.withheld.map((w) => [w.line, w.kind])])}\n`);
  return h.digest('hex');
}

const BATCH_FILES = 64;
const BATCH_BYTES = 8 * 1024 * 1024;

export async function inspect(o: InspectOptions): Promise<Inspection> {
  const limits = o.limits ?? LIMITS;
  const root = o.chain.at(-1)!;
  const own: Pattern[] = o.settings.patterns.map((p) => parsePattern(p)!).filter((p) => p !== null);
  const include = new Set<Group>(o.settings.include);
  const files: FileFact[] = [];
  const leftOut: LeftOut[] = [];
  const visited: FolderFacts[] = [];
  let listed = 0;
  /** Every entry met so far, folders that are entered included. Bounds the walk, the stack and each listing (A-071-03). */
  let met = 0;
  let textBytes = 0;
  let counted = 0;
  let over: LimitName | null = null;
  const perFolder = new Map<string, number>();
  const largest = (): Inspection['largest'] => [...perFolder].map(([folder, n]) => ({ folder, files: n })).sort((a, b) => b.files - a.files || utf8(a.folder, b.folder)).slice(0, 8);
  const pace = pacer();
  const step = async (): Promise<void> => {
    await pace();
    if (o.cancelled?.() === true) throw new InspectionStopped('cancelled');
  };
  const limit = (name: LimitName): void => {
    over ??= name;
  };

  /** Beyond this even counting ends; the result says so. */
  const tooMany = (): Inspection => {
    limit('entries');
    return { files: [], leftOut: [], listed, folders: visited.length, textBytes: 0, over, largest: largest(), identity: null, digest: null };
  };

  /** By name only: nothing has been opened yet. */
  const byName = (rel: string[], abs: string, e: SourceEntry, ignore: readonly IgnoreFile[]): Reason | null => {
    if (specialName(e.name)) return 'special-name';
    const p = protectedName(e.name, e.kind);
    if (p !== null) return p;
    if (o.own(abs)) return 'boardroom-data';
    if (e.problem !== null) return e.problem;
    if (own.some((x) => patternMatches(x, rel, e.kind))) return 'owner';
    const g = defaultGroup(e.name, e.kind);
    if (g !== null && !include.has(g)) return g;
    if (!include.has('ignored') && ignored(ignore, rel, e.kind)) return 'ignored';
    return e.kind === 'file' && binaryName(e.name) ? 'binary' : null;
  };

  const stack: { abs: string; rel: string[]; ignore: IgnoreFile[]; above: FolderFacts[] }[] = [{ abs: root.path, rel: [], ignore: [], above: o.chain.slice(0, -1) }];
  while (stack.length > 0) {
    const at = stack.pop()!;
    await step();
    // Everything above must still be the checked folders before this one is listed.
    const got = o.io.unchanged(at.above) ? await o.io.list(at.abs, Math.max(0, limits.entries - met)) : { refused: 'changed' as const };
    if ('refused' in got) {
      if (got.refused === 'too-many') return tooMany();
      if (at.rel.length === 0) throw new InspectionStopped('source-changed');
      listed++;
      leftOut.push({ path: at.rel.join('/'), kind: 'dir', reason: o.io.unchanged(at.above) ? got.refused : 'changed' });
      continue;
    }
    if (at.rel.length === 0 && JSON.stringify(got.folder.identity) !== JSON.stringify(root.identity)) throw new InspectionStopped('source-changed');
    visited.push(got.folder);
    const chain = [...at.above, got.folder];
    const entries = got.entries.sort((a, b) => utf8(a.name, b.name));

    // The project's own .gitignore can only leave more out.
    let ignore = at.ignore;
    const gi = entries.find((e) => e.name.toLowerCase() === '.gitignore' && e.kind === 'file' && e.problem === null);
    if (gi !== undefined && !include.has('ignored')) {
      const r = await o.io.read(o.io.join(at.abs, gi.name), 256 * 1024);
      const t = 'bytes' in r ? decodeText(r.bytes) : null;
      if (t !== null && 'text' in t) ignore = [...ignore, parseIgnoreFile(t.text, at.rel.length)];
    }

    const folders: typeof stack = [];
    let batch: { fact: FileFact; text: string }[] = [];
    let batchBytes = 0;
    /** What was read counts only if every folder on the way is still the checked one. */
    const settle = (): void => {
      if (batch.length === 0) return;
      if (o.io.unchanged(chain)) {
        for (const x of batch) {
          files.push(x.fact);
          textBytes += x.fact.size;
        }
        o.take?.(batch);
      } else for (const x of batch) leftOut.push({ path: x.fact.path, kind: 'file', reason: 'changed' });
      batch = [];
      batchBytes = 0;
    };

    for (const e of entries) {
      await step();
      if (++met > limits.entries) return tooMany();
      const rel = [...at.rel, e.name];
      const abs = o.io.join(at.abs, e.name);
      const reason = byName(rel, abs, e, ignore);
      if (reason === null && e.kind === 'dir') {
        if (rel.length > limits.depth) limit('depth');
        else {
          folders.push({ abs, rel, ignore, above: chain });
          continue;
        }
      }
      listed++;
      if (reason !== null) {
        // A name that cannot be shown is described, not repeated.
        leftOut.push({ path: reason === 'special-name' ? [...at.rel, printable(e.name)].join('/') : rel.join('/'), kind: e.kind, reason });
        continue;
      }
      const path = rel.join('/');
      if (++counted > limits.files) limit('files');
      const top = rel.length > 1 ? rel[0]! : '';
      perFolder.set(top, (perFolder.get(top) ?? 0) + 1);
      if (over !== null) continue;
      const r = await o.io.read(abs, limits.fileBytes);
      if (!('bytes' in r)) {
        counted--;
        leftOut.push({ path, kind: 'file', reason: r.reason });
        continue;
      }
      const t: { text: string } | { reason: Reason } = databaseBytes(r.bytes) ? { reason: 'database' } : decodeText(r.bytes);
      if (!('text' in t)) {
        counted--;
        leftOut.push({ path, kind: 'file', reason: t.reason });
        continue;
      }
      const s = screenText(t.text);
      const stored = Buffer.from(s.text, 'utf8');
      batch.push({ fact: { path, size: stored.length, hash: sha256Hex(stored), lines: s.lines, withheld: s.withheld }, text: s.text });
      batchBytes += stored.length;
      if (textBytes + batchBytes > limits.textBytes) limit('textBytes');
      if (batch.length >= BATCH_FILES || batchBytes >= BATCH_BYTES) settle();
      o.progress?.({ listed, files: files.length + batch.length, textBytes: textBytes + batchBytes });
    }
    settle();
    o.progress?.({ listed, files: files.length, textBytes });
    stack.push(...folders.reverse());
  }

  // A folder exchanged, or no longer completely on this PC, after its turn makes the whole result doubtful. This includes the folders above the source.
  const all = [...o.chain.slice(0, -1), ...visited];
  for (let i = 0; i < all.length; i += 50) {
    await step();
    if (!(await o.io.still(all.slice(i, i + 50)))) throw new InspectionStopped('source-changed');
  }
  byPath(files);
  byPath(leftOut);
  if (over !== null) return { files, leftOut, listed, folders: visited.length, textBytes, over, largest: largest(), identity: null, digest: null };
  const identity = identityOf(o.sourceName, o.settings, files);
  return { files, leftOut, listed, folders: visited.length, textBytes, over, largest: largest(), identity, digest: digestOf(identity, files, leftOut) };
}

const printable = (name: string): string => name.toWellFormed().replace(/[^\x20-\x7e\u00a1-\u1fff\u2c00-\ud7ff\uf900-\ufdff]/g, '\u00b7').replace(/[\\/]/g, '\u00b7').slice(0, 80) || '\u00b7';

export interface Difference {
  added: string[];
  changed: string[];
  removed: string[];
}

/** What is new compared with an earlier list. Files are compared by their stored text. */
export function difference(before: readonly Pick<FileFact, 'path' | 'hash'>[], now: readonly Pick<FileFact, 'path' | 'hash'>[]): Difference {
  const old = new Map(before.map((f) => [f.path, f.hash]));
  const out: Difference = { added: [], changed: [], removed: [] };
  for (const f of now) {
    const h = old.get(f.path);
    if (h === undefined) out.added.push(f.path);
    else if (h !== f.hash) out.changed.push(f.path);
    old.delete(f.path);
  }
  out.removed = [...old.keys()];
  return out;
}

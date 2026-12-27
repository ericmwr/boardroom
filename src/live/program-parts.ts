/**
 * The other programs behind an approved one (Assignment 013A; real layout 013A.2).
 *
 * The unified grok.exe is not one program: it carries an archive with 670
 * further files (a Node.js runtime, Deno, a background service, helper
 * programs) that it unpacks once and then starts. Its own SHA-256 covers the
 * archive but says nothing about the unpacked copies, which are ordinary files.
 * So Boardroom keeps them in the dedicated home (GROK_AGENT_HOST_RUNTIME_DIR,
 * see child-env.ts) and compares every file with the program's own checksum
 * list, whose hash is pinned here together with the grok.exe it belongs to.
 *
 * What Grok 2.0.25 leaves in that folder, read from the program itself:
 *   <archive>                     the unpacked files; named after the SHA-256 of the archive
 *   .lock-<archive>               empty; locked while a copy is unpacked or in use
 *   .host-<archive>@windows@<computer name>@@<machine id>
 *                                 empty; its time says when this computer last used the copy
 *   <archive>/.unpacked           one line "size time name" per file, written after Grok checked
 *                                 the files; while it still fits, Grok skips checking them again
 * None of the three is ever run. `.unpacked` holds the times of this unpacking,
 * so its hash differs on every computer and cannot be pinned; its content is
 * compared with the files instead. A name with a machine id is never reported.
 *
 * Read-only: nothing is created, unpacked, repaired or removed. Not covered:
 * Node's compile cache, which the service writes beside its files and which is
 * protected only by the private folder (013A record, limitation G-3).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PROVIDER_PARTS_VARIABLE } from '../m0/billing-guard.ts';
import type { LiveProvider } from './home-config.ts';

export interface ReviewedParts {
  /** SHA-256 of the archive inside the program; also the name of the unpacked folder. */
  archive: string;
  /** SHA-256 of the checksum list in that archive. */
  checksums: string;
}

/** By exact grok.exe SHA-256. Reviewed values; an unlisted program is refused. */
export const REVIEWED_PROGRAM_PARTS: Readonly<Record<string, ReviewedParts>> = {
  // grok 2.0.25 unified, Windows x64 (013A record, sections 3 and 13).
  a9dbc7d1083fac53dae9d4d9f3601b1622290fb2b86ef4468add647ac8bdf1d3: {
    archive: 'a559578bd459b3b9c26e9126eeabe055512abef32f1bb035c0284c4dfa1b5401',
    checksums: '0bbbb6b6693fcdaa8cfdc160b9edc2b9bbeea97af08c6b06da482de00541c117',
  },
};

export type PartsProblem = 'parts-unknown-program' | 'parts-missing' | 'parts-changed' | 'parts-layout' | 'parts-record';

const SUMS = 'SHA256SUMS';
const RECORD = '.unpacked';
const COMPILE_CACHE = 'node-compile-cache';
const MAX_LIST_BYTES = 1024 * 1024;
/** What follows `.host-<archive>`: Grok turns every other character of the computer name into '-' and keeps at most 64. */
const HOST_SUFFIX = /^@windows@[0-9A-Za-z-]{1,64}@@[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/;

const sha256 = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const isPlainFile = (p: string): boolean => {
  const st = fs.lstatSync(p);
  return st.isFile() && st.nlink === 1;
};

/** The checksum list as a map, or null when a line is not in the expected form. */
function readSums(file: string): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line === '') continue;
    const m = /^([0-9a-f]{64}) [ *]\.\/([^\\:]+)$/.exec(line);
    if (m === null || m[2]!.split('/').some((s) => s === '' || s === '.' || s === '..') || out.has(m[2]!)) return null;
    out.set(m[2]!, m[1]!);
  }
  return out.size > 0 ? out : null;
}

/** Every file below `dir`, relative with '/', without following anything; null at the first link or special entry. */
function listFiles(dir: string, prefix = ''): string[] | null {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}${e.name}`;
    if (e.isDirectory()) {
      if (rel === COMPILE_CACHE) continue;
      const below = listFiles(path.join(dir, e.name), `${rel}/`);
      if (below === null) return null;
      out.push(...below);
    } else if (e.isFile()) out.push(rel);
    else return null;
  }
  return out;
}

/** The folder holds exactly the unpacked folder and Grok's two empty bookkeeping files for it. */
function layoutOk(base: string, archive: string): boolean {
  const names = fs.readdirSync(base);
  const host = names.filter((n) => n.startsWith(`.host-${archive}`) && HOST_SUFFIX.test(n.slice(`.host-${archive}`.length)));
  const lock = `.lock-${archive}`;
  if (names.length !== 3 || host.length !== 1 || !names.includes(lock) || !names.includes(archive)) return false;
  return fs.lstatSync(path.join(base, archive)).isDirectory() && [lock, host[0]!].every((n) => isPlainFile(path.join(base, n)) && fs.lstatSync(path.join(base, n)).size === 0);
}

/** Grok's own record names exactly the files of the checksum list, each with its present size and time. */
function recordOk(root: string, sums: ReadonlyMap<string, string>): boolean {
  const text = fs.readFileSync(path.join(root, RECORD), 'utf8');
  if (!text.endsWith('\n')) return false;
  const seen = new Set<string>();
  for (const line of text.slice(0, -1).split('\n')) {
    const m = /^(0|[1-9]\d{0,14}) ([1-9]\d{0,19}) (.+)$/.exec(line);
    if (m === null || !sums.has(m[3]!) || seen.has(m[3]!)) return false;
    const st = fs.lstatSync(path.join(root, m[3]!), { bigint: true });
    if (st.size !== BigInt(m[1]!) || st.mtimeNs !== BigInt(m[2]!)) return false;
    seen.add(m[3]!);
  }
  return seen.size === sums.size;
}

/** Null when nothing else is needed or every unpacked file is exactly the reviewed one, in exactly the known layout. */
export function programPartsProblem(provider: LiveProvider, executableSha256: string, home: string, reviewed: Readonly<Record<string, ReviewedParts>> = REVIEWED_PROGRAM_PARTS): PartsProblem | null {
  if (provider !== PROVIDER_PARTS_VARIABLE.provider) return null;
  const pinned = Object.hasOwn(reviewed, executableSha256) ? reviewed[executableSha256]! : undefined;
  if (pinned === undefined) return 'parts-unknown-program';
  const base = path.join(home, PROVIDER_PARTS_VARIABLE.folder);
  try {
    if (!fs.lstatSync(base).isDirectory()) return 'parts-layout';
  } catch {
    return 'parts-missing';
  }
  try {
    if (fs.readdirSync(base).length === 0) return 'parts-missing';
    if (!layoutOk(base, pinned.archive)) return 'parts-layout';
  } catch {
    return 'parts-layout';
  }
  const root = path.join(base, pinned.archive);
  try {
    for (const n of [SUMS, RECORD]) if (!isPlainFile(path.join(root, n)) || fs.lstatSync(path.join(root, n)).size > MAX_LIST_BYTES) return 'parts-changed';
    if (sha256(path.join(root, SUMS)) !== pinned.checksums) return 'parts-changed';
    const sums = readSums(path.join(root, SUMS));
    const files = listFiles(root);
    if (sums === null || files === null || files.length !== sums.size + 2) return 'parts-changed';
    if (!files.every((f) => f === SUMS || f === RECORD || (sums.has(f) && isPlainFile(path.join(root, f)) && sha256(path.join(root, f)) === sums.get(f)))) return 'parts-changed';
    return recordOk(root, sums) ? null : 'parts-record';
  } catch {
    return 'parts-changed';
  }
}

export function programPartsText(p: PartsProblem): string {
  switch (p) {
    case 'parts-unknown-program':
      return 'The installed Grok version has not been reviewed, so the programs it unpacks cannot be checked.';
    case 'parts-missing':
      return 'The programs that Grok unpacks are not in the dedicated Grok folder yet. That is a separate step of the Windows procedure.';
    case 'parts-changed':
      return 'The programs that Grok unpacked are incomplete or differ from the reviewed version. Nothing was started.';
    case 'parts-layout':
      return 'The folder with the programs that Grok unpacked holds something else than the one reviewed copy and its two empty marker files. Nothing was started.';
    case 'parts-record':
      return "The programs that Grok unpacked are the reviewed ones, but Grok's own list of them does not fit, so Grok could unpack them again. Nothing was started.";
  }
}

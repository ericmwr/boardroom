/**
 * The other programs behind an approved one (Assignment 013A).
 *
 * The unified grok.exe is not one program: it carries an archive with about
 * 670 further files (a Node.js runtime, Deno, a background service, helper
 * programs) that it unpacks once and then starts. Its own SHA-256 covers the
 * archive but says nothing about the unpacked copies, which are ordinary files.
 * So Boardroom keeps them in the dedicated home (GROK_AGENT_HOST_RUNTIME_DIR,
 * see child-env.ts) and compares every file with the program's own checksum
 * list, whose hash is pinned here together with the grok.exe it belongs to.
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

/** Exact grok.exe SHA-256 to the SHA-256 of the checksum list inside it. Reviewed values; an unlisted program is refused. */
export const REVIEWED_PROGRAM_PARTS: Readonly<Record<string, string>> = {
  // grok 2.0.25 unified, Windows x64 (013A record, section 3).
  a9dbc7d1083fac53dae9d4d9f3601b1622290fb2b86ef4468add647ac8bdf1d3: '0bbbb6b6693fcdaa8cfdc160b9edc2b9bbeea97af08c6b06da482de00541c117',
};

export type PartsProblem = 'parts-unknown-program' | 'parts-missing' | 'parts-changed';

const SUMS = 'SHA256SUMS';
const COMPILE_CACHE = 'node-compile-cache';
const MAX_SUMS_BYTES = 1024 * 1024;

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

/** Null when nothing else is needed or every unpacked file is exactly the reviewed one. */
export function programPartsProblem(provider: LiveProvider, executableSha256: string, home: string, reviewed: Readonly<Record<string, string>> = REVIEWED_PROGRAM_PARTS): PartsProblem | null {
  if (provider !== PROVIDER_PARTS_VARIABLE.provider) return null;
  const pinned = Object.hasOwn(reviewed, executableSha256) ? reviewed[executableSha256]! : undefined;
  if (pinned === undefined) return 'parts-unknown-program';
  const base = path.join(home, PROVIDER_PARTS_VARIABLE.folder);
  try {
    if (!fs.lstatSync(base).isDirectory()) return 'parts-changed';
  } catch {
    return 'parts-missing';
  }
  try {
    // The files are in the folder itself or in exactly one folder below it; the name of that folder is the program's own choice.
    const names = fs.readdirSync(base);
    if (names.length === 0) return 'parts-missing';
    let root = base;
    if (!names.includes(SUMS)) {
      if (names.length !== 1 || !fs.lstatSync(path.join(base, names[0]!)).isDirectory()) return 'parts-changed';
      root = path.join(base, names[0]!);
    }
    const list = path.join(root, SUMS);
    if (!isPlainFile(list) || fs.lstatSync(list).size > MAX_SUMS_BYTES || sha256(list) !== pinned) return 'parts-changed';
    const sums = readSums(list);
    const files = listFiles(root);
    if (sums === null || files === null || files.length !== sums.size + 1) return 'parts-changed';
    return files.every((f) => f === SUMS || (sums.has(f) && isPlainFile(path.join(root, f)) && sha256(path.join(root, f)) === sums.get(f))) ? null : 'parts-changed';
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
  }
}

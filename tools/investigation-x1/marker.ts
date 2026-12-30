/**
 * The one search of G-6 (Assignment 016D-1): does the provider's own folder
 * keep text that the Reader gave? It looks for the random mark that stands in
 * every result of one investigation and answers yes or no with counts. It
 * shows no name, no text and no position, follows no link, writes nothing,
 * and never opens a file that can hold a sign-in. That it runs once only is ensured by run.ts, which uses up the permission first.
 *
 * "No" means: not found as plain text in UTF-8 or UTF-16. Compressed or encrypted copies would not be seen.
 */
import fs from 'node:fs';
import path from 'node:path';

const SIGN_IN = /cred|auth|token|secret|\.key$|\.pem$|cookie/i;
const MAX_FILES = 20_000;
const MAX_DEPTH = 12;
const PART = 4 * 1024 * 1024;
export const MARK = /^BR-READER-[0-9a-f]{24}$/;

export interface MarkerAnswer {
  found: boolean;
  filesSearched: number;
  /** Never opened because of their names. */
  signInFiles: number;
  /** Links, special entries, unreadable files. Any of them makes a "no" incomplete. */
  notSearched: number;
  complete: boolean;
}

function holds(file: string, needles: readonly Buffer[]): boolean {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(PART + 128);
    let kept = 0;
    for (;;) {
      const n = fs.readSync(fd, buffer, kept, PART, null);
      const seen = buffer.subarray(0, kept + n);
      if (needles.some((x) => seen.includes(x))) return true;
      if (n === 0) return false;
      // The end stays in front of the next part, so a mark across two parts is seen.
      const tail = Buffer.from(seen.subarray(Math.max(0, seen.length - 100)));
      tail.copy(buffer);
      kept = tail.length;
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function searchMarker(home: string, mark: string): MarkerAnswer {
  if (!MARK.test(mark)) throw new Error('not the mark of an investigation');
  const needles = [Buffer.from(mark, 'utf8'), Buffer.from(mark, 'utf16le')];
  const a: MarkerAnswer = { found: false, filesSearched: 0, signInFiles: 0, notSearched: 0, complete: true };
  if (!fs.lstatSync(home).isDirectory()) throw new Error('the folder is not an ordinary folder');
  const walk = (dir: string, depth: number): void => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      try {
        const st = fs.lstatSync(p);
        if (st.isDirectory()) {
          if (depth >= MAX_DEPTH) a.notSearched++;
          else walk(p, depth + 1);
        } else if (!st.isFile()) a.notSearched++;
        else if (SIGN_IN.test(name)) a.signInFiles++;
        else if (a.filesSearched >= MAX_FILES) a.notSearched++;
        else {
          if (holds(p, needles)) a.found = true;
          a.filesSearched++;
        }
      } catch {
        a.notSearched++;
      }
    }
  };
  walk(home, 1);
  a.complete = a.notSearched === 0;
  return a;
}

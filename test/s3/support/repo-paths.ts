/**
 * Repository-relative paths in one form on every host (Assignment
 * 005B.3F.3A, A-028-04). `fs.readdirSync(dir, { recursive: true })` returns
 * entries with the HOST separator: `s3\s33-review-027.test.ts` on Windows,
 * `s3/s33-review-027.test.ts` on Linux. A source-boundary assertion that
 * compares or filters those entries with '/' therefore passed on Linux and
 * failed on Windows (Native Windows Regression Run 1, s32). Normalize every
 * entry before matching.
 */
import fs from 'node:fs';
import path from 'node:path';

/** One repository-relative path with '/' separators, whichever separator style it came with. */
export function toRepoPath(rel: string): string {
  return rel.split(/[\\/]+/).filter((x) => x.length > 0 && x !== '.').join('/');
}

/** Every entry below `dir` (host path), recursively listed by Node, as '/'-separated paths relative to `dir`. */
export function listRepoFiles(dir: string): string[] {
  return (fs.readdirSync(dir, { recursive: true }) as string[]).map(toRepoPath);
}

/** Host path of a '/'-separated repository-relative path below `root`. */
export function hostPathOf(root: string, rel: string): string {
  return path.join(root, ...rel.split('/'));
}

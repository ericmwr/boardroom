/**
 * Combined regression command (Assignment 004B.2, C2): npm run test:all.
 *
 * Runs the M0A regression suite (the same command as `npm test`), the
 * provider-readiness regression suite (the same command as
 * `npm run test:readiness`) and, since Assignment 005B.3B, the S3 work-root
 * suite (the same command as `npm run test:s3`) and, since Assignment
 * 005B.3F.3E, the static policy tests of the manual Windows CI workflow
 * (the same command as `npm run test:ci`) and, since Assignment 010B, the
 * attempt-folder suite (`npm run test:attempts`). Every suite always runs,
 * even when an earlier one fails, and the command exits non-zero when any
 * suite fails or cannot be started. Only Node.js's own test runner is
 * started; no provider and no shell.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Suite {
  name: string;
  /** Arguments for the current Node.js executable. */
  args: string[];
}

export const SUITES: readonly Suite[] = [
  { name: 'M0A regression suite (npm test)', args: ['--test', '--test-concurrency=1', 'test/m0a/*.test.ts'] },
  { name: 'Provider-readiness regression suite (npm run test:readiness)', args: ['--test', '--test-concurrency=1', 'test/readiness/*.test.ts'] },
  { name: 'S3 work-root journal and creation suite (npm run test:s3)', args: ['--test', '--test-concurrency=1', 'test/s3/*.test.ts'] },
  { name: 'CI workflow static policy suite (npm run test:ci)', args: ['--test', '--test-concurrency=1', 'test/ci/*.test.ts'] },
  { name: 'Attempt-folder suite (npm run test:attempts)', args: ['--test', '--test-concurrency=1', 'test/attempts/*.test.ts'] },
];

/** Runs a suite and returns its exit status (null when it could not be started or was killed). */
export type SuiteRunner = (suite: Suite) => number | null;

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');

export const defaultRunner: SuiteRunner = (suite) => {
  const r = spawnSync(process.execPath, suite.args, { cwd: REPO_ROOT, stdio: 'inherit', shell: false });
  return r.error !== undefined ? null : r.status;
};

export function runSuites(suites: readonly Suite[], run: SuiteRunner, log: (s: string) => void): number {
  const results: { name: string; status: number | null }[] = [];
  for (const s of suites) {
    log(`\n=== ${s.name} ===\n`);
    results.push({ name: s.name, status: run(s) });
  }
  log('\n=== test:all summary ===\n');
  for (const r of results) log(`${r.status === 0 ? 'PASS' : 'FAIL'}  ${r.name}${r.status === 0 ? '' : r.status === null ? ' (could not be started or was terminated)' : ` (exit ${r.status})`}\n`);
  const failed = results.filter((r) => r.status !== 0).length;
  log(failed === 0 ? `Overall: PASS (all ${results.length} suites passed)\n` : `Overall: FAIL (${failed} of ${results.length} suites failed)\n`);
  return failed === 0 ? 0 : 1;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = runSuites(SUITES, defaultRunner, (s) => process.stdout.write(s));

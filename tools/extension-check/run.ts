/**
 * Question-free check of Claude Code's built-in extensions (Assignments 016D-1E, 016D-1F):
 *
 *   npm run extension:check -- --preview
 *   npm run extension:check -- --run --confirm=<fingerprint>:<program>
 *
 * --preview looks only: program, folders, network. It starts and writes nothing.
 * --run starts the reviewed Claude Code 2.1.358 three times without a question
 *   (check.ts). Only with Eric's authorization for exactly the printed values; never in the cloud.
 *
 * No launch budget, attempt record, sign-in, database or X1 material is
 * touched. The run is used up on disk before the first start: a second one in the
 * same Boardroom folder is refused, whatever became of the first.
 *
 * Exit codes: 0 = all three starts went as planned, without load errors. 2 = refused, nothing started. 3 = needs a review.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultContainmentConfig } from '../../src/m0/windows-containment.ts';
import { APPROVED_EXECUTABLE_IDENTITIES, verifyIdentityBeforeExecution } from '../../src/readiness/identity.ts';
import { sourceFingerprint } from '../diagnostics/source-info.ts';
import { NETWORK_ADVICE, networkProblem } from './barrier.ts';
import { type CheckParts, outsidePlaces, runCheck } from './check.ts';
import { reportText } from './report.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPT = 'extension:check';
export const COMMAND = 'node tools/extension-check/run.ts';
export const OUTPUT = path.join('diagnostics-output', 'extension-check');

type Env = Readonly<Record<string, string | undefined>>;
export interface Host {
  platform: NodeJS.Platform;
  nodeVersion: string;
  env: Env;
  repo: string;
  fingerprint: string;
  /** SHA-256 of the one program this check may start. */
  program: string;
  log: (s: string) => void;
  parts: (sha256: string) => CheckParts;
}

/** The reviewed 2.1.358 only: the approved identity that has to be named. */
export function reviewedProgram(): string {
  const list = APPROVED_EXECUTABLE_IDENTITIES.filter((a) => a.provider === 'claude' && a.version === '2.1.358.0' && a.onlyWhenNamed === true);
  if (list.length !== 1) throw new Error('the reviewed program is not listed exactly once');
  return list[0]!.sha256;
}

export function windowsCheckParts(env: Env, sha256: string): CheckParts {
  const parent = path.join(env.LOCALAPPDATA!, 'BoardroomPrograms');
  const file = path.join(parent, 'claude-2.1.358', 'claude.exe');
  return {
    parent,
    program: { file, prefix: [], problem: () => (verifyIdentityBeforeExecution(file, sha256).ok ? null : 'program-not-reviewed') },
    containment: defaultContainmentConfig(),
    windows: { systemRoot: env.SYSTEMROOT!, systemDrive: env.SYSTEMDRIVE! },
    outside: () => outsidePlaces(env),
    network: () => networkProblem(),
  };
}

const plainFolder = (f: string): boolean => {
  try {
    const s = fs.lstatSync(f);
    return s.isDirectory() && !s.isSymbolicLink();
  } catch {
    return false;
  }
};
const absent = (f: string): boolean => {
  try {
    fs.lstatSync(f);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT';
  }
};

export async function main(argv: readonly string[], h: Host): Promise<number> {
  const no = (why: string): number => {
    h.log(`REFUSED: ${why}. Nothing was started.\n`);
    return 2;
  };
  const [mode, confirm] = argv;
  if (!(mode === '--preview' && argv.length === 1) && !(mode === '--run' && argv.length === 2)) return no('use --preview, or --run --confirm=<fingerprint>:<program>');
  if (h.env.NODE_TEST_CONTEXT !== undefined) return no('never under the Node.js test runner');
  if (h.env.npm_lifecycle_event !== SCRIPT || h.env.npm_lifecycle_script !== COMMAND) return no(`runs only from "npm run ${SCRIPT}"`);
  if (h.platform !== 'win32') return no('runs on Windows only');
  if (Number(h.nodeVersion.split('.')[0]) !== 24) return no('Node.js 24 is required');
  if (!/^[0-9a-f]{16}$/.test(h.fingerprint) || !/^[0-9a-f]{64}$/.test(h.program)) return no('the code or the program could not be identified');
  const wanted = `${h.fingerprint}:${h.program.slice(0, 16)}`;
  if (mode === '--run' && confirm !== `--confirm=${wanted}`) return no('the confirmation does not name this code and this program');
  const upper = new Map(Object.entries(h.env).map(([k, v]) => [k.toUpperCase(), v]));
  const env: Env = Object.fromEntries(upper);
  const drive = (n: string): boolean => /^[A-Za-z]:\\/.test(env[n] ?? '');
  if (!['USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'SYSTEMROOT', 'PROGRAMFILES'].every(drive) || !/^[A-Za-z]:$/.test(env.SYSTEMDRIVE ?? '')) return no('a Windows folder is not known');

  const parts = h.parts(h.program);
  const usedUp = path.join(h.repo, OUTPUT, 'used.json');
  const network = parts.network();
  const checks: [string, boolean][] = [
    ['the reviewed program 2.1.358 is there', parts.program.problem() === null],
    ['the folder for the test folders is a plain folder', plainFolder(parts.parent)],
    ['no settings of an organization for Claude Code', absent(path.join(env.PROGRAMFILES!, 'ClaudeCode'))],
    ['no network adapter in use', network === null],
    ['the check was not run from here before', absent(usedUp)],
  ];
  if (mode === '--preview') {
    h.log(`Code ${h.fingerprint}, program ${h.program.slice(0, 16)}\n${checks.map(([t, ok]) => `${ok ? 'ok ' : 'NO '} ${t}\n`).join('')}Nothing was started or written.\n`);
    if (!checks.every(([, ok]) => ok)) {
      if (network !== null) h.log(`Network: ${network}. ${NETWORK_ADVICE[network]}\n`);
      h.log('NOT READY. If only the network line says NO: follow the line above and look again. Otherwise stop and send these lines.\n');
      return 2;
    }
    h.log(`READY. Only with the owner's authorization for these two values:\n  npm.cmd run --silent ${SCRIPT} -- --run --confirm=${wanted}\n`);
    return 0;
  }
  const failed = checks.find(([, ok]) => !ok);
  if (failed !== undefined) return no(`not true: ${failed[0]}${network === null ? '' : ` (${network}. ${NETWORK_ADVICE[network]})`}`);

  const at = new Date().toISOString();
  fs.mkdirSync(path.dirname(usedUp), { recursive: true });
  try {
    fs.writeFileSync(usedUp, `${JSON.stringify({ at, fingerprint: h.fingerprint })}\n`, { flag: 'wx' });
  } catch {
    return no('the use could not be recorded');
  }
  const r = await runCheck(parts, (s) => h.log(`start: ${s}\n`));
  const text = reportText(r, { fingerprint: h.fingerprint, at, simulated: false });
  fs.writeFileSync(path.join(path.dirname(usedUp), 'report.md'), text, { flag: 'wx' });
  h.log(`\n${text}\nSend only these lines or report.md from ${OUTPUT}. No second run.\n`);
  return r.verdict === 'REVIEW' ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = await main(process.argv.slice(2), {
    platform: process.platform, nodeVersion: process.versions.node, env: process.env, repo: REPO, fingerprint: sourceFingerprint(REPO).fingerprint, program: reviewedProgram(),
    log: (s) => process.stdout.write(s), parts: (sha) => windowsCheckParts(Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k.toUpperCase(), v])), sha),
  });
}

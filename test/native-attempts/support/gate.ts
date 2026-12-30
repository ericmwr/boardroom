/**
 * The start condition of the attempt verification suite (Assignment 010D).
 * Same principle as the S3 gate: positive evidence of `npm run
 * native:attempts`, Windows only, and a confirmation that names exactly the
 * code and the fixture helper that will run. A guard against accidental
 * starts, not a security boundary against code of the same user.
 *
 *   --list                     prints the cases and claims; reads nothing
 *   --preview                  Windows, read-only: identities, leftovers, the
 *                              Local folder, and the exact command of the run
 *   --run --confirm=<fp>:<h>   the one session, for the source fingerprint and
 *                              the pinned fixture helper it was given for
 */
import path from 'node:path';

export const SCRIPT = 'native:attempts';
/** package.json's line for it (npm passes it as npm_lifecycle_script). */
export const COMMAND = 'node tools/native-attempts/run.ts';
/** Below the repository; git-ignored. */
export const OUTPUT_ROOT = path.join('diagnostics-output', 'native-attempts');

export interface GateInput {
  platform: NodeJS.Platform;
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  fingerprint: string;
  nodeVersion: string;
  /** The binaries on disk against their pins. */
  binaries: { testVariantHelper: string; pinsMatch: { productionHelper: boolean; testVariantHelper: boolean; launcher: boolean } };
}

export type GateResult = { ok: true; mode: 'list' | 'preview' | 'run' } | { ok: false; reason: string };

export const confirmation = (fingerprint: string, helper: string): string => `${fingerprint}:${helper}`;
export const runCommand = (confirm: string): string => `npm.cmd run ${SCRIPT} -- --run --confirm=${confirm}`;

/** The same rules serve the project suite under its own script name (016C). */
export function evaluateGate(i: GateInput, script: string = SCRIPT, command: string = COMMAND): GateResult {
  const no = (reason: string): GateResult => ({ ok: false, reason });
  if (i.env.NODE_TEST_CONTEXT !== undefined) return no('never under the Node.js test runner');
  const [mode, confirm, ...more] = i.argv;
  if (mode === '--list' && i.argv.length === 1) return { ok: true, mode: 'list' };
  if (i.env.npm_lifecycle_event !== script || i.env.npm_lifecycle_script !== command) return no(`this suite runs only from "npm run ${script}" (no npm evidence of that script)`);
  if (more.length > 0 || !(mode === '--preview' && confirm === undefined) && !(mode === '--run' && confirm !== undefined)) return no('use exactly one of: --list, --preview, --run --confirm=<fingerprint>:<helper>');
  if (i.platform !== 'win32') return no(`runs on Windows only (this host is ${i.platform})`);
  if (Number(i.nodeVersion.split('.')[0]) !== 24) return no(`Node.js 24 is required (found ${i.nodeVersion})`);
  if (!/^[0-9a-f]{16}$/.test(i.fingerprint)) return no('the source fingerprint could not be computed');
  const pins = i.binaries.pinsMatch;
  if (!pins.productionHelper || !pins.testVariantHelper || !pins.launcher) return no('a native binary does not equal its pinned identity');
  if (mode === '--preview') return { ok: true, mode: 'preview' };
  const m = confirm!.match(/^--confirm=([0-9a-f]{16}):([0-9a-f]{16})$/);
  if (m === null) return no('--run needs --confirm=<fingerprint>:<helper>, as printed by --preview and named in the authorization');
  if (m[1] !== i.fingerprint) return no('the confirmation names another source fingerprint');
  if (m[2] !== i.binaries.testVariantHelper) return no('the confirmation names another fixture helper');
  return { ok: true, mode: 'run' };
}

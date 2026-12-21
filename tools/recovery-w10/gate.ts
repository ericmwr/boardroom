/**
 * The gate of the W10 recovery diagnostic (Assignment 005B.3F.4D).
 *
 * Pure: no file system, no process, no environment of its own (everything
 * arrives as input). Nothing runs on import.
 *
 * The diagnostic runs only:
 *   - on Windows, never under the Node.js test runner;
 *   - from `npm run recovery:w10` (npm's evidence of the script name and
 *     its exact command, like the native suite's A-028-03 guard: a guard
 *     against accidental starts, not a security boundary);
 *   - with `--confirm-read-only=<fingerprint>` equal to the RUNNING source
 *     fingerprint (the diagnostic's own identity, which the Architect
 *     states in the RC-3 authorization; never the historical fingerprint);
 *   - with `--evidence=<absolute path of the D-20261221T025838Z folder>`.
 *
 * The exceptional one-time base listing R1-7 (and the checks R1-8 and R1-9
 * that depend on it) is reachable only with a separate
 * `--authorize-base-listing=<fingerprint>:D-20261221T025838Z`, which the
 * gate turns into a capability object; the diagnostic lists the base only
 * when it holds a capability this module issued (`baseListingIssued`).
 *
 * There is no option that removes, repairs, adopts, changes permissions or
 * changes anything else, and none is reserved for later.
 */
import { HISTORICAL, RECOVERY_COMMAND, RECOVERY_SCRIPT } from './expectations.ts';

export type Mode = 'evidence-only' | 'standard';

/** Proof that this run holds the RC-3 authorization of the exceptional base listing (R1-7). */
export interface BaseListingAuthorization {
  readonly kind: 'w10-base-listing';
  readonly fingerprint: string;
  readonly run: string;
}

const ISSUED = new WeakSet<object>();

/** True only for a capability this module issued in this process. */
export function baseListingIssued(a: unknown): a is BaseListingAuthorization {
  return typeof a === 'object' && a !== null && ISSUED.has(a);
}

export interface GateInput {
  platform: string;
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  /** The running source fingerprint of this workspace (16 hex). */
  fingerprint: string;
}

export type GateResult =
  | { ok: true; usage: true }
  | { ok: true; usage: false; evidenceDir: string; mode: Mode; listing: BaseListingAuthorization | null }
  | { ok: false; reason: string };

export const USAGE = [
  'Boardroom W10 recovery diagnostic (read-only; Assignment 005B.3F.4D).',
  '',
  '  npm.cmd run recovery:w10 -- --evidence=<absolute path of the D-20261221T025838Z report folder> --confirm-read-only=<fingerprint> [--evidence-only | --authorize-base-listing=<fingerprint>:D-20261221T025838Z]',
  '',
  'It never creates, removes, changes or adopts anything and writes no file.',
  'Run it only under the RC-3 authorization and the operator procedure.',
].join('\n');

const FP = /^[0-9a-f]{16}$/;

function value(arg: string, name: string): string | null {
  return arg.startsWith(`${name}=`) ? arg.slice(name.length + 1) : null;
}

export function evaluateGate(i: GateInput): GateResult {
  if (i.argv.length === 0 || (i.argv.length === 1 && (i.argv[0] === '--help' || i.argv[0] === '-h'))) return { ok: true, usage: true };
  if (i.env.NODE_TEST_CONTEXT !== undefined) return { ok: false, reason: 'the recovery diagnostic never runs under the Node.js test runner' };
  if (i.env.npm_lifecycle_event !== RECOVERY_SCRIPT || i.env.npm_lifecycle_script !== RECOVERY_COMMAND) return { ok: false, reason: `the recovery diagnostic runs only from "npm run ${RECOVERY_SCRIPT}" (npm's evidence of the script is missing or different)` };
  if (i.platform !== 'win32') return { ok: false, reason: 'the recovery diagnostic runs only on Windows' };
  if (!FP.test(i.fingerprint)) return { ok: false, reason: 'the running source fingerprint could not be computed' };
  let evidence: string | null = null;
  let confirm: string | null = null;
  let listing: string | null = null;
  let evidenceOnly = false;
  const seen = new Set<string>();
  for (const a of i.argv) {
    const name = a.includes('=') ? a.slice(0, a.indexOf('=')) : a;
    if (seen.has(name)) return { ok: false, reason: `option ${name} given more than once` };
    seen.add(name);
    const ev = value(a, '--evidence');
    const cf = value(a, '--confirm-read-only');
    const ls = value(a, '--authorize-base-listing');
    if (ev !== null) evidence = ev;
    else if (cf !== null) confirm = cf;
    else if (ls !== null) listing = ls;
    else if (a === '--evidence-only') evidenceOnly = true;
    else return { ok: false, reason: `unknown option ${name.slice(0, 40)} (there is no removal, repair or write option)` };
  }
  if (evidence === null || evidence === '') return { ok: false, reason: '--evidence=<absolute path of the historical report folder> is required' };
  if (confirm === null) return { ok: false, reason: '--confirm-read-only=<fingerprint> is required (the fingerprint of THIS diagnostic workspace, as stated in the RC-3 authorization)' };
  if (confirm !== i.fingerprint) return { ok: false, reason: confirm === HISTORICAL.fingerprint ? '--confirm-read-only names the HISTORICAL tested fingerprint; it must name the running diagnostic fingerprint' : '--confirm-read-only does not equal the running source fingerprint (wrong workspace or changed files)' };
  if (evidenceOnly && listing !== null) return { ok: false, reason: '--evidence-only and --authorize-base-listing cannot be combined' };
  let cap: BaseListingAuthorization | null = null;
  if (listing !== null) {
    if (listing !== `${i.fingerprint}:${HISTORICAL.runFolder}`) return { ok: false, reason: '--authorize-base-listing must be exactly <running fingerprint>:D-20261221T025838Z (the RC-3 authorization of the one-time base listing)' };
    cap = Object.freeze({ kind: 'w10-base-listing' as const, fingerprint: i.fingerprint, run: HISTORICAL.runFolder });
    ISSUED.add(cap);
  }
  return { ok: true, usage: false, evidenceDir: evidence, mode: evidenceOnly ? 'evidence-only' : 'standard', listing: cap };
}

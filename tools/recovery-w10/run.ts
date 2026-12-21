/**
 * The W10 recovery diagnostic command (Assignment 005B.3F.4D; prepared,
 * NOT executed; execution is step RC-3 of the recovery decision package and
 * needs Eric's separate authorization after Architect and independent review):
 *
 *   npm run recovery:w10 -- --evidence=<D-20261221T025838Z folder> --confirm-read-only=<fingerprint> [--evidence-only | --authorize-base-listing=<fingerprint>:D-20261221T025838Z]
 *
 * Read-only by construction (ports.ts has no mutating operation), console
 * output only (no file is written), sanitized (report.ts). Exit codes:
 * 0 COMPLETE, 1 FAILED, 2 REFUSED by the gate (nothing inspected),
 * 3 UNAVAILABLE, 4 PARTIAL_NOT_AUTHORIZED (every check that ran passed;
 * later checks were not authorized or not in the mode), 5
 * COMPLETE_WITH_EVIDENCE_GAP (the W10 object intent is absent from the
 * ledger; Architect review), 9 ERROR.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGitRevision, sourceFingerprint } from '../diagnostics/source-info.ts';
import { EXIT, runDiagnostic } from './diagnostic.ts';
import { evaluateGate, USAGE } from './gate.ts';
import { renderReport, sanitizeInputFor, sanitizeLine } from './report.ts';
import { windowsRecoveryPorts } from './windows-ports.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function main(argv: readonly string[], log: (s: string) => void): Promise<number> {
  let fp = '';
  try {
    fp = sourceFingerprint(REPO_ROOT).fingerprint;
  } catch {
    fp = '';
  }
  const g = evaluateGate({ platform: process.platform, argv, env: process.env, fingerprint: fp });
  const plain = sanitizeInputFor(process.env, REPO_ROOT, null, []);
  if (!g.ok) {
    log(`${sanitizeLine(`Refused: ${g.reason}`, plain)}\nNothing was inspected.\n`);
    return EXIT.REFUSED;
  }
  if (g.usage) {
    log(`${USAGE}\n`);
    return EXIT.REFUSED;
  }
  const result = await runDiagnostic(windowsRecoveryPorts(REPO_ROOT), { evidenceDir: g.evidenceDir, mode: g.mode, listing: g.listing });
  const out = renderReport(result, { fingerprint: fp, revision: readGitRevision(REPO_ROOT).revision, mode: g.mode, listingAuthorized: g.listing !== null }, sanitizeInputFor(process.env, REPO_ROOT, g.evidenceDir, result.secrets));
  log(out.text);
  return result.exitCode;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));
  } catch {
    process.stdout.write('Boardroom W10 recovery diagnostic: unexpected error; details withheld. Nothing was created, changed or removed.\n');
    process.exitCode = EXIT.ERROR;
  }
}

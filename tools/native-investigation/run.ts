/**
 * The offline Windows check of investigations, before X1 (Assignment 016D-1):
 *
 *   npm run native:investigation -- --list
 *   npm run native:investigation -- --preview
 *   npm run native:investigation -- --run --confirm=<fingerprint>:<helper>
 *
 * Prepared, not authorized: `--run` needs Eric's own decision for the printed
 * values (docs/milestones/016D-1-windows-offline-check.md). The real launcher and
 * the real local connection with a simulated program and an invented project;
 * no provider, no subscription, no other connection, no real Boardroom data.
 *
 * The session is the accepted one of the attempt suite (tools/native-attempts);
 * only the cases differ.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateGate } from '../../test/native-attempts/support/gate.ts';
import { BODIES } from '../../test/native-investigation/cases.ts';
import { AREAS, CASES } from '../../test/native-investigation/inventory.ts';
import { binaryFacts } from '../../test/native-s3/cases/stage-a.ts';
import { REPO_ROOT } from '../../test/native-s3/support/native-env.ts';
import { sourceFingerprint } from '../diagnostics/source-info.ts';
import { listText, preview, runSuite, type SuiteDef, windowsParts } from '../native-attempts/run.ts';

export const SCRIPT = 'native:investigation';
/** package.json's line for it (npm passes it as npm_lifecycle_script). */
export const COMMAND = 'node tools/native-investigation/run.ts';
/** Below the repository; git-ignored. */
export const OUTPUT_ROOT = path.join('diagnostics-output', 'native-investigation');

export const INVESTIGATION_SUITE: SuiteDef = {
  tool: 'boardroom-investigation-verification',
  toolVersion: '0.2.0',
  assignment: '016D-1E',
  text: {
    title: 'Investigations, offline Windows check before X1',
    native: 'Windows evidence: the production Reader, runner, attempt folders and launcher with a SIMULATED program and an invented project. It says nothing about Claude Code.',
    coverage: 'Coverage by area',
    areas: AREAS,
  },
  cases: CASES,
  bodies: BODIES,
};

export async function main(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const { fingerprint } = sourceFingerprint(REPO_ROOT);
  const binaries = binaryFacts();
  const g = evaluateGate({ platform: process.platform, argv, env: process.env, fingerprint, nodeVersion: process.versions.node, binaries }, SCRIPT, COMMAND);
  if (!g.ok) {
    log(`Refused: ${g.reason}. Nothing was run.\n`);
    return 2;
  }
  if (g.mode === 'list') {
    log(listText(CASES, AREAS));
    return 0;
  }
  const parts = { ...windowsParts(), outputRoot: path.join(REPO_ROOT, OUTPUT_ROOT) };
  if (g.mode === 'preview') return preview(fingerprint, binaries.testVariantHelper, log, parts, (c) => `npm.cmd run ${SCRIPT} -- --run --confirm=${c}`);
  return (await runSuite(parts, { fingerprint, log }, INVESTIGATION_SUITE)).exitCode;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));

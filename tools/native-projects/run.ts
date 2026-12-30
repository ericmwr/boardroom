/**
 * X0: the offline Windows check of local project snapshots (Assignment 016C):
 *
 *   npm run native:projects -- --list
 *   npm run native:projects -- --preview
 *   npm run native:projects -- --run --confirm=<fingerprint>:<helper>
 *   npm run native:projects -- --preview --case=XP-06
 *   npm run native:projects -- --run --case=XP-06 --confirm=<fingerprint>:<helper>:XP-06
 *
 * The last two are the only partial session (Review 073): XP-06 alone, with a
 * confirmation of its own that does not open the whole check, and the reverse.
 *
 * Prepared, not authorized: `--run` needs Eric's own decision for the printed
 * values (docs/milestones/016C-X0-windows-snapshot-check.md). Invented files
 * only; no provider, no network, no real project, no real Boardroom data.
 *
 * The session is the accepted one of the attempt suite (tools/native-attempts:
 * one private run folder, one private case folder per case, registration,
 * process settlement, cleanup, reconciliation, sanitized report, exit codes).
 * Only the cases differ.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateGate } from '../../test/native-attempts/support/gate.ts';
import { bodies } from '../../test/native-projects/cases.ts';
import { AREAS, CASES } from '../../test/native-projects/inventory.ts';
import { nativeOpen } from '../../test/native-projects/support/native-world.ts';
import type { OpenWorld } from '../../test/native-projects/support/world.ts';
import { binaryFacts } from '../../test/native-s3/cases/stage-a.ts';
import { REPO_ROOT } from '../../test/native-s3/support/native-env.ts';
import { sourceFingerprint } from '../diagnostics/source-info.ts';
import { listText, preview, runSuite, type SuiteDef, windowsParts } from '../native-attempts/run.ts';

export const SCRIPT = 'native:projects';
/** package.json's line for it (npm passes it as npm_lifecycle_script). */
export const COMMAND = 'node tools/native-projects/run.ts';
/** Below the repository; git-ignored. */
export const OUTPUT_ROOT = path.join('diagnostics-output', 'native-projects');

/** The one case that may run alone. It works on two invented database files in the output folder. */
export const SINGLE = 'XP-06';

/** Takes the scope out of the arguments; the rest goes to the unchanged gate. A scope and a confirmation that do not belong together give null. */
export function scopeOf(argv: readonly string[]): { single: boolean; argv: string[] } | null {
  const single = argv[1] === `--case=${SINGLE}`;
  if (!single) return { single, argv: [...argv] };
  const [mode, , ...rest] = argv;
  if (mode === '--preview') return { single, argv: [mode, ...rest] };
  const end = `:${SINGLE}`;
  if (mode !== '--run' || rest.length !== 1 || !rest[0]!.endsWith(end)) return null;
  return { single, argv: [mode, rest[0]!.slice(0, -end.length)] };
}

/** Only XP-06 and its area, and a title that says so: the report cannot be read as the whole check. */
export function singleSuite(s: SuiteDef): SuiteDef {
  const cases = s.cases.filter((c) => c.id === SINGLE);
  const areas = Object.fromEntries(Object.entries(s.text.areas).filter(([n]) => cases.some((c) => c.claims.some((k) => k.area === Number(n)))));
  return { ...s, cases, text: { ...s.text, title: `Windows check X0, ONLY ${SINGLE}`, native: `${s.text.native} **Partial session: only ${SINGLE} was run. It says nothing about the other cases.**`, areas } };
}

export function projectSuite(open: OpenWorld): SuiteDef {
  return {
    tool: 'boardroom-project-verification',
    toolVersion: '0.2.0',
    assignment: '016C.2',
    text: {
      title: 'Local project snapshots, Windows check X0',
      native: 'Windows evidence: the production project code on invented files in a private test folder. No provider and no real project.',
      coverage: 'Coverage by area',
      areas: AREAS,
    },
    cases: CASES,
    bodies: bodies(open),
  };
}

export async function main(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const { fingerprint } = sourceFingerprint(REPO_ROOT);
  const binaries = binaryFacts();
  const scope = scopeOf(argv);
  if (scope === null) {
    log(`Refused: --case=${SINGLE} needs --run --case=${SINGLE} --confirm=<fingerprint>:<helper>:${SINGLE}, as printed by its preview. Nothing was run.\n`);
    return 2;
  }
  const g = evaluateGate({ platform: process.platform, argv: scope.argv, env: process.env, fingerprint, nodeVersion: process.versions.node, binaries }, SCRIPT, COMMAND);
  if (!g.ok) {
    log(`Refused: ${g.reason}. Nothing was run.\n`);
    return 2;
  }
  if (g.mode === 'list') {
    log(listText(CASES, AREAS));
    return 0;
  }
  const parts = { ...windowsParts(), outputRoot: path.join(REPO_ROOT, OUTPUT_ROOT) };
  if (g.mode === 'preview') return preview(fingerprint, binaries.testVariantHelper, log, parts, (c) => `npm.cmd run ${SCRIPT} -- --run ${scope.single ? `--case=${SINGLE} --confirm=${c}:${SINGLE}` : `--confirm=${c}`}`);
  const suite = projectSuite(nativeOpen(parts.container));
  return (await runSuite(parts, { fingerprint, log }, scope.single ? singleSuite(suite) : suite)).exitCode;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));

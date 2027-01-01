/**
 * The offline Windows check of investigations, before X1 (Assignment 016D-1):
 *
 *   npm run native:investigation -- --list
 *   npm run native:investigation -- --preview
 *   npm run native:investigation -- --run --confirm=<fingerprint>:<helper>
 *   npm run native:investigation -- --preview --case=XI-06
 *   npm run native:investigation -- --run --case=XI-06 --confirm=<fingerprint>:<helper>:XI-06
 *
 * The last two are the only partial session (016D-1F): XI-06 alone, with a
 * confirmation of its own that does not open the whole check, and the reverse.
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
  toolVersion: '0.3.0',
  assignment: '016D-1F',
  text: {
    title: 'Investigations, offline Windows check before X1',
    native: 'Windows evidence: the production Reader, runner, attempt folders and launcher with a SIMULATED program and an invented project. It says nothing about Claude Code.',
    coverage: 'Coverage by area',
    areas: AREAS,
  },
  cases: CASES,
  bodies: BODIES,
};

/** The one case that may run alone: the extension check. Every case gets its own folder and its own programs, and XI-06 uses nothing of the others. */
export const SINGLE = 'XI-06';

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

/** Only XI-06 and its area, and a title that says so: the report cannot be read as the whole check. */
export function singleSuite(s: SuiteDef): SuiteDef {
  const cases = s.cases.filter((c) => c.id === SINGLE);
  const areas = Object.fromEntries(Object.entries(s.text.areas).filter(([n]) => cases.some((c) => c.claims.some((k) => k.area === Number(n)))));
  return { ...s, cases, text: { ...s.text, title: `Offline Windows check of investigations, ONLY ${SINGLE}`, native: `${s.text.native} **Partial session: only ${SINGLE} was run. It says nothing about the other cases.**`, areas } };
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
  return (await runSuite(parts, { fingerprint, log }, scope.single ? singleSuite(INVESTIGATION_SUITE) : INVESTIGATION_SUITE)).exitCode;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));

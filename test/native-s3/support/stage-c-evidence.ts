/**
 * A-025-05: the stage C evidence stage D depends on (Assignment 005B.3E.1).
 *
 * Stage D is allowed only when the LATEST stage C run folder is a complete,
 * clean pass of exactly the code and binaries that are about to run. An
 * older pass never counts once anything newer exists: a newer failed,
 * interrupted, malformed or other-fingerprint stage C run withdraws it,
 * and the check never falls back to an earlier run.
 *
 * Evidence lifetime: a stage C pass is valid only until the next stage C
 * run starts (that run's folder is then the latest, whatever its outcome),
 * and only for the source fingerprint and the three binary hashes it
 * records. Any change to the source, a binary or a pin, and any later
 * stage C run, invalidates it; the operator then runs stage C again.
 *
 * Order is deterministic: folder names are `C-<UTC yyyymmddThhmmssZ>`,
 * created exclusively by the runner, so the lexical order is the time
 * order. A name that starts with "C-" but has another shape makes the
 * evidence ambiguous and is refused.
 *
 * Checked for the latest run, from files the runner writes:
 *   gate.json         stage C, the same fingerprint, and (005B.3F.2) the
 *                     stage C private-creation authorization recorded for
 *                     the same fingerprint and the same test-variant
 *                     helper identity that is present now;
 *   ledger.jsonl      ends with run-complete (otherwise interrupted);
 *   local-detail.json the complete report: schema, tool, stage C, the same
 *                     fingerprint, binaries equal to the current ones and
 *                     matching their pins, exit code 0, sanitization PASS,
 *                     not stopped early, every required case present,
 *                     native and PASS and no other outcome, no body or
 *                     cleanup error, no skipped cleanup, no unresolved
 *                     process, nothing left, no blocking %TEMP%\br-s3-*
 *                     after (005B.3F.3D: acknowledged historical names
 *                     only as an unchanged subset of the frozen set),
 *                     completion PASS (never 6), both inventories
 *                     collected and reconciled (005B.3E.2, A-025-07);
 *   report.json       present and agreeing (stage, fingerprint, exit 0).
 * Pure apart from reading those files (injected for the cloud tests).
 */
import path from 'node:path';
import type { NativeReport } from './evidence.ts';
import { NATIVE_SUITE_SCHEMA, NATIVE_SUITE_TOOL } from './evidence.ts';
import { isAcknowledgedHistorical } from './legacy-names.ts';

export const STAGE_C_FOLDER = /^C-\d{8}T\d{6}Z$/;

export interface StageCEvidenceInput {
  /** The native output folder (diagnostics-output/native-s3). */
  root: string;
  fingerprint: string;
  /** The binaries as stage D would run them now (stage-a.ts binaryFacts). */
  binaries: NativeReport['binaries'];
  /** Every case id stage C runs. */
  required: readonly string[];
  io: { readdir(p: string): string[]; readFile(p: string): string };
}

export type StageCEvidence = { ok: true; run: string } | { ok: false; reason: string };

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export function latestStageCEvidence(i: StageCEvidenceInput): StageCEvidence {
  let names: string[];
  try {
    names = i.io.readdir(i.root);
  } catch {
    return { ok: false, reason: 'no stage C run found' };
  }
  const c = names.filter((n) => n.startsWith('C-'));
  const odd = c.find((n) => !STAGE_C_FOLDER.test(n));
  if (odd !== undefined) return { ok: false, reason: 'a stage C folder has an unexpected name (ambiguous evidence)' };
  if (c.length === 0) return { ok: false, reason: 'no stage C run found' };
  const run = [...c].sort().at(-1)!;
  const dir = path.join(i.root, run);
  const read = (f: string): string | null => {
    try {
      return i.io.readFile(path.join(dir, f));
    } catch {
      return null;
    }
  };
  const fail = (why: string): StageCEvidence => ({ ok: false, reason: `latest stage C run ${run}: ${why}` });

  const gate = obj(parse(read('gate.json') ?? ''));
  if (gate === null) return fail('gate.json missing or malformed');
  if (gate.stage !== 'C' || gate.fingerprint !== i.fingerprint) return fail('it was authorized for another fingerprint');

  const ledgerText = read('ledger.jsonl');
  if (ledgerText === null) return fail('interrupted (no ledger)');
  const lines = ledgerText.split('\n').filter((l) => l !== '');
  const last = obj(parse(lines.at(-1) ?? ''));
  if (last === null || last.event !== 'run-complete' || lines.filter((l) => obj(parse(l))?.event === 'run-complete').length !== 1) return fail('interrupted (the ledger does not end with exactly one run-complete)');

  const local = obj(parse(read('local-detail.json') ?? '')) as (Record<string, unknown> & Partial<NativeReport>) | null;
  if (local === null) return fail('interrupted or malformed (local-detail.json missing or not JSON)');
  const shared = obj(parse(read('report.json') ?? '')) as (Record<string, unknown> & Partial<NativeReport>) | null;
  if (shared === null) return fail('report.json missing or not JSON (sanitization did not complete)');

  if (local.schemaVersion !== NATIVE_SUITE_SCHEMA || local.tool !== NATIVE_SUITE_TOOL) return fail('report from another suite version (schema or tool)');
  if (local.stage !== 'C' || shared.stage !== 'C') return fail('not a stage C report');
  if (local.source?.sourceFingerprint !== i.fingerprint || shared.source?.sourceFingerprint !== i.fingerprint) return fail('report for another source fingerprint');
  const b = local.binaries;
  if (b === undefined || b === null || typeof b !== 'object') return fail('binary identity missing');
  if (b.productionHelper !== i.binaries.productionHelper || b.testVariantHelper !== i.binaries.testVariantHelper || b.launcher !== i.binaries.launcher) return fail('recorded binaries differ from the binaries now present');
  if (b.pinsMatch?.productionHelper !== true || b.pinsMatch.testVariantHelper !== true || b.pinsMatch.launcher !== true) return fail('a binary did not match its pin');
  if (local.exitCode !== 0 || shared.exitCode !== 0) return fail(`exit code ${String(local.exitCode)}`);
  if (local.sanitization?.status !== 'PASS') return fail('sanitization did not pass');
  // 005B.3E.2: only a clean PASS counts; exit 6 (CONDITIONAL_COMPLETION_REVIEW_REQUIRED) never does, nor an unreconciled inventory (A-025-07).
  if (local.completion !== 'PASS' || shared.completion !== 'PASS') return fail(`completion ${String(local.completion)}`);
  if (local.reconciliation?.ok !== true) return fail('the fixture accounting did not reconcile with the final inventory');
  if (local.inventory?.before !== 'collected' || local.inventory.after !== 'collected') return fail('a fixture inventory was not collected');
  if (local.stop !== null) return fail(`stopped early (${String(local.stop).slice(0, 80)})`);
  if (!Array.isArray(local.cases)) return fail('case list missing');
  for (const id of i.required) {
    const r = local.cases.find((x) => x.id === id);
    if (r === undefined) return fail(`required case ${id} missing`);
  }
  for (const r of local.cases) {
    if (!i.required.includes(r.id)) return fail(`unexpected case ${String(r.id)}`);
    if (r.outcome !== 'PASS' || r.evidence !== 'native') return fail(`${r.id} ${String(r.outcome)} (${String(r.evidence)})`);
    if (r.bodyError !== null || r.cleanupError !== null || r.cleanupSkipped !== null) return fail(`${r.id} has a test or cleanup failure`);
    if (!Array.isArray(r.settlement) || r.settlement.some((p) => p.outcome === 'unresolved')) return fail(`${r.id} left a process unresolved`);
    if (!Array.isArray(r.fixtures?.left) || r.fixtures.left.length > 0) return fail(`${r.id} left fixtures`);
  }
  if (!Array.isArray(local.fixtures?.left) || local.fixtures.left.length > 0) return fail('fixtures were left');
  if (!Array.isArray(local.unresolvedProcesses) || local.unresolvedProcesses.length > 0) return fail('unresolved processes');
  if (!Array.isArray(local.leftovers?.after) || local.leftovers.after.length > 0) return fail('fixture folders were present after the run');
  // 005B.3F.2: a design R run whose own run container was removed (the case-base level reconciled inside it).
  if (local.fixtures?.layout !== 'design-r') return fail('not a design R run (fixtures outside %LOCALAPPDATA%\\br-s3-*)');
  if (local.fixtures.container?.status !== 'removed') return fail(`the run container was not removed (${String(local.fixtures.container?.status)})`);
  if (!Array.isArray(local.fixtures.runLeft) || local.fixtures.runLeft.length > 0) return fail('the run container or an unproven object was left');
  if (local.runProblem !== undefined && local.runProblem !== null) return fail('the run could not prepare its fixture parent or container');
  // 005B.3F.2 (A-025-05 extended; checked last so every earlier reason keeps its wording): the pass counts only with the stage C private-creation authorization for this code and this helper.
  const auth = obj(gate.stageCPrivateCreation);
  if (auth === null) return fail('no stage C private-creation authorization recorded (a pre-design-R run, or not authorized)');
  if (auth.fingerprint !== i.fingerprint || auth.testHelperSha256Prefix !== i.binaries.testVariantHelper) return fail('the recorded stage C private-creation authorization names another fingerprint or another test-variant helper');

  // 005B.3F.3D (proposal 6.3; checked after every earlier reason so their wording is kept): acknowledged historical names after the run only as a subset of the frozen set, unchanged across the run; every other %TEMP% name is a blocking leftover above.
  const ah = local.acknowledgedHistorical;
  if (ah === undefined || ah === null || !Array.isArray(ah.before) || !Array.isArray(ah.after)) return fail('the acknowledged historical account is missing');
  if (!ah.after.every((n) => typeof n === 'string' && isAcknowledgedHistorical(n))) return fail('a name reported as acknowledged is not in the recorded set');
  if (ah.before.length !== ah.after.length || !ah.before.every((n) => ah.after!.includes(n))) return fail('the acknowledged historical names changed during the run');

  return { ok: true, run };
}

/**
 * The S3 native verification command (Assignment 005B.3E, S3.4):
 *
 *   npm run native:s3 -- --list
 *   npm run native:s3 -- --stage A
 *   npm run native:s3 -- --stage B --confirm-read-only
 *   npm run native:s3 -- --stage C --confirm-native-run=<fingerprint>
 *   npm run native:s3 -- --stage D --confirm-native-run=<fingerprint> --e2ii-approved=<fingerprint>
 *   npm run native:s3 -- --stage E
 *
 * This is the only entry point of test/native-s3/. It is not part of
 * `npm test`, `npm run test:all` or any other script, has no install hook,
 * and its case files are not named *.test.ts, so test discovery never runs
 * them (and they run nothing on import). Every stage passes the gate first
 * (test/native-s3/support/gate.ts). Since 005B.3F.3A (A-028-03) every
 * stage needs npm's evidence of `npm run native:s3` (npm_lifecycle_event
 * and npm_lifecycle_script); starting this file with node directly runs
 * only `--list`. Prepared in 005B.3E; running stages B
 * to E needs the native-run authorization, stage D also E-2 (ii).
 *
 * Exit codes (005B.3E.2; decided by support/completion.ts after the final
 * inventory reconciliation, A-025-07): 0 PASS, clean completion; 1 FAIL or
 * HARNESS_ERROR (also an inventory that could not be collected); 2 refused
 * by the gate (nothing run); 3 FAIL: something left that no case declared,
 * a process not confirmed ended, a cleanup not started or failed, or an
 * accounting mismatch; 4 BLOCKED, or SKIP (nothing observed); 5 refused to
 * start because earlier fixtures are still present; 6
 * CONDITIONAL_COMPLETION_REVIEW_REQUIRED: every case passed and only helper
 * output a case declared it may preserve (creation not proven, A-025-02)
 * was left, under every condition of completion.ts; not a clean pass and
 * not native acceptance: stop for Architect review. One failed case makes the
 * run exit 1, whatever later cases do.
 *
 * --keep-going (stages C and D; 008F.1): continues past an explicitly
 * continuable failure only (stage C has none), and only when every process ended, every fixture of the case
 * was removed and the run container is confirmed intact and empty.
 *
 * 005B.3E.1: every case runs with its own process ledger (A-025-06); the
 * ledger is settled before any cleanup, also after a thrown body, and an
 * unresolved process preserves the fixture and stops the stage. The
 * null-DACL variant is never created (A-025-03); since Assignment 008A
 * neither are the empty-DACL and no-user-entry variants, and S3-W24 runs
 * last in stage D as its only declared preservation. Stage D needs the latest
 * stage C evidence to be a complete pass for this code and these binaries
 * (A-025-05).
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGitRevision, sourceFingerprint } from '../diagnostics/source-info.ts';
import { INVENTORY, inventoryCounts } from '../../test/native-s3/inventory.ts';
import { binaryFacts, STAGE_A_CASES } from '../../test/native-s3/cases/stage-a.ts';
import { STAGE_B_CASES } from '../../test/native-s3/cases/stage-b.ts';
import { STAGE_C_CASES } from '../../test/native-s3/cases/stage-c.ts';
import { STAGE_D_HELPER_CASES } from '../../test/native-s3/cases/stage-d-helper.ts';
import { STAGE_D_LAST_CASE, STAGE_D_ROUTINE_CASES } from '../../test/native-s3/cases/stage-d-routine.ts';
import { describeBlocking, localFixtureInventory, OUTPUT_ROOT, STAGE_E_CASES } from '../../test/native-s3/cases/stage-e.ts';
import { ACKNOWLEDGED_SOURCE, ACKNOWLEDGED_WORDING } from '../../test/native-s3/support/legacy-names.ts';
import { type BaseAccount, type ContainerAccount, decideCompletion, type InventoryResult, reconcileInventory } from '../../test/native-s3/support/completion.ts';
import type { FixtureBase, Identity, Ledger } from '../../test/native-s3/support/boundary.ts';
import { type ContainerCleanup, type ContainerRemovePorts, cleanupContainer, createCaseBase, createRunContainer, layoutLengths, type RunContainer, verifyLocalParent } from '../../test/native-s3/support/container.ts';
import { activateDescriptorPolicy, resetDescriptorPolicy } from '../../test/native-s3/support/descriptor-guard.ts';
import { Blocked, type CaseContext, Expectation, HarnessError, type NativeCase } from '../../test/native-s3/support/case.ts';
import { runWithBase } from '../../test/native-s3/support/cleanup.ts';
import { ProcessLedger, type SettledProcess, setProcessLedger } from '../../test/native-s3/support/processes.ts';
import { latestStageCEvidence, type StageCEvidence } from '../../test/native-s3/support/stage-c-evidence.ts';
import { withdrawUnsettledClaims } from '../../test/native-s3/support/w24-evidence.ts';
import { type CaseOutcome, type CaseRecord, type LeftItem, emptyAccounting, FileLedger, NATIVE_SUITE_ASSIGNMENT, NATIVE_SUITE_SCHEMA, NATIVE_SUITE_TOOL, NATIVE_SUITE_VERSION, type NativeReport, renderMarkdown, runFolderName, sanitizationFindings, sanitizeContext, sanitizeValue, totalsOf } from '../../test/native-s3/support/evidence.ts';
import { evaluateGate, type NativeAuthorization, type RunOptions, type Stage } from '../../test/native-s3/support/gate.ts';
import { ownContainerListing, powershellVersion, REPO_ROOT, windowsContainerPorts, windowsContainerRemovePorts, windowsInventoryPorts, windowsRemovePorts } from '../../test/native-s3/support/native-env.ts';

/**
 * 008A (4C-4, P-b): the stage D order. The helper rows, then the routine
 * rows, and the one case that declares a preserved object (S3-W24) after
 * everything else, wherever it stands in its module, so that every other
 * row completes before the run's single declared preservation.
 */
export function orderStageD(cases: readonly NativeCase[]): NativeCase[] {
  return [...cases.filter((c) => c.id !== STAGE_D_LAST_CASE), ...cases.filter((c) => c.id === STAGE_D_LAST_CASE)];
}

/**
 * 008A: why a stage's case list breaks the preservation rules (null: it
 * holds them). Stage D: exactly one case may declare preserved objects, it
 * is STAGE_D_LAST_CASE and it is last. Every other stage: none may.
 */
export function preservationPlanProblem(stage: Stage, cases: readonly NativeCase[]): string | null {
  const declaring = cases.filter((c) => (c.mayPreserve ?? []).length > 0).map((c) => c.id);
  if (stage !== 'D') return declaring.length === 0 ? null : `stage ${stage} may not declare preserved objects (${declaring.join(', ')})`;
  if (declaring.length !== 1 || declaring[0] !== STAGE_D_LAST_CASE) return `only ${STAGE_D_LAST_CASE} may declare a preserved object in stage D (declared by: ${declaring.join(', ') || 'none'})`;
  if (cases.at(-1)?.id !== STAGE_D_LAST_CASE) return `${STAGE_D_LAST_CASE} must be the last case of stage D`;
  return null;
}

export const STAGE_CASES: Readonly<Record<Stage, readonly NativeCase[]>> = {
  A: STAGE_A_CASES,
  B: STAGE_B_CASES,
  C: STAGE_C_CASES,
  D: orderStageD([...STAGE_D_HELPER_CASES, ...STAGE_D_ROUTINE_CASES]),
  E: STAGE_E_CASES,
};

/** A-025-05: is the latest stage C run a complete pass for this fingerprint and the current binaries (prerequisite of stage D)? */
export function stageCPassed(fingerprint: string, root: string = OUTPUT_ROOT): StageCEvidence {
  return latestStageCEvidence({ root, fingerprint, binaries: binaryFacts(), required: STAGE_C_CASES.map((c) => c.id), io: { readdir: (p) => fs.readdirSync(p), readFile: (p) => fs.readFileSync(p, 'utf8') } });
}

/** Bounds of the process settlement before cleanup (A-025-06). */
export const SETTLE_WAIT_MS = 10_000;
export const SETTLE_TERMINATE_WAIT_MS = 10_000;

/**
 * Marks left objects a case declared it may preserve (A-025-02). Only a
 * declared direct child left because it is not proven created, and the
 * ancestors left only because they contain such objects, are declared;
 * anything left for another reason (boundary, identity, removal failure,
 * skipped cleanup) is not.
 */
export function markDeclared(left: readonly LeftItem[], mayPreserve: readonly string[]): LeftItem[] {
  const contains = (l: LeftItem) => /^contains (an object|objects) that (was|were) left in place/.test(l.reason);
  const primary = left.filter((l) => !contains(l));
  const isDeclared = (l: LeftItem) => mayPreserve.includes(l.rel) && l.reason.startsWith('not removed: not proven created by this run') && l.provenance !== 'created';
  const allPrimaryDeclared = primary.length > 0 && primary.every(isDeclared);
  return left.map((l) => ({ ...l, declared: isDeclared(l) || (contains(l) && allPrimaryDeclared) }));
}

/** 008F: what a guarded listing of this run's own container found after a case (names of case bases only). */
export type ContainerListing = { status: 'collected'; names: string[] } | { status: 'unavailable'; reason: string } | { status: 'not-applicable' };

/**
 * Why the remaining cases must not run after this one (null: continue).
 * Safety findings always stop the stage, whatever the outcome and whatever
 * --keep-going says (A-025-06; 008F): an unresolved or unended process, a
 * cleanup not started or failed, an undeclared leftover, a vanished object
 * or a case base without a cleanup account.
 *
 * 008F.1 (A-042-01): --keep-going continues only past a failure its case
 * explicitly named continuable (support/failure-class.ts). A safety-critical
 * or unclassified failure, a harness error (also a refusal by a test-owned child), any
 * other exception and BLOCKED (a missing precondition every later case
 * shares) always stop. The caller then confirms the run container with
 * continuationProblem before the next case.
 */
export function stopReason(rec: CaseRecord, keepGoing: boolean): string | null {
  if (rec.settlement.some((p) => p.outcome === 'unresolved')) return `${rec.id}: a process was not observed to end; its fixture was preserved and no further native case was run (--keep-going does not apply)`;
  if (rec.cleanupSkipped !== null) return `${rec.id}: cleanup was not started (${rec.cleanupSkipped}); no further native case was run`;
  if (rec.cleanupError !== null && /^cleanup could not run/.test(rec.cleanupError)) return `${rec.id}: the cleanup failed with an exception; no further native case was run (--keep-going does not apply)`;
  if (rec.fixtures.left.some((l) => l.declared !== true)) return `${rec.id}: a fixture was left in place; the remaining cases were not run (stage E lists it; --keep-going does not apply)`;
  if (rec.processes.some((p) => !p.ended)) return `${rec.id}: a process was not observed to end by the case; no further native case was run (--keep-going does not apply)`;
  if (rec.fixtures.vanished > 0) return `${rec.id}: ${rec.fixtures.vanished} registered object(s) vanished (an unexpected file-system change); no further native case was run (--keep-going does not apply)`;
  if (rec.fixtures.bases.some((b) => b.status === 'unaccounted')) return `${rec.id}: a case base has no cleanup account; no further native case was run (--keep-going does not apply)`;
  if (rec.outcome === 'BLOCKED' && rec.detail.some((d) => d.includes('N10'))) return 'an executable was blocked by the operating system; the remaining cases were not run';
  if (rec.outcome !== 'FAIL' && rec.outcome !== 'HARNESS_ERROR' && rec.outcome !== 'BLOCKED') return null;
  if (rec.outcome !== 'FAIL' || rec.failureKind !== 'continuable') return `${rec.id} did not pass (${rec.outcome === 'FAIL' ? `${rec.failureKind ?? 'unclassified'} failure` : rec.outcome}); the remaining cases were not run (--keep-going does not apply)`;
  if (!keepGoing) return `${rec.id} did not pass; the remaining cases were not run (use --keep-going to continue past a continuable failure)`;
  return null;
}

/**
 * 008F: may the stage continue after a failed case whose own record allows
 * it? Every fixture of the case must be accounted as removed, and a guarded
 * listing (the Local chain and the container re-established first) must
 * show the run container empty.
 */
export function continuationProblem(rec: CaseRecord, listing: ContainerListing): string | null {
  const stopped = (why: string) => `${rec.id} did not pass and ${why}; the remaining cases were not run (--keep-going does not apply)`;
  if (rec.fixtures.left.length > 0 || rec.fixtures.bases.some((b) => b.status !== 'removed')) return stopped('its fixtures were not all removed');
  if (listing.status !== 'collected') return stopped(`the run container could not be confirmed (${listing.status === 'unavailable' ? listing.reason : 'not listed'})`);
  if (listing.names.length > 0) return stopped(`the run container is not empty (${listing.names.length} unexpected entr${listing.names.length === 1 ? 'y' : 'ies'})`);
  return null;
}

/** Why a ledger was not positively settled (null: every process it registered was observed to end). */
export const NEVER_SETTLED = 'its process ledger was never settled';

/**
 * A-027-04: settles one process ledger. `state` is null only when every
 * process it registered was positively observed to end (or ended through
 * this run's own handle and then observed); an unresolved process or a
 * settlement that threw (`error` set) is never settled.
 */
export async function settleLedger(plg: Pick<ProcessLedger, 'settle'>, bounds: { waitMs: number; terminateWaitMs: number } = { waitMs: SETTLE_WAIT_MS, terminateWaitMs: SETTLE_TERMINATE_WAIT_MS }): Promise<{ state: string | null; processes: SettledProcess[]; error: string | null }> {
  try {
    const st = await plg.settle(bounds);
    return { state: st.unresolved.length === 0 ? null : `unresolved process: ${st.unresolved.map((u) => `${u.role} (${u.how})`).join('; ')}`, processes: st.processes, error: null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { state: `process settlement failed: ${msg}`, processes: [], error: msg };
  }
}

/**
 * A-027-04: may the run container's removal begin? Only when the run-level
 * ledger (the container creation) and every case's ledger were settled with
 * every process positively observed to end. A case that started (entered
 * in `cases` before it ran) and was never settled, a settlement that threw,
 * an unresolved process, or a process a case itself reported as not ended
 * all keep the container; an empty base accounting is never evidence of
 * settlement and elapsed time never is either. Returns null when settled.
 */
export function processesUnsettled(i: { run: string | null; cases: ReadonlyMap<string, string | null>; reported?: readonly string[] }): string | null {
  const why: string[] = [];
  if (i.run !== null) why.push(`run container creation: ${i.run}`);
  for (const [id, r] of i.cases) if (r !== null) why.push(`${id}: ${r}`);
  for (const r of i.reported ?? []) why.push(r);
  return why.length === 0 ? null : why.join('; ');
}

/**
 * Design R step 5 as the runner performs it (A-027-04): the removal gate
 * from the runner's own records (process settlement first, then every base
 * removed and nothing left), then cleanupContainer, which re-establishes the
 * boundary parent first before its single rmdir.
 */
export async function finishContainer(container: RunContainer, io: ContainerRemovePorts, i: { runSettlement: string | null; caseSettlement: ReadonlyMap<string, string | null>; reported: readonly string[]; bases: readonly BaseAccount[]; left: readonly LeftItem[] }, ledger: Ledger): Promise<ContainerCleanup> {
  const unsettled = processesUnsettled({ run: i.runSettlement, cases: i.caseSettlement, reported: i.reported });
  return cleanupContainer(container, io, { processesUnsettled: unsettled, everyBaseRemoved: i.bases.every((b) => b.status === 'removed') && i.left.length === 0 }, ledger);
}

export function listInventory(): string {
  const c = inventoryCounts();
  const lines = INVENTORY.map((r) => `${r.id}  stage ${r.stage}  ${r.cls.padEnd(9)}  ${r.requirement.padEnd(15)}  ${r.title}`);
  const excluded = INVENTORY.flatMap((r) => (r.excludedAssertions ?? []).map((x) => `${r.id}: ${x}`));
  const history = INVENTORY.filter((r) => r.historicalNative !== undefined).map((r) => `${r.id}: ${r.historicalNative}`);
  const last = INVENTORY.filter((r) => r.order === 'last').map((r) => r.id);
  return `${lines.join('\n')}\n\n${c.total} rows: ${c.required} required, ${c.optional} optional, ${c.simulationOnly} simulation only, ${c.notTestable} not testable within the fixture boundary\nRequired rows: ${c.requiredFullyNative} fully native, ${c.requiredPartlyNative} partly native; ${c.excludedAssertions} assertions excluded from native execution (simulation only; 008A, 4C-2 and 4C-4 P-b): ${excluded.join('; ')}\nNot required: S3-W08, S3-W10 and S3-W14 simulation only (the null DACL never native, A-025-03; the empty DACL and the bad-output fault since 008A); S3-W15 optional in the matrix and not testable within the fixture boundary (simulated, S3-L31); S3-W17 optional\nRuns last in its stage: ${last.join(', ')} (the only case that declares a preserved object; a complete stage D ends with exit 0, or with exit 6, review required, if that object was preserved)\nHistorical native observation (never gate evidence for another fingerprint): ${history.join('; ')}\nAn excluded assertion is never native evidence; a PASS of a partly native row covers its native assertions only.\n`;
}

/**
 * 005B.3F.3D: the report's account of acknowledged historical regression
 * names (legacy %TEMP% listing; names only). Separate from the blocking
 * leftovers and from this run's fixtures; never described as removed,
 * verified, safe, owned or cleaned.
 */
export function acknowledgedSection(before: InventoryResult, after: InventoryResult): NonNullable<NativeReport['acknowledgedHistorical']> {
  const names = (i: InventoryResult) => (i.status === 'collected' ? [...(i.acknowledged ?? [])] : null);
  const sep = (i: InventoryResult) => (i.status !== 'collected' ? 'not collected' : i.separation === undefined ? 'not evaluated' : i.separation.separated ? 'separated' : i.separation.reason);
  return { source: ACKNOWLEDGED_SOURCE, wording: ACKNOWLEDGED_WORDING, before: names(before), after: names(after), separation: { before: sep(before), after: sep(after) } };
}

async function runStage(auth: NativeAuthorization, options: RunOptions, log: (s: string) => void): Promise<number> {
  const keepGoing = options.keepGoing;
  const stage = auth.stage;
  const started = new Date();
  fs.mkdirSync(OUTPUT_ROOT, { recursive: true }); // the output folder only; never a fixture
  const runDir = path.join(OUTPUT_ROOT, runFolderName(stage, started));
  fs.mkdirSync(runDir);
  const token = randomBytes(24).toString('hex');
  // 005B.3F.2: gate.json records the stage C private-creation authorization exactly as the gate issued it (stage D's prerequisite check reads it).
  const stageCPrivateCreation = auth.stageCPrivateCreation ?? null;
  fs.writeFileSync(path.join(runDir, 'gate.json'), `${JSON.stringify({ stage, fingerprint: auth.fingerprint, token, at: started.toISOString(), ...(stageCPrivateCreation !== null ? { stageCPrivateCreation } : {}) })}\n`, { flag: 'wx' });
  const ledger = new FileLedger(path.join(runDir, 'ledger.jsonl'));
  const createsFixtures = stage === 'C' || stage === 'D';
  // A-025-07 (005B.3F.2: %LOCALAPPDATA%\br-s3-*, and the legacy %TEMP%\br-s3-* names): the physical inventory, collected separately from the registered accounting.
  const beforeInv: InventoryResult = process.platform === 'win32' ? await localFixtureInventory(windowsInventoryPorts()) : { status: 'not-applicable' };
  const before = beforeInv.status === 'collected' ? beforeInv.names : [];
  const cases: CaseRecord[] = [];
  const accounting = emptyAccounting();
  const notice: string[] = [
    'Prepared in Assignment 005B.3E (S3.4). Native evidence only for cases marked "native"; nothing here is simulated.',
    'Stages C and D (design R, 005B.3F.2) create one private run container %LOCALAPPDATA%\\br-s3-<random> and one private case base b-<random> per case inside it, and remove only what this run registered, non-recursively, the container last.',
    'local-detail.json and ledger.jsonl stay on this PC unless the Architect asks for them; report.md and report.json are the shareable files.',
  ];
  notice.push('The null-DACL test variant is excluded from native execution (A-025-03): never created. Since 008A the empty-DACL and no-user-entry variants, the exit-after-create part of S3-W12 and S3-W14 are simulation-only as well (4C-1, 4C-2, 4C-4 P-b); what a row does not run natively is reported as excluded, never as native evidence.');
  if (stage === 'D') notice.push('S3-W24 runs last and is the only case that declares a preserved object: a complete stage D ends with exit 0, or with exit 6 (CONDITIONAL_COMPLETION_REVIEW_REQUIRED) if that object was preserved. Exit 6 is never a clean pass, and neither exit is native acceptance. S3-W24 claims are credited one by one, only when observed.');
  let container: RunContainer | null = null;
  let containerAccount: ContainerAccount | null = null;
  let runProblem: { kind: 'blocked' | 'harness'; detail: string } | null = null;
  const runLeft: LeftItem[] = [];
  let parent: NativeReport['parent'] = null;
  const runSettlement: CaseRecord['settlement'] = [];
  /** A-027-04: run-level ledger state (null: settled, every process observed to end). */
  let runSettled: string | null = null;
  /** A-027-04: per case that started, its ledger state (null only after a settlement with every process observed to end). */
  const caseSettlement = new Map<string, string | null>();
  let priorLocal: Identity[] | null = null;
  let stop: string | null = null;
  let preStop: { kind: 'earlier-fixtures' | 'inventory-unavailable'; detail: string } | null = null;
  if (createsFixtures && beforeInv.status !== 'collected') preStop = { kind: 'inventory-unavailable', detail: `the fixture inventory could not be collected before the run (${beforeInv.status === 'unavailable' ? beforeInv.reason : beforeInv.status}); nothing was run` };
  else if (createsFixtures && before.length > 0) preStop = { kind: 'earlier-fixtures', detail: `earlier fixture folders are still present (${before.length}: ${describeBlocking(beforeInv)}); run stage E and stop for Architect review; never remove anything before that review` };
  if (preStop !== null) stop = preStop.detail;
  const cports = createsFixtures && process.platform === 'win32' ? windowsContainerPorts() : null;
  if (createsFixtures) activateDescriptorPolicy(auth); // stage C: private only; D: the test descriptors (never the null DACL)
  if (stop === null && createsFixtures) {
    // Design R steps 1 and 2: both sources of Local, the real chain, both detections, owner set, G9, G10, token.
    const v = await verifyLocalParent(cports!);
    if (!v.ok) {
      stop = `the Local application data folder failed verification: ${v.reason}`;
      runProblem = { kind: 'blocked', detail: stop };
    } else {
      const lengths = layoutLengths(v.v.local.path.length);
      parent = { local: 'LOCALAPPDATA and the known-folder API agree', facts: v.v.facts, layout: { local: lengths.local, container: lengths.container, base: lengths.base, longestTarget: lengths.longestTarget, maxLocal: lengths.maxLocal } };
      priorLocal = [...v.v.local.chain.map((c) => c.identity), v.v.local.identity];
      // Step 3: the run container, with its own process ledger settled before anything else happens.
      const plg = new ProcessLedger();
      setProcessLedger(plg);
      runSettled = NEVER_SETTLED;
      let cr: Awaited<ReturnType<typeof createRunContainer>>;
      try {
        cr = await createRunContainer(cports!, v.v.local, ledger);
      } catch (e) {
        cr = { ok: false, reason: `the run container creation failed with an exception (${e instanceof Error ? e.message : String(e)})`, created: null, unproven: null, harness: true };
      }
      const st = await settleLedger(plg);
      runSettlement.push(...st.processes);
      runSettled = st.state;
      if (cr.ok) container = cr.container;
      else {
        container = cr.created; // proven created but failed verification: cleaned up (empty) at the end
        stop = `the run container was not prepared: ${cr.reason}`;
        runProblem = { kind: cr.harness ? 'harness' : 'blocked', detail: stop };
        if (cr.unproven !== null) {
          runLeft.push({ base: cr.unproven.name, container: cr.unproven.name, rel: '', reason: `not removed: ${cr.unproven.reason}`, provenance: cr.unproven.provenance, path: cr.unproven.path, declared: false });
          containerAccount = { name: cr.unproven.name, status: 'left', reason: cr.unproven.reason };
        }
      }
      if (runSettled !== null) {
        stop = `a helper process of the run container creation was not confirmed ended (${runSettled}); nothing further was run`;
        runProblem = runProblem ?? { kind: 'harness', detail: stop };
      }
    }
  }
  const removePorts = process.platform === 'win32' ? windowsRemovePorts() : null;
  // 008A: a case list that breaks the preservation rules runs nothing (a harness error, never a partial run).
  const planProblem = preservationPlanProblem(stage, STAGE_CASES[stage]);
  if (planProblem !== null && stop === null) {
    stop = `the stage's case list is not valid: ${planProblem}; nothing was run`;
    runProblem = runProblem ?? { kind: 'harness', detail: stop };
  }
  for (const c of STAGE_CASES[stage]) {
    const row = INVENTORY.find((r) => r.id === c.id)!;
    const rec: CaseRecord = { id: c.id, title: row.title, evidence: 'native', expected: row.expected, outcome: 'SKIP', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0 };
    cases.push(rec);
    if (stop !== null) {
      rec.evidence = 'not-run';
      rec.detail.push(`not run: ${stop}`);
      continue;
    }
    const t0 = Date.now();
    log(`--- ${c.id} ${row.title}\n`);
    const ctx: CaseContext = { auth, runDir, token, note: (l) => rec.detail.push(l), process: (role, ended) => rec.processes.push({ role, ended }), excluded: (a) => {
        rec.excluded.push(a);
        rec.assertions.push({ id: 'excluded', status: 'excluded', evidence: a });
      }, assertion: (id, status, evidence) => rec.assertions.push({ id, status, evidence }) };
    // A-025-06: a fresh process ledger for this case; every process it starts is registered at its start.
    const plg = new ProcessLedger();
    setProcessLedger(plg);
    caseSettlement.set(c.id, NEVER_SETTLED); // A-027-04: unsettled until a settlement positively observes every process end
    const settle = async (): Promise<string | null> => {
      const st = await settleLedger(plg);
      rec.settlement = st.processes;
      caseSettlement.set(c.id, st.state);
      if (st.error !== null) throw new Error(st.error); // reported by the caller as "process settlement failed"
      return st.state;
    };
    const runBody = async (b: FixtureBase | null): Promise<CaseOutcome> => {
      try {
        return (await c.body(ctx, b)).outcome;
      } catch (e) {
        if (e instanceof Blocked) {
          rec.detail.push(`blocked: ${e.message}`);
          return 'BLOCKED';
        }
        if (e instanceof HarnessError) {
          rec.bodyError = `harness: ${e.message}`;
          return 'HARNESS_ERROR';
        }
        rec.failureKind = e instanceof Expectation ? e.failureClass : 'exception'; // 008F.1: decides whether the stage may continue
        throw e;
      }
    };
    if (!c.needsBase) {
      try {
        rec.outcome = await runBody(null);
      } catch (e) {
        rec.outcome = 'FAIL';
        rec.bodyError = e instanceof Error ? e.message : String(e);
      }
      try {
        rec.cleanupSkipped = await settle();
      } catch (e) {
        rec.cleanupSkipped = `process settlement failed: ${e instanceof Error ? e.message : String(e)}`;
      }
    } else {
      // Design R step 4: this case's own private base inside the run container (its helper process is in the case ledger).
      let created: Awaited<ReturnType<typeof createCaseBase>>;
      try {
        created = await createCaseBase(cports!, container!, ledger);
      } catch (e) {
        created = { ok: false, reason: `case base creation failed with an exception (${e instanceof Error ? e.message : String(e)})`, created: null, unproven: null, harness: true };
      }
      const base = created.ok ? created.base : created.created;
      if (!created.ok) rec.detail.push(`case base not prepared: ${created.reason}`);
      if (base === null) {
        rec.outcome = created.ok || created.harness ? 'HARNESS_ERROR' : 'BLOCKED';
        try {
          rec.cleanupSkipped = await settle();
        } catch (e) {
          rec.cleanupSkipped = `process settlement failed: ${e instanceof Error ? e.message : String(e)}`;
        }
        if (!created.ok && created.unproven !== null) {
          // Never removed, never adopted: an interrupted or unproven base is reported and keeps the container.
          const item: LeftItem = { base: created.unproven.name, container: container!.name, rel: '', reason: `not removed: ${created.unproven.reason}`, caseId: c.id, path: created.unproven.path, provenance: created.unproven.provenance, declared: false };
          rec.fixtures.left.push(item);
          accounting.left.push(item);
          rec.fixtures.bases.push({ name: created.unproven.name, caseId: c.id, status: 'left' });
          accounting.bases.push({ name: created.unproven.name, caseId: c.id, status: 'left' });
        }
      } else {
        accounting.basesCreated++;
        rec.fixtures.basesCreated++;
        const out = await runWithBase(base, removePorts!, async (b) => (created.ok ? runBody(b) : ('HARNESS_ERROR' as CaseOutcome)), { beforeCleanup: settle });
        rec.outcome = out.bodyError !== null ? 'FAIL' : (out.value ?? 'HARNESS_ERROR');
        if (out.bodyError !== null) rec.bodyError = out.bodyError;
        rec.cleanupError = out.cleanupError;
        rec.cleanupSkipped = out.cleanupSkipped;
        const cl = out.cleanup;
        const item = (l: { rel: string; reason: string; descriptor?: string; provenance?: string }): LeftItem => ({ base: base.name, container: container!.name, rel: l.rel, reason: l.reason, caseId: c.id, path: l.rel === '' ? base.path : base.abs(l.rel), ...(l.descriptor !== undefined ? { descriptor: l.descriptor } : {}), ...(l.provenance !== undefined ? { provenance: l.provenance } : {}) });
        const preserved = markDeclared(out.preserved.map(item), []);
        for (const item of preserved) {
          rec.fixtures.left.push(item);
          accounting.left.push(item);
        }
        const registered = base.registered().length;
        rec.fixtures.objectsCreated += registered;
        accounting.objectsCreated += registered;
        if (cl !== null) {
          rec.fixtures.removed += cl.removed.length + (cl.complete ? 1 : 0);
          accounting.removed += cl.removed.length + (cl.complete ? 1 : 0);
          rec.fixtures.vanished += cl.vanished.length;
          accounting.vanished += cl.vanished.length;
          const items = markDeclared(cl.left.map(item), c.mayPreserve ?? []);
          for (const item of items) {
            rec.fixtures.left.push(item);
            accounting.left.push(item);
          }
          ledger.append({ event: 'cleanup', base: base.name, removed: cl.removed.length, left: cl.left.length });
        }
        // A-025-07: the registered account of this base (reconciled with the final inventory below).
        const status: BaseAccount['status'] = cl !== null && cl.complete ? 'removed' : rec.fixtures.left.some((l) => l.base === base.name) ? 'left' : 'unaccounted';
        rec.fixtures.bases.push({ name: base.name, caseId: c.id, status });
        accounting.bases.push({ name: base.name, caseId: c.id, status });
      }
    }
    // 008A (A-037-02): a claim is credited only with this case's complete process settlement (every process observed to end).
    rec.assertions = withdrawUnsettledClaims(rec.assertions, caseSettlement.get(c.id) === null && rec.processes.every((p) => p.ended));
    rec.durationMs = Date.now() - t0;
    log(`    ${rec.outcome}${rec.bodyError !== null ? `: ${rec.bodyError}` : ''}${rec.cleanupError !== null ? ` [cleanup: ${rec.cleanupError}]` : ''}\n`);
    stop = stopReason(rec, keepGoing);
    // 008F: past a continuable failure only after the run container is confirmed intact and empty.
    if (stop === null && rec.outcome === 'FAIL' && container !== null) stop = continuationProblem(rec, await ownContainerListing(container, null));
    if (stop === null && rec.outcome === 'FAIL') rec.detail.push('continued after this continuable failure: processes ended, fixtures removed, run container empty (--keep-going); the case stays FAIL');
  }
  // Design R step 5: the run container last, only when every case base was removed and nothing unproven was recorded inside it.
  let containerChildren: InventoryResult = { status: 'not-applicable' };
  if (container !== null) {
    // A-027-04: never before every run-level and case-level process is positively confirmed ended.
    const reported = cases.flatMap((c) => c.processes.filter((p) => !p.ended).map((p) => `${c.id}: ${p.role} (not observed to end by the case)`));
    const cc = await finishContainer(container, windowsContainerRemovePorts(), { runSettlement: runSettled, caseSettlement, reported, bases: accounting.bases, left: accounting.left }, ledger);
    containerAccount = { name: container.name, status: cc.removed ? 'removed' : 'left', reason: cc.reason };
    if (!cc.removed) {
      const declared = /^contains objects that were left in place/.test(cc.reason ?? '') && accounting.left.length > 0 && accounting.left.every((l) => l.declared === true);
      runLeft.push({ base: container.name, container: container.name, rel: '', reason: cc.reason ?? 'not removed', provenance: container.provenance, path: container.path, declared });
    }
    // A-027-02: listed only through the guarded path (never after a boundary failure at cleanup; unavailable stays unavailable).
    containerChildren = await ownContainerListing(container, cc);
  }
  resetDescriptorPolicy();
  accounting.container = containerAccount;
  accounting.runLeft = runLeft;
  const afterInv: InventoryResult = process.platform === 'win32' ? await localFixtureInventory(windowsInventoryPorts(), priorLocal) : { status: 'not-applicable' };
  const after = afterInv.status === 'collected' ? afterInv.names : [];
  const reconciliation = reconcileInventory({ createsFixtures, before: beforeInv, after: afterInv, bases: accounting.bases, left: [...accounting.left, ...runLeft], vanished: accounting.vanished, ...(createsFixtures ? { container: containerAccount, containerChildren } : {}) });
  const unresolved = [...runSettlement.filter((p) => p.outcome === 'unresolved').map((p) => `run container: ${p.role}`), ...cases.flatMap((c) => [...c.settlement.filter((p) => p.outcome === 'unresolved').map((p) => `${c.id}: ${p.role}`), ...c.processes.filter((p) => !p.ended).map((p) => `${c.id}: ${p.role} (not observed to end by the case)`)])];
  const git = readGitRevision(REPO_ROOT);
  const report: NativeReport = {
    schemaVersion: NATIVE_SUITE_SCHEMA,
    tool: NATIVE_SUITE_TOOL,
    toolVersion: NATIVE_SUITE_VERSION,
    assignment: NATIVE_SUITE_ASSIGNMENT,
    stage,
    tier: auth.tier,
    startedAt: started.toISOString(),
    endedAt: new Date().toISOString(),
    source: { gitRevision: git.revision === null ? null : git.revision.slice(0, 12), sourceFingerprint: auth.fingerprint },
    environment: { platform: process.platform, node: process.versions.node, powershell: process.platform === 'win32' ? await powershellVersion() : null, osRelease: os.release() },
    binaries: binaryFacts(),
    cases,
    totals: totalsOf(cases),
    fixtures: accounting,
    leftovers: { before, after },
    acknowledgedHistorical: acknowledgedSection(beforeInv, afterInv),
    inventory: { before: beforeInv.status === 'unavailable' ? `unavailable: ${beforeInv.reason}` : beforeInv.status, after: afterInv.status === 'unavailable' ? `unavailable: ${afterInv.reason}` : afterInv.status },
    reconciliation,
    completion: 'HARNESS_ERROR',
    completionReasons: [],
    unresolvedProcesses: unresolved,
    stop,
    excludedAssertions: cases.flatMap((c) => c.excluded.map((x) => `${c.id}: ${x}`)),
    exitCode: 0,
    sanitization: { status: 'PASS', findings: [] },
    notice,
    authorization: { stageCPrivateCreation },
    parent,
    runProblem,
  };
  const decision = decideCompletion({ cases, preStop, reconciliation, unresolvedProcesses: unresolved, runLeft, runProblem });
  report.exitCode = decision.exitCode;
  report.completion = decision.completion;
  report.completionReasons = decision.reasons;
  fs.writeFileSync(path.join(runDir, 'local-detail.json'), `${JSON.stringify(report, null, 2)}\n`);
  const sctx = sanitizeContext(process.env, REPO_ROOT, process.platform === 'win32');
  const shareable = sanitizeValue(report, sctx);
  const json = `${JSON.stringify(shareable, null, 2)}\n`;
  const md = renderMarkdown(shareable);
  const findings = sanitizationFindings([json, md], sctx);
  if (findings.length > 0) {
    report.sanitization = { status: 'FAIL', findings };
    report.exitCode = 1;
    report.completion = 'HARNESS_ERROR';
    report.completionReasons = [...report.completionReasons, 'the shareable report failed its sanitization check'];
    fs.writeFileSync(path.join(runDir, 'local-detail.json'), `${JSON.stringify(report, null, 2)}\n`);
    log(`Sanitization check FAILED (${findings.join(', ')}): the shareable report was not written. local-detail.json is in ${runDir}\n`);
  } else {
    fs.writeFileSync(path.join(runDir, 'report.json'), json);
    fs.writeFileSync(path.join(runDir, 'report.md'), md);
  }
  ledger.append({ event: 'run-complete' });
  log(`\nStage ${stage}: ${report.completion}${report.completion === 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED' ? ' (stop for Architect review; remove nothing)' : ''}; ${Object.entries(report.totals).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ') || 'no cases'}; fixtures left ${accounting.left.length}; exit ${report.exitCode}\n`);
  log(`Reports: ${path.relative(REPO_ROOT, runDir)}\n`);
  return report.exitCode;
}

export async function main(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const fp = sourceFingerprint(REPO_ROOT).fingerprint;
  const b = binaryFacts();
  const g = evaluateGate({ platform: process.platform, argv, env: process.env, fingerprint: fp, stageCPassed: (f) => stageCPassed(f), testHelper: { sha256Prefix: b.testVariantHelper, pinMatches: b.pinsMatch.testVariantHelper } });
  if (!g.ok) {
    log(`Refused: ${g.reason}\nNothing was run.\n`);
    return 2;
  }
  if (g.list) {
    log(listInventory());
    return 0;
  }
  log(`Boardroom S3 native suite, stage ${g.auth.stage}; source fingerprint ${fp}\n`);
  return runStage(g.auth, g.options, log);
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));

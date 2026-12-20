/**
 * Final completion of a native stage (Assignment 005B.3E.2).
 *
 * Two separate accounts exist at the end of a run:
 *   - the registered fixture accounting: every base this run created, and
 *     for each one whether the cleanup removed it or left it (with the
 *     objects left and why), plus objects that vanished;
 *   - the physical inventory: the %TEMP%\br-s3-* names present before and
 *     after the run (read by name only; nothing of %TEMP% is adopted,
 *     inspected further or removed).
 * A-025-07: both are reconciled before the outcome is decided. A mismatch
 * (an unexpected base, a preserved base missing, a removed base still
 * present, a base without an account, vanished objects) or an inventory
 * that could not be collected never yields exit 0 or 6.
 *
 * Exit code 6 (CONDITIONAL_COMPLETION_REVIEW_REQUIRED, Architect decision
 * in 005B.3E.2) is allowed only when every case passed and the only
 * objects left are helper output that the case declared it may preserve,
 * left because its creation could not be proven, inside this run's own
 * registered base, with every process positively ended, no other leftover,
 * no removal failure, no vanished object, no boundary or identity problem,
 * a reconciled inventory and local evidence that names each object. It is
 * not a clean PASS and not native acceptance: stop for Architect review.
 *
 * Pure: the runner (tools/native-s3/run.ts) gathers the facts, this module
 * decides; the cloud tests (s28) drive it directly.
 */
import type { CaseRecord, LeftItem } from './evidence.ts';

/** The run-level result classes (005B.3E.2 section 4). */
export type RunCompletion = 'PASS' | 'FAIL' | 'BLOCKED' | 'SKIP' | 'HARNESS_ERROR' | 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED';

/** One physical inventory of %TEMP%\br-s3-* names. */
export type InventoryResult = { status: 'collected'; names: string[] } | { status: 'unavailable'; reason: string } | { status: 'not-applicable' };

/** How the registered accounting ended for one base this run created. */
export interface BaseAccount {
  name: string;
  caseId: string;
  status: 'removed' | 'left' | 'unaccounted';
}

export interface Reconciliation {
  ok: boolean;
  /** Each mismatch, in plain words (local names only; sanitized for sharing). */
  problems: string[];
  /** Inventory problems that make the outcome a harness error rather than a fixture mismatch. */
  inventoryUnavailable: boolean;
  /** Bases present before and after this run: earlier runs' fixtures, never claimed, adopted or removed. */
  historical: string[];
  /** This run's bases that are still present (preserved), by name. */
  preserved: string[];
}

export interface ReconcileInput {
  /** C and D create fixtures; A, B and E never do. */
  createsFixtures: boolean;
  before: InventoryResult;
  after: InventoryResult;
  bases: readonly BaseAccount[];
  left: readonly LeftItem[];
  vanished: number;
}

/** A-025-07: reconciles the registered accounting with the physical inventory. */
export function reconcileInventory(i: ReconcileInput): Reconciliation {
  const problems: string[] = [];
  let inventoryUnavailable = false;
  for (const [when, inv] of [['before', i.before], ['after', i.after]] as const) {
    if (inv.status === 'unavailable') {
      inventoryUnavailable = true;
      problems.push(`the fixture inventory ${when} the run could not be collected (${inv.reason})`);
    } else if (inv.status === 'not-applicable' && (i.createsFixtures || i.bases.length > 0)) {
      inventoryUnavailable = true;
      problems.push(`no fixture inventory ${when} the run, although this stage creates fixtures`);
    }
  }
  const before = i.before.status === 'collected' ? i.before.names : [];
  const after = i.after.status === 'collected' ? i.after.names : [];
  const own = new Set(i.bases.map((b) => b.name));
  const leftBases = new Set(i.bases.filter((b) => b.status === 'left').map((b) => b.name));
  for (const b of i.bases) {
    if (b.status === 'unaccounted') problems.push(`incomplete fixture accounting: base ${b.name} (${b.caseId}) has no cleanup account`);
    if (before.includes(b.name)) problems.push(`base ${b.name} (${b.caseId}) was already present before this run created it`);
  }
  for (const l of i.left) {
    if (!own.has(l.base)) problems.push(`a left object names a base this run did not create (${l.base})`);
    else if (!leftBases.has(l.base)) problems.push(`incomplete fixture accounting: an object of base ${l.base} was left, but the base is not accounted as left`);
  }
  for (const name of leftBases) {
    if (!i.left.some((l) => l.base === name)) problems.push(`incomplete fixture accounting: base ${name} is accounted as left, but no left object of it is recorded`);
  }
  if (i.after.status === 'collected') {
    for (const b of i.bases) {
      const present = after.includes(b.name);
      if (b.status === 'removed' && present) problems.push(`base ${b.name} (${b.caseId}) is recorded as removed but is still present`);
      if (b.status === 'left' && !present) problems.push(`base ${b.name} (${b.caseId}) is recorded as preserved but is missing from the final inventory (unexplained)`);
    }
    for (const n of after) {
      if (own.has(n)) continue;
      if (before.includes(n)) continue;
      problems.push(`unexpected fixture base ${n}: present after the run, not created or recorded by it, not present before (never adopted or removed)`);
    }
    if (i.before.status === 'collected') {
      for (const n of before) if (!after.includes(n)) problems.push(`historical fixture base ${n} disappeared during the run (this run never removes what it did not create)`);
    }
  }
  if (i.vanished > 0) problems.push(`${i.vanished} registered object(s) vanished without this run removing them (unexplained)`);
  return {
    ok: problems.length === 0,
    problems,
    inventoryUnavailable,
    historical: before.filter((n) => after.includes(n) && !own.has(n)),
    preserved: i.bases.filter((b) => b.status === 'left' && after.includes(b.name)).map((b) => b.name),
  };
}

export interface CompletionInput {
  cases: readonly CaseRecord[];
  /** Why the run refused to start its cases, or null (exit 5 or 1 before any case). */
  preStop: { kind: 'earlier-fixtures' | 'inventory-unavailable'; detail: string } | null;
  reconciliation: Reconciliation;
  unresolvedProcesses: readonly string[];
}

export interface CompletionDecision {
  exitCode: number;
  completion: RunCompletion;
  reasons: string[];
}

const isDirectChild = (rel: string): boolean => rel !== '' && !/[\\/]/.test(rel);
const containsReason = /^contains (an object|objects) that (was|were) left in place/;

/**
 * Why each left item does or does not qualify for conditional completion
 * (empty: every item qualifies). The conditions are the Architect's list.
 */
export function conditionalBlockers(cases: readonly CaseRecord[], r: Reconciliation): string[] {
  const out: string[] = [];
  if (!r.ok) out.push('the fixture accounting does not reconcile with the final inventory');
  for (const c of cases) {
    const left = c.fixtures.left;
    if (left.length === 0) continue;
    if (c.outcome !== 'PASS') out.push(`${c.id}: the case did not pass (${c.outcome})`);
    if (c.settlement.some((p) => p.outcome === 'unresolved') || c.processes.some((p) => !p.ended)) out.push(`${c.id}: a process was not confirmed ended`);
    if (c.cleanupSkipped !== null) out.push(`${c.id}: cleanup was not started`);
    if (c.cleanupError !== null && !c.cleanupError.startsWith('fixture left in place:')) out.push(`${c.id}: cleanup or removal failure (${c.cleanupError})`);
    if (c.fixtures.vanished > 0) out.push(`${c.id}: objects vanished`);
    for (const l of left) {
      const where = `${c.id} ${l.base}${l.rel === '' ? '' : `\\${l.rel}`}`;
      if (l.rel === '') {
        if (!containsReason.test(l.reason) || l.declared !== true) out.push(`${where}: the base was left for another reason (${l.reason})`);
        continue;
      }
      if (l.declared !== true) out.push(`${where}: not declared by the case (${l.reason})`);
      if (!isDirectChild(l.rel)) out.push(`${where}: not a declared direct child of the registered base`);
      if (!l.reason.startsWith('not removed: not proven created by this run')) out.push(`${where}: left for a reason other than unproven creation ownership`);
      if (l.provenance === 'created') out.push(`${where}: proven created, so it should have been removed`);
      if (l.path === undefined || l.caseId === undefined) out.push(`${where}: the local evidence does not name the object`);
    }
  }
  return out;
}

/** Decides the exit code and completion class. Unexpected leftovers and unresolved processes always override conditional completion. */
export function decideCompletion(i: CompletionInput): CompletionDecision {
  if (i.preStop?.kind === 'earlier-fixtures') return { exitCode: 5, completion: 'BLOCKED', reasons: [i.preStop.detail] };
  if (i.preStop?.kind === 'inventory-unavailable') return { exitCode: 1, completion: 'HARNESS_ERROR', reasons: [i.preStop.detail] };
  const count = (o: CaseRecord['outcome']) => i.cases.filter((c) => c.outcome === o).length;
  const left = i.cases.flatMap((c) => c.fixtures.left);
  const rec = i.reconciliation;
  if (count('FAIL') > 0) return { exitCode: 1, completion: 'FAIL', reasons: [`${count('FAIL')} case(s) failed`, ...rec.problems] };
  if (count('HARNESS_ERROR') > 0) return { exitCode: 1, completion: 'HARNESS_ERROR', reasons: [`${count('HARNESS_ERROR')} harness error(s)`, ...rec.problems] };
  if (rec.inventoryUnavailable) return { exitCode: 1, completion: 'HARNESS_ERROR', reasons: rec.problems };
  const undeclared = left.filter((l) => l.declared !== true);
  const skipped = i.cases.filter((c) => c.cleanupSkipped !== null || (c.cleanupError !== null && !c.cleanupError.startsWith('fixture left in place:')));
  if (i.unresolvedProcesses.length > 0 || undeclared.length > 0 || skipped.length > 0 || !rec.ok) {
    return {
      exitCode: 3,
      completion: 'FAIL',
      reasons: [
        ...i.unresolvedProcesses.map((p) => `process not confirmed ended: ${p}`),
        ...undeclared.map((l) => `left, not declared: ${l.base}${l.rel === '' ? '' : `\\${l.rel}`} (${l.reason})`),
        ...skipped.map((c) => `${c.id}: ${c.cleanupSkipped ?? c.cleanupError}`),
        ...rec.problems,
      ],
    };
  }
  if (count('BLOCKED') > 0) return { exitCode: 4, completion: 'BLOCKED', reasons: [`${count('BLOCKED')} case(s) blocked`] };
  if (left.length > 0) {
    const blockers = conditionalBlockers(i.cases, rec);
    if (blockers.length > 0) return { exitCode: 3, completion: 'FAIL', reasons: blockers };
    return { exitCode: 6, completion: 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED', reasons: [`${left.filter((l) => l.rel !== '').length} declared helper object(s) preserved without creation evidence; stop for Architect review; run only authorized evidence collection (stage E); never remove them before review`] };
  }
  if (count('PASS') === 0) return { exitCode: 4, completion: 'SKIP', reasons: ['no case produced a native observation'] };
  return { exitCode: 0, completion: 'PASS', reasons: [] };
}

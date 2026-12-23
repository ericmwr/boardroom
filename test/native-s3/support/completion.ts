/**
 * Final completion of a native stage (Assignment 005B.3E.2).
 *
 * Two separate accounts exist at the end of a run:
 *   - the registered fixture accounting: every base this run created, and
 *     for each one whether the cleanup removed it or left it (with the
 *     objects left and why), plus objects that vanished;
 *   - the physical inventory: the %LOCALAPPDATA%\br-s3-* names present
 *     before and after the run (005B.3F.2, design R; read by name only;
 *     nothing else of Local is adopted, inspected further or removed), and,
 *     at the case-base level, the names inside this run's own container
 *     (listed only after its identity is re-observed, container.ts
 *     listOwnContainer). The 005B.3E single-level form (bases directly in
 *     the listed folder) remains for the POSIX simulations.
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
import { type ClassifiedName, reconcileAcknowledged, type Separation } from './legacy-names.ts';

/** The run-level result classes (005B.3E.2 section 4). */
export type RunCompletion = 'PASS' | 'FAIL' | 'BLOCKED' | 'SKIP' | 'HARNESS_ERROR' | 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED';

/**
 * One physical inventory. `names`: every BLOCKING name (Design R
 * %LOCALAPPDATA%\br-s3-* names, and legacy %TEMP% names with the legacy
 * mark), exactly as before 005B.3F.3D. 005B.3F.3D (O-L1, A-029-01):
 * `acknowledged` holds the acknowledged historical regression names of the
 * legacy %TEMP% listing (names only; never fixtures, never this run's,
 * never ownership), `blocking` the class of each blocking name, and
 * `separation` the location-separation verdict. Absent fields mean none.
 */
export type InventoryResult =
  | { status: 'collected'; names: string[]; acknowledged?: string[]; blocking?: ClassifiedName[]; separation?: Separation }
  | { status: 'unavailable'; reason: string }
  | { status: 'not-applicable' };

/** 005B.3F.2: how the registered accounting ended for this run's container. */
export interface ContainerAccount {
  name: string;
  status: 'removed' | 'left' | 'unaccounted';
  /** Why it was left (null when removed). */
  reason: string | null;
}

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
  /**
   * 005B.3F.3D: acknowledged historical regression names present both before
   * and after the run (legacy %TEMP% listing; names only; never removed,
   * verified, owned or cleaned by any run). Optional for older reports.
   */
  acknowledged?: string[];
}

/** O-L3 (005B.3F.3D): the acknowledged sets before and after a run, when both inventories were collected. */
function acknowledgedProblems(before: InventoryResult, after: InventoryResult): { problems: string[]; kept: string[] } {
  if (before.status !== 'collected' || after.status !== 'collected') return { problems: [], kept: [] };
  const b = before.acknowledged ?? [];
  const a = after.acknowledged ?? [];
  return { problems: reconcileAcknowledged(b, a), kept: b.filter((n) => a.includes(n)) };
}

export interface ReconcileInput {
  /** C and D create fixtures; A, B and E never do. */
  createsFixtures: boolean;
  before: InventoryResult;
  after: InventoryResult;
  bases: readonly BaseAccount[];
  left: readonly LeftItem[];
  vanished: number;
  /**
   * 005B.3F.2 (design R): this run's container, or null when none was
   * created (and nothing was left at its name). Absent: the 005B.3E
   * single-level form (bases are listed directly).
   */
  container?: ContainerAccount | null;
  /** Design R: the names inside this run's own container after the run ('not-applicable' when it was removed or never created). */
  containerChildren?: InventoryResult;
}

/** A-025-07 (005B.3F.2: both levels): reconciles the registered accounting with the physical inventory. */
export function reconcileInventory(i: ReconcileInput): Reconciliation {
  if (i.container !== undefined) return reconcileDesignR(i, i.container, i.containerChildren ?? { status: 'not-applicable' });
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
  const ack = acknowledgedProblems(i.before, i.after);
  problems.push(...ack.problems);
  return {
    ok: problems.length === 0,
    problems,
    inventoryUnavailable,
    historical: before.filter((n) => after.includes(n) && !own.has(n)),
    preserved: i.bases.filter((b) => b.status === 'left' && after.includes(b.name)).map((b) => b.name),
    acknowledged: ack.kept,
  };
}

export interface CompletionInput {
  cases: readonly CaseRecord[];
  /** Why the run refused to start its cases, or null (exit 5 or 1 before any case). */
  preStop: { kind: 'earlier-fixtures' | 'inventory-unavailable'; detail: string } | null;
  reconciliation: Reconciliation;
  unresolvedProcesses: readonly string[];
  /** 005B.3F.2: run-level left records (the run container, or an unproven container or base), outside every case. */
  runLeft?: readonly LeftItem[];
  /**
   * 005B.3F.2: why the run could not prepare its fixture parent or run
   * container (null: it could). `blocked`: refused by evidence (the Local
   * chain, the layout, a name collision); `harness`: the harness itself
   * failed. Neither is ever a pass; a leftover still decides exit 3 first.
   */
  runProblem?: { kind: 'blocked' | 'harness'; detail: string } | null;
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
      if (l.rel === '' && l.container === l.base) {
        // 005B.3F.2: the run container, left only because it holds a declared preserved base.
        if (!containsReason.test(l.reason) || l.declared !== true) out.push(`${where}: the run container was left for another reason (${l.reason})`);
        continue;
      }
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
  const runLeft = i.runLeft ?? [];
  const left = [...i.cases.flatMap((c) => c.fixtures.left), ...runLeft];
  const rec = i.reconciliation;
  // 008F: a failure hides nothing that was left; a declared preserved object keeps its own review.
  const leftNote = left.length === 0 ? [] : [`${left.length} object(s) left in place (${left.filter((l) => l.declared === true).length} declared): never remove them before Architect review`];
  if (count('FAIL') > 0) return { exitCode: 1, completion: 'FAIL', reasons: [`${count('FAIL')} case(s) failed`, ...leftNote, ...rec.problems] };
  if (count('HARNESS_ERROR') > 0) return { exitCode: 1, completion: 'HARNESS_ERROR', reasons: [`${count('HARNESS_ERROR')} harness error(s)`, ...rec.problems] };
  if (i.runProblem?.kind === 'harness') return { exitCode: 1, completion: 'HARNESS_ERROR', reasons: [i.runProblem.detail, ...runLeft.map((l) => `left, not declared: ${l.base} (${l.reason})`), ...rec.problems] };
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
  if (i.runProblem?.kind === 'blocked') return { exitCode: 4, completion: 'BLOCKED', reasons: [i.runProblem.detail] };
  if (count('BLOCKED') > 0) return { exitCode: 4, completion: 'BLOCKED', reasons: [`${count('BLOCKED')} case(s) blocked`] };
  if (left.length > 0) {
    const blockers = conditionalBlockers(i.cases, rec);
    // 005B.3F.2: the run container may be left only because it holds declared preserved helper output.
    for (const l of runLeft) if (l.declared !== true || !containsReason.test(l.reason) || l.rel !== '' || l.container !== l.base) blockers.push(`${l.base}: the run container was left for another reason (${l.reason})`);
    if (blockers.length > 0) return { exitCode: 3, completion: 'FAIL', reasons: blockers };
    return { exitCode: 6, completion: 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED', reasons: [`${left.filter((l) => l.rel !== '').length} declared helper object(s) preserved without creation evidence; stop for Architect review; run only authorized evidence collection (stage E); never remove them before review`] };
  }
  if (count('PASS') === 0) return { exitCode: 4, completion: 'SKIP', reasons: ['no case produced a native observation'] };
  return { exitCode: 0, completion: 'PASS', reasons: [] };
}

/**
 * 005B.3F.2: the two-level reconciliation of design R.
 *   Container level (%LOCALAPPDATA%\br-s3-*): this run's container must be
 *   absent before; present after exactly when it is accounted as left;
 *   absent after when removed; no other new name; every earlier name still
 *   there (never removed by this run).
 *   Case-base level (inside this run's container): when the container is
 *   still present, its listing must be collected and must hold exactly the
 *   bases accounted as left (no removed base, no unknown entry); when it was
 *   removed, every base must be accounted as removed.
 * Unknown entries, unexplained disappearance, a missing listing or an
 * unaccounted container or base never give exit 0 or 6.
 */
function reconcileDesignR(i: ReconcileInput, c: ContainerAccount | null, children: InventoryResult): Reconciliation {
  const problems: string[] = [];
  let inventoryUnavailable = false;
  for (const [when, inv] of [['before', i.before], ['after', i.after]] as const) {
    if (inv.status === 'unavailable') {
      inventoryUnavailable = true;
      problems.push(`the fixture inventory ${when} the run could not be collected (${inv.reason})`);
    } else if (inv.status === 'not-applicable' && (i.createsFixtures || c !== null)) {
      inventoryUnavailable = true;
      problems.push(`no fixture inventory ${when} the run, although this stage creates fixtures`);
    }
  }
  const before = i.before.status === 'collected' ? i.before.names : [];
  const after = i.after.status === 'collected' ? i.after.names : [];
  if (c === null && i.bases.length > 0) problems.push('case bases are accounted, but no run container is');
  if (c !== null) {
    if (c.status === 'unaccounted') problems.push(`incomplete fixture accounting: the run container ${c.name} has no cleanup account`);
    if (before.includes(c.name)) problems.push(`the run container ${c.name} was already present before this run created it`);
    if (i.after.status === 'collected') {
      const present = after.includes(c.name);
      if (c.status === 'removed' && present) problems.push(`the run container ${c.name} is recorded as removed but is still present`);
      if (c.status === 'left' && !present) problems.push(`the run container ${c.name} is recorded as preserved but is missing from the final inventory (unexplained)`);
    }
    if (c.status === 'left' && !i.left.some((l) => l.container === c.name && l.base === c.name && l.rel === '')) problems.push(`incomplete fixture accounting: the run container ${c.name} is accounted as left, but no left record names it`);
    if (c.status === 'removed' && i.bases.some((b) => b.status !== 'removed')) problems.push(`the run container ${c.name} is recorded as removed, but not every case base is`);
  }
  if (i.after.status === 'collected') {
    for (const n of after) {
      if (c !== null && n === c.name) continue;
      if (before.includes(n)) continue;
      problems.push(`unexpected fixture container ${n}: present after the run, not created or recorded by it, not present before (never adopted or removed)`);
    }
    if (i.before.status === 'collected') for (const n of before) if (!after.includes(n)) problems.push(`earlier fixture container ${n} disappeared during the run (this run never removes what it did not create)`);
  }
  // Case-base level.
  const leftBases = new Set(i.bases.filter((b) => b.status === 'left').map((b) => b.name));
  const own = new Set(i.bases.map((b) => b.name));
  for (const b of i.bases) if (b.status === 'unaccounted') problems.push(`incomplete fixture accounting: base ${b.name} (${b.caseId}) has no cleanup account`);
  for (const l of i.left) {
    if (c !== null && l.base === c.name && l.rel === '') continue; // the container's own record
    if (!own.has(l.base)) problems.push(`a left object names a base this run did not create (${l.base})`);
    else if (!leftBases.has(l.base)) problems.push(`incomplete fixture accounting: an object of base ${l.base} was left, but the base is not accounted as left`);
  }
  for (const name of leftBases) if (!i.left.some((l) => l.base === name)) problems.push(`incomplete fixture accounting: base ${name} is accounted as left, but no left object of it is recorded`);
  if (c !== null && c.status !== 'removed') {
    if (children.status === 'unavailable') {
      inventoryUnavailable = true;
      problems.push(`the run container's case-base listing could not be collected (${children.reason})`);
    } else if (children.status === 'not-applicable') {
      problems.push(`the run container ${c.name} is not removed, but its case-base listing was not taken`);
    } else {
      for (const b of i.bases) {
        const present = children.names.includes(b.name);
        if (b.status === 'removed' && present) problems.push(`base ${b.name} (${b.caseId}) is recorded as removed but is still present in the run container`);
        if (b.status === 'left' && !present) problems.push(`base ${b.name} (${b.caseId}) is recorded as preserved but is missing from the run container (unexplained)`);
      }
      for (const n of children.names) if (!own.has(n)) problems.push(`unknown entry ${n} in the run container: not created or recorded by this run (never adopted or removed)`);
    }
  }
  if (i.vanished > 0) problems.push(`${i.vanished} registered object(s) vanished without this run removing them (unexplained)`);
  const ack = acknowledgedProblems(i.before, i.after);
  problems.push(...ack.problems);
  return {
    ok: problems.length === 0,
    problems,
    inventoryUnavailable,
    acknowledged: ack.kept,
    historical: before.filter((n) => after.includes(n) && (c === null || n !== c.name)),
    preserved: c !== null && c.status === 'left' && after.includes(c.name) ? [c.name, ...i.bases.filter((b) => b.status === 'left').map((b) => b.name)] : [],
  };
}

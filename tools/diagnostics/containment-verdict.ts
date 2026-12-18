/**
 * Containment acceptance verdict (Assignment 004A.3, correction C-7).
 *
 * Windows run 3 showed that `npm run verify:windows` could report overall PASS
 * while containment checks were FAIL: check-level results were treated as
 * findings only. This module computes a separate, explicit verdict from the
 * diagnostic report:
 *
 *   ACCEPTED       every required check below is present exactly once, with
 *                  status PASS, on native Windows, with no unresolved processes
 *   NOT ACCEPTED   anything else on Windows: a required check missing,
 *                  duplicated, FAIL, UNKNOWN, NOT_APPLICABLE or skipped; an
 *                  unexpected containment check id; unresolved processes; or
 *                  no readable diagnostic report
 *   NOT EVALUATED  not Windows (a run elsewhere is never Windows evidence)
 *
 * verify:windows reports overall PASS only when the verdict is ACCEPTED.
 * W17 (the WMI limitation demonstration) is optional and reported separately;
 * it never affects the verdict. Provider-readiness and billing findings are
 * listed separately and do not affect the verdict either.
 *
 * The verdict is evidence for Eric's review. It never accepts anything by
 * itself: M0A acceptance stays Eric's decision.
 */

/** Every check the verdict requires, in report order. Explicit on purpose: no pattern matching. */
export const REQUIRED_CONTAINMENT_CHECKS: readonly string[] = [
  'CONTAIN-PREREQUISITES', // W19
  'CONTAIN-NON-ELEVATED', // W18
  'SIM-ECHO', // W1
  'SIM-ARGS', // W2
  'SIM-TIMEOUT', // W15
  'SIM-CANCEL', // W15
  'SIM-TREE-CONTAINMENT', // W4
  'SIM-BREAKAWAY-OBSERVED', // W4
  'SIM-BREAKAWAY-UNOBSERVED', // W3
  'SIM-PARENT-CRASH', // W5
  'SIM-CONTAIN-SETUP-FAILURE', // W8
  'SIM-CONTAIN-LAUNCHER-KILLED', // W6
  'SIM-CONTAIN-LAUNCHER-HANG', // W7
  'SIM-CONTAIN-BREAKAWAY-DIRECT', // W9a
  'SIM-CONTAIN-BREAKAWAY-NESTED', // W9b
  'SIM-CONTAIN-EXIT-LEAVE-DETACHED', // W10
  'SIM-CONTAIN-NESTED-JOBS', // W11
  'SIM-CONTAIN-OUTER-JOB', // W12
  'SIM-CONTAIN-HANDLES', // W13
  'SIM-CONTAIN-DECOY', // W14
  'SIM-CONTAIN-REPEAT', // W16
];

/** Reported, never required (W17, opt-in). */
export const OPTIONAL_CONTAINMENT_CHECKS: readonly string[] = ['SIM-CONTAIN-WMI-LIMITATION'];

/** Categories whose FAIL results are provider-readiness or environment findings, not containment. */
const FINDING_CATEGORIES: readonly string[] = ['environment', 'provider', 'billing'];

export type ContainmentVerdict = 'ACCEPTED' | 'NOT ACCEPTED' | 'NOT EVALUATED';

export interface VerdictCheckInput {
  id: string;
  category?: string;
  status: string;
  reason?: string;
  evidence?: Record<string, unknown>;
}

export interface VerdictRow {
  id: string;
  /** The check's status, or MISSING / DUPLICATE. */
  result: string;
  reason: string;
}

export interface VerdictResult {
  verdict: ContainmentVerdict;
  /** One row per required check, in the order above. */
  required: VerdictRow[];
  /** Why the verdict is not ACCEPTED (empty when it is). */
  problems: string[];
  optional: VerdictRow[];
  /** FAIL results outside containment (provider readiness, billing, environment). */
  findings: VerdictRow[];
}

export function computeContainmentVerdict(input: { isWindows: boolean; checks: readonly VerdictCheckInput[] | null; unresolvedProcesses: boolean | null }): VerdictResult {
  const required: VerdictRow[] = [];
  const optional: VerdictRow[] = [];
  const findings: VerdictRow[] = [];
  const problems: string[] = [];
  const checks = input.checks ?? [];

  for (const id of REQUIRED_CONTAINMENT_CHECKS) {
    const found = checks.filter((c) => c.id === id);
    if (found.length === 0) {
      required.push({ id, result: 'MISSING', reason: 'no result for this required check' });
      problems.push(`${id}: missing`);
    } else if (found.length > 1) {
      required.push({ id, result: 'DUPLICATE', reason: `${found.length} results for one required check` });
      problems.push(`${id}: duplicate results`);
    } else {
      const c = found[0]!;
      const skipped = c.evidence !== undefined && c.evidence.skipped === true;
      const result = skipped ? 'SKIPPED' : c.status;
      required.push({ id, result, reason: c.reason ?? '' });
      if (result !== 'PASS') problems.push(`${id}: ${result}`);
    }
  }
  for (const id of OPTIONAL_CONTAINMENT_CHECKS) {
    const found = checks.filter((c) => c.id === id);
    const cat = found[0]?.evidence?.resultCategory;
    optional.push({ id, result: found.length === 0 ? 'NOT RUN' : found.length > 1 ? 'DUPLICATE' : typeof cat === 'string' ? cat : found[0]!.status, reason: found[0]?.reason ?? '' });
  }
  // A containment check the verdict does not know about means the lists are out of step with the tool.
  for (const c of checks) {
    if (/^(SIM-CONTAIN-|CONTAIN-)/.test(c.id) && !REQUIRED_CONTAINMENT_CHECKS.includes(c.id) && !OPTIONAL_CONTAINMENT_CHECKS.includes(c.id)) {
      problems.push(`${c.id}: unexpected containment check (not in the verdict's required or optional list)`);
    }
    if (c.status === 'FAIL' && c.category !== undefined && FINDING_CATEGORIES.includes(c.category)) findings.push({ id: c.id, result: c.status, reason: c.reason ?? '' });
  }

  if (!input.isWindows) {
    return { verdict: 'NOT EVALUATED', required, problems: ['not Windows: containment is evaluated only on native Windows', ...problems], optional, findings };
  }
  if (input.checks === null) problems.unshift('the diagnostic report is unavailable');
  if (input.unresolvedProcesses !== false) problems.unshift(input.unresolvedProcesses === true ? 'the diagnostics left fake processes that are not confirmed gone' : 'unresolved-process state unknown');
  return { verdict: problems.length === 0 ? 'ACCEPTED' : 'NOT ACCEPTED', required, problems, optional, findings };
}

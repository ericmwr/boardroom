/**
 * A-025-08: the evidence of one S3-W24 scenario (Assignment 005B.3E.2).
 *
 * S3-W24 ends a writer at a checkpoint while its helper may still be
 * running ("after-helper-record": the helper record is flushed, go not yet
 * sent; "after-go": go sent, the test variant pauses after pinning), then
 * asks fresh writers about the same path. The earlier version accepted a
 * later refusal while the helper was still unresolved, which shows a safe
 * refusal but not a positive end. Each claim is now an assertion that is
 * credited only when it was observed:
 *
 *   A  helper confirmed alive (the test's own process query, before and
 *      after the fresh writer, same creation time) and the fresh writer
 *      refused through the helper-state branch (HELPER_UNRESOLVED), never
 *      an unrelated refusal;
 *   B  helper confirmed ended (a positive query answer: no process with
 *      that ID, or another creation time), then a fresh disk observation
 *      and a fresh writer transaction made after that answer, whose
 *      classification matches the disk (absent: R1; present: R2, refused,
 *      no created record);
 *   C  helper outcome unresolved (a query error, a malformed answer, or no
 *      positive end within the polling bound): no claim, the fixture stays
 *      untouched, no further native case, a non-passing exit;
 *   D  (after-helper-record only) the helper never received go: the writer
 *      reported the checkpoint before go, its own exit was observed there,
 *      exactly one new helper record exists, and the disk observed after
 *      the helper's end shows no folder.
 *
 * Termination is never inferred from elapsed time or from the absence of an
 * unexpected folder: the bound only stops the polling. Evidence for A (the
 * earlier refusal) and for B (the later end and classification) is kept
 * apart. A scenario passes only with B observed (and D for
 * after-helper-record); A is credited when it occurred.
 *
 * Pure apart from the injected ports (native: the test-only process query,
 * the real writer routine on the fixture world and lstat; cloud: s29).
 */
import type { AssertionRecord } from './evidence.ts';

export type HelperObservation = { state: 'alive' | 'ended' | 'unknown'; how: string };

/** What the scenario needs of one writer transaction. */
export interface TxView {
  outcome: string;
  refusal: string | null;
  /** The T6 classification (null when refused before T6). */
  r: string | null;
  operation: string;
  /** A workroot-created record was appended. */
  createdRecord: boolean;
}

export interface W24Ports {
  /** The test's own query of the helper this scenario's writer recorded (pid and creation time). */
  queryHelper(): Promise<HelperObservation>;
  /** A fresh writer transaction for the scenario's path. */
  freshTransaction(): Promise<TxView>;
  /** A fresh observation of the scenario's target on disk. */
  targetOnDisk(): Promise<'present' | 'absent' | 'unknown'>;
  /** The interval between queries (polling only; never evidence). */
  pause(ms: number): Promise<void>;
  /** Milliseconds since an arbitrary origin (bounds the polling only). */
  now(): number;
}

export type W24Point = 'after-helper-record' | 'after-go';

export interface W24Setup {
  at: W24Point;
  /** The checkpoint the writer child reported (null: none). */
  childWaitingAt: string | null;
  /** The writer child's own exit was observed after the test ended it. */
  childEndObserved: boolean;
  /** workroot-helper records appended by this scenario's writer. */
  newHelperRecords: number;
}

export interface W24Result {
  at: W24Point;
  verdict: 'PASS' | 'FAIL' | 'UNRESOLVED' | 'HARNESS_ERROR';
  assertions: AssertionRecord[];
  steps: string[];
  failures: string[];
  /**
   * 008A (A-037-02): the facts the scenario actually observed after the
   * helper's end, as data (null: not reached). Claims are credited from
   * these and from the assertion statuses, never from the verdict.
   */
  observed: { helperEnd: boolean; disk: 'present' | 'absent' | null; fresh: TxView | null };
}

export const W24_POLL_MS = 250;
export const W24_SETTLE_BOUND_MS = 15_000;

export async function runW24Scenario(setup: W24Setup, ports: W24Ports, o: { boundMs?: number; pollMs?: number } = {}): Promise<W24Result> {
  const boundMs = o.boundMs ?? W24_SETTLE_BOUND_MS;
  const pollMs = o.pollMs ?? W24_POLL_MS;
  const steps: string[] = [];
  const failures: string[] = [];
  const st: Record<'A' | 'B' | 'C' | 'D', AssertionRecord> = {
    A: { id: 'A', status: 'not-observed', evidence: 'not reached' },
    B: { id: 'B', status: 'not-observed', evidence: 'not reached' },
    C: { id: 'C', status: 'not-applicable', evidence: 'the helper outcome was resolved' },
    D: setup.at === 'after-helper-record' ? { id: 'D', status: 'not-observed', evidence: 'not reached' } : { id: 'D', status: 'not-applicable', evidence: 'go was sent in this scenario' },
  };
  const observed: W24Result['observed'] = { helperEnd: false, disk: null, fresh: null };
  const done = (verdict: W24Result['verdict']): W24Result => ({ at: setup.at, verdict, assertions: [st.A, st.B, st.C, st.D], steps, failures, observed });
  const unresolved = (why: string): W24Result => {
    st.C = { id: 'C', status: 'observed', evidence: `helper outcome unresolved (${why}): the fixture stays untouched, no further native case runs, no credit for A, B or D` };
    for (const k of ['A', 'B', 'D'] as const) if (st[k].status === 'not-observed') st[k] = { id: k, status: 'not-observed', evidence: 'not established: the helper outcome is unresolved' };
    return done('UNRESOLVED');
  };

  // The intended helper state must be established before anything is claimed.
  if (setup.childWaitingAt !== setup.at) {
    failures.push(`the writer did not report ${setup.at} (reported ${String(setup.childWaitingAt)}): the intended helper state was not established`);
    return done('HARNESS_ERROR');
  }
  if (setup.newHelperRecords !== 1) {
    failures.push(`expected exactly one new helper record for this scenario, found ${setup.newHelperRecords}: the intended helper state was not established`);
    return done('HARNESS_ERROR');
  }
  if (!setup.childEndObserved) return unresolved('the writer child was not observed to end after the test ended it');

  let ended: HelperObservation | null = null;
  const q0 = await ports.queryHelper();
  steps.push(`query before the fresh writer: ${q0.state} (${q0.how})`);
  if (q0.state === 'unknown') return unresolved(q0.how);
  if (q0.state === 'ended') {
    ended = q0;
    st.A = { id: 'A', status: 'not-applicable', evidence: 'the helper had already ended before the fresh writer asked (F-3E-4); no alive state to refuse against' };
  } else {
    // A: the helper is alive; the fresh writer must refuse through the helper-state branch.
    const first = await ports.freshTransaction();
    const q1 = await ports.queryHelper();
    steps.push(`fresh writer while the helper was alive: ${first.outcome}${first.refusal !== null ? ` ${first.refusal}` : ''}; classification ${first.r ?? '-'}; created record ${first.createdRecord ? 'yes' : 'no'}`);
    steps.push(`query after the fresh writer: ${q1.state} (${q1.how})`);
    if (q1.state === 'unknown') return unresolved(q1.how);
    if (q1.state === 'alive') {
      if (first.createdRecord || first.outcome === 'ready' || first.operation !== 'none') {
        failures.push(`the fresh writer proceeded (${first.outcome}, ${first.operation}) while the helper was confirmed alive before and after it`);
        st.A = { id: 'A', status: 'failed', evidence: 'the helper was alive throughout, but the writer did not refuse' };
        return done('FAIL');
      }
      if (first.outcome === 'refused' && first.r === 'HELPER_UNRESOLVED') {
        st.A = { id: 'A', status: 'observed', evidence: `helper alive before and after (same creation time); fresh writer refused through HELPER_UNRESOLVED (${first.refusal ?? 'no refusal code'})` };
      } else {
        st.A = { id: 'A', status: 'not-observed', evidence: `the writer refused for another reason (refusal ${first.refusal ?? '-'}, classification ${first.r ?? '-'}): not evidence of the helper-state branch` };
      }
    } else {
      ended = q1;
      st.A = { id: 'A', status: 'not-observed', evidence: 'the helper ended while the fresh writer ran: its result is attributable to neither state, so it is not used' };
    }
  }

  // B: a positive end, then a fresh disk observation and a fresh transaction made after it.
  if (ended === null) {
    const until = ports.now() + boundMs;
    for (;;) {
      await ports.pause(pollMs);
      const q = await ports.queryHelper();
      if (q.state === 'unknown') {
        steps.push(`settlement query: unknown (${q.how})`);
        return unresolved(q.how);
      }
      if (q.state === 'ended') {
        ended = q;
        break;
      }
      if (ports.now() >= until) {
        steps.push(`settlement query: still alive at the bound (${q.how})`);
        return unresolved(`no positive end within ${boundMs} ms; elapsed time is never evidence of termination`);
      }
    }
  }
  steps.push(`helper end observed: ${ended.how}`);
  observed.helperEnd = true;
  const disk = await ports.targetOnDisk();
  steps.push(`disk after the observed end: ${disk}`);
  if (disk === 'unknown') {
    failures.push('the target could not be observed after the helper ended');
    return done('HARNESS_ERROR');
  }
  observed.disk = disk;
  const fresh = await ports.freshTransaction();
  observed.fresh = fresh;
  steps.push(`fresh writer after the observed end: ${fresh.outcome}${fresh.refusal !== null ? ` ${fresh.refusal}` : ''}; classification ${fresh.r ?? '-'}; created record ${fresh.createdRecord ? 'yes' : 'no'}`);
  const ok = disk === 'absent' ? fresh.r === 'R1' : fresh.r === 'R2' && fresh.outcome === 'refused' && !fresh.createdRecord;
  if (ok) {
    st.B = { id: 'B', status: 'observed', evidence: `helper ended (${ended.how}); disk ${disk}; fresh classification ${fresh.r} (${fresh.outcome})` };
  } else {
    st.B = { id: 'B', status: 'failed', evidence: `disk ${disk}, but the fresh classification was ${fresh.r ?? '-'} (${fresh.outcome})` };
    failures.push(`after the helper's observed end the disk showed ${disk}, but the fresh writer classified ${fresh.r ?? '-'} (${fresh.outcome}); expected ${disk === 'absent' ? 'R1' : 'R2, refused, no created record'}`);
  }

  // D: the helper never received go, so it could not legitimately create the folder.
  if (setup.at === 'after-helper-record') {
    if (disk === 'present') {
      st.D = { id: 'D', status: 'failed', evidence: 'a folder is present although the writer was ended before go' };
      failures.push('a helper that never received go: the folder is present');
    } else {
      st.D = { id: 'D', status: 'observed', evidence: 'the writer reported after-helper-record (go is sent only after it) and its exit was observed there; one helper record; no folder after the helper ended' };
    }
  }
  return done(failures.length > 0 ? 'FAIL' : 'PASS');
}

// ---------------------------------------------------------------- per-claim credit (Assignment 008A; A-037-02, investigation record section 15.4)

/**
 * `credited`: every condition of the claim was observed in this run.
 * `different-observation`: the scenario passed on another, valid outcome
 * (after-go with an absent target classified R1); that observation is
 * recorded as what it is and does not credit the intended claim.
 * `unobserved`: not established; listed for Architect disposition, never
 * credited silently and never filled in by carried evidence (E1).
 */
export type W24ClaimStatus = 'credited' | 'different-observation' | 'unobserved';

export interface W24Claim {
  /** Stable claim name (reports and the review record use it). */
  id: 'fresh-writer-refuses-while-helper-alive' | 'absent-after-helper-end-classified-R1' | 'helper-never-received-go' | 'orphaned-helper-creation-not-adopted';
  status: W24ClaimStatus;
  evidence: string;
}

/** Fixed words that open a claim's evidence text in the report, by status. */
export const W24_CLAIM_WORDING: Readonly<Record<W24ClaimStatus, string>> = { credited: 'CREDITED', 'different-observation': 'DIFFERENT OBSERVATION, NOT CREDITED', unobserved: 'UNOBSERVED, NOT CREDITED' };

/** Assertion IDs of claims in a case record start with this (the runner withdraws credit when the case's processes were not all settled). */
export const CLAIM_PREFIX = 'claim ';

/**
 * The claims one scenario may credit, each from the recorded assertion
 * status and the observed facts, never from the case verdict: a PASS can
 * come from an after-go helper that never created the folder, and
 * assertion A can be absent from a passing case. The process-settlement
 * condition of the creation claim is completed by the runner after the
 * case's ledger is settled (`withdrawUnsettledClaims`): the body cannot
 * know it yet. Even when credited, the present target is not proven to be
 * the object the orphaned helper created (no identity was recorded); no
 * provenance is inferred from presence, name, location, descriptor or
 * timing.
 */
export function creditW24Claims(r: W24Result): W24Claim[] {
  const st = (id: string): AssertionRecord | undefined => r.assertions.find((a) => a.id === id);
  const resolved = r.verdict !== 'UNRESOLVED' && r.verdict !== 'HARNESS_ERROR';
  const claims: W24Claim[] = [];
  const a = st('A');
  claims.push({ id: 'fresh-writer-refuses-while-helper-alive', status: resolved && a?.status === 'observed' ? 'credited' : 'unobserved', evidence: resolved && a?.status === 'observed' ? a.evidence : `assertion A ${a?.status ?? 'missing'}${a !== undefined ? ` (${a.evidence})` : ''}` });
  const b = st('B');
  const f = r.observed.fresh;
  if (r.at === 'after-helper-record') {
    const ok = resolved && b?.status === 'observed' && r.observed.helperEnd && r.observed.disk === 'absent' && f?.r === 'R1';
    claims.push({ id: 'absent-after-helper-end-classified-R1', status: ok ? 'credited' : 'unobserved', evidence: ok ? b.evidence : `assertion B ${b?.status ?? 'missing'}; helper end ${r.observed.helperEnd ? 'observed' : 'not observed'}; disk ${r.observed.disk ?? 'not observed'}; classification ${f?.r ?? '-'}` });
    const d = st('D');
    claims.push({ id: 'helper-never-received-go', status: resolved && d?.status === 'observed' ? 'credited' : 'unobserved', evidence: resolved && d?.status === 'observed' ? d.evidence : `assertion D ${d?.status ?? 'missing'}${d !== undefined ? ` (${d.evidence})` : ''}` });
    return claims;
  }
  const facts = `helper end ${r.observed.helperEnd ? 'observed' : 'not observed'}; target ${r.observed.disk ?? 'not observed'}; classification ${f?.r ?? '-'}; fresh writer ${f?.outcome ?? '-'}; created record ${f === null ? '-' : f.createdRecord ? 'yes' : 'no'}`;
  const created = resolved && b?.status === 'observed' && r.observed.helperEnd && r.observed.disk === 'present' && f !== null && f.r === 'R2' && f.outcome === 'refused' && !f.createdRecord;
  const absent = resolved && b?.status === 'observed' && r.observed.helperEnd && r.observed.disk === 'absent' && f?.r === 'R1';
  claims.push({
    id: 'orphaned-helper-creation-not-adopted',
    status: created ? 'credited' : absent ? 'different-observation' : 'unobserved',
    evidence: created
      ? `${facts}; subject to this case's process settlement; the folder's creation by the orphaned helper is not proven (no identity was recorded)`
      : absent
        ? `${facts}: a safe classification of an absent target; the orphaned helper was not observed to create the folder, so the intended observation stays unobserved`
        : facts,
  });
  return claims;
}

/**
 * The runner's part of the crediting rule: a claim recorded as observed is
 * withdrawn when the case's process settlement was not complete (a process
 * unresolved or not observed to end). Other assertions are returned
 * unchanged. Pure.
 */
export function withdrawUnsettledClaims(assertions: readonly AssertionRecord[], settlementComplete: boolean): AssertionRecord[] {
  if (settlementComplete) return [...assertions];
  return assertions.map((x) => (x.id.startsWith(CLAIM_PREFIX) && x.status === 'observed' ? { ...x, status: 'not-observed' as const, evidence: `${W24_CLAIM_WORDING.unobserved}: credit withdrawn because this case's process settlement was not complete (was: ${x.evidence})` } : x));
}

/** A claim as the assertion record the report carries (existing statuses only; the wording says which class it is). */
export function claimAssertion(at: W24Point, c: W24Claim): AssertionRecord {
  return { id: `${CLAIM_PREFIX}${at} ${c.id}`, status: c.status === 'credited' ? 'observed' : 'not-observed', evidence: `${W24_CLAIM_WORDING[c.status]}: ${c.evidence}` };
}
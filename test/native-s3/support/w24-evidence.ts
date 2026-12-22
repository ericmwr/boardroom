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
 *      the helper's end shows no folder;
 *   E  (after-go only; A-037-02, Assignment 008A) the intended creation
 *      observation: the orphaned helper had made the folder and the next
 *      writer did not adopt it. Credited only when the target was present
 *      after the positive end, classified R2, refused, with no created
 *      record. An absent target (R1) is a valid B but leaves E
 *      not-observed, for Architect disposition. E never proves which process
 *      made the folder, and the case's process settlement is still needed.
 *
 * Termination is never inferred from elapsed time or from the absence of an
 * unexpected folder: the bound only stops the polling. Evidence for A (the
 * earlier refusal) and for B (the later end and classification) is kept
 * apart. A scenario passes only with B observed (and D for
 * after-helper-record); A and E are credited only when they occurred, so a
 * PASS never stands for either of them.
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
}

export const W24_POLL_MS = 250;
export const W24_SETTLE_BOUND_MS = 15_000;

export async function runW24Scenario(setup: W24Setup, ports: W24Ports, o: { boundMs?: number; pollMs?: number } = {}): Promise<W24Result> {
  const boundMs = o.boundMs ?? W24_SETTLE_BOUND_MS;
  const pollMs = o.pollMs ?? W24_POLL_MS;
  const steps: string[] = [];
  const failures: string[] = [];
  const st: Record<'A' | 'B' | 'C' | 'D' | 'E', AssertionRecord> = {
    A: { id: 'A', status: 'not-observed', evidence: 'not reached' },
    B: { id: 'B', status: 'not-observed', evidence: 'not reached' },
    C: { id: 'C', status: 'not-applicable', evidence: 'the helper outcome was resolved' },
    D: setup.at === 'after-helper-record' ? { id: 'D', status: 'not-observed', evidence: 'not reached' } : { id: 'D', status: 'not-applicable', evidence: 'go was sent in this scenario' },
    E: setup.at === 'after-go' ? { id: 'E', status: 'not-observed', evidence: 'not reached' } : { id: 'E', status: 'not-applicable', evidence: 'go was never sent in this scenario' },
  };
  const done = (verdict: W24Result['verdict']): W24Result => ({ at: setup.at, verdict, assertions: [st.A, st.B, st.C, st.D, st.E], steps, failures });
  const unresolved = (why: string): W24Result => {
    st.C = { id: 'C', status: 'observed', evidence: `helper outcome unresolved (${why}): the fixture stays untouched, no further native case runs, no credit for A, B, D or E` };
    for (const k of ['A', 'B', 'D', 'E'] as const) if (st[k].status === 'not-observed') st[k] = { id: k, status: 'not-observed', evidence: 'not established: the helper outcome is unresolved' };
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
  const disk = await ports.targetOnDisk();
  steps.push(`disk after the observed end: ${disk}`);
  if (disk === 'unknown') {
    failures.push('the target could not be observed after the helper ended');
    return done('HARNESS_ERROR');
  }
  const fresh = await ports.freshTransaction();
  steps.push(`fresh writer after the observed end: ${fresh.outcome}${fresh.refusal !== null ? ` ${fresh.refusal}` : ''}; classification ${fresh.r ?? '-'}; created record ${fresh.createdRecord ? 'yes' : 'no'}`);
  const ok = disk === 'absent' ? fresh.r === 'R1' : fresh.r === 'R2' && fresh.outcome === 'refused' && !fresh.createdRecord;
  if (ok) {
    st.B = { id: 'B', status: 'observed', evidence: `helper ended (${ended.how}); disk ${disk}; fresh classification ${fresh.r} (${fresh.outcome})` };
  } else {
    st.B = { id: 'B', status: 'failed', evidence: `disk ${disk}, but the fresh classification was ${fresh.r ?? '-'} (${fresh.outcome})` };
    failures.push(`after the helper's observed end the disk showed ${disk}, but the fresh writer classified ${fresh.r ?? '-'} (${fresh.outcome}); expected ${disk === 'absent' ? 'R1' : 'R2, refused, no created record'}`);
  }

  // E: the intended after-go observation, credited apart from B (B also accepts an absent target).
  if (setup.at === 'after-go') {
    if (disk === 'present' && ok) st.E = { id: 'E', status: 'observed', evidence: 'the folder was present after the orphaned helper ended; the fresh writer classified R2, refused and recorded no creation (which process made it is not proven)' };
    else st.E = { id: 'E', status: 'not-observed', evidence: disk === 'absent' ? 'no folder after the helper ended: the orphaned creation did not happen in this run; for Architect disposition' : 'the folder is present, but the fresh writer did not refuse it as R2' };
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

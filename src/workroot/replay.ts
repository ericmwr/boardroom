/**
 * S3.1 path-level replay, state selection and classification (Assignment
 * 005B.3B; proposal sections 7, 17 to 19, 21 to 24).
 *
 * Pure logic over injected evidence:
 *   - a journal analysis (journal.ts),
 *   - the canonical path digest being asked about,
 *   - a disk observation of that path (what the probe and Node checks
 *     report; produced by 005B.3D in production, injected here),
 *   - a process-existence oracle for helper termination (section 23).
 *
 * Rules kept (assignment section 3):
 *   - no adoption: a folder without a sole live rootId whose evidence
 *     matches is never owned (R2, EXISTS_NOT_OWNED);
 *   - no ownership from a marker alone: the marker is compared only with a
 *     live rootId's records;
 *   - no conflicting live records: two live rootIds, or an intent after a
 *     live created, is R8 (fail closed);
 *   - a losing or refused request never invalidates a legitimate owner
 *     (P1, P2);
 *   - a recorded integrity failure is permanent (R5, D14);
 *   - an unknown verification outcome stays blocked (R3a);
 *   - elapsed time never establishes anything: no input here is a clock.
 * Only three continuations exist (section 21.2): new creation (D1), resume
 * C5 (D5) and resume C6 (D10). Every recovery operation is deferred
 * (section 26) and has no code path.
 */
import { type AncestorIdentity, ancestorsEqual, type CreatedRecord, type FileIdentity, type HelperRecord, identityEquals, type IntentRecord, type MarkerRecord, type ReadyRecord, type RefusedRecord, type VerifiedRecord } from './journal-schema.ts';
import type { JournalAnalysis, JournalState } from './journal.ts';

// ---------------------------------------------------------------- replay

export interface RootHistory {
  rootId: string;
  /** Position of the intent in the journal (record index). */
  intentIndex: number;
  /** Position of workroot-created, when present. */
  createdIndex: number | null;
  intent: IntentRecord;
  helper: HelperRecord | null;
  refused: RefusedRecord | null;
  created: CreatedRecord | null;
  verified: VerifiedRecord | null;
  marker: MarkerRecord | null;
  ready: ReadyRecord | null;
  foreignUser: boolean;
}

export type PathSelection =
  /** The journal gives no trusted evidence (not TRUSTED and not ABSENT). D16. */
  | { kind: 'no-evidence'; journalState: JournalState; reason: string | null }
  /** R8: contradictory or impossible history for this path. */
  | { kind: 'contradictory'; reason: 'two-live' | 'intent-after-live' | 'foreign-user' }
  /** No live rootId: every rootId is refused or dangling (or there is none). */
  | { kind: 'none'; refused: number; dangling: RootHistory[] }
  /** Exactly one live rootId: the sole owner candidate (section 19.1 step 6). */
  | { kind: 'live'; root: RootHistory; history: { refused: number; dangling: number } };

/** Groups a TRUSTED journal's records per rootId, in journal order. */
export function buildRoots(analysis: JournalAnalysis): RootHistory[] {
  const roots = new Map<string, RootHistory>();
  analysis.records.forEach((r, index) => {
    if (r.kind === 'workroot-intent') {
      roots.set(r.rootId, { rootId: r.rootId, intentIndex: index, createdIndex: null, intent: r, helper: null, refused: null, created: null, verified: null, marker: null, ready: null, foreignUser: analysis.foreignRootIds.includes(r.rootId) });
      return;
    }
    const h = roots.get(r.rootId);
    if (h === undefined) return; // impossible: sequence validation makes the analysis CORRUPT
    switch (r.kind) {
      case 'workroot-helper':
        h.helper = r;
        break;
      case 'workroot-refused':
        h.refused = r;
        break;
      case 'workroot-created':
        h.created = r;
        h.createdIndex = index;
        break;
      case 'workroot-verified':
        h.verified = r;
        break;
      case 'workroot-marker':
        h.marker = r;
        break;
      case 'workroot-ready':
        h.ready = r;
        break;
    }
  });
  return [...roots.values()];
}

/**
 * Section 19.1 for one canonical path digest. Abandonment is deferred in
 * S3, so no rootId is ever excluded by step 3.
 */
export function selectPath(analysis: JournalAnalysis, pathDigest: string): PathSelection {
  if (analysis.state === 'ABSENT') return { kind: 'none', refused: 0, dangling: [] };
  if (analysis.state !== 'TRUSTED') return { kind: 'no-evidence', journalState: analysis.state, reason: analysis.reason };
  const forPath = buildRoots(analysis).filter((h) => h.intent.pathDigest === pathDigest);
  if (forPath.some((h) => h.foreignUser)) return { kind: 'contradictory', reason: 'foreign-user' };
  const live = forPath.filter((h) => h.created !== null);
  if (live.length > 1) return { kind: 'contradictory', reason: 'two-live' }; // P5
  const dangling = forPath.filter((h) => h.created === null && h.refused === null);
  const refused = forPath.filter((h) => h.refused !== null);
  if (live.length === 1) {
    const owner = live[0]!;
    // P7: an intent after the live created cannot occur under the lock unless it was refused at T6 (never journaled).
    if (dangling.some((d) => d.intentIndex > owner.createdIndex!)) return { kind: 'contradictory', reason: 'intent-after-live' };
    return { kind: 'live', root: owner, history: { refused: refused.length, dangling: dangling.length } };
  }
  return { kind: 'none', refused: refused.length, dangling };
}

// ---------------------------------------------------------------- helper termination (section 23)

/** Answer of the read-only process query (injected; the native probe query is 005B.3D, S3-W30). */
export type OracleAnswer = { kind: 'no-process' } | { kind: 'process'; creationTime: string } | { kind: 'error'; code: string };
export interface ProcessOracle {
  query(pid: number): Promise<OracleAnswer> | OracleAnswer;
}
export type HelperTermination = 'terminated' | 'alive' | 'unknown';

/**
 * Positive termination only: no process with the ID, or a process with the
 * ID and another creation time (ID reused). The same ID and creation time
 * is alive; any error, throw or unexpected answer is unknown. Time is not
 * an input.
 */
export async function helperTermination(helper: HelperRecord, oracle: ProcessOracle): Promise<HelperTermination> {
  let a: OracleAnswer;
  try {
    a = await oracle.query(helper.pid);
  } catch {
    return 'unknown';
  }
  if (a === null || typeof a !== 'object') return 'unknown';
  if (a.kind === 'no-process') return 'terminated';
  if (a.kind === 'process' && typeof a.creationTime === 'string') return a.creationTime === helper.creationTime ? 'alive' : 'terminated';
  return 'unknown';
}

// ---------------------------------------------------------------- disk observation (injected)

export type MarkerObservation =
  | { state: 'absent' }
  /** A plain, single-link file that parses strictly as a marker. */
  | { state: 'complete'; identity: FileIdentity; digest: string; size: number; rootId: string }
  /** Present but partial, invalid or not a plain file: never completed, never overwritten. */
  | { state: 'unproven'; reason: 'partial' | 'invalid' | 'not-plain' };

export type AttemptsObservation =
  | { state: 'absent' }
  | { state: 'present'; identity: FileIdentity; plainDirectory: boolean; empty: boolean; contractB: 'pass' | 'fail' | 'unknown' };

export type DiskObservation =
  | { path: 'absent' }
  /** The path could not be inspected (probe unavailable, access denied, reparse detection failed...). */
  | { path: 'uncertain'; reason: string }
  | {
      path: 'present';
      identity: FileIdentity;
      ancestors: AncestorIdentity[];
      contractA: 'pass' | 'fail' | 'unknown';
      marker: MarkerObservation;
      attempts: AttemptsObservation;
      /** Count of entries other than the marker and attempts\ (names are never reported). */
      otherEntries: number;
    };

// ---------------------------------------------------------------- classification

export type RState = 'R1' | 'R2' | 'R3a' | 'R3b' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'NO_EVIDENCE' | 'HELPER_UNRESOLVED' | 'UNCERTAIN';
export type DRow = 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6' | 'D7' | 'D8' | 'D9' | 'D10' | 'D11' | 'D12' | 'D13' | 'D14' | 'D15' | 'D16';
export type WorkRootStatus = 'ABSENT' | 'EXISTS_NOT_OWNED' | 'INCOMPLETE' | 'INVALID' | 'OK' | 'UNCERTAIN';
export type ReadinessEffect = 'PREREQUISITES_MISSING' | 'BLOCKED' | 'MET';
export type Continuation = 'new-creation' | 'resume-c5' | 'resume-c6' | 'none';
export type VerificationState = 'passed' | 'failed' | 'unknown' | 'not-applicable';

export type Finding =
  | 'none'
  | 'interrupted-or-refused-attempt'
  | 'no-ownership-proof'
  | 'verification-unknown'
  | 'verification-failed'
  | 'marker-not-journaled'
  | 'marker-unproven'
  | 'attempts-not-journaled'
  | 'unexpected-entry'
  | 'identity-differs'
  | 'ancestor-differs'
  | 'contract-a-failed'
  | 'contract-b-failed'
  | 'marker-missing'
  | 'marker-differs'
  | 'attempts-missing-or-differs'
  | 'journaled-root-missing'
  | 'journal-contradictory'
  | 'journal-foreign-user'
  | 'journal-tail-unresolved'
  | 'journal-corrupt'
  | 'journal-untrusted'
  | 'journal-uncertain'
  | 'creation-unresolved'
  | 'inspection-uncertain';

export interface Classification {
  r: RState;
  d: DRow | null;
  status: WorkRootStatus;
  readiness: ReadinessEffect;
  continuation: Continuation;
  verification: VerificationState;
  finding: Finding;
  /** First 8 hex characters of the sole live rootId, or null. */
  rootIdPrefix: string | null;
  /** Refused and dangling rootIds for the path that are history only (reported by count). */
  history: { refused: number; dangling: number };
}

const prefix = (rootId: string): string => rootId.replace(/-/g, '').slice(0, 8);

function make(c: Omit<Classification, 'history' | 'rootIdPrefix' | 'verification'> & Partial<Pick<Classification, 'history' | 'rootIdPrefix' | 'verification'>>): Classification {
  return { history: { refused: 0, dangling: 0 }, rootIdPrefix: null, verification: 'not-applicable', ...c };
}

/** Existing folder without trusted evidence: EXISTS_NOT_OWNED and BLOCKED; absent: ABSENT; uncertain: UNCERTAIN. */
function noOwner(disk: DiskObservation, r: RState, d: DRow | null, finding: Finding, extra: Partial<Classification> = {}): Classification {
  if (disk.path === 'uncertain') return make({ r: 'UNCERTAIN', d: null, status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding: 'inspection-uncertain', ...extra });
  if (disk.path === 'present') return make({ r, d, status: 'EXISTS_NOT_OWNED', readiness: 'BLOCKED', continuation: 'none', finding, ...extra });
  return make({ r, d, status: 'ABSENT', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding, ...extra });
}

const invalid = (d: DRow | null, finding: Finding, base: Partial<Classification>): Classification =>
  make({ r: 'R5', d, status: 'INVALID', readiness: 'BLOCKED', continuation: 'none', finding, ...base });

const incomplete = (r: RState, d: DRow, finding: Finding, continuation: Continuation, base: Partial<Classification>): Classification =>
  make({ r, d, status: 'INCOMPLETE', readiness: 'BLOCKED', continuation, finding, ...base });

/**
 * Classifies one path (sections 7, 18, 19, 23, 24). The oracle is
 * consulted only for dangling rootIds that carry a workroot-helper record
 * and no outcome.
 */
export async function classifyPath(selection: PathSelection, disk: DiskObservation, oracle: ProcessOracle): Promise<Classification> {
  switch (selection.kind) {
    case 'no-evidence': {
      const f: Finding = selection.journalState === 'TAIL_UNRESOLVED' ? 'journal-tail-unresolved' : selection.journalState === 'CORRUPT' ? 'journal-corrupt' : selection.journalState === 'UNCERTAIN' ? 'journal-uncertain' : 'journal-untrusted';
      if (selection.journalState === 'UNCERTAIN') return make({ r: 'UNCERTAIN', d: null, status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding: f });
      return noOwner(disk, selection.journalState === 'CORRUPT' ? 'R8' : 'NO_EVIDENCE', 'D16', f);
    }
    case 'contradictory':
      return noOwner(disk, 'R8', 'D16', selection.reason === 'foreign-user' ? 'journal-foreign-user' : 'journal-contradictory');
    case 'none': {
      const history = { refused: selection.refused, dangling: selection.dangling.length };
      // Section 23: a dangling intent with a helper record and no outcome needs positive termination.
      for (const d of selection.dangling) {
        if (d.helper === null) continue; // go is sent only after a flushed helper record: this helper never got go
        const t = await helperTermination(d.helper, oracle);
        if (t !== 'terminated') {
          if (disk.path === 'uncertain') return noOwner(disk, 'UNCERTAIN', null, 'inspection-uncertain', { history });
          return make({ r: 'HELPER_UNRESOLVED', d: null, status: disk.path === 'present' ? 'EXISTS_NOT_OWNED' : 'UNCERTAIN', readiness: disk.path === 'present' ? 'BLOCKED' : 'PREREQUISITES_MISSING', continuation: 'none', finding: 'creation-unresolved', history });
        }
      }
      if (disk.path === 'absent') {
        const interrupted = selection.refused + selection.dangling.length > 0;
        return make({ r: 'R1', d: 'D1', status: 'ABSENT', readiness: 'PREREQUISITES_MISSING', continuation: 'new-creation', finding: interrupted ? 'interrupted-or-refused-attempt' : 'none', history });
      }
      return noOwner(disk, 'R2', 'D2', 'no-ownership-proof', { history });
    }
    case 'live':
      return classifyLive(selection.root, selection.history, disk);
  }
}

function classifyLive(h: RootHistory, history: { refused: number; dangling: number }, disk: DiskObservation): Classification {
  const created = h.created!;
  const base: Partial<Classification> = { rootIdPrefix: prefix(h.rootId), history };
  // Recorded failures are permanent, whatever the disk shows (D14; section 24).
  if (created.verify !== 'ok') return invalid('D14', 'verification-failed', { ...base, verification: 'failed' });
  if (h.verified !== null && h.verified.result === 'failed') return invalid('D14', 'verification-failed', { ...base, verification: 'failed' });
  const verification: VerificationState = h.verified === null ? 'unknown' : 'passed';
  const b = { ...base, verification };

  if (disk.path === 'absent') return make({ r: 'R7', d: 'D15', status: 'ABSENT', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding: 'journaled-root-missing', ...b });
  if (disk.path === 'uncertain') return make({ r: 'UNCERTAIN', d: null, status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding: 'inspection-uncertain', ...b });

  // Identity: volume serial, file ID and creation time all bound (S3-L15).
  if (!identityEquals(disk.identity, created.identity)) return invalid(null, 'identity-differs', b);
  if (!ancestorsEqual(disk.ancestors, h.intent.ancestorIdentities)) return invalid(null, 'ancestor-differs', b);
  if (disk.contractA === 'fail') return invalid(null, 'contract-a-failed', b);
  if (disk.otherEntries > 0) return invalid('D13', 'unexpected-entry', b);
  if (disk.contractA === 'unknown') return make({ r: 'UNCERTAIN', d: null, status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding: 'inspection-uncertain', ...b });

  // Stage created (verify ok), no verified: outcome unknown (section 24).
  if (h.verified === null) {
    if (disk.marker.state !== 'absent' || disk.attempts.state !== 'absent') return invalid('D4', 'unexpected-entry', b);
    return incomplete('R3a', 'D3', 'verification-unknown', 'none', b);
  }
  // Stage verified (passed), no marker record.
  if (h.marker === null) {
    if (disk.attempts.state !== 'absent') return invalid('D13', 'unexpected-entry', b);
    if (disk.marker.state === 'absent') return incomplete('R3b', 'D5', 'none', 'resume-c5', b);
    if (disk.marker.state === 'complete' && disk.marker.rootId === h.rootId) return incomplete('R3b', 'D6', 'marker-not-journaled', 'none', b);
    return incomplete('R3b', 'D7', 'marker-unproven', 'none', b);
  }
  // Stage marker or ready: the marker must match its record (D8, D9).
  if (disk.marker.state === 'absent') return invalid('D8', 'marker-missing', b);
  if (disk.marker.state !== 'complete' || disk.marker.rootId !== h.rootId || !identityEquals(disk.marker.identity, h.marker.markerIdentity) || disk.marker.digest !== h.marker.markerDigest || disk.marker.size !== h.marker.markerSize) {
    return invalid('D9', 'marker-differs', b);
  }
  if (h.ready === null) {
    if (disk.attempts.state === 'absent') return incomplete('R4', 'D10', 'none', 'resume-c6', b);
    if (disk.attempts.contractB === 'fail') return invalid(null, 'contract-b-failed', b);
    return incomplete('R4', 'D11', 'attempts-not-journaled', 'none', b);
  }
  // Stage ready.
  if (disk.attempts.state === 'absent' || !identityEquals(disk.attempts.identity, h.ready.attemptsIdentity) || !disk.attempts.plainDirectory) return invalid('D12', 'attempts-missing-or-differs', b);
  if (disk.attempts.contractB === 'fail') return invalid(null, 'contract-b-failed', b);
  if (disk.attempts.contractB === 'unknown') return make({ r: 'UNCERTAIN', d: null, status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', continuation: 'none', finding: 'inspection-uncertain', ...b });
  return make({ r: 'R6', d: null, status: 'OK', readiness: 'MET', continuation: 'none', finding: 'none', ...b });
}

// ---------------------------------------------------------------- operator messages

/**
 * Operator guidance. No message recommends deleting, removing or
 * replacing a folder (section 19.3; the sentence about recording
 * abandonment is dropped in S3 because abandonment is deferred).
 */
export function operatorMessage(c: Classification): string {
  switch (c.finding) {
    case 'no-ownership-proof':
      return 'A folder exists at the configured work-root path, but Boardroom has no proof that it created it. Boardroom will not use, change or remove it, and does not recommend removing it. Investigate it independently with your own tools (owner, creation time, contents) before deciding anything.';
    case 'creation-unresolved':
      return 'An earlier creation request for this path started a helper process that has not been shown to have ended. Boardroom will not create, use or classify this path until that process is shown to have ended. Investigate independently.';
    case 'journal-tail-unresolved':
    case 'journal-corrupt':
      return 'The work-root journal is damaged. Boardroom left it exactly as it is and refuses every journal write until it has been reviewed independently. No repair is attempted.';
    case 'verification-unknown':
      return 'The work root was created but the outcome of its verification is not on record. It stays blocked; Boardroom does not repeat or assume the verification in this version.';
    default:
      return c.status === 'OK' ? 'The work root is owned by Boardroom and all checks pass.' : 'The work root is not usable in its current state. Boardroom changes nothing; review the reported finding.';
  }
}

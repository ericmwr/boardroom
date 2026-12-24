/**
 * S3.1 writer transaction T1 to T8 and creation sequence C0 to C6 against
 * injected ports (Assignment 005B.3B; proposal sections 5, 15.3, 21 to 24,
 * 27).
 *
 * Every journal write happens inside one transaction that holds the
 * exclusive writer lock from T1 to T8. Each record is appended and then
 * flushed before the next step starts; a failed append or a failed flush
 * stops the transaction at once (no retry, no further write, no next
 * step), and the transaction reports exactly what it observed: it never
 * claims that a record whose flush failed is durable (A-022-01).
 *
 * In 005B.3B every port is injected: the journal store, contract J, the
 * C0 observations, the helper (H1 to H5; simulated in tests, or the native
 * helper through helper-native.ts since 005B.3C), the C4 observations,
 * the marker writer, the attempts creator, the disk observer and the
 * process oracle. There is no production file journal, no real helper, no
 * real work root and no command-line entry point here (S3.2 to S4).
 *
 * The only continuations (section 21.2): a new creation (D1), resume C5
 * (R3b, D5) and resume C6 (R4, D10). Repeating a request for a root in R6
 * is a no-op with a report. Everything else is refused with its
 * classification.
 */
import { type ContractJEvidence, analyzeJournal, crossRecordViolation, sequenceViolation } from './journal.ts';
import { type AncestorIdentity, ancestorsEqual, common, type FileIdentity, identityEquals, type IntentRecord, type JournalRecord, MAX_JOURNAL_BYTES, MAX_RECORD_BYTES, type RecordBody, type RecordKind, parseLine, serializeRecord, type VerifyFailedCheck } from './journal-schema.ts';
import { authorizationFrame, awaitExit, createdContradiction, type HelperLauncher, parseReady, parseResult, READY_TIMEOUT_MS, RESULT_TIMEOUT_MS, STREAM_COMPLETION_MS } from './helper-protocol.ts';
import { type Classification, classifyPath, type DiskObservation, type ProcessOracle, type RootHistory, selectPath, type WorkRootStatus } from './replay.ts';
import { acquireBounded, type LockProvider } from './writer-lock.ts';

// ---------------------------------------------------------------- ports

/** The journal file and its folder chain (injected; a real file store is 005B.3D). */
export interface JournalStore {
  /** Contract J for the chain and the file (proposal 6.2), as the probe reports it. */
  contractJ(): Promise<ContractJEvidence>;
  /** Creates the journal folders with non-recursive mkdir when absent (fixtures only in S3). */
  ensureFolders(): Promise<void>;
  /** Reads the whole journal; null when the file does not exist. */
  read(): Promise<Uint8Array | null>;
  /** Creates the empty journal file exclusively (wx). */
  createExclusive(): Promise<void>;
  /** One append write. */
  append(bytes: Uint8Array): Promise<void>;
  /** Flush (FlushFileBuffers on Windows, fsync elsewhere). */
  flush(): Promise<void>;
}

/**
 * Current-session evidence (A-022-03), observed once under the lock and
 * before any journal bootstrap mutation: the token's elevation and the
 * digest of the token's user SID. Both must be known; the user must be the
 * one this writer was configured for.
 */
export interface SessionObservation {
  tokenElevated: boolean | 'unknown';
  userSidDigest: string | 'unknown';
}
export type SessionRefusal = 'session-token-elevated' | 'session-token-unknown' | 'session-user-unknown' | 'session-user-mismatch';

const HEX64 = /^[0-9a-f]{64}$/;

/** Pure: the current session may write the journal only with a known, non-elevated token of the configured user. */
export function evaluateSession(s: SessionObservation, configuredUserSidDigest: string): { ok: true } | { ok: false; reason: SessionRefusal } {
  if (s.tokenElevated === true) return { ok: false, reason: 'session-token-elevated' };
  if (s.tokenElevated !== false) return { ok: false, reason: 'session-token-unknown' };
  if (typeof s.userSidDigest !== 'string' || !HEX64.test(s.userSidDigest) || !HEX64.test(configuredUserSidDigest)) return { ok: false, reason: 'session-user-unknown' };
  if (s.userSidDigest !== configuredUserSidDigest) return { ok: false, reason: 'session-user-mismatch' };
  return { ok: true };
}

/**
 * Observations every mutation needs, re-taken immediately before a new
 * creation (C0) and before a resumed C5 or C6 (A-022-03): the token and
 * user again, V1 to V9 and G9 on the parent chain, ancestor owners
 * (A-3A-1), replacement rights on the parent (no principal other than the
 * allowed set can delete, rename or replace the work root or an ancestor),
 * the target and separation rules (not inside a profile, provider home or
 * repository; section 5), the volume and the existing ancestor identities.
 */
export interface MutationPreflight {
  tokenElevated: boolean | 'unknown';
  userSidDigest: string | 'unknown';
  /** V1 to V9 and G9 on the parent chain. */
  chain: 'pass' | { failed: 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7' | 'V8' | 'V9' | 'G9' };
  /** Owner of every ancestor in the allowed set (A-3A-1; the set itself is decided with S3-W21). */
  ancestorOwners: 'allowed' | 'outside-allowed-set' | 'unknown';
  /** Rights of other principals to delete, rename or replace the work root or an ancestor. */
  parentRights: 'safe' | 'unsafe' | 'unknown';
  /** Target validity and separation rules (section 5). */
  separation: 'pass' | 'fail' | 'unknown';
  volume: 'ntfs-fixed' | 'fat' | 'exfat' | 'refs' | 'removable' | 'network' | 'ram-disk' | 'unknown';
  /** Existing ancestors from the drive root to the parent (the parent last). */
  ancestorIdentities: AncestorIdentity[];
}

/** C0 observations (proposal section 5; A-3A-1; S3-L02, S3-L31): the common preflight plus creation-only requirements. */
export interface C0Observation extends MutationPreflight {
  target: 'absent' | 'exists' | 'uncertain';
  helper: 'pinned' | 'missing' | 'hash-mismatch';
  helperSha256Prefix: string;
}

/**
 * Resume preflight (A-022-03): the common preflight plus the target's
 * presence. A resume needs the target to exist (the opposite of C0) and
 * never needs the helper, which it does not run.
 */
export interface ResumePreflight extends MutationPreflight {
  target: 'absent' | 'exists' | 'uncertain';
}

type CommonFailure = 'token-elevated' | 'token-unknown' | 'user-unknown' | 'user-mismatch' | 'chain-failed' | 'ancestor-owner' | 'parent-rights' | 'separation' | 'unsupported-volume' | 'no-ancestors';

/** Pure: the checks shared by every mutation (new creation and both resumes). */
export function evaluateMutationCommon(o: MutationPreflight, configuredUserSidDigest: string): { ok: true } | { ok: false; failure: CommonFailure; detail?: string } {
  if (o.tokenElevated === true) return { ok: false, failure: 'token-elevated' };
  if (o.tokenElevated !== false) return { ok: false, failure: 'token-unknown' };
  if (typeof o.userSidDigest !== 'string' || !HEX64.test(o.userSidDigest)) return { ok: false, failure: 'user-unknown' };
  if (o.userSidDigest !== configuredUserSidDigest) return { ok: false, failure: 'user-mismatch' };
  if (o.chain !== 'pass') return { ok: false, failure: 'chain-failed', detail: o.chain.failed };
  if (o.ancestorOwners !== 'allowed') return { ok: false, failure: 'ancestor-owner', detail: o.ancestorOwners };
  if (o.parentRights !== 'safe') return { ok: false, failure: 'parent-rights', detail: o.parentRights };
  if (o.separation !== 'pass') return { ok: false, failure: 'separation', detail: o.separation };
  if (o.volume !== 'ntfs-fixed') return { ok: false, failure: 'unsupported-volume', detail: o.volume };
  if (o.ancestorIdentities.length === 0) return { ok: false, failure: 'no-ancestors' };
  return { ok: true };
}

export type C0Refusal = `c0-${CommonFailure}` | 'c0-target-exists' | 'c0-target-uncertain' | 'c0-helper-missing' | 'c0-helper-hash-mismatch';

/**
 * Pure C0 evaluation: refuse on anything but a fully established,
 * supported, absent target. `configuredUserSidDigest` defaults to the
 * observation's own user for callers that test the creation-only part.
 */
export function evaluateC0(o: C0Observation, configuredUserSidDigest: string = typeof o.userSidDigest === 'string' ? o.userSidDigest : ''): { ok: true } | { ok: false; reason: C0Refusal; detail?: string } {
  if (o.target === 'exists') return { ok: false, reason: 'c0-target-exists' };
  if (o.target !== 'absent') return { ok: false, reason: 'c0-target-uncertain' };
  const c = evaluateMutationCommon(o, configuredUserSidDigest);
  if (!c.ok) return c.detail === undefined ? { ok: false, reason: `c0-${c.failure}` } : { ok: false, reason: `c0-${c.failure}`, detail: c.detail };
  if (o.helper === 'missing') return { ok: false, reason: 'c0-helper-missing' };
  if (o.helper !== 'pinned') return { ok: false, reason: 'c0-helper-hash-mismatch' };
  return { ok: true };
}

export type ResumeRefusal = `resume-${CommonFailure}` | 'resume-target-absent' | 'resume-target-uncertain' | 'resume-ancestor-differs' | 'resume-user-mismatch' | 'resume-state-changed';

/**
 * Pure resume evaluation (A-022-03): the common checks, the target present,
 * the current ancestor chain identical to the intent's, and the root's
 * intent bound to the configured user. The work root's identity, contract
 * A, marker and attempts state are re-checked by a fresh classification
 * after this preflight (runWorkRootTransaction).
 */
export function evaluateResume(o: ResumePreflight, root: { intent: IntentRecord }, configuredUserSidDigest: string): { ok: true } | { ok: false; reason: ResumeRefusal; detail?: string } {
  const c = evaluateMutationCommon(o, configuredUserSidDigest);
  if (!c.ok) return c.detail === undefined ? { ok: false, reason: `resume-${c.failure}` } : { ok: false, reason: `resume-${c.failure}`, detail: c.detail };
  if (o.target === 'absent') return { ok: false, reason: 'resume-target-absent' };
  if (o.target !== 'exists') return { ok: false, reason: 'resume-target-uncertain' };
  if (!ancestorsEqual(o.ancestorIdentities, root.intent.ancestorIdentities)) return { ok: false, reason: 'resume-ancestor-differs' };
  if (root.intent.userSidDigest !== configuredUserSidDigest) return { ok: false, reason: 'resume-user-mismatch' };
  return { ok: true };
}

// ---------------------------------------------------------------- journal capacity (A-022-04)

/** Bytes reserved for a record whose content is not known yet: the line bound plus its line feed. */
export const RESERVED_RECORD_BYTES = MAX_RECORD_BYTES + 1;

/**
 * Conservative reservation for the records an operation may still append,
 * over every branch (A-022-04). Records are ASCII only (canonicalJson
 * refuses anything else), so encoded UTF-8 length equals character count;
 * every line is at most MAX_RECORD_BYTES plus its line feed.
 *   new creation: the exact intent line, then at most five more records
 *     (helper, created or refused, verified, marker, ready; the refusal,
 *     failed-creation and failed-verification branches append fewer);
 *   resume C5: marker and ready;
 *   resume C6: ready.
 */
export function reservationBytes(op: 'new-creation' | 'resume-c5' | 'resume-c6', intentLineBytes = 0): number {
  if (op === 'new-creation') return intentLineBytes + 5 * RESERVED_RECORD_BYTES;
  if (op === 'resume-c5') return 2 * RESERVED_RECORD_BYTES;
  return RESERVED_RECORD_BYTES;
}

/** True when the journal stays within the reader's bound after `additional` bytes (equality allowed: the reader rejects only larger files). */
export function withinCapacity(existingBytes: number, additional: number): boolean {
  return existingBytes + additional <= MAX_JOURNAL_BYTES;
}

/** C4 observations: Node lstat identity, ancestor identities now, contract A from the helper's handle read and from the probe, entry count. */
export interface C4Observation {
  identity: FileIdentity | null;
  ancestors: AncestorIdentity[];
  contractAHelper: 'pass' | 'fail';
  contractAProbe: 'pass' | 'fail' | 'unknown';
  entries: number;
  /**
   * 005B.3D.1 (A-024-01): what the guarded observation established. Absent
   * means verified (simulated observations are complete by construction).
   * `refuted`: the ordered walk proved the object differs (a link, reparse
   * point, wrong type or missing component) and names the failed check;
   * `unverified`: the walk could not establish the facts (no probe answer,
   * unverified parent, access denied, uncertain rule), so nothing else was
   * inspected and nothing is recorded: verification stays unknown.
   */
  inspection?: { kind: 'verified' } | { kind: 'refuted'; check: 'identity-differs' | 'ancestor-differs' | 'not-empty' } | { kind: 'unverified'; reason: string };
}
export type MarkerWrite = { ok: true; identity: FileIdentity; digest: string; size: number } | { ok: false; reason: 'exists' | 'write-failed' | 'readback-mismatch' };
export type AttemptsCreate = { ok: true; identity: FileIdentity; contractB: 'pass' } | { ok: false; reason: 'exists' | 'mkdir-failed' | 'contract-b-failed' };

/** Named points where tests inject a crash (test-only; production passes no checkpoint). */
export type Checkpoint =
  | 'after-lock'
  | 'after-bootstrap'
  | 'after-replay'
  | 'after-preflight'
  | 'after-intent'
  | 'after-spawn'
  | 'after-ready-line'
  | 'after-helper-record'
  | 'after-go'
  | 'after-result'
  | 'after-created'
  | 'after-c4'
  | 'after-verified'
  | 'after-marker-write'
  | 'after-marker'
  | 'after-attempts'
  | 'after-ready';

export interface WorkRootPorts {
  store: JournalStore;
  lock: LockProvider;
  sleep(ms: number): Promise<void>;
  now(): Date;
  newRootId(): string;
  currentUserSidDigest: string;
  /** Current-session evidence, taken before any journal bootstrap mutation (A-022-03). */
  observeSession(): Promise<SessionObservation>;
  observeC0(): Promise<C0Observation>;
  /** Resume preflight, taken immediately before a resumed C5 or C6 (A-022-03). */
  observeResume(): Promise<ResumePreflight>;
  observeDisk(): Promise<DiskObservation>;
  oracle: ProcessOracle;
  helper: HelperLauncher;
  /** C4. helperSddl is the descriptor the helper read through its own handle (005B.3C); contractAHelper is its contract A verdict for the real current user. */
  verify(input: { helperIdentity: FileIdentity; helperSddl: string }): Promise<C4Observation>;
  writeMarker(rootId: string): Promise<MarkerWrite>;
  createAttempts(): Promise<AttemptsCreate>;
  checkpoint?(name: Checkpoint): void | Promise<void>;
}

// ---------------------------------------------------------------- result

export type RefusalCode =
  | 'writer-busy'
  | 'writer-lock-unavailable'
  | 'bootstrap-failed'
  | 'journal-untrusted'
  | 'journal-uncertain'
  | 'journal-tail-unresolved'
  | 'journal-corrupt'
  | 'journal-contradictory'
  | 'clock-inconsistent'
  | 'not-continuable'
  | 'journal-capacity'
  | 'record-unencodable'
  | SessionRefusal
  | ResumeRefusal
  | C0Refusal;

export type StopCause =
  | 'append-failed'
  | 'flush-failed'
  | 'helper-protocol'
  | 'helper-exit-unobserved'
  | 'helper-refused'
  | 'created-verify-failed'
  | 'created-unverifiable'
  | 'verification-failed'
  | 'verification-unknown'
  | 'marker-failed'
  | 'attempts-failed'
  | 'contract-b-failed'
  | 'journal-capacity'
  | 'record-unencodable'
  | 'record-inconsistent';

/**
 * What the writer itself observed for each record it tried to write
 * (A-022-01 case A). `flushed: false` with `written: true` is a record
 * whose append returned but whose flush failed: its durability is
 * unknown and is never reported as established.
 */
export interface AppendObservation {
  kind: RecordKind;
  written: boolean | 'unknown';
  flushed: boolean;
}

export interface TransactionResult {
  outcome: 'refused' | 'stopped' | 'ready' | 'already-ready';
  operation: 'new-creation' | 'resume-c5' | 'resume-c6' | 'none';
  refusal: RefusalCode | null;
  refusalDetail: string | null;
  stop: { cause: StopCause; afterRecord: RecordKind | null; detail: string | null } | null;
  /** The T6 classification of the path (null when refused before T6). */
  classification: Classification | null;
  /** The status the writer reports for what it saw happen (never a durability claim). */
  reportedStatus: WorkRootStatus | null;
  rootIdPrefix: string | null;
  appended: AppendObservation[];
  lock: { attempts: number; released: boolean | null };
  /** Journal size at T3 and the bytes reserved for the operation (A-022-04); null before T3 or when no operation started. */
  capacity: { existingBytes: number; reservedBytes: number } | null;
}

// ---------------------------------------------------------------- transaction

const prefix = (rootId: string): string => rootId.replace(/-/g, '').slice(0, 8);

/**
 * Runs one writer transaction for one path: a new creation or a resume,
 * whichever the fresh replay allows, or a refusal. Exceptions from ports
 * (including injected crashes) propagate after the lock is released (T8).
 */
export async function runWorkRootTransaction(ports: WorkRootPorts, request: { pathDigest: string }): Promise<TransactionResult> {
  const result: TransactionResult = { outcome: 'refused', operation: 'none', refusal: null, refusalDetail: null, stop: null, classification: null, reportedStatus: null, rootIdPrefix: null, appended: [], lock: { attempts: 0, released: null }, capacity: null };
  const cp = async (name: Checkpoint): Promise<void> => {
    if (ports.checkpoint !== undefined) await ports.checkpoint(name);
  };
  const refuse = (code: RefusalCode, detail: string | null = null): TransactionResult => {
    result.outcome = 'refused';
    result.refusal = code;
    result.refusalDetail = detail;
    return result;
  };

  // T1: bounded acquisition; nothing read or written before it.
  const acq = await acquireBounded(ports.lock, ports.sleep);
  result.lock.attempts = acq.attempts;
  if (acq.kind === 'writer-busy') return refuse('writer-busy');
  if (acq.kind === 'writer-lock-unavailable') return refuse('writer-lock-unavailable', acq.code);

  let crashed = true;
  try {
    const r = await underLock(ports, request, result, refuse, cp);
    crashed = false;
    return r;
  } finally {
    // T8: release, whatever happened. A release failure is reported, never hidden; on a crash the original error wins.
    try {
      await acq.release();
      result.lock.released = true;
    } catch (e) {
      result.lock.released = false;
      if (!crashed) result.refusalDetail = result.refusalDetail ?? `release failed: ${(e as Error).message}`;
    }
  }
}

async function underLock(
  ports: WorkRootPorts,
  request: { pathDigest: string },
  result: TransactionResult,
  refuse: (code: RefusalCode, detail?: string | null) => TransactionResult,
  cp: (name: Checkpoint) => Promise<void>,
): Promise<TransactionResult> {
  const { store } = ports;
  await cp('after-lock');

  // A-022-03: current-session authorization before any bootstrap mutation (folders or journal file).
  let session: SessionObservation;
  try {
    session = await ports.observeSession();
  } catch {
    return refuse('session-token-unknown', 'session observation failed');
  }
  const sv = evaluateSession(session, ports.currentUserSidDigest);
  if (!sv.ok) return refuse(sv.reason);

  // T2: bootstrap under the lock (contract J, folders, exclusive creation of the file).
  let j = await store.contractJ();
  if (j.status !== 'holds') return refuse(j.status === 'uncertain' ? 'journal-uncertain' : 'journal-untrusted', j.reason);
  let bytes: Uint8Array | null;
  try {
    await store.ensureFolders();
    j = await store.contractJ();
    if (j.status !== 'holds') return refuse(j.status === 'uncertain' ? 'journal-uncertain' : 'journal-untrusted', j.reason);
    bytes = await store.read();
    if (bytes === null) {
      await store.createExclusive();
      bytes = await store.read();
    }
  } catch (e) {
    return refuse('bootstrap-failed', (e as NodeJS.ErrnoException).code ?? 'error');
  }
  await cp('after-bootstrap');

  // T3: fresh replay of the whole journal; anything but TRUSTED refuses every operation.
  const analysis = analyzeJournal({ contractJ: j, bytes, currentUserSidDigest: ports.currentUserSidDigest, now: ports.now() });
  switch (analysis.state) {
    case 'TRUSTED':
      break;
    case 'TAIL_UNRESOLVED':
      return refuse('journal-tail-unresolved', analysis.tail);
    case 'CORRUPT':
      return refuse('journal-corrupt', analysis.reason);
    case 'UNCERTAIN':
      return refuse('journal-uncertain', analysis.reason);
    default:
      return refuse('journal-untrusted', analysis.reason);
  }
  // T4: authoritative state for the path.
  const selection = selectPath(analysis, request.pathDigest);
  if (selection.kind === 'contradictory') return refuse('journal-contradictory', selection.reason);
  // T5: the settle window is withdrawn (section 23); only the clock consistency check of S3-L68 remains.
  if (analysis.clock !== 'consistent') return refuse('clock-inconsistent');
  await cp('after-replay');

  // T6: final preflight under synchronization.
  const disk = await ports.observeDisk();
  const classification = await classifyPath(selection, disk, ports.oracle);
  result.classification = classification;
  result.rootIdPrefix = classification.rootIdPrefix;
  if (classification.status === 'OK') {
    result.outcome = 'already-ready';
    result.reportedStatus = 'OK';
    return result;
  }
  // 008F: an uncertain disk state names its reason; the refusal itself is unchanged.
  if (classification.continuation === 'none') return refuse('not-continuable', `${classification.r}${classification.d === null ? '' : `/${classification.d}`}:${classification.finding}${disk.path === 'uncertain' ? ` (${disk.reason})` : ''}`);

  // T7: the operation. Each branch first re-establishes the current safety
  // conditions (A-022-03) and the journal capacity (A-022-04), then mutates.
  // The cursor carries the authoritative history (T3 replay) that every
  // candidate record is checked against before it is appended (A-022-06).
  const size: JournalCursor = { bytes: bytes === null ? 0 : bytes.length, records: [...analysis.records] };
  if (classification.continuation === 'new-creation') {
    const c0 = await ports.observeC0();
    const e = evaluateC0(c0, ports.currentUserSidDigest);
    if (!e.ok) return refuse(e.reason, e.detail ?? null);
    const rootId = ports.newRootId();
    const intent: IntentRecord = { ...common(rootId, ports.now()), kind: 'workroot-intent', pathDigest: request.pathDigest, parentIdentity: c0.ancestorIdentities[c0.ancestorIdentities.length - 1]!, ancestorIdentities: c0.ancestorIdentities, helperSha256Prefix: c0.helperSha256Prefix, userSidDigest: ports.currentUserSidDigest };
    let intentLine: number;
    try {
      intentLine = serializeRecord(intent).length;
    } catch {
      return refuse('record-unencodable', 'workroot-intent');
    }
    const reserved = reservationBytes('new-creation', intentLine);
    result.capacity = { existingBytes: size.bytes, reservedBytes: reserved };
    if (!withinCapacity(size.bytes, reserved)) return refuse('journal-capacity', `${size.bytes}+${reserved}>${MAX_JOURNAL_BYTES}`);
    await cp('after-preflight');
    result.operation = 'new-creation';
    return create(ports, intent, c0, result, cp, size);
  }
  const root = (selection as { root: RootHistory }).root;
  const op = classification.continuation;
  let rp: ResumePreflight;
  try {
    rp = await ports.observeResume();
  } catch {
    return refuse('resume-token-unknown', 'resume preflight failed');
  }
  const rv = evaluateResume(rp, root, ports.currentUserSidDigest);
  if (!rv.ok) return refuse(rv.reason, rv.detail ?? null);
  // The work root's identity, contract A, marker and attempts state, re-checked after the preflight.
  const again = await classifyPath(selection, await ports.observeDisk(), ports.oracle);
  if (again.continuation !== op || again.r !== classification.r || again.d !== classification.d) return refuse('resume-state-changed', `${again.r}${again.d === null ? '' : `/${again.d}`}:${again.finding}`);
  const reserved = reservationBytes(op);
  result.capacity = { existingBytes: size.bytes, reservedBytes: reserved };
  if (!withinCapacity(size.bytes, reserved)) return refuse('journal-capacity', `${size.bytes}+${reserved}>${MAX_JOURNAL_BYTES}`);
  await cp('after-preflight');
  result.operation = op;
  return c5c6(ports, root.rootId, result, cp, op === 'resume-c5', size);
}

/**
 * What the writer knows of the journal during T7: its size and the
 * records it holds (the T3 replay, then each record this transaction has
 * written). Used for the capacity check (A-022-04) and the consistency
 * check (A-022-06).
 */
interface JournalCursor {
  bytes: number;
  records: JournalRecord[];
}

/**
 * Appends one record and flushes it; returns what the writer observed.
 * Before the append (nothing is written when any check fails):
 *   - the record must be encodable;
 *   - the journal must stay within MAX_JOURNAL_BYTES (A-022-04 defensive
 *     check; the reservation made before the operation means this never
 *     triggers in a correct run);
 *   - the history with the candidate appended must pass the reader's own
 *     checks: the line parses with parseLine, and sequenceViolation and
 *     crossRecordViolation accept it (A-022-06). A successful writer
 *     result therefore never rests on a journal its reader would call
 *     CORRUPT. A failure here means a port reported something that
 *     contradicts the recorded history: the transaction stops with
 *     `record-inconsistent` and keeps the last trustworthy journal state.
 */
async function appendRecord(ports: WorkRootPorts, result: TransactionResult, body: RecordBody, size: JournalCursor): Promise<'ok' | 'append-failed' | 'flush-failed' | 'journal-capacity' | 'record-unencodable' | 'record-inconsistent'> {
  let bytes: Uint8Array;
  try {
    bytes = serializeRecord(body);
  } catch {
    result.appended.push({ kind: body.kind, written: false, flushed: false });
    return 'record-unencodable';
  }
  if (!withinCapacity(size.bytes, bytes.length)) {
    result.appended.push({ kind: body.kind, written: false, flushed: false });
    return 'journal-capacity';
  }
  const parsed = parseLine(bytes.subarray(0, bytes.length - 1));
  const candidate = parsed.ok ? [...size.records, parsed.record] : null;
  if (candidate === null || sequenceViolation(candidate) !== null || crossRecordViolation(candidate) !== null) {
    result.appended.push({ kind: body.kind, written: false, flushed: false });
    return 'record-inconsistent';
  }
  try {
    await ports.store.append(bytes);
  } catch (e) {
    if (isCrash(e)) throw e;
    result.appended.push({ kind: body.kind, written: 'unknown', flushed: false });
    return 'append-failed';
  }
  size.bytes += bytes.length;
  size.records = candidate;
  try {
    await ports.store.flush();
  } catch (e) {
    if (isCrash(e)) throw e;
    result.appended.push({ kind: body.kind, written: true, flushed: false });
    return 'flush-failed';
  }
  result.appended.push({ kind: body.kind, written: true, flushed: true });
  return 'ok';
}

/** Marker for exceptions that model a process crash (tests); appendRecord re-throws them instead of reporting. */
export class SimulatedCrash extends Error {
  readonly crash = true;
  constructor(where: string) {
    super(`simulated crash at ${where}`);
  }
}
const isCrash = (e: unknown): boolean => e instanceof SimulatedCrash;

function stop(result: TransactionResult, cause: StopCause, afterRecord: RecordKind | null, detail: string | null = null, status: WorkRootStatus | null = null): TransactionResult {
  result.outcome = 'stopped';
  result.stop = { cause, afterRecord, detail };
  result.reportedStatus = status;
  return result;
}

async function create(ports: WorkRootPorts, intent: IntentRecord, c0: C0Observation, result: TransactionResult, cp: (n: Checkpoint) => Promise<void>, size: JournalCursor): Promise<TransactionResult> {
  const rootId = intent.rootId;
  result.rootIdPrefix = prefix(rootId);
  const base = () => common(rootId, ports.now());

  // A-023-01: the frame that binds the helper to the exact ancestor chain this C0 authorized.
  // Built before C1: evidence that cannot be stated in the helper's forms starts nothing.
  const frame = authorizationFrame(c0.ancestorIdentities);
  if (frame === null) return stop(result, 'helper-protocol', null, 'authorization: ancestor evidence not in helper form');

  // C1: intent (built and sized before the capacity check), durable before C2.
  const a1 = await appendRecord(ports, result, intent, size);
  if (a1 !== 'ok') return stop(result, a1, 'workroot-intent');
  await cp('after-intent');

  // C2 with the go-handshake (H1 to H7).
  const session = await ports.helper.spawn(); // H1
  await cp('after-spawn');
  const readyLine = await session.readLine(READY_TIMEOUT_MS); // H2
  const ready = readyLine.kind === 'line' ? parseReady(readyLine.text) : null;
  // The ready line must name the process actually started (005B.3C): a different ID is a protocol violation.
  const pidProblem = ready === null ? null : session.spawnedPid === null ? 'no process ID' : ready.pid !== session.spawnedPid ? 'pid mismatch' : null;
  if (ready === null || pidProblem !== null) {
    await session.closeInput(); // never sent go: the helper exits without creating
    const code = await awaitExit(session);
    return stop(result, code === null ? 'helper-exit-unobserved' : 'helper-protocol', 'workroot-intent', pidProblem ?? (readyLine.kind === 'violation' ? `ready line: ${readyLine.detail}` : 'ready line'));
  }
  await cp('after-ready-line');
  const a2 = await appendRecord(ports, result, { ...base(), kind: 'workroot-helper', pid: ready.pid, creationTime: ready.creationTime }, size); // H3
  if (a2 !== 'ok') {
    await session.closeInput(); // go is never sent without a flushed helper record
    await awaitExit(session);
    return stop(result, a2, 'workroot-helper');
  }
  await cp('after-helper-record');
  const sent = await session.sendGo(frame); // H4: one frame, then end of input (A-023-03)
  if (sent.kind !== 'sent') {
    // Not delivered as a whole: never treated as authorized. The helper may still have read it,
    // so nothing about creation is journaled; replay lets the disk decide (R1/R2).
    await session.closeInput();
    const code = await awaitExit(session);
    return stop(result, code === null ? 'helper-exit-unobserved' : 'helper-protocol', 'workroot-helper', `authorization not delivered: ${sent.detail}`);
  }
  await cp('after-go');
  const resultLine = await session.readLine(RESULT_TIMEOUT_MS);
  const parsed = resultLine.kind === 'line' ? parseResult(resultLine.text) : null;
  await cp('after-result');
  const exitCode = await awaitExit(session); // H6
  if (exitCode === null) return stop(result, 'helper-exit-unobserved', 'workroot-helper');
  if (parsed === null) return stop(result, 'helper-protocol', 'workroot-helper', resultLine.kind === 'violation' ? `result line: ${resultLine.detail}` : `result line: ${resultLine.kind}`);
  if (exitCode !== 0) return stop(result, 'helper-protocol', 'workroot-helper', `exit ${exitCode}`);
  // A-023-02: after the observed exit, both output streams must end and close cleanly: no further line,
  // no standard-error byte, no stream error, bounded. Anything else is a protocol failure (no ownership).
  const streams = await session.completion(STREAM_COMPLETION_MS);
  if (streams.kind !== 'clean') return stop(result, 'helper-protocol', 'workroot-helper', `output ${streams.kind}: ${streams.detail}`);
  const contradiction = parsed.outcome === 'created' ? createdContradiction(ready, parsed) : null;
  if (contradiction !== null) return stop(result, 'helper-protocol', 'workroot-helper', `contradictory evidence: ${contradiction}`);
  const outcome = parsed;

  if (outcome.outcome === 'refused') {
    const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-refused', reason: outcome.reason }, size);
    if (a !== 'ok') return stop(result, a, 'workroot-refused');
    return stop(result, 'helper-refused', 'workroot-refused', outcome.reason, outcome.reason === 'exists' ? 'EXISTS_NOT_OWNED' : 'ABSENT');
  }
  if (outcome.outcome === 'created-unverifiable') {
    // Created, but the helper could not open it: no identity can be bound, so no workroot-created record
    // (it would not be truthful). The folder is never removed; replay classifies it R2 (unknown provenance).
    return stop(result, 'created-unverifiable', 'workroot-helper', `win32 ${outcome.win32}`, 'EXISTS_NOT_OWNED');
  }

  // C3: created, truthful (the helper reported creation), durable before C4.
  const a3 = await appendRecord(ports, result, { ...base(), kind: 'workroot-created', identity: outcome.identity, sddlDigest: outcome.sddlDigest, ancestorIdentities: outcome.ancestorIdentities, verify: outcome.verify }, size);
  if (a3 !== 'ok') return stop(result, a3, 'workroot-created');
  await cp('after-created');
  if (outcome.verify !== 'ok') return stop(result, 'created-verify-failed', 'workroot-created', outcome.verify, 'INVALID');

  // C4: verify, then record the outcome (passed or failed); unknown records nothing.
  const obs = await ports.verify({ helperIdentity: outcome.identity, helperSddl: outcome.sddl });
  await cp('after-c4');
  let failed: VerifyFailedCheck | null = null;
  const inspection = obs.inspection ?? { kind: 'verified' };
  if (!ancestorsEqual(outcome.ancestorIdentities, c0.ancestorIdentities)) failed = 'helper-ancestor-differs';
  else if (inspection.kind === 'unverified') return stop(result, 'verification-unknown', 'workroot-created', inspection.reason, 'INCOMPLETE');
  else if (inspection.kind === 'refuted') failed = inspection.check;
  else if (obs.identity === null || !identityEquals(obs.identity, outcome.identity)) failed = 'identity-differs';
  else if (!ancestorsEqual(obs.ancestors, c0.ancestorIdentities)) failed = 'ancestor-differs';
  else if (obs.contractAHelper !== 'pass') failed = 'contract-a-helper';
  else if (obs.contractAProbe === 'fail') failed = 'contract-a-probe';
  else if (obs.entries !== 0) failed = 'not-empty';
  if (failed === null && obs.contractAProbe !== 'pass') return stop(result, 'verification-unknown', 'workroot-created', 'probe did not answer', 'INCOMPLETE');
  if (failed !== null) {
    const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-verified', result: 'failed', check: failed }, size);
    if (a !== 'ok') return stop(result, a, 'workroot-verified');
    return stop(result, 'verification-failed', 'workroot-verified', failed, 'INVALID');
  }
  const a4 = await appendRecord(ports, result, { ...base(), kind: 'workroot-verified', result: 'passed', identity: outcome.identity, contractA: { helper: 'PASS', probe: 'PASS' }, entries: 0 }, size);
  if (a4 !== 'ok') return stop(result, a4, 'workroot-verified', null, 'INCOMPLETE');
  await cp('after-verified');
  return c5c6(ports, rootId, result, cp, true, size);
}

async function c5c6(ports: WorkRootPorts, rootId: string, result: TransactionResult, cp: (n: Checkpoint) => Promise<void>, withC5: boolean, size: JournalCursor): Promise<TransactionResult> {
  result.rootIdPrefix = prefix(rootId);
  const base = () => common(rootId, ports.now());
  if (withC5) {
    // C5: only after a workroot-verified (passed) record (this transaction's flush, or a later replay).
    const m = await ports.writeMarker(rootId);
    await cp('after-marker-write');
    if (!m.ok) return stop(result, 'marker-failed', 'workroot-verified', m.reason, 'INCOMPLETE');
    const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-marker', markerIdentity: m.identity, markerDigest: m.digest, markerSize: m.size }, size);
    if (a !== 'ok') return stop(result, a, 'workroot-marker', null, 'INCOMPLETE');
    await cp('after-marker');
  }
  // C6: attempts\ (non-recursive, exclusive) and contract B.
  const at = await ports.createAttempts();
  await cp('after-attempts');
  if (!at.ok) return stop(result, at.reason === 'contract-b-failed' ? 'contract-b-failed' : 'attempts-failed', 'workroot-marker', at.reason, at.reason === 'contract-b-failed' ? 'INVALID' : 'INCOMPLETE');
  const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-ready', attemptsIdentity: at.identity, contractB: 'PASS' }, size);
  if (a !== 'ok') return stop(result, a, 'workroot-ready', null, 'INCOMPLETE');
  await cp('after-ready');
  result.outcome = 'ready';
  result.reportedStatus = 'OK';
  return result;
}

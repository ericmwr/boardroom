/**
 * S3.1 journal analysis: tail classification TC0 to TC3, corruption
 * detection, record-sequence validation and journal trust states
 * (Assignment 005B.3B; proposal sections 6.3, 16.1, 22 and 27).
 *
 * Pure function over injected inputs: the journal bytes as read (or null
 * when the file does not exist) and the contract J evidence for the
 * journal chain. It never reads, writes, repairs, truncates or seals
 * anything: a damaged journal is reported, never changed (A-021-01).
 *
 * States (proposal 6.3, plus TAIL_UNRESOLVED from section 22):
 *   ABSENT          no journal file; the chain is trusted
 *   TRUSTED         contract J holds, every line is a valid record, the
 *                   file ends with a line feed (TC0), the sequence is
 *                   possible under the writer lock
 *   UNTRUSTED       contract J fails, or the file is over 1 MiB
 *   UNCERTAIN       contract J could not be evaluated
 *   CORRUPT         damage before a valid record, any semantic violation,
 *                   an oversize line, an impossible record sequence, or
 *                   records that are each valid but identify different
 *                   objects (cross-record inconsistency, A-022-05)
 *   TAIL_UNRESOLVED TC1, TC2 or TC3 (journal-wide; section 22.1)
 * Only TRUSTED (and ABSENT, which carries no records) yields evidence.
 */
import { ancestorsEqual, type CreatedRecord, type FileIdentity, identityEquals, type IntentRecord, type JournalRecord, MAX_JOURNAL_BYTES, MAX_RECORD_BYTES, parseLine, sha256Hex } from './journal-schema.ts';

/**
 * Contract J evidence for the journal chain (injected in 005B.3B; produced
 * from the single readiness probe and Node's second detection since
 * 005B.3D, src/readiness/journal-evidence.ts). 005B.3D added reasons only.
 */
export type ContractJEvidence =
  | { status: 'holds' }
  | { status: 'fails'; reason: 'not-private' | 'wrong-owner' | 'deny-entry' | 'other-principal' | 'hard-link' | 'reparse-point' | 'not-regular-file' | 'outside-profile' | 'ancestor-rights' | 'ancestor-owner' | 'foreign-create-rights' | 'oversize' }
  | { status: 'uncertain'; reason: 'probe-unavailable' | 'probe-timeout' | 'elevated-token' | 'not-windows' | 'location-unavailable' | 'token-unavailable' | 'unverified-component' | 'acl-unavailable' | 'ancestor-owner-unknown' };

export type JournalState = 'ABSENT' | 'TRUSTED' | 'UNTRUSTED' | 'UNCERTAIN' | 'CORRUPT' | 'TAIL_UNRESOLVED';
export type TailClass = 'TC0' | 'TC1' | 'TC2' | 'TC3';

export interface UnresolvedRegion {
  /** Byte offset of the first unresolved byte. */
  offset: number;
  length: number;
  /** First 16 hex characters of the region's SHA-256; never its content (section 22.1). */
  sha256Prefix: string;
}

export interface JournalAnalysis {
  state: JournalState;
  /** Valid records in journal order; empty unless TRUSTED. */
  records: JournalRecord[];
  /** Number of valid, terminated records seen (reported even when not TRUSTED). */
  validLineCount: number;
  tail: TailClass | null;
  unresolved: UnresolvedRegion | null;
  /** Why the journal is not TRUSTED (a fixed code), or null. */
  reason: string | null;
  /** Root IDs whose intent carries another account's userSidDigest: no evidence for them (S3-L20). */
  foreignRootIds: string[];
  /** Clock consistency of the records (S3-L68): writers refuse when inconsistent. */
  clock: 'consistent' | 'inconsistent';
  /** The cross-record rule that failed (A-022-05), when reason is cross-record-inconsistent. */
  inconsistency?: string;
}

/** Allowed clock skew for a record time in the future (S3-L68). */
export const CLOCK_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

const empty = (state: JournalState, reason: string | null): JournalAnalysis => ({ state, records: [], validLineCount: 0, tail: null, unresolved: null, reason, foreignRootIds: [], clock: 'consistent' });

function region(bytes: Uint8Array, offset: number): UnresolvedRegion {
  const r = bytes.subarray(offset);
  return { offset, length: r.length, sha256Prefix: sha256Hex(r).slice(0, 16) };
}

/**
 * Record order that is possible under the writer lock, per rootId
 * (proposal 15.3, 21.3, 23, 24):
 *   intent -> helper -> (refused | created)
 *   created(verify ok) -> verified
 *   verified(passed) -> marker -> ready
 * Exactly one intent per rootId and it comes first; nothing follows a
 * refusal, a recorded failure, created with verify not ok, or ready.
 * Returns null when every rootId's sequence is possible, else a reason.
 */
export function sequenceViolation(records: readonly JournalRecord[]): string | null {
  const stage = new Map<string, string>();
  for (const r of records) {
    const s = stage.get(r.rootId);
    const next = (allowedFrom: string | undefined | (string | undefined)[], to: string): string | null => {
      const from = Array.isArray(allowedFrom) ? allowedFrom : [allowedFrom];
      if (!from.includes(s)) return `${r.kind} out of order for a rootId (after ${s ?? 'nothing'})`;
      stage.set(r.rootId, to);
      return null;
    };
    let v: string | null;
    switch (r.kind) {
      case 'workroot-intent':
        v = next(undefined, 'intent');
        break;
      case 'workroot-helper':
        v = next('intent', 'helper');
        break;
      case 'workroot-refused':
        v = next('helper', 'refused');
        break;
      case 'workroot-created':
        v = next('helper', r.verify === 'ok' ? 'created' : 'created-verify-failed');
        break;
      case 'workroot-verified':
        v = next('created', r.result === 'passed' ? 'verified' : 'verify-failed');
        break;
      case 'workroot-marker':
        v = next('verified', 'marker');
        break;
      case 'workroot-ready':
        v = next('marker', 'ready');
        break;
    }
    if (v !== null) return v;
  }
  return null;
}

const sameFile = (a: FileIdentity, b: FileIdentity): boolean => a.volumeSerial === b.volumeSerial && a.fileId === b.fileId;

/**
 * Cross-record identity consistency (A-022-05). Strict parsing and valid
 * digests prove each record whole; they do not prove that separate records
 * of one rootId describe the same objects. Every rule below holds for
 * every history a correct writer can produce, including its recorded
 * failures; a violation can only come from a writer defect or an edit, so
 * it is treated like an impossible sequence: the whole journal is CORRUPT
 * (fail closed, no evidence for any path, every write refused).
 *   X1 intent: parentIdentity is the last entry of ancestorIdentities.
 *   X2 no two workroot-created records (any rootId, any verify) carry the
 *      same directory (volume serial and file ID).
 *   X3 workroot-verified passed: its identity equals workroot-created's
 *      identity exactly (volume serial, file ID, creation time), and the
 *      ancestors the helper reported at creation equal the intent's.
 *      (A passed verification is written only after both comparisons
 *      succeed. A failed verification records the mismatch that caused it,
 *      so created ancestors that differ from the intent are legitimate when
 *      the verification failed or is not on record.)
 *   X4 workroot-marker: the marker is on the root's volume and is not the
 *      root itself.
 *   X5 workroot-ready: attempts\ is on the root's volume and is neither
 *      the root nor the marker.
 * Returns null when consistent, else a fixed code.
 */
export function crossRecordViolation(records: readonly JournalRecord[]): string | null {
  const intents = new Map<string, IntentRecord>();
  const created = new Map<string, CreatedRecord>();
  const markers = new Map<string, FileIdentity>();
  const createdDirs: FileIdentity[] = [];
  for (const r of records) {
    switch (r.kind) {
      case 'workroot-intent': {
        const last = r.ancestorIdentities[r.ancestorIdentities.length - 1]!;
        if (last.volumeSerial !== r.parentIdentity.volumeSerial || last.fileId !== r.parentIdentity.fileId) return 'X1-intent-parent';
        intents.set(r.rootId, r);
        break;
      }
      case 'workroot-created':
        if (createdDirs.some((d) => sameFile(d, r.identity))) return 'X2-created-identity-reused';
        createdDirs.push(r.identity);
        created.set(r.rootId, r);
        break;
      case 'workroot-verified': {
        if (r.result !== 'passed') break;
        const c = created.get(r.rootId)!;
        if (!identityEquals(r.identity, c.identity)) return 'X3-verified-identity';
        if (!ancestorsEqual(c.ancestorIdentities, intents.get(r.rootId)!.ancestorIdentities)) return 'X3-created-ancestors';
        break;
      }
      case 'workroot-marker': {
        const root = created.get(r.rootId)!.identity;
        if (r.markerIdentity.volumeSerial !== root.volumeSerial || sameFile(r.markerIdentity, root)) return 'X4-marker-binding';
        markers.set(r.rootId, r.markerIdentity);
        break;
      }
      case 'workroot-ready': {
        const root = created.get(r.rootId)!.identity;
        const m = markers.get(r.rootId)!;
        if (r.attemptsIdentity.volumeSerial !== root.volumeSerial || sameFile(r.attemptsIdentity, root) || sameFile(r.attemptsIdentity, m)) return 'X5-ready-binding';
        break;
      }
    }
  }
  return null;
}

/**
 * Analyzes the journal. `bytes` is null when the file does not exist.
 * Contract J is evaluated first: without it, the bytes are not looked at.
 */
export function analyzeJournal(input: { contractJ: ContractJEvidence; bytes: Uint8Array | null; currentUserSidDigest: string; now: Date }): JournalAnalysis {
  const { contractJ, bytes } = input;
  if (contractJ.status === 'uncertain') return empty('UNCERTAIN', `contract-j-${contractJ.reason}`);
  if (contractJ.status === 'fails') return empty('UNTRUSTED', `contract-j-${contractJ.reason}`);
  if (bytes === null) return empty('ABSENT', null);
  if (bytes.length > MAX_JOURNAL_BYTES) return empty('UNTRUSTED', 'journal-oversize');
  if (bytes.length === 0) return { ...empty('TRUSTED', null), tail: 'TC0' };

  // Split into LF-terminated lines and the tail after the last LF.
  const lines: { offset: number; bytes: Uint8Array }[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x0a) {
      lines.push({ offset: start, bytes: bytes.subarray(start, i) });
      start = i + 1;
    }
  }
  const tailBytes = bytes.subarray(start);
  const parsed = lines.map((l) => ({ offset: l.offset, p: parseLine(l.bytes) }));

  // Oversize anywhere, and any semantic violation anywhere, is corruption.
  if (parsed.some((x) => !x.p.ok && x.p.damage === 'oversize') || tailBytes.length > MAX_RECORD_BYTES) {
    return { ...empty('CORRUPT', 'line-over-bound'), validLineCount: parsed.filter((x) => x.p.ok).length };
  }
  const semantic = parsed.find((x) => !x.p.ok && x.p.damage === 'semantic');
  if (semantic !== undefined) return { ...empty('CORRUPT', 'semantic-violation'), validLineCount: parsed.filter((x) => x.p.ok).length };

  // Damage followed by a valid record: middle corruption.
  let lastValid = -1;
  parsed.forEach((x, i) => {
    if (x.p.ok) lastValid = i;
  });
  const firstInvalid = parsed.findIndex((x) => !x.p.ok);
  const records = parsed.flatMap((x) => (x.p.ok ? [x.p.record] : []));
  if (firstInvalid !== -1 && firstInvalid < lastValid) return { ...empty('CORRUPT', 'damage-before-valid-record'), validLineCount: records.length };

  // A tail that is a whole semantic violation (complete, digest valid, not an S3 record) is corruption too.
  let tail: TailClass = 'TC0';
  if (firstInvalid !== -1) tail = 'TC3';
  else if (tailBytes.length > 0) {
    const t = parseLine(tailBytes);
    if (!t.ok && t.damage === 'semantic') return { ...empty('CORRUPT', 'semantic-violation'), validLineCount: records.length };
    tail = t.ok ? 'TC1' : 'TC2';
  }

  // Sequence among the valid, terminated records (corruption dominates a tail).
  const seq = sequenceViolation(records);
  if (seq !== null) return { ...empty('CORRUPT', 'impossible-sequence'), validLineCount: records.length };
  // Cross-record identity consistency (A-022-05; runs only on a possible sequence, so every lookup below exists).
  const cross = crossRecordViolation(records);
  if (cross !== null) return { ...empty('CORRUPT', 'cross-record-inconsistent'), validLineCount: records.length, inconsistency: cross };

  if (tail !== 'TC0') {
    const off = tail === 'TC3' ? parsed[firstInvalid]!.offset : start;
    return { ...empty('TAIL_UNRESOLVED', `tail-${tail}`), validLineCount: records.length, tail, unresolved: region(bytes, off) };
  }

  // Foreign account and clock (TRUSTED journal only).
  const foreignRootIds = records.filter((r) => r.kind === 'workroot-intent' && r.userSidDigest !== input.currentUserSidDigest).map((r) => r.rootId);
  let clock: 'consistent' | 'inconsistent' = 'consistent';
  const limit = input.now.getTime() + CLOCK_FUTURE_TOLERANCE_MS;
  for (let i = 0; i < records.length; i++) {
    const t = Date.parse(records[i]!.at);
    if (t > limit || (i > 0 && t < Date.parse(records[i - 1]!.at))) clock = 'inconsistent';
  }
  return { state: 'TRUSTED', records, validLineCount: records.length, tail: 'TC0', unresolved: null, reason: null, foreignRootIds, clock };
}

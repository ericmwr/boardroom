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
 * C0 observations, the helper (simulated, H1 to H5), the C4 observations,
 * the marker writer, the attempts creator, the disk observer and the
 * process oracle. There is no production file journal, no real helper, no
 * real work root and no command-line entry point here (S3.2 to S4).
 *
 * The only continuations (section 21.2): a new creation (D1), resume C5
 * (R3b, D5) and resume C6 (R4, D10). Repeating a request for a root in R6
 * is a no-op with a report. Everything else is refused with its
 * classification.
 */
import { type ContractJEvidence, analyzeJournal } from './journal.ts';
import { type AncestorIdentity, ancestorsEqual, common, type FileIdentity, identityEquals, type RecordBody, type RecordKind, serializeRecord, type VerifyFailedCheck } from './journal-schema.ts';
import { awaitExit, type HelperLauncher, parseReady, parseResult, READY_TIMEOUT_MS, RESULT_TIMEOUT_MS } from './helper-protocol.ts';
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

/** C0 observations (proposal section 5; A-3A-1; S3-L02, S3-L31). */
export interface C0Observation {
  target: 'absent' | 'exists' | 'uncertain';
  tokenElevated: boolean | 'unknown';
  helper: 'pinned' | 'missing' | 'hash-mismatch';
  /** V1 to V9 and G9 on the parent chain. */
  chain: 'pass' | { failed: 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7' | 'V8' | 'V9' | 'G9' };
  /** Owner of every ancestor in the allowed set (A-3A-1; the set itself is decided with S3-W21). */
  ancestorOwners: 'allowed' | 'outside-allowed-set' | 'unknown';
  volume: 'ntfs-fixed' | 'fat' | 'exfat' | 'refs' | 'removable' | 'network' | 'ram-disk' | 'unknown';
  /** Existing ancestors from the drive root to the parent (the parent last). */
  ancestorIdentities: AncestorIdentity[];
  helperSha256Prefix: string;
}

export type C0Refusal =
  | 'c0-target-exists'
  | 'c0-target-uncertain'
  | 'c0-token-elevated'
  | 'c0-helper-missing'
  | 'c0-helper-hash-mismatch'
  | 'c0-chain-failed'
  | 'c0-ancestor-owner'
  | 'c0-unsupported-volume'
  | 'c0-no-ancestors';

/** Pure C0 evaluation: refuse on anything but a fully established, supported, absent target. */
export function evaluateC0(o: C0Observation): { ok: true } | { ok: false; reason: C0Refusal; detail?: string } {
  if (o.target === 'exists') return { ok: false, reason: 'c0-target-exists' };
  if (o.target !== 'absent') return { ok: false, reason: 'c0-target-uncertain' };
  if (o.tokenElevated !== false) return { ok: false, reason: 'c0-token-elevated' };
  if (o.helper === 'missing') return { ok: false, reason: 'c0-helper-missing' };
  if (o.helper !== 'pinned') return { ok: false, reason: 'c0-helper-hash-mismatch' };
  if (o.chain !== 'pass') return { ok: false, reason: 'c0-chain-failed', detail: o.chain.failed };
  if (o.ancestorOwners !== 'allowed') return { ok: false, reason: 'c0-ancestor-owner' };
  if (o.volume !== 'ntfs-fixed') return { ok: false, reason: 'c0-unsupported-volume', detail: o.volume };
  if (o.ancestorIdentities.length === 0) return { ok: false, reason: 'c0-no-ancestors' };
  return { ok: true };
}

/** C4 observations: Node lstat identity, ancestor identities now, contract A from the helper's handle read and from the probe, entry count. */
export interface C4Observation {
  identity: FileIdentity | null;
  ancestors: AncestorIdentity[];
  contractAHelper: 'pass' | 'fail';
  contractAProbe: 'pass' | 'fail' | 'unknown';
  entries: number;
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
  observeC0(): Promise<C0Observation>;
  observeDisk(): Promise<DiskObservation>;
  oracle: ProcessOracle;
  helper: HelperLauncher;
  verify(input: { helperIdentity: FileIdentity }): Promise<C4Observation>;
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
  | C0Refusal;

export type StopCause =
  | 'append-failed'
  | 'flush-failed'
  | 'helper-protocol'
  | 'helper-exit-unobserved'
  | 'helper-refused'
  | 'created-verify-failed'
  | 'verification-failed'
  | 'verification-unknown'
  | 'marker-failed'
  | 'attempts-failed'
  | 'contract-b-failed';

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
}

// ---------------------------------------------------------------- transaction

const prefix = (rootId: string): string => rootId.replace(/-/g, '').slice(0, 8);

/**
 * Runs one writer transaction for one path: a new creation or a resume,
 * whichever the fresh replay allows, or a refusal. Exceptions from ports
 * (including injected crashes) propagate after the lock is released (T8).
 */
export async function runWorkRootTransaction(ports: WorkRootPorts, request: { pathDigest: string }): Promise<TransactionResult> {
  const result: TransactionResult = { outcome: 'refused', operation: 'none', refusal: null, refusalDetail: null, stop: null, classification: null, reportedStatus: null, rootIdPrefix: null, appended: [], lock: { attempts: 0, released: null } };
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
  if (classification.continuation === 'none') return refuse('not-continuable', `${classification.r}${classification.d === null ? '' : `/${classification.d}`}:${classification.finding}`);

  // T7: the operation.
  if (classification.continuation === 'new-creation') {
    const c0 = await ports.observeC0();
    const e = evaluateC0(c0);
    if (!e.ok) return refuse(e.reason, e.detail ?? null);
    await cp('after-preflight');
    result.operation = 'new-creation';
    return create(ports, request, c0, result, cp);
  }
  const root = (selection as { root: RootHistory }).root;
  result.operation = classification.continuation;
  if (classification.continuation === 'resume-c5') return c5c6(ports, root.rootId, result, cp, true);
  return c5c6(ports, root.rootId, result, cp, false);
}

/** Appends one record and flushes it; returns what the writer observed. */
async function appendRecord(ports: WorkRootPorts, result: TransactionResult, body: RecordBody): Promise<'ok' | 'append-failed' | 'flush-failed'> {
  const bytes = serializeRecord(body);
  try {
    await ports.store.append(bytes);
  } catch (e) {
    if (isCrash(e)) throw e;
    result.appended.push({ kind: body.kind, written: 'unknown', flushed: false });
    return 'append-failed';
  }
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

async function create(ports: WorkRootPorts, request: { pathDigest: string }, c0: C0Observation, result: TransactionResult, cp: (n: Checkpoint) => Promise<void>): Promise<TransactionResult> {
  const rootId = ports.newRootId();
  result.rootIdPrefix = prefix(rootId);
  const base = () => common(rootId, ports.now());

  // C1: intent, durable before C2.
  const a1 = await appendRecord(ports, result, { ...base(), kind: 'workroot-intent', pathDigest: request.pathDigest, parentIdentity: c0.ancestorIdentities[c0.ancestorIdentities.length - 1]!, ancestorIdentities: c0.ancestorIdentities, helperSha256Prefix: c0.helperSha256Prefix, userSidDigest: ports.currentUserSidDigest });
  if (a1 !== 'ok') return stop(result, a1, 'workroot-intent');
  await cp('after-intent');

  // C2 with the go-handshake (H1 to H7).
  const session = await ports.helper.spawn(); // H1
  await cp('after-spawn');
  const readyLine = await session.readLine(READY_TIMEOUT_MS); // H2
  const ready = readyLine.kind === 'line' ? parseReady(readyLine.text) : null;
  if (ready === null) {
    await session.closeInput(); // never sent go: the helper exits without creating
    const code = await awaitExit(session);
    return stop(result, code === null ? 'helper-exit-unobserved' : 'helper-protocol', 'workroot-intent', 'ready line');
  }
  await cp('after-ready-line');
  const a2 = await appendRecord(ports, result, { ...base(), kind: 'workroot-helper', pid: ready.pid, creationTime: ready.creationTime }); // H3
  if (a2 !== 'ok') {
    await session.closeInput(); // go is never sent without a flushed helper record
    await awaitExit(session);
    return stop(result, a2, 'workroot-helper');
  }
  await cp('after-helper-record');
  await session.sendGo(); // H4
  await cp('after-go');
  const resultLine = await session.readLine(RESULT_TIMEOUT_MS);
  const outcome = resultLine.kind === 'line' ? parseResult(resultLine.text) : null;
  await cp('after-result');
  const exitCode = await awaitExit(session); // H6
  if (exitCode === null) return stop(result, 'helper-exit-unobserved', 'workroot-helper');
  if (outcome === null || exitCode !== 0) return stop(result, 'helper-protocol', 'workroot-helper', outcome === null ? 'result line' : `exit ${exitCode}`);

  if (outcome.outcome === 'refused') {
    const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-refused', reason: outcome.reason });
    if (a !== 'ok') return stop(result, a, 'workroot-refused');
    return stop(result, 'helper-refused', 'workroot-refused', outcome.reason, outcome.reason === 'exists' ? 'EXISTS_NOT_OWNED' : 'ABSENT');
  }

  // C3: created, truthful (the helper reported creation), durable before C4.
  const a3 = await appendRecord(ports, result, { ...base(), kind: 'workroot-created', identity: outcome.identity, sddlDigest: outcome.sddlDigest, ancestorIdentities: outcome.ancestorIdentities, verify: outcome.verify });
  if (a3 !== 'ok') return stop(result, a3, 'workroot-created');
  await cp('after-created');
  if (outcome.verify !== 'ok') return stop(result, 'created-verify-failed', 'workroot-created', outcome.verify, 'INVALID');

  // C4: verify, then record the outcome (passed or failed); unknown records nothing.
  const obs = await ports.verify({ helperIdentity: outcome.identity });
  await cp('after-c4');
  let failed: VerifyFailedCheck | null = null;
  if (!ancestorsEqual(outcome.ancestorIdentities, c0.ancestorIdentities)) failed = 'helper-ancestor-differs';
  else if (obs.identity === null || !identityEquals(obs.identity, outcome.identity)) failed = 'identity-differs';
  else if (!ancestorsEqual(obs.ancestors, c0.ancestorIdentities)) failed = 'ancestor-differs';
  else if (obs.contractAHelper !== 'pass') failed = 'contract-a-helper';
  else if (obs.contractAProbe === 'fail') failed = 'contract-a-probe';
  else if (obs.entries !== 0) failed = 'not-empty';
  if (failed === null && obs.contractAProbe !== 'pass') return stop(result, 'verification-unknown', 'workroot-created', 'probe did not answer', 'INCOMPLETE');
  if (failed !== null) {
    const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-verified', result: 'failed', check: failed });
    if (a !== 'ok') return stop(result, a, 'workroot-verified');
    return stop(result, 'verification-failed', 'workroot-verified', failed, 'INVALID');
  }
  const a4 = await appendRecord(ports, result, { ...base(), kind: 'workroot-verified', result: 'passed', identity: outcome.identity, contractA: { helper: 'PASS', probe: 'PASS' }, entries: 0 });
  if (a4 !== 'ok') return stop(result, a4, 'workroot-verified', null, 'INCOMPLETE');
  await cp('after-verified');
  return c5c6(ports, rootId, result, cp, true);
}

async function c5c6(ports: WorkRootPorts, rootId: string, result: TransactionResult, cp: (n: Checkpoint) => Promise<void>, withC5: boolean): Promise<TransactionResult> {
  result.rootIdPrefix = prefix(rootId);
  const base = () => common(rootId, ports.now());
  if (withC5) {
    // C5: only after a workroot-verified (passed) record (this transaction's flush, or a later replay).
    const m = await ports.writeMarker(rootId);
    await cp('after-marker-write');
    if (!m.ok) return stop(result, 'marker-failed', 'workroot-verified', m.reason, 'INCOMPLETE');
    const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-marker', markerIdentity: m.identity, markerDigest: m.digest, markerSize: m.size });
    if (a !== 'ok') return stop(result, a, 'workroot-marker', null, 'INCOMPLETE');
    await cp('after-marker');
  }
  // C6: attempts\ (non-recursive, exclusive) and contract B.
  const at = await ports.createAttempts();
  await cp('after-attempts');
  if (!at.ok) return stop(result, at.reason === 'contract-b-failed' ? 'contract-b-failed' : 'attempts-failed', 'workroot-marker', at.reason, at.reason === 'contract-b-failed' ? 'INVALID' : 'INCOMPLETE');
  const a = await appendRecord(ports, result, { ...base(), kind: 'workroot-ready', attemptsIdentity: at.identity, contractB: 'PASS' });
  if (a !== 'ok') return stop(result, a, 'workroot-ready', null, 'INCOMPLETE');
  await cp('after-ready');
  result.outcome = 'ready';
  result.reportedStatus = 'OK';
  return result;
}

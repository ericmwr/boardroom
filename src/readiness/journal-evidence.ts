/**
 * Journal-derived ownership evidence for the readiness tool (Assignment
 * 005B.3D, step S3.3; proposal section 10, sections 22 to 25; Architect
 * decisions I-1 to I-4, A-3A-1, A-019-01 to A-019-03, A-022-02).
 *
 * This module is the only production path by which a work root can become
 * OK. It is strictly read-only: it never creates the state folder, never
 * creates, appends to, truncates or repairs the journal, never creates a
 * work root, never starts a helper or provider, never takes the writer lock
 * and never queries processes.
 *
 * Order (A-019-01 extended to the journal chain):
 *   1. journalProbeTargets(): the journal's folder chain and file join the
 *      single probe tree (access lists on every component, and on the file
 *      itself), so the probe walks it root to leaf with everything else;
 *   2. after the probe, the ordered guard (FsGuard) takes Node's second
 *      detection component by component; nothing below a component that did
 *      not pass both detections is touched;
 *   3. contract J is evaluated from the probe's access lists and Node's
 *      metadata (S4-1, 009B: G9 and the A-3A-1 owner classes from the drive
 *      root down to %LOCALAPPDATA%, G10 on %LOCALAPPDATA% itself, contract
 *      D shape on Boardroom\, state\ and the file);
 *   4. only when contract J holds are the journal's bytes read, through the
 *      shared opened-file validation (005B.3D.1, A-024-03): the opened file
 *      itself must be regular, single-link, within the bound, the same
 *      object lstat named, read completely and unchanged by the read;
 *   5. G1 to G6 (readiness-view.ts) wrap the read and the work-root
 *      inspection; the work root's marker is read only after its identity
 *      matched the trusted records (work-root.ts, A-019-02).
 *
 * The probe answer is one snapshot; Node's lstat in each round is fresh and
 * must agree with it, otherwise the component is unverified (fail closed).
 * A repeated round therefore re-reads Node metadata and the journal bytes,
 * but not the access lists (documented limitation, record section 8).
 */
import fs from 'node:fs';
import { buildProbeTree, FsGuard, NATIVE_VERIFIED_BYTES_IO, readVerifiedBytes, type ProbeTarget, type VerifiedBytesIo } from './fs-guard.ts';
import type { EnvView } from './env-access.ts';
import type { MetadataProbe, SecurityProbeResult } from './metadata-probe.ts';
import { evaluateParentCreation } from './creation-rights.ts';
import { ancestorOwnerClass, evaluateAncestorRights, evaluateContractD, ownerClassAllowed, type EvaluationContext } from './sddl.ts';
import type { WorkRootJournalReport, WorkRootReport } from './types.ts';
import { applyJournalVerdict, type PreparedWorkRoot, type ProbeAnswer, type WorkRootOutcome, workRootPathDigest } from './work-root.ts';
import { analyzeJournal, type ContractJEvidence, type JournalAnalysis } from '../workroot/journal.ts';
import { productionJournalLocation, type JournalLocation, type LocationResult } from '../workroot/journal-location.ts';
import { MAX_JOURNAL_BYTES, sha256Hex } from '../workroot/journal-schema.ts';
import { readinessView, type Generation, type JournalRead, type ReadinessObserver, type ReadinessView } from '../workroot/readiness-view.ts';
import { operatorMessage, selectPath, type Classification, type PathSelection, type ProcessOracle } from '../workroot/replay.ts';
import { productionWriterLock, UnavailableWriterLock, type Presence } from '../workroot/writer-lock.ts';

export const JOURNAL_LOCATION_LABEL = '%LOCALAPPDATA%\\Boardroom\\state\\work-root.jsonl' as const;

/** File-system reads of the journal (native in production; the same native calls in confined tests, on fixture paths). */
export interface JournalReadIo extends VerifiedBytesIo {
  lstat(p: string): fs.Stats;
  bigLstat(p: string): fs.BigIntStats;
}

export const NATIVE_JOURNAL_READ_IO: JournalReadIo = {
  lstat: (p) => fs.lstatSync(p),
  bigLstat: (p) => fs.lstatSync(p, { bigint: true }),
  ...NATIVE_VERIFIED_BYTES_IO,
};

/**
 * Readiness never queries processes (005B.3D): every question is answered
 * "unknown", so a creation whose helper has not been shown to have ended
 * stays creation-unresolved (UNCERTAIN). Positive termination is the
 * writer's business, under the lock.
 */
export const READINESS_NO_PROCESS_QUERY: ProcessOracle = {
  query: async () => ({ kind: 'error', code: 'readiness-does-not-query-processes' }),
};

export interface JournalPlan {
  location: LocationResult;
  /** Probe targets for the journal chain and file (empty when the location is refused). */
  targets: ProbeTarget[];
}

/** The journal location (by its text only; no file-system access) and its probe targets. */
export function planJournal(platform: NodeJS.Platform, env: EnvView, homeDir: string): JournalPlan {
  const location = productionJournalLocation(platform, (n) => env.get(n), homeDir);
  if (!location.ok) return { location, targets: [] };
  const l = location.location;
  return { location, targets: [{ path: l.file, api: l.api, caseInsensitive: l.caseInsensitive, acl: 'chain', fileAcl: true }] };
}

// ---------------------------------------------------------------------------
// Contract J (proposal section 6.2; A-3A-1; amended by S4-1: AM-1 with AM-4/G10)
// ---------------------------------------------------------------------------

export interface ChainVerdict {
  evidence: ContractJEvidence;
  /** The state folder passed every detection (journal metadata may be taken). */
  stateDirVerified: boolean;
  /** The journal file passed every detection and contract J on its own. */
  file: 'absent' | 'present' | 'not-established';
  /** Plain sentence; no path. */
  detail: string;
}

const holds = (stateDirVerified: boolean, file: ChainVerdict['file'], detail: string): ChainVerdict => ({ evidence: { status: 'holds' }, stateDirVerified, file, detail });
const fails = (reason: Extract<ContractJEvidence, { status: 'fails' }>['reason'], detail: string): ChainVerdict => ({ evidence: { status: 'fails', reason }, stateDirVerified: false, file: 'not-established', detail });
const unsure = (reason: Extract<ContractJEvidence, { status: 'uncertain' }>['reason'], detail: string): ChainVerdict => ({ evidence: { status: 'uncertain', reason }, stateDirVerified: false, file: 'not-established', detail });

const cap = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1);

function privateVerdict(sddl: string | null, ctx: EvaluationContext, what: string): ChainVerdict | null {
  const d = evaluateContractD(sddl, ctx);
  if (d.outcome === 'MET') return null;
  if (d.outcome === 'UNCERTAIN' || d.outcome === 'NOT_EVALUATED') return unsure('acl-unavailable', `The access list of ${what} could not be evaluated.`);
  if (d.owner !== 'CURRENT_USER') return fails('wrong-owner', `${cap(what)} is not owned by the current user.`);
  return fails('not-private', `${cap(what)} grants access to another account or group.`);
}

/**
 * Contract J from the probe answer and Node's second detection (one fresh
 * guard per call). Nothing is read; only metadata of components whose
 * parents passed.
 */
export function evaluateContractJ(loc: JournalLocation, guard: FsGuard, token: SecurityProbeResult['token']): ChainVerdict {
  if (token === null) return unsure('token-unavailable', 'The current token could not be read.');
  if (token.elevated) return unsure('elevated-token', 'I-2: the diagnostic runs elevated; the journal chain is not evaluated.');
  const ctx: EvaluationContext = { token };
  const anchorDepth = loc.chain.findIndex((c) => c.path === loc.anchor);
  for (let i = 0; i < loc.chain.length; i++) {
    const c = loc.chain[i]!;
    const v = guard.dir(c.path);
    if (v.state === 'absent') {
      // Only Boardroom's own folders below %LOCALAPPDATA% may be missing: then there is no journal.
      if (anchorDepth >= 0 && i > anchorDepth) return holds(false, 'absent', 'The journal folder does not exist, so there is no journal (no evidence).');
      return unsure('location-unavailable', `The folder ${c.label} does not exist.`);
    }
    if (v.state === 'link' || v.state === 'reparse-point') return fails('reparse-point', `The folder ${c.label} is a link, junction or other reparse point.`);
    if (v.state === 'not-a-directory') return fails('not-regular-file', `${c.label} is not a folder.`);
    if (v.state !== 'directory') return unsure('unverified-component', `The folder ${c.label} could not be verified (${v.state}).`);
    const sddl = v.probe?.sddl ?? null;
    if (c.role !== 'private') {
      const g9 = evaluateAncestorRights(sddl, ctx);
      if (g9.verdict === 'FAIL') return fails('ancestor-rights', `G9: the folder ${c.label} could be deleted or replaced by another principal.`);
      if (g9.verdict !== 'PASS') return unsure('acl-unavailable', `G9 could not be evaluated on ${c.label}.`);
      const owner = ownerClassAllowed(ancestorOwnerClass(sddl, ctx));
      if (owner === 'outside-allowed-set') return fails('ancestor-owner', `A-3A-1: the owner of ${c.label} is outside the accepted set (current user, SYSTEM, Administrators, TrustedInstaller).`);
      if (owner === 'unknown') return unsure('ancestor-owner-unknown', `A-3A-1: the owner of ${c.label} could not be established.`);
      if (c.role === 'anchor') {
        const g10 = evaluateParentCreation(sddl, ctx);
        if (g10 === 'FAIL') return fails('foreign-create-rights', 'G10: another principal may create entries in %LOCALAPPDATA%.');
        if (g10 !== 'PASS') return unsure('acl-unavailable', 'G10 could not be evaluated on %LOCALAPPDATA%.');
      }
    } else {
      const p = privateVerdict(sddl, ctx, `the folder ${c.label}`);
      if (p !== null) return p;
    }
  }
  const f = guard.leaf(loc.file);
  if (f.state === 'absent') return holds(true, 'absent', 'Every folder passes contract J; the journal does not exist (no evidence).');
  if (f.state === 'link' || f.state === 'reparse-point') return fails('reparse-point', 'The journal is a link or other reparse point.');
  if (f.state === 'not-a-directory') return fails('not-regular-file', 'The journal is not a regular file.');
  if (f.state === 'directory') return fails('not-regular-file', 'The journal path is a folder.');
  if (f.state !== 'file' || f.stats === null) return unsure('unverified-component', `The journal could not be verified (${f.state}).`);
  if (f.stats.nlink !== 1) return fails('hard-link', 'The journal has more than one hard link.');
  if (f.stats.size > MAX_JOURNAL_BYTES) return fails('oversize', 'The journal is larger than its 1 MiB bound.');
  const p = privateVerdict(f.probe?.sddl ?? null, ctx, 'the journal file');
  if (p !== null) return { ...p, stateDirVerified: true };
  return holds(true, 'present', 'Contract J holds: every folder down to %LOCALAPPDATA% passes G9 with an accepted owner, nobody else may create entries in %LOCALAPPDATA% (G10), and Boardroom\\, state\\ and the journal are private to the current user.');
}

/**
 * Contract J for the writer (005B.3D): one probe run over the journal's
 * chain and file, then the ordered guard. The writer calls it before every
 * bootstrap step and every read (FileJournalStore.chainVerdict), so folders
 * it has just created are inspected again, never assumed.
 */
export async function probeContractJ(probe: MetadataProbe, loc: JournalLocation, io: Pick<JournalReadIo, 'lstat'> = NATIVE_JOURNAL_READ_IO): Promise<ContractJEvidence> {
  const o = await observeJournalChain(probe, loc, io);
  return o === null ? { status: 'uncertain', reason: 'probe-unavailable' } : o.verdict.evidence;
}

/** One fresh observation of the journal chain: the verdict, the guard that produced it and the token (009B). Null without a probe answer. */
export interface JournalChainObservation {
  verdict: ChainVerdict;
  guard: FsGuard;
  token: SecurityProbeResult['token'];
}

export async function observeJournalChain(probe: MetadataProbe, loc: JournalLocation, io: Pick<JournalReadIo, 'lstat'> = NATIVE_JOURNAL_READ_IO): Promise<JournalChainObservation | null> {
  if (!probe.available) return null;
  const nodes = buildProbeTree([{ path: loc.file, api: loc.api, caseInsensitive: loc.caseInsensitive, acl: 'chain', fileAcl: true }]);
  const out = await probe.probe([], { nodes, volumeRoot: null });
  const result = out.security ?? null;
  if (result === null) return null;
  const guard = new FsGuard({ api: loc.api, caseInsensitive: loc.caseInsensitive, lstat: (p) => io.lstat(p), probe: { nodes, result } });
  return { verdict: evaluateContractJ(loc, guard, result.token), guard, token: result.token };
}

// ---------------------------------------------------------------------------
// The integrated view (G1 to G6 around the S2 validation)
// ---------------------------------------------------------------------------

export interface JournalEvidenceInputs {
  platform: NodeJS.Platform;
  plan: JournalPlan;
  prepared: PreparedWorkRoot;
  answer: ProbeAnswer | null;
  /** The configured work root (lexically valid; prepared.needs !== null). */
  configured: string;
  now?: Date;
  /** Test hook (confined fixtures only): writer presence. Production probes the named pipe of the token user. */
  writerPresence?: () => Promise<Presence>;
  io?: JournalReadIo;
}

export interface JournalEvidenceResult {
  workRoot: WorkRootReport;
  outcome: WorkRootOutcome;
  journal: WorkRootJournalReport;
}

function notEvaluated(reason: string, nextAction: string): WorkRootJournalReport {
  return { evaluation: 'not-evaluated', location: JOURNAL_LOCATION_LABEL, chain: { status: 'NOT_EVALUATED', reason }, trust: 'NOT_READ', trustReason: null, recordCount: null, tail: null, rootIdPrefix: null, view: { reason: 'not-run', rounds: 0 }, recovery: null, findings: [], nextAction };
}

/** The journal section when the journal is not evaluated (no work root, not Windows, no probe). */
export function journalNotEvaluated(reason: string): WorkRootJournalReport {
  return notEvaluated(reason, 'None for the journal. Readiness never creates, changes or repairs it.');
}

const CHAIN_STATUS: Record<ContractJEvidence['status'], WorkRootJournalReport['chain']['status']> = { holds: 'HOLDS', fails: 'FAILS', uncertain: 'UNCERTAIN' };

/**
 * Runs G1 to G6 with the S2 validation as G4 and merges the result. The
 * caller has already run the single probe (answer). Returns the merged
 * work-root report and the sanitized journal section.
 */
export async function evaluateJournalEvidence(i: JournalEvidenceInputs): Promise<JournalEvidenceResult> {
  const io = i.io ?? NATIVE_JOURNAL_READ_IO;
  const now = i.now ?? new Date();
  const s2 = (): WorkRootOutcome => i.prepared.finish(i.answer);
  const withoutJournal = (reason: string): JournalEvidenceResult => {
    const outcome = s2();
    return { workRoot: outcome.report, outcome, journal: journalNotEvaluated(reason) };
  };
  if (i.platform !== 'win32') return withoutJournal(`Contract J is evaluated on Windows only (platform ${i.platform}).`);
  if (i.answer === null || i.answer.result === null) return withoutJournal('The probe was unavailable, failed or timed out; the journal was not inspected.');
  if (!i.plan.location.ok) {
    const outcome = s2();
    const reason = i.plan.location.reason === 'outside-profile' ? '%LOCALAPPDATA% is outside the user profile, so the journal has no trust anchor.' : 'The journal location is not available (LOCALAPPDATA or USERPROFILE not set).';
    return { workRoot: { ...outcome.report, status: outcome.report.status === 'OK' ? 'UNCERTAIN' : outcome.report.status }, outcome, journal: { ...journalNotEvaluated(reason), chain: { status: i.plan.location.reason === 'outside-profile' ? 'FAILS' : 'UNCERTAIN', reason } } };
  }
  const loc = i.plan.location.location;
  const token = i.answer.result.token;
  const pathDigest = workRootPathDigest(i.configured, i.platform);
  if (pathDigest === null) return withoutJournal('The configured path has no canonical form.');
  const userSidDigest = token === null ? null : sha256Hex(token.userSid);
  const guardFor = (): FsGuard => new FsGuard({ api: loc.api, caseInsensitive: loc.caseInsensitive, lstat: (p) => io.lstat(p), probe: { nodes: i.answer!.nodes, result: i.answer!.result } });
  // Production: the writer's named pipe for the token user. A run that only emulates Windows on another
  // host has no such pipe: without the test hook, presence is a synchronization error (fail closed).
  const presence = i.writerPresence ?? (() => (process.platform === 'win32' ? productionWriterLock('win32', userSidDigest) : new UnavailableWriterLock('not-a-windows-host')).probe());

  // Per-round observer state (reset at each round's contract J step).
  let chain: ChainVerdict = evaluateContractJ(loc, guardFor(), token);
  const firstChain = chain;
  let bytes: Uint8Array | null = null;
  let analysis: JournalAnalysis | null = null;
  let lastOutcome: WorkRootOutcome | null = null;
  const observer: ReadinessObserver = {
    writerPresence: presence,
    generation: async (): Promise<Generation> => {
      // Metadata only, and only of a file whose folder passed every detection and contract J.
      const g = guardFor();
      const c = evaluateContractJ(loc, g, token);
      if (!c.stateDirVerified) return c.file === 'absent' ? { kind: 'absent' } : { kind: 'not-observed' };
      try {
        const st = io.bigLstat(loc.file);
        return { kind: 'present', dev: st.dev.toString(), ino: st.ino.toString(), size: Number(st.size), mtimeNs: st.mtimeNs.toString() };
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code ?? 'error';
        return code === 'ENOENT' ? { kind: 'absent' } : { kind: 'error', code };
      }
    },
    contractJ: async () => {
      bytes = null;
      chain = evaluateContractJ(loc, guardFor(), token);
      return chain.evidence;
    },
    readJournal: async (): Promise<JournalRead> => {
      if (chain.file === 'absent') return { kind: 'absent' };
      const got = readVerifiedBytes(guardFor(), loc.file, MAX_JOURNAL_BYTES, io, { singleLink: true });
      if (got.reason === 'ok' && got.bytes !== null) {
        bytes = got.bytes;
        return { kind: 'bytes', bytes: got.bytes };
      }
      if (got.verdict.state === 'absent') return { kind: 'absent' };
      return { kind: 'error', code: got.reason };
    },
    inspect: async () => {
      if (userSidDigest === null) throw new Error('token-unavailable');
      analysis = analyzeJournal({ contractJ: chain.evidence, bytes, currentUserSidDigest: userSidDigest, now });
      const selection: PathSelection = selectPath(analysis, pathDigest);
      const outcome = i.prepared.finish(i.answer, { selection });
      lastOutcome = outcome;
      if (outcome.journal === null) throw new Error('no-journal-basis');
      return outcome.journal.disk;
    },
  };

  let view: ReadinessView;
  if (userSidDigest === null) view = { status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', reason: 'synchronization-error', rounds: 0, classification: null };
  else view = await readinessView(observer, { pathDigest, currentUserSidDigest: userSidDigest, now, tokenElevated: token === null ? 'unknown' : token.elevated, oracle: READINESS_NO_PROCESS_QUERY });

  // A view that stopped before G4 still needs the S2 facts; the merge then makes it UNCERTAIN.
  const outcome: WorkRootOutcome = lastOutcome ?? i.prepared.finish(i.answer, { selection: { kind: 'no-evidence', journalState: 'UNCERTAIN', reason: 'view-incomplete' } });
  const consistent = view.reason === 'consistent' || view.reason === 'elevated-token';
  const classification: Classification | null = consistent ? view.classification : null;
  const merged = applyJournalVerdict(outcome, { classification: view.reason === 'elevated-token' ? null : classification, viewReason: VIEW_TEXT[view.reason] ?? view.reason });
  const a = analysis as JournalAnalysis | null;
  const journal: WorkRootJournalReport = {
    evaluation: 'evaluated',
    location: JOURNAL_LOCATION_LABEL,
    chain: { status: CHAIN_STATUS[chain.evidence.status], reason: `${chain.detail}${chain.evidence.status === 'holds' ? '' : ` (${chain.evidence.reason})`}` },
    trust: a === null ? 'NOT_READ' : a.state,
    trustReason: a?.reason ?? null,
    recordCount: a === null ? null : a.validLineCount,
    tail: a?.tail ?? null,
    rootIdPrefix: classification?.rootIdPrefix ?? null,
    view: { reason: view.reason, rounds: view.rounds },
    recovery:
      classification === null
        ? null
        : { r: classification.r, d: classification.d, finding: classification.finding, status: classification.status, readiness: classification.readiness, continuation: classification.continuation, verification: classification.verification, history: classification.history },
    findings: journalFindings(firstChain, chain, a, view, classification),
    nextAction: nextAction(merged, classification, view, chain),
  };
  return { workRoot: merged, outcome, journal };
}

const VIEW_TEXT: Readonly<Record<string, string>> = {
  'writer-active': 'a Boardroom work-root writer was active during the inspection',
  'synchronization-error': 'writer presence could not be determined',
  'metadata-error': 'the journal\'s metadata could not be read',
  'read-failed': 'the journal could not be read as the same verified file',
  'inspection-error': 'the work root could not be inspected',
  'journal-changed-during-inspection': 'the journal changed during the inspection (twice)',
  'elevated-token': 'I-2: the diagnostic runs elevated',
};

function journalFindings(first: ChainVerdict, last: ChainVerdict, a: JournalAnalysis | null, view: ReadinessView, c: Classification | null): string[] {
  const out: string[] = [];
  if (first.evidence.status !== last.evidence.status) out.push('Contract J changed between observations.');
  if (a !== null && a.state !== 'TRUSTED' && a.state !== 'ABSENT') out.push(`The journal is ${a.state}${a.reason === null ? '' : ` (${a.reason})`}; it gives no ownership evidence.`);
  if (a?.clock === 'inconsistent') out.push('Record times are inconsistent (writers refuse; readiness reports only).');
  if (a?.unresolved !== null && a?.unresolved !== undefined) out.push(`An unresolved region of ${a.unresolved.length} byte(s) at the end of the journal (content not reported).`);
  if (view.reason !== 'consistent') out.push(`Consistent view not obtained: ${VIEW_TEXT[view.reason] ?? view.reason}.`);
  if (c !== null && (c.history.refused > 0 || c.history.dangling > 0)) out.push(`History for this path: ${c.history.refused} refused and ${c.history.dangling} interrupted creation request(s) (counts only).`);
  return out;
}

/** Operator guidance (S3-L67): never recommends deleting, renaming or changing a folder of unknown provenance. */
function nextAction(r: WorkRootReport, c: Classification | null, view: ReadinessView, chain: ChainVerdict): string {
  if (view.reason === 'writer-active') return 'A Boardroom work-root writer was running. Run the diagnostic again once it has finished; nothing was changed.';
  if (view.reason !== 'consistent') return 'Run the diagnostic again from a normal (not elevated) window. If this persists, keep the journal as it is and report the finding for review; nothing was changed.';
  if (chain.evidence.status !== 'holds') return 'The journal\'s folders or file do not satisfy contract J, so the journal is not used. Boardroom never changes permissions or files to fix this; report the finding for review.';
  if (c === null) return 'None.';
  if (r.status === 'OK') return 'None for the work root. Work-root OK grants no authority to run a provider.';
  return operatorMessage(c);
}

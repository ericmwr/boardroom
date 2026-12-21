/**
 * The read-only W10 recovery diagnostic (Assignment 005B.3F.4D): design R1
 * of the recovery decision package, revision 2 (RC-1 and RC-2 approved by
 * Eric; execution is RC-3, not authorized by this code).
 *
 *   E0     environment: the current token is readable and not elevated
 *   R1-1   historical evidence (historical.ts; ledger and report only)
 *   R1-2   Local root: two agreeing sources, both reparse detections root to
 *          leaf, real path, owner set, G9, token, identity continuity
 *   R1-3   guarded Local inventory: exactly the retained container
 *   R1-4   container: identity equal to the ledger's, plain directory by
 *          both detections, real path, owner and private descriptor
 *   R1-5   guarded container listing: exactly the W10 base
 *   R1-6   base: as R1-4 against the base's ledger identity
 *   R1-7   exceptional one-time base listing (only with the RC-3 capability
 *          from gate.ts): exactly `w10e`
 *   R1-8   w10e: both detections, plain directory, identity equal to the
 *          identity observed at registration (continuity since registration;
 *          never creation provenance)
 *   R1-9   w10e: owner the current user, protected DACL with no entries
 *          (read by the probe's Get-Acl; never by opening or listing w10e)
 *   R1-10  sanitized report (report.ts)
 *
 * Root to leaf, parent first (A-027-01, A-025-01): nothing beneath a folder
 * is inspected, resolved or listed before that folder passed both
 * detections and its identity check. Every check that does not pass stops
 * the diagnostic; every later check is SKIPPED with the reason. Statuses
 * are kept apart: FAIL (an observation contradicts the expectation),
 * UNAVAILABLE (a mandatory observation could not be made), SKIPPED (not run
 * because of a stop, the mode, or a missing authorization), ERROR (an
 * unexpected exception; reported by code only).
 *
 * No mutation is possible: the ports (ports.ts) have no mutating operation,
 * and nothing here imports node:fs or starts a process. The contents of
 * `w10e` are never listed; its emptiness is never inferred from its DACL.
 */
import path from 'node:path';
import { evaluateAncestorRights, evaluateContractA, ancestorOwnerClass, ownerClassAllowed, parseSddl, type TokenInfo } from '../../src/readiness/sddl.ts';
import { codeOf, componentsOf, fold, type Identity, lexicallyPlain, sameIdentity, type SecurityFact, type StatFact } from '../../test/native-s3/support/boundary.ts';
import { type ChainOutcome, establishChains, resolveLocal } from '../../test/native-s3/support/container.ts';
import { isCandidate } from '../../test/native-s3/support/legacy-names.ts';
import { HISTORICAL } from './expectations.ts';
import { type BaseListingAuthorization, baseListingIssued, type Mode } from './gate.ts';
import { type HistoricalFacts, readHistoricalEvidence } from './historical.ts';
import type { RecoveryPorts } from './ports.ts';

export const CHECKS = [
  { id: 'E0', title: 'Execution environment (token readable, not elevated)', evidence: 'environment' },
  { id: 'R1-1', title: 'Historical evidence (ledger and report of the retained run)', evidence: 'historical' },
  { id: 'R1-2', title: 'Local root validation', evidence: 'present' },
  { id: 'R1-3', title: 'Guarded Local inventory', evidence: 'present' },
  { id: 'R1-4', title: 'Run container verification', evidence: 'present' },
  { id: 'R1-5', title: 'Guarded container listing', evidence: 'present' },
  { id: 'R1-6', title: 'W10 case base verification', evidence: 'present' },
  { id: 'R1-7', title: 'Exceptional one-time base listing', evidence: 'present' },
  { id: 'R1-8', title: 'w10e identity continuity', evidence: 'present' },
  { id: 'R1-9', title: 'w10e owner and descriptor', evidence: 'present' },
] as const;

export type CheckId = (typeof CHECKS)[number]['id'];
export type CheckStatus = 'PASS' | 'FAIL' | 'UNAVAILABLE' | 'SKIPPED' | 'ERROR';

export interface CheckResult {
  id: CheckId;
  title: string;
  /** environment, historical (recorded by the run) or present (observed now). */
  evidence: 'environment' | 'historical' | 'present';
  status: CheckStatus;
  /** Classifications, counts and comparison results only (fixed texts). */
  facts: string[];
  /** Why it did not pass or was skipped (fixed text), else null. */
  reason: string | null;
}

export type Completion = 'COMPLETE' | 'COMPLETE_WITH_EVIDENCE_GAP' | 'PARTIAL_NOT_AUTHORIZED' | 'FAILED' | 'UNAVAILABLE' | 'ERROR';

export interface DiagnosticResult {
  checks: CheckResult[];
  completion: Completion;
  exitCode: number;
  /** Which folders were listed, in order (never w10e). */
  listed: ('local' | 'container' | 'base')[];
  /** The first check that stopped the diagnostic, or null. */
  stoppedAt: CheckId | null;
  /** Values that must never appear in shareable output (names and identity texts); kept for the sanitizer only. */
  secrets: string[];
}

/** Exit codes (operator procedure, section 7). */
export const EXIT = Object.freeze({ COMPLETE: 0, FAILED: 1, REFUSED: 2, UNAVAILABLE: 3, PARTIAL_NOT_AUTHORIZED: 4, COMPLETE_WITH_EVIDENCE_GAP: 5, ERROR: 9 });

class CheckStop extends Error {
  readonly status: 'FAIL' | 'UNAVAILABLE';
  constructor(status: 'FAIL' | 'UNAVAILABLE', reason: string) {
    super(reason);
    this.status = status;
  }
}
const failCheck = (reason: string): never => {
  throw new CheckStop('FAIL', reason);
};
const unavailable = (reason: string): never => {
  throw new CheckStop('UNAVAILABLE', reason);
};

/** A chain refusal from establishChains: a missing observation is UNAVAILABLE, a contradicting one is FAIL. */
function chainStop(o: Extract<ChainOutcome, { ok: false }>, what: string): never {
  const missing = /no answer|probe failed|incomplete or malformed|cannot be inspected/.test(o.reason);
  // The probe's own error message may name a path: it is never passed on (A-034-01 style: fixed words and codes only).
  const reason = `${what}: ${o.reason.replace(/the probe failed \([\s\S]*\)$/, 'the probe failed (details withheld)')}`;
  return missing ? unavailable(reason) : failCheck(reason);
}

type Link = { path: string; identity: Identity };

/** The state the checks build up, parent first (in memory only). */
interface State {
  token: TokenInfo | null;
  hist: HistoricalFacts | null;
  local: string | null;
  /** Drive root down to Local, with the identities established in R1-2. */
  localChain: Link[];
  container: Link | null;
  base: Link | null;
  object: Link | null;
  listed: DiagnosticResult['listed'];
}

/**
 * The one place that lists a folder (R1-3, R1-5, R1-7). Only the three
 * named folders, each only after its chain was re-established with the
 * recorded identities immediately before; w10e has no entry here.
 */
async function guardedList(ports: RecoveryPorts, s: State, which: 'local' | 'container' | 'base'): Promise<string[]> {
  const chain = which === 'local' ? s.localChain : which === 'container' ? [...s.localChain, s.container!] : [...s.localChain, s.container!, s.base!];
  const target = chain.at(-1)!;
  const [est] = await establishChains(ports, [{ comps: chain.map((c) => c.path), prior: chain.map((c) => c.identity), label: chainLabel(s.localChain.length) }]);
  if (!est!.ok) chainStop(est!, `before listing the ${which === 'local' ? 'Local folder' : which === 'container' ? 'run container' : 'W10 base'}`);
  s.listed.push(which);
  try {
    return ports.readdir(target.path);
  } catch (e) {
    return unavailable(`the listing failed (${codeOf(e)})`);
  }
}

/** Words for each component of a chain whose Local folder is at index localDepth - 1 (fixed texts only). */
function chainLabel(localDepth: number): (i: number) => string {
  const names = ['Local', 'the run container', 'the W10 base', 'w10e'];
  return (i: number) => (i >= localDepth - 1 ? (names[i - (localDepth - 1)] ?? `component ${i}`) : i === 0 ? 'the drive root' : `ancestor ${i}`);
}

/** Owner and access list of one directory from one probe run; the token must be the one E0 read. */
async function securityOf(ports: RecoveryPorts, s: State, p: string, what: string): Promise<{ sddl: string; token: TokenInfo }> {
  let sec: (SecurityFact | null)[];
  try {
    sec = await ports.security([p]);
  } catch (e) {
    return unavailable(`${what}: the probe of the owner and access list failed (${codeOf(e)})`);
  }
  const f = sec.length === 1 ? sec[0] : null;
  if (f === null || f === undefined || f.sddl === null) return unavailable(`${what}: the owner and access list could not be read`);
  if (f.token === null) return unavailable(`${what}: the token could not be read`);
  if (f.token.elevated) return failCheck(`${what}: the token is elevated (run from a normal, non-elevated window)`);
  if (s.token !== null && f.token.userSid !== s.token.userSid) return failCheck(`${what}: the probe reported a different user than at the start (contradictory evidence)`);
  return { sddl: f.sddl, token: f.token };
}

function lstatOrStop(ports: RecoveryPorts, p: string, what: string): StatFact {
  try {
    return ports.lstat(p);
  } catch (e) {
    return codeOf(e) === 'ENOENT' ? failCheck(`${what}: no longer present`) : unavailable(`${what}: cannot be inspected (${codeOf(e)})`);
  }
}

/** Identity continuity right after the reads of a check (contradiction check, as verifyLocalParent does). */
function unchanged(ports: RecoveryPorts, l: Link, what: string): void {
  const st = lstatOrStop(ports, l.path, what);
  if (st.kind !== 'dir' || !sameIdentity(st.identity, l.identity)) failCheck(`${what}: changed during the check (contradictory evidence)`);
}

function realpathEqual(ports: RecoveryPorts, p: string, what: string): void {
  let real: string;
  try {
    real = ports.realpath(p);
  } catch (e) {
    return unavailable(`${what}: cannot be resolved (${codeOf(e)})`);
  }
  if (fold(ports, real) !== fold(ports, p)) failCheck(`${what}: reached through a link, junction, subst drive or short name`);
}

// ---------------------------------------------------------------- the checks

async function e0(ports: RecoveryPorts, s: State): Promise<string[]> {
  let t: TokenInfo | null;
  try {
    t = await ports.token();
  } catch (e) {
    return unavailable(`the token could not be read (${codeOf(e)})`);
  }
  if (t === null) return unavailable('the token could not be read');
  if (t.elevated) return failCheck('the token is elevated: run from a normal (not elevated) Windows PowerShell window');
  s.token = t;
  return ['token: readable, not elevated'];
}

async function r11(ports: RecoveryPorts, s: State, evidenceDir: string): Promise<{ facts: string[]; gap: boolean }> {
  const h = await readHistoricalEvidence(ports, evidenceDir);
  if (!h.ok) throw new CheckStop(h.status, h.reason);
  s.hist = h.facts;
  return { facts: h.notes, gap: !h.facts.intentPresent };
}

async function r12(ports: RecoveryPorts, s: State): Promise<string[]> {
  let known: string | null;
  try {
    known = await ports.knownLocal();
  } catch {
    known = null;
  }
  const r = resolveLocal(ports.env('LOCALAPPDATA'), known, ports.platform);
  if (!r.ok) return /not set|could not be read/.test(r.reason) ? unavailable(`Local folder: ${r.reason}`) : failCheck(`Local folder: ${r.reason}`);
  const local = r.local;
  if (!lexicallyPlain(local, ports) || local === path.win32.parse(local).root) return failCheck('Local folder: not a plain absolute path');
  const comps = componentsOf(local, ports.platform);
  const [est] = await establishChains(ports, [{ comps, label: chainLabel(comps.length) }]);
  if (!est!.ok) chainStop(est!, 'the Local chain');
  const first = (est as Extract<ChainOutcome, { ok: true }>).stats;
  realpathEqual(ports, local, 'the Local folder');
  let secs: (SecurityFact | null)[];
  try {
    secs = await ports.security(comps);
  } catch (e) {
    return unavailable(`the probe of the owners and access lists failed (${codeOf(e)})`);
  }
  if (secs.length !== comps.length) return unavailable('the probe did not report the owner and access list of every component of the Local chain');
  for (let i = 0; i < comps.length; i++) {
    const label = i === comps.length - 1 ? 'Local' : i === 0 ? 'the drive root' : `ancestor ${i}`;
    const sec = secs[i] ?? null;
    if (sec === null || sec.sddl === null) return unavailable(`${label}: the owner and access list could not be read`);
    if (sec.token === null) return unavailable('the token could not be read');
    if (sec.token.elevated) return failCheck('the token is elevated: run from a normal (not elevated) window');
    if (sec.token.userSid !== s.token!.userSid) return failCheck('the probe reported a different user than at the start (contradictory evidence)');
    const ctx = { token: sec.token };
    const owner = ancestorOwnerClass(sec.sddl, ctx);
    if (ownerClassAllowed(owner) !== 'allowed') return failCheck(`${label}: owner class ${owner} is outside the accepted owner set (current user, SYSTEM, Administrators, TrustedInstaller) or unknown`);
    const g9 = evaluateAncestorRights(sec.sddl, ctx);
    if (g9.verdict !== 'PASS') return failCheck(`${label}: G9 ${g9.verdict}`);
  }
  for (let i = 0; i < comps.length; i++) {
    const again = lstatOrStop(ports, comps[i]!, 'a component of the Local chain');
    if (again.kind !== 'dir' || !sameIdentity(again.identity, first[i]!.identity)) return failCheck('a component of the Local chain changed during verification (contradictory evidence)');
  }
  s.local = local;
  s.localChain = comps.map((c, i) => ({ path: c, identity: first[i]!.identity }));
  return ['Local sources (LOCALAPPDATA and the known-folder API): agree', `Local chain: ${comps.length} components, each a plain directory by both detections (probe attributes, then lstat, root to leaf)`, 'Local real path: equal to its lexical path', `owners: in the accepted set on all ${comps.length} components`, `G9: PASS on all ${comps.length} components`, 'identity continuity during verification: unchanged'];
}

async function r13(ports: RecoveryPorts, s: State): Promise<string[]> {
  const names = await guardedList(ports, s, 'local');
  const candidates = names.filter((n) => isCandidate(n));
  const expected = s.hist!.container.name;
  const present = candidates.includes(expected);
  const unexpected = candidates.filter((n) => n !== expected).length;
  const facts = [`fixture-prefix entries in Local (br-s3-*, case-insensitive): ${candidates.length} (expected exactly 1)`, `the retained container (ledger name, exact case): ${present ? 'present' : 'ABSENT'}`, `unexpected entries: ${unexpected} (never followed, inspected or adopted)`];
  if (candidates.length !== 1 || !present) throw new CheckStop('FAIL', `the Local inventory is not exactly the retained container (${facts.join('; ')})`);
  s.container = { path: path.win32.join(s.local!, expected), identity: s.hist!.container.identity };
  return facts;
}

/** R1-4 and R1-6: a helper-created private folder, against its creation-bound ledger identity. */
async function verifyPrivate(ports: RecoveryPorts, s: State, which: 'container' | 'base'): Promise<string[]> {
  const chain = which === 'container' ? [...s.localChain, s.container!] : [...s.localChain, s.container!, s.base!];
  const what = which === 'container' ? 'the run container' : 'the W10 base';
  const [est] = await establishChains(ports, [{ comps: chain.map((c) => c.path), prior: chain.map((c) => c.identity), label: chainLabel(s.localChain.length) }]);
  if (!est!.ok) {
    if (est!.at === chain.length - 1 && /identity changed/.test(est!.reason)) failCheck(`${what}: identity DIFFERENT from the ledger's creation-bound identity (not the object the helper created)`);
    chainStop(est!, what);
  }
  const target = chain.at(-1)!;
  realpathEqual(ports, target.path, what);
  const sec = await securityOf(ports, s, target.path, what);
  const a = evaluateContractA(sec.sddl, { token: sec.token });
  if (a.owner !== 'CURRENT_USER') failCheck(`${what}: owner is not the current user (${a.owner})`);
  if (a.outcome !== 'MET') failCheck(`${what}: not the private descriptor (contract A ${a.outcome})`);
  unchanged(ports, target, what);
  return [`${what}: identity EQUAL to the ledger's creation-bound identity (helper result)`, 'type: plain directory by both detections (probe attributes, lstat)', 'real path: equal to its lexical path', 'owner: current user', 'descriptor: private (contract A MET: protected, exactly the user, SYSTEM and Administrators)', 'identity continuity during the check: unchanged'];
}

async function r15(ports: RecoveryPorts, s: State): Promise<string[]> {
  const names = await guardedList(ports, s, 'container');
  const expected = s.hist!.base.name;
  const present = names.includes(expected);
  const facts = [`entries in the run container: ${names.length} (expected exactly 1)`, `the W10 base (ledger name): ${present ? 'present' : 'ABSENT'}`, `unexpected entries: ${names.filter((n) => n !== expected).length} (never followed, inspected or adopted)`];
  if (names.length !== 1 || !present) throw new CheckStop('FAIL', `the run container does not hold exactly the W10 base (${facts.join('; ')})`);
  s.base = { path: path.win32.join(s.container!.path, expected), identity: s.hist!.base.identity };
  return facts;
}

async function r17(ports: RecoveryPorts, s: State, listing: BaseListingAuthorization | null): Promise<string[]> {
  if (!baseListingIssued(listing)) throw new Error('R1-7 reached without the base listing authorization'); // unreachable: the caller skips it
  const names = await guardedList(ports, s, 'base');
  const present = names.includes(HISTORICAL.object);
  const facts = [`entries in the W10 base: ${names.length} (expected exactly 1)`, `w10e: ${present ? 'present' : 'ABSENT'}`, `unexpected entries: ${names.filter((n) => n !== HISTORICAL.object).length} (never followed, inspected or adopted)`, 'listing: one non-recursive listing of the base only; w10e itself is never listed'];
  if (names.length !== 1 || !present) throw new CheckStop('FAIL', `the W10 base does not hold exactly w10e (${facts.slice(0, 3).join('; ')})`);
  s.object = { path: path.win32.join(s.base!.path, HISTORICAL.object), identity: s.hist!.object.identity };
  return facts;
}

async function r18(ports: RecoveryPorts, s: State): Promise<string[]> {
  const chain = [...s.localChain, s.container!, s.base!, s.object!];
  const [est] = await establishChains(ports, [{ comps: chain.map((c) => c.path), prior: chain.map((c) => c.identity), label: chainLabel(s.localChain.length) }]);
  if (!est!.ok) {
    if (est!.at === chain.length - 1 && /identity changed/.test(est!.reason)) failCheck('w10e: identity DIFFERENT from the identity observed at registration');
    chainStop(est!, 'w10e');
  }
  return ['w10e: plain directory by both detections (probe attributes, then lstat; no reparse point)', 'w10e: identity EQUAL to the identity Node observed at registration (continuity since registration)', 'provenance: NOT established (registration was an observation; the helper bound no identity; F-3F4C-9 leaves no timing evidence)', 'real path: not resolved (resolving would open w10e; the base above it was resolved in R1-6)'];
}

async function r19(ports: RecoveryPorts, s: State): Promise<string[]> {
  const sec = await securityOf(ports, s, s.object!.path, 'w10e');
  const p = parseSddl(sec.sddl);
  if (!p.ok) return failCheck('w10e: the security descriptor was refused by the strict parser');
  const sd = p.sd;
  const a = evaluateContractA(sec.sddl, { token: sec.token });
  if (sd.owner === null || a.owner !== 'CURRENT_USER') failCheck(`w10e: owner is not the current user (${a.owner})`);
  if (sd.dacl === null) failCheck('w10e: no DACL in the security descriptor');
  const d = sd.dacl!;
  if (d.nullDacl) failCheck('w10e: NULL DACL (not the expected empty DACL)');
  if (d.aces.length !== 0) failCheck(`w10e: the DACL has ${d.aces.length} entr${d.aces.length === 1 ? 'y' : 'ies'} (expected none)`);
  if (!d.protected) failCheck('w10e: the DACL is not protected');
  if (d.autoInheritReq) failCheck('w10e: unexpected DACL control flag (auto-inherit required)');
  if (a.outcome !== 'NOT_MET' || a.confidentiality !== 'PRIVATE' || a.usability !== 'NOT_USABLE') failCheck('w10e: the evaluator does not agree with the Run 2 read-back (NOT_MET, PRIVATE, NOT_USABLE)');
  unchanged(ports, s.object!, 'w10e');
  return ['owner: current user', 'DACL: present, not null, protected, 0 entries', `auto-inherited flag: ${d.autoInherited ? 'set (as the helper applies)' : 'NOT set (the helper applies it; reported for review, not a stop)'}`, 'evaluator: contract A NOT_MET, confidentiality PRIVATE, usability NOT_USABLE (equal to the Run 2 read-back)', 'identity continuity during the check: unchanged', 'directory emptiness: NOT established (w10e is never listed; an empty DACL is not an empty directory)'];
}

// ---------------------------------------------------------------- the run

function skippedAll(results: CheckResult[], from: number, reason: string): void {
  for (let i = from; i < CHECKS.length; i++) {
    const c = CHECKS[i]!;
    results.push({ id: c.id, title: c.title, evidence: c.evidence, status: 'SKIPPED', facts: [], reason });
  }
}

export interface DiagnosticInput {
  evidenceDir: string;
  mode: Mode;
  /** The RC-3 base listing capability (gate.ts); null when not authorized. */
  listing: BaseListingAuthorization | null;
}

/**
 * Runs E0 and R1-1 to R1-9 in order; stops at the first check that does not
 * pass. Never throws: an unexpected exception is an ERROR result reported
 * by its code only.
 */
export async function runDiagnostic(ports: RecoveryPorts, input: DiagnosticInput): Promise<DiagnosticResult> {
  const s: State = { token: null, hist: null, local: null, localChain: [], container: null, base: null, object: null, listed: [] };
  const results: CheckResult[] = [];
  let gap = false;
  let stoppedAt: CheckId | null = null;
  const authorized = baseListingIssued(input.listing);
  const steps: Record<CheckId, () => Promise<string[]>> = {
    E0: () => e0(ports, s),
    'R1-1': async () => {
      const r = await r11(ports, s, input.evidenceDir);
      gap = r.gap;
      return r.facts;
    },
    'R1-2': () => r12(ports, s),
    'R1-3': () => r13(ports, s),
    'R1-4': () => verifyPrivate(ports, s, 'container'),
    'R1-5': () => r15(ports, s),
    'R1-6': () => verifyPrivate(ports, s, 'base'),
    'R1-7': () => r17(ports, s, input.listing),
    'R1-8': () => r18(ports, s),
    'R1-9': () => r19(ports, s),
  };
  for (let i = 0; i < CHECKS.length; i++) {
    const c = CHECKS[i]!;
    if (input.mode === 'evidence-only' && i >= 2) {
      skippedAll(results, i, 'not run: --evidence-only reads the historical evidence only (no present observation)');
      break;
    }
    if (c.id === 'R1-7' && !authorized) {
      results.push({ id: c.id, title: c.title, evidence: c.evidence, status: 'SKIPPED', facts: [], reason: 'not authorized: the exceptional base listing needs --authorize-base-listing (RC-3)' });
      skippedAll(results, i + 1, 'not run: depends on R1-7 (the base was not listed, so nothing beneath it is inspected)');
      break;
    }
    try {
      const facts = await steps[c.id]();
      results.push({ id: c.id, title: c.title, evidence: c.evidence, status: 'PASS', facts, reason: null });
    } catch (e) {
      stoppedAt = c.id;
      if (e instanceof CheckStop) results.push({ id: c.id, title: c.title, evidence: c.evidence, status: e.status, facts: [], reason: e.message });
      else results.push({ id: c.id, title: c.title, evidence: c.evidence, status: 'ERROR', facts: [], reason: `unexpected error (${codeOf(e)}); details withheld` });
      skippedAll(results, i + 1, `not run: stopped at ${c.id} (dependent checks never run after a stop)`);
      break;
    }
  }
  const statuses = results.map((r) => r.status);
  const completion: Completion = statuses.includes('ERROR') ? 'ERROR' : statuses.includes('FAIL') ? 'FAILED' : statuses.includes('UNAVAILABLE') ? 'UNAVAILABLE' : statuses.includes('SKIPPED') ? 'PARTIAL_NOT_AUTHORIZED' : gap ? 'COMPLETE_WITH_EVIDENCE_GAP' : 'COMPLETE';
  const secrets: string[] = [];
  if (s.hist !== null) {
    for (const x of [s.hist.container, s.hist.base]) secrets.push(x.name);
    for (const id of [s.hist.container.identity, s.hist.base.identity, s.hist.object.identity]) secrets.push(id.dev.toString(), id.ino.toString(), ...(id.birth !== null ? [id.birth.toString()] : []));
  }
  if (s.token !== null) secrets.push(s.token.userSid);
  return { checks: results, completion, exitCode: EXIT[completion], listed: s.listed, stoppedAt, secrets };
}

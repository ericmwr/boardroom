/**
 * Design R of the S3 native fixtures (Assignment 005B.3F.2; D-2 approved by
 * Eric; plan docs/milestones/005B.3F.1A-fixture-relocation-and-authorization-plan.md
 * sections 1.3 and 1.4).
 *
 *   %LOCALAPPDATA%\br-s3-<24 random>              the run container (one per
 *                                                 stage C or D run, private)
 *   %LOCALAPPDATA%\br-s3-<24>\b-<24 random>       one case base per case
 *                                                 (private)
 *   %LOCALAPPDATA%\br-s3-<24>\b-<24>\<name>       helper rows (as before)
 *
 * Steps, each refusing on any doubt and creating nothing until every
 * earlier step passed:
 *
 *   1. resolveLocal: the Local application data folder from two
 *      independent sources (the environment's LOCALAPPDATA and the
 *      known-folder API, never one of them alone); they must name the same
 *      folder (source disagreement refuses).
 *   2. verifyLocalParent: the whole real chain from the drive root down to
 *      Local by facts, parent first (A-027-01, the A-019-01 invariant):
 *      one probe run for every component (the probe never inspects below a
 *      component it could not establish as a plain directory), then Node
 *      lstat root to leaf (each component only after its parent passed
 *      both detections; the first failure stops), then the real path of
 *      Local (only after every component passed), then a normal
 *      non-elevated token, G9 on every component, every owner in the
 *      accepted set (current user, SYSTEM, Administrators,
 *      TrustedInstaller; A-3A-1), G10 on Local (g10.ts), and every identity
 *      unchanged after the probe (contradictory evidence refuses).
 *   3. createRunContainer: intent recorded first; one exclusive creation by
 *      the pinned test-variant helper with the PRIVATE descriptor (the only
 *      descriptor this module can ask for: there is no parameter); the raw
 *      exchange is judged with the shared protocol rules
 *      (validatePrivateCreation, A-027-03: ready line of the started
 *      process, clean exchange, exit 0, createdContradiction, the
 *      authorized ancestor chain); only then, beneath a re-established
 *      parent, is the target observed, and only an identity equal to the
 *      helper's registers the container with provenance `created`; then
 *      both detections, real path, owner and contract A are verified before
 *      anything is created inside. A name collision, an interrupted
 *      creation, an unverifiable, unclean or contradictory result, or a
 *      replaced identity registers nothing as created and authorizes no
 *      removal; whatever is present is preserved and reported.
 *   4. createCaseBase: the same for each case base inside the container,
 *      after the container and its chain are re-observed unchanged
 *      (identity replacement before base creation refuses).
 *   5. cleanupContainer: last, only when every process of the run was
 *      positively confirmed ended (A-027-04, decided by the runner) and
 *      every base in it was removed, the chain and the container
 *      re-established parent first (one probe, then lstat with the
 *      recorded identities), by exactly one non-recursive rmdir; an unknown
 *      child keeps it (ENOTEMPTY).
 *   6. Read-only listings (A-027-02): the fixture inventory
 *      (guardedInventory) and this run's own container (listOwnContainer)
 *      are listed only after the same parent-first establishment, never
 *      after a boundary failure, and an unavailable listing stays
 *      unavailable (never an empty list).
 *
 * Nothing here adopts, reuses or removes a pre-existing container, lists a
 * folder to decide what to remove, changes a permission or attribute, or
 * falls back to %TEMP%. Every operating-system access goes through injected
 * ports, so the cloud simulations (test/s3/s30 to s32) drive this exact
 * logic; only the native runner supplies Windows ports (native-env.ts).
 */
import { ancestorOwnerClass, evaluateAncestorRights, evaluateContractA, evaluateContractD, ownerClassAllowed } from '../../../src/readiness/sddl.ts';
import { createdContradiction, type HelperReady, type HelperResult, readyContradiction } from '../../../src/workroot/helper-protocol.ts';
import { fixtureLocalOk } from '../../../src/workroot/helper-native.ts';
import { type AncestorIdentity, ancestorsEqual } from '../../../src/workroot/journal-schema.ts';
import { isCandidate, lexicallyProhibited, locationSeparation, type Separation } from './legacy-names.ts';
import { api, type AttributeFact, BASE_PREFIX, BASE_SUFFIX, type BoundaryPorts, CASE_BASE_PREFIX, codeOf, componentsOf, FixtureBase, fold, type Identity, identityFromFileIdentity, identityText, lexicallyPlain, type Ledger, NO_LEDGER, type Provenance, type Refusal, sameIdentity, type SecurityFact, type StatFact, type VerifiedParent } from './boundary.ts';
import { evaluateCreationRights } from './g10.ts';

// ---------------------------------------------------------------- ports

/**
 * What one private creation by the test-variant helper reported: the raw
 * exchange of one direct helper run (native-env.ts runHelperDirect), never a
 * pre-digested verdict. container.ts never chooses the descriptor, and
 * judges the exchange itself with the shared protocol rules
 * (`validatePrivateCreation`, A-027-03) before anything counts as creation
 * evidence.
 */
export interface PrivateCreation {
  /** The helper process was started (false: blocked or missing; nothing can have been created by it). */
  started: boolean;
  /** Why it was not started (application control, antivirus, missing). */
  blocked: string | null;
  /** The process ID of the process the wrapper started (null when none). */
  pid: number | null;
  /** The parsed ready line (the wrapper session already applied readyContradiction with its spawn window). */
  ready: HelperReady | null;
  /** The helper's complete, well-formed result line; null when no complete result was observed. */
  result: HelperResult | null;
  /** Raw protocol trouble (no line, malformed line, timeout, go not delivered). */
  violation: string | null;
  /** The observed exit code; null when the exit was never observed. */
  exitCode: number | null;
  /** 'clean' when both output streams ended cleanly after the exit, else the trouble. */
  completion: string;
}

/**
 * A-027-03: the shared protocol consistency rules applied to one fixture
 * creation (container or case base) before its result may serve as
 * creation evidence: a ready line from the process the wrapper started
 * (readyContradiction: variant, version, process ID; the spawn window is
 * enforced inside the wrapper session), a complete and clean exchange
 * (no violation, exit 0 observed, both streams ended cleanly), and for a
 * `created` result the helper's own evidence (createdContradiction: one
 * volume, no duplicated ancestor, no child equal to an ancestor, a folder
 * not older than the helper, contract A of the reported descriptor when
 * it says ok) plus the ancestor chain exactly as authorized (count, order,
 * identities; ancestorsEqual). Fixture setup always runs the helper
 * without a fault; fault-injected helper rows (stage C/D cases) judge
 * their own runs and never go through this path. `problem` non-null means
 * the result is not creation evidence: nothing is registered as created,
 * and whatever is present is preserved and reported.
 */
export function validatePrivateCreation(run: PrivateCreation, authorized: readonly AncestorIdentity[]): { result: HelperResult | null; problem: string | null } {
  if (!run.started) return { result: null, problem: run.blocked ?? 'not started' };
  const problems: string[] = [];
  if (run.ready === null) problems.push('no valid ready line');
  else {
    const rc = readyContradiction(run.ready, { variant: 'test', spawnedPid: run.pid, spawnCalledMs: Number.NEGATIVE_INFINITY, readyReceivedMs: Number.POSITIVE_INFINITY });
    if (rc !== null) problems.push(`ready: ${rc}`);
  }
  if (run.violation !== null) problems.push(run.violation);
  if (run.exitCode !== 0) problems.push(run.exitCode === null ? 'exit not observed' : `exit ${String(run.exitCode)}`);
  if (run.completion !== 'clean') problems.push(`streams ${run.completion}`);
  const r = run.result;
  if (r !== null && r.outcome === 'created') {
    if (run.ready !== null) {
      const cc = createdContradiction(run.ready, r);
      if (cc !== null) problems.push(`contradictory evidence: ${cc}`);
    }
    if (!ancestorsEqual(r.ancestorIdentities, authorized)) problems.push('contradictory evidence: the reported ancestor chain is not the authorized chain (count, order or identity)');
  }
  return { result: r, problem: problems.length === 0 ? null : problems.join('; ') };
}

export interface ContainerPorts extends BoundaryPorts {
  /**
   * The Local folder from an independent source (Windows: the known-folder
   * API through Windows PowerShell's [Environment]::GetFolderPath, which
   * does not read LOCALAPPDATA); null when it cannot be read.
   */
  knownLocal(): Promise<string | null>;
  /**
   * One exclusive creation of `target` by the pinned test-variant helper
   * with the private descriptor, authorized with `chain` (the identities of
   * every component from the drive root down to the target's parent, in
   * the protocol's form, ancestorIdentities). Reports the raw exchange.
   */
  createPrivate(target: string, chain: readonly AncestorIdentity[]): Promise<PrivateCreation>;
}

// ---------------------------------------------------------------- 1. the Local folder

/** 005B.3F.2: the run container's random part, exactly 24 of [A-Za-z0-9_-] (144 bits); the same for case bases. */
export const RANDOM_PART = BASE_SUFFIX;

export function containerNameOk(name: string): boolean {
  return name.startsWith(BASE_PREFIX) && RANDOM_PART.test(name.slice(BASE_PREFIX.length));
}
export function caseBaseNameOk(name: string): boolean {
  return name.startsWith(CASE_BASE_PREFIX) && RANDOM_PART.test(name.slice(CASE_BASE_PREFIX.length));
}

/**
 * Step 1: both sources present, plain, and naming the same folder. On
 * Windows the native helper repeats this check itself (the known-folder API
 * against the LOCALAPPDATA the wrapper passes), so a wrong answer here can
 * only refuse, never redirect a creation.
 */
export function resolveLocal(env: string | undefined, known: string | null, platform: 'win32' | 'posix'): { ok: true; local: string } | Refusal {
  if (env === undefined || env === '') return { ok: false, reason: 'LOCALAPPDATA is not set' };
  if (known === null || known === '') return { ok: false, reason: 'the known-folder source of the Local folder could not be read' };
  const plain = (x: string): boolean => (platform === 'win32' ? fixtureLocalOk(x) : lexicallyPlain(x, { platform }) && x !== '/');
  if (!plain(env)) return { ok: false, reason: 'LOCALAPPDATA is not a plain absolute folder path' };
  if (!plain(known)) return { ok: false, reason: 'the known-folder Local path is not a plain absolute folder path' };
  if (fold({ platform }, env) !== fold({ platform }, known) || env.length !== known.length) return { ok: false, reason: 'the two sources of the Local folder disagree (LOCALAPPDATA versus the known-folder API); nothing is created' };
  return { ok: true, local: env };
}

export interface LocalVerification {
  local: VerifiedParent;
  /** Per component, root first: owner class, G9, and for Local G10 (labels only; no SID). */
  facts: { component: string; owner: string; g9: string; g10?: string }[];
}

/** The protocol form (volume serial, file ID) of Node identities, root first (the helper's authorization frame). */
export function ancestorIdentitiesOf(chain: readonly Identity[]): AncestorIdentity[] {
  return chain.map((i) => ({ volumeSerial: i.dev.toString(16), fileId: i.ino.toString(16) }));
}

const plainDir = (a: AttributeFact | null | undefined): boolean => a !== null && a !== undefined && a.directory && !a.reparsePoint;

/** One chain to establish: its components root first, and (optionally) the identities recorded for them earlier. */
export interface ChainRequest {
  comps: readonly string[];
  /** Identity continuity: the identity each component had when it was last established (null entries: none recorded). */
  prior?: readonly (Identity | null)[];
  /** Words for a component in a refusal (root first). */
  label?: (i: number, n: number) => string;
}

export type ChainOutcome = { ok: true; stats: StatFact[] } | (Refusal & { at: number });

/**
 * A-027-01 (the A-019-01 invariant, fs-guard.ts design): nothing beneath a
 * component is inspected until that component has passed both detections.
 *   1. One probe run for every requested chain together (the probe itself
 *      reads attributes root to leaf and never inspects a child of a node it
 *      could not establish as a plain directory; one PowerShell process,
 *      however many chains). Every component must be reported as a plain
 *      directory (no reparse point of any type); a missing, malformed or
 *      short answer refuses, and Node then inspects nothing in that chain.
 *   2. Node lstat root to leaf, each component only after its parent passed
 *      both detections; the first failure stops the chain (nothing beneath
 *      it is touched). Kind must be a directory, and the identity must equal
 *      the prior one where one was recorded (replacement refuses).
 * Nothing is resolved (realpath), listed or opened here; callers do that
 * only after the component itself passed.
 */
export async function establishChains(ports: Pick<BoundaryPorts, 'lstat' | 'attributes'>, reqs: readonly ChainRequest[]): Promise<ChainOutcome[]> {
  const all = reqs.flatMap((r) => r.comps);
  let attrs: (AttributeFact | null)[];
  try {
    attrs = all.length === 0 ? [] : await ports.attributes(all);
  } catch (e) {
    const why = `the probe failed (${e instanceof Error ? e.message : String(e)})`;
    return reqs.map(() => ({ ok: false, reason: why, at: 0 }));
  }
  if (!Array.isArray(attrs) || attrs.length !== all.length) return reqs.map(() => ({ ok: false, reason: 'the probe answer is incomplete or malformed (second detection missing)', at: 0 }));
  let offset = 0;
  return reqs.map((r): ChainOutcome => {
    const mine = attrs.slice(offset, offset + r.comps.length);
    offset += r.comps.length;
    const label = r.label ?? ((i: number, n: number) => (i === n - 1 ? 'the folder' : i === 0 ? 'the drive root' : `ancestor ${i}`));
    for (let i = 0; i < r.comps.length; i++) {
      if (!plainDir(mine[i])) return { ok: false, reason: `the probe did not confirm ${label(i, r.comps.length)} as a plain directory (second detection${mine[i] === null || mine[i] === undefined ? ': no answer' : mine[i]!.reparsePoint ? ': reparse point' : ': not a directory'}); nothing beneath it is inspected`, at: i };
    }
    const stats: StatFact[] = [];
    for (let i = 0; i < r.comps.length; i++) {
      let st: StatFact;
      try {
        st = ports.lstat(r.comps[i]!);
      } catch (e) {
        return { ok: false, reason: `${label(i, r.comps.length)} cannot be inspected (${codeOf(e)}); nothing beneath it is inspected`, at: i };
      }
      if (st.kind !== 'dir') return { ok: false, reason: `${label(i, r.comps.length)} is not a plain directory by lstat (${st.kind}); nothing beneath it is inspected`, at: i };
      const want = r.prior?.[i] ?? null;
      if (r.prior !== undefined && (want === null || !sameIdentity(st.identity, want))) return { ok: false, reason: `${label(i, r.comps.length)} is not the object established before (identity changed); nothing beneath it is inspected`, at: i };
      stats.push(st);
    }
    return { ok: true, stats };
  });
}

const localLabel = (i: number, n: number): string => (i === n - 1 ? 'Local' : i === 0 ? 'the drive root' : `ancestor ${i}`);

/**
 * Step 2: the real parent chain, by facts. Order (A-027-01): both sources
 * of Local (no file system), then both detections parent first
 * (establishChains), then the real path of Local (only after every
 * component passed), then the owner and access list of every component,
 * then identity continuity.
 */
export async function verifyLocalParent(ports: ContainerPorts): Promise<{ ok: true; v: LocalVerification } | Refusal> {
  const r = resolveLocal(ports.env('LOCALAPPDATA'), await ports.knownLocal(), ports.platform);
  if (!r.ok) return r;
  const local = r.local;
  if (!lexicallyPlain(local, ports) || local === api(ports).parse(local).root) return { ok: false, reason: 'the Local folder is not a plain absolute path' };
  const comps = componentsOf(local, ports.platform);
  const [est] = await establishChains(ports, [{ comps, label: localLabel }]);
  if (!est!.ok) return { ok: false, reason: `the Local chain: ${est!.reason}` };
  const first = est!.stats;
  let real: string;
  try {
    real = ports.realpath(local);
  } catch (e) {
    return { ok: false, reason: `the Local folder cannot be resolved (${codeOf(e)})` };
  }
  if (fold(ports, real) !== fold(ports, local)) return { ok: false, reason: 'the Local folder is reached through a link, junction, subst drive or short name' };
  let secs: (SecurityFact | null)[];
  try {
    secs = await ports.security(comps);
  } catch (e) {
    return { ok: false, reason: `the probe of the owners and access lists failed (${e instanceof Error ? e.message : String(e)})` };
  }
  if (secs.length !== comps.length) return { ok: false, reason: 'the probe did not report the owner and access list of every component of the Local chain' };
  const facts: LocalVerification['facts'] = [];
  for (let i = 0; i < comps.length; i++) {
    const sec: SecurityFact | null = secs[i] ?? null;
    const label = i === comps.length - 1 ? 'Local' : i === 0 ? 'drive root' : `ancestor ${i}`;
    if (sec === null || sec.sddl === null) return { ok: false, reason: `the owner and access list of ${label} could not be read` };
    if (sec.token === null) return { ok: false, reason: 'the token could not be read' };
    if (sec.token.elevated) return { ok: false, reason: 'the token is elevated: run from a normal (not elevated) window' };
    const ctx = { token: sec.token };
    const owner = ancestorOwnerClass(sec.sddl, ctx);
    const allowed = ownerClassAllowed(owner);
    if (allowed !== 'allowed') return { ok: false, reason: `${label}: owner ${owner} is ${allowed === 'unknown' ? 'unknown' : 'outside the accepted owner set (current user, SYSTEM, Administrators, TrustedInstaller)'}` };
    const g9 = evaluateAncestorRights(sec.sddl, ctx);
    if (g9.verdict !== 'PASS') return { ok: false, reason: `${label}: G9 ${g9.verdict} (${g9.findings.join(' ')})` };
    const f: LocalVerification['facts'][number] = { component: label, owner, g9: g9.verdict };
    if (i === comps.length - 1) {
      const g10 = evaluateCreationRights(sec.sddl, ctx);
      if (g10.verdict !== 'PASS') return { ok: false, reason: `Local: G10 ${g10.verdict} (${g10.findings.join(' ')})` };
      f.g10 = g10.verdict;
    }
    facts.push(f);
  }
  // Contradictory evidence: every identity must still be the one observed before the probe (root to leaf, stops at the first change).
  for (let i = 0; i < comps.length; i++) {
    let again: StatFact;
    try {
      again = ports.lstat(comps[i]!);
    } catch (e) {
      return { ok: false, reason: `a component of the Local chain vanished during verification (${codeOf(e)})` };
    }
    if (again.kind !== 'dir' || !sameIdentity(again.identity, first[i]!.identity)) return { ok: false, reason: 'a component of the Local chain changed during verification (contradictory evidence)' };
  }
  const self = first[first.length - 1]!;
  const lastSec = secs[comps.length - 1]!;
  const d = evaluateContractD(lastSec.sddl, { token: lastSec.token });
  const privacy = d.privacy === 'PRIVATE' ? 'private' : d.privacy === 'NOT_PRIVATE' ? 'not-private' : 'uncertain';
  return { ok: true, v: { local: { path: local, identity: self.identity, privacy, chain: comps.slice(0, -1).map((c, i) => ({ path: c, identity: first[i]!.identity })) }, facts } };
}

// ---------------------------------------------------------------- path length (V3 / HP_MAX_PATH)

/** The approved work-root limit (ADR-007 V3; HP_MAX_PATH in helper-pure.h). Never raised here. */
export const MAX_TARGET_UNITS = 100;
/** `\br-s3-` + 24 */
export const CONTAINER_UNITS = 1 + BASE_PREFIX.length + 24;
/** `\b-` + 24 */
export const CASE_BASE_UNITS = 1 + CASE_BASE_PREFIX.length + 24;
/**
 * The longest helper target below a case base that any stage C or D case
 * uses (`w06m\w06` and `w07j\w07`: 8 units; 005B.3F.2 shortened the fixed
 * leaf names so the layout fits, see the implementation record section 6).
 */
export const LONGEST_CASE_TARGET = 8;

export interface LayoutLengths {
  local: number;
  container: number;
  base: number;
  longestTarget: number;
  fits: boolean;
  /** The longest Local this layout can serve. */
  maxLocal: number;
}

/** UTF-16 units of every fixture target under a Local of `localUnits` units. */
export function layoutLengths(localUnits: number, longest: number = LONGEST_CASE_TARGET): LayoutLengths {
  const container = localUnits + CONTAINER_UNITS;
  const base = container + CASE_BASE_UNITS;
  const longestTarget = base + 1 + longest;
  return { local: localUnits, container, base, longestTarget, fits: longestTarget <= MAX_TARGET_UNITS, maxLocal: MAX_TARGET_UNITS - CONTAINER_UNITS - CASE_BASE_UNITS - 1 - longest };
}

// ---------------------------------------------------------------- 3. the run container

/** The run container: a VerifiedParent of its case bases, with its provenance. */
export interface RunContainer extends VerifiedParent {
  name: string;
  provenance: Provenance;
  /** What the provenance rests on. */
  basis: string;
}

/** A creation that left something whose provenance is not `created` (never removed; reported). */
export interface Unproven {
  name: string;
  path: string;
  provenance: Exclude<Provenance, 'created'>;
  reason: string;
}

export type ContainerCreation =
  | { ok: true; container: RunContainer }
  /** `created`: a container this run did create (provenance created, empty) that then failed verification; clean it up. `unproven`: something at the name without proof. */
  | (Refusal & { created: RunContainer | null; unproven: Unproven | null; harness: boolean });

/**
 * Re-observes a parent and its chain by lstat, root to leaf, stopping at the
 * first difference (identities unchanged, plain directories). This is
 * identity continuity only: every component was established by both
 * detections when it was first verified (A-027-01), and a replacement shows
 * as a changed identity or a link. Null when unchanged.
 */
export function parentChanged(ports: Pick<BoundaryPorts, 'lstat'>, parent: VerifiedParent, what: string): string | null {
  for (const c of [...parent.chain, { path: parent.path, identity: parent.identity }]) {
    let st: StatFact;
    try {
      st = ports.lstat(c.path);
    } catch (e) {
      return `${what} cannot be inspected (${codeOf(e)})`;
    }
    if (st.kind !== 'dir') return `${what} is no longer a plain directory`;
    if (!sameIdentity(st.identity, c.identity)) return `${what} identity changed`;
  }
  return null;
}

/** What is at a creation target, observed only beneath a re-established parent (A-027-01). */
type TargetLook =
  /** The parent (or its chain) could not be re-established by both detections: the target was not inspected at all. */
  | { kind: 'parent-unverified'; reason: string }
  | { kind: 'absent' }
  /** Something is there; `st` null when lstat failed with `code`. */
  | { kind: 'present'; st: StatFact | null; code: string | null; attr: AttributeFact | null };

/**
 * After a helper run: the chain and the parent again (identity continuity by
 * lstat, then both detections in one probe request for the chain, the
 * parent and the target), and only then the target's own lstat.
 */
async function observeTarget(ports: Pick<BoundaryPorts, 'lstat' | 'attributes'>, parent: VerifiedParent, target: string): Promise<TargetLook> {
  const changed = parentChanged(ports, parent, 'the parent or its chain');
  if (changed !== null) return { kind: 'parent-unverified', reason: changed };
  const upper = [...parent.chain.map((c) => c.path), parent.path];
  let attrs: (AttributeFact | null)[];
  try {
    attrs = await ports.attributes([...upper, target]);
  } catch (e) {
    return { kind: 'parent-unverified', reason: `the probe failed (${e instanceof Error ? e.message : String(e)})` };
  }
  if (!Array.isArray(attrs) || attrs.length !== upper.length + 1) return { kind: 'parent-unverified', reason: 'the probe answer is incomplete or malformed' };
  if (!upper.every((_, i) => plainDir(attrs[i]))) return { kind: 'parent-unverified', reason: 'the probe did not confirm the parent and its chain as plain directories' };
  try {
    return { kind: 'present', st: ports.lstat(target), code: null, attr: attrs[upper.length] ?? null };
  } catch (e) {
    const code = codeOf(e);
    return code === 'ENOENT' ? { kind: 'absent' } : { kind: 'present', st: null, code, attr: attrs[upper.length] ?? null };
  }
}

/**
 * One private creation of `name` under `parent`, registered only from the
 * helper's own complete, consistent result (A-027-03) and the target
 * re-observed beneath a re-established parent (A-027-01); shared by the
 * container and the bases.
 */
async function createPrivateChild(ports: ContainerPorts, parent: VerifiedParent, name: string, what: 'run container' | 'case base'): Promise<{ ok: true; path: string; identity: Identity } | (Refusal & { created: { path: string; identity: Identity } | null; unproven: Unproven | null; harness: boolean })> {
  const P = api(ports);
  const target = P.join(parent.path, name);
  const changed = parentChanged(ports, parent, what === 'run container' ? 'the Local chain' : 'the run container or its chain');
  if (changed !== null) return { ok: false, reason: `${what} not created: ${changed}`, created: null, unproven: null, harness: false };
  const authorized = ancestorIdentitiesOf([...parent.chain.map((c) => c.identity), parent.identity]);
  let run: PrivateCreation;
  try {
    run = await ports.createPrivate(target, authorized);
  } catch (e) {
    run = { started: true, blocked: null, pid: null, ready: null, result: null, violation: `the helper exchange failed (${e instanceof Error ? e.message : String(e)})`, exitCode: null, completion: 'unknown' };
  }
  const { result, problem } = validatePrivateCreation(run, authorized);
  const look = await observeTarget(ports, parent, target);
  // Whatever is (or may be) at the target without proof: preserved and reported, never removed.
  const unproven = (why: string, provenance: Exclude<Provenance, 'created'> = 'observed'): Unproven | null => {
    if (look.kind === 'parent-unverified') return { name, path: target, provenance: 'unknown', reason: `${why}; not inspected: ${look.reason}` };
    if (look.kind === 'absent') return null;
    return { name, path: target, provenance: look.st === null ? 'unknown' : provenance, reason: why };
  };
  const no = (reason: string, u: Unproven | null, harness = false) => ({ ok: false as const, reason, created: null, unproven: u, harness });
  if (!run.started) return no(`${what} not created: the helper could not be started (${problem ?? 'unknown'})`, unproven('present although the helper never started; not created by this run'), true);
  if (result === null) return no(`${what} creation interrupted: no complete helper result (${problem ?? 'no result'}); provenance unknown`, unproven('interrupted creation: no complete helper result; provenance unknown, never removed', 'unknown'));
  if (result.outcome === 'refused') return no(result.reason === 'exists' ? `${what} name collision (exists): a pre-existing folder is never used; nothing registered` : `${what} refused by the helper (${result.reason})`, unproven(`the helper refused (${result.reason}); not created by this run`));
  if (result.outcome === 'created-unverifiable') return no(`${what} created-unverifiable: no identity; never removed`, unproven('the helper reported created-unverifiable (no identity)'));
  if (problem !== null) return no(`${what}: the helper exchange was not clean or not consistent (${problem}); not creation evidence`, unproven(`helper result not trusted (${problem})`, 'unknown'));
  const id = identityFromFileIdentity(result.identity);
  if (id === null) return no(`${what}: the helper reported a non-canonical identity`, unproven('non-canonical helper identity'));
  if (look.kind === 'parent-unverified') return no(`${what}: the parent could not be re-established after the creation (${look.reason})`, unproven('the parent changed around the creation'));
  if (look.kind === 'absent' || look.st === null) return no(`${what} cannot be inspected after creation (${look.kind === 'absent' ? 'ENOENT' : look.code})`, unproven('cannot be inspected after creation', 'unknown'));
  if (look.st.kind !== 'dir' || !sameIdentity(look.st.identity, id)) return no(`${what} identity replacement: the object at the path is not the one the helper created`, unproven('identity differs from the helper result (replacement)'));
  const created = { path: target, identity: id };
  const kept = (reason: string) => ({ ok: false as const, reason, created, unproven: null, harness: false });
  if (result.verify !== 'ok') return kept(`${what}: the helper's verification failed (${result.verify})`);
  // Both detections on the target itself before it is resolved, its owner read, or anything created inside.
  if (!plainDir(look.attr)) return kept(`the probe did not confirm the ${what} as a plain directory`);
  let real: string;
  try {
    real = ports.realpath(target);
  } catch (e) {
    return kept(`${what} cannot be resolved (${codeOf(e)})`);
  }
  if (fold(ports, real) !== fold(ports, target)) return kept(`${what} resolves elsewhere`);
  let sec: SecurityFact | null | undefined;
  try {
    [sec] = await ports.security([target]);
  } catch {
    sec = null;
  }
  if (sec === null || sec === undefined || sec.token === null) return kept(`the owner of the ${what} could not be read`);
  const a = evaluateContractA(sec.sddl, { token: sec.token });
  if (a.owner !== 'CURRENT_USER') return kept(`the ${what} is not owned by the current user`);
  if (a.outcome !== 'MET') return kept(`the ${what} does not have the private descriptor (contract A ${a.outcome})`);
  try {
    const again = ports.lstat(target);
    if (again.kind !== 'dir' || !sameIdentity(again.identity, id)) return no(`the ${what} changed while it was verified`, { name, path: target, provenance: 'observed', reason: 'changed while it was verified' });
  } catch (e) {
    return no(`the ${what} vanished while it was verified (${codeOf(e)})`, null);
  }
  return { ok: true, path: target, identity: id };
}

/** Step 3: one fresh private run container. Intent first; registered only from the helper's own result. */
export async function createRunContainer(ports: ContainerPorts, local: VerifiedParent, ledger: Ledger = NO_LEDGER): Promise<ContainerCreation> {
  const suffix = ports.randomSuffix();
  if (!RANDOM_PART.test(suffix)) return { ok: false, reason: 'random container name has the wrong shape', created: null, unproven: null, harness: true };
  const name = `${BASE_PREFIX}${suffix}`;
  const lengths = layoutLengths(local.path.length);
  if (!lengths.fits) return { ok: false, reason: `the fixture layout does not fit the ${MAX_TARGET_UNITS}-unit limit under this Local folder (${lengths.local} units; longest target ${lengths.longestTarget}; at most ${lengths.maxLocal} supported); nothing created`, created: null, unproven: null, harness: false };
  ledger.append({ event: 'container-intent', container: name });
  const chain = [...local.chain, { path: local.path, identity: local.identity }];
  const r = await createPrivateChild(ports, local, name, 'run container');
  const mk = (path: string, identity: Identity, basis: string): RunContainer => ({ path, identity, chain, privacy: 'private', name, provenance: 'created', basis });
  if (!r.ok) {
    const created = r.created === null ? null : mk(r.created.path, r.created.identity, 'helper-result (verification after creation failed)');
    if (created !== null) ledger.append({ event: 'container-registered', container: name, identity: identityText(created.identity), provenance: 'created' });
    return { ok: false, reason: r.reason, created, unproven: r.unproven, harness: r.harness };
  }
  ledger.append({ event: 'container-registered', container: name, identity: identityText(r.identity), provenance: 'created' });
  return { ok: true, container: mk(r.path, r.identity, 'helper-result') };
}

// ---------------------------------------------------------------- 4. case bases

export type BaseCreation = { ok: true; base: FixtureBase } | (Refusal & { created: FixtureBase | null; unproven: Unproven | null; harness: boolean });

/** Step 4: one private case base inside this run's container (never in an unproven container). */
export async function createCaseBase(ports: ContainerPorts, container: RunContainer, ledger: Ledger = NO_LEDGER): Promise<BaseCreation> {
  if (container.provenance !== 'created') return { ok: false, reason: 'the run container is not proven created by this run; nothing is created in it', created: null, unproven: null, harness: false };
  const suffix = ports.randomSuffix();
  if (!RANDOM_PART.test(suffix)) return { ok: false, reason: 'random base name has the wrong shape', created: null, unproven: null, harness: true };
  const name = `${CASE_BASE_PREFIX}${suffix}`;
  ledger.append({ event: 'base-intent', base: name, container: container.name });
  const r = await createPrivateChild(ports, container, name, 'case base');
  const mk = (p: string, identity: Identity) => new FixtureBase({ path: p, identity, temp: container, privacy: 'private', ports, ledger });
  if (!r.ok) {
    const created = r.created === null ? null : mk(r.created.path, r.created.identity);
    if (created !== null) ledger.append({ event: 'base-registered', base: name, identity: identityText(created.identity) });
    return { ok: false, reason: r.reason, created, unproven: r.unproven, harness: r.harness };
  }
  ledger.append({ event: 'base-registered', base: name, identity: identityText(r.identity) });
  return { ok: true, base: mk(r.path, r.identity) };
}

// ---------------------------------------------------------------- 5. removal of the container

export interface ContainerRemovePorts {
  lstat: BoundaryPorts['lstat'];
  attributes: BoundaryPorts['attributes'];
  rmdir(p: string): void;
}

export interface ContainerCleanup {
  container: string;
  removed: boolean;
  /** Why it was left (null when removed). */
  reason: string | null;
  /** True when it was left because the Local chain or the container itself could not be re-established (nothing may be listed after that). */
  boundaryFailed: boolean;
}

/** The two preconditions of the container removal, decided by the runner from its own records. */
export interface ContainerRemovalGate {
  /**
   * A-027-04: every process of the run, at run level and in every case,
   * positively confirmed ended (never an empty account, never elapsed time);
   * null when settled, else why not.
   */
  processesUnsettled: string | null;
  /** Every case base it holds was removed by cleanupBase, and no unproven object was recorded inside it. */
  everyBaseRemoved: boolean;
}

/**
 * Step 5: the run container, last. Refuses (keeps it) unless it is proven
 * created by this run, every process was confirmed ended (A-027-04), every
 * base was removed, and the Local chain and the container are
 * re-established parent first with their recorded identities (A-027-01:
 * one probe for the chain and the container, then lstat root to leaf);
 * then exactly one non-recursive rmdir; an unknown child keeps it
 * (ENOTEMPTY).
 */
export async function cleanupContainer(c: RunContainer, io: ContainerRemovePorts, gate: ContainerRemovalGate, ledger: Ledger = NO_LEDGER): Promise<ContainerCleanup> {
  const done = (removed: boolean, reason: string | null, boundaryFailed = false): ContainerCleanup => {
    ledger.append({ event: 'container-cleanup', container: c.name, removed, reason: reason ?? 'removed' });
    return { container: c.name, removed, reason, boundaryFailed };
  };
  if (c.provenance !== 'created') return done(false, `not removed: not proven created by this run (${c.provenance}: ${c.basis})`);
  if (gate.processesUnsettled !== null) return done(false, `not removed: a process of this run was not confirmed ended (${gate.processesUnsettled}); the container is preserved`);
  if (!gate.everyBaseRemoved) return done(false, 'contains objects that were left in place; not removed');
  const all = [...c.chain, { path: c.path, identity: c.identity }];
  const [est] = await establishChains(io, [{ comps: all.map((x) => x.path), prior: all.map((x) => x.identity), label: (i, n) => (i === n - 1 ? 'the run container' : 'a component of the Local chain') }]);
  if (!est!.ok) return done(false, `${est!.reason}; not removed`, true);
  try {
    io.rmdir(c.path);
  } catch (e) {
    const code = codeOf(e);
    return done(false, code === 'ENOTEMPTY' ? 'not empty: it holds an entry this run did not create or could not remove; never listed or emptied' : code === 'EACCES' || code === 'EPERM' ? `removal refused (${code}); permissions and attributes are never changed to force it` : `removal failed (${code})`);
  }
  return done(true, null);
}

/** Ports of a read-only, guarded listing (A-027-02). */
export interface ListingPorts {
  lstat: BoundaryPorts['lstat'];
  attributes: BoundaryPorts['attributes'];
  readdir(p: string): string[];
}

/**
 * Reconciliation input at the case-base level (A-025-07 extended; A-027-02):
 * names inside this run's own container, listed only when the container is
 * proven created by this run, was not removed, its cleanup did not find the
 * boundary changed, and the Local chain and the container are re-established
 * parent first with their recorded identities (one probe, then lstat root to
 * leaf) immediately before the listing. Otherwise unavailable (never an
 * empty list); never for a container this run did not create.
 */
export async function listOwnContainer(c: RunContainer, ports: ListingPorts, cleanup: ContainerCleanup | null = null): Promise<{ status: 'collected'; names: string[] } | { status: 'unavailable'; reason: string } | { status: 'not-applicable' }> {
  if (c.provenance !== 'created') return { status: 'unavailable', reason: 'the run container is not proven created by this run; it is never listed' };
  if (cleanup !== null && cleanup.removed) return { status: 'not-applicable' };
  if (cleanup !== null && cleanup.boundaryFailed) return { status: 'unavailable', reason: `the run container's boundary could not be re-established at cleanup (${cleanup.reason ?? 'unknown'}); it is never listed` };
  const all = [...c.chain, { path: c.path, identity: c.identity }];
  const [est] = await establishChains(ports, [{ comps: all.map((x) => x.path), prior: all.map((x) => x.identity), label: (i, n) => (i === n - 1 ? 'the run container' : 'a component of the Local chain') }]);
  if (!est!.ok) return { status: 'unavailable', reason: `${est!.reason}; never listed` };
  try {
    return { status: 'collected', names: ports.readdir(c.path).sort() };
  } catch (e) {
    return { status: 'unavailable', reason: `listing failed (${codeOf(e)})` };
  }
}

// ---------------------------------------------------------------- read-only fixture inventory (A-027-02)

/** Ports of the read-only inventory of %LOCALAPPDATA%\br-s3-* and the legacy %TEMP%\br-s3-*. */
export interface InventoryPorts extends ListingPorts {
  platform: BoundaryPorts['platform'];
  env: BoundaryPorts['env'];
  tmpdir: BoundaryPorts['tmpdir'];
  realpath: BoundaryPorts['realpath'];
  knownLocal(): Promise<string | null>;
}

export type FolderListing = { status: 'collected'; names: string[] } | { status: 'unavailable'; reason: string };

/**
 * 005B.3F.3D.1 (A-030-01): establishment and canonicalization of one
 * listing folder, separated from its listing. After the folder and its
 * whole chain passed both detections parent first (already in `est`), its
 * real path is resolved and must equal its lexical path. Nothing beneath
 * the folder is touched here.
 */
function resolveListingFolder(ports: InventoryPorts, folder: string, est: ChainOutcome, what: string): { ok: true; real: string; stats: StatFact[] } | { ok: false; reason: string } {
  if (!est.ok) return { ok: false, reason: `${what}: ${est.reason}; never listed` };
  let real: string;
  try {
    real = ports.realpath(folder);
  } catch (e) {
    return { ok: false, reason: `${what} cannot be resolved (${codeOf(e)}); never listed` };
  }
  if (fold(ports, real) !== fold(ports, folder)) return { ok: false, reason: `${what} is reached through a link, junction, subst drive or short name; never listed` };
  return { ok: true, real, stats: est.stats };
}

/**
 * One read-only listing of a folder that was already established,
 * canonicalized and found eligible (A-030-01). Only fixture candidate
 * names are kept, selected without regard to case (F-3F3C-1, 005B.3F.3D:
 * it can only select more). Nothing beneath the folder is opened, resolved
 * or inspected: only the names the listing returns are used.
 * Listing is not permission to create or remove: G9, owner and privacy are
 * not required here (they gate creation, not accounting), so the known
 * %TEMP% G9 failure never blocks the legacy accounting by itself.
 */
function listEstablished(ports: InventoryPorts, folder: string, what: string): FolderListing {
  try {
    return { status: 'collected', names: ports.readdir(folder).filter((n) => isCandidate(n)).sort() };
  } catch (e) {
    return { status: 'unavailable', reason: `${what}: listing failed (${codeOf(e)})` };
  }
}

/** The guarded inventory's raw result: candidate names of both listings and the A-029-01 separation verdict (always separated when collected, since 005B.3F.3D.1). */
export type GuardedInventory = { status: 'collected'; local: string[]; legacy: string[]; separation: Separation } | { status: 'unavailable'; reason: string };

/**
 * The read-only fixture inventory: %LOCALAPPDATA%\br-s3-* (Local from both
 * sources, which must agree) and, as historical accounting, the legacy
 * %TEMP%\br-s3-* names. Any failure makes the whole inventory unavailable,
 * never empty. `priorLocal` (root first, Local last), when the run verified
 * Local earlier, adds identity continuity for the final inventory.
 *
 * Order (005B.3F.3D.1, A-030-01): nothing is listed before both locations
 * are established and shown to be separate.
 *   1. Lexical eligibility: %TEMP% equal to Local, or lexically inside a
 *      %LOCALAPPDATA%\br-s3-* (Design R) entry, refuses before anything is
 *      probed, inspected or listed (`lexicallyProhibited`).
 *   2. Both chains are established together (one probe run, then lstat
 *      root to leaf; both reparse detections; establishChains).
 *   3. Chain-identity separation (A-029-01) from those facts alone:
 *      complete identities, distinct folders, no alias or contradictory
 *      observation, %TEMP% not below a candidate entry of Local by
 *      identity. Refusal: unavailable, nothing resolved or listed.
 *   4. Canonicalization: each folder's real path, which must equal its
 *      lexical path; separation re-checked with the real paths.
 *   5. Only then: one listing of Local and one of %TEMP%.
 * A failed separation is never an empty or successful inventory: it is
 * unavailable (stages C and D refuse; stage E fails S3-W18).
 */
export async function guardedInventory(ports: InventoryPorts, priorLocal: readonly Identity[] | null = null): Promise<GuardedInventory> {
  let known: string | null;
  try {
    known = await ports.knownLocal();
  } catch {
    known = null;
  }
  const r = resolveLocal(ports.env('LOCALAPPDATA'), known, ports.platform);
  if (!r.ok) return { status: 'unavailable', reason: `Local folder: ${r.reason}` };
  const temp = ports.tmpdir();
  const P = api(ports);
  if (!lexicallyPlain(r.local, ports) || r.local === P.parse(r.local).root) return { status: 'unavailable', reason: 'Local folder: not a plain absolute path' };
  if (!lexicallyPlain(temp, ports) || temp === P.parse(temp).root) return { status: 'unavailable', reason: 'legacy %TEMP%: not a plain absolute path' };
  const prohibited = lexicallyProhibited(ports.platform, r.local, temp);
  if (prohibited !== null) return { status: 'unavailable', reason: `legacy %TEMP%: ${prohibited}; nothing was inspected or listed` };
  const localComps = componentsOf(r.local, ports.platform);
  if (priorLocal !== null && priorLocal.length !== localComps.length) return { status: 'unavailable', reason: 'Local folder: the chain differs from the one verified earlier in this run' };
  const tempComps = componentsOf(temp, ports.platform);
  const [le, te] = await establishChains(ports, [
    { comps: localComps, ...(priorLocal !== null ? { prior: priorLocal } : {}), label: localLabel },
    { comps: tempComps, label: (i, n) => (i === n - 1 ? 'the legacy %TEMP% folder' : i === 0 ? 'the drive root' : `a %TEMP% ancestor ${i}`) },
  ]);
  const localWhat = 'the Local folder';
  const tempWhat = 'legacy %TEMP% (historical accounting only)';
  if (!le!.ok) return { status: 'unavailable', reason: `${localWhat}: ${le!.reason}; never listed` };
  if (!te!.ok) return { status: 'unavailable', reason: `${tempWhat}: ${te!.reason}; never listed` };
  // Step 3: separation from the established chain identities only (real paths not resolved yet).
  const pre = locationSeparation(ports.platform, { path: r.local, real: r.local, comps: localComps, stats: le!.stats }, { path: temp, real: temp, comps: tempComps, stats: te!.stats });
  if (!pre.separated) return { status: 'unavailable', reason: `${tempWhat}: ${pre.reason}; nothing was resolved or listed` };
  // Step 4: canonicalization, each folder only after its own chain passed.
  const lr = resolveListingFolder(ports, r.local, le!, localWhat);
  if (!lr.ok) return { status: 'unavailable', reason: lr.reason };
  const tr = resolveListingFolder(ports, temp, te!, tempWhat);
  if (!tr.ok) return { status: 'unavailable', reason: tr.reason };
  const separation = locationSeparation(ports.platform, { path: r.local, real: lr.real, comps: localComps, stats: lr.stats }, { path: temp, real: tr.real, comps: tempComps, stats: tr.stats });
  if (!separation.separated) return { status: 'unavailable', reason: `${tempWhat}: ${separation.reason}; never listed` };
  // Step 5: the listings.
  const local = listEstablished(ports, r.local, localWhat);
  if (local.status !== 'collected') return local;
  const legacy = listEstablished(ports, temp, tempWhat);
  if (legacy.status !== 'collected') return legacy;
  return { status: 'collected', local: local.names, legacy: legacy.names, separation };
}

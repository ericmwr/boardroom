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
 *      Local by facts: lexically plain, real path equal to the lexical path,
 *      every component a plain directory by both detections (lstat and the
 *      probe), a normal non-elevated token, G9 on every component, every
 *      owner in the accepted set (current user, SYSTEM, Administrators,
 *      TrustedInstaller; A-3A-1), G10 on Local (g10.ts), and every identity
 *      unchanged after the probe (contradictory evidence refuses).
 *   3. createRunContainer: intent recorded first; one exclusive creation by
 *      the pinned test-variant helper with the PRIVATE descriptor (the only
 *      descriptor this module can ask for: there is no parameter); only the
 *      helper's own complete `created` result with a verified contract A and
 *      an identity equal to the object re-observed at the path registers the
 *      container with provenance `created`; then real path, both detections,
 *      owner and contract A are verified again before anything is created
 *      inside. A name collision, an interrupted creation, an unverifiable or
 *      contradictory result, or a replaced identity registers nothing as
 *      created and authorizes no removal.
 *   4. createCaseBase: the same for each case base inside the container,
 *      after the container and its chain are re-observed unchanged
 *      (identity replacement before base creation refuses).
 *   5. cleanupContainer: last, only when every base in it was removed, the
 *      chain and Local re-verified (both detections, identities), the
 *      container's identity equal to the helper's recorded identity, by
 *      exactly one non-recursive rmdir; an unknown child keeps it (ENOTEMPTY).
 *
 * Nothing here adopts, reuses or removes a pre-existing container, lists a
 * folder to decide what to remove, changes a permission or attribute, or
 * falls back to %TEMP%. Every operating-system access goes through injected
 * ports, so the cloud simulations (test/s3/s30 to s32) drive this exact
 * logic; only the native runner supplies Windows ports (native-env.ts).
 */
import { ancestorOwnerClass, evaluateAncestorRights, evaluateContractA, evaluateContractD, ownerClassAllowed } from '../../../src/readiness/sddl.ts';
import type { HelperResult } from '../../../src/workroot/helper-protocol.ts';
import { fixtureLocalOk } from '../../../src/workroot/helper-native.ts';
import { api, BASE_PREFIX, BASE_SUFFIX, type BoundaryPorts, CASE_BASE_PREFIX, codeOf, componentsOf, FixtureBase, fold, type Identity, identityFromFileIdentity, identityText, lexicallyPlain, type Ledger, NO_LEDGER, type Provenance, type Refusal, sameIdentity, type SecurityFact, type StatFact, type VerifiedParent } from './boundary.ts';
import { evaluateCreationRights } from './g10.ts';

// ---------------------------------------------------------------- ports

/** What one private creation by the test-variant helper reported (container.ts never chooses the descriptor). */
export interface PrivateCreation {
  /** The helper process was started (false: blocked or missing; nothing can have been created by it). */
  started: boolean;
  /** The helper's complete, well-formed result line; null when no complete result was observed. */
  result: HelperResult | null;
  /** Protocol trouble or a start refusal, in words (null when the exchange was clean). */
  problem: string | null;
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
   * every component from the drive root down to the target's parent).
   */
  createPrivate(target: string, chain: readonly Identity[]): Promise<PrivateCreation>;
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

/** Step 2: the real parent chain, by facts. */
export async function verifyLocalParent(ports: ContainerPorts): Promise<{ ok: true; v: LocalVerification } | Refusal> {
  const r = resolveLocal(ports.env('LOCALAPPDATA'), await ports.knownLocal(), ports.platform);
  if (!r.ok) return r;
  const local = r.local;
  if (!lexicallyPlain(local, ports) || local === api(ports).parse(local).root) return { ok: false, reason: 'the Local folder is not a plain absolute path' };
  let real: string;
  try {
    real = ports.realpath(local);
  } catch (e) {
    return { ok: false, reason: `the Local folder cannot be resolved (${codeOf(e)})` };
  }
  if (fold(ports, real) !== fold(ports, local)) return { ok: false, reason: 'the Local folder is reached through a link, junction, subst drive or short name' };
  const comps = componentsOf(local, ports.platform);
  const first: StatFact[] = [];
  for (const c of comps) {
    let st: StatFact;
    try {
      st = ports.lstat(c);
    } catch (e) {
      return { ok: false, reason: `a component of the Local chain cannot be inspected (${codeOf(e)})` };
    }
    if (st.kind !== 'dir') return { ok: false, reason: `a component of the Local chain is not a plain directory (${st.kind})` };
    first.push(st);
  }
  const attrs = await ports.attributes(comps);
  if (attrs.length !== comps.length || attrs.some((a) => a === null || !a.directory || a.reparsePoint)) return { ok: false, reason: 'the probe did not confirm every component of the Local chain as a plain directory (second detection)' };
  const secs = await ports.security(comps);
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
  // Contradictory evidence: every identity must still be the one observed before the probe.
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

function present(ports: BoundaryPorts, p: string): boolean {
  try {
    ports.lstat(p);
    return true;
  } catch (e) {
    return codeOf(e) !== 'ENOENT';
  }
}

/** Re-observes a parent and its chain by lstat (identities unchanged, plain directories). Null when unchanged. */
export function parentChanged(ports: BoundaryPorts, parent: VerifiedParent, what: string): string | null {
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

/**
 * One private creation of `name` under `parent`, registered only from the
 * helper's own complete result (shared by the container and the bases).
 */
async function createPrivateChild(ports: ContainerPorts, parent: VerifiedParent, name: string, what: 'run container' | 'case base'): Promise<{ ok: true; path: string; identity: Identity } | (Refusal & { created: { path: string; identity: Identity } | null; unproven: Unproven | null; harness: boolean })> {
  const P = api(ports);
  const target = P.join(parent.path, name);
  const changed = parentChanged(ports, parent, what === 'run container' ? 'the Local chain' : 'the run container or its chain');
  if (changed !== null) return { ok: false, reason: `${what} not created: ${changed}`, created: null, unproven: null, harness: false };
  const chain = [...parent.chain.map((c) => c.identity), parent.identity];
  let r: PrivateCreation;
  try {
    r = await ports.createPrivate(target, chain);
  } catch (e) {
    r = { started: true, result: null, problem: `the helper exchange failed (${e instanceof Error ? e.message : String(e)})` };
  }
  const unproven = (why: string, provenance: Exclude<Provenance, 'created'> = 'observed'): Unproven | null => (present(ports, target) ? { name, path: target, provenance, reason: why } : null);
  if (!r.started) return { ok: false, reason: `${what} not created: the helper could not be started (${r.problem ?? 'unknown'})`, created: null, unproven: unproven('present although the helper never started; not created by this run'), harness: true };
  if (r.result === null) {
    // Interrupted before a complete result: provenance unknown; whatever is there is never removed.
    return { ok: false, reason: `${what} creation interrupted: no complete helper result (${r.problem ?? 'no result'}); provenance unknown`, created: null, unproven: unproven('interrupted creation: no complete helper result; provenance unknown, never removed', 'unknown'), harness: false };
  }
  if (r.result.outcome === 'refused') {
    return { ok: false, reason: r.result.reason === 'exists' ? `${what} name collision (exists): a pre-existing folder is never used; nothing registered` : `${what} refused by the helper (${r.result.reason})`, created: null, unproven: unproven(`the helper refused (${r.result.reason}); not created by this run`), harness: false };
  }
  if (r.result.outcome === 'created-unverifiable') return { ok: false, reason: `${what} created-unverifiable: no identity; never removed`, created: null, unproven: unproven('the helper reported created-unverifiable (no identity)'), harness: false };
  if (r.problem !== null) return { ok: false, reason: `${what}: the helper exchange was not clean (${r.problem}); provenance not proven`, created: null, unproven: unproven(`helper exchange not clean (${r.problem})`, 'unknown'), harness: false };
  const id = identityFromFileIdentity(r.result.identity);
  if (id === null) return { ok: false, reason: `${what}: the helper reported a non-canonical identity`, created: null, unproven: unproven('non-canonical helper identity'), harness: false };
  let st: StatFact;
  try {
    st = ports.lstat(target);
  } catch (e) {
    return { ok: false, reason: `${what} cannot be inspected after creation (${codeOf(e)})`, created: null, unproven: unproven('cannot be inspected after creation', 'unknown'), harness: false };
  }
  if (st.kind !== 'dir' || !sameIdentity(st.identity, id)) return { ok: false, reason: `${what} identity replacement: the object at the path is not the one the helper created`, created: null, unproven: unproven('identity differs from the helper result (replacement)'), harness: false };
  if (parentChanged(ports, parent, 'the parent') !== null) return { ok: false, reason: `${what}: the parent changed around the creation`, created: null, unproven: unproven('the parent changed around the creation'), harness: false };
  const created = { path: target, identity: id };
  if (r.result.verify !== 'ok') return { ok: false, reason: `${what}: the helper's verification failed (${r.result.verify})`, created, unproven: null, harness: false };
  // Full re-verification before anything is created inside: real path, both detections, owner, contract A.
  let real: string;
  try {
    real = ports.realpath(target);
  } catch (e) {
    return { ok: false, reason: `${what} cannot be resolved (${codeOf(e)})`, created, unproven: null, harness: false };
  }
  if (fold(ports, real) !== fold(ports, target)) return { ok: false, reason: `${what} resolves elsewhere`, created, unproven: null, harness: false };
  const [attr] = await ports.attributes([target]);
  if (attr === null || attr === undefined || !attr.directory || attr.reparsePoint) return { ok: false, reason: `the probe did not confirm the ${what} as a plain directory`, created, unproven: null, harness: false };
  const [sec] = await ports.security([target]);
  if (sec === null || sec === undefined || sec.token === null) return { ok: false, reason: `the owner of the ${what} could not be read`, created, unproven: null, harness: false };
  const a = evaluateContractA(sec.sddl, { token: sec.token });
  if (a.owner !== 'CURRENT_USER') return { ok: false, reason: `the ${what} is not owned by the current user`, created, unproven: null, harness: false };
  if (a.outcome !== 'MET') return { ok: false, reason: `the ${what} does not have the private descriptor (contract A ${a.outcome})`, created, unproven: null, harness: false };
  try {
    const again = ports.lstat(target);
    if (again.kind !== 'dir' || !sameIdentity(again.identity, id)) return { ok: false, reason: `the ${what} changed while it was verified`, created: null, unproven: unproven('changed while it was verified'), harness: false };
  } catch (e) {
    return { ok: false, reason: `the ${what} vanished while it was verified (${codeOf(e)})`, created: null, unproven: null, harness: false };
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
}

/**
 * Step 5: the run container, last. `everyBaseRemoved` is the cleanup's own
 * account (every case base it holds was removed by cleanupBase, and no
 * unproven object was recorded inside it); anything else keeps it.
 */
export async function cleanupContainer(c: RunContainer, io: ContainerRemovePorts, everyBaseRemoved: boolean, ledger: Ledger = NO_LEDGER): Promise<ContainerCleanup> {
  const done = (removed: boolean, reason: string | null): ContainerCleanup => {
    ledger.append({ event: 'container-cleanup', container: c.name, removed, reason: reason ?? 'removed' });
    return { container: c.name, removed, reason };
  };
  if (c.provenance !== 'created') return done(false, `not removed: not proven created by this run (${c.provenance}: ${c.basis})`);
  if (!everyBaseRemoved) return done(false, 'contains objects that were left in place; not removed');
  const all = [...c.chain, { path: c.path, identity: c.identity }];
  for (const [i, x] of all.entries()) {
    let st: StatFact;
    try {
      st = io.lstat(x.path);
    } catch (e) {
      return done(false, `${i === all.length - 1 ? 'the run container' : 'the Local chain'} cannot be inspected (${codeOf(e)}); not removed`);
    }
    if (st.kind !== 'dir' || !sameIdentity(st.identity, x.identity)) return done(false, `${i === all.length - 1 ? 'the run container is not the object the helper created' : 'the Local chain changed'} (identity or type); not removed`);
  }
  const attrs = await io.attributes(all.map((x) => x.path));
  if (attrs.length !== all.length || attrs.some((a) => a === null || !a.directory || a.reparsePoint)) return done(false, 'the probe did not confirm the Local chain and the run container as plain directories; not removed');
  try {
    io.rmdir(c.path);
  } catch (e) {
    const code = codeOf(e);
    return done(false, code === 'ENOTEMPTY' ? 'not empty: it holds an entry this run did not create or could not remove; never listed or emptied' : code === 'EACCES' || code === 'EPERM' ? `removal refused (${code}); permissions and attributes are never changed to force it` : `removal failed (${code})`);
  }
  return done(true, null);
}

/**
 * Reconciliation input at the case-base level (A-025-07 extended): names
 * inside this run's own container, read only after its identity is
 * re-observed. Never for a container this run did not create.
 */
export function listOwnContainer(c: RunContainer, ports: { lstat: BoundaryPorts['lstat']; readdir(p: string): string[] }): { status: 'collected'; names: string[] } | { status: 'unavailable'; reason: string } | { status: 'not-applicable' } {
  if (c.provenance !== 'created') return { status: 'unavailable', reason: 'the run container is not proven created by this run; it is never listed' };
  let st: StatFact;
  try {
    st = ports.lstat(c.path);
  } catch (e) {
    return codeOf(e) === 'ENOENT' ? { status: 'not-applicable' } : { status: 'unavailable', reason: `the run container cannot be inspected (${codeOf(e)})` };
  }
  if (st.kind !== 'dir' || !sameIdentity(st.identity, c.identity)) return { status: 'unavailable', reason: 'the object at the run container path is not the container this run created; never listed' };
  try {
    return { status: 'collected', names: ports.readdir(c.path).sort() };
  } catch (e) {
    return { status: 'unavailable', reason: `listing failed (${codeOf(e)})` };
  }
}

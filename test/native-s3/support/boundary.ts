/**
 * S3-L39: the S3 native fixture boundary (Assignment 005B.3E, S3.4;
 * proposal sections 9.1 to 9.3; relocated by 005B.3F.2, design R).
 *
 * 005B.3F.2 (design R, D-2 approved by Eric): on Windows the native suite
 * never uses %TEMP%. Every stage C or D run creates its own private run
 * container `%LOCALAPPDATA%\br-s3-<24 random>` and one private case base
 * `<container>\b-<24 random>` per case, both through the pinned test-variant
 * helper with the private descriptor (container.ts). The container then
 * plays the role the temporary folder plays below (`VerifiedParent`): its
 * chain (drive root to Local), its identity and its privacy are recorded and
 * re-checked before every mutation and before cleanup. `verifyTemp` and
 * `createFixtureBase` below are the 005B.3E mechanism; they now refuse on
 * Windows and remain only for the confined POSIX simulations (EC-2).
 *
 * Every S3 native fixture lives in a fresh, registered, disposable base
 * folder `<temp>\br-s3-<random>` that this run created itself. Nothing is
 * trusted because of its name: the temporary folder, the base and every
 * object inside it are verified by facts, and re-verified immediately
 * before every mutation.
 *
 *   Temporary folder  TEMP and TMP both set and equal to os.tmpdir() (the
 *                     helper's GetTempPathW reads TMP, os.tmpdir() reads
 *                     TEMP); an absolute drive-letter path (POSIX absolute
 *                     on the cloud host); its real path equals its lexical
 *                     path; every component from the drive root down is a
 *                     plain directory by both detections (lstat, and the
 *                     probe's attributes); owner the current user; private
 *                     (only the current user, SYSTEM and Administrators).
 *   Base              created by this run with one exclusive, non-recursive
 *                     mkdir of a name with 144 random bits (never mkdtemp's
 *                     36 bits, never an existing folder); plain directory
 *                     by both detections; real path equals lexical path;
 *                     owner the current user; private (contract D shape);
 *                     identity (dev, ino, birthtime) and the temporary
 *                     folder's identity recorded at registration.
 *   Objects           only direct or deeper children of a registered base
 *                     whose names are fixed fixture names; created through
 *                     FixtureBase methods that run the runtime check first
 *                     and register the result (with its identity) at once.
 *   Links             only junctions from one registered base entry to a
 *                     registered sibling directory of the same base; never
 *                     to a volume, a drive root or any real folder.
 *
 * Privacy (task section 3): a weakened descriptor (EC-3b) may be created
 * only beneath a base whose own access list AND whose temporary folder's
 * access list grant nothing to any other principal (`privateForWeakFixtures`).
 * When privacy cannot be established the permission fixtures are refused.
 * The residual exposure that privacy of the parents cannot remove (Windows'
 * "Bypass traverse checking" lets another account open a child by its full
 * path without traversing its parents) is documented in the 005B.3E
 * implementation record, section 5.
 *
 * Every operating-system access goes through injected ports: the cloud
 * tests (test/s3/s22) drive the same logic with simulated observations and
 * real POSIX folders; only the native runner supplies Windows ports.
 */
import path from 'node:path';
import { evaluateContractD, type TokenInfo } from '../../../src/readiness/sddl.ts';
import type { HelperResult } from '../../../src/workroot/helper-protocol.ts';
import type { FileIdentity } from '../../../src/workroot/journal-schema.ts';

/** The fixed prefix of every S3 fixture base (also enforced natively by the test-variant helper). */
export const BASE_PREFIX = 'br-s3-';
/** 005B.3F.2 (design R): prefix of a case base inside a run container (`b-<24 random>`). */
export const CASE_BASE_PREFIX = 'b-';
/** Base suffix: 24 characters of [A-Za-z0-9_-] (144 bits); the helper's native rule allows 1 to 32. */
export const BASE_SUFFIX = /^[A-Za-z0-9_-]{24}$/;
/** Helper targets (direct children of a base): the helper's native rule ([A-Za-z0-9_-], 1 to 32). */
export const OBJECT_NAME = /^[A-Za-z0-9_-]{1,32}$/;
/** Any path component below a base: fixed ASCII names, dots allowed inside (marker and journal file names), never "." or "..", no trailing dot. */
export const REL_PART = /^[A-Za-z0-9_-](?:[A-Za-z0-9_.-]{0,62}[A-Za-z0-9_-])?$/;
/** Deepest object below a base: the fixture journal file (u\prof\lad\Boardroom\state\work-root.jsonl). */
export const MAX_DEPTH = 6;

export interface Identity {
  dev: bigint;
  ino: bigint;
  /** birthtimeNs; null where the platform cannot report it (never used as proof alone). */
  birth: bigint | null;
}

export function identityText(i: Identity | null): string {
  return i === null ? 'unknown' : `${i.dev}:${i.ino}:${i.birth ?? '-'}`;
}

/** Parses identityText back (child evidence lines). */
export function parseIdentityText(t: string): Identity | null {
  const m = /^(\d{1,20}):(\d{1,20}):(\d{1,24}|-)$/.exec(t);
  if (m === null) return null;
  return { dev: BigInt(m[1]!), ino: BigInt(m[2]!), birth: m[3] === '-' ? null : BigInt(m[3]!) };
}

/** 100-nanosecond intervals between 1601-01-01 and 1970-01-01 (file-identity.ts). */
const FILETIME_UNIX_EPOCH = 116444736000000000n;

/**
 * A helper-reported (or journaled) identity in Node's lstat form
 * (file-identity.ts mapping: dev = volume serial, ino = file ID,
 * birthtime = creation time). Null when the values are not canonical.
 */
export function identityFromFileIdentity(f: FileIdentity): Identity | null {
  if (!/^[0-9a-f]{1,16}$/.test(f.volumeSerial) || !/^[0-9a-f]{1,16}$/.test(f.fileId) || !/^\d{1,20}$/.test(f.creationTime)) return null;
  const ft = BigInt(f.creationTime);
  if (ft < FILETIME_UNIX_EPOCH) return null;
  return { dev: BigInt(`0x${f.volumeSerial}`), ino: BigInt(`0x${f.fileId}`), birth: (ft - FILETIME_UNIX_EPOCH) * 100n };
}

/**
 * Same object: equal dev and ino, and equal creation time at FILETIME
 * resolution (100 ns), the resolution of every helper- or journal-reported
 * identity (005B.3E.1); a missing creation time is never proof alone.
 */
export function sameIdentity(a: Identity | null, b: Identity | null): boolean {
  if (a === null || b === null) return false;
  if (a.dev !== b.dev || a.ino !== b.ino) return false;
  return a.birth === null || b.birth === null ? true : a.birth / 100n === b.birth / 100n;
}

/** Detection 1: Node lstat of the path itself (bigint). */
export interface StatFact {
  kind: 'dir' | 'file' | 'link' | 'other';
  identity: Identity;
}
/** Detection 2: the probe's attributes of the path itself (Windows FileAttributes; cloud: simulated). */
export interface AttributeFact {
  directory: boolean;
  reparsePoint: boolean;
}
/** Owner and access list of a folder (the probe), plus the token they are judged against. */
export interface SecurityFact {
  sddl: string | null;
  token: TokenInfo | null;
}

export type BoundaryErrorCode = 'ENOENT' | 'EEXIST' | 'EACCES' | 'EPERM' | 'ENOTEMPTY' | 'ENOTDIR' | 'EBUSY' | 'OTHER';

export interface BoundaryPorts {
  platform: 'win32' | 'posix';
  tmpdir(): string;
  env(name: string): string | undefined;
  realpath(p: string): string;
  /** Throws an error with a code (ENOENT, EACCES...). Never follows a final link. */
  lstat(p: string): StatFact;
  /** One probe run for a list of paths, root to leaf; a null entry means the fact could not be read. */
  attributes(paths: readonly string[]): Promise<(AttributeFact | null)[]>;
  security(paths: readonly string[]): Promise<(SecurityFact | null)[]>;
  /** One non-recursive mkdir; throws EEXIST when the name exists. */
  mkdir(p: string): void;
  /** Random suffix for a base name (24 characters of [A-Za-z0-9_-]). */
  randomSuffix(): string;
}

export type Refusal = { ok: false; reason: string };

export const api = (ports: Pick<BoundaryPorts, 'platform'>) => (ports.platform === 'win32' ? path.win32 : path.posix);
export const fold = (ports: Pick<BoundaryPorts, 'platform'>, s: string): string => (ports.platform === 'win32' ? s.toLowerCase() : s);

/** The chain of components of an absolute path, root first (C:\, C:\Users, ... or /, /tmp, ...). */
export function componentsOf(p: string, platform: 'win32' | 'posix'): string[] {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const out: string[] = [];
  let cur = p;
  for (;;) {
    out.unshift(cur);
    const up = P.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return out;
}

export function lexicallyPlain(p: string, ports: Pick<BoundaryPorts, 'platform'>): boolean {
  const P = api(ports);
  if (!P.isAbsolute(p) || P.normalize(p) !== p) return false;
  if (ports.platform === 'win32') {
    if (!/^[A-Za-z]:\\/.test(p) || p.includes('/') || /[*?"<>|]/.test(p.slice(2)) || p.slice(2).includes(':')) return false;
    if (p.split('\\').some((s, i) => i > 0 && (s === '' || s === '.' || s === '..' || /[. ]$/.test(s)))) return p.endsWith('\\') && p.length === 3;
  } else if (p.split('/').some((s) => s === '.' || s === '..')) return false;
  return true;
}

export function codeOf(e: unknown): BoundaryErrorCode {
  const c = (e as NodeJS.ErrnoException | null)?.code;
  return c === 'ENOENT' || c === 'EEXIST' || c === 'EACCES' || c === 'EPERM' || c === 'ENOTEMPTY' || c === 'ENOTDIR' || c === 'EBUSY' ? c : 'OTHER';
}

/** Privacy of one folder for weakened fixtures: owner current user, entries only for the current user, SYSTEM and Administrators. */
export function folderPrivacy(f: SecurityFact | null): 'private' | 'not-private' | 'uncertain' {
  if (f === null || f.sddl === null || f.token === null) return 'uncertain';
  if (f.token.elevated) return 'uncertain'; // an elevated token can never stand in for the standard user (I-2)
  const d = evaluateContractD(f.sddl, { token: f.token });
  if (d.owner !== 'CURRENT_USER') return d.owner === 'UNCERTAIN' ? 'uncertain' : 'not-private';
  return d.privacy === 'PRIVATE' ? 'private' : d.privacy === 'NOT_PRIVATE' ? 'not-private' : 'uncertain';
}

/**
 * The verified parent of the fixture bases: under design R (005B.3F.2) the
 * run container this run created (container.ts), in the POSIX simulations
 * the stand-in temporary folder. `chain` holds every component above it,
 * root first; for a run container that is the drive root down to Local.
 */
export interface VerifiedParent {
  path: string;
  identity: Identity;
  privacy: 'private' | 'not-private' | 'uncertain';
  /** Identities of every component above it, root first (re-checked before each mutation). */
  chain: { path: string; identity: Identity }[];
}
/** The 005B.3E name of VerifiedParent (kept for the POSIX simulations). */
export type VerifiedTemp = VerifiedParent;

/** 005B.3F.2: the Windows refusal of the %TEMP% mechanism (no fallback to %TEMP%). */
export const NO_TEMP_ON_WINDOWS = 'design R (005B.3F.2): native fixtures never live in %TEMP%; use the private run container under %LOCALAPPDATA% (container.ts)';

/**
 * Verifies the temporary folder by facts. Refuses on any doubt; never
 * creates, repairs or changes anything.
 */
export async function verifyTemp(ports: BoundaryPorts): Promise<{ ok: true; temp: VerifiedTemp } | Refusal> {
  if (ports.platform === 'win32') return { ok: false, reason: NO_TEMP_ON_WINDOWS };
  const t = ports.tmpdir();
  if (!lexicallyPlain(t, ports) || t === api(ports).parse(t).root) return { ok: false, reason: 'the temporary folder is not a plain absolute path' };
  let real: string;
  try {
    real = ports.realpath(t);
  } catch (e) {
    return { ok: false, reason: `the temporary folder cannot be resolved (${codeOf(e)})` };
  }
  if (fold(ports, real) !== fold(ports, t)) return { ok: false, reason: 'the temporary folder is reached through a link, junction, subst drive or short name' };
  const comps = componentsOf(t, ports.platform);
  const chain: { path: string; identity: Identity }[] = [];
  for (const c of comps) {
    let st: StatFact;
    try {
      st = ports.lstat(c);
    } catch (e) {
      return { ok: false, reason: `a temporary-folder component cannot be inspected (${codeOf(e)})` };
    }
    if (st.kind !== 'dir') return { ok: false, reason: `a temporary-folder component is not a plain directory (${st.kind})` };
    chain.push({ path: c, identity: st.identity });
  }
  const attrs = await ports.attributes(comps);
  if (attrs.length !== comps.length || attrs.some((a) => a === null || !a.directory || a.reparsePoint)) return { ok: false, reason: 'the probe did not confirm every temporary-folder component as a plain directory' };
  const [sec] = await ports.security([t]);
  const privacy = folderPrivacy(sec ?? null);
  if (sec === null || sec === undefined || sec.token === null) return { ok: false, reason: 'the owner of the temporary folder could not be read' };
  const owner = evaluateContractD(sec.sddl, { token: sec.token }).owner;
  if (owner !== 'CURRENT_USER') return { ok: false, reason: 'the temporary folder is not owned by the current user' };
  const self = chain.pop()!;
  return { ok: true, temp: { path: t, identity: self.identity, privacy, chain } };
}

export type ObjectKind = 'dir' | 'file' | 'junction' | 'helper-dir';

/**
 * A-025-02: how strongly this run is known to have created an object.
 *   created   creation evidence from this run, and the object observed at
 *             the path has exactly the evidence's identity (eligible for
 *             automatic removal);
 *   observed  something is at the path, but this run cannot prove it
 *             created that object (preserved and reported, never removed);
 *   unknown   something may be at the path, but it could not be
 *             inspected (preserved and reported, never removed).
 * An expected name, a prior absence or a matching descriptor is never
 * creation evidence.
 */
export type Provenance = 'created' | 'observed' | 'unknown';

/** Creation evidence: the result of this run's own exclusive creation, or an identity this run's helper or writer reported. */
export type CreationEvidence =
  /** This run's own non-recursive mkdir succeeded (EEXIST would have failed it). */
  | { kind: 'exclusive-mkdir' }
  /** This run's own exclusive (O_EXCL) file creation; identity from the creating descriptor. */
  | { kind: 'exclusive-file'; identity: Identity }
  /** This run's own junction creation succeeded (it fails when the name exists). */
  | { kind: 'exclusive-junction' }
  /** The helper's own `created` result (protocol 2 identity from its handle). */
  | { kind: 'helper-result'; identity: Identity }
  /** A record of this run's fixture journal, written by this run's writer (helper-returned or creating-descriptor identity). */
  | { kind: 'journal-record'; record: string; identity: Identity }
  /** An evidence line a test-owned child printed right after its own exclusive creation. */
  | { kind: 'child-record'; identity: Identity };

function evidenceIdentity(e: CreationEvidence): Identity | null {
  return e.kind === 'exclusive-mkdir' || e.kind === 'exclusive-junction' ? null : e.identity;
}

/** One object this run created, registered with the facts observed right after its creation. */
export interface RegisteredObject {
  /** Path relative to the base, '\'- or '/'-separated per platform, fixed names only. */
  rel: string;
  kind: ObjectKind;
  identity: Identity | null;
  /** Junctions only: the registered sibling it points to (relative). */
  target?: string;
  /** Descriptor variant applied at creation (helper-created folders only). */
  descriptor?: string;
  /** Monotonic creation order (cleanup goes deepest first, then newest first). */
  seq: number;
  /** A-025-02: only 'created' objects with an identity are ever removed automatically. */
  provenance: Provenance;
  /** What the provenance rests on (creation evidence, or why there is none). */
  basis: string;
}

/** Ledger lines (append-only, outside the fixture): lets the next run report what an interrupted run left. */
export type LedgerEvent =
  | { event: 'container-intent'; container: string }
  | { event: 'container-registered'; container: string; identity: string; provenance: Provenance }
  | { event: 'container-cleanup'; container: string; removed: boolean; reason: string }
  | { event: 'base-intent'; base: string; container?: string }
  | { event: 'base-registered'; base: string; identity: string }
  | { event: 'object-intent'; base: string; rel: string; kind: ObjectKind }
  | { event: 'object-registered'; base: string; rel: string; kind: ObjectKind; identity: string; provenance: Provenance }
  | { event: 'cleanup'; base: string; removed: number; left: number }
  | { event: 'run-complete' };

export interface Ledger {
  append(e: LedgerEvent): void;
}
export const NO_LEDGER: Ledger = { append: () => undefined };

/**
 * A registered fixture base. The only way the native suite creates
 * anything: every method checks the boundary at run time first and
 * registers the result immediately.
 */
export class FixtureBase {
  readonly path: string;
  readonly name: string;
  readonly identity: Identity;
  readonly temp: VerifiedTemp;
  /** Privacy of the base itself and of its temporary folder (both needed for weakened descriptors). */
  readonly privacy: 'private' | 'not-private' | 'uncertain';
  private readonly ports: BoundaryPorts;
  private readonly ledger: Ledger;
  private readonly objects: RegisteredObject[] = [];
  private seq = 0;

  constructor(p: { path: string; identity: Identity; temp: VerifiedTemp; privacy: FixtureBase['privacy']; ports: BoundaryPorts; ledger: Ledger }) {
    this.path = p.path;
    this.name = api(p.ports).basename(p.path);
    this.identity = p.identity;
    this.temp = p.temp;
    this.privacy = p.privacy;
    this.ports = p.ports;
    this.ledger = p.ledger;
  }

  /** Every object registered so far (a copy, creation order). */
  registered(): RegisteredObject[] {
    return this.objects.map((o) => ({ ...o }));
  }

  /** May an intentionally weakened descriptor be created here? Only when both the base and its temporary folder are private. */
  privateForWeakFixtures(): boolean {
    return this.privacy === 'private' && this.temp.privacy === 'private';
  }

  abs(rel: string): string {
    return api(this.ports).join(this.path, rel);
  }

  /** Lexical rule for a relative object path: fixed names only, bounded depth, never outside the base. */
  relOk(rel: string): boolean {
    const sep = this.ports.platform === 'win32' ? '\\' : '/';
    const parts = rel.split(sep);
    return parts.length >= 1 && parts.length <= MAX_DEPTH && parts.every((s) => REL_PART.test(s));
  }

  /**
   * Runtime check before every mutation (task section 3): the base and the
   * temporary folder still have the identities recorded at registration,
   * are plain directories, and the target's parent is the base or a
   * registered directory whose identity is unchanged. Returns null when
   * safe, else the reason (nothing is then mutated).
   */
  checkBeforeMutation(rel: string): string | null {
    if (!this.relOk(rel)) return 'target name outside the fixture naming rule';
    const verify = (p: string, want: Identity, what: string): string | null => {
      let st: StatFact;
      try {
        st = this.ports.lstat(p);
      } catch (e) {
        return `${what} cannot be inspected (${codeOf(e)})`;
      }
      if (st.kind !== 'dir') return `${what} is no longer a plain directory`;
      if (!sameIdentity(st.identity, want)) return `${what} identity changed`;
      return null;
    };
    for (const c of this.temp.chain) {
      const r = verify(c.path, c.identity, 'a fixture-parent ancestor (temporary-folder or Local chain)');
      if (r !== null) return r;
    }
    const tr = verify(this.temp.path, this.temp.identity, 'the fixture parent (temporary folder or run container)');
    if (tr !== null) return tr;
    const br = verify(this.path, this.identity, 'the fixture base');
    if (br !== null) return br;
    const P = api(this.ports);
    const parentRel = P.dirname(rel);
    if (parentRel !== '.') {
      const parent = this.objects.find((o) => o.rel === parentRel && (o.kind === 'dir' || o.kind === 'helper-dir'));
      if (parent === undefined) return 'the parent is not a registered directory of this run';
      if (parent.provenance !== 'created') return 'the parent is not proven created by this run';
      const pr = verify(this.abs(parentRel), parent.identity ?? { dev: -1n, ino: -1n, birth: null }, 'the registered parent');
      if (pr !== null) return pr;
    }
    if (this.objects.some((o) => o.rel === rel)) return 'an object with this name was already registered';
    return null;
  }

  /** Is the parent of rel still the registered parent (or the base) with its registered identity? */
  private parentUnchanged(rel: string): boolean {
    const P = api(this.ports);
    const parentRel = P.dirname(rel);
    const parentPath = parentRel === '.' ? this.path : this.abs(parentRel);
    const want = parentRel === '.' ? this.identity : (this.objects.find((o) => o.rel === parentRel && (o.kind === 'dir' || o.kind === 'helper-dir'))?.identity ?? null);
    try {
      const st = this.ports.lstat(parentPath);
      return st.kind === 'dir' && sameIdentity(st.identity, want);
    } catch {
      return false;
    }
  }

  /**
   * Registers what is at rel now, with the provenance its evidence allows
   * (A-025-02). Without evidence, or when the observed identity differs from
   * the evidence's, the object is 'observed' (never removed); when it cannot
   * be inspected, 'unknown'.
   */
  private record(rel: string, kind: ObjectKind, evidence: CreationEvidence | null, extra: Partial<RegisteredObject> = {}, why = 'no creation evidence from this run'): RegisteredObject {
    let identity: Identity | null = null;
    let provenance: Provenance;
    let basis: string;
    try {
      const st = this.ports.lstat(this.abs(rel));
      identity = st.identity;
      const want = evidence === null ? null : evidenceIdentity(evidence);
      if (evidence === null) {
        provenance = 'observed';
        basis = why;
      } else if (want !== null && !sameIdentity(identity, want)) {
        provenance = 'observed';
        basis = `${evidence.kind}: the object at the path has a different identity than the creation evidence`;
      } else if (!this.parentUnchanged(rel)) {
        provenance = 'observed';
        basis = `${evidence.kind}: the parent changed around the creation`;
      } else {
        provenance = 'created';
        basis = evidence.kind === 'journal-record' ? `journal-record ${evidence.record}` : evidence.kind;
      }
    } catch (e) {
      provenance = 'unknown';
      basis = `cannot be inspected (${codeOf(e)})`;
    }
    const o: RegisteredObject = { rel, kind, identity, seq: ++this.seq, provenance, basis, ...extra };
    this.objects.push(o);
    this.ledger.append({ event: 'object-registered', base: this.name, rel, kind, identity: identityText(identity), provenance });
    return o;
  }

  /** 008F: after the content was written, the object at the path must still be the registered one; otherwise the proof is withdrawn (never removed). */
  private confirmCreated(o: RegisteredObject): void {
    if (o.provenance !== 'created') return;
    try {
      if (o.identity !== null && sameIdentity(this.ports.lstat(this.abs(o.rel)).identity, o.identity)) return;
    } catch {
      /* gone or not inspectable: not confirmed */
    }
    o.provenance = 'observed';
    o.basis = `${o.basis}: the object at the path has a different identity than the creation evidence`;
  }

  /** Is anything at rel (including something that cannot be inspected)? */
  private present(rel: string): boolean {
    try {
      this.ports.lstat(this.abs(rel));
      return true;
    } catch (e) {
      return codeOf(e) !== 'ENOENT';
    }
  }

  /** A plain folder made by Node (no descriptor set: it inherits the base's private entries). */
  mkdir(rel: string, io: { mkdir(p: string): void } = this.ports): { ok: true; object: RegisteredObject } | Refusal {
    const why = this.checkBeforeMutation(rel);
    if (why !== null) return { ok: false, reason: why };
    this.ledger.append({ event: 'object-intent', base: this.name, rel, kind: 'dir' });
    try {
      io.mkdir(this.abs(rel));
    } catch (e) {
      // Whatever is there now was not created by this call: preserved and reported, never removed.
      if (this.present(rel)) this.record(rel, 'dir', null, {}, codeOf(e) === 'EEXIST' ? 'existed before this run\'s creation attempt (EEXIST)' : `the creation failed (${codeOf(e)})`);
      return { ok: false, reason: `mkdir failed (${codeOf(e)})` };
    }
    return { ok: true, object: this.record(rel, 'dir', { kind: 'exclusive-mkdir' }) };
  }

  /**
   * A file made by exclusive creation (O_EXCL). The create function opens the
   * file exclusively and calls `created` with the identity of the creating
   * descriptor (fstat) before it writes anything; that identity is the
   * creation evidence. A file that exists without it (EEXIST, a failure
   * before `created`) is registered as observed and never removed.
   * 008F (F-008F-3): the object is registered (and a child's evidence line
   * sent) inside `created`, so a process that ends while writing the
   * content (S3-W12 part d) leaves an object with its evidence.
   */
  createFile(rel: string, create: (abs: string, created: (id: Identity) => void) => void): { ok: true; object: RegisteredObject } | Refusal {
    const why = this.checkBeforeMutation(rel);
    if (why !== null) return { ok: false, reason: why };
    this.ledger.append({ event: 'object-intent', base: this.name, rel, kind: 'file' });
    const holder: { object: RegisteredObject | null } = { object: null };
    try {
      create(this.abs(rel), (x) => {
        holder.object ??= this.record(rel, 'file', { kind: 'exclusive-file', identity: x });
      });
    } catch (e) {
      // With `created` called, the partial file is already registered as created by this run.
      if (holder.object !== null) this.confirmCreated(holder.object);
      if (holder.object === null && this.present(rel)) this.record(rel, 'file', null, {}, codeOf(e) === 'EEXIST' ? 'existed before this run\'s creation attempt (EEXIST)' : `the creation failed before its identity was known (${codeOf(e)})`);
      return { ok: false, reason: `file creation failed (${codeOf(e)})` };
    }
    if (holder.object !== null) this.confirmCreated(holder.object);
    return { ok: true, object: holder.object ?? this.record(rel, 'file', null, {}, 'the creating descriptor\'s identity was not reported') };
  }

  /**
   * A junction (S3-W07) from `rel` to a registered sibling directory of the
   * same base. Never to anything else (W29 lesson).
   */
  junction(rel: string, targetRel: string, make: (target: string, link: string) => void): { ok: true; object: RegisteredObject } | Refusal {
    const why = this.checkBeforeMutation(rel);
    if (why !== null) return { ok: false, reason: why };
    const P = api(this.ports);
    if (P.dirname(targetRel) !== P.dirname(rel)) return { ok: false, reason: 'a junction may point only to a sibling in the same fixture folder' };
    const target = this.objects.find((o) => o.rel === targetRel && o.kind === 'dir');
    if (target === undefined) return { ok: false, reason: 'the junction target is not a registered directory of this run' };
    this.ledger.append({ event: 'object-intent', base: this.name, rel, kind: 'junction' });
    try {
      make(this.abs(targetRel), this.abs(rel));
    } catch (e) {
      if (this.present(rel)) this.record(rel, 'junction', null, { target: targetRel }, `the junction creation failed (${codeOf(e)})`);
      return { ok: false, reason: `junction creation failed (${codeOf(e)})` };
    }
    return { ok: true, object: this.record(rel, 'junction', { kind: 'exclusive-junction' }, { target: targetRel }) };
  }

  /**
   * The checked target for one helper start: a direct child of the base
   * (the helper's own native boundary requires exactly that). The caller
   * registers the outcome with `registerHelperResult` immediately after the
   * helper reports, whatever it reports.
   */
  helperTarget(name: string): { ok: true; target: string } | Refusal {
    if (!OBJECT_NAME.test(name)) return { ok: false, reason: 'helper target name outside the fixture naming rule' };
    const why = this.checkBeforeMutation(name);
    if (why !== null) return { ok: false, reason: why };
    this.ledger.append({ event: 'object-intent', base: this.name, rel: name, kind: 'helper-dir' });
    return { ok: true, target: this.abs(name) };
  }

  /**
   * Registers what is at a helper target after the helper ended. Only a
   * `created` result whose identity equals the folder now at the path is
   * creation evidence (A-025-02); anything else that is there (no result,
   * a malformed result, created-unverifiable, a refusal) is preserved as
   * observed or unknown and reported.
   */
  registerHelperResult(name: string, descriptor: string, result: HelperResult | null): RegisteredObject | null {
    if (this.objects.some((o) => o.rel === name)) return null;
    if (!this.present(name)) return null;
    if (result !== null && result.outcome === 'created') {
      const id = identityFromFileIdentity(result.identity);
      if (id !== null) return this.record(name, 'helper-dir', { kind: 'helper-result', identity: id }, { descriptor });
      return this.record(name, 'helper-dir', null, { descriptor }, 'the helper reported a non-canonical identity');
    }
    const why = result === null ? 'the helper gave no usable result (outcome unknown)' : result.outcome === 'created-unverifiable' ? 'the helper reported created-unverifiable (no identity)' : `the helper refused (${result.reason}); not created by it`;
    return this.record(name, 'helper-dir', null, { descriptor }, why);
  }

  /** Restores a parent's registration (restoreFixtureBase only); provenance is the parent's, never upgraded. */
  restoreObject(rel: string, kind: ObjectKind, identity: Identity | null, provenance: Provenance): void {
    this.objects.push({ rel, kind, identity, seq: ++this.seq, provenance, basis: 'restored from the parent\'s registration' });
  }

  /**
   * Registers an object that something other than a FixtureBase method of
   * this process created (a test-owned child, the writer routine, the
   * helper inside a child), with the evidence available for it. Without
   * evidence, or with evidence for another identity, it is observed only.
   */
  adopt(rel: string, kind: ObjectKind, evidence: CreationEvidence | null, o: { why?: string; descriptor?: string } = {}): RegisteredObject | Refusal {
    if (!this.relOk(rel)) return { ok: false, reason: 'name outside the fixture naming rule' };
    if (this.objects.some((x) => x.rel === rel)) return { ok: false, reason: 'already registered' };
    if (!this.present(rel)) return { ok: false, reason: 'absent' };
    return this.record(rel, kind, evidence, o.descriptor !== undefined ? { descriptor: o.descriptor } : {}, o.why);
  }

  /** Marks an object as moved (S3-W13 renames the fixture root to a registered sibling name). */
  renameRegistered(fromRel: string, toRel: string, rename: (from: string, to: string) => void): { ok: true } | Refusal {
    const o = this.objects.find((x) => x.rel === fromRel);
    if (o === undefined) return { ok: false, reason: 'not a registered object' };
    const why = this.checkBeforeMutation(toRel);
    if (why !== null) return { ok: false, reason: why };
    try {
      const st = this.ports.lstat(this.abs(fromRel));
      if (!sameIdentity(st.identity, o.identity)) return { ok: false, reason: 'identity changed before rename' };
    } catch (e) {
      return { ok: false, reason: `cannot inspect before rename (${codeOf(e)})` };
    }
    this.ledger.append({ event: 'object-intent', base: this.name, rel: toRel, kind: o.kind });
    try {
      rename(this.abs(fromRel), this.abs(toRel));
    } catch (e) {
      return { ok: false, reason: `rename failed (${codeOf(e)})` };
    }
    // Same object, new name; registered objects beneath it move with it.
    const sep = this.ports.platform === 'win32' ? '\\' : '/';
    try {
      if (!sameIdentity(this.ports.lstat(this.abs(toRel)).identity, o.identity)) {
        o.provenance = 'observed';
        o.basis = 'a different object appeared at the new name';
      }
    } catch {
      o.provenance = 'unknown';
      o.basis = 'cannot be inspected after the rename';
    }
    for (const x of this.objects) {
      if (x.rel === fromRel) x.rel = toRel;
      else if (x.rel.startsWith(`${fromRel}${sep}`)) x.rel = `${toRel}${x.rel.slice(fromRel.length)}`;
    }
    this.ledger.append({ event: 'object-registered', base: this.name, rel: toRel, kind: o.kind, identity: identityText(o.identity), provenance: o.provenance });
    return { ok: true };
  }

  /** For cleanup only. */
  portsForCleanup(): BoundaryPorts {
    return this.ports;
  }

  /** What a test-owned child process needs to apply the same runtime checks (identities as decimal strings). */
  snapshot(): BaseSnapshot {
    const id = (i: Identity | null) => (i === null ? null : { dev: i.dev.toString(), ino: i.ino.toString(), birth: i.birth === null ? null : i.birth.toString() });
    return {
      path: this.path,
      identity: id(this.identity)!,
      temp: { path: this.temp.path, identity: id(this.temp.identity)!, chain: this.temp.chain.map((c) => ({ path: c.path, identity: id(c.identity)! })) },
      objects: this.objects.filter((o) => o.kind === 'dir' || o.kind === 'helper-dir').map((o) => ({ rel: o.rel, kind: o.kind, identity: id(o.identity), provenance: o.provenance })),
    };
  }
}

type IdText = { dev: string; ino: string; birth: string | null };
export interface BaseSnapshot {
  path: string;
  identity: IdText;
  temp: { path: string; identity: IdText; chain: { path: string; identity: IdText }[] };
  objects: { rel: string; kind: ObjectKind; identity: IdText | null; provenance: Provenance }[];
}

/**
 * A child process's view of a base the parent registered: the same
 * runtime checks run before every mutation, and the base itself must
 * still have the parent's recorded identity. The child reports what it
 * created; the parent re-registers each object from its own observation.
 */
export function restoreFixtureBase(s: BaseSnapshot, ports: BoundaryPorts, ledger: Ledger = NO_LEDGER): { ok: true; base: FixtureBase } | Refusal {
  const id = (t: IdText): Identity => ({ dev: BigInt(t.dev), ino: BigInt(t.ino), birth: t.birth === null ? null : BigInt(t.birth) });
  const temp: VerifiedTemp = { path: s.temp.path, identity: id(s.temp.identity), privacy: 'uncertain', chain: s.temp.chain.map((c) => ({ path: c.path, identity: id(c.identity) })) };
  const b = new FixtureBase({ path: s.path, identity: id(s.identity), temp, privacy: 'uncertain', ports, ledger });
  if (!baseNameOk(s.path, ports)) return { ok: false, reason: 'not a fixture base name' };
  for (const o of s.objects) b.restoreObject(o.rel, o.kind, o.identity === null ? null : id(o.identity), o.provenance === 'created' || o.provenance === 'observed' ? o.provenance : 'unknown');
  // The base and temporary-folder identities must still be the parent's (a direct-child name is used only to run the check).
  const why = b.checkBeforeMutation('identity-check');
  if (why !== null) return { ok: false, reason: why };
  return { ok: true, base: b };
}

/**
 * Creates and registers one fresh base (task section 3): exclusive
 * creation, then every fact verified before anything is created inside it.
 * A base that fails verification after creation is returned for cleanup
 * (it is empty and registered) together with the refusal.
 */
export async function createFixtureBase(ports: BoundaryPorts, temp: VerifiedTemp, ledger: Ledger = NO_LEDGER): Promise<{ ok: true; base: FixtureBase } | (Refusal & { created: FixtureBase | null })> {
  if (ports.platform === 'win32') return { ok: false, reason: NO_TEMP_ON_WINDOWS, created: null };
  const suffix = ports.randomSuffix();
  if (!BASE_SUFFIX.test(suffix)) return { ok: false, reason: 'random base name has the wrong shape', created: null };
  const name = `${BASE_PREFIX}${suffix}`;
  const P = api(ports);
  const p = P.join(temp.path, name);
  ledger.append({ event: 'base-intent', base: name });
  try {
    ports.mkdir(p);
  } catch (e) {
    // EEXIST included: a pre-existing folder is never used, whatever it contains.
    return { ok: false, reason: `the base could not be created exclusively (${codeOf(e)})`, created: null };
  }
  let st: StatFact;
  try {
    st = ports.lstat(p);
  } catch (e) {
    return { ok: false, reason: `the new base cannot be inspected (${codeOf(e)})`, created: null };
  }
  // Registered before any further check, so even a refused base is accounted for and cleaned up.
  const provisional = new FixtureBase({ path: p, identity: st.identity, temp, privacy: 'uncertain', ports, ledger });
  ledger.append({ event: 'base-registered', base: name, identity: identityText(st.identity) });
  const refuse = (reason: string) => ({ ok: false as const, reason, created: provisional });
  if (st.kind !== 'dir') return refuse('the new base is not a plain directory');
  let real: string;
  try {
    real = ports.realpath(p);
  } catch (e) {
    return refuse(`the new base cannot be resolved (${codeOf(e)})`);
  }
  if (fold(ports, real) !== fold(ports, p)) return refuse('the new base resolves elsewhere');
  const [attr] = await ports.attributes([p]);
  if (attr === null || attr === undefined || !attr.directory || attr.reparsePoint) return refuse('the probe did not confirm the base as a plain directory');
  const [sec] = await ports.security([p]);
  if (sec === null || sec === undefined || sec.token === null) return refuse('the owner of the base could not be read');
  if (evaluateContractD(sec.sddl, { token: sec.token }).owner !== 'CURRENT_USER') return refuse('the base is not owned by the current user');
  // Unchanged since creation (nothing replaced it while it was inspected).
  try {
    const again = ports.lstat(p);
    if (again.kind !== 'dir' || !sameIdentity(again.identity, st.identity)) return refuse('the base changed while it was verified');
  } catch (e) {
    return refuse(`the base vanished while it was verified (${codeOf(e)})`);
  }
  return { ok: true, base: new FixtureBase({ path: p, identity: st.identity, temp, privacy: folderPrivacy(sec), ports, ledger }) };
}

/**
 * The name rule of a base path: design R (005B.3F.2) `<...>\br-s3-<24>\b-<24>`
 * (always on Windows), or the 005B.3E `br-s3-<24>` of the POSIX simulations.
 */
export function baseNameOk(p: string, ports: Pick<BoundaryPorts, 'platform'>): boolean {
  const P = api(ports);
  const name = P.basename(p);
  const parent = P.basename(P.dirname(p));
  const designR = name.startsWith(CASE_BASE_PREFIX) && BASE_SUFFIX.test(name.slice(CASE_BASE_PREFIX.length)) && parent.startsWith(BASE_PREFIX) && BASE_SUFFIX.test(parent.slice(BASE_PREFIX.length));
  if (ports.platform === 'win32') return designR;
  return designR || (name.startsWith(BASE_PREFIX) && BASE_SUFFIX.test(name.slice(BASE_PREFIX.length)));
}

/** Node side of the helper target rule (mirror of fixtureTargetShape 'leaf' and hp_fixture_shape), for a registered base. */
export function helperTargetInsideBase(base: FixtureBase, target: string): boolean {
  const ports = base.portsForCleanup();
  const P = api(ports);
  return P.dirname(target) === base.path && OBJECT_NAME.test(P.basename(target)) && baseNameOk(base.path, ports);
}

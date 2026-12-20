/**
 * Legacy fixture name classification (Assignment 005B.3F.3D; approved
 * proposal 005B.3F.3C, owner decisions O-L1 to O-L6, Architect refinement
 * A-029-01).
 *
 * Pure: no file system, no process, no environment. The inventory
 * (container.ts guardedInventory) hands in the names its guarded listings
 * returned and the facts it already established for the two listing
 * folders; this module decides, by name only, which names block stages C
 * and D and which are acknowledged historical regression names.
 *
 * An acknowledged historical regression name is a name observed in the
 * legacy %TEMP% listing that is EXACTLY (case-sensitive) one of the 20 names
 * recorded in the stage E report E-20261220T113732Z AND matches the
 * regression grammar. It is observed naming evidence only: it never
 * establishes ownership, provenance, current identity, content or safety,
 * grants no access and no cleanup eligibility, and nothing beneath or at
 * such an entry is ever opened, resolved, inspected, modified or removed.
 *
 * Everything else that could be a fixture name blocks, as before:
 * every name in the Design R listing (%LOCALAPPDATA%), every possible
 * native name, a new regression-format name (O-L2), a case variant of an
 * acknowledged name, a malformed name, and every legacy name when the two
 * listing folders cannot be shown to be distinct (A-029-01).
 */
import path from 'node:path';
import type { StatFact } from './boundary.ts';

/** The stage E report the frozen names were transcribed from (Architect, Assignment 005B.3F.3D). */
export const ACKNOWLEDGED_SOURCE = 'E-20261220T113732Z';

/**
 * The frozen historical inventory: the exact names the Architect extracted
 * from Eric's stage E evidence E-20261220T113732Z (5 x s20, 15 x s21).
 * Spelling and case are significant. Never extended, never derived from a
 * listing, never matched by prefix; retirement deferred (O-L5).
 */
export const ACKNOWLEDGED_HISTORICAL: readonly string[] = Object.freeze([
  'br-s3-s20-5VRP00',
  'br-s3-s20-5yG5v4',
  'br-s3-s20-evBjZ7',
  'br-s3-s20-tLTSjA',
  'br-s3-s20-xP3T9u',
  'br-s3-s21-2tTwRN',
  'br-s3-s21-3Rt74G',
  'br-s3-s21-agW11b',
  'br-s3-s21-dBjGLU',
  'br-s3-s21-L49npH',
  'br-s3-s21-M2cBnH',
  'br-s3-s21-m7LR6X',
  'br-s3-s21-Pm1FZ3',
  'br-s3-s21-QSNDts',
  'br-s3-s21-tozDBJ',
  'br-s3-s21-tQw4rX',
  'br-s3-s21-uNX4gZ',
  'br-s3-s21-UsJDZt',
  'br-s3-s21-wLJu6t',
  'br-s3-s21-zug33X',
]);

const ACK_SET: ReadonlySet<string> = new Set(ACKNOWLEDGED_HISTORICAL);

/** The fixture name prefix (both listings). */
export const CANDIDATE_PREFIX = 'br-s3-';
/** Native names: the prefix plus exactly 24 base64url characters (30 characters; case-sensitive). */
export const NATIVE_NAME = /^br-s3-[A-Za-z0-9_-]{24}$/;
/** The approved regression grammar (16 characters; anchored; ASCII classes; no flags). */
export const REGRESSION_NAME = /^br-s3-s2[01]-[A-Za-z0-9]{6}$/;

/** ASCII upper case to lower case only; every other character unchanged. */
export function asciiFold(s: string): string {
  return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

/**
 * F-3F3C-1: is a listed name a fixture candidate, without regard to case?
 * ASCII folding is the approved rule; the Unicode upper-case comparison is
 * an extra, conservative net (for example U+017F folds to "S" in some
 * case tables). It can only select more names, never fewer.
 */
export function isCandidate(name: string): boolean {
  return asciiFold(name).startsWith(CANDIDATE_PREFIX) || name.toUpperCase().startsWith(CANDIDATE_PREFIX.toUpperCase());
}

/** Exact, case-sensitive membership of the frozen list AND the regression grammar. */
export function isAcknowledgedHistorical(name: string): boolean {
  return ACK_SET.has(name) && REGRESSION_NAME.test(name);
}

export type Listing = 'design-r-local' | 'legacy-temp';

export type NameClass =
  /** Any candidate in %LOCALAPPDATA% (Design R): blocks; no exception ever applies there. */
  | 'FIXTURE_CONTAINER_OR_UNKNOWN'
  /** Exact frozen name and grammar, in the validated, separated legacy %TEMP% listing: reported, does not block. */
  | 'ACKNOWLEDGED_HISTORICAL_REGRESSION'
  /** The legacy %TEMP% and Design R listing folders could not be shown to be distinct (A-029-01): blocks. */
  | 'LOCATION_NOT_SEPARATED'
  /** Equal to an acknowledged name under case folding, but not exactly: blocks. */
  | 'AMBIGUOUS_CASE_VARIANT'
  /** Regression grammar, not in the frozen list (O-L2): blocks. */
  | 'UNEXPECTED_REGRESSION_FORMAT'
  /** Any other candidate, native names included: blocks. */
  | 'POSSIBLE_NATIVE_OR_UNKNOWN';

export const BLOCKING_CLASSES: readonly NameClass[] = ['FIXTURE_CONTAINER_OR_UNKNOWN', 'LOCATION_NOT_SEPARATED', 'AMBIGUOUS_CASE_VARIANT', 'UNEXPECTED_REGRESSION_FORMAT', 'POSSIBLE_NATIVE_OR_UNKNOWN'];

const ACK_FOLDED: ReadonlySet<string> = new Set(ACKNOWLEDGED_HISTORICAL.map((n) => asciiFold(n)));
const ACK_UPPER: ReadonlySet<string> = new Set(ACKNOWLEDGED_HISTORICAL.map((n) => n.toUpperCase()));

/** The outcome of the A-029-01 location separation check. */
export type Separation = { separated: true } | { separated: false; reason: string };

/**
 * One listed name (proposal 6.2, first matching row wins). Null: not a
 * candidate, not inventoried. The decision uses the name and the listing
 * only: never ownership, contents, file type or the entry's identity.
 */
export function classifyListedName(listing: Listing, name: string, separation: Separation): NameClass | null {
  if (!isCandidate(name)) return null;
  if (listing === 'design-r-local') return 'FIXTURE_CONTAINER_OR_UNKNOWN';
  if (!separation.separated) return 'LOCATION_NOT_SEPARATED';
  if (isAcknowledgedHistorical(name)) return 'ACKNOWLEDGED_HISTORICAL_REGRESSION';
  if (ACK_FOLDED.has(asciiFold(name)) || ACK_UPPER.has(name.toUpperCase())) return 'AMBIGUOUS_CASE_VARIANT';
  if (REGRESSION_NAME.test(name)) return 'UNEXPECTED_REGRESSION_FORMAT';
  return 'POSSIBLE_NATIVE_OR_UNKNOWN';
}

export interface ClassifiedName {
  listing: Listing;
  name: string;
  cls: NameClass;
}

export interface ClassifiedInventory {
  /** Every name that blocks stages C and D, with its class. */
  blocking: ClassifiedName[];
  /** Acknowledged historical regression names present in the legacy %TEMP% listing (sorted; names only). */
  acknowledged: string[];
}

export function classifyInventory(local: readonly string[], legacy: readonly string[], separation: Separation): ClassifiedInventory {
  const blocking: ClassifiedName[] = [];
  const acknowledged: string[] = [];
  for (const [listing, names] of [['design-r-local', local], ['legacy-temp', legacy]] as const) {
    for (const name of names) {
      const cls = classifyListedName(listing, name, separation);
      if (cls === null) continue;
      if (cls === 'ACKNOWLEDGED_HISTORICAL_REGRESSION') acknowledged.push(name);
      else blocking.push({ listing, name, cls });
    }
  }
  return { blocking, acknowledged: acknowledged.sort() };
}

/** Plain-words reason for a blocking class (shown in the stop text and stage E). */
export function classReason(cls: NameClass): string {
  switch (cls) {
    case 'FIXTURE_CONTAINER_OR_UNKNOWN':
      return 'a %LOCALAPPDATA%\\br-s3-* entry (Design R run container or unknown)';
    case 'LOCATION_NOT_SEPARATED':
      return 'a legacy %TEMP% entry, but %TEMP% could not be shown to be a folder distinct from %LOCALAPPDATA% (no exception applies)';
    case 'AMBIGUOUS_CASE_VARIANT':
      return 'a case variant of an acknowledged historical name (only the exact recorded spelling is acknowledged)';
    case 'UNEXPECTED_REGRESSION_FORMAT':
      return 'a regression-format name not in the recorded set appeared; not a native fixture; review needed';
    case 'POSSIBLE_NATIVE_OR_UNKNOWN':
      return 'a possible native fixture or unknown entry';
    case 'ACKNOWLEDGED_HISTORICAL_REGRESSION':
      return ACKNOWLEDGED_WORDING;
  }
}

/**
 * The only wording used for acknowledged entries. It never says owned,
 * Boardroom's, verified, safe, removed or cleaned.
 */
export const ACKNOWLEDGED_WORDING = `name matches a recorded regression entry of ${ACKNOWLEDGED_SOURCE}; not a possible native fixture; origin and current content not established; never touched`;

// ---------------------------------------------------------------- A-029-01 location separation

/** One listing folder as the guarded inventory established it. */
export interface ListingLocation {
  /** The lexical path that was listed. */
  path: string;
  /** Its real path (resolved only after the folder passed both detections). */
  real: string;
  /** The chain, root first, the folder last (same order as `stats`). */
  comps: readonly string[];
  /** lstat facts of every component (establishChains), same order. */
  stats: readonly StatFact[];
}

const keyOf = (s: StatFact): string => `${s.identity.dev}:${s.identity.ino}`;
const complete = (s: StatFact | undefined): s is StatFact => s !== undefined && s.kind === 'dir' && typeof s.identity.dev === 'bigint' && typeof s.identity.ino === 'bigint' && s.identity.ino !== 0n;

/**
 * A-029-01: may a historical exception apply to the legacy %TEMP% listing?
 * Only when the %TEMP% listing folder and the Design R listing folder
 * (Local) were each validated independently (both chains already passed
 * both detections parent first, and each real path equals its lexical path)
 * and are reliably distinct:
 *   - every component of both chains has a complete identity (volume and
 *     a non-zero file ID); an incomplete observation refuses;
 *   - the lexical paths differ, also under case folding and normalization;
 *   - the real paths differ, also under case folding;
 *   - the two folders' own identities differ;
 *   - no identity appears under two different (folded) paths across the
 *     two chains, and no path under two identities (an alias, a second
 *     representation, or a change between observations);
 *   - %TEMP% does not lie inside the Design R namespace: when %TEMP% is
 *     beneath Local, the component directly below Local is not a fixture
 *     candidate (no historical exception inside a run container).
 * The ordinary layout, %TEMP% = Local\Temp, is accepted: an ancestor or
 * descendant relationship alone never refuses.
 */
export function locationSeparation(platform: 'win32' | 'posix', local: ListingLocation, temp: ListingLocation): Separation {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const f = (s: string): string => (platform === 'win32' ? s.toLowerCase() : s);
  const no = (reason: string): Separation => ({ separated: false, reason: `historical exception refused: ${reason}` });
  for (const [what, l] of [['the Design R (Local) listing folder', local], ['the legacy %TEMP% listing folder', temp]] as const) {
    if (l.comps.length === 0 || l.comps.length !== l.stats.length) return no(`${what}: its chain observation is incomplete`);
    if (!l.stats.every(complete)) return no(`${what}: an identity observation of its chain is incomplete`);
    if (f(P.normalize(l.comps[l.comps.length - 1]!)) !== f(P.normalize(l.path))) return no(`${what}: the established chain does not end at the listed folder`);
    if (f(P.normalize(l.real)) !== f(P.normalize(l.path))) return no(`${what}: its real path differs from its listed path`);
  }
  if (f(P.normalize(temp.path)) === f(P.normalize(local.path))) return no('%TEMP% and %LOCALAPPDATA% are the same path');
  if (f(P.normalize(temp.real)) === f(P.normalize(local.real))) return no('%TEMP% and %LOCALAPPDATA% resolve to the same folder');
  const tLeaf = temp.stats[temp.stats.length - 1]!;
  const lLeaf = local.stats[local.stats.length - 1]!;
  if (keyOf(tLeaf) === keyOf(lLeaf)) return no('%TEMP% and %LOCALAPPDATA% are the same directory (same identity)');
  const pathOfId = new Map<string, string>();
  const idOfPath = new Map<string, string>();
  for (const l of [local, temp]) {
    for (let i = 0; i < l.comps.length; i++) {
      const k = keyOf(l.stats[i]!);
      const p = f(P.normalize(l.comps[i]!));
      const seenP = pathOfId.get(k);
      if (seenP !== undefined && seenP !== p) return no('one directory was observed under two different paths (an alias or alternate representation)');
      const seenK = idOfPath.get(p);
      if (seenK !== undefined && seenK !== k) return no('one path was observed as two different directories (changed between observations)');
      pathOfId.set(k, p);
      idOfPath.set(p, k);
    }
  }
  const lp = f(P.normalize(local.path));
  const tp = f(P.normalize(temp.path));
  const sep = platform === 'win32' ? '\\' : '/';
  const under = tp.startsWith(lp.endsWith(sep) ? lp : `${lp}${sep}`);
  const lIdx = temp.stats.findIndex((s) => keyOf(s) === keyOf(lLeaf));
  if (under !== (lIdx >= 0)) return no('the lexical and identity views of the two chains disagree');
  if (under) {
    const below = temp.comps[lIdx + 1];
    if (below === undefined) return no('the legacy %TEMP% chain is inconsistent with %LOCALAPPDATA%');
    if (isCandidate(P.basename(below))) return no('%TEMP% lies inside a %LOCALAPPDATA%\\br-s3-* (Design R) entry');
  }
  return { separated: true };
}

/**
 * A-030-01 (005B.3F.3D.1): lexical eligibility of the legacy %TEMP%
 * listing, decided before anything is probed, inspected or listed. Refuses
 * (returns why) when %TEMP% is Local itself, or lies lexically at or
 * inside a direct child of Local whose name is a fixture candidate (a
 * Design R run container or an unknown br-s3-* entry, in any case). The
 * ordinary %TEMP% = Local\Temp is eligible. Aliased spellings that this
 * lexical view cannot see are caught after both detections by
 * `locationSeparation` (identity), still before any listing.
 */
export function lexicallyProhibited(platform: 'win32' | 'posix', local: string, temp: string): string | null {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const f = (s: string): string => (platform === 'win32' ? s.toLowerCase() : s);
  const l = f(P.normalize(local));
  const t = f(P.normalize(temp));
  if (t === l) return 'historical exception refused: %TEMP% and %LOCALAPPDATA% are the same path';
  const sep = platform === 'win32' ? '\\' : '/';
  const prefix = l.endsWith(sep) ? l : `${l}${sep}`;
  if (!t.startsWith(prefix)) return null;
  const first = P.normalize(temp).slice(prefix.length).split(sep)[0] ?? '';
  if (isCandidate(first)) return 'historical exception refused: %TEMP% lies at or inside a %LOCALAPPDATA%\\br-s3-* (Design R) entry';
  return null;
}

// ---------------------------------------------------------------- O-L3 before/after reconciliation

/**
 * O-L3: the acknowledged set must be the same before and after a run. A
 * name appearing or disappearing during the run is a reconciliation
 * problem (never a pass). Between runs a subset is fine (not checked here).
 */
export function reconcileAcknowledged(before: readonly string[], after: readonly string[]): string[] {
  const out: string[] = [];
  for (const [when, list] of [['before', before], ['after', after]] as const) {
    const problem = acknowledgedListProblem(list);
    if (problem !== null) out.push(`the acknowledged historical names ${when} the run are not a valid record (${problem})`);
  }
  for (const n of after) if (!before.includes(n)) out.push(`acknowledged historical name ${n} appeared in the legacy %TEMP% listing during the run (unexplained; never touched)`);
  for (const n of before) if (!after.includes(n)) out.push(`acknowledged historical name ${n} disappeared from the legacy %TEMP% listing during the run (this run never touches %TEMP%; unexplained)`);
  return out;
}

// ---------------------------------------------------------------- A-030-02 exact record validation

/**
 * Why one recorded list of acknowledged names is not valid (null when it
 * is): it must be an array of strings, each an exact frozen name in the
 * grammar, without duplicates, also after ASCII folding or Unicode
 * upper-casing. Never normalizes: malformed evidence stays malformed.
 */
export function acknowledgedListProblem(list: unknown): string | null {
  if (!Array.isArray(list)) return 'not a list';
  const seen = new Set<string>();
  const seenFold = new Set<string>();
  for (const n of list as unknown[]) {
    if (typeof n !== 'string') return 'an element is not a name';
    if (!isAcknowledgedHistorical(n)) return 'a name is not in the recorded set';
    if (seen.has(n)) return 'a name occurs twice';
    if (seenFold.has(asciiFold(n)) || seenFold.has(n.toUpperCase())) return 'two names differ only in case';
    seen.add(n);
    seenFold.add(asciiFold(n));
    seenFold.add(n.toUpperCase());
  }
  return null;
}

/**
 * A-030-02 (005B.3F.3D.1): the acknowledged account of a report (stage C
 * evidence for stage D). Both lists validated independently, then exactly
 * the same membership; order alone may differ; empty lists and subsets of
 * the frozen set are valid.
 */
export function validateAcknowledgedRecord(before: unknown, after: unknown): { ok: true } | { ok: false; reason: string } {
  const pb = acknowledgedListProblem(before);
  if (pb !== null) return { ok: false, reason: `the acknowledged names before the run are not a valid record (${pb})` };
  const pa = acknowledgedListProblem(after);
  if (pa !== null) return { ok: false, reason: `the acknowledged names after the run are not a valid record (${pa})` };
  const b = before as string[];
  const a = after as string[];
  if (b.length !== a.length || !b.every((n) => a.includes(n)) || !a.every((n) => b.includes(n))) return { ok: false, reason: 'the acknowledged historical names changed during the run' };
  return { ok: true };
}

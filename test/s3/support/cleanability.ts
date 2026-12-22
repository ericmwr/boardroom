/**
 * Structural cleanability screen of native fixture descriptors (4C-3,
 * Assignment 008A; design: 005B.3F.4C record, section 14).
 *
 * Computes, from a synthetic SDDL form, which rights the current
 * (non-elevated) user would hold on a folder created with it below a
 * private case base, and whether they cover what the helper's reopen, the
 * probe and Node's `rmdir` ask for. Cloud regression only: a SCREEN of
 * descriptor text, never evidence that Windows grants the access or that a
 * removal succeeds (integrity labels, sharing, filters and undocumented
 * behaviour are outside it). Only a native run shows a removal.
 *
 * Conservative on purpose; every doubt fails the screen:
 *   - allows count only for the user's own SID, or OWNER RIGHTS when the
 *     user owns the object; never for a group, never for Administrators
 *     (deny-only in the token the suite requires);
 *   - denies count for every principal except SYSTEM, whatever their
 *     position (Administrators included: a deny-only group still denies);
 *   - without an OWNER RIGHTS entry the owner holds READ_CONTROL and
 *     WRITE_DAC implicitly; any such entry replaces them;
 *   - the parent may supply READ_ATTRIBUTES (its LIST right) and DELETE
 *     (its DELETE_CHILD right), but never a right the object itself denies,
 *     and never SYNCHRONIZE or READ_CONTROL;
 *   - an unprotected object also receives the parent's inheritable entries;
 *   - a missing or null DACL, an unknown entry or audit flags fail.
 */
import { type Ace, parseSddl, type ParsedSecurityDescriptor, RIGHT, SID_SYSTEM } from '../../../src/readiness/sddl.ts';

export const SYNCHRONIZE = 0x100000;
export const FILE_READ_ATTRIBUTES = 0x80;
export const FILE_LIST_DIRECTORY = 0x1;
const OWNER_RIGHTS = 'S-1-3-4';

/** What reopening, reading back and removing a fixture needs, by name. */
export const REQUIRED: Readonly<Record<string, number>> = { READ_CONTROL: RIGHT.READ_CONTROL, SYNCHRONIZE, READ_ATTRIBUTES: FILE_READ_ATTRIBUTES, DELETE: RIGHT.DELETE };

export type Source = 'object' | 'owner' | 'parent';
export interface Screen {
  cleanable: boolean;
  /** Where each required right comes from (missing rights are absent). */
  sources: Partial<Record<string, Source>>;
  missing: string[];
  /** Why the descriptor could not be judged at all (null: it was judged). */
  refused: string | null;
}

/** Generic rights expanded with the file mapping (all four include SYNCHRONIZE). */
export function fileMask(mask: number): number {
  let m = mask & 0x1fffff;
  if ((mask & RIGHT.GENERIC_ALL) !== 0) m |= RIGHT.FILE_ALL_ACCESS;
  if (((mask & RIGHT.GENERIC_READ) >>> 0) !== 0) m |= 0x120089;
  if ((mask & RIGHT.GENERIC_WRITE) !== 0) m |= 0x120116;
  if ((mask & RIGHT.GENERIC_EXECUTE) !== 0) m |= 0x1200a0;
  return m;
}

interface Rights {
  allowed: number;
  implicit: number;
  denied: number;
}

function rightsOf(sd: ParsedSecurityDescriptor, user: string, inherited: readonly Ace[]): Rights | string {
  if (sd.owner !== user) return 'the current user is not the owner';
  if (sd.dacl === null || sd.dacl.nullDacl) return 'no access list (a missing or null DACL is never created natively)';
  const aces = [...sd.dacl.aces, ...inherited];
  if (aces.some((a) => a.kind === 'other' || a.flags.other.length > 0)) return 'an entry of unknown effect';
  let allowed = 0;
  let denied = 0;
  for (const a of aces.filter((x) => !x.flags.IO)) {
    if (a.kind === 'deny' && a.sid !== SID_SYSTEM) denied |= fileMask(a.mask);
    if (a.kind === 'allow' && (a.sid === user || a.sid === OWNER_RIGHTS)) allowed |= fileMask(a.mask);
  }
  const implicit = aces.some((a) => a.sid === OWNER_RIGHTS) ? 0 : RIGHT.READ_CONTROL | RIGHT.WRITE_DAC;
  return { allowed, implicit, denied };
}

/** Screens one descriptor, applied to a folder directly below a parent with `parentSddl`. */
export function screenCleanability(sddl: string | undefined, parentSddl: string, user: string): Screen {
  const refuse = (refused: string): Screen => ({ cleanable: false, sources: {}, missing: Object.keys(REQUIRED), refused });
  if (sddl === undefined) return refuse('no synthetic form');
  const o = parseSddl(sddl);
  const p = parseSddl(parentSddl);
  if (!o.ok) return refuse(`not parseable: ${o.reason}`);
  if (!p.ok) return refuse(`parent not parseable: ${p.reason}`);
  const parent = rightsOf(p.sd, user, []);
  if (typeof parent === 'string') return refuse(`parent: ${parent}`);
  const inherited = o.sd.dacl?.protected === false ? (p.sd.dacl?.aces ?? []).filter((a) => a.flags.CI).map((a) => ({ ...a, flags: { ...a.flags, IO: false, ID: true } })) : [];
  const r = rightsOf(o.sd, user, inherited);
  if (typeof r === 'string') return refuse(r);
  const has = (mask: number, bit: number): boolean => (mask & bit) === bit;
  const parentRights = parent.allowed & ~parent.denied;
  const supplied = (has(parentRights, FILE_LIST_DIRECTORY) ? FILE_READ_ATTRIBUTES : 0) | (has(parentRights, RIGHT.FILE_DELETE_CHILD) ? RIGHT.DELETE : 0);
  const sources: Screen['sources'] = {};
  const missing: string[] = [];
  for (const [name, bit] of Object.entries(REQUIRED)) {
    if ((r.denied & bit) !== 0) missing.push(name);
    else if (has(r.allowed, bit)) sources[name] = 'object';
    else if (has(r.implicit, bit)) sources[name] = 'owner';
    else if (has(supplied, bit)) sources[name] = 'parent';
    else missing.push(name);
  }
  return { cleanable: missing.length === 0, sources, missing, refused: null };
}

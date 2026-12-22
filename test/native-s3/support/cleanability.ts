/**
 * Structural cleanability screen for native fixture descriptors
 * (Assignment 008A; owner decision 4C-3; design in the 005B.3F.4C
 * investigation record, section 14).
 *
 * Question it answers: given a descriptor's synthetic SDDL and the private
 * case base it is created under, do the entries structurally leave the
 * current (non-elevated) user the rights the suite needs to reopen the
 * folder (the helper's verification, the probe) and to remove it with one
 * non-recursive rmdir? A descriptor that fails can never be proven or
 * removed by the suite (Stage D Run 2: `empty-dacl`, F-3F4C-1; the same
 * conflict in `no-user-entry`, F-3F4C-3).
 *
 * EVIDENCE CLASS. This is a structural screen of synthetic descriptors,
 * computed from text. It is NOT Windows removal evidence and never
 * replaces it: a pass does not show that Windows grants the access or that
 * a removal succeeds (integrity labels, sharing modes, file-system filters
 * and other runtime factors are outside it). Only a native run observes
 * that. Nothing here may be reported as an observed removal.
 *
 * Rules (conservative; a doubt fails the screen):
 *   - the textual presence of a right is never taken as access: effective
 *     rights are computed (allows minus denies);
 *   - allows count only for the current user's SID, and for OWNER RIGHTS
 *     when the owner is the current user. Allows to groups (Users,
 *     Authenticated Users, Everyone) and to Administrators (deny-only in
 *     the filtered token the suite requires) and SYSTEM are not counted;
 *   - every deny counts, whatever its principal and position (stricter than
 *     section 14.4, which lists the user and the groups the user may belong
 *     to: an unknown SID may be such a group);
 *   - without an OWNER RIGHTS entry the owner keeps implicit READ_CONTROL
 *     and WRITE_DAC; with one, the implicit rights are replaced by what the
 *     OWNER RIGHTS entries grant;
 *   - for an unprotected descriptor the parent's inheritable entries apply
 *     too; inherit-only entries do not apply to the object itself;
 *   - the parent may supply FILE_READ_ATTRIBUTES (through its
 *     FILE_LIST_DIRECTORY) and DELETE (through its FILE_DELETE_CHILD), but
 *     never over an explicit deny of that right on the object (stricter
 *     than MS-FSA, on purpose); nothing supplies SYNCHRONIZE or
 *     READ_CONTROL but the object itself;
 *   - a null DACL, an entry type other than plain allow or deny, an object
 *     entry, an unknown flag or MAXIMUM_ALLOWED in a mask fails the screen
 *     (unknown effect).
 *
 * Pure: no file system, no process, no environment. Imported by the
 * descriptor guard (refusal before any helper starts) and by the cloud
 * suite (s42).
 */
import { type Ace, type ParsedSecurityDescriptor, parseSddl, RIGHT } from '../../../src/readiness/sddl.ts';
import { DESCRIPTORS, type DescriptorName, NATIVE_DESCRIPTORS, syntheticSddl } from './descriptors.ts';

/** How every result of this module must be described. */
export const CLEANABILITY_EVIDENCE_CLASS = 'structural screen of synthetic descriptors (cloud derivation); never Windows removal evidence';

const SYNCHRONIZE = 0x100000;
const FILE_READ_ATTRIBUTES = 0x80;
const FILE_LIST_DIRECTORY = 0x1;
const SID_OWNER_RIGHTS = 'S-1-3-4';

/** The rights the current user needs on a fixture folder, and what needs them. */
export const REQUIRED_RIGHTS: readonly { name: string; mask: number; neededBy: string }[] = [
  { name: 'READ_CONTROL', mask: RIGHT.READ_CONTROL, neededBy: "the helper's verification reopen and the probe's access-list read" },
  { name: 'SYNCHRONIZE', mask: SYNCHRONIZE, neededBy: "every synchronous open by path (the helper's reopen, rmdir)" },
  { name: 'FILE_READ_ATTRIBUTES', mask: FILE_READ_ATTRIBUTES, neededBy: "the helper's reopen and rmdir" },
  { name: 'DELETE', mask: RIGHT.DELETE, neededBy: 'the non-recursive rmdir' },
];

export interface CleanabilityResult {
  /** True only when every required right is structurally available. */
  cleanable: boolean;
  /** Names of the required rights that are not available. */
  missing: string[];
  /** Why the screen could not be completed or refused the descriptor (empty when it completed). */
  refusals: string[];
  /** Where each available required right comes from ('object' or 'parent'). */
  sources: Record<string, 'object' | 'parent'>;
  evidenceClass: typeof CLEANABILITY_EVIDENCE_CLASS;
}

/** Generic rights expanded with the file mapping; null when the mask holds a bit with an unknown effect. */
export function expandFileMask(mask: number): number | null {
  if ((mask & RIGHT.MAXIMUM_ALLOWED) !== 0 || (mask & RIGHT.ACCESS_SYSTEM_SECURITY) !== 0) return null;
  let m = mask >>> 0;
  let out = m & 0x001f01ff;
  if ((m & RIGHT.GENERIC_ALL) !== 0) out |= RIGHT.FILE_ALL_ACCESS;
  if ((m & RIGHT.GENERIC_READ) !== 0) out |= 0x120089;
  if ((m & RIGHT.GENERIC_WRITE) !== 0) out |= 0x120116;
  if ((m & RIGHT.GENERIC_EXECUTE) !== 0) out |= 0x1200a0;
  m &= ~(0x001f01ff | RIGHT.GENERIC_ALL | RIGHT.GENERIC_READ | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_EXECUTE);
  return (m >>> 0) === 0 ? out >>> 0 : null;
}

interface Effective {
  allowed: number;
  denied: number;
  refusals: string[];
}

/** Why an entry cannot be evaluated (null: a plain allow or deny this screen understands). */
function entryProblem(a: Ace): string | null {
  if (a.objectEntry || a.kind === 'other') return `an entry of type ${a.type} has an unknown effect`;
  if (a.flags.other.length > 0) return `an entry carries the flag ${a.flags.other.join(',')}, which this screen does not evaluate`;
  if (expandFileMask(a.mask) === null) return 'an entry carries a right with an unknown effect (maximum allowed, system security or an undefined bit)';
  return null;
}

/**
 * The current user's allowed and denied rights from one list of entries.
 * `forObject`: entries that apply to the folder itself (inherit-only ones
 * are skipped). Otherwise: the parent's entries a child folder inherits
 * (container-inherit only).
 */
function collect(aces: readonly Ace[], user: string, ownerIsUser: boolean, mode: 'object' | 'inherited-from-parent'): Effective & { ownerRightsEntry: boolean } {
  const e = { allowed: 0, denied: 0, refusals: [] as string[], ownerRightsEntry: false };
  for (const a of aces) {
    if (mode === 'object' && a.flags.IO) continue;
    if (mode === 'inherited-from-parent' && !a.flags.CI) continue;
    const why = entryProblem(a);
    if (why !== null) {
      e.refusals.push(why);
      continue;
    }
    const mask = expandFileMask(a.mask)!;
    if (a.sid === SID_OWNER_RIGHTS) e.ownerRightsEntry = true;
    if (a.kind === 'deny') e.denied |= mask;
    else if (a.sid === user || (a.sid === SID_OWNER_RIGHTS && ownerIsUser)) e.allowed |= mask;
  }
  return e;
}

function parsed(sddl: string, what: string): { sd: ParsedSecurityDescriptor } | { refusal: string } {
  const p = parseSddl(sddl);
  if (!p.ok) return { refusal: `${what}: the strict parser refused the descriptor (${p.reason})` };
  if (p.sd.dacl === null) return { refusal: `${what}: no access list part` };
  if (p.sd.dacl.nullDacl) return { refusal: `${what}: a null DACL is never screened (never created natively, A-025-03)` };
  return { sd: p.sd };
}

/**
 * Screens one descriptor (SDDL text) created under `parentSddl` for the
 * user `user` (a SID). A structural result only: see the module comment.
 */
export function screenCleanability(sddl: string, parentSddl: string, user: string): CleanabilityResult {
  const fail = (refusals: string[], missing: string[] = REQUIRED_RIGHTS.map((r) => r.name)): CleanabilityResult => ({ cleanable: false, missing, refusals, sources: {}, evidenceClass: CLEANABILITY_EVIDENCE_CLASS });
  const o = parsed(sddl, 'descriptor');
  if ('refusal' in o) return fail([o.refusal]);
  const p = parsed(parentSddl, 'parent');
  if ('refusal' in p) return fail([p.refusal]);
  const od = o.sd.dacl!;
  const pd = p.sd.dacl!;
  // The stated parent assumption, checked: a protected base owned by the user (the private case base).
  if (!pd.protected) return fail(['parent: the case base is assumed protected (private descriptor); this one is not']);
  if (p.sd.owner !== user) return fail(['parent: the case base is assumed to be owned by the current user']);

  const ownerIsUser = o.sd.owner === user;
  const own = collect(od.aces, user, ownerIsUser, 'object');
  const inherited = od.protected ? null : collect(pd.aces, user, ownerIsUser, 'inherited-from-parent');
  const refusals = [...own.refusals, ...(inherited?.refusals ?? [])];
  let allowed = own.allowed | (inherited?.allowed ?? 0);
  const denied = own.denied | (inherited?.denied ?? 0);
  const ownerRightsEntry = own.ownerRightsEntry || (inherited?.ownerRightsEntry ?? false);
  // Owner's implicit rights, only without any OWNER RIGHTS entry.
  if (ownerIsUser && !ownerRightsEntry) allowed |= RIGHT.READ_CONTROL | RIGHT.WRITE_DAC;
  const objectRights = (allowed & ~denied) >>> 0;

  // The parent's own rights for the user (what it grants over its children).
  const par = collect(pd.aces, user, true, 'object');
  refusals.push(...par.refusals.map((r) => `parent: ${r}`));
  let parentAllowed = par.allowed;
  if (!par.ownerRightsEntry) parentAllowed |= RIGHT.READ_CONTROL | RIGHT.WRITE_DAC;
  const parentRights = (parentAllowed & ~par.denied) >>> 0;
  const fromParent: Record<number, boolean> = {
    [FILE_READ_ATTRIBUTES]: (parentRights & FILE_LIST_DIRECTORY) !== 0,
    [RIGHT.DELETE]: (parentRights & RIGHT.FILE_DELETE_CHILD) !== 0,
  };

  const sources: Record<string, 'object' | 'parent'> = {};
  const missing: string[] = [];
  for (const r of REQUIRED_RIGHTS) {
    if ((objectRights & r.mask) !== 0) sources[r.name] = 'object';
    else if (fromParent[r.mask] === true && (denied & r.mask) === 0) sources[r.name] = 'parent';
    else missing.push(r.name);
  }
  if (refusals.length > 0) return fail(refusals, missing.length > 0 ? missing : REQUIRED_RIGHTS.map((r) => r.name));
  return { cleanable: missing.length === 0, missing, refusals: [], sources, evidenceClass: CLEANABILITY_EVIDENCE_CLASS };
}

/** A fixed synthetic user SID for the screen (no real account; the result does not depend on its value). */
export const SCREEN_USER = 'S-1-5-21-1111111111-2222222222-3333333333-1001';

/** Screens a descriptor of the table by name, under a private case base. */
export function screenDescriptor(name: DescriptorName): CleanabilityResult {
  return screenCleanability(syntheticSddl(name, SCREEN_USER), syntheticSddl('private', SCREEN_USER), SCREEN_USER);
}

/**
 * Why a descriptor may not be created natively (null: it may). Used by the
 * descriptor guard before any helper starts, so that a descriptor added to
 * the native set without passing the screen is refused with nothing
 * started, whatever the cloud suite's state.
 */
export function nativeCreationProblem(name: string): string | null {
  const spec = DESCRIPTORS.find((d) => d.name === name);
  if (spec === undefined) return `unknown descriptor ${name}`;
  if (spec.native === 'excluded') return `the ${name} variant is excluded from native execution (A-025-03); it stays simulation-only`;
  if (spec.native === 'simulation-only') return `the ${name} variant is retired from native creation (008A, 4C-1 and 4C-2: the current user could not reopen or remove it); it stays simulation-only`;
  const s = screenDescriptor(spec.name);
  if (!s.cleanable) return `the ${name} descriptor fails the structural cleanability screen (${[...s.refusals, ...(s.missing.length > 0 ? [`the current user would lack ${s.missing.join(', ')}`] : [])].join('; ')}); it may not be created natively`;
  return null;
}

/** Every native descriptor with its screen result (the cloud regression, 4C-3). */
export function screenNativeDescriptors(): { name: DescriptorName; result: CleanabilityResult }[] {
  return NATIVE_DESCRIPTORS.map((name) => ({ name, result: screenDescriptor(name) }));
}

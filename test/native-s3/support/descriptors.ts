/**
 * The eight creation descriptors of proposal section 9.3 (the production
 * `private` and the seven fixed test variants), with the outcome the
 * strict SDDL evaluator gives each (Assignment 005B.3E, task section 4).
 *
 * The descriptors themselves are compiled into the separately pinned
 * test-variant helper (native/win-workroot-helper, -DBOARDROOM_WORKROOT_TESTING);
 * nothing here can set a permission. This table is what the native rows
 * S3-W09 to S3-W11 compare the probe's read-back against, and what the
 * cloud test s24 re-derives from synthetic SDDL of the same shape, so the
 * expectations are checked by the same evaluator before any native run.
 *
 * Purpose, intended access, cleanup and leftover guidance for each are in
 * the 005B.3E implementation record, section 6.
 *
 * Assignment 008A (owner decisions 4C-1, 4C-2): `empty-dacl` and
 * `no-user-entry` are retired from native creation ('simulation-only').
 * Both withhold SYNCHRONIZE from the current user, so the helper cannot
 * reopen the folder it created and the suite cannot prove or remove it
 * (Stage D Run 2, F-3F4C-1, F-3F4C-3). Their evaluator verdicts stay covered
 * in the cloud (s24, s42). Every native descriptor must pass the structural
 * cleanability screen of `cleanability.ts` (4C-3); adding a descriptor
 * here with `native: 'included'` that fails it is refused before any
 * helper starts (descriptor-guard.ts) and fails the cloud suite (s42).
 */
import type { ContractOutcome } from '../../../src/readiness/sddl.ts';

export type DescriptorName = 'private' | 'extra-users-read' | 'not-protected' | 'null-dacl' | 'empty-dacl' | 'deny-user-ea' | 'owner-rights' | 'no-user-entry';

export interface DescriptorSpec {
  name: DescriptorName;
  /** SDDL shape at creation (<user> = the current user). */
  sddl: string;
  /** Matrix row that uses it. */
  row: string;
  /** Weakened: grants or withholds access beyond the private contract A set (needs a private base and %TEMP%). */
  weakened: boolean;
  /** Contract A on the read-back (helper handle and probe). */
  contractA: ContractOutcome;
  confidentiality: 'PRIVATE' | 'NOT_PRIVATE' | 'UNCERTAIN' | 'not-asserted';
  usability: 'USABLE' | 'NOT_USABLE' | 'UNCERTAIN' | 'NOT_EVALUATED' | 'not-asserted';
  /** Who other than the current user, SYSTEM and Administrators gets any access to the folder itself. */
  othersAccess: string;
  /** Can the current user list it (and therefore could anything ever be placed in it by the test)? The tests never populate weakened fixtures. */
  userCanList: boolean;
  /**
   * A-025-03: may the native suite create it? 'excluded' (null-dacl only):
   * never created natively, outside the proposed E-2 (ii) authorization,
   * its verdict stays simulation-only (S3-L25, s24); using it natively
   * would need a separate explicit authorization and a distinct opt-in
   * that does not exist in this suite.
   *
   * 'simulation-only' (008A, 4C-1 and 4C-2): retired from native creation
   * because the current user could not reopen or remove the folder; the
   * verdict stays covered by the cloud evaluator tests. No option enables it.
   */
  native: 'included' | 'excluded' | 'simulation-only';
  /** 008A: native evidence that exists from before the retirement (history only; never gate evidence for a new fingerprint). */
  nativeHistory?: string;
}

export const DESCRIPTORS: readonly DescriptorSpec[] = [
  { name: 'private', sddl: 'O:<user>D:PAI(A;OICI;FA;;;<user>)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)', row: 'S3-W02 to W06, W12 to W14, W16, W24 to W29', weakened: false, contractA: 'MET', confidentiality: 'PRIVATE', usability: 'USABLE', othersAccess: 'none', userCanList: true, native: 'included' },
  { name: 'extra-users-read', sddl: 'private + (A;OICI;0x1200a9;;;BU)', row: 'S3-W09', weakened: true, contractA: 'NOT_MET', confidentiality: 'NOT_PRIVATE', usability: 'USABLE', othersAccess: 'Users: read and list (no write, no delete)', userCanList: true, native: 'included' },
  { name: 'not-protected', sddl: 'private without P (the base\'s inheritable entries flow in)', row: 'S3-W09', weakened: true, contractA: 'NOT_MET', confidentiality: 'not-asserted', usability: 'not-asserted', othersAccess: 'only what the private base passes down (none when the base is private)', userCanList: true, native: 'included' },
  { name: 'null-dacl', sddl: 'O:<user>D:NO_ACCESS_CONTROL', row: 'S3-W10', weakened: true, contractA: 'NOT_MET', confidentiality: 'NOT_PRIVATE', usability: 'NOT_EVALUATED', othersAccess: 'EVERYONE, every right including write, delete, change permissions and take ownership (by full path; see the residual exposure)', userCanList: true, native: 'excluded' },
  { name: 'empty-dacl', sddl: 'O:<user>D:P (no entries)', row: 'S3-W10 (simulation only)', weakened: true, contractA: 'NOT_MET', confidentiality: 'PRIVATE', usability: 'NOT_USABLE', othersAccess: 'none (nobody; the owner keeps only the implicit read-control and change-permissions rights)', userCanList: false, native: 'simulation-only', nativeHistory: 'read-back observed once natively (Stage D Run 2, fingerprint eb87528b14a1811e): contract A NOT_MET, PRIVATE, NOT_USABLE; the helper could not verify it (created-unverifiable) and its removal was never observed by the suite' },
  { name: 'deny-user-ea', sddl: 'private + (D;;0x10;;;<user>) (deny write extended attributes only)', row: 'S3-W11', weakened: true, contractA: 'UNCERTAIN', confidentiality: 'UNCERTAIN', usability: 'UNCERTAIN', othersAccess: 'none', userCanList: true, native: 'included' },
  { name: 'owner-rights', sddl: 'private + (A;;0x1200a9;;;OW)', row: 'S3-W11', weakened: true, contractA: 'NOT_MET', confidentiality: 'NOT_PRIVATE', usability: 'USABLE', othersAccess: 'none beyond the owner (OWNER RIGHTS limits the owner itself; counted as another principal by the strict rule)', userCanList: true, native: 'included' },
  { name: 'no-user-entry', sddl: 'O:<user>D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)', row: 'S3-W11 (simulation only)', weakened: true, contractA: 'NOT_MET', confidentiality: 'PRIVATE', usability: 'NOT_USABLE', othersAccess: 'none', userCanList: false, native: 'simulation-only' },
];

/** The descriptors the native suite may create (A-025-03: never null-dacl; 008A: never empty-dacl or no-user-entry). */
export const NATIVE_DESCRIPTORS: readonly DescriptorName[] = DESCRIPTORS.filter((d) => d.native === 'included').map((d) => d.name);

export function descriptor(name: DescriptorName): DescriptorSpec {
  const d = DESCRIPTORS.find((x) => x.name === name);
  if (d === undefined) throw new Error(`unknown descriptor ${name}`);
  return d;
}

/** Synthetic SDDL of each shape for a given user SID (cloud derivation of the expectations, s24). */
export function syntheticSddl(name: DescriptorName, user: string): string {
  const p = `(A;OICI;FA;;;${user})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
  switch (name) {
    case 'private':
      return `O:${user}D:PAI${p}`;
    case 'extra-users-read':
      return `O:${user}D:PAI${p}(A;OICI;0x1200a9;;;BU)`;
    case 'not-protected':
      return `O:${user}D:AI${p}(A;OICIID;FA;;;${user})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)`;
    case 'null-dacl':
      return `O:${user}D:NO_ACCESS_CONTROL`;
    case 'empty-dacl':
      return `O:${user}D:PAI`;
    case 'deny-user-ea':
      return `O:${user}D:PAI(D;;0x10;;;${user})${p}`;
    case 'owner-rights':
      return `O:${user}D:PAI${p}(A;;0x1200a9;;;OW)`;
    case 'no-user-entry':
      return `O:${user}D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
  }
}

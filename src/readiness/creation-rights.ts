/**
 * G10 (AM-4; approved with S4-1, Assignment 009B): no principal other than
 * the current user, SYSTEM and Administrators may create entries in a
 * folder. Contract J applies it to %LOCALAPPDATA%, so nobody else can plant
 * the Boardroom folder there.
 *
 * Pure. Same rule as the accepted fixture rule of the S3 native suite
 * (005B.3F.2), which stays byte-identical with its evidence; s45 compares
 * the two on one table. No principal is trusted by name: a sandbox group,
 * an unresolved SID and a capability SID are all "other".
 */
import { type EvaluationContext, parseSddl, PrincipalClassifier, RIGHT } from './sddl.ts';

export type CreationRightsVerdict = 'PASS' | 'FAIL' | 'UNCERTAIN';

/** FILE_ADD_FILE, FILE_ADD_SUBDIRECTORY and the generic rights that include them. */
const CREATE_RIGHTS = 0x2 | 0x4 | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_ALL;
/** The specific, standard and generic rights a file-system entry may carry (as sddl.ts). */
const KNOWN_RIGHTS = 0x001f01ff | RIGHT.GENERIC_ALL | RIGHT.GENERIC_EXECUTE | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_READ;

export function evaluateParentCreation(sddl: string | null, ctx: EvaluationContext): CreationRightsVerdict {
  if (ctx.token === null || ctx.token.elevated || sddl === null) return 'UNCERTAIN';
  const p = parseSddl(sddl);
  if (!p.ok || p.sd.dacl === null) return 'UNCERTAIN';
  if (p.sd.dacl.nullDacl) return 'FAIL';
  const pc = new PrincipalClassifier(ctx.token.userSid);
  let verdict: CreationRightsVerdict = 'PASS';
  for (const a of p.sd.dacl.aces) {
    // Inherit-only entries apply to children only; deny entries only remove rights.
    if (a.flags.IO || a.kind === 'deny' || pc.kind(a.sid) !== 'other') continue;
    const mayCreate = (a.mask & CREATE_RIGHTS) !== 0;
    if (a.kind === 'allow' && mayCreate) return 'FAIL';
    // An unknown entry type that could grant creation, or rights outside the file-system set: not decidable.
    if (mayCreate || (a.mask & ~KNOWN_RIGHTS) !== 0) verdict = 'UNCERTAIN';
  }
  return verdict;
}

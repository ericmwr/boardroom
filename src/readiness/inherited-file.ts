/**
 * The access list of a file created inside a private Boardroom folder
 * (Assignment 010A). Contract C (sddl.ts) describes a folder: its inherited
 * entries carry OICI. A file is no container, so the same entries appear on
 * it with the inherited flag alone (F-3F4A-1, observed on Windows in the
 * accepted native rows).
 *
 * MET: owner current user; the access list is not protected; exactly three
 * entries, each a plain inherited Full control entry, one each for the
 * current user, SYSTEM and Administrators. Anything not fully understood is
 * UNCERTAIN, never MET.
 *
 * Pure. Same rule as the accepted native-suite rule, which stays unchanged
 * with its evidence; s48 compares the two on one table.
 */
import { type EvaluationContext, parseSddl, PrincipalClassifier, RIGHT } from './sddl.ts';

export type InheritedFileVerdict = 'MET' | 'NOT_MET' | 'UNCERTAIN';

export function evaluateInheritedFile(sddl: string | null, ctx: EvaluationContext): InheritedFileVerdict {
  if (ctx.token === null || ctx.token.elevated || sddl === null) return 'UNCERTAIN';
  const p = parseSddl(sddl);
  if (!p.ok || p.sd.dacl === null || p.sd.owner === null) return 'UNCERTAIN';
  const { dacl, owner } = p.sd;
  if (dacl.nullDacl || dacl.aces.length === 0) return 'NOT_MET';
  if (dacl.aces.some((a) => a.kind !== 'allow')) return 'UNCERTAIN';
  const pc = new PrincipalClassifier(ctx.token.userSid);
  if (pc.kind(owner) !== 'current-user' || dacl.protected || dacl.aces.length !== 3) return 'NOT_MET';
  const inheritedFull = dacl.aces.every((a) => a.mask === RIGHT.FILE_ALL_ACCESS && a.flags.ID && !a.flags.OI && !a.flags.CI && !a.flags.NP && !a.flags.IO && a.flags.other.length === 0);
  const kinds = new Set(dacl.aces.map((a) => pc.kind(a.sid)));
  return inheritedFull && kinds.size === 3 && !kinds.has('other') ? 'MET' : 'NOT_MET';
}

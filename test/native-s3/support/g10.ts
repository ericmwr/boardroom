/**
 * G10 for the S3 native fixture parent only (Assignment 005B.3F.2, design
 * R; proposal AM-4 in docs/milestones/005B.3F.1-proposed-architecture-amendments.md).
 *
 * Fixture-support logic, deliberately NOT in src/: production G9, contract
 * J, the journal location and every readiness classification are
 * unchanged. A production G10 belongs to the separate contract J amendment
 * (AM-1, AM-4), which is not authorized.
 *
 * Rule: on the direct parent of the run container (the user's Local
 * application data folder), no principal outside {current user, SYSTEM,
 * Administrators} holds, in an effective (not inherit-only) allow entry,
 * FILE_ADD_FILE, FILE_ADD_SUBDIRECTORY, GENERIC_WRITE, GENERIC_ALL or
 * Full control. Deny entries only remove rights and are ignored. Any entry
 * type that is not a plain allow or deny entry (object, callback,
 * conditional, audit or unknown) and that could carry such a right, or a
 * mask with bits outside the file-system set, makes the result UNCERTAIN.
 * A null DACL fails; a missing or unparseable descriptor, a missing or
 * elevated token is UNCERTAIN.
 *
 * Nothing here trusts CodexSandboxUsers, an unresolved SID or a capability
 * SID: every principal other than the three is "foreign", whatever it is.
 */
import { type EvaluationContext, parseSddl, PrincipalClassifier, RIGHT } from '../../../src/readiness/sddl.ts';

export type G10Verdict = 'PASS' | 'FAIL' | 'UNCERTAIN';

export interface G10Result {
  verdict: G10Verdict;
  findings: string[];
}

/** FILE_ADD_FILE (= FILE_WRITE_DATA on a directory). */
export const FILE_ADD_FILE = 0x2;
/** FILE_ADD_SUBDIRECTORY (= FILE_APPEND_DATA on a directory). */
export const FILE_ADD_SUBDIRECTORY = 0x4;
const CREATE_RIGHTS = FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_ALL;
/** The specific, standard and generic rights a file-system entry may carry (as sddl.ts). */
const KNOWN_RIGHTS = 0x001f01ff | RIGHT.GENERIC_ALL | RIGHT.GENERIC_EXECUTE | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_READ;

export function evaluateCreationRights(sddl: string | null, ctx: EvaluationContext): G10Result {
  if (ctx.token === null) return { verdict: 'UNCERTAIN', findings: ['G10: token information unavailable.'] };
  if (ctx.token.elevated) return { verdict: 'UNCERTAIN', findings: ['G10: elevated token (I-2); not evaluated.'] };
  if (sddl === null) return { verdict: 'UNCERTAIN', findings: ['G10: the security descriptor was not read.'] };
  const p = parseSddl(sddl);
  if (!p.ok) return { verdict: 'UNCERTAIN', findings: [`G10: ${p.reason}.`] };
  if (p.sd.dacl === null) return { verdict: 'UNCERTAIN', findings: ['G10: no DACL.'] };
  if (p.sd.dacl.nullDacl) return { verdict: 'FAIL', findings: ['G10: null DACL (everyone may create entries).'] };
  const pc = new PrincipalClassifier(ctx.token.userSid);
  let verdict: G10Verdict = 'PASS';
  const findings: string[] = [];
  for (const a of p.sd.dacl.aces) {
    if (a.flags.IO) continue; // inherit-only: applies to children, not to this folder
    if (a.kind === 'deny') continue;
    const k = pc.kind(a.sid);
    if (k === 'current-user' || k === 'system' || k === 'administrators') continue;
    if (a.kind === 'other') {
      if ((a.mask & CREATE_RIGHTS) !== 0 || (a.mask & ~KNOWN_RIGHTS) !== 0) {
        if (verdict !== 'FAIL') verdict = 'UNCERTAIN';
        findings.push(`G10: ${a.type}${a.objectEntry ? ' object' : ''} entry for ${pc.label(a.sid)} that could grant creation rights; not evaluated.`);
      }
      continue;
    }
    if ((a.mask & ~KNOWN_RIGHTS) !== 0) {
      if (verdict !== 'FAIL') verdict = 'UNCERTAIN';
      findings.push(`G10: entry for ${pc.label(a.sid)} carries rights outside the file-system set; not evaluated.`);
    }
    const hits: string[] = [];
    if ((a.mask & FILE_ADD_FILE) !== 0) hits.push('FILE_ADD_FILE');
    if ((a.mask & FILE_ADD_SUBDIRECTORY) !== 0) hits.push('FILE_ADD_SUBDIRECTORY');
    if ((a.mask & RIGHT.GENERIC_WRITE) !== 0) hits.push('GENERIC_WRITE');
    if ((a.mask & RIGHT.GENERIC_ALL) !== 0) hits.push('GENERIC_ALL');
    if (hits.length > 0) {
      verdict = 'FAIL';
      findings.push(`G10: ${pc.label(a.sid)} holds ${hits.join(', ')}${a.flags.ID ? ' (inherited)' : ''}.`);
    }
  }
  if (findings.length === 0) findings.push('G10 passed: no other principal holds a creation right (FILE_ADD_FILE, FILE_ADD_SUBDIRECTORY, GENERIC_WRITE, GENERIC_ALL, Full control) in an effective allow entry.');
  return { verdict, findings };
}

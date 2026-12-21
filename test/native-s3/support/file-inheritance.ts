/**
 * The file rule of S3-W02 and S3-W09 (Assignment 005B.3F.4A, finding
 * F-3F4A-1): "a file created inside attempts\ inherits exactly the three
 * entries" (acceptance matrix S3-W02; 005A section 5, contract C: "Files a
 * provider creates inside inherit A;ID;FA for the same three principals").
 *
 * Pure and test-only: never imported by src/ or tools/; production
 * contracts A to D, J and G9 in src/readiness/sddl.ts are unchanged.
 *
 * Why a separate rule: evaluateInheritedContract('C') is written for the
 * attempt FOLDER and requires every inherited entry to carry OICI. A file is
 * not a container: an OICI entry it inherits becomes an effective entry
 * with only the inherited flag (ID) (the repository's own file fixtures,
 * test/readiness/helpers.ts SDDL_PRIVATE_FILE, have that shape). Applied
 * to a file, the folder rule could therefore never be MET. This rule is
 * exactly as strict for a non-container: owner the current user; DACL not
 * protected; no explicit entry; exactly three entries; each a plain allow
 * entry with rights exactly Full control (FA) and flags exactly ID (no OI,
 * CI, NP, IO or other flag), one each for the current user, SYSTEM and
 * Administrators. Anything it does not fully understand is UNCERTAIN, never
 * MET.
 *
 * Reports name principals only by class ("current user", "SYSTEM",
 * "Administrators", "other (n)"): never a SID, a descriptor, a user name
 * or a path.
 */
import { type EvaluationContext, parseSddl, PrincipalClassifier, type PrincipalKind, RIGHT, rightsLabel } from '../../../src/readiness/sddl.ts';

export type FileInheritanceOutcome = 'MET' | 'NOT_MET' | 'UNCERTAIN';

export interface FileInheritanceResult {
  outcome: FileInheritanceOutcome;
  /** Rule identifiers and short sanitized reasons. */
  findings: string[];
  /** Sanitized entry shapes: "<principal class> <type> <rights> <flags>". */
  entries: string[];
}

const TRUSTED: readonly { kind: PrincipalKind; label: string }[] = [
  { kind: 'current-user', label: 'current user' },
  { kind: 'system', label: 'SYSTEM' },
  { kind: 'administrators', label: 'Administrators' },
];

const uncertain = (why: string, entries: string[] = []): FileInheritanceResult => ({ outcome: 'UNCERTAIN', findings: [why], entries });

export function evaluateInheritedFile(sddl: string | null, ctx: EvaluationContext): FileInheritanceResult {
  if (ctx.token === null) return uncertain('Token information unavailable; not evaluated.');
  if (ctx.token.elevated) return uncertain('I-2: the token is elevated; not evaluated.');
  if (sddl === null) return uncertain('G1: the file\'s security descriptor was not read.');
  const p = parseSddl(sddl);
  if (!p.ok) return uncertain(`G1: ${p.reason}.`);
  const sd = p.sd;
  const pc = new PrincipalClassifier(ctx.token.userSid);
  if (sd.dacl === null) return uncertain('G2: no DACL in the security descriptor.');
  const entries = sd.dacl.aces.map((a) => {
    const f = `${a.flags.OI ? 'OI' : ''}${a.flags.CI ? 'CI' : ''}${a.flags.NP ? 'NP' : ''}${a.flags.IO ? 'IO' : ''}${a.flags.ID ? 'ID' : ''}${a.flags.other.join('')}`;
    return `${pc.label(a.sid)} ${a.type}${a.objectEntry ? ' object' : ''} ${rightsLabel(a.mask)} ${f === '' ? '-' : f}`;
  });
  if (sd.owner === null) return uncertain('G7: owner not present in the security descriptor.', entries);
  if (sd.dacl.nullDacl) return { outcome: 'NOT_MET', findings: ['G3: null DACL (grants everyone full access).'], entries };
  const aces = sd.dacl.aces;
  if (aces.length === 0) return { outcome: 'NOT_MET', findings: ['G4: empty DACL (grants nobody access).'], entries };
  const nonAllow = aces.filter((a) => a.kind !== 'allow');
  if (nonAllow.length > 0) return uncertain(`G5: ${nonAllow.length} entr${nonAllow.length === 1 ? 'y is' : 'ies are'} not a plain allow entry; not evaluated.`, entries);
  const findings: string[] = [];
  const ownerKind = pc.kind(sd.owner);
  if (ownerKind !== 'current-user') findings.push(`G7: owner is ${pc.label(sd.owner)}, not the current user.`);
  const others = aces.filter((a) => pc.kind(a.sid) === 'other');
  if (others.length > 0) findings.push(`G6: entr${others.length === 1 ? 'y' : 'ies'} for ${[...new Set(others.map((a) => pc.label(a.sid)))].join(', ')}.`);
  if (sd.dacl.protected) findings.push('File rule: the DACL is protected; the file must inherit from attempts\\.');
  const explicit = aces.filter((a) => !a.flags.ID);
  if (explicit.length > 0) findings.push(`File rule: ${explicit.length} explicit entr${explicit.length === 1 ? 'y' : 'ies'} (none allowed).`);
  for (const t of TRUSTED) {
    const mine = aces.filter((a) => pc.kind(a.sid) === t.kind);
    const exact = mine.length === 1 && mine[0]!.mask === RIGHT.FILE_ALL_ACCESS && mine[0]!.flags.ID && !mine[0]!.flags.OI && !mine[0]!.flags.CI && !mine[0]!.flags.NP && !mine[0]!.flags.IO && mine[0]!.flags.other.length === 0;
    if (!exact) findings.push(`File rule: ${mine.length === 0 ? 'no entry' : mine.length > 1 ? 'more than one entry' : 'the entry is not exactly inherited Full control (flags ID only)'} for ${t.label}.`);
  }
  if (aces.length !== 3) findings.push(`File rule: ${aces.length} entries, not exactly three.`);
  return findings.length === 0
    ? { outcome: 'MET', findings: ['File rule met: owner current user; inheritance enabled; exactly three inherited Full control entries (flags ID only) for the current user, SYSTEM and Administrators.'], entries }
    : { outcome: 'NOT_MET', findings, entries };
}

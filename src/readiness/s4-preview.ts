/**
 * S4 preview (Assignment 009A): read-only, advisory decision logic for the
 * creation of the real work root under the PROPOSED contract J (decision
 * D-3: AM-1 with AM-4/G10, not approved) and the proposed private creation
 * of %LOCALAPPDATA%\Boardroom (AM-2).
 *
 * It authorizes nothing and changes nothing. The accepted contract J
 * (journal-evidence.ts) stays the only authority: this result never feeds
 * the journal's trust, the work-root status, a readiness class or the
 * writer, and `authoritative` and `creationAuthorized` are always false. It
 * exists so that one read-only readiness run can show whether the proposed
 * rules would hold on a PC before anyone relies on them.
 *
 * Inputs are the answers the readiness run already has: the single probe
 * run (which already covers the whole journal chain) and Node's second
 * detection through a fresh ordered guard. No file content is read, no
 * folder is listed, no process is started.
 *
 * Proposed rules, root to leaf:
 *   - drive root down to and including %LOCALAPPDATA%: integrity only. Both
 *     reparse detections, G9 and the A-3A-1 owner set. Another principal
 *     may read these folders but not delete or replace them;
 *   - %LOCALAPPDATA% itself, additionally: no other principal may create
 *     entries in it (G10), so nobody can plant a Boardroom folder;
 *   - Boardroom\, state\ and the journal: private, exactly as today.
 */
import { evaluateContractJ } from './journal-evidence.ts';
import { FsGuard } from './fs-guard.ts';
import type { SecurityProbeResult } from './metadata-probe.ts';
import { ancestorOwnerClass, evaluateAncestorRights, evaluateContractD, type EvaluationContext, ownerClassAllowed, parseSddl, PrincipalClassifier, RIGHT } from './sddl.ts';
import type { S4PreviewReport } from './types.ts';
import type { WorkRootOutcome } from './work-root.ts';
import type { JournalLocation } from '../workroot/journal-location.ts';
import { MAX_JOURNAL_BYTES } from '../workroot/journal-schema.ts';

// ---------------------------------------------------------------------------
// G10 (AM-4): creation rights of other principals on a folder
// ---------------------------------------------------------------------------

export type CreationRightsVerdict = 'PASS' | 'FAIL' | 'UNCERTAIN';

/** FILE_ADD_FILE, FILE_ADD_SUBDIRECTORY and the generic rights that include them. */
const CREATE_RIGHTS = 0x2 | 0x4 | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_ALL;
/** The specific, standard and generic rights a file-system entry may carry (as sddl.ts). */
const KNOWN_RIGHTS = 0x001f01ff | RIGHT.GENERIC_ALL | RIGHT.GENERIC_EXECUTE | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_READ;

/**
 * G10: no principal other than the current user, SYSTEM and Administrators
 * may create entries in the folder. Same rule as the accepted fixture rule
 * (005B.3F.2), which stays byte-identical with the accepted S3 evidence;
 * s45 compares the two on one table.
 */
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

// ---------------------------------------------------------------------------
// The proposed contract J
// ---------------------------------------------------------------------------

export type ProposedChain = S4PreviewReport['proposedChain'] & {
  creationRights: S4PreviewReport['creationRights'];
  boardroomFolder: S4PreviewReport['boardroomFolder'];
  journalPresent: boolean;
};

export function evaluateProposedChain(loc: JournalLocation, guard: FsGuard, token: SecurityProbeResult['token']): ProposedChain {
  let creationRights: ProposedChain['creationRights'] = 'NOT_EVALUATED';
  let boardroomFolder: ProposedChain['boardroomFolder'] = 'not-evaluated';
  const result = (status: ProposedChain['status'], reason: string, journalPresent = false): ProposedChain => ({ status, reason, creationRights, boardroomFolder, journalPresent });
  if (token === null) return result('UNCERTAIN', 'The current token could not be read.');
  if (token.elevated) return result('UNCERTAIN', 'I-2: the diagnostic runs elevated; nothing is evaluated.');
  const ctx: EvaluationContext = { token };
  const anchorDepth = loc.chain.findIndex((c) => c.path === loc.anchor);
  if (anchorDepth < 0) return result('UNCERTAIN', 'The local application data folder is not part of the journal chain.');
  for (const [i, c] of loc.chain.entries()) {
    const own = i > anchorDepth;
    const first = i === anchorDepth + 1;
    const v = guard.dir(c.path);
    if (v.state === 'absent') {
      if (!own) return result('UNCERTAIN', `The folder ${c.label} does not exist.`);
      if (first) boardroomFolder = 'absent';
      return result('HOLDS', 'Every folder down to %LOCALAPPDATA% passes the proposed integrity rules; the remaining folders do not exist yet.');
    }
    if (v.state === 'link' || v.state === 'reparse-point' || v.state === 'not-a-directory') {
      if (first) boardroomFolder = 'refused';
      return result('FAILS', `${c.label} is ${v.state === 'not-a-directory' ? 'not a folder' : 'a link, junction or other reparse point'}.`);
    }
    if (v.state !== 'directory') return result('UNCERTAIN', `The folder ${c.label} could not be verified (${v.state}).`);
    const sddl = v.probe?.sddl ?? null;
    if (own) {
      const d = evaluateContractD(sddl, ctx).outcome;
      if (d === 'MET') {
        if (first) boardroomFolder = 'private';
        continue;
      }
      if (d !== 'NOT_MET') return result('UNCERTAIN', `The access list of ${c.label} could not be evaluated.`);
      if (first) boardroomFolder = 'refused';
      return result('FAILS', `${c.label} exists but is not private to the current user. Boardroom never repairs or adopts it.`);
    }
    const g9 = evaluateAncestorRights(sddl, ctx).verdict;
    if (g9 === 'FAIL') return result('FAILS', `G9: ${c.label} could be deleted or replaced by another principal.`);
    if (g9 !== 'PASS') return result('UNCERTAIN', `G9 could not be evaluated on ${c.label}.`);
    const owner = ownerClassAllowed(ancestorOwnerClass(sddl, ctx));
    if (owner === 'outside-allowed-set') return result('FAILS', `A-3A-1: the owner of ${c.label} is outside the accepted set.`);
    if (owner !== 'allowed') return result('UNCERTAIN', `A-3A-1: the owner of ${c.label} could not be established.`);
    if (i === anchorDepth) {
      creationRights = evaluateParentCreation(sddl, ctx);
      if (creationRights === 'FAIL') return result('FAILS', 'G10: another principal may create entries in %LOCALAPPDATA%.');
      if (creationRights !== 'PASS') return result('UNCERTAIN', 'G10 could not be evaluated on %LOCALAPPDATA%.');
    }
  }
  const f = guard.leaf(loc.file);
  if (f.state === 'absent') return result('HOLDS', 'The proposed rules hold on every folder; the journal does not exist yet.');
  if (f.state !== 'file' && f.state !== 'link' && f.state !== 'reparse-point' && f.state !== 'directory' && f.state !== 'not-a-directory') return result('UNCERTAIN', `The journal could not be verified (${f.state}).`);
  if (f.state !== 'file' || f.stats === null || f.stats.nlink !== 1 || f.stats.size > MAX_JOURNAL_BYTES) return result('FAILS', 'The journal is not a plain single-link file within its size bound.', true);
  const d = evaluateContractD(f.probe?.sddl ?? null, ctx).outcome;
  if (d !== 'MET') return result(d === 'NOT_MET' ? 'FAILS' : 'UNCERTAIN', d === 'NOT_MET' ? 'The journal is not private to the current user.' : 'The journal\'s access list could not be evaluated.', true);
  return result('HOLDS', 'The proposed rules hold on every folder and on the existing journal.', true);
}

// ---------------------------------------------------------------------------
// The advisory result
// ---------------------------------------------------------------------------

export const S4_DECISIONS_NEEDED: readonly string[] = [
  'S4-1: contract J amendment D-3 (AM-1 with AM-4/G10)',
  'S4-2: private creation of %LOCALAPPDATA%\\Boardroom with the existing helper (AM-2)',
  'S4-3: the work-root location (E-1)',
  'S4-4: manual reset instead of recovery tooling for the first release',
  'S4-5: creation of the real work root, once, for a named source fingerprint (E-2 (i))',
];

const REPORT_BASE = { authoritative: false, creationAuthorized: false, decisionsNeeded: [...S4_DECISIONS_NEEDED] } as const;

export function s4PreviewNotEvaluated(reason: string): S4PreviewReport {
  return { ...REPORT_BASE, decisionsNeeded: [...S4_DECISIONS_NEEDED], evaluation: 'not-evaluated', currentChain: 'NOT_EVALUATED', proposedChain: { status: 'NOT_EVALUATED', reason }, creationRights: 'NOT_EVALUATED', boardroomFolder: 'not-evaluated', feasibility: 'NOT_EVALUATED', reasons: [reason], steps: [] };
}

/** What S4 would meet at the configured path, from the S2 validation alone (never from the journal). */
function workRootProblems(o: WorkRootOutcome): { no: string[]; unknown: string[] } {
  const b = o.journal;
  if (b === null) return { no: [], unknown: ['The work root was not validated.'] };
  if (b.rulesInvalid) return { no: [`The work-root path is refused: ${o.report.reason}`], unknown: [] };
  if (b.existence === 'FOREIGN' || b.existence === 'EXISTS_NOT_OWNED') return { no: ['The configured work-root folder already exists. Creation is exclusive and Boardroom never adopts a folder.'], unknown: [] };
  if (b.ancestorOwners === 'outside-allowed-set') return { no: ['A-3A-1: an owner of a folder above the work root is outside the accepted set.'], unknown: [] };
  const unknown: string[] = [];
  if (b.uncertain !== null) unknown.push(`The work root is not fully validated: ${b.uncertain}`);
  if (b.existence !== 'ABSENT') unknown.push('The absence of the work root is not established.');
  if (b.ancestorOwners !== 'allowed') unknown.push('A-3A-1: the owners above the work root are not established.');
  return { no: [], unknown };
}

/** Combines the proposed chain with the S2 validation. Pure. */
export function decideS4(currentChain: S4PreviewReport['currentChain'], chain: ProposedChain, workRoot: WorkRootOutcome): S4PreviewReport {
  const p = workRootProblems(workRoot);
  const no = [...(chain.status === 'FAILS' ? [chain.reason] : []), ...p.no];
  const unknown = [...(chain.status === 'UNCERTAIN' ? [chain.reason] : []), ...p.unknown];
  if (chain.journalPresent) unknown.push('A journal already exists; the preview does not read it.');
  const feasibility = no.length > 0 ? 'NOT_FEASIBLE' : unknown.length > 0 ? 'UNDETERMINED' : 'FEASIBLE_IF_APPROVED';
  const steps =
    feasibility !== 'FEASIBLE_IF_APPROVED'
      ? []
      : [
          chain.boardroomFolder === 'absent'
            ? 'Create %LOCALAPPDATA%\\Boardroom, private from its first moment, with the pinned production helper; then verify it again.'
            : 'Use the existing private %LOCALAPPDATA%\\Boardroom folder unchanged.',
          'Create state\\ and the journal inside it (they inherit the private access list); verify both again.',
          'Create the work root once with the pinned production helper, recorded in the journal; verify it with a readiness run.',
        ];
  return {
    ...REPORT_BASE,
    decisionsNeeded: [...S4_DECISIONS_NEEDED],
    evaluation: 'evaluated',
    currentChain,
    proposedChain: { status: chain.status, reason: chain.reason },
    creationRights: chain.creationRights,
    boardroomFolder: chain.boardroomFolder,
    feasibility,
    reasons: feasibility === 'FEASIBLE_IF_APPROVED' ? ['Every condition of the proposed S4 creation holds in this read-only observation. Nothing is approved or created by it.'] : [...no, ...unknown],
    steps,
  };
}

const CURRENT = { holds: 'HOLDS', fails: 'FAILS', uncertain: 'UNCERTAIN' } as const;

/** The preview from answers the readiness run already holds. newGuard gives a fresh ordered guard over the same probe answer. */
export function s4Preview(loc: JournalLocation, newGuard: () => FsGuard, token: SecurityProbeResult['token'], workRoot: WorkRootOutcome): S4PreviewReport {
  return decideS4(CURRENT[evaluateContractJ(loc, newGuard(), token).evidence.status], evaluateProposedChain(loc, newGuard(), token), workRoot);
}

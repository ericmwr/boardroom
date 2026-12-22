/**
 * Inventory of the S3 native rows S3-W01 to S3-W30 (Assignment 005B.3E,
 * S3.4): where each row runs, under which authorization, what it expects,
 * and which S3.2/S3.3 native obligations it carries. Plain data: importing
 * this module runs nothing. `npm run native:s3 -- --list` prints it on any
 * platform; test/s3/s24 checks it against the matrix.
 *
 * Reconciliation with the 005B.3A.2 matrix (implementation record
 * section 4): 30 rows; 27 required; W08 simulation only; W17 optional;
 * W15 moves from "optional" to "not testable within the fixture boundary"
 * (a fixture on another drive is outside %LOCALAPPDATA%\br-s3-* and the test
 * variant's native boundary refuses it), so the required count stays 27.
 * W01, W06, W07, W16 and W17 change stage, not requirement: W01 is a
 * read-only hash check (stage A); W06, W07, W16 and W17 send `go` to a
 * binary that is able to create a folder with a descriptor, so they run
 * only under EC-3b (stage D) even though the expected outcome is a refusal.
 *
 * 008A (4C-1, 4C-2, 4C-4) supersedes the counts below: W10 and W14 are
 * simulation-only (W10 keeps its one native read-back as a recorded
 * observation, `nativeObservation`), and W11 and W12 each exclude one
 * assertion. 25 required rows: 23 fully native, 2 partly native; 3
 * simulation only; 2 excluded assertions.
 *
 * 005B.3E.1 (A-025-03, history): S3-W10 stays a required row, but its null-DACL
 * assertion is excluded from native execution (never created natively; no
 * option enables it) and remains simulation-only (S3-L25, s24). Native
 * coverage of W10 is therefore partial: 27 required rows, 26 fully native,
 * 1 (W10) partly native, 1 excluded native assertion.
 */
import type { Stage } from './support/gate.ts';

export type Requirement = 'required' | 'optional' | 'simulation-only' | 'not-testable';
export type NativeClass = 'read-only' | 'EC-1' | 'EC-3a' | 'EC-3b' | 'Review' | 'none';

export interface InventoryRow {
  id: string;
  title: string;
  /** Guide stage that runs it ('-' when it never runs natively). */
  stage: Stage | '-';
  cls: NativeClass;
  /** The 005B.3A.2 matrix class, for traceability. */
  matrixClass: string;
  requirement: Requirement;
  expected: string;
  /** Native obligations from 005B.3C section 10 / 14.9 (N1 to N15) and 005B.3D section 9 (J1 to J5). */
  obligations: string[];
  /** Cloud rows that cover the logic (simulation only; never native proof). */
  simulated: string[];
  /** Where it is implemented: a case module, or the guide for operator commands. */
  where: string;
  /** A-025-03, 008A: assertions of the row excluded from native execution (simulation-only); never counted as native coverage. */
  excludedAssertions?: string[];
  /** 008A: an earlier native observation of a row that no longer runs natively (evidence of that run only, never repeated or extended). */
  nativeObservation?: string;
}

export const INVENTORY: readonly InventoryRow[] = [
  { id: 'S3-W01', title: 'Source fingerprint and helper hash prefixes (production, test variant); launcher pin', stage: 'A', cls: 'read-only', matrixClass: 'EC-3a', requirement: 'required', expected: 'Fingerprint and the three 16-character hash prefixes equal the values published for the reviewed revision; each binary equals its pin', obligations: [], simulated: ['S3-L35', 'S3-L37', 'S3-L38'], where: 'cases/stage-a.ts' },
  { id: 'S3-W02', title: 'Production helper creates a fixture with contract A; attempts\\ and a file inherit contracts B and C', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'created; owner current user; D:PAI with exactly the three entries in the helper read-back and the probe; attempts\\ and its file inherit exactly the three; file write and removal succeed', obligations: ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N9', 'N10', 'N12', 'N15', 'J4'], simulated: ['S3-L01', 'S3-L25', 'S3-L26'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W03', title: 'Identity agreement: helper values equal Node lstat for the folder and the whole ancestor chain', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'volumeSerial = dev, fileId = ino, creationTime = birthtime (100 ns) for the new folder; every pinned ancestor equals Node lstat', obligations: ['N8', 'N13', 'J3'], simulated: ['S3-L15', 'S3-L16'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W04', title: 'Pre-existing folder (Node mkdir), then the helper on that path', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3a (run within EC-3b)', requirement: 'required', expected: 'refused exists; access list and entry count unchanged before and after', obligations: [], simulated: ['S3-L03', 'S3-L04'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W05', title: 'Two complete C0 to C6 routines on one fixture path, one fixture journal', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'exactly one workroot-created; the other writer-busy or refused at T6; journal TRUSTED; no interleaved line', obligations: ['N9'], simulated: ['S3-L05', 'S3-L42'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W06', title: 'Parent missing', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3a', requirement: 'required', expected: 'refused (parent missing at pinning); nothing created', obligations: [], simulated: ['S3-L29'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W07', title: 'Parent is a junction to a sibling folder in the same fixture base', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3a', requirement: 'required', expected: 'refused ancestor-reparse; the sibling stays empty; the junction removed as an entry', obligations: ['N4'], simulated: ['S3-L29', 'S3-L30'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W08', title: 'Elevated token, low integrity, AppContainer', stage: '-', cls: 'none', matrixClass: '—', requirement: 'simulation-only', expected: 'Not testable natively (elevation prohibited, no standard low-integrity or AppContainer start); simulated only', obligations: ['N3 (elevated part)'], simulated: ['S3-L02', 'S3-L36'], where: 'not run' },
  { id: 'S3-W09', title: 'Test variants extra-users-read and not-protected', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'contract A not met (created; the read-back verification of the helper fails); probe: not private; children fail B and C', obligations: ['N11'], simulated: ['S3-L25'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W10', title: 'Test variants empty-dacl and null-dacl (simulation only since 008A, 4C-1; null-dacl never created natively, A-025-03)', stage: '-', cls: 'none', matrixClass: 'EC-3b', requirement: 'simulation-only', expected: 'Simulated only: the empty protected list evaluates NOT_MET, PRIVATE, NOT_USABLE; the null DACL NOT_MET, NOT_PRIVATE. No native case: the helper cannot reopen an empty-DACL folder and Windows refuses its plain removal (F-3F4C-1, F-3F4C-2)', obligations: ['N11 (read-back observed once)'], simulated: ['S3-L25', 'S3-L40'], where: 'not run', nativeObservation: 'empty-dacl read-back observed once in Stage D Run 2 (D-20261221T025838Z, fingerprint eb87528b14a1811e): contract A NOT_MET, PRIVATE, NOT_USABLE; removal and the helper\'s own verification never credited' },
  { id: 'S3-W11', title: 'Test variants deny-user-ea and owner-rights (no-user-entry simulation only since 008A, 4C-2)', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'deny-user-ea UNCERTAIN; owner-rights NOT_MET, not private, usable; both removed by the ordinary cleanup. The no-user-entry read-back (private, not usable) is not run natively: simulation only', obligations: ['N11'], simulated: ['S3-L25'], where: 'cases/stage-d-helper.ts', excludedAssertions: ['no-user-entry creation and read-back (private, not usable): simulation-only, S3-L25'] },
  { id: 'S3-W12', title: 'Interruptions: writer crash after C1, after C3, during C5, after C5 (exit-after-create simulation only since 008A, 4C-4)', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'R1; R3a (verification unknown, blocked); D7 partial marker (never overwritten, blocked); R4 (resume C6 allowed). The exit-after-create classification is not run natively: simulation only', obligations: [], simulated: ['S3-L07', 'S3-L08', 'S3-L09', 'S3-L10', 'S3-L11', 'S3-L14'], where: 'cases/stage-d-routine.ts', excludedAssertions: ['exit-after-create (helper exit 70 without a result; readiness HELPER_UNRESOLVED, R2 only for a writer that proves the helper ended): simulation-only, S3-L14 and s43'] },
  { id: 'S3-W13', title: 'Identity replacement after R6 (rename, then an unjournaled replacement by the production helper)', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'readiness for the path: R5 INVALID; nothing removed by Boardroom', obligations: [], simulated: ['S3-L15'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W14', title: 'Helper bad-output fault (simulation only since 008A, 4C-4)', stage: '-', cls: 'none', matrixClass: 'EC-3b', requirement: 'simulation-only', expected: 'Simulated only: protocol violation; outcome unknown; no created record; readiness HELPER_UNRESOLVED, R2 only for a writer that proves the helper ended. No native case: its folder can never be proven created', obligations: [], simulated: ['S3-L14'], where: 'not run' },
  { id: 'S3-W15', title: 'Unsupported volume (FAT/exFAT removable drive)', stage: '-', cls: 'none', matrixClass: 'EC-3a, optional', requirement: 'not-testable', expected: 'Not testable within the S3.4 fixture boundary (a fixture on another drive is outside %LOCALAPPDATA%\\br-s3-* (design R, 005B.3F.2); the test variant refuses it natively); simulated only (S3-L31)', obligations: [], simulated: ['S3-L31'], where: 'not run' },
  { id: 'S3-W16', title: 'Chain pinning: pause-after-pin; the test tries to rename the fixture parent meanwhile', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3a', requirement: 'required', expected: 'rename refused (sharing violation) while pinned; result recorded', obligations: ['N7', 'N11', 'N14'], simulated: ['S3-L16'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W17', title: '8.3 short form of the fixture base passed to the production helper', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3a, optional', requirement: 'optional', expected: 'path-not-canonical (or refused by the Node lexical check before start); NOT_TESTABLE when the volume has no short names', obligations: ['N5'], simulated: ['S3-L36'], where: 'cases/stage-d-helper.ts' },
  { id: 'S3-W18', title: 'Cleanup and leftovers: count of %LOCALAPPDATA%\\br-s3-* (and legacy %TEMP%\\br-s3-*) after the run', stage: 'E', cls: 'read-only', matrixClass: 'EC-3a', requirement: 'required', expected: '0 blocking entries; any blocking leftover listed by name and class with the manual steps; acknowledged historical regression names of the legacy %TEMP% listing (005B.3F.3D) reported separately, never blocking and never touched; no recursive delete, no attribute or permission change', obligations: [], simulated: ['S3-L40'], where: 'cases/stage-e.ts (and the end of stages C and D)' },
  { id: 'S3-W19', title: 'Sanitization of every report', stage: 'E', cls: 'Review', matrixClass: 'Review', requirement: 'required', expected: 'no user name, SID, full path, full hash or journal content in any shareable report', obligations: [], simulated: ['S3-L33'], where: 'cases/stage-e.ts' },
  { id: 'S3-W20', title: 'npm.cmd run test:all on Windows', stage: 'C', cls: 'EC-3a', matrixClass: 'EC-3a', requirement: 'required', expected: 'all three suites PASS with the Windows skips the guide lists; launcher hash unchanged', obligations: [], simulated: ['S3-L41'], where: 'guide stage C (separate command)' },
  { id: 'S3-W21', title: 'Read-only facts: owner and principal classes of the profile chain, %TEMP%, %LOCALAPPDATA% (and Boardroom if present), C:\\ owner refined, capability principal', stage: 'B', cls: 'EC-1', matrixClass: 'EC-1', requirement: 'required', expected: 'supplied and reviewed (inputs for contract J, A-3A-1 and the fixture privacy rule; since 005B.3F.2 also the read-only design R preflight: both Local sources, the Local chain, owner set, G9, G10 and the layout lengths)', obligations: ['J1', 'J2'], simulated: ['S3-L27', 'S3-L28'], where: 'cases/stage-b.ts' },
  { id: 'S3-W22', title: 'Named-pipe writer lock: a second process tries to acquire while the first holds it', stage: 'C', cls: 'EC-3a', matrixClass: 'EC-3a', requirement: 'required', expected: 'second listener EADDRINUSE; bounded refusal writer-busy within about 5 seconds; presence probe active', obligations: ['J5'], simulated: ['S3-L42', 'S3-L48', 'S3-L69'], where: 'cases/stage-c.ts' },
  { id: 'S3-W23', title: 'Writer process terminated by the test while holding the lock', stage: 'C', cls: 'EC-3a', matrixClass: 'EC-3a', requirement: 'required', expected: 'lock free immediately afterwards; a new writer acquires it; no file left', obligations: ['J5'], simulated: ['S3-L47'], where: 'cases/stage-c.ts' },
  { id: 'S3-W24', title: 'Writer terminated before and after sending go to the test-variant helper (pause-after-pin)', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'before go: helper exits on end of input, no folder; after go: while the helper (same pid and creation time) exists, creation-unresolved; once gone, the disk decides. Runs last (4C-4); w24b is preserved by design (exit 6); assertions A to E credited one by one, only when observed', obligations: ['N11', 'N12'], simulated: ['S3-L47', 'S3-L71', 'S3-L72'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W25', title: 'Readiness during an active fixture transaction', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'work root UNCERTAIN ("in progress"); readiness creates nothing', obligations: ['J5'], simulated: ['S3-L45'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W26', title: 'Two writers for two different fixture paths sharing one fixture journal', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'serialized; both complete; journal TRUSTED; every line whole', obligations: [], simulated: ['S3-L43'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W27', title: 'Bootstrap contention on a fixture state folder without a journal', stage: 'C', cls: 'EC-3a', matrixClass: 'EC-3a', requirement: 'required', expected: 'one journal file; both bootstraps serialized; contract J checked before the first record', obligations: ['J4'], simulated: ['S3-L46'], where: 'cases/stage-c.ts' },
  { id: 'S3-W28', title: 'Torn tail on NTFS: crash host writes half a record and exits; repeated creations', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'every later write refused, repeatedly; journal bytes identical; no seal, no line feed appended', obligations: [], simulated: ['S3-L12', 'S3-L49', 'S3-L50'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W29', title: 'Interrupted marker and attempts creation (crash after the C5 marker write, after the C6 mkdir)', stage: 'D', cls: 'EC-3b', matrixClass: 'EC-3b', requirement: 'required', expected: 'D6 (marker not journaled) and D11 (attempts not journaled) classified INCOMPLETE and blocked on NTFS; attest and verify-attempts deferred. Distinct from the withdrawn RW-W29', obligations: [], simulated: ['S3-L59', 'S3-L62'], where: 'cases/stage-d-routine.ts' },
  { id: 'S3-W30', title: 'Process-existence query: a live test-variant helper waiting for go; after it exits; a reused process ID if observable', stage: 'C', cls: 'EC-3a', matrixClass: 'EC-3a', requirement: 'required', expected: 'live: same pid and creation time; exited: not found; helper-reported creation time equals the query\'s', obligations: ['N1', 'N12'], simulated: ['S3-L47', 'S3-L71'], where: 'cases/stage-c.ts' },
];

/** Native obligations carried from S3.2 and S3.3 (no new matrix row; each is checked inside a row). */
export const OBLIGATIONS: Readonly<Record<string, string>> = {
  N1: 'stdin/stdout are pipes to the helper (GetFileType FILE_TYPE_PIPE, PeekNamedPipe on stdin)',
  N2: 'windowsVerbatimArguments with the quoted argv0 gives the exact command line',
  N3: 'token checks pass on the standard (UAC-filtered) session',
  N4: 'opening C:\\ and each ancestor with FILE_FLAG_OPEN_REPARSE_POINT works; GetFinalPathNameByHandleW forms',
  N5: 'GetFullPathNameW leaves an accepted path unchanged (case, 8.3)',
  N6: 'the created descriptor reads back exactly as contract A, including the auto-inherited flag',
  N7: 'missing FILE_SHARE_DELETE blocks renaming of pinned ancestors',
  N8: 'helper identity equals Node lstat bigint dev, ino, birthtime',
  N9: 'the 5-second self-deadline and 10-second waits are adequate with a journal flush between ready and go',
  N10: 'Smart App Control / Defender do not block the unsigned binaries (if they do: recorded, affected tests stopped)',
  N11: 'test-variant descriptors and faults behave as specified',
  N12: 'PeekNamedPipe reports the broken pipe only after the buffered frame was read',
  N13: 'C0 chain identities equal the helper handle identities for the whole chain',
  N14: 'an ancestor swapped between C0 and pinning is refused (ancestor-identity-mismatch), nothing created',
  N15: 'libuv delivers end and close for both pipes within 2 seconds of a normal exit',
  J1: 'TrustedInstaller and other ancestor owners on the real chain (A-3A-1)',
  J2: 'contract J inputs on the real profile and %LOCALAPPDATA% (default inherited and deny entries), read only',
  J3: 'file-identity.ts mapping equals the helper values',
  J4: 'the probe file-ACL read (fileAcl) and contract J on fixture journals',
  J5: 'named-pipe exclusivity, busy, presence probe and writer death (S3-W22 to S3-W27); other-session and pipe access control: not testable without another account',
};

export function inventoryCounts(): { total: number; required: number; optional: number; simulationOnly: number; notTestable: number; requiredFullyNative: number; requiredPartlyNative: number; excludedAssertions: number; byStage: Record<string, number> } {
  const byStage: Record<string, number> = {};
  for (const r of INVENTORY) byStage[r.stage] = (byStage[r.stage] ?? 0) + 1;
  return {
    total: INVENTORY.length,
    required: INVENTORY.filter((r) => r.requirement === 'required').length,
    optional: INVENTORY.filter((r) => r.requirement === 'optional').length,
    simulationOnly: INVENTORY.filter((r) => r.requirement === 'simulation-only').length,
    notTestable: INVENTORY.filter((r) => r.requirement === 'not-testable').length,
    requiredFullyNative: INVENTORY.filter((r) => r.requirement === 'required' && (r.excludedAssertions ?? []).length === 0).length,
    requiredPartlyNative: INVENTORY.filter((r) => r.requirement === 'required' && (r.excludedAssertions ?? []).length > 0).length,
    excludedAssertions: INVENTORY.reduce((n, r) => n + (r.excludedAssertions ?? []).length, 0),
    byStage,
  };
}

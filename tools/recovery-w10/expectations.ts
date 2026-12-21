/**
 * Fixed expectations of the read-only W10 recovery diagnostic
 * (Assignment 005B.3F.4D; recovery decision package revision 2, design R1,
 * approved as RC-1 and RC-2 by Eric).
 *
 * Pure constants. Nothing here reads, starts or changes anything.
 *
 * HISTORICAL identifies the evidence being examined: the Stage D Run 2
 * report folder written by the native suite at the tested revision. It is
 * never the identity of this diagnostic; the diagnostic's own identity is
 * its running source fingerprint (tools/diagnostics/source-info.ts), which
 * differs from the historical one by design (section 6 of the assignment).
 *
 * Sources of each expected value:
 *   - the evidence record docs/reviews/M0B-prep/005B.3F.4C-native-stage-d-run-2-evidence-record.md
 *     (Architect-supplied: exit 3, 7 passed and 12 not run, the W10 helper
 *     note, the fixture accounting 7 / 14 / 19 / 2 / 0, container retained,
 *     no unresolved process);
 *   - the code at the tested revision (identical on `main` for every file
 *     read here): tools/native-s3/run.ts (report and ledger order),
 *     test/native-s3/support/boundary.ts (ledger events, identity text),
 *     test/native-s3/support/container.ts (container and base registration),
 *     test/native-s3/cases/stage-d-helper.ts (the W10 note text),
 *     test/native-s3/support/evidence.ts (report schema 5, folder name).
 * A real report that differs from any of these is unexpected historical
 * evidence: the diagnostic stops (fail closed); it never adapts.
 */

export const HISTORICAL = Object.freeze({
  /** The report folder name (runFolderName('D', startedAt)). */
  runFolder: 'D-20261221T025838Z',
  stage: 'D',
  /** The tested revision (PR #24 merge commit). */
  revision: 'fc4cd6017322fbdf761f4cbd029512bad8c2eef4',
  /** The report records at most the first 12 characters, or null when the workspace had no .git (a ZIP extraction). */
  revisionPrefix: 'fc4cd6017322',
  /** The source fingerprint the run's gate recorded. */
  fingerprint: 'eb87528b14a1811e',
  reportSchema: 5,
  reportTool: 'boardroom-s3-native-suite',
  exitCode: 3,
  caseCount: 19,
  totals: Object.freeze({ PASS: 7, FAIL: 0, SKIP: 12, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 }),
  fixtures: Object.freeze({ basesCreated: 7, objectsCreated: 14, removed: 19, left: 2, vanished: 0 }),
  w10CaseId: 'S3-W10',
  /** The one object of the W10 base. */
  object: 'w10e',
  objectKind: 'helper-dir',
  descriptor: 'empty-dacl',
  /** The exact case note (stage-d-helper.ts evaluateVariant / describe) for the helper outcome. */
  helperNote: 'empty-dacl: helper created-unverifiable (win32 5); exit 0; streams clean',
  /** The exact case note for the Run 2 read-back (consistency only; never provenance). */
  readBackNote: 'empty-dacl: probe contract A NOT_MET, confidentiality PRIVATE, usability NOT_USABLE',
  /** Cleanup of the W10 base: nothing removed, the object and the base left. */
  w10Cleanup: Object.freeze({ removed: 0, left: 2 }),
});

/** Evidence files read from the historical folder (never local-detail.json: it holds unsanitized paths). */
export const EVIDENCE_FILES = Object.freeze({ gate: 'gate.json', ledger: 'ledger.jsonl', report: 'report.json' });

/** Upper bounds on the evidence files (bytes); a larger file is unexpected evidence. */
export const EVIDENCE_MAX_BYTES = Object.freeze({ gate: 4 * 1024, ledger: 1024 * 1024, report: 4 * 1024 * 1024 });

/** The ledger events the native suite writes (boundary.ts LedgerEvent); any other event is unexpected. */
export const LEDGER_EVENTS = Object.freeze(['container-intent', 'container-registered', 'container-cleanup', 'base-intent', 'base-registered', 'object-intent', 'object-registered', 'cleanup', 'run-complete'] as const);

/** The npm script that is the only entry point, and its exact command (the gate requires npm's evidence of both). */
export const RECOVERY_SCRIPT = 'recovery:w10';
export const RECOVERY_COMMAND = 'node tools/recovery-w10/run.ts';

/** Diagnostic tool identity (printed with the running source fingerprint). */
export const RECOVERY_TOOL = 'boardroom-w10-recovery-diagnostic';
export const RECOVERY_TOOL_VERSION = '0.1.1';
export const RECOVERY_ASSIGNMENT = '005B.3F.4D.1';

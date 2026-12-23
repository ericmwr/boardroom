/**
 * Case framework of the S3 native suite (Assignment 005B.3E). A case is
 * data plus a body; the runner gives the body a context only after the
 * gate passed for the case's stage. Importing a case module runs nothing.
 */
import type { AssertionRecord, CaseOutcome } from './evidence.ts';
import type { FixtureBase } from './boundary.ts';
import type { NativeAuthorization, Stage } from './gate.ts';

export interface CaseContext {
  auth: NativeAuthorization;
  /** The run's output folder and token (test-owned children check them). */
  runDir: string;
  token: string;
  /** Detail lines for the report (sanitized before sharing). */
  note(line: string): void;
  /** A process this case started, and whether its end was positively observed. */
  process(role: string, ended: boolean): void;
  /** A-025-03: an assertion of this row that is excluded from native execution (reported separately, never native coverage). */
  excluded(assertion: string): void;
  /** 005B.3E.2: an assertion and whether it was actually observed in this run (no credit for unobserved outcomes). */
  assertion(id: string, status: AssertionRecord['status'], evidence: string): void;
}

export interface CaseVerdict {
  outcome: CaseOutcome;
}

export interface NativeCase {
  id: string;
  stage: Stage;
  /** True when the body needs a fresh registered fixture base. */
  needsBase: boolean;
  /** Bodies that create weakened descriptors (refused unless the base and %TEMP% are private). */
  weakDescriptors?: boolean;
  /**
   * A-025-02: direct children of the base that this case's helper may leave
   * without creation evidence by design (a fault variant that exits or
   * answers malformed output after CreateDirectoryW). They are preserved
   * and reported for manual removal (exit code 6), never removed
   * automatically, and do not stop the stage. Anything else left stops it.
   */
  mayPreserve?: readonly string[];
  body(ctx: CaseContext, base: FixtureBase | null): Promise<CaseVerdict>;
}

/**
 * A failed expectation: the case FAILs with this message (cleanup still
 * runs). 008F: the only failure `--keep-going` may continue past; any other
 * exception in a body stops the stage (run.ts stopReason).
 */
export class Expectation extends Error {}

export function expect(cond: boolean, message: string): asserts cond {
  if (!cond) throw new Expectation(message);
}

/** The body could not run because a precondition of the environment is not met (not a product failure). */
export class Blocked extends Error {}

/** The harness itself could not do its part (a child refused, a helper could not be prepared): never a product result. */
export class HarnessError extends Error {}

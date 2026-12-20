/**
 * Case framework of the S3 native suite (Assignment 005B.3E). A case is
 * data plus a body; the runner gives the body a context only after the
 * gate passed for the case's stage. Importing a case module runs nothing.
 */
import type { CaseOutcome } from './evidence.ts';
import type { FixtureBase } from './boundary.ts';
import type { NativeAuthorization, Stage } from './gate.ts';

export interface CaseContext {
  auth: NativeAuthorization;
  /** The run's output folder and token (test-owned children check them). */
  runDir: string;
  token: string;
  /** Detail lines for the report (sanitized before sharing). */
  note(line: string): void;
  /** Stage D: never create the null-DACL variant (E-2 (ii) exclusion option). */
  withoutNullDacl: boolean;
  /** A process this case started, and whether its end was positively observed. */
  process(role: string, ended: boolean): void;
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
  body(ctx: CaseContext, base: FixtureBase | null): Promise<CaseVerdict>;
}

/** A failed expectation: the case FAILs with this message (cleanup still runs). */
export class Expectation extends Error {}

export function expect(cond: boolean, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

/** The body could not run because a precondition of the environment is not met (not a product failure). */
export class Blocked extends Error {}

/** The harness itself could not do its part (a child refused, a helper could not be prepared): never a product result. */
export class HarnessError extends Error {}

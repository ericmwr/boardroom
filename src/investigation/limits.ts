/**
 * The limits of one investigation (Assignment 016D-1; specification 0.4,
 * BUD-2; P-9). Fixed in code, shown in the approval, enforced by the Reader and
 * again by the database. No option, environment name or text changes them;
 * tests may only use smaller ones.
 */
export interface InvestigationLimits {
  /** Uses of a Reader tool, refused ones included. */
  steps: number;
  /** All released results together, in bytes of UTF-8. */
  textBytes: number;
  /** One result, its frame included. */
  resultBytes: number;
  seconds: number;
}

export const LIMITS: Readonly<InvestigationLimits> = Object.freeze({ steps: 40, textBytes: 400 * 1024, resultBytes: 16 * 1024, seconds: 600 });

/** One request to the Reader. */
export const MAX_REQUEST_BYTES = 64 * 1024;
/** This many requests with a wrong or missing secret end the investigation. */
export const MAX_WRONG_SECRETS = 5;
/** A program that keeps calling after a limit was named is ended here (added in 016D-1). */
export const MAX_CALLS = 80;
/** Calls that may wait for their turn. */
export const MAX_WAITING = 16;
/** How long the first call may wait for the program's own list of tools. */
export const TOOL_CHECK_MS = 10_000;

export function limitsProblem(l: InvestigationLimits): string | null {
  const ok = (v: number, max: number): boolean => Number.isSafeInteger(v) && v >= 1 && v <= max;
  return ok(l.steps, LIMITS.steps) && ok(l.textBytes, LIMITS.textBytes) && ok(l.resultBytes, LIMITS.resultBytes) && ok(l.seconds, LIMITS.seconds) ? null : 'limits-not-approved';
}

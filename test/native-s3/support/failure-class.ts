/**
 * Assignment 008F.1 (A-042-01): which failed expectations of a native case
 * `--keep-going` may continue past.
 *
 * Every failure is safety-critical unless its call names it otherwise, so
 * an unclassified check always stops the stage. The only state a case may
 * name continuable is the one judged here: a writer that was refused before
 * it did anything (no record appended), for one of two reasons that involve
 * no authorization, ancestor pin, identity, reparse point, creation or
 * confinement:
 *
 *   writer-busy                the bounded wait for the writer lock ended
 *   not-continuable at T6      only because of rule V8 (a provider
 *                              instruction name above the work root)
 *
 * Any other refusal, a stop part-way, a missing or unknown field, or V8
 * together with another rule is not in the list and stops the stage.
 * Pure; it never decides alone: stopReason and continuationProblem
 * (tools/native-s3/run.ts) still have to pass.
 */
export type FailureClass = 'safety-critical' | 'continuable';

/** The facts of one writer transaction, from this process or as a test-owned child reported them. */
export interface WriterFacts {
  outcome?: unknown;
  refusal?: unknown;
  refusalDetail?: unknown;
  /** The T6 classification. */
  r?: unknown;
  /** Kinds of the records it appended. */
  appended?: unknown;
}

export function refusedBeforeStarting(w: WriterFacts): boolean {
  if (w.outcome !== 'refused' || !Array.isArray(w.appended) || w.appended.length !== 0) return false;
  if (w.refusal === 'writer-busy') return true;
  if (w.refusal !== 'not-continuable' || w.r !== 'UNCERTAIN' || typeof w.refusalDetail !== 'string') return false;
  const rules = w.refusalDetail.match(/\bV\d+:/g) ?? [];
  return w.refusalDetail.includes('(the path failed the S2 rules (V8: ') && rules.every((x) => x === 'V8:');
}

/** The class of "this writer did not get as far as the case needs". */
export function classOfRefusal(...writers: readonly WriterFacts[]): FailureClass {
  return writers.length > 0 && writers.every(refusedBeforeStarting) ? 'continuable' : 'safety-critical';
}

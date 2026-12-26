/**
 * Independent claims of one case (Assignment 010D; the continuation principle
 * of 008F.1).
 *
 *   ok()      an observation about the production code. A failure is recorded
 *             and the case goes on, so one run collects every independent
 *             failure; the case then fails as `continuable`
 *   safe()    a fact the fixture's safety rests on (a target outside the
 *             attempt folder is untouched, a process has ended, a foreign
 *             object was not removed). A failure stops the whole run at once
 *   unseen()  the system did not produce the situation. Never counted as
 *             evidence; only claims marked optional may end this way
 *
 * A claim marked `safety` (A-049-01) is foundational: privacy, confinement,
 * process containment, a mandatory refusal to launch. However it fails, also by
 * never being decided, the run stops.
 *
 * A claim that is never decided is a failure, not a gap in the report. Any
 * other exception from a case is unclassified and stops the run (run.ts).
 */
import { Expectation } from '../../native-s3/support/case.ts';
import type { AssertionRecord } from '../../native-s3/support/evidence.ts';

export interface ClaimDef {
  id: string;
  /** Section 5 of the 010B record (1 to 7), or 0 for the general behaviour named in the assignment. */
  area: number;
  text: string;
  /** May end `not-observed` (the system, not the code, decides whether it can happen). */
  optional?: true;
  /** Any failure stops the whole run, whichever way it is reported. */
  safety?: true;
}

export class Claims {
  readonly #defs: readonly ClaimDef[];
  readonly #seen = new Map<string, AssertionRecord>();
  readonly #note: (line: string) => void;
  /** Extra diagnosis attached to a failure (fixed codes only); set by the bench. */
  explain: () => string = () => '';

  constructor(defs: readonly ClaimDef[], note: (line: string) => void) {
    this.#defs = defs;
    this.#note = note;
  }

  note(line: string): void {
    this.#note(line);
  }

  #def(id: string): ClaimDef {
    const d = this.#defs.find((x) => x.id === id);
    if (d === undefined) throw new Error(`unknown claim ${id}`);
    return d;
  }

  #put(id: string, status: AssertionRecord['status'], evidence: string): void {
    this.#def(id);
    const before = this.#seen.get(id);
    // Several observations of one claim: a failure stays a failure.
    if (before?.status === 'failed') return;
    this.#seen.set(id, { id, status, evidence });
  }

  ok(id: string, holds: boolean, observed: string): boolean {
    const more = holds ? '' : this.explain();
    this.#put(id, holds ? 'observed' : 'failed', holds || more === '' ? observed : `${observed} | ${more}`);
    if (!holds && this.#def(id).safety === true) throw new Expectation(`${id}: ${observed}`, 'safety-critical');
    return holds;
  }

  safe(id: string, holds: boolean, observed: string): void {
    if (!this.ok(id, holds, observed)) throw new Expectation(`${id}: ${observed}`, 'safety-critical');
  }

  unseen(id: string, why: string): void {
    if (!this.#seen.has(id)) this.#put(id, 'not-observed', why);
  }

  records(): AssertionRecord[] {
    return this.#defs.map((d) => this.#seen.get(d.id) ?? { id: d.id, status: 'not-observed', evidence: 'the case ended before this was decided' });
  }

  /** The end of a case body: throws when any claim is not satisfied; continuable only when none of them is a safety claim. */
  settle(): void {
    const bad = this.records().filter((r) => r.status === 'failed' || (r.status === 'not-observed' && this.#def(r.id).optional !== true));
    if (bad.length > 0) throw new Expectation(`${bad.length} claim(s) not satisfied: ${bad.map((b) => b.id).join(', ')}`, bad.some((b) => this.#def(b.id).safety === true) ? 'safety-critical' : 'continuable');
  }
}

/**
 * Reads the structure of a Council's final synthesis (Assignment 014A). Pure.
 *
 * It only repeats what the writer of the synthesis stated. It judges nothing:
 * a missing section or a missing statement is reported as missing.
 */
import { SYNTHESIS_SECTIONS } from './plan.ts';

export interface SynthesisFacts {
  /** Whether the synthesis says that a disagreement remains; 'not-stated' when it does not say so in the requested form. */
  disagreement: 'yes' | 'none-reported' | 'not-stated';
  /** Requested sections without a heading line of their own. */
  missingSections: string[];
}

export function readSynthesis(text: string): SynthesisFacts {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/[*_#>]/g, '').trim().toLowerCase());
  const headings = lines.map((l) => l.replace(/^\d+[.)]\s*/, ''));
  const missingSections = SYNTHESIS_SECTIONS.filter((s) => !headings.some((h) => h === s.toLowerCase() || h.startsWith(`${s.toLowerCase()}:`)));
  // Two different statements contradict each other, so neither is reported.
  const said = new Set(lines.map((l) => /^unresolved disagreement: *(yes|none reported)\.?$/.exec(l)?.[1]).filter((v) => v !== undefined));
  return { disagreement: said.size !== 1 ? 'not-stated' : said.has('yes') ? 'yes' : 'none-reported', missingSections };
}

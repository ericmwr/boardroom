/**
 * Whether a real provider may investigate a project snapshot (Assignment
 * 016D-1; specification 0.4, RDR-9, BUD-6; ADR-014). Reviewed constants, like
 * the ones in policy.ts and council-policy.ts: `null` means "not decided", and
 * then no investigation can start with that provider, whatever else is
 * approved. A value changes only in an assignment in which Eric authorizes
 * exactly that. Approvals of single questions or of a Council never count here.
 *
 * Codex and Grok are off. The value for Claude (Eric's decision, 016D-1C) permits only X1, on the invented project: one launch and one marker
 * search over all time. It starts nothing: running X1 and searching each need Eric's own go-ahead for the exact version.
 */
import type { LiveProvider } from './home-config.ts';

export interface InvestigationAuthorization {
  /** The day of Eric's decision. */
  decidedOn: string;
  /** Named for the investigation itself; never taken from the approval of ordinary questions. */
  model: string;
  /** What the value permits. There is no general permission in this version. */
  experiment: 'X1';
  /** Launches of investigations over all time, counted in the attempt record. They also count against the provider's ordinary budget. */
  launches: 1 | 2;
  /**
   * Eric's permission to search the provider's own folder for the test mark (G-6: "one authorized search"). The answer is only yes or no. How many
   * searches over all time, whatever became of them. The first decision can only be 0 or 1; another search after a failed one is another decision and another reviewed change.
   */
  markerSearches: 0 | 1;
}

export type InvestigationAuthorizations = Readonly<Record<LiveProvider, Readonly<InvestigationAuthorization> | null>>;

export const INVESTIGATION_AUTHORIZATION: InvestigationAuthorizations = Object.freeze({
  claude: Object.freeze({ decidedOn: '2026-12-30', model: 'claude-sonnet-5-6', experiment: 'X1', launches: 1, markerSearches: 1 }),
  codex: null,
  grok: null,
});

/** Why this provider may not investigate, as a fixed code, or null. Only Claude has a connection in this version. */
export function investigationProblem(provider: LiveProvider, a: InvestigationAuthorizations = INVESTIGATION_AUTHORIZATION): string | null {
  const v = a[provider];
  if (v === null) return 'investigation-not-authorized';
  if (provider !== 'claude') return 'investigation-not-built';
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(v.decidedOn) || !/^claude-[a-z0-9]+(?:-[a-z0-9]+)+$/.test(v.model) || v.experiment !== 'X1' || ![1, 2].includes(v.launches) || ![0, 1].includes(v.markerSearches)) return 'investigation-value-not-valid';
  return null;
}

/** Every launch of an investigation is a run of its own in the attempt record. */
export const INVESTIGATION_RUN = /^inv_[0-9a-f]{32}$/;

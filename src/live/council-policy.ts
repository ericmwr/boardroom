/**
 * What a live Council waits for (Assignment 014A): Eric's recorded decisions.
 *
 * A live Council gives one company's answers to another one. No approval of a
 * single-provider Ask covers that, so each decision below is recorded on its
 * own: a sentence that says where and when Eric decided it, or null. While one
 * is null, no live Council can start and the adapter refuses every Council turn.
 * There is no setting, option or browser control for any of this. A value
 * changes only in a reviewed change under an assignment in which Eric decides
 * exactly that. The reasons and the provider terms are in ADR-012.
 *
 * Launches are not decided here: they stay with each provider's own lifetime
 * budget (policy.ts). A Council needs two launches of each provider.
 *
 * 015A adds one decision that only the automatic Council needs. Eric's six
 * decisions were given for a Council in which he approves every turn, so they do
 * not cover answers that go on to another company before he has read them
 * (ADR-013). While `automatic` is null, the Council with single approvals works
 * and the automatic one is refused. Eric gave it on 2026-12-29 (015A.1).
 */
import type { Problem } from '../app/coordinator.ts';

export type CouncilDecision = 'execution' | 'integration' | 'terms' | 'shareWithGrok' | 'shareWithClaude' | 'shareWithCodex';
export type CouncilAuthorization = Readonly<Record<CouncilDecision | 'automatic', string | null>>;

/** In the order Eric sees them. */
export const COUNCIL_DECISIONS: Readonly<Record<CouncilDecision, { label: string; question: string }>> = {
  execution: { label: 'Live Council approved', question: 'Whether real live Councils may run at all.' },
  integration: { label: 'Integration verified', question: 'All three single questions worked on this computer, Grok included, and the combined version was accepted.' },
  terms: { label: 'Provider terms accepted', question: 'No provider clearly allows or forbids giving its answers to another provider for private use. Eric accepts that open point or not.' },
  shareWithGrok: { label: 'Answers to xAI (Grok)', question: 'Turn 4 gives the answers of Codex and Claude to Grok.' },
  shareWithClaude: { label: 'Answers to Anthropic (Claude)', question: 'Turn 5 gives the critique by Grok, which may quote Codex, to Claude.' },
  shareWithCodex: { label: 'Answers to OpenAI (Codex)', question: 'Turn 6 gives all answers of Claude and Grok to Codex.' },
};

export const AUTOMATIC_DECISION = {
  id: 'automatic', label: 'One approval for all six turns',
  question: 'Whether one approval may cover a whole Council, so that answers of one company go to another one before Eric has read them.',
} as const;

/**
 * Approved by Eric in Assignment 014C (2026-12-29). Accepting a risk is not a permission by a provider: if a provider's
 * terms or a message from it say otherwise, the value goes back to null (ADR-012). They were given for a Council in which every turn needs Eric's own approval; `automatic` is his later decision.
 */
export const COUNCIL_AUTHORIZATION: CouncilAuthorization = Object.freeze({
  execution: 'Eric, Assignment 014C, 2026-12-29: live Councils may be enabled, retaining explicit individual approval of every turn.',
  integration: 'Eric, Assignment 014C, 2026-12-29: the combined live integration is accepted following successful Windows verification.',
  terms: 'Eric, Assignment 014C, 2026-12-29: accepts the unresolved cross-provider terms and account risk for private use.',
  shareWithGrok: 'Eric, Assignment 014C, 2026-12-29: xAI may receive Codex and Claude answers.',
  shareWithClaude: "Eric, Assignment 014C, 2026-12-29: Anthropic may receive Grok's critique, including quoted material from Codex.",
  shareWithCodex: 'Eric, Assignment 014C, 2026-12-29: OpenAI may receive all preceding Claude and Grok answers.',
  // Replaces the approval of every turn in `execution` for the automatic Council only (ADR-013).
  automatic: 'Eric, decision on Assignment 015A, 2026-12-29: one approval may cover a whole live Council; answers of each provider may go to the others as planned before Eric has read them.',
});

export interface CouncilDecisionState { id: CouncilDecision | 'automatic'; label: string; question: string; recorded: boolean }

const isRecorded = (v: string | null): boolean => typeof v === 'string' && v.trim() !== '';

/** The six decisions every live Council needs. A value of the wrong kind counts as not decided. */
export function councilDecisions(a: CouncilAuthorization): CouncilDecisionState[] {
  return (Object.keys(COUNCIL_DECISIONS) as CouncilDecision[]).map((id) => ({ id, ...COUNCIL_DECISIONS[id], recorded: isRecorded(a[id]) }));
}

/** The one more that an automatic Council needs. */
export function automaticDecision(a: CouncilAuthorization): CouncilDecisionState {
  return { ...AUTOMATIC_DECISION, recorded: isRecorded(a.automatic) };
}

export function councilProblem(a: CouncilAuthorization): Problem | null {
  const open = councilDecisions(a).filter((d) => !d.recorded);
  if (open.length === 0) return null;
  return { code: 'live_council_not_authorized', message: `Live Council is switched off. ${open.length} of ${Object.keys(COUNCIL_DECISIONS).length} decisions by Eric are not recorded: ${open.map((d) => d.label).join(', ')}.` };
}

/** Also asks for the six: an automatic Council is a live Council first. */
export function automaticProblem(a: CouncilAuthorization): Problem | null {
  return councilProblem(a) ?? (automaticDecision(a).recorded ? null : { code: 'live_automatic_not_authorized', message: 'The automatic live Council is switched off until Eric\'s decision on it is recorded. A Council with your approval of every turn is available.' });
}

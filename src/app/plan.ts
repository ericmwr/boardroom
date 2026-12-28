/**
 * Turn plans and context eligibility rules (Assignment 006A, M1).
 *
 * The plan is fixed in code: a command can never supply or reorder speakers.
 * The database repeats the Council order as a trigger (schema.ts).
 */
import type { ProviderId, TurnRole } from './providers/contract.ts';

export interface PlannedTurn {
  turn: number;
  speaker: ProviderId;
  role: TurnRole;
  /** Earlier turns whose eligible replies this turn receives (besides the frozen context and question). */
  sees: readonly number[];
  instruction: string;
}

// Fixed role instructions (014A). The same wording goes to simulated and to real participants.
const INDEPENDENT =
  'Answer the question on your own; you have not seen any other participant\'s answer. State your important assumptions, explain the reasoning behind your recommendation, name the material risks and uncertainties, and say what information could change your position. Keep evidence, assumptions and recommendations apart.';
const CRITIQUE =
  'Examine all three independent answers (turns 1, 2 and 3), your own included. Name the claim you address each time. Identify unsupported claims, factual conflicts and missing considerations, and challenge weak reasoning. Say which differences are meaningful disagreements and which are only wording. Name the strong points that should survive.';
const REBUTTAL =
  'Respond to the critique (turn 4) of your own answer (turn 2), point by point. Concede objections that are valid, defend reasoning that still holds, and state your revised position where one is warranted. Name the issues that stay unresolved.';

/** The sections of the final synthesis, in this order; synthesis.ts reads them back. */
export const SYNTHESIS_SECTIONS: readonly string[] = [
  'Executive recommendation', 'Areas of agreement', 'Material disagreements', 'Strongest arguments on each side', 'Risks and assumptions', 'Outstanding questions', 'Recommended next actions',
];
const SUMMARY =
  `Write the final synthesis for Eric from all five earlier turns, under exactly these numbered headings: ${SYNTHESIS_SECTIONS.map((t, k) => `${k + 1}. ${t}`).join('; ')}. Represent dissent accurately. Do not claim a consensus the turns do not show, and do not let a majority decide by itself: agreement between participants is not proof. End with one line that reads either "Unresolved disagreement: yes" or "Unresolved disagreement: none reported".`;

const COUNCIL_TURNS: PlannedTurn[] = [
  { turn: 1, speaker: 'codex', role: 'independent', sees: [], instruction: INDEPENDENT },
  { turn: 2, speaker: 'claude', role: 'independent', sees: [], instruction: INDEPENDENT },
  { turn: 3, speaker: 'grok', role: 'independent', sees: [], instruction: INDEPENDENT },
  { turn: 4, speaker: 'grok', role: 'critique', sees: [1, 2, 3], instruction: CRITIQUE },
  { turn: 5, speaker: 'claude', role: 'rebuttal', sees: [2, 4], instruction: REBUTTAL },
  { turn: 6, speaker: 'codex', role: 'summary', sees: [1, 2, 3, 4, 5], instruction: SUMMARY },
];
export const COUNCIL_PLAN: readonly PlannedTurn[] = Object.freeze(COUNCIL_TURNS.map((t) => Object.freeze({ ...t, sees: Object.freeze([...t.sees]) })));

export const COUNCIL_ATTEMPT_LIMIT = 6;
export const ASK_ATTEMPT_LIMIT = 1;

export function askPlan(provider: ProviderId): readonly PlannedTurn[] {
  return [{ turn: 1, speaker: provider, role: 'ask', sees: [], instruction: 'Answer the question.' }];
}

export function planFor(mode: 'ask' | 'council', askProvider: ProviderId | null): readonly PlannedTurn[] {
  if (mode === 'council') return COUNCIL_PLAN;
  if (askProvider === null) throw new Error('Ask needs a provider');
  return askPlan(askProvider);
}

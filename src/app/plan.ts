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

const COUNCIL_TURNS: PlannedTurn[] = [
  { turn: 1, speaker: 'codex', role: 'independent', sees: [], instruction: 'Answer the question independently. You have not seen any other participant\'s answer.' },
  { turn: 2, speaker: 'claude', role: 'independent', sees: [], instruction: 'Answer the question independently. You have not seen any other participant\'s answer.' },
  { turn: 3, speaker: 'grok', role: 'independent', sees: [], instruction: 'Answer the question independently. You have not seen any other participant\'s answer.' },
  { turn: 4, speaker: 'grok', role: 'critique', sees: [1, 2, 3], instruction: 'Critique specific claims from the Codex answer (turn 1) and the Claude answer (turn 2). Quote or name each claim you challenge.' },
  { turn: 5, speaker: 'claude', role: 'rebuttal', sees: [2, 4], instruction: 'Respond to the critique of your answer (turn 4). Concede or defend each point explicitly.' },
  { turn: 6, speaker: 'codex', role: 'summary', sees: [1, 2, 3, 4, 5], instruction: 'Summarize the discussion for Eric: agreements, disagreements and a decision for Eric. Do not claim agreement that the turns do not show.' },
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

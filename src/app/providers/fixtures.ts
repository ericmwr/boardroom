/**
 * Deterministic fixture replies for the simulated adapters (Assignment 006A).
 *
 * The painting-business discussion is the realistic demonstration example:
 * independent answers that disagree, a critique naming specific claims, a
 * rebuttal that concedes one point and defends another, and a summary that
 * keeps the remaining disagreement visible. Every other question gets a
 * generic, clearly simulated reply derived only from the turn's own input.
 */
import type { InvokeRequest, ProviderId } from './contract.ts';
import { councilExampleReply } from './council-example.ts';

export const PAINTING_EXAMPLE = {
  channel: 'painting-business',
  history: [
    'Context: we are a 3-painter residential company. Revenue last year was about $420k, roughly 60% exterior work.',
    'We are booked about 9 weeks out and turned away roughly 1 in 5 exterior leads between May and August.',
  ],
  question:
    'Should we hire a fourth painter this year, or invest about $12k in production equipment (an airless sprayer setup, masking tools and a second ladder rack) instead?',
} as const;

const PAINTING_PATTERN = /painter|sprayer|production equipment/i;

const PAINTING: Record<string, string> = {
  'codex:independent':
    'Recommendation: hire the fourth painter. You are labour-bound, not tool-bound: a 9-week backlog and 1 in 5 exterior leads turned away mean demand already exceeds crew hours. A fourth painter adds roughly 25 to 30 percent capacity. At about $55k to $60k loaded cost, the added jobs should cover it if you keep the backlog above 4 weeks. Equipment speeds some tasks, but it does not add a pair of hands for prep, cutting in or customer walk-throughs.',
  'claude:independent':
    'Recommendation: buy the equipment first. An airless sprayer setup lets the same crew finish exterior body work 30 to 40 percent faster on suitable jobs, for a one-time $12k instead of a permanent payroll commitment. Hiring is slow and risky in a tight labour market, and a bad hire costs you reputation. Spend the $12k, measure the gain over one season, and hire only if the backlog persists.',
  'grok:independent':
    'Recommendation: do both in stages. The sprayer is cheap relative to a salary, so buy it now. Cover the May to August peak with a seasonal painter or a trusted subcontractor rather than a permanent hire, because the turned-away leads are concentrated in summer. Decide on a permanent fourth painter in the autumn using actual numbers.',
  'grok:critique':
    'Critique of Codex (turn 1): the claim that you are "labour-bound, not tool-bound" treats the whole backlog as a year-round labour shortfall. The lost leads are exterior leads in May to August, so a permanent hire carries winter payroll with little work. Codex also gives no cash-flow check for $55k to $60k.\nCritique of Claude (turn 2): "30 to 40 percent faster" is optimistic. Spraying speeds application, but prep, masking and cleanup are still manual, and interiors gain little. Claude also assumes the crew can absorb a new workflow with no learning curve.\nNeither answer checks whether $12k or a new salary fits the current cash position.',
  'claude:rebuttal':
    'On the 30 to 40 percent figure: I concede it is an upper bound for open exterior walls. Across a typical job mix with masking and prep, 15 to 25 percent on exterior work is more realistic, and interiors gain little.\nOn the learning curve: fair. Budget two or three jobs for the crew to adapt.\nI still hold that equipment comes first: it is reversible (resale value) and a permanent hire is not. Proposed test: rent a sprayer for two exterior jobs this spring and measure hours per square foot before buying.',
  'codex:summary':
    'Agreements: summer exterior demand exceeds current capacity; spraying gains are real but limited by manual prep, now estimated at 15 to 25 percent on exterior work; a cash-flow check is needed before either commitment.\nDisagreements: Codex still sees a permanent fourth painter as the long-term fix for the backlog; Claude and Grok prefer equipment plus seasonal help first. This disagreement is unresolved; the discussion did not reach a unanimous view.\nDecision for Eric: (1) check cash flow for both options; (2) rent a sprayer for two exterior jobs this spring and measure hours per square foot; (3) cover May to August with a seasonal painter or subcontractor; (4) revisit a permanent hire in the autumn if the backlog stays above 6 weeks.',
  'codex:ask':
    'Short answer: if the backlog is year-round, hire; if it is concentrated in summer, start with equipment and seasonal help. Your numbers (9 weeks booked, 1 in 5 exterior leads lost in May to August) point to a seasonal exterior squeeze, so I would rent a sprayer for two jobs to measure the gain and cover the peak with a seasonal painter before committing to a permanent salary.',
  'claude:ask':
    'I would buy or first rent the sprayer setup, measure the speed-up on two exterior jobs, and use a seasonal painter for the summer peak. Revisit a permanent hire in the autumn with real numbers.',
  'grok:ask':
    'Stage it: sprayer now, seasonal help for May to August, permanent hire decision in the autumn based on the measured backlog.',
};

function excerpt(s: string, n = 140): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length <= n ? one : `${one.slice(0, n - 3)}...`;
}

export function fixtureReply(provider: ProviderId, req: InvokeRequest): string {
  const question = req.items.find((i) => i.kind === 'question')?.text ?? '';
  const example = councilExampleReply(provider, req.role, question);
  if (example !== undefined) return example;
  if (PAINTING_PATTERN.test(question)) {
    const t = PAINTING[`${provider}:${req.role}`];
    if (t !== undefined) return t;
  }
  const turns = req.items.filter((i) => i.kind === 'turn');
  const history = req.items.filter((i) => i.kind === 'history').length;
  switch (req.role) {
    case 'ask':
    case 'independent':
      return `Generic simulated ${req.role} answer to "${excerpt(question)}". It considered ${history} selected history message(s) and no other participant's answer.`;
    case 'critique':
      return `Generic simulated critique. It names ${turns.map((t) => `turn ${t.turn}`).join(', ')}: "${excerpt(turns[0]?.text ?? '', 60)}" and "${excerpt(turns[1]?.text ?? '', 60)}".`;
    case 'rebuttal':
      return `Generic simulated rebuttal to turn 4: "${excerpt(turns.find((t) => t.turn === 4)?.text ?? '', 80)}".`;
    case 'summary':
      return `Generic simulated summary of turns ${turns.map((t) => t.turn).join(', ')}. Agreements and disagreements cannot be judged by a simulation; no consensus is claimed. Decision for Eric: review the turns above.`;
  }
}

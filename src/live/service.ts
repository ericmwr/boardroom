/**
 * The live part of the browser application (Assignment 011A): for each live
 * provider one gate, one adapter, the coordinator option and the browser's
 * view (012A), above one shared attempt record; and the live Council (014A),
 * which is the three of them plus Eric's recorded decisions. Creating it
 * does nothing outside this process: no file, no probe, no provider.
 */
import os from 'node:os';
import type { LiveCouncilOption, LiveOption } from '../app/coordinator.ts';
import type { Db } from '../app/db.ts';
import type { ApiLive } from '../server/api-types.ts';
import { stopAllAttempts } from '../m0/spawn-attempt.ts';
import { LiveAdapter } from './adapter.ts';
import { COUNCIL_AUTHORIZATION, automaticDecision, automaticProblem, type CouncilDecisionState, councilDecisions, councilProblem } from './council-policy.ts';
import { LiveGate, type LiveGateInputs, type LiveHooks, SharedAttempts } from './gate.ts';
import type { LiveProvider } from './home-config.ts';

/**
 * Live attempts the database remembers that may have reached this provider: an
 * Ask or a Council turn, counted by its speaker. An attempt that a crash
 * interrupted counts unless its own steps show that the program was never
 * started (014A).
 */
export function recordedLaunches(db: Db, provider: LiveProvider): number {
  const r = db.prepare(
    `SELECT COUNT(*) AS n FROM attempts a JOIN runs r ON r.id = a.run_id
     WHERE r.execution = 'live' AND a.speaker = ? AND a.outcome IS NOT NULL AND a.outcome NOT IN ('unavailable', 'unsupported', 'cancelled')
       AND NOT (a.outcome = 'interrupted'
         AND EXISTS (SELECT 1 FROM run_events e WHERE e.run_id = a.run_id AND e.type = 'attempt_stage' AND json_extract(e.data, '$.attemptId') = a.id)
         AND NOT EXISTS (SELECT 1 FROM run_events e WHERE e.run_id = a.run_id AND e.type = 'attempt_stage' AND json_extract(e.data, '$.attemptId') = a.id AND json_extract(e.data, '$.stage') IN ('starting', 'waiting', 'ending')))`,
  ).get(provider) as { n: number };
  // An investigation is one launch too (016D-1, BUD-1), unless its own record says that no process was created.
  const i = db.prepare("SELECT COUNT(*) AS n FROM investigations WHERE provider = ? AND launched_at IS NOT NULL AND COALESCE(json_extract(evidence, '$.started'), 1) <> 0").get(provider) as { n: number };
  return Number(r.n) + Number(i.n);
}

export interface LiveProviderService {
  readonly gate: LiveGate;
  readonly option: LiveOption;
  view(): ApiLive;
  /** Starts the readiness check Eric asked for; resolves when it has finished. */
  check(): Promise<void>;
}

export interface LiveService {
  readonly claude: LiveProviderService;
  readonly codex: LiveProviderService;
  readonly grok: LiveProviderService;
  readonly options: Readonly<Record<LiveProvider, LiveOption>>;
  readonly council: LiveCouncilOption & { decisions(): CouncilDecisionState[]; automaticDecision(): CouncilDecisionState };
  view(): Record<LiveProvider, ApiLive>;
  check(provider: LiveProvider): Promise<void>;
  /** Closing Boardroom: ends a running attempt; its verification continues until the caller's time limit. */
  stopAll(): void;
  close(): Promise<void>;
}

/** The real computer's side of the gate inputs; the server modules themselves never read the environment. */
export function hostInputs(): Pick<LiveGateInputs, 'platform' | 'env' | 'homeDir'> {
  return { platform: process.platform, env: process.env, homeDir: os.homedir() };
}

function providerService(provider: LiveProvider, i: LiveGateInputs, shared: SharedAttempts, hooks: LiveHooks): LiveProviderService {
  const gate = new LiveGate(provider, i, shared, hooks);
  const { policy, profile } = gate;
  return {
    gate,
    option: { adapter: new LiveAdapter(gate), program: profile.program, deadlineMs: policy.overallTimeoutMs, sharedHistoryAllowed: policy.sharedHistoryAllowed,
      outbound: profile.outbound, maxInputBytes: policy.maxPromptBytes, blocker: () => gate.blocker(), remaining: () => gate.remaining(),
      requested: () => ({ model: gate.model, reasoning: profile.reasoning, instructions: profile.instructions, answerTimeMs: policy.providerTimeoutMs }),
      recheck: async () => {
        await gate.check();
        return gate.blocker();
      },
    },
    view: () => ({
      configured: true, ...gate.status(), reason: gate.blocker()?.message ?? null, model: gate.model, reasoning: profile.reasoning, instructions: profile.instructions,
      providerTimeoutMs: policy.providerTimeoutMs, overallTimeoutMs: policy.overallTimeoutMs, sharedHistoryAllowed: policy.sharedHistoryAllowed,
    }),
    check: async () => void (await gate.check()),
  };
}

export function createLiveService(i: LiveGateInputs, hooks: LiveHooks = {}): LiveService {
  const shared = new SharedAttempts(i, hooks);
  const claude = providerService('claude', i, shared, hooks);
  const codex = providerService('codex', i, shared, hooks);
  const grok = providerService('grok', i, shared, hooks);
  const all = { claude, codex, grok };
  const decided = hooks.councilAuthorization ?? COUNCIL_AUTHORIZATION;
  return {
    ...all,
    options: { claude: claude.option, codex: codex.option, grok: grok.option },
    council: { blocker: () => councilProblem(decided), automaticBlocker: () => automaticProblem(decided), decisions: () => councilDecisions(decided), automaticDecision: () => automaticDecision(decided) },
    view: () => ({ claude: claude.view(), codex: codex.view(), grok: grok.view() }),
    check: (provider) => all[provider].check(),
    stopAll: () => stopAllAttempts(),
    close: async () => {
      await Promise.all(Object.values(all).map((p) => p.gate.close()));
      await shared.journal.close();
    },
  };
}

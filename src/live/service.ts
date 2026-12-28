/**
 * The live part of the browser application (Assignment 011A): for each live
 * provider one gate, one adapter, the coordinator option and the browser's
 * view (012A), above one shared attempt record. Creating it
 * does nothing outside this process: no file, no probe, no provider.
 */
import os from 'node:os';
import type { LiveOption } from '../app/coordinator.ts';
import type { Db } from '../app/db.ts';
import type { ApiLive } from '../server/api-types.ts';
import { stopAllAttempts } from '../m0/spawn-attempt.ts';
import { LiveAdapter } from './adapter.ts';
import { LiveGate, type LiveGateInputs, type LiveHooks, SharedAttempts } from './gate.ts';
import type { LiveProvider } from './home-config.ts';

/** Live attempts the database remembers that may have reached this provider. */
export function recordedLaunches(db: Db, provider: LiveProvider): number {
  const r = db.prepare(
    `SELECT COUNT(*) AS n FROM attempts a JOIN runs r ON r.id = a.run_id
     WHERE r.execution = 'live' AND r.ask_provider = ? AND a.outcome IS NOT NULL AND a.outcome NOT IN ('unavailable', 'unsupported', 'cancelled')`,
  ).get(provider) as { n: number };
  return Number(r.n);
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
    option: { adapter: new LiveAdapter(gate), program: profile.program, deadlineMs: policy.overallTimeoutMs, sharedHistoryAllowed: policy.sharedHistoryAllowed, outbound: profile.outbound, maxInputBytes: policy.maxPromptBytes, blocker: () => gate.blocker() },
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
  return {
    ...all,
    options: { claude: claude.option, codex: codex.option, grok: grok.option },
    view: () => ({ claude: claude.view(), codex: codex.view(), grok: grok.view() }),
    check: (provider) => all[provider].check(),
    stopAll: () => stopAllAttempts(),
    close: async () => {
      await Promise.all(Object.values(all).map((p) => p.gate.close()));
      await shared.journal.close();
    },
  };
}

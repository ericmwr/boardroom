/**
 * The live part of the browser application (Assignment 011A): one gate, one
 * adapter, the coordinator option and the browser's view of both. Creating it
 * does nothing outside this process: no file, no probe, no provider.
 */
import os from 'node:os';
import type { LiveOption } from '../app/coordinator.ts';
import type { Db } from '../app/db.ts';
import type { ApiLive } from '../server/api-types.ts';
import { stopAllAttempts } from '../m0/spawn-attempt.ts';
import { LIVE_SYSTEM_PROMPT } from './arguments.ts';
import { ClaudeAdapter } from './claude-adapter.ts';
import { LiveGate, type LiveGateInputs, type LiveHooks } from './gate.ts';

/** Live attempts the database remembers that may have reached Claude Code. */
export function recordedLaunches(db: Db): number {
  const r = db.prepare(
    `SELECT COUNT(*) AS n FROM attempts a JOIN runs r ON r.id = a.run_id
     WHERE r.execution = 'live' AND a.outcome IS NOT NULL AND a.outcome NOT IN ('unavailable', 'unsupported', 'cancelled')`,
  ).get() as { n: number };
  return Number(r.n);
}

export interface LiveService {
  readonly gate: LiveGate;
  readonly option: LiveOption;
  view(): ApiLive;
  /** Starts the readiness check Eric asked for; resolves when it has finished. */
  check(): Promise<void>;
  /** Closing Boardroom: ends a running attempt; its verification continues until the caller's time limit. */
  stopAll(): void;
  close(): Promise<void>;
}

/** The real computer's side of the gate inputs; the server modules themselves never read the environment. */
export function hostInputs(): Pick<LiveGateInputs, 'platform' | 'env' | 'homeDir'> {
  return { platform: process.platform, env: process.env, homeDir: os.homedir() };
}

export function createLiveService(i: LiveGateInputs, hooks: LiveHooks = {}): LiveService {
  const gate = new LiveGate(i, hooks);
  return {
    gate,
    option: { adapter: new ClaudeAdapter(gate), deadlineMs: gate.policy.overallTimeoutMs, sharedHistoryAllowed: gate.policy.sharedHistoryAllowed, blocker: () => gate.blocker() },
    view: () => ({
      configured: true, ...gate.status(), reason: gate.blocker()?.message ?? null, instructions: LIVE_SYSTEM_PROMPT,
      providerTimeoutMs: gate.policy.providerTimeoutMs, overallTimeoutMs: gate.policy.overallTimeoutMs, sharedHistoryAllowed: gate.policy.sharedHistoryAllowed,
    }),
    check: async () => void (await gate.check()),
    stopAll: () => stopAllAttempts(),
    close: () => gate.close(),
  };
}

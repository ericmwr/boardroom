/**
 * Attempt registry (proposal 7.2; tests T15 to T18, T20, T22).
 *
 * - Every attempt gets a unique server-assigned id (crypto.randomUUID).
 * - An attempt is reserved, and written to the journal, before dispatch.
 * - One attempt per (runId, turnKey): a second start is refused and does not
 *   consume budget.
 * - Each run has an attempt budget (Council: 6, preserved unchanged).
 *   Reserved attempts consume budget whether they succeed or fail; there is no
 *   automatic retry and no recovery functionality.
 * - Results are accepted only for the live reservation; late or unknown
 *   results are rejected.
 * - Unresolved work (a process that survived termination, or was found alive
 *   after a parent crash) blocks every further launch until it is resolved.
 * - A quota or login outcome pauses the run: no retry, no provider switch.
 *
 * The journal is an append-only JSON-lines file written synchronously with
 * fsync. It holds ids, states, PIDs and start tokens only: never prompts,
 * arguments, environment values or replies.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { Outcome, ProcessIdentity } from './types.ts';

export type AttemptState = 'reserved' | 'running' | 'closed' | 'interrupted';

export interface AttemptRecord {
  attemptId: string;
  runId: string;
  turnKey: string;
  state: AttemptState;
  reservedAt: string;
  root: ProcessIdentity | null;
  posixGroup: boolean;
  descendants: ProcessIdentity[];
  outcome: Outcome | null;
  resultAccepted: boolean;
}

export interface RunRecord {
  runId: string;
  attemptBudget: number;
  attemptsReserved: number;
  paused: string | null;
}

export type ReserveResult =
  | { ok: true; attemptId: string; attemptsRemaining: number }
  | { ok: false; outcome: 'rejected_duplicate' | 'blocked_unresolved_work' | 'budget_exhausted' | 'run_paused'; reason: string };

type JournalEvent =
  | { e: 'run'; runId: string; attemptBudget: number }
  | { e: 'reserve'; attemptId: string; runId: string; turnKey: string; at: string }
  | { e: 'spawn'; attemptId: string; root: ProcessIdentity; posixGroup: boolean }
  | { e: 'desc'; attemptId: string; ids: ProcessIdentity[] }
  | { e: 'close'; attemptId: string; outcome: Outcome }
  | { e: 'accept'; attemptId: string }
  | { e: 'pause'; runId: string; reason: string }
  | { e: 'unresolved'; attemptId: string; pids: number[] }
  | { e: 'resolved'; attemptId: string }
  | { e: 'interrupted'; attemptId: string };

export class AttemptRegistry {
  readonly #runs = new Map<string, RunRecord>();
  readonly #attempts = new Map<string, AttemptRecord>();
  readonly #turns = new Map<string, string>(); // `${runId}\u0000${turnKey}` -> attemptId
  readonly #unresolved = new Map<string, number[]>();
  readonly #journalPath: string | null;
  #replaying = false;

  constructor(opts: { journalPath?: string } = {}) {
    this.#journalPath = opts.journalPath ?? null;
  }

  #write(ev: JournalEvent): void {
    if (this.#replaying || this.#journalPath === null) return;
    const fd = fs.openSync(this.#journalPath, 'a');
    try {
      fs.writeSync(fd, JSON.stringify(ev) + '\n');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  createRun(runId: string, attemptBudget: number): void {
    if (this.#runs.has(runId)) throw new Error('run already exists');
    if (!Number.isInteger(attemptBudget) || attemptBudget < 1) throw new Error('attempt budget must be a positive integer');
    this.#runs.set(runId, { runId, attemptBudget, attemptsReserved: 0, paused: null });
    this.#write({ e: 'run', runId, attemptBudget });
  }

  getRun(runId: string): RunRecord | undefined {
    const r = this.#runs.get(runId);
    return r === undefined ? undefined : { ...r };
  }

  getAttempt(attemptId: string): AttemptRecord | undefined {
    const a = this.#attempts.get(attemptId);
    return a === undefined ? undefined : { ...a, descendants: [...a.descendants] };
  }

  attempts(): AttemptRecord[] {
    return [...this.#attempts.values()].map((a) => ({ ...a, descendants: [...a.descendants] }));
  }

  hasUnresolvedWork(): boolean {
    return this.#unresolved.size > 0;
  }

  unresolved(): { attemptId: string; pids: number[] }[] {
    return [...this.#unresolved.entries()].map(([attemptId, pids]) => ({ attemptId, pids: [...pids] }));
  }

  /** Synchronous: two concurrent starts of the same turn cannot both succeed. */
  reserve(runId: string, turnKey: string, attemptIdOverride?: string): ReserveResult {
    if (this.#unresolved.size > 0) {
      return { ok: false, outcome: 'blocked_unresolved_work', reason: 'unresolved work from an earlier attempt blocks new launches' };
    }
    const run = this.#runs.get(runId);
    if (run === undefined) return { ok: false, outcome: 'run_paused', reason: 'unknown run' };
    if (run.paused !== null) return { ok: false, outcome: 'run_paused', reason: `run paused: ${run.paused}` };
    const key = `${runId}\u0000${turnKey}`;
    if (this.#turns.has(key)) return { ok: false, outcome: 'rejected_duplicate', reason: 'this run turn already has an attempt' };
    if (run.attemptsReserved >= run.attemptBudget) {
      return { ok: false, outcome: 'budget_exhausted', reason: `attempt budget of ${run.attemptBudget} exhausted` };
    }
    const attemptId = attemptIdOverride ?? randomUUID();
    if (this.#attempts.has(attemptId)) throw new Error('attempt id collision');
    const at = new Date().toISOString();
    // Journal first: the reservation is durable before anything is dispatched.
    this.#write({ e: 'reserve', attemptId, runId, turnKey, at });
    run.attemptsReserved++;
    this.#turns.set(key, attemptId);
    this.#attempts.set(attemptId, {
      attemptId,
      runId,
      turnKey,
      state: 'reserved',
      reservedAt: at,
      root: null,
      posixGroup: false,
      descendants: [],
      outcome: null,
      resultAccepted: false,
    });
    return { ok: true, attemptId, attemptsRemaining: run.attemptBudget - run.attemptsReserved };
  }

  recordSpawn(attemptId: string, root: ProcessIdentity, posixGroup: boolean): void {
    const a = this.#mustGet(attemptId);
    a.root = root;
    a.posixGroup = posixGroup;
    a.state = 'running';
    this.#write({ e: 'spawn', attemptId, root, posixGroup });
  }

  recordDescendants(attemptId: string, ids: ProcessIdentity[]): void {
    const a = this.#mustGet(attemptId);
    const fresh = ids.filter((i) => !a.descendants.some((d) => d.pid === i.pid));
    if (fresh.length === 0) return;
    a.descendants.push(...fresh);
    this.#write({ e: 'desc', attemptId, ids: fresh });
  }

  /** Close the attempt. After this, no output or result for it is accepted. */
  close(attemptId: string, outcome: Outcome): void {
    const a = this.#mustGet(attemptId);
    if (a.state === 'closed' || a.state === 'interrupted') return;
    a.state = 'closed';
    a.outcome = outcome;
    this.#write({ e: 'close', attemptId, outcome });
  }

  /**
   * Accept a result exactly once, only while the reservation is live and the
   * ids match. Returns false for late, duplicate or unknown results.
   */
  acceptResult(runId: string, attemptId: string): boolean {
    const a = this.#attempts.get(attemptId);
    if (a === undefined || a.runId !== runId) return false;
    if (a.state !== 'running' || a.resultAccepted) return false;
    a.resultAccepted = true;
    this.#write({ e: 'accept', attemptId });
    return true;
  }

  pauseRun(runId: string, reason: string): void {
    const run = this.#runs.get(runId);
    if (run === undefined || run.paused !== null) return;
    run.paused = reason;
    this.#write({ e: 'pause', runId, reason });
  }

  markUnresolved(attemptId: string, pids: number[]): void {
    this.#mustGet(attemptId);
    this.#unresolved.set(attemptId, [...pids]);
    this.#write({ e: 'unresolved', attemptId, pids });
  }

  /** Only call after verifying that every listed process is gone. */
  markResolved(attemptId: string): void {
    if (!this.#unresolved.delete(attemptId)) return;
    this.#write({ e: 'resolved', attemptId });
  }

  #mustGet(attemptId: string): AttemptRecord {
    const a = this.#attempts.get(attemptId);
    if (a === undefined) throw new Error('unknown attempt id');
    return a;
  }

  /**
   * Rebuild a registry from a journal after a parent crash. Every attempt that
   * was reserved or running without a close is marked 'interrupted' (it still
   * counts against the budget; nothing is retried). Interrupted attempts that
   * had a process are returned so the caller can check and clean up their
   * processes; until then they are recorded as unresolved work.
   */
  static recover(journalPath: string): { registry: AttemptRegistry; interrupted: AttemptRecord[] } {
    const reg = new AttemptRegistry({ journalPath });
    const lines = fs.existsSync(journalPath) ? fs.readFileSync(journalPath, 'utf8').split('\n') : [];
    reg.#replaying = true;
    for (const line of lines) {
      if (line.trim().length === 0) continue;
      let ev: JournalEvent;
      try {
        ev = JSON.parse(line) as JournalEvent;
      } catch {
        continue; // torn final line after a crash
      }
      switch (ev.e) {
        case 'run':
          reg.createRun(ev.runId, ev.attemptBudget);
          break;
        case 'reserve':
          reg.#reserveReplay(ev.runId, ev.turnKey, ev.attemptId, ev.at);
          break;
        case 'spawn':
          reg.recordSpawn(ev.attemptId, ev.root, ev.posixGroup);
          break;
        case 'desc':
          reg.recordDescendants(ev.attemptId, ev.ids);
          break;
        case 'close':
          reg.close(ev.attemptId, ev.outcome);
          break;
        case 'accept':
          reg.#mustGet(ev.attemptId).resultAccepted = true;
          break;
        case 'pause':
          reg.pauseRun(ev.runId, ev.reason);
          break;
        case 'unresolved':
          reg.markUnresolved(ev.attemptId, ev.pids);
          break;
        case 'resolved':
          reg.markResolved(ev.attemptId);
          break;
        case 'interrupted':
          reg.#mustGet(ev.attemptId).state = 'interrupted';
          break;
      }
    }
    reg.#replaying = false;
    const interrupted: AttemptRecord[] = [];
    for (const a of reg.#attempts.values()) {
      if (a.state === 'reserved' || a.state === 'running') {
        a.state = 'interrupted';
        a.outcome = 'interrupted';
        reg.#write({ e: 'interrupted', attemptId: a.attemptId });
        if (a.root !== null) {
          reg.markUnresolved(a.attemptId, [a.root.pid, ...a.descendants.map((d) => d.pid)]);
        }
        interrupted.push({ ...a, descendants: [...a.descendants] });
      }
    }
    return { registry: reg, interrupted };
  }

  #reserveReplay(runId: string, turnKey: string, attemptId: string, at: string): void {
    const run = this.#runs.get(runId);
    if (run === undefined) return;
    run.attemptsReserved++;
    this.#turns.set(`${runId}\u0000${turnKey}`, attemptId);
    this.#attempts.set(attemptId, {
      attemptId,
      runId,
      turnKey,
      state: 'reserved',
      reservedAt: at,
      root: null,
      posixGroup: false,
      descendants: [],
      outcome: null,
      resultAccepted: false,
    });
  }
}

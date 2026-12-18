/**
 * Identity-safe cleanup of fake-provider processes for the diagnostics and
 * the tests (Assignment 002.1, F-001).
 *
 * The fake provider writes "<role> <pid>" lines to a PID file. A PID on its
 * own is not proof of ownership: by the time a check cleans up, the process
 * may have exited and its PID been given to an unrelated process. So:
 *
 * 1. Each claimed PID's identity (start token) is captured the first time the
 *    claim is seen, while the fake is expected to be running.
 * 2. Ownership is graded. 'parent-chain': in that same process list the PID
 *    descends from this Node process (the strongest evidence available
 *    without reading command lines). 'claim-time': the identity was captured
 *    at claim time but the parent chain was already broken (for example an
 *    orphaned grandchild); the residual risk is a PID reused in the few
 *    milliseconds between the fake's write and the capture.
 * 3. Cleanup signals a process only when its current start token matches the
 *    captured one. A reused PID, an unreadable identity or a failed process
 *    list is never signalled; it is reported as refused or uncertain, and the
 *    cleanup is reported as unresolved.
 *
 * Cleanup results distinguish "attempted" (a signal was sent) from
 * "confirmed gone" (re-verified by identity afterwards).
 */
import fs from 'node:fs';
import { pidExists, probeStates, snapshotProcesses, type InspectDeps, type ProcEntry, type ProcessSnapshot } from './process-tree.ts';
import type { ProcessIdentity, ProcessState } from './types.ts';

export type Ownership = 'parent-chain' | 'claim-time';

export interface OwnedProcess {
  role: string;
  pid: number;
  startToken: string;
  ownership: Ownership;
  capturedAt: string;
}

export interface UnverifiedClaim {
  role: string;
  pid: number;
  reason: 'identity-unreadable' | 'inspection-failed';
}

export interface GoneBeforeCapture {
  role: string;
  pid: number;
}

export function readPidClaims(file: string): { role: string; pid: number }[] {
  if (!fs.existsSync(file)) return [];
  const out: { role: string; pid: number }[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [role, pid] = line.trim().split(' ');
    if (role === undefined || pid === undefined || !/^\d+$/.test(pid)) continue;
    out.push({ role, pid: Number(pid) });
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** True when `pid` descends from `anchorPid` in the snapshot (bounded walk; Windows: no child older than its parent). */
export function descendsFrom(snap: ProcessSnapshot, pid: number, anchorPid: number, maxHops = 8): boolean {
  let cur: ProcEntry | undefined = snap.entries.get(pid);
  for (let hop = 0; hop < maxHops && cur !== undefined; hop++) {
    if (cur.ppid === anchorPid) return true;
    const parent = snap.entries.get(cur.ppid);
    if (parent === undefined) return false;
    if (snap.method === 'windows-cim' && cur.startToken !== null && parent.startToken !== null && cur.startToken < parent.startToken) return false;
    cur = parent;
  }
  return false;
}

/** Watches a fake-provider PID file and captures each claimed process's identity on first sight. */
export class PidClaimWatcher {
  readonly #file: string;
  readonly #anchorPid: number;
  readonly #platform: NodeJS.Platform;
  readonly #inspect: InspectDeps;
  readonly #seen = new Set<number>();
  readonly #owned: OwnedProcess[] = [];
  readonly #unverified: UnverifiedClaim[] = [];
  readonly #gone: GoneBeforeCapture[] = [];

  constructor(opts: { file: string; anchorPid?: number; platform?: NodeJS.Platform; inspect?: InspectDeps }) {
    this.#file = opts.file;
    this.#anchorPid = opts.anchorPid ?? process.pid;
    this.#platform = opts.platform ?? process.platform;
    this.#inspect = opts.inspect ?? {};
  }

  async poll(): Promise<void> {
    const fresh = readPidClaims(this.#file).filter((c) => !this.#seen.has(c.pid));
    if (fresh.length === 0) return;
    let snap: ProcessSnapshot | null;
    try {
      snap = await (this.#inspect.snapshot ?? snapshotProcesses)(this.#platform);
    } catch {
      snap = null;
    }
    const at = new Date().toISOString();
    for (const c of fresh) {
      this.#seen.add(c.pid);
      if (snap === null) {
        this.#unverified.push({ ...c, reason: 'inspection-failed' });
        continue;
      }
      const e = snap.entries.get(c.pid);
      if (e === undefined || e.zombie) {
        // Not present when first seen: the claimed process had already ended.
        if (!pidExists(c.pid) || e?.zombie === true) this.#gone.push(c);
        else this.#unverified.push({ ...c, reason: 'identity-unreadable' });
        continue;
      }
      if (e.startToken === null) {
        this.#unverified.push({ ...c, reason: 'identity-unreadable' });
        continue;
      }
      this.#owned.push({ ...c, startToken: e.startToken, ownership: descendsFrom(snap, c.pid, this.#anchorPid) ? 'parent-chain' : 'claim-time', capturedAt: at });
    }
  }

  /** Polls until at least `count` claims have been seen. */
  async waitFor(count: number, timeoutMs = 30_000, pollMs = 25): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      await this.poll();
      if (this.#seen.size >= count) return;
      if (Date.now() > end) throw new Error(`fake processes did not start (${this.#seen.size}/${count})`);
      await sleep(pollMs);
    }
  }

  owned(): OwnedProcess[] {
    return this.#owned.map((o) => ({ ...o }));
  }
  unverified(): UnverifiedClaim[] {
    return this.#unverified.map((u) => ({ ...u }));
  }
  goneBeforeCapture(): GoneBeforeCapture[] {
    return this.#gone.map((g) => ({ ...g }));
  }
  pidsByRole(): Map<string, number[]> {
    const m = new Map<string, number[]>();
    for (const o of [...this.#owned, ...this.#unverified, ...this.#gone]) m.set(o.role, [...(m.get(o.role) ?? []), o.pid]);
    return m;
  }
  pid(role: string): number | undefined {
    return this.pidsByRole().get(role)?.[0];
  }
  /** The owned process for a role, if its identity was captured. */
  ownedByRole(role: string): OwnedProcess[] {
    return this.#owned.filter((o) => o.role === role).map((o) => ({ ...o }));
  }
}

export interface SurvivorCheck {
  /** Confirmed original processes still running. */
  alive: number[];
  /** Processes whose fate cannot be established (refused to count either way). */
  uncertain: { pid: number; state: ProcessState | 'unverified-claim' }[];
  /** Confirmed gone (exited, or PID now held by another process). */
  gone: number[];
}

/** Independent liveness check by identity (never by PID alone). */
export async function checkSurvivors(owned: readonly OwnedProcess[], unverified: readonly UnverifiedClaim[] = [], opts: { platform?: NodeJS.Platform; inspect?: InspectDeps } = {}): Promise<SurvivorCheck> {
  const ids: ProcessIdentity[] = owned.map((o) => ({ pid: o.pid, startToken: o.startToken }));
  const states = await probeStates(ids, opts.platform ?? process.platform, opts.inspect ?? {});
  const out: SurvivorCheck = { alive: [], uncertain: [], gone: [] };
  for (const o of owned) {
    const s = states.get(o.pid) ?? 'inspection-failed';
    if (s === 'alive') out.alive.push(o.pid);
    else if (s === 'dead' || s === 'reused') out.gone.push(o.pid);
    else out.uncertain.push({ pid: o.pid, state: s });
  }
  for (const u of unverified) {
    // An unverified claim that no longer holds any PID is confirmed gone.
    if (!pidExists(u.pid)) out.gone.push(u.pid);
    else out.uncertain.push({ pid: u.pid, state: 'unverified-claim' });
  }
  return out;
}

export interface CleanupReport {
  /** Processes a kill was sent to (identity confirmed immediately before). */
  attempted: number[];
  /** Processes re-verified gone after cleanup (exited, or PID reused by another process). */
  confirmedGone: number[];
  /** Confirmed original processes still running after cleanup. */
  stillAlive: number[];
  /** Processes deliberately not signalled, with the reason. */
  refused: { pid: number; reason: string }[];
  /** true only when every claimed process is confirmed gone. */
  resolved: boolean;
}

export interface CleanupDeps extends InspectDeps {
  /** Kill one process (tests inject a failing or recording kill). Default: SIGKILL / TerminateProcess. */
  kill?: (pid: number) => void;
}

/**
 * Kill only processes whose identity is confirmed, then verify. Never signals a
 * reused PID, an unverifiable identity or anything when the process list
 * cannot be read.
 */
export async function safeCleanup(
  owned: readonly OwnedProcess[],
  unverified: readonly UnverifiedClaim[] = [],
  opts: { platform?: NodeJS.Platform; deps?: CleanupDeps; settleMs?: number } = {},
): Promise<CleanupReport> {
  const platform = opts.platform ?? process.platform;
  const inspect: InspectDeps = opts.deps?.snapshot !== undefined ? { snapshot: opts.deps.snapshot } : {};
  const kill =
    opts.deps?.kill ??
    ((pid: number) => {
      process.kill(pid, 'SIGKILL');
    });
  const report: CleanupReport = { attempted: [], confirmedGone: [], stillAlive: [], refused: [], resolved: false };
  const notSignalled = new Map<number, string>();
  const before = await checkSurvivors(owned, unverified, { platform, inspect });
  for (const u of before.uncertain) {
    notSignalled.set(u.pid, u.state === 'unverified-claim' ? 'identity was never captured; a PID alone is not proof of ownership' : `identity ${u.state}; not signalled`);
  }
  for (const pid of before.alive) {
    // Re-confirm identity immediately before the signal.
    const o = owned.find((x) => x.pid === pid)!;
    const now = (await probeStates([{ pid, startToken: o.startToken }], platform, inspect)).get(pid);
    if (now !== 'alive') {
      if (now !== 'dead' && now !== 'reused') notSignalled.set(pid, `identity ${now ?? 'inspection-failed'} at signal time; not signalled`);
      continue;
    }
    try {
      kill(pid);
    } catch {
      /* outcome established by verification below */
    }
    report.attempted.push(pid);
  }
  if (report.attempted.length > 0) await sleep(opts.settleMs ?? 300);
  const after = await checkSurvivors(owned, unverified, { platform, inspect });
  report.confirmedGone = after.gone;
  report.stillAlive = after.alive;
  for (const u of after.uncertain) {
    report.refused.push({ pid: u.pid, reason: notSignalled.get(u.pid) ?? `identity ${u.state} after cleanup` });
  }
  report.resolved = report.stillAlive.length === 0 && report.refused.length === 0;
  return report;
}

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
 * 3. Cleanup force-terminates a process only when its ownership was
 *    independently established ('parent-chain') AND its current start token
 *    still matches. A reused PID, an unreadable identity or a failed process
 *    list is never signalled.
 * 4. Assignment 002.2: a 'claim-time' identity (or an unverified claim) is
 *    never force-terminated. The PID file is written by the process itself,
 *    so a matching identity captured from it is not independent proof that
 *    the process is ours. Such processes are observed until their bounded
 *    lifetime expires (every fake process exits on its own, see
 *    test/fixtures/fake-provider.mjs --lifetime) plus a grace period. If they
 *    are still present at that deadline, the cleanup is unresolved.
 *
 * Cleanup results distinguish "forced" (a kill was sent and the process is
 * confirmed gone), "natural" (it exited on its own while observed, without a
 * signal from us) and "already gone", and list ownership-uncertain PIDs.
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
  /** Latest time the process is expected to have exited on its own (bounded fake lifetime). */
  expectedExitBy: string;
}

export interface UnverifiedClaim {
  role: string;
  pid: number;
  reason: 'identity-unreadable' | 'inspection-failed';
  expectedExitBy: string;
}

/** Default bounded lifetime of a fake-provider process (fake-provider.mjs). */
export const DEFAULT_FAKE_LIFETIME_MS = 120_000;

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
  readonly #lifetimeMs: number;

  /**
   * lifetimeMs: the --lifetime given to the fake processes behind this PID
   * file (default 120000). It sets how long cleanup observes a process whose
   * ownership cannot be independently established.
   */
  constructor(opts: { file: string; anchorPid?: number; platform?: NodeJS.Platform; inspect?: InspectDeps; lifetimeMs?: number }) {
    this.#file = opts.file;
    this.#lifetimeMs = opts.lifetimeMs ?? DEFAULT_FAKE_LIFETIME_MS;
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
    // The claim is written by the process shortly after it starts, so it exits
    // on its own no later than about lifetimeMs after this moment.
    const exitBy = new Date(Date.now() + this.#lifetimeMs).toISOString();
    for (const c of fresh) {
      this.#seen.add(c.pid);
      if (snap === null) {
        this.#unverified.push({ ...c, reason: 'inspection-failed', expectedExitBy: exitBy });
        continue;
      }
      const e = snap.entries.get(c.pid);
      if (e === undefined || e.zombie) {
        // Not present when first seen: the claimed process had already ended.
        if (!pidExists(c.pid) || e?.zombie === true) this.#gone.push(c);
        else this.#unverified.push({ ...c, reason: 'identity-unreadable', expectedExitBy: exitBy });
        continue;
      }
      if (e.startToken === null) {
        this.#unverified.push({ ...c, reason: 'identity-unreadable', expectedExitBy: exitBy });
        continue;
      }
      this.#owned.push({ ...c, startToken: e.startToken, ownership: descendsFrom(snap, c.pid, this.#anchorPid) ? 'parent-chain' : 'claim-time', capturedAt: at, expectedExitBy: exitBy });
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
  /** Processes a kill was sent to (independent ownership and identity confirmed immediately before). */
  attempted: number[];
  /** Every claimed process confirmed gone by the end (union of forcedGone, cascadeGone, naturalGone and alreadyGone). */
  confirmedGone: number[];
  /** Gone after a kill this cleanup sent (forced cleanup). */
  forcedGone: number[];
  /**
   * Independently owned (parent-chain) processes that were alive when cleanup
   * began and were found gone at their own signal-time re-check, after this
   * cleanup had already terminated another owned process (for example their
   * ancestor). Typical on Windows, where ending a Node.js parent closes its
   * kill-on-close job and ends its non-detached children (002.3). They were
   * not signalled individually, and they are not counted as natural exits.
   */
  cascadeGone: number[];
  /** Exited on its own while observed, with no signal from this cleanup (natural termination). */
  naturalGone: number[];
  /** Already gone when cleanup started. */
  alreadyGone: number[];
  /** Processes whose ownership could not be independently established: never force-terminated. */
  ownershipUncertain: number[];
  /** Confirmed original processes still running at the end. */
  stillAlive: number[];
  /** Processes not confirmed gone, with the reason (includes ownership-uncertain ones that outlived the deadline). */
  refused: { pid: number; reason: string }[];
  /** How long cleanup waited for natural termination (0 when nothing needed observing). */
  observedMs: number;
  /** true only when every claimed process is confirmed gone. */
  resolved: boolean;
}

export interface CleanupDeps extends InspectDeps {
  /** Kill one process (tests inject a failing or recording kill). Default: SIGKILL / TerminateProcess. */
  kill?: (pid: number) => void;
}

export interface CleanupOptions {
  platform?: NodeJS.Platform;
  deps?: CleanupDeps;
  settleMs?: number;
  /** Added to the expected natural exit time before giving up (default 5000 ms). */
  observeGraceMs?: number;
  /** Upper bound on observation, whatever the expected exit times say (default 130000 ms). */
  maxObserveMs?: number;
  /** Poll interval while observing (default 250 ms). */
  pollMs?: number;
}

/**
 * Cleanup with the ownership invariant (002.2):
 * - parent-chain ownership + matching start token: kill, then verify (forced).
 * - claim-time identity or unverified claim: never killed; observed until its
 *   bounded lifetime has passed (plus grace, capped), then verified (natural).
 * - reused PID, unreadable identity or failed process list: never signalled.
 */
export async function safeCleanup(owned: readonly OwnedProcess[], unverified: readonly UnverifiedClaim[] = [], opts: CleanupOptions = {}): Promise<CleanupReport> {
  const platform = opts.platform ?? process.platform;
  const inspect: InspectDeps = opts.deps?.snapshot !== undefined ? { snapshot: opts.deps.snapshot } : {};
  const kill =
    opts.deps?.kill ??
    ((pid: number) => {
      process.kill(pid, 'SIGKILL');
    });
  const report: CleanupReport = {
    attempted: [],
    confirmedGone: [],
    forcedGone: [],
    cascadeGone: [],
    naturalGone: [],
    alreadyGone: [],
    ownershipUncertain: [],
    stillAlive: [],
    refused: [],
    observedMs: 0,
    resolved: false,
  };
  const notSignalled = new Map<number, string>();
  const before = await checkSurvivors(owned, unverified, { platform, inspect });
  report.alreadyGone = [...before.gone];

  const observe = new Set<number>();
  for (const u of before.uncertain) {
    if (u.state === 'unverified-claim') {
      observe.add(u.pid);
      report.ownershipUncertain.push(u.pid);
      notSignalled.set(u.pid, 'identity was never captured; a PID alone is not proof of ownership; not signalled, did not exit by its lifetime deadline');
    } else {
      notSignalled.set(u.pid, `identity ${u.state}; not signalled`);
    }
  }
  for (const pid of before.alive) {
    const o = owned.find((x) => x.pid === pid)!;
    if (o.ownership !== 'parent-chain') {
      // A matching identity captured from a self-written claim is not independent ownership evidence.
      observe.add(pid);
      report.ownershipUncertain.push(pid);
      notSignalled.set(pid, 'ownership not independently established (claim-time identity only); not signalled, did not exit by its lifetime deadline');
      continue;
    }
    // Re-confirm identity immediately before the signal.
    const now = (await probeStates([{ pid, startToken: o.startToken }], platform, inspect)).get(pid);
    if (now !== 'alive') {
      if (now !== 'dead' && now !== 'reused') notSignalled.set(pid, `identity ${now ?? 'inspection-failed'} at signal time; not signalled`);
      else if (report.attempted.length > 0) report.cascadeGone.push(pid);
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

  // Natural termination: observe ownership-uncertain processes until their bounded lifetime has passed.
  if (observe.size > 0) {
    const started = Date.now();
    const exitBy = Math.max(...[...owned, ...unverified].filter((x) => observe.has(x.pid)).map((x) => Date.parse(x.expectedExitBy)));
    const deadline = Math.min(exitBy + (opts.observeGraceMs ?? 5_000), started + (opts.maxObserveMs ?? 130_000));
    for (;;) {
      const s = await checkSurvivors(
        owned.filter((o) => observe.has(o.pid)),
        unverified.filter((u) => observe.has(u.pid)),
        { platform, inspect },
      );
      for (const pid of s.gone) observe.delete(pid);
      if (observe.size === 0 || Date.now() >= deadline) break;
      await sleep(opts.pollMs ?? 250);
    }
    report.observedMs = Date.now() - started;
  }

  const after = await checkSurvivors(owned, unverified, { platform, inspect });
  const goneAfter = new Set(after.gone);
  report.confirmedGone = after.gone;
  report.forcedGone = report.attempted.filter((p) => goneAfter.has(p));
  report.cascadeGone = report.cascadeGone.filter((p) => goneAfter.has(p));
  report.naturalGone = after.gone.filter((p) => !report.alreadyGone.includes(p) && !report.attempted.includes(p) && !report.cascadeGone.includes(p));
  report.stillAlive = after.alive.filter((p) => !report.ownershipUncertain.includes(p));
  for (const pid of after.alive) {
    if (report.ownershipUncertain.includes(pid)) report.refused.push({ pid, reason: notSignalled.get(pid)! });
  }
  for (const u of after.uncertain) {
    report.refused.push({ pid: u.pid, reason: notSignalled.get(u.pid) ?? `identity ${u.state} after cleanup` });
  }
  report.resolved = report.stillAlive.length === 0 && report.refused.length === 0;
  return report;
}

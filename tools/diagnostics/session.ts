/**
 * Diagnostic-session execution safety (Assignment 002.1, F-005).
 *
 * Each simulation check keeps its own registry and temporary files (test
 * isolation is preserved), but the session as a whole remembers whether any
 * check left processes that are not confirmed gone. While that is so, every
 * later check that would start a process is skipped and reported as such;
 * read-only checks still run.
 *
 * After each process-starting check the session settles it:
 * 1. Every fake process the check claimed (PID file, identity captured at
 *    claim time) is cleaned up with identity checks (safeCleanup): a reused
 *    PID, an unreadable identity or a failed process list is never signalled,
 *    and a process whose ownership rests on its own claim alone is never
 *    force-terminated; it is observed until its bounded lifetime ends (002.2).
 * 2. Unresolved work recorded by the check's harness registry counts as
 *    settled only if each of its PIDs was independently confirmed gone by
 *    identity. Unresolved work without PIDs (launch-unaccounted) never is.
 * 3. A check that threw leaves the process state unknown and blocks the session.
 *
 * Settling never changes a check's status: a failed containment stays FAIL
 * even when the secondary cleanup succeeded. The cleanup evidence separates
 * "attempted" (a kill was sent) from "confirmed gone" (re-verified by identity).
 */
import type { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { safeCleanup, type CleanupDeps, type CleanupOptions, type CleanupReport, PidClaimWatcher } from '../../src/m0/owned-processes.ts';

export interface SessionBlock {
  checkId: string;
  reason: string;
  /** PIDs involved, if known. */
  pids: number[];
}

/** JSON-friendly evidence of one settle step (kept free of class instances). */
export interface SettleEvidence {
  [k: string]: string | number | boolean | null | number[] | string[] | { pid: number; reason: string }[];
  claimedProcesses: number;
  identityParentChain: number;
  identityClaimTime: number;
  identityUnverified: number;
  goneBeforeCapture: number;
  cleanupAttempted: number[];
  cleanupConfirmedGone: number[];
  /** Gone after a kill sent by the cleanup (forced). */
  cleanupForcedGone: number[];
  /** Owned processes that ended when the cleanup terminated another owned process (for example their ancestor); not signalled themselves (002.3). */
  cleanupCascadeGone: number[];
  /** Exited on its own while observed, without a signal (natural termination). */
  cleanupNaturalGone: number[];
  /** Ownership not independently established: observed only, never force-terminated (002.2). */
  ownershipUncertain: number[];
  /** Longest wait for natural termination in this check, in ms. */
  naturalObservationMs: number;
  cleanupStillAlive: number[];
  cleanupRefused: { pid: number; reason: string }[];
  harnessUnresolvedAttempts: number;
  harnessUnresolvedConfirmedGone: boolean;
  sessionBlocked: boolean;
  sessionBlockReason: string | null;
}

export class DiagSession {
  readonly #blocks: SessionBlock[] = [];
  readonly #skipped: string[] = [];
  #watchers: PidClaimWatcher[] = [];
  #registries: AttemptRegistry[] = [];
  readonly #cleanupDeps: CleanupDeps | undefined;
  readonly #cleanupTiming: Pick<CleanupOptions, 'observeGraceMs' | 'maxObserveMs' | 'pollMs'>;
  readonly #platform: NodeJS.Platform;

  constructor(opts: { platform?: NodeJS.Platform; cleanupDeps?: CleanupDeps; cleanupTiming?: Pick<CleanupOptions, 'observeGraceMs' | 'maxObserveMs' | 'pollMs'> } = {}) {
    this.#platform = opts.platform ?? process.platform;
    this.#cleanupDeps = opts.cleanupDeps;
    this.#cleanupTiming = opts.cleanupTiming ?? {};
  }

  /** Starts tracking a new process-starting check. */
  beginCheck(): void {
    this.#watchers = [];
    this.#registries = [];
  }

  trackWatcher(w: PidClaimWatcher): PidClaimWatcher {
    this.#watchers.push(w);
    return w;
  }

  trackRegistry(r: AttemptRegistry): AttemptRegistry {
    this.#registries.push(r);
    return r;
  }

  /** The first unresolved block, or null when further process-starting checks may run. */
  blockedBy(): SessionBlock | null {
    return this.#blocks[0] ?? null;
  }

  blocks(): SessionBlock[] {
    return this.#blocks.map((b) => ({ ...b, pids: [...b.pids] }));
  }

  record(block: SessionBlock): void {
    this.#blocks.push({ ...block, pids: [...block.pids] });
  }

  noteSkipped(checkId: string): void {
    this.#skipped.push(checkId);
  }

  skipped(): string[] {
    return [...this.#skipped];
  }

  /** Cleans up and accounts for everything the check started. Never changes the check's status. */
  async settle(checkId: string, opts: { threw: boolean }): Promise<SettleEvidence> {
    const reports: CleanupReport[] = [];
    let claimed = 0;
    let chain = 0;
    let claimTime = 0;
    let unverified = 0;
    let goneEarly = 0;
    for (const w of this.#watchers) {
      // Pick up any claim written after the check stopped polling.
      await w.poll();
      const owned = w.owned();
      claimed += owned.length + w.unverified().length + w.goneBeforeCapture().length;
      chain += owned.filter((o) => o.ownership === 'parent-chain').length;
      claimTime += owned.filter((o) => o.ownership === 'claim-time').length;
      unverified += w.unverified().length;
      goneEarly += w.goneBeforeCapture().length;
      reports.push(await safeCleanup(owned, w.unverified(), { platform: this.#platform, ...this.#cleanupTiming, ...(this.#cleanupDeps !== undefined ? { deps: this.#cleanupDeps } : {}) }));
    }
    const attempted = reports.flatMap((r) => r.attempted);
    const confirmedGone = reports.flatMap((r) => r.confirmedGone);
    const stillAlive = reports.flatMap((r) => r.stillAlive);
    const refused = reports.flatMap((r) => r.refused);

    const harnessUnresolved = this.#registries.flatMap((r) => r.unresolved());
    const integrityProblems = this.#registries.filter((r) => r.integrity().status !== 'ok').length;
    const harnessConfirmed = harnessUnresolved.every((u) => u.pids.length > 0 && u.pids.every((p) => confirmedGone.includes(p)));

    let reason: string | null = null;
    let pids: number[] = [];
    if (opts.threw) {
      reason = 'the check failed unexpectedly, so the state of any process it started is unknown';
    } else if (stillAlive.length > 0) {
      reason = `${stillAlive.length} fake process(es) are still running after identity-checked cleanup`;
      pids = stillAlive;
    } else if (refused.length > 0) {
      reason = `${refused.length} fake process(es) could not be confirmed gone and were not signalled (identity or ownership not independently established)`;
      pids = refused.map((r) => r.pid);
    } else if (integrityProblems > 0) {
      reason = 'the check left an attempt journal that cannot be relied on';
    } else if (!harnessConfirmed) {
      reason = 'the harness recorded unresolved work that could not be independently confirmed as gone';
      pids = harnessUnresolved.flatMap((u) => u.pids);
    }
    if (reason !== null) this.record({ checkId, reason, pids });
    const block = this.blockedBy();
    return {
      claimedProcesses: claimed,
      identityParentChain: chain,
      identityClaimTime: claimTime,
      identityUnverified: unverified,
      goneBeforeCapture: goneEarly,
      cleanupAttempted: attempted,
      cleanupConfirmedGone: confirmedGone,
      cleanupForcedGone: reports.flatMap((r) => r.forcedGone),
      cleanupCascadeGone: reports.flatMap((r) => r.cascadeGone),
      cleanupNaturalGone: reports.flatMap((r) => r.naturalGone),
      ownershipUncertain: reports.flatMap((r) => r.ownershipUncertain),
      naturalObservationMs: Math.max(0, ...reports.map((r) => r.observedMs)),
      cleanupStillAlive: stillAlive,
      cleanupRefused: refused,
      harnessUnresolvedAttempts: harnessUnresolved.length,
      harnessUnresolvedConfirmedGone: harnessUnresolved.length > 0 && harnessConfirmed,
      sessionBlocked: block !== null,
      sessionBlockReason: block === null ? null : `${block.checkId}: ${block.reason}`,
    };
  }
}

/**
 * A-025-06: the process ledger of one native case (Assignment 005B.3E.1).
 *
 * Invariant: no fixture cleanup starts while any process that could still
 * use the fixture is active or its end is unresolved. Every process a case
 * starts is registered here at its start (test-owned children, the helper
 * of a direct run, the helper of the in-process writer routine), and so is
 * every helper a child's writer recorded in the fixture journal
 * (`workroot-helper` pid and creation time), which this run did not start
 * itself and can only query.
 *
 * Before cleanup the runner settles the ledger:
 *   - an end is accepted only when it was positively observed: the exit
 *     event of a process this run holds a handle to, or the test-only
 *     process query answering "no process with that ID" or "a different
 *     process (creation time) has that ID now";
 *   - a process that is still running is ended only through this run's own
 *     handle (ChildProcess.kill or the helper session's terminate), then
 *     its exit must be observed within the bound;
 *   - a process this run has no handle to is never terminated (no process
 *     ID lookup, name or command line); it is only queried;
 *   - elapsed time alone never resolves anything: a timeout, a query error
 *     or a malformed answer leaves the process unresolved.
 * An unresolved process keeps every fixture object in place (runWithBase)
 * and stops the stage (the runner), whatever --keep-going says.
 */
import type { ChildProcess } from 'node:child_process';
import type { HelperLauncher, HelperSession } from '../../../src/workroot/helper-protocol.ts';
import type { ProcessOracle } from '../../../src/workroot/replay.ts';

export type ProcessState = { state: 'ended'; how: string } | { state: 'alive'; how: string } | { state: 'unknown'; how: string };

export interface TrackedProcess {
  role: string;
  /** Waits up to boundMs for a positive observation of the end. */
  waitEnded(boundMs: number): Promise<ProcessState>;
  /** Ends it through this run's own handle; null when this run holds no handle (never ended by process ID). */
  terminate: (() => Promise<void>) | null;
}

export interface SettledProcess {
  role: string;
  outcome: 'ended' | 'terminated' | 'unresolved';
  how: string;
}

export interface Settlement {
  processes: SettledProcess[];
  unresolved: SettledProcess[];
}

export class ProcessLedger {
  private readonly tracked: TrackedProcess[] = [];
  private readonly discoverers: (() => Promise<TrackedProcess[]> | TrackedProcess[])[] = [];

  track(p: TrackedProcess): void {
    this.tracked.push(p);
  }

  /** A source of processes found later (helper records in a fixture journal); asked at settlement. */
  discover(fn: () => Promise<TrackedProcess[]> | TrackedProcess[]): void {
    this.discoverers.push(fn);
  }

  size(): number {
    return this.tracked.length;
  }

  /**
   * 005B.3E.2 (A-025-08): a case that could not establish a process's end
   * records it here; the settlement then reports it unresolved whatever a
   * later query says, so the fixture stays untouched and the stage stops.
   */
  markUnresolved(role: string, how: string): void {
    this.tracked.push(unresolvable(role, how));
  }

  /**
   * Establishes the end of every registered process. `waitMs` bounds the
   * wait for a natural end, `terminateWaitMs` the wait after this run ended
   * a process through its own handle.
   */
  async settle(o: { waitMs: number; terminateWaitMs: number }): Promise<Settlement> {
    const all = [...this.tracked];
    for (const d of this.discoverers) {
      try {
        all.push(...(await d()));
      } catch (e) {
        all.push(unresolvable('process discovery', `discovery failed: ${e instanceof Error ? e.message : String(e)}`));
      }
    }
    const out: SettledProcess[] = [];
    for (const p of all) {
      let s: ProcessState;
      try {
        s = await p.waitEnded(o.waitMs);
      } catch (e) {
        s = { state: 'unknown', how: `observation failed: ${e instanceof Error ? e.message : String(e)}` };
      }
      if (s.state === 'ended') {
        out.push({ role: p.role, outcome: 'ended', how: s.how });
        continue;
      }
      if (s.state === 'alive' && p.terminate !== null) {
        try {
          await p.terminate();
          const again = await p.waitEnded(o.terminateWaitMs);
          if (again.state === 'ended') {
            out.push({ role: p.role, outcome: 'terminated', how: `ended by this run through its own handle; ${again.how}` });
            continue;
          }
          out.push({ role: p.role, outcome: 'unresolved', how: `still not observed to end after termination through its own handle (${again.how})` });
        } catch (e) {
          out.push({ role: p.role, outcome: 'unresolved', how: `termination failed: ${e instanceof Error ? e.message : String(e)}` });
        }
        continue;
      }
      out.push({ role: p.role, outcome: 'unresolved', how: s.state === 'alive' ? `still running and this run holds no handle to end it (${s.how})` : s.how });
    }
    return { processes: out, unresolved: out.filter((x) => x.outcome === 'unresolved') };
  }
}

function unresolvable(role: string, how: string): TrackedProcess {
  return { role, waitEnded: async () => ({ state: 'unknown', how }), terminate: null };
}

const timer = (ms: number): Promise<'timeout'> => new Promise((r) => setTimeout(() => r('timeout'), ms).unref());

/** A process this run spawned and holds the ChildProcess handle of. */
export function childProcessTracked(role: string, child: Pick<ChildProcess, 'kill'>, exited: Promise<unknown>, ended: () => boolean): TrackedProcess {
  return {
    role,
    waitEnded: async (ms) => {
      if (ended()) return { state: 'ended', how: 'exit observed' };
      const r = await Promise.race([exited.then(() => 'exited' as const), timer(ms)]);
      return r === 'exited' ? { state: 'ended', how: 'exit observed' } : { state: 'alive', how: `no exit observed within ${ms} ms` };
    },
    terminate: async () => {
      child.kill();
    },
  };
}

/** A helper session this run spawned (direct runs and the in-process writer routine). */
export function helperSessionTracked(role: string, s: Pick<HelperSession, 'spawnedPid' | 'waitExit' | 'terminate'>): TrackedProcess {
  return {
    role,
    waitEnded: async (ms) => {
      if (s.spawnedPid === null) return { state: 'ended', how: 'never started' };
      const w = await s.waitExit(ms);
      return w.kind === 'exited' ? { state: 'ended', how: `exit observed (code ${w.code})` } : { state: 'alive', how: `no exit observed within ${ms} ms` };
    },
    terminate: () => s.terminate(),
  };
}

/**
 * A process this run did not start itself and holds no handle to (a helper
 * started by a test-owned child, named by the child's fixture journal):
 * queried only, never terminated. Polls until the bound.
 */
export function oracleTracked(role: string, pid: number, creationTime: string, oracle: ProcessOracle, pollMs = 250): TrackedProcess {
  return {
    role,
    waitEnded: async (ms) => {
      const until = Date.now() + ms;
      for (;;) {
        let a;
        try {
          a = await oracle.query(pid);
        } catch (e) {
          return { state: 'unknown', how: `process query failed (${e instanceof Error ? e.message : String(e)})` };
        }
        if (a.kind === 'no-process') return { state: 'ended', how: 'the process query reports no process with this ID' };
        if (a.kind === 'error') return { state: 'unknown', how: `process query error (${a.code})` };
        if (!/^[1-9][0-9]{0,19}$/.test(a.creationTime)) return { state: 'unknown', how: 'process query answer malformed' };
        if (a.creationTime !== creationTime) return { state: 'ended', how: 'the ID now belongs to a process with another creation time' };
        if (Date.now() >= until) return { state: 'alive', how: `the same process (creation time) is still running after ${ms} ms` };
        await new Promise((r) => setTimeout(r, pollMs).unref());
      }
    },
    terminate: null,
  };
}

// ---------------------------------------------------------------- the current case's ledger

let current = new ProcessLedger();

/** The runner installs a fresh ledger for every case before its body runs. */
export function setProcessLedger(l: ProcessLedger): void {
  current = l;
}

export function currentLedger(): ProcessLedger {
  return current;
}

/** Wraps a launcher so every session it spawns is registered with the current case's ledger at its start. */
export function trackedLauncher(l: HelperLauncher, role: string): HelperLauncher {
  return {
    spawn: async () => {
      const s = await l.spawn();
      current.track(helperSessionTracked(role, s));
      return s;
    },
  };
}

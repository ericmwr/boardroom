/**
 * The body of the crash child (Assignment 010D): a second process that runs
 * one attempt through the production code and stops at a named point, where the
 * suite ends it. The point is reached by the code itself and announced on
 * stdout; nothing depends on a delay.
 *
 *   before-dispatch   the attempt folder is made and journaled, nothing started
 *   during-execution  launcher, provider and a second process are running
 *   during-removal    the first object of the folder has been removed
 *
 * Every object it makes is reported in one line right after its creation, so
 * the suite can account for it whatever happens next (A-025-02).
 */
import fs from 'node:fs';
import type { BoundaryPorts, Ledger } from '../../native-s3/support/boundary.ts';
import { restoreFixtureBase } from '../../native-s3/support/boundary.ts';
import { AttemptBase } from './base.ts';
import { Bench, type CrashRequest } from './bench.ts';
import type { Platform } from './platform.ts';

/** The child ends by itself if nobody ends it. */
const LIFETIME_MS = 170_000;

const line = (o: object): void => void fs.writeSync(1, `${JSON.stringify(o)}\n`);
export function refuse(why: string): never {
  line({ refused: why });
  process.exit(9);
}

/** Holds the whole process, timers included, until it is ended. */
function hold(): never {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LIFETIME_MS);
  process.exit(8);
}

export async function crashChild(req: CrashRequest, ports: BoundaryPorts, platform: Platform): Promise<void> {
  const ledger: Ledger = {
    append: (e) => {
      if (e.event === 'object-registered' && e.provenance === 'created') line({ evidence: { rel: e.rel, kind: e.kind, identity: e.identity } });
    },
  };
  const silent = restoreFixtureBase(req.base, ports);
  if (!silent.ok) refuse(`fixture base check failed: ${silent.reason}`);
  const b = new Bench({ base: new AttemptBase(silent.base, ledger), platform, runDir: req.runDir, token: req.token, journal: req.journal });
  const s = await b.folders.startup();
  if (s.blocker !== null) refuse(`start-up pass: ${s.blocker}`);
  const id = (): string => b.registry.attempts().at(-1)!.attemptId;
  const stopHere = (extra: object = {}): never => {
    line({ id: id(), at: req.mode, ...extra });
    return hold();
  };
  const common = { evidence: req.evidence };
  if (req.mode === 'before-dispatch') await b.run({ ...common, scenario: 'quiet', prepared: () => stopHere() });
  if (req.mode === 'during-removal') {
    let calls = 0;
    b.intercept = () => (++calls === 2 ? stopHere() : false);
    await b.run({ ...common, scenario: 'files' });
  }
  if (req.mode === 'during-execution') {
    await b.run({
      ...common,
      scenario: 'wait-child',
      whenReady: () => {
        const a = b.registry.getAttempt(id())!;
        // On Windows the recorded root is the launcher; the provider is named by its containment entry.
        stopHere({ launcherPid: a.root?.pid, providerPid: a.containment?.providerPid });
      },
    });
  }
  refuse('the attempt ended before its point was reached');
}

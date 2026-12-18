/**
 * T32 (Assignment 002.2): claim-time ownership restriction.
 *
 * Invariant: a matching process identity captured from a PID-file claim,
 * without independently established ownership, does not by itself authorize
 * forceful termination. Such a process is observed until its bounded lifetime
 * ends; it is never killed by the cleanup.
 *
 * "No independent evidence" is produced honestly: the watcher is anchored on a
 * PID number that is not an ancestor of the fake, so the parent chain cannot
 * be established and the grade is 'claim-time'. Only fake-provider processes
 * started by this file are used.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { PidClaimWatcher, safeCleanup } from '../../src/m0/owned-processes.ts';
import { ALL_CHECKS, runChecks, type CheckDef, type DiagContext } from '../../tools/diagnostics/checks.ts';
import { DiagSession } from '../../tools/diagnostics/session.ts';
import { FAKE_PROVIDER, IS_WINDOWS, sleep, tempDir } from './helpers.ts';

/** Not an ancestor of any process started here, so no parent chain can be established. */
const NON_ANCESTOR_ANCHOR = 0x7ffffff0;

const started: { child: ChildProcess; pidFile: string }[] = [];

function startTree(lifetimeMs: number): string {
  const pidFile = path.join(tempDir('t32'), 'pids.txt');
  const child = spawn(process.execPath, [FAKE_PROVIDER, 'spawn-grandchild', '--pid-file', pidFile, '--lifetime', String(lifetimeMs)], {
    stdio: 'ignore',
    windowsHide: true,
    detached: !IS_WINDOWS,
    shell: false,
  });
  started.push({ child, pidFile });
  return pidFile;
}

/** End-of-file cleanup with independently established ownership (this process is the tree's ancestor). */
async function cleanupAll(): Promise<void> {
  for (const s of started.splice(0)) {
    const w = new PidClaimWatcher({ file: s.pidFile });
    await w.poll();
    const r = await safeCleanup(w.owned(), w.unverified(), { maxObserveMs: 15_000 });
    assert.equal(r.resolved, true, 'test cleanup confirmed');
  }
}

function recordingKill(): { calls: number[]; kill: (pid: number) => void } {
  const calls: number[] = [];
  return { calls, kill: (pid) => void calls.push(pid) };
}

test('T32 claim-time ownership restriction', async (t) => {
  try {
    await t.test('claim-time identity alone never authorizes forceful termination; natural termination is recognized', async () => {
      const lifetime = 3_000;
      const file = startTree(lifetime);
      const w = new PidClaimWatcher({ file, anchorPid: NON_ANCESTOR_ANCHOR, lifetimeMs: lifetime });
      await w.waitFor(3);
      assert.deepEqual(w.owned().map((o) => o.ownership), ['claim-time', 'claim-time', 'claim-time'], 'identity captured, ownership not established');
      const rec = recordingKill();
      const t0 = Date.now();
      const r = await safeCleanup(w.owned(), w.unverified(), { deps: { kill: rec.kill } });
      t.diagnostic(`observedMs=${r.observedMs} natural=${r.naturalGone.length} forced=${r.forcedGone.length}`);
      assert.deepEqual(rec.calls, [], 'no kill was sent');
      assert.deepEqual(r.attempted, []);
      assert.deepEqual(r.forcedGone, []);
      assert.equal(r.ownershipUncertain.length, 3, 'ownership uncertainty recorded');
      assert.equal(r.naturalGone.length, 3, 'all three exited on their own (bounded lifetime, including the leaf)');
      assert.ok(r.observedMs > 0 && Date.now() - t0 < lifetime + 10_000, 'bounded observation');
      assert.equal(r.resolved, true, 'natural termination, verified, resolves the cleanup');
    });

    await t.test('independently established ownership (parent chain) remains eligible for safe forced cleanup', async () => {
      const file = startTree(60_000);
      const w = new PidClaimWatcher({ file });
      await w.waitFor(3);
      assert.deepEqual(w.owned().map((o) => o.ownership), ['parent-chain', 'parent-chain', 'parent-chain']);
      const r = await safeCleanup(w.owned(), w.unverified());
      assert.equal(r.attempted.length, 3);
      assert.equal(r.forcedGone.length, 3, 'forced cleanup confirmed');
      assert.deepEqual(r.naturalGone, []);
      assert.deepEqual(r.ownershipUncertain, []);
      assert.equal(r.observedMs, 0, 'no observation wait was needed');
      assert.equal(r.resolved, true);
    });

    await t.test('a claim-time process that outlives the observation deadline is unresolved and blocks further execution', async () => {
      const file = startTree(60_000);
      const leaves = check('LEAVES-CLAIM-TIME', true, async (ctx) => {
        const w = ctx.session.trackWatcher(new PidClaimWatcher({ file, anchorPid: NON_ANCESTOR_ANCHOR, lifetimeMs: 60_000 }));
        await w.waitFor(3);
        return { status: 'FAIL', reason: 'simulated containment failure', action: null, evidence: {} };
      });
      const later = check('LATER-LAUNCH', true, async () => ({ status: 'PASS', reason: 'ran', action: null, evidence: {} }));
      const session = new DiagSession({ cleanupDeps: { kill: () => assert.fail('a claim-time process must never be killed') }, cleanupTiming: { maxObserveMs: 500 } });
      const results = await runChecks(ctx(session), undefined, [leaves, later]);
      const ev = results[0]!.evidence.sessionCleanup as Record<string, unknown>;
      assert.equal(results[0]!.status, 'FAIL', 'the containment failure is preserved');
      assert.deepEqual(ev.cleanupAttempted, []);
      assert.equal((ev.ownershipUncertain as number[]).length, 3);
      assert.equal((ev.cleanupRefused as { reason: string }[]).length, 3);
      assert.match((ev.cleanupRefused as { reason: string }[])[0]!.reason, /ownership not independently established/);
      assert.equal(ev.sessionBlocked, true);
      assert.equal(results[1]!.status, 'UNKNOWN');
      assert.equal(results[1]!.evidence.skipped, true, 'further execution-dependent checks are blocked');
    });

    await t.test('the real breakaway diagnostic keeps FAIL and distinguishes natural from forced cleanup', async () => {
      const def = ALL_CHECKS.find((c) => c.id === 'SIM-BREAKAWAY-UNOBSERVED')!;
      const session = new DiagSession();
      const [r] = await runChecks(ctx(session), undefined, [def]);
      const ev = r!.evidence.sessionCleanup as Record<string, unknown>;
      t.diagnostic(`status=${r!.status} survivors=${String(r!.evidence.independentSurvivorCount)} forced=${JSON.stringify(ev.cleanupForcedGone)} natural=${JSON.stringify(ev.cleanupNaturalGone)} uncertain=${JSON.stringify(ev.ownershipUncertain)} observedMs=${String(ev.naturalObservationMs)}`);
      if (Number(r!.evidence.independentSurvivorCount) > 0) assert.equal(r!.status, 'FAIL', 'a surviving escaped process is FAIL whatever the cleanup did');
      const forced = ev.cleanupForcedGone as number[];
      for (const pid of ev.ownershipUncertain as number[]) assert.ok(!forced.includes(pid), 'an ownership-uncertain process is never in the forced list');
      for (const pid of ev.ownershipUncertain as number[]) assert.ok(!(ev.cleanupAttempted as number[]).includes(pid));
      assert.equal(ev.sessionBlocked, false, 'every process confirmed gone (forced or natural) within the bound');
    });

    await t.test('every fake process has a bounded lifetime, including scenarios with no idle loop', async () => {
      // 'slow' would only reply after 60 s; the hard lifetime cap ends it first.
      const c = spawn(process.execPath, [FAKE_PROVIDER, 'slow', '--lifetime', '1500'], { stdio: 'ignore', windowsHide: true, shell: false });
      const t0 = Date.now();
      const code = await new Promise<number | null>((r) => c.once('exit', (x) => r(x)));
      assert.equal(code, 0);
      assert.ok(Date.now() - t0 < 10_000, 'exited on its own within the bound');
      await sleep(0);
    });
  } finally {
    await cleanupAll();
  }
});

function ctx(session: DiagSession): DiagContext {
  return { platform: process.platform, tmpRoot: tempDir('t32-diag'), session };
}

function check(id: string, launches: boolean, run: CheckDef['run']): CheckDef {
  return { id, category: 'simulation', title: id, testRefs: ['T32'], launches, run };
}

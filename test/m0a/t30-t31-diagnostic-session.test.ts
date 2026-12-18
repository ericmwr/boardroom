/**
 * T30 and T31 (Assignment 002.1, finding F-005): diagnostic-session execution
 * safety and cleanup-failure reporting. Uses small purpose-built checks run
 * through the real runChecks() loop; only fake-provider processes are started,
 * and every one is cleaned up by captured identity at the end.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { PidClaimWatcher, safeCleanup } from '../../src/m0/owned-processes.ts';
import { runChecks, type CheckDef, type DiagContext } from '../../tools/diagnostics/checks.ts';
import { renderMarkdown, summarize, type DiagnosticReport } from '../../tools/diagnostics/report.ts';
import { DiagSession } from '../../tools/diagnostics/session.ts';
import { FAKE_PROVIDER, IS_WINDOWS, tempDir } from './helpers.ts';

const started: { child: ChildProcess; pidFile: string }[] = [];

/** Starts a fake process tree (root, child, leaf) that writes its PIDs; the test keeps the root handle. */
function startFakeTree(): string {
  const pidFile = path.join(tempDir('t30'), 'pids.txt');
  const child = spawn(process.execPath, [FAKE_PROVIDER, 'spawn-grandchild', '--pid-file', pidFile], { stdio: 'ignore', windowsHide: true, detached: !IS_WINDOWS, shell: false });
  started.push({ child, pidFile });
  return pidFile;
}

/** Final identity-checked cleanup of everything this file started. */
async function cleanupAll(): Promise<void> {
  for (const s of started.splice(0)) {
    const w = new PidClaimWatcher({ file: s.pidFile });
    await w.poll();
    const r = await safeCleanup(w.owned(), w.unverified());
    assert.equal(r.resolved, true, 'test cleanup confirmed by identity');
    if (s.child.exitCode === null && s.child.signalCode === null) s.child.kill('SIGKILL');
  }
}

function ctxWith(session: DiagSession): DiagContext {
  return { platform: process.platform, tmpRoot: tempDir('t30-diag'), session };
}

let calls: string[] = [];
function check(id: string, launches: boolean, run: CheckDef['run']): CheckDef {
  return {
    id,
    category: 'simulation',
    title: id,
    testRefs: ['T30'],
    launches,
    run: async (ctx) => {
      calls.push(id);
      return run(ctx);
    },
  };
}

/** A launching check that leaves a fake process tree running and reports the given status. */
const leaveProcesses = (status: 'PASS' | 'FAIL') =>
  check(`LEAVES-${status}`, true, async (ctx) => {
    const w = ctx.session.trackWatcher(new PidClaimWatcher({ file: startFakeTree() }));
    await w.waitFor(3);
    return { status, reason: 'test check', action: null, evidence: {} };
  });
const laterLaunch = check('LATER-LAUNCH', true, async () => ({ status: 'PASS', reason: 'ran', action: null, evidence: {} }));
const readOnly = check('READ-ONLY', false, async () => ({ status: 'PASS', reason: 'ran', action: null, evidence: {} }));

test('T30 unresolved execution across diagnostic scenarios', async (t) => {
  try {
    await t.test('processes that cannot be cleaned up block later process-starting checks; read-only checks still run', async () => {
      calls = [];
      const session = new DiagSession({ cleanupDeps: { kill: () => undefined } }); // simulates processes that ignore termination
      const results = await runChecks(ctxWith(session), undefined, [leaveProcesses('PASS'), laterLaunch, readOnly]);
      assert.deepEqual(calls, ['LEAVES-PASS', 'READ-ONLY'], 'the later launching check never ran');
      const later = results.find((r) => r.id === 'LATER-LAUNCH')!;
      assert.equal(later.status, 'UNKNOWN');
      assert.equal(later.evidence.skipped, true);
      assert.equal(later.evidence.blockedBy, 'LEAVES-PASS');
      assert.match(later.reason, /^Skipped:/);
      assert.equal(results.find((r) => r.id === 'READ-ONLY')!.status, 'PASS');
      assert.deepEqual(session.skipped(), ['LATER-LAUNCH']);
      assert.equal(session.blocks()[0]!.pids.length, 3);
    });

    await t.test('a check that throws leaves process state unknown and blocks later process-starting checks', async () => {
      calls = [];
      const session = new DiagSession();
      const thrower = check('THROWS', true, async () => {
        throw new Error('simulated failure');
      });
      const results = await runChecks(ctxWith(session), undefined, [thrower, laterLaunch]);
      assert.equal(results[0]!.status, 'FAIL');
      assert.equal(results[1]!.status, 'UNKNOWN');
      assert.deepEqual(calls, ['THROWS']);
      assert.match(session.blocks()[0]!.reason, /unknown/);
    });

    await t.test('harness unresolved work blocks unless each PID is independently confirmed gone by identity', async () => {
      calls = [];
      const session = new DiagSession();
      const unconfirmed = check('HARNESS-UNRESOLVED', true, async (ctx) => {
        const reg = ctx.session.trackRegistry(new AttemptRegistry());
        reg.createRun('r', 6);
        const a = reg.reserve('r', 't');
        if (!a.ok) throw new Error('reserve');
        reg.markUnresolved(a.attemptId, [], 'launch-unaccounted');
        return { status: 'PASS', reason: 'x', action: null, evidence: {} };
      });
      const results = await runChecks(ctxWith(session), undefined, [unconfirmed, laterLaunch]);
      assert.equal(results[1]!.status, 'UNKNOWN', 'launch-unaccounted can never be confirmed independently');
      assert.match(session.blocks()[0]!.reason, /could not be independently confirmed/);

      calls = [];
      const session2 = new DiagSession();
      const confirmed = check('HARNESS-UNRESOLVED-CONFIRMED', true, async (ctx) => {
        const w = ctx.session.trackWatcher(new PidClaimWatcher({ file: startFakeTree() }));
        await w.waitFor(3);
        const reg = ctx.session.trackRegistry(new AttemptRegistry());
        reg.createRun('r', 6);
        const a = reg.reserve('r', 't');
        if (!a.ok) throw new Error('reserve');
        reg.markUnresolved(a.attemptId, w.owned().map((o) => o.pid), 'survivors');
        return { status: 'FAIL', reason: 'containment failed', action: null, evidence: {} };
      });
      const r2 = await runChecks(ctxWith(session2), undefined, [confirmed, laterLaunch]);
      const ev = r2[0]!.evidence.sessionCleanup as Record<string, unknown>;
      assert.equal(ev.harnessUnresolvedConfirmedGone, true);
      assert.equal(r2[0]!.status, 'FAIL', 'secondary cleanup never turns a failed result into PASS');
      assert.equal(r2[1]!.status, 'PASS', 'later checks run once everything is confirmed gone');
      assert.deepEqual(calls, ['HARNESS-UNRESOLVED-CONFIRMED', 'LATER-LAUNCH']);
    });
  } finally {
    await cleanupAll();
  }
});

test('T31 diagnostic cleanup failure reporting', async (t) => {
  try {
    await t.test('a failed cleanup is reported as attempted but not confirmed, and the check status is unchanged', async () => {
      calls = [];
      const session = new DiagSession({ cleanupDeps: { kill: () => undefined } });
      const [r] = await runChecks(ctxWith(session), undefined, [leaveProcesses('FAIL')]);
      const ev = r!.evidence.sessionCleanup as Record<string, unknown>;
      assert.equal(r!.status, 'FAIL');
      assert.equal((ev.cleanupAttempted as number[]).length, 3, 'kills were attempted');
      assert.equal((ev.cleanupStillAlive as number[]).length, 3, 'and are reported as not confirmed');
      assert.deepEqual(ev.cleanupConfirmedGone, []);
      assert.equal(ev.sessionBlocked, true);
      assert.match(String(ev.sessionBlockReason), /still running/);
    });

    await t.test('successful cleanup is reported as confirmed gone, and a FAIL stays FAIL', async () => {
      const session = new DiagSession();
      const [r] = await runChecks(ctxWith(session), undefined, [leaveProcesses('FAIL')]);
      const ev = r!.evidence.sessionCleanup as Record<string, unknown>;
      assert.equal(r!.status, 'FAIL', 'secondary cleanup never turns a FAIL into PASS');
      // 002.3: verified outcomes, not operation counts. On Windows, ending the
      // root also ends its non-detached children (Node.js kill-on-close job), so
      // fewer kills may be needed; on POSIX each process needs its own kill.
      const attempted = ev.cleanupAttempted as number[];
      const cascade = ev.cleanupCascadeGone as number[];
      assert.equal(ev.identityParentChain, 3, 'all three processes have independently established ownership');
      assert.equal((ev.cleanupConfirmedGone as number[]).length, 3, 'every claimed process is confirmed gone');
      assert.ok(attempted.length >= 1, 'at least one forced termination was needed');
      const confirmed = [...(ev.cleanupConfirmedGone as number[])].sort();
      assert.ok(attempted.every((pid) => confirmed.includes(pid)), 'only the claimed (owned) processes were signalled, and each is confirmed gone');
      assert.deepEqual([...attempted, ...cascade].sort(), confirmed, 'each process is accounted for: forced, or ended with its terminated ancestor');
      assert.deepEqual(ev.cleanupNaturalGone, [], 'nothing is misreported as a natural exit');
      assert.deepEqual(ev.cleanupStillAlive, []);
      assert.deepEqual(ev.cleanupRefused, []);
      if (!IS_WINDOWS) assert.equal(attempted.length, 3, 'POSIX: the detached root\'s children are not ended with it');
      assert.equal(ev.sessionBlocked, false);
    });

    await t.test('unverifiable identities are refused (never signalled) and reported explicitly', async () => {
      // Short observation bound: these fakes have the default 120 s lifetime and are cleaned up at the end of the file.
      const session = new DiagSession({ cleanupTiming: { maxObserveMs: 300 } });
      const blind = check('BLIND', true, async (ctx) => {
        // Process list unreadable when the claims are first seen: identities cannot be captured.
        const w = ctx.session.trackWatcher(new PidClaimWatcher({ file: startFakeTree(), inspect: { snapshot: async () => null } }));
        await w.waitFor(3);
        return { status: 'PASS', reason: 'x', action: null, evidence: {} };
      });
      const [r] = await runChecks(ctxWith(session), undefined, [blind]);
      const ev = r!.evidence.sessionCleanup as Record<string, unknown>;
      assert.deepEqual(ev.cleanupAttempted, [], 'nothing signalled on a PID alone');
      assert.equal((ev.cleanupRefused as unknown[]).length, 3);
      assert.equal(ev.identityUnverified, 3);
      assert.equal(ev.sessionBlocked, true);
      assert.match(String(ev.sessionBlockReason), /not signalled/);

      const report = {
        schemaVersion: 2, tool: 't', toolVersion: '0', assignment: '002.1', milestone: 'M0A', startedAt: 'a', endedAt: 'b',
        environment: { platform: 'p', arch: 'a', release: 'r', node: 'n' }, notice: [], summary: summarize([r!]),
        executionSafety: { unresolvedProcesses: true, sessionBlocks: session.blocks(), skippedChecks: session.skipped() },
        checks: [r!], selfCheck: { status: 'PASS', findings: [] },
      } as DiagnosticReport;
      const md = renderMarkdown(report);
      assert.match(md, /## Execution safety/);
      assert.match(md, /BLIND: .*not signalled/);
      assert.match(md, /Unresolved fake processes \| YES/);
    });
  } finally {
    await cleanupAll();
  }
});

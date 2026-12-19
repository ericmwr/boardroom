/**
 * T25 and T26 (Assignment 002.1, findings F-001 and F-002).
 *
 * Only fake-provider processes started by this file are ever signalled. PID
 * reuse and unavailable identity are simulated with controlled identities
 * (a deliberately wrong start token) or injected process-list results; no
 * unrelated real process is targeted.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkSurvivors, PidClaimWatcher, safeCleanup, type OwnedProcess } from '../../src/m0/owned-processes.ts';
import { getIdentity, probeStates, terminateTree, type ProcessSnapshot, type TerminateDeps } from '../../src/m0/process-tree.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import { FAKE_PROVIDER, IS_WINDOWS, REPO_ROOT, fakeSpec, harness, newRunId, sleep, tempDir } from './helpers.ts';

/** A fake provider started directly by the test, which holds its handle. */
function startFake(): ChildProcess {
  return spawn(process.execPath, [FAKE_PROVIDER, 'slow'], { stdio: 'ignore', windowsHide: true, detached: !IS_WINDOWS, shell: false });
}

async function stopFake(c: ChildProcess): Promise<void> {
  if (c.exitCode !== null || c.signalCode !== null) return;
  const exited = new Promise((r) => c.once('exit', r));
  c.kill('SIGKILL'); // by handle: cannot hit another process
  await exited;
}

async function identityOf(c: ChildProcess): Promise<{ pid: number; startToken: string }> {
  for (let i = 0; i < 40; i++) {
    const id = await getIdentity(c.pid!);
    if (id !== null && id.startToken !== null) return { pid: id.pid, startToken: id.startToken };
    await sleep(25);
  }
  throw new Error('identity of the test fake was not readable');
}

/**
 * An owned-process record. 'parent-chain' is accurate for startFake(): the test
 * process is the fake's parent. 'claim-time' is used where ownership must not
 * matter (no signal is expected either way).
 */
function owned(pid: number, startToken: string, ownership: OwnedProcess['ownership'] = 'parent-chain'): OwnedProcess {
  const now = new Date().toISOString();
  return { role: 'root', pid, startToken, ownership, capturedAt: now, expectedExitBy: now };
}

/** A recording kill that never signals anything. */
function recordingKill(): { calls: number[]; kill: (pid: number) => void } {
  const calls: number[] = [];
  return { calls, kill: (pid) => void calls.push(pid) };
}

test('T25 PID reuse during diagnostic cleanup', async (t) => {
  await t.test('cleanup refuses to signal a PID whose start token no longer matches, and the process holding it is untouched', async () => {
    const other = startFake(); // stands in for "an unrelated process that now holds the PID"
    try {
      const real = await identityOf(other);
      const rec = recordingKill();
      // The recorded identity belongs to an earlier process that used the same PID.
      const report = await safeCleanup([owned(real.pid, 'SIMULATED-EARLIER-START-TOKEN')], [], { deps: { kill: rec.kill } });
      assert.deepEqual(rec.calls, [], 'no kill was sent for a reused PID');
      assert.deepEqual(report.attempted, []);
      assert.deepEqual(report.confirmedGone, [real.pid], 'the original process is confirmed gone (its PID is held by another process)');
      assert.equal(report.resolved, true);
      // And with the real kill: still nothing signalled.
      const report2 = await safeCleanup([owned(real.pid, 'SIMULATED-EARLIER-START-TOKEN')]);
      assert.deepEqual(report2.attempted, []);
      const s = await checkSurvivors([owned(real.pid, real.startToken)]);
      assert.deepEqual(s.alive, [real.pid], 'the process now holding the PID is still running');
    } finally {
      await stopFake(other);
    }
  });

  await t.test('reuse between the liveness check and the signal is caught by the re-check at signal time', async () => {
    const c = startFake();
    try {
      const real = await identityOf(c);
      let calls = 0;
      // First look: the original process. Second look (immediately before the signal): a different process.
      const snapshot = async (): Promise<ProcessSnapshot> => {
        calls++;
        const token = calls === 1 ? real.startToken : 'SIMULATED-NEW-PROCESS-TOKEN';
        return { method: 'linux-proc', takenAt: new Date().toISOString(), entries: new Map([[real.pid, { pid: real.pid, ppid: 1, pgid: null, startToken: token, zombie: false }]]) };
      };
      const rec = recordingKill();
      const report = await safeCleanup([owned(real.pid, real.startToken)], [], { deps: { kill: rec.kill, snapshot }, settleMs: 0 });
      assert.deepEqual(rec.calls, [], 'no kill after the identity changed');
      assert.deepEqual(report.attempted, []);
    } finally {
      await stopFake(c);
    }
  });

  await t.test('a confirmed identity is cleaned up and confirmed gone (attempted and confirmed are reported separately)', async () => {
    const c = startFake();
    const real = await identityOf(c);
    const exited = new Promise((r) => c.once('exit', r));
    const report = await safeCleanup([owned(real.pid, real.startToken)]);
    await exited;
    assert.deepEqual(report.attempted, [real.pid]);
    assert.deepEqual(report.confirmedGone, [real.pid]);
    assert.deepEqual(report.stillAlive, []);
    assert.equal(report.resolved, true);
  });

  await t.test('a claim whose identity was never captured is never signalled and leaves cleanup unresolved', async () => {
    const c = startFake();
    try {
      const rec = recordingKill();
      const report = await safeCleanup([], [{ role: 'root', pid: c.pid!, reason: 'identity-unreadable', expectedExitBy: new Date().toISOString() }], { deps: { kill: rec.kill }, observeGraceMs: 0 });
      assert.deepEqual(rec.calls, []);
      assert.equal(report.resolved, false);
      assert.equal(report.refused.length, 1);
      assert.match(report.refused[0]!.reason, /not proof of ownership/);
    } finally {
      await stopFake(c);
    }
  });

  await t.test('PID-file claims are captured with identity and graded by ownership evidence', async () => {
    const runId = newRunId('t25');
    const ctx = harness({ runIds: [runId] });
    const pidFile = path.join(tempDir('t25'), 'pids.txt');
    const ac = new AbortController();
    const p = runAttempt(fakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile], runId, signal: ac.signal, deadlineMs: 60_000 }), ctx);
    const w = new PidClaimWatcher({ file: pidFile });
    try {
      await w.waitFor(3);
      assert.equal(w.owned().length, 3);
      for (const o of w.owned()) {
        assert.equal(o.ownership, 'parent-chain', `${o.role} descends from this test process`);
        assert.ok(o.startToken.length > 0);
      }
    } finally {
      ac.abort();
      await p;
      const c = await safeCleanup(w.owned(), w.unverified());
      assert.equal(c.resolved, true);
    }
  });

  await t.test('diagnostic and test cleanup code no longer builds null-token identities or kills by PID alone', () => {
    for (const rel of ['tools/diagnostics/checks.ts', 'tools/diagnostics/containment-checks.ts', 'tools/diagnostics/session.ts', 'test/m0a/helpers.ts']) {
      const src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      assert.doesNotMatch(src, /startToken:\s*null/, `${rel}: no identity without a start token`);
      assert.doesNotMatch(src, /process\.kill\(/, `${rel}: no direct PID kill`);
    }
  });
});

test('T26 unavailable or ambiguous process identity', async (t) => {
  await t.test('probeStates distinguishes confirmed, gone, reused, unverified and failed inspection', async () => {
    const c = startFake();
    const gone = startFake();
    try {
      const real = await identityOf(c);
      const goneId = await identityOf(gone);
      await stopFake(gone);
      const states = await probeStates([
        { pid: real.pid, startToken: real.startToken },
        { pid: goneId.pid, startToken: goneId.startToken },
      ]);
      assert.equal(states.get(real.pid), 'alive', 'confirmed original');
      assert.equal(states.get(goneId.pid), 'dead', 'confirmed terminated');
      assert.equal((await probeStates([{ pid: real.pid, startToken: 'OTHER' }])).get(real.pid), 'reused', 'reused PID');
      assert.equal((await probeStates([{ pid: real.pid, startToken: null }])).get(real.pid), 'unverified', 'unknown identity is not "alive"');
      const failing = { snapshot: async () => null };
      assert.equal((await probeStates([{ pid: real.pid, startToken: real.startToken }], process.platform, failing)).get(real.pid), 'inspection-failed', 'failed inspection is not "alive"');
      assert.equal((await probeStates([{ pid: goneId.pid, startToken: null }], process.platform, failing)).get(goneId.pid), 'dead', 'no process at the PID is still confirmed gone');
    } finally {
      await stopFake(c);
    }
  });

  const spyDeps = (signalled: number[], extra: TerminateDeps = {}): TerminateDeps => ({
    ...extra,
    sendSignal: (pid) => void signalled.push(pid),
    runTaskkill: async (args) => {
      signalled.push(Number(args[1]));
      return 0;
    },
  });

  await t.test('terminateTree sends nothing for a root with no start token and no owned handle; reports it as uncertain', async () => {
    const c = startFake();
    try {
      await identityOf(c);
      const signalled: number[] = [];
      const ev = await terminateTree({ root: { pid: c.pid!, startToken: null }, posixGroup: !IS_WINDOWS, graceMs: 50, verifyTimeoutMs: 300, deps: spyDeps(signalled) });
      assert.deepEqual(signalled, [], 'neither the PID nor its process group was signalled');
      assert.equal(ev.status, 'unknown');
      assert.deepEqual(ev.uncertain, [c.pid]);
      assert.equal(ev.rootAuthority, 'none');
      assert.deepEqual((await checkSurvivors([owned(c.pid!, (await identityOf(c)).startToken)])).alive, [c.pid], 'the process was not touched');
    } finally {
      await stopFake(c);
    }
  });

  await t.test('terminateTree sends nothing when the process list cannot be read, even with a correct start token', async () => {
    const c = startFake();
    try {
      const real = await identityOf(c);
      const signalled: number[] = [];
      const ev = await terminateTree({ root: real, posixGroup: !IS_WINDOWS, graceMs: 50, verifyTimeoutMs: 300, deps: spyDeps(signalled, { snapshot: async () => null }) });
      assert.deepEqual(signalled, []);
      assert.equal(ev.status, 'unknown');
      assert.equal(ev.targets[0]!.finalState, 'inspection-failed');
    } finally {
      await stopFake(c);
    }
  });

  await t.test('an owned, unreaped child handle is trustworthy ownership evidence even without a start token', async () => {
    const c = startFake();
    await identityOf(c);
    const handleLive = (): boolean => c.exitCode === null && c.signalCode === null;
    // Listen before terminating so the exit notification cannot be missed.
    const exitSeen = new Promise<'exit'>((r) => c.once('exit', () => r('exit')));
    const ev = await terminateTree({ root: { pid: c.pid!, startToken: null }, posixGroup: !IS_WINDOWS, rootHandleLive: handleLive, graceMs: 200, verifyTimeoutMs: 5_000 });
    assert.equal(ev.rootAuthority, 'owned-handle');
    assert.equal(ev.status, 'contained');
    // "contained" rests on operating-system evidence (no live process holds the PID), not on the handle flag.
    assert.equal(ev.targets.find((x) => x.role === 'root')!.finalState, 'dead');
    // 002.3: on Windows, Node.js learns about the exit through an asynchronous
    // wait callback, so the handle can still read "live" for a moment after the
    // OS has confirmed the exit. Wait for the exit event itself (bounded, no
    // fixed sleep), then require the handle to agree.
    let bound: NodeJS.Timeout | undefined;
    const outcome = handleLive()
      ? await Promise.race([exitSeen, new Promise<'timeout'>((r) => (bound = setTimeout(() => r('timeout'), 5_000)))])
      : 'exit';
    clearTimeout(bound);
    assert.equal(outcome, 'exit', 'the exit event for the owned handle arrives within 5 s of confirmed termination');
    assert.equal(handleLive(), false);
  });

  await t.test('runAttempt: an unreadable process list never yields "contained" for an unverifiable target, and blocks further launches', async () => {
    const runId = newRunId('t26');
    // Every process-list read inside termination fails; Stop can still use the owned root handle.
    const ctx = harness({ runIds: [runId], terminateDeps: { snapshot: async () => null }, verifyTimeoutMs: 1_000 });
    const ac = new AbortController();
    const pidFile = path.join(tempDir('t26'), 'pids.txt');
    const p = runAttempt(fakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile], runId, signal: ac.signal, deadlineMs: 60_000 }), ctx);
    const w = new PidClaimWatcher({ file: pidFile });
    await w.waitFor(3);
    await sleep(IS_WINDOWS ? 2_500 : 300); // let the tracker observe the descendants
    ac.abort();
    const r = await p;
    try {
      const ev = r.diagnostics.termination!;
      t.diagnostic(`status=${ev.status} rootAuthority=${ev.rootAuthority} uncertain=${ev.uncertain.length} actions=${ev.actions.join(' | ')}`);
      assert.equal(ev.rootAuthority, 'owned-handle');
      // Whatever the outcome, a target is "contained" only when confirmed gone.
      for (const x of ev.targets) if (ev.status === 'contained') assert.ok(x.finalState === 'dead' || x.finalState === 'reused');
      if (ev.status !== 'contained') {
        assert.notEqual(r.treeTerminated, true);
        assert.equal(ctx.registry.hasUnresolvedWork(), true);
        const blocked = await runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'next', stdinText: 'x' }), ctx);
        assert.equal(blocked.outcome, 'blocked_unresolved_work');
      }
    } finally {
      const c = await safeCleanup(w.owned(), w.unverified());
      assert.equal(c.resolved, true, 'test cleanup confirmed by identity');
    }
  });
});

import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { descendantsOf, windowsTaskkillPath, type ProcessSnapshot } from '../../src/m0/process-tree.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import type { TerminateDeps } from '../../src/m0/process-tree.ts';
import { execFile } from 'node:child_process';
import { IS_WINDOWS, cleanupWatched, fakeSpec, faultContainment, harness, newRunId, sleep, survivors, tempDir, watchPids } from './helpers.ts';

test('T14 process-tree containment: root, child and grandchild all gone after Stop', async (t) => {
  const runId = newRunId('t14');
  const ctx = harness({ runIds: [runId] });
  const pidFile = path.join(tempDir('t14'), 'pids.txt');
  const ac = new AbortController();
  const p = runAttempt(fakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile], runId, signal: ac.signal, deadlineMs: 60_000 }), ctx);
  const w = watchPids(pidFile);
  await w.waitFor(3);
  const pids = w.owned().map((o) => o.pid);
  assert.equal(pids.length, 3, 'identity captured for all three fake processes');
  assert.equal((await survivors(w)).alive.length, 3, 'all three fake processes running before Stop');
  const stopMs = Date.now();
  ac.abort();
  const r = await p;
  const ev = r.diagnostics.termination!;
  t.diagnostic(`platform=${ev.platform} method=${ev.method} durationMs=${ev.durationMs} actions=${ev.actions.join(' | ')}`);
  assert.equal(r.outcome, 'cancelled');
  assert.equal(ev.status, 'contained');
  assert.equal(r.treeTerminated, true);
  for (const pid of pids) assert.ok(ev.targets.some((x) => x.pid === pid), `pid ${pid} was a recorded target`);
  for (const x of ev.targets) assert.ok(x.goneObservedAt !== null, `gone time recorded for ${x.role}`);
  // Independent check, not the harness's own evidence:
  const after = await survivors(w);
  assert.equal(after.alive.length, 0, 'no fake process survives');
  assert.equal(after.uncertain.length, 0, 'every fake process is confirmed gone by identity');
  assert.ok(Date.now() - stopMs < 10_000, 'within 10 s of Stop');
  assert.equal(ctx.registry.hasUnresolvedWork(), false);
});

// Windows snapshots (PowerShell CIM) take about a second, so give the parent longer to live there.
const MIDDLE_LIFETIME_MS = IS_WINDOWS ? 4_000 : 2_500;
// Bounded lifetime of the escaping fake in T15(b): its ownership rests on its own PID-file
// claim only, so cleanup may not force-terminate it and waits for it to exit on its own (002.2).
const BREAKAWAY_LIFETIME_MS = IS_WINDOWS ? 10_000 : 6_000;

test('T15 orphaned / breakaway descendants', async (t) => {
  await t.test('observed breakaway grandchild (parent exits after it is seen) is terminated individually', async () => {
    const runId = newRunId('t15a');
    const ctx = harness({ runIds: [runId] });
    const pidFile = path.join(tempDir('t15a'), 'pids.txt');
    const ac = new AbortController();
    const p = runAttempt(
      fakeSpec({ scenario: 'detached-grandchild', scenarioArgs: ['--pid-file', pidFile, '--middle-lifetime', String(MIDDLE_LIFETIME_MS)], runId, signal: ac.signal, deadlineMs: 60_000 }),
      ctx,
    );
    const w = watchPids(pidFile);
    await w.waitFor(3);
    const leaf = w.pid('leaf')!;
    // Let the middle process exit so the grandchild is orphaned before Stop.
    await sleep(MIDDLE_LIFETIME_MS + 700);
    const mid = await survivors(w, ['middle']);
    assert.equal(mid.alive.length + mid.uncertain.length, 0, 'middle exited, leaf is orphaned');
    ac.abort();
    const r = await p;
    try {
      const ev = r.diagnostics.termination!;
      t.diagnostic(`observedDescendants=${r.diagnostics.observedDescendants} status=${ev.status} actions=${ev.actions.join(' | ')}`);
      assert.ok(ev.targets.some((x) => x.pid === leaf), 'the orphaned grandchild was observed and targeted');
      assert.equal(ev.status, 'contained');
      const l = await survivors(w, ['leaf']);
      assert.equal(l.alive.length + l.uncertain.length, 0, 'orphaned grandchild is gone (independent check)');
      assert.equal(ctx.registry.hasUnresolvedWork(), false);
    } finally {
      await cleanupWatched(w);
    }
  });

  await t.test('unobserved breakaway (escapes before any snapshot) is NOT claimed as contained', async () => {
    const runId = newRunId('t15b');
    // Very slow tracker: only the initial snapshot, so the escape is never observed.
    const ctx = harness({ runIds: [runId], trackerIntervalMs: 60_000 });
    const pidFile = path.join(tempDir('t15b'), 'pids.txt');
    const ac = new AbortController();
    const p = runAttempt(
      fakeSpec({ scenario: 'detached-grandchild', scenarioArgs: ['--pid-file', pidFile, '--middle-lifetime', '0', '--lifetime', String(BREAKAWAY_LIFETIME_MS)], runId, signal: ac.signal, deadlineMs: 60_000 }),
      ctx,
    );
    const w = watchPids(pidFile, BREAKAWAY_LIFETIME_MS);
    await w.waitFor(3);
    const claimedAt = Date.now();
    await sleep(800);
    const leaf = w.pid('leaf')!;
    ac.abort();
    const r = await p;
    try {
      const ev = r.diagnostics.termination!;
      const leafCheck = await survivors(w, ['leaf']);
      const leafAlive = leafCheck.alive.length === 1;
      if (IS_WINDOWS) {
        // Assignment 004A (W3): the attempt runs inside a Job Object, so the
        // grandchild that escaped observation is contained by job membership.
        t.diagnostic(`Windows job containment: unobserved breakaway grandchild alive after Stop = ${leafAlive}; coverage = ${ev.coverage}; basis = ${r.diagnostics.containment?.basis}`);
        assert.equal(r.diagnostics.observedDescendants < 3, true, 'the scenario still escapes observation');
        assert.equal(ev.coverage, 'job-object');
        assert.equal(r.diagnostics.containment?.basis, 'job-empty');
        // 004A.3 (C-6): the job-empty evidence path must be intact and must name the leaf as a member.
        assert.equal(r.diagnostics.containment?.protocolViolation, null);
        assert.equal(r.diagnostics.containment?.jobMembersComplete, true);
        assert.ok(r.diagnostics.containment?.jobMembersAtTermination.includes(leaf), 'the unobserved leaf is listed as a job member');
        assert.equal(leafAlive, false, 'the unobserved breakaway grandchild ended with the job');
        assert.equal(leafCheck.uncertain.length, 0, 'confirmed gone by identity');
        assert.ok(Date.now() - claimedAt < BREAKAWAY_LIFETIME_MS - 1_000, 'ended by job termination, well before its own lifetime');
        assert.equal(ev.status, 'contained');
        return;
      }
      t.diagnostic(`known gap: unobserved breakaway grandchild alive after Stop = ${leafAlive}; harness coverage = ${ev.coverage}`);
      assert.equal(ev.coverage, 'observed-processes-only');
      assert.ok(!ev.targets.some((x) => x.pid === leaf), 'harness does not claim a process it never observed');
      // On POSIX the escaped grandchild runs in its own session, so group kill cannot reach it.
      assert.equal(leafAlive, true, 'documents the gap: an unobserved breakaway process survives');
    } finally {
      const c = await cleanupWatched(w);
      assert.equal(c.resolved, true, 'test cleanup confirmed by identity');
    }
  });

  await t.test('a surviving process becomes unresolved work and blocks the next launch', async () => {
    const runId = newRunId('t15c');
    const pidFile = path.join(tempDir('t15c'), 'pids.txt');
    let leaf = -1;
    // Simulate a process that ignores termination: signals / taskkill for the leaf are dropped.
    const deps: TerminateDeps = IS_WINDOWS
      ? {
          runTaskkill: (args) =>
            new Promise((resolve) => {
              if (args[1] === String(leaf)) return resolve(1);
              execFile(windowsTaskkillPath(), args, { windowsHide: true }, (err) => resolve(err === null ? 0 : 1));
            }),
        }
      : {
          sendSignal: (pid, sig) => {
            if (pid === leaf) return;
            process.kill(pid, sig);
          },
        };
    // Windows (004A): the job cannot be made to ignore termination, so the fault-injection
    // build of the launcher skips TerminateJobObject and reports the job still populated.
    const ctx = IS_WINDOWS
      ? harness({ runIds: [runId], containment: faultContainment('skip-terminate'), verifyTimeoutMs: 1_500 })
      : harness({ runIds: [runId], terminateDeps: deps, verifyTimeoutMs: 1_500 });
    const ac = new AbortController();
    const p = runAttempt(
      fakeSpec({ scenario: 'detached-grandchild', scenarioArgs: ['--pid-file', pidFile, '--middle-lifetime', String(MIDDLE_LIFETIME_MS)], runId, signal: ac.signal, deadlineMs: 60_000 }),
      ctx,
    );
    const w = watchPids(pidFile);
    await w.waitFor(3);
    leaf = w.pid('leaf')!;
    await sleep(MIDDLE_LIFETIME_MS + 700);
    ac.abort();
    const r = await p;
    try {
      assert.equal(r.outcome, 'cancelled');
      assert.equal(r.treeTerminated, false, 'a survivor is never reported as contained');
      if (IS_WINDOWS) {
        assert.equal(r.diagnostics.containment?.basis, 'job-not-empty');
        assert.equal(r.diagnostics.containment?.protocolViolation, null);
        // 004A.3 (C-2): the fault build reports the members left at its bound; the
        // launcher's own exit then closes the job, so the leaf may already be gone
        // when Boardroom checks. The reported member list keeps it a survivor.
        assert.ok(r.diagnostics.containment?.remainingMembers.includes(leaf), 'the leaf is listed as still in the job at the bound');
        assert.ok(r.diagnostics.termination!.survivors.includes(leaf), 'the job member still running is a survivor');
      } else {
        assert.deepEqual(r.diagnostics.termination!.survivors, [leaf]);
      }
      assert.equal(r.diagnostics.termination!.status, 'survivors');
      assert.equal(ctx.registry.hasUnresolvedWork(), true);

      const blocked = await runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'next', stdinText: 'x' }), ctx);
      assert.equal(blocked.outcome, 'blocked_unresolved_work');
      assert.equal(blocked.dispatched, false);
    } finally {
      await cleanupWatched(w);
    }
    // After the survivor is verified gone (by identity), the operator can resolve it and launches resume.
    for (let i = 0; i < 40 && (await survivors(w, ['leaf'])).alive.length > 0; i++) await sleep(50);
    const l = await survivors(w, ['leaf']);
    assert.equal(l.alive.length + l.uncertain.length, 0);
    ctx.registry.markResolved(r.attemptId!);
    const after = await runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'after', stdinText: 'x' }), ctx);
    assert.equal(after.outcome, 'success');
  });
});

test('T14/T15 Windows tree-walk rules (emulated snapshot; real Windows behaviour needs the Windows run)', () => {
  const e = (pid: number, ppid: number, start: string) => [pid, { pid, ppid, pgid: null, startToken: start, zombie: false }] as const;
  const snap: ProcessSnapshot = {
    method: 'windows-cim',
    takenAt: new Date().toISOString(),
    entries: new Map([
      e(100, 4, '2026-12-18T10:00:00.0000000Z'), // root
      e(200, 100, '2026-12-18T10:00:01.0000000Z'), // child
      e(300, 200, '2026-12-18T10:00:02.0000000Z'), // grandchild
      // Stale parent id: created BEFORE the current process 100, so its real parent was an older, exited process 100.
      e(400, 100, '2026-12-18T09:00:00.0000000Z'),
      e(500, 400, '2026-12-18T09:00:01.0000000Z'),
    ]),
  };
  const found = descendantsOf(snap, 100).map((x) => x.pid).sort();
  assert.deepEqual(found, [200, 300], 'children that predate their parent (PID reuse) are excluded');
});

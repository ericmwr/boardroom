import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { descendantsOf, windowsTaskkillPath, type ProcessSnapshot } from '../../src/m0/process-tree.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import type { TerminateDeps } from '../../src/m0/process-tree.ts';
import { execFile } from 'node:child_process';
import { IS_WINDOWS, aliveCount, fakeSpec, forceKill, harness, newRunId, readPidFile, sleep, tempDir, waitForPidCount } from './helpers.ts';

test('T14 process-tree containment: root, child and grandchild all gone after Stop', async (t) => {
  const runId = newRunId('t14');
  const ctx = harness({ runIds: [runId] });
  const pidFile = path.join(tempDir('t14'), 'pids.txt');
  const ac = new AbortController();
  const p = runAttempt(fakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile], runId, signal: ac.signal, deadlineMs: 60_000 }), ctx);
  const pids = await waitForPidCount(pidFile, 3);
  assert.equal(await aliveCount(pids), 3, 'all three fake processes running before Stop');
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
  assert.equal(await aliveCount(pids), 0, 'no fake process survives');
  assert.ok(Date.now() - stopMs < 10_000, 'within 10 s of Stop');
  assert.equal(ctx.registry.hasUnresolvedWork(), false);
});

// Windows snapshots (PowerShell CIM) take about a second, so give the parent longer to live there.
const MIDDLE_LIFETIME_MS = IS_WINDOWS ? 4_000 : 2_500;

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
    await waitForPidCount(pidFile, 3);
    const leaf = readPidFile(pidFile).get('leaf')![0]!;
    // Let the middle process exit so the grandchild is orphaned before Stop.
    await sleep(MIDDLE_LIFETIME_MS + 700);
    const middle = readPidFile(pidFile).get('middle')![0]!;
    assert.equal(await aliveCount([middle]), 0, 'middle exited, leaf is orphaned');
    ac.abort();
    const r = await p;
    try {
      const ev = r.diagnostics.termination!;
      t.diagnostic(`observedDescendants=${r.diagnostics.observedDescendants} status=${ev.status} actions=${ev.actions.join(' | ')}`);
      assert.ok(ev.targets.some((x) => x.pid === leaf), 'the orphaned grandchild was observed and targeted');
      assert.equal(ev.status, 'contained');
      assert.equal(await aliveCount([leaf]), 0, 'orphaned grandchild is gone (independent check)');
      assert.equal(ctx.registry.hasUnresolvedWork(), false);
    } finally {
      forceKill([leaf]);
    }
  });

  await t.test('unobserved breakaway (escapes before any snapshot) is NOT claimed as contained', async () => {
    const runId = newRunId('t15b');
    // Very slow tracker: only the initial snapshot, so the escape is never observed.
    const ctx = harness({ runIds: [runId], trackerIntervalMs: 60_000 });
    const pidFile = path.join(tempDir('t15b'), 'pids.txt');
    const ac = new AbortController();
    const p = runAttempt(
      fakeSpec({ scenario: 'detached-grandchild', scenarioArgs: ['--pid-file', pidFile, '--middle-lifetime', '0'], runId, signal: ac.signal, deadlineMs: 60_000 }),
      ctx,
    );
    await waitForPidCount(pidFile, 3);
    await sleep(800);
    const leaf = readPidFile(pidFile).get('leaf')![0]!;
    ac.abort();
    const r = await p;
    try {
      const ev = r.diagnostics.termination!;
      const leafAlive = (await aliveCount([leaf])) === 1;
      t.diagnostic(`known gap: unobserved breakaway grandchild alive after Stop = ${leafAlive}; harness coverage = ${ev.coverage}`);
      assert.equal(ev.coverage, 'observed-processes-only');
      assert.ok(!ev.targets.some((x) => x.pid === leaf), 'harness does not claim a process it never observed');
      if (IS_WINDOWS) return; // Windows evidence is collected by the diagnostic utility
      // On POSIX the escaped grandchild runs in its own session, so group kill cannot reach it.
      assert.equal(leafAlive, true, 'documents the gap: an unobserved breakaway process survives');
    } finally {
      forceKill([leaf]);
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
    const ctx = harness({ runIds: [runId], terminateDeps: deps, verifyTimeoutMs: 1_500 });
    const ac = new AbortController();
    const p = runAttempt(
      fakeSpec({ scenario: 'detached-grandchild', scenarioArgs: ['--pid-file', pidFile, '--middle-lifetime', String(MIDDLE_LIFETIME_MS)], runId, signal: ac.signal, deadlineMs: 60_000 }),
      ctx,
    );
    await waitForPidCount(pidFile, 3);
    leaf = readPidFile(pidFile).get('leaf')![0]!;
    await sleep(MIDDLE_LIFETIME_MS + 700);
    ac.abort();
    const r = await p;
    try {
      assert.equal(r.outcome, 'cancelled');
      assert.equal(r.treeTerminated, false, 'a survivor is never reported as contained');
      assert.deepEqual(r.diagnostics.termination!.survivors, [leaf]);
      assert.equal(r.diagnostics.termination!.status, 'survivors');
      assert.equal(ctx.registry.hasUnresolvedWork(), true);

      const blocked = await runAttempt(fakeSpec({ scenario: 'echo', runId, turnKey: 'next', stdinText: 'x' }), ctx);
      assert.equal(blocked.outcome, 'blocked_unresolved_work');
      assert.equal(blocked.dispatched, false);
    } finally {
      forceKill([leaf]);
    }
    // After the survivor is verified gone, the operator can resolve it and launches resume.
    for (let i = 0; i < 40 && (await aliveCount([leaf])) > 0; i++) await sleep(50);
    assert.equal(await aliveCount([leaf]), 0);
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

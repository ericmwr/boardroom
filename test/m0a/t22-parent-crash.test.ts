import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { terminateTree } from '../../src/m0/process-tree.ts';
import { REPO_ROOT, cleanupWatched, survivors, tempDir, watchPids } from './helpers.ts';

const HOST = path.join(REPO_ROOT, 'test', 'fixtures', 'crash-host.ts');

test('T22 parent crash: attempt marked interrupted on restart, surviving children found and cleaned up', async (t) => {
  const dir = tempDir('t22');
  const journal = path.join(dir, 'journal.jsonl');
  const pidFile = path.join(dir, 'pids.txt');
  const host = spawn(process.execPath, [HOST, journal, pidFile, dir], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let hostOut = '';
  await new Promise<void>((resolve, reject) => {
    const to = setTimeout(() => reject(new Error(`host not ready: ${hostOut}`)), 20_000);
    host.stdout.on('data', (c: Buffer) => {
      hostOut += c.toString();
      if (hostOut.includes('READY')) {
        clearTimeout(to);
        resolve();
      }
    });
    host.stderr.on('data', (c: Buffer) => (hostOut += c.toString()));
  });
  const w = watchPids(pidFile);
  await w.waitFor(3);
  assert.equal(w.owned().length, 3, 'identity captured for all three fake processes while the parent was alive');
  try {
    // Crash the parent abruptly (POSIX SIGKILL / Windows TerminateProcess).
    const hostExit = new Promise((r) => host.once('exit', r));
    host.kill('SIGKILL');
    await hostExit;

    const childrenAfterCrash = (await survivors(w)).alive.length;
    t.diagnostic(`fake processes alive after parent crash: ${childrenAfterCrash}/3`);

    // Restart: rebuild state from the journal.
    const { registry, interrupted } = AttemptRegistry.recover(journal);
    assert.equal(interrupted.length, 1);
    const a = interrupted[0]!;
    assert.equal(a.state, 'interrupted');
    assert.equal(a.outcome, 'interrupted');
    assert.equal(a.interruption, 'running', 'PID and start token were journaled before the crash');
    assert.ok(a.root !== null && a.root.startToken !== null, 'the root process identity was journaled before the crash');
    assert.ok(a.descendants.length >= 2, 'descendants were journaled while running');
    assert.equal(registry.getRun('crash-run')?.attemptsReserved, 1, 'interrupted attempt still counts against the budget');
    assert.equal(registry.hasUnresolvedWork(), true, 'possible surviving processes are unresolved work');

    // No new launch while unresolved work exists.
    const blocked = registry.reserve('crash-run', 'turn-2');
    assert.equal(blocked.ok, false);
    assert.equal(!blocked.ok && blocked.outcome, 'blocked_unresolved_work');
    // The interrupted turn itself is never retried automatically.
    assert.equal(registry.attempts().filter((x) => x.turnKey === 'turn-1').length, 1);

    // Recovery cleanup with identity checks, then resolve.
    const ev = await terminateTree({ root: a.root!, known: a.descendants, posixGroup: a.posixGroup, graceMs: 300, verifyTimeoutMs: 5_000 });
    t.diagnostic(`recovery termination: status=${ev.status} actions=${ev.actions.join(' | ')}`);
    assert.equal(ev.status, 'contained');
    const after = await survivors(w);
    assert.equal(after.alive.length + after.uncertain.length, 0, 'every fake process is confirmed gone (independent identity check)');
    registry.markResolved(a.attemptId);
    assert.equal(registry.hasUnresolvedWork(), false);
    const next = registry.reserve('crash-run', 'turn-2');
    assert.equal(next.ok, true, 'launches resume only after verified cleanup');

    // The journal survives a second restart with the same conclusions.
    const again = AttemptRegistry.recover(journal);
    assert.equal(again.interrupted.length, 1, 'turn-2 was reserved but never dispatched, so it is interrupted too');
    assert.equal(again.registry.getAttempt(a.attemptId)?.state, 'interrupted');
  } finally {
    await cleanupWatched(w);
    try {
      host.kill('SIGKILL');
    } catch {
      /* gone */
    }
  }
});

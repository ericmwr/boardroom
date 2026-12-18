/**
 * T27 (Assignment 002.1, finding F-003): interruption between subprocess
 * launch and durable process registration.
 *
 * A real parent process (test/fixtures/crash-host.ts) is ended abruptly at a
 * chosen point of the launch sequence through fault hooks, then the journal
 * is recovered. Only fake-provider processes are involved, and they are
 * cleaned up by captured identity.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { terminateTree } from '../../src/m0/process-tree.ts';
import { REPO_ROOT, cleanupWatched, survivors, tempDir, watchPids } from './helpers.ts';

const HOST = path.join(REPO_ROOT, 'test', 'fixtures', 'crash-host.ts');

/** Bounded fake lifetime: after the parent crash the fakes' ownership is claim-time only, so cleanup waits for them to exit (002.2). */
const FAKE_LIFETIME_MS = 6_000;

async function crashAt(mode: string): Promise<{ journal: string; pidFile: string; exitCode: number | null }> {
  const dir = tempDir('t27');
  const journal = path.join(dir, 'journal.jsonl');
  const pidFile = path.join(dir, 'pids.txt');
  const host = spawn(process.execPath, [HOST, journal, pidFile, dir, mode, String(FAKE_LIFETIME_MS)], { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true, shell: false });
  const exitCode = await new Promise<number | null>((r) => host.once('exit', (c) => r(c)));
  return { journal, pidFile, exitCode };
}

function journalKinds(journal: string): string[] {
  return fs
    .readFileSync(journal, 'utf8')
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => (JSON.parse(l) as { e: string }).e);
}

test('T27 interruption between subprocess launch and durable process registration', async (t) => {
  await t.test('reserved but never dispatched: budget consumed, turn not repeated, nothing blocked', () => {
    const journal = path.join(tempDir('t27a'), 'journal.jsonl');
    const reg = new AttemptRegistry({ journalPath: journal });
    reg.createRun('r', 6);
    const res = reg.reserve('r', 'turn-1');
    assert.ok(res.ok);
    // Crash here: no 'dispatch' entry, so no process can exist.
    const { registry, interrupted } = AttemptRegistry.recover(journal);
    assert.equal(interrupted.length, 1);
    assert.equal(interrupted[0]!.interruption, 'never-dispatched');
    assert.equal(registry.getRun('r')?.attemptsReserved, 1, 'budget stays consumed');
    assert.equal(registry.hasUnresolvedWork(), false);
    const again = registry.reserve('r', 'turn-1');
    assert.equal(!again.ok && again.outcome, 'rejected_duplicate', 'the interrupted turn is not repeated');
    assert.equal(registry.reserve('r', 'turn-2').ok, true, 'other turns may proceed');
  });

  await t.test('crash after dispatch, before the process exists: recorded as launch-unaccounted and blocks launches', async () => {
    const { journal, exitCode } = await crashAt('crash-after-dispatch');
    assert.equal(exitCode, 71, 'the parent ended at the injected fault');
    assert.deepEqual(journalKinds(journal), ['run', 'reserve', 'dispatch']);
    const { registry, interrupted } = AttemptRegistry.recover(journal);
    const a = interrupted[0]!;
    assert.equal(a.interruption, 'launch-unaccounted');
    assert.deepEqual(registry.unresolved(), [{ attemptId: a.attemptId, pids: [], reason: 'launch-unaccounted' }]);
    const blocked = registry.reserve('crash-run', 'turn-2');
    assert.equal(!blocked.ok && blocked.outcome, 'blocked_unresolved_work');
    assert.equal(registry.getRun('crash-run')?.attemptsReserved, 1);
  });

  await t.test('crash after the process exists, before its PID is journaled: processes run while the journal has no PID, so launches are blocked', async () => {
    const { journal, pidFile, exitCode } = await crashAt('crash-after-spawn');
    assert.equal(exitCode, 71);
    assert.deepEqual(journalKinds(journal), ['run', 'reserve', 'dispatch'], 'no PID was journaled');
    const w = watchPids(pidFile, FAKE_LIFETIME_MS);
    try {
      // The orphaned fake starts its tree after the parent is gone (it was never given a prompt).
      await w.waitFor(3, 10_000);
      const running = await survivors(w);
      t.diagnostic(`fake processes running after the crash with no PID on record: ${running.alive.length}`);
      const { registry, interrupted } = AttemptRegistry.recover(journal);
      const a = interrupted[0]!;
      assert.equal(a.interruption, 'launch-unaccounted');
      assert.equal(a.root, null);
      assert.equal(registry.hasUnresolvedWork(), true);
      assert.equal(registry.reserve('crash-run', 'turn-2').ok, false, 'no further execution while the launch is unaccounted for');

      // Operator resolution: verify by other means, then acknowledge with a note.
      // The uncertainty is journaled, not discarded; the attempt is kept and still counts.
      assert.throws(() => registry.acknowledgeUnresolved(a.attemptId, '  '), /operator note/);
      registry.acknowledgeUnresolved(a.attemptId, 'checked process list after crash; leftover fake processes cleaned up');
      assert.equal(registry.reserve('crash-run', 'turn-2').ok, true);
      const after = AttemptRegistry.recover(journal);
      assert.equal(after.registry.getAttempt(a.attemptId)?.interruption, 'launch-unaccounted', 'the record of the ambiguous attempt survives');
      assert.ok(journalKinds(journal).includes('acknowledged'));
    } finally {
      const c = await cleanupWatched(w);
      assert.equal(c.resolved, true, 'test cleanup confirmed by identity');
    }
  });

  await t.test('crash after the PID is journaled, before its start token: the PID alone does not authorize recovery cleanup', async () => {
    const { journal, pidFile, exitCode } = await crashAt('crash-before-identity');
    assert.equal(exitCode, 71);
    assert.deepEqual(journalKinds(journal), ['run', 'reserve', 'dispatch', 'spawn']);
    const w = watchPids(pidFile, FAKE_LIFETIME_MS);
    try {
      await w.waitFor(3, 10_000); // root, child and leaf: all must be known for cleanup
      const { registry, interrupted } = AttemptRegistry.recover(journal);
      const a = interrupted[0]!;
      assert.equal(a.interruption, 'identity-unrecorded');
      assert.ok(a.root !== null && a.root.startToken === null);
      assert.deepEqual(registry.unresolved()[0]?.reason, 'identity-unrecorded');
      assert.equal(registry.reserve('crash-run', 'turn-2').ok, false);

      // Recovery cleanup must not signal on the PID alone.
      const signalled: number[] = [];
      const ev = await terminateTree({
        root: a.root!,
        known: a.descendants,
        posixGroup: a.posixGroup,
        graceMs: 50,
        verifyTimeoutMs: 300,
        deps: { sendSignal: (pid) => void signalled.push(pid), runTaskkill: async (args) => (signalled.push(Number(args[1])), 0) },
      });
      const rootAlive = (await survivors(w, ['root'])).alive.length === 1;
      t.diagnostic(`root alive=${rootAlive} status=${ev.status} signalled=${signalled.length}`);
      if (rootAlive) {
        assert.deepEqual(signalled, [], 'an unverifiable PID is never signalled');
        assert.equal(ev.status, 'unknown');
        assert.equal(registry.hasUnresolvedWork(), true, 'the work stays unresolved');
      }
    } finally {
      const c = await cleanupWatched(w);
      assert.equal(c.resolved, true, 'test cleanup confirmed by identity');
    }
  });
});

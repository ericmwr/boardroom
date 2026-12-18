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
import { PidClaimWatcher } from '../../src/m0/owned-processes.ts';
import { pidExists, terminateTree } from '../../src/m0/process-tree.ts';
import { IS_WINDOWS, REPO_ROOT, cleanupWatched, sleep, survivors, tempDir, watchPids } from './helpers.ts';

const HOST = path.join(REPO_ROOT, 'test', 'fixtures', 'crash-host.ts');

/** Bounded fake lifetime: after the parent crash the fakes' ownership is claim-time only, so cleanup waits for them to exit (002.2). */
const FAKE_LIFETIME_MS = 6_000;

async function crashAt(mode: string): Promise<{ dir: string; journal: string; pidFile: string; exitCode: number | null }> {
  const dir = tempDir('t27');
  const journal = path.join(dir, 'journal.jsonl');
  const pidFile = path.join(dir, 'pids.txt');
  const host = spawn(process.execPath, [HOST, journal, pidFile, dir, mode, String(FAKE_LIFETIME_MS)], { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true, shell: false });
  const exitCode = await new Promise<number | null>((r) => host.once('exit', (c) => r(c)));
  return { dir, journal, pidFile, exitCode };
}

/** Sanitized stage lines written by the crash host just before it ended (002.3 instrumentation). */
function stages(dir: string): { stage: string; childPid?: number }[] {
  const file = path.join(dir, 'stage.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as { stage: string; childPid?: number });
}

type AfterCrash =
  | { kind: 'tree-running'; claims: number }
  | { kind: 'root-ended'; claims: number }
  | { kind: 'undetermined'; claims: number; detail: string };

/**
 * What happened to the fake process tree after the parent crashed (002.3).
 *
 * POSIX: the orphaned child keeps running and starts its tree.
 * Windows: Node.js (libuv) places every non-detached child in a job object
 * with JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, so the child can be ended by the
 * operating system as soon as the crashed parent's handle closes, usually
 * before it has written its PID file. The two outcomes are told apart by
 * evidence: the PID returned by spawn (stage file) and whether any process
 * still holds it. Bounded by timeoutMs; polls at 100 ms.
 */
async function observeAfterCrash(w: PidClaimWatcher, dir: string, timeoutMs = 10_000): Promise<AfterCrash> {
  const created = stages(dir).find((x) => x.childPid !== undefined);
  const end = Date.now() + timeoutMs;
  const claims = (): number => [...w.pidsByRole().values()].reduce((n, xs) => n + xs.length, 0);
  for (;;) {
    await w.poll();
    if (claims() >= 3) return { kind: 'tree-running', claims: claims() };
    if (created?.childPid !== undefined && !pidExists(created.childPid)) {
      await w.poll();
      return { kind: 'root-ended', claims: claims() };
    }
    if (Date.now() > end) {
      const roles = [...w.pidsByRole().entries()].map(([r, xs]) => `${r}=${xs.length}`).join(',') || 'none';
      const detail = `stages=${JSON.stringify(stages(dir).map((x) => x.stage))} childPidRecorded=${created?.childPid !== undefined} childPidHeld=${created?.childPid !== undefined ? pidExists(created.childPid) : 'n/a'} claims=${roles}`;
      return { kind: 'undetermined', claims: claims(), detail };
    }
    await sleep(100);
  }
}

/** Records the outcome and enforces the platform expectation. */
function expectAfterCrash(t: { diagnostic: (m: string) => void }, o: AfterCrash): void {
  t.diagnostic(`after crash: ${o.kind} (claims seen ${o.claims}/3)${o.kind === 'undetermined' ? ` ${o.detail}` : ''}`);
  assert.notEqual(o.kind, 'undetermined', `the fake tree neither started nor was confirmed ended within the bound${o.kind === 'undetermined' ? `: ${o.detail}` : ''}`);
  if (!IS_WINDOWS) assert.equal(o.kind, 'tree-running', 'POSIX: an orphaned child keeps running after its parent crashes');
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

  await t.test('crash after the process exists, before its PID is journaled: the journal has no PID, so launches are blocked', async () => {
    const { dir, journal, pidFile, exitCode } = await crashAt('crash-after-spawn');
    assert.equal(exitCode, 71);
    // Deterministic journal state: independent of what the OS did with the processes.
    assert.deepEqual(journalKinds(journal), ['run', 'reserve', 'dispatch'], 'no PID was journaled');
    const created = stages(dir);
    assert.deepEqual(created.map((x) => x.stage), ['after-spawn-before-record'], 'the parent ended at the injected fault');
    assert.ok(Number.isInteger(created[0]!.childPid), 'child creation completed (spawn returned a PID) before the crash');
    const { registry, interrupted } = AttemptRegistry.recover(journal);
    const a = interrupted[0]!;
    assert.equal(a.interruption, 'launch-unaccounted');
    assert.equal(a.root, null);
    assert.equal(registry.hasUnresolvedWork(), true);
    assert.equal(registry.reserve('crash-run', 'turn-2').ok, false, 'no further execution while the launch is unaccounted for');

    // OS-dependent process observation, kept separate from the journal checks.
    const w = watchPids(pidFile, FAKE_LIFETIME_MS);
    try {
      expectAfterCrash(t, await observeAfterCrash(w, dir));
      // Whatever the OS did, the journal alone cannot say, so the work stays blocked until an operator acknowledges it.
      assert.equal(AttemptRegistry.recover(journal).registry.hasUnresolvedWork(), true);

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
      assert.equal(c.resolved, true, 'test cleanup confirmed (every claimed fake process gone)');
    }
  });

  await t.test('crash after the PID is journaled, before its start token: the PID alone does not authorize recovery cleanup', async () => {
    const { dir, journal, pidFile, exitCode } = await crashAt('crash-before-identity');
    assert.equal(exitCode, 71);
    assert.deepEqual(journalKinds(journal), ['run', 'reserve', 'dispatch', 'spawn']);
    assert.deepEqual(stages(dir).map((x) => x.stage), ['after-spawn-recorded-before-identity']);
    const { registry, interrupted } = AttemptRegistry.recover(journal);
    const a = interrupted[0]!;
    assert.equal(a.interruption, 'identity-unrecorded');
    assert.ok(a.root !== null && a.root.startToken === null);
    assert.equal(a.root.pid, stages(dir)[0]!.childPid, 'the journaled PID is the PID spawn returned');
    assert.deepEqual(registry.unresolved()[0]?.reason, 'identity-unrecorded');
    assert.equal(registry.reserve('crash-run', 'turn-2').ok, false);

    const w = watchPids(pidFile, FAKE_LIFETIME_MS);
    try {
      const o = await observeAfterCrash(w, dir);
      expectAfterCrash(t, o);

      // Recovery cleanup must not signal on the PID alone, whether or not the process still runs.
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
      assert.deepEqual(signalled, [], 'an unverifiable PID is never signalled');
      if (rootAlive) assert.equal(ev.status, 'unknown');
      assert.equal(registry.hasUnresolvedWork(), true, 'the work stays unresolved until acknowledged');
    } finally {
      const c = await cleanupWatched(w);
      assert.equal(c.resolved, true, 'test cleanup confirmed (every claimed fake process gone)');
    }
  });
});

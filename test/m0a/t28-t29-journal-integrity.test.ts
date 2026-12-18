/**
 * T28 and T29 (Assignment 002.1, finding F-004): journal integrity and
 * repeated recovery. Registry-level only; no process is started.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { tempDir } from './helpers.ts';

/** A journal with one closed attempt and one attempt left running (PID and start token recorded). */
function buildJournal(label: string): { journal: string; closedId: string; runningId: string } {
  const journal = path.join(tempDir(label), 'journal.jsonl');
  const reg = new AttemptRegistry({ journalPath: journal });
  reg.createRun('r', 6);
  const a = reg.reserve('r', 'turn-1');
  if (!a.ok) throw new Error('reserve');
  reg.recordDispatch(a.attemptId);
  reg.recordSpawn(a.attemptId, 999_901, true);
  reg.recordIdentity(a.attemptId, { pid: 999_901, startToken: 'tok-a' });
  reg.close(a.attemptId, 'success');
  const b = reg.reserve('r', 'turn-2');
  if (!b.ok) throw new Error('reserve');
  reg.recordDispatch(b.attemptId);
  reg.recordSpawn(b.attemptId, 999_902, true);
  reg.recordIdentity(b.attemptId, { pid: 999_902, startToken: 'tok-b' });
  reg.recordDescendants(b.attemptId, [{ pid: 999_903, startToken: 'tok-c' }]);
  return { journal, closedId: a.attemptId, runningId: b.attemptId };
}

function lines(journal: string): string[] {
  return fs.readFileSync(journal, 'utf8').split('\n').filter((l) => l.length > 0);
}

function replaceLine(journal: string, index: number, text: string): void {
  const ls = fs.readFileSync(journal, 'utf8').split('\n');
  ls[index] = text;
  fs.writeFileSync(journal, ls.join('\n'));
}

test('T28 corrupted intermediate journal entry', async (t) => {
  await t.test('a malformed intermediate line makes the journal corrupt, blocks launches and preserves the evidence', () => {
    const { journal } = buildJournal('t28a');
    replaceLine(journal, 3, '{"e":"spawn","attemptId":"x", GARBAGE');
    const before = fs.readFileSync(journal, 'utf8');
    const { registry } = AttemptRegistry.recover(journal);
    const integ = registry.integrity();
    assert.equal(integ.status, 'corrupt');
    assert.equal(integ.issues.length >= 1, true);
    assert.equal(integ.issues[0]!.line, 4);
    assert.equal(integ.issues[0]!.kind, 'malformed-entry');
    assert.match(integ.issues[0]!.sha256Prefix, /^[0-9a-f]{16}$/);
    assert.equal(registry.hasUnresolvedWork(), true);
    const r = registry.reserve('r', 'turn-9');
    assert.equal(!r.ok && r.outcome, 'blocked_unresolved_work');
    assert.match(!r.ok ? r.reason : '', /corrupt/);
    assert.throws(() => registry.acknowledgeIncompleteWrite('ok'), /corrupt journal cannot be acknowledged/);
    assert.ok(fs.readFileSync(journal, 'utf8').startsWith(before), 'the original bytes are never rewritten or truncated');
  });

  await t.test('a well-formed but inconsistent entry (unknown attempt) is corruption, not silently skipped', () => {
    const { journal } = buildJournal('t28b');
    replaceLine(journal, 3, JSON.stringify({ e: 'close', attemptId: 'never-reserved', outcome: 'success' }));
    const { registry } = AttemptRegistry.recover(journal);
    assert.equal(registry.integrity().status, 'corrupt');
    assert.equal(registry.integrity().issues[0]!.kind, 'inconsistent-entry');
  });

  await t.test('an entry with an invalid shape is corruption', () => {
    const { journal } = buildJournal('t28c');
    replaceLine(journal, 3, JSON.stringify({ e: 'spawn', attemptId: 'x', pid: 'not-a-number', posixGroup: true }));
    const { registry } = AttemptRegistry.recover(journal);
    assert.equal(registry.integrity().status, 'corrupt');
    assert.equal(registry.integrity().issues[0]!.kind, 'invalid-entry');
  });

  await t.test('an incomplete final write is distinguished from corruption, blocks until acknowledged, and later appends stay separate', () => {
    const { journal, runningId } = buildJournal('t28d');
    fs.appendFileSync(journal, '{"e":"close","attemptId":"' + runningId.slice(0, 8)); // crash mid-write: no newline
    const first = AttemptRegistry.recover(journal);
    const integ = first.registry.integrity();
    assert.equal(integ.status, 'incomplete-final-write');
    assert.equal(integ.issues.length, 1);
    assert.equal(integ.issues[0]!.kind, 'incomplete-final-write');
    assert.equal(first.registry.reserve('r', 'turn-9').ok, false);
    // The running attempt is still interrupted and unresolved (its close was lost).
    assert.equal(first.registry.getAttempt(runningId)?.state, 'interrupted');
    // Every complete line now parses; the torn fragment kept as evidence, on its own line.
    const ls = lines(journal);
    assert.ok(ls.some((l) => l.startsWith('{"e":"close","attemptId":"') && !l.endsWith('}')), 'fragment preserved');
    assert.ok(ls.some((l) => l.includes('"e":"torn"')), 'torn marker appended');

    // A second restart recognizes the same fragment as the known incomplete write, not corruption.
    const second = AttemptRegistry.recover(journal);
    assert.equal(second.registry.integrity().status, 'incomplete-final-write');
    second.registry.acknowledgeIncompleteWrite('crash during the last append; state reviewed');
    // Launches stay blocked while the interrupted attempt is unresolved; resolve it as verified gone.
    assert.equal(second.registry.reserve('r', 'turn-9').ok, false);
    second.registry.markResolved(runningId);
    assert.equal(second.registry.reserve('r', 'turn-9').ok, true);

    const third = AttemptRegistry.recover(journal);
    assert.equal(third.registry.integrity().status, 'ok', 'the acknowledgement persists across restarts');
    assert.deepEqual(third.registry.integrity().acknowledgedLines, [integ.issues[0]!.line]);
  });

  await t.test('a complete final entry missing only its newline is replayed, and the newline is restored', () => {
    const { journal, runningId } = buildJournal('t28e');
    fs.appendFileSync(journal, JSON.stringify({ e: 'close', attemptId: runningId, outcome: 'success' }));
    const { registry, interrupted } = AttemptRegistry.recover(journal);
    assert.equal(registry.integrity().status, 'ok');
    assert.equal(interrupted.length, 0);
    assert.equal(registry.getAttempt(runningId)?.state, 'closed');
    assert.ok(fs.readFileSync(journal, 'utf8').endsWith('\n'));
  });
});

test('T29 interrupted recovery across repeated restarts', async (t) => {
  await t.test('unresolved work, budget and attempt records are identical after three restarts', () => {
    const { journal, runningId } = buildJournal('t29a');
    const states = [1, 2, 3].map(() => {
      const { registry, interrupted } = AttemptRegistry.recover(journal);
      return {
        interruptedNow: interrupted.length,
        unresolved: registry.unresolved(),
        reserved: registry.getRun('r')?.attemptsReserved,
        attempts: registry.attempts().length,
        state: registry.getAttempt(runningId)?.state,
        kind: registry.getAttempt(runningId)?.interruption,
        blocked: !registry.reserve('r', 'turn-new').ok,
      };
    });
    assert.equal(states[0]!.interruptedNow, 1, 'first restart interrupts the running attempt');
    for (const s of states) {
      assert.deepEqual(s.unresolved, [{ attemptId: runningId, pids: [999_902, 999_903], reason: 'interrupted-running' }]);
      assert.equal(s.reserved, 2);
      assert.equal(s.attempts, 2);
      assert.equal(s.state, 'interrupted');
      assert.equal(s.kind, 'running');
      assert.equal(s.blocked, true);
    }
    assert.equal(lines(journal).filter((l) => l.includes('"e":"interrupted"')).length, 1, 'no duplicate interruption records');
  });

  await t.test('a crash during recovery itself (between the unresolved and interrupted entries) loses nothing', () => {
    const { journal, runningId } = buildJournal('t29b');
    AttemptRegistry.recover(journal);
    // Remove the final 'interrupted' entry, as if recovery crashed before writing it.
    const ls = lines(journal);
    assert.ok(ls.at(-1)!.includes('"e":"interrupted"'));
    fs.writeFileSync(journal, ls.slice(0, -1).join('\n') + '\n');
    const { registry } = AttemptRegistry.recover(journal);
    assert.equal(registry.getAttempt(runningId)?.state, 'interrupted');
    assert.equal(registry.unresolved().length, 1);
    assert.equal(registry.integrity().status, 'ok');
  });

  await t.test('launch-unaccounted work and its operator acknowledgement both persist across restarts', () => {
    const journal = path.join(tempDir('t29c'), 'journal.jsonl');
    const reg = new AttemptRegistry({ journalPath: journal });
    reg.createRun('r', 6);
    const a = reg.reserve('r', 'turn-1');
    if (!a.ok) throw new Error('reserve');
    reg.recordDispatch(a.attemptId);
    for (let i = 0; i < 2; i++) {
      const { registry } = AttemptRegistry.recover(journal);
      assert.equal(registry.unresolved()[0]?.reason, 'launch-unaccounted');
      assert.equal(registry.reserve('r', 'turn-2').ok, false);
    }
    AttemptRegistry.recover(journal).registry.acknowledgeUnresolved(a.attemptId, 'operator confirmed no process was left');
    for (let i = 0; i < 2; i++) {
      const { registry } = AttemptRegistry.recover(journal);
      assert.equal(registry.hasUnresolvedWork(), false);
      assert.equal(registry.getAttempt(a.attemptId)?.interruption, 'launch-unaccounted');
      assert.equal(registry.getRun('r')?.attemptsReserved, 1);
    }
  });

  await t.test('corruption is detected again on every restart', () => {
    const { journal } = buildJournal('t29d');
    replaceLine(journal, 2, 'not json');
    for (let i = 0; i < 3; i++) {
      const { registry } = AttemptRegistry.recover(journal);
      assert.equal(registry.integrity().status, 'corrupt');
      assert.equal(registry.reserve('r', `t-${i}`).ok, false);
    }
  });
});

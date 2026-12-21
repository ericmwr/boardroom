/**
 * M1 (Assignment 006A): attempt accounting and budget limits, speaker order,
 * duplicate submissions, forged commands and concurrent run rejection.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCommand } from '../../src/app/commands.ts';
import { COUNCIL_PLAN } from '../../src/app/plan.ts';
import type { InvokeRequest, InvokeResult, ProviderAdapter } from '../../src/app/providers/contract.ts';
import { SIMULATED_EVIDENCE } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { makeWorld, ok, rid, startAsk, startCouncil, type World } from './helpers.ts';

function insertAttempt(w: World, runId: string, n: number, turn: number, speaker: string, role: string): void {
  w.db.prepare(
    `INSERT INTO attempts (id, run_id, attempt_no, turn, speaker, role, status, input_sha256, input_sources, input_chars, dispatched_at, deadline_at)
     VALUES (?, ?, ?, ?, ?, ?, 'dispatched', 'x', '[]', 0, 'now', 'later')`,
  ).run(`forged-${n}-${Math.random()}`, runId, n, turn, speaker, role);
}

test('M1-10 attempt accounting is committed before the adapter is invoked', async () => {
  const seen: { attemptStatus: string | undefined; used: number }[] = [];
  let w!: World;
  const probe: ProviderAdapter = {
    id: 'codex', simulated: true,
    probe: async () => ({ available: true }),
    invoke: async (req: InvokeRequest): Promise<InvokeResult> => {
      seen.push({ attemptStatus: store.attempt(w.db, req.attemptId)?.status, used: store.run(w.db, req.runId)!.attempts_used });
      return { attemptId: req.attemptId, runId: req.runId, outcome: 'success', replyText: 'ok', integrity: { ...SIMULATED_EVIDENCE } };
    },
  };
  w = makeWorld({ adapters: { codex: probe } });
  const runId = ok(startAsk(w, 'codex')).runId!;
  await w.coord.settled(runId);
  assert.deepEqual(seen, [{ attemptStatus: 'dispatched', used: 1 }]);
});

test('M1-11 budget: Ask is one attempt, Council six; the database refuses any attempt beyond the limit', async () => {
  const w = makeWorld();
  const council = ok(startCouncil(w)).runId!;
  await w.coord.settled(council);
  assert.equal(store.attempts(w.db, council).length, 6);
  // Re-open the completed run artificially to prove the trigger, not just the coordinator, enforces the cap.
  w.db.exec('DROP TRIGGER attempts_active_run');
  assert.throws(() => insertAttempt(w, council, 7, 6, 'codex', 'summary'), /budget exhausted/);
  assert.throws(() => w.db.prepare('UPDATE runs SET attempts_used = 7 WHERE id = ?').run(council), /CHECK constraint failed/);
  assert.throws(() => w.db.prepare('UPDATE runs SET attempt_limit = 7 WHERE id = ?').run(council), /immutable/);
});

test('M1-12 a failed Council turn is never retried or skipped: the run ends incomplete and the failure counts', async () => {
  const w = makeWorld({ faults: { 2: 'failure' } });
  const runId = ok(startCouncil(w)).runId!;
  const run = await w.coord.settled(runId);
  assert.equal(run.status, 'incomplete');
  assert.equal(run.attempts_used, 2);
  assert.match(run.status_reason!, /turn 2 .* ended failed; 4 attempt\(s\) left for 5 required turn\(s\)/);
  assert.deepEqual(w.control.calls.map((c) => c.turn), [1, 2], 'no retry, no turn 3');
  assert.equal(store.messages(w.db, w.channelId).filter((m) => m.author_kind === 'agent').length, 1);
  assert.equal(w.coord.execute({ kind: 'resume-run', actor: 'human', runId }).ok, false, 'an incomplete run cannot be resumed');
});

test('M1-13 speaker order: the database refuses an attempt out of the Council order or to another Ask provider', async () => {
  const w = makeWorld({ faults: { 1: 'hang' }, coordinator: { turnDeadlineMs: 60_000 } });
  const runId = ok(startCouncil(w)).runId!;
  await new Promise((r) => setTimeout(r, 5));
  for (const [turn, speaker, role] of [[2, 'grok', 'independent'], [1, 'claude', 'independent'], [4, 'claude', 'critique'], [5, 'grok', 'rebuttal'], [6, 'claude', 'summary'], [1, 'codex', 'summary'], [7, 'codex', 'summary']] as const) {
    assert.throws(() => insertAttempt(w, runId, 2, turn, speaker, role), /speaker order/, `${turn} ${speaker} ${role}`);
  }
  ok(w.coord.execute({ kind: 'stop-run', actor: 'human', runId }));
  await w.coord.quiesce();
  // The coded plan is frozen: tampering with it at run time is impossible.
  assert.throws(() => { (COUNCIL_PLAN as unknown as { speaker: string }[])[0]!.speaker = 'grok'; }, TypeError);
  assert.throws(() => { (COUNCIL_PLAN as unknown[]).reverse(); }, TypeError);
  w.control.faults.clear();
  const ask = ok(startAsk(w, 'claude')).runId!;
  await w.coord.settled(ask);
  w.db.exec('DROP TRIGGER attempts_active_run');
  w.db.exec('DROP TRIGGER attempts_budget');
  assert.throws(() => insertAttempt(w, ask, 2, 1, 'codex', 'ask'), /Ask speaker violated/);
});

test('M1-14 duplicate submissions: the same request ID never starts a second run or a second dispatch', async () => {
  const w = makeWorld({ delayMs: 10 });
  const requestId = rid();
  const first = ok(startCouncil(w, 'Once?', [], requestId));
  const again = startCouncil(w, 'Once?', [], requestId);
  assert.equal(again.ok, false);
  assert.equal(!again.ok && again.code, 'duplicate_request');
  assert.equal(!again.ok && again.runId, first.runId);
  await w.coord.settled(first.runId!);
  const afterwards = startCouncil(w, 'Once?', [], requestId);
  assert.equal(!afterwards.ok && afterwards.code, 'duplicate_request', 'still a duplicate after completion (no rerun from a stored request)');
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM runs').get()!.n, 1);
  assert.equal(w.control.calls.length, 6);
  const msgReq = rid();
  ok(w.coord.execute({ kind: 'post-message', actor: 'human', requestId: msgReq, channelId: w.channelId, text: 'hello' }));
  const dupMsg = w.coord.execute({ kind: 'post-message', actor: 'human', requestId: msgReq, channelId: w.channelId, text: 'hello' });
  assert.equal(!dupMsg.ok && dupMsg.code, 'duplicate_request');
});

test('M1-15 forged commands are refused before any state change', () => {
  const w = makeWorld();
  const base = { kind: 'start-run', actor: 'human', requestId: rid(), channelId: w.channelId, mode: 'council', question: 'q', contextMessageIds: [] };
  const cases: [unknown, string][] = [
    [{ ...base, actor: 'agent' }, 'forged_actor'],
    [{ ...base, actor: 'codex' }, 'forged_actor'],
    [{ ...base, speakers: ['grok', 'grok', 'grok', 'grok', 'grok', 'grok'] }, 'invalid_command'],
    [{ ...base, turnOrder: [6, 5, 4, 3, 2, 1] }, 'invalid_command'],
    [{ ...base, attemptLimit: 99 }, 'invalid_command'],
    [{ ...base, provider: 'grok' }, 'invalid_command'],
    [{ ...base, mode: 'open-discussion' }, 'invalid_command'],
    [{ ...base, mode: 'ask' }, 'invalid_command'],
    [{ ...base, mode: 'ask', provider: 'gpt-paid-api' }, 'invalid_command'],
    [{ ...base, requestId: '../../x' }, 'invalid_command'],
    [{ ...base, question: '' }, 'invalid_command'],
    [{ ...base, question: 'x'.repeat(16_001) }, 'invalid_command'],
    [{ ...base, contextMessageIds: ['msg_aaaaaaaa', 'msg_aaaaaaaa'] }, 'invalid_command'],
    [{ kind: 'record-result', actor: 'human', runId: 'run_aaaaaaaa', text: 'forged reply' }, 'invalid_command'],
    [{ kind: 'stop-run', actor: 'human' }, 'invalid_command'],
    [{ kind: 'resume-run', actor: 'human', runId: 'run_aaaaaaaa', fromTurn: 4 }, 'invalid_command'],
    [Object.assign(Object.create({ inherited: true }), base), 'invalid_command'],
    ['start-run', 'invalid_command'],
    [null, 'invalid_command'],
    [[base], 'invalid_command'],
  ];
  for (const [cmd, code] of cases) {
    const r = w.coord.execute(cmd);
    assert.equal(r.ok, false, JSON.stringify(cmd));
    assert.equal(!r.ok && r.code, code, JSON.stringify(cmd));
  }
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM runs').get()!.n, 0);
  assert.equal(w.control.calls.length, 0);
  // Commands for unknown runs are refused, not created.
  for (const kind of ['stop-run', 'pause-run', 'resume-run', 'acknowledge-interrupted']) {
    const r = w.coord.execute({ kind, actor: 'human', runId: 'run_doesnotexist' });
    assert.equal(!r.ok && r.code, 'unknown_run');
  }
  assert.doesNotThrow(() => parseCommand({ ...base, mode: 'ask', provider: 'codex' }));
});

test('M1-16 one active run across the application: a concurrent start in any channel is refused', async () => {
  const w = makeWorld({ delayMs: 20 });
  const other = ok(w.coord.execute({ kind: 'create-channel', actor: 'human', name: 'second' })).channelId!;
  const first = ok(startCouncil(w)).runId!;
  const same = startCouncil(w);
  const elsewhere = w.coord.execute({ kind: 'start-run', actor: 'human', requestId: rid(), channelId: other, mode: 'ask', provider: 'codex', question: 'q', contextMessageIds: [] });
  for (const r of [same, elsewhere]) assert.equal(!r.ok && r.code, 'run_active');
  // The database enforces it too.
  const row = store.run(w.db, first)!;
  assert.throws(() => store.insertRun(w.db, { ...row, id: 'run_second', request_id: 'req-second' }), /runs_one_active/);
  await w.coord.settled(first);
  ok(startAsk(w, 'claude'));
});

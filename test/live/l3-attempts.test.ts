/** Live suite, part 3 (Assignment 011A): one live Ask, end to end, with a simulated Claude Code. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { claudeArguments } from '../../src/live/arguments.ts';
import { store } from '../../src/app/store.ts';
import { ATTEMPTS } from '../attempts/support.ts';
import { tempDir } from '../readiness/helpers.ts';
import { appOn, askLive, AUTHORIZED, type Bench, liveWorld, type LiveWorld, MODEL, outcome, SKIP, startLive } from './support.ts';

const folders = (w: LiveWorld): string[] => fs.readdirSync(w.host(ATTEMPTS));
const until = async (f: () => boolean, ms = 8000): Promise<void> => {
  for (const t = Date.now(); !f(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() - t > ms) throw new Error('timed out waiting');
};
/** A zombie has ended: only its entry waits for the container's init process. */
const alive = (pid: number): boolean => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return false;
  }
};

test('LV-20 a successful answer: exact arguments, input and environment; private folder used and removed; reply stored as live', { skip: SKIP }, async () => {
  const w = await liveWorld('ok');
  const b = appOn(w);
  const q = 'Buy a sprayer? "quotes" & | > %PATH% $(whoami) `id` --resume\nsecond line';
  const p = b.coord.previewStart({ channelId: b.channelId, mode: 'ask', provider: 'claude', question: q, contextMessageIds: [], execution: 'live' });
  const r = await askLive(b, q);
  assert.equal(r.run.status, 'completed');
  assert.equal(r.attempt.outcome, 'success');
  assert.equal(r.attempt.reported_model, MODEL);
  assert.deepEqual(r.replies.map((m) => [m.text, m.simulated]), [['SYNTHETIC ANSWER: buy the sprayer first.', 0]]);

  const [l, ...more] = w.launches();
  assert.equal(more.length, 0, 'exactly one launch');
  assert.deepEqual(l!.args, [...claudeArguments(MODEL)]);
  assert.equal(l!.stdin, p.ok && p.firstTurnInput, 'exactly the approved text');
  assert.equal(l!.home, w.home);
  assert.match(path.basename(l!.cwd), /^a-/);
  assert.ok(l!.temp!.startsWith(l!.cwd));
  assert.ok(l!.envNames.includes('CLAUDE_CONFIG_DIR'));
  assert.ok(!l!.envNames.some((n) => /ANTHROPIC|TOKEN|KEY|HOME$|PROGRAMFILES/i.test(n)), l!.envNames.join());
  assert.deepEqual(folders(w), [], 'the finished attempt folder is removed');
  await b.close();
});

for (const [scenario, outcomeName, note] of [
  ['malformed', 'invalid_response', /not in the expected form/],
  ['truncated', 'invalid_response', /not in the expected form/],
  ['oversized', 'invalid_response', /too large/],
  ['tool-request', 'invalid_response', /asked to use a tool.*\(tool-requested\)/],
  ['two-turns', 'invalid_response', /not report one complete answer.*\(turn-count-not-one\)/],
  ['other-model', 'invalid_response', /different model.*\(model-not-approved\)/],
  ['login', 'login_required', /not signed in/],
  ['login-plain', 'login_required', /not signed in/],
  ['quota', 'quota_reached', /usage limit is reached/],
  ['api-error', 'unknown_failure', /reported an error/],
  ['refusal', 'refusal', /declined/],
  ['crash', 'unknown_failure', /reported an error/],
  ['adds-configuration', 'integrity_failed', /Claude answered, but .*withheld.*provider folder also changed/],
  ['changes-settings', 'integrity_failed', /own Claude settings were changed during the attempt/],
] as const) {
  test(`LV-21 ${scenario}: ends as ${outcomeName}, once, without a message or a retry`, { skip: SKIP }, async () => {
    const w = await liveWorld(`s-${scenario}`);
    w.plan.scenario = scenario;
    const b = appOn(w);
    const r = await askLive(b);
    assert.equal(r.attempt.outcome, outcomeName);
    assert.match(String(r.attempt.ineligible_reason), note);
    assert.equal(r.attempt.eligible, 0);
    assert.equal(r.run.status, 'incomplete');
    assert.deepEqual(r.replies, [], 'nothing enters the channel or a later context');
    assert.equal(w.launches().length, 1, 'no retry');
    await b.close();
  });
}

test('LV-40 an answer without full model or completion evidence: attempt kept, text nowhere, not usable as context', { skip: SKIP }, async () => {
  const w = await liveWorld('evidence');
  w.plan.scenario = 'custom';
  w.plan.reply = 'WITHHELD-SENTINEL';
  const b = appOn(w, { hooks: { authorization: { ...AUTHORIZED, callBudget: 50 } } });
  const usage = { inputTokens: 1, outputTokens: 1 };
  const cases: [string, { over?: Record<string, unknown>; without?: string[] }, string | null][] = [
    ['model-not-reported', { without: ['modelUsage'] }, null],
    ['model-evidence-malformed', { over: { modelUsage: { [MODEL]: usage, 'not a model': usage } } }, null],
    ['model-mixed', { over: { modelUsage: { [MODEL]: usage, 'claude-other-model-9': usage } } }, `${MODEL}, claude-other-model-9`],
    ['model-ambiguous', { over: { modelUsage: { [MODEL]: usage, [`${MODEL}-20260115`]: usage } } }, `${MODEL}, ${MODEL}-20260115`],
    ['answer-cut-off', { over: { stop_reason: 'max_tokens' } }, null],
    ['turn-count-missing', { without: ['num_turns'] }, null],
    ['stop-reason-unexpected', { over: { stop_reason: 'pause_turn' } }, null],
  ];
  for (const [i, [code, plan, reported]] of cases.entries()) {
    Object.assign(w.plan, { over: undefined, without: undefined }, plan);
    const r = await askLive(b);
    assert.equal(r.attempt.outcome, 'invalid_response', code);
    assert.ok(String(r.attempt.ineligible_reason).includes(`(${code})`), String(r.attempt.ineligible_reason));
    assert.equal(r.attempt.reported_model, reported);
    assert.equal(r.attempt.eligible, 0);
    assert.equal(r.attempt.reply_text, null);
    assert.equal(r.run.status, 'incomplete');
    assert.equal(w.launches().length, i + 1, 'recorded once, not retried');
  }
  assert.ok(store.messages(b.db, b.channelId).every((m) => m.author_kind === 'human'));
  const later = b.coord.previewStart({ channelId: b.channelId, mode: 'council', question: 'next', contextMessageIds: store.messages(b.db, b.channelId).map((m) => m.id) });
  assert.ok(later.ok && !later.firstTurnInput.includes('WITHHELD-SENTINEL'));
  const file = path.join(tempDir('live-db'), 'all.sqlite');
  b.db.exec(`VACUUM INTO '${file}'`);
  assert.ok(!fs.readFileSync(file).includes('WITHHELD-SENTINEL'), 'the withheld text is not stored at all');
  assert.ok(!fs.readFileSync(w.journal, 'utf8').includes('WITHHELD-SENTINEL'));

  Object.assign(w.plan, { over: { modelUsage: { [`${MODEL}-20260115`]: { ...usage, canonicalModel: MODEL, provider: 'firstParty' } } }, without: undefined, reply: 'fine' });
  const good = await askLive(b);
  assert.equal(good.attempt.reported_model, `${MODEL}-20260115`);
  assert.equal(good.replies.at(-1)!.text, 'fine');
  await b.close();
});

test('LV-22 Claude Code may maintain its own files; the next check still passes', { skip: SKIP }, async () => {
  const w = await liveWorld('own');
  w.plan.scenario = 'own-files';
  const b = appOn(w);
  assert.equal((await askLive(b)).run.status, 'completed');
  assert.equal((await askLive(b)).run.status, 'completed');
  await b.close();
});

async function running(w: LiveWorld, b: Bench): Promise<string> {
  await b.live.claude.check();
  const r = startLive(b);
  assert.ok(r.ok);
  await until(() => w.launches().length === 1);
  return r.runId!;
}

test('LV-23 Stop ends Claude Code at once; a late answer is never used', { skip: SKIP }, async () => {
  const w = await liveWorld('stop');
  w.plan.scenario = 'slow-success';
  w.plan.delayMs = 30_000;
  const b = appOn(w);
  const runId = await running(w, b);
  b.coord.execute({ kind: 'stop-run', actor: 'human', runId });
  await b.coord.quiesce();
  const r = outcome(b, runId);
  assert.equal(r.run.status, 'cancelled');
  assert.equal(r.attempt.adapter_settled, 1);
  assert.deepEqual(r.replies, []);
  assert.equal(alive(w.launches()[0]!.pid), false);
  await b.close();
});

test('LV-24 the provider time limit stops Claude Code; the overall limit bounds everything', { skip: SKIP }, async () => {
  const w = await liveWorld('deadline');
  w.plan.scenario = 'hang';
  const b = appOn(w, { policy: { providerTimeoutMs: 400 } });
  const r = await askLive(b);
  assert.equal(r.attempt.outcome, 'timed_out');
  assert.equal(r.run.status, 'incomplete');
  assert.equal(alive(w.launches()[0]!.pid), false);

  const w2 = await liveWorld('overall');
  w2.plan.scenario = 'hang';
  const b2 = appOn(w2, { policy: { overallTimeoutMs: 1_500 } });
  const r2 = await askLive(b2);
  assert.equal(r2.attempt.outcome, 'timed_out');
  assert.equal(alive(w2.launches()[0]!.pid), false);
  for (const x of [b, b2]) await x.close();
});

test('LV-25 processes that cannot be shown to have ended: the answer is withheld and every later start is blocked', { skip: SKIP }, async () => {
  const w = await liveWorld('unresolved', { launcherMode: 'skip-terminate' });
  w.plan.scenario = 'slow-success';
  w.plan.delayMs = 30_000;
  const b = appOn(w);
  const runId = await running(w, b);
  b.coord.execute({ kind: 'stop-run', actor: 'human', runId });
  await b.coord.quiesce();
  assert.deepEqual(outcome(b, runId).replies, []);
  await b.live.claude.check();
  assert.equal(b.live.claude.view().ready, false, JSON.stringify(b.live.claude.view().checks));
  assert.equal(b.live.claude.view().checks.find((c) => c.id === 'folders')!.state, 'blocked');
  assert.equal(folders(w).length, 1, 'the attempt folder is kept as evidence');
  const again = startLive(b);
  assert.equal(again.ok, false);
  await b.close();
});

test('LV-26 the program is checked again directly before the launch: a replaced file is never started', { skip: SKIP }, async () => {
  const w = await liveWorld('replaced');
  const b = appOn(w);
  await b.live.claude.check();
  assert.equal(b.live.claude.view().ready, true);
  fs.appendFileSync(w.exe, 'changed');
  const r = startLive(b);
  assert.ok(r.ok, 'the stored answer still said ready');
  await b.coord.quiesce();
  const o = outcome(b, r.runId!);
  assert.equal(o.attempt.outcome, 'unavailable');
  assert.match(String(o.attempt.ineligible_reason), /not the approved version/);
  assert.equal(w.launches().length, 0);
  await b.close();
});

test('LV-27 restart: the discussion is still there, a launch that was running is interrupted and never repeated', { skip: SKIP }, async () => {
  const w = await liveWorld('restart');
  const dbFile = path.join(tempDir('live-db'), 'b.sqlite');
  const a = appOn(w, { dbFile });
  const done = await askLive(a);
  await a.close();
  const b = appOn(w, { dbFile, channelId: a.channelId });
  const seen = outcome(b, done.run.id);
  assert.equal(seen.run.execution, 'live');
  assert.equal(seen.replies.length, 1);
  assert.equal(b.live.claude.view().ready, false, 'a restart never carries readiness over');

  // A crash: the database still says "running", with an unfinished attempt.
  await b.live.claude.check();
  w.plan.scenario = 'slow-success';
  w.plan.delayMs = 700;
  const r = startLive(b, 'second question');
  assert.ok(r.ok);
  await until(() => w.launches().length === 2);
  const copy = path.join(tempDir('live-db'), 'crash.sqlite');
  b.db.exec(`VACUUM INTO '${copy}'`);
  await b.coord.quiesce();
  await b.close();
  const c = appOn(w, { dbFile: copy, channelId: a.channelId });
  assert.equal(store.run(c.db, r.runId!)!.status, 'interrupted');
  await new Promise((res) => setTimeout(res, 200));
  assert.equal(w.launches().length, 2, 'nothing starts by itself');
  await c.close();
});

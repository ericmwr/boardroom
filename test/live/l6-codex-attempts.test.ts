/** Live suite, part 6 (Assignment 012A): live Codex end to end with a simulated Codex, and Claude and Codex side by side. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { store } from '../../src/app/store.ts';
import { codexArguments } from '../../src/live/codex-arguments.ts';
import { CODEX_LIVE_AUTHORIZATION, LIVE_AUTHORIZATION, type LiveAuthorization } from '../../src/live/policy.ts';
import type { ApiAppState } from '../../src/server/api-types.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { ATTEMPTS } from '../attempts/support.ts';
import { probeResult, snapshotTree, tempDir } from '../readiness/helpers.ts';
import { channel, cmd, get, post, rid, startApp } from '../web/helpers.ts';
import { appOn, askLive, AUTHORIZED, type Bench, CODEX_AUTHORIZED, CODEX_MODEL, liveWorld, type LiveWorld, MODEL, outcome, service, SKIP, startLive } from './support.ts';

const BOTH = { hooks: { codexAuthorization: CODEX_AUTHORIZED } };
const CODEX = { provider: 'codex' };
const state = (b: Bench, id: string): string => b.live.codex.gate.status().checks.find((c) => c.id === id)!.state;
const folders = (w: LiveWorld): string[] => fs.readdirSync(w.host(ATTEMPTS));
const until = async (f: () => boolean, ms = 8000): Promise<void> => {
  for (const t = Date.now(); !f(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() - t > ms) throw new Error('timed out waiting');
};

/** Codex must be refused at exactly this line, and nothing may start. */
async function blocks(w: LiveWorld, id: string, o: Parameters<typeof appOn>[1] = BOTH): Promise<void> {
  const b = appOn(w, o);
  await b.live.codex.check();
  assert.notEqual(state(b, id), 'ok', id);
  const r = startLive(b, 'q', CODEX);
  assert.equal(r.ok === false && r.code, 'live_not_ready', id);
  assert.equal(w.launches().length, 0);
  await b.close();
}

test('LV-50 a successful Codex answer: exact arguments, input and environment; private folder used and removed; no reasoning kept; the model is not invented', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-ok', { codex: 'home' });
  const b = appOn(w, BOTH);
  const q = 'Sharpen or replace the mower? "quotes" & | > %PATH% $(whoami) `id` -c features.shell_tool=true\nsecond line';
  const p = b.coord.previewStart({ channelId: b.channelId, mode: 'ask', provider: 'codex', question: q, contextMessageIds: [], execution: 'live' });
  const r = await askLive(b, q, 'codex');
  assert.equal(r.run.status, 'completed', String(r.attempt.ineligible_reason));
  assert.equal(r.run.ask_provider, 'codex');
  assert.equal(r.attempt.reported_model, `${CODEX_MODEL} (requested; Codex does not report the model)`);
  assert.deepEqual(r.replies.map((m) => [m.provider, m.text, m.simulated]), [['codex', 'SYNTHETIC CODEX ANSWER: sharpen the old mower first.', 0]]);
  const [l, ...more] = w.launches();
  assert.equal(more.length, 0, 'exactly one launch');
  assert.deepEqual(l!.args, [...codexArguments(CODEX_MODEL)]);
  assert.equal(l!.stdin, p.ok && p.firstTurnInput, 'exactly the approved text');
  assert.equal(l!.home, w.codexHome);
  assert.match(path.basename(l!.cwd), /^a-/);
  assert.ok(l!.temp!.startsWith(l!.cwd));
  assert.ok(!l!.envNames.some((n) => /OPENAI|ANTHROPIC|CLAUDE|TOKEN|KEY|PROGRAMDATA/i.test(n)), l!.envNames.join());
  assert.deepEqual(folders(w), []);
  const file = path.join(tempDir('live-db'), 'all.sqlite');
  b.db.exec(`VACUUM INTO '${file}'`);
  assert.ok(!fs.readFileSync(file).includes('HIDDEN-REASONING-SENTINEL') && !fs.readFileSync(w.journal, 'utf8').includes('HIDDEN-REASONING-SENTINEL'));
  await b.close();
});

for (const [scenario, outcomeName, note] of [
  ['malformed', 'invalid_response', /\(output-malformed\)/],
  ['truncated', 'invalid_response', /not report one complete answer.*\(turn-not-completed\)/],
  ['oversized', 'invalid_response', /too large/],
  ['command', 'invalid_response', /Codex asked to use a tool.*\(tool-requested\)/],
  ['code-mode-call', 'invalid_response', /\(tool-requested\)/],
  ['rerouted', 'invalid_response', /another model answered.*\(model-rerouted\)/],
  ['contradictory', 'invalid_response', /\(completion-contradictory\)/],
  ['not-signed-in', 'login_required', /Codex reports that it is not signed in/],
  ['login', 'login_required', /not signed in/],
  ['quota', 'quota_reached', /usage limit is reached\. Nothing else was tried/],
  ['restricted', 'unknown_failure', /plan or workspace may not use this.*\(subscription-restricted\)/],
  ['unsupported-model', 'unknown_failure', /approved model is not available.*\(model-unavailable\)/],
  ['api-error', 'unknown_failure', /busy or limited.*\(provider-busy\)/],
  ['refusal', 'refusal', /Codex declined/],
  ['crash', 'unknown_failure', /Codex reported an error/],
  ['adds-configuration', 'integrity_failed', /Codex answered, but .*withheld.*provider folder also changed/],
  ['changes-settings', 'integrity_failed', /own Codex settings were changed during the attempt/],
] as const) {
  test(`LV-51 Codex ${scenario}: ends as ${outcomeName}, once, without a message or a retry`, { skip: SKIP }, async () => {
    const w = await liveWorld(`cx-${scenario}`, { codex: 'home' });
    w.plan.scenario = scenario;
    const b = appOn(w, BOTH);
    const r = await askLive(b, undefined, 'codex');
    assert.equal(r.attempt.outcome, outcomeName, String(r.attempt.ineligible_reason));
    assert.match(String(r.attempt.ineligible_reason), note);
    assert.doesNotMatch(String(r.attempt.ineligible_reason), /Claude|CODEX_API_KEY|refresh token/, 'Codex is named, its own message is not shown');
    assert.equal(r.attempt.eligible, 0);
    assert.equal(r.attempt.reply_text, null);
    assert.equal(r.run.status, 'incomplete');
    assert.deepEqual(r.replies, []);
    assert.equal(w.launches().length, 1, 'no retry');
    await b.close();
  });
}

test('LV-52 Codex may maintain its own files; the next check still passes', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-own', { codex: 'home' });
  w.plan.scenario = 'own-files';
  const b = appOn(w, BOTH);
  for (let i = 0; i < 2; i++) assert.equal((await askLive(b, undefined, 'codex')).run.status, 'completed');
  await b.close();
});

test('LV-53 every single missing or invalid Codex authorization keeps only Codex off', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-each', { codex: 'home' });
  for (const [id, over] of [
    ['budget', { callBudget: 0 }], ['budget', { callBudget: '5' }], ['isolation', { nativeIsolationRecord: null }], ['signin', { signInConfirmed: false }], ['signin', { signInConfirmed: 'yes' }],
    ['model', { model: null }], ['model', { model: MODEL }], ['model', { model: 'gpt-0.1' }],
  ] as const) await blocks(w, id, { hooks: { codexAuthorization: { ...CODEX_AUTHORIZED, ...over } as unknown as LiveAuthorization } });
  await blocks(w, 'identity', { hooks: { ...BOTH.hooks, approvedIdentities: w.hooks.approvedIdentities!.filter((a) => a.provider === 'claude') } });
  assert.equal(fs.existsSync(w.journal), false);
  const b = appOn(w); // nothing authorized for Codex
  await b.live.codex.check();
  assert.deepEqual(['signin', 'model', 'budget'].map((x) => state(b, x)), ['missing', 'missing', 'missing']);
  assert.equal((await askLive(b)).run.status, 'completed', 'Claude works although Codex is not available');
  await b.close();
});

test('LV-54 unapproved or unsigned Codex, billing names, outside settings, added files: each blocks Codex; a Claude name does not', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-blocks', { codex: 'home' });
  await blocks(w, 'executable', { hooks: { ...BOTH.hooks, approvedIdentities: w.hooks.approvedIdentities!.map((a) => (a.provider === 'codex' ? { ...a, sha256: '0'.repeat(64) } : a)) } });
  const good = w.codexAnswer.value;
  w.codexAnswer.value = probeResult({ signatureStatus: 'NotSigned' });
  await blocks(w, 'executable');
  w.codexAnswer.value = { ...good, signerSubject: 'CN="Anthropic, PBC", O="Anthropic, PBC"' };
  await blocks(w, 'executable');
  w.codexAnswer.value = good;
  const env = w.x.w.env;
  for (const name of ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) {
    env[name] = 'SENTINEL-never-shown';
    const b = appOn(w, BOTH);
    await b.live.codex.check();
    await b.live.claude.check();
    assert.equal(state(b, 'billing'), 'blocked', name);
    assert.equal(b.live.claude.view().ready, true, `${name} does not concern Claude`);
    assert.ok(!JSON.stringify(b.live.view()).includes('SENTINEL'));
    await b.close();
    delete env[name];
  }
  env.ANTHROPIC_API_KEY = 'x';
  const c = appOn(w, BOTH);
  await c.live.codex.check();
  await c.live.claude.check();
  assert.deepEqual([c.live.codex.view().ready, c.live.claude.view().ready], [true, false]);
  await c.close();
  delete env.ANTHROPIC_API_KEY;
  const system = path.join(env.PROGRAMDATA!, 'OpenAI', 'Codex');
  fs.mkdirSync(system, { recursive: true });
  await blocks(w, 'overrides');
  fs.rmdirSync(system);
  const root = env.PROGRAMDATA;
  delete env.PROGRAMDATA;
  await blocks(w, 'overrides'); // what cannot be checked is never "absent"
  env.PROGRAMDATA = root!;
  fs.writeFileSync(path.join(w.codexHome, 'AGENTS.md'), '');
  await blocks(w, 'config');
});

test('LV-55 without a Codex folder or program Codex is refused and Claude still answers', { skip: SKIP }, async () => {
  const none = await liveWorld('cx-none');
  await blocks(none, 'executable');
  const w = await liveWorld('cx-no-home', { codex: 'installed' });
  await blocks(w, 'home');
  const before = snapshotTree(w.home);
  const b = appOn(w, BOTH);
  assert.equal((await askLive(b)).run.status, 'completed');
  assert.deepEqual(snapshotTree(w.home), before);
  await b.close();
});

test('LV-56 budgets are separate, count over restarts and new databases, and never pay for each other', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-budget', { codex: 'home' });
  const own = { hooks: { authorization: { ...AUTHORIZED, callBudget: 2 }, codexAuthorization: { ...CODEX_AUTHORIZED, callBudget: 1 } } };
  const a = appOn(w, own);
  assert.equal((await askLive(a, undefined, 'codex')).run.status, 'completed');
  assert.equal((await askLive(a)).run.status, 'completed', 'the last Codex call is not a Claude call');
  await a.live.claude.check();
  await a.live.codex.check();
  assert.deepEqual([a.live.claude.view().callsUsed, a.live.codex.view().callsUsed], [1, 1]);
  assert.match(a.live.codex.view().reason!, /All 1 authorized call\(s\) are used/);
  assert.equal(a.live.claude.view().ready, true);
  await a.close();
  const b = appOn(w, own); // a new, empty database: only the attempt journal remembers
  await blocksUsed(b);
  assert.equal((await askLive(b)).run.status, 'completed');
  await b.live.claude.check();
  assert.match(b.live.claude.view().reason!, /All 2 authorized call\(s\) are used/);
  // The other way round: the database remembers after the journal is gone.
  await b.live.close();
  fs.unlinkSync(w.journal);
  const s = service(w, b.db, own);
  await s.claude.check();
  await s.codex.check();
  assert.deepEqual([s.claude.view().callsUsed, s.codex.view().callsUsed], [1, 0], 'this database saw one Claude call and no Codex call');
  await s.close();
  await b.close();
  assert.equal(w.launches().length, 3);
});
async function blocksUsed(b: Bench, budget = 1): Promise<void> {
  await b.live.codex.check();
  assert.ok(b.live.codex.view().reason!.includes(`All ${budget} authorized call(s) are used`));
  const r = startLive(b, 'q', CODEX);
  assert.equal(r.ok === false && r.code, 'live_not_ready');
}

test('LV-57 journal entries from before Codex count as Claude launches only', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-old', { codex: 'home' });
  const a = appOn(w, BOTH);
  assert.equal((await askLive(a)).run.status, 'completed');
  await a.close();
  fs.writeFileSync(w.journal, fs.readFileSync(w.journal, 'utf8').replace(',"provider":"claude"', ''));
  const b = appOn(w, BOTH);
  await b.live.claude.check();
  await b.live.codex.check();
  assert.deepEqual([b.live.claude.view().callsUsed, b.live.codex.view().callsUsed], [1, 0]);
  await b.close();
});

test('LV-58 readiness is separate: checking one provider says nothing about the other; both checks may be requested together', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-switch', { codex: 'home' });
  const b = appOn(w, BOTH);
  await b.live.claude.check();
  assert.match(b.live.codex.view().reason!, /Check readiness/);
  assert.equal(startLive(b, 'q', CODEX).ok, false);
  await Promise.all([b.live.claude.check(), b.live.codex.check()]);
  assert.deepEqual([b.live.claude.view().ready, b.live.codex.view().ready], [true, true]);
  // A text approved for Claude is not approved for Codex: the exact text names who is asked.
  const forClaude = b.coord.previewStart({ channelId: b.channelId, mode: 'ask', provider: 'claude', question: 'one', contextMessageIds: [], execution: 'live' });
  const wrong = startLive(b, 'one', { ...CODEX, confirmedInputSha256: forClaude.ok && forClaude.inputSha256 });
  assert.equal(wrong.ok === false && wrong.code, 'confirmation_mismatch');
  // One discussion at a time, whoever answers.
  w.plan.provider = 'codex';
  w.plan.scenario = 'slow-success';
  w.plan.delayMs = 400;
  const first = startLive(b, 'one', CODEX);
  assert.ok(first.ok);
  const second = startLive(b, 'two');
  assert.equal(second.ok === false && second.code, 'run_active');
  await b.coord.quiesce();
  assert.equal(outcome(b, first.runId!).run.status, 'completed');
  assert.equal(b.live.claude.view().ready, true, 'a Codex attempt does not use up the Claude check');
  assert.equal(w.launches().length, 1);
  await b.close();
});

test('LV-59 Stop, time limit and unresolved processes work for Codex; what cannot be accounted for blocks both', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-stop', { codex: 'home' });
  Object.assign(w.plan, { provider: 'codex', scenario: 'slow-success', delayMs: 30_000 });
  const b = appOn(w, BOTH);
  await b.live.codex.check();
  const r = startLive(b, 'q', CODEX);
  assert.ok(r.ok);
  await until(() => w.launches().length === 1);
  b.coord.execute({ kind: 'stop-run', actor: 'human', runId: r.runId! });
  await b.coord.quiesce();
  assert.equal(outcome(b, r.runId!).run.status, 'cancelled');
  assert.deepEqual(outcome(b, r.runId!).replies, []);
  await b.close();

  const t = appOn(w, { ...BOTH, policy: { providerTimeoutMs: 400 } });
  w.plan.scenario = 'hang';
  assert.equal((await askLive(t, undefined, 'codex')).attempt.outcome, 'timed_out');
  await t.close();

  const u = await liveWorld('cx-unresolved', { codex: 'home', launcherMode: 'skip-terminate' });
  Object.assign(u.plan, { provider: 'codex', scenario: 'slow-success', delayMs: 30_000 });
  const c = appOn(u, BOTH);
  await c.live.codex.check();
  const s = startLive(c, 'q', CODEX);
  assert.ok(s.ok);
  await until(() => u.launches().length === 1);
  c.coord.execute({ kind: 'stop-run', actor: 'human', runId: s.runId! });
  await c.coord.quiesce();
  await c.live.claude.check();
  await c.live.codex.check();
  for (const v of [c.live.claude.view(), c.live.codex.view()]) assert.equal(v.checks.find((x) => x.id === 'folders')!.state, 'blocked');
  assert.equal(folders(u).length, 1, 'the attempt folder is kept as evidence');
  await c.close();
});

test('LV-60 a replaced Codex program is never started, although the last answer said ready', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-replaced', { codex: 'home' });
  const b = appOn(w, BOTH);
  await b.live.codex.check();
  fs.appendFileSync(w.codexExe, 'changed');
  const r = startLive(b, 'q', CODEX);
  assert.ok(r.ok);
  await b.coord.quiesce();
  assert.equal(outcome(b, r.runId!).attempt.outcome, 'unavailable');
  assert.equal(w.launches().length, 0);
  await b.close();
});

test('LV-61 server: the check names one provider; one confirmed Codex question, sent twice, starts once', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-server', { codex: 'home' });
  Object.assign(w.plan, { provider: 'codex', reply: '<img src=x onerror=alert(1)> [x](javascript:alert(1))' });
  const app = await startApp({ live: (db) => service(w, db, BOTH) });
  try {
    const cid = await channel(app);
    const live = async () => ((await get(app, '/api/state')).json() as ApiAppState).live;
    for (const bad of [{}, { provider: 'xai' }, { provider: ['codex'] }, { provider: 'codex', x: 1 }, null]) assert.equal((await post(app, '/api/live/check', bad)).status, 400, JSON.stringify(bad));
    assert.equal((await post(app, '/api/live/check', { provider: 'codex' })).status, 200);
    for (let i = 0; i < 200 && !(await live()).codex.ready; i++) await new Promise((r) => setTimeout(r, 20));
    const s = await live();
    assert.deepEqual([s.codex.ready, s.claude.checkedAt], [true, null], 'only the chosen provider was checked');
    assert.deepEqual([s.codex.model, s.codex.reasoning], [CODEX_MODEL, 'low']);
    const start = { channelId: cid, mode: 'ask', provider: 'codex', question: 'Sharpen or replace?', contextMessageIds: [], execution: 'live' };
    const p = (await post(app, '/api/preview', start)).json();
    const go = { kind: 'start-run', ...start, requestId: rid(), confirmedInputSha256: p.inputSha256 };
    const results = await Promise.all([cmd(app, go), cmd(app, go), cmd(app, { ...go, requestId: rid() })]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    await app.coord.quiesce();
    assert.equal(w.launches().length, 1);
    const m = store.messages(app.db, cid);
    assert.deepEqual(m.map((x) => [x.author_kind, x.provider, x.simulated]), [['human', null, 0], ['agent', 'codex', 0]]);
    const text = JSON.stringify(await live());
    assert.ok(!text.includes(w.x.w.root) && !text.includes(w.codexSha256));
  } finally {
    await app.close();
  }
});

test('LV-63 the repository\'s own Codex values: 13 launches over all time, across restarts and databases, then refused; Claude\'s count is untouched (012B, 014B)', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-repository-budget', { codex: 'home' });
  for (const f of ['auth.json', 'auth.json.lock', 'auth.lock']) fs.writeFileSync(path.join(w.codexHome, f), 'synthetic');
  for (const d of ['log', 'tmp']) fs.mkdirSync(path.join(w.codexHome, d));
  const own = { hooks: { authorization: LIVE_AUTHORIZATION, codexAuthorization: CODEX_LIVE_AUTHORIZATION } };
  for (let used = 0; used < 13; used++) {
    const b = appOn(w, own); // a new start with a new, empty database: only the attempt journal remembers
    await b.live.codex.check();
    assert.equal(b.live.codex.view().callsUsed, used);
    const r = await askLive(b, undefined, 'codex');
    assert.equal(r.run.status, 'completed', String(r.attempt.ineligible_reason));
    assert.equal(r.attempt.reported_model, 'gpt-6.2-sol (requested; Codex does not report the model)');
    await b.close();
  }
  const last = appOn(w, own);
  await blocksUsed(last, 13);
  await last.live.claude.check();
  assert.deepEqual([last.live.claude.view().callsUsed, last.live.claude.view().callBudget, last.live.claude.view().ready], [0, 13, true]);
  await last.close();
  assert.equal(w.launches().length, 13);
  for (const l of w.launches()) assert.deepEqual(l.args, [...codexArguments('gpt-6.2-sol')]);
});

test('LV-64 with the repository\'s own approvals any other Codex executable is blocked and nothing is opened (012B)', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-repository-identity', { codex: 'home' });
  await blocks(w, 'executable', { hooks: { codexAuthorization: CODEX_LIVE_AUTHORIZATION, approvedIdentities: APPROVED_EXECUTABLE_IDENTITIES } });
  assert.equal(fs.existsSync(w.journal), false);
});

test('LV-65 the checklist and the headline name the same number of calls left, also right after an attempt (A-052-02)', { skip: SKIP }, async () => {
  const w = await liveWorld('cx-budget-line', { codex: 'home' });
  const b = appOn(w, { hooks: { codexAuthorization: { ...CODEX_AUTHORIZED, callBudget: 2 } } });
  const line = (p: 'claude' | 'codex'): string => b.live[p].view().checks.find((c) => c.id === 'budget')!.detail;
  assert.equal(line('codex'), '2 authorized; use not checked yet.');
  assert.equal((await askLive(b, undefined, 'codex')).run.status, 'completed');
  assert.deepEqual([b.live.codex.view().callsUsed, line('codex')], [1, '1 of 2 left.']);
  assert.deepEqual([b.live.claude.view().callsUsed, line('claude')], [0, '5 of 5 left.']);
  assert.match(b.live.codex.view().reason!, /Check readiness/, 'a new check is still needed');
  assert.equal((await askLive(b, undefined, 'codex')).run.status, 'completed');
  assert.equal(line('codex'), 'All 2 authorized call(s) are used.');
  assert.equal(b.live.codex.view().ready, false);
  assert.equal(w.launches().length, 2);
  await b.close();
});

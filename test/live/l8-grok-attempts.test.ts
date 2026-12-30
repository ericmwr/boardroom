/** Live suite, part 8 (Assignment 013A): live Grok end to end with a simulated Grok Build, and all three providers side by side. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../../src/app/db.ts';
import { store } from '../../src/app/store.ts';
import { grokArguments } from '../../src/live/grok-arguments.ts';
import { GROK_SIGN_IN_PAGE } from '../../src/live/home-config.ts';
import { LIVE_PROVIDERS } from '../../src/live/profile.ts';
import { CODEX_LIVE_AUTHORIZATION, GROK_LIVE_AUTHORIZATION, LIVE_AUTHORIZATION, type LiveAuthorization } from '../../src/live/policy.ts';
import type { ApiAppState } from '../../src/server/api-types.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { ATTEMPTS } from '../attempts/support.ts';
import { probeResult, snapshotTree, tempDir } from '../readiness/helpers.ts';
import { channel, cmd, get, post, rid, startApp } from '../web/helpers.ts';
import { UNDECIDED } from './council-support.ts';
import { appOn, askLive, AUTHORIZED, type Bench, CODEX_AUTHORIZED, GROK_AUTHORIZED, GROK_MODEL, liveWorld, type LiveWorld, MODEL, outcome, PARTS_HOST, partsRoot, recordParts, service, SKIP, startLive } from './support.ts';

const ALL = { hooks: { codexAuthorization: CODEX_AUTHORIZED, grokAuthorization: GROK_AUTHORIZED } };
const THREE = { codex: 'home', grok: 'parts' } as const;
const GROK = { provider: 'grok' };
const check = (b: Bench, id: string) => b.live.grok.gate.status().checks.find((c) => c.id === id)!;
const folders = (w: LiveWorld): string[] => fs.readdirSync(w.host(ATTEMPTS));
const until = async (f: () => boolean, ms = 8000): Promise<void> => {
  for (const t = Date.now(); !f(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() - t > ms) throw new Error('timed out waiting');
};

/** Grok must be refused at exactly this line, and nothing may start. */
async function blocks(w: LiveWorld, id: string, o: Parameters<typeof appOn>[1] = ALL, says?: RegExp): Promise<void> {
  const b = appOn(w, o);
  await b.live.grok.check();
  assert.notEqual(check(b, id).state, 'ok', id);
  if (says !== undefined) assert.match(check(b, id).detail, says);
  const r = startLive(b, 'q', GROK);
  assert.equal(r.ok === false && r.code, 'live_not_ready', id);
  assert.equal(w.launches().length, 0);
  await b.close();
}

test('LV-73 a successful Grok answer: exact arguments, input and environment; private folder used and removed; no reasoning kept', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-ok', { grok: 'parts' });
  const b = appOn(w, ALL);
  const q = '/help Rent or buy? "quotes" & | > %PATH% $(whoami) `id` --yolo\nsecond line';
  const p = b.coord.previewStart({ channelId: b.channelId, mode: 'ask', provider: 'grok', question: q, contextMessageIds: [], execution: 'live' });
  const r = await askLive(b, q, 'grok');
  assert.equal(r.run.status, 'completed', String(r.attempt.ineligible_reason));
  assert.equal(r.run.ask_provider, 'grok');
  assert.equal(r.attempt.reported_model, GROK_MODEL);
  assert.deepEqual(r.replies.map((m) => [m.provider, m.text, m.simulated]), [['grok', 'SYNTHETIC GROK ANSWER: rent before you buy.', 0]]);
  const [l, ...more] = w.launches();
  assert.equal(more.length, 0, 'exactly one launch');
  assert.deepEqual(l!.args, [...grokArguments(GROK_MODEL)]);
  assert.equal(l!.stdin, p.ok && p.firstTurnInput, 'exactly the approved text');
  assert.doesNotMatch(l!.stdin, /^\//, 'a question can never be read as a command of the program');
  assert.deepEqual([l!.home, l!.parts], [w.grokHome, path.join(w.grokHome, 'runtime')]);
  assert.match(path.basename(l!.cwd), /^a-/);
  assert.ok(l!.temp!.startsWith(l!.cwd));
  assert.ok(!l!.envNames.some((n) => /XAI|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE|TOKEN|KEY|PROGRAMDATA/i.test(n)), l!.envNames.join());
  assert.deepEqual(folders(w), []);
  const file = path.join(tempDir('live-db'), 'all.sqlite');
  b.db.exec(`VACUUM INTO '${file}'`);
  assert.ok(!fs.readFileSync(file).includes('HIDDEN-REASONING-SENTINEL') && !fs.readFileSync(w.journal, 'utf8').includes('HIDDEN-REASONING-SENTINEL'));
  await b.close();
});

for (const [scenario, outcomeName, note] of [
  ['malformed', 'invalid_response', /\(output-malformed\)/],
  ['truncated', 'invalid_response', /\(turn-not-completed\)/],
  ['oversized', 'invalid_response', /too large/],
  ['tool', 'invalid_response', /Grok asked to use a tool.*\(tool-requested\)/],
  ['tools-offered', 'invalid_response', /not allowed here.*\(tools-offered\)/],
  ['api-key', 'invalid_response', /did not use your subscription sign-in.*\(sign-in-not-subscription\)/],
  ['other-model', 'invalid_response', /\(model-mixed\)/],
  ['contradictory', 'invalid_response', /\(completion-contradictory\)/],
  ['answer-refused', 'invalid_response', /did not report one complete answer.*\(completion-contradictory\)/],
  ['answer-cut-off', 'invalid_response', /did not report one complete answer.*\(completion-contradictory\)/],
  ['not-signed-in', 'login_required', /not signed in/],
  ['login', 'login_required', /not signed in/],
  ['quota', 'quota_reached', /usage limit is reached\. Nothing else was tried/],
  ['restricted', 'unknown_failure', /plan or workspace may not use this.*buys nothing.*\(subscription-restricted\)/],
  ['unsupported-model', 'unknown_failure', /approved model is not available.*\(model-unavailable\)/],
  ['api-error', 'unknown_failure', /busy or limited.*\(provider-busy\)/],
  ['refusal', 'refusal', /Grok declined/],
  ['crash', 'unknown_failure', /Grok Build reported an error/],
  ['adds-configuration', 'integrity_failed', /Grok answered, but .*withheld.*provider folder also changed/],
  ['other-sign-in-page', 'integrity_failed', /no longer has the reviewed form/],
  ['changes-settings', 'integrity_failed', /own Grok settings were changed during the attempt/],
  ['changes-parts', 'integrity_failed', /Further Grok program files changed/],
] as const) {
  test(`LV-74 Grok ${scenario}: ends as ${outcomeName}, once, without a message or a retry`, { skip: SKIP }, async () => {
    const w = await liveWorld(`gk-${scenario}`, { grok: 'parts' });
    w.plan.scenario = scenario;
    const b = appOn(w, ALL);
    const r = await askLive(b, undefined, 'grok');
    assert.equal(r.attempt.outcome, outcomeName, String(r.attempt.ineligible_reason));
    assert.match(String(r.attempt.ineligible_reason), note);
    assert.doesNotMatch(String(r.attempt.ineligible_reason), /Claude|Codex|XAI_API_KEY|grok login|Unify/, 'Grok is named, its own message is not shown');
    assert.deepEqual([r.attempt.eligible, r.attempt.reply_text, r.run.status], [0, null, 'incomplete']);
    assert.deepEqual(r.replies, []);
    assert.equal(w.launches().length, 1, 'no retry');
    await b.close();
  });
}

test('LV-75 Grok may maintain its own files; the next check still passes', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-own', { grok: 'parts' });
  w.plan.scenario = 'own-files';
  const b = appOn(w, ALL);
  for (let i = 0; i < 2; i++) assert.equal((await askLive(b, undefined, 'grok')).run.status, 'completed');
  await b.close();
});

test('LV-76 every single missing or invalid Grok authorization keeps only Grok off; Claude and Codex still answer', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-each', THREE);
  for (const [id, over] of [
    ['budget', { callBudget: 0 }], ['budget', { callBudget: '5' }], ['isolation', { nativeIsolationRecord: null }], ['signin', { signInConfirmed: false }], ['signin', { signInConfirmed: 'yes' }],
    ['model', { model: null }], ['model', { model: MODEL }], ['model', { model: 'grok-0.1-test-fast' }],
  ] as const) await blocks(w, id, { hooks: { grokAuthorization: { ...GROK_AUTHORIZED, ...over } as unknown as LiveAuthorization } });
  await blocks(w, 'identity', { hooks: { ...ALL.hooks, approvedIdentities: w.hooks.approvedIdentities!.filter((a) => a.provider !== 'grok') } });
  await blocks(w, 'identity', { hooks: { ...ALL.hooks, approvedIdentities: APPROVED_EXECUTABLE_IDENTITIES.filter((a) => a.provider !== 'grok') } });
  assert.equal(fs.existsSync(w.journal), false);
  const b = appOn(w, { hooks: { codexAuthorization: CODEX_AUTHORIZED } }); // nothing authorized for Grok
  await b.live.grok.check();
  assert.deepEqual(['signin', 'model', 'budget'].map((x) => check(b, x).state), ['missing', 'missing', 'missing']);
  assert.equal((await askLive(b)).run.status, 'completed');
  assert.equal((await askLive(b, undefined, 'codex')).run.status, 'completed');
  await b.close();
});

test('LV-77 unapproved or unsigned Grok, unpacked programs, billing names, Cursor settings, added files: each blocks Grok only', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-blocks', THREE);
  await blocks(w, 'executable', { hooks: { ...ALL.hooks, approvedIdentities: w.hooks.approvedIdentities!.map((a) => (a.provider === 'grok' ? { ...a, sha256: '0'.repeat(64) } : a)) } });
  await blocks(w, 'executable', { hooks: { ...ALL.hooks, programParts: {} } }, /has not been reviewed/);
  const good = w.grokAnswer.value;
  w.grokAnswer.value = probeResult({ signatureStatus: 'NotSigned' });
  await blocks(w, 'executable');
  w.grokAnswer.value = { ...good, signerSubject: 'CN="OpenAI OpCo, LLC", O="OpenAI OpCo, LLC"' };
  await blocks(w, 'executable');
  w.grokAnswer.value = good;
  const part = path.join(partsRoot(w.grokHome), 'host-dist', 'bin', 'host.cjs');
  const content = fs.readFileSync(part);
  fs.appendFileSync(part, 'x');
  await blocks(w, 'executable', ALL, /differ from the reviewed version/);
  fs.writeFileSync(part, content);
  await blocks(w, 'executable', ALL, /own list of them does not fit/);
  recordParts(w.grokHome);
  const second = path.join(w.grokHome, 'runtime', PARTS_HOST.replace('SYNTHETIC-PC', 'OTHER-PC'));
  fs.writeFileSync(second, '');
  await blocks(w, 'executable', ALL, /something else than the one reviewed copy/);
  fs.unlinkSync(second);
  const env = w.x.w.env;
  const others = async (ready: boolean[]): Promise<void> => {
    const b = appOn(w, ALL);
    for (const p of LIVE_PROVIDERS) await b.live[p].check();
    assert.deepEqual(LIVE_PROVIDERS.map((p) => b.live[p].view().ready), ready);
    assert.ok(!JSON.stringify(b.live.view()).includes('SENTINEL'));
    await b.close();
  };
  for (const name of ['XAI_API_KEY', 'GROK_CODE_XAI_API_KEY', 'CURSOR_API_KEY']) {
    env[name] = 'SENTINEL-never-shown';
    await blocks(w, 'billing');
    await others([true, true, false]);
    delete env[name];
  }
  env.ANTHROPIC_API_KEY = 'x';
  env.OPENAI_API_KEY = 'x';
  await others([false, false, true]);
  delete env.ANTHROPIC_API_KEY;
  delete env.OPENAI_API_KEY;
  const system = path.join(env.PROGRAMDATA!, 'Cursor');
  fs.mkdirSync(system);
  await blocks(w, 'overrides');
  await others([true, true, false]);
  fs.rmdirSync(system);
  fs.mkdirSync(path.join(env.USERPROFILE!, '.cursor'));
  fs.writeFileSync(path.join(env.USERPROFILE!, '.cursor', 'hooks.json'), '{}');
  await blocks(w, 'overrides');
  fs.unlinkSync(path.join(env.USERPROFILE!, '.cursor', 'hooks.json'));
  fs.writeFileSync(path.join(w.grokHome, 'AGENTS.md'), '');
  await blocks(w, 'config');
  await others([true, true, false]);
});

test('LV-78 without a Grok program, folder or unpacked programs Grok is refused; the two signed-in folders stay untouched', { skip: SKIP }, async () => {
  await blocks(await liveWorld('gk-none'), 'executable');
  await blocks(await liveWorld('gk-no-home', { grok: 'installed' }), 'home');
  const w = await liveWorld('gk-no-parts', { codex: 'home', grok: 'home' });
  await blocks(w, 'executable', ALL, /not in the dedicated Grok folder yet/);
  const before = [snapshotTree(w.home), snapshotTree(w.codexHome)];
  const b = appOn(w, ALL);
  assert.equal((await askLive(b)).run.status, 'completed');
  assert.equal((await askLive(b, undefined, 'codex')).run.status, 'completed');
  assert.deepEqual([snapshotTree(w.home), snapshotTree(w.codexHome)], before);
  await b.close();
});

test('LV-79 three budgets are separate and count over restarts and new databases', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-budget', THREE);
  const own = { hooks: { authorization: { ...AUTHORIZED, callBudget: 2 }, codexAuthorization: { ...CODEX_AUTHORIZED, callBudget: 2 }, grokAuthorization: { ...GROK_AUTHORIZED, callBudget: 1 } } };
  const used = (b: Bench): (number | null)[] => LIVE_PROVIDERS.map((p) => b.live[p].view().callsUsed);
  const a = appOn(w, own);
  for (const p of LIVE_PROVIDERS) assert.equal((await askLive(a, undefined, p)).run.status, 'completed', p);
  await a.close();
  const b = appOn(w, own); // a new, empty database: only the attempt journal remembers
  for (const p of LIVE_PROVIDERS) await b.live[p].check();
  assert.deepEqual(used(b), [1, 1, 1]);
  assert.match(b.live.grok.view().reason!, /All 1 authorized call\(s\) are used/);
  const r = startLive(b, 'q', GROK);
  assert.equal(r.ok === false && r.code, 'live_not_ready');
  for (const p of ['claude', 'codex'] as const) assert.equal((await askLive(b, undefined, p)).run.status, 'completed', 'the used-up Grok budget blocks nobody else');
  await b.close();
  assert.equal(w.launches().length, 5);
});

test('LV-80 switching provider needs its own check and its own approved text; one discussion at a time', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-switch', THREE);
  const b = appOn(w, ALL);
  await b.live.codex.check();
  assert.match(b.live.grok.view().reason!, /Check readiness/);
  assert.equal(startLive(b, 'one', GROK).ok, false);
  await Promise.all(LIVE_PROVIDERS.map((p) => b.live[p].check()));
  for (const p of ['claude', 'codex'] as const) {
    const other = b.coord.previewStart({ channelId: b.channelId, mode: 'ask', provider: p, question: 'one', contextMessageIds: [], execution: 'live' });
    const wrong = startLive(b, 'one', { ...GROK, confirmedInputSha256: other.ok && other.inputSha256 });
    assert.equal(wrong.ok === false && wrong.code, 'confirmation_mismatch', p);
  }
  Object.assign(w.plan, { provider: 'grok', scenario: 'slow-success', delayMs: 400 });
  assert.ok(startLive(b, 'one', GROK).ok);
  assert.equal(startLive(b, 'two').ok, false, 'one discussion at a time, whoever answers');
  await b.coord.quiesce();
  assert.equal(w.launches().length, 1);
  await b.close();
});

test('LV-81 Stop, time limit, unresolved processes and a failed cleanup work for Grok; what cannot be accounted for blocks all three', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-stop', { grok: 'parts' });
  Object.assign(w.plan, { provider: 'grok', scenario: 'slow-success', delayMs: 30_000 });
  const b = appOn(w, ALL);
  await b.live.grok.check();
  const r = startLive(b, 'q', GROK);
  assert.ok(r.ok);
  await until(() => w.launches().length === 1);
  b.coord.execute({ kind: 'stop-run', actor: 'human', runId: r.runId! });
  await b.coord.quiesce();
  assert.equal(outcome(b, r.runId!).run.status, 'cancelled');
  assert.deepEqual(outcome(b, r.runId!).replies, []);
  await b.close();
  const t = appOn(w, { ...ALL, policy: { providerTimeoutMs: 400 } });
  w.plan.scenario = 'hang';
  assert.equal((await askLive(t, undefined, 'grok')).attempt.outcome, 'timed_out');
  await t.close();

  const u = await liveWorld('gk-unresolved', { ...THREE, launcherMode: 'skip-terminate' });
  Object.assign(u.plan, { provider: 'grok', scenario: 'slow-success', delayMs: 30_000 });
  const c = appOn(u, ALL);
  await c.live.grok.check();
  const s = startLive(c, 'q', GROK);
  assert.ok(s.ok);
  await until(() => u.launches().length === 1);
  c.coord.execute({ kind: 'stop-run', actor: 'human', runId: s.runId! });
  await c.coord.quiesce();
  for (const p of LIVE_PROVIDERS) {
    await c.live[p].check();
    assert.equal(c.live[p].view().checks.find((x) => x.id === 'folders')!.state, 'blocked', p);
  }
  assert.equal(folders(u).length, 1, 'the attempt folder is kept as evidence');
  await c.close();

  const k = await liveWorld('gk-cleanup', { grok: 'parts' });
  const attempt = k.hooks.attempt!;
  const d = appOn(k, { hooks: { ...ALL.hooks, attempt: { ...attempt, fs: { ...attempt.fs!, rmdir: () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } } } } });
  const kept = await askLive(d, undefined, 'grok');
  assert.deepEqual([kept.run.status, folders(k).length], ['completed', 1], 'a folder that is only in use is recorded and kept for the next start (010B, class A); the accepted answer stays');
  await d.close();

  const x = await liveWorld('gk-hard-link', { grok: 'parts' });
  x.plan.scenario = 'hard-link';
  const e = appOn(x, ALL);
  const refused = await askLive(e, undefined, 'grok');
  assert.deepEqual([refused.run.status, refused.replies.length, folders(x).length], ['incomplete', 0, 1], 'a folder that may not be cleaned: no answer, and the folder is kept');
  await e.close();
});

test('LV-82 a Grok program or part replaced after the check is never started', { skip: SKIP }, async () => {
  for (const what of ['program', 'part'] as const) {
    const w = await liveWorld(`gk-replaced-${what}`, { grok: 'parts' });
    const b = appOn(w, ALL);
    await b.live.grok.check();
    fs.appendFileSync(what === 'program' ? w.grokExe : path.join(partsRoot(w.grokHome), 'node', 'bin', 'node.exe'), 'changed');
    const r = startLive(b, 'q', GROK);
    assert.ok(r.ok);
    await b.coord.quiesce();
    assert.equal(outcome(b, r.runId!).attempt.outcome, 'unavailable', what);
    assert.equal(w.launches().length, 0);
    await b.close();
  }
});

test('LV-83 server: one confirmed Grok question, sent twice, starts once; hostile text stays text', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-server', { grok: 'parts' });
  Object.assign(w.plan, { provider: 'grok', reply: '<img src=x onerror=alert(1)> [x](javascript:alert(1))' });
  const app = await startApp({ live: (db) => service(w, db, ALL) });
  try {
    const cid = await channel(app);
    const live = async () => ((await get(app, '/api/state')).json() as ApiAppState).live;
    for (const bad of [{ provider: 'xai' }, { provider: ['grok'] }, { provider: 'grok', x: 1 }]) assert.equal((await post(app, '/api/live/check', bad)).status, 400, JSON.stringify(bad));
    assert.equal((await post(app, '/api/live/check', GROK)).status, 200);
    for (let i = 0; i < 200 && !(await live()).grok.ready; i++) await new Promise((r) => setTimeout(r, 20));
    const s = await live();
    assert.deepEqual([s.grok.ready, s.claude.checkedAt, s.codex.checkedAt], [true, null, null], 'only the chosen provider was checked');
    assert.deepEqual([s.grok.model, s.grok.reasoning], [GROK_MODEL, 'low']);
    const start = { channelId: cid, mode: 'ask', provider: 'grok', question: 'Rent or buy?', contextMessageIds: [], execution: 'live' };
    const p = (await post(app, '/api/preview', start)).json();
    const go = { kind: 'start-run', ...start, requestId: rid(), confirmedInputSha256: p.inputSha256 };
    const results = await Promise.all([cmd(app, go), cmd(app, go), cmd(app, { ...go, requestId: rid() })]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    await app.coord.quiesce();
    assert.equal(w.launches().length, 1);
    assert.deepEqual(store.messages(app.db, cid).map((x) => [x.author_kind, x.provider, x.simulated]), [['human', null, 0], ['agent', 'grok', 0]]);
    const council = await cmd(app, { ...go, mode: 'council', provider: null, requestId: rid() });
    assert.equal(council.ok, false, 'Live Council stays off');
    const text = JSON.stringify(await live());
    assert.ok(!text.includes(w.x.w.root) && !text.includes(w.grokSha256));
  } finally {
    await app.close();
  }
});

test('LV-84 a database from before Grok keeps its live Claude and Codex history unchanged and then accepts a Grok question; a live Council with one attempt stays refused by the database', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-migration', THREE);
  const file = path.join(tempDir('live-db'), 'boardroom.sqlite');
  const all = (db: Bench['db'], table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
  const old = appOn(w, { ...ALL, dbFile: file });
  assert.equal((await askLive(old)).run.status, 'completed');
  assert.equal((await askLive(old, undefined, 'codex')).run.status, 'completed');
  // Back to the state of the previous version: only the last step differs.
  const { channelId } = old;
  const history = ['channels', 'runs', 'attempts', 'messages'].map((t) => all(old.db, t));
  await old.close();
  const back = openDatabase(file);
  back.exec("DROP TRIGGER runs_live_shape; CREATE TRIGGER runs_live_shape BEFORE INSERT ON runs WHEN NEW.execution = 'live' AND NEW.ask_provider NOT IN ('claude', 'codex') BEGIN SELECT RAISE(ABORT, 'before 013A'); END; DROP TRIGGER attempts_live_council_approved; DROP TRIGGER run_context_not_for_live_council; DROP TRIGGER council_approvals_end_with_run; DROP TABLE council_approvals; DROP TABLE live_approvals; DROP TRIGGER projects_not_while_investigated; DROP TABLE investigation_mark_searches; DROP TABLE investigation_deliveries; DROP TABLE investigation_calls; DROP TABLE investigations; DROP TABLE project_sending; DROP TABLE project_permissions; DROP TABLE project_channels; DROP TABLE project_sources; DROP TABLE projects; DELETE FROM schema_migrations WHERE version >= 5");
  back.close();

  const b = appOn(w, { ...ALL, dbFile: file, channelId });
  assert.deepEqual(['channels', 'runs', 'attempts', 'messages'].map((t) => all(b.db, t)), history);
  assert.equal((await askLive(b, undefined, 'grok')).run.status, 'completed');
  assert.throws(() => b.db.exec("INSERT INTO runs SELECT 'x', 'x', channel_id, 'ask', NULL, question_message_id, question, 'completed', NULL, 0, 6, 0, 1, turn_deadline_ms, run_deadline_at, created_at, ended_at, NULL, 'live' FROM runs LIMIT 1"), /one Ask to Claude, Codex or Grok/);
  await b.close();
});

/** The home as it is on Eric's PC after the sign-in, with synthetic contents (A-055-01). */
function signedIn(w: LiveWorld): void {
  for (const d of ['agent-host', 'docs', 'logs', 'memtrace']) fs.mkdirSync(path.join(w.grokHome, d));
  for (const f of ['auth.json', 'auth.json.commit.lock', 'auth.json.lock']) fs.writeFileSync(path.join(w.grokHome, f), 'synthetic');
  fs.writeFileSync(path.join(w.grokHome, 'managed_config.lock'), '');
  fs.writeFileSync(path.join(w.grokHome, 'sign-in-page.json'), GROK_SIGN_IN_PAGE);
}

test('LV-90 the repository\'s own values with the observed home: 13 Grok launches over all time, withheld and failed ones included, across restarts and databases; Claude and Codex keep their counts (013B, 014B)', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-repository-budget', THREE);
  signedIn(w);
  // The simulated Claude Code always names its own synthetic model.
  const own = { hooks: { authorization: { ...LIVE_AUTHORIZATION, model: MODEL }, codexAuthorization: CODEX_LIVE_AUTHORIZATION, grokAuthorization: GROK_LIVE_AUTHORIZATION } };
  const counts = async (b: Bench): Promise<(number | null)[][]> => {
    for (const p of LIVE_PROVIDERS) await b.live[p].check();
    return LIVE_PROVIDERS.map((p) => [b.live[p].view().callBudget, b.live[p].view().callsUsed]);
  };
  const before = appOn(w, own); // the position before the first Grok question: one Claude and one Codex launch
  for (const p of ['claude', 'codex'] as const) assert.equal((await askLive(before, undefined, p)).run.status, 'completed');
  assert.deepEqual(await counts(before), [[13, 1], [13, 1], [13, 0]]);
  assert.equal(before.live.grok.view().ready, true);
  await before.close();
  for (let used = 0; used < 13; used++) {
    const scenario = used === 1 ? 'contradictory' : used === 2 ? 'crash' : 'success';
    const status = scenario === 'success' ? 'completed' : 'incomplete';
    const b = appOn(w, own); // a new start with a new, empty database, as after extracting a new version
    assert.deepEqual(await counts(b), [[13, 1], [13, 1], [13, used]]);
    w.plan.scenario = scenario;
    const r = await askLive(b, undefined, 'grok');
    assert.equal(r.run.status, status, String(r.attempt.ineligible_reason));
    assert.equal(r.replies.length, status === 'completed' ? 1 : 0);
    if (status === 'completed') assert.equal(r.attempt.reported_model, 'grok-4.7');
    await b.close();
  }
  const last = appOn(w, own);
  assert.deepEqual(await counts(last), [[13, 1], [13, 1], [13, 13]]);
  assert.match(last.live.grok.view().reason!, /All 13 authorized call\(s\) are used/);
  const r = startLive(last, 'q', GROK);
  assert.equal(r.ok === false && r.code, 'live_not_ready');
  assert.deepEqual([last.live.claude.view().ready, last.live.codex.view().ready], [true, true]);
  await last.close();
  assert.equal(w.launches().length, 15);
  for (const l of w.launches().slice(2)) assert.deepEqual(l.args, [...grokArguments('grok-4.7')]);
});

test('LV-91 with the repository\'s own approvals any other Grok executable is blocked and nothing is opened; a changed form of an observed entry blocks Grok only (013B)', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-repository-identity', THREE);
  signedIn(w);
  await blocks(w, 'executable', { hooks: { ...ALL.hooks, grokAuthorization: GROK_LIVE_AUTHORIZATION, approvedIdentities: APPROVED_EXECUTABLE_IDENTITIES } }, /not the approved version/);
  assert.equal(fs.existsSync(w.journal), false);
  const lock = path.join(w.grokHome, 'managed_config.lock');
  fs.writeFileSync(lock, 'x');
  await blocks(w, 'config', ALL, /does not have the reviewed form/);
  fs.writeFileSync(lock, '');
  fs.writeFileSync(path.join(w.grokHome, 'managed_config.toml'), '');
  await blocks(w, 'config', ALL, /instruction or configuration entries/);
  const b = appOn(w, ALL);
  for (const p of LIVE_PROVIDERS) await b.live[p].check();
  assert.deepEqual(LIVE_PROVIDERS.map((p) => b.live[p].view().ready), [true, true, false]);
  await b.close();
});

test('LV-92 with all three providers approved a live Council without Eric\'s own decisions on it is refused before anything is recorded or started (013B)', { skip: SKIP }, async () => {
  const w = await liveWorld('gk-no-council', THREE);
  const b = appOn(w, { hooks: { ...ALL.hooks, councilAuthorization: UNDECIDED } });
  for (const p of LIVE_PROVIDERS) await b.live[p].check();
  for (const over of [{}, { provider: null }, { provider: 'grok' }]) {
    const start = { channelId: b.channelId, mode: 'council', ...over, question: 'q', contextMessageIds: [], execution: 'live' };
    const preview = b.coord.previewStart(start);
    assert.ok(!preview.ok || preview.blockers.some((x) => x.code === 'live_council_not_authorized'));
    const r = b.coord.execute({ kind: 'start-run', actor: 'human', requestId: rid(), ...start, confirmedInputSha256: '0'.repeat(64) });
    assert.equal(r.ok, false);
  }
  await b.coord.quiesce();
  assert.equal((b.db.prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number }).n, 0);
  assert.equal(w.launches().length, 0);
  await b.close();
});

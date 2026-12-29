/** Live suite, part 4 (Assignment 011A): commands, stored rules and the local server. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Coordinator } from '../../src/app/coordinator.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import type { ApiAppState, ApiChannelView } from '../../src/server/api-types.ts';
import { channel, cmd, get, post, raw, rid, startApp, stream } from '../web/helpers.ts';
import { UNDECIDED } from './council-support.ts';
import { appOn, askLive, liveWorld, service, SKIP, startLive } from './support.ts';

test('LV-30 live is one Ask to one provider, never an unapproved Council, an unknown provider or shared history', { skip: SKIP }, async () => {
  const w = await liveWorld('shape');
  const b = appOn(w, { hooks: { councilAuthorization: UNDECIDED } });
  await b.live.claude.check();
  const code = (r: ReturnType<typeof startLive>): string | undefined => (r.ok ? 'ok' : r.code);
  const council = b.coord.execute({ kind: 'start-run', actor: 'human', requestId: rid(), channelId: b.channelId, mode: 'council', question: 'q', contextMessageIds: [], execution: 'live', confirmedInputSha256: '0'.repeat(64) });
  assert.equal(code(council), 'live_council_not_authorized');
  for (const provider of ['codex', 'grok']) assert.equal(code(startLive(b, 'q', { provider })), 'live_not_ready', 'known, but nothing is authorized for it');
  const note = b.coord.execute({ kind: 'post-message', actor: 'human', requestId: rid(), channelId: b.channelId, text: 'earlier' });
  assert.ok(note.ok);
  const id = store.messages(b.db, b.channelId)[0]!.id;
  assert.equal(code(startLive(b, 'q', { contextMessageIds: [id] })), 'live_no_history');
  assert.equal(w.launches().length, 0);
  await b.close();
});

test('LV-31 a live start needs the approval of exactly the text that is sent', { skip: SKIP }, async () => {
  const w = await liveWorld('approval');
  const b = appOn(w);
  await b.live.claude.check();
  const code = (r: ReturnType<typeof startLive>): string | undefined => (r.ok ? 'ok' : r.code);
  assert.equal(code(startLive(b, 'q', { confirmedInputSha256: undefined })), 'confirmation_missing');
  assert.equal(code(startLive(b, 'q', { question: 'something else' })), 'confirmation_mismatch');
  assert.equal(code(startLive(b, 'q', { actor: 'agent' })), 'forged_actor');
  assert.equal(w.launches().length, 0);
  await b.close();
});

test('LV-32 a live reply cannot be stored as simulated, nor a run change its kind; simulated runs work as before', { skip: SKIP }, async () => {
  const w = await liveWorld('stored');
  const b = appOn(w);
  const r = await askLive(b);
  assert.throws(() => b.db.prepare("UPDATE runs SET execution = 'simulated' WHERE id = ?").run(r.run.id));
  const s = b.coord.execute({ kind: 'start-run', actor: 'human', requestId: rid(), channelId: b.channelId, mode: 'council', question: 'simulated?', contextMessageIds: [] });
  assert.ok(s.ok);
  await b.coord.quiesce();
  assert.equal(store.run(b.db, s.runId!)!.status, 'completed');
  assert.equal(store.messages(b.db, b.channelId).filter((m) => m.run_id === s.runId && m.author_kind !== 'human' && m.simulated === 1).length, 6);
  assert.equal(w.launches().length, 1);
  await b.close();
});

test('LV-33 the coordinator refuses a real adapter in a simulated place and a simulated one as live', { skip: SKIP }, async () => {
  const w = await liveWorld('adapters');
  const b = appOn(w);
  const sim = simulatedAdapters(newSimulationControl({ delayMs: 0 }));
  assert.throws(() => new Coordinator({ db: b.db, adapters: { ...sim, claude: b.live.claude.option.adapter } }), /not simulated/);
  assert.throws(() => new Coordinator({ db: b.db, adapters: sim, live: { claude: { ...b.live.claude.option, adapter: sim.claude } } }), /real adapter of its own provider/);
  assert.throws(() => new Coordinator({ db: b.db, adapters: sim, live: { codex: b.live.claude.option } }), /real adapter of its own provider/, 'Claude can never answer in the place of Codex');
  await b.close();
});

test('LV-34 server: without live configuration the check and every live start are refused', async () => {
  const app = await startApp();
  try {
    const cid = await channel(app);
    const s = (await get(app, '/api/state')).json() as ApiAppState;
    assert.equal(s.live.claude.configured, false);
    assert.equal(s.live.claude.ready, false);
    assert.equal((await post(app, '/api/live/check', { provider: 'claude' })).status, 409);
    const r = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: cid, mode: 'ask', provider: 'claude', question: 'q', contextMessageIds: [], execution: 'live', confirmedInputSha256: '0'.repeat(64) });
    assert.equal(r.code, 'live_unavailable');
  } finally {
    await app.close();
  }
});

test('LV-35 server: check, preview, one confirmed question, two tabs, double submission, refresh', { skip: SKIP }, async () => {
  const w = await liveWorld('server');
  w.plan.scenario = 'slow-success';
  w.plan.delayMs = 300;
  const app = await startApp({ live: (db) => service(w, db) });
  try {
    const cid = await channel(app);
    const tab = await stream(app);
    const live = async () => ((await get(app, '/api/state')).json() as ApiAppState).live.claude;
    assert.equal((await live()).ready, false);
    // The check needs the same protections as a command.
    assert.equal((await raw(app.port, { method: 'POST', path: '/api/live/check', body: '{"provider":"claude"}', headers: { cookie: app.cookie, 'content-type': 'application/json', origin: 'http://evil.example' } })).status, 403);
    assert.equal((await get(app, '/api/live/check')).status, 404);
    assert.equal((await live()).checkedAt, null, 'neither of them checked anything');
    assert.equal((await post(app, '/api/live/check', { provider: 'claude' })).status, 200);
    for (let i = 0; i < 200 && !(await live()).ready; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal((await live()).ready, true);

    const start = { channelId: cid, mode: 'ask', provider: 'claude', question: 'Should we buy a sprayer?', contextMessageIds: [], execution: 'live' };
    const p = (await post(app, '/api/preview', start)).json();
    assert.equal(p.ok, true);
    assert.equal(w.launches().length, 0, 'a preview starts nothing');
    const requestId = rid();
    const go = { kind: 'start-run', ...start, requestId, confirmedInputSha256: p.inputSha256 };
    const [a, b, c] = await Promise.all([cmd(app, go), cmd(app, go), cmd(app, { ...go, requestId: rid() })]);
    assert.equal([a, b, c].filter((r) => r.ok).length, 1, 'one start, whatever the tabs send');
    assert.equal((await post(app, '/api/live/check', { provider: 'claude' })).json().code, 'run_active');
    await app.coord.quiesce();
    const v = (await get(app, `/api/channels/${cid}`)).json() as ApiChannelView;
    assert.equal(v.runs.length, 1);
    assert.equal(v.runs[0]!.execution, 'live');
    assert.equal(v.runs[0]!.status, 'completed');
    assert.equal(v.runs[0]!.attempts[0]!.reportedModel, 'claude-test-model-1');
    assert.deepEqual(v.messages.map((m) => [m.authorKind, m.simulated]), [['human', false], ['agent', false]]);
    assert.equal(w.launches().length, 1);
    assert.ok(tab.events.length > 1, 'the open tab was told');
    const text = JSON.stringify([v, await live()]);
    assert.ok(!text.includes(w.x.w.root) && !text.includes(w.exeSha256), 'no path and no full hash reach the browser');
    tab.close();
  } finally {
    await app.close();
  }
});

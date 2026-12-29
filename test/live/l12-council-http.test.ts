/** The live Council through the browser's own interface: HTTP commands and the state both tabs read (Assignment 014A). Simulated programs only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApiAppState, ApiChannelView, ApiRun } from '../../src/server/api-types.ts';
import { type App, channel, cmd, get, post, rid, startApp, until } from '../web/helpers.ts';
import { ALLOWED, answer, UNDECIDED } from './council-support.ts';
import { liveWorld, service, SKIP } from './support.ts';

const state = async (app: App): Promise<ApiAppState> => (await get(app, '/api/state')).json();
const runOf = async (app: App, ch: string): Promise<ApiRun> => ((await get(app, `/api/channels/${ch}`)).json() as ApiChannelView).runs.at(-1)!;

async function untilRun(app: App, ch: string, pred: (r: ApiRun) => boolean): Promise<ApiRun> {
  for (let i = 0; i < 1000; i++) {
    const r = await runOf(app, ch);
    if (pred(r)) return r;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error('run state not reached');
}
const approve = (r: ApiRun, over: Record<string, unknown> = {}) => ({ kind: 'approve-turn', runId: r.id, approvalId: r.approval!.id, turn: r.approval!.turn, provider: r.approval!.speaker, confirmedInputSha256: r.approval!.sha256, ...over });

test('LC-23 without Eric\'s decisions the browser is told why there is no live Council, and a start is refused; as delivered all six are recorded, but unchecked providers still refuse it', { skip: SKIP }, async () => {
  const w = await liveWorld('lc-http-off', { codex: 'home', grok: 'parts' });
  const app = await startApp({ live: (db) => service(w, db, { hooks: { councilAuthorization: UNDECIDED } }) });
  const ch = await channel(app);
  const c = (await state(app)).council;
  assert.equal(c.available, false);
  assert.deepEqual(c.decisions.map((d) => d.recorded), [false, false, false, false, false, false]);
  assert.ok(c.reasons.length > 0);
  const r = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'q', contextMessageIds: [], execution: 'live', confirmedInputSha256: 'a'.repeat(64) });
  assert.deepEqual([r.ok, r.code], [false, 'live_council_not_authorized']);
  assert.equal(w.launches().length, 0);
  await app.close();

  const { councilAuthorization: _, ...delivered } = ALLOWED;
  const now = await startApp({ live: (db) => service(w, db, { hooks: delivered }) });
  const d = (await state(now)).council;
  assert.deepEqual([d.available, d.decisions.map((x) => x.recorded)], [false, [true, true, true, true, true, true]]);
  const refused = await cmd(now, { kind: 'start-run', requestId: rid(), channelId: await channel(now), mode: 'council', question: 'q', contextMessageIds: [], execution: 'live', confirmedInputSha256: 'a'.repeat(64) });
  assert.deepEqual([refused.ok, refused.code], [false, 'live_not_ready']);
  assert.equal(w.launches().length, 0);
  await now.close();
});

test('LC-24 two tabs approve the same turn at the same moment: one launch; both tabs then see the next text', { skip: SKIP }, async () => {
  const w = await liveWorld('lc-http-two', { codex: 'home', grok: 'parts' });
  const app = await startApp({ live: (db) => service(w, db, { hooks: ALLOWED }) });
  app.coord.onEvent((e) => {
    if (e.type === 'attempt_dispatched') Object.assign(w.plan, { provider: e.data.speaker, scenario: 'success', reply: answer(e.data.turn as number) });
  });
  const ch = await channel(app);
  for (const p of ['codex', 'claude', 'grok']) assert.equal((await post(app, '/api/live/check', { provider: p })).status, 200);
  for (let i = 0; i < 1000 && !(await state(app)).council.available; i++) await new Promise((res) => setTimeout(res, 10));
  const c = (await state(app)).council;
  assert.deepEqual([c.available, c.reasons], [true, []]);
  assert.deepEqual(c.providers.map((p) => p.needed), [2, 2, 2]);
  const s = { channelId: ch, mode: 'council', question: 'Buy or rent?', contextMessageIds: [], execution: 'live' };
  const pv = (await post(app, '/api/preview', s)).json();
  assert.equal(pv.ok, true, JSON.stringify(pv));
  assert.equal((await cmd(app, { kind: 'start-run', requestId: rid(), ...s, confirmedInputSha256: pv.inputSha256 })).ok, true);
  const first = await untilRun(app, ch, (r) => r.phase === 'approval');
  assert.equal(w.launches().length, 0, 'starting sent nothing');
  assert.equal(first.approval!.shares.length, 0);
  assert.equal((await post(app, '/api/commands', { actor: 'human', ...approve(first) }, { 'x-boardroom-csrf': 'wrong' })).status, 403, 'an approval needs the same protection as every command');
  assert.equal((await cmd(app, approve(first, { confirmedInputSha256: 'b'.repeat(64) }))).ok, false);

  const two = await Promise.all([cmd(app, approve(first)), cmd(app, approve(first))]);
  assert.deepEqual(two.map((r) => r.ok).sort(), [false, true]);
  const second = await untilRun(app, ch, (r) => r.approval?.turn === 2);
  assert.equal(w.launches().length, 1);
  assert.equal((await cmd(app, approve(first))).ok, false, 'the old approval cannot be used again');
  assert.deepEqual((await state(app)).council.providers.map((p) => [p.provider, p.used, p.reserved]).sort(), [['claude', 0, 2], ['codex', 1, 1], ['grok', 0, 2]]);
  assert.equal((await cmd(app, { kind: 'stop-run', runId: second.id })).ok, true);
  assert.equal((await cmd(app, approve(second))).ok, false, 'not after Stop');
  await until(() => app.backgroundErrors.length === 0);
  assert.equal(w.launches().length, 1);
  await app.close();
});

/** IN-20 to IN-31 (Assignment 016D-1): the Reader over a real local connection: secret, host, origin, limits, order, ledger, withdrawal, end. */
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import test from 'node:test';
import { finish, ledger } from '../../src/investigation/records.ts';
import { brokenConnection, LIMIT_TEXT, READER_PATH, REFUSAL_REASONS } from '../../src/investigation/reader.ts';
import { openDatabase } from '../../src/app/db.ts';
import { raw, startApp } from '../web/helpers.ts';
import { bench, FILES, given, request, sha, storeOf } from './support.ts';

const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
const CALL = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'project_overview', arguments: {} } });

test('IN-20 the handshake offers tools only; every use is recorded with what was given and confirmed afterwards', async () => {
  const b = await bench();
  assert.equal(((await b.rpc('server/discover')).json!.error as { code: number }).code, -32601);
  const init = (await b.rpc('initialize', { protocolVersion: '2025-06-18' })).json!.result as Record<string, unknown>;
  assert.equal(init.protocolVersion, '2025-06-18');
  assert.deepEqual(init.capabilities, { tools: {} });
  assert.equal(((await b.rpc('initialize', { protocolVersion: '2099-01-01' })).json!.result as Record<string, unknown>).protocolVersion, '2025-11-25');
  assert.equal(((await b.rpc('tools/list')).json!.result as { tools: unknown[] }).tools.length, 5);
  for (const m of ['resources/list', 'prompts/list', 'completion/complete', 'logging/setLevel']) assert.ok((await b.rpc(m)).json!.error, m);
  assert.equal(ledger(b.db, b.id).length, 0, 'the handshake is no use of a tool');
  const r = await b.call('read_lines', { path: 'src/oven.ts', first_line: 1, last_line: 2 });
  await settled();
  const [c] = ledger(b.db, b.id);
  assert.equal(c!.contentSha256, sha(r.text));
  assert.equal(c!.bytes, Buffer.byteLength(r.text));
  assert.deepEqual(c!.places, [['src/oven.ts', 1, 2]]);
  assert.equal(c!.arguments, '{"first_line":1,"last_line":2,"path":"src/oven.ts"}');
  assert.notEqual(c!.deliveredAt, null);
  await b.close();
});

/** A connection of its own that stays open. */
async function line(b: Awaited<ReturnType<typeof bench>>, text: string): Promise<net.Socket> {
  const s = net.connect(Number(new URL(b.reader.url).port), '127.0.0.1').on('error', () => undefined);
  await new Promise<void>((r) => s.once('connect', () => r()));
  s.write(text);
  await settled();
  return s;
}
const post = (b: Awaited<ReturnType<typeof bench>>, body: string, length = Buffer.byteLength(body)): string =>
  `POST ${READER_PATH} HTTP/1.1\r\nhost: ${new URL(b.reader.url).host}\r\nauthorization: Bearer ${b.secret}\r\ncontent-type: application/json\r\ncontent-length: ${length}\r\n\r\n${body}`;
const PING = '{"jsonrpc":"2.0","id":1,"method":"ping"}';
const sum = (b: Awaited<ReturnType<typeof bench>>): number => Object.values(b.reader.refusals).reduce((x, y) => x + y, 0);
/** As both official client libraries did against this Reader on 2026-12-31; `discover` as the newer one with automatic choice of the version. */
async function start(b: Awaited<ReturnType<typeof bench>>, discover = false): Promise<void> {
  const good = { authorization: `Bearer ${b.secret}` };
  if (discover) await b.rpc('server/discover');
  await b.rpc('initialize', { protocolVersion: '2025-11-25' });
  assert.equal((await request(b.reader.url, { body: '{"jsonrpc":"2.0","method":"notifications/initialized"}', headers: good })).status, 202);
  assert.equal((await request(b.reader.url, { method: 'GET', headers: good })).status, 405, 'the optional event stream is not offered');
  await b.rpc('tools/list');
}
const counted = (requests: number, refusedRequests: number, late = 0): object => ({ requests, refusedRequests, wrongSecrets: 0, late, answered: 0, refusedCalls: 0 });

test('IN-33 an ordinary start of the connection leaves one refused request; a request after the end is `late` and so was not the second one of X1 (A-100-01)', async () => {
  for (const discover of [false, true]) {
    const b = await bench();
    await start(b, discover);
    assert.deepEqual(b.reader.counts, counted(discover ? 5 : 4, 1));
    assert.deepEqual(b.reader.refusals, { 'event-stream': 1 });
    assert.equal((await b.call('read_lines', { path: 'README.md' })).isError, false, 'the refused stream prevents no use of a tool');
    b.reader.end();
    assert.equal((await b.rpc('tools/list')).status, 403);
    assert.equal(b.reader.counts.late, 1);
    assert.deepEqual(b.reader.refusals, { 'event-stream': 1, 'after-end': 1 });
    await b.close();
  }
});

test('IN-66 five requests, two refused, none late, no wrong secret (X1): several different orders give it, and only the reasons tell them apart (A-100-01)', async () => {
  const seen = new Set<string>();
  const good = (b: Awaited<ReturnType<typeof bench>>): Record<string, string> => ({ authorization: `Bearer ${b.secret}` });
  const orders: Record<string, (b: Awaited<ReturnType<typeof bench>>) => Promise<unknown>> = {
    'one more question about versions, and a connection cut when the program was ended': async (b) => {
      await start(b, true);
      const s = await line(b, ''); // open and idle, as a client keeps it
      b.reader.end();
      s.resetAndDestroy();
    },
    'the event stream asked for twice': async (b) => { await start(b); await request(b.reader.url, { method: 'GET', headers: good(b) }); },
    'the session given back': async (b) => { await start(b); await request(b.reader.url, { method: 'DELETE', headers: good(b) }); },
    'another address looked for': async (b) => { await start(b); await request(b.reader.url, { method: 'GET', path: '/.well-known/oauth-protected-resource', headers: good(b) }); },
    'an answer instead of a request': async (b) => { await start(b); await request(b.reader.url, { body: '{"jsonrpc":"2.0","id":1,"result":{}}', headers: good(b) }); },
  };
  for (const [name, f] of Object.entries(orders)) {
    const b = await bench();
    await f(b);
    await settled();
    assert.deepEqual(b.reader.counts, counted(5, 2), name);
    assert.equal(sum(b), 2, name);
    seen.add(JSON.stringify(b.reader.refusals));
    await b.close();
  }
  assert.equal(seen.size, Object.keys(orders).length, 'each order has its own reasons');
});

test('IN-67 a broken connection is counted under a fixed word, before and after the end, and nothing of it is kept (A-100-01)', async () => {
  const b = await bench();
  (await line(b, '')).resetAndDestroy();
  await settled();
  assert.deepEqual([b.reader.counts, b.reader.refusals], [counted(0, 1), { 'connection-reset': 1 }]);
  await line(b, 'private-words not http\r\n\r\n');
  assert.equal(b.reader.refusals['connection-malformed'], 1);
  // Cut in the middle of a request: that request and its connection both count, so it can not be the one unexplained refusal of X1.
  (await line(b, post(b, '{"private-words', 500))).resetAndDestroy();
  await settled();
  assert.deepEqual([b.reader.counts, b.reader.refusals], [counted(1, 4), { 'connection-reset': 2, 'connection-malformed': 1, 'broken-off': 1 }]);
  const s = await line(b, post(b, PING));
  b.reader.end();
  s.resetAndDestroy();
  await settled();
  assert.equal(b.reader.refusals['connection-reset-after-end'], 1);
  assert.equal(b.reader.counts.late, 0);
  assert.equal(sum(b), b.reader.counts.refusedRequests);
  assert.deepEqual(b.fatal, []);
  await b.close();
  for (const [code, word] of [['ECONNABORTED', 'connection-reset'], ['EPIPE', 'connection-reset'], ['ERR_HTTP_REQUEST_TIMEOUT', 'connection-timeout'], ['HPE_HEADER_OVERFLOW', 'connection-malformed'], ['EWHAT /private', 'connection-other'], [undefined, 'connection-other'], [7, 'connection-other']]) assert.equal(brokenConnection(code, false), word);
  assert.ok(REFUSAL_REASONS.every((r) => /^[a-z]+(?:-[a-z]+)*$/.test(r)));
});

test('IN-21 without the exact secret nothing is answered; the fifth wrong one ends the investigation', async () => {
  const b = await bench();
  const good = `Bearer ${b.secret}`;
  for (const h of ['', 'Bearer ', `Bearer ${b.secret}x`, b.secret]) {
    const r = await request(b.reader.url, { body: CALL, headers: { authorization: h } });
    assert.equal(r.status, 403);
    assert.equal(r.text, '');
  }
  assert.deepEqual(b.fatal, []);
  assert.equal((await request(b.reader.url, { body: CALL, headers: { authorization: good } })).status, 200, 'four wrong ones do not stop it');
  await request(b.reader.url, { body: CALL });
  await settled();
  assert.deepEqual(b.fatal, ['wrong-secret']);
  assert.equal((await request(b.reader.url, { body: CALL, headers: { authorization: good } })).status, 403, 'now the right one is useless too');
  assert.equal(b.reader.counts.wrongSecrets, 5);
  assert.deepEqual(b.reader.refusals, { 'wrong-secret': 5, 'after-end': 1 });
  assert.equal(ledger(b.db, b.id).length, 1);
  await b.close();
});

test('IN-22 the secret of an earlier or another investigation opens nothing', async () => {
  const a = await bench();
  const b = await bench();
  assert.equal((await b.rpc('tools/list', {}, { authorization: `Bearer ${a.secret}` })).status, 403);
  a.reader.end();
  assert.equal((await a.call('project_overview')).status, 403);
  assert.equal(a.reader.counts.late, 1);
  await a.close();
  await assert.rejects(a.call('project_overview'), /ECONNREFUSED/, 'the port is given back');
  await b.close();
});

test('IN-23 foreign host, origin, path, method, kind and form are refused; the listener is on 127.0.0.1 only', async () => {
  const b = await bench();
  const auth = { authorization: `Bearer ${b.secret}` };
  const status = async (o: Parameters<typeof request>[1]): Promise<number> => (await request(b.reader.url, { body: CALL, ...o, headers: { ...auth, ...o?.headers } })).status;
  assert.equal(await status({ headers: { host: 'example.com' } }), 403);
  assert.equal(await status({ headers: { host: `localhost:${new URL(b.reader.url).port}` } }), 403);
  assert.equal(await status({ headers: { origin: new URL(b.reader.url).origin } }), 403, 'no browser page, not even one from this address');
  assert.equal(await status({ path: '/' }), 404);
  assert.equal(await status({ path: `${READER_PATH}?x=1` }), 404);
  assert.equal(await status({ method: 'GET', body: undefined }), 405);
  assert.equal(await status({ method: 'DELETE', body: undefined }), 405);
  assert.equal(await status({ method: 'PUT' }), 405);
  assert.equal(await status({ headers: { 'content-type': 'text/plain' } }), 415);
  assert.equal(await status({ body: '{' }), 400);
  assert.equal(await status({ body: `[${CALL}]` }), 400);
  assert.equal(await status({ body: '{"jsonrpc":"2.0","id":{},"method":"ping"}' }), 400);
  assert.equal(await status({ body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { x: 'y'.repeat(70_000) } }) }), 413);
  const { port } = new URL(b.reader.url);
  const other = Object.values(os.networkInterfaces()).flat().find((a) => a !== undefined && a.family === 'IPv4' && !a.internal)?.address;
  if (other !== undefined) await assert.rejects(request(`http://${other}:${port}${READER_PATH}`, { body: CALL }), /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/);
  await new Promise<void>((r) => net.connect(Number(port), '127.0.0.1', function (this: net.Socket) {
    this.on('close', () => r()).on('error', () => undefined).end('not http\r\n\r\n');
  }));
  assert.deepEqual(b.reader.refusals, { 'other-address': 2, origin: 1, 'other-path': 2, 'event-stream': 1, 'session-end': 1, 'other-method': 1, 'content-type': 1, 'not-json': 1, 'message-form': 2, 'too-large': 1, 'connection-malformed': 1 });
  assert.equal(sum(b), b.reader.counts.refusedRequests);
  assert.equal(ledger(b.db, b.id).length, 0);
  assert.deepEqual(b.fatal, []);
  await b.close();
});

test('IN-24 the browser session opens no Reader, and the secret of the Reader opens no browser route', async () => {
  const b = await bench();
  const app = await startApp();
  assert.equal((await request(b.reader.url, { body: CALL, headers: { cookie: app.cookie, 'x-boardroom-csrf': app.session.csrf } })).status, 403);
  for (const p of ['/api/state', '/api/session']) assert.equal((await raw(app.port, { path: p, headers: { authorization: `Bearer ${b.secret}` } })).status, 401, p);
  assert.ok((await raw(app.port, { path: READER_PATH, method: 'POST', body: CALL, headers: { authorization: `Bearer ${b.secret}`, 'content-type': 'application/json' } })).status >= 401);
  await app.close();
  await b.close();
});

test('IN-25 uses that arrive together are answered one after the other, each with its own number', async () => {
  const b = await bench();
  const r = await Promise.all(Array.from({ length: 12 }, (_, i) => b.call('read_lines', { path: 'README.md', first_line: 1 + (i % 5) })));
  assert.ok(r.every((x) => x.isError === false));
  const l = ledger(b.db, b.id);
  assert.deepEqual(l.map((c) => c.number), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.deepEqual(l.map((c) => c.contentSha256).sort(), r.map((x) => sha(x.text)).sort());
  await b.close();
  // More than sixteen that wait: the investigation ends.
  const many = await bench({ clear: false });
  const all = Array.from({ length: 17 }, () => many.call('search_text', { text: 'a' }).catch(() => null));
  await settled();
  assert.deepEqual(many.fatal, ['too-many-calls']);
  await many.reader.close();
  assert.ok((await Promise.all(all)).every((x) => x === null || !x.text.includes('README')));
  assert.equal(ledger(many.db, many.id).length, 0);
  await many.close();
});

test('IN-26 steps: the last permitted one is answered, the next is refused with the fixed sentence, and eighty end it (BUD-2)', async () => {
  const b = await bench({ limits: { steps: 3 } });
  for (let i = 0; i < 3; i++) assert.equal((await b.call('report_gap', { missing: `x${i}` })).isError, false);
  assert.equal(b.reader.limitReached, false);
  const over = await b.call('read_lines', { path: 'README.md' });
  assert.deepEqual([over.isError, over.text], [true, LIMIT_TEXT]);
  assert.equal(b.reader.limitReached, true);
  for (let i = 5; i <= 80; i++) await b.call('report_gap', { missing: 'x' });
  await settled();
  assert.deepEqual(b.fatal, ['too-many-calls']);
  assert.equal(ledger(b.db, b.id).length, 80);
  await b.close();
  // Refused uses count as well.
  const w = await bench({ limits: { steps: 2 } });
  await w.call('no_such_tool');
  await w.call('read_lines', { path: 5 });
  assert.equal((await w.call('project_overview')).text, LIMIT_TEXT);
  assert.deepEqual(ledger(w.db, w.id).map((c) => c.refusal), ['unknown-tool', 'invalid-parameters', 'step-limit']);
  await w.close();
});

test('IN-27 text: exactly at the limit is given, one byte more is not, and nothing smaller slips through afterwards (BUD-2)', async () => {
  const probe = await bench();
  const size = Buffer.byteLength((await probe.call('read_lines', { path: 'src/oven.ts' })).text);
  await probe.close();
  for (const [limit, ok] of [[size * 2, true], [size * 2 - 1, false], [size * 2 + 1, true]] as const) {
    const b = await bench({ limits: { textBytes: limit } });
    assert.equal((await b.call('read_lines', { path: 'src/oven.ts' })).isError, false);
    const second = await b.call('read_lines', { path: 'src/oven.ts' });
    assert.equal(second.isError, !ok, String(limit));
    if (!ok) {
      assert.equal(second.text, LIMIT_TEXT);
      assert.equal((await b.call('report_gap', { missing: 'x' })).text, LIMIT_TEXT);
    }
    await b.close();
  }
});

test('IN-28 time: before the deadline an answer, at it an end without a row (BUD-2)', async () => {
  const b = await bench({ limits: { seconds: 60 } });
  b.clock.now += 59_999;
  assert.equal((await b.call('project_overview')).isError, false);
  b.clock.now += 1;
  const r = await b.call('project_overview');
  assert.equal(r.isError, true);
  assert.doesNotMatch(r.text, /README/);
  assert.deepEqual(b.fatal, ['time-limit']);
  assert.equal(ledger(b.db, b.id).length, 1);
  await b.close();
});

test('IN-29 permission withdrawn, project closed or snapshot changed between two uses: nothing more is given (PRM-3)', async () => {
  const w = await bench();
  assert.equal((await w.call('project_overview')).isError, false);
  given(w.db, w.project, 'claude', 'withdrawn');
  const r = await w.call('read_lines', { path: 'README.md' });
  assert.equal(r.isError, true);
  assert.doesNotMatch(r.text, /Bread/);
  await settled();
  assert.deepEqual(w.fatal, ['sending-withdrawn']);
  assert.equal(ledger(w.db, w.id)[1]!.refusal, 'sending-withdrawn');
  await w.close();

  const again = await bench();
  given(again.db, again.project, 'claude', 'withdrawn');
  given(again.db, again.project);
  await again.call('project_overview');
  assert.deepEqual(again.fatal, ['sending-withdrawn'], 'a new permission does not revive the approval that rested on the old one');
  await again.close();

  const s = await bench();
  const real = s.store.get.bind(s.store);
  s.store.get = (n) => ({ ...real(n)!, identity: 'f'.repeat(64) });
  assert.equal((await s.call('project_overview')).isError, true);
  assert.deepEqual(s.fatal, ['snapshot-damaged']);
  await s.close();
});

test('IN-30 a row that cannot be written releases nothing and ends the investigation (RDR-6)', async () => {
  const b = await bench();
  b.db.exec("CREATE TRIGGER fails BEFORE INSERT ON investigation_calls BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  const r = await b.call('read_lines', { path: 'README.md' });
  assert.equal(r.isError, true);
  assert.doesNotMatch(r.text, /Bread|disk full/);
  assert.deepEqual(b.fatal, ['ledger-failed']);
  assert.equal((await b.call('project_overview')).status, 403);
  await b.close();
  // Ended in the database by somebody else: the same.
  const e = await bench();
  finish(e.db, e.id, { outcome: 'interrupted', reason: null, limitReached: false, reportedModel: null, answer: null, evidence: null }, new Date());
  assert.doesNotMatch((await e.call('project_overview')).text, /README/);
  assert.deepEqual(e.fatal, ['investigation-ended']);
  await e.close();
});

test('IN-31 no text is given before the list of tools was checked; an end while a use waits gives nothing', async () => {
  const late = await bench({ clear: false, toolCheckMs: 60 });
  const r = await late.call('read_lines', { path: 'README.md' });
  assert.doesNotMatch(r.text, /Bread/);
  await settled();
  assert.deepEqual(late.fatal, ['tools-not-checked']);
  await late.close();

  const ok = await bench({ clear: false });
  const waiting = ok.call('read_lines', { path: 'README.md' });
  await settled();
  assert.equal(ledger(ok.db, ok.id).length, 0);
  ok.reader.clear();
  assert.match((await waiting).text, /Bread/);
  await ok.close();

  const stop = await bench({ clear: false });
  const w = stop.call('read_lines', { path: 'README.md' });
  await settled();
  stop.reader.end();
  assert.doesNotMatch((await w).text, /Bread/);
  assert.equal(ledger(stop.db, stop.id).length, 0);
  await stop.close();
});

test('IN-32 a Reader reaches only the project and snapshot of its investigation; a store of another project does not open (SEC-3)', async () => {
  const db = openDatabase(':memory:');
  const a = await bench({ db, files: { 'secret-a.txt': 'MARKER-OF-PROJECT-A\n' } });
  finish(db, a.id, { outcome: 'stopped', reason: null, limitReached: false, reportedModel: null, answer: null, evidence: null }, new Date());
  const b = await bench({ db, files: FILES });
  for (const args of [{ text: 'MARKER-OF' }]) assert.match((await b.call('search_text', args)).text, /No line/);
  assert.equal((await b.call('read_lines', { path: 'secret-a.txt' })).isError, true);
  assert.equal((await b.call('read_lines', { path: 'README.md', snapshot: 2 })).isError, true, 'no parameter names a snapshot or a project');
  assert.equal((await b.call('read_lines', { path: 'README.md', project: a.project })).isError, true);
  await a.close();
  await b.close();
  db.close();
  const { SnapshotStore } = await import('../../src/projects/snapshot-store.ts');
  const { tempDir } = await import('../readiness/helpers.ts');
  const file = `${tempDir('inv-store')}/a.sqlite`;
  storeOf(FILES, { file, project: `proj_${'a'.repeat(32)}` }).close();
  assert.throws(() => SnapshotStore.open(file, `proj_${'b'.repeat(32)}`, { create: false }));
});

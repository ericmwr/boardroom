/**
 * M3 local server security (Assignment 007A; spec v0.3 rule 4): loopback only,
 * Host and Origin validation, local session, CSRF protection, bounded bodies,
 * strict command validation and safe delivery of untrusted text.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { store } from '../../src/app/store.ts';
import { LocalSession, loadOrCreateSessionKey } from '../../src/server/session.ts';
import { MAX_BODY_BYTES } from '../../src/server/server.ts';
import { REPO, channel, cmd, get, post, raw, rid, startApp, tempDir } from './helpers.ts';

test('M3-01 the server listens on 127.0.0.1 only and has no option to bind another address', async () => {
  const app = await startApp();
  try {
    const addr = app.server.server.address();
    assert.ok(addr !== null && typeof addr === 'object');
    assert.equal(addr.address, '127.0.0.1');
    const src = fs.readFileSync(path.join(REPO, 'src', 'server', 'server.ts'), 'utf8');
    assert.match(src, /server\.listen\(p, '127\.0\.0\.1',/);
    assert.equal((src.match(/\.listen\(/g) ?? []).length, 1, 'one listen call');
    const main = fs.readFileSync(path.join(REPO, 'src', 'server', 'main.ts'), 'utf8');
    assert.doesNotMatch(main, /--host|0\.0\.0\.0|::/, 'no host option');
  } finally {
    await app.close();
  }
});

test('M3-02 Host validation refuses DNS-rebinding and foreign hosts on every route', async () => {
  const app = await startApp();
  try {
    for (const host of ['evil.example', `evil.example:${app.port}`, `127.0.0.1:${app.port + 1}`, `[::1]:${app.port}`, `127.0.0.1`]) {
      for (const p of ['/', '/api/state', '/launch/test-launch-token-0123456789']) {
        const r = await raw(app.port, { path: p, headers: { host, cookie: app.cookie } });
        assert.equal(r.status, 421, `${host} ${p}`);
        assert.equal(r.headers['set-cookie'], undefined);
      }
    }
    assert.equal((await raw(app.port, { path: '/api/session', headers: { host: `localhost:${app.port}`, cookie: app.cookie } })).status, 200, 'localhost form accepted');
  } finally {
    await app.close();
  }
});

test('M3-03 the API needs the local session cookie; only the launch link grants it', async () => {
  const app = await startApp();
  try {
    for (const cookie of [undefined, 'br_session=wrong', `br_session=${app.session.cookieValue}x`, `${app.cookie}; ${app.cookie}`]) {
      const r = await raw(app.port, { path: '/api/state', headers: cookie === undefined ? {} : { cookie } });
      assert.equal(r.status, 401, String(cookie));
      assert.equal(r.json().code, 'no_session');
    }
    const bad = await raw(app.port, { path: '/launch/not-the-right-token-000000' });
    assert.equal(bad.status, 403);
    assert.equal(bad.headers['set-cookie'], undefined);
    const ok = await raw(app.port, { path: '/launch/test-launch-token-0123456789' });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.location, '/');
    const set = String(ok.headers['set-cookie']);
    assert.match(set, new RegExp(`^br_session=${app.session.cookieValue};`));
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Lax/);
    assert.match(set, /Path=\//);
    const s = (await get(app, '/api/session')).json();
    assert.equal(s.csrf, app.session.csrf);
    assert.equal(s.simulated, true);
    assert.ok(s.providers.every((p: { simulated: boolean }) => p.simulated));
  } finally {
    await app.close();
  }
});

test('M3-04 commands need same Origin, CSRF header and a JSON body; refused requests change nothing', async () => {
  const app = await startApp();
  try {
    const body = JSON.stringify({ kind: 'create-channel', actor: 'human', name: 'Forged' });
    const good = { cookie: app.cookie, origin: app.origin, 'x-boardroom-csrf': app.session.csrf, 'content-type': 'application/json' };
    const cases: [string, Record<string, string>, number, string][] = [
      ['no Origin', { ...good, origin: '' }, 403, 'bad_origin'],
      ['foreign Origin', { ...good, origin: 'http://evil.example' }, 403, 'bad_origin'],
      ['other port Origin', { ...good, origin: `http://127.0.0.1:${app.port + 1}` }, 403, 'bad_origin'],
      ['null Origin', { ...good, origin: 'null' }, 403, 'bad_origin'],
      ['no CSRF header', { ...good, 'x-boardroom-csrf': '' }, 403, 'bad_csrf'],
      ['wrong CSRF header', { ...good, 'x-boardroom-csrf': 'x'.repeat(43) }, 403, 'bad_csrf'],
      ['form-encoded body (simple cross-site request)', { ...good, 'content-type': 'application/x-www-form-urlencoded' }, 415, 'unsupported_media_type'],
      ['text/plain body', { ...good, 'content-type': 'text/plain' }, 415, 'unsupported_media_type'],
      ['cross-site fetch metadata', { ...good, 'sec-fetch-site': 'cross-site' }, 403, 'cross_site'],
      ['same-site (other port) fetch metadata', { ...good, 'sec-fetch-site': 'same-site' }, 403, 'cross_site'],
      ['no session', { ...good, cookie: '' }, 401, 'no_session'],
    ];
    for (const [name, headers, status, code] of cases) {
      const h = Object.fromEntries(Object.entries(headers).filter(([, v]) => v !== ''));
      const r = await raw(app.port, { method: 'POST', path: '/api/commands', headers: h, body });
      assert.equal(r.status, status, name);
      assert.equal(r.json().code, code, name);
    }
    const big = await raw(app.port, { method: 'POST', path: '/api/commands', headers: good, body: JSON.stringify({ kind: 'post-message', text: 'x'.repeat(MAX_BODY_BYTES) }) });
    assert.equal(big.status, 413);
    assert.equal((await raw(app.port, { method: 'POST', path: '/api/commands', headers: good, body: '{"kind":' })).status, 400);
    assert.equal((await raw(app.port, { method: 'PUT', path: '/api/commands', headers: good, body })).status, 405);
    assert.equal((await raw(app.port, { method: 'POST', path: '/', headers: good, body })).status, 405);
    assert.equal((await get(app, '/api/state', { origin: 'http://evil.example' })).status, 403, 'reads with a foreign Origin are refused too');
    assert.equal(store.channels(app.db).length, 0, 'no refused request changed anything');
    assert.equal((await raw(app.port, { method: 'POST', path: '/api/commands', headers: good, body })).status, 200, 'the same request with every protection passes');
  } finally {
    await app.close();
  }
});

test('M3-05 strict command validation through HTTP: forged actors, extra fields and speaker or budget overrides are refused', async () => {
  const app = await startApp();
  try {
    const ch = await channel(app);
    const base = { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'council', question: 'Q?', contextMessageIds: [] };
    const bad: [Record<string, unknown>, string][] = [
      [{ ...base, actor: 'agent' }, 'forged_actor'],
      [{ ...base, actor: 'human', speakers: ['grok', 'grok'] }, 'invalid_command'],
      [{ ...base, actor: 'human', attemptLimit: 99 }, 'invalid_command'],
      [{ ...base, actor: 'human', provider: 'codex' }, 'invalid_command'],
      [{ ...base, actor: 'human', mode: 'ask' }, 'invalid_command'],
      [{ ...base, actor: 'human', mode: 'ask', provider: 'openai-api' }, 'invalid_command'],
      [{ ...base, actor: 'human', question: '' }, 'invalid_command'],
      [{ kind: 'drop-tables', actor: 'human' }, 'invalid_command'],
      [{ kind: 'create-channel', actor: 'human', name: '<script>' }, 'invalid_command'],
      [{ kind: 'delete-channel', actor: 'human', channelId: ch }, 'invalid_command'],
    ];
    for (const [c, code] of bad) {
      const r = await post(app, '/api/commands', c);
      assert.equal(r.status, 400, JSON.stringify(c));
      assert.equal(r.json().code, code, JSON.stringify(c));
    }
    assert.equal(store.runs(app.db, ch).length, 0);
    assert.equal(app.control.calls.length, 0, 'no provider call');
  } finally {
    await app.close();
  }
});

test('M3-06 untrusted reply text leaves the server only as JSON data, never as markup', async () => {
  const hostile = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned=2"> [link](javascript:alert(1))';
  const app = await startApp({
    adapters: {
      codex: { id: 'codex', simulated: true, probe: async () => ({ available: true }), invoke: async (r) => ({ attemptId: r.attemptId, runId: r.runId, outcome: 'success', replyText: hostile, reportedModel: null, integrity: { source: 'simulated', processTree: 'not-applicable', containment: 'simulated', unresolvedWork: false, protocolViolation: false, outputTruncated: false } }) },
    },
  });
  try {
    const ch = await channel(app);
    const r = await cmd(app, { kind: 'start-run', requestId: rid(), channelId: ch, mode: 'ask', provider: 'codex', question: '<b>bold?</b>', contextMessageIds: [] });
    await app.coord.settled(r.runId);
    const res = await get(app, `/api/channels/${ch}`);
    assert.match(String(res.headers['content-type']), /^application\/json/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    const v = res.json();
    assert.equal(v.messages.find((m: { authorKind: string }) => m.authorKind === 'agent').text, hostile, 'stored and delivered verbatim as data');
    assert.match(String(res.headers['content-security-policy']), /script-src 'self'/);
  } finally {
    await app.close();
  }
});

test('M3-07 static delivery: security headers, no traversal, no listing; API 404s are JSON', async () => {
  const t = tempDir();
  fs.writeFileSync(path.join(t.dir, 'index.html'), '<!doctype html><title>t</title>');
  const app = await startApp({ staticDir: t.dir });
  try {
    const idx = await raw(app.port, { path: '/' });
    assert.equal(idx.status, 200);
    assert.match(String(idx.headers['content-security-policy']), /default-src 'self'.*frame-ancestors 'none'/);
    assert.equal(idx.headers['x-frame-options'], 'DENY');
    assert.equal(idx.headers['referrer-policy'], 'no-referrer');
    for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/boardroom-test.sqlite', '/assets/', '/index.html/..']) {
      const r = await raw(app.port, { path: p });
      assert.ok(r.status === 404 || (r.status === 200 && r.body.includes('<title>t</title>')), `${p}: ${r.status}`);
      assert.doesNotMatch(r.body, /"devDependencies"|SQLite format/);
    }
    assert.equal((await get(app, '/api/nothing')).status, 404);
    assert.equal((await get(app, '/api/channels/..%2f..')).status, 400);
  } finally {
    await app.close();
    t.cleanup();
  }
});

test('M3-08 the session key is created once, owner-only where supported, never overwritten; damaged keys are refused', () => {
  const t = tempDir();
  try {
    const f = path.join(t.dir, 'boardroom-session.key');
    const k1 = loadOrCreateSessionKey(f);
    const k2 = loadOrCreateSessionKey(f);
    assert.deepEqual(k1, k2, 'stable across restarts');
    if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o077, 0, 'owner-only');
    const s1 = new LocalSession(k1);
    const s2 = new LocalSession(k2);
    assert.equal(s1.cookieValue, s2.cookieValue);
    assert.notEqual(s1.launchToken, s2.launchToken, 'launch token is new for each start');
    assert.notEqual(s1.cookieValue, s1.csrf);
    fs.writeFileSync(f, 'damaged');
    assert.throws(() => loadOrCreateSessionKey(f), /damaged/);
    assert.equal(fs.readFileSync(f, 'utf8'), 'damaged', 'left unchanged');
  } finally {
    t.cleanup();
  }
});

test('M3-09 real provider boundary: the server never imports process, network-client or harness modules, only its start module sets up src/live, and the standard adapters stay simulated', () => {
  const dir = path.join(REPO, 'src', 'server');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of text.matchAll(/from '([^']+)'/g)) {
      assert.doesNotMatch(m[1]!, /^node:(child_process|https|http2|tls|dgram|dns|worker_threads|cluster|vm)$/, `${f}: ${m[1]}`);
      assert.doesNotMatch(m[1]!, /(^|\/)m0\/|readiness\/|workroot\/|attempts\/|native/, `${f}: ${m[1]}`);
      // 011A: the live Ask is set up in one place only.
      if (f !== 'main.ts') assert.doesNotMatch(m[1]!, /(^|\/)live\//, `${f}: ${m[1]}`);
    }
    assert.doesNotMatch(text, /\bfetch\(|\bspawn(Sync)?\(|(?<![.\w])exec(Sync|File)?\(|execFile|new WebSocket|process\.env/, f);
  }
  const main = fs.readFileSync(path.join(dir, 'main.ts'), 'utf8');
  assert.match(main, /adapters: simulatedAdapters\(control\)/);
  // node:net is imported for a type only.
  assert.match(fs.readFileSync(path.join(dir, 'server.ts'), 'utf8'), /import type \{ AddressInfo \} from 'node:net';/);
});

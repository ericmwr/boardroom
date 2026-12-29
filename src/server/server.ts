/**
 * Local HTTP server for the Boardroom browser application (Assignment 007A, M3).
 *
 * Spec v0.3 rule 4: loopback only; Host and Origin validated; a local session
 * and CSRF protection for every command; untrusted replies leave the server as
 * JSON data only (the client renders them as inert text). The server holds no
 * conversation logic: every state change is one coordinator command, and the
 * event stream only tells browsers to re-read stored state (reconnecting never
 * starts work).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { MAX_CONTEXT_MESSAGES, MAX_TEXT_CHARS } from '../app/commands.ts';
import type { Coordinator, RunEvent } from '../app/coordinator.ts';
import type { Db } from '../app/db.ts';
import { store } from '../app/store.ts';
import type { ProjectService } from '../projects/service.ts';
import type { ApiAppState, ApiCommandResult, ApiCouncil, ApiLiveProvider, ApiProvider, ApiSession, ApiStreamEvent } from './api-types.ts';
import { CSRF_HEADER, type LocalSession } from './session.ts';
import { appState, channelView, runView } from './views.ts';

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_STREAMS = 32;
const ID = /^[A-Za-z0-9_-]{8,80}$/;

export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
});

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json',
};

export interface AppServerOptions {
  db: Db;
  coordinator: Coordinator;
  session: LocalSession;
  instanceId: string;
  userName: string;
  version: string;
  providers: ApiProvider[];
  /** Built client (web/dist). Null or missing: a page explains how to build it. */
  staticDir: string | null;
  /** Live Ask (011A, 012A); absent when Boardroom was started without a work root. */
  live?: { view(): ApiAppState['live']; check(provider: ApiLiveProvider): Promise<void>; council?: { decisions(): ApiCouncil['decisions']; automaticDecision(): ApiCouncil['automatic'] } };
  /** Local projects and snapshots (016C). */
  projects?: ProjectService;
  log?: (line: string) => void;
}

export interface AppServer {
  readonly server: http.Server;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
  /** Number of open event streams (tests). */
  streamCount(): number;
}

interface StaticFile { file: string; type: string }

function collectStatic(dir: string | null): Map<string, StaticFile> {
  const map = new Map<string, StaticFile>();
  if (dir === null || !fs.existsSync(path.join(dir, 'index.html'))) return map;
  const walk = (d: string, prefix: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, `${prefix}${e.name}/`);
      else if (e.isFile()) {
        const type = TYPES[path.extname(e.name).toLowerCase()];
        if (type !== undefined) map.set(`/${prefix}${e.name}`, { file: full, type });
      }
    }
  };
  walk(dir, '');
  return map;
}

const NOT_BUILT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Boardroom</title></head>
<body style="background:#171513;color:#eee;font-family:system-ui,sans-serif;padding:3rem;line-height:1.5">
<h1>Boardroom</h1><p>The browser interface has not been built yet.</p>
<p>In the Boardroom folder run <code>npm.cmd run boardroom:install</code> once, then start Boardroom again.</p></body></html>`;

const LAUNCH_FAILED = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Boardroom</title></head>
<body style="background:#171513;color:#eee;font-family:system-ui,sans-serif;padding:3rem;line-height:1.5">
<h1>Boardroom</h1><p>This launch link is not valid for the running Boardroom. Use the link printed in the Boardroom terminal window.</p></body></html>`;

export function createAppServer(opts: AppServerOptions): AppServer {
  const log = opts.log ?? (() => {});
  const files = collectStatic(opts.staticDir);
  const streams = new Set<http.ServerResponse>();
  let port = 0;
  const hosts = (): Set<string> => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = (): Set<string> => new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);

  const send = (res: http.ServerResponse, status: number, body: string, type: string, extra: Record<string, string> = {}): void => {
    res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': 'no-store', ...extra });
    res.end(body);
  };
  const json = (res: http.ServerResponse, status: number, value: unknown): void => send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');
  const refuse = (req: http.IncomingMessage, res: http.ServerResponse, status: number, code: string, message: string): void => {
    log(`refused ${req.method ?? '?'} ${(req.url ?? '').split('?')[0]!.slice(0, 80)}: ${code}`);
    json(res, status, { ok: false, code, message });
  };

  const broadcast = (e: ApiStreamEvent): void => {
    const frame = `event: update\ndata: ${JSON.stringify(e)}\n\n`;
    for (const s of streams) s.write(frame);
  };
  const unsubscribe = opts.coordinator.onEvent((e: RunEvent) => {
    broadcast({ type: 'run', runId: e.runId, channelId: store.run(opts.db, e.runId)?.channel_id ?? null, event: e.type, seq: e.seq });
  });
  opts.projects?.onChange((projectId) => broadcast({ type: 'change', scope: 'projects', projectId }));
  const keepAlive = setInterval(() => {
    // An event, not a comment: the browser must be able to notice that a stream fell silent (A-056-04).
    for (const s of streams) s.write('event: beat\ndata: {}\n\n');
  }, 10_000);
  keepAlive.unref();

  const readBody = (req: http.IncomingMessage): Promise<string | null> => new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) over = true;
      else chunks.push(c);
    });
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

  /** Reads of projects. A path or word in the address names something in a snapshot's own list, never a file on the disk. */
  const projectRead = async (req: http.IncomingMessage, res: http.ServerResponse, p: string, q: URLSearchParams): Promise<void> => {
    const projects = opts.projects;
    if (projects === undefined) return refuse(req, res, 404, 'projects_unavailable', 'projects are not set up in this Boardroom');
    if (p === '/api/projects') return json(res, 200, projects.overview());
    const m = /^\/api\/projects\/([^/]+)(?:\/(preview)|\/snapshots\/(\d{1,9})\/(folder|file|left-out|names|text))?$/.exec(p);
    if (m === null || !ID.test(m[1]!)) return refuse(req, res, 400, 'invalid_id', 'invalid project address');
    const [, id, preview, number, what] = m as unknown as [string, string, string | undefined, string | undefined, string | undefined];
    const word = (name: string, max: number): string => (q.get(name) ?? '').slice(0, max);
    const n = Number(number);
    const words = word('q', 200);
    if ((what === 'names' || what === 'text') && words.trim().length < 2) return refuse(req, res, 400, 'too_short', 'type at least two characters');
    const r =
      preview !== undefined ? projects.previewFolder(id, word('folder', 8000))
      : what === undefined ? await projects.project(id)
      : what === 'folder' ? await projects.folder(id, n, word('folder', 8000))
      : what === 'file' ? await projects.file(id, n, word('path', 8000))
      : what === 'left-out' ? await projects.leftOut(id, n)
      : what === 'names' ? await projects.searchNames(id, n, words)
      : await projects.searchText(id, n, words, q.get('case') === '1');
    return r === null ? refuse(req, res, 404, 'not_available', 'this is not available') : json(res, 200, r);
  };

  const handleApi = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> => {
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin' && site !== 'none') return refuse(req, res, 403, 'cross_site', 'cross-site requests are refused');
    const origin = req.headers.origin;
    if (origin !== undefined && !origins().has(origin)) return refuse(req, res, 403, 'bad_origin', 'origin not allowed');
    if (!opts.session.hasValidCookie(req.headers.cookie)) return refuse(req, res, 401, 'no_session', 'open Boardroom from the link printed in its terminal window');
    const p = url.pathname;

    if (req.method === 'GET') {
      if (p === '/api/session') {
        const body: ApiSession = {
          csrf: opts.session.csrf, instanceId: opts.instanceId, userName: opts.userName, simulated: true, version: opts.version,
          providers: opts.providers, limits: { maxTextChars: MAX_TEXT_CHARS, maxContextMessages: MAX_CONTEXT_MESSAGES }, projects: opts.projects !== undefined,
        };
        return json(res, 200, body);
      }
      if (p === '/api/state') return json(res, 200, appState(opts.db, opts.coordinator, opts.instanceId, opts.live?.view(), opts.live?.council?.decisions(), opts.live?.council?.automaticDecision()));
      const ch = /^\/api\/channels\/([^/]+)$/.exec(p);
      if (ch !== null) {
        if (!ID.test(ch[1]!)) return refuse(req, res, 400, 'invalid_id', 'invalid channel ID');
        const v = channelView(opts.db, ch[1]!);
        return v === undefined ? refuse(req, res, 404, 'unknown_channel', 'unknown channel') : json(res, 200, v);
      }
      const rn = /^\/api\/runs\/([^/]+)$/.exec(p);
      if (rn !== null) {
        if (!ID.test(rn[1]!)) return refuse(req, res, 400, 'invalid_id', 'invalid run ID');
        const run = store.run(opts.db, rn[1]!);
        return run === undefined ? refuse(req, res, 404, 'unknown_run', 'unknown run') : json(res, 200, runView(opts.db, run));
      }
      if (p === '/api/projects' || p.startsWith('/api/projects/')) return projectRead(req, res, p, url.searchParams);
      if (p === '/api/events') {
        if (streams.size >= MAX_STREAMS) return refuse(req, res, 503, 'too_many_streams', 'too many open Boardroom tabs');
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        res.write(`event: update\ndata: ${JSON.stringify({ type: 'hello', instanceId: opts.instanceId } satisfies ApiStreamEvent)}\n\n`);
        streams.add(res);
        req.on('close', () => streams.delete(res));
        return;
      }
      return refuse(req, res, 404, 'not_found', 'not found');
    }

    if (req.method !== 'POST') return refuse(req, res, 405, 'method_not_allowed', 'method not allowed');
    // Commands: same-origin browser requests only, with the CSRF header and a JSON body.
    if (origin === undefined) return refuse(req, res, 403, 'bad_origin', 'commands need an Origin header');
    if (!opts.session.validCsrf(req.headers[CSRF_HEADER])) return refuse(req, res, 403, 'bad_csrf', 'missing or invalid CSRF token');
    const ctype = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    if (ctype !== 'application/json') return refuse(req, res, 415, 'unsupported_media_type', 'commands must be application/json');
    const raw = await readBody(req);
    if (raw === null) return refuse(req, res, 413, 'too_large', `request body exceeds ${MAX_BODY_BYTES} bytes`);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return refuse(req, res, 400, 'invalid_json', 'request body is not valid JSON');
    }
    if (p === '/api/preview') {
      const r = opts.coordinator.previewStart(body);
      return json(res, r.ok ? 200 : 400, r);
    }
    if (p === '/api/live/check') {
      // Eric's explicit request; nothing else in the server ever starts the checks. They never start a provider.
      const provider = (body as { provider?: unknown } | null)?.provider;
      if ((provider !== 'claude' && provider !== 'codex' && provider !== 'grok') || Object.keys(body as object).length !== 1) return json(res, 400, { ok: false, code: 'invalid_command', message: 'provider must be "claude", "codex" or "grok"' });
      if (opts.live === undefined) return json(res, 409, { ok: false, code: 'live_unavailable', message: 'Boardroom was started without its work folder, so live mode is off' });
      if (store.activeRun(opts.db)?.execution === 'live' || opts.coordinator.hasUnresolvedWork()) return json(res, 409, { ok: false, code: 'run_active', message: 'a discussion is still running; check again when it has ended' });
      const changed = (): void => broadcast({ type: 'change', scope: 'channels', channelId: null });
      void opts.live.check(provider).then(changed, (e: unknown) => {
        log(`readiness check failed: ${e instanceof Error ? e.name : 'error'}`);
        changed();
      });
      changed();
      return json(res, 200, { ok: true });
    }
    if (p === '/api/projects/commands') {
      if (opts.projects === undefined) return json(res, 409, { ok: false, code: 'projects_unavailable', message: 'projects are not set up in this Boardroom' });
      const r = opts.projects.execute(body);
      if (!r.ok) log(`project command refused: ${r.code}`);
      return json(res, r.ok ? 200 : r.code === 'invalid_command' || r.code === 'forged_actor' ? 400 : 409, r);
    }
    if (p === '/api/commands') {
      const r = opts.coordinator.execute(body) as ApiCommandResult;
      if (r.ok) {
        const kind = (body as { kind?: unknown }).kind;
        if (kind === 'create-channel' || kind === 'rename-channel' || kind === 'delete-channel') broadcast({ type: 'change', scope: 'channels', channelId: r.channelId ?? null });
        else if (kind === 'post-message' || kind === 'start-run') broadcast({ type: 'change', scope: 'channel', channelId: (body as { channelId: string }).channelId });
        else if (r.runId !== undefined) broadcast({ type: 'change', scope: 'channel', channelId: store.run(opts.db, r.runId)?.channel_id ?? null });
      } else log(`command refused: ${r.code}`);
      const status = r.ok ? 200 : r.code === 'invalid_command' || r.code === 'forged_actor' ? 400 : 409;
      return json(res, status, r);
    }
    return refuse(req, res, 404, 'not_found', 'not found');
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      const host = req.headers.host;
      if (host === undefined || !hosts().has(host.toLowerCase())) return refuse(req, res, 421, 'bad_host', 'host not allowed');
      let url: URL;
      try {
        url = new URL(req.url ?? '/', `http://${host}`);
      } catch {
        return refuse(req, res, 400, 'bad_url', 'bad URL');
      }
      if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(req, res, 405, 'method_not_allowed', 'method not allowed');
      const launch = /^\/launch\/([A-Za-z0-9_-]{16,64})$/.exec(url.pathname);
      if (launch !== null || url.pathname.startsWith('/launch')) {
        if (launch === null || !opts.session.validLaunch(launch[1]!)) {
          log('refused launch link');
          return send(res, 403, LAUNCH_FAILED, 'text/html; charset=utf-8');
        }
        res.writeHead(303, { ...SECURITY_HEADERS, location: '/', 'set-cookie': opts.session.setCookieHeader(), 'cache-control': 'no-store' });
        return res.end();
      }
      if (files.size === 0) return send(res, 200, NOT_BUILT, 'text/html; charset=utf-8');
      const f = files.get(url.pathname) ?? (path.extname(url.pathname) === '' ? files.get('/index.html') : undefined);
      if (f === undefined) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
      const immutable = url.pathname.startsWith('/assets/');
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': f.type, 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(f.file).pipe(res);
    })().catch((e: unknown) => {
      log(`internal error: ${e instanceof Error ? e.message : String(e)}`);
      if (!res.headersSent) json(res, 500, { ok: false, code: 'internal_error', message: 'internal error' });
      else res.end();
    });
  });
  server.headersTimeout = 20_000;
  server.requestTimeout = 30_000;

  return {
    server,
    listen(p: number): Promise<number> {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        // Loopback only (spec v0.3 rule 4). There is deliberately no option to bind another address.
        server.listen(p, '127.0.0.1', () => {
          server.off('error', reject);
          port = (server.address() as AddressInfo).port;
          resolve(port);
        });
      });
    },
    close(): Promise<void> {
      clearInterval(keepAlive);
      unsubscribe();
      for (const s of streams) s.end();
      streams.clear();
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
    streamCount: () => streams.size,
  };
}

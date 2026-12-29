/**
 * Helpers for the M3 local server tests (Assignment 007A).
 *
 * Each test builds the real stack in-process: SQLite (':memory:' or a file in
 * its own br-m3t- temporary folder), the instance lease, the M1 coordinator
 * with SIMULATED adapters only, and the HTTP server on 127.0.0.1 with an
 * ephemeral port. Raw node:http requests let tests send any Host, Origin or
 * header a hostile page or process could send.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Coordinator } from '../../src/app/coordinator.ts';
import { openDatabase, type Db } from '../../src/app/db.ts';
import { acquireInstanceLease, type InstanceLease } from '../../src/app/instance-lease.ts';
import { PROVIDERS, PROVIDER_LABELS, type ProviderAdapter, type ProviderId } from '../../src/app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters, type SimBehavior, type SimulationControl } from '../../src/app/providers/simulated.ts';
import type { LiveService } from '../../src/live/service.ts';
import type { ProjectService } from '../../src/projects/service.ts';
import { createAppServer, type AppServer } from '../../src/server/server.ts';
import { LocalSession } from '../../src/server/session.ts';
import type { ApiStreamEvent } from '../../src/server/api-types.ts';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TEST_KEY = Buffer.alloc(32, 7);

export interface App {
  db: Db;
  coord: Coordinator;
  lease: InstanceLease;
  control: SimulationControl;
  server: AppServer;
  session: LocalSession;
  port: number;
  origin: string;
  cookie: string;
  backgroundErrors: unknown[];
  close(opts?: { keepDb?: boolean }): Promise<void>;
}

export async function startApp(opts: {
  dbFile?: string;
  delayMs?: number;
  faults?: Record<number, SimBehavior>;
  adapters?: Partial<Record<ProviderId, ProviderAdapter>>;
  turnDeadlineMs?: number;
  staticDir?: string | null;
  leaseTtlMs?: number;
  /** 011A: the live service, built on this database (test/live supplies one with simulated parts). */
  live?: (db: Db) => LiveService;
  /** 016C: the project service, built on this database (test/projects supplies one with invented projects). */
  projects?: (db: Db) => Promise<ProjectService>;
} = {}): Promise<App> {
  const db = openDatabase(opts.dbFile ?? ':memory:');
  const lease = acquireInstanceLease(db, { label: 'test', ...(opts.leaseTtlMs !== undefined ? { ttlMs: opts.leaseTtlMs } : {}) });
  const control = newSimulationControl({ delayMs: opts.delayMs ?? 0, lateMs: 60 });
  for (const [t, b] of Object.entries(opts.faults ?? {})) control.faults.set(Number(t), b);
  const adapters = { ...simulatedAdapters(control), ...(opts.adapters ?? {}) } as Record<ProviderId, ProviderAdapter>;
  const backgroundErrors: unknown[] = [];
  const live = opts.live?.(db);
  const coord = new Coordinator({ db, adapters, ...(live !== undefined ? { live: live.options, liveCouncil: live.council } : {}), turnDeadlineMs: opts.turnDeadlineMs ?? 2000, instanceGuard: () => lease.assertHeld(), onBackgroundError: (e) => void backgroundErrors.push(e) });
  const projects = await opts.projects?.(db);
  const session = new LocalSession(TEST_KEY, 'test-launch-token-0123456789');
  const server = createAppServer({
    db, coordinator: coord, session, instanceId: lease.holder, userName: 'Eric', version: 'test',
    providers: PROVIDERS.map((id) => ({ id, label: PROVIDER_LABELS[id], available: true, simulated: true, reason: null })),
    staticDir: opts.staticDir === undefined ? null : opts.staticDir,
    ...(live !== undefined ? { live } : {}), ...(projects !== undefined ? { projects } : {}),
  });
  const port = await server.listen(0);
  return {
    db, coord, lease, control, server, session, port, origin: `http://127.0.0.1:${port}`, cookie: `br_session=${session.cookieValue}`, backgroundErrors,
    async close(o = {}) {
      await server.close();
      await coord.quiesce();
      await live?.close();
      await projects?.close();
      try {
        lease.release();
      } catch {
        // already lost
      }
      if (o.keepDb !== true) db.close();
    },
  };
}

export interface Raw { status: number; headers: http.IncomingHttpHeaders; body: string; json: () => any }

export function raw(port: number, o: { method?: string; path: string; headers?: Record<string, string>; body?: string }): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: o.method ?? 'GET', path: o.path, headers: { host: `127.0.0.1:${port}`, ...(o.headers ?? {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body) });
      });
    });
    req.on('error', reject);
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}

/** A browser-like authenticated GET. */
export function get(app: App, p: string, headers: Record<string, string> = {}): Promise<Raw> {
  return raw(app.port, { path: p, headers: { cookie: app.cookie, 'sec-fetch-site': 'same-origin', ...headers } });
}

/** A browser-like command: same Origin, session cookie, CSRF header, JSON body. */
export function post(app: App, p: string, body: unknown, headers: Record<string, string> = {}): Promise<Raw> {
  return raw(app.port, {
    method: 'POST', path: p, body: JSON.stringify(body),
    headers: { cookie: app.cookie, origin: app.origin, 'x-boardroom-csrf': app.session.csrf, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
  });
}

let n = 0;
export function rid(): string {
  n++;
  return `req-${process.pid}-${n}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function cmd(app: App, c: Record<string, unknown>): Promise<any> {
  return (await post(app, '/api/commands', { actor: 'human', ...c })).json();
}

export async function channel(app: App, name = 'Main'): Promise<string> {
  const r = await cmd(app, { kind: 'create-channel', name });
  if (r.ok !== true) throw new Error(`create-channel refused: ${r.code}`);
  return r.channelId as string;
}

/** Collects server-sent events of one stream (one "tab"). */
export function stream(app: App): Promise<{ events: ApiStreamEvent[]; close: () => void; waitFor: (pred: (e: ApiStreamEvent) => boolean, ms?: number) => Promise<ApiStreamEvent> }> {
  return new Promise((resolve, reject) => {
    const events: ApiStreamEvent[] = [];
    const waiters: { pred: (e: ApiStreamEvent) => boolean; res: (e: ApiStreamEvent) => void }[] = [];
    const req = http.request({ host: '127.0.0.1', port: app.port, path: '/api/events', headers: { host: `127.0.0.1:${app.port}`, cookie: app.cookie, accept: 'text/event-stream' } }, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`stream status ${res.statusCode}`));
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => {
        buf += c;
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = frame.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
          if (data === '') continue;
          const e = JSON.parse(data) as ApiStreamEvent;
          events.push(e);
          for (const w of [...waiters]) if (w.pred(e)) {
            waiters.splice(waiters.indexOf(w), 1);
            w.res(e);
          }
        }
      });
      resolve({
        events,
        close: () => req.destroy(),
        waitFor: (pred, ms = 5000) => {
          const hit = events.find(pred);
          if (hit !== undefined) return Promise.resolve(hit);
          return new Promise((res2, rej2) => {
            const t = setTimeout(() => rej2(new Error('timed out waiting for stream event')), ms);
            waiters.push({ pred, res: (e) => { clearTimeout(t); res2(e); } });
          });
        },
      });
    });
    req.on('error', (e) => { if ((e as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(e); });
    req.end();
  });
}

export function tempDir(): { dir: string; file: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-m3t-'));
  const file = path.join(dir, 'boardroom-test.sqlite');
  return {
    dir,
    file,
    cleanup: () => {
      for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
      fs.rmdirSync(dir);
    },
  };
}

export function tick(ms = 0): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function until<T>(f: () => T | undefined | null | false, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v !== undefined && v !== null && v !== false) return v;
    if (Date.now() > end) throw new Error('condition not met in time');
    await tick(10);
  }
}

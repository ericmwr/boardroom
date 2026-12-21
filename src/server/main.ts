/**
 * Boardroom local application (Assignment 007A, M3): npm run boardroom
 *
 * Starts the local browser application on the real M1 coordinator and SQLite
 * storage with SIMULATED provider adapters only. Starting it never calls a
 * provider: nothing runs until Eric starts a discussion in the browser.
 *
 * Options:
 *   --port <n>              loopback port (default 4800; always 127.0.0.1)
 *   --db <path>             database file (default data/boardroom.sqlite in the repository)
 *   --delay-ms <n>          simulated thinking time per turn (default 1200)
 *   --turn-deadline-ms <n>  turn deadline (default 120000, the application default)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Coordinator, DEFAULT_TURN_DEADLINE_MS } from '../app/coordinator.ts';
import { openDatabase } from '../app/db.ts';
import { acquireInstanceLease, InstanceActiveError, LeaseLostError, type InstanceLease } from '../app/instance-lease.ts';
import { PROVIDERS, PROVIDER_LABELS } from '../app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters } from '../app/providers/simulated.ts';
import { store } from '../app/store.ts';
import type { ApiProvider } from './api-types.ts';
import { createAppServer } from './server.ts';
import { LocalSession, loadOrCreateSessionKey } from './session.ts';

export const APP_VERSION = '0.3.0-007A';
export const DEFAULT_PORT = 4800;
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function intOption(args: string[], name: string, dflt: number, min: number, max: number): number {
  const v = option(args, name);
  if (v === undefined) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} needs a whole number from ${min} to ${max}`);
  return n;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const out = (s = ''): void => void process.stdout.write(`${s}\n`);
  const known = new Set(['--port', '--db', '--delay-ms', '--turn-deadline-ms']);
  for (let i = 0; i < args.length; i += 2) if (!known.has(args[i]!)) throw new Error(`unknown option ${args[i]}; options: ${[...known].join(', ')}`);
  const port = intOption(args, '--port', DEFAULT_PORT, 1024, 65535);
  const delayMs = intOption(args, '--delay-ms', 1200, 0, 60_000);
  const turnDeadlineMs = intOption(args, '--turn-deadline-ms', DEFAULT_TURN_DEADLINE_MS, 1000, 600_000);
  const dbPath = path.resolve(option(args, '--db') ?? path.join(REPO, 'data', 'boardroom.sqlite'));
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  out('Boardroom: local browser application with SIMULATED providers.');
  out('No real provider is started; no network service other than this local page, no sign-in, no subscription use.');
  const db = openDatabase(dbPath);

  // A-039-02: own the database before restart recovery can mark anything interrupted.
  let lease: InstanceLease;
  try {
    lease = acquireInstanceLease(db, { label: `browser application, port ${port}` });
  } catch (e) {
    if (e instanceof InstanceActiveError) {
      out('');
      out('Boardroom is already running with this database (another window or terminal).');
      out('Use the browser tab of that instance, or close it first. Nothing was changed.');
      out(`If that instance was closed abruptly, wait until ${new Date(e.expiresAt).toLocaleTimeString()} and start again.`);
      db.close();
      return 2;
    }
    throw e;
  }

  const control = newSimulationControl({ delayMs, lateMs: 3000 });
  const coordinator = new Coordinator({ db, adapters: simulatedAdapters(control), turnDeadlineMs, instanceGuard: () => lease.assertHeld(),
    onBackgroundError: (e) => {
      if ((e as { code?: unknown }).code === 'instance_lost') void shutdown(3, 'another instance took over this database');
      else {
        out(`[boardroom] unexpected error: ${e instanceof Error ? e.message : String(e)}`);
        void shutdown(1, 'unexpected error');
      }
    },
  });
  const session = new LocalSession(loadOrCreateSessionKey(path.join(path.dirname(dbPath), 'boardroom-session.key')));
  const providers: ApiProvider[] = PROVIDERS.map((id) => ({ id, label: PROVIDER_LABELS[id], available: true, simulated: true, reason: null }));
  const app = createAppServer({
    db, coordinator, session, instanceId: lease.holder, userName: 'Eric', version: APP_VERSION, providers,
    staticDir: path.join(REPO, 'web', 'dist'), log: (l) => out(`[boardroom] ${l}`),
  });

  let stopping = false;
  const shutdown = async (code: number, why: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    out(`\nBoardroom is closing (${why}).`);
    clearInterval(renewal);
    await app.close();
    if (code !== 3) {
      try {
        lease.release();
      } catch {
        // Lease already gone: nothing to release.
      }
    }
    db.close();
    process.exit(code);
  };
  const renewal = setInterval(() => {
    try {
      lease.renew();
    } catch (e) {
      if (e instanceof LeaseLostError) void shutdown(3, 'another instance took over this database');
      else out(`[boardroom] lease renewal failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, Math.floor(lease.ttlMs / 3));
  process.on('SIGINT', () => void shutdown(0, 'Ctrl+C'));
  process.on('SIGTERM', () => void shutdown(0, 'terminated'));

  try {
    await app.listen(port);
  } catch (e) {
    clearInterval(renewal);
    lease.release();
    db.close();
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      out(`Port ${port} is already in use. Close the program using it, or start with: npm.cmd run boardroom -- --port <another port>`);
      return 2;
    }
    throw e;
  }

  out(`Database: ${dbPath}`);
  if (lease.tookOver) out('The previous Boardroom instance did not close cleanly; any discussion it was running is marked interrupted for your review.');
  for (const r of store.unreviewedInterrupted(db)) out(`Interrupted discussion needs review: "${r.question.slice(0, 60)}"`);
  if (!fs.existsSync(path.join(REPO, 'web', 'dist', 'index.html'))) out('The browser interface is not built yet: run npm.cmd run boardroom:install, then start again.');
  out('');
  out(`Boardroom is running at  http://127.0.0.1:${port}/`);
  out(`First time in a browser, open this link instead:`);
  out(`  http://127.0.0.1:${port}/launch/${session.launchToken}`);
  out('Keep this window open while you use Boardroom. Press Ctrl+C to close it.');
  return -1;
}

main().then((code) => {
  if (code >= 0) process.exit(code);
}, (e: unknown) => {
  process.stderr.write(`Boardroom could not start: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});

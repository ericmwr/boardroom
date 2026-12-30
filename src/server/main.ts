/**
 * Boardroom local application (Assignment 007A, M3; 011A): npm run boardroom
 *
 * Starts the local browser application on the real M1 coordinator and SQLite
 * storage. Every provider is simulated by default. With --work-root the live
 * Ask of Claude, Codex and Grok (src/live/) is also set up, but it stays disabled until every
 * reviewed authorization and readiness check is satisfied. Starting Boardroom
 * never checks, starts or contacts a provider.
 *
 * Options:
 *   --port <n>              loopback port (default 4800; always 127.0.0.1)
 *   --db <path>             database file (default data/boardroom.sqlite in the repository)
 *   --delay-ms <n>          simulated thinking time per turn (default 1200)
 *   --turn-deadline-ms <n>  simulated turn deadline (default 120000, the application default)
 *   --work-root <path>      the runtime work root; needed for live mode, no default
 *   --claude-program <path> look at this claude.exe instead of the installed one (016D-1A); every check stays, needs --work-root
 *   --live-timeout-ms <n>   shorter time limit for the provider program itself (5000 to 300000; never lengthens a provider's own limit: Claude and Codex 120000, Grok 300000)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Coordinator, DEFAULT_TURN_DEADLINE_MS } from '../app/coordinator.ts';
import { openDatabase } from '../app/db.ts';
import { copyBeforeUpdate } from '../app/safety-copy.ts';
import { acquireInstanceLease, InstanceActiveError, instanceLabel, runningInstanceText, LeaseLostError, type InstanceLease } from '../app/instance-lease.ts';
import { PROVIDERS, PROVIDER_LABELS } from '../app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters } from '../app/providers/simulated.ts';
import { store } from '../app/store.ts';
import { claudeProgramProblem } from '../live/claude-program.ts';
import { livePolicies } from '../live/policy.ts';
import { createLiveService, hostInputs, type LiveService, recordedLaunches } from '../live/service.ts';
import { createHostProjects } from '../projects/host.ts';
import type { ApiProvider } from './api-types.ts';
import { createAppServer } from './server.ts';
import { LocalSession, loadOrCreateSessionKey } from './session.ts';

export const APP_VERSION = '0.10.0-016D-1A';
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
  const known = new Set(['--port', '--db', '--delay-ms', '--turn-deadline-ms', '--work-root', '--claude-program', '--live-timeout-ms']);
  for (let i = 0; i < args.length; i += 2) if (!known.has(args[i]!)) throw new Error(`unknown option ${args[i]}; options: ${[...known].join(', ')}`);
  const port = intOption(args, '--port', DEFAULT_PORT, 1024, 65535);
  const delayMs = intOption(args, '--delay-ms', 1200, 0, 60_000);
  const turnDeadlineMs = intOption(args, '--turn-deadline-ms', DEFAULT_TURN_DEADLINE_MS, 1000, 600_000);
  const workRoot = option(args, '--work-root');
  if (args.includes('--work-root') && (workRoot === undefined || workRoot === '')) throw new Error('--work-root needs the full path of the work root');
  const claudeProgram = option(args, '--claude-program');
  if (args.includes('--claude-program')) {
    const problem = claudeProgramProblem(claudeProgram ?? '');
    if (problem !== null) throw new Error(problem);
    if (workRoot === undefined) throw new Error('--claude-program needs --work-root');
  }
  const policies = livePolicies(option(args, '--live-timeout-ms') === undefined ? null : Number(option(args, '--live-timeout-ms')));
  const dbPath = path.resolve(option(args, '--db') ?? path.join(REPO, 'data', 'boardroom.sqlite'));
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  out('Boardroom: local browser application. Discussions use SIMULATED providers unless you choose Live.');
  out('Starting Boardroom starts no provider, makes no sign-in and uses no subscription.');
  const occupied = (e: unknown): boolean => {
    if (!(e instanceof InstanceActiveError)) return false;
    out('');
    for (const line of runningInstanceText(e)) out(line);
    return true;
  };
  // 016C: a new form is applied only after a complete, checked copy exists, and never while another window uses the database.
  try {
    const copy = fs.existsSync(dbPath) ? copyBeforeUpdate(dbPath, new Date()) : null;
    if (copy !== null) {
      out(`The database gets a new form (${copy.from} to ${copy.to}). A checked copy was saved first:`);
      out(`  ${copy.file}`);
    }
  } catch (e) {
    if (occupied(e)) return 2;
    throw e;
  }
  const db = openDatabase(dbPath);

  // A-039-02: own the database before restart recovery can mark anything interrupted.
  let lease: InstanceLease;
  try {
    lease = acquireInstanceLease(db, { label: instanceLabel(port, process.pid) });
  } catch (e) {
    db.close();
    if (occupied(e)) return 2;
    throw e;
  }

  const live: LiveService | null =
    workRoot === undefined ? null : createLiveService({ ...hostInputs(), workRoot, repoRoot: REPO, policies, ...(claudeProgram !== undefined ? { claudeProgram } : {}), recordedLaunches: (provider) => recordedLaunches(db, provider) });
  const control = newSimulationControl({ delayMs, lateMs: 3000 });
  const coordinator = new Coordinator({ db, adapters: simulatedAdapters(control), turnDeadlineMs, instanceGuard: () => lease.assertHeld(),
    ...(live !== null ? { live: live.options, liveCouncil: live.council } : {}),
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
  const projects = createHostProjects({
    ...hostInputs(), db, repoRoot: REPO, dataDir: path.dirname(dbPath), workRoot: workRoot ?? null, instanceGuard: () => lease.assertHeld(), log: (l) => out(`[boardroom] ${l}`),
  });
  const app = createAppServer({
    db, coordinator, session, instanceId: lease.holder, userName: 'Eric', version: APP_VERSION, providers,
    staticDir: path.join(REPO, 'web', 'dist'), ...(live !== null ? { live } : {}), projects, log: (l) => out(`[boardroom] ${l}`),
  });

  /** Ends a live attempt and gives its verification a bounded time; closing the launcher ends its processes in any case. */
  const stopLiveWork = async (mayWrite: boolean): Promise<void> => {
    // First of all, so that an automatic Council sends no further turn while Boardroom closes (015A).
    coordinator.stopLiveProgress();
    const active = store.activeRun(db);
    // A live Council between two turns has nothing on its way: it is kept, and the next start shows it as paused (014A).
    const between = active?.execution === 'live' && active.mode === 'council' && coordinator.unsettledAttemptIds().length === 0;
    if (between) await coordinator.quiesce();
    const waiting = (active?.execution === 'live' && !between) || coordinator.unsettledAttemptIds().some((id) => store.run(db, store.attempt(db, id)?.run_id ?? '')?.execution === 'live');
    if (waiting) {
      out('Stopping the provider program and checking that it has ended. This can take up to a minute.');
      if (mayWrite && active?.execution === 'live') coordinator.execute({ kind: 'stop-run', actor: 'human', runId: active.id });
      live?.stopAll();
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([coordinator.quiesce(), new Promise((r) => (timer = setTimeout(r, 60_000)))]);
      clearTimeout(timer);
    }
    await live?.close();
  };
  let stopping = false;
  const shutdown = async (code: number, why: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    out(`\nBoardroom is closing (${why}).`);
    await app.close();
    if (live !== null) await stopLiveWork(code !== 3);
    await projects.close();
    clearInterval(renewal);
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
  out(live === null ? 'Live mode: off (started without --work-root).' : 'Live mode: disabled until every check in the browser passes. Nothing is checked until you ask.');
  if (claudeProgram !== undefined) out('Claude program: only the one named with --claude-program. To go back to the installed one, start without this option.');
  if (lease.tookOver) out('The previous Boardroom instance did not close cleanly; any discussion it was running is marked interrupted for your review.');
  for (const r of store.unreviewedInterrupted(db)) out(`Interrupted discussion needs review: "${r.question.slice(0, 60)}"`);
  if (!fs.existsSync(path.join(REPO, 'web', 'dist', 'index.html'))) out('The browser interface is not built yet: run npm.cmd run boardroom:install, then start again.');
  out('');
  out(`Boardroom is running at  http://127.0.0.1:${port}/`);
  out(`First time in a browser, open this link instead:`);
  out(`  http://127.0.0.1:${port}/launch/${session.launchToken}`);
  out('Keep this window open while you use Boardroom. Press Ctrl+C to close it.');
  // Reads the private storage only, after the browser can already be used. No folder of a project is looked at.
  void projects.start().catch(() => out('[boardroom] projects: the private storage could not be checked'));
  return -1;
}

main().then((code) => {
  if (code >= 0) process.exit(code);
}, (e: unknown) => {
  process.stderr.write(`Boardroom could not start: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});

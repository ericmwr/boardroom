/**
 * Boardroom M1 terminal demonstration (Assignment 006A): npm run demo
 *
 * Drives the real coordinator and SQLite persistence with SIMULATED provider
 * adapters. No real provider, no network, no sign-in. Every reply is a labelled
 * fixture.
 *
 * Options:
 *   --db <path>              database file (default: data/boardroom-demo.sqlite in the repository)
 *   --delay-ms <n>           simulated thinking time per turn (default 900)
 *   --turn-deadline-ms <n>   turn deadline for the demo (default 15000; the application default is 120000)
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Coordinator, type RunEvent } from '../coordinator.ts';
import { openDatabase, type Db } from '../db.ts';
import { acquireInstanceLease, InstanceActiveError, type InstanceLease } from '../instance-lease.ts';
import { planFor } from '../plan.ts';
import { COUNCIL_EXAMPLE } from '../providers/council-example.ts';
import { PAINTING_EXAMPLE } from '../providers/fixtures.ts';
import { PROVIDER_LABELS, isProviderId, type ProviderId } from '../providers/contract.ts';
import { SIM_BEHAVIORS, newSimulationControl, simulatedAdapters, type SimBehavior } from '../providers/simulated.ts';
import { store, newId, type ChannelRow } from '../store.ts';
import { describeRun, renderChannel, renderRun } from '../transcript.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function intOption(args: string[], name: string, dflt: number): number {
  const v = option(args, name);
  if (v === undefined) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} needs a whole number`);
  return n;
}

const HELP = `Commands:
  channels                   list channels
  new <name>                 create a channel and select it
  use <name>                 select a channel
  history                    show the selected channel's messages
  say <text>                 post a message as Eric
  ask <codex|claude|grok>    ask one agent (one attempt; you choose the question and context)
  council                    start a six-turn Council (six attempts maximum)
  example                    set up the painting-business example channel and start its Council
  council-example            the 014A demonstration: Eric's question, six invented and labelled answers
  stop | pause | resume      control the active discussion
  wait                       wait until the active discussion finishes or pauses
  runs                       list the runs of the selected channel
  show <n>                   show the transcript of run <n> from 'runs'
  fault <turn> <behavior>    simulate a behaviour at turn 1-6 for later runs (fault clear removes all)
                             behaviours: ${SIM_BEHAVIORS.join(', ')}
  ack                        acknowledge an interrupted run after reviewing it
  help | quit`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dbPath = path.resolve(option(args, '--db') ?? path.join(REPO, 'data', 'boardroom-demo.sqlite'));
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const control = newSimulationControl({ delayMs: intOption(args, '--delay-ms', 900), lateMs: 3000 });
  const db = openDatabase(dbPath);
  // 007A (A-039-02): own the database before restart recovery; a running browser application keeps it.
  let lease: InstanceLease;
  try {
    lease = acquireInstanceLease(db, { label: 'terminal demo' });
  } catch (e) {
    if (e instanceof InstanceActiveError) {
      process.stdout.write('Another Boardroom instance owns this database. Close it first, or use --db with another file. Nothing was changed.\n');
      db.close();
      process.exitCode = 2;
      return;
    }
    throw e;
  }
  const renewal = setInterval(() => lease.renew(), Math.floor(lease.ttlMs / 3));
  renewal.unref();
  const coordinator = new Coordinator({ db, adapters: simulatedAdapters(control), turnDeadlineMs: intOption(args, '--turn-deadline-ms', 15_000), instanceGuard: () => lease.assertHeld() });
  const out = (s = ''): void => void process.stdout.write(`${s}\n`);

  out('Boardroom M1 demo: offline conversation engine with SIMULATED providers.');
  out('No real provider is started; no network, sign-in or subscription is used. Replies are labelled fixtures.');
  out(`Database: ${dbPath} (history survives restarts)`);
  for (const r of store.unreviewedInterrupted(db)) out(`!! Run ${r.id} was interrupted when the application stopped. Review it with 'runs'/'show', then 'ack'.`);
  const stillActive = store.activeRun(db);
  if (stillActive !== undefined) out(`!! Run ${stillActive.id} is ${stillActive.status}. Use 'resume' or 'stop'.`);
  out(HELP);

  let channel: ChannelRow | undefined = store.channels(db)[0];
  if (channel !== undefined) out(`Selected channel: ${channel.name}`);

  coordinator.onEvent((e) => printEvent(e, out, db));

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY === true });
  // Buffer every line so typed-ahead or piped input is never lost while a discussion is printing.
  const queued: string[] = [];
  const waiting: ((l: string | null) => void)[] = [];
  let closed = false;
  rl.on('line', (l) => (waiting.length > 0 ? waiting.shift()!(l) : queued.push(l)));
  rl.on('close', () => {
    closed = true;
    for (const w of waiting.splice(0)) w(null);
  });
  const nextLine = (prompt: string): Promise<string | null> => {
    process.stdout.write(prompt);
    if (queued.length > 0) return Promise.resolve(queued.shift()!);
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => waiting.push(resolve));
  };
  const ask = async (q: string): Promise<string> => ((await nextLine(q)) ?? '').trim();
  const show = (r: { ok: boolean; message?: string; note?: string; code?: string }): void => {
    if (!r.ok) out(`Refused (${r.code}): ${r.message}`);
    else if (r.note !== undefined) out(r.note);
  };

  const startDiscussion = async (mode: 'ask' | 'council', provider?: ProviderId, preset?: { question: string; select: 'all' | 'none' }): Promise<void> => {
    if (channel === undefined) return out('Select or create a channel first.');
    const question = preset?.question ?? (await ask('Question: '));
    if (question.length === 0) return out('No question; nothing started.');
    const history = store.messages(db, channel.id);
    let selected: string[] = [];
    if (preset?.select === 'all') selected = history.map((m) => m.id);
    else if (preset === undefined && history.length > 0) {
      out('Channel history:');
      for (const l of renderChannel(db, channel.id)) out(`  ${l.replace(/\s+/g, ' ').slice(0, 110)}${l.length > 110 ? '...' : ''}`);
      const pick = await ask("Share which messages? (numbers like '1 3', 'all', or Enter for none): ");
      if (pick === 'all') selected = history.map((m) => m.id);
      else if (pick.length > 0) {
        for (const n of pick.split(/[\s,]+/)) {
          const m = history.find((h) => String(h.seq) === n);
          if (m === undefined) return out(`No message #${n}; nothing started.`);
          selected.push(m.id);
        }
      }
    }
    out('--- Preview: exactly this will be shared with every participant ---');
    for (const id of selected) {
      const m = history.find((h) => h.id === id)!;
      out(`  #${m.seq} ${m.author_kind === 'human' ? 'Eric' : PROVIDER_LABELS[m.provider!]}: ${m.text}`);
    }
    if (selected.length === 0) out('  (no channel history)');
    out(`  Question: ${question}`);
    const turns = planFor(mode, provider ?? null);
    out(`  ${mode === 'council' ? 'Council: Codex, Claude, Grok answer independently; Grok critiques; Claude responds; Codex summarizes.' : `Ask: ${PROVIDER_LABELS[provider!]} only, no follow-up.`} ${turns.length} attempt(s) maximum.`);
    out('  Participants may receive this text and later replies through their providers (simulated here).');
    if (preset === undefined && (await ask('Start? (y/n) ')).toLowerCase() !== 'y') return out('Not started.');
    const r = coordinator.execute({
      kind: 'start-run', actor: 'human', requestId: newId('req'), channelId: channel.id, mode, question, contextMessageIds: selected,
      ...(mode === 'ask' ? { provider } : {}),
    });
    show(r);
  };

  out("Type 'example' to watch the painting-business Council, or 'help'.");
  for (;;) {
    const raw = await nextLine('> ');
    if (raw === null) break; // input closed
    const line = raw.trim();
    const [cmd = '', ...rest] = line.split(/\s+/);
    const arg = rest.join(' ');
    const active = store.activeRun(db);
    try {
      switch (cmd) {
        case '':
          break;
        case 'help':
          out(HELP);
          break;
        case 'quit':
        case 'exit':
          rl.close();
          if (store.activeRun(db)?.status === 'running' || store.activeRun(db)?.status === 'stopping') out('A discussion is still running; it will be marked interrupted on the next start.');
          lease.release();
          db.close();
          process.exit(0);
        case 'channels':
          for (const c of store.channels(db)) out(`${c.id === channel?.id ? '*' : ' '} ${c.name}`);
          break;
        case 'new': {
          const r = coordinator.execute({ kind: 'create-channel', actor: 'human', name: arg });
          show(r);
          if (r.ok) channel = store.channel(db, r.channelId!);
          break;
        }
        case 'use':
          channel = store.channelByName(db, arg) ?? channel;
          out(channel?.name === arg ? `Selected channel: ${arg}` : `No channel "${arg}".`);
          break;
        case 'history':
          if (channel === undefined) out('Select a channel first.');
          else for (const l of renderChannel(db, channel.id)) out(l);
          break;
        case 'say':
          if (channel === undefined) out('Select a channel first.');
          else show(coordinator.execute({ kind: 'post-message', actor: 'human', requestId: newId('req'), channelId: channel.id, text: arg }));
          break;
        case 'ask':
          if (!isProviderId(arg)) out('Usage: ask codex | ask claude | ask grok');
          else await startDiscussion('ask', arg);
          break;
        case 'council':
          await startDiscussion('council');
          break;
        case 'example': {
          let ch = store.channelByName(db, PAINTING_EXAMPLE.channel);
          if (ch === undefined) {
            const r = coordinator.execute({ kind: 'create-channel', actor: 'human', name: PAINTING_EXAMPLE.channel });
            ch = store.channel(db, r.ok ? r.channelId! : '')!;
            for (const text of PAINTING_EXAMPLE.history) coordinator.execute({ kind: 'post-message', actor: 'human', requestId: newId('req'), channelId: ch.id, text });
          }
          channel = ch;
          out(`Selected channel: ${ch.name}`);
          await startDiscussion('council', undefined, { question: PAINTING_EXAMPLE.question, select: 'all' });
          break;
        }
        case 'council-example': {
          const made = store.channelByName(db, COUNCIL_EXAMPLE.channel) === undefined ? coordinator.execute({ kind: 'create-channel', actor: 'human', name: COUNCIL_EXAMPLE.channel }) : { ok: true as const };
          show(made);
          channel = store.channelByName(db, COUNCIL_EXAMPLE.channel) ?? channel;
          await startDiscussion('council', undefined, { question: COUNCIL_EXAMPLE.question, select: 'none' });
          break;
        }
        case 'stop':
        case 'pause':
        case 'resume':
          if (active === undefined) out('No active discussion.');
          else show(coordinator.execute({ kind: `${cmd}-run`, actor: 'human', runId: active.id }));
          break;
        case 'wait':
          if (active !== undefined) await coordinator.settled(active.id);
          break;
        case 'runs':
          if (channel === undefined) out('Select a channel first.');
          else store.runs(db, channel.id).forEach((r, i) => out(`${i + 1}. ${r.created_at} ${describeRun(r)}`));
          break;
        case 'show': {
          const r = channel === undefined ? undefined : store.runs(db, channel.id)[Number(arg) - 1];
          if (r === undefined) out("Usage: show <n> (see 'runs')");
          else for (const l of renderRun(db, r.id)) out(l);
          break;
        }
        case 'ack': {
          const r = store.unreviewedInterrupted(db)[0];
          if (r === undefined) out('No interrupted run needs review.');
          else show(coordinator.execute({ kind: 'acknowledge-interrupted', actor: 'human', runId: r.id }));
          break;
        }
        case 'fault': {
          if (arg === 'clear') {
            control.faults.clear();
            out('Simulated faults cleared.');
            break;
          }
          const [turn, behavior] = rest;
          const n = Number(turn);
          if (!Number.isInteger(n) || n < 1 || n > 6 || !SIM_BEHAVIORS.includes(behavior as SimBehavior)) out(`Usage: fault <1-6> <${SIM_BEHAVIORS.join('|')}>`);
          else {
            control.faults.set(n, behavior as SimBehavior);
            out(`Turn ${n} will simulate '${behavior}' in later runs.`);
          }
          break;
        }
        default:
          out(`Unknown command '${cmd}'. Type 'help'.`);
      }
    } catch (e) {
      out(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (store.activeRun(db)?.status === 'running') {
    const r = store.activeRun(db)!;
    await coordinator.settled(r.id);
  }
  await coordinator.quiesce();
  clearInterval(renewal);
  lease.release();
  db.close();
}

function printEvent(e: RunEvent, out: (s?: string) => void, db: Db): void {
  const d = e.data;
  const name = (p: unknown): string => (isProviderId(p) ? `${PROVIDER_LABELS[p]} [SIMULATED]` : String(p));
  switch (e.type) {
    case 'run_started':
      out(`>> ${d.mode === 'council' ? 'Council' : 'Ask'} started (${String(d.attemptLimit)} attempt(s) maximum).`);
      break;
    case 'attempt_dispatched':
      out(`.. Turn ${String(d.turn)}: ${name(d.speaker)} is speaking (${String(d.role)}); attempts left after this one: ${String(d.attemptsRemaining)}. Type 'stop' to stop.`);
      break;
    case 'turn_completed': {
      out('');
      out(`== Turn ${String(d.turn)} | ${name(d.speaker)} | ${String(d.role)} ==`);
      out(store.message(db, String(d.messageId))?.text ?? '');
      out('');
      break;
    }
    case 'attempt_failed':
      out(`!! Turn ${String(d.turn)} (${name(d.speaker)}) ended ${String(d.outcome)}: ${(d.reasons as string[]).join('; ')}. Nothing from this attempt enters the discussion.`);
      break;
    case 'late_result_rejected':
      out(`!! A late result for attempt ${String(d.attemptId)} arrived and was rejected.`);
      break;
    case 'pause_requested':
      out('.. Pause requested: no further turn will be dispatched.');
      break;
    case 'run_paused':
      out(`|| Discussion paused before turn ${String(d.nextTurn)}${d.reason !== undefined ? ` (${String(d.reason)})` : ''}. 'resume' continues, 'stop' ends it.`);
      break;
    case 'run_resumed':
      out('>> Discussion resumed.');
      break;
    case 'run_completed':
      out(`>> Discussion complete: ${String(d.turns)} turn(s), ${String(d.attemptsUsed)} attempt(s).`);
      break;
    case 'run_incomplete':
      out(`!! Discussion INCOMPLETE: ${String(d.reason)}. No verdict is reported.`);
      break;
    case 'run_cancelled':
      out(`!! Discussion stopped${d.unresolvedWork === true ? '; simulated work is still settling and blocks new launches until it does' : ''}.`);
      break;
    default:
      break;
  }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((e: unknown) => {
    process.stderr.write(`Boardroom demo failed: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  });
}

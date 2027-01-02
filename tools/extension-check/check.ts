/**
 * The question-free extension check (Assignments 016D-1E, 016D-1F): three starts of the
 * reviewed Claude Code, one after the other, each in a new empty folder nobody
 * is signed in to. Each gets two messages, `initialize` and `reload_plugins`,
 * and never a question, so no model is asked and no launch of a budget is used.
 *
 * The program runs inside the pinned containment launcher, as in every other
 * start. Standard input stays open until both answers are there and is closed
 * then; whatever does not end by itself is ended with the whole job. The
 * second message is sent only after the first answer was judged, and never after
 * a line that was not understood. A danger (ENDS_ALL, or anything about processes,
 * folders, the network or other places) ends the whole check; a start that was
 * only not understood does not take the other starts away (016D-1F), and the
 * result is REVIEW in both cases.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildLauncherInvocation, checkContainmentAvailable, CONTAINMENT_LIMITS, type ContainmentConfig, LAUNCHER_PROTOCOL, LAUNCHER_VERSION, LauncherChannel } from '../../src/m0/windows-containment.ts';
import { Answers, nothingSaid, type Said, STILL_READABLE, type StopWord } from './answers.ts';
import { Barrier, type NetworkProblem, type Tries } from './barrier.ts';
import { CheckFolder, type FolderProblem, type Made } from './folder.ts';
import { checkArguments, checkEnvironment, type Request, requestLine, type Setup, SETUPS } from './setup.ts';

export const TIME = { answerMs: 60_000, endMs: 15_000 } as const;

export interface CheckParts {
  /** Existing folder in which every start gets its own new one. */
  parent: string;
  /** `problem` is asked directly before every start; a fixed word or null. */
  program: { file: string; prefix: readonly string[]; problem: () => string | null };
  containment: ContainmentConfig;
  windows: { systemRoot: string; systemDrive: string };
  /** Digest per named place outside the check; compared before and after. */
  outside: () => Record<string, string>;
  /** Why the PC does not count as disconnected; asked directly before and after every start. */
  network: () => NetworkProblem | null;
  time?: { answerMs: number; endMs: number };
}

export interface Start {
  setup: Setup;
  reached: 'nothing' | 'started' | 'initialized' | 'reloaded';
  /** Why it was ended early, or null. */
  stop: StopWord | 'refused-before-start' | 'launcher' | 'no-answer-in-time' | 'ended-before-answer' | null;
  /** Fixed word for a refusal before the start. */
  refusal: string | null;
  ended: 'by-itself' | 'by-itself-with-an-error-code' | 'by-boardroom' | null;
  said: Said;
  /** Every process of the job is proven to have ended. */
  settled: boolean;
  /** Processes in the job beside the program, when it ended; null when it was not reported. */
  otherProcesses: number | null;
  errorTextBytes: number;
  tries: Tries;
  made: Made | FolderProblem | null;
  folder: 'removed' | 'kept' | FolderProblem | null;
  outsideChanged: string[];
  /** The network answer after the end; null: still disconnected. What was in between is not known. */
  networkAfter: NetworkProblem | null;
}

async function startOnce(p: CheckParts, setup: Setup): Promise<Start> {
  const r: Start = { setup, reached: 'nothing', stop: null, refusal: null, ended: null, said: nothingSaid(), settled: true, otherProcesses: null, errorTextBytes: 0, tries: { anthropic: 0, downloads: 0, other: 0, unreadable: 0 }, made: null, folder: null, outsideChanged: [], networkAfter: null };
  const refuse = (word: string): Start => ({ ...r, stop: 'refused-before-start', refusal: word });
  if (!checkContainmentAvailable(p.containment).ok) return refuse('containment');
  const time = p.time ?? TIME;
  const before = p.outside();
  let folder: CheckFolder;
  try {
    folder = new CheckFolder(p.parent, `extension-check-${randomBytes(8).toString('hex')}`);
  } catch {
    return refuse('folder');
  }
  const barrier = await Barrier.start();
  try {
    const id = randomUUID();
    const call = buildLauncherInvocation(p.containment, p.program.file, [...p.program.prefix, ...checkArguments(setup)], id);
    // Nothing is awaited between these two checks and the start.
    const problem = 'refused' in call ? 'command-line' : p.network() ?? p.program.problem();
    if (problem !== null || 'refused' in call) Object.assign(r, { stop: 'refused-before-start', refusal: problem });
    else await run(p, r, folder, call, id, checkEnvironment(folder.root, barrier.port, p.windows), time);
  } catch {
    r.stop = 'launcher'; // `settled` says whether a process may exist
  } finally {
    await barrier.close();
  }
  r.tries = { ...barrier.tries };
  if (r.refusal === null) r.networkAfter = p.network();
  if (!r.settled) r.folder = 'kept';
  else {
    r.made = folder.list();
    r.folder = typeof r.made === 'string' ? r.made : (folder.remove() ?? 'removed');
  }
  const after = p.outside();
  r.outsideChanged = Object.keys(before).filter((k) => before[k] !== after[k]);
  return r;
}

async function run(p: CheckParts, r: Start, folder: CheckFolder, call: Exclude<ReturnType<typeof buildLauncherInvocation>, { refused: string }>, id: string, env: Record<string, string>, time: { answerMs: number; endMs: number }): Promise<void> {
  const answers = new Answers();
  r.said = answers.said;
  r.settled = false;
  const child = spawn(call.file, call.args, { shell: false, windowsHide: true, cwd: folder.at('work'), env, stdio: call.stdio });
  let gone = false;
  const exited = new Promise<void>((ok) => {
    const end = (): void => {
      gone = true;
      ok();
    };
    child.once('exit', end);
    child.once('error', end);
  });
  const closed = new Promise<void>((ok) => child.once('close', () => ok()));
  const within = (what: Promise<void>, ms: number): Promise<void> => {
    let t: NodeJS.Timeout;
    return Promise.race([what, new Promise<void>((ok) => (t = setTimeout(ok, ms)))]).finally(() => clearTimeout(t));
  };
  if (child.pid === undefined) {
    await exited;
    r.settled = true; // the launcher itself never existed
    r.stop = 'launcher';
    return;
  }
  let ended = false;
  child.stdout!.once('end', () => (ended = true));
  /** Wakes the one waiting step after every piece of news. */
  let wake: () => void = () => undefined;
  const channel = new LauncherChannel(child.stdio[3] as never, () => wake());
  child.stdout!.on('data', (c: Buffer) => {
    answers.push(c); // until the output ends, also after a stop: the reader decides what is still looked at
    wake();
  });
  child.stderr!.on('data', (c: Buffer) => (r.errorTextBytes = Math.min(r.errorTextBytes + c.length, 999_999)));
  child.stdin!.on('error', () => undefined);
  void exited.then(() => wake());
  const until = async (done: () => boolean, ms: number): Promise<boolean> => {
    const end = Date.now() + ms;
    while (!done()) {
      const left = end - Date.now();
      if (left <= 0) return false;
      await within(new Promise<void>((ok) => (wake = ok)), Math.min(left, 250));
    }
    return true;
  };
  const over = (): boolean => gone || channel.ended || channel.violation !== null || channel.find('exited') !== undefined;

  const first = await channel.waitFor(() => channel.messages[0]?.msg, p.containment.readyTimeoutMs ?? CONTAINMENT_LIMITS.readyTimeoutMs);
  const contained = first?.t === 'ready' && first.protocol === LAUNCHER_PROTOCOL && first.v === LAUNCHER_VERSION && first.variant === p.containment.expectedVariant && first.attempt === id && first.inJob;
  if (!contained) r.stop = 'launcher';
  else {
    r.reached = 'started';
    const ask = async (q: Request): Promise<boolean> => {
      if (answers.said.held) {
        r.stop = 'unknown-line';
        return false;
      }
      answers.expect(q);
      child.stdin!.write(requestLine(q));
      const news = await until(() => answers.answered(q) || answers.said.stop !== null || r.stop !== null || over(), time.answerMs);
      if (answers.said.stop !== null) r.stop = answers.said.stop;
      else if (!answers.answered(q)) r.stop ??= news ? 'ended-before-answer' : 'no-answer-in-time';
      return r.stop === null;
    };
    if (await ask('initialize')) {
      r.reached = 'initialized';
      if (await ask('reload_plugins')) {
        r.reached = 'reloaded';
        child.stdin!.end();
        await until(() => answers.said.stop !== null || over(), time.endMs);
      }
    }
  }
  const own = channel.find('exited');
  r.ended = own === undefined ? 'by-boardroom' : own.code === 0 ? 'by-itself' : 'by-itself-with-an-error-code';

  // The end, in every case: the whole job, then the launcher.
  channel.sendTerminate('attempt-end');
  await channel.waitFor(() => channel.find('job-empty') ?? channel.find('job-not-empty'), p.containment.terminateTimeoutMs ?? CONTAINMENT_LIMITS.terminateTimeoutMs);
  if (channel.find('job-empty') === undefined) child.kill(); // its own handle; the job ends with the launcher
  await within(exited, CONTAINMENT_LIMITS.launcherExitTimeoutMs);
  await within(closed, 2_000);
  channel.close();
  const failed = channel.find('setup-failed');
  r.settled = gone && channel.violation === null && ((contained === true && channel.find('job-empty') !== undefined) || (failed !== undefined && ['control-channel', 'arguments', 'create-job', 'set-limits', 'verify-limits', 'stdio', 'attributes', 'create-process'].includes(failed.stage)));
  r.otherProcesses = own?.active ?? null;
  answers.end(ended);
  // What came after the last answer or during the end counts too. A danger, or output nobody could read, replaces a smaller reason.
  const last = answers.said.stop;
  if (last !== null && (r.stop === null || (ONLY_THIS_START.includes(r.stop) && !ONLY_THIS_START.includes(last)))) r.stop = last;
  if (answers.said.held) r.stop ??= 'unknown-line';
  child.stdout!.destroy();
  child.stderr!.destroy();
}

export type Verdict = 'SWITCHED_OFF' | 'STILL_LISTED' | 'NOT_REPRODUCED' | 'REVIEW';
export interface CheckResult {
  verdict: Verdict;
  /** Extensions listed in the third start; null when it gave no answer. With load errors the number may be too low. */
  ordinary: number | null;
  /** Everything that needs a look, in fixed words. */
  findings: string[];
  starts: Start[];
}

/** What needs a look about one start. An empty list: exactly what was planned. */
export function findingsOf(s: Start): string[] {
  const f: string[] = [];
  if (s.stop !== null) f.push(s.stop);
  if (s.refusal !== null) f.push(s.refusal);
  if (!s.settled) f.push('process-end-not-proven');
  if (s.folder !== 'removed' && s.folder !== null) f.push(`folder-${s.folder}`);
  if (s.networkAfter !== null) f.push(`afterwards-${s.networkAfter}`);
  if (s.outsideChanged.length > 0) f.push(...s.outsideChanged.map((w) => `outside-changed-${w}`));
  if (typeof s.made === 'object' && s.made !== null && s.made.names.includes('.credentials.json')) f.push('sign-in-file-made');
  return f;
}

/**
 * Stops that only say that a start was not understood or not finished. They let the
 * next start follow because everything the program said was read to its end as
 * whole lines, without a turn, a request or an account (A-106-01), and the job is
 * proven empty. Output that could not be read (`not-json`, `line-too-long`,
 * `too-much-output`, `output-not-read-to-its-end`) is not here: a danger behind it
 * would not be seen.
 */
const ONLY_THIS_START: readonly string[] = [...STILL_READABLE, 'unknown-line', 'no-answer-in-time', 'ended-before-answer'];
export const endsAll = (s: Start): boolean => findingsOf(s).some((f) => !ONLY_THIS_START.includes(f));

/** Described lines that did not end the start need a review too. */
const unusual = (s: Start): string[] => (s.stop === null && s.said.shapes.length > 0 ? ['unusual-lines'] : []);

/**
 * Load errors make a list unreliable (A-102-02): an extension that failed to load
 * is missing from it. So an empty `proposed` list is no proof that the setting
 * works, an empty `default` list none that nothing is built in, and an `ordinary`
 * list may be too short. Any number but 0, in any start, needs a review. It does
 * not end the check: an error count is an observation, no danger, and the next
 * starts are needed to understand it.
 */
const loadErrors = (s: Start): string[] => (s.said.extensions === null || s.said.extensions.errors === 0 ? [] : ['load-errors']);

export function conclude(starts: Start[]): CheckResult {
  const findings = starts.flatMap((s) => [...findingsOf(s), ...unusual(s), ...loadErrors(s)].map((w) => `${s.setup}: ${w}`));
  const count = (setup: Setup): number | null => starts.find((s) => s.setup === setup && s.reached === 'reloaded')?.said.extensions?.entries ?? null;
  const [normal, proposed] = [count('default'), count('proposed')];
  const verdict = findings.length > 0 || starts.length !== SETUPS.length || normal === null || proposed === null || count('ordinary') === null ? 'REVIEW' : proposed > 0 ? 'STILL_LISTED' : normal > 0 ? 'SWITCHED_OFF' : 'NOT_REPRODUCED';
  return { verdict, ordinary: count('ordinary'), findings, starts };
}

export async function runCheck(p: CheckParts, onStart: (s: Setup) => void = () => undefined): Promise<CheckResult> {
  const starts: Start[] = [];
  for (const setup of SETUPS) {
    onStart(setup);
    const s = await startOnce(p, setup);
    starts.push(s);
    if (endsAll(s)) break;
  }
  return conclude(starts);
}

/** Names, sizes and times directly in a place, as one digest. No file is opened. */
function placeDigest(place: string): string {
  const one = (f: string): string => {
    const s = fs.lstatSync(f, { bigint: true });
    return `${s.isDirectory() ? 'd' : `f ${s.size}`} ${s.mtimeNs}`;
  };
  try {
    const names = fs.lstatSync(place).isDirectory() ? fs.readdirSync(place).sort() : [];
    return createHash('sha256').update([one(place), ...names.map((n) => `${n} ${one(path.join(place, n))}`)].join('\n')).digest('hex');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : `unread ${randomUUID()}`;
  }
}

/** The places in which Claude Code of this Windows user normally keeps something. */
export function outsidePlaces(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const places: [string, string | undefined, string][] = [
    ['personal-claude-folder', env.USERPROFILE, '.claude'], ['personal-claude-settings', env.USERPROFILE, '.claude.json'],
    ['claude-cache', env.LOCALAPPDATA, 'claude-cli-nodejs'], ['anthropic-profile', env.APPDATA, 'Anthropic'], ['boardroom-claude-folder', env.LOCALAPPDATA, path.join('Boardroom', 'providers', 'claude')],
  ];
  return Object.fromEntries(places.map(([w, root, rel]) => [w, root === undefined ? 'no-root' : placeDigest(path.join(root, rel))]));
}

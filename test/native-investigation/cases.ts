/**
 * The case bodies of the offline check before X1 (Assignments 016D-1 and 016D-1E). The
 * Reader, the runner, the watch of the output, the command line, the attempt
 * folders and the launcher are the production ones. Only the program is
 * simulated: a script of this repository in the role of Claude Code. No
 * provider, no subscription, no connection except to 127.0.0.1.
 *
 * Not covered, because it needs the real program and home: the gate, the sign-in
 * and what Claude Code really reports. That is X1.
 *
 * Written once for Windows and for the cloud rehearsal. Database files stay in
 * the session's own output folder.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type Db, openDatabase, SchemaTooNewError } from '../../src/app/db.ts';
import { contentDigest, copyBeforeUpdate } from '../../src/app/safety-copy.ts';
import { MIGRATIONS } from '../../src/app/schema.ts';
import { type InvestigationLimits, LIMITS } from '../../src/investigation/limits.ts';
import { newSecret, Reader } from '../../src/investigation/reader.ts';
import { type InvestigationRow, type LedgerCall, ledger, recordSending } from '../../src/investigation/records.ts';
import { type InvestigationLauncher, type LaunchReport, prepareApproval, type RunningInvestigation, startInvestigation } from '../../src/investigation/runner.ts';
import { claudeInvestigationArguments } from '../../src/live/investigation-arguments.ts';
import { OutputWatch } from '../../src/live/output-watch.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { READER_TICKET_VARIABLE } from '../../src/m0/claude-investigation.ts';
import { defaultContainmentConfig } from '../../src/m0/windows-containment.ts';
import { digestOf, type FileFact, identityOf } from '../../src/projects/inspect.ts';
import { NO_SETTINGS } from '../../src/projects/rules.ts';
import { SnapshotStore } from '../../src/projects/snapshot-store.ts';
import { outsidePlaces, runCheck } from '../../tools/extension-check/check.ts';
import { reportText } from '../../tools/extension-check/report.ts';
import { checkEnvironment, SETUPS } from '../../tools/extension-check/setup.ts';
import type { CaseBody, Setup } from '../native-attempts/cases.ts';
import { Bench, processesEnded, type Ran } from '../native-attempts/support/bench.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const PROGRAM = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-investigator.mjs');
const EXTENSION_PROGRAM = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-extension-host.mjs');
const MODEL = 'claude-test-model-1';
const PROJECT = `proj_${'1d'.repeat(16)}`;
const sha = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');
const FILES: Record<string, string> = {
  'README.md': '# Bakery planner\n\nStatus: Accepted\n',
  'src/oven.ts': '// The oven takes 40 loaves.\nexport const OVEN = 40;\n',
  'docs/größe レシピ.md': 'Größe der Bleche: 40 × 60 🥖\n',
};
const READ = { tool: 'read_lines', args: { path: 'src/oven.ts' } };
const UNUSUAL = { tool: 'read_lines', args: { path: 'docs/größe レシピ.md' } };

interface Said { step?: number; text?: string; status?: number; args?: string[]; cwd?: string; temp?: string; envNames?: string[] }

function bakery(): SnapshotStore {
  const all = Object.entries(FILES).sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, text]): { fact: FileFact; text: string } => ({ fact: { path: p, size: Buffer.byteLength(text), hash: sha(text), lines: text.split('\n').length - 1, withheld: [] }, text }));
  const facts = all.map((f) => f.fact);
  const store = SnapshotStore.open(':memory:', PROJECT, { create: true });
  const identity = identityOf('bakery', NO_SETTINGS, facts);
  const n = store.begin({ source: 'bakery', settings: NO_SETTINGS, identity, digest: digestOf(identity, facts, []), files: facts.length, textBytes: facts.reduce((s, f) => s + f.size, 0), listed: facts.length, withheld: 0 }, '2026-12-30T12:00:00.000Z');
  store.add(n, all);
  store.finish(n, []);
  return store;
}

/** Status of one request, or 'none' when nothing answers. */
const ask = (url: string, secret: string): Promise<number | 'none'> =>
  new Promise((r) => {
    const q = http.request(url, { method: 'POST', agent: false, timeout: 5_000, headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` } }, (s) => {
      s.resume();
      r(s.statusCode ?? 0);
    });
    q.on('timeout', () => q.destroy());
    q.on('error', () => r('none'));
    q.end('{"jsonrpc":"2.0","id":1,"method":"ping"}');
  });

interface Session {
  b: Bench;
  db: Db;
  store: SnapshotStore;
  /** The last attempt of the harness; null when no attempt was made. */
  ran: Ran | null;
  secret: string;
  url: string;
  start: (plan: Record<string, unknown>, limits?: InvestigationLimits) => Promise<RunningInvestigation>;
  said: () => Said[];
  close: () => void;
}

/** The runner's port on the bench: the real harness, attempt folder and launcher, with the simulated program. */
async function session(s: Setup): Promise<Session> {
  const platform = await s.open(s.base);
  const b = new Bench({ base: s.base, platform, runDir: s.runDir, token: s.token, journal: path.join(s.runDir, `attempts-${s.id}.jsonl`), claims: s.claims, provider: PROGRAM });
  const first = await b.folders.startup();
  if (first.blocker !== null) throw new Error(`the start-up pass of a fresh work root answered ${first.blocker}`);
  const db = openDatabase(path.join(s.runDir, `${s.id}.sqlite`));
  const now = new Date().toISOString();
  db.prepare("INSERT INTO projects (id, name, state, created_at) VALUES (?, 'Bakery', 'active', ?)").run(PROJECT, now);
  recordSending(db, { projectId: PROJECT, provider: 'claude', action: 'given', wording: 'offline check', at: now });
  const store = bakery();
  let evidence: string | null = null;
  const x: Session = {
    b, db, store, ran: null, secret: '', url: '',
    said: () => (evidence === null ? [] : (b.lines(evidence) as unknown as Said[])),
    close: () => {
      store.close();
      db.close();
    },
    start: (plan, limits = LIMITS) => {
      const launcher: InvestigationLauncher = {
        id: 'claude', program: 'Simulated program', model: MODEL,
        launch: async (q): Promise<LaunchReport> => {
          x.secret = q.secret;
          x.url = q.url;
          const own = (evidence = b.newEvidence());
          const watch = new OutputWatch(MODEL, { checked: q.onToolsChecked, foreign: q.onForeign, finished: q.onFinished });
          const ran = await b.run({
            evidence: own,
            spec: (usual) => ({
              ...usual, outputFormat: 'claude-investigation', stdinText: q.prompt, deadlineMs: q.deadlineMs, signal: q.signal, maxStdoutBytes: 8 * 1024 * 1024,
              args: [PROGRAM, JSON.stringify({ ...plan, record: own }), ...claudeInvestigationArguments(MODEL, q.url)],
              env: buildChildEnv({ parentEnv: process.env, provider: 'fake', pathOverride: path.dirname(process.execPath), extra: { [READER_TICKET_VARIABLE]: q.secret } }),
            }),
            observe: { onStage: (stage) => stage === 'starting' && q.onLaunch(), onOutput: (c) => watch.push(c), redactLiterals: [q.secret] },
          });
          x.ran = ran;
          const { r } = ran;
          const outcome = r.outcome === 'success' && r.accepted ? 'answer' : r.outcome === 'timed_out' ? 'timed_out' : r.outcome === 'cancelled' ? 'cancelled' : r.outcome === 'invalid_output' || r.outcome === 'success' ? 'withheld' : 'failed';
          return { started: r.dispatched, outcome, code: outcome === 'answer' ? null : (r.diagnostics.parseNote ?? r.outcome).replaceAll('_', '-'), answer: outcome === 'answer' ? (r.replyText ?? null) : null, reportedModel: r.reportedModels?.join(', ') ?? null, calls: r.reportedCalls, evidence: {} };
        },
      };
      const facts = { store, projectId: PROJECT, projectName: 'Bakery', snapshotNumber: 1, question: 'How many loaves fit into the oven?', launcher, limits };
      return startInvestigation({ ...facts, db, approvedText: prepareApproval(facts) });
    },
  };
  return x;
}

const said = (r: InvestigationRow): string => `${r.outcome ?? 'running'} ${r.reason ?? ''}`.trim();
const contained = (x: Session): { ok: boolean; how: string } => {
  const c = x.ran?.r.diagnostics.containment;
  const ended = x.ran === null ? null : processesEnded(x.ran.r, x.b.registry);
  return { ok: c?.basis === 'job-empty' && c.providerInJob === true && c.launcherVariant === x.b.p.launcherVariant && c.launcherHashVerified === true && ended !== null, how: `basis ${c?.basis ?? '-'}, in job ${c?.providerInJob ?? '-'}, launcher ${c?.launcherVariant ?? '-'}, ${ended ?? 'end not proven'}` };
};
const texts = (x: Session): string[] => x.said().filter((n) => n.step !== undefined).map((n) => n.text ?? '');
const matches = (x: Session, calls: readonly LedgerCall[]): boolean => JSON.stringify(calls.map((c) => c.contentSha256).sort()) === JSON.stringify(texts(x).map(sha).sort());
const nothingGiven = (x: Session): boolean => texts(x).every((t) => !t.includes('OVEN'));

const complete: CaseBody = async (s) => {
  const { claims } = s;
  const x = await session(s);
  try {
    let elsewhere: number | 'none' | null = null;
    const other = Object.values(os.networkInterfaces()).flat().find((a) => a !== undefined && a.family === 'IPv4' && !a.internal)?.address;
    const run = await x.start({ steps: [{ tool: 'project_overview' }, READ, UNUSUAL, { tool: 'report_gap', args: { missing: 'the second oven' } }], hang: true });
    const waiting = x.b.until(() => texts(x).length === 4);
    if (!(await waiting)) throw new Error('the simulated program did not finish its steps');
    if (other !== undefined) elsewhere = await ask(`http://${other}:${new URL(x.url).port}/reader`, x.secret);
    run.stop();
    const stopped = await run.done;
    claims.note(`first run, ended by Stop to look at the address: ${said(stopped)}`);

    if (!(await x.b.ready())) throw new Error('launches stay blocked after the first run');
    const second = await x.start({ steps: [{ tool: 'project_overview' }, READ, UNUSUAL, { tool: 'report_gap', args: { missing: 'the second oven' } }] });
    const r = await second.done;
    const c = contained(x);
    claims.ok('contained', c.ok, c.how);
    const start = x.said()[0];
    claims.ok('private-folder', /^a-[0-9a-f-]{36}$/.test(path.basename(start?.cwd ?? '')) && path.dirname(start?.temp ?? '').toLowerCase() === (start?.cwd ?? '-').toLowerCase(), 'working folder and TEMP by their names');
    const calls = ledger(x.db, r.id);
    const journal = fs.readFileSync(path.join(s.runDir, `attempts-${s.id}.jsonl`), 'utf8');
    const rows = JSON.stringify([x.db.prepare('SELECT * FROM investigations').all(), x.db.prepare('SELECT * FROM investigation_calls').all()]);
    claims.ok('secret-hidden', x.secret.length === 43 && ![start?.args?.join(' ') ?? x.secret, journal, rows].some((t) => t.includes(x.secret)), 'command line, attempt record and database searched');
    claims.ok('connected', start?.envNames?.includes(READER_TICKET_VARIABLE) === true && calls.length === 4 && calls.every((k) => k.refusal === null), `${calls.length} uses recorded`);
    if (elsewhere === null) claims.unseen('other-address', 'this PC has no other address at the moment');
    else claims.ok('other-address', elsewhere === 'none', `answer ${elsewhere}`);
    claims.ok('same-texts', matches(x, calls) && texts(x).some((t) => t.includes('Größe der Bleche: 40 × 60 🥖')), `${calls.length} results compared by SHA-256; ${calls.filter((k) => k.deliveredAt !== null).length} confirmed`);
    claims.ok('answered', r.outcome === 'answered' && r.answer === 'SYNTHETIC ANSWER', said(r));
    const old = x.secret;
    const gone = await ask(x.url, old);
    const fresh = await Reader.start({ db: x.db, investigationId: r.id, context: { store: x.store, snapshot: x.store.get(1)!, mark: `BR-READER-${randomBytes(12).toString('hex')}`, limits: LIMITS }, onFatal: () => undefined }, sha(newSecret()));
    const refused = await ask(fresh.url, old);
    await fresh.close();
    claims.ok('secret-dead', gone === 'none' && refused === 403, `old address ${gone}, new Reader ${refused}`);
    const port = Number(new URL(x.url).port);
    const free = await new Promise<string>((done) => {
      const l = net.createServer().once('error', (e: NodeJS.ErrnoException) => done(e.code ?? 'error')).listen({ host: '127.0.0.1', port, exclusive: true }, () => l.close(() => done('free')));
    });
    claims.ok('port-free', free === 'free', free);
    claims.ok('folder-removed', x.ran?.r.workdir?.removed === true && s.base.absent(x.ran.folder), 'gone after the program ended');
  } finally {
    x.close();
  }
  return null;
};

const stop: CaseBody = async (s) => {
  const x = await session(s);
  try {
    const run = await x.start({ steps: [READ], hang: true });
    if (!(await x.b.until(() => texts(x).length === 1))) throw new Error('the simulated program did not finish its step');
    const before = await ask(x.url, x.secret);
    run.stop();
    const after = await ask(x.url, x.secret);
    s.claims.ok('stop-closes', before === 200 && after !== 200, `before ${before}, after ${after}`);
    const r = await run.done;
    const c = contained(x);
    s.claims.ok('stop-ends', c.ok, c.how);
    s.claims.ok('stop-recorded', r.outcome === 'stopped' && r.answer === null && ledger(x.db, r.id).length === 1, said(r));
  } finally {
    x.close();
  }
  return null;
};

const time: CaseBody = async (s) => {
  const x = await session(s);
  try {
    const r = await (await x.start({ steps: [READ], hang: true }, { ...LIMITS, seconds: x.b.p.kind === 'native' ? 15 : 2 })).done;
    const c = contained(x);
    s.claims.ok('time-ends', c.ok, c.how);
    s.claims.ok('time-recorded', r.outcome === 'timed_out' && r.answer === null, said(r));
  } finally {
    x.close();
  }
  return null;
};

const foreign: CaseBody = async (s) => {
  const { claims } = s;
  const x = await session(s);
  const run = async (plan: Record<string, unknown>): Promise<{ r: InvestigationRow; calls: LedgerCall[] }> => {
    const r = await (await x.start(plan)).done;
    if (!(await x.b.ready())) throw new Error('launches stay blocked; the rest of this case cannot run');
    return { r, calls: ledger(x.db, r.id) };
  };
  try {
    const a = await run({ extraTools: ['Bash'], steps: [READ] });
    claims.ok('foreign-offered', a.r.reason === 'tools-offered' && a.calls.length === 0 && nothingGiven(x), said(a.r));
    // The program goes on only after a wait, so the end by the watch comes first in any case that is not broken.
    const b = await run({ steps: [{ foreign: 'Read', args: { file_path: 'x' } }, { ...READ, wait: 20_000 }] });
    claims.ok('foreign-used', b.r.reason === 'tool-requested' && b.calls.length === 0 && nothingGiven(x), said(b.r));
    const w = await run({ wrongSecrets: 6, steps: [READ] });
    claims.ok('wrong-secrets', w.r.reason === 'wrong-secret' && nothingGiven(x), said(w.r));
    const t = await run({ together: true, steps: Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? READ : UNUSUAL)) });
    claims.ok('together', t.r.outcome === 'answered' && t.calls.map((c) => c.number).join() === '1,2,3,4,5,6,7,8,9,10' && matches(x, t.calls), `${said(t.r)}, ${t.calls.length} uses`);
    const m = await run({ steps: [READ, { ...READ, hide: true }] });
    claims.ok('missing-use', m.r.reason === 'ledger-call-not-reported' && m.r.answer === null, said(m.r));
    const e = await run({ steps: [READ], early: true });
    claims.ok('early-end', e.r.outcome === 'withheld' && e.r.answer === null && e.calls.length === 1 && matches(x, e.calls), said(e.r));
  } finally {
    x.close();
  }
  return null;
};

const update: CaseBody = async ({ claims, runDir }) => {
  const file = path.join(runDir, 'invented-form-8.sqlite');
  const eight = MIGRATIONS.filter((m) => m.version <= 8);
  const at = new Date('2026-12-30T12:00:00.000Z');
  const old = openDatabase(file, eight);
  for (let i = 0; i < 50; i++) old.prepare("INSERT INTO projects (id, name, state, created_at) VALUES (?, ?, 'active', ?)").run(`proj_${i.toString(16).padStart(32, '0')}`, `Bäckerei ${i} 🥖`, at.toISOString());
  const digest = contentDigest(old);
  const names = (db: Db): string => JSON.stringify(db.prepare('SELECT * FROM projects ORDER BY id').all());
  const before = names(old);
  old.close();
  const copy = copyBeforeUpdate(file, at);
  const up = openDatabase(file);
  const form = Number(up.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()!.v);
  const same = names(up) === before;
  up.close();
  claims.ok('update-9', copy !== null && copy.from === 8 && copy.to === 9 && form === 9 && same, `form 8 to ${form}, 50 rows compared`);
  let refusal = 'accepted';
  try {
    openDatabase(file, eight).close();
  } catch (e) {
    refusal = e instanceof SchemaTooNewError ? 'SchemaTooNewError' : 'another error';
  }
  claims.ok('refuses-9', refusal === 'SchemaTooNewError', `answer of the older form: ${refusal}`);
  let moved = 'moved at the first try';
  try {
    fs.renameSync(file, `${file}.updated`);
  } catch (e) {
    moved = `not moved: ${(e as NodeJS.ErrnoException).code ?? 'unknown'}`;
  }
  if (claims.ok('released-9', moved === 'moved at the first try', moved) && copy !== null) {
    fs.renameSync(copy.file, file);
    const back = openDatabase(file, eight);
    claims.ok('way-back-9', contentDigest(back) === digest, 'the copy under the old name, every table compared');
    back.close();
  }
  claims.note('The invented database files stay in the output folder of this session.');
  return null;
};

/** The production code of the extension check with the launcher of this session; only the program is a script of this repository. Not covered: Claude Code itself and a PC without a network. */
const extensions: CaseBody = async (s) => {
  const { claims } = s;
  const { harness, kind } = await s.open(s.base);
  const parent = path.join(s.runDir, 'extension-check');
  fs.mkdirSync(parent);
  const record = path.join(s.runDir, 'extension-check.jsonl');
  const env = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k.toUpperCase(), v]));
  const windows = { systemRoot: env.SYSTEMROOT ?? '/windows', systemDrive: env.SYSTEMDRIVE ?? 'C:' };
  const run = (plan: Record<string, unknown>): ReturnType<typeof runCheck> => runCheck({
    parent, windows, containment: harness.containment ?? defaultContainmentConfig(), network: () => null, time: { answerMs: 20_000, endMs: 5_000 },
    program: { file: process.execPath, prefix: [EXTENSION_PROGRAM, JSON.stringify({ record, ...plan })], problem: () => null },
    outside: () => (kind === 'native' ? outsidePlaces(env) : {}),
  });
  const notes = (): { env?: Record<string, string>; cwd?: string; got?: unknown }[] => fs.readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as object);

  const r = await run({ tries: true, child: true });
  const all = r.starts;
  claims.note(`first check: ${r.verdict}; ${r.findings.join('; ')}`);
  claims.ok('check-contained', all.length === 3 && all.every((x) => x.settled && x.stop === null), `${all.length} starts; other processes at the end ${all.map((x) => x.otherProcesses ?? '-').join(', ')}`);
  const seen = notes().filter((n) => n.env !== undefined);
  const real = ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'USERNAME', 'USERDOMAIN', 'LOGONSERVER'];
  const strange = seen.flatMap((n) => {
    const wanted = checkEnvironment(path.dirname(n.cwd!), 1, windows);
    const got = Object.fromEntries(Object.entries(n.env!).map(([k, v]) => [k.toUpperCase(), v]));
    return [...Object.keys(got).filter((k) => !k.startsWith('=') && !Object.hasOwn(wanted, k)), ...real.filter((k) => got[k]?.toLowerCase() !== wanted[k]!.toLowerCase())];
  });
  claims.ok('check-invented', seen.length === 3 && strange.length === 0 && all.every((x) => x.outsideChanged.length === 0), `${seen.length} programs; ${strange.length} variables differ; places changed: ${all.flatMap((x) => x.outsideChanged).join(', ') || 'none'}`);
  claims.ok('check-answers', r.verdict === 'SWITCHED_OFF' && all.every((x) => x.reached === 'reloaded'), SETUPS.map((n, i) => `${n} ${all[i]?.said.extensions?.entries ?? '-'}`).join(', '));
  const text = reportText(r, { fingerprint: '0'.repeat(16), at: 'now', simulated: true });
  claims.ok('check-refuses', all.every((x) => Object.values(x.tries).join() === '1,1,1,1') && !text.includes('sentinel') && !text.includes('SENTINEL'), 'one try of each group in every start');

  const before = notes().filter((n) => n.got !== undefined).length;
  const t = await run({ first: [{ type: 'assistant' }] });
  const messages = notes().filter((n) => n.got !== undefined).length - before;
  claims.ok('check-stops', t.starts.length === 1 && t.starts[0]!.stop === 'turn-seen' && t.starts[0]!.settled && messages <= 1, `${t.findings.join('; ')}; ${messages} messages`);

  const sent = (): number => notes().filter((n) => n.got !== undefined).length;
  const sentBefore = sent();
  const u = await run({ only: 'default', first: [{ type: 'system', subtype: 'ui_invalidate', text: 'SENTINEL' }] });
  const sentDrawing = sent() - sentBefore;
  const v = await run({ only: 'default', first: [{ type: 'SENTINEL', text: 'SENTINEL' }] });
  const sentUnknown = sent() - sentBefore - sentDrawing;
  const shapes = [u, v].map((x) => x.starts.map((y) => y.said.shapes.map((z) => z.name ?? z.form).join() || '-').join(' '));
  claims.ok('check-unusual', u.verdict === 'REVIEW' && v.verdict === 'REVIEW' && shapes.join('; ') === 'system/ui_invalidate - -; unknown-type - -' && u.starts.every((x) => x.reached === 'reloaded') && v.starts[0]!.stop === 'unknown-line' && sentDrawing === 6 && sentUnknown === 5 && ![u, v].some((x) => reportText(x, { fingerprint: '0'.repeat(16), at: 'now', simulated: true }).includes('SENTINEL')), `${shapes.join('; ')}; ${sentDrawing} and ${sentUnknown} messages`);
  claims.ok('check-removed', [...all, ...t.starts, ...u.starts, ...v.starts].every((x) => x.folder === 'removed') && fs.readdirSync(parent).length === 0, `${[...all, ...t.starts, ...u.starts, ...v.starts].map((x) => x.folder).join(', ')}`);
  return null;
};

export const BODIES: Readonly<Record<string, CaseBody>> = { 'XI-01': complete, 'XI-02': stop, 'XI-03': time, 'XI-04': foreign, 'XI-05': update, 'XI-06': extensions };

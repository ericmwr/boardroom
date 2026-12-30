/**
 * Shared world of the live suite (Assignment 011A; Codex since 012A, Grok since 013A). Cloud evidence only.
 *
 * Everything Boardroom owns is real: gate, adapter, coordinator, database,
 * attempt isolation, harness and journals. Everything Windows, Anthropic, OpenAI or xAI owns
 * is simulated: the drive, the probe, the launcher, Claude Code, Codex and Grok Build
 * (test/fixtures/simulated-claude.mjs, simulated-codex.mjs, simulated-grok.mjs). The fixture's
 * "claude.exe", "codex.exe" and "grok.exe" are only hashed, never executed, and no provider is contacted.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Coordinator } from '../../src/app/coordinator.ts';
import { type Db, openDatabase } from '../../src/app/db.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { NATIVE_ATTEMPT_FS } from '../../src/attempts/root.ts';
import type { LiveGateInputs, LiveHooks } from '../../src/live/gate.ts';
import type { LiveProvider } from '../../src/live/home-config.ts';
import { type LiveAuthorization, type LivePolicies, livePolicies, type LivePolicy } from '../../src/live/policy.ts';
import type { ReviewedParts } from '../../src/live/program-parts.ts';
import { createLiveService, type LiveService, recordedLaunches } from '../../src/live/service.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyHomeInit, type HomeInitHooks } from '../../src/readiness/home-init.ts';
import type { FileProbeResult, SecurityPathResult } from '../../src/readiness/metadata-probe.ts';
import { FakeLockRegistry } from '../../src/workroot/writer-lock.ts';
import { ATTEMPTS, newWorld } from '../attempts/support.ts';
import { cloudContainment, HOST_INSPECTION, IS_WINDOWS, REPO_ROOT } from '../m0a/helpers.ts';
import { ANTHROPIC_VALID, installFakeClaudeNpm, installFakeCodexNpm, installFakeGrok, mockProbe, OPENAI_VALID, type MockProbe, SDDL_A, SDDL_B, securityFixture, tempDir, WORK_ROOT, XCORP_VALID } from '../readiness/helpers.ts';
import type { World } from '../s3/support/integration-world.ts';

export const SKIP = IS_WINDOWS ? 'cloud-only: emulated Windows parts' : false;
export const SIMULATED_CLAUDE = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-claude.mjs');
export const SIMULATED_CODEX = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-codex.mjs');
export const SIMULATED_GROK = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-grok.mjs');
export const MODEL = 'claude-test-model-1';
export const CODEX_MODEL = 'gpt-0.1-test';
export const GROK_MODEL = 'grok-0.1-test';
/** Synthetic authorization: used by tests only. The repository's own values are pinned by LV-01. */
export const AUTHORIZED: LiveAuthorization = { callBudget: 5, nativeIsolationRecord: 'synthetic-record', signInConfirmed: true, model: MODEL };

/** Codex is not authorized in this world unless a test supplies this or the repository's own values (012B). */
export const CODEX_AUTHORIZED: LiveAuthorization = { ...AUTHORIZED, model: CODEX_MODEL };

/** The same for Grok (013A). */
export const GROK_AUTHORIZED: LiveAuthorization = { ...AUTHORIZED, model: GROK_MODEL };

/** What the repository held before 011B: nothing. */
export const NOTHING_AUTHORIZED: LiveAuthorization = { callBudget: 0, nativeIsolationRecord: null, signInConfirmed: false, model: null };

export interface Launch { args: string[]; stdin: string; cwd: string; envNames: string[]; home: string | null; parts?: string | null; fixed?: { http: string | null; shared: string | null; connectors: string | null }; temp: string | null; pid: number }

export interface LiveWorld {
  x: World;
  exe: string;
  exeSha256: string;
  home: string;
  codexExe: string;
  codexSha256: string;
  codexHome: string;
  grokExe: string;
  grokSha256: string;
  grokHome: string;
  stateDir: string;
  journal: string;
  probe: MockProbe;
  /** Replaces the file or security answers of the probe. */
  fileAnswer: { value: FileProbeResult };
  codexAnswer: { value: FileProbeResult };
  grokAnswer: { value: FileProbeResult };
  answers: Map<string, Partial<SecurityPathResult>>;
  /** File answers for further programs, by full path (016D-1A). */
  moreFiles: Map<string, FileProbeResult>;
  /** The program file the launcher was told to start, for every start. */
  started: () => string[];
  /** What the simulated provider does next, and which one the simulated launcher runs (askLive sets it). */
  plan: { /** Another simulated program than the usual one (016D-1). */ program?: string; [more: string]: unknown; provider?: LiveProvider; scenario: string; reply?: string; delayMs?: number; over?: Record<string, unknown>; without?: string[]; lines?: unknown[] };
  attemptLocks: FakeLockRegistry;
  inputs: Omit<LiveGateInputs, 'recordedLaunches' | 'policies'>;
  hooks: LiveHooks;
  /** Every start of a simulated provider, in order. */
  launches: () => Launch[];
  host: (p: string) => string;
}

export async function liveWorld(prefix: string, o: { launcherMode?: string; home?: boolean; codex?: 'installed' | 'home'; grok?: 'installed' | 'home' | 'parts' } = {}): Promise<LiveWorld> {
  const x = await newWorld(`live-${prefix}`);
  const { w } = x;
  w.env.PROGRAMFILES = path.join(w.root, 'Program Files');
  fs.mkdirSync(w.env.PROGRAMFILES);
  w.env.PROGRAMDATA = path.join(w.root, 'ProgramData');
  fs.mkdirSync(w.env.PROGRAMDATA);
  const app = path.join(w.localAppData, 'Boardroom');
  const stateDir = path.join(app, 'state');
  const exe = installFakeClaudeNpm(w);
  const exeSha256 = createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  const codexExe = o.codex !== undefined ? installFakeCodexNpm(w) : '';
  if (codexExe !== '') fs.appendFileSync(codexExe, 'codex'); // another identity than claude.exe
  const codexSha256 = codexExe === '' ? '' : createHash('sha256').update(fs.readFileSync(codexExe)).digest('hex');
  const grokExe = o.grok !== undefined ? installFakeGrok(w) : '';
  if (grokExe !== '') fs.appendFileSync(grokExe, 'grok');
  const grokSha256 = grokExe === '' ? '' : createHash('sha256').update(fs.readFileSync(grokExe)).digest('hex');
  const codexAnswer = { value: OPENAI_VALID };
  const grokAnswer = { value: XCORP_VALID };
  const answers: LiveWorld['answers'] = new Map([[app, { sddl: SDDL_A }], [stateDir, { sddl: SDDL_B }]]);
  const fileAnswer = { value: ANTHROPIC_VALID };
  const base = securityFixture({ workRootPath: WORK_ROOT });
  const moreFiles: LiveWorld['moreFiles'] = new Map();
  const probe = mockProbe((f) => (f === exe ? fileAnswer.value : f === codexExe ? codexAnswer.value : f === grokExe ? grokAnswer.value : (moreFiles.get(f) ?? null)), null, (r, drive) => {
    const s = base(r, drive);
    s?.paths.forEach((p, k) => {
      const node = r.nodes[k]!.path;
      if (p === null) return;
      if (p.sddl !== null && node.toLowerCase().startsWith(`${ATTEMPTS}\\`.toLowerCase())) p.sddl = SDDL_B;
      const over = answers.get(node);
      if (over !== undefined && (p.sddl !== null || over.sddl === undefined)) Object.assign(p, over);
    });
    return s;
  });
  probe.drive = x.drive.hostOf;
  const homeLocks = new FakeLockRegistry();
  const homeInit: HomeInitHooks = { lock: () => homeLocks.provider('home'), realpath: (p) => p, sleep: async () => undefined };
  for (const provider of [...(o.home !== false ? ['claude' as const] : []), ...(o.codex === 'home' ? ['codex' as const] : []), ...(o.grok === 'home' || o.grok === 'parts' ? ['grok' as const] : [])]) await applyHomeInit({ provider, platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT, probe }, () => true, homeInit);
  const grokHome = path.join(app, 'providers', 'grok');
  const parts = o.grok === 'parts' ? unpackParts(grokHome) : { archive: PARTS_ARCHIVE, checksums: '0'.repeat(64) };

  const record = path.join(tempDir('live-record'), 'launches.jsonl');
  const programs = path.join(path.dirname(record), 'programs.txt');
  const plan: LiveWorld['plan'] = { scenario: 'success' };
  const attemptLocks = new FakeLockRegistry();
  const host = (p: string): string => x.drive.hostOf(p);
  const fsOf = NATIVE_ATTEMPT_FS;
  const cfg = cloudContainment({ ...(o.launcherMode !== undefined ? { mode: o.launcherMode } : {}), terminateTimeoutMs: 1_500, readyTimeoutMs: 3_000 });
  const fixedArgs = cfg.extraArgs ?? [];
  Object.defineProperty(cfg, 'extraArgs', { enumerable: true, get: () => [...fixedArgs, '--fake-app-note', programs, '--fake-target', plan.program ?? { claude: SIMULATED_CLAUDE, codex: SIMULATED_CODEX, grok: SIMULATED_GROK }[plan.provider ?? 'claude'], '--fake-target-arg', JSON.stringify({ ...plan, record })] });
  return {
    x, exe, exeSha256, home: path.join(app, 'providers', 'claude'), codexExe, codexSha256, codexHome: path.join(app, 'providers', 'codex'), grokExe, grokSha256, grokHome, stateDir, journal: path.join(stateDir, 'attempts.jsonl'), probe, fileAnswer, codexAnswer, grokAnswer, answers, moreFiles, plan, attemptLocks, host,
    inputs: { workRoot: WORK_ROOT, platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT },
    hooks: {
      authorization: AUTHORIZED,
      codexAuthorization: NOTHING_AUTHORIZED,
      grokAuthorization: NOTHING_AUTHORIZED,
      programParts: { [grokSha256]: parts },
      approvedIdentities: [{ provider: 'claude', sha256: exeSha256, publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }, ...(codexSha256 !== '' ? [{ provider: 'codex' as const, sha256: codexSha256, publisher: 'OpenAI OpCo, LLC', version: '0.180.0', approvedIn: 'test' }] : []), ...(grokSha256 !== '' ? [{ provider: 'grok' as const, sha256: grokSha256, publisher: 'X Corp.', version: '2.0.25', approvedIn: 'test' }] : [])],
      probe, homeInit,
      attempt: {
        probe, workRootIo: x.drive, writerPresence: async () => ({ kind: 'none' }), processPath: host,
        fs: { lstat: (p) => fsOf.lstat(host(p)), readdir: (p) => fsOf.readdir(host(p)), mkdir: (p) => fsOf.mkdir(host(p)), unlink: (p) => fsOf.unlink(host(p)), rmdir: (p) => fsOf.rmdir(host(p)) },
      },
      attemptLock: () => attemptLocks.provider('attempts'),
      containment: cfg, terminateDeps: HOST_INSPECTION, verifyTimeoutMs: 1_500,
    },
    started: () => (fs.existsSync(programs) ? fs.readFileSync(programs, 'utf8').trim().split('\n') : []),
    launches: () => (fs.existsSync(record) ? fs.readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Launch) : []),
  };
}

/** Synthetic: stands for the SHA-256 of the archive, which names the unpacked folder. */
export const PARTS_ARCHIVE = '5e'.repeat(32);
/** Synthetic computer name and machine id. */
export const PARTS_HOST = `.host-${PARTS_ARCHIVE}@windows@SYNTHETIC-PC@@00000000-1111-2222-3333-444444444444`;
export const partsRoot = (home: string): string => path.join(home, 'runtime', PARTS_ARCHIVE);

/** Grok's own record of its files, from their present sizes and times. */
export function recordParts(home: string): void {
  const root = partsRoot(home);
  const names = fs.readFileSync(path.join(root, 'SHA256SUMS'), 'utf8').trimEnd().split('\n').map((l) => l.slice(68));
  fs.writeFileSync(path.join(root, '.unpacked'), names.map((n) => {
    const st = fs.lstatSync(path.join(root, n), { bigint: true });
    return `${st.size} ${st.mtimeNs} ${n}\n`;
  }).join(''));
}

/** Synthetic unpacked programs in the layout seen on Eric's PC (013A.2); returns their reviewed values. */
export function unpackParts(home: string): ReviewedParts {
  const root = partsRoot(home);
  const lines: string[] = [];
  for (const f of ['host-dist/bin/host.cjs', 'node/bin/node.exe']) {
    const p = path.join(root, ...f.split('/'));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, `synthetic ${f}`);
    lines.push(`${createHash('sha256').update(`synthetic ${f}`).digest('hex')}  ./${f}\n`);
  }
  fs.writeFileSync(path.join(root, 'SHA256SUMS'), lines.join(''));
  recordParts(home);
  for (const n of [`.lock-${PARTS_ARCHIVE}`, PARTS_HOST]) fs.writeFileSync(path.join(home, 'runtime', n), '');
  return { archive: PARTS_ARCHIVE, checksums: createHash('sha256').update(lines.join('')).digest('hex') };
}

/** The live service as the application builds it, with the simulated parts supplied. */
export function service(w: LiveWorld, db: Db, o: { policies?: LivePolicies; hooks?: Partial<LiveHooks>; policy?: Partial<LivePolicy>; now?: () => Date; claudeProgram?: string } = {}): LiveService {
  const own = o.policies ?? livePolicies();
  const policies = { claude: { ...own.claude, ...o.policy }, codex: { ...own.codex, ...o.policy }, grok: { ...own.grok, ...o.policy } };
  return createLiveService({ ...w.inputs, policies, recordedLaunches: (provider) => recordedLaunches(db, provider), ...(o.now !== undefined ? { now: o.now } : {}), ...(o.claudeProgram !== undefined ? { claudeProgram: o.claudeProgram } : {}) }, { ...w.hooks, ...o.hooks });
}

export interface Bench {
  db: Db;
  live: LiveService;
  coord: Coordinator;
  plan: LiveWorld['plan'];
  channelId: string;
  errors: unknown[];
  close: () => Promise<void>;
}

export function appOn(w: LiveWorld, o: Parameters<typeof service>[2] & { dbFile?: string; channelId?: string; maxInputChars?: number } = {}): Bench {
  const db = openDatabase(o.dbFile ?? ':memory:');
  const live = service(w, db, o);
  const errors: unknown[] = [];
  const coord = new Coordinator({ db, adapters: simulatedAdapters(newSimulationControl({ delayMs: 0 })), turnDeadlineMs: 2000, live: live.options, liveCouncil: live.council, ...(o.maxInputChars !== undefined ? { maxInputChars: o.maxInputChars } : {}), onBackgroundError: (e) => void errors.push(e) });
  const channelId = o.channelId ?? (coord.execute({ kind: 'create-channel', actor: 'human', name: 'Main' }) as { channelId: string }).channelId;
  return {
    db, live, coord, plan: w.plan, channelId, errors,
    close: async () => {
      await coord.quiesce();
      await live.close();
      db.close();
      assert.deepEqual(errors, []);
    },
  };
}

let n = 0;
const ask = (b: Bench, question: string, provider: string) => ({ channelId: b.channelId, mode: 'ask', provider, question, contextMessageIds: [], execution: 'live' });

/** Preview, then start exactly what was previewed. */
export function startLive(b: Bench, question = 'Should we buy a sprayer?', over: Record<string, unknown> = {}) {
  const provider = typeof over.provider === 'string' ? over.provider : 'claude';
  const p = b.coord.previewStart(ask(b, question, provider));
  assert.ok(p.ok, JSON.stringify(p));
  return b.coord.execute({ kind: 'start-run', actor: 'human', requestId: `live-request-${process.pid}-${n++}`, ...ask(b, question, provider), confirmedInputSha256: p.inputSha256, ...over });
}

/** Check readiness, ask one live question and wait for its end. */
export async function askLive(b: Bench, question?: string, provider: LiveProvider = 'claude') {
  await b.live[provider].check();
  assert.equal(b.live[provider].gate.blocker(), null, JSON.stringify(b.live[provider].gate.status().checks.filter((c) => c.state !== 'ok')));
  b.plan.provider = provider;
  const r = startLive(b, question, { provider });
  assert.ok(r.ok, JSON.stringify(r));
  await b.coord.quiesce();
  return outcome(b, r.runId!);
}

export function outcome(b: Bench, runId: string) {
  const run = store.run(b.db, runId)!;
  const attempt = store.attempts(b.db, runId)[0]!;
  const replies = store.messages(b.db, run.channel_id).filter((m) => m.author_kind !== 'human');
  return { run, attempt, replies };
}

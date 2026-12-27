/**
 * Shared world of the live Claude suite (Assignment 011A). Cloud evidence only.
 *
 * Everything Boardroom owns is real: gate, adapter, coordinator, database,
 * attempt isolation, harness and journals. Everything Windows or Anthropic owns
 * is simulated: the drive, the probe, the launcher and Claude Code itself
 * (test/fixtures/simulated-claude.mjs). The fixture's "claude.exe" is only
 * hashed, never executed, and no provider is contacted.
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
import { type LiveAuthorization, type LivePolicy, tightenedPolicy } from '../../src/live/policy.ts';
import { createLiveService, type LiveService, recordedLaunches } from '../../src/live/service.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyHomeInit, type HomeInitHooks } from '../../src/readiness/home-init.ts';
import type { FileProbeResult, SecurityPathResult } from '../../src/readiness/metadata-probe.ts';
import { FakeLockRegistry } from '../../src/workroot/writer-lock.ts';
import { ATTEMPTS, newWorld } from '../attempts/support.ts';
import { cloudContainment, HOST_INSPECTION, IS_WINDOWS, REPO_ROOT } from '../m0a/helpers.ts';
import { ANTHROPIC_VALID, installFakeClaudeNpm, mockProbe, type MockProbe, SDDL_A, SDDL_B, securityFixture, tempDir, WORK_ROOT } from '../readiness/helpers.ts';
import type { World } from '../s3/support/integration-world.ts';

export const SKIP = IS_WINDOWS ? 'cloud-only: emulated Windows parts' : false;
export const SIMULATED_CLAUDE = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-claude.mjs');
export const MODEL = 'claude-test-model-1';
/** Synthetic authorization: used by tests only. The repository's own values are pinned by LV-01. */
export const AUTHORIZED: LiveAuthorization = { callBudget: 5, nativeIsolationRecord: 'synthetic-record', signInConfirmed: true, model: MODEL };

/** What the repository held before 011B: nothing. */
export const NOTHING_AUTHORIZED: LiveAuthorization = { callBudget: 0, nativeIsolationRecord: null, signInConfirmed: false, model: null };

export interface Launch { args: string[]; stdin: string; cwd: string; envNames: string[]; home: string | null; temp: string | null; pid: number }

export interface LiveWorld {
  x: World;
  exe: string;
  exeSha256: string;
  home: string;
  stateDir: string;
  journal: string;
  probe: MockProbe;
  /** Replaces the file or security answers of the probe. */
  fileAnswer: { value: FileProbeResult };
  answers: Map<string, Partial<SecurityPathResult>>;
  /** What the simulated Claude does next. */
  plan: { scenario: string; reply?: string; delayMs?: number; over?: Record<string, unknown>; without?: string[] };
  attemptLocks: FakeLockRegistry;
  inputs: Omit<LiveGateInputs, 'recordedLaunches' | 'policy'>;
  hooks: LiveHooks;
  /** Every start of the simulated Claude, in order. */
  launches: () => Launch[];
  host: (p: string) => string;
}

export async function liveWorld(prefix: string, o: { launcherMode?: string; home?: boolean } = {}): Promise<LiveWorld> {
  const x = await newWorld(`live-${prefix}`);
  const { w } = x;
  w.env.PROGRAMFILES = path.join(w.root, 'Program Files');
  fs.mkdirSync(w.env.PROGRAMFILES);
  const app = path.join(w.localAppData, 'Boardroom');
  const stateDir = path.join(app, 'state');
  const exe = installFakeClaudeNpm(w);
  const exeSha256 = createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  const answers: LiveWorld['answers'] = new Map([[app, { sddl: SDDL_A }], [stateDir, { sddl: SDDL_B }]]);
  const fileAnswer = { value: ANTHROPIC_VALID };
  const base = securityFixture({ workRootPath: WORK_ROOT });
  const probe = mockProbe((f) => (f === exe ? fileAnswer.value : null), null, (r, drive) => {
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
  if (o.home !== false) await applyHomeInit({ provider: 'claude', platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT, probe }, () => true, homeInit);

  const record = path.join(tempDir('live-record'), 'launches.jsonl');
  const plan: LiveWorld['plan'] = { scenario: 'success' };
  const attemptLocks = new FakeLockRegistry();
  const host = (p: string): string => x.drive.hostOf(p);
  const fsOf = NATIVE_ATTEMPT_FS;
  const cfg = cloudContainment({ ...(o.launcherMode !== undefined ? { mode: o.launcherMode } : {}), terminateTimeoutMs: 1_500, readyTimeoutMs: 3_000 });
  const fixedArgs = cfg.extraArgs ?? [];
  Object.defineProperty(cfg, 'extraArgs', { enumerable: true, get: () => [...fixedArgs, '--fake-target', SIMULATED_CLAUDE, '--fake-target-arg', JSON.stringify({ ...plan, record })] });
  return {
    x, exe, exeSha256, home: path.join(app, 'providers', 'claude'), stateDir, journal: path.join(stateDir, 'attempts.jsonl'), probe, fileAnswer, answers, plan, attemptLocks, host,
    inputs: { workRoot: WORK_ROOT, platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT },
    hooks: {
      authorization: AUTHORIZED,
      approvedIdentities: [{ provider: 'claude', sha256: exeSha256, publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }],
      probe, homeInit,
      attempt: {
        probe, workRootIo: x.drive, writerPresence: async () => ({ kind: 'none' }), processPath: host,
        fs: { lstat: (p) => fsOf.lstat(host(p)), readdir: (p) => fsOf.readdir(host(p)), mkdir: (p) => fsOf.mkdir(host(p)), unlink: (p) => fsOf.unlink(host(p)), rmdir: (p) => fsOf.rmdir(host(p)) },
      },
      attemptLock: () => attemptLocks.provider('attempts'),
      containment: cfg, terminateDeps: HOST_INSPECTION, verifyTimeoutMs: 1_500,
    },
    launches: () => (fs.existsSync(record) ? fs.readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Launch) : []),
  };
}

/** The live service as the application builds it, with the simulated parts supplied. */
export function service(w: LiveWorld, db: Db, o: { hooks?: Partial<LiveHooks>; policy?: Partial<LivePolicy>; now?: () => Date } = {}): LiveService {
  return createLiveService({ ...w.inputs, policy: { ...tightenedPolicy(null), ...o.policy }, recordedLaunches: () => recordedLaunches(db), ...(o.now !== undefined ? { now: o.now } : {}) }, { ...w.hooks, ...o.hooks });
}

export interface Bench {
  db: Db;
  live: LiveService;
  coord: Coordinator;
  channelId: string;
  errors: unknown[];
  close: () => Promise<void>;
}

export function appOn(w: LiveWorld, o: Parameters<typeof service>[2] & { dbFile?: string; channelId?: string } = {}): Bench {
  const db = openDatabase(o.dbFile ?? ':memory:');
  const live = service(w, db, o);
  const errors: unknown[] = [];
  const coord = new Coordinator({ db, adapters: simulatedAdapters(newSimulationControl({ delayMs: 0 })), turnDeadlineMs: 2000, live: live.option, onBackgroundError: (e) => void errors.push(e) });
  const channelId = o.channelId ?? (coord.execute({ kind: 'create-channel', actor: 'human', name: 'Main' }) as { channelId: string }).channelId;
  return {
    db, live, coord, channelId, errors,
    close: async () => {
      await coord.quiesce();
      await live.close();
      db.close();
      assert.deepEqual(errors, []);
    },
  };
}

let n = 0;
const ask = (b: Bench, question: string) => ({ channelId: b.channelId, mode: 'ask', provider: 'claude', question, contextMessageIds: [], execution: 'live' });

/** Preview, then start exactly what was previewed. */
export function startLive(b: Bench, question = 'Should we buy a sprayer?', over: Record<string, unknown> = {}) {
  const p = b.coord.previewStart(ask(b, question));
  assert.ok(p.ok, JSON.stringify(p));
  return b.coord.execute({ kind: 'start-run', actor: 'human', requestId: `live-request-${process.pid}-${n++}`, ...ask(b, question), confirmedInputSha256: p.inputSha256, ...over });
}

/** Check readiness, ask one live question and wait for its end. */
export async function askLive(b: Bench, question?: string) {
  await b.live.check();
  assert.equal(b.live.gate.blocker(), null, JSON.stringify(b.live.gate.status().checks.filter((c) => c.state !== 'ok')));
  const r = startLive(b, question);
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

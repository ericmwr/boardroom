/**
 * Shared helpers for the M0A tests. Every launch made through these helpers
 * runs the fake provider; nothing here can start a genuine provider.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { probeStates } from '../../src/m0/process-tree.ts';
import { resolveExplicit } from '../../src/m0/resolve-executable.ts';
import type { HarnessContext } from '../../src/m0/spawn-attempt.ts';
import { DEFAULT_LIMITS, type ExecutionPolicy, type LaunchSpec, type OutputFormat, type ProviderId } from '../../src/m0/types.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');
export const FAKE_PROVIDER = path.join(REPO_ROOT, 'test', 'fixtures', 'fake-provider.mjs');
export const FIXTURE_DIR = path.join(REPO_ROOT, 'test', 'fixtures', 'provider-output');

export const POLICY: ExecutionPolicy = {
  mode: 'fake-only',
  fakeProviderScript: FAKE_PROVIDER,
  nodeExecutable: process.execPath,
};

/** Child PATH used by tests: only the Node runtime directory (no provider directories). */
export const SAFE_CHILD_PATH = path.dirname(process.execPath);

export const IS_WINDOWS = process.platform === 'win32';

/** Synthetic sentinel values. Never real credentials. */
export const SENTINELS: Readonly<Record<string, string>> = {
  OPENAI_API_KEY: 'SENTINEL-openai-0001',
  CODEX_API_KEY: 'SENTINEL-codex-0002',
  ANTHROPIC_API_KEY: 'SENTINEL-anthropic-0003',
  ANTHROPIC_AUTH_TOKEN: 'SENTINEL-anthropic-auth-0004',
  CLAUDE_CODE_OAUTH_TOKEN: 'SENTINEL-claude-oauth-0005',
  XAI_API_KEY: 'SENTINEL-xai-0006',
  ANTHROPIC_BASE_URL: 'https://SENTINEL-paid-endpoint.invalid/anthropic',
  OPENAI_BASE_URL: 'https://SENTINEL-paid-endpoint.invalid/openai',
};
export const SENTINEL_VALUES = Object.values(SENTINELS);

export function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `boardroom-${prefix}-`));
}

/** A synthetic parent environment: allowlisted basics from this process plus optional extras. */
export function syntheticParentEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const k of ['PATH', 'Path', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'SYSTEMROOT', 'windir', 'PATHEXT', 'USERPROFILE', 'LANG']) {
    const v = process.env[k];
    if (v !== undefined) env[k] = v;
  }
  return { ...env, ...extra };
}

let runCounter = 0;
export function newRunId(label: string): string {
  runCounter++;
  return `run-${label}-${process.pid}-${runCounter}`;
}

export interface FakeSpecOptions {
  scenario: string;
  scenarioArgs?: string[];
  provider?: ProviderId;
  outputFormat?: OutputFormat;
  runId: string;
  turnKey?: string;
  stdinText?: string;
  parentEnv?: Record<string, string>;
  providerHome?: string;
  extraEnv?: Record<string, string>;
  deadlineMs?: number;
  maxStdinBytes?: number;
  maxStdoutBytes?: number;
  maxStderrBytes?: number;
  signal?: AbortSignal;
  argsOverride?: string[];
}

export function fakeSpec(o: FakeSpecOptions): LaunchSpec {
  const provider = o.provider ?? 'fake';
  const parentEnv = o.parentEnv ?? syntheticParentEnv();
  const env = buildChildEnv({
    parentEnv,
    provider,
    pathOverride: SAFE_CHILD_PATH,
    ...(o.providerHome !== undefined ? { providerHome: o.providerHome } : {}),
    ...(o.extraEnv !== undefined ? { extra: o.extraEnv } : {}),
  });
  const spec: LaunchSpec = {
    runId: o.runId,
    turnKey: o.turnKey ?? 'turn-1',
    provider,
    outputFormat: o.outputFormat ?? 'claude',
    executable: resolveExplicit('node', process.execPath),
    args: o.argsOverride ?? [FAKE_PROVIDER, o.scenario, ...(o.scenarioArgs ?? [])],
    env,
    parentEnvNames: Object.keys(parentEnv),
    deadlineMs: o.deadlineMs ?? 20_000,
    maxStdinBytes: o.maxStdinBytes ?? DEFAULT_LIMITS.maxStdinBytes,
    maxStdoutBytes: o.maxStdoutBytes ?? DEFAULT_LIMITS.maxStdoutBytes,
    maxStderrBytes: o.maxStderrBytes ?? DEFAULT_LIMITS.maxStderrBytes,
  };
  if (o.stdinText !== undefined) spec.stdinText = o.stdinText;
  if (o.providerHome !== undefined) spec.providerHome = o.providerHome;
  if (o.signal !== undefined) spec.signal = o.signal;
  return spec;
}

export function harness(opts: { budget?: number; runIds?: string[]; journalPath?: string; logPath?: string } & Partial<HarnessContext> = {}): HarnessContext {
  const registry = opts.registry ?? new AttemptRegistry(opts.journalPath !== undefined ? { journalPath: opts.journalPath } : {});
  for (const r of opts.runIds ?? []) registry.createRun(r, opts.budget ?? 6);
  const ctx: HarnessContext = {
    registry,
    policy: POLICY,
    workRoot: opts.workRoot ?? tempDir('work'),
    redactLiterals: SENTINEL_VALUES,
    graceMs: opts.graceMs ?? 300,
    verifyTimeoutMs: opts.verifyTimeoutMs ?? 5_000,
  };
  if (opts.logPath !== undefined) ctx.logPath = opts.logPath;
  if (opts.terminateDeps !== undefined) ctx.terminateDeps = opts.terminateDeps;
  if (opts.trackerIntervalMs !== undefined) ctx.trackerIntervalMs = opts.trackerIntervalMs;
  return ctx;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function readPidFile(file: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [role, pid] = line.trim().split(' ');
    if (role === undefined || pid === undefined) continue;
    const list = out.get(role) ?? [];
    list.push(Number(pid));
    out.set(role, list);
  }
  return out;
}

export async function waitForPidCount(file: string, count: number, timeoutMs = 10_000): Promise<number[]> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const all = [...readPidFile(file).values()].flat();
    if (all.length >= count) return all;
    if (Date.now() > end) throw new Error(`timed out waiting for ${count} pids (have ${all.length})`);
    await sleep(25);
  }
}

/** Independent liveness check (not the harness's own evidence). */
export async function aliveCount(pids: readonly number[]): Promise<number> {
  const states = await probeStates(pids.map((pid) => ({ pid, startToken: null })));
  return [...states.values()].filter((s) => s === 'alive').length;
}

/** Best-effort cleanup for processes a test deliberately left alive. */
export function forceKill(pids: readonly number[]): void {
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

export function parseReplyJson<T>(replyText: string | undefined): T {
  if (replyText === undefined) throw new Error('no reply text');
  return JSON.parse(replyText) as T;
}

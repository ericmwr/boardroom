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
import { snapshotProcesses } from '../../src/m0/process-tree.ts';
import { PidClaimWatcher, checkSurvivors, safeCleanup, type CleanupReport, type SurvivorCheck } from '../../src/m0/owned-processes.ts';
import { resolveExplicit } from '../../src/m0/resolve-executable.ts';
import type { HarnessContext } from '../../src/m0/spawn-attempt.ts';
import { DEFAULT_LIMITS, type ExecutionPolicy, type LaunchSpec, type OutputFormat, type ProviderId } from '../../src/m0/types.ts';
import { sha256File, type ContainmentConfig } from '../../src/m0/windows-containment.ts';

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
  if (opts.containment !== undefined) ctx.containment = opts.containment;
  if (opts.faultHooks !== undefined) ctx.faultHooks = opts.faultHooks;
  if (opts.platform !== undefined) ctx.platform = opts.platform;
  return ctx;
}

/** Cloud fake of the Windows launcher (protocol only; NOT containment). */
export const FAKE_LAUNCHER = path.join(REPO_ROOT, 'test', 'fixtures', 'fake-launcher.mjs');

/**
 * Containment configuration that runs the Windows branch of runAttempt on
 * Linux against the protocol-faithful fake launcher. Refused on real Windows.
 */
export function cloudContainment(o: { mode?: string; readyTimeoutMs?: number; terminateTimeoutMs?: number; sha256?: string; osRelease?: string } = {}): ContainmentConfig {
  const cfg: ContainmentConfig = {
    launcherPath: FAKE_LAUNCHER,
    expectedSha256: o.sha256 ?? sha256File(FAKE_LAUNCHER),
    expectedVariant: 'cloud-fake',
    interpreter: process.execPath,
    osRelease: o.osRelease ?? '10.0.22631',
    extraArgs: o.mode === undefined ? [] : ['--fake-mode', o.mode],
  };
  if (o.readyTimeoutMs !== undefined) cfg.readyTimeoutMs = o.readyTimeoutMs;
  if (o.terminateTimeoutMs !== undefined) cfg.terminateTimeoutMs = o.terminateTimeoutMs;
  return cfg;
}

/**
 * Cloud runs of the Windows branch inspect processes with the host's own
 * process list (a Windows process list cannot be read on Linux).
 */
export const HOST_INSPECTION = { snapshot: () => snapshotProcesses(process.platform) } as const;

/** A fake-provider spec as the Windows branch sees it (the Node runtime classified as a native .exe). */
export function winFakeSpec(o: FakeSpecOptions): LaunchSpec {
  const spec = fakeSpec(o);
  return { ...spec, executable: { ...spec.executable, launcherKind: 'exe' } };
}

/** Fault-injection build of the real launcher (native Windows tests only; never used by Boardroom itself). */
export const FAULT_LAUNCHER = path.join(REPO_ROOT, 'test', 'fixtures', 'win-job-launcher', 'boardroom-job-launcher-faults.exe');
export const BREAKAWAY_PROBE = path.join(REPO_ROOT, 'test', 'fixtures', 'win-job-launcher', 'breakaway-probe.exe');

/** SHA-256 pinned for a test fixture binary in test/fixtures/win-job-launcher/SHA256SUMS. */
export function pinnedFixtureSha256(fileName: string): string {
  const sums = fs.readFileSync(path.join(REPO_ROOT, 'test', 'fixtures', 'win-job-launcher', 'SHA256SUMS'), 'utf8');
  const line = sums.split(/\r?\n/).find((l) => l.endsWith(`  ${fileName}`));
  if (line === undefined) throw new Error(`no pinned hash for ${fileName}`);
  return line.slice(0, 64);
}

/** The real fault-injection launcher with one fault enabled (native Windows only). */
export function faultContainment(fault: string | null, o: { readyTimeoutMs?: number; terminateTimeoutMs?: number } = {}): ContainmentConfig {
  const cfg: ContainmentConfig = {
    launcherPath: FAULT_LAUNCHER,
    expectedSha256: pinnedFixtureSha256('boardroom-job-launcher-faults.exe'),
    expectedVariant: 'faults',
    extraArgs: fault === null ? [] : ['--fault', fault],
  };
  if (o.readyTimeoutMs !== undefined) cfg.readyTimeoutMs = o.readyTimeoutMs;
  if (o.terminateTimeoutMs !== undefined) cfg.terminateTimeoutMs = o.terminateTimeoutMs;
  return cfg;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Fake-process bookkeeping for tests (Assignment 002.1, F-001). PIDs from the
 * fake provider's PID file are tracked together with the identity captured
 * when the claim was first seen; liveness checks and cleanup go by identity,
 * never by PID alone.
 */
export function watchPids(file: string, lifetimeMs?: number): PidClaimWatcher {
  return new PidClaimWatcher({ file, ...(lifetimeMs !== undefined ? { lifetimeMs } : {}) });
}

/** Independent liveness check of the watched processes (not the harness's own evidence). */
export async function survivors(w: PidClaimWatcher, roles?: readonly string[]): Promise<SurvivorCheck> {
  const pick = <T extends { role: string }>(xs: T[]): T[] => (roles === undefined ? xs : xs.filter((x) => roles.includes(x.role)));
  return checkSurvivors(pick(w.owned()), pick(w.unverified()));
}

/** Identity-checked cleanup for processes a test deliberately left alive. */
export async function cleanupWatched(w: PidClaimWatcher): Promise<CleanupReport> {
  return safeCleanup(w.owned(), w.unverified());
}

export function parseReplyJson<T>(replyText: string | undefined): T {
  if (replyText === undefined) throw new Error('no reply text');
  return JSON.parse(replyText) as T;
}

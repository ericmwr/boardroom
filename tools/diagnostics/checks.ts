/**
 * Diagnostic checks for M0A (Assignment 002, proposal section 8).
 *
 * Hard rules enforced here:
 * - No genuine provider executable is ever started (no version commands
 *   either; decision 9.B). Provider executables are located and classified
 *   from file-system metadata only.
 * - Credential variables are checked by NAME only (`name in process.env`).
 *   Values are never read, hashed, measured or printed.
 * - Provider configuration files are checked for existence only; contents
 *   and authentication stores are never opened.
 * - All simulated subprocess checks run the fake provider through the same
 *   launch path as the tests.
 * - No network module is imported.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { CREDENTIAL_VARIABLE_NAMES, PROVIDER_HOME_VARIABLES, PROXY_VARIABLE_NAMES, isDenylistedName, providerForVariable } from '../../src/m0/billing-guard.ts';
import { buildChildEnv, classifyChildEnvName } from '../../src/m0/child-env.ts';
import { checkSurvivors, PidClaimWatcher, type SurvivorCheck } from '../../src/m0/owned-processes.ts';
import { snapshotProcesses, terminateTree, windowsPowerShellPath, windowsTaskkillPath } from '../../src/m0/process-tree.ts';
import { isDispatchableKind, resolveExecutable, resolveExplicit } from '../../src/m0/resolve-executable.ts';
import { getLaunchLog, runAttempt, type HarnessContext } from '../../src/m0/spawn-attempt.ts';
import { DEFAULT_LIMITS, type AttemptResult, type LaunchSpec, type ProviderId, type TreeTerminationEvidence } from '../../src/m0/types.ts';
import { containmentChecks, jobEvidenceProblems } from './containment-checks.ts';
import { DiagSession } from './session.ts';

export type Status = 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT_APPLICABLE';

export type EvidenceValue = string | number | boolean | null | string[] | EvidenceValue[] | { [k: string]: EvidenceValue };

export interface CheckResult {
  id: string;
  category: 'environment' | 'provider' | 'billing' | 'simulation' | 'platform' | 'safety';
  title: string;
  /** Related harness test identifier(s), for traceability. */
  testRefs: string[];
  status: Status;
  reason: string;
  action: string | null;
  evidence: Record<string, EvidenceValue>;
  durationMs: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');
const FAKE = path.join(REPO_ROOT, 'test', 'fixtures', 'fake-provider.mjs');
const CRASH_HOST = path.join(REPO_ROOT, 'test', 'fixtures', 'crash-host.ts');

/** Synthetic sentinels used by the leakage simulation. Never real credentials. */
export const DIAG_SENTINELS: Readonly<Record<string, string>> = {
  OPENAI_API_KEY: 'SENTINEL-diag-openai-7a1',
  ANTHROPIC_API_KEY: 'SENTINEL-diag-anthropic-7a2',
  XAI_API_KEY: 'SENTINEL-diag-xai-7a3',
  CLAUDE_CODE_OAUTH_TOKEN: 'SENTINEL-diag-oauth-7a4',
  ANTHROPIC_BASE_URL: 'https://SENTINEL-diag-paid.invalid',
};

export interface DiagContext {
  platform: NodeJS.Platform;
  tmpRoot: string;
  /** Session-level execution safety (F-005): unresolved processes block later process-starting checks. */
  session: DiagSession;
  /** W17 (004A): run the opt-in WMI limitation demonstration (--include-wmi-limitation). */
  includeWmiLimitation?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function basicParentEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const k of ['PATH', 'Path', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'SYSTEMROOT', 'windir', 'PATHEXT', 'USERPROFILE', 'LANG']) {
    const v = process.env[k];
    if (v !== undefined) env[k] = v;
  }
  return { ...env, ...extra };
}

let runSeq = 0;
function harnessFor(ctx: DiagContext, extra: Partial<HarnessContext> = {}): { h: HarnessContext; runId: string } {
  runSeq++;
  const runId = `diag-run-${runSeq}`;
  const registry = ctx.session.trackRegistry(extra.registry ?? new AttemptRegistry());
  registry.createRun(runId, 6);
  const workRoot = fs.mkdtempSync(path.join(ctx.tmpRoot, 'work-'));
  return {
    runId,
    h: {
      registry,
      policy: { mode: 'fake-only', fakeProviderScript: FAKE, nodeExecutable: process.execPath },
      workRoot,
      redactLiterals: Object.values(DIAG_SENTINELS),
      graceMs: 400,
      verifyTimeoutMs: 10_000,
      ...extra,
    },
  };
}

function fakeSpec(runId: string, scenario: string, o: { args?: string[]; stdinText?: string; parentEnv?: Record<string, string>; provider?: ProviderId; providerHome?: string; deadlineMs?: number; signal?: AbortSignal; turnKey?: string } = {}): LaunchSpec {
  const parentEnv = o.parentEnv ?? basicParentEnv();
  const provider = o.provider ?? 'fake';
  const spec: LaunchSpec = {
    runId,
    turnKey: o.turnKey ?? 'turn-1',
    provider,
    outputFormat: 'claude',
    executable: resolveExplicit('node', process.execPath),
    args: [FAKE, scenario, ...(o.args ?? [])],
    env: buildChildEnv({ parentEnv, provider, pathOverride: path.dirname(process.execPath), ...(o.providerHome !== undefined ? { providerHome: o.providerHome } : {}) }),
    parentEnvNames: Object.keys(parentEnv),
    deadlineMs: o.deadlineMs ?? 20_000,
    maxStdinBytes: DEFAULT_LIMITS.maxStdinBytes,
    maxStdoutBytes: DEFAULT_LIMITS.maxStdoutBytes,
    maxStderrBytes: DEFAULT_LIMITS.maxStderrBytes,
  };
  if (o.stdinText !== undefined) spec.stdinText = o.stdinText;
  if (o.providerHome !== undefined) spec.providerHome = o.providerHome;
  if (o.signal !== undefined) spec.signal = o.signal;
  return spec;
}

/** Watches a fake-provider PID file; identities are captured when each claim is first seen (F-001). */
function watchPids(ctx: DiagContext, file: string, lifetimeMs: number): PidClaimWatcher {
  return ctx.session.trackWatcher(new PidClaimWatcher({ file, platform: ctx.platform, lifetimeMs }));
}

/**
 * Bounded lifetimes of the fake process trees (002.2). Each comfortably exceeds
 * the time its check needs, so a natural exit can never be mistaken for
 * containment, and bounds how long cleanup observes a process it may not
 * force-terminate (ownership not independently established).
 */
export const FAKE_LIFETIME = { tree: 60_000, breakaway: 20_000, crash: 90_000 } as const;

/** Independent liveness check by captured identity (never by PID alone). */
function survivorsOf(w: PidClaimWatcher, ctx: DiagContext): Promise<SurvivorCheck> {
  return checkSurvivors(w.owned(), w.unverified(), { platform: ctx.platform });
}

function independentEvidence(s: SurvivorCheck): Record<string, EvidenceValue> {
  return { independentSurvivorCount: s.alive.length, independentUncertainCount: s.uncertain.length, independentConfirmedGone: s.gone.length };
}

function terminationEvidence(ev: TreeTerminationEvidence | null, stopMs: number | null, pidRoles: Map<string, number[]>): Record<string, EvidenceValue> {
  if (ev === null) return { termination: null };
  const roleOf = (pid: number): string => {
    for (const [role, list] of pidRoles) if (list.includes(pid)) return role;
    return 'other';
  };
  return {
    method: ev.method,
    terminationStartedAt: ev.startedAt,
    terminationEndedAt: ev.endedAt,
    terminationDurationMs: ev.durationMs,
    harnessStatus: ev.status,
    coverage: ev.coverage,
    actions: ev.actions,
    targets: ev.targets.map((t) => ({
      fakeRole: roleOf(t.pid),
      harnessRole: t.role,
      pid: t.pid,
      finalState: t.finalState,
      goneAfterStopMs: t.goneObservedAt === null || stopMs === null ? null : Date.parse(t.goneObservedAt) - stopMs,
    })),
  };
}

export type CheckFn = (ctx: DiagContext) => Promise<Omit<CheckResult, 'id' | 'category' | 'title' | 'testRefs' | 'durationMs'>>;

export interface CheckDef {
  id: string;
  category: CheckResult['category'];
  title: string;
  testRefs: string[];
  run: CheckFn;
  /** Starts a process (or reaches the launch path): skipped while the session has unresolved processes. */
  launches?: boolean;
}

const ok = (reason: string, evidence: Record<string, EvidenceValue> = {}, action: string | null = null) => ({ status: 'PASS' as const, reason, action, evidence });
const fail = (reason: string, action: string | null, evidence: Record<string, EvidenceValue> = {}) => ({ status: 'FAIL' as const, reason, action, evidence });
const unknown = (reason: string, action: string | null, evidence: Record<string, EvidenceValue> = {}) => ({ status: 'UNKNOWN' as const, reason, action, evidence });
const na = (reason: string, evidence: Record<string, EvidenceValue> = {}) => ({ status: 'NOT_APPLICABLE' as const, reason, action: null, evidence });

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

const environmentChecks: CheckDef[] = [
  {
    id: 'ENV-OS',
    category: 'environment',
    title: 'Operating system and architecture',
    testRefs: [],
    run: async (ctx) => {
      const release = os.release();
      const build = ctx.platform === 'win32' ? (release.split('.')[2] ?? null) : null;
      return ok('Recorded.', { platform: ctx.platform, release, windowsBuild: build, arch: os.arch(), osVersion: typeof os.version === 'function' ? os.version() : null });
    },
  },
  {
    id: 'ENV-NODE',
    category: 'environment',
    title: 'Node.js runtime compatibility (target: Node.js 24 LTS)',
    testRefs: [],
    run: async () => {
      const major = Number(process.versions.node.split('.')[0]);
      const ev = { nodeVersion: process.version, major, typeStripping: String((process.features as unknown as Record<string, unknown>).typescript ?? 'unavailable') };
      if (major < 24) return fail(`Node.js ${process.version} is older than the Node.js 24 target.`, 'Install Node.js 24 LTS from nodejs.org.', ev);
      if (major > 24) return unknown(`Node.js ${process.version} is newer than the Node.js 24 target and has not been verified.`, 'Prefer Node.js 24 LTS for verification runs.', ev);
      const ts = (process.features as unknown as Record<string, unknown>).typescript;
      if (ts !== 'strip' && ts !== 'transform') return fail('Native TypeScript type stripping is not available in this Node.js build.', 'Install the official Node.js 24 LTS build.', ev);
      return ok(`Node.js ${process.version} matches the target and runs TypeScript natively.`, ev);
    },
  },
  {
    id: 'ENV-PROCESS-SNAPSHOT',
    category: 'platform',
    title: 'Process snapshot method (descendant tracking and PID-reuse checks)',
    testRefs: ['T14', 'T15', 'T22'],
    run: async (ctx) => {
      const t0 = Date.now();
      const snap = await snapshotProcesses(ctx.platform);
      const ms = Date.now() - t0;
      if (snap === null) return fail('Could not list processes, so descendants and PID reuse cannot be checked.', ctx.platform === 'win32' ? 'Check that Windows PowerShell 5.1 is present at %SystemRoot%\\System32\\WindowsPowerShell\\v1.0.' : null, { snapshotMs: ms });
      const self = snap.entries.get(process.pid);
      return ok(`Process list read with ${snap.method} in ${ms} ms.`, { method: snap.method, snapshotMs: ms, processCount: snap.entries.size, selfHasStartToken: self?.startToken !== null && self !== undefined });
    },
  },
  {
    id: 'ENV-TASKKILL',
    category: 'platform',
    title: 'Windows taskkill.exe available at its absolute system path',
    testRefs: ['T14', 'T15'],
    run: async (ctx) => {
      if (ctx.platform !== 'win32') return na('POSIX uses process groups instead of taskkill.');
      const exists = fs.existsSync(windowsTaskkillPath());
      return exists ? ok('taskkill.exe found in %SystemRoot%\\System32.') : fail('taskkill.exe was not found at %SystemRoot%\\System32\\taskkill.exe.', 'Report this result; Windows tree termination depends on it.');
    },
  },
  {
    id: 'ENV-POWERSHELL',
    category: 'platform',
    title: 'Windows PowerShell available at its absolute system path (process identity)',
    testRefs: ['T14', 'T22'],
    run: async (ctx) => {
      if (ctx.platform !== 'win32') return na('POSIX reads process identity from /proc or /bin/ps.');
      return fs.existsSync(windowsPowerShellPath())
        ? ok('powershell.exe found in %SystemRoot%\\System32\\WindowsPowerShell\\v1.0.')
        : fail('powershell.exe not found at its system path; PID-reuse checks are unavailable.', 'Report this result.');
    },
  },
];

// ---------------------------------------------------------------------------
// Providers (metadata only)
// ---------------------------------------------------------------------------

function sanitizedDir(p: string): string {
  const home = os.homedir();
  const dir = path.dirname(p);
  if (dir.toLowerCase().startsWith(home.toLowerCase())) return '~' + dir.slice(home.length);
  return dir;
}

function versionFromPath(p: string): string | null {
  let real = p;
  try {
    real = fs.realpathSync(p);
  } catch {
    /* keep */
  }
  const m = /[\\/](?:versions?|v)[\\/]v?(\d+\.\d+\.\d+(?:[-+][\w.]+)?)(?:[\\/]|$)/i.exec(real) ?? /[\\/][a-z-]+[-@](\d+\.\d+\.\d+)(?:[\\/]|$)/i.exec(real);
  return m?.[1] ?? null;
}

function providerChecks(): CheckDef[] {
  const out: CheckDef[] = [];
  for (const name of ['codex', 'claude', 'grok'] as const) {
    out.push({
      id: `PROV-${name.toUpperCase()}-EXECUTABLE`,
      category: 'provider',
      title: `${name}: executable availability and launcher type (not executed)`,
      testRefs: ['T1', 'T3'],
      run: async (ctx) => {
        const r = resolveExecutable(name);
        const candidates = [r.absolutePath, ...r.otherCandidates].filter((x): x is string => x !== null);
        const evidence: Record<string, EvidenceValue> = {
          found: r.absolutePath !== null,
          launcherKind: r.launcherKind,
          shim: r.isShim === 'unknown' ? 'not identifiable' : r.isShim ? 'yes' : 'no',
          directory: r.absolutePath === null ? null : sanitizedDir(r.absolutePath),
          otherCandidates: candidates.slice(1).map((c) => `${path.basename(c)} in ${sanitizedDir(c)}`),
          executed: false,
        };
        if (r.absolutePath !== null) {
          try {
            const st = fs.statSync(r.absolutePath);
            evidence.sizeBytes = st.size;
            evidence.modified = st.mtime.toISOString().slice(0, 10);
          } catch {
            /* metadata unavailable */
          }
        }
        if (r.absolutePath === null) {
          return unknown(
            `${name} was not found on PATH. This is not evidence that the provider is incompatible; it may simply not be installed or not be on PATH.`,
            'Nothing to do for M0A. Before M0B, install the official CLI if you intend to use this provider.',
            evidence,
          );
        }
        if (!isDispatchableKind(r.launcherKind, ctx.platform)) {
          return fail(
            `Only a ${r.launcherKind} launcher was found. Boardroom never starts providers through a shell, so this launcher cannot be used as-is. This says nothing about the provider itself.`,
            'Before M0B, install the official standalone (native .exe) build, or record the path of the real executable.',
            evidence,
          );
        }
        return ok(`Found a ${r.launcherKind} launcher that Boardroom could start without a shell (not executed).`, evidence);
      },
    });
    out.push({
      id: `PROV-${name.toUpperCase()}-VERSION`,
      category: 'provider',
      title: `${name}: version from safe metadata`,
      testRefs: [],
      run: async () => {
        const r = resolveExecutable(name);
        if (r.absolutePath === null) return unknown('Executable not found, so no version metadata.', null, { executed: false });
        const v = versionFromPath(r.absolutePath);
        if (v !== null) return ok(`Version ${v} inferred from the install path (not from running the CLI).`, { version: v, source: 'install path', executed: false });
        return unknown('Version is not available from safe metadata. Version commands are deferred until separately authorized.', null, { executed: false });
      },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Billing / environment variable names (presence only)
// ---------------------------------------------------------------------------

function presentCredentialNames(): string[] {
  // Presence only: iterate names; values are never touched.
  return Object.keys(process.env)
    .filter((n) => isDenylistedName(n))
    .map((n) => n.toUpperCase())
    .sort();
}

const billingChecks: CheckDef[] = [
  {
    id: 'ENV-CREDENTIAL-NAMES',
    category: 'billing',
    title: 'Credential and paid-routing variable names present in this environment (names only)',
    testRefs: ['T9', 'T10'],
    run: async () => {
      const present = presentCredentialNames();
      const homes = Object.values(PROVIDER_HOME_VARIABLES);
      const risky = present.filter((n) => !homes.includes(n));
      const shown = risky.length > 25 ? [...risky.slice(0, 25), `(+${risky.length - 25} more)`] : risky;
      const ev = { namesPresentCount: risky.length, namesPresent: shown, providerHomeVariablesPresent: present.filter((n) => homes.includes(n)), valuesRead: false, checkedExactNames: [...CREDENTIAL_VARIABLE_NAMES] };
      if (risky.length > 0) {
        return fail(
          `${risky.length} credential or routing variable name(s) are set. Boardroom strips them from children and blocks the matching provider, but they indicate API-billing configuration in this environment.`,
          'Before M0B, remove these variables from your user environment, or confirm that they are intended. Do not send their values to anyone.',
          ev,
        );
      }
      return ok('No credential or paid-routing variable names are set.', ev);
    },
  },
  ...(['codex', 'claude', 'grok'] as const).map(
    (p): CheckDef => ({
      id: `BILL-${p.toUpperCase()}`,
      category: 'billing',
      title: `${p}: billing risk visible to software`,
      testRefs: ['T10'],
      run: async () => {
        const routed = presentCredentialNames().filter((n) => providerForVariable(n) === p && n !== PROVIDER_HOME_VARIABLES[p]);
        if (routed.length > 0) {
          const shown = routed.length > 10 ? `${routed.slice(0, 10).join(', ')} (+${routed.length - 10} more)` : routed.join(', ');
          return fail(`${routed.length} variable name(s) that can route ${p} to API or paid billing, or change its behaviour, are set: ${shown}. Launches for ${p} would be blocked.`, 'Remove these variables before M0B.', { routedNameCount: routed.length, routedNames: routed.slice(0, 25) });
        }
        return unknown(
          'No routing variables found. Account-side settings (credits, auto-reload, extra usage, top-up) cannot be verified by software, so billing behaviour stays UNKNOWN until M0B.',
          'Before M0B, confirm the account settings listed in the M0 plan (section 9.2).',
          { routedNames: [] },
        );
      },
    }),
  ),
  {
    id: 'ENV-PROVIDER-HOMES',
    category: 'billing',
    title: 'Provider home variables (CODEX_HOME, CLAUDE_CONFIG_DIR, GROK_HOME) present (names only)',
    testRefs: ['T19'],
    run: async () => {
      const present = Object.values(PROVIDER_HOME_VARIABLES).filter((n) => n in process.env);
      return ok(present.length === 0 ? 'None set (defaults apply to your personal CLI use).' : `Set: ${present.join(', ')}. Boardroom replaces them with its own dedicated homes for children.`, { present });
    },
  },
  {
    id: 'ENV-PROXY',
    category: 'billing',
    title: 'Proxy variables present (names only; they affect routing)',
    testRefs: [],
    run: async () => {
      const present = PROXY_VARIABLE_NAMES.filter((n) => n in process.env || n.toLowerCase() in process.env);
      return ok(present.length === 0 ? 'No proxy variables set.' : `Proxy variables set: ${present.join(', ')} (stripped from Boardroom children).`, { present });
    },
  },
  {
    id: 'CFG-PROVIDER-FILES',
    category: 'billing',
    title: 'Provider configuration files: existence only (contents not read)',
    testRefs: [],
    run: async () => {
      const files: Record<string, string> = {
        codexConfig: path.join('.codex', 'config.toml'),
        claudeSettings: path.join('.claude', 'settings.json'),
        grokConfig: path.join('.grok', 'config.toml'),
        grokRequirements: path.join('.grok', 'requirements.toml'),
      };
      const ev: Record<string, EvidenceValue> = { contentsRead: false };
      for (const [k, rel] of Object.entries(files)) ev[k] = fs.existsSync(path.join(os.homedir(), rel)) ? 'exists' : 'absent';
      return ok('Recorded existence only. Any billing setting inside these files is UNKNOWN and needs owner confirmation.', ev);
    },
  },
];

// ---------------------------------------------------------------------------
// Simulated subprocess checks (fake provider only)
// ---------------------------------------------------------------------------

function brief(r: AttemptResult): Record<string, EvidenceValue> {
  const base: Record<string, EvidenceValue> = { outcome: r.outcome, dispatched: r.dispatched, exitCode: r.exitCode, signal: r.signal, durationMs: Date.parse(r.endedAt) - Date.parse(r.startedAt), treeTerminated: String(r.treeTerminated) };
  // 004A: on Windows every attempt runs inside a Job Object; say so in every result.
  const c = r.diagnostics.containment;
  if (c !== null) Object.assign(base, { containmentBasis: c.basis, containmentLauncher: c.launcherVariant, providerInJob: c.providerInJob, containmentSetupFailedStage: c.setupFailedStage });
  return base;
}

/**
 * 004A.3 (C-6): on Windows a check that stops a tree passes only through the
 * normal containment evidence path (job-empty, no protocol violation, complete
 * member list, every process alive before Stop listed). Returns a FAIL result
 * to use, or null. Off Windows nothing changes.
 */
function windowsEvidenceFailure(ctx: DiagContext, r: AttemptResult, aliveBeforeStop: readonly number[], ev: Record<string, EvidenceValue>): ReturnType<typeof fail> | null {
  if (ctx.platform !== 'win32') return null;
  const j = jobEvidenceProblems(r, aliveBeforeStop);
  Object.assign(ev, j.evidence);
  return j.problems.length === 0 ? null : fail(`The processes ended, but ${j.problems.join('; ')}.`, 'Report this result.', ev);
}

const simulationChecks: CheckDef[] = [
  {
    id: 'SIM-ECHO',
    launches: true,
    category: 'simulation',
    title: 'Fake provider round trip through the launch path (stdin, stdout, parsing)',
    testRefs: ['T2', 'T4', 'T5'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const prompt = 'BRM-DIAG-ECHO line one\nline two';
      const t0 = Date.now();
      const r = await runAttempt(fakeSpec(runId, 'echo', { stdinText: prompt }), h);
      const ev = { ...brief(r), launchLatencyMs: Date.now() - t0 };
      return r.outcome === 'success' && r.replyText === prompt ? ok('Prompt delivered on stdin and the reply parsed back exactly.', ev) : fail('Fake round trip did not return the prompt.', 'Report this result.', ev);
    },
  },
  {
    id: 'SIM-ARGS',
    launches: true,
    category: 'simulation',
    title: 'Hostile arguments reach the child unchanged (no shell interpretation)',
    testRefs: ['T3'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const args = ['a & b', 'x | y', '%PATH%', '^caret^', '"quoted"', "it's", 'semi;colon', '$HOME', 'new\nline', 'café 漢字', '--flag-like', '', 'trailing\\'];
      const r = await runAttempt(fakeSpec(runId, 'args-echo', { args }), h);
      let echoed: string[] = [];
      try {
        echoed = (JSON.parse(r.replyText ?? '{}') as { argv?: string[] }).argv ?? [];
      } catch {
        /* handled below */
      }
      const same = JSON.stringify(echoed) === JSON.stringify(args);
      return same ? ok(`All ${args.length} arguments arrived unchanged.`, brief(r)) : fail('At least one argument was changed on the way to the child.', 'Report this result; it affects Windows quoting safety.', { ...brief(r), mismatches: args.filter((a, i) => echoed[i] !== a).length });
    },
  },
  {
    id: 'SIM-ENV-ISOLATION',
    launches: true,
    category: 'safety',
    title: 'Child environment allowlist with synthetic sentinel credentials',
    testRefs: ['T8', 'T9'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const r = await runAttempt(fakeSpec(runId, 'env-dump-names', { parentEnv: basicParentEnv({ ...DIAG_SENTINELS }) }), h);
      let dump: { names: string[]; sentinelValueCount: number } = { names: [], sentinelValueCount: -1 };
      try {
        dump = JSON.parse(r.replyText ?? '{}') as typeof dump;
      } catch {
        /* handled below */
      }
      const leakedNames = dump.names.filter((n) => isDenylistedName(n));
      // 002.3: names the Windows process-creation layer (libuv) adds on its own are reported separately.
      const runtimeAdded = dump.names.filter((n) => classifyChildEnvName(n, ctx.platform) === 'runtime-added');
      const unexpected = dump.names.filter((n) => classifyChildEnvName(n, ctx.platform) === 'unexpected' && !leakedNames.includes(n));
      const ev = {
        ...brief(r),
        childVariableNames: dump.names,
        runtimeAddedNames: runtimeAdded,
        unexpectedNames: unexpected,
        leakedCredentialNames: leakedNames,
        sentinelValuesSeenByChild: dump.sentinelValueCount,
      };
      if (r.outcome !== 'success' || leakedNames.length > 0 || dump.sentinelValueCount !== 0) {
        return fail('A credential name or sentinel value reached the child.', 'Report this result.', ev);
      }
      if (unexpected.length > 0) return fail('A name outside the allowlist reached the child.', 'Report this result.', ev);
      return ok(
        runtimeAdded.length > 0
          ? 'Only allowlisted names and the fixed set of names Windows process creation adds on its own reached the child; no synthetic sentinel reached it.'
          : 'Only allowlisted names reached the child; no synthetic sentinel reached it.',
        ev,
      );
    },
  },
  {
    id: 'SIM-BILLING-GUARD',
    launches: true,
    category: 'safety',
    title: 'Billing guard refuses an ambiguous configuration before any process starts',
    testRefs: ['T10'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const home = fs.mkdtempSync(path.join(ctx.tmpRoot, 'home-'));
      const before = getLaunchLog().length;
      const r = await runAttempt(fakeSpec(runId, 'echo', { provider: 'claude', providerHome: home, parentEnv: basicParentEnv({ ANTHROPIC_API_KEY: DIAG_SENTINELS.ANTHROPIC_API_KEY! }) }), h);
      const spawned = getLaunchLog().length - before;
      return r.outcome === 'blocked_billing' && spawned === 0
        ? ok('Launch refused with blocked_billing; zero processes were created.', { ...brief(r), processesCreated: spawned })
        : fail('The guard did not refuse before dispatch.', 'Report this result.', { ...brief(r), processesCreated: spawned });
    },
  },
  {
    id: 'SIM-TIMEOUT',
    launches: true,
    category: 'simulation',
    title: 'Deadline: slow fake is terminated and reported as timed_out',
    testRefs: ['T12'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const r = await runAttempt(fakeSpec(runId, 'slow', { deadlineMs: 1_500 }), h);
      const ev = { ...brief(r), deadlineMs: 1_500, deadlineReachedAt: r.diagnostics.deadlineReachedAt, ...terminationEvidence(r.diagnostics.termination, r.diagnostics.deadlineReachedAt === null ? null : Date.parse(r.diagnostics.deadlineReachedAt), new Map()) };
      if (r.outcome !== 'timed_out') return fail(`Expected timed_out, got ${r.outcome}.`, 'Report this result.', ev);
      const wf = r.treeTerminated === true ? windowsEvidenceFailure(ctx, r, [], ev) : null;
      if (wf !== null) return wf;
      if (r.treeTerminated === true) return ok('Timed out at the deadline and every observed process was confirmed gone.', ev);
      if (r.treeTerminated === 'unknown') return unknown('Timed out, but termination could not be confirmed.', 'Report this result.', ev);
      return fail('Timed out, but a process survived termination.', 'Report this result.', ev);
    },
  },
  {
    id: 'SIM-CANCEL',
    launches: true,
    category: 'simulation',
    title: 'Manual Stop of a streaming fake',
    testRefs: ['T13'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const ac = new AbortController();
      const p = runAttempt(fakeSpec(runId, 'stream-forever', { signal: ac.signal, deadlineMs: 60_000 }), h);
      await sleep(1_000);
      const stopMs = Date.now();
      ac.abort();
      const r = await p;
      const ev = { ...brief(r), ...terminationEvidence(r.diagnostics.termination, stopMs, new Map()) };
      if (r.outcome !== 'cancelled') return fail(`Expected cancelled, got ${r.outcome}.`, 'Report this result.', ev);
      const wf = r.treeTerminated === true ? windowsEvidenceFailure(ctx, r, [], ev) : null;
      if (wf !== null) return wf;
      if (r.treeTerminated === true) return ok('Cancelled; every observed process was confirmed gone.', ev);
      if (r.treeTerminated === 'unknown') return unknown('Cancelled, but termination could not be confirmed.', 'Report this result.', ev);
      return fail('Cancelled, but a process survived.', 'Report this result.', ev);
    },
  },
  {
    id: 'SIM-TREE-CONTAINMENT',
    launches: true,
    category: 'simulation',
    title: 'Process-tree containment: root, child and grandchild after Stop',
    testRefs: ['T14'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const pidFile = path.join(fs.mkdtempSync(path.join(ctx.tmpRoot, 'pids-')), 'pids.txt');
      const ac = new AbortController();
      const p = runAttempt(fakeSpec(runId, 'spawn-grandchild', { args: ['--pid-file', pidFile, '--lifetime', String(FAKE_LIFETIME.tree)], signal: ac.signal, deadlineMs: 90_000 }), h);
      const w = watchPids(ctx, pidFile, FAKE_LIFETIME.tree);
      try {
        await w.waitFor(3);
      } catch (e) {
        ac.abort();
        await p;
        return fail(String((e as Error).message), 'Report this result.');
      }
      if (ctx.platform === 'win32') await sleep(2_500); // let the 1 s Windows tracker observe the tree
      const pre = await survivorsOf(w, ctx);
      const stopMs = Date.now();
      ac.abort();
      const r = await p;
      const s = await survivorsOf(w, ctx);
      const ev: Record<string, EvidenceValue> = { ...brief(r), fakeProcessesAliveBeforeStop: pre.alive.length, ...independentEvidence(s), ...terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()) };
      if (s.alive.length > 0) {
        return fail(`${s.alive.length} fake process(es) survived Stop. Secondary cleanup is reported separately (sessionCleanup) and does not change this result.`, 'Report this result.', ev);
      }
      if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, 'Report this result.', ev);
      if (pre.alive.length < 3) return unknown(`Only ${pre.alive.length} of the 3 fake processes were confirmed alive just before Stop, so this run does not show all three ended by Stop.`, 'Run the diagnostics again; report this result if it repeats.', ev);
      const wf = windowsEvidenceFailure(ctx, r, pre.alive, ev);
      if (wf !== null) return wf;
      if (r.treeTerminated !== true) return unknown('No survivor found independently, but the harness could not confirm termination.', 'Report this result.', ev);
      return ok(`All 3 fake processes were gone ${Date.now() - stopMs} ms after Stop.`, ev);
    },
  },
  {
    id: 'SIM-BREAKAWAY-OBSERVED',
    launches: true,
    category: 'simulation',
    title: 'Orphaned grandchild that was observed before its parent exited',
    testRefs: ['T15'],
    run: async (ctx) => {
      const { h, runId } = harnessFor(ctx);
      const lifetime = ctx.platform === 'win32' ? 4_000 : 1_500;
      const pidFile = path.join(fs.mkdtempSync(path.join(ctx.tmpRoot, 'pids-')), 'pids.txt');
      const ac = new AbortController();
      const p = runAttempt(fakeSpec(runId, 'detached-grandchild', { args: ['--pid-file', pidFile, '--middle-lifetime', String(lifetime), '--lifetime', String(FAKE_LIFETIME.tree)], signal: ac.signal, deadlineMs: 90_000 }), h);
      const w = watchPids(ctx, pidFile, FAKE_LIFETIME.tree);
      try {
        await w.waitFor(3);
      } catch (e) {
        ac.abort();
        await p;
        return fail(String((e as Error).message), 'Report this result.');
      }
      await sleep(lifetime + 1_500);
      const pre = await survivorsOf(w, ctx);
      const stopMs = Date.now();
      ac.abort();
      const r = await p;
      const s = await survivorsOf(w, ctx);
      const ev: Record<string, EvidenceValue> = {
        ...brief(r),
        fakeProcessesAliveBeforeStop: pre.alive.length,
        fakeProcessesExitedBeforeStop: pre.gone.length,
        observedDescendants: r.diagnostics.observedDescendants,
        unresolvedWorkRecorded: h.registry.hasUnresolvedWork(),
        ...independentEvidence(s),
        ...terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()),
      };
      if (s.alive.length > 0) {
        return fail(
          `${s.alive.length} process(es) survived Stop. Unresolved work recorded by the harness: ${h.registry.hasUnresolvedWork() ? 'yes (next launch blocked)' : 'NO'}. Secondary cleanup is reported separately (sessionCleanup).`,
          'Report this result. Recommend a focused follow-up evaluating a Windows Job Object helper.',
          ev,
        );
      }
      if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, 'Report this result.', ev);
      const leafPid = w.pid('leaf');
      if (leafPid === undefined || !pre.alive.includes(leafPid)) return unknown('The orphaned grandchild was not confirmed alive just before Stop.', 'Run the diagnostics again; report this result if it repeats.', ev);
      const wf = windowsEvidenceFailure(ctx, r, pre.alive, ev);
      if (wf !== null) return wf;
      if (r.treeTerminated !== true) return unknown('No survivor found independently, but the harness could not confirm termination.', 'Report this result.', ev);
      return ok(ctx.platform === 'win32' ? 'The orphaned grandchild was alive at Stop, listed as a job member, and ended when the job was emptied.' : 'The orphaned grandchild was observed while running and terminated individually.', ev);
    },
  },
  {
    id: 'SIM-BREAKAWAY-UNOBSERVED',
    launches: true,
    category: 'simulation',
    title: 'Grandchild that escapes before it can be observed (W3: Job Object containment on Windows)',
    testRefs: ['T15'],
    run: async (ctx) => {
      // Tracker effectively disabled after its first snapshot, middle exits at once.
      const { h, runId } = harnessFor(ctx, { trackerIntervalMs: 120_000 });
      const pidFile = path.join(fs.mkdtempSync(path.join(ctx.tmpRoot, 'pids-')), 'pids.txt');
      const ac = new AbortController();
      const p = runAttempt(fakeSpec(runId, 'detached-grandchild', { args: ['--pid-file', pidFile, '--middle-lifetime', '0', '--lifetime', String(FAKE_LIFETIME.breakaway)], signal: ac.signal, deadlineMs: 90_000 }), h);
      const w = watchPids(ctx, pidFile, FAKE_LIFETIME.breakaway);
      try {
        await w.waitFor(3);
      } catch (e) {
        ac.abort();
        await p;
        return fail(String((e as Error).message), 'Report this result.');
      }
      const claimsMs = Date.now();
      await sleep(1_500);
      const pre = await survivorsOf(w, ctx);
      const stopMs = Date.now();
      ac.abort();
      const r = await p;
      const s = await survivorsOf(w, ctx);
      const checkedMs = Date.now();
      const claimed = r.diagnostics.termination?.targets.some((t) => s.alive.includes(t.pid)) ?? false;
      // 004A: the success criterion is unchanged (the leaf must be gone after Stop). Two
      // guards keep the result meaningful: the leaf must not have been observed by the
      // tracker (else this is the observed case), and it must be gone well before its
      // bounded lifetime (else it may have ended on its own).
      const leafPids = w.pidsByRole().get('leaf') ?? [];
      const leafObservedByTracker = r.diagnostics.termination?.targets.some((t) => t.role === 'descendant' && leafPids.includes(t.pid)) ?? false;
      const leafCheckedWithinLifetime = checkedMs - claimsMs < FAKE_LIFETIME.breakaway - 2_000;
      const leafPid = leafPids[0];
      const ev: Record<string, EvidenceValue> = {
        ...brief(r),
        ...independentEvidence(s),
        fakeProcessesAliveBeforeStop: pre.alive.length,
        fakeProcessesExitedBeforeStop: pre.gone.length,
        leafAliveBeforeStop: leafPid !== undefined && pre.alive.includes(leafPid),
        leafListedAsJobMember: leafPid !== undefined && (r.diagnostics.containment?.jobMembersAtTermination ?? []).includes(leafPid),
        harnessClaimedSurvivor: claimed,
        harnessRecordedUnresolved: h.registry.hasUnresolvedWork(),
        leafObservedByTracker,
        msFromClaimsToCheck: checkedMs - claimsMs,
        leafLifetimeMs: FAKE_LIFETIME.breakaway,
        ...terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()),
      };
      if (s.alive.length > 0) {
        return fail(
          'A grandchild that broke away before any snapshot survived Stop. The harness did not claim it as contained, but it was not contained. Secondary identity-checked cleanup is reported separately (sessionCleanup) and does not change this result.',
          ctx.platform === 'win32'
            ? 'Containment failure: on Windows this attempt ran inside a Job Object, which should have ended the grandchild. Report this result.'
            : 'Expected without OS-level containment (POSIX has no Job Object here). Report this result.',
          ev,
        );
      }
      if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, 'Report this result.', ev);
      if (leafObservedByTracker) return unknown('The grandchild was observed by the tracker, so this run did not exercise the unobserved case.', 'Run the diagnostics again; report this result if it repeats.', ev);
      if (!leafCheckedWithinLifetime) return unknown('The grandchild is gone, but the check ran too late to rule out that it ended on its own.', 'Run the diagnostics again; report this result if it repeats.', ev);
      if (leafPid === undefined || !pre.alive.includes(leafPid)) return unknown('The grandchild was not confirmed alive just before Stop, so its end is not evidence of Stop.', 'Run the diagnostics again; report this result if it repeats.', ev);
      if (leafPid !== undefined && !s.gone.includes(leafPid)) return unknown('The grandchild was not confirmed gone by identity.', 'Report this result.', ev);
      // W3 on Windows: the unobserved leaf must be listed as a member of Boardroom's job (job-empty path).
      const wf = windowsEvidenceFailure(ctx, r, pre.alive, ev);
      if (wf !== null) return wf;
      return ok(`The unobserved grandchild was gone ${checkedMs - stopMs} ms after Stop, long before its ${FAKE_LIFETIME.breakaway} ms lifetime.`, ev);
    },
  },
  {
    id: 'SIM-LATE-OUTPUT',
    launches: true,
    category: 'simulation',
    title: 'Output arriving after Stop is discarded',
    testRefs: ['T17'],
    run: async (ctx) => {
      if (ctx.platform === 'win32') return na('Windows Stop is immediate hard termination (no polite signal), so the fake cannot write after Stop. The registry-level late-result rejection is covered by the offline tests.');
      const { h, runId } = harnessFor(ctx, { graceMs: 600 });
      const ac = new AbortController();
      const p = runAttempt(fakeSpec(runId, 'late-output', { signal: ac.signal, deadlineMs: 30_000 }), h);
      await sleep(500);
      ac.abort();
      const r = await p;
      const ev = { ...brief(r), lateChunksDiscarded: r.diagnostics.lateChunksDiscarded, lateBytesDiscarded: r.diagnostics.lateBytesDiscarded, replyStored: r.replyText !== undefined };
      return r.outcome === 'cancelled' && r.replyText === undefined && r.diagnostics.lateChunksDiscarded > 0
        ? ok('Late output was received after Stop and discarded; no reply stored.', ev)
        : fail('Late output handling did not behave as expected.', 'Report this result.', ev);
    },
  },
  {
    id: 'SIM-PARENT-CRASH',
    launches: true,
    category: 'simulation',
    title: 'Parent crash: journal recovery, surviving children found and cleaned up',
    testRefs: ['T22'],
    run: async (ctx) => {
      const dir = fs.mkdtempSync(path.join(ctx.tmpRoot, 'crash-'));
      const journal = path.join(dir, 'journal.jsonl');
      const pidFile = path.join(dir, 'pids.txt');
      const host = spawn(process.execPath, [CRASH_HOST, journal, pidFile, dir, 'none', String(FAKE_LIFETIME.crash)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
      let out = '';
      let ready = await new Promise<boolean>((resolve) => {
        const to = setTimeout(() => resolve(false), 45_000);
        host.stdout.on('data', (c: Buffer) => {
          out += c.toString();
          if (out.includes('READY')) {
            clearTimeout(to);
            resolve(true);
          }
        });
      });
      const w = watchPids(ctx, pidFile, FAKE_LIFETIME.crash);
      if (ready) {
        try {
          await w.waitFor(3, 10_000);
        } catch {
          ready = false;
        }
      }
      if (!ready) {
        host.kill('SIGKILL');
        return fail('The simulated parent did not reach the ready state.', 'Report this result.');
      }
      const exited = new Promise((r) => host.once('exit', r));
      const crashMs = Date.now();
      host.kill('SIGKILL');
      await exited;
      const aliveAfterCrash = (await survivorsOf(w, ctx)).alive.length;
      const { registry, interrupted } = AttemptRegistry.recover(journal);
      ctx.session.trackRegistry(registry);
      const a = interrupted[0];
      const blocked = registry.reserve('crash-run', 'turn-2');
      const ev: Record<string, EvidenceValue> = {
        fakeProcessesAliveAfterCrash: aliveAfterCrash,
        interruptedAttempts: interrupted.length,
        interruptionKind: a?.interruption ?? null,
        journalIntegrity: registry.integrity().status,
        newLaunchBlocked: !blocked.ok,
      };
      if (a === undefined || a.root === null) {
        return fail('Recovery did not find the interrupted attempt in the journal.', 'Report this result.', ev);
      }
      const term = await terminateTree({ root: a.root, known: a.descendants, posixGroup: a.posixGroup, graceMs: 400, verifyTimeoutMs: 10_000 });
      const s = await survivorsOf(w, ctx);
      Object.assign(ev, independentEvidence(s), terminationEvidence(term, crashMs, w.pidsByRole()));
      if (s.alive.length > 0) {
        return fail('Children of the crashed parent survived recovery cleanup. Secondary cleanup is reported separately (sessionCleanup).', 'Report this result.', ev);
      }
      if (s.uncertain.length > 0 || term.status !== 'contained') return unknown('Recovery cleanup could not confirm every child gone by identity; the work stays unresolved.', 'Report this result.', ev);
      if (blocked.ok) return fail('A new launch was allowed while recovered work was unresolved.', 'Report this result.', ev);
      // Every journaled process is confirmed gone by identity: resolve the recovered work.
      registry.markResolved(a.attemptId);
      return ok('Attempt marked interrupted, launches blocked until cleanup, and all surviving children terminated.', ev);
    },
  },
];

// ---------------------------------------------------------------------------
// Static safety check: no network modules in the harness or the diagnostics
// ---------------------------------------------------------------------------

// Built from pieces so this file's own source does not match the pattern.
const NET_MODULES = ['ht' + 'tp', 'ht' + 'tps', 'n' + 'et', 'dg' + 'ram', 't' + 'ls', 'ht' + 'tp2'].join('|');
const NETWORK_PATTERN = new RegExp(
  [`from ['"]node:(${NET_MODULES})['"]`, `from ['"](${NET_MODULES})['"]`, `require\\(['"](node:)?(${NET_MODULES})['"]\\)`, '\\bfe' + 'tch\\(', 'Web' + 'Socket'].join('|'),
);

const staticChecks: CheckDef[] = [
  {
    id: 'SAFE-NO-NETWORK',
    category: 'safety',
    title: 'Harness and diagnostic code import no network modules',
    testRefs: ['T23'],
    run: async () => {
      const dirs = [path.join(REPO_ROOT, 'src', 'm0'), path.join(REPO_ROOT, 'tools', 'diagnostics')];
      const files = [...dirs.flatMap((d) => fs.readdirSync(d).map((f) => path.join(d, f))), path.join(REPO_ROOT, 'test', 'fixtures', 'fake-provider.mjs')];
      const offenders: string[] = [];
      for (const f of files) {
        const src = fs.readFileSync(f, 'utf8');
        if (NETWORK_PATTERN.test(src)) offenders.push(path.relative(REPO_ROOT, f));
      }
      return offenders.length === 0 ? ok(`Scanned ${files.length} files; none imports a network module.`, { filesScanned: files.length }) : fail('Network usage found.', 'Report this result.', { offenders });
    },
  },
];

// Assignment 004A: Windows containment checks (W6 to W19; W1 to W5 and W15 are the SIM-* checks above).
const windowsContainmentChecks = containmentChecks({
  repoRoot: REPO_ROOT,
  fakeScript: FAKE,
  fakeLifetime: FAKE_LIFETIME,
  harnessFor,
  fakeSpec,
  basicParentEnv,
  watchPids,
  survivorsOf,
  independentEvidence,
  terminationEvidence,
  brief,
  launchCount: () => getLaunchLog().length,
  ok,
  fail,
  unknown,
  na,
});

export const ALL_CHECKS: readonly CheckDef[] = [...environmentChecks, ...providerChecks(), ...billingChecks, ...simulationChecks, ...windowsContainmentChecks, ...staticChecks];

export async function runChecks(ctx: DiagContext, onProgress?: (id: string) => void, checks: readonly CheckDef[] = ALL_CHECKS): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const def of checks) {
    onProgress?.(def.id);
    const t0 = Date.now();
    const meta = { id: def.id, category: def.category, title: def.title, testRefs: def.testRefs };
    if (def.launches === true) {
      const block = ctx.session.blockedBy();
      if (block !== null) {
        // F-005: never start another process while earlier processes are unaccounted for.
        ctx.session.noteSkipped(def.id);
        results.push({
          ...meta,
          durationMs: 0,
          status: 'UNKNOWN',
          reason: `Skipped: not run because ${block.checkId} left processes that are not confirmed gone (${block.reason}).`,
          action: 'Resolve the earlier result first: check for leftover node.exe processes (Task Manager) or reboot, then run the diagnostics again.',
          evidence: { skipped: true, blockedBy: block.checkId, blockedPids: block.pids },
        });
        continue;
      }
      ctx.session.beginCheck();
    }
    let r: Awaited<ReturnType<CheckFn>>;
    let threw = false;
    try {
      r = await def.run(ctx);
    } catch (e) {
      threw = true;
      r = { status: 'FAIL', reason: `Check failed unexpectedly: ${(e as Error).message}`, action: 'Report this result.', evidence: {} };
    }
    if (def.launches === true) {
      // Cleanup evidence is added; the check's own status is never changed by it.
      r = { ...r, evidence: { ...r.evidence, sessionCleanup: await ctx.session.settle(def.id, { threw }) } };
    }
    results.push({ ...meta, durationMs: Date.now() - t0, ...r });
  }
  return results;
}

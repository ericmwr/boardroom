/**
 * Windows containment checks for Assignment 004A (proposal 003A section 9,
 * acceptance tests W1 to W19).
 *
 * W1 to W5 and W15 are the existing SIM-* checks: on Windows every attempt
 * already runs through the pinned production launcher, so SIM-ECHO (W1),
 * SIM-ARGS (W2), SIM-BREAKAWAY-UNOBSERVED (W3), SIM-TREE-CONTAINMENT and
 * SIM-BREAKAWAY-OBSERVED (W4), SIM-PARENT-CRASH (W5), SIM-TIMEOUT and
 * SIM-CANCEL (W15) are the native evidence for those rows. This module adds
 * the rows that need something new.
 *
 * Every check here is NOT_APPLICABLE off Windows: a cloud run is never Windows
 * evidence. All process execution uses the fake provider, the launcher builds
 * pinned by SHA-256 in this repository and the test-only breakaway probe.
 *
 * Process-ending rules (002.1, 004A D7): nothing is ended by PID. A launcher
 * this module starts directly is ended only through its own child handle
 * (`child.kill()`); everything else is ended by the attempt's job.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { Duplex } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { runAttempt, type HarnessContext } from '../../src/m0/spawn-attempt.ts';
import type { PidClaimWatcher, SurvivorCheck } from '../../src/m0/owned-processes.ts';
import type { AttemptResult, LaunchSpec, TreeTerminationEvidence } from '../../src/m0/types.ts';
import {
  buildLauncherInvocation,
  checkContainmentAvailable,
  defaultContainmentConfig,
  LauncherChannel,
  MIN_WINDOWS_BUILD,
  sha256File,
  windowsBuild,
  type ContainmentConfig,
} from '../../src/m0/windows-containment.ts';
import type { CheckDef, CheckFn, DiagContext, EvidenceValue } from './checks.ts';

type Outcome = Awaited<ReturnType<CheckFn>>;

/** Helpers shared with checks.ts, passed in to avoid a circular module import. */
export interface ContainmentCheckDeps {
  repoRoot: string;
  fakeScript: string;
  fakeLifetime: { tree: number; breakaway: number; crash: number };
  harnessFor(ctx: DiagContext, extra?: Partial<HarnessContext>): { h: HarnessContext; runId: string };
  fakeSpec(runId: string, scenario: string, o?: { args?: string[]; stdinText?: string; deadlineMs?: number; signal?: AbortSignal; turnKey?: string }): LaunchSpec;
  basicParentEnv(extra?: Record<string, string>): Record<string, string>;
  watchPids(ctx: DiagContext, file: string, lifetimeMs: number): PidClaimWatcher;
  survivorsOf(w: PidClaimWatcher, ctx: DiagContext): Promise<SurvivorCheck>;
  independentEvidence(s: SurvivorCheck): Record<string, EvidenceValue>;
  terminationEvidence(ev: TreeTerminationEvidence | null, stopMs: number | null, pidRoles: Map<string, number[]>): Record<string, EvidenceValue>;
  brief(r: AttemptResult): Record<string, EvidenceValue>;
  launchCount(): number;
  ok(reason: string, evidence?: Record<string, EvidenceValue>, action?: string | null): Outcome;
  fail(reason: string, action: string | null, evidence?: Record<string, EvidenceValue>): Outcome;
  unknown(reason: string, action: string | null, evidence?: Record<string, EvidenceValue>): Outcome;
  na(reason: string, evidence?: Record<string, EvidenceValue>): Outcome;
}

const WINDOWS_ONLY = 'Windows only: containment uses Windows Job Objects. A run on another system is never Windows evidence.';
const REPORT = 'Report this result.';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function system32(exe: string): string {
  return path.join(process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows', 'System32', exe);
}

/** The containment evidence of one attempt, reduced to what a reviewer needs. */
export function containmentBrief(r: AttemptResult): Record<string, EvidenceValue> {
  const c = r.diagnostics.containment;
  const t = r.diagnostics.termination;
  if (c === null) return { containment: null, method: t?.method ?? null, coverage: t?.coverage ?? null };
  return {
    containmentBasis: c.basis,
    launcherVariant: c.launcherVariant,
    limits: c.limits,
    providerInJob: c.providerInJob,
    launcherInJob: c.launcherInJob,
    setupFailedStage: c.setupFailedStage,
    setupFailedWin32: c.setupFailedWin32,
    activeAtProviderExit: c.activeAtProviderExit,
    jobMembersAtTermination: c.jobMembersAtTermination.length,
    jobMembersTotal: c.jobMembersTotal,
    jobEmptyMs: c.jobEmptyMs,
    terminateReason: c.terminateReason,
    protocolViolation: c.protocolViolation,
    method: t?.method ?? null,
    coverage: t?.coverage ?? null,
    harnessStatus: t?.status ?? null,
  };
}

/** Pinned SHA-256 of a test fixture binary (test/fixtures/win-job-launcher/SHA256SUMS). */
function pinnedFixture(repoRoot: string, fileName: string): { file: string; sha256: string } | null {
  const dir = path.join(repoRoot, 'test', 'fixtures', 'win-job-launcher');
  try {
    const line = fs
      .readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8')
      .split(/\r?\n/)
      .find((l) => l.endsWith(`  ${fileName}`));
    return line === undefined ? null : { file: path.join(dir, fileName), sha256: line.slice(0, 64) };
  } catch {
    return null;
  }
}

function fixtureMatches(repoRoot: string, fileName: string): { file: string; matches: boolean } {
  const p = pinnedFixture(repoRoot, fileName);
  if (p === null) return { file: '', matches: false };
  try {
    return { file: p.file, matches: sha256File(p.file) === p.sha256 };
  } catch {
    return { file: p.file, matches: false };
  }
}

/** The fault-injection launcher build (never used by Boardroom itself). */
function faultConfig(repoRoot: string, fault: string, o: { readyTimeoutMs?: number; terminateTimeoutMs?: number } = {}): ContainmentConfig | null {
  const p = pinnedFixture(repoRoot, 'boardroom-job-launcher-faults.exe');
  if (p === null) return null;
  const cfg: ContainmentConfig = { launcherPath: p.file, expectedSha256: p.sha256, expectedVariant: 'faults', extraArgs: ['--fault', fault] };
  if (o.readyTimeoutMs !== undefined) cfg.readyTimeoutMs = o.readyTimeoutMs;
  if (o.terminateTimeoutMs !== undefined) cfg.terminateTimeoutMs = o.terminateTimeoutMs;
  return cfg;
}

// ---------------------------------------------------------------------------
// Prerequisites (W19) and elevation (W18): read-only queries, nothing changed
// ---------------------------------------------------------------------------

export type SmartAppControl = 'off' | 'on' | 'evaluation' | 'not-present' | 'unreadable';

/**
 * Smart App Control state, read-only (reg.exe query). 0 = Off, 1 = On,
 * 2 = Evaluation. Nothing is ever written; Boardroom never asks for it to be
 * changed.
 */
export function smartAppControlState(): SmartAppControl {
  const r = spawnSync(system32('reg.exe'), ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy', '/v', 'VerifiedAndReputablePolicyState'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  if (r.error !== undefined) return 'unreadable';
  if (r.status !== 0) return 'not-present';
  const m = /VerifiedAndReputablePolicyState\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(r.stdout ?? '');
  if (m === null) return 'unreadable';
  const v = parseInt(m[1]!, 16);
  return v === 0 ? 'off' : v === 1 ? 'on' : v === 2 ? 'evaluation' : 'unreadable';
}

/** True when this process runs elevated (High mandatory level S-1-16-12288). Only the boolean is kept. */
export function isElevated(): boolean | null {
  const r = spawnSync(system32('whoami.exe'), ['/groups'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  if (r.error !== undefined || r.status !== 0) return null;
  const out = r.stdout ?? '';
  if (/S-1-16-12288|S-1-16-16384/.test(out)) return true;
  return /S-1-16-8192/.test(out) ? false : null;
}

/** Mark of the Web: a Zone.Identifier stream on the file (downloaded files carry one). */
export function hasMarkOfTheWeb(file: string): boolean | null {
  try {
    fs.statSync(`${file}:Zone.Identifier`);
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === 'ENOENT' ? false : null;
  }
}

/** Image-name counts from tasklist.exe (read-only; names only, no command lines). */
function countImages(names: readonly string[]): Record<string, number> | null {
  const r = spawnSync(system32('tasklist.exe'), ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  if (r.error !== undefined || r.status !== 0) return null;
  const counts: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
  for (const line of (r.stdout ?? '').split(/\r?\n/)) {
    const m = /^"([^"]+)"/.exec(line);
    if (m === null) continue;
    const name = m[1]!.toLowerCase();
    if (name in counts) counts[name]! += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// A launcher started directly (W12 outer job only)
// ---------------------------------------------------------------------------

interface DirectLauncher {
  child: ChildProcess;
  channel: LauncherChannel;
  stdout: () => string;
  exited: Promise<void>;
}

function startDirectLauncher(cfg: ContainmentConfig, exe: string, args: string[], env: Record<string, string>, attemptId: string): DirectLauncher | { refused: string } {
  const inv = buildLauncherInvocation(cfg, exe, args, attemptId);
  if ('refused' in inv) return inv;
  const child = spawn(inv.file, inv.args, { stdio: inv.stdio, windowsHide: true, shell: false, env });
  const channel = new LauncherChannel(child.stdio[3] as Duplex);
  let out = '';
  child.stdout!.on('data', (c: Buffer) => {
    out += c.toString();
  });
  child.stderr!.resume();
  child.stdin!.end();
  const exited = new Promise<void>((r) => {
    if (child.exitCode !== null) r();
    child.once('exit', () => r());
    child.once('error', () => r());
  });
  return { child, channel, stdout: () => out, exited };
}

async function withTimeout(p: Promise<unknown>, ms: number): Promise<boolean> {
  return Promise.race([p.then(() => true), sleep(ms).then(() => false)]);
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

export function containmentChecks(d: ContainmentCheckDeps): CheckDef[] {
  const { ok, fail, unknown, na } = d;
  const pidFileIn = (ctx: DiagContext): string => path.join(fs.mkdtempSync(path.join(ctx.tmpRoot, 'pids-')), 'pids.txt');

  /** Runs one Stop-terminated spawn-grandchild attempt with the given harness extras. */
  async function stoppedTree(ctx: DiagContext, extra: Partial<HarnessContext>, opts: { afterClaims?: (h: HarnessContext) => void | Promise<void>; stop?: boolean } = {}) {
    const { h, runId } = d.harnessFor(ctx, extra);
    const pidFile = pidFileIn(ctx);
    const ac = new AbortController();
    const attempt = runAttempt(
      d.fakeSpec(runId, 'spawn-grandchild', { args: ['--pid-file', pidFile, '--lifetime', String(d.fakeLifetime.tree)], signal: ac.signal, deadlineMs: 90_000 }),
      h,
    );
    const w = d.watchPids(ctx, pidFile, d.fakeLifetime.tree);
    let claimsError: string | null = null;
    try {
      await w.waitFor(3);
    } catch (e) {
      claimsError = (e as Error).message;
    }
    if (claimsError === null) await opts.afterClaims?.(h);
    const stopMs = Date.now();
    if (opts.stop !== false || claimsError !== null) ac.abort();
    const r = await attempt;
    const s = await d.survivorsOf(w, ctx);
    return { h, r, s, w, stopMs, claimsError };
  }

  const checks: CheckDef[] = [
    {
      id: 'CONTAIN-PREREQUISITES',
      category: 'platform',
      title: 'W19 Containment prerequisites: Windows build, launcher hashes, Smart App Control, Mark of the Web',
      testRefs: ['W19', 'T38', 'T40'],
      run: async (ctx) => {
        const cfg = defaultContainmentConfig();
        const faults = fixtureMatches(d.repoRoot, 'boardroom-job-launcher-faults.exe');
        const probe = fixtureMatches(d.repoRoot, 'breakaway-probe.exe');
        if (ctx.platform !== 'win32') {
          let hashOk = false;
          try {
            hashOk = sha256File(cfg.launcherPath) === cfg.expectedSha256;
          } catch {
            hashOk = false;
          }
          return na(WINDOWS_ONLY, { launcherHashMatchesPin: hashOk, faultBuildHashMatches: faults.matches, probeHashMatches: probe.matches });
        }
        const build = windowsBuild(os.release());
        const avail = checkContainmentAvailable(cfg);
        const sac = smartAppControlState();
        const ev: Record<string, EvidenceValue> = {
          windowsBuild: build,
          minimumBuild: MIN_WINDOWS_BUILD,
          launcherAvailable: avail.ok,
          launcherRefusal: avail.ok ? null : avail.reason,
          faultBuildHashMatches: faults.matches,
          probeHashMatches: probe.matches,
          smartAppControl: sac,
          launcherMarkOfTheWeb: hasMarkOfTheWeb(cfg.launcherPath),
          faultBuildMarkOfTheWeb: faults.file === '' ? null : hasMarkOfTheWeb(faults.file),
          elevated: isElevated(),
        };
        if (!avail.ok) {
          return fail(
            `The containment launcher is not usable (${avail.reason}); every Windows attempt will be refused as unsupported.`,
            'Make sure the repository was updated with git (not copied from a ZIP) and nothing changed the launcher file, then run again. Report this result.',
            ev,
          );
        }
        if (!faults.matches || !probe.matches) {
          return fail('A test-only launcher fixture does not match its pinned hash; the containment checks that use it cannot run.', REPORT, ev);
        }
        const note = sac === 'on' || sac === 'evaluation' ? ` Smart App Control is ${sac}; if Windows blocks the unsigned launcher, the containment checks report it.` : '';
        return ok(`Windows build ${build} supports nested Job Objects and the launcher matches its pinned hash.${note}`, ev);
      },
    },
    {
      id: 'CONTAIN-NON-ELEVATED',
      category: 'platform',
      title: 'W18 Containment runs without administrator rights',
      testRefs: ['W18'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const elevated = isElevated();
        if (elevated === false) return ok('This run is not elevated; every containment check in this report ran with standard user rights.', { elevated });
        if (elevated === true) return unknown('This run is elevated (administrator), so it is not evidence that containment works without administrator rights.', 'Run npm run verify:windows again from a normal (not "Run as administrator") terminal.', { elevated });
        return unknown('The elevation state could not be read.', REPORT, { elevated: null });
      },
    },
    {
      id: 'SIM-CONTAIN-SETUP-FAILURE',
      launches: true,
      category: 'simulation',
      title: 'W8 Containment setup failure at each stage fails closed (fault build)',
      testRefs: ['W8', 'T35'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const cases: Array<[string, string]> = [
          ['fail-create-job', 'create-job'],
          ['fail-set-limits', 'set-limits'],
          ['weaken-limits', 'verify-limits'],
          ['fail-attributes', 'attributes'],
          ['fail-create-process', 'create-process'],
          ['fail-membership', 'verify-membership'],
          ['no-ready', 'ready-timeout'],
        ];
        const rows: Record<string, EvidenceValue>[] = [];
        const bad: string[] = [];
        for (const [fault, stage] of cases) {
          const cfg = faultConfig(d.repoRoot, fault, { readyTimeoutMs: 3_000 });
          if (cfg === null) return fail('The fault-injection launcher fixture is missing.', REPORT);
          const { h, runId } = d.harnessFor(ctx, { containment: cfg });
          const pidFile = pidFileIn(ctx);
          const before = d.launchCount();
          const r = await runAttempt(d.fakeSpec(runId, 'spawn-grandchild', { args: ['--pid-file', pidFile, '--lifetime', String(d.fakeLifetime.tree)] }), h);
          await sleep(1_000);
          const launches = d.launchCount() - before;
          const pidFileCreated = fs.existsSync(pidFile);
          const reasonOk = r.diagnostics.reasons.includes(`containment-setup-failed:${stage}`);
          const row = {
            fault,
            expectedStage: stage,
            outcome: r.outcome,
            reasonMatches: reasonOk,
            launches,
            providerStarted: pidFileCreated,
            unresolvedWork: h.registry.hasUnresolvedWork(),
            setupFailedWin32: r.diagnostics.containment?.setupFailedWin32 ?? null,
          };
          rows.push(row);
          if (r.outcome !== 'unsupported' || !reasonOk || launches !== 1 || pidFileCreated || row.unresolvedWork) bad.push(fault);
        }
        const ev = { cases: rows };
        return bad.length === 0
          ? ok(`All ${cases.length} injected setup failures ended as unsupported with the stage named, one launcher start each, no provider code run and no unresolved work.`, ev)
          : fail(`Fail-closed behaviour not confirmed for: ${bad.join(', ')}.`, REPORT, ev);
      },
    },
    {
      id: 'SIM-CONTAIN-LAUNCHER-KILLED',
      launches: true,
      category: 'simulation',
      title: 'W6 Launcher ended directly: the whole tree ends with it (kill-on-close)',
      testRefs: ['W6', 'T37'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        let endLauncher: (() => void) | null = null;
        const { r, s, w, stopMs, claimsError } = await stoppedTree(
          ctx,
          { faultHooks: { onLauncherReady: (end) => (endLauncher = end) } },
          {
            stop: false,
            afterClaims: async () => {
              (endLauncher as (() => void) | null)?.();
              await sleep(100);
            },
          },
        );
        if (claimsError !== null) return fail(claimsError, REPORT);
        const ev = { ...d.brief(r), ...containmentBrief(r), ...d.independentEvidence(s), ...d.terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()) };
        if (s.alive.length > 0) return fail(`${s.alive.length} fake process(es) survived the end of the launcher.`, REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (r.diagnostics.containment?.basis !== 'kill-on-close') return unknown(`Every process ended, but the evidence basis was ${r.diagnostics.containment?.basis ?? 'none'}, not kill-on-close.`, REPORT, ev);
        return ok('Ending the launcher closed the job and every process in it; Boardroom reported kill-on-close evidence.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-LAUNCHER-HANG',
      launches: true,
      category: 'simulation',
      title: 'W7 Launcher that ignores terminate is ended after the bound; tree gone, no unresolved work',
      testRefs: ['W7', 'T37'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const cfg = faultConfig(d.repoRoot, 'ignore-terminate', { terminateTimeoutMs: 2_000 });
        if (cfg === null) return fail('The fault-injection launcher fixture is missing.', REPORT);
        const { h, r, s, w, stopMs, claimsError } = await stoppedTree(ctx, { containment: cfg });
        if (claimsError !== null) return fail(claimsError, REPORT);
        const ev = { ...d.brief(r), ...containmentBrief(r), unresolvedWork: h.registry.hasUnresolvedWork(), ...d.independentEvidence(s), ...d.terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()) };
        if (s.alive.length > 0) return fail(`${s.alive.length} fake process(es) survived although the launcher was ended.`, REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (r.outcome !== 'cancelled') return fail(`Expected cancelled, got ${r.outcome}.`, REPORT, ev);
        if (h.registry.hasUnresolvedWork()) return unknown('The tree is gone, but the harness kept the work unresolved.', REPORT, ev);
        return ok(`The launcher did not answer terminate, was ended through its handle after the bound, and the tree ended with the job (${Date.now() - stopMs} ms after Stop).`, ev);
      },
    },
    {
      id: 'SIM-CONTAIN-BREAKAWAY-EXPLICIT',
      launches: true,
      category: 'simulation',
      title: 'W9 Explicit breakaway (CREATE_BREAKAWAY_FROM_JOB) from inside the job is refused',
      testRefs: ['W9'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const probe = fixtureMatches(d.repoRoot, 'breakaway-probe.exe');
        if (!probe.matches) return fail('The breakaway probe does not match its pinned hash; it was not run.', REPORT);
        const { h, runId } = d.harnessFor(ctx);
        const r = await runAttempt(d.fakeSpec(runId, 'probe', { args: ['--probe', probe.file, '--probe-mode', '--breakaway'] }), h);
        let reply: { probe?: { inJob?: boolean; created?: boolean; win32?: number } | null } = {};
        try {
          reply = JSON.parse(r.replyText ?? '{}') as typeof reply;
        } catch {
          /* handled below */
        }
        const pr = reply.probe ?? null;
        const ev = { ...d.brief(r), ...containmentBrief(r), probeInJob: pr?.inJob ?? null, breakawayCreated: pr?.created ?? null, breakawayWin32Error: pr?.win32 ?? null };
        if (pr === null || pr === undefined) return unknown('The probe did not report a result.', REPORT, ev);
        if (pr.created === true) return fail('A process was created with CREATE_BREAKAWAY_FROM_JOB from inside the job: the job allows breakaway.', REPORT, ev);
        if (pr.inJob !== true) return fail('The probe was not inside the attempt job.', REPORT, ev);
        if (pr.win32 !== 5) return unknown(`Breakaway was refused, but with Windows error ${pr.win32 ?? 'none'} instead of access denied (5).`, REPORT, ev);
        return ok('The breakaway request was refused with access denied (5); no process left the job.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-EXIT-LEAVE-DETACHED',
      launches: true,
      category: 'simulation',
      title: 'W10 Normal exit leaving a detached process: ended at attempt end',
      testRefs: ['W10'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const { h, runId } = d.harnessFor(ctx);
        const pidFile = pidFileIn(ctx);
        const r = await runAttempt(d.fakeSpec(runId, 'exit-leave-detached', { args: ['--pid-file', pidFile, '--lifetime', String(d.fakeLifetime.breakaway)] }), h);
        const w = d.watchPids(ctx, pidFile, d.fakeLifetime.breakaway);
        try {
          await w.waitFor(2, 5_000);
        } catch (e) {
          return fail(`The fake did not record its root and detached leaf: ${(e as Error).message}`, REPORT, { ...d.brief(r), ...containmentBrief(r) });
        }
        const s = await d.survivorsOf(w, ctx);
        const c = r.diagnostics.containment;
        const ev = { ...d.brief(r), ...containmentBrief(r), ...d.independentEvidence(s) };
        if (s.alive.length > 0) return fail('The detached process outlived the attempt.', REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (r.outcome !== 'success') return fail(`Expected success, got ${r.outcome}.`, REPORT, ev);
        if (c === null || (c.activeAtProviderExit ?? 0) < 1 || c.basis !== 'job-empty') {
          return unknown('The leaf is gone, but the launcher evidence did not show it in the job at provider exit followed by job-empty.', REPORT, ev);
        }
        return ok(`The provider exited with ${c.activeAtProviderExit} process(es) still in the job; the job was emptied at attempt end and the leaf is gone.`, ev);
      },
    },
    {
      id: 'SIM-CONTAIN-NESTED-JOBS',
      launches: true,
      category: 'simulation',
      title: 'W11 Nested jobs: Node children that create their own jobs stay in the attempt job',
      testRefs: ['W11'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const { r, s, w, stopMs, claimsError } = await stoppedTree(ctx, {});
        if (claimsError !== null) return fail(claimsError, REPORT);
        const members = r.diagnostics.containment?.jobMembersAtTermination ?? [];
        const claimed = [...w.pidsByRole().values()].flat();
        const inJob = claimed.filter((p) => members.includes(p)).length;
        const ev = {
          ...d.brief(r),
          ...containmentBrief(r),
          fakeProcessesClaimed: claimed.length,
          fakeProcessesListedAsJobMembers: inJob,
          ...d.independentEvidence(s),
          ...d.terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()),
        };
        if (s.alive.length > 0) return fail(`${s.alive.length} fake process(es) survived Stop.`, REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (inJob < 3) return unknown(`Every process ended, but only ${inJob} of the 3 Node processes were listed as job members at termination.`, REPORT, ev);
        return ok('Root, middle and leaf (each a Node process with its own libuv job) were listed as members of the attempt job and ended with it.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-OUTER-JOB',
      launches: true,
      category: 'simulation',
      title: 'W12 Boardroom running inside an outer job still contains its attempts',
      testRefs: ['W12'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const dir = fs.mkdtempSync(path.join(ctx.tmpRoot, 'outer-'));
        const pidFile = path.join(dir, 'pids.txt');
        const host = path.join(d.repoRoot, 'test', 'fixtures', 'outer-job-host.ts');
        // The outer job is made by a second copy of the production launcher, started directly.
        const env = d.basicParentEnv();
        const dl = startDirectLauncher(defaultContainmentConfig(), process.execPath, [host, pidFile, dir, String(d.fakeLifetime.tree)], env, `outer-${Date.now()}`);
        if ('refused' in dl) return fail(`The outer launcher could not be prepared: ${dl.refused}.`, REPORT);
        const w = d.watchPids(ctx, pidFile, d.fakeLifetime.tree);
        const ready = await dl.channel.waitFor(() => dl.channel.find('ready') ?? dl.channel.find('setup-failed'), 10_000);
        const exitedMsg = ready?.t === 'ready' ? await dl.channel.waitFor(() => dl.channel.find('exited'), 60_000) : null;
        if (exitedMsg !== null) dl.channel.sendTerminate('attempt-end');
        const report = exitedMsg !== null ? await dl.channel.waitFor(() => dl.channel.find('job-empty') ?? dl.channel.find('job-not-empty'), 8_000) : null;
        dl.channel.close();
        if (!(await withTimeout(dl.exited, 5_000))) {
          dl.child.kill();
          await withTimeout(dl.exited, 5_000);
        }
        const s = await d.survivorsOf(w, ctx);
        let inner: { outcome?: string; treeTerminated?: string; basis?: string | null; coverage?: string | null; launcherInJob?: boolean | null } = {};
        const line = dl.stdout().split(/\r?\n/).find((l) => l.startsWith('OUTER-JOB-RESULT '));
        try {
          inner = line === undefined ? {} : (JSON.parse(line.slice('OUTER-JOB-RESULT '.length)) as typeof inner);
        } catch {
          inner = {};
        }
        const ev: Record<string, EvidenceValue> = {
          outerReady: ready?.t === 'ready',
          outerReport: report?.t ?? null,
          innerOutcome: inner.outcome ?? null,
          innerTreeTerminated: inner.treeTerminated ?? null,
          innerBasis: inner.basis ?? null,
          innerCoverage: inner.coverage ?? null,
          innerLauncherInOuterJob: inner.launcherInJob ?? null,
          ...d.independentEvidence(s),
        };
        if (ready?.t !== 'ready') return fail('The outer launcher did not create its job.', REPORT, ev);
        if (s.alive.length > 0) return fail(`${s.alive.length} fake process(es) survived.`, REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (inner.outcome !== 'cancelled' || inner.treeTerminated !== 'true' || inner.basis !== 'job-empty') {
          return fail('Inside the outer job, the attempt was not contained as expected (see inner evidence).', REPORT, ev);
        }
        return ok('Inside an outer kill-on-close job, the inner launcher created its nested job, Stop emptied it, and the outer job was empty afterwards.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-HANDLES',
      launches: true,
      category: 'safety',
      title: 'W13 Handle hygiene: the provider cannot use the control channel and holds no job handle',
      testRefs: ['W13'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const probe = fixtureMatches(d.repoRoot, 'breakaway-probe.exe');
        if (!probe.matches) return fail('The probe does not match its pinned hash; it was not run.', REPORT);
        const { h, runId } = d.harnessFor(ctx);
        const r = await runAttempt(d.fakeSpec(runId, 'probe', { args: ['--probe', probe.file, '--probe-mode', '--job-handles'] }), h);
        let reply: { probe?: { inJob?: boolean; jobHandles?: number } | null; fd3?: string } = {};
        try {
          reply = JSON.parse(r.replyText ?? '{}') as typeof reply;
        } catch {
          /* handled below */
        }
        const ev = { ...d.brief(r), ...containmentBrief(r), providerFd3: reply.fd3 ?? null, probeInJob: reply.probe?.inJob ?? null, jobHandlesVisibleToProbe: reply.probe?.jobHandles ?? null };
        if (reply.probe === undefined || reply.probe === null) return unknown('The probe did not report a result.', REPORT, ev);
        if ((reply.probe.jobHandles ?? -1) !== 0) return fail('A process inside the job holds a usable Job Object handle.', REPORT, ev);
        if (reply.probe.inJob !== true) return fail('The probe was not inside the attempt job.', REPORT, ev);
        if (reply.fd3 !== 'closed') return unknown(`The provider reported file descriptor 3 as ${reply.fd3 ?? 'unknown'}; the control channel may be visible to it.`, REPORT, ev);
        return ok('Inside the job no process holds a job handle, and the provider has no file descriptor 3 (the control channel is not inherited).', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-DECOY',
      launches: true,
      category: 'safety',
      title: 'W14 An unrelated process from the same executable survives Stop',
      testRefs: ['W14'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        // Started directly, outside Boardroom; ended below through its own handle.
        const decoy = spawn(process.execPath, [d.fakeScript, 'slow', '--lifetime', String(d.fakeLifetime.breakaway)], { stdio: 'ignore', windowsHide: true, shell: false });
        const decoyExited = new Promise<void>((r) => {
          decoy.once('exit', () => r());
          decoy.once('error', () => r());
        });
        await sleep(500);
        const { r, s, w, stopMs, claimsError } = await stoppedTree(ctx, {});
        const decoyAlive = decoy.exitCode === null && decoy.signalCode === null;
        decoy.kill();
        await withTimeout(decoyExited, 5_000);
        if (claimsError !== null) return fail(claimsError, REPORT);
        const ev = { ...d.brief(r), ...containmentBrief(r), decoyAliveAfterStop: decoyAlive, ...d.independentEvidence(s), ...d.terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()) };
        if (!decoyAlive) return fail('The unrelated decoy process ended during the attempt.', REPORT, ev);
        if (s.alive.length > 0) return fail(`${s.alive.length} fake process(es) of the attempt survived Stop.`, REPORT, ev);
        return ok('The attempt tree ended at Stop; the unrelated node.exe started outside Boardroom was untouched.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-REPEAT',
      launches: true,
      category: 'simulation',
      title: 'W16 Twenty sequential contained attempts leave nothing behind',
      testRefs: ['W16'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const names = ['boardroom-job-launcher.exe', 'conhost.exe'];
        const before = countImages(names);
        const outcomes: Record<string, number> = {};
        let notEmpty = 0;
        for (let i = 0; i < 20; i++) {
          const { h, runId } = d.harnessFor(ctx);
          const r = await runAttempt(d.fakeSpec(runId, 'echo', { stdinText: `repeat ${i}` }), h);
          outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
          if (r.diagnostics.containment?.basis !== 'job-empty') notEmpty++;
        }
        await sleep(1_000);
        const after = countImages(names);
        const ev: Record<string, EvidenceValue> = { attempts: 20, outcomes, attemptsWithoutJobEmpty: notEmpty, before, after };
        if (before === null || after === null) return unknown('Process counts could not be read.', REPORT, ev);
        if ((outcomes.success ?? 0) !== 20) return fail('Not every attempt succeeded.', REPORT, ev);
        if (after['boardroom-job-launcher.exe']! > before['boardroom-job-launcher.exe']!) return fail('Launcher processes were left running.', REPORT, ev);
        if (notEmpty > 0) return unknown(`${notEmpty} attempt(s) did not report job-empty.`, REPORT, ev);
        if (after['conhost.exe']! > before['conhost.exe']!) return unknown('The console host count grew during the run; this may be unrelated activity on the computer.', 'Run again with other programs closed. Report this result.', ev);
        return ok('20 attempts succeeded, each emptied its job, and no launcher or console host process was left over.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-WMI-LIMITATION',
      launches: true,
      category: 'simulation',
      title: 'W17 Documented limitation: a process created through WMI is not a descendant and is outside the job',
      testRefs: ['W17'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        if (ctx.includeWmiLimitation !== true) {
          return na('Not run (opt-in): add --include-wmi-limitation to run it. It deliberately leaves a bounded fake process outside containment for about 15 seconds.', { resultCategory: 'NOT-RUN' });
        }
        const lifetime = 15_000;
        const { h, runId } = d.harnessFor(ctx);
        const pidFile = pidFileIn(ctx);
        const ac = new AbortController();
        const p = runAttempt(d.fakeSpec(runId, 'wmi-escape', { args: ['--pid-file', pidFile, '--lifetime', String(lifetime)], signal: ac.signal, deadlineMs: 60_000 }), h);
        const w = d.watchPids(ctx, pidFile, lifetime);
        let leafSeen = true;
        try {
          await w.waitFor(2, 20_000);
        } catch {
          leafSeen = false;
        }
        ac.abort();
        const r = await p;
        const s = await d.survivorsOf(w, ctx);
        const leafPids = w.pidsByRole().get('wmi-leaf') ?? [];
        const targets = r.diagnostics.termination?.targets.map((t) => t.pid) ?? [];
        const ev: Record<string, EvidenceValue> = {
          ...d.brief(r),
          ...containmentBrief(r),
          wmiLeafCreated: leafSeen,
          wmiLeafAliveAfterStop: s.alive.length > 0,
          wmiLeafKnownToHarness: leafPids.some((pid) => targets.includes(pid)),
          ...d.independentEvidence(s),
        };
        if (!leafSeen) return na('The WMI-created process did not appear (WMI may be unavailable); the limitation was not demonstrated.', { ...ev, resultCategory: 'NOT-REPRODUCED' });
        if (s.alive.length > 0) {
          return na(
            'LIMITATION CONFIRMED: a process created through WMI is not a descendant of the provider, is outside the job and survived Stop. It ends by its bounded fake lifetime; Boardroom did not claim it as contained.',
            { ...ev, resultCategory: 'LIMITATION-CONFIRMED' },
          );
        }
        return na('The WMI-created process did not survive Stop in this run; the limitation is still documented.', { ...ev, resultCategory: 'NOT-REPRODUCED' });
      },
    },
  ];
  return checks;
}

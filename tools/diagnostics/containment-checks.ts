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
 * 004A.3 (C-4, C-6): W9 is split into W9a (direct breakaway refused) and W9b
 * (breakaway from a nested job stays in Boardroom's job). On Windows, every
 * check that stops a tree also requires the normal evidence path: launcher
 * report job-empty, no protocol violation, a complete member list, and every
 * process that was alive just before Stop listed as a member of Boardroom's
 * job (jobEvidenceProblems). Processes that exited on their own before Stop
 * are counted separately and are not expected in the list.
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
    jobMembersComplete: c.jobMembersComplete,
    remainingMembers: c.remainingMembers.length,
    launcherHashVerified: c.launcherHashVerified,
    jobEmptyMs: c.jobEmptyMs,
    terminateReason: c.terminateReason,
    protocolViolation: c.protocolViolation,
    method: t?.method ?? null,
    coverage: t?.coverage ?? null,
    harnessStatus: t?.status ?? null,
  };
}

/**
 * The Windows evidence-path requirements for a check that stops a tree
 * (004A.3, C-6). Returns the problems found (empty when the evidence is
 * complete) and the evidence to report.
 *
 * expectedMembers: PIDs confirmed alive by identity just before Stop (or just
 * before the attempt ended). Each must appear in the member list the launcher
 * read from Boardroom's job at termination. A process that exited earlier is
 * not expected there.
 */
export function jobEvidenceProblems(r: AttemptResult, expectedMembers: readonly number[]): { problems: string[]; evidence: Record<string, EvidenceValue> } {
  const c = r.diagnostics.containment;
  if (c === null) return { problems: ['no containment evidence: the attempt did not run through the launcher'], evidence: { expectedMembers: expectedMembers.length } };
  const members = c.jobMembersAtTermination;
  const missing = expectedMembers.filter((p) => !members.includes(p));
  const problems: string[] = [];
  if (c.protocolViolation !== null || c.basis === 'protocol-violation') problems.push('containment evidence path degraded: the launcher broke the control protocol');
  else if (c.basis !== 'job-empty') problems.push(`containment evidence path degraded: basis ${c.basis}, not job-empty`);
  if (c.jobMembersComplete !== true) problems.push('the job member list at termination was incomplete or unreadable');
  if (missing.length > 0) problems.push(`${missing.length} process(es) confirmed alive before termination were not listed as members of Boardroom's job`);
  return {
    problems,
    evidence: {
      expectedMembers: expectedMembers.length,
      expectedMembersListed: expectedMembers.length - missing.length,
      missingMembers: missing.length,
      jobMembersComplete: c.jobMembersComplete,
      protocolViolationPresent: c.protocolViolation !== null,
    },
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
    const claimsMs = Date.now();
    // Which claimed processes are alive just before Stop (by identity): those must be job members.
    const pre = claimsError === null ? await d.survivorsOf(w, ctx) : null;
    if (claimsError === null) await opts.afterClaims?.(h);
    const stopMs = Date.now();
    if (opts.stop !== false || claimsError !== null) ac.abort();
    const r = await attempt;
    const s = await d.survivorsOf(w, ctx);
    const checkedMs = Date.now();
    return { h, r, s, w, stopMs, claimsError, aliveBeforeStop: pre?.alive ?? [], exitedBeforeStop: pre?.gone ?? [], withinLifetime: checkedMs - claimsMs < d.fakeLifetime.tree - 5_000, msFromClaimsToCheck: checkedMs - claimsMs };
  }

  /** Runs the breakaway probe in W9a (direct) or W9b (nested) mode inside a Stop-terminated attempt. */
  async function probeAttempt(ctx: DiagContext, mode: '--direct' | '--nested', probeFile: string) {
    const HOLD = 20_000;
    const { h, runId } = d.harnessFor(ctx);
    const dir = fs.mkdtempSync(path.join(ctx.tmpRoot, 'probe-'));
    const pidFile = path.join(dir, 'pids.txt');
    const outFile = path.join(dir, 'probe.json');
    const ac = new AbortController();
    const attempt = runAttempt(
      d.fakeSpec(runId, 'probe', { args: ['--probe', probeFile, '--probe-mode', mode, '--probe-hold-ms', String(HOLD), '--pid-file', pidFile, '--probe-out', outFile, '--lifetime', '30000'], signal: ac.signal, deadlineMs: 90_000 }),
      h,
    );
    const w = d.watchPids(ctx, pidFile, 30_000);
    type ChildRes = { created?: boolean; win32?: number; childPid?: number; childInSomeJob?: boolean };
    type ProbeOut = { probe?: { probePid?: number; inSomeJob?: boolean; breakaway?: ChildRes; control?: ChildRes } | null; claims?: number };
    const readOut = (): ProbeOut | null => {
      try {
        return JSON.parse(fs.readFileSync(outFile, 'utf8')) as ProbeOut;
      } catch {
        return null;
      }
    };
    let out = readOut();
    const t0 = Date.now();
    while (out === null && Date.now() - t0 < 20_000) {
      await sleep(100);
      out = readOut();
    }
    let claimsError: string | null = out === null ? 'the probe did not report within 20 s' : null;
    if (out !== null) {
      try {
        await w.waitFor(1 + (out.claims ?? 0), 10_000);
      } catch (e) {
        claimsError = (e as Error).message;
      }
    }
    const claimsMs = Date.now();
    const pr = out?.probe ?? null;
    // W9b: the nested probe exits right after reporting; wait (bounded) until it is gone, so the
    // processes alive before Stop are only those that must still be job members.
    let probeExitedBeforeStop: boolean | null = null;
    if (mode === '--nested' && pr?.probePid !== undefined) {
      for (let i = 0; i < 25; i++) {
        const st = await d.survivorsOf(w, ctx);
        if (!st.alive.includes(pr.probePid)) {
          probeExitedBeforeStop = true;
          break;
        }
        probeExitedBeforeStop = false;
        await sleep(200);
      }
    }
    const pre = await d.survivorsOf(w, ctx);
    const stopMs = Date.now();
    ac.abort();
    const r = await attempt;
    const s = await d.survivorsOf(w, ctx);
    const checkedMs = Date.now();
    return { h, r, s, w, pr, stopMs, claimsError, aliveBeforeStop: pre.alive, exitedBeforeStop: pre.gone, probeExitedBeforeStop, withinHold: checkedMs - claimsMs < HOLD - 2_000, msFromClaimsToCheck: checkedMs - claimsMs, hold: HOLD };
  }

  /** Common FAIL/UNKNOWN rules for a stopped tree on Windows; null when they all hold. */
  function treeVerdict(o: { r: AttemptResult; s: SurvivorCheck; aliveBeforeStop: number[]; withinLifetime: boolean }, ev: Record<string, EvidenceValue>): Outcome | null {
    if (o.s.alive.length > 0) return fail(`${o.s.alive.length} fake process(es) survived Stop.`, REPORT, ev);
    if (o.s.uncertain.length > 0) return unknown(`${o.s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
    const j = jobEvidenceProblems(o.r, o.aliveBeforeStop);
    Object.assign(ev, j.evidence);
    if (j.problems.length > 0) return fail(`Every process ended, but ${j.problems.join('; ')}.`, REPORT, ev);
    if (!o.withinLifetime) return unknown('The processes are gone, but the check ran too late to rule out that they ended on their own.', 'Run the diagnostics again; report this result if it repeats.', ev);
    return null;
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
      id: 'SIM-CONTAIN-BREAKAWAY-DIRECT',
      launches: true,
      category: 'simulation',
      title: 'W9a Direct breakaway: with Boardroom\'s job as the immediate job, CREATE_BREAKAWAY_FROM_JOB is refused (error 5)',
      testRefs: ['W9a'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const probe = fixtureMatches(d.repoRoot, 'breakaway-probe.exe');
        if (!probe.matches) return fail('The breakaway probe does not match its pinned hash; it was not run.', REPORT);
        // The fake provider starts the probe DETACHED: Node (libuv) does not put a detached
        // child in its own job, so the probe's immediate job is Boardroom's job.
        const o = await probeAttempt(ctx, '--direct', probe.file);
        const pr = o.pr;
        const members = o.r.diagnostics.containment?.jobMembersAtTermination ?? [];
        const probePid = pr?.probePid ?? null;
        const controlPid = pr?.control?.childPid ?? null;
        const breakawayPid = pr?.breakaway?.childPid ?? null;
        const ev: Record<string, EvidenceValue> = {
          ...d.brief(o.r),
          ...containmentBrief(o.r),
          probeReported: pr !== null,
          probeInSomeJob: pr?.inSomeJob ?? null,
          probeListedAsMember: probePid !== null && members.includes(probePid),
          breakawayCreated: pr?.breakaway?.created ?? null,
          breakawayWin32Error: pr?.breakaway?.win32 ?? null,
          breakawayChildListedAsMember: breakawayPid !== null && breakawayPid !== 0 && members.includes(breakawayPid),
          controlCreated: pr?.control?.created ?? null,
          controlWin32Error: pr?.control?.win32 ?? null,
          controlChildListedAsMember: controlPid !== null && controlPid !== 0 && members.includes(controlPid),
          aliveBeforeStop: o.aliveBeforeStop.length,
          msFromClaimsToCheck: o.msFromClaimsToCheck,
          ...d.independentEvidence(o.s),
        };
        if (o.claimsError !== null || pr === null) return unknown(`The probe evidence is missing: ${o.claimsError ?? 'no result'}.`, REPORT, ev);
        if (pr.breakaway?.created === true) {
          return fail('A process was created with CREATE_BREAKAWAY_FROM_JOB while Boardroom\'s job was the immediate job: the job permits breakaway.', REPORT, ev);
        }
        if (pr.control?.created !== true) {
          return unknown(`The control child (same request without breakaway) was not created (Windows error ${pr.control?.win32 ?? 'none'}), so the refusal cannot be attributed to the breakaway request.`, REPORT, ev);
        }
        if (pr.breakaway?.win32 !== 5) return unknown(`Breakaway was refused, but with Windows error ${pr.breakaway?.win32 ?? 'none'} instead of access denied (5).`, REPORT, ev);
        // The intended arrangement: the probe and its control child are members of Boardroom's job.
        if (!ev.probeListedAsMember || !ev.controlChildListedAsMember) {
          return fail('The probe or its control child was not listed as a member of Boardroom\'s job, so the intended immediate-job arrangement is not established.', REPORT, ev);
        }
        const v = treeVerdict({ r: o.r, s: o.s, aliveBeforeStop: o.aliveBeforeStop, withinLifetime: o.withinHold }, ev);
        if (v !== null) return v;
        return ok('With Boardroom\'s job as the immediate job, breakaway was refused with access denied (5); the same child without the breakaway request was created, listed as a job member and ended at Stop.', ev);
      },
    },
    {
      id: 'SIM-CONTAIN-BREAKAWAY-NESTED',
      launches: true,
      category: 'simulation',
      title: 'W9b Nested breakaway: a child that breaks away from Node\'s own job stays in Boardroom\'s job and ends at Stop',
      testRefs: ['W9b'],
      run: async (ctx) => {
        if (ctx.platform !== 'win32') return na(WINDOWS_ONLY);
        const probe = fixtureMatches(d.repoRoot, 'breakaway-probe.exe');
        if (!probe.matches) return fail('The breakaway probe does not match its pinned hash; it was not run.', REPORT);
        // The fake provider starts the probe normally: it sits in Node's own job (breakaway
        // permitted), which is nested in Boardroom's job (breakaway not permitted).
        const o = await probeAttempt(ctx, '--nested', probe.file);
        const pr = o.pr;
        const members = o.r.diagnostics.containment?.jobMembersAtTermination ?? [];
        const child = pr?.breakaway?.childPid ?? 0;
        const ev: Record<string, EvidenceValue> = {
          ...d.brief(o.r),
          ...containmentBrief(o.r),
          probeReported: pr !== null,
          probeInSomeJob: pr?.inSomeJob ?? null,
          probeExitedBeforeStop: o.probeExitedBeforeStop,
          breakawayCreated: pr?.breakaway?.created ?? null,
          breakawayWin32Error: pr?.breakaway?.win32 ?? null,
          breakawayChildInSomeJob: pr?.breakaway?.childInSomeJob ?? null,
          breakawayChildAliveBeforeStop: child !== 0 && o.aliveBeforeStop.includes(child),
          breakawayChildListedAsMember: child !== 0 && members.includes(child),
          breakawayChildConfirmedGone: child !== 0 && o.s.gone.includes(child),
          breakawayChildHoldMs: o.hold,
          msFromClaimsToCheck: o.msFromClaimsToCheck,
          ...d.independentEvidence(o.s),
        };
        if (o.claimsError !== null || pr === null) return unknown(`The probe evidence is missing: ${o.claimsError ?? 'no result'}.`, REPORT, ev);
        if (pr.breakaway?.created !== true) {
          return unknown(
            `The nested case was not reproduced: the breakaway request was refused (Windows error ${pr.breakaway?.win32 ?? 'none'}). Nothing escaped, but the evidence W9b requires (a created child listed in Boardroom's job and gone after Stop) does not exist.`,
            REPORT,
            ev,
          );
        }
        if (child !== 0 && o.s.alive.includes(child)) return fail('The child that broke away from Node\'s job is still running after Stop: it escaped Boardroom\'s job.', REPORT, ev);
        if (!ev.breakawayChildAliveBeforeStop) return unknown('The breakaway child was not confirmed alive just before Stop, so its job membership at Stop is not evidence.', REPORT, ev);
        if (!ev.breakawayChildListedAsMember) return fail('The breakaway child was alive before Stop but is not listed as a member of Boardroom\'s job.', REPORT, ev);
        if (!ev.breakawayChildConfirmedGone) return unknown('The breakaway child could not be confirmed gone by identity after Stop.', REPORT, ev);
        const v = treeVerdict({ r: o.r, s: o.s, aliveBeforeStop: o.aliveBeforeStop, withinLifetime: o.withinHold }, ev);
        if (v !== null) return v;
        return ok('The child created with CREATE_BREAKAWAY_FROM_JOB from inside Node\'s nested job was listed as a member of Boardroom\'s job and was confirmed gone by identity after Stop, well before its own hold time.', ev);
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
        let attemptEnded = false;
        const attempt = runAttempt(d.fakeSpec(runId, 'exit-leave-detached', { args: ['--pid-file', pidFile, '--lifetime', String(d.fakeLifetime.breakaway)] }), h).then((x) => {
          attemptEnded = true;
          return x;
        });
        const w = d.watchPids(ctx, pidFile, d.fakeLifetime.breakaway);
        let claimsError: string | null = null;
        try {
          // 004A.3 (C-6): independent identities are captured while the attempt is still running.
          await w.waitFor(2, 10_000);
        } catch (e) {
          claimsError = (e as Error).message;
        }
        const claimsBeforeAttemptEnd = claimsError === null && !attemptEnded;
        const claimsMs = Date.now();
        const r = await attempt;
        const s = await d.survivorsOf(w, ctx);
        const checkedMs = Date.now();
        const c = r.diagnostics.containment;
        const leaf = w.pid('leaf');
        const ev: Record<string, EvidenceValue> = {
          ...d.brief(r),
          ...containmentBrief(r),
          claimsCapturedBeforeAttemptEnd: claimsBeforeAttemptEnd,
          leafListedAsMember: leaf !== undefined && (c?.jobMembersAtTermination ?? []).includes(leaf),
          msFromClaimsToCheck: checkedMs - claimsMs,
          ...d.independentEvidence(s),
        };
        if (claimsError !== null) return fail(`The fake did not record its root and detached leaf: ${claimsError}`, REPORT, ev);
        if (!claimsBeforeAttemptEnd) return unknown('The fake processes were not identified before the attempt ended, so there is no independent evidence for this run.', 'Run the diagnostics again; report this result if it repeats.', ev);
        if (s.alive.length > 0) return fail('The detached process outlived the attempt.', REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (leaf === undefined || !s.gone.includes(leaf)) return unknown('The detached leaf was not confirmed gone by identity.', REPORT, ev);
        if (r.outcome !== 'success') return fail(`Expected success, got ${r.outcome}.`, REPORT, ev);
        // The root exited on its own (normal exit); only the leaf is expected in the job at attempt end.
        const j = jobEvidenceProblems(r, [leaf]);
        Object.assign(ev, j.evidence);
        if (j.problems.length > 0) return fail(`The leaf is gone, but ${j.problems.join('; ')}.`, REPORT, ev);
        if (c === null || (c.activeAtProviderExit ?? 0) < 1) return fail('The launcher did not report the leaf still in the job when the provider exited.', REPORT, ev);
        if (checkedMs - claimsMs >= d.fakeLifetime.breakaway - 2_000) return unknown('The leaf is gone, but the check ran too late to rule out that it ended on its own.', 'Run the diagnostics again; report this result if it repeats.', ev);
        return ok(`The provider exited with ${c.activeAtProviderExit} process(es) still in the job; the leaf was listed as a job member at attempt end, the job was emptied and the leaf was confirmed gone by identity.`, ev);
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
        const o = await stoppedTree(ctx, {});
        const { r, s, w, stopMs, claimsError } = o;
        if (claimsError !== null) return fail(claimsError, REPORT);
        const members = r.diagnostics.containment?.jobMembersAtTermination ?? [];
        const claimed = [...w.pidsByRole().values()].flat();
        const inJob = claimed.filter((p) => members.includes(p)).length;
        const ev: Record<string, EvidenceValue> = {
          ...d.brief(r),
          ...containmentBrief(r),
          fakeProcessesClaimed: claimed.length,
          fakeProcessesAliveBeforeStop: o.aliveBeforeStop.length,
          fakeProcessesExitedBeforeStop: o.exitedBeforeStop.length,
          fakeProcessesListedAsJobMembers: inJob,
          msFromClaimsToCheck: o.msFromClaimsToCheck,
          ...d.independentEvidence(s),
          ...d.terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()),
        };
        // 004A.3 (C-6): all three Node processes must be alive before Stop and listed as members.
        if (o.aliveBeforeStop.length < 3 && s.alive.length === 0) return unknown(`Only ${o.aliveBeforeStop.length} of the 3 Node processes were confirmed alive before Stop, so membership of all three cannot be shown.`, REPORT, ev);
        const v = treeVerdict(o, ev);
        if (v !== null) return v;
        if (inJob < 3) return fail(`Only ${inJob} of the 3 Node processes were listed as job members at termination.`, REPORT, ev);
        return ok('Root, middle and leaf (each a Node process with its own libuv job) were alive before Stop, listed as members of the attempt job and ended with it (job-empty).', ev);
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
        const goFile = path.join(dir, 'stop-now');
        const host = path.join(d.repoRoot, 'test', 'fixtures', 'outer-job-host.ts');
        // The outer job is made by a second copy of the production launcher, started directly.
        const env = d.basicParentEnv();
        const dl = startDirectLauncher(defaultContainmentConfig(), process.execPath, [host, pidFile, dir, String(d.fakeLifetime.tree), goFile], env, `outer-${Date.now()}`);
        if ('refused' in dl) return fail(`The outer launcher could not be prepared: ${dl.refused}.`, REPORT);
        const w = d.watchPids(ctx, pidFile, d.fakeLifetime.tree);
        const ready = await dl.channel.waitFor(() => dl.channel.find('ready') ?? dl.channel.find('setup-failed'), 10_000);
        // 004A.3 (C-6): independent evidence. The host presses Stop only after this check has
        // captured the identities of the three fake processes and seen them alive.
        let claimsError: string | null = ready?.t === 'ready' ? null : 'outer launcher not ready';
        if (claimsError === null) {
          try {
            await w.waitFor(3, 30_000);
          } catch (e) {
            claimsError = (e as Error).message;
          }
        }
        const claimsMs = Date.now();
        const pre = claimsError === null ? await d.survivorsOf(w, ctx) : null;
        fs.writeFileSync(goFile, 'stop\n');
        const exitedMsg = ready?.t === 'ready' ? await dl.channel.waitFor(() => dl.channel.find('exited'), 60_000) : null;
        if (exitedMsg !== null) dl.channel.sendTerminate('attempt-end');
        const report = exitedMsg !== null ? await dl.channel.waitFor(() => dl.channel.find('job-empty') ?? dl.channel.find('job-not-empty'), 8_000) : null;
        dl.channel.close();
        if (!(await withTimeout(dl.exited, 5_000))) {
          dl.child.kill();
          await withTimeout(dl.exited, 5_000);
        }
        const s = await d.survivorsOf(w, ctx);
        const checkedMs = Date.now();
        let inner: { outcome?: string; treeTerminated?: string; basis?: string | null; coverage?: string | null; launcherInJob?: boolean | null; members?: number[]; membersComplete?: boolean | null; protocolViolation?: boolean } = {};
        const line = dl.stdout().split(/\r?\n/).find((l) => l.startsWith('OUTER-JOB-RESULT '));
        try {
          inner = line === undefined ? {} : (JSON.parse(line.slice('OUTER-JOB-RESULT '.length)) as typeof inner);
        } catch {
          inner = {};
        }
        const aliveBeforeStop = pre?.alive ?? [];
        const innerMembers = Array.isArray(inner.members) ? inner.members : [];
        const listed = aliveBeforeStop.filter((p) => innerMembers.includes(p)).length;
        const ev: Record<string, EvidenceValue> = {
          outerReady: ready?.t === 'ready',
          outerReport: report?.t ?? null,
          protocolViolationOuter: dl.channel.violation !== null,
          innerOutcome: inner.outcome ?? null,
          innerTreeTerminated: inner.treeTerminated ?? null,
          innerBasis: inner.basis ?? null,
          innerCoverage: inner.coverage ?? null,
          innerLauncherInOuterJob: inner.launcherInJob ?? null,
          innerMembersComplete: inner.membersComplete ?? null,
          innerProtocolViolation: inner.protocolViolation ?? null,
          fakeProcessesAliveBeforeStop: aliveBeforeStop.length,
          fakeProcessesListedAsInnerMembers: listed,
          msFromClaimsToCheck: checkedMs - claimsMs,
          ...d.independentEvidence(s),
        };
        if (ready?.t !== 'ready') return fail('The outer launcher did not create its job.', REPORT, ev);
        if (claimsError !== null) return fail(`The fake processes were not identified before Stop: ${claimsError}.`, REPORT, ev);
        if (s.alive.length > 0) return fail(`${s.alive.length} fake process(es) survived.`, REPORT, ev);
        if (s.uncertain.length > 0) return unknown(`${s.uncertain.length} fake process(es) could not be confirmed gone by identity.`, REPORT, ev);
        if (aliveBeforeStop.length < 3 || s.gone.length < 3) return unknown('Independent evidence is incomplete: the 3 fake processes were not all confirmed alive before Stop and gone after it.', REPORT, ev);
        if (inner.outcome !== 'cancelled' || inner.treeTerminated !== 'true' || inner.basis !== 'job-empty' || inner.protocolViolation !== false || inner.membersComplete !== true) {
          return fail('Inside the outer job, the attempt was not contained through the normal evidence path (see inner evidence).', REPORT, ev);
        }
        if (listed < 3) return fail(`Only ${listed} of the 3 fake processes were listed as members of the inner job.`, REPORT, ev);
        if (report?.t !== 'job-empty' || dl.channel.violation !== null) return fail('The outer job did not report job-empty through the normal evidence path.', REPORT, ev);
        if (checkedMs - claimsMs >= d.fakeLifetime.tree - 5_000) return unknown('The check ran too late to rule out that the processes ended on their own.', REPORT, ev);
        return ok('Inside an outer kill-on-close job, the inner launcher created its nested job; all 3 fake processes, identified independently before Stop, were listed as inner job members, the inner job was emptied at Stop and the outer job was empty afterwards.', ev);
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
        const o = await stoppedTree(ctx, {});
        const { r, s, w, stopMs, claimsError } = o;
        const decoyAlive = decoy.exitCode === null && decoy.signalCode === null;
        const decoyListed = decoy.pid !== undefined && (r.diagnostics.containment?.jobMembersAtTermination ?? []).includes(decoy.pid);
        decoy.kill();
        await withTimeout(decoyExited, 5_000);
        if (claimsError !== null) return fail(claimsError, REPORT);
        const ev: Record<string, EvidenceValue> = {
          ...d.brief(r),
          ...containmentBrief(r),
          decoyAliveAfterStop: decoyAlive,
          decoyListedAsMember: decoyListed,
          fakeProcessesAliveBeforeStop: o.aliveBeforeStop.length,
          msFromClaimsToCheck: o.msFromClaimsToCheck,
          ...d.independentEvidence(s),
          ...d.terminationEvidence(r.diagnostics.termination, stopMs, w.pidsByRole()),
        };
        if (!decoyAlive) return fail('The unrelated decoy process ended during the attempt.', REPORT, ev);
        if (decoyListed) return fail('The unrelated decoy process was listed as a member of the attempt job.', REPORT, ev);
        if (o.aliveBeforeStop.length < 3 && s.alive.length === 0) return unknown(`Only ${o.aliveBeforeStop.length} of the 3 attempt processes were confirmed alive before Stop.`, REPORT, ev);
        const v = treeVerdict(o, ev);
        if (v !== null) return v;
        return ok('The attempt tree (listed in the job and emptied at Stop) ended; the unrelated node.exe started outside Boardroom was untouched and never a job member.', ev);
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

/**
 * One-command offline verification for native Windows (Assignment 002.3).
 *
 *   npm ci                    (once, to install the two pinned dev dependencies)
 *   npm run verify:windows
 *
 * Runs, in order, reusing the existing scripts:
 *   1. runtime prerequisites (Node.js 24, installed dependencies, repository files)
 *   2. strict typecheck (the installed TypeScript compiler)
 *   3. the offline diagnostic utility (tools/diagnostics/run.ts)
 *   4. the offline test suite with sanitized output (tools/diagnostics/test-report.ts)
 * and writes one consolidated, sanitized summary (Markdown and JSON) to
 * diagnostics-output/, next to the diagnostic reports and the test output.
 *
 * Containment verdict (004A.3, C-7): the summary also carries a separate
 * containment acceptance verdict computed from the diagnostic report
 * (containment-verdict.ts). Overall is PASS only when every step passed AND
 * the verdict is ACCEPTED, which requires native Windows. Elsewhere the
 * verdict is NOT EVALUATED and overall is FAIL (never Windows evidence).
 *
 * Safety:
 * - Only the fake provider is ever started (by the steps above). No genuine
 *   provider CLI is started, no credential value is read, nothing is sent.
 * - If the diagnostic step reports fake processes that could not be
 *   confirmed gone, the test suite is NOT run (it would start more
 *   processes), and the summary says so.
 * - Each failing test is listed individually; nothing is collapsed.
 * - It also runs on Linux or macOS, but then it says clearly that the result
 *   is not Windows evidence.
 *
 * Exit codes: 0 = every step passed and the containment verdict is ACCEPTED,
 * 1 = otherwise, 2 = the summary was withheld by the self-check.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redact } from '../../src/m0/redact.ts';
import { REPO_ROOT } from './checks.ts';
import { computeContainmentVerdict, type VerdictResult } from './containment-verdict.ts';
import { ASSIGNMENT_ID, selfCheck, TOOL_VERSION, type DiagnosticReport } from './report.ts';
import { sourceInfo } from './source-info.ts';

type StepStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN';

interface StepResult {
  id: 'prerequisites' | 'typecheck' | 'diagnostics' | 'tests';
  title: string;
  status: StepStatus;
  exitCode: number | null;
  durationMs: number;
  details: string[];
  evidenceFile: string | null;
}

interface FailedTest {
  name: string;
  location: string;
}

const OUT_DIR = path.join(REPO_ROOT, 'diagnostics-output');

function listOut(): Set<string> {
  return new Set(fs.existsSync(OUT_DIR) ? fs.readdirSync(OUT_DIR) : []);
}

/** Runs `node <args>` in the repository (never through a shell), echoing its output live. */
function runNode(args: string[], echo: boolean): Promise<{ code: number | null; output: string; ms: number }> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
    let output = '';
    const onData = (c: Buffer): void => {
      output += c.toString();
      if (echo) process.stdout.write(c);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('error', () => resolve({ code: null, output, ms: Date.now() - t0 }));
    child.once('close', (code) => resolve({ code, output, ms: Date.now() - t0 }));
  });
}

function lastLines(text: string, n: number): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0)
    .slice(-n);
}

/** Individual failing tests from the node:test "failing tests" section. */
export function parseFailedTests(text: string): FailedTest[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^✖ failing tests:/.test(l.trim()));
  if (start < 0) return [];
  const out: FailedTest[] = [];
  let location = '';
  for (const raw of lines.slice(start + 1)) {
    const l = raw.trim();
    const at = /^test at (.+)$/.exec(l);
    if (at !== null) {
      location = at[1]!;
      continue;
    }
    const fail = /^✖ (.+?)(?: \([\d.]+ms\))?$/.exec(l);
    if (fail !== null && location !== '') {
      out.push({ name: fail[1]!, location: location.replace(/\\/g, '/') });
      location = '';
    }
  }
  return out;
}

export function parseCounts(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const m of text.replace(/\r\n/g, '\n').matchAll(/^ℹ (tests|pass|fail|skipped|cancelled|todo|duration_ms) ([\d.]+)$/gm)) counts[m[1]!] = Number(m[2]);
  return counts;
}

export function parseSkipped(text: string): string[] {
  return [...text.replace(/\r\n/g, '\n').matchAll(/^\s*﹣ (.+?) \([\d.]+ms\)(?: # (.+))?$/gm)].map((m) => `${m[1]}${m[2] !== undefined ? ` (${m[2]})` : ''}`);
}

async function main(): Promise<number> {
  const startedAt = new Date().toISOString();
  const steps: StepResult[] = [];
  const isWindows = process.platform === 'win32';
  /** Computed from the diagnostic report; without a report the verdict is computed from nothing (NOT ACCEPTED). */
  let verdict: VerdictResult | null = null;
  const src = sourceInfo(REPO_ROOT);
  process.stdout.write(`Boardroom M0A offline verification (assignment ${ASSIGNMENT_ID}, tools ${TOOL_VERSION})\n`);
  process.stdout.write('Offline only: only the fake provider is started; no credential values are read; nothing is sent anywhere.\n');
  if (!isWindows) process.stdout.write(`NOTE: this computer is ${process.platform}, not Windows. The results are NOT Windows evidence.\n`);
  process.stdout.write('\n[1/4] Checking runtime prerequisites ...\n');

  // 1. Prerequisites.
  const pre: string[] = [];
  const major = Number(process.versions.node.split('.')[0]);
  const tsc = path.join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  const problems: string[] = [];
  pre.push(`Node.js ${process.version} (target: 24 LTS)`);
  if (major !== 24) problems.push(`Node.js 24 is required; this is ${process.version}. Install Node.js 24 LTS and run again.`);
  if (!fs.existsSync(tsc)) problems.push('Dependencies are not installed. Run "npm ci" in this folder first, then run again.');
  else pre.push('dependencies installed (TypeScript compiler present)');
  for (const f of ['package.json', 'tsconfig.json', 'tools/diagnostics/run.ts', 'tools/diagnostics/test-report.ts', 'test/fixtures/fake-provider.mjs']) {
    if (!fs.existsSync(path.join(REPO_ROOT, ...f.split('/')))) problems.push(`Repository file missing: ${f}. Use a complete download of the branch.`);
  }
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.accessSync(OUT_DIR, fs.constants.W_OK);
    pre.push('diagnostics-output/ is writable');
  } catch {
    problems.push('diagnostics-output/ cannot be written. Run from a folder you can write to.');
  }
  steps.push({ id: 'prerequisites', title: 'Runtime prerequisites', status: problems.length === 0 ? 'PASS' : 'FAIL', exitCode: null, durationMs: 0, details: [...pre, ...problems], evidenceFile: null });

  if (problems.length > 0) {
    for (const p of problems) process.stdout.write(`  PROBLEM: ${p}\n`);
    for (const id of ['typecheck', 'diagnostics', 'tests'] as const) {
      steps.push({ id, title: id, status: 'NOT_RUN', exitCode: null, durationMs: 0, details: ['not run: prerequisites not met'], evidenceFile: null });
    }
  } else {
    // 2. Typecheck.
    process.stdout.write('\n[2/4] Typecheck (strict TypeScript) ...\n');
    const tc = await runNode([tsc, '-p', 'tsconfig.json'], false);
    steps.push({
      id: 'typecheck',
      title: 'Strict typecheck',
      status: tc.code === 0 ? 'PASS' : 'FAIL',
      exitCode: tc.code,
      durationMs: tc.ms,
      details: tc.code === 0 ? ['no type errors'] : lastLines(tc.output, 40),
      evidenceFile: null,
    });
    process.stdout.write(`  ${tc.code === 0 ? 'PASS' : 'FAIL'} (${Math.round(tc.ms / 1000)} s)\n`);

    // 3. Diagnostics.
    process.stdout.write('\n[3/4] Offline diagnostics (about 1 minute) ...\n');
    const beforeDiag = listOut();
    // 004A: the opt-in W17 limitation demonstration is passed through unchanged.
    const wmiOptIn = process.argv.includes('--include-wmi-limitation') ? ['--include-wmi-limitation'] : [];
    const dg = await runNode([path.join('tools', 'diagnostics', 'run.ts'), ...wmiOptIn], true);
    const diagJson = [...listOut()].find((f) => !beforeDiag.has(f) && /^boardroom-diagnostics-.*\.json$/.test(f));
    const diagDetails: string[] = [];
    let unresolved = false;
    let diagStatus: StepStatus = 'FAIL';
    if (dg.code === 0 && diagJson !== undefined) {
      const report = JSON.parse(fs.readFileSync(path.join(OUT_DIR, diagJson), 'utf8')) as DiagnosticReport;
      const s = report.summary;
      unresolved = report.executionSafety.unresolvedProcesses;
      verdict = computeContainmentVerdict({ isWindows, checks: report.checks, unresolvedProcesses: unresolved });
      diagDetails.push(`result counts: PASS ${s.PASS}, FAIL ${s.FAIL}, UNKNOWN ${s.UNKNOWN}, NOT_APPLICABLE ${s.NOT_APPLICABLE}`);
      for (const c of report.checks.filter((x) => x.status === 'FAIL')) diagDetails.push(`check FAIL ${c.id}: ${c.reason}`);
      diagDetails.push(`unresolved fake processes: ${unresolved ? 'YES' : 'none'}`);
      if (unresolved) for (const b of report.executionSafety.sessionBlocks) diagDetails.push(`blocked by ${b.checkId}: ${b.reason}`);
      diagDetails.push(`report self-check: ${report.selfCheck.status}`);
      // The step itself passes when the utility ran and left nothing unresolved. Whether the
      // containment checks passed is decided separately by the containment verdict (C-7).
      diagStatus = unresolved ? 'FAIL' : 'PASS';
    } else if (dg.code === 2) {
      diagDetails.push('reports withheld by the self-check (possibly sensitive content); see the console message');
    } else {
      diagDetails.push(`the diagnostic utility did not complete (exit ${dg.code})`, ...lastLines(dg.output, 15));
    }
    steps.push({ id: 'diagnostics', title: 'Offline diagnostics', status: diagStatus, exitCode: dg.code, durationMs: dg.ms, details: diagDetails, evidenceFile: diagJson ?? null });

    // 4. Tests (blocked while diagnostic fake processes are unresolved).
    if (unresolved || diagStatus !== 'PASS') {
      const why = unresolved
        ? 'not run: the diagnostic step left fake processes that could not be confirmed gone, so no further processes are started. Restart the computer (or wait about 2 minutes: every fake process ends by itself), then run again.'
        : 'not run: the diagnostic step did not complete, so process cleanup could not be confirmed.';
      process.stdout.write(`\n[4/4] Test suite BLOCKED: ${why}\n`);
      steps.push({ id: 'tests', title: 'Offline test suite', status: 'BLOCKED', exitCode: null, durationMs: 0, details: [why], evidenceFile: null });
    } else {
      process.stdout.write(`\n[4/4] Offline test suite (fake providers only; ${isWindows ? 'about 3 to 5 minutes on Windows' : 'about 2 minutes'}) ...\n`);
      const beforeTests = listOut();
      const ts = await runNode([path.join('tools', 'diagnostics', 'test-report.ts')], true);
      const testTxt = [...listOut()].find((f) => !beforeTests.has(f) && /^boardroom-test-output-.*\.txt$/.test(f));
      const details: string[] = [];
      if (testTxt !== undefined) {
        const text = fs.readFileSync(path.join(OUT_DIR, testTxt), 'utf8');
        const c = parseCounts(text);
        details.push(`tests ${c.tests ?? '?'}, pass ${c.pass ?? '?'}, fail ${c.fail ?? '?'}, skipped ${c.skipped ?? '?'}, cancelled ${c.cancelled ?? '?'}`);
        for (const f of parseFailedTests(text)) details.push(`failed: ${f.name} [${f.location}]`);
        for (const s of parseSkipped(text)) details.push(`skipped: ${s}`);
      } else {
        details.push(`the test runner output was not saved (exit ${ts.code})`, ...lastLines(ts.output, 15));
      }
      steps.push({ id: 'tests', title: 'Offline test suite', status: ts.code === 0 ? 'PASS' : 'FAIL', exitCode: ts.code, durationMs: ts.ms, details, evidenceFile: testTxt ?? null });
    }
  }

  // Containment verdict (C-7) and overall result.
  const v = verdict ?? computeContainmentVerdict({ isWindows, checks: null, unresolvedProcesses: null });
  const overall: StepStatus = steps.every((s) => s.status === 'PASS') && v.verdict === 'ACCEPTED' ? 'PASS' : 'FAIL';
  const endedAt = new Date().toISOString();
  const summary = {
    kind: 'boardroom-m0a-verification',
    assignment: ASSIGNMENT_ID,
    toolVersion: TOOL_VERSION,
    startedAt,
    endedAt,
    windowsEvidence: isWindows,
    environment: { platform: process.platform, arch: os.arch(), release: os.release(), osVersion: os.version(), node: process.version },
    source: src,
    overall,
    containmentVerdict: v,
    steps,
  };
  const md: string[] = [];
  md.push('# Boardroom M0A offline verification summary', '');
  md.push('| Item | Value |', '|---|---|');
  md.push(`| Overall | **${overall}** |`);
  md.push(`| Containment verdict | **${v.verdict}** |`);
  md.push(`| Windows evidence | ${isWindows ? 'yes (native Windows run)' : `NO (${process.platform}; not Windows evidence)`} |`);
  md.push(`| Assignment / tools | ${ASSIGNMENT_ID} / ${TOOL_VERSION} |`);
  md.push(`| Source revision | ${src.gitRevision ?? 'unavailable'} (${src.gitRevisionNote}) |`);
  md.push(`| Source fingerprint | ${src.sourceFingerprint} (${src.fingerprintFiles} files) |`);
  md.push(`| Platform | ${process.platform} ${os.release()} (${os.arch()}), ${os.version()} |`);
  md.push(`| Node.js | ${process.version} |`);
  md.push(`| Started / ended (UTC) | ${startedAt} / ${endedAt} |`, '');
  md.push('> Offline only. Only the fake provider was started. No genuine provider CLI was started, no credential value was read and nothing was sent anywhere.');
  md.push('> Overall is PASS only when every step passed and the containment verdict is ACCEPTED (native Windows only). Provider-readiness and billing findings are listed separately and do not affect the containment verdict. The verdict is evidence for review, not acceptance: M0A acceptance is decided by the product owner.', '');
  md.push('| Step | Status | Exit | Duration | Evidence file |', '|---|---|---|---|---|');
  for (const s of steps) md.push(`| ${s.title} | **${s.status}** | ${s.exitCode ?? '—'} | ${Math.round(s.durationMs / 1000)} s | ${s.evidenceFile ?? '—'} |`);
  md.push('');
  for (const s of steps) {
    md.push(`## ${s.title}: ${s.status}`, '');
    for (const d of s.details) md.push(`- ${d}`);
    md.push('');
  }
  md.push(`## Containment verdict: ${v.verdict}`, '');
  if (v.problems.length > 0) {
    md.push('Why it is not ACCEPTED:', '');
    for (const p of v.problems) md.push(`- ${p}`);
    md.push('');
  }
  md.push('| Required check | Result |', '|---|---|');
  for (const r of v.required) md.push(`| ${r.id} | ${r.result} |`);
  md.push('', '### Optional (does not affect the verdict)', '');
  for (const r of v.optional) md.push(`- ${r.id}: ${r.result}`);
  md.push('', '### Provider-readiness and environment findings (do not affect the verdict)', '');
  if (v.findings.length === 0) md.push('- none');
  for (const r of v.findings) md.push(`- ${r.id}: ${r.result}`);
  md.push('');

  const text = redact(md.join('\n'), { literals: [] });
  const json = redact(JSON.stringify(summary, null, 2), { literals: [] });
  const findings = selfCheck([text, json], []).filter((f) => !f.includes('synthetic-sentinel'));
  if (findings.length > 0) {
    process.stderr.write(`\nSelf-check found possibly sensitive content (${findings.join('; ')}). Summary NOT written.\n`);
    return 2;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const base = `boardroom-verify-${startedAt.replace(/[:.]/g, '-')}`;
  fs.writeFileSync(path.join(OUT_DIR, `${base}.md`), text);
  fs.writeFileSync(path.join(OUT_DIR, `${base}.json`), json + '\n');

  process.stdout.write('\n==================== Verification summary ====================\n');
  process.stdout.write(`Overall: ${overall}${isWindows ? '' : ' (NOT Windows evidence)'}\n`);
  for (const s of steps) process.stdout.write(`  ${s.status.padEnd(8)} ${s.title}\n`);
  process.stdout.write(`Containment verdict: ${v.verdict}\n`);
  for (const p of v.problems.slice(0, 25)) process.stdout.write(`    ${p}\n`);
  const fails = steps.find((s) => s.id === 'tests')?.details.filter((d) => d.startsWith('failed: ')) ?? [];
  for (const f of fails) process.stdout.write(`    ${f}\n`);
  process.stdout.write(`\nFiles to send (all in diagnostics-output/, review them before sharing):\n  ${base}.md\n  ${base}.json\n`);
  for (const s of steps) if (s.evidenceFile !== null) process.stdout.write(`  ${s.evidenceFile}${s.id === 'diagnostics' ? ' (and the .md file with the same name)' : ''}\n`);
  return overall === 'PASS' ? 0 : 1;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      process.stderr.write(`Verification failed to run: ${err instanceof Error ? err.message : 'unknown error'}\n`);
      process.exitCode = 1;
    },
  );
}

/**
 * Boardroom M0A diagnostic utility.
 *
 *   npm run diagnostics
 *
 * Runs offline checks only. It never starts a genuine AI provider (not even a
 * version command), never reads credential values or provider configuration
 * contents, and never sends anything anywhere. It writes two sanitized
 * reports to diagnostics-output/ and prints where they are.
 *
 * Exit codes: 0 = reports written (read them for PASS/FAIL/UNKNOWN),
 * 2 = reports withheld because the self-check found sensitive content,
 * 1 = the utility itself failed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIAG_SENTINELS, REPO_ROOT, runChecks } from './checks.ts';
import { DiagSession } from './session.ts';
import { sourceInfo } from './source-info.ts';
import { ASSIGNMENT_ID, renderMarkdown, sanitizeDeep, SCHEMA_VERSION, selfCheck, summarize, TOOL_NAME, TOOL_VERSION, type DiagnosticReport } from './report.ts';

async function main(): Promise<number> {
  const startedAt = new Date().toISOString();
  const outDir = path.join(REPO_ROOT, 'diagnostics-output');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boardroom-diag-'));
  process.stdout.write(`Boardroom M0A diagnostics ${TOOL_VERSION}\n`);
  process.stdout.write('Offline only: no AI provider is started, no credential values are read, nothing is sent anywhere.\n\n');

  let checks;
  const session = new DiagSession({ platform: process.platform });
  try {
    checks = await runChecks({ platform: process.platform, tmpRoot, session, includeWmiLimitation: process.argv.includes('--include-wmi-limitation') }, (id) => process.stdout.write(`  running ${id} ...\n`));
  } finally {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* temporary files are inside the OS temp directory */
    }
  }

  const sentinels = Object.values(DIAG_SENTINELS);
  const draft: DiagnosticReport = {
    schemaVersion: SCHEMA_VERSION,
    tool: TOOL_NAME,
    toolVersion: TOOL_VERSION,
    assignment: ASSIGNMENT_ID,
    milestone: 'M0A',
    startedAt,
    endedAt: new Date().toISOString(),
    environment: { platform: process.platform, arch: os.arch(), release: os.release(), node: process.version, osVersion: os.version() },
    source: sourceInfo(REPO_ROOT),
    notice: [
      'Offline diagnostics. No genuine provider CLI was started (version checks are deferred until separately authorized).',
      'Credential variables were checked by name only; values were never read. Provider configuration files were checked for existence only.',
      'Simulated results use a fake provider. They do not establish real provider behaviour, billing behaviour or session isolation.',
      'Account eligibility and actual billing behaviour remain UNKNOWN until M0B.',
    ],
    summary: summarize(checks),
    executionSafety: {
      unresolvedProcesses: session.blocks().length > 0,
      sessionBlocks: session.blocks(),
      skippedChecks: session.skipped(),
    },
    checks,
    selfCheck: { status: 'UNKNOWN', findings: [] },
  };

  const report = sanitizeDeep(draft, sentinels, tmpRoot);
  // Self-check runs on the final texts; the status line itself is then filled in.
  report.selfCheck = { status: 'PASS', findings: [] };
  let json = JSON.stringify(report, null, 2);
  let md = renderMarkdown(report);
  const findings = selfCheck([json, md], sentinels);
  if (findings.length > 0) {
    process.stderr.write(`\nSelf-check found possibly sensitive content (${findings.join('; ')}). Reports were NOT written.\n`);
    process.stderr.write('Please report this message (it contains no sensitive values).\n');
    return 2;
  }

  fs.mkdirSync(outDir, { recursive: true });
  const stamp = report.startedAt.replace(/[:.]/g, '-');
  const base = `boardroom-diagnostics-${stamp}`;
  const jsonPath = path.join(outDir, `${base}.json`);
  const mdPath = path.join(outDir, `${base}.md`);
  json = JSON.stringify(report, null, 2);
  md = renderMarkdown(report);
  fs.writeFileSync(jsonPath, json + '\n');
  fs.writeFileSync(mdPath, md);

  const s = report.summary;
  process.stdout.write(`\nResult counts: PASS ${s.PASS}, FAIL ${s.FAIL}, UNKNOWN ${s.UNKNOWN}, NOT_APPLICABLE ${s.NOT_APPLICABLE}\n`);
  for (const c of report.checks) if (c.status === 'FAIL') process.stdout.write(`  FAIL ${c.id}: ${c.reason}\n`);
  if (report.executionSafety.unresolvedProcesses) {
    process.stdout.write(`\nWARNING: some fake processes could not be confirmed gone. ${report.executionSafety.skippedChecks.length} later check(s) were skipped. See "Execution safety" in the report.\n`);
  }
  process.stdout.write(`\nReports written (review them before sharing):\n  ${path.relative(process.cwd(), mdPath)}\n  ${path.relative(process.cwd(), jsonPath)}\n`);
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`Diagnostics failed: ${err instanceof Error ? err.message : 'unknown error'}\n`);
    process.exitCode = 1;
  },
);

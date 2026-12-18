import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { scanForSecrets } from '../../src/m0/redact.ts';
import { DIAG_SENTINELS } from '../../tools/diagnostics/checks.ts';
import { renderMarkdown, sanitizeDeep, selfCheck, summarize, type DiagnosticReport } from '../../tools/diagnostics/report.ts';
import { REPO_ROOT } from './helpers.ts';

const STATUSES = new Set(['PASS', 'FAIL', 'UNKNOWN', 'NOT_APPLICABLE']);

test('Diagnostics utility: offline run produces sanitized Markdown and JSON reports', async (t) => {
  const outDir = path.join(REPO_ROOT, 'diagnostics-output');
  const before = new Set(fs.existsSync(outDir) ? fs.readdirSync(outDir) : []);
  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'tools', 'diagnostics', 'run.ts')], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stdout = '';
  child.stdout.on('data', (c: Buffer) => (stdout += c.toString()));
  child.stderr.on('data', (c: Buffer) => (stdout += c.toString()));
  const code = await new Promise<number | null>((r) => child.once('exit', (c) => r(c)));
  assert.equal(code, 0, stdout);
  const created = fs.readdirSync(outDir).filter((f) => !before.has(f));
  const jsonFile = created.find((f) => f.endsWith('.json'));
  const mdFile = created.find((f) => f.endsWith('.md'));
  assert.ok(jsonFile && mdFile, 'both reports written');
  const jsonText = fs.readFileSync(path.join(outDir, jsonFile!), 'utf8');
  const mdText = fs.readFileSync(path.join(outDir, mdFile!), 'utf8');
  const report = JSON.parse(jsonText) as DiagnosticReport;

  assert.equal(report.schemaVersion, 2);
  // F-005: every process-starting check carries identity-checked cleanup evidence; a failed
  // containment result is never turned into PASS by the secondary cleanup.
  assert.equal(typeof report.executionSafety.unresolvedProcesses, 'boolean');
  for (const c of report.checks.filter((x) => x.id.startsWith('SIM-') && x.evidence.skipped !== true)) {
    assert.ok('sessionCleanup' in c.evidence, `${c.id} carries session cleanup evidence`);
  }
  const unobserved = report.checks.find((x) => x.id === 'SIM-BREAKAWAY-UNOBSERVED')!;
  if (Number(unobserved.evidence.independentSurvivorCount) > 0) assert.equal(unobserved.status, 'FAIL', 'a survivor is FAIL even after successful secondary cleanup');
  assert.ok(report.checks.length >= 25);
  for (const c of report.checks) {
    assert.ok(STATUSES.has(c.status), `${c.id} has an explicit status`);
    assert.ok(c.reason.length > 0, `${c.id} has a reason`);
  }
  assert.deepEqual(report.summary, summarize(report.checks));
  for (const id of ['SIM-TREE-CONTAINMENT', 'SIM-BREAKAWAY-OBSERVED', 'SIM-BREAKAWAY-UNOBSERVED', 'SIM-PARENT-CRASH']) {
    const c = report.checks.find((x) => x.id === id)!;
    assert.ok(c, id);
    if (c.status !== 'NOT_APPLICABLE') assert.ok('terminationStartedAt' in c.evidence || 'fakeProcessesAliveAfterCrash' in c.evidence, `${id} carries timing evidence`);
  }
  // Never executes providers; version stays UNKNOWN unless inferred from the install path.
  for (const p of ['CODEX', 'CLAUDE', 'GROK']) {
    const v = report.checks.find((x) => x.id === `PROV-${p}-VERSION`)!;
    assert.equal(v.evidence.executed, false);
    const e = report.checks.find((x) => x.id === `PROV-${p}-EXECUTABLE`)!;
    assert.equal(e.evidence.executed, false);
    if (e.evidence.found === false) assert.equal(e.status, 'UNKNOWN', 'a missing executable is never reported as FAIL');
    if (e.status === 'FAIL') assert.match(String(e.evidence.launcherKind), /^(cmd|bat|ps1|other)$/, 'FAIL only for a launcher that cannot be started without a shell');
  }
  // Account-side billing is never reported as PASS.
  for (const p of ['CODEX', 'CLAUDE', 'GROK']) assert.notEqual(report.checks.find((x) => x.id === `BILL-${p}`)!.status, 'PASS');

  for (const text of [jsonText, mdText]) {
    for (const v of Object.values(DIAG_SENTINELS)) assert.ok(!text.includes(v), 'no synthetic sentinel in reports');
    assert.deepEqual(scanForSecrets(text), [], 'no key-like patterns in reports');
    assert.ok(!text.includes(os.homedir()), 'home directory path not present');
    assert.ok(!text.includes(os.tmpdir() + path.sep), 'temp directory path not present');
  }
  t.diagnostic(`cloud diagnostic summary: ${JSON.stringify(report.summary)}`);
  fs.rmSync(path.join(outDir, jsonFile!));
  fs.rmSync(path.join(outDir, mdFile!));
});

test('Diagnostics self-check withholds reports that contain sensitive content', () => {
  const draft = {
    schemaVersion: 2, tool: 't', toolVersion: '0', assignment: '002.1', milestone: 'M0A', startedAt: 'x', endedAt: 'y',
    environment: { platform: 'p', arch: 'a', release: 'r', node: 'n' }, notice: [], summary: { PASS: 0, FAIL: 0, UNKNOWN: 0, NOT_APPLICABLE: 0 },
    executionSafety: { unresolvedProcesses: false, sessionBlocks: [], skippedChecks: [] },
    checks: [{ id: 'X', category: 'safety', title: 't', testRefs: [], status: 'PASS', reason: `path ${os.homedir()}/x key sk-ant-abcdefghijklmnopqrstu ${DIAG_SENTINELS.OPENAI_API_KEY}`, action: null, evidence: { p: `${os.tmpdir()}/boardroom-diag-1/x` }, durationMs: 1 }],
    selfCheck: { status: 'UNKNOWN', findings: [] },
  } as unknown as DiagnosticReport;
  const raw = JSON.stringify(draft);
  assert.ok(selfCheck([raw], Object.values(DIAG_SENTINELS)).length > 0, 'unsanitized draft is rejected');
  const clean = sanitizeDeep(draft, Object.values(DIAG_SENTINELS), os.tmpdir());
  assert.deepEqual(selfCheck([JSON.stringify(clean), renderMarkdown(clean)], Object.values(DIAG_SENTINELS)), [], 'sanitized draft passes');
});

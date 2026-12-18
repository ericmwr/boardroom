import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { scanForSecrets } from '../../src/m0/redact.ts';
import { DIAG_SENTINELS } from '../../tools/diagnostics/checks.ts';
import { ASSIGNMENT_ID, renderMarkdown, sanitizeDeep, selfCheck, summarize, TOOL_VERSION, type DiagnosticReport } from '../../tools/diagnostics/report.ts';
import { readGitRevision, sourceFingerprint } from '../../tools/diagnostics/source-info.ts';
import { parseCounts, parseFailedTests, parseSkipped } from '../../tools/diagnostics/verify-windows.ts';
import { computeContainmentVerdict, OPTIONAL_CONTAINMENT_CHECKS, REQUIRED_CONTAINMENT_CHECKS } from '../../tools/diagnostics/containment-verdict.ts';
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

  assert.equal(report.schemaVersion, 3);
  // 002.3: report metadata names the assignment whose code ran, the tool version and the source.
  assert.equal(report.assignment, ASSIGNMENT_ID);
  assert.equal(report.toolVersion, TOOL_VERSION);
  assert.equal(typeof report.environment.osVersion, 'string');
  assert.ok(report.source !== undefined, 'source identification present');
  assert.match(report.source.sourceFingerprint, /^[0-9a-f]{16}$/);
  assert.equal(report.source.sourceFingerprint, sourceFingerprint(REPO_ROOT).fingerprint, 'fingerprint of the code that ran');
  const git = readGitRevision(REPO_ROOT);
  assert.equal(report.source.gitRevision, git.revision, 'the revision is reported only as read from Git metadata');
  if (report.source.gitRevision !== null) assert.match(report.source.gitRevision, /^[0-9a-f]{12}$/);
  else assert.match(report.source.gitRevisionNote, /^unavailable/);
  assert.match(mdText, new RegExp(`\\| Assignment / milestone \\| ${ASSIGNMENT_ID.replace('.', '\\.')} / M0A \\|`));
  assert.match(mdText, /\| Source fingerprint \| [0-9a-f]{16} /);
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
  // 004A.3 (C-7): the verdict's explicit list matches the checks the tool really produces.
  for (const id of [...REQUIRED_CONTAINMENT_CHECKS, ...OPTIONAL_CONTAINMENT_CHECKS]) {
    assert.equal(report.checks.filter((x) => x.id === id).length, 1, `${id} appears exactly once in the report`);
  }
  const asWindows = computeContainmentVerdict({ isWindows: true, checks: report.checks, unresolvedProcesses: report.executionSafety.unresolvedProcesses });
  assert.ok(!asWindows.problems.some((p) => /missing|duplicate|unexpected containment check/.test(p)), asWindows.problems.join('; '));
  if (process.platform !== 'win32') {
    assert.equal(computeContainmentVerdict({ isWindows: false, checks: report.checks, unresolvedProcesses: false }).verdict, 'NOT EVALUATED');
    assert.equal(asWindows.verdict, 'NOT ACCEPTED', 'a cloud report (containment checks NOT_APPLICABLE) can never be accepted');
  }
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

test('Diagnostics source identification: Git revision only when reliably available, platform-independent fingerprint (002.3)', () => {
  const mk = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'boardroom-src-'));
  // A ZIP download has no .git folder: no revision is invented.
  const zip = mk();
  fs.mkdirSync(path.join(zip, 'src'));
  fs.writeFileSync(path.join(zip, 'src', 'a.ts'), 'export const a = 1;\n');
  const none = readGitRevision(zip);
  assert.equal(none.revision, null);
  assert.match(none.note, /not a Git checkout/);
  // A checkout: branch ref, then packed ref, then detached HEAD.
  const sha = 'a'.repeat(8) + '0123456789abcdef0123456789abcdef';
  const repo = mk();
  fs.mkdirSync(path.join(repo, '.git', 'refs', 'heads'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/work\n');
  assert.equal(readGitRevision(repo).revision, null, 'an unresolvable ref is reported as unavailable');
  fs.writeFileSync(path.join(repo, '.git', 'packed-refs'), `# pack-refs with: peeled\n${sha} refs/heads/work\n`);
  assert.equal(readGitRevision(repo).revision, sha.slice(0, 12));
  fs.writeFileSync(path.join(repo, '.git', 'refs', 'heads', 'work'), `${sha}\n`);
  assert.equal(readGitRevision(repo).revision, sha.slice(0, 12));
  fs.writeFileSync(path.join(repo, '.git', 'HEAD'), `${sha}\n`);
  assert.match(readGitRevision(repo).note, /detached/);
  // Same sources with CRLF line endings (as a Windows extraction may produce) give the same fingerprint.
  const crlf = mk();
  fs.mkdirSync(path.join(crlf, 'src'));
  fs.writeFileSync(path.join(crlf, 'src', 'a.ts'), 'export const a = 1;\r\n');
  assert.equal(sourceFingerprint(crlf).fingerprint, sourceFingerprint(zip).fingerprint);
  fs.writeFileSync(path.join(crlf, 'src', 'a.ts'), 'export const a = 2;\r\n');
  assert.notEqual(sourceFingerprint(crlf).fingerprint, sourceFingerprint(zip).fingerprint, 'a content change changes the fingerprint');
  for (const d of [zip, repo, crlf]) fs.rmSync(d, { recursive: true, force: true });
});

test('verify:windows summary: parses individual failures and only runs the existing offline scripts (002.3)', () => {
  const sample = [
    '▶ T27 interruption',
    '  ✖ crash after spawn (10137.0539ms)',
    '  ﹣ POSIX: late writer (0.2016ms) # POSIX-only late writer',
    'ℹ tests 136',
    'ℹ pass 119',
    'ℹ fail 12',
    'ℹ skipped 5',
    '',
    '✖ failing tests:',
    '',
    'test at test\\m0a\\t01-t03-resolution-spawn-args.test.ts:76:11',
    '✖ Windows rules (emulated on any OS): PATHEXT order (1.5942ms)',
    '  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
    '',
    'test at test\\m0a\\t08-t10-env-billing.test.ts:16:1',
    '✖ T8 environment allowlist: only allowlisted names reach the child on every launch (764.0016ms)',
  ].join('\r\n');
  assert.deepEqual(parseFailedTests(sample), [
    { name: 'Windows rules (emulated on any OS): PATHEXT order', location: 'test/m0a/t01-t03-resolution-spawn-args.test.ts:76:11' },
    { name: 'T8 environment allowlist: only allowlisted names reach the child on every launch', location: 'test/m0a/t08-t10-env-billing.test.ts:16:1' },
  ]);
  assert.deepEqual(parseCounts(sample), { tests: 136, pass: 119, fail: 12, skipped: 5 });
  assert.deepEqual(parseSkipped(sample), ['POSIX: late writer (POSIX-only late writer)']);

  const src = fs.readFileSync(path.join(REPO_ROOT, 'tools', 'diagnostics', 'verify-windows.ts'), 'utf8');
  assert.equal(src.match(/\bspawn\(/g)?.length, 1, 'one spawn call site');
  assert.match(src, /spawn\(process\.execPath, args,/, 'it only starts the Node.js runtime');
  assert.doesNotMatch(src, /shell:\s*true|(?<![.\w])exec\(|execSync\(|spawnSync\(|execFile\(/);
  const scripts = [...src.matchAll(/runNode\(\[([^\]]+)\]/g)].map((m) => m[1]!);
  assert.deepEqual(scripts, ["tsc, '-p', 'tsconfig.json'", "path.join('tools', 'diagnostics', 'run.ts'), ...wmiOptIn", "path.join('tools', 'diagnostics', 'test-report.ts')"], 'only the typecheck, diagnostics and test-report scripts');
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['verify:windows'], 'node tools/diagnostics/verify-windows.ts');
});

test('Containment verdict (004A.3, C-7): only a complete set of PASS results on Windows is ACCEPTED', () => {
  const pass = (id: string) => ({ id, category: 'simulation', status: 'PASS', reason: 'ok', evidence: {} });
  const all = () => REQUIRED_CONTAINMENT_CHECKS.map(pass);
  const ok = computeContainmentVerdict({ isWindows: true, checks: all(), unresolvedProcesses: false });
  assert.equal(ok.verdict, 'ACCEPTED');
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.required.length, REQUIRED_CONTAINMENT_CHECKS.length);
  assert.ok(REQUIRED_CONTAINMENT_CHECKS.includes('SIM-CONTAIN-BREAKAWAY-DIRECT') && REQUIRED_CONTAINMENT_CHECKS.includes('SIM-CONTAIN-BREAKAWAY-NESTED'), 'W9a and W9b are required');
  assert.ok(!REQUIRED_CONTAINMENT_CHECKS.includes('SIM-CONTAIN-WMI-LIMITATION'), 'W17 is never required');

  // Each required check, in turn: FAIL, UNKNOWN, NOT_APPLICABLE, skipped, missing or duplicated => NOT ACCEPTED.
  for (const id of REQUIRED_CONTAINMENT_CHECKS) {
    for (const status of ['FAIL', 'UNKNOWN', 'NOT_APPLICABLE']) {
      const v = computeContainmentVerdict({ isWindows: true, checks: all().map((c) => (c.id === id ? { ...c, status } : c)), unresolvedProcesses: false });
      assert.equal(v.verdict, 'NOT ACCEPTED', `${id} ${status}`);
      assert.deepEqual(v.problems, [`${id}: ${status}`]);
    }
    const skipped = computeContainmentVerdict({ isWindows: true, checks: all().map((c) => (c.id === id ? { ...c, status: 'PASS', evidence: { skipped: true } } : c)), unresolvedProcesses: false });
    assert.equal(skipped.verdict, 'NOT ACCEPTED', `${id} skipped`);
    const missing = computeContainmentVerdict({ isWindows: true, checks: all().filter((c) => c.id !== id), unresolvedProcesses: false });
    assert.equal(missing.verdict, 'NOT ACCEPTED', `${id} missing`);
    assert.equal(missing.required.find((r) => r.id === id)?.result, 'MISSING');
    const dup = computeContainmentVerdict({ isWindows: true, checks: [...all(), pass(id)], unresolvedProcesses: false });
    assert.equal(dup.verdict, 'NOT ACCEPTED', `${id} duplicate`);
    assert.equal(dup.required.find((r) => r.id === id)?.result, 'DUPLICATE');
  }
  // A duplicate where one copy FAILs is still not accepted.
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: [...all(), { ...pass('SIM-CONTAIN-DECOY'), status: 'FAIL' }], unresolvedProcesses: false }).verdict, 'NOT ACCEPTED');
  // Unresolved processes, an unknown unresolved state, or no report at all.
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: all(), unresolvedProcesses: true }).verdict, 'NOT ACCEPTED');
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: all(), unresolvedProcesses: null }).verdict, 'NOT ACCEPTED');
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: null, unresolvedProcesses: null }).verdict, 'NOT ACCEPTED');
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: [], unresolvedProcesses: false }).verdict, 'NOT ACCEPTED');
  // An unexpected containment check id (lists out of step with the tool).
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: [...all(), pass('SIM-CONTAIN-SOMETHING-NEW')], unresolvedProcesses: false }).verdict, 'NOT ACCEPTED');
  // The old single W9 id is no longer accepted in place of W9a/W9b.
  const oldW9 = all().filter((c) => !c.id.startsWith('SIM-CONTAIN-BREAKAWAY-'));
  assert.equal(computeContainmentVerdict({ isWindows: true, checks: [...oldW9, pass('SIM-CONTAIN-BREAKAWAY-EXPLICIT')], unresolvedProcesses: false }).verdict, 'NOT ACCEPTED');
  // Off Windows: never evaluated, even with every result PASS.
  assert.equal(computeContainmentVerdict({ isWindows: false, checks: all(), unresolvedProcesses: false }).verdict, 'NOT EVALUATED');

  // W17 (optional) and provider-readiness findings never change the verdict.
  for (const w17 of ['FAIL', 'UNKNOWN', 'NOT_APPLICABLE']) {
    const v = computeContainmentVerdict({ isWindows: true, checks: [...all(), { id: 'SIM-CONTAIN-WMI-LIMITATION', category: 'simulation', status: w17, reason: 'x', evidence: { resultCategory: 'LIMITATION-CONFIRMED' } }], unresolvedProcesses: false });
    assert.equal(v.verdict, 'ACCEPTED', `W17 ${w17}`);
    assert.equal(v.optional[0]?.result, 'LIMITATION-CONFIRMED');
  }
  const withFindings = computeContainmentVerdict({
    isWindows: true,
    checks: [...all(), { id: 'PROV-CLAUDE-EXECUTABLE', category: 'provider', status: 'FAIL', reason: 'cmd shim' }, { id: 'ENV-CREDENTIAL-NAMES', category: 'billing', status: 'FAIL', reason: 'names set' }],
    unresolvedProcesses: false,
  });
  assert.equal(withFindings.verdict, 'ACCEPTED');
  assert.deepEqual(withFindings.findings.map((f) => f.id), ['PROV-CLAUDE-EXECUTABLE', 'ENV-CREDENTIAL-NAMES']);

  // verify:windows: overall PASS requires the verdict; the obsolete wording is gone.
  const src = fs.readFileSync(path.join(REPO_ROOT, 'tools', 'diagnostics', 'verify-windows.ts'), 'utf8');
  assert.match(src, /steps\.every\(\(s\) => s\.status === 'PASS'\) && v\.verdict === 'ACCEPTED'/);
  assert.doesNotMatch(src, /known breakaway/);
});

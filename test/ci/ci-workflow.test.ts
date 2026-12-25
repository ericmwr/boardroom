/**
 * CI-01 to CI-06 and the 005B.3F.3E additions: static policy tests for the
 * manual Windows offline regression workflow. Nothing here executes the
 * workflow, an action, PowerShell or any program; the file is only read.
 * Host-independent: paths are built with node:path from the repository
 * root and CRLF line endings (a Windows checkout) are accepted.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SUITES } from '../../tools/test-all/run.ts';
import {
  ALLOWED_PROGRAM_LINES, checkWorkflowText, CONCURRENCY_GROUP, JOB_IF, JOB_NAME, NODE_VERSION, OWNER_ACCOUNT_ID, OWNER_LOGIN,
  PINNED_ACTIONS, REPOSITORY_ID, RUN_NAME, RUNNER_LABEL, STEP_IDS, WORKFLOW_NAME, WORKFLOW_PATH,
} from './support/workflow-policy.ts';
import { isMap, parseYamlSubset, YamlSubsetError } from './support/yaml-subset.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW_FILE = path.join(REPO_ROOT, ...WORKFLOW_PATH);
const ORIGINAL = fs.readFileSync(WORKFLOW_FILE, 'utf8');
/** The committed text with LF endings; mutations below are written against it. */
const TEXT = ORIGINAL.replace(/\r\n/g, '\n');

function mutate(from: string, to: string): string {
  const n = TEXT.split(from).length - 1;
  assert.equal(n, 1, `mutation anchor must occur exactly once: ${JSON.stringify(from)}`);
  return TEXT.replace(from, to);
}

function expectProblem(text: string, pattern: RegExp, label: string): void {
  const problems = checkWorkflowText(text);
  assert.ok(problems.length > 0, `${label}: the policy accepted a non-compliant workflow`);
  assert.ok(problems.some((p) => pattern.test(p)), `${label}: expected a problem matching ${pattern}, got:\n${problems.join('\n')}`);
}

test('CI-00 the committed workflow is the only workflow and complies with the whole policy', () => {
  const ghDir = path.join(REPO_ROOT, '.github');
  assert.deepEqual(fs.readdirSync(ghDir).sort(), ['workflows'], '.github holds only the workflows folder (no dependabot or other automation)');
  assert.deepEqual(fs.readdirSync(path.join(ghDir, 'workflows')).sort(), ['windows-offline-regression.yml'], 'exactly one workflow file');
  assert.deepEqual(checkWorkflowText(ORIGINAL), []);
  assert.deepEqual(checkWorkflowText(TEXT.replace(/\n/g, '\r\n')), [], 'a CRLF checkout reads the same');
});

test('CI-00 the strict YAML subset reader refuses constructs it does not understand', () => {
  const refused: [string, string][] = [
    ['tab', 'a:\n\tb: c\n'],
    ['document marker', '---\na: b\n'],
    ['anchor', 'a: &x b\n'],
    ['alias', 'a: *x\n'],
    ['tag', 'a: !!str b\n'],
    ['flow mapping', 'a: {}\n'],
    ['flow sequence', 'a: [b, c]\n'],
    ['double quotes', 'a: "b"\n'],
    ['folded block', 'a: >\n  b\n'],
    ['chomping block', 'a: |-\n  b\n'],
    ['duplicate key', 'a: b\na: c\n'],
    ['null value', 'a:\nb: c\n'],
    ['colon in plain scalar', 'a: b: c\n'],
    ['multi-line plain scalar', 'a:\n  - b\n    c\n'],
    ['complex key', '? a\n: b\n'],
    ['byte order mark', '\uFEFFa: b\n'],
    ['lone carriage return', 'a: b\rc: d\n'],
  ];
  for (const [label, src] of refused) assert.throws(() => parseYamlSubset(src), YamlSubsetError, label);
  const doc = parseYamlSubset("a:\n  b: 'x ''y'' # z' # comment\n  c:\n    - d: e\n      f: g\n    - h\n  s: |\n    line one\n    # not a comment\n\n    line three\n");
  assert.ok(isMap(doc));
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), { a: { b: "x 'y' # z", c: [{ d: 'e', f: 'g' }, 'h'], s: 'line one\n# not a comment\n\nline three\n' } });
});

test('CI-00 the parsed workflow has the reviewed shape', () => {
  const doc = parseYamlSubset(TEXT);
  const job = (doc['jobs'] as Record<string, unknown>)['offline-regression'] as Record<string, unknown>;
  assert.equal(job['runs-on'], RUNNER_LABEL);
  assert.equal(job['timeout-minutes'], '30');
  assert.equal(job['if'], JOB_IF);
  assert.deepEqual((job['steps'] as Record<string, unknown>[]).map((s) => s['id']), [...STEP_IDS]);
  assert.equal((doc['concurrency'] as Record<string, unknown>)['group'], CONCURRENCY_GROUP);
});

test('CI-01 only workflow_dispatch triggers the workflow', () => {
  const triggers = ['push', 'pull_request', 'pull_request_target', 'schedule', 'workflow_run', 'workflow_call', 'repository_dispatch', 'merge_group', 'release', 'issue_comment', 'check_suite'];
  for (const t of triggers) {
    expectProblem(mutate('on:\n  workflow_dispatch:\n', `on:\n  ${t}:\n    branches:\n      - main\n  workflow_dispatch:\n`), /only trigger must be workflow_dispatch/, `trigger ${t}`);
  }
  expectProblem(mutate('on:\n  workflow_dispatch:\n    inputs:\n', 'on:\n  workflow_dispatch:\n    branches:\n      - main\n    inputs:\n'), /exactly one inputs block/, 'extra dispatch keys');
});

test('CI-02 permissions are exactly contents: read, with no secrets or tokens', () => {
  expectProblem(mutate('  contents: read\n', '  contents: write\n'), /contents: read/, 'contents write');
  for (const extra of ['actions: write', 'id-token: write', 'packages: write', 'deployments: write', 'pull-requests: write', 'actions: read']) {
    expectProblem(mutate('  contents: read\n', `  contents: read\n  ${extra}\n`), /contents: read/, extra);
  }
  expectProblem(mutate('permissions:\n  contents: read\n', 'permissions: write-all\n'), /contents: read/, 'write-all');
  expectProblem(mutate('permissions:\n  contents: read\n', 'permissions: read-all\n'), /contents: read/, 'read-all');
  expectProblem(mutate('permissions:\n  contents: read\n\n', ''), /top-level keys|contents: read/, 'no permissions block');
  expectProblem(mutate('    runs-on: windows-2025\n', '    runs-on: windows-2025\n    permissions:\n      contents: write\n'), /forbidden key "permissions"|job keys/, 'job-level permissions');
  expectProblem(mutate("          EVENT_NAME: ${{ github.event_name }}\n", "          EVENT_NAME: ${{ github.event_name }}\n          TOKEN: ${{ secrets.GITHUB_TOKEN }}\n"), /secret or token/, 'secret in env');
  expectProblem(mutate("          EVENT_NAME: ${{ github.event_name }}\n", "          EVENT_NAME: ${{ github.event_name }}\n          TOKEN: ${{ github.token }}\n"), /secret or token/, 'github.token in env');
});

test('CI-03 only the two official actions, pinned to the verified full commit SHAs', () => {
  const co = PINNED_ACTIONS['actions/checkout']!;
  const sn = PINNED_ACTIONS['actions/setup-node']!;
  assert.match(co, /^[0-9a-f]{40}$/);
  assert.match(sn, /^[0-9a-f]{40}$/);
  expectProblem(mutate(`actions/checkout@${co}`, 'actions/checkout@v7'), /not pinned/, 'checkout by tag');
  expectProblem(mutate(`actions/setup-node@${sn}`, 'actions/setup-node@v7.2.0'), /not pinned/, 'setup-node by tag');
  expectProblem(mutate(`actions/checkout@${co}`, `actions/checkout@${co.slice(0, 7)}`), /not pinned/, 'short SHA');
  expectProblem(mutate(`actions/checkout@${co}`, `actions/checkout@${'0'.repeat(40)}`), /unverified commit/, 'other commit');
  expectProblem(mutate(`actions/setup-node@${sn}`, `actions/setup-node@${co}`), /unverified commit/, 'swapped pin');
  expectProblem(mutate(`actions/checkout@${co}`, `someone/checkout@${co}`), /not one of the two approved/, 'third-party fork of checkout');
  const extraStep = `      - name: Cache\n        id: cache\n        uses: actions/cache@${'a'.repeat(40)}\n        with:\n          path: node_modules\n\n      - name: Typecheck\n`;
  expectProblem(mutate('      - name: Typecheck\n', extraStep), /not one of the two approved|steps must be exactly/, 'actions/cache');
  const upload = `      - name: Upload\n        id: upload\n        uses: actions/upload-artifact@${'b'.repeat(40)}\n        with:\n          path: diagnostics-output\n\n      - name: Typecheck\n`;
  expectProblem(mutate('      - name: Typecheck\n', upload), /not one of the two approved|steps must be exactly/, 'artifact upload');
  const third = `      - name: Notify\n        id: notify\n        uses: example/slack-notify@${'c'.repeat(40)}\n        with:\n          channel: x\n\n      - name: Typecheck\n`;
  expectProblem(mutate('      - name: Typecheck\n', third), /not one of the two approved/, 'third-party notification action');
});

test('CI-04 no stored credentials, no caching, exact Node.js version', () => {
  expectProblem(mutate('          persist-credentials: false\n', '          persist-credentials: true\n'), /persist-credentials must be false/, 'persist true');
  expectProblem(mutate('          persist-credentials: false\n', ''), /persist-credentials/, 'persist default');
  expectProblem(mutate('          package-manager-cache: false\n', '          package-manager-cache: true\n'), /package-manager-cache must be false/, 'pm cache true');
  expectProblem(mutate('          package-manager-cache: false\n', '          package-manager-cache: false\n          cache: npm\n'), /no cache, registry or token/, 'cache npm');
  expectProblem(mutate('          package-manager-cache: false\n', '          package-manager-cache: false\n          token: x\n'), /no cache, registry or token/, 'token input');
  for (const v of ['24', '24.x', 'lts/*', '22.24.0', '24.20.0', 'latest']) {
    expectProblem(mutate(`          node-version: ${NODE_VERSION}\n`, `          node-version: '${v}'\n`), /node-version must be exactly/, `node ${v}`);
  }
  expectProblem(mutate(`if ($nodeVersion -cne 'v${NODE_VERSION}')`, "if ($nodeVersion -cne 'v24.20.0')"), /required line missing/, 'preflight version drift');
});

test('CI-05 one standard pinned Windows runner, at most 30 minutes, repository-wide concurrency', () => {
  for (const label of ['windows-latest', 'self-hosted', 'windows-2022', 'windows-2025-vs2026', 'windows-11-arm', 'windows-2025-8core', 'ubuntu-latest']) {
    expectProblem(mutate('    runs-on: windows-2025\n', `    runs-on: ${label}\n`), /runs-on must be the standard label|self-hosted/, label);
  }
  for (const t of ['31', '60', '360', '0', 'x']) expectProblem(mutate('    timeout-minutes: 30\n', `    timeout-minutes: ${t}\n`), /timeout-minutes/, `timeout ${t}`);
  expectProblem(mutate('    timeout-minutes: 30\n', ''), /job keys/, 'no timeout');
  expectProblem(mutate(`  group: ${CONCURRENCY_GROUP}\n`, '  group: ${{ github.workflow }}-${{ github.ref }}\n'), /concurrency group must be the constant/, 'per-ref group');
  expectProblem(mutate('  cancel-in-progress: false\n', '  cancel-in-progress: true\n'), /cancel-in-progress must be false/, 'cancel running');
  expectProblem(mutate(`concurrency:\n  group: ${CONCURRENCY_GROUP}\n  cancel-in-progress: false\n\n`, ''), /top-level keys/, 'no concurrency');
  expectProblem(mutate('    runs-on: windows-2025\n', '    runs-on: windows-2025\n    strategy:\n      matrix:\n        os:\n          - a\n'), /forbidden key "strategy"/, 'matrix');
  expectProblem(mutate('    runs-on: windows-2025\n', '    runs-on: windows-2025\n    environment: production\n'), /forbidden key "environment"/, 'deployment environment');
  expectProblem(mutate('    runs-on: windows-2025\n', '    runs-on: windows-2025\n    continue-on-error: true\n'), /forbidden key "continue-on-error"/, 'job continue-on-error');
  const secondJob = `\n  second:\n    runs-on: windows-2025\n    steps:\n      - run: x\n`;
  expectProblem(`${TEXT}${secondJob}`, /exactly one job/, 'second job');
});

test('CI-06 no native, provider, verification, readiness or diagnostic command; only the three approved commands', () => {
  const additions: [string, RegExp][] = [
    ['npm.cmd run native:s3 -- --list', /S3 native suite/],
    ['node tools/native-s3/run.ts --stage A', /S3 native suite/],
    ['npm.cmd run verify:windows', /Windows verification/],
    ['npm.cmd run diagnostics', /diagnostic utility/],
    ['npm.cmd run test:report', /test report/],
    ['npm.cmd run readiness', /live readiness/],
    ['npm.cmd run readiness -- --init --apply', /readiness initialization|live readiness/],
    ['sh native/win-workroot-helper/build.sh --check', /native build|another shell/],
    ['codex --version', /provider name|program line/],
    ['claude --version', /provider name|program line/],
    ['grok --help', /provider name|program line/],
    ['npm.cmd install', /outside the approved three|program line/],
    ['npx tsc', /another package runner/],
    ['npm.cmd run test:s3', /program line not in the approved list/],
    ['Invoke-WebRequest https://example.invalid', /network call/],
    ['Start-Process notepad', /dynamic or indirect/],
    ['Remove-Item -LiteralPath x', /file-system change/],
    ['Set-MpPreference -DisableRealtimeMonitoring $true', /security, permission/],
    ['Get-ChildItem env:', /printing environment/],
    ['Write-Output $env:PATH', /environment variable PATH may not be read/],
    ['"X=1" | Add-Content $env:GITHUB_ENV', /runner command files/],
    ['& $env:LOCALAPPDATA\\x', /call operator/],
  ];
  for (const [line, re] of additions) {
    expectProblem(mutate('          npm.cmd run typecheck\n', `          npm.cmd run typecheck\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n          ${line}\n`), re, line);
    expectProblem(mutate("          Write-Output 'Postconditions held. Nothing was removed.'\n", `          Write-Output 'Postconditions held. Nothing was removed.'\n          ${line}\n`), re, `postconditions: ${line}`);
  }
  expectProblem(mutate('          npm.cmd run test:all\n', '          npm.cmd test\n'), /exactly the approved command|program line/, 'replaced test:all');
  expectProblem(mutate('          npm.cmd ci --ignore-scripts --no-audit --no-fund\n', '          npm.cmd ci --no-audit --no-fund\n'), /exactly the approved command|program line/, 'install scripts enabled');
  for (const l of ALLOWED_PROGRAM_LINES) assert.doesNotMatch(l, /native|verify:windows|verify-windows|readiness|diagnostics|codex|claude|grok|--init|--apply/);
});

test('CI-07s reviewed revision: required SHA input, dispatch match and checkout verification', () => {
  expectProblem(mutate('        required: true\n', '        required: false\n'), /must be required/, 'optional input');
  expectProblem(mutate('        type: string\n', '        type: choice\n'), /string input/, 'choice input');
  expectProblem(mutate("          if ($env:REVIEWED_SHA -cnotmatch '^[0-9a-f]{40}\\z') { throw 'reviewed_sha must be a full 40-character lowercase commit SHA.' }\n", ''), /required line missing/, 'format check removed');
  expectProblem(mutate("          if ($env:REVIEWED_SHA -cne $env:DISPATCH_SHA) { throw 'reviewed_sha differs from the revision selected for this run (the tip of main when the run was started). Nothing was run.' }\n", ''), /required line missing/, 'dispatch match removed');
  expectProblem(mutate("          if ($env:DISPATCH_REF -cne 'refs/heads/main') { throw 'Start this workflow from the main branch only.' }\n", ''), /required line missing/, 'main-only removed');
  expectProblem(mutate('          DISPATCH_SHA: ${{ github.sha }}\n', '          DISPATCH_SHA: ${{ inputs.reviewed_sha }}\n'), /env must be exactly/, 'self-comparison');
  expectProblem(mutate('          ref: ${{ inputs.reviewed_sha }}\n', '          ref: main\n'), /ref must be the confirmed reviewed_sha/, 'checkout of a branch');
  expectProblem(mutate('          ref: ${{ inputs.reviewed_sha }}\n', ''), /ref/, 'checkout default ref');
  expectProblem(mutate("          if ($head -cne $env:REVIEWED_SHA) { throw 'The checked-out revision differs from reviewed_sha.' }\n", ''), /required line missing/, 'HEAD verification removed');
  expectProblem(mutate("          if ($env:REVIEWED_SHA -cne $env:DISPATCH_SHA) {", "          if (\"${{ inputs.reviewed_sha }}\" -cne $env:DISPATCH_SHA) {"), /workflow expression inside a shell script/, 'input interpolated into the script');
  // The confirmation must come first, before checkout runs any repository content.
  const doc = TEXT;
  assert.ok(doc.indexOf('id: confirm') < doc.indexOf('id: checkout'));
  assert.ok(doc.indexOf('id: checkout') < doc.indexOf('id: verify_head'));
  assert.ok(doc.indexOf('id: verify_head') < doc.indexOf('id: install'));
});

test('CI-08s owner control: event, repository, branch, account and rerun actor', () => {
  expect(JOB_IF).toContainAll([`github.actor_id == '${OWNER_ACCOUNT_ID}'`, `github.triggering_actor == '${OWNER_LOGIN}'`, `github.repository_id == '${REPOSITORY_ID}'`]);
  const ifLine = `    if: ${JOB_IF}\n`;
  expectProblem(mutate(ifLine, ''), /job keys|owner and revision condition/, 'no condition');
  expectProblem(mutate(ifLine, ifLine.replace(` && github.triggering_actor == '${OWNER_LOGIN}'`, '')), /lacks github\.triggering_actor/, 'rerun by another collaborator');
  expectProblem(mutate(ifLine, ifLine.replace(`github.actor_id == '${OWNER_ACCOUNT_ID}'`, "github.actor_id == '1'")), /lacks github\.actor_id/, 'other account id');
  expectProblem(mutate(ifLine, ifLine.replace(`github.actor == '${OWNER_LOGIN}'`, "github.actor == 'someone-else'")), /lacks github\.actor ==/, 'other login');
  expectProblem(mutate(ifLine, ifLine.replace(" && github.ref == 'refs/heads/main'", '')), /lacks github\.ref/, 'any branch');
  expectProblem(mutate(ifLine, ifLine.replace(`github.repository_id == '${REPOSITORY_ID}'`, "github.repository_id == '2'")), /lacks github\.repository_id/, 'other repository');
  expectProblem(mutate(ifLine, ifLine.replace(' && github.actor ==', ' || github.actor ==')), /only join equality clauses/, 'or-clause');
  expectProblem(mutate(ifLine, ifLine.replace("${{ github.event_name", "${{ always() && github.event_name")), /only join equality clauses/, 'always()');
});

test('CI-09s failure propagation: every command status reaches the job; postconditions cannot hide it', () => {
  expectProblem(mutate('          npm.cmd run test:all\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n', '          npm.cmd run test:all\n'), /exactly the approved command/, 'unchecked test:all');
  expectProblem(mutate('          $head = git rev-parse --verify HEAD\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n          if ($head -cne', '          $head = git rev-parse --verify HEAD\n          if ($head -cne'), /not checked on the next line/, 'unchecked git');
  expectProblem(mutate('          npm.cmd run test:all\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n', '          npm.cmd run test:all\n          exit 0\n'), /failure suppression|exactly the approved command/, 'exit 0');
  expectProblem(mutate('        id: regression\n', '        id: regression\n        continue-on-error: true\n'), /forbidden key "continue-on-error"/, 'continue-on-error');
  expectProblem(mutate('        id: regression\n', "        id: regression\n        if: ${{ always() }}\n"), /only the postconditions step may have a condition/, 'step condition');
  expectProblem(mutate("        if: ${{ always() && steps.verify_head.outcome == 'success' }}\n", "        if: ${{ success() }}\n"), /postconditions must run after every outcome/, 'postconditions only on success');
  expectProblem(mutate('          Set-StrictMode -Version 3.0\n          npm.cmd run typecheck\n', '          npm.cmd run typecheck\n'), /must start with Set-StrictMode/, 'no strict mode');
  expectProblem(mutate('          npm.cmd run typecheck\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n', '          npm.cmd run typecheck\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n          $LASTEXITCODE = 0\n'), /failure suppression|exactly the approved/, 'reset exit code');
  expectProblem(mutate('        shell: pwsh\n        run: |\n          Set-StrictMode -Version 3.0\n          npm.cmd run test:all\n', '        shell: cmd\n        run: |\n          Set-StrictMode -Version 3.0\n          npm.cmd run test:all\n'), /shell must be pwsh/, 'cmd shell');
  expectProblem(mutate("            Write-Output 'Nothing was removed. Report these to the Architect.'\n            exit 1\n", "            Write-Output 'Nothing was removed. Report these to the Architect.'\n"), /required line missing: exit 1/, 'postcondition failure swallowed');
  // The postconditions step reports the earlier outcomes and is the last step.
  assert.ok(TEXT.indexOf('id: postconditions') > TEXT.indexOf('id: regression'));
});

test('CI-10s repository guards: no lifecycle scripts, test:all never includes the native suite', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const lifecycle = Object.keys(pkg.scripts).filter((k) => /^(pre|post)|^(install|prepare|prepublish|prepublishOnly|prepack|postpack|dependencies)$/.test(k));
  assert.deepEqual(lifecycle, [], 'npm lifecycle scripts would run around the approved commands');
  assert.equal(pkg.scripts['test:all'], 'node tools/test-all/run.ts');
  assert.equal(pkg.scripts.typecheck, 'tsc -p tsconfig.json');
  assert.equal(pkg.scripts['test:ci'], 'node --test --test-concurrency=1 "test/ci/*.test.ts"');
  const globs = SUITES.map((s) => s.args[s.args.length - 1]);
  assert.deepEqual(globs, ['test/m0a/*.test.ts', 'test/readiness/*.test.ts', 'test/s3/*.test.ts', 'test/ci/*.test.ts', 'test/attempts/*.test.ts']);
  for (const s of SUITES) assert.ok(!s.args.some((a) => /native/.test(a)), `${s.name} never selects the native suite`);
  assert.equal(fs.readdirSync(path.join(REPO_ROOT, 'test', 'native-s3'), { recursive: true }).filter((f) => String(f).endsWith('.test.ts')).length, 0);
});

test('CI-11s A-031-02 visible metadata: fixed run name from GitHub commit context only; no dynamic text elsewhere', () => {
  const doc = parseYamlSubset(TEXT);
  assert.equal(doc['run-name'], RUN_NAME);
  assert.equal(RUN_NAME, 'Windows offline regression ${{ github.sha }}');
  assert.equal(doc['name'], WORKFLOW_NAME);
  const runLine = `run-name: ${RUN_NAME}\n`;
  const variants: [string, RegExp][] = [
    ['Windows offline regression of reviewed revision ${{ inputs.reviewed_sha }}', /manually supplied input/],
    ['Windows offline regression ${{ github.event.inputs.reviewed_sha }}', /manually supplied input/],
    ['Windows offline regression ${{ inputs.other }}', /manually supplied input/],
    ['Windows offline regression ${{ github.sha }} ${{ inputs.reviewed_sha }}', /manually supplied input/],
    ['Windows offline regression ${{ github.head_ref }}', /only use the expression github\.sha/],
    ['Windows offline regression ${{ github.event.head_commit.message }}', /only use the expression github\.sha/],
    ['Windows offline regression ${{ github.actor }}', /only use the expression github\.sha/],
    ['Windows offline regression ${{ format(\'{0}\', github.sha) }}', /only use the expression github\.sha/],
    ['Windows offline regression ${{ vars.LABEL }}', /only use the expression github\.sha/],
    ['Windows offline regression ${{ github.sha', /only use the expression github\.sha|exactly/],
    ['Windows offline regression', /run-name must be exactly/],
    ['Windows regression ${{ github.sha }}', /run-name must be exactly/],
    ['Windows offline regression ${{ github.sha }} (approved)', /run-name must be exactly/],
  ];
  for (const [v, re] of variants) expectProblem(mutate(runLine, `run-name: ${v}\n`), re, `run-name ${v}`);
  expectProblem(mutate(runLine, ''), /top-level keys|run-name must be a string/, 'run-name removed');
  // Other visible metadata cannot carry dynamic text either.
  expectProblem(mutate(`name: ${WORKFLOW_NAME}\n`, 'name: windows-offline-regression ${{ inputs.reviewed_sha }}\n'), /name must be exactly|not an approved place/, 'workflow name');
  expectProblem(mutate(`    name: ${JOB_NAME}\n`, '    name: Offline regression ${{ inputs.reviewed_sha }}\n'), /job name must be exactly|not an approved place/, 'job name');
  expectProblem(mutate('      - name: Typecheck\n', '      - name: Typecheck ${{ inputs.reviewed_sha }}\n'), /not an approved place/, 'step name');
  expectProblem(mutate('        description: Full 40-character', '        description: ${{ github.actor }} Full 40-character'), /not an approved place/, 'input description');
  expectProblem(mutate('    runs-on: windows-2025\n', '    runs-on: ${{ inputs.reviewed_sha }}\n'), /not an approved place|runs-on/, 'runner label');
  expectProblem(mutate('    timeout-minutes: 30\n', '    timeout-minutes: ${{ inputs.reviewed_sha }}\n'), /not an approved place|timeout/, 'timeout');
  expectProblem(mutate('          node-version: 24.24.0\n', '          node-version: ${{ inputs.reviewed_sha }}\n'), /not an approved place|node-version/, 'setup-node input');
  // The required input, its validation before checkout and the HEAD verification stay.
  assert.ok(TEXT.includes('      reviewed_sha:\n'));
  assert.ok(TEXT.includes("if ($env:REVIEWED_SHA -cne $env:DISPATCH_SHA)"));
  assert.ok(TEXT.includes("if ($head -cne $env:REVIEWED_SHA)"));
  assert.ok(TEXT.includes('          ref: ${{ inputs.reviewed_sha }}\n'));
});

/** Tiny local helper so the clause list above reads as one assertion. */
function expect(s: string): { toContainAll(parts: string[]): void } {
  return { toContainAll: (parts) => { for (const p of parts) assert.ok(s.includes(p), `missing ${p}`); } };
}

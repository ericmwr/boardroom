/**
 * Static policy for the manual Windows offline regression workflow
 * (Assignment 005B.3F.3E; CI-01 to CI-06 of the 005B.3F.3C feasibility
 * proposal, A-029-02 reviewed-revision and owner control).
 *
 * `checkWorkflowText` reads the workflow with the strict YAML subset reader
 * and returns every policy problem it finds (an empty list means the file
 * complies). It never executes anything. The expected values below are the
 * reviewed design; changing any of them is a reviewed change.
 */
import { isMap, parseYamlSubset, YamlSubsetError, type YamlMap, type YamlValue } from './yaml-subset.ts';

export const WORKFLOW_PATH = ['.github', 'workflows', 'windows-offline-regression.yml'] as const;

/** Verified in 005B.3F.3E with `git ls-remote` and the tagged commits (see the implementation record). */
export const PINNED_ACTIONS: Readonly<Record<string, string>> = {
  'actions/checkout': '3d3c42e5aac5ba805825da76410c181273ba90b1', // v7.0.1
  'actions/setup-node': '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', // v7.2.0
};
export const NODE_VERSION = '24.24.0';
export const RUNNER_LABEL = 'windows-2025';
export const MAX_TIMEOUT_MINUTES = 30;
export const CONCURRENCY_GROUP = 'boardroom-windows-offline-regression';
export const OWNER_LOGIN = 'ericmwr';
export const OWNER_ACCOUNT_ID = '120926145';
export const REPOSITORY_ID = '1502086593';
export const JOB_ID = 'offline-regression';
export const WORKFLOW_NAME = 'windows-offline-regression';
export const JOB_NAME = 'Offline regression (windows-2025)';
/**
 * A-031-02: the visible run name uses only GitHub's own commit context,
 * never a manually supplied input (inputs are shown nowhere before they are
 * validated).
 */
export const RUN_NAME = 'Windows offline regression ${{ github.sha }}';

export const JOB_IF = "${{ github.event_name == 'workflow_dispatch' && github.repository_id == '" + REPOSITORY_ID
  + "' && github.ref == 'refs/heads/main' && github.actor_id == '" + OWNER_ACCOUNT_ID
  + "' && github.actor == '" + OWNER_LOGIN + "' && github.triggering_actor == '" + OWNER_LOGIN + "' }}";

export const STEP_IDS = ['confirm', 'checkout', 'verify_head', 'setup_node', 'preflight', 'install', 'typecheck', 'regression', 'postconditions'] as const;

const EXIT_CHECK = 'if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }';
const STRICT = 'Set-StrictMode -Version 3.0';

/** Every line of a run script that starts a program must be exactly one of these. */
export const ALLOWED_PROGRAM_LINES: readonly string[] = [
  '$nodeVersion = node --version',
  '$npmVersion = npm.cmd --version',
  '$head = git rev-parse --verify HEAD',
  '$tracked = git status --porcelain --untracked-files=no',
  '$tracked = @(git status --porcelain --untracked-files=no)',
  "$untracked = @(git status --porcelain --untracked-files=all | Where-Object { $_.StartsWith('??') })",
  'npm.cmd ci --ignore-scripts --no-audit --no-fund',
  'npm.cmd run typecheck',
  'npm.cmd run test:all',
];

const PROGRAM = /(^|[\s(=@|;])(npm(\.cmd|\.ps1)?|node|git|npx|yarn|pnpm|corepack|tsc|codex|claude|grok)(\.exe|\.cmd|\.bat|\.ps1)?(?=\s|$|\)|;)/;

/** The three ordinary commands of the approved scope, one per step. */
const EXACT_SCRIPTS: Readonly<Record<string, string>> = {
  install: `${STRICT}\nnpm.cmd ci --ignore-scripts --no-audit --no-fund\n${EXIT_CHECK}\n`,
  typecheck: `${STRICT}\nnpm.cmd run typecheck\n${EXIT_CHECK}\n`,
  regression: `${STRICT}\nnpm.cmd run test:all\n${EXIT_CHECK}\n`,
};

const REQUIRED_LINES: Readonly<Record<string, readonly string[]>> = {
  confirm: [
    "if ($env:EVENT_NAME -cne 'workflow_dispatch') { throw 'This workflow runs only when started manually.' }",
    "if ($env:DISPATCH_REF -cne 'refs/heads/main') { throw 'Start this workflow from the main branch only.' }",
    "if ($env:REVIEWED_SHA -cnotmatch '^[0-9a-f]{40}\\z') { throw 'reviewed_sha must be a full 40-character lowercase commit SHA.' }",
    "if ($env:DISPATCH_SHA -cnotmatch '^[0-9a-f]{40}\\z') { throw 'The revision selected for this run is not a full commit SHA.' }",
    "if ($env:REVIEWED_SHA -cne $env:DISPATCH_SHA) { throw 'reviewed_sha differs from the revision selected for this run (the tip of main when the run was started). Nothing was run.' }",
  ],
  verify_head: [
    '$head = git rev-parse --verify HEAD',
    "if ($head -cne $env:REVIEWED_SHA) { throw 'The checked-out revision differs from reviewed_sha.' }",
    "if ($tracked) { throw 'The fresh checkout already has tracked modifications.' }",
  ],
  preflight: [
    "if (-not $IsWindows) { throw 'This job must run on Windows.' }",
    `if ($nodeVersion -cne 'v${NODE_VERSION}') { throw "Unexpected Node.js version $nodeVersion (expected v${NODE_VERSION})." }`,
    "$providerNames = @('codex', 'claude', 'grok')",
    '$hits = @(Get-Command -Name $name -CommandType Application, ExternalScript -All -ErrorAction SilentlyContinue)',
    "if ($found.Count -gt 0) { throw \"Provider program names found on PATH: $($found -join ', '). Nothing was run; the ordinary regression assumes none is present.\" }",
  ],
  postconditions: [
    'Write-Output "Earlier results (this check never changes them): preflight $env:PREFLIGHT_OUTCOME, install $env:INSTALL_OUTCOME, typecheck $env:TYPECHECK_OUTCOME, regression $env:REGRESSION_OUTCOME"',
    "if (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE 'diagnostics-output\\native-s3')) { $problems += 'a native-suite report folder exists (diagnostics-output\\native-s3)' }",
    "$entries = @(Get-ChildItem -LiteralPath $place.Path -Force -Name -Filter 'br-s3-*' -ErrorAction Stop)",
    "if ($tracked.Count -gt 0) { $problems += \"$($tracked.Count) tracked repository files were changed\" }",
    'exit 1',
  ],
};

const STEP_ENV: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  confirm: {
    REVIEWED_SHA: '${{ inputs.reviewed_sha }}',
    DISPATCH_SHA: '${{ github.sha }}',
    DISPATCH_REF: '${{ github.ref }}',
    EVENT_NAME: '${{ github.event_name }}',
  },
  verify_head: { REVIEWED_SHA: '${{ inputs.reviewed_sha }}' },
  postconditions: {
    PREFLIGHT_OUTCOME: '${{ steps.preflight.outcome }}',
    INSTALL_OUTCOME: '${{ steps.install.outcome }}',
    TYPECHECK_OUTCOME: '${{ steps.typecheck.outcome }}',
    REGRESSION_OUTCOME: '${{ steps.regression.outcome }}',
  },
};

export const POSTCONDITION_IF = "${{ always() && steps.verify_head.outcome == 'success' }}";

/** Patterns that must never appear in a run script (case-insensitive). */
export const FORBIDDEN_IN_SCRIPTS: readonly (readonly [RegExp, string])[] = [
  [/\$\{\{/, 'a workflow expression inside a shell script (inputs must reach scripts only through env)'],
  [/native:s3|tools[\\/]native-s3|test[\\/]native-s3/i, 'the S3 native suite'],
  [/verify:windows|verify-windows/i, 'the Windows verification command'],
  [/test:report|test-report/i, 'the test report tool'],
  [/run\s+diagnostics|tools[\\/]diagnostics/i, 'the diagnostic utility'],
  [/run\s+readiness|tools[\\/]readiness/i, 'live readiness discovery'],
  [/--init|--apply/i, 'readiness initialization'],
  [/build\.sh|mingw|gcc/i, 'a native build'],
  [/workroot-helper|win-workroot|job-launcher|\.exe\b/i, 'a native binary'],
  [/\bnpx\b|\byarn\b|\bpnpm\b|\bcorepack\b/i, 'another package runner'],
  [/npm(\.cmd)?\s+(install|i|update|exec|x|link|publish|pack|rebuild)\b/i, 'an npm command outside the approved three'],
  [/Invoke-Expression|\biex\b|Start-Process|Invoke-Command|Start-Job|\bscriptblock\b/i, 'dynamic or indirect execution'],
  [/Invoke-WebRequest|Invoke-RestMethod|\biwr\b|\birm\b|\bcurl\b|\bwget\b|\bgh\b|Net\.WebClient|HttpClient/i, 'a network call'],
  [/(?<![.\w-])cmd(\.exe)?\b|\bbash\b|\bpowershell(\.exe)?\b(?!:)|\bpwsh\b|\bwsl\b/i, 'another shell'],
  [/Remove-Item|\brm\b|\brmdir\b|\brd\b|\bdel\b|\berase\b|Move-Item|Rename-Item|Clear-Content|Set-Content|Out-File|New-Item|Copy-Item/i, 'a file-system change'],
  [/Set-Acl|icacls|takeown|\battrib\b|MpPreference|Set-ExecutionPolicy|\breg(\.exe)?\s|Set-ItemProperty|bcdedit|netsh|sc\.exe|Stop-Service|Set-Service/i, 'a security, permission or system setting change'],
  [/GITHUB_ENV|GITHUB_PATH|GITHUB_OUTPUT|GITHUB_STEP_SUMMARY|GITHUB_TOKEN|ACTIONS_[A-Z_]+|\bsecrets\b/i, 'runner command files, tokens or secrets'],
  [/Get-ChildItem\s+env:|\bgci\s+env:|\bdir\s+env:|\bls\s+env:|Get-Item\s+env:|GetEnvironmentVariables|\[Environment\]::GetEnvironmentVariable/i, 'printing environment variables'],
  [/\bexit\s+0\b|\|\||\btrap\b|\btry\b|\bcatch\b|-ErrorAction\s+(Ignore|Continue)|\$LASTEXITCODE\s*=|ErrorActionPreference|continue-on-error/i, 'failure suppression'],
  [/\bSet-Location\b|\bPush-Location\b|\bcd\b/i, 'a change of working folder'],
  [/(^|[\s;(])&\s*["'$\w]/m, 'the call operator'],
];

/** `$env:` names a script may read; none of them is a credential. */
export const ALLOWED_ENV_NAMES = new Set([
  'REVIEWED_SHA', 'DISPATCH_SHA', 'DISPATCH_REF', 'EVENT_NAME', 'GITHUB_WORKSPACE', 'LOCALAPPDATA',
  'PREFLIGHT_OUTCOME', 'INSTALL_OUTCOME', 'TYPECHECK_OUTCOME', 'REGRESSION_OUTCOME',
]);

const FORBIDDEN_KEYS = new Set([
  'continue-on-error', 'environment', 'services', 'container', 'strategy', 'defaults', 'working-directory',
  'outputs', 'secrets', 'snapshot', 'uses-with', 'env-file',
]);

function keysOf(m: YamlMap): string[] { return Object.keys(m); }

function sameKeys(m: YamlMap, expected: readonly string[]): boolean {
  const k = keysOf(m);
  return k.length === expected.length && expected.every((e) => k.includes(e));
}

function walk(v: YamlValue, visit: (key: string | undefined, value: YamlValue) => void, key?: string): void {
  visit(key, v);
  if (Array.isArray(v)) for (const x of v) walk(x, visit);
  else if (isMap(v)) for (const k of Object.keys(v)) walk(v[k]!, visit, k);
}

export function checkWorkflowText(text: string): string[] {
  let doc: YamlMap;
  try {
    doc = parseYamlSubset(text);
  } catch (e) {
    if (e instanceof YamlSubsetError) return [`YAML outside the accepted subset: ${e.message}`];
    throw e;
  }
  return checkWorkflow(doc);
}

export function checkWorkflow(doc: YamlMap): string[] {
  const problems: string[] = [];
  const add = (p: string): void => { problems.push(p); };

  // Whole-document scans (every key and every scalar, comments excluded).
  walk(doc, (key, value) => {
    if (key !== undefined && FORBIDDEN_KEYS.has(key)) add(`forbidden key "${key}"`);
    if (typeof value === 'string') {
      if (/\bsecrets\.|\bgithub\.token\b|GITHUB_TOKEN/i.test(value)) add('a secret or token reference');
      if (/pull_request_target/i.test(value)) add('a pull_request_target reference');
      if (/self-hosted|-latest\b|larger/i.test(value) && key === 'runs-on') add('a self-hosted, larger or floating runner label');
    }
  });

  // CI-01: manual trigger only.
  const top = keysOf(doc);
  const expectedTop = ['name', 'run-name', 'on', 'permissions', 'concurrency', 'jobs'];
  if (!sameKeys(doc, expectedTop)) add(`top-level keys must be exactly ${expectedTop.join(', ')} (found ${top.join(', ')})`);
  const on = doc['on'];
  if (!isMap(on)) add('"on" must be a mapping with workflow_dispatch only');
  else {
    if (!sameKeys(on, ['workflow_dispatch'])) add(`the only trigger must be workflow_dispatch (found ${keysOf(on).join(', ')})`);
    const wd = on['workflow_dispatch'];
    if (!isMap(wd) || !sameKeys(wd, ['inputs'])) add('workflow_dispatch must declare exactly one inputs block');
    else {
      const inputs = wd['inputs'];
      if (!isMap(inputs) || !sameKeys(inputs, ['reviewed_sha'])) add('workflow_dispatch must have exactly one input, reviewed_sha');
      else {
        const r = inputs['reviewed_sha'];
        if (!isMap(r) || !sameKeys(r, ['description', 'required', 'type'])) add('reviewed_sha must have description, required and type only');
        else {
          if (r['required'] !== 'true') add('reviewed_sha must be required');
          if (r['type'] !== 'string') add('reviewed_sha must be a string input');
        }
      }
    }
  }

  // CI-02: read-only permissions.
  const perms = doc['permissions'];
  if (!isMap(perms) || !sameKeys(perms, ['contents']) || perms['contents'] !== 'read') add('permissions must be exactly contents: read');

  // Concurrency: one repository-wide group, never cancelling a running job.
  const conc = doc['concurrency'];
  if (!isMap(conc) || !sameKeys(conc, ['group', 'cancel-in-progress'])) add('concurrency must have exactly group and cancel-in-progress');
  else {
    if (conc['group'] !== CONCURRENCY_GROUP) add(`concurrency group must be the constant ${CONCURRENCY_GROUP} (repository-wide, no expressions)`);
    if (conc['cancel-in-progress'] !== 'false') add('cancel-in-progress must be false (a new run waits; it never cancels a running regression)');
  }

  // A-031-02: root and job metadata are fixed; dynamic text only where approved.
  if (doc['name'] !== WORKFLOW_NAME) add(`name must be exactly ${WORKFLOW_NAME}`);
  const runName = doc['run-name'];
  if (typeof runName !== 'string') add('run-name must be a string');
  else {
    if (/\binputs\.|github\.event\.inputs/i.test(runName)) add('run-name must not contain a manually supplied input');
    const exprs = [...runName.matchAll(/\$\{\{([^}]*)\}\}/g)].map((m) => m[1]!.trim());
    if (exprs.some((e) => e !== 'github.sha') || (runName.includes('${{') && exprs.length === 0)) add('run-name may only use the expression github.sha');
    if (runName !== RUN_NAME) add(`run-name must be exactly "${RUN_NAME}"`);
  }
  checkExpressionPlacement(doc, add);

  // CI-05 and the job.
  const jobs = doc['jobs'];
  if (!isMap(jobs) || !sameKeys(jobs, [JOB_ID])) { add(`jobs must contain exactly one job, ${JOB_ID}`); return problems; }
  const job = jobs[JOB_ID];
  if (!isMap(job)) { add('the job must be a mapping'); return problems; }
  const jobKeys = ['name', 'if', 'runs-on', 'timeout-minutes', 'steps'];
  if (!sameKeys(job, jobKeys)) add(`job keys must be exactly ${jobKeys.join(', ')} (found ${keysOf(job).join(', ')})`);
  if (job['name'] !== JOB_NAME) add(`the job name must be exactly ${JOB_NAME}`);
  const jobIf = job['if'];
  if (typeof jobIf !== 'string') add('the job must have an owner and revision condition (if)');
  else {
    if (jobIf !== JOB_IF) add('the job condition differs from the reviewed owner, repository, branch and event condition');
    for (const clause of [
      "github.event_name == 'workflow_dispatch'",
      `github.repository_id == '${REPOSITORY_ID}'`,
      "github.ref == 'refs/heads/main'",
      `github.actor_id == '${OWNER_ACCOUNT_ID}'`,
      `github.actor == '${OWNER_LOGIN}'`,
      `github.triggering_actor == '${OWNER_LOGIN}'`,
    ]) if (!jobIf.includes(clause)) add(`the job condition lacks ${clause}`);
    if (/\|\||!(?!=)|\bfailure\(|\balways\(|\bcontains\(|\bstartsWith\(|\bendsWith\(/.test(jobIf)) add('the job condition may only join equality clauses with &&');
  }
  if (job['runs-on'] !== RUNNER_LABEL) add(`runs-on must be the standard label ${RUNNER_LABEL}`);
  const tm = job['timeout-minutes'];
  if (typeof tm !== 'string' || !/^[1-9][0-9]*$/.test(tm) || Number(tm) > MAX_TIMEOUT_MINUTES) add(`timeout-minutes must be a whole number of at most ${MAX_TIMEOUT_MINUTES}`);

  const steps = job['steps'];
  if (!Array.isArray(steps)) { add('steps must be a sequence'); return problems; }
  const ids = steps.map((s) => (isMap(s) && typeof s['id'] === 'string' ? s['id'] : '?'));
  if (ids.length !== STEP_IDS.length || ids.some((id, i) => id !== STEP_IDS[i])) add(`steps must be exactly, in order: ${STEP_IDS.join(', ')} (found ${ids.join(', ')})`);

  // CI-03: only the two official actions, pinned to the verified commits.
  const usesSeen: string[] = [];
  for (const s of steps) {
    if (!isMap(s)) { add('every step must be a mapping'); continue; }
    const id = typeof s['id'] === 'string' ? s['id'] : '?';
    const uses = s['uses'];
    if (uses !== undefined) {
      if (typeof uses !== 'string') { add(`step ${id}: uses must be a string`); continue; }
      usesSeen.push(uses);
      const m = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([0-9a-f]{40})$/.exec(uses);
      if (m === null) add(`step ${id}: action "${uses}" is not pinned to a full 40-character commit SHA`);
      else if (!(m[1]! in PINNED_ACTIONS)) add(`step ${id}: action ${m[1]} is not one of the two approved official actions`);
      else if (PINNED_ACTIONS[m[1]!] !== m[2]) add(`step ${id}: ${m[1]} is pinned to an unverified commit`);
      if (!sameKeys(s, ['name', 'id', 'uses', 'with'])) add(`step ${id}: an action step may only have name, id, uses and with`);
      const w = s['with'];
      if (!isMap(w)) { add(`step ${id}: with is required`); continue; }
      if (uses.startsWith('actions/checkout@')) {
        // CI-04: no stored credentials; the exact confirmed revision.
        if (!sameKeys(w, ['ref', 'persist-credentials'])) add('checkout: with must be exactly ref and persist-credentials');
        if (w['persist-credentials'] !== 'false') add('checkout: persist-credentials must be false');
        if (w['ref'] !== '${{ inputs.reviewed_sha }}') add('checkout: ref must be the confirmed reviewed_sha');
      } else if (uses.startsWith('actions/setup-node@')) {
        if (!sameKeys(w, ['node-version', 'package-manager-cache'])) add('setup-node: with must be exactly node-version and package-manager-cache (no cache, registry or token)');
        if (w['node-version'] !== NODE_VERSION) add(`setup-node: node-version must be exactly ${NODE_VERSION}`);
        if (w['package-manager-cache'] !== 'false') add('setup-node: package-manager-cache must be false');
      }
      continue;
    }
    checkRunStep(id, s, add);
  }
  const expectedUses = Object.entries(PINNED_ACTIONS).map(([a, sha]) => `${a}@${sha}`);
  if (usesSeen.length !== 2 || !expectedUses.every((u) => usesSeen.includes(u))) add('exactly two action steps are allowed: the pinned checkout and setup-node');
  const order = steps.map((s) => (isMap(s) ? s['id'] : undefined));
  if (order.indexOf('confirm') !== 0) add('the reviewed revision must be confirmed before anything else');
  return problems;
}

function checkRunStep(id: string, s: YamlMap, add: (p: string) => void): void {
  const allowed = ['name', 'id', 'shell', 'run', ...(id in STEP_ENV ? ['env'] : []), ...(id === 'postconditions' ? ['if'] : [])];
  if (!sameKeys(s, allowed)) add(`step ${id}: keys must be exactly ${allowed.join(', ')} (found ${keysOf(s).join(', ')})`);
  if (s['shell'] !== 'pwsh') add(`step ${id}: shell must be pwsh`);
  if (id === 'postconditions' && s['if'] !== POSTCONDITION_IF) add('postconditions must run after every outcome once the checkout is verified, and only then');
  if (id !== 'postconditions' && s['if'] !== undefined) add(`step ${id}: only the postconditions step may have a condition`);
  const env = s['env'];
  const expectedEnv = STEP_ENV[id];
  if (expectedEnv !== undefined) {
    if (!isMap(env) || !sameKeys(env, Object.keys(expectedEnv)) || Object.entries(expectedEnv).some(([k, v]) => env[k] !== v)) add(`step ${id}: env must be exactly ${JSON.stringify(expectedEnv)}`);
  } else if (env !== undefined) add(`step ${id}: env is not allowed`);
  const run = s['run'];
  if (typeof run !== 'string') { add(`step ${id}: run must be a script`); return; }
  checkScript(id, run, add);
}

function checkScript(id: string, run: string, add: (p: string) => void): void {
  const lines = run.split('\n').map((l) => l.trim());
  if (lines[0] !== STRICT) add(`step ${id}: the script must start with ${STRICT}`);
  const exact = EXACT_SCRIPTS[id];
  if (exact !== undefined && run !== exact) add(`step ${id}: the script must be exactly the approved command and its exit check`);
  for (const req of REQUIRED_LINES[id] ?? []) if (!lines.includes(req)) add(`step ${id}: required line missing: ${req}`);
  const forScan = run.replace(/diagnostics-output\\native-s3/g, 'DIAG_NATIVE_FOLDER');
  for (const [re, what] of FORBIDDEN_IN_SCRIPTS) if (re.test(forScan)) add(`step ${id}: ${what} is not allowed (${re.source})`);
  for (const m of run.matchAll(/\$env:([A-Za-z_][A-Za-z0-9_]*)/g)) if (!ALLOWED_ENV_NAMES.has(m[1]!)) add(`step ${id}: environment variable ${m[1]} may not be read`);
  lines.forEach((line, i) => {
    if (/\b(codex|claude|grok)\b/i.test(line) && !(id === 'preflight' && line === "$providerNames = @('codex', 'claude', 'grok')")) add(`step ${id}: a provider name outside the absence check: ${line}`);
    if (/SilentlyContinue/.test(line) && !/^\$hits = @\(Get-Command /.test(line)) add(`step ${id}: SilentlyContinue is allowed only for the provider absence check`);
    if (PROGRAM.test(line)) {
      if (!ALLOWED_PROGRAM_LINES.includes(line)) add(`step ${id}: program line not in the approved list: ${line}`);
      else if (lines[i + 1] !== EXIT_CHECK) add(`step ${id}: the exit status of "${line}" is not checked on the next line`);
    }
  });
}

/**
 * A-031-02: a workflow expression (`${{ }}`) may appear only at these
 * reviewed places; anywhere else (names, descriptions, scripts, labels,
 * other inputs) it is refused, so no metadata can carry unapproved
 * dynamic text.
 */
function approvedExpressionPlace(p: readonly (string | number)[]): boolean {
  const k = p.join('/');
  if (k === 'run-name') return true;
  if (k === `jobs/${JOB_ID}/if`) return true;
  if (p.length === 5 && p[0] === 'jobs' && p[1] === JOB_ID && p[2] === 'steps' && typeof p[3] === 'number' && p[4] === 'if') return true;
  if (p.length === 6 && p[0] === 'jobs' && p[1] === JOB_ID && p[2] === 'steps' && typeof p[3] === 'number' && p[4] === 'env') return true;
  if (p.length === 6 && p[0] === 'jobs' && p[1] === JOB_ID && p[2] === 'steps' && typeof p[3] === 'number' && p[4] === 'with' && p[5] === 'ref') return true;
  return false;
}

function checkExpressionPlacement(doc: YamlMap, add: (p: string) => void): void {
  const visit = (v: YamlValue, p: (string | number)[]): void => {
    if (typeof v === 'string') {
      if (v.includes('${{') && !approvedExpressionPlace(p)) add(`a workflow expression at ${p.join('.')} is not an approved place for dynamic text`);
    } else if (Array.isArray(v)) v.forEach((x, i) => visit(x, [...p, i]));
    else if (isMap(v)) for (const k of Object.keys(v)) {
      if (k.includes('${{')) add(`a workflow expression in the key ${k}`);
      visit(v[k]!, [...p, k]);
    }
  };
  visit(doc, []);
}

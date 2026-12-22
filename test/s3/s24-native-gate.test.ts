/**
 * S24: authorization separation of the S3 native suite (Assignment
 * 005B.3E, S3.4; task sections 2, 4 and 9). Evidence that the ordinary
 * regression commands cannot execute the native fixtures, and in
 * particular never the EC-3b permission-setting fixtures:
 *
 *   - the gate refuses every start that is not `npm run native:s3` with
 *     the stage's explicit confirmations bound to the running fingerprint;
 *   - a run under the Node test runner, under `npm test`, `npm run
 *     test:all` or an install hook is refused before anything runs;
 *   - case bodies refuse an authorization the gate did not issue;
 *   - no npm script other than native:s3 reaches test/native-s3, no suite
 *     glob matches it, there are no install hooks;
 *   - starting any module of test/native-s3 directly, or discovering them
 *     with `node --test`, runs nothing and creates no fixture.
 *
 * Also: the inventory covers S3-W01 to S3-W30 with the reconciled counts,
 * every native case belongs to its inventory stage, and the descriptor
 * expectations equal the strict evaluator's verdicts on synthetic SDDL of
 * the same shape. EC-2 only.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evaluateContractA } from '../../src/readiness/sddl.ts';
import { SUITES } from '../../tools/test-all/run.ts';
import { listInventory, STAGE_CASES } from '../../tools/native-s3/run.ts';
import { INVENTORY, inventoryCounts, OBLIGATIONS } from '../native-s3/inventory.ts';
import { DESCRIPTORS, syntheticSddl } from '../native-s3/support/descriptors.ts';
import { evaluateGate, type GateInput, NATIVE_COMMAND, NATIVE_SCRIPT, type NativeAuthorization, requireTier, STAGE_TIER } from '../native-s3/support/gate.ts';
import { TOKEN, USER } from './support/native-fixture-ports.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const FP = '0123456789abcdef';
const OTHER_FP = 'fedcba9876543210';
/** 005B.3F.2: the test-variant helper identity the gate sees (16-character prefix) and the stage C private-creation approval for it. */
const HP = '1111222233334444';
const C_OK = `--stage-c-private-creation-approved=${FP}:${HP}`;
/** npm's evidence of `npm run native:s3` (005B.3F.3A); only ever given to the pure gate here, never to a started process. */
const NATIVE_ENV = { npm_lifecycle_event: NATIVE_SCRIPT, npm_lifecycle_script: NATIVE_COMMAND };

function gate(argv: string[], over: Partial<GateInput> = {}) {
  return evaluateGate({ platform: 'win32', argv, env: NATIVE_ENV, fingerprint: FP, stageCPassed: () => ({ ok: true }), testHelper: { sha256Prefix: HP, pinMatches: true }, ...over });
}
function refused(argv: string[], re: RegExp, over: Partial<GateInput> = {}): void {
  const g = gate(argv, over);
  assert.equal(g.ok, false, argv.join(' '));
  assert.match((g as { reason: string }).reason, re, argv.join(' '));
}

test('gate: the Node test runner and every npm script other than native:s3 are refused, whatever the options', () => {
  const full = ['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`];
  refused(full, /never runs under the Node.js test runner/, { env: { NODE_TEST_CONTEXT: 'child-v8', npm_lifecycle_event: 'native:s3' } });
  refused(['--list'], /never runs under the Node.js test runner/, { env: { NODE_TEST_CONTEXT: 'child' } });
  for (const life of ['test', 'test:all', 'test:s3', 'test:readiness', 'verify:windows', 'install', 'postinstall', 'prepare', 'preinstall', 'diagnostics']) {
    refused(full, /runs only from "npm run native:s3"/, { env: { npm_lifecycle_event: life } });
  }
});

test('gate: stage selection, options, platform and confirmations', () => {
  refused([], /choose exactly one stage/);
  refused(['--stage', 'F'], /choose exactly one stage/);
  refused(['--stage'], /needs a value/);
  refused(['--stage', 'A', '--stage', 'A'], /given twice/);
  refused(['--stage', 'A', '--force'], /unknown option/);
  refused(['--stage', 'A', '--confirm-read-only'], /does not apply to stage A/);
  refused(['--stage', 'C', '--e2ii-approved=' + FP, `--confirm-native-run=${FP}`], /does not apply to stage C/);
  refused(['--list', '--stage', 'A'], /--list takes no other option/);
  for (const s of ['B', 'C', 'D', 'E']) refused(['--stage', s], /runs on Windows only/, { platform: 'linux' });
  refused(['--stage', 'B'], /needs --confirm-read-only/);
  refused(['--stage', 'C'], /needs --confirm-native-run/);
  refused(['--stage', 'C', '--confirm-native-run'], /needs --confirm-native-run/);
  refused(['--stage', 'C', '--confirm-native-run=yes'], /needs --confirm-native-run/);
  refused(['--stage', 'C', `--confirm-native-run=${OTHER_FP}`], /not the fingerprint of the code that is running/);
  // 005B.3F.2: stage C also needs its separate private-creation approval, bound to the fingerprint and the pinned test helper.
  refused(['--stage', 'C', `--confirm-native-run=${FP}`], /needs --stage-c-private-creation-approved/);
  refused(['--stage', 'C', `--confirm-native-run=${FP}`, '--stage-c-private-creation-approved'], /needs --stage-c-private-creation-approved/);
  refused(['--stage', 'C', `--confirm-native-run=${FP}`, `--stage-c-private-creation-approved=${FP}`], /needs --stage-c-private-creation-approved/);
  refused(['--stage', 'C', `--confirm-native-run=${FP}`, `--stage-c-private-creation-approved=${OTHER_FP}:${HP}`], /approval names another fingerprint/);
  refused(['--stage', 'C', `--confirm-native-run=${FP}`, `--stage-c-private-creation-approved=${FP}:${'2'.repeat(16)}`], /approval names another test-variant helper/);
  refused(['--stage', 'C', `--confirm-native-run=${FP}`, C_OK], /does not equal its pinned identity/, { testHelper: { sha256Prefix: HP, pinMatches: false } });
  refused(['--stage', 'C', `--confirm-native-run=${FP}`, C_OK], /does not equal its pinned identity/, { testHelper: undefined });
  refused(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`], /does not equal its pinned identity/, { testHelper: { sha256Prefix: HP, pinMatches: false } });
  refused(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`, C_OK], /--stage-c-private-creation-approved does not apply to stage D/);
  for (const s of ['A', 'B', 'E']) refused(['--stage', s, ...(s === 'B' ? ['--confirm-read-only'] : []), C_OK], new RegExp(`--stage-c-private-creation-approved does not apply to stage ${s}`));
  refused(['--stage', 'D', `--confirm-native-run=${FP}`], /needs --e2ii-approved/);
  refused(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${OTHER_FP}`], /names another fingerprint/);
  refused(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`], /latest stage C run to be a complete pass.*newer failure/, { stageCPassed: () => ({ ok: false, reason: 'newer failure' }) });
  refused(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`], /latest stage C run/, { stageCPassed: undefined });
  refused(['--stage', 'A'], /fingerprint could not be computed/, { fingerprint: 'unknown' });
  const seen: string[] = [];
  gate(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`], { stageCPassed: (f) => (seen.push(f), { ok: true }) });
  assert.deepEqual(seen, [FP], 'the stage C prerequisite is checked for the running fingerprint');
});

test('gate: the accepted forms and their tiers', () => {
  const ok = (argv: string[], tier: string, over: Partial<GateInput> = {}) => {
    const g = gate(argv, over);
    assert.equal(g.ok, true, argv.join(' '));
    assert.equal((g as { auth: NativeAuthorization }).auth.tier, tier);
  };
  ok(['--stage', 'A'], 'read-only', { platform: 'linux' });
  ok(['--stage', 'B', '--confirm-read-only'], 'ec1');
  ok(['--stage', 'C', `--confirm-native-run=${FP}`, C_OK], 'ec3a');
  const cg = gate(['--stage', 'C', `--confirm-native-run=${FP}`, C_OK]);
  assert.ok(cg.ok && !cg.list);
  assert.deepEqual({ ...cg.auth.stageCPrivateCreation }, { fingerprint: FP, testHelperSha256Prefix: HP }, 'the stage C approval is recorded on the issued authorization (gate.json)');
  const dg = gate(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`]);
  assert.ok(dg.ok && !dg.list && dg.auth.stageCPrivateCreation === undefined, 'stage D carries no stage C approval of its own');
  ok(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`, '--keep-going'], 'ec3b');
  const d = gate(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`]);
  assert.ok(d.ok && !d.list);
  assert.deepEqual(d.options, { keepGoing: false }, 'A-025-03: no run option concerns the null DACL; its absence enables nothing');
  // A-025-03: the 005B.3E exclusion flag no longer exists, and nothing can opt in to a native null DACL.
  for (const o of ['--without-null-dacl', '--with-null-dacl', '--null-dacl', '--include-null-dacl', '--allow-null-dacl']) refused(['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`, o], /unknown option/);
  ok(['--stage', 'E'], 'read-only');
  assert.deepEqual(gate(['--list'], { platform: 'linux' }), { ok: true, list: true });
  assert.deepEqual(STAGE_TIER, { A: 'read-only', B: 'ec1', C: 'ec3a', D: 'ec3b', E: 'read-only' });
});

test('case bodies refuse an authorization the gate did not issue, and one of another tier', async () => {
  const forged = Object.freeze({ stage: 'D', tier: 'ec3b', fingerprint: FP }) as unknown as NativeAuthorization;
  assert.throws(() => requireTier(forged, 'ec3b'), /without an authorization issued by the gate/);
  assert.throws(() => requireTier(undefined, 'ec3b'), /without an authorization issued by the gate/);
  const c = gate(['--stage', 'C', `--confirm-native-run=${FP}`, C_OK]);
  assert.ok(c.ok && !c.list);
  assert.throws(() => requireTier(c.auth, 'ec3b'), /tier ec3b called under ec3a/, 'an EC-3a authorization never runs an EC-3b body');
  assert.throws(() => requireTier({ ...c.auth } as NativeAuthorization, 'ec3a'), /without an authorization issued/, 'a copy is not the issued object');
  const ctx = { auth: forged, runDir: os.tmpdir(), token: 'x'.repeat(32), note: () => undefined, process: () => undefined, excluded: () => undefined, assertion: () => undefined };
  let n = 0;
  for (const cases of Object.values(STAGE_CASES)) {
    for (const k of cases) {
      await assert.rejects(k.body(ctx, null), /without an authorization issued by the gate/, k.id);
      n++;
    }
  }
  assert.equal(n, 25, 'every native case body (25 cases; W20 is an operator command, W08, W10, W14 and W15 never run) refuses before doing anything');
});

test('inventory: S3-W01 to S3-W30 exactly once, reconciled counts, every case in its stage', () => {
  assert.deepEqual(
    INVENTORY.map((r) => r.id),
    Array.from({ length: 30 }, (_, i) => `S3-W${String(i + 1).padStart(2, '0')}`),
  );
  const c = inventoryCounts();
  assert.deepEqual({ total: c.total, required: c.required, optional: c.optional, simulationOnly: c.simulationOnly, notTestable: c.notTestable }, { total: 30, required: 25, optional: 1, simulationOnly: 3, notTestable: 1 });
  assert.deepEqual(c.byStage, { A: 1, B: 1, C: 5, D: 17, E: 2, '-': 4 });
  for (const [stage, cases] of Object.entries(STAGE_CASES)) {
    for (const k of cases) {
      const row = INVENTORY.find((r) => r.id === k.id);
      assert.ok(row !== undefined, k.id);
      assert.equal(row.stage, stage, `${k.id} runs in its inventory stage`);
      assert.equal(k.stage, stage);
    }
  }
  const withCase = new Set(Object.values(STAGE_CASES).flat().map((k) => k.id));
  for (const r of INVENTORY) {
    if (r.stage === '-') assert.ok(!withCase.has(r.id), `${r.id} never runs natively`);
    else if (r.id === 'S3-W20') assert.match(r.where, /guide/, 'S3-W20 is the operator command npm.cmd run test:all');
    else assert.ok(withCase.has(r.id), `${r.id} has a native case`);
  }
  for (const r of INVENTORY.filter((x) => x.stage === 'D')) assert.equal(r.cls, 'EC-3b', `${r.id}: everything in stage D is EC-3b`);
  for (const r of INVENTORY.filter((x) => x.stage === 'C')) assert.equal(r.cls, 'EC-3a', `${r.id}: stage C sets no permission`);
  const used = new Set(INVENTORY.flatMap((r) => r.obligations.map((o) => o.split(' ')[0]!)));
  for (const k of Object.keys(OBLIGATIONS)) if (k !== 'J1' && k !== 'J2' && k !== 'J5') assert.ok(used.has(k), `obligation ${k} is carried by a row`);
  assert.match(listInventory(), /30 rows: 25 required, 1 optional, 3 simulation only, 1 not testable/);
  // 008A (4C-1, 4C-2, 4C-4): W10 and W14 are simulation-only; W11 and W12 are partly native, each with one excluded assertion.
  assert.deepEqual({ full: c.requiredFullyNative, partial: c.requiredPartlyNative, excluded: c.excludedAssertions }, { full: 23, partial: 2, excluded: 2 });
  assert.deepEqual(INVENTORY.filter((r) => (r.excludedAssertions ?? []).length > 0).map((r) => r.id), ['S3-W11', 'S3-W12']);
  assert.deepEqual(INVENTORY.filter((r) => r.requirement === 'simulation-only').map((r) => r.id), ['S3-W08', 'S3-W10', 'S3-W14']);
  assert.match(listInventory(), /23 fully native, 2 partly native; 2 assertions excluded from native execution \(4C-2, 4C-4\): S3-W11: no-user-entry .*; S3-W12: exit-after-create/);
  assert.match(listInventory(), /Not required: S3-W08, S3-W10 \(4C-1\) and S3-W14 \(4C-4\) simulation only; S3-W15 optional in the matrix and not testable within the fixture boundary .*; S3-W17 optional/);
  assert.match(listInventory(), /An excluded assertion is never native evidence/);
});

test('descriptors: the eight shapes and the strict evaluator agree on every expectation', () => {
  assert.deepEqual(DESCRIPTORS.map((d) => d.name), ['private', 'extra-users-read', 'not-protected', 'null-dacl', 'empty-dacl', 'deny-user-ea', 'owner-rights', 'no-user-entry']);
  assert.equal(DESCRIPTORS.filter((d) => d.weakened).length, 7);
  for (const d of DESCRIPTORS) {
    const r = evaluateContractA(syntheticSddl(d.name, USER), { token: TOKEN });
    assert.equal(r.outcome, d.contractA, `${d.name} contract A`);
    if (d.confidentiality !== 'not-asserted') assert.equal(r.confidentiality, d.confidentiality, `${d.name} confidentiality`);
    if (d.usability !== 'not-asserted') assert.equal(r.usability, d.usability, `${d.name} usability`);
  }
  // Null versus empty: opposite exposure, both refused.
  const nul = evaluateContractA(syntheticSddl('null-dacl', USER), { token: TOKEN });
  const empty = evaluateContractA(syntheticSddl('empty-dacl', USER), { token: TOKEN });
  assert.deepEqual([nul.confidentiality, empty.confidentiality], ['NOT_PRIVATE', 'PRIVATE']);
  assert.notEqual(empty.usability, 'USABLE');
});

test('npm scripts and suites: nothing but native:s3 reaches test/native-s3; no install hooks', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'prepublishOnly', 'pretest', 'posttest', 'pretest:all', 'posttest:all', 'pretest:s3', 'posttest:s3', 'prenative:s3']) assert.equal(pkg.scripts[hook], undefined, hook);
  for (const [name, cmd] of Object.entries(pkg.scripts)) {
    if (name === 'native:s3') assert.equal(cmd, 'node tools/native-s3/run.ts');
    else assert.doesNotMatch(cmd, /native-s3|native:s3/, name);
  }
  assert.deepEqual(
    SUITES.map((x) => x.args.at(-1)),
    ['test/m0a/*.test.ts', 'test/readiness/*.test.ts', 'test/s3/*.test.ts', 'test/ci/*.test.ts'],
    'test:all runs exactly the four *.test.ts globs (005B.3F.3E added the CI workflow static suite)',
  );
  for (const x of SUITES) assert.doesNotMatch(x.args.join(' '), /native/, x.name);
  // Every test glob is a *.test.ts glob of its own folder; test/native-s3 holds no *.test.ts file.
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(path.join(REPO, 'test', 'native-s3'));
  assert.ok(files.length >= 15);
  for (const f of files) assert.doesNotMatch(path.basename(f), /\.test\.|[-_.]test\.|^test[-.]/, f);
  // The other entry points never import the native suite.
  for (const dir of ['src', 'tools/diagnostics', 'tools/readiness', 'tools/test-all', 'test/m0a', 'test/readiness']) {
    for (const f of walk(path.join(REPO, dir)).filter((x) => x.endsWith('.ts'))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /native-s3/, path.relative(REPO, f));
  }
  // 005B.3F.3E: the CI static suite names the native suite only as forbidden text in its policy; it never imports it.
  for (const f of walk(path.join(REPO, 'test', 'ci')).filter((x) => x.endsWith('.ts'))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /(?:from|import)\s*\(?\s*['"][^'"]*native-s3/, path.relative(REPO, f));
});

function baseNames(): Set<string> {
  return new Set(fs.readdirSync(os.tmpdir()).filter((n) => /^br-s3-[A-Za-z0-9_-]{24}$/.test(n)));
}
function outputRuns(): Set<string> {
  try {
    return new Set(fs.readdirSync(path.join(REPO, 'diagnostics-output', 'native-s3')));
  } catch {
    return new Set();
  }
}
const cleanEnv = (): NodeJS.ProcessEnv => {
  const e = { ...process.env };
  delete e.NODE_TEST_CONTEXT;
  delete e.npm_lifecycle_event;
  delete e.npm_lifecycle_script;
  return e;
};

/**
 * Starts the real runner as a child. 005B.3F.3A (A-028-03): a test may
 * never hand a started runner npm's native:s3 evidence, so on EVERY host
 * (Windows included) the gate refuses before any stage, report or fixture.
 * Native Windows Regression Run 1 showed the earlier version of this test
 * relying on the platform check: on Windows stage E passed the gate and ran.
 */
function startRunner(args: string[], env: NodeJS.ProcessEnv) {
  assert.ok(!(env.npm_lifecycle_event === NATIVE_SCRIPT && env.npm_lifecycle_script === NATIVE_COMMAND), 'a test never gives a started runner the native:s3 evidence');
  return spawnSync(process.execPath, [path.join(REPO, 'tools', 'native-s3', 'run.ts'), ...args], { cwd: REPO, env, encoding: 'utf8', timeout: 60_000 });
}

test('the runner refuses under the test runner, every other script and without npm evidence; refusal exit 2, nothing created, on every host', () => {
  const before = { bases: baseNames(), runs: outputRuns() };
  const fpArgs = ['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`];
  const inherited = startRunner(fpArgs, { ...cleanEnv(), NODE_TEST_CONTEXT: 'child-v8' });
  assert.equal(inherited.status, 2);
  assert.match(inherited.stdout, /never runs under the Node.js test runner[\s\S]*Nothing was run/);
  for (const life of ['test', 'test:all', 'test:s3', 'postinstall']) {
    const r = startRunner(['--stage', 'A'], { ...cleanEnv(), npm_lifecycle_event: life });
    assert.equal(r.status, 2, life);
    assert.match(r.stdout, /runs only from "npm run native:s3"/);
  }
  // Every stage, the read-only A and E included, with every confirmation it takes: refused for missing npm evidence, not for the platform.
  const all: string[][] = [
    ['--stage', 'A'],
    ['--stage', 'B', '--confirm-read-only'],
    ['--stage', 'C', `--confirm-native-run=${FP}`, `--stage-c-private-creation-approved=${FP}:${HP}`],
    fpArgs,
    ['--stage', 'E'],
  ];
  for (const args of all) {
    for (const env of [cleanEnv(), { ...cleanEnv(), npm_lifecycle_event: NATIVE_SCRIPT }, { ...cleanEnv(), npm_lifecycle_script: NATIVE_COMMAND }, { ...cleanEnv(), npm_lifecycle_event: NATIVE_SCRIPT, npm_lifecycle_script: 'node tools/native-s3/run.ts --stage E' }]) {
      const r = startRunner(args, env);
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout.slice(0, 200)}`);
      assert.match(r.stdout, /^Refused: the native suite runs only from "npm run native:s3"[\s\S]*Nothing was run/, args.join(' '));
      assert.doesNotMatch(r.stdout, /Boardroom S3 native suite, stage|Reports:/, 'no stage started, no report written');
    }
  }
  const list = startRunner(['--list'], cleanEnv());
  assert.equal(list.status, 0);
  assert.match(list.stdout, /S3-W30[\s\S]*30 rows: 25 required/);
  assert.deepEqual(baseNames(), before.bases, 'no fixture base was created');
  assert.deepEqual(outputRuns(), before.runs, 'no run folder (evidence report) was created');
});

test('A-028-03 only s24 starts the native runner, and only through startRunner; no test or script hands it the native:s3 evidence', () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const starters: string[] = [];
  for (const f of walk(path.join(REPO, 'test')).concat(walk(path.join(REPO, 'tools'))).filter((x) => x.endsWith('.ts'))) {
    const rel = path.relative(REPO, f).split(path.sep).join('/');
    const text = fs.readFileSync(f, 'utf8');
    if (rel.startsWith('test/native-s3/') || rel === 'tools/native-s3/run.ts') continue;
    if (/\b(spawn|spawnSync|execFile|execFileSync|fork)\([^;]{0,200}(?:'native-s3',\s*'run\.ts'|native-s3\/run\.ts)/.test(text)) starters.push(rel);
    // npm's script evidence appears only in pure gate evaluations: never in a file that starts a process (s24 hands it only to evaluateGate, never to startRunner).
    if (rel !== 'test/s3/s24-native-gate.test.ts' && /npm_lifecycle_script|NATIVE_COMMAND/.test(text)) assert.doesNotMatch(text, /\b(spawn|spawnSync|exec|execFile|execSync|execFileSync|fork)\(/, `${rel}: holds npm's native:s3 evidence and starts a process`);
  }
  assert.deepEqual(starters, ['test/s3/s24-native-gate.test.ts'], 'the only test that starts the runner is this file');
  const src = fs.readFileSync(path.join(REPO, 'test', 's3', 's24-native-gate.test.ts'), 'utf8');
  assert.equal((src.match(/spawnSync\(process\.execPath, \[path\.join\(REPO, 'tools', 'native-s3', 'run\.ts'\)/g) ?? []).length, 1, 'one start site, inside startRunner');
});

test('every module of test/native-s3 started directly, or discovered by node --test, runs nothing and creates nothing', () => {
  const before = { bases: baseNames(), runs: outputRuns() };
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const mods = walk(path.join(REPO, 'test', 'native-s3')).filter((f) => f.endsWith('.ts'));
  for (const m of mods) {
    const r = spawnSync(process.execPath, [m], { cwd: REPO, env: cleanEnv(), encoding: 'utf8', timeout: 60_000 });
    if (path.basename(m) === 'writer-child.ts') {
      assert.equal(r.status, 9, 'the test-owned child refuses on its own');
      assert.match(r.stdout, process.platform === 'win32' ? /refused/ : /"refused":"windows only"/);
    } else {
      assert.equal(r.status, 0, `${path.relative(REPO, m)}: ${r.stderr.slice(0, 300)}`);
      assert.equal(r.stdout, '', `${path.relative(REPO, m)} prints nothing on import`);
    }
  }
  // Discovery: node --test over the whole folder (Node's default patterns include **/test/**/*.ts).
  const d = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', 'test/native-s3/**/*.ts'], { cwd: REPO, env: cleanEnv(), encoding: 'utf8', timeout: 120_000 });
  const pass = /# pass (\d+)/.exec(d.stdout);
  const fail = /# fail (\d+)/.exec(d.stdout);
  assert.ok(pass !== null && fail !== null, d.stdout.slice(-500));
  assert.equal(Number(fail[1]), 1, 'only the test-owned child, which refuses (exit 9) under the test runner');
  assert.match(d.stdout, /never under the test runner|windows only/);
  assert.deepEqual(baseNames(), before.bases, 'no fixture base was created');
  assert.deepEqual(outputRuns(), before.runs, 'no run folder was created');
});

/** IN-90 to IN-93 (Assignment 016D-1): cloud rehearsal and gate of the offline Windows check. Never Windows evidence. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { runSuite } from '../../tools/native-attempts/run.ts';
import { COMMAND, INVESTIGATION_SUITE, OUTPUT_ROOT, SCRIPT } from '../../tools/native-investigation/run.ts';
import { rehearsal, type RehearsalOptions } from '../attempts/native-sim/parts.ts';
import { evaluateGate, type GateInput } from '../native-attempts/support/gate.ts';
import type { SuiteReport } from '../native-attempts/support/report.ts';
import { AREAS, CASES } from '../native-investigation/inventory.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';

const SKIP = process.platform === 'win32' ? 'cloud rehearsal' : false;
const failed = (r: SuiteReport): string[] => r.cases.flatMap((c) => c.assertions.filter((a) => a.status === 'failed').map((a) => a.id));
const why = (r: SuiteReport): string => JSON.stringify([r.completionReasons, r.stop, r.cases.map((c) => [c.id, c.outcome, c.bodyError, c.detail]), r.cases.flatMap((c) => c.assertions.filter((a) => a.status !== 'observed'))], null, 1);

async function session(o: RehearsalOptions = {}, only?: string[]): Promise<{ report: SuiteReport; left: string[]; shared: string }> {
  const s = rehearsal(o);
  const report = await runSuite(s.parts, { fingerprint: 'f'.repeat(16), log: () => undefined, ...(only !== undefined ? { only } : {}) }, INVESTIGATION_SUITE);
  const dir = path.join(s.parts.outputRoot, fs.readdirSync(s.parts.outputRoot)[0]!);
  return { report, left: fs.readdirSync(s.local), shared: fs.readFileSync(path.join(dir, 'report.md'), 'utf8') };
}

test('IN-90 the whole session decides every claim, leaves nothing and is labelled as simulated', { skip: SKIP }, async () => {
  assert.deepEqual(Object.keys(INVESTIGATION_SUITE.bodies).sort(), CASES.map((c) => c.id));
  const ids = CASES.flatMap((c) => c.claims.map((k) => k.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const n of Object.keys(AREAS)) assert.ok(CASES.some((c) => c.claims.some((k) => k.area === Number(n))));
  const { report, left, shared } = await session();
  assert.deepEqual([report.exitCode, report.completion], [0, 'PASS'], why(report));
  assert.deepEqual(report.cases.flatMap((c) => c.assertions.filter((a) => a.status !== 'observed').map((a) => a.id)).filter((x) => x !== 'other-address'), []);
  assert.deepEqual(left, []);
  assert.match(shared, /^# Investigations, offline Windows check before X1: PASS/);
  assert.match(shared, /SIMULATED \(cloud rehearsal\)\. This is not Windows evidence/);
  // Shareable: no path, account, address, secret or mark.
  assert.doesNotMatch(shared, /S-1-5-21|\/tmp\/|br-ready-|127\.0\.0\.1:\d|Bearer|BR-READER-/);
});

test('IN-91 a program that is not proven to run in the job is a failed safety claim and ends the session', { skip: SKIP }, async () => {
  const { report } = await session({ tamper: (p) => ({ ...p, launcherVariant: 'production' }) }, ['XI-02', 'XI-05']);
  assert.deepEqual(failed(report), ['stop-ends']);
  assert.equal(report.exitCode, 1, why(report));
  assert.equal(report.cases[1]!.evidence, 'not-run');
});

test('IN-92 the gate opens only for this script, this code and this helper on Windows', () => {
  const [FP, HELPER] = ['0123456789abcdef', 'fedcba9876543210'];
  const ok: GateInput = {
    platform: 'win32', argv: ['--run', `--confirm=${FP}:${HELPER}`], env: { npm_lifecycle_event: SCRIPT, npm_lifecycle_script: COMMAND }, fingerprint: FP, nodeVersion: '24.20.0',
    binaries: { testVariantHelper: HELPER, pinsMatch: { productionHelper: true, testVariantHelper: true, launcher: true } },
  };
  const g = (c: Partial<GateInput> = {}): boolean => evaluateGate({ ...ok, ...c }, SCRIPT, COMMAND).ok;
  assert.ok(g());
  assert.equal(evaluateGate(ok).ok, false, 'its evidence does not open the attempt suite');
  assert.equal(evaluateGate(ok, 'native:projects', 'node tools/native-projects/run.ts').ok, false);
  for (const c of [{ env: {} }, { platform: 'linux' as const }, { argv: ['--run'] }, { argv: ['--run', `--confirm=${HELPER}:${HELPER}`] }, { argv: [...ok.argv, '--keep'] }, { env: { ...ok.env, NODE_TEST_CONTEXT: 'child' } }]) assert.equal(g(c), false);
  const scripts = (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
  assert.deepEqual(Object.entries(scripts).filter(([k, v]) => /native-investigation|native:investigation/.test(k + v)), [[SCRIPT, COMMAND]]);
  assert.ok(OUTPUT_ROOT.startsWith('diagnostics-output'));
});

test('IN-93 the check starts only the simulated program, names no real location and has no removal, permission or provider call', () => {
  const own = ['test/native-investigation/cases.ts', 'test/native-investigation/inventory.ts', 'tools/native-investigation/run.ts'];
  assert.deepEqual(fs.readdirSync(path.join(REPO_ROOT, 'test', 'native-investigation')).sort(), ['cases.ts', 'inventory.ts']);
  for (const f of own) {
    const s = readSourceText(path.join(REPO_ROOT, ...f.split('/')));
    assert.doesNotMatch(s, /recursive: true|rmSync|unlinkSync|chmod|chown|icacls|takeown|Set-Acl|taskkill|os\.homedir|BoardroomRuntime|C:\\\\|child_process|approved-provider|claude\.exe/, f);
    assert.deepEqual([...s.matchAll(/src\/live\/([a-z-]+)\.ts'/g)].map((m) => m[1]).filter((m) => m !== 'investigation-arguments' && m !== 'output-watch'), [], f);
  }
});

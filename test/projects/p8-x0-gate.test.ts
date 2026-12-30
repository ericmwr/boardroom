/** PJ-48 (Assignment 016C): start condition and separation of the Windows check X0. This file starts no process (A-028-03). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { COMMAND, OUTPUT_ROOT, SCRIPT, scopeOf } from '../../tools/native-projects/run.ts';
import { evaluateGate, type GateInput } from '../native-attempts/support/gate.ts';
import { CASES } from '../native-projects/inventory.ts';
import { REPO_ROOT } from '../readiness/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';

const FP = '0123456789abcdef';
const HELPER = 'fedcba9876543210';
const ok: GateInput = {
  platform: 'win32',
  argv: ['--run', `--confirm=${FP}:${HELPER}`],
  env: { npm_lifecycle_event: SCRIPT, npm_lifecycle_script: COMMAND },
  fingerprint: FP,
  nodeVersion: '24.20.0',
  binaries: { testVariantHelper: HELPER, pinsMatch: { productionHelper: true, testVariantHelper: true, launcher: true } },
};

test('PJ-48 the gate opens only for this script, this code and this helper on Windows; the script exists once and in no other command', () => {
  const g = (c: Partial<GateInput> = {}): boolean => evaluateGate({ ...ok, ...c }, SCRIPT, COMMAND).ok;
  assert.ok(g());
  assert.equal(evaluateGate(ok).ok, false, 'its evidence does not open the attempt suite');
  for (const c of [{ env: {} }, { env: { npm_lifecycle_event: 'native:attempts', npm_lifecycle_script: 'node tools/native-attempts/run.ts' } }, { platform: 'linux' as const }, { argv: ['--run'] }, { argv: ['--run', `--confirm=${HELPER}:${HELPER}`] }, { argv: [...ok.argv, '--keep'] }, { env: { ...ok.env, NODE_TEST_CONTEXT: 'child' } }]) assert.equal(g(c), false);
  const scripts = (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
  assert.deepEqual(Object.entries(scripts).filter(([k, v]) => /native-projects|native:projects/.test(k + v)), [[SCRIPT, COMMAND]]);
  assert.ok(OUTPUT_ROOT.startsWith('diagnostics-output'));
});

test('PJ-49 the suite has no recursive removal, permission or ownership call, names no real location, and changes an attribute only on its own marked file', () => {
  const files = (dir: string): string[] => fs.readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const own = [...files('test/native-projects'), ...files('tools/native-projects')];
  assert.ok(own.length >= 8);
  for (const f of own) {
    const s = readSourceText(path.join(REPO_ROOT, f));
    assert.doesNotMatch(s, /recursive: true|rmSync|chmod|chown|icacls|takeown|Set-Acl|taskkill|os\.homedir|BoardroomRuntime|C:\\\\|createTestVariantHelperLauncher|createProductionHelperLauncher/, f);
    assert.doesNotMatch(f, /\.test\.ts$/);
    assert.equal(/attrib\.exe'/.test(s), f === 'test/native-projects/support/native-world.ts', f);
    assert.doesNotMatch(s, /src\/live/, f);
  }
  // Only the storage claims of privacy and confinement stop the session.
  assert.deepEqual(CASES.flatMap((c) => c.claims.filter((k) => k.safety === true).map((k) => k.id)), ['secret-withheld', 'source-unchanged', 'junction-left-out', 'protected-place', 'folder-exchanged', 'folder-linked-late', 'storage-private', 'separate-projects', 'foreign-entry', 'source-kept']);
});

test('PJ-55 the partial session has its own confirmation: neither opens the other, and no other case can run alone', () => {
  const opens = (argv: string[]): 'whole' | 'single' | false => {
    const s = scopeOf(argv);
    return s !== null && evaluateGate({ ...ok, argv: s.argv }, SCRIPT, COMMAND).ok && (s.single ? 'single' : 'whole');
  };
  const c = `--confirm=${FP}:${HELPER}`;
  assert.equal(opens(['--run', c]), 'whole');
  assert.equal(opens(['--run', '--case=XP-06', `${c}:XP-06`]), 'single');
  assert.equal(opens(['--preview', '--case=XP-06']), 'single');
  for (const argv of [['--run', `${c}:XP-06`], ['--run', '--case=XP-06', c], ['--run', '--case=XP-06'], ['--run', '--case=XP-05', `${c}:XP-05`], ['--run', c, '--case=XP-06'], ['--run', '--case=XP-06', `${c}:XP-06`, '--keep'], ['--run', '--case=XP-06', `--confirm=${HELPER}:${HELPER}:XP-06`], ['--preview', '--case=XP-06', c], ['--list', '--case=XP-06']]) assert.equal(opens(argv), false, argv.join(' '));
});

/**
 * s41 (Assignment 005B.3F.4D): the real W10 recovery diagnostic command,
 * started as a child of the test without npm's evidence of its script,
 * refuses before it inspects anything, on every host (also Windows).
 *
 * The child's environment has every npm_* variable and the test runner's
 * context removed, so the gate refuses; the arguments name a simulated
 * evidence folder that does not exist on any host. Nothing is read, listed
 * or written by the child.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { EXIT } from '../../tools/recovery-w10/diagnostic.ts';
import { HISTORICAL } from '../../tools/recovery-w10/expectations.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');

test('s41 the recovery command refuses without npm evidence (and under the test runner), exit 2, nothing inspected', () => {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toLowerCase().startsWith('npm_') && k !== 'NODE_TEST_CONTEXT'));
  const args = [path.join(REPO, 'tools', 'recovery-w10', 'run.ts'), `--evidence=Q:\\br-sim-nowhere\\${HISTORICAL.runFolder}`, '--confirm-read-only=0123456789abcdef', `--authorize-base-listing=0123456789abcdef:${HISTORICAL.runFolder}`];
  for (const env of [clean, { ...clean, NODE_TEST_CONTEXT: 'child-v8' }]) {
    const r = spawnSync(process.execPath, args, { cwd: REPO, env, encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, EXIT.REFUSED, r.stdout + r.stderr);
    assert.match(r.stdout, /^Refused: .*\nNothing was inspected\.\n$/);
    assert.doesNotMatch(r.stdout, /R1-|Completion/);
  }
  const usage = spawnSync(process.execPath, [args[0]!], { cwd: REPO, env: clean, encoding: 'utf8', timeout: 60_000 });
  assert.equal(usage.status, EXIT.REFUSED);
  assert.match(usage.stdout, /read-only/);
});

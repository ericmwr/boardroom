/** AT-52: the Windows attempt verification suite started here (Assignment 010D). Apart from the gate tests: no file that holds npm's start evidence may start a process (A-028-03). */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { listText } from '../../tools/native-attempts/run.ts';
import { CASES } from '../native-attempts/inventory.ts';
import { nativePlatform } from '../native-attempts/support/native-platform.ts';
import { REPO_ROOT } from '../readiness/helpers.ts';

test('AT-52: here the command refuses and runs nothing; --list only prints', () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_|^NODE_TEST_CONTEXT$/.test(k)));
  const run = (args: string[]) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'tools', 'native-attempts', 'run.ts'), ...args], { env, encoding: 'utf8' });
  const r = run(['--preview']);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /Refused: .*Nothing was run/);
  const l = run(['--list']);
  assert.equal(l.status, 0);
  assert.equal(l.stdout, listText());
  for (const c of CASES) for (const k of c.claims) assert.ok(l.stdout.includes(k.id));
  const child = spawnSync(process.execPath, [path.join(REPO_ROOT, 'test', 'native-attempts', 'children', 'crash-child.ts'), '{}'], { env, encoding: 'utf8' });
  assert.equal(child.status, 9);
  if (process.platform !== 'win32') assert.throws(() => nativePlatform({ workRoot: 'C:\\x', env: {}, lockDigest: '', above: [] }), /Windows only/);
});

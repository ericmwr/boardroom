/**
 * S3.1 implementation boundaries (Assignment 005B.3B, sections 4, 5 and 10
 * of the assignment; S3-L41 aggregate participation). Static checks of the
 * new production sources: no file-system access, no process start, no
 * real journal location, no new dependency, readiness tool unchanged.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SUITES } from '../../tools/test-all/run.ts';
import { READINESS_ASSIGNMENT_ID, READINESS_TOOL_VERSION } from '../../tools/readiness/report.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(REPO, 'src', 'workroot');
const sources = fs.readdirSync(SRC).filter((f) => f.endsWith('.ts')).map((f) => ({ f, text: fs.readFileSync(path.join(SRC, f), 'utf8') }));

test('S3.1 boundaries: the journal, replay and creation logic never touches the file system or starts a process', () => {
  assert.deepEqual(sources.map((s) => s.f).sort(), ['creation.ts', 'helper-native.ts', 'helper-protocol.ts', 'journal-schema.ts', 'journal.ts', 'readiness-view.ts', 'replay.ts', 'writer-lock.ts']);
  for (const { f, text } of sources) {
    if (f === 'helper-native.ts') continue; // 005B.3C: the one module that verifies and starts the helper (next test)
    const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    // 005B.3C: helper-protocol.ts evaluates the helper's SDDL with the pure S2 parser (src/readiness/sddl.ts, no imports).
    for (const i of imports) assert.ok(i.startsWith('./') || ['node:crypto', 'node:net'].includes(i) || (f === 'helper-protocol.ts' && i === '../readiness/sddl.ts'), `${f} imports only pure modules (got ${i})`);
    assert.doesNotMatch(text, /node:fs|child_process|LOCALAPPDATA|process\.env|execPath/, `${f}: no file system, process start or environment`);
  }
  assert.deepEqual([...fs.readFileSync(path.join(REPO, 'src', 'readiness', 'sddl.ts'), 'utf8').matchAll(/^import /gm)], [], 'sddl.ts is pure');
  // node:net only in the Linux test lock (abstract namespace: no file is created).
  assert.deepEqual(sources.filter((s) => s.text.includes("'node:net'")).map((s) => s.f), ['writer-lock.ts']);
  // Only helper-native.ts may read files or start processes, and nothing in src/workroot imports it (no CLI or readiness wiring in S3.2).
  assert.deepEqual(sources.filter((s) => /node:fs|child_process/.test(s.text)).map((s) => s.f), ['helper-native.ts']);
  assert.deepEqual(sources.filter((s) => s.f !== 'helper-native.ts' && /from '[^']*helper-native/.test(s.text)).map((s) => s.f), []);
});

test('S3.2 boundaries: helper-native.ts verifies and starts the helper only; no shell, no PATH, no environment beyond the minimum', () => {
  const text = sources.find((s) => s.f === 'helper-native.ts')!.text;
  const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]!).sort();
  assert.deepEqual(imports, ['../readiness/work-root.ts', './helper-protocol.ts', 'node:child_process', 'node:crypto', 'node:fs', 'node:path', 'node:url']);
  assert.doesNotMatch(text, /shell:\s*true|execSync|execFile|\bexec\(|spawnSync|LOCALAPPDATA|process\.env|writeFile|mkdir|rmSync|unlink|rename|chmod/);
  assert.equal((text.match(/fs\.\w+/g) ?? []).sort().join(','), 'fs.Stats,fs.lstatSync,fs.readFileSync', 'reads only');
  for (const dir of ['src', 'tools']) {
    for (const f of fs.readdirSync(path.join(REPO, dir), { recursive: true }) as string[]) {
      if (!f.endsWith('.ts') || f.endsWith('helper-native.ts')) continue;
      assert.doesNotMatch(fs.readFileSync(path.join(REPO, dir, f), 'utf8'), /from '[^']*helper-native/, `${dir}/${f}: the wrapper is not wired into any command (S3.3/S4)`);
    }
  }
});

test('S3.1 boundaries: no new dependency; readiness tool, report schema and CLI unchanged', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies: Record<string, string> };
  assert.equal(pkg.dependencies, undefined);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), ['@types/node', 'typescript']);
  assert.equal(READINESS_TOOL_VERSION, '0.3.1');
  assert.equal(READINESS_ASSIGNMENT_ID, '005B.2C');
  for (const dir of ['src/readiness', 'tools/readiness', 'src/m0']) {
    for (const f of fs.readdirSync(path.join(REPO, dir))) assert.doesNotMatch(fs.readFileSync(path.join(REPO, dir, f), 'utf8'), /workroot\//, `${dir}/${f} does not use the S3 modules (integration is 005B.3D)`);
  }
});

test('S3-L41 the S3 suite participates in npm run test:all', () => {
  assert.ok(SUITES.some((s) => s.args.includes('test/s3/*.test.ts')));
});

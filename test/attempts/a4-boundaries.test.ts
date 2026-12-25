/** Assignment 010B: what the attempt code may use, and who may use it (source inspection, every host). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SUITES } from '../../tools/test-all/run.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { toRepoPath } from '../s3/support/repo-paths.ts';
import { readSourceText } from '../s3/support/source-text.ts';

const sources = (dir: string): string[] =>
  fs
    .readdirSync(path.join(REPO_ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `${dir}/${toRepoPath(f)}`)
    .sort();
const text = (f: string): string => readSourceText(path.join(REPO_ROOT, ...f.split('/')));
const imports = (f: string): string[] => [...text(f).matchAll(/from '([^']+)'/g)].map((m) => m[1]!);

test('AT-40 attempt code has no recursive, attribute, permission, rename or process call', () => {
  assert.deepEqual(sources('src/attempts'), ['src/attempts/attempt-folders.ts', 'src/attempts/inventory.ts', 'src/attempts/root.ts']);
  for (const f of sources('src/attempts')) {
    const code = text(f).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /recursive\s*:|\brmSync|\brm\(|chmod|chown|utimes|rename|copyFile|writeFile|child_process|process\.env|setTimeout|setInterval/, f);
  }
  const fsCalls = [...text('src/attempts/root.ts').matchAll(/\bfs\.([a-z]+Sync)\(/g)].map((m) => m[1]);
  assert.deepEqual(fsCalls.sort(), ['lstatSync', 'mkdirSync', 'readdirSync', 'rmdirSync', 'unlinkSync']);
  assert.doesNotMatch(text('src/attempts/inventory.ts') + text('src/attempts/attempt-folders.ts'), /from 'node:fs'/, 'only root.ts reaches the file system');
});

test('AT-41 it reads the work root through readiness only; nothing reaches a writer, a helper or home initialization', () => {
  const used = new Set(sources('src/attempts').flatMap(imports).filter((i) => i.includes('/workroot/')).map((i) => path.posix.basename(i)));
  assert.deepEqual([...used].sort(), ['file-identity.ts', 'journal-schema.ts', 'writer-lock.ts']);
  assert.match(text('src/attempts/root.ts'), /import type \{ Presence \} from '..\/workroot\/writer-lock.ts'/);
  assert.match(text('src/attempts/root.ts'), /import \{ homePath, providersRootLocation \} from '..\/readiness\/homes.ts'/);
});

test('AT-42 the harness does not depend on it, and no application, server or tool uses it yet (011A)', () => {
  for (const dir of ['src/m0', 'src/app', 'src/server', 'src/readiness', 'src/workroot', 'tools']) {
    for (const f of sources(dir)) assert.ok(!imports(f).some((i) => /(^|\/)attempts\//.test(i)), f);
  }
});

test('AT-43 the suite is part of npm run test:all', () => {
  assert.ok(SUITES.some((s) => s.args.includes('test/attempts/*.test.ts')));
});

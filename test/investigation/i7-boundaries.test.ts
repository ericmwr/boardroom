/** IN-80 to IN-82 (Assignment 016D-1): what the new parts can not do, read from their source. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';
import { toRepoPath } from '../s3/support/repo-paths.ts';

const files = (dir: string): string[] => (fs.readdirSync(path.join(REPO_ROOT, dir), { recursive: true }) as string[]).map((f) => `${dir}/${toRepoPath(f)}`).filter((f) => /\.(?:ts|tsx)$/.test(f));
const source = (f: string): string => readSourceText(path.join(REPO_ROOT, ...f.split('/')));
const imports = (f: string): string[] => [...source(f).matchAll(/(?:from|import\()\s*'([^']+)'/g)].map((m) => (m[1]!.startsWith('.') ? path.posix.join(path.posix.dirname(f), m[1]!) : m[1]!));

test('IN-80 src/investigation cannot start a program, read or write a file or open a connection (SEC-2)', () => {
  const list = files('src/investigation');
  assert.ok(list.length >= 8);
  for (const f of list) {
    for (const i of imports(f)) {
      assert.ok(!/^node:(?!crypto$|http$|net$)/.test(i), `${f} imports ${i}`);
      assert.ok(!i.startsWith('src/live/') && !i.startsWith('src/server/') && !/src\/projects\/(?:source|host|storage|windows-lister|service)/.test(i), `${f} imports ${i}`);
    }
    if (f !== 'src/investigation/reader.ts') assert.ok(!imports(f).includes('node:http'), f);
    assert.doesNotMatch(source(f), /child_process|process\.env|fetch\(|http\.request|http\.get\(|net\.connect|console\.|\beval\(/, f);
  }
  const reader = source('src/investigation/reader.ts');
  assert.deepEqual([...new Set([...reader.matchAll(/\bhttp\.([a-zA-Z]+)\(/g)].map((m) => m[1]))], ['createServer']);
  assert.deepEqual([...reader.matchAll(/host: '([^']+)'/g)].map((m) => m[1]), ['127.0.0.1']);
  assert.match(reader, /import type \{ AddressInfo \} from 'node:net'/);
});

test('IN-81 the application cannot start an investigation: only the prepared experiment and its tests reach the launcher', () => {
  const users = [...files('src'), ...files('tools'), ...files('web/src')].filter((f) => imports(f).some((i) => /src\/investigation\/(?:runner|reader)|src\/live\/investigation-adapter/.test(i)));
  assert.deepEqual(users.sort(), ['src/investigation/runner.ts', 'src/live/investigation-adapter.ts', 'tools/investigation-x1/run.ts']);
  assert.ok(files('src/server').every((f) => !imports(f).some((i) => i.startsWith('src/investigation/'))));
  // No option, variable or button can switch it on.
  for (const f of ['src/live/investigation-policy.ts', 'src/live/investigation-adapter.ts', 'tools/investigation-x1/run.ts']) assert.doesNotMatch(source(f), /process\.env/, f);
  // One value, for X1 with Claude; nothing else in the product or the tools supplies one.
  assert.equal(source('src/live/investigation-policy.ts').match(/decidedOn: '/g)?.length, 1);
  assert.deepEqual([...files('src'), ...files('tools')].filter((f) => /markerSearches: 1|experiment: 'X1',/.test(source(f))), ['src/live/investigation-policy.ts']);
});

test('IN-82 the secret is never on a command line, in a log, a row or a message', () => {
  assert.doesNotMatch(source('src/live/investigation-arguments.ts'), /q\.secret|\bsecret:/);
  assert.deepEqual([...source('src/live/investigation-adapter.ts').matchAll(/q\.secret/g)].length, 2, 'the variable and the redaction');
  assert.doesNotMatch(source('src/investigation/records.ts'), /\bsecret:/);
});

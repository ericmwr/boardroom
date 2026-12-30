/**
 * S3 implementation boundaries (Assignment 005B.3B, sections 4, 5 and 10
 * of the assignment; S3-L41 aggregate participation; updated by 005B.3D
 * for S3.3). Static checks: the pure modules stay pure; file access only
 * in the helper wrapper, the journal store and the creation integration;
 * no environment read; since 009B the integration, the store and the helper
 * wrapper are composed in production.ts only, which only `npm run workroot`
 * uses; readiness stays read-only; no new dependency.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SUITES } from '../../tools/test-all/run.ts';
import { toRepoPath } from './support/repo-paths.ts';
import { READINESS_ASSIGNMENT_ID, READINESS_SCHEMA_VERSION, READINESS_TOOL_VERSION } from '../../tools/readiness/report.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(REPO, 'src', 'workroot');
const sources = fs.readdirSync(SRC).filter((f) => f.endsWith('.ts')).map((f) => ({ f, text: fs.readFileSync(path.join(SRC, f), 'utf8') }));

const PURE = ['creation.ts', 'helper-protocol.ts', 'journal-schema.ts', 'journal.ts', 'opened-file.ts', 'readiness-view.ts', 'replay.ts'];

test('S3.1 boundaries (updated 005B.3D): the journal, replay and creation logic never touches the file system or starts a process', () => {
  assert.deepEqual(sources.map((s) => s.f).sort(), [...PURE, 'app-folder.ts', 'production.ts', 'file-identity.ts', 'helper-native.ts', 'integration.ts', 'journal-file.ts', 'journal-location.ts', 'writer-lock.ts'].sort());
  for (const { f, text } of sources.filter((s) => PURE.includes(s.f))) {
    const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    // 005B.3C: helper-protocol.ts evaluates the helper's SDDL with the pure S2 parser (src/readiness/sddl.ts, no imports).
    for (const i of imports) assert.ok(i.startsWith('./') || i === 'node:crypto' || (f === 'helper-protocol.ts' && i === '../readiness/sddl.ts'), `${f} imports only pure modules (got ${i})`);
    assert.doesNotMatch(text, /node:fs|node:net|child_process|LOCALAPPDATA|process\.env|execPath/, `${f}: no file system, process start or environment`);
  }
  assert.deepEqual([...fs.readFileSync(path.join(REPO, 'src', 'readiness', 'sddl.ts'), 'utf8').matchAll(/^import /gm)], [], 'sddl.ts is pure');
  // node:net only in the writer lock (Linux abstract socket for tests; Windows named pipe, 005B.3D).
  assert.deepEqual(sources.filter((s) => s.text.includes("'node:net'")).map((s) => s.f), ['writer-lock.ts']);
  // File access: the helper wrapper (reads, starts the helper), the journal store, the integration's two writes; file-identity takes types only.
  assert.deepEqual(sources.filter((s) => /^import (?!type )[^;]*from 'node:fs'|child_process/m.test(s.text)).map((s) => s.f).sort(), ['helper-native.ts', 'integration.ts', 'journal-file.ts', 'production.ts']);
  // production.ts reads metadata only (009B): every write stays in the store, the integration and the helper.
  assert.equal((sources.find((s) => s.f === 'production.ts')!.text.match(/\bfs\.\w+/g) ?? []).sort().join(','), 'fs.lstatSync,fs.readdirSync,fs.realpathSync');
  assert.match(sources.find((s) => s.f === 'file-identity.ts')!.text, /import type fs from 'node:fs'/);
  // Nothing reads the real environment: the journal location takes injected values (a getter), never process.env.
  for (const { f, text } of sources) assert.doesNotMatch(text, /process\.env/, f);
  // 009B (S4): one production composition, one command.
  const WRITER = /from '[^']*\/(integration|journal-file|helper-native|app-folder)\.ts'/;
  const importers: Record<string, string[]> = { writer: [], production: [] };
  for (const dir of ['src', 'tools']) {
    for (const f of fs.readdirSync(path.join(REPO, dir), { recursive: true }) as string[]) {
      if (!f.endsWith('.ts')) continue;
      const code = fs.readFileSync(path.join(REPO, dir, f), 'utf8').replace(/^import type .*$/gm, '');
      if (WRITER.test(code)) importers.writer!.push(`${dir}/${toRepoPath(f)}`);
      if (/from '[^']*\/production\.ts'/.test(code)) importers.production!.push(`${dir}/${toRepoPath(f)}`);
    }
  }
  // 010D: the Windows attempt suite starts the pinned test variant (private descriptor, no fault) for its fixture folders; AT-53 pins that call.
  assert.deepEqual(importers, { writer: ['src/workroot/production.ts', 'tools/native-attempts/run.ts'], production: ['tools/workroot/run.ts'] });
});

test('S3.3 boundaries: readiness is read-only and never takes the lock, starts a process or writes', () => {
  for (const f of ['journal-evidence.ts', 'work-root.ts', 'assess.ts', 'fs-guard.ts', 'creation-rights.ts']) {
    const text = fs.readFileSync(path.join(REPO, 'src', 'readiness', f), 'utf8');
    assert.doesNotMatch(text, /mkdirSync|writeFileSync|appendFileSync|writeSync|renameSync|unlinkSync|rmSync|rmdirSync|chmodSync|O_CREAT|O_APPEND|O_WRONLY|O_RDWR|tryAcquire|child_process|spawn\(/, `${f}: read-only`);
    assert.doesNotMatch(text, /journal-file|helper-native|integration\.ts|app-folder|production\.ts|runWorkRootTransaction/, `${f}: no writer, store, helper or creation`);
  }
});

test('S3.2 boundaries: helper-native.ts verifies and starts the helper only; no shell, no PATH, no environment beyond the minimum', () => {
  const text = sources.find((s) => s.f === 'helper-native.ts')!.text;
  const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]!).sort();
  assert.deepEqual(imports, ['../readiness/work-root.ts', './helper-protocol.ts', 'node:child_process', 'node:crypto', 'node:fs', 'node:path', 'node:url']);
  assert.doesNotMatch(text, /shell:\s*true|execSync|execFile|\bexec\(|spawnSync|process\.env|writeFile|mkdir|rmSync|unlink|rename|chmod/);
  // 005B.3F.2 (design R): LOCALAPPDATA is read only from the environment record the caller supplies, and only
  // in the test-variant branch of buildHelperSpawn; the production branch passes SystemRoot alone.
  const spawn = text.slice(text.indexOf('export function buildHelperSpawn('), text.indexOf('const argv0 ='));
  const prodBranch = spawn.slice(spawn.indexOf("if (helper.variant === 'production') {"), spawn.indexOf('} else {'));
  assert.ok(prodBranch.length > 0 && !/LOCALAPPDATA|localOf|childEnv\./.test(prodBranch), 'the production branch adds nothing to the environment');
  assert.equal((text.match(/childEnv\.LOCALAPPDATA/g) ?? []).length, 1);
  assert.ok(spawn.indexOf('childEnv.LOCALAPPDATA') > spawn.indexOf('} else {'), 'LOCALAPPDATA reaches only the test variant');
  for (const line of text.split('\n').filter((l) => l.includes('LOCALAPPDATA'))) assert.match(line, /^\s*(\*|\/\/|\/\*\*)|x\.toUpperCase\(\) === 'LOCALAPPDATA'|childEnv\.LOCALAPPDATA = local;/, line);
  assert.equal((text.match(/fs\.\w+/g) ?? []).sort().join(','), 'fs.Stats,fs.lstatSync,fs.readFileSync', 'reads only');
});

test('S3.1 boundaries (updated 016D-1B): no new dependency; readiness tool 0.7.7, schema 7; only readiness modules use the S3 modules', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies: Record<string, string> };
  assert.equal(pkg.dependencies, undefined);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), ['@types/node', 'typescript']);
  assert.equal(READINESS_TOOL_VERSION, '0.7.7');
  assert.equal(READINESS_ASSIGNMENT_ID, '016D-1B');
  assert.equal(READINESS_SCHEMA_VERSION, 7);
  const users = new Map<string, string[]>();
  for (const dir of ['src/readiness', 'tools/readiness', 'src/m0']) {
    for (const f of fs.readdirSync(path.join(REPO, dir))) {
      const uses = [...fs.readFileSync(path.join(REPO, dir, f), 'utf8').matchAll(/from '[^']*workroot\/([a-z-]+)\.ts'/g)].map((m) => m[1]!);
      if (uses.length > 0) users.set(`${dir}/${f}`, [...new Set(uses)].sort());
    }
  }
  assert.deepEqual(Object.fromEntries(users), {
    'src/readiness/journal-evidence.ts': ['journal', 'journal-location', 'journal-schema', 'readiness-view', 'replay', 'writer-lock'],
    'src/readiness/work-root.ts': ['file-identity', 'journal-schema', 'opened-file', 'replay'],
    'src/readiness/fs-guard.ts': ['opened-file'],
    'src/readiness/assess.ts': ['writer-lock'],
    // 010A: the provider-home initialization shares the identity rules, the journal location and the writer lock; never a writer of the work-root journal.
    'src/readiness/home-init.ts': ['file-identity', 'journal-location', 'journal-schema', 'writer-lock'],
    'src/readiness/home-record.ts': ['journal-schema'],
    'tools/readiness/run.ts': ['writer-lock'],
  });
});

test('S3-L41 the S3 suite participates in npm run test:all', () => {
  assert.ok(SUITES.some((s) => s.args.includes('test/s3/*.test.ts')));
});

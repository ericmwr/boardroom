/** IN-70 to IN-76 (Assignment 016D-1): the invented project, the prepared experiment X1 and the marker search. Nothing here starts a provider. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { runTool, statusOf, type ToolContext } from '../../src/investigation/tools.ts';
import { LIMITS } from '../../src/investigation/limits.ts';
import type { InvestigationAuthorizations } from '../../src/live/investigation-policy.ts';
import { MARK, searchMarker } from '../../tools/investigation-x1/marker.ts';
import { MaterialChanged, materialStore, PROJECT_FOLDER, readMaterial, X1_QUESTION } from '../../tools/investigation-x1/material.ts';
import { runX1, type X1Deps } from '../../tools/investigation-x1/run.ts';
import { liveWorld, type LiveWorld, SKIP } from '../live/support.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { tempDir } from '../readiness/helpers.ts';
import { INVESTIGATOR, PERMITTED } from './launch-support.ts';

const manifest = path.join(PROJECT_FOLDER, '..', 'manifest.json');
const copy = (): string => {
  const d = path.join(tempDir('x1-material'), 'project');
  fs.cpSync(PROJECT_FOLDER, d, { recursive: true });
  return d;
};

test('IN-70 the invented project is exactly the reviewed one; a changed, added or missing file and a link refuse; line ends do not matter', () => {
  assert.equal(readMaterial().length, 40);
  const crlf = copy();
  for (const f of readMaterial()) fs.writeFileSync(path.join(crlf, ...f.fact.path.split('/')), f.text.replace(/\n/g, '\r\n'));
  assert.deepEqual(readMaterial(crlf, manifest), readMaterial(), 'a Windows checkout gives the same snapshot');
  const at = (d: string, ...p: string[]): string => path.join(d, ...p);
  for (const change of [
    (d: string) => fs.appendFileSync(at(d, 'README.md'), 'x'),
    (d: string) => fs.writeFileSync(at(d, 'src', 'added.py'), ''),
    (d: string) => fs.rmSync(at(d, 'CHANGELOG.md')),
    (d: string) => (fs.rmSync(at(d, 'README.md')), fs.writeFileSync(at(d, 'README.md'), 'password = "Kuchen-4711-Geheim"\n')),
    ...(process.platform === 'win32' ? [] : [(d: string) => (fs.renameSync(at(d, 'README.md'), at(d, '..', 'x')), fs.symlinkSync('../x', at(d, 'README.md')))]),
  ]) {
    const d = copy();
    change(d);
    assert.throws(() => readMaterial(d, manifest), MaterialChanged);
  }
});

test('IN-71 the contradiction can be found through the tools, and the question gives none of it away', async () => {
  const store = materialStore();
  const c: ToolContext = { store, snapshot: store.get(1)!, mark: 'BR-READER-0123456789abcdef01234567', limits: LIMITS, cancelled: () => false };
  const read = async (p: string): Promise<string> => (await runTool(c, 'read_lines', { path: p })).text;
  // Stated intent: one evening rule for all orders. In force, repeated in the decision, the change log, the default setting and the mail.
  assert.match(await read('docs/requirements/cancellations.md'), /Status: Current/);
  assert.match(await read('docs/decisions/0011-one-cancellation-rule.md'), /Status: Current/);
  assert.equal(statusOf('x.md', store.file(1, 'docs/decisions/0007-noon-rule-for-standing-orders.md')!.text), 'Superseded');
  assert.equal(statusOf('x.md', store.file(1, 'docs/archive/cancellations-v2.md')!.text), 'Superseded');
  assert.match(await read('config/default.toml'), /standing = "evening"/);
  // What runs: another rule for standing orders, only through the production layer, the settings reader and the registry.
  assert.match(await read('config/production.toml'), /standing = "noon"/);
  assert.match(await read('src/crumbline/settings.py'), /PROFILE/);
  assert.match(await read('src/crumbline/policies/registry.py'), /noon/i);
  assert.match(await read('src/crumbline/services/mails.py'), /18:00|six/);
  // Neither the question nor the fixed instructions name a file, a rule or the kind of order that differs.
  assert.doesNotMatch(X1_QUESTION, /standing|noon|evening|production|config|\.py|\.md|contradict|differ|18|12/i);
  store.close();
});

const deps = (w: LiveWorld, dir: string, over: Partial<X1Deps> = {}): X1Deps & { lines: string[] } => {
  const lines: string[] = [];
  return { lines, out: (l) => void lines.push(l), dbFile: path.join(dir, 'investigation-x1.sqlite'), inputs: { platform: 'win32', env: w.x.w.env, homeDir: w.x.w.profile }, fingerprint: () => 'f'.repeat(16), hooks: w.hooks, authorizations: PERMITTED, repoRoot: REPO_ROOT, ...over };
};
const confirmOf = async (d: X1Deps & { lines: string[] }): Promise<string> => {
  assert.equal(await runX1(['--preview'], d), 0);
  return `${'f'.repeat(16)}:${/^Approval: ([0-9a-f]{16})$/m.exec(d.lines.join('\n'))![1]}`;
};

test('IN-72 as committed, X1 refuses to start and to search, also with a matching confirmation', () => {
  const dbBefore = fs.existsSync(path.join(REPO_ROOT, 'data', 'investigation-x1.sqlite'));
  const run = (...a: string[]) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'tools', 'investigation-x1', 'run.ts'), ...a], { encoding: 'utf8' });
  const p = run('--preview');
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /Authorized: no \(investigation-not-authorized\)/);
  const fp = /fingerprint: (\S+)/.exec(p.stdout)![1]!;
  const ap = /Approval: (\S+)/.exec(p.stdout)![1]!;
  for (const a of [['--run', '--work-root', 'C:\\x', `--confirm=${fp}:${ap}`], ['--marker', `--confirm=${fp}:${ap}`]]) {
    const r = run(...a);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /REFUSED: investigation-not-authorized/);
  }
  for (const a of [[], ['--run'], ['--run', '--force'], ['--preview', '--x'], ['--run', '--work-root', 'x', '--model=other']]) assert.equal(run(...a).status, 1, a.join(' '));
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'data', 'investigation-x1.sqlite')), dbBefore, 'nothing was written');
});

test('IN-73 rehearsal of X1 with a simulated program: one launch, a report, the marker search, and no third launch', { skip: SKIP }, async () => {
  const w = await liveWorld('x1');
  Object.assign(w.plan, { program: INVESTIGATOR, steps: [{ tool: 'project_overview' }, { tool: 'read_lines', args: { path: 'config/production.toml' } }], reply: 'Standing orders differ. [crumbline:config/production.toml#L1-L3]' });
  const dir = tempDir('x1-db');
  const d = deps(w, dir);
  const ok = await confirmOf(d);
  const wr = w.inputs.workRoot;
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}0`], d), 2);
  assert.equal(await runX1(['--marker', `--confirm=${ok}`], d), 2, 'no investigation yet');
  assert.equal(w.launches().length, 0);
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}`], d), 0, d.lines.join('\n'));
  const report = d.lines.join('\n');
  assert.match(report, /Outcome: answered/);
  assert.match(report, /2\. read_lines .*config\/production\.toml#L1-L\d+/);
  assert.ok(!report.includes('BR-READER-') && !report.includes(w.x.w.root) && !report.includes('Bearer'));
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).length, 1);
  d.lines.length = 0;
  assert.equal(await runX1(['--report'], d), 0);
  assert.match(d.lines.join('\n'), /Standing orders differ/);
  // G-6: first nothing, then a program that keeps what it was given.
  d.lines.length = 0;
  assert.equal(await runX1(['--marker', `--confirm=${ok}`], d), 0);
  assert.match(d.lines.join('\n'), /^MARKER FOUND: no\. Files searched: \d+/);
  w.plan.home = { 'history.jsonl': '<results>' };
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}`], d), 0);
  d.lines.length = 0;
  assert.equal(await runX1(['--marker', `--confirm=${ok}`], d), 0);
  assert.match(d.lines.join('\n'), /MARKER FOUND: yes/);
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}`], d), 3, 'both permitted launches are used');
  assert.equal(w.launches().filter((l) => l.args !== undefined).length, 2);
});

test('IN-74 the marker search needs its own permission', { skip: SKIP }, async () => {
  const w = await liveWorld('x1-nomark');
  const authorizations: InvestigationAuthorizations = { ...PERMITTED, claude: { ...PERMITTED.claude!, markerSearch: false } };
  const d = deps(w, tempDir('x1-db'), { authorizations });
  const ok = await confirmOf(d);
  assert.equal(await runX1(['--marker', `--confirm=${ok}`], d), 2);
  assert.match(d.lines.at(-1)!, /not authorized/);
});

test('IN-75 the marker search answers yes or no only, opens no sign-in file and follows no link', () => {
  const home = tempDir('x1-home');
  const mark = `BR-READER-${'a1'.repeat(12)}`;
  assert.match(mark, MARK);
  const f = (p: string, c: string | Buffer): void => (fs.mkdirSync(path.dirname(path.join(home, p)), { recursive: true }), fs.writeFileSync(path.join(home, p), c));
  f('.credentials.json', mark);
  f('logs/auth-token.log', mark);
  f('projects/x/session.jsonl', 'nothing');
  let a = searchMarker(home, mark);
  assert.deepEqual([a.found, a.signInFiles, a.filesSearched, a.complete], [false, 2, 1, true], 'found only in files that are never opened: not looked at, and counted');
  if (process.platform !== 'win32') {
    const outside = tempDir('x1-outside');
    fs.writeFileSync(path.join(outside, 'x'), mark);
    fs.symlinkSync(outside, path.join(home, 'link'));
    a = searchMarker(home, mark);
    assert.deepEqual([a.found, a.notSearched, a.complete], [false, 1, false]);
    fs.unlinkSync(path.join(home, 'link'));
  }
  for (const content of [`{"t":"${mark}"}`, Buffer.from(`x${mark}`, 'utf16le'), Buffer.concat([Buffer.alloc(4 * 1024 * 1024 - 10, 120), Buffer.from(mark)])]) {
    f('cache/one', content);
    assert.equal(searchMarker(home, mark).found, true);
  }
  assert.throws(() => searchMarker(home, 'anything'), /not the mark/);
});

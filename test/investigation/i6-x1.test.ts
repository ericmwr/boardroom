/** IN-70 to IN-79 (Assignment 016D-1, 016D-1C): the invented project, the prepared experiment X1 and the marker search. Nothing here starts a provider. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { openDatabase } from '../../src/app/db.ts';
import { markSearches } from '../../src/investigation/records.ts';
import { runTool, statusOf, type ToolContext } from '../../src/investigation/tools.ts';
import { INVESTIGATION_INSTRUCTIONS } from '../../src/investigation/instructions.ts';
import { LIMITS } from '../../src/investigation/limits.ts';
import { INVESTIGATION_AUTHORIZATION, type InvestigationAuthorizations } from '../../src/live/investigation-policy.ts';
import { MARK, searchMarker } from '../../tools/investigation-x1/marker.ts';
import { MaterialChanged, materialStore, PROJECT_FOLDER, readMaterial, X1_QUESTION } from '../../tools/investigation-x1/material.ts';
import { runX1, type X1Deps } from '../../tools/investigation-x1/run.ts';
import { liveWorld, type LiveWorld, SKIP } from '../live/support.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';
import { ANTHROPIC_VALID, tempDir, writeFakeExe } from '../readiness/helpers.ts';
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

test('IN-72 as committed, the preview shows exactly the decided values; nothing starts or is searched without the matching confirmation, and nothing at all without a value', async () => {
  const dbBefore = fs.existsSync(path.join(REPO_ROOT, 'data', 'investigation-x1.sqlite'));
  // Never a matching confirmation here: on Eric's PC that would be the real experiment.
  const run = (...a: string[]) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'tools', 'investigation-x1', 'run.ts'), ...a], { encoding: 'utf8' });
  const p = run('--preview');
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /^Authorized: yes, 1 launch\(es\) over all time, 1 marker search\(es\) over all time$/m);
  assert.match(p.stdout, /^One investigation by Claude Code, model claude-sonnet-5-6\. It uses one launch of the program\.$/m);
  assert.match(p.stdout, /^Approval: fbf9502c43ecae1b$/m, 'the text that Eric was asked about');
  const wrong = `${'0'.repeat(16)}:fbf9502c43ecae1b`;
  for (const a of [['--run', '--work-root', 'C:\\x'], ['--run', '--work-root', 'C:\\x', `--confirm=${wrong}`], ['--marker'], ['--marker', `--confirm=${wrong}:01234567`]]) {
    const r = run(...a);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /REFUSED: the confirmation does not belong to this version/);
  }
  for (const a of [[], ['--run'], ['--run', '--force'], ['--preview', '--x'], ['--run', '--work-root', 'x', '--model=other']]) assert.equal(run(...a).status, 1, a.join(' '));
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'data', 'investigation-x1.sqlite')), dbBefore, 'nothing was written');

  // Without a value, also a matching confirmation starts nothing.
  const lines: string[] = [];
  const off: X1Deps = { out: (l) => void lines.push(l), dbFile: path.join(tempDir('x1-off'), 'x.sqlite'), inputs: { platform: 'win32', env: {}, homeDir: '' }, fingerprint: () => 'f'.repeat(16), authorizations: { claude: null, codex: null, grok: null } };
  assert.equal(await runX1(['--preview'], off), 0);
  const ok = `${'f'.repeat(16)}:${/^Approval: ([0-9a-f]{16})$/m.exec(lines.join('\n'))![1]}`;
  for (const a of [['--run', '--work-root', 'C:\\x', `--confirm=${ok}`], ['--marker', `--confirm=${ok}:01234567`]]) {
    assert.equal(await runX1(a, off), 2);
    assert.match(lines.at(-1)!, /REFUSED: investigation-not-authorized/);
  }
  assert.equal(fs.existsSync(off.dbFile), false);
});

test('IN-73 rehearsal of X1 with a simulated program: one launch, a report, one marker search, and no third launch', { skip: SKIP }, async () => {
  const w = await liveWorld('x1');
  Object.assign(w.plan, { program: INVESTIGATOR, steps: [{ tool: 'project_overview' }, { tool: 'read_lines', args: { path: 'config/production.toml' } }], reply: 'Standing orders differ. [crumbline:config/production.toml#L1-L3]' });
  const dir = tempDir('x1-db');
  const d = deps(w, dir);
  const ok = await confirmOf(d);
  const wr = w.inputs.workRoot;
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}0`], d), 2);
  assert.equal(await runX1(['--marker', `--confirm=${ok}:01234567`], d), 2, 'no investigation yet');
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
  assert.match(d.lines.join('\n'), /Technical connection: every check of Boardroom passed\. Quality of the investigation: not judged here/);
  // G-6: this program keeps nothing.
  const id = /^Investigation: ([0-9a-f]{8})$/m.exec(report)![1]!;
  d.lines.length = 0;
  for (const bad of [ok, `${ok}:`, `${ok}:${id === '01234567' ? '76543210' : '01234567'}`, `${ok}0:${id}`]) assert.equal(await runX1(['--marker', `--confirm=${bad}`], d), 2, bad);
  assert.equal(await runX1(['--marker', `--confirm=${ok}:${id}`], d), 0);
  assert.match(d.lines.at(-1)!, /^MARKER FOUND: no\. Files searched: \d+/);
  // A second investigation does not bring a second search.
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}`], d), 0);
  const next = [...d.lines.join('\n').matchAll(/^Investigation: ([0-9a-f]{8})$/gm)].at(-1)![1]!;
  assert.notEqual(next, id);
  for (const x of [id, next]) assert.equal(await runX1(['--marker', `--confirm=${ok}:${x}`], d), 2);
  assert.match(d.lines.at(-1)!, /marker-search-used/);
  assert.equal(await runX1(['--run', '--work-root', wr, `--confirm=${ok}`], d), 3, 'both permitted launches are used');
  assert.equal(w.launches().filter((l) => l.args !== undefined).length, 2);
});

/** A finished run whose program keeps what it was given, and everything needed to search. */
const searched = async (name: string) => {
  const w = await liveWorld(name);
  Object.assign(w.plan, { program: INVESTIGATOR, steps: [{ tool: 'read_lines', args: { path: 'README.md' } }], home: { 'history.jsonl': '<results>' } });
  const d = deps(w, tempDir('x1-db'));
  const ok = await confirmOf(d);
  assert.equal(await runX1(['--run', '--work-root', w.inputs.workRoot, `--confirm=${ok}`], d), 0, d.lines.join('\n'));
  const id = /^Investigation: ([0-9a-f]{8})$/m.exec(d.lines.join('\n'))![1]!;
  d.lines.length = 0;
  return { d, args: ['--marker', `--confirm=${ok}:${id}`] };
};

test('IN-76 the marker search happens once: used up before it begins, never given back by repetition, failure or interruption (A-078-03)', { skip: SKIP }, async () => {
  // Found, and then asked again.
  const a = await searched('x1-once');
  assert.equal(await runX1(a.args, a.d), 0);
  assert.match(a.d.lines.at(-1)!, /^MARKER FOUND: yes/);
  let calls = 0;
  const never = { ...a.d, search: (): never => { calls++; throw new Error('must not be reached'); } };
  for (let i = 0; i < 2; i++) assert.equal(await runX1(a.args, never), 2);
  assert.equal(calls, 0);
  a.d.lines.length = 0;
  assert.equal(await runX1(['--report'], a.d), 0);
  assert.match(a.d.lines.join('\n'), /MARKER FOUND: yes/, 'the stored answer can be read again without a search');

  // Failed: used as well.
  const b = await searched('x1-failed');
  assert.equal(await runX1(b.args, { ...b.d, search: () => { throw new Error('folder not readable'); } }), 3);
  assert.match(b.d.lines.at(-1)!, /^MARKER SEARCH: failed/);
  assert.equal(await runX1(b.args, b.d), 2);
  assert.match(b.d.lines.at(-1)!, /marker-search-used.*separate decision/);

  // Interrupted: another process ends in the middle of the search, without any clean-up.
  const c = await searched('x1-interrupted');
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { runX1 } from ${JSON.stringify(pathToFileURL(path.join(REPO_ROOT, 'tools', 'investigation-x1', 'run.ts')).href)};
    const o = JSON.parse(process.argv[1]);
    await runX1(o.args, { out: () => {}, dbFile: o.dbFile, inputs: o.inputs, fingerprint: () => 'f'.repeat(16), authorizations: o.authorizations, search: () => { process.stdout.write('searching'); process.kill(process.pid, 'SIGKILL'); for (;;); } });
  `, JSON.stringify({ args: c.args, dbFile: c.d.dbFile, inputs: c.d.inputs, authorizations: PERMITTED })], { encoding: 'utf8' });
  assert.equal(child.stdout, 'searching', child.stderr);
  const db = openDatabase(c.d.dbFile);
  assert.deepEqual(markSearches(db).map((s) => [s.number, s.endedAt, s.result]), [[1, null, null]], 'recorded before it began');
  // The killed process still holds the instance lease until it runs out; that alone already refuses. Here the time has passed.
  db.exec('DELETE FROM app_instance');
  db.close();
  assert.equal(await runX1(c.args, c.d), 2);
  assert.match(c.d.lines.at(-1)!, /marker-search-used/);
  c.d.lines.length = 0;
  assert.equal(await runX1(['--report'], c.d), 0);
  assert.match(c.d.lines.join('\n'), /MARKER SEARCH: begun and not ended/);
});

test('IN-74 the marker search needs its own permission', { skip: SKIP }, async () => {
  const w = await liveWorld('x1-nomark');
  const authorizations: InvestigationAuthorizations = { ...PERMITTED, claude: { ...PERMITTED.claude!, markerSearches: 0 } };
  const d = deps(w, tempDir('x1-db'), { authorizations });
  const ok = await confirmOf(d);
  assert.equal(await runX1(['--marker', `--confirm=${ok}:01234567`], d), 2);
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

test('IN-77 with the committed value, X1 starts only with the newer program: too old means no launch, the named one is used, the option belongs to --run; a second launch is refused, also with a new database (016D-1A, 016D-1C)', { skip: SKIP }, async () => {
  const w = await liveWorld('x1-program');
  const exe = writeFakeExe(path.join(w.x.w.localAppData, 'BoardroomPrograms', 'claude-2.1.358', 'claude.exe'));
  fs.appendFileSync(exe, 'newer');
  w.moreFiles.set(exe, ANTHROPIC_VALID);
  const model = 'claude-sonnet-5-6';
  Object.assign(w.plan, { program: INVESTIGATOR, model, steps: [{ tool: 'read_lines', args: { path: 'config/production.toml' } }], reply: 'Read. [crumbline:config/production.toml#L1-L3]' });
  const approvedIdentities = [...w.hooks.approvedIdentities!, { provider: 'claude' as const, sha256: createHash('sha256').update(fs.readFileSync(exe)).digest('hex'), publisher: 'Anthropic, PBC', version: '2.1.358', approvedIn: 'test' }];
  const d = deps(w, tempDir('x1-program'), { hooks: { ...w.hooks, approvedIdentities }, authorizations: INVESTIGATION_AUTHORIZATION });
  const ok = await confirmOf(d);
  const named = 'C:\\Programs\\claude-2.1.358\\claude.exe';
  const asked: string[] = [];
  d.programFile = (p) => (asked.push(p), exe);
  const run = ['--run', '--work-root', w.inputs.workRoot];
  assert.equal(await runX1([...run, `--confirm=${ok}`], d), 3);
  assert.match(d.lines.join('\n'), /program-too-old-for-model/);
  assert.deepEqual(w.started(), []);
  const paths = ['claude.exe', '\\Programs\\claude.exe', '/Programs/claude.exe', 'C:claude.exe', 'C:Programs\\claude.exe', '\\\\server\\share\\claude.exe', 'C:\\Programs\\..\\claude.exe', 'C:\\Programs\\claude.cmd'];
  for (const bad of [['--preview', '--claude-program', named], ...paths.map((p) => [...run, '--claude-program', p, `--confirm=${ok}`]), [...run, '--claude-program', named, '--claude-program', named, `--confirm=${ok}`]]) assert.equal(await runX1(bad, d), 1, bad.join(' '));
  assert.deepEqual(asked, [], 'a refused path reaches nothing (A-082-03)');
  d.lines.length = 0;
  assert.equal(await runX1([...run, '--claude-program', named, `--confirm=${ok}`], d), 0, d.lines.join('\n'));
  assert.deepEqual(asked, [named]);
  assert.deepEqual(w.started(), [exe]);
  assert.match(d.lines.join('\n'), /Model requested: claude-sonnet-5-6/);
  // One launch over all time: the attempt record counts, not the database of the experiment (016D-1C).
  for (const dbFile of [d.dbFile, path.join(tempDir('x1-program-new'), 'investigation-x1.sqlite')]) {
    d.lines.length = 0;
    assert.equal(await runX1([...run, '--claude-program', named, `--confirm=${ok}`], { ...d, dbFile }), 3);
    assert.match(d.lines.join('\n'), /investigation-launches-used/);
  }
  assert.deepEqual(w.started(), [exe]);
});

test('IN-78 nothing that the provider is given holds any part of the evaluation rubric (016D-1C)', () => {
  // The rubric and the key are documents of this repository. The provider gets the fixed instructions, the question and the 40 listed files.
  const own = `${INVESTIGATION_INSTRUCTIONS}\n${X1_QUESTION}`;
  const all = [own, ...readMaterial().map((f) => `${f.fact.path}\n${f.text}`)].join('\n');
  assert.doesNotMatch(all, /rubric|\bX1\b|\b[KQT]-\d|expected (?:answer|discover)/i);
  assert.doesNotMatch(own, /standing|noon|evening|production|profile|config|registry|policies|\.toml|\.py\b|\.md\b/i, 'no file, rule or kind of order is pointed at');
});

test('IN-79 the Windows procedures of X1: the approval number is the one of the committed values, one block starts the experiment once, the search is separate (016D-1C)', async () => {
  const doc = (n: string): string => readSourceText(path.join(REPO_ROOT, 'docs', 'milestones', n));
  const blocks = (t: string): string[] => [...t.matchAll(/```powershell\n([\s\S]*?)```/g)].map((m) => m[1]!);
  const x1 = doc('016D-1C-X1-windows-procedure.md');
  const search = doc('016D-1C-marker-search-procedure.md');
  const lines: string[] = [];
  assert.equal(await runX1(['--preview'], { out: (l) => void lines.push(l), dbFile: path.join(tempDir('x1-doc'), 'x.sqlite'), inputs: { platform: 'win32', env: {}, homeDir: '' }, fingerprint: () => 'f'.repeat(16), authorizations: INVESTIGATION_AUTHORIZATION }), 0);
  const number = /^Approval: ([0-9a-f]{16})$/m.exec(lines.join('\n'))![1]!;
  const authorized = lines.find((l) => l.startsWith('Authorized: '))!;
  assert.ok(x1.includes(`"Approval: ${number}"`) && x1.includes(`"${authorized}"`));
  for (const t of [x1, search]) assert.deepEqual([...new Set([...t.matchAll(/:([0-9a-f]{16})(?=[":])/g)].map((m) => m[1]))], [number]);
  const starts = blocks(x1).filter((b) => /--run\b/.test(b));
  assert.equal(starts.length, 1);
  assert.equal(starts[0]!.match(/--run\b/g)!.length, 1);
  assert.match(starts[0]!, /Test-Path -LiteralPath "data\\investigation-x1\.sqlite"\) \{ "STOP/, 'never a second start from the same folder');
  assert.ok(blocks(x1).every((b) => !b.includes('--marker')));
  assert.ok(blocks(search).every((b) => !/--run\b/.test(b)));
  assert.equal(blocks(search).join('').match(/--marker\b/g)!.length, 1);
  // Text in Windows PowerShell 5.1 is safest in plain characters.
  for (const b of [...blocks(x1), ...blocks(search)]) assert.match(b, /^[\x20-\x7e\n]*$/);
});

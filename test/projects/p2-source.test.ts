/** PJ-07 to PJ-17, PJ-50 to PJ-53 (Assignments 016C, 016C.1): places, looking at a folder, links, changes, limits and the Windows helper. Invented files only. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { inspect, InspectionStopped } from '../../src/projects/inspect.ts';
import { LIMITS, NO_SETTINGS } from '../../src/projects/rules.ts';
import { acceptPlace, NODE_SOURCE_FS, openSource, ownDataInside, type PlaceContext } from '../../src/projects/source.ts';
import { WITHHELD_LINE } from '../../src/projects/screening.ts';
import { ATTRIBUTE_ONLINE_ONLY, LISTER_SCRIPT, openWindowsLister } from '../../src/projects/windows-lister.ts';
import { makeDirLink, REPO_ROOT, snapshotTree, tempDir, withProcessRecorder, writeFile } from '../readiness/helpers.ts';
import { attributeWorld, bakery, done, HOST, look, PLANTED, run, serviceWorld, view, watchedFs } from './support.ts';

const project = (name: string): string => bakery(path.join(tempDir(`pj2-${name}`), 'bakery-planner'));

test('PJ-07 places that are never a project are refused, also in another spelling', () => {
  const c: PlaceContext = { platform: 'win32', profile: 'C:\\Users\\Baker', system: ['C:\\Windows', 'C:\\Program Files', 'C:\\ProgramData'], own: ['C:\\Users\\Baker\\AppData\\Local\\Boardroom', 'C:\\BoardroomRuntime', 'C:\\Users\\Baker\\.claude'], data: ['C:\\Dev\\boardroom\\data'] };
  const cases: [string, string][] = [
    ['C:\\', 'drive'], ['c:/', 'drive'], ['C:\\\\', 'drive'], ['C:\\Users\\Baker', 'profile'], ['c:\\users\\BAKER\\', 'profile'], ['C:\\Users', 'profile'], ['C:\\Users\\Baker\\Desktop\\..', 'not-a-path'], ['C:\\WINDOWS\\Temp\\x', 'system'], ['C:\\Program Files\\App', 'system'],
    ['\\\\server\\share\\x', 'network'], ['//server/share', 'network'], ['\\\\?\\C:\\x', 'network'], ['\\\\.\\C:\\x', 'network'], ['C:\\Users\\Baker\\AppData\\Local\\Boardroom\\projects', 'boardroom-place'], ['C:\\Users\\Baker\\AppData\\Local', 'boardroom-place'],
    ['c:\\boardroomruntime\\attempts', 'boardroom-place'], ['C:\\Users\\Baker\\.claude\\x', 'boardroom-place'], ['C:\\Dev\\boardroom\\data', 'boardroom-place'], ['C:\\Dev\\boardroom\\data\\x', 'boardroom-place'],
    ['bakery', 'not-a-path'], ['C:bakery', 'not-a-path'], ['.\\bakery', 'not-a-path'], ['', 'not-a-path'], ['C:\\a:stream', 'not-a-path'], ['C:\\a\\b.', 'not-a-path'], ['C:\\a \\b', 'not-a-path'], ['C:\\a\u0000b', 'not-a-path'], ['C:\\a*', 'not-a-path'],
  ];
  for (const [p, problem] of cases) assert.deepEqual(acceptPlace(p, c), { problem }, p);
  assert.deepEqual(acceptPlace(' "c:/Dev/bakery planner/" ', c), { path: 'C:\\Dev\\bakery planner' });
  // Boardroom's own program folder may be a project later; its conversations are left out.
  assert.deepEqual(acceptPlace('C:\\Dev\\boardroom', c), { path: 'C:\\Dev\\boardroom' });
  const own = ownDataInside('C:\\Dev\\boardroom', c);
  assert.deepEqual([own('C:\\dev\\Boardroom\\DATA'), own('C:\\Dev\\boardroom\\src')], [true, false]);
});

test('PJ-08 an ordinary nested project: taken, left out and counted, with every reason', async () => {
  const root = project('ordinary');
  const before = snapshotTree(root);
  const files = watchedFs();
  const r = await look(root, { fs: files });
  assert.deepEqual(r.files.map((f) => f.path), ['.env.example', '.gitignore', 'README.md', 'docs/bäcker.md', 'docs/decisions/0001-one-oven.md', 'keep.log', 'package.json', 'src/config.ts', 'src/orders.ts', 'src/oven/plan.ts']);
  assert.deepEqual(Object.fromEntries(r.leftOut.map((x) => [x.path, x.reason])), {
    '.env': 'credentials', '.git': 'version-control', 'blob.txt': 'binary', 'data/export.txt': 'database', 'data/orders.sqlite': 'database', 'debug.log': 'ignored', dist: 'build', 'keys/server.pem': 'key', 'logo.png': 'binary', node_modules: 'packages', notes: 'ignored', 'old.txt': 'encoding', 'package-lock.json': 'lock-file',
  });
  // Nothing disappears silently (SNP-6).
  assert.equal(r.listed, r.files.length + r.leftOut.length);
  assert.equal(r.textBytes, r.files.reduce((n, f) => n + f.size, 0));
  // Withheld lines keep the line numbers and never reach what would be stored.
  assert.deepEqual(r.of('src/config.ts')!.withheld, [{ line: 2, kind: 'password' }]);
  assert.equal(r.taken.get('src/config.ts')!.split('\n')[1], WITHHELD_LINE);
  for (const t of r.taken.values()) for (const p of Object.values(PLANTED)) assert.ok(!t.includes(p));
  // What is left out by its name was never opened, and its folders were never listed (HIS-7).
  for (const p of ['.git', 'node_modules', 'dist', 'notes']) assert.ok(!files.listed.includes(path.join(root, p)), p);
  for (const p of ['.env', 'server.pem', 'orders.sqlite', 'logo.png', 'debug.log', 'package-lock.json']) assert.ok(!files.openedPaths.some((x) => path.basename(x) === p), p);
  assert.deepEqual(snapshotTree(root), before, 'the source is untouched (SNP-2)');
});

test('PJ-09 the same content under the same rules gives the same number; every difference gives another', async () => {
  const a = await look(project('same-a'));
  const second = project('same-b');
  const b = await look(second);
  assert.equal(a.identity, b.identity, 'another place, same content');
  assert.equal(a.digest, b.digest);
  const seen = new Set([a.identity]);
  const differs = async (what: string, r: Promise<{ identity: string | null }>): Promise<void> => {
    const { identity } = await r;
    assert.ok(identity !== null && !seen.has(identity), what);
    seen.add(identity);
  };
  await differs('settings', look(second, { settings: { include: [], patterns: ['none.txt'] } }));
  await differs('group', look(second, { settings: { include: ['build'], patterns: [] } }));
  fs.appendFileSync(path.join(second, 'README.md'), 'x');
  await differs('content', look(second));
  fs.renameSync(path.join(second, 'README.md'), path.join(second, 'READ.md'));
  await differs('name', look(second));
  // Only the preview's digest sees a change that touches nothing stored.
  const base = await look(second);
  writeFile(path.join(second, 'new.png'), 'x');
  const more = await look(second);
  assert.equal(base.identity, more.identity);
  assert.notEqual(base.digest, more.digest);
});

test('PJ-10 settings include default groups and leave out more, but never reach protected names', async () => {
  const root = project('settings');
  writeFile(path.join(root, 'node_modules', 'left-pad', '.env'), 'A=1\n');
  writeFile(path.join(root, 'notes', 'id_rsa'), 'x\n');
  writeFile(path.join(root, 'src', '.gitignore'), '!.env\n!*.sqlite\norders.ts\n');
  writeFile(path.join(root, 'src', '.env'), 'A=1\n');
  const r = await look(root, { settings: { include: ['packages', 'build', 'lock-file', 'ignored'], patterns: ['docs/decisions/', '*.json', '!.env'] } });
  for (const p of ['node_modules/left-pad/index.js', 'dist/app.js', 'notes/private.md', 'debug.log', 'src/orders.ts']) assert.ok(r.of(p) !== undefined, p);
  assert.deepEqual(['node_modules/left-pad/.env', 'src/.env', 'notes/id_rsa', '.git', 'data/orders.sqlite', 'docs/decisions', 'package.json', 'package-lock.json'].map((p) => r.reason(p)), ['credentials', 'credentials', 'key', 'version-control', 'database', 'owner', 'owner', 'owner']);
  const d = await look(root);
  assert.equal(d.reason('src/orders.ts'), 'ignored', "a project's own file can make the scope smaller");
  assert.equal(d.reason('src/.env'), 'credentials', '... and never larger');
  const own = await look(root, { own: (p) => p === path.join(root, 'docs') });
  assert.equal(own.reason('docs'), 'boardroom-data');
});

test('PJ-11 links, junctions, second names, online-only and unexplained entries are listed and never opened', async () => {
  const root = project('links');
  const outside = path.join(path.dirname(root), 'outside');
  writeFile(path.join(outside, 'secret.txt'), 'outside\n');
  makeDirLink(outside, path.join(root, 'linked'));
  makeDirLink(path.join(root, 'src'), path.join(root, 'docs', 'again'));
  fs.linkSync(path.join(outside, 'secret.txt'), path.join(root, 'second.txt'));
  if (HOST !== 'win32') {
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'link.txt'));
    fs.symlinkSync('nowhere', path.join(root, 'broken'));
  }
  for (const n of ['cloud.txt', 'cloud2.txt', 'cloud3.txt', 'tagged.txt', 'odd.txt']) writeFile(path.join(root, n), 'x\n');
  writeFile(path.join(root, 'cloudy', 'a.txt'), 'x\n');
  writeFile(path.join(root, 'mount', 'a.txt'), 'x\n');
  const a = attributeWorld();
  const at = (n: string, bits: number): void => void a.extra.set(path.join(root, n), bits);
  at('cloud.txt', 0x1000);
  at('cloud2.txt', 0x40000);
  at('cloud3.txt', 0x400000 | 0x400);
  at('cloudy', 0x400000);
  at('mount', 0x400);
  at('tagged.txt', 0x400);
  at('odd.txt', 0x10);
  const files = watchedFs();
  const r = await look(root, { attributes: a, fs: files });
  assert.deepEqual(['linked', 'docs/again', 'second.txt', 'cloud.txt', 'cloud2.txt', 'cloud3.txt', 'cloudy', 'mount', 'tagged.txt', 'odd.txt'].map((p) => r.reason(p)), ['link', 'link', 'hard-link', 'online-only', 'online-only', 'online-only', 'online-only', 'link', 'link', 'unverified']);
  if (HOST !== 'win32') assert.deepEqual([r.reason('link.txt'), r.reason('broken')], ['link', 'link']);
  assert.equal(r.listed, r.files.length + r.leftOut.length);
  for (const p of files.openedPaths) assert.ok(!/linked|again|second|cloud|tagged|odd|mount|link\.txt/.test(path.relative(root, p)), p);
  for (const p of [...files.listed, ...a.asked]) assert.ok(!/linked|again|cloudy|mount/.test(path.relative(root, p)), p);
  assert.ok((ATTRIBUTE_ONLINE_ONLY & 0x441000) === 0x441000);
});

test('PJ-12 the folders above: link, substitute name, other drive, no answer and a missing folder are refused', async () => {
  const root = project('above');
  const link = path.join(path.dirname(root), 'way');
  makeDirLink(path.dirname(root), link);
  const at = (p: string, o: Partial<Parameters<typeof openSource>[0]> = {}): ReturnType<ReturnType<typeof openSource>['establish']> => openSource({ platform: HOST, attributes: attributeWorld().source, ...o }).establish(p);
  assert.deepEqual(await at(path.join(link, 'bakery-planner')), { problem: 'not-plain' });
  assert.deepEqual(await at(path.join(root, 'nothing')), { problem: 'missing' });
  assert.deepEqual(await at(path.join(root, 'README.md')), { problem: 'not-plain' });
  assert.deepEqual(await at(root, { fs: { ...watchedFs(), realpath: () => path.join(path.dirname(root), 'other') } }), { problem: 'not-final' });
  const silent = attributeWorld();
  silent.silent.add(path.dirname(root));
  assert.deepEqual(await at(root, { attributes: silent.source }), { problem: 'unverified' });
  for (const [v, problem] of [[{ type: 'Network', format: 'NTFS' }, 'network'], [{ type: 'Removable', format: 'FAT32' }, 'network'], [null, 'unverified']] as const) assert.deepEqual(await at(root, { attributes: { ...attributeWorld().source, volume: async () => v } }), { problem });
  assert.throws(() => openSource({ platform: 'win32', attributes: null }), /required/, 'on Windows nothing is read without the second check');
});

test('PJ-13 a file that changes while it is read is tried once more, then left out as changed', async () => {
  const root = project('changing');
  let left = 1;
  const once = watchedFs({ onRead: (p) => {
    if (p.endsWith('orders.ts') && left-- > 0) fs.appendFileSync(p, '// saved\n');
  } });
  const a = await look(root, { fs: once });
  assert.match(a.taken.get('src/orders.ts')!, /saved/, 'the second try reads the saved file completely');
  let k = 0;
  const always = watchedFs({ onRead: (p) => {
    if (p.endsWith('orders.ts')) fs.appendFileSync(p, `// ${k++}\n`);
  }, onOpen: (p) => {
    // Exchanged between its check and its opening.
    if (p.endsWith('plan.ts')) {
      fs.writeFileSync(`${p}.new`, 'other\n');
      fs.renameSync(`${p}.new`, p);
    }
  } });
  const b = await look(root, { fs: always });
  assert.deepEqual([b.reason('src/orders.ts'), b.reason('src/oven/plan.ts')], ['changed', 'changed']);
  assert.equal(b.listed, b.files.length + b.leftOut.length);
  if (HOST !== 'win32' && process.getuid?.() !== 0) {
    fs.chmodSync(path.join(root, 'README.md'), 0);
    assert.equal((await look(root)).reason('README.md'), 'unreadable');
  }
  const locked = watchedFs({ onOpen: (p) => {
    if (p.endsWith('README.md')) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
  } });
  assert.equal((await look(root, { fs: locked })).reason('README.md'), 'unreadable');
});

test('PJ-14 a folder exchanged for a link during the work: nothing from the other place is taken', async () => {
  const root = project('exchange');
  const outside = path.join(path.dirname(root), 'outside', 'oven');
  writeFile(path.join(outside, 'plan.ts'), 'outside\n');
  const oven = path.join(root, 'src', 'oven');
  let swapped = false;
  const swap = watchedFs({ onOpen: (p) => {
    if (!swapped && p.startsWith(oven)) {
      swapped = true;
      fs.renameSync(oven, `${oven}-moved`);
      makeDirLink(outside, oven);
    }
  } });
  const taken: string[] = [];
  await assert.rejects(look(root, { fs: swap, io: (io) => ({ ...io, read: (f, m) => {
    const r = io.read(f, m);
    if ('bytes' in r) taken.push(f);
    return r;
  } }) }), (e) => e instanceof InspectionStopped && e.code === 'source-changed');
  assert.ok(swapped);

  // The same exchange before the folder is listed: it is not entered.
  const root2 = project('exchange2');
  const src = path.join(root2, 'src');
  const s = openSource({ platform: HOST, attributes: attributeWorld().source });
  const est = await s.establish(root2);
  assert.ok('chain' in est);
  let first = true;
  const r = inspect({ io: { ...s, list: async (d, max) => {
    const l = await s.list(d, max);
    if (first) {
      first = false;
      fs.renameSync(src, `${src}-moved`);
      makeDirLink(path.dirname(outside), src);
    }
    return l;
  } }, chain: est.chain, sourceName: 'x', settings: NO_SETTINGS, own: () => false });
  const i = await r;
  assert.equal(i.leftOut.find((x) => x.path === 'src')!.reason, 'link');
  assert.ok(!i.files.some((f) => f.path.startsWith('src')));
});

test('PJ-15 limits are never a silent cut: the result says so and no snapshot is possible', async () => {
  const root = path.join(tempDir('pj2-limits'), 'many');
  for (let i = 0; i < 30; i++) writeFile(path.join(root, i < 20 ? 'big' : 'small', `f${i}.txt`), `line ${i}\n`);
  writeFile(path.join(root, 'huge.txt'), 'x'.repeat(LIMITS.fileBytes + 1));
  writeFile(path.join(root, 'edge.txt'), 'y'.repeat(LIMITS.fileBytes));
  const ok = await look(root);
  assert.deepEqual([ok.over, ok.files.length, ok.reason('huge.txt')], [null, 31, 'too-large']);
  const files = await look(root, { limits: { ...LIMITS, files: 10 } });
  assert.deepEqual([files.over, files.identity, files.digest], ['files', null, null]);
  assert.deepEqual(files.largest.map((x) => [x.folder, x.files]), [['big', 20], ['small', 10], ['', 2]], 'the count goes on, so that Eric can choose');
  assert.equal((await look(root, { limits: { ...LIMITS, textBytes: 1000 } })).over, 'textBytes');
  assert.equal((await look(root, { limits: { ...LIMITS, entries: 5 } })).over, 'entries');
  writeFile(path.join(root, 'a', 'b', 'c', 'd.txt'), 'x\n');
  assert.equal((await look(root, { limits: { ...LIMITS, depth: 2 } })).over, 'depth');
});

test('PJ-16 looking at a project starts no process, and the source module has no operation that changes anything', async () => {
  const root = project('process');
  writeFile(path.join(root, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch hook-ran\n');
  const { calls } = await withProcessRecorder(() => look(root));
  assert.deepEqual(calls, []);
  const text = (f: string): string => fs.readFileSync(path.join(REPO_ROOT, 'src', 'projects', f), 'utf8');
  const all = fs.readdirSync(path.join(REPO_ROOT, 'src', 'projects')).filter((f) => f.endsWith('.ts'));
  for (const f of all) {
    const t = text(f);
    assert.doesNotMatch(t, /\bfetch\(|node:(http|https|net|tls|dns|dgram|worker_threads|vm|cluster)'|new WebSocket|from '[^']*\/live\//, `${f}: nothing leaves the PC`);
    if (f !== 'windows-lister.ts') assert.doesNotMatch(t, /child_process|\bspawn\(/, f);
    if (!['storage.ts', 'source.ts'].includes(f)) assert.doesNotMatch(t, /from 'node:fs'/, `${f}: only two modules reach files`);
    if (f !== 'host.ts') assert.doesNotMatch(t, /process\.(env|platform)/, f);
  }
  const used = new Set([...text('source.ts').matchAll(/\bfs\.(\w+)/g)].map((m) => m[1]!));
  assert.deepEqual([...used].sort(), ['BigIntStats', 'lstatSync', 'opendirSync', 'realpathSync'], 'read only by construction');
  assert.doesNotMatch(LISTER_SCRIPT, /Set-|Remove-|New-Item|Move-|Copy-|Start-|Invoke|\.Delete|\.Create|\.Move|OpenRead|ReadAll|&\s/);
});

/** A process with the questions and answers of the PowerShell script, in Node. */
const FAKE = `
const fs=require('fs'),path=require('path');const d=(b)=>Buffer.from(b,'base64').toString('utf16le');const e=(s)=>Buffer.from(s,'utf16le').toString('base64');
const at=(p)=>{const s=fs.lstatSync(p);return s.isSymbolicLink()?0x410:s.isDirectory()?0x10:0x20};
console.log('READY');require('readline').createInterface({input:process.stdin}).on('line',(q)=>{const w=q.split(' '),p=d(w[1]);
if(p.includes('silent'))return;if(p.includes('garbage'))return console.log('?');
try{if(q[0]==='V')console.log('V Fixed NTFS');else if(q[0]==='A')console.log('A '+at(p));else if(q[0]==='N'){const n=path.basename(p);process.stdout.write(fs.readdirSync(path.dirname(p)).filter((x)=>x.toLowerCase()===n.toLowerCase()).map((x)=>'E '+at(path.join(path.dirname(p),x))+' '+e(x)+'\\n').join('')+'.\\n')}else{const a=at(p);if(a!==0x10)return console.log('! not-plain');if(fs.readdirSync(p).length>Number(w[2]))return console.log('! too-many');
process.stdout.write(fs.readdirSync(p).map((n)=>'E '+at(path.join(p,n))+' '+e(n)+'\\n').join('')+'.\\n')}}catch{console.log('! failed')}});`;

test('PJ-17 the Windows helper: fixed script and environment, exact names, and any doubt ends it', async () => {
  const root = project('helper');
  writeFile(path.join(root, "it's $(odd) `name`; & more.txt"), 'x\n');
  let started: { x: string; args: string[]; env: Record<string, string> } | null = null;
  const open = (timeoutMs = 5000): ReturnType<typeof openWindowsLister> =>
    openWindowsLister({ systemRoot: 'C:\\Windows', parentEnv: { SystemRoot: 'C:\\Windows', TEMP: 'C:\\T', ANTHROPIC_API_KEY: 'no', PATH: 'no' }, timeoutMs, start: (x, args, env) => {
      started = { x, args, env };
      return spawn(process.execPath, ['-e', FAKE], { stdio: 'pipe' });
    } });
  const h = open();
  assert.deepEqual(await h.volume(root), { type: 'Fixed', format: 'NTFS' });
  assert.equal(await h.attributes(root), 0x10);
  const all = await h.list(root, 1000);
  assert.ok(Array.isArray(all));
  const names = all.map((e) => e.name).sort();
  assert.deepEqual(names, fs.readdirSync(root).sort());
  assert.equal(await h.list(path.join(root, 'README.md'), 10), null, 'a refusal is an answer; the helper goes on');
  assert.equal(await h.attributes(path.join(root, 'nothing')), null);
  // One entry, as its folder lists it now; and never more names than allowed.
  assert.deepEqual([await h.entry(path.join(root, 'README.md')), await h.entry(path.join(root, 'src')), await h.entry(path.join(root, 'nothing'))], [0x20, 0x10, null]);
  assert.deepEqual([await h.list(root, names.length - 1), (await h.list(root, names.length))?.length], ['too-many', names.length]);
  if (HOST !== 'win32') {
    assert.equal(await h.entry(path.join(root, 'readme.md')), 0x20, 'Windows names differ in case only');
    writeFile(path.join(root, 'readme.MD'), 'x');
    assert.deepEqual([await h.entry(path.join(root, 'README.md')), await h.entry(path.join(root, 'readme.md'))], [0x20, null], 'never a guess between two');
    fs.unlinkSync(path.join(root, 'readme.MD'));
  }
  // Several questions at once are answered in order.
  assert.deepEqual(await Promise.all([h.attributes(root), h.attributes(path.join(root, 'README.md'))]), [0x10, 0x20]);
  const s = started! as { x: string; args: string[]; env: Record<string, string> };
  assert.equal(s.x, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(s.args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
  assert.equal(Buffer.from(s.args[4]!, 'base64').toString('utf16le'), LISTER_SCRIPT);
  assert.deepEqual(Object.keys(s.env).sort(), ['SystemRoot', 'TEMP']);
  assert.ok(!JSON.stringify(s).includes(root), 'no path in the command line or environment');
  h.close();
  assert.equal(await h.attributes(root), null);

  const g = open();
  assert.equal(await g.list('/garbage', 10), null);
  const t = open(300);
  assert.equal(await t.attributes('/silent'), null);
  assert.equal(await t.attributes(root), null, 'after silence nothing more is asked');
  const gone = openWindowsLister({ systemRoot: 'C:\\Windows', parentEnv: {}, start: () => spawn(process.execPath, ['-e', 'process.exit(1)'], { stdio: 'pipe' }) });
  assert.equal(await gone.volume('C:\\'), null);
  g.close();
  const l = open();
  const r = await look(root, { attributes: { ...attributeWorld(), source: l } });
  assert.ok(r.files.length > 5 && r.listed === r.files.length + r.leftOut.length);
});

test('PJ-50 a protected folder is refused as the chosen folder and above it, and nothing in it is looked at (A-071-01)', async () => {
  const c: PlaceContext = { platform: 'win32', profile: 'C:\\Users\\Baker', system: ['C:\\Windows'], own: ['C:\\Users\\Baker\\.claude'], data: [] };
  const names = ['.git', '.hg', '.svn', '.bzr', '.jj', 'CVS', '.ssh', '.gnupg', '.gpg', '.aws', '.azure', '.kube', '.docker', '.gcloud', '.claude', '.codex', '.grok', '.password-store', '.terraform.d'];
  for (const n of names) for (const x of [n, n.toUpperCase(), `${n}\\hooks`, `${n}/a/b/ordinary`]) assert.deepEqual(acceptPlace(`C:\\Dev\\bakery\\${x}`, c), { problem: 'protected' }, x);
  assert.deepEqual(acceptPlace('C:\\Users\\Baker\\.ssh\\notes', c), { problem: 'protected' });
  // What Eric may include stays possible, also as the chosen folder, and similar names mean nothing.
  for (const n of ['node_modules\\left-pad', 'vendor', 'dist', 'build\\x', '.cache', '.github', 'git', '.gitlab', 'ssh', 'keys']) assert.deepEqual(acceptPlace(`C:\\Dev\\${n}`, c), { path: `C:\\Dev\\${n}` }, n);

  const root = project('protected');
  writeFile(path.join(root, '.git', 'hooks', 'notes.md'), 'x\n');
  writeFile(path.join(root, '.aws', 'plain', 'readme.md'), 'x\n');
  for (const p of ['.git', '.git/hooks', '.aws', '.aws/plain']) {
    const a = attributeWorld();
    const files = watchedFs();
    const looked: string[] = [];
    const io = openSource({ platform: HOST, attributes: a.source, fs: { ...files, lstat: (x) => (looked.push(x), files.lstat(x)) } });
    assert.deepEqual(await io.establish(path.join(root, ...p.split('/'))), { problem: 'protected' }, p);
    assert.deepEqual([looked, a.asked, a.fresh, files.listed, files.openedPaths], [[], [], [], [], []], 'decided by the text alone');
  }

  // The same through the commands of the browser, also for a folder that was connected before this rule.
  const x = await serviceWorld('protected');
  {
    const id = await done(x, { kind: 'create-project', name: 'P' });
    for (const p of ['.git', '.git/hooks']) {
      fs.mkdirSync(path.join(x.folder, ...p.split('/')), { recursive: true });
      const r = await run(x, { kind: 'connect-folder', projectId: id, path: path.join(x.folder, ...p.split('/')) });
      assert.equal(!r.ok && r.code, 'protected');
    }
    assert.deepEqual([x.attributes.opened, (await view(x, id)).source], [0, null]);
    await done(x, { kind: 'connect-folder', projectId: id, path: x.folder });
    x.db.prepare('UPDATE project_sources SET path = ?').run(path.join(x.folder, '.git', 'hooks'));
    x.attributes.asked.length = x.attributes.fresh.length = 0;
    await done(x, { kind: 'inspect', projectId: id });
    const v = await view(x, id);
    assert.deepEqual([v.preview, v.notice?.code, x.attributes.asked, x.attributes.fresh], [null, 'protected', [], []]);
  }
  await x.service.close();
});

test('PJ-51 a file that becomes special after its folder was listed is never opened: files, .gitignore and the second try (A-071-02)', async () => {
  for (const [bits, reason] of [[0x1000, 'online-only'], [0x40000, 'online-only'], [0x400000, 'online-only'], [0x400, 'link']] as const) {
    const root = project(`stale-${bits}`);
    const later = path.join(root, 'package.json');
    const a = attributeWorld();
    // At the opening of an earlier file of the same folder, so after the listing.
    const files = watchedFs({ onOpen: (p) => void (p === path.join(root, 'README.md') && a.extra.set(later, bits)) });
    const r = await look(root, { attributes: a, fs: files });
    assert.equal(r.reason('package.json'), reason, String(bits));
    assert.ok(!files.openedPaths.includes(later) && !r.taken.has('package.json'));
    assert.equal(r.listed, r.files.length + r.leftOut.length);
  }

  // .gitignore is read before everything else of its folder.
  const root = project('stale-ignore');
  const gi = path.join(root, '.gitignore');
  const a = attributeWorld();
  const files = watchedFs();
  const list = a.source.list;
  a.source.list = async (p, max) => {
    const l = await list(p, max);
    a.extra.set(gi, 0x400000);
    return l;
  };
  const r = await look(root, { attributes: a, fs: files });
  assert.equal(r.reason('.gitignore'), 'online-only');
  assert.ok(!files.openedPaths.includes(gi));

  // Between the first and the second try of a changing file.
  const again = project('stale-retry');
  const orders = path.join(again, 'src', 'orders.ts');
  const b = attributeWorld();
  const retry = watchedFs({ onRead: (p) => {
    if (p !== orders) return;
    fs.appendFileSync(p, '// saved\n');
    b.extra.set(p, 0x400000);
  } });
  const s = await look(again, { attributes: b, fs: retry });
  assert.equal(s.reason('src/orders.ts'), 'online-only');
  assert.equal(retry.openedPaths.filter((p) => p === orders).length, 1, 'opened once, not again');

  // Every opening has its own answer directly before it.
  const c = attributeWorld();
  const order: string[] = [];
  const entry = c.source.entry;
  c.source.entry = (p) => (order.push(`ask ${p}`), entry(p));
  await look(project('stale-order'), { attributes: c, fs: watchedFs({ onOpen: (p) => void order.push(`open ${p}`) }) });
  order.forEach((x, i) => x.startsWith('open ') && assert.equal(order[i - 1], `ask ${x.slice(5)}`));
  assert.ok(order.some((x) => x.startsWith('open ')));

  // No answer is not a permission, and a change between the answer and the opening is noticed by the change time.
  const d = attributeWorld();
  const quiet = project('stale-silent');
  const silent = watchedFs({ onOpen: (p) => void (p.endsWith('README.md') && d.silent.add(path.join(quiet, 'package.json'))) });
  const q = await look(quiet, { attributes: d, fs: silent });
  assert.equal(q.reason('package.json'), 'unverified');
  assert.ok(!silent.openedPaths.includes(path.join(quiet, 'package.json')));
  const touched = await look(project('stale-touched'), { fs: watchedFs({ onOpen: (p) => void (p.endsWith('package.json') && fs.utimesSync(p, new Date(), new Date())) }) });
  assert.equal(touched.reason('package.json'), 'changed', 'same file, same size, other state');
});

test('PJ-52 a folder that becomes special is not entered, and the chosen folder and those above it must be completely on this PC (A-071-02)', async () => {
  for (const [bits, reason] of [[0x1000, 'online-only'], [0x40000, 'online-only'], [0x400000, 'online-only'], [0x400, 'link']] as const) {
    const root = project(`folder-${bits}`);
    const src = path.join(root, 'src');
    const a = attributeWorld();
    const files = watchedFs({ onOpen: (p) => void (p === path.join(root, 'README.md') && a.extra.set(src, bits)) });
    const r = await look(root, { attributes: a, fs: files });
    assert.equal(r.reason('src'), reason);
    for (const p of [...files.listed, ...files.openedPaths, ...a.asked]) assert.ok(!p.startsWith(src), p);

    // As the chosen folder and as one above it.
    for (const at of [root, path.dirname(root)]) {
      const w = attributeWorld();
      w.extra.set(at, bits);
      const f = watchedFs();
      assert.deepEqual(await openSource({ platform: HOST, attributes: w.source, fs: f }).establish(root), { problem: reason === 'link' ? 'not-plain' : 'online-only' });
      assert.deepEqual([f.listed, f.openedPaths], [[], []]);
    }
  }
  // After its turn: the whole result is void. The same for a folder above the source.
  for (const which of ['docs', '..']) {
    const root = project('folder-late');
    const a = attributeWorld();
    const files = watchedFs({ onOpen: (p) => void (p.endsWith('plan.ts') && a.extra.set(path.join(root, which), 0x400000)) });
    await assert.rejects(look(root, { attributes: a, fs: files }), (e) => e instanceof InspectionStopped && e.code === 'source-changed', which);
  }
});

test('PJ-53 folders count towards the limit of entries, and no listing is held beyond it (A-071-03)', async () => {
  const root = path.join(tempDir('pj2-folders'), 'empty');
  for (let i = 0; i < 40; i++) fs.mkdirSync(path.join(root, `d${i}`, 'e', 'f'), { recursive: true });
  const at = (entries: number, attributes = attributeWorld()): ReturnType<typeof look> => look(root, { limits: { ...LIMITS, entries }, attributes });
  const whole = await at(120);
  assert.deepEqual([whole.over, whole.listed, whole.folders, whole.identity !== null], [null, 0, 121, true], 'exactly the limit is allowed');
  for (const n of [119, 60, 40, 39, 1]) {
    const a = attributeWorld();
    const r = await at(n, a);
    assert.deepEqual([r.over, r.identity, r.digest, r.files], ['entries', null, null, []], String(n));
    assert.ok(r.folders <= n + 1, 'the walk ends at the limit');
    assert.ok(a.asked.length <= n + 1 + 1);
  }
  // A single huge folder: neither the helper nor Node returns more names than are allowed.
  const flat = path.join(tempDir('pj2-flat'), 'flat');
  for (let i = 0; i < 50; i++) writeFile(path.join(flat, `f${i}`), 'x\n');
  assert.deepEqual([NODE_SOURCE_FS.readdir(flat, 49), NODE_SOURCE_FS.readdir(flat, 50)?.length], [null, 50]);
  const files = watchedFs();
  const a = attributeWorld();
  const r = await look(flat, { limits: { ...LIMITS, entries: 49 }, fs: files, attributes: a });
  assert.deepEqual([r.over, r.digest, files.listed, files.openedPaths], ['entries', null, [], []]);
  a.source.list = async (p) => fs.readdirSync(p).slice(0, 10).map((name) => ({ name, attributes: 0x20 }));
  assert.equal((await look(flat, { limits: { ...LIMITS, entries: 49 }, attributes: a })).over, 'entries', "Node's own listing has the same bound");
});

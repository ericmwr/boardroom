/**
 * S34: Native Windows Regression Run 1 regressions (Assignment 005B.3F.3A,
 * Review 028 findings A-028-01 to A-028-05). Every test here runs on any
 * host and reproduces the Windows conditions by injection (Windows path
 * rules through path.win32, the Windows gate decision through
 * platform: 'win32', the Windows process semantics through an injected
 * observation in s13), so a cloud run would have caught each defect.
 * EC-2 only: nothing here is Windows evidence.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import test from 'node:test';
import { verifyTemp } from '../native-s3/support/boundary.ts';
import { resolveLocal, verifyLocalParent } from '../native-s3/support/container.ts';
import { evaluateGate, NATIVE_COMMAND, NATIVE_SCRIPT, nativeInvocationRefusal } from '../native-s3/support/gate.ts';
import { containerSim, fakeTemp, faults, posixContainerPorts, posixPorts, removeTemp } from './support/native-fixture-ports.ts';
import { OwnedTree, takeDeferredProblems } from './support/owned-tree.ts';
import { hostPathFor, isSimForm, SIM_ROOT, sfs, simPathFor } from './support/sim-namespace.ts';

const path = nodePath.posix;
const REPO = nodePath.resolve(import.meta.dirname, '..', '..');
/** What os.tmpdir() and mkdtemp gave the simulations on Eric's PC (shape only; the user name is a stand-in). */
const WIN_TEMP = 'C:\\Users\\tester\\AppData\\Local\\Temp';
const WIN_SIM_TEMP = `${WIN_TEMP}\\br-s3sim-AbC123`;
const WIN = { api: nodePath.win32, caseInsensitive: true };
const POSIX = { api: nodePath.posix, caseInsensitive: false };

// ------------------------------------------------------------------ A-028-01

test('A-028-01 reproduced: a Windows host path handed to POSIX ports is refused exactly as on Eric\'s PC', async () => {
  // The old fakeTemp() returned the host's real temporary folder; on Windows that is a drive-letter path.
  const f = faults();
  const r = await verifyTemp(posixPorts(WIN_SIM_TEMP, f));
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /^the temporary folder is not a plain absolute path$/, 'the first message the Architect observed');
  // The design R simulations passed the host Local stand-in as LOCALAPPDATA to ports declaring posix.
  const L = `${WIN_SIM_TEMP}\\L`;
  assert.deepEqual(resolveLocal(L, L, 'posix'), { ok: false, reason: 'LOCALAPPDATA is not a plain absolute folder path' }, 'the second message the Architect observed');
  // Production rules are unchanged: the same Windows path is plain under Windows rules.
  assert.deepEqual(resolveLocal('C:\\Users\\tester\\AppData\\Local', 'C:\\Users\\tester\\AppData\\Local', 'win32'), { ok: true, local: 'C:\\Users\\tester\\AppData\\Local' });
});

test('A-028-01 the simulated namespace never depends on the host: fakeTemp is a POSIX path under /br-sim on every host', () => {
  const t = fakeTemp();
  try {
    assert.ok(isSimForm(t), t);
    assert.ok(t.startsWith(`${SIM_ROOT}/br-s3sim-`), t);
    assert.ok(!t.includes(os.tmpdir()) && !t.includes('\\') && !/^[A-Za-z]:/.test(t), 'no host path in the simulated namespace');
    assert.equal(path.dirname(path.dirname(t)), '/', 'its ancestors are the virtual / and /br-sim');
  } finally {
    removeTemp(t);
  }
});

test('A-028-01 the simulated chain verifies identically whatever the host is (virtual ancestors, no host folder above the world)', async () => {
  const t = fakeTemp();
  try {
    const calls: { op: string; path: string }[] = [];
    const v = await verifyTemp(posixPorts(t, faults(), calls));
    assert.equal(v.ok, true, v.ok ? '' : v.reason);
    assert.deepEqual(v.ok ? v.temp.chain.map((c) => c.path) : [], ['/', SIM_ROOT], 'the recorded chain is the simulated one, never the host\'s temporary folder');
    for (const c of calls) assert.ok(isSimForm(c.path), `${c.op} ${c.path}: every port call carries a simulated path`);
    const L = path.join(t, 'L');
    sfs.mkdirSync(L);
    const p = await verifyLocalParent(posixContainerPorts(L, faults(), containerSim()));
    assert.equal(p.ok, true, p.ok ? '' : p.reason);
    sfs.rmdirSync(L);
  } finally {
    removeTemp(t);
  }
});

test('A-028-01 namespace leaks are refused and fail the world: host paths, Windows paths, relative and non-normalized paths', () => {
  const t = fakeTemp();
  try {
    for (const bad of [nodePath.join(hostFs.realpathSync(os.tmpdir()), 'x'), WIN_SIM_TEMP, `${WIN_SIM_TEMP}\\x`, 'relative/x', `${t}/../x`, `${t}/`, '/tmp/x', '/etc']) {
      assert.throws(() => sfs.lstatSync(bad), (e: NodeJS.ErrnoException) => e.code === 'ESIMLEAK', bad);
      assert.throws(() => posixPorts(t, faults()).lstat(bad), (e: NodeJS.ErrnoException) => e.code === 'ESIMLEAK', bad);
    }
  } finally {
    // 005B.3F.3B: the teardown never throws in a finally; it returns the leak and defers it to the file-level report.
    assert.ok(removeTemp(t).some((x) => /namespace leak/.test(x)), 'the world teardown reports the leak');
    assert.ok(takeDeferredProblems().some((x) => /namespace leak/.test(x)), 'and the file would fail with it (taken here: provoked on purpose)');
  }
});

test('A-028-01 the virtual folders are never created or touched on a real drive root', () => {
  const t = fakeTemp();
  try {
    assert.equal(sfs.existsSync('/'), true);
    assert.equal(sfs.existsSync(SIM_ROOT), true);
    assert.equal(sfs.existsSync(`${SIM_ROOT}/not-a-world`), false);
    assert.throws(() => sfs.mkdirSync(`${SIM_ROOT}/not-a-world`), (e: NodeJS.ErrnoException) => e.code === 'EACCES');
    assert.throws(() => sfs.mkdirSync(SIM_ROOT), (e: NodeJS.ErrnoException) => e.code === 'EACCES');
    assert.throws(() => sfs.readdirSync(SIM_ROOT), (e: NodeJS.ErrnoException) => e.code === 'EACCES', 'a virtual folder is never listed');
    assert.equal(posixPorts(t, faults()).lstat('/').kind, 'dir');
  } finally {
    removeTemp(t);
  }
  // Nothing named br-sim exists at the real root of this host (on Windows: of the current drive).
  assert.equal(hostFs.existsSync(nodePath.resolve('/br-sim')), false);
});

test('A-028-01 translation with Windows host rules (path.win32), proven on any host', () => {
  const root = `${SIM_ROOT}/br-s3sim-AbC123`;
  assert.equal(hostPathFor(root, WIN_SIM_TEMP, root, WIN), WIN_SIM_TEMP);
  assert.equal(hostPathFor(root, WIN_SIM_TEMP, `${root}/b/wr/attempts`, WIN), `${WIN_SIM_TEMP}\\b\\wr\\attempts`);
  assert.throws(() => hostPathFor(root, WIN_SIM_TEMP, '/br-sim/other/x', WIN), /ESIMLEAK/);
  // Junction targets as Windows reports them: plain, \\?\-prefixed or \??\-prefixed, any case.
  for (const target of [`${WIN_SIM_TEMP}\\b\\sib`, `\\\\?\\${WIN_SIM_TEMP}\\b\\sib`, `\\??\\${WIN_SIM_TEMP}\\b\\sib`, `${WIN_SIM_TEMP.toUpperCase()}\\b\\sib`]) {
    assert.equal(simPathFor(root, WIN_SIM_TEMP, target, WIN), `${root}/b/sib`, target);
  }
  assert.equal(simPathFor(root, WIN_SIM_TEMP, 'C:\\Users\\tester\\AppData\\Local\\Temp\\br-s3sim-Other\\x', WIN), null, 'another folder is outside');
  assert.equal(simPathFor(root, WIN_SIM_TEMP, `${WIN_SIM_TEMP}\\..\\x`, WIN), null);
  assert.equal(simPathFor(root, WIN_SIM_TEMP, `${WIN_SIM_TEMP}x\\y`, WIN), null, 'a sibling with a longer name is outside');
  // POSIX host rules: case-sensitive, '/' only.
  assert.equal(simPathFor(root, '/tmp/br-s3sim-AbC123', '/tmp/br-s3sim-AbC123/b', POSIX), `${root}/b`);
  assert.equal(simPathFor(root, '/tmp/br-s3sim-AbC123', '/TMP/br-s3sim-AbC123/b', POSIX), null);
});

test('A-028-01 source rule: simulation tests build simulated paths with path.posix and touch real files only through the facade or hostFs', () => {
  const dir = nodePath.join(REPO, 'test', 's3');
  const users = hostFs.readdirSync(dir).filter((f) => f.endsWith('.test.ts')).filter((f) => /\b(posixPorts|posixContainerPorts|fakeTemp)\b/.test(hostFs.readFileSync(nodePath.join(dir, f), 'utf8')));
  assert.ok(users.length >= 9, users.join(', '));
  for (const f of users) {
    const text = hostFs.readFileSync(nodePath.join(dir, f), 'utf8');
    if (f === 's24-native-gate.test.ts') continue; // uses only the token constants; spawns the runner with host paths
    assert.doesNotMatch(text, /^import path from 'node:path';/m, `${f}: the host path module is never the simulated one`);
    assert.doesNotMatch(text, /^import fs from 'node:fs';/m, `${f}: real file access is explicit (hostFs) or through the simulated facade (sfs)`);
    // s34 feeds host paths on purpose, to prove they are refused as leaks.
    if (f !== 's34-host-independence.test.ts') assert.doesNotMatch(text, /os\.tmpdir\(\)/, `${f}: the host temporary folder never enters a simulation`);
    if (/\bfakeTemp\(\)/.test(text) && /\bpath\./.test(text)) assert.match(text, /const path = nodePath\.posix;/, `${f}: simulated paths use path.posix`);
  }
  const ports = hostFs.readFileSync(nodePath.join(dir, 'support', 'native-fixture-ports.ts'), 'utf8');
  assert.doesNotMatch(ports, /os\.tmpdir|import os from/, 'the ports never read the host temporary folder');
  assert.doesNotMatch(ports, /\bfs\.(mkdirSync|rmdirSync|unlinkSync|realpathSync|readlinkSync)\(p\)/, 'every real file operation of the ports translates first');
});

// ------------------------------------------------------------------ A-028-03

test('A-028-03 reproduced with Windows platform evidence: stage E with no npm lifecycle variables is refused (it ran on Eric\'s PC)', () => {
  const base = { platform: 'win32' as const, fingerprint: '0123456789abcdef', stageCPassed: () => ({ ok: true as const }), testHelper: { sha256Prefix: '1111222233334444', pinMatches: true } };
  for (const argv of [['--stage', 'E'], ['--stage', 'A'], ['--stage', 'B', '--confirm-read-only']]) {
    const g = evaluateGate({ ...base, argv, env: {} });
    assert.equal(g.ok, false, argv.join(' '));
    assert.match((g as { reason: string }).reason, /not started by npm \(no npm lifecycle evidence\)/);
  }
  assert.equal(nativeInvocationRefusal({ npm_lifecycle_event: NATIVE_SCRIPT, npm_lifecycle_script: NATIVE_COMMAND }), null);
  assert.match(nativeInvocationRefusal({ npm_lifecycle_event: NATIVE_SCRIPT }) ?? '', /script line is missing/);
  assert.match(nativeInvocationRefusal({ npm_lifecycle_script: NATIVE_COMMAND }) ?? '', /no lifecycle event/);
  assert.match(nativeInvocationRefusal({ npm_lifecycle_event: NATIVE_SCRIPT, npm_lifecycle_script: 'node tools/native-s3/run.ts --stage E' }) ?? '', /not the native:s3 command/);
  assert.match(nativeInvocationRefusal({ npm_lifecycle_event: 'test:all', npm_lifecycle_script: 'node tools/test-all/run.ts' }) ?? '', /started from "test:all"/);
  // --list stays available without npm evidence: it prints definitions only.
  assert.deepEqual(evaluateGate({ ...base, argv: ['--list'], env: {} }), { ok: true, list: true });
  // The package script is exactly the command the gate expects.
  const pkg = JSON.parse(hostFs.readFileSync(nodePath.join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts[NATIVE_SCRIPT], NATIVE_COMMAND);
});

// ------------------------------------------------------------------ A-028-05

test('A-028-05 proven-ownership teardown: only recorded objects with their recorded identity are removed; nothing is listed', () => {
  const t = OwnedTree.create('br-s3t-s34-');
  const a = nodePath.join(t.root, 'a');
  t.mkdir(a);
  t.createFile(nodePath.join(a, 'f.txt'), 'x');
  // An object this test did not record (made by "someone else"): kept, and its folder too.
  hostFs.writeFileSync(nodePath.join(a, 'stranger.txt'), 'not ours');
  const r = t.dispose();
  assert.deepEqual(r.removed, [`${nodePath.basename(t.root)}/a/f.txt`]);
  assert.equal(r.left.length, 2, r.left.join('; '));
  assert.match(r.left[0]!, /a: not removed \((ENOTEMPTY|EEXIST): contains objects this test did not create\)/);
  assert.ok(hostFs.existsSync(nodePath.join(a, 'stranger.txt')), 'never removed');
  // Clean up the stand-in stranger by hand (this test made it), then the rest by a fresh tree record.
  hostFs.unlinkSync(nodePath.join(a, 'stranger.txt'));
  hostFs.rmdirSync(a);
  hostFs.rmdirSync(t.root);
});

test('A-028-05 a replaced object (same name, new identity) is never removed', () => {
  const t = OwnedTree.create('br-s3t-s34-');
  const f = nodePath.join(t.root, 'f.txt');
  t.createFile(f, 'ours');
  hostFs.unlinkSync(f);
  hostFs.writeFileSync(f, 'replacement'); // not recorded
  const r = t.dispose();
  assert.ok(r.left.some((l) => /f\.txt: not removed: the object there is not the one this test created/.test(l)), r.left.join('; '));
  assert.equal(hostFs.readFileSync(f, 'utf8'), 'replacement');
  hostFs.unlinkSync(f);
  hostFs.rmdirSync(t.root);
});

test('A-028-05 a link is removed as itself, never followed', () => {
  const t = OwnedTree.create('br-s3t-s34-');
  const outside = OwnedTree.create('br-s3t-s34-');
  const keep = nodePath.join(outside.root, 'keep.txt');
  outside.createFile(keep, 'k');
  const link = nodePath.join(t.root, 'j');
  t.symlink(outside.root, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.deepEqual(t.dispose().left, []);
  assert.equal(hostFs.readFileSync(keep, 'utf8'), 'k', 'the target and its content are untouched');
  assert.deepEqual(outside.dispose().left, []);
});

test('A-028-05 cloud fixture prefixes never collide with the native suite\'s br-s3- namespace', () => {
  for (const f of ['s20-store-lock-location.test.ts', 's21-review-024.test.ts']) {
    const text = hostFs.readFileSync(nodePath.join(REPO, 'test', 's3', f), 'utf8');
    assert.doesNotMatch(text, /mkdtempSync/, `${f}: fixtures come from OwnedTree only`);
    assert.doesNotMatch(text, /'br-s3-s2[01]-'/, f);
  }
  assert.throws(() => OwnedTree.create('br-s3-'), /refused/, 'a bare br-s3- prefix is not a test fixture name');
  const ports = hostFs.readFileSync(nodePath.join(REPO, 'test', 's3', 'support', 'fs-ports.ts'), 'utf8');
  assert.match(ports, /export const FIXTURE_PREFIX = 'br-s3t-';/);
  assert.ok(!'br-s3t-'.startsWith('br-s3-') && !'br-s3sim-'.startsWith('br-s3-') && !'br-s3ev-'.startsWith('br-s3-'));
});

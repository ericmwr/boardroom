import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { resolveExecutable, isDispatchableKind } from '../../src/m0/resolve-executable.ts';
import { checkExecutionPolicy, runAttempt } from '../../src/m0/spawn-attempt.ts';
import { IS_WINDOWS, POLICY, fakeSpec, harness, newRunId, parseReplyJson, tempDir } from './helpers.ts';

function makeFile(dir: string, name: string, content: string | Buffer, mode = 0o755): string {
  const p = path.join(dir, name);
  fs.writeFileSync(p, content);
  fs.chmodSync(p, mode);
  return p;
}

test('T1 executable resolution', async (t) => {
  await t.test('explicit absolute path wins over PATH search', () => {
    const a = tempDir('t1a');
    const b = tempDir('t1b');
    const onPath = makeFile(a, IS_WINDOWS ? 'tool.exe' : 'tool', IS_WINDOWS ? Buffer.from('MZ..') : '#!/bin/sh\n');
    const explicit = makeFile(b, IS_WINDOWS ? 'tool.exe' : 'tool', IS_WINDOWS ? Buffer.from('MZ..') : '#!/bin/sh\n');
    const r = resolveExecutable('tool', { explicitPath: explicit, pathValue: a });
    assert.equal(r.absolutePath, explicit);
    assert.equal(r.source, 'explicit');
    assert.notEqual(r.absolutePath, onPath);
  });

  await t.test('relative explicit path is rejected', () => {
    const r = resolveExecutable('tool', { explicitPath: 'bin/tool' });
    assert.equal(r.absolutePath, null);
    assert.match(r.rejectedReason ?? '', /absolute/);
  });

  await t.test('command names containing directory separators are rejected', () => {
    for (const bad of ['../tool', 'dir/tool', 'dir\\tool']) {
      const r = resolveExecutable(bad, { pathValue: '/usr/bin' });
      assert.equal(r.absolutePath, null, bad);
      assert.ok(r.rejectedReason);
    }
  });

  await t.test('missing executable resolves to launcherKind "missing" (not an error)', () => {
    const empty = tempDir('t1empty');
    const r = resolveExecutable('definitely-not-installed-boardroom', { pathValue: empty });
    assert.equal(r.absolutePath, null);
    assert.equal(r.launcherKind, 'missing');
    assert.equal(r.source, 'none');
  });

  await t.test('PATH search ignores relative PATH entries and finds the first match in order', () => {
    const a = tempDir('t1p1');
    const b = tempDir('t1p2');
    const delim = IS_WINDOWS ? ';' : ':';
    const content = IS_WINDOWS ? Buffer.from('MZ..') : '#!/bin/sh\n';
    const name = IS_WINDOWS ? 'tool2.exe' : 'tool2';
    makeFile(a, name, content);
    makeFile(b, name, content);
    const r = resolveExecutable('tool2', { pathValue: ['.', 'relative/dir', a, b].join(delim) });
    assert.equal(r.absolutePath, path.join(a, name));
    assert.deepEqual(r.otherCandidates, [path.join(b, name)]);
  });

  await t.test('POSIX: non-executable files are skipped; ELF and #! are classified', { skip: IS_WINDOWS ? 'POSIX-only check' : false }, () => {
    const d = tempDir('t1posix');
    makeFile(d, 'noexec', '#!/bin/sh\n', 0o644);
    assert.equal(resolveExecutable('noexec', { pathValue: d }).launcherKind, 'missing');
    makeFile(d, 'scripty', '#!/usr/bin/env node\n');
    const s = resolveExecutable('scripty', { pathValue: d });
    assert.equal(s.launcherKind, 'script');
    assert.equal(s.isShim, true);
    const n = resolveExecutable('node', { explicitPath: process.execPath });
    assert.equal(n.launcherKind, 'native');
    assert.equal(n.isShim, false);
  });

  await t.test('Windows rules (emulated on any OS): PATHEXT order, .cmd/.ps1 shims reported, real .exe preferred', () => {
    const d = tempDir('t1win');
    makeFile(d, 'codex.cmd', '@echo off\r\n');
    makeFile(d, 'codex.ps1', 'Write-Output 1\r\n');
    const shimOnly = resolveExecutable('codex', { platform: 'win32', pathValue: d, pathDelimiter: '|', pathExt: '.COM;.EXE;.BAT;.CMD' });
    assert.equal(shimOnly.launcherKind, 'cmd');
    assert.equal(shimOnly.isShim, true);
    assert.equal(isDispatchableKind(shimOnly.launcherKind, 'win32'), false);
    assert.ok(shimOnly.otherCandidates.some((c) => c.endsWith('codex.ps1')));

    const d2 = tempDir('t1win2');
    makeFile(d, 'claude.cmd', '@echo off\r\n');
    makeFile(d2, 'claude.exe', Buffer.from([0x4d, 0x5a, 0x90, 0x00]));
    // Default Windows delimiter (';'), as on a real Windows PATH.
    const both = resolveExecutable('claude', { platform: 'win32', pathValue: [d, d2].join(';'), pathExt: '.EXE;.CMD' });
    assert.equal(both.launcherKind, 'exe', 'a real .exe later on PATH is preferred over an earlier .cmd shim');
    assert.ok(both.otherCandidates.some((c) => c.endsWith('claude.cmd')), 'the shim is still reported');
    const exe = resolveExecutable('claude', { platform: 'win32', pathValue: d2, pathDelimiter: '|', pathExt: '.EXE;.CMD' });
    assert.equal(exe.launcherKind, 'exe');
    assert.equal(exe.isShim, 'unknown', 'a native .exe is not identifiable as a shim without a .shim sidecar');
    makeFile(d2, 'claude.shim', 'path = x\r\n');
    assert.equal(resolveExecutable('claude', { platform: 'win32', pathValue: d2, pathDelimiter: '|', pathExt: '.EXE' }).isShim, true);

    makeFile(d2, 'grok.exe', 'not a PE file');
    assert.equal(resolveExecutable('grok', { platform: 'win32', pathValue: d2, pathDelimiter: '|', pathExt: '.EXE' }).launcherKind, 'other');
  });

  await t.test('Windows PATH handling uses host-native directories: quoted and relative entries, PATHEXT case, delimiter (002.3)', () => {
    // Regression for the 002.2 Windows failure: directories come from the host
    // (C:\... on Windows, /tmp/... elsewhere) and must be accepted as absolute.
    const d = tempDir('t1winpath');
    makeFile(d, 'shimtool.CMD', '@echo off\r\n');
    makeFile(d, 'tool.exe', Buffer.from([0x4d, 0x5a, 0x90, 0x00]));
    assert.equal(path.isAbsolute(d), true, 'the temporary directory is absolute for the host');
    const pathValue = ['', 'relative-dir', '.', `"${d}"`].join(';');
    const r = resolveExecutable('tool', { platform: 'win32', pathValue, pathExt: '.com;.exe' });
    assert.equal(r.launcherKind, 'exe', 'a quoted absolute entry is searched; empty, "." and relative entries are ignored');
    assert.equal(r.absolutePath, path.join(d, 'tool.exe'));
    assert.equal(resolveExecutable('tool', { platform: 'win32', pathValue: 'relative-dir;.', pathExt: '.EXE' }).launcherKind, 'missing');
    // A shim stays a shim, whatever the case of its extension, and is never dispatchable.
    const shim = resolveExecutable('shimtool', { platform: 'win32', pathValue: d, pathExt: '.EXE;.CMD' });
    if (shim.launcherKind !== 'missing') {
      // Case-sensitive file systems (Linux) do not match "shimtool.cmd" to "shimtool.CMD".
      assert.equal(isDispatchableKind(shim.launcherKind, 'win32'), false);
    }
    if (IS_WINDOWS) {
      // Native Windows: the host defaults (';' delimiter, process PATHEXT) resolve the same file.
      assert.equal(resolveExecutable('tool', { pathValue: d }).launcherKind, 'exe');
      assert.equal(resolveExecutable('shimtool', { pathValue: d }).launcherKind, 'cmd');
    }
  });
});

test('T2 subprocess creation: shell disabled, hidden window, empty per-attempt cwd', async () => {
  const runId = newRunId('t2');
  const ctx = harness({ runIds: [runId] });
  const r = await runAttempt(fakeSpec({ scenario: 'whoami', runId }), ctx);
  assert.equal(r.outcome, 'success');
  assert.equal(r.dispatched, true);
  const who = parseReplyJson<{ cwd: string; cwdEntries: string[] }>(r.replyText);
  assert.deepEqual(who.cwdEntries, [], 'per-attempt working directory is empty at start');
  assert.equal(fs.realpathSync.native(who.cwd).toLowerCase(), fs.realpathSync.native(r.cwd!).toLowerCase());
  assert.ok(r.cwd!.startsWith(ctx.workRoot), 'cwd is created under the harness work root');

  // The launch path is hard-wired to shell: false and windowsHide: true.
  const source = fs.readFileSync(new URL('../../src/m0/spawn-attempt.ts', import.meta.url), 'utf8');
  assert.match(source, /shell: false/);
  assert.match(source, /windowsHide: true/);
  assert.doesNotMatch(source, /shell: true/);
  assert.doesNotMatch(source, /\bexec\(|execSync\(/, 'no shell-based exec helpers in the launch path');

  // A second attempt gets a different, also empty, directory.
  const r2 = await runAttempt(fakeSpec({ scenario: 'whoami', runId, turnKey: 'turn-2' }), ctx);
  assert.notEqual(r2.cwd, r.cwd);
});

test('T3 safe argument handling', async (t) => {
  await t.test('hostile arguments arrive unchanged through an argument array', async () => {
    const runId = newRunId('t3');
    const ctx = harness({ runIds: [runId] });
    const hostile = [
      'double "quoted" text',
      "single 'quoted' text",
      'a & b && c',
      'pipe | more',
      '%PATH% and %USERPROFILE%',
      '$HOME and $(whoami) and `id`',
      'caret ^ escape ^^',
      'semi; rm -rf /tmp/nothing',
      'redirect > out.txt < in.txt',
      'line one\nline two',
      'Unicode: café 漢字 🙂',
      '--looks-like-a-flag',
      '-x',
      '',
      'trailing backslash \\',
      '"\\"nested\\" quotes"',
    ];
    const r = await runAttempt(fakeSpec({ scenario: 'args-echo', scenarioArgs: hostile, runId }), ctx);
    assert.equal(r.outcome, 'success');
    const echoed = parseReplyJson<{ argv: string[] }>(r.replyText);
    assert.deepEqual(echoed.argv, hostile);
    // No file was created by a redirect: the cwd stays empty.
    assert.deepEqual(fs.readdirSync(r.cwd!), []);
  });

  await t.test('.cmd/.bat/.ps1 launchers are refused for dispatch on Windows', () => {
    for (const kind of ['cmd', 'bat', 'ps1', 'other', 'missing'] as const) {
      assert.equal(isDispatchableKind(kind, 'win32'), false, kind);
    }
    assert.equal(isDispatchableKind('exe', 'win32'), true);
    const refusal = checkExecutionPolicy(
      { executable: { name: 'x', absolutePath: 'C:\\tools\\x.cmd', launcherKind: 'cmd', source: 'explicit', isShim: true, otherCandidates: [] }, args: [POLICY.fakeProviderScript] },
      POLICY,
      'win32',
    );
    assert.match(refusal ?? '', /not dispatchable/);
  });
});

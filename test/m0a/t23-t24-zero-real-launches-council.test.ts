import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { buildFirstRoundInputs, type HistoryMessage } from '../../src/m0/council-input.ts';
import { resolveExecutable, resolveExplicit } from '../../src/m0/resolve-executable.ts';
import { checkExecutionPolicy, getLaunchLog, runAttempt } from '../../src/m0/spawn-attempt.ts';
import { FAKE_PROVIDER, IS_WINDOWS, POLICY, REPO_ROOT, SAFE_CHILD_PATH, fakeSpec, harness, newRunId, tempDir } from './helpers.ts';

test('T23 zero real launches', async (t) => {
  await t.test('an executable named like a genuine provider is refused before spawn and never runs', { skip: IS_WINDOWS ? 'uses a POSIX shell-script stand-in' : false }, async () => {
    const dir = tempDir('t23');
    const marker = path.join(dir, 'RAN');
    for (const name of ['codex', 'claude', 'grok']) {
      const exe = path.join(dir, name);
      fs.writeFileSync(exe, `#!/bin/sh\necho ran > "${marker}"\n`);
      fs.chmodSync(exe, 0o755);
      const runId = newRunId('t23');
      const ctx = harness({ runIds: [runId] });
      const before = getLaunchLog().length;
      const spec = { ...fakeSpec({ scenario: 'echo', runId }), executable: resolveExecutable(name, { pathValue: dir }), args: ['-p'] };
      const r = await runAttempt(spec, ctx);
      assert.equal(r.outcome, 'unsupported', name);
      assert.equal(r.dispatched, false);
      assert.equal(getLaunchLog().length, before, 'spawn counter unchanged');
      assert.equal(fs.existsSync(marker), false, 'the stand-in was never executed');
    }
  });

  await t.test('the policy only admits the Node runtime running the fake provider script', () => {
    const node = resolveExplicit('node', process.execPath);
    assert.equal(checkExecutionPolicy({ executable: node, args: [FAKE_PROVIDER, 'echo'] }, POLICY), null);
    assert.match(checkExecutionPolicy({ executable: node, args: ['-e', 'console.log(1)'] }, POLICY) ?? '', /fake provider/);
    assert.match(checkExecutionPolicy({ executable: node, args: [path.join(REPO_ROOT, 'tools', 'diagnostics', 'run.ts')] }, POLICY) ?? '', /fake provider/);
    assert.match(checkExecutionPolicy({ executable: node, args: [] }, POLICY) ?? '', /fake provider/);
    const other = { ...node, absolutePath: path.join(tempDir('t23b'), IS_WINDOWS ? 'node.exe' : 'node') };
    assert.match(checkExecutionPolicy({ executable: other, args: [FAKE_PROVIDER] }, POLICY) ?? '', /only the fake provider/);
    const named = { ...node, absolutePath: path.join(path.dirname(process.execPath), IS_WINDOWS ? 'claude.exe' : 'claude') };
    assert.match(checkExecutionPolicy({ executable: named, args: [FAKE_PROVIDER] }, POLICY) ?? '', /genuine provider/);
  });

  await t.test('the PATH given to test children contains no provider executable', () => {
    for (const name of ['codex', 'claude', 'grok']) {
      const r = resolveExecutable(name, { pathValue: SAFE_CHILD_PATH });
      assert.equal(r.absolutePath, null, `${name} must not be reachable from the test child PATH`);
    }
  });

  await t.test('every process created in this test file was the fake provider', async () => {
    const runId = newRunId('t23log');
    const ctx = harness({ runIds: [runId] });
    await runAttempt(fakeSpec({ scenario: 'echo', runId, stdinText: 'x' }), ctx);
    const log = getLaunchLog();
    assert.ok(log.length >= 1);
    for (const l of log) {
      assert.match(l.executableBaseName, /^node(\.exe)?$/i);
      assert.doesNotMatch(l.executableBaseName, /codex|claude|grok/i);
      // 004A: on Windows every target is started by the pinned containment launcher, never directly.
      if (IS_WINDOWS) assert.match(l.launcher ?? '', /^boardroom-job-launcher(-faults)?\.exe$/);
      else if (l.launcher !== null) assert.equal(l.launcher, 'fake-launcher.mjs', 'cloud protocol tests use the fake launcher');
    }
  });

  await t.test('only spawn-attempt.ts creates provider processes; helper commands use fixed absolute paths', () => {
    const dir = path.join(REPO_ROOT, 'src', 'm0');
    for (const f of fs.readdirSync(dir)) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      const spawns = src.match(/\bspawn\(/g)?.length ?? 0;
      if (f === 'spawn-attempt.ts') assert.equal(spawns, 1, 'exactly one spawn call site');
      else assert.equal(spawns, 0, `${f} must not spawn`);
      assert.doesNotMatch(src, /\bexecSync\(|\bspawnSync\(|(?<![.\w])exec\(|shell:\s*true/, f);
      if (f === 'process-tree.ts') {
        const calls = [...src.matchAll(/execFileText\(([^,]+),/g)].map((m) => m[1]!.trim()).filter((c) => !c.startsWith('file'));
        assert.deepEqual([...new Set(calls)].sort(), ["'/bin/ps'", 'windowsPowerShellPath()', 'windowsTaskkillPath()'].sort());
      } else {
        assert.doesNotMatch(src, /\bexecFile\(/, f);
      }
    }
  });
});

test('T24 independent Council inputs (input level only)', async (t) => {
  const history: HistoryMessage[] = [
    { id: 'm1', channelId: 'ch-1', author: 'human', text: 'Earlier question in this channel' },
    { id: 'm2', channelId: 'ch-1', author: 'claude', runId: 'run-old', text: 'Earlier answer (prior run)' },
    { id: 'm3', channelId: 'ch-2', author: 'human', text: 'A different channel: must not leak' },
    { id: 'm4', channelId: 'ch-1', author: 'codex', runId: 'run-now', text: 'PEER ANSWER from the current round' },
  ];
  Object.freeze(history);
  const params = {
    runId: 'run-now',
    channelId: 'ch-1',
    question: 'A food bank has 1,260 cans and packs 48 per box. How many boxes?',
    history,
    participants: ['codex', 'claude', 'grok'],
    markers: { codex: 'MK-codex-01', claude: 'MK-claude-02', grok: 'MK-grok-03' },
  };
  const snaps = buildFirstRoundInputs(params);

  await t.test('three snapshots from the same frozen history contain no peer answers and no other channel', () => {
    assert.equal(snaps.length, 3);
    for (const s of snaps) {
      const ids = s.messages.map((m) => m.id);
      assert.deepEqual(ids, ['m1', 'm2']);
      const text = JSON.stringify(s);
      assert.ok(!text.includes('PEER ANSWER'));
      assert.ok(!text.includes('must not leak'));
    }
    assert.equal(new Set(snaps.map((s) => s.contentSha256)).size, 1, 'identical shared content for every participant');
  });

  await t.test('each snapshot carries only its own marker', () => {
    for (const s of snaps) {
      const text = JSON.stringify(s);
      for (const [p, m] of Object.entries(params.markers)) {
        if (p === s.participant) assert.equal(s.channelMarker, m);
        else assert.ok(!text.includes(m), `${s.participant} must not see ${p}'s marker`);
      }
    }
  });

  await t.test('snapshots are immutable and independent of each other and of later history', () => {
    assert.ok(Object.isFrozen(snaps[0]));
    assert.ok(Object.isFrozen(snaps[0]!.messages[0]));
    assert.throws(() => {
      (snaps[0]!.messages as HistoryMessage[]).push({ id: 'x', channelId: 'ch-1', author: 'evil', text: 'x' });
    });
    assert.notEqual(snaps[0]!.messages, snaps[1]!.messages);
    assert.notEqual(snaps[0]!.messages[0], snaps[1]!.messages[0]);
    const later = buildFirstRoundInputs({ ...params, history: [...history, { id: 'm5', channelId: 'ch-1', author: 'grok', runId: 'run-now', text: 'another peer answer' }] });
    assert.equal(later[0]!.contentSha256, snaps[0]!.contentSha256, 'current-run additions never change first-round inputs');
  });

  await t.test('duplicate or shared markers are rejected', () => {
    assert.throws(() => buildFirstRoundInputs({ ...params, markers: { codex: 'same', claude: 'same', grok: 'x' } }), /unique/);
    assert.throws(() => buildFirstRoundInputs({ ...params, participants: ['codex', 'codex', 'grok'] }), /duplicate/);
  });
});

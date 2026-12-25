/** Assignment 010B: launch, normal end, stop, budget and competing attempts. Cloud evidence only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { withAttemptTemp } from '../../src/m0/child-env.ts';
import { runAttempt, stopAllAttempts } from '../../src/m0/spawn-attempt.ts';
import { fakeSpec, newRunId, parseReplyJson, sleep, survivors, tempDir, watchPids, winFakeSpec } from '../m0a/helpers.ts';
import { SDDL_A, SDDL_DEFAULT_INHERITED, WORK_ROOT } from '../readiness/helpers.ts';
import { assertWithheld, attemptNames, ATTEMPTS, attemptsUsed, bench, entriesOf, folderOf, kinds, run, SKIP } from './support.ts';

test('AT-01 a successful attempt runs in its own folder with its own TEMP and TMP, which is removed afterwards (RW-L13, RW-L27)', { skip: SKIP }, async () => {
  const b = await bench('ok');
  const parentEnv = { ...fakeParent(), TEMP: '/user-temp', Tmp: '/user-temp', GIT_DIR: '/x', GIT_WORK_TREE: '/x' };
  const r = await run(b, { parentEnv });
  assert.equal(r.outcome, 'success', r.diagnostics.reasons.join('; '));
  const id = r.attemptId!;
  const cwd = b.host(folderOf(id));
  const seen = parseReplyJson<Record<string, unknown>>(r.replyText);
  assert.deepEqual(seen, { cwd, entries: ['note.txt', 'sub', 'tmp'], TEMP: path.join(cwd, 'tmp'), TMP: path.join(cwd, 'tmp'), osTmp: path.join(cwd, 'tmp'), git: 0 });
  assert.deepEqual(r.workdir, { verdict: 'verified', class: 'none', reason: 'complete', removed: true, eligible: true, eligibilityReason: 'verified' });
  assert.deepEqual(attemptNames(b), []);
  const k = kinds(b.journal, id).filter((e) => !['spawn', 'identity', 'containment', 'descendants'].includes(e as string));
  assert.deepEqual(k, ['reserve', 'workdir-intent', 'workdir', 'workdir-verified', 'dispatch', 'accept', 'close', 'workdir-integrity', 'workdir-cleanup', 'workdir-removed', 'workdir-final', 'eligibility']);
  const integrity = entriesOf(b.journal, id).find((e) => e.e === 'workdir-integrity')!;
  assert.deepEqual([integrity.files, integrity.folders, integrity.links], [3, 3, 0]);
  // Children first, one call per object, no recursive call.
  assert.deepEqual(b.calls.filter((c) => c.startsWith('rmdir')).at(-1), `rmdir a-${id}`);
  assert.equal(b.calls.filter((c) => !c.startsWith('mkdir')).length, 7);
  // Nothing from inside the folder and no path reaches the attempt journal.
  assert.doesNotMatch(fs.readFileSync(b.journal, 'utf8'), /note\.txt|scratch|BoardroomRuntime|attempts/);
  assert.equal(attemptsUsed(b), 1);
});

const fakeParent = (): Record<string, string> => ({ PATH: process.env.PATH ?? '', HOME: tempDir('home'), TMPDIR: '/user-temp', SystemRoot: 'C:\\Windows' });

test('AT-02 withAttemptTemp replaces every spelling and always sets TEMP and TMP (AM-5)', () => {
  const plan = { env: { Path: 'p', temp: 'u', Tmp: 'u' }, passedNames: ['Path', 'temp', 'Tmp'], droppedNames: ['X'], addedNames: ['CLAUDE_CONFIG_DIR'] };
  assert.deepEqual(withAttemptTemp(plan, 'T'), { env: { Path: 'p', TEMP: 'T', TMP: 'T' }, passedNames: ['Path'], droppedNames: ['X'], addedNames: ['CLAUDE_CONFIG_DIR', 'TEMP', 'TMP'] });
  assert.deepEqual(plan.env, { Path: 'p', temp: 'u', Tmp: 'u' }, 'the given plan is not changed');
  assert.deepEqual(withAttemptTemp({ ...plan, env: {} }, 'T').env, { TEMP: 'T', TMP: 'T' });
});

test('AT-03 no launch, no reservation and no budget use unless the work root is OK (R6) at that moment', { skip: SKIP }, async (t) => {
  const b = await bench('root');
  const refused = async (reason: RegExp): Promise<void> => {
    const r = await run(b);
    assert.equal(r.outcome, 'blocked_isolation');
    assert.match(r.diagnostics.reasons[0]!, reason);
    assert.equal(r.attemptId, null);
    assert.equal(r.workdir, undefined);
    assert.equal(attemptsUsed(b), 0);
    assert.deepEqual(attemptNames(b), []);
  };
  await t.test('a work-root writer is active', async () => {
    b.presence.value = { kind: 'active' } as typeof b.presence.value;
    await refused(/^work-root-uncertain$/);
    b.presence.value = { kind: 'none' };
  });
  await t.test('an entry in the work root that Boardroom did not create', async () => {
    const p = b.host(`${WORK_ROOT}\\other`);
    fs.writeFileSync(p, '');
    await refused(/^work-root-/);
    fs.unlinkSync(p);
  });
  await t.test('attempts\\ was replaced', async () => {
    const p = b.host(ATTEMPTS);
    fs.renameSync(p, `${p}-old`);
    fs.mkdirSync(p);
    await refused(/^work-root-/);
    fs.rmdirSync(p);
    fs.renameSync(`${p}-old`, p);
  });
  await t.test('the marker is gone', async () => {
    const p = b.host(`${WORK_ROOT}\\boardroom-work-root.json`);
    fs.renameSync(p, `${b.x.w.root}/marker`);
    await refused(/^work-root-/);
    fs.renameSync(`${b.x.w.root}/marker`, p);
  });
  await t.test('and it launches again when all of that is put back', async () => {
    assert.equal((await run(b)).outcome, 'success');
  });
});

test('AT-04 without a start-up pass nothing is launched', { skip: SKIP }, async () => {
  const b = await bench('nostart', { start: false });
  const r = await run(b);
  assert.deepEqual([r.outcome, r.diagnostics.reasons], ['blocked_isolation', ['startup-pass-needed']]);
  await b.folders.startup();
  await assert.rejects(b.folders.startup(), /once per process/);
  assert.equal((await run(b)).outcome, 'success');
});

test('AT-05 timeout and Stop: the folder is released only after the job is empty; the attempt stays counted (RW-L18)', { skip: SKIP }, async (t) => {
  const b = await bench('stop');
  await t.test('timeout with a grandchild', async () => {
    const pidFile = path.join(tempDir('pids'), 'pids');
    const w = watchPids(pidFile, 15_000);
    let aliveAtInventory: number | null = null;
    b.probes.before = (nodes) => {
      // The first probe after the launch: every process of the attempt must be gone by then.
      if (aliveAtInventory === null && fs.existsSync(pidFile)) aliveAtInventory = fs.readFileSync(pidFile, 'utf8').split('\n').filter((l) => l !== '' && isAlive(Number(l.split(' ')[1]))).length;
      void nodes;
    };
    const r = await run(b, { scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile, '--lifetime', '15000'], deadlineMs: 1_500 });
    b.probes.before = undefined;
    assert.equal(r.outcome, 'timed_out');
    assert.equal(aliveAtInventory, 0);
    assert.equal((await survivors(w)).alive.length, 0);
    assertWithheld(b, r);
    assert.deepEqual([r.workdir!.verdict, r.workdir!.removed, r.workdir!.eligibilityReason], ['verified', true, 'no-accepted-reply']);
  });
  await t.test('Stop while running', async () => {
    const stop = new AbortController();
    const p = run(b, { scenario: 'slow', signal: stop.signal });
    await sleep(700);
    stop.abort();
    const r = await p;
    assert.equal(r.outcome, 'cancelled');
    assertWithheld(b, r);
    assert.equal(r.workdir!.removed, true);
  });
  assert.equal(attemptsUsed(b), 2);
  assert.deepEqual(attemptNames(b), []);
});

function isAlive(pid: number): boolean {
  try {
    return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return false;
  }
}

test('AT-06 a stop request is honoured at every point without a process', { skip: SKIP }, async (t) => {
  await t.test('while the work root is checked: nothing reserved', async () => {
    const b = await bench('stop-admit');
    const stop = new AbortController();
    b.probes.before = () => stop.abort();
    const r = await run(b, { signal: stop.signal });
    assert.deepEqual([r.outcome, r.attemptId, attemptsUsed(b)], ['cancelled', null, 0]);
  });
  await t.test('while the folder is verified: never dispatched, folder removed, attempt counted', async () => {
    const b = await bench('stop-prepare');
    b.probes.before = (nodes) => {
      if (nodes.some((n) => n.path.endsWith('\\tmp'))) void stopAllAttempts();
    };
    const r = await run(b);
    assert.deepEqual([r.outcome, r.dispatched, r.workdir!.removed, attemptsUsed(b)], ['cancelled', false, true, 1]);
    assertWithheld(b, r);
  });
  await t.test('after the reply was accepted, before it is released: withheld', async () => {
    const b = await bench('stop-release');
    const stop = new AbortController();
    b.probes.before = () => {
      if (b.registry.attempts().some((a) => a.resultAccepted)) stop.abort();
    };
    const r = await run(b, { signal: stop.signal });
    assert.equal(r.outcome, 'success');
    assert.equal(b.registry.getAttempt(r.attemptId!)!.resultAccepted, true);
    assert.equal(r.workdir!.eligibilityReason, 'stopped-before-release');
    assertWithheld(b, r);
  });
});

test('AT-07 two attempts at once get two folders; neither touches the other (RW-L15)', { skip: SKIP }, async () => {
  const b = await bench('two');
  const other = newRunId('two-b');
  b.registry.createRun(other, 1);
  const both = await Promise.all([run(b, { scenario: 'whoami' }), run(b, { runId: other }), run(b, { runId: other, turnKey: 'over-budget' })]);
  const done = both.filter((r) => r.outcome === 'success');
  assert.equal(done.length, 2, both.map((r) => `${r.outcome}: ${r.diagnostics.reasons.join('; ')}`).join(' | '));
  assert.notEqual(done[0]!.attemptId, done[1]!.attemptId);
  assert.equal(new Set(done.map((r) => parseReplyJson<{ cwd: string }>(r.replyText).cwd)).size, 2);
  assert.ok(done.every((r) => r.workdir!.removed && r.accepted));
  assert.equal(both.filter((r) => r.outcome === 'budget_exhausted').length, 1, 'the budget still holds');
  assert.deepEqual(attemptNames(b), []);
});

test('AT-08 failures while the folder is made: never dispatched, never retried, attempt counted', { skip: SKIP }, async (t) => {
  const prepared = (nodes: readonly { path: string }[]): string | null => nodes.find((n) => n.path.endsWith('\\tmp'))?.path.replace(/\\tmp$/, '') ?? null;
  await t.test('the name already exists (RW-L14)', async () => {
    const b = await bench('exists');
    const mkdir = b.io.mkdir;
    b.io.mkdir = (p) => {
      if (/\\a-[^\\]+$/.test(p) && !fs.existsSync(b.host(p))) {
        fs.mkdirSync(b.host(p));
        fs.writeFileSync(path.join(b.host(p), 'theirs'), 'x');
      }
      mkdir(p);
    };
    const r = await run(b);
    assert.deepEqual([r.outcome, r.diagnostics.reasons[0], r.dispatched], ['unsupported', 'workdir-create-failed', false]);
    assert.deepEqual([r.workdir!.class, r.workdir!.verdict], ['C1', 'unknown']);
    assert.equal(b.calls.filter((c) => c.startsWith('mkdir')).length, 1, 'no second name is tried');
    assert.deepEqual(fs.readdirSync(b.host(folderOf(r.attemptId!))), ['theirs'], 'untouched');
    assertWithheld(b, r);
    assert.equal(attemptsUsed(b), 1);
  });
  await t.test('the file system refuses the folder', async () => {
    const b = await bench('refused');
    b.io.mkdir = () => {
      throw Object.assign(new Error('x'), { code: 'EACCES' });
    };
    const r = await run(b);
    assert.deepEqual([r.outcome, r.diagnostics.reasons[0], r.workdir!.reason], ['unsupported', 'workdir-create-failed', 'folder-not-created']);
    assert.equal((await b.folders.status()).blocker, null);
  });
  await t.test('the folder is replaced before the launch (RW-L16)', async () => {
    const b = await bench('swap');
    b.probes.before = (nodes) => {
      const p = prepared(nodes);
      if (p === null) return;
      fs.renameSync(b.host(p), `${b.x.w.root}/moved`);
      fs.mkdirSync(path.join(b.host(p), 'tmp'), { recursive: true });
      b.probes.before = undefined;
    };
    const r = await run(b);
    assert.deepEqual([r.outcome, r.diagnostics.reasons[0], r.dispatched, r.workdir!.class], ['unsupported', 'workdir-identity', false, 'B1']);
    assert.equal(attemptNames(b).length, 1, 'the replacement is kept');
    assert.equal((await run(b)).outcome, 'blocked_isolation');
  });
  await t.test('something is put into the folder before the launch (RW-L17)', async () => {
    const b = await bench('notempty');
    b.probes.before = (nodes) => {
      const p = prepared(nodes);
      if (p !== null) fs.writeFileSync(path.join(b.host(p), 'planted'), 'x');
    };
    const r = await run(b);
    assert.deepEqual([r.outcome, r.diagnostics.reasons[0], r.workdir!.class], ['unsupported', 'workdir-not-empty', 'B5']);
    assert.equal(attemptNames(b).length, 1);
  });
  for (const [name, sddl, cls] of [
    ['foreign access', SDDL_DEFAULT_INHERITED, 'B2'],
    ['permissions not inherited', SDDL_A, 'B2'],
    ['permissions unreadable', null, 'none'],
  ] as const) {
    await t.test(`contract C on tmp: ${name}`, async () => {
      const b = await bench('acl');
      b.answers.set('tmp', { sddl, ...(sddl === null ? { error: 'acl-unavailable' as const } : {}) });
      const r = await run(b);
      assert.deepEqual([r.outcome, r.diagnostics.reasons[0], r.dispatched], ['unsupported', 'workdir-isolation-failed', false]);
      assert.equal(r.workdir!.class, cls === 'none' ? 'B5' : cls);
    });
  }
});

test('AT-09 the harness without isolation is unchanged, on both platform branches', { skip: SKIP }, async () => {
  const b = await bench('legacy');
  const { isolation: _none, ...legacy } = b.ctx;
  const r = await runAttempt(winFakeSpec({ scenario: 'echo', runId: b.runId, stdinText: 'x' }), legacy);
  assert.deepEqual([r.outcome, r.replyText, 'workdir' in r], ['success', 'x', false]);
  const posix = await runAttempt(fakeSpec({ scenario: 'echo', runId: b.runId, stdinText: 'x', turnKey: 'p' }), { ...legacy, platform: 'linux' });
  assert.equal(posix.outcome, 'success');
});

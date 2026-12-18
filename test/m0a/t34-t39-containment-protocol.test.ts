/**
 * T34 to T39 (Assignment 004A): the Windows branch of the launch path,
 * exercised in the cloud against test/fixtures/fake-launcher.mjs.
 *
 * What these tests prove: the TypeScript side of the containment protocol
 * (check 4b, fail-closed setup, strict message validation, Stop / deadline /
 * attempt-end termination, evidence and unresolved-work rules). What they do
 * NOT prove: Windows containment itself. The fake launcher uses a POSIX
 * process group, which is not a Job Object; containment evidence comes only
 * from the native Windows checks (W1 to W19) with the real launcher.
 *
 * These tests run on Linux and macOS. On Windows they are skipped: the
 * harness refuses the cloud fake launcher there by design, and the same
 * behaviour is covered by the native checks against the real launcher.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { getLaunchLog, runAttempt, stopAllAttempts } from '../../src/m0/spawn-attempt.ts';
import { checkContainmentAvailable, LauncherChannel, parseLauncherLine, sha256File } from '../../src/m0/windows-containment.ts';
import { scanForSecrets } from '../../src/m0/redact.ts';
import { PassThrough } from 'node:stream';
import { FAKE_LAUNCHER, HOST_INSPECTION, IS_WINDOWS, cleanupWatched, cloudContainment, harness, newRunId, parseReplyJson, sleep, survivors, tempDir, watchPids, winFakeSpec } from './helpers.ts';

const SKIP = IS_WINDOWS ? 'cloud fake launcher is refused on Windows by design; native checks W1-W19 cover this with the real launcher' : false;
const WIN = 'win32' as const;

function winHarness(runId: string, mode?: string, extra: Parameters<typeof harness>[0] = {}) {
  return harness({ runIds: [runId], platform: WIN, containment: cloudContainment(mode === undefined ? {} : { mode }), terminateDeps: HOST_INSPECTION, ...extra });
}

test('T34 contained launch: ready, prompt, exit, attempt-end, job-empty', { skip: SKIP }, async (t) => {
  await t.test('echo round trip through the launcher; evidence and journal', async () => {
    const runId = newRunId('t34');
    const journal = path.join(tempDir('t34'), 'journal.jsonl');
    const ctx = harness({ runIds: [runId], platform: WIN, containment: cloudContainment(), journalPath: journal, terminateDeps: HOST_INSPECTION });
    const before = getLaunchLog().length;
    const r = await runAttempt(winFakeSpec({ scenario: 'echo', runId, stdinText: 'BRM-CONTAINED-ECHO\nline 2' }), ctx);
    assert.equal(r.outcome, 'success');
    assert.equal(r.replyText, 'BRM-CONTAINED-ECHO\nline 2');
    assert.equal(r.exitCode, 0, 'the provider exit code comes from the launcher report');
    const log = getLaunchLog().slice(before);
    assert.equal(log.length, 1, 'exactly one process created by the harness (the launcher)');
    assert.equal(log[0]!.launcher, 'fake-launcher.mjs');
    assert.match(log[0]!.executableBaseName, /^node(\.exe)?$/i, 'the launcher target is the fake provider runtime');
    const c = r.diagnostics.containment!;
    assert.equal(c.mechanism, 'windows-job-object');
    assert.equal(c.basis, 'job-empty');
    assert.equal(c.providerInJob, true);
    assert.equal(c.limits, 'kill-on-close,die-on-unhandled-exception,no-breakaway');
    assert.equal(c.terminateReason, 'attempt-end', 'the job lives exactly as long as the attempt');
    // C-5 (004A.3): the full hash is compared before launch; the result keeps a flag and a 16-character prefix.
    assert.equal(c.launcherHashVerified, true);
    assert.equal(c.launcherSha256Prefix, sha256File(FAKE_LAUNCHER).slice(0, 16));
    assert.equal(c.jobMembersComplete, true, 'the termination member list is complete');
    // The T9 artifact scan, on the Windows result shape (run 3 finding F-003). The scanner is unchanged.
    const artifacts = { 'attempt result': JSON.stringify(r), 'registry dump': JSON.stringify(ctx.registry.attempts()), journal: fs.readFileSync(journal, 'utf8') };
    for (const [what, text] of Object.entries(artifacts)) assert.deepEqual(scanForSecrets(text), [], `${what} secret scan`);
    assert.ok(!JSON.stringify(r).includes(sha256File(FAKE_LAUNCHER)), 'the full launcher hash is not in the result');
    assert.equal(r.pid, c.providerPid, 'the result names the provider, not the launcher');
    const ev = r.diagnostics.termination!;
    assert.equal(ev.method, 'windows-job-object');
    assert.equal(ev.coverage, 'job-object');
    assert.equal(ev.status, 'contained');
    assert.equal(r.treeTerminated, true);
    assert.equal(ctx.registry.hasUnresolvedWork(), false);
    const kinds = fs.readFileSync(journal, 'utf8').trim().split('\n').map((l) => (JSON.parse(l) as { e: string }).e);
    assert.deepEqual(kinds.slice(0, 4), ['run', 'reserve', 'dispatch', 'spawn']);
    assert.ok(kinds.includes('containment'), 'provider PID and creation time journaled');
    const rec = AttemptRegistry.recover(journal).registry.getAttempt(r.attemptId!);
    assert.equal(rec?.containment?.providerPid, c.providerPid, 'containment entry survives a restart');
  });

  await t.test('arguments (T3 hostile set) and exit codes pass through unchanged', async () => {
    const runId = newRunId('t34args');
    const ctx = winHarness(runId);
    const hostile = ['a & b', '"quoted"', 'trailing\\', '', 'new\nline', 'café 漢字', '%PATH%', 'back\\"slash'];
    const r = await runAttempt(winFakeSpec({ scenario: 'args-echo', scenarioArgs: hostile, runId }), ctx);
    assert.equal(r.outcome, 'success');
    assert.deepEqual(parseReplyJson<{ argv: string[] }>(r.replyText).argv, hostile);
    const run2 = newRunId('t34exit');
    const ctx2 = winHarness(run2);
    const r2 = await runAttempt(winFakeSpec({ scenario: 'exit-code', scenarioArgs: ['--exit', '3'], runId: run2 }), ctx2);
    assert.equal(r2.exitCode, 3);
    assert.equal(r2.outcome, 'unknown_failure');
  });
});

test('T35 containment setup failure fails closed: unsupported, one launch, no provider, no retry', { skip: SKIP }, async (t) => {
  for (const stage of ['create-job', 'set-limits', 'verify-limits', 'attributes', 'create-process', 'verify-membership']) {
    await t.test(stage, async () => {
      const runId = newRunId(`t35-${stage}`);
      const ctx = winHarness(runId, `setup-failed:${stage}`);
      const pidFile = path.join(tempDir('t35'), 'pids.txt');
      const before = getLaunchLog().length;
      const r = await runAttempt(winFakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile], runId, stdinText: 'secret prompt' }), ctx);
      assert.equal(r.outcome, 'unsupported');
      assert.deepEqual(r.diagnostics.reasons, [`containment-setup-failed:${stage}`]);
      assert.equal(r.dispatched, true, 'a launcher process was created');
      assert.equal(r.pid, null, 'no provider process');
      assert.equal(getLaunchLog().length - before, 1, 'exactly one launch: no second spawn, no uncontained fallback');
      assert.equal(fs.existsSync(pidFile), false, 'the provider never ran');
      assert.equal(ctx.registry.getAttempt(r.attemptId!)?.state, 'closed');
      assert.equal(ctx.registry.getAttempt(r.attemptId!)?.outcome, 'unsupported');
      assert.equal(r.diagnostics.containment?.setupFailedStage, stage);
      assert.equal(ctx.registry.hasUnresolvedWork(), false);
      const again = await runAttempt(winFakeSpec({ scenario: 'echo', runId, stdinText: 'x' }), ctx);
      assert.equal(again.outcome, 'rejected_duplicate', 'the failed turn is not retried');
    });
  }
});

test('T36 protocol robustness: missing, malformed or unexpected reports end the launcher (fail closed)', { skip: SKIP }, async (t) => {
  const cases: [string, string][] = [
    ['no-ready', 'ready-timeout'],
    ['malformed-ready', 'protocol'],
    ['oversized-message', 'protocol'],
    ['extra-field', 'protocol'],
    ['wrong-variant', 'ready-variant-mismatch'],
  ];
  for (const [mode, stage] of cases) {
    await t.test(mode, async () => {
      const runId = newRunId(`t36-${mode}`);
      const ctx = harness({ runIds: [runId], platform: WIN, containment: cloudContainment({ mode, readyTimeoutMs: 1_500, terminateTimeoutMs: 1_500 }), terminateDeps: HOST_INSPECTION });
      const pidFile = path.join(tempDir('t36'), 'pids.txt');
      const t0 = Date.now();
      const r = await runAttempt(winFakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile, '--lifetime', '5000'], runId }), ctx);
      const w = watchPids(pidFile, 5_000);
      try {
        assert.equal(r.outcome, 'unsupported');
        assert.equal(r.diagnostics.reasons[0], `containment-setup-failed:${stage}`);
        assert.ok(Date.now() - t0 < 12_000, 'bounded');
        if (stage === 'protocol') {
          // C-3 (004A.3): a protocol violation never counts as accounted for. The launcher was
          // ended (kill-on-close applies), but containment is unknown and work stays unresolved.
          assert.equal(r.treeTerminated, 'unknown');
          assert.equal(r.diagnostics.containment?.basis, 'protocol-violation');
          assert.equal(ctx.registry.hasUnresolvedWork(), true, 'unresolved until an operator accounts for it');
          assert.equal(ctx.registry.unresolved()[0]?.reason, 'containment-evidence-invalid');
          const blocked = await runAttempt(winFakeSpec({ scenario: 'echo', runId, turnKey: 'next', stdinText: 'x' }), ctx);
          assert.equal(blocked.outcome, 'blocked_unresolved_work');
        } else {
          assert.deepEqual(r.diagnostics.reasons, [`containment-setup-failed:${stage}`]);
          assert.equal(r.treeTerminated, 'not-needed');
          assert.equal(ctx.registry.hasUnresolvedWork(), false, 'the launcher was confirmed ended');
        }
        await w.poll();
        const s = await survivors(w);
        assert.equal(s.alive.length, 0, 'nothing of the attempt keeps running');
      } finally {
        await cleanupWatched(w);
      }
    });
  }

  await t.test('the exact run-3 malformed terminating line: status unknown, unresolved, never contained (C-3)', async () => {
    const runId = newRunId('t36-run3');
    const ctx = winHarness(runId, 'run3-malformed-terminating');
    const ac = new AbortController();
    const pidFile = path.join(tempDir('t36r3'), 'pids.txt');
    const p = runAttempt(winFakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile, '--lifetime', '8000'], runId, signal: ac.signal, deadlineMs: 30_000 }), ctx);
    const w = watchPids(pidFile, 8_000);
    try {
      await w.waitFor(3);
      ac.abort();
      const r = await p;
      assert.equal(r.outcome, 'cancelled');
      const c = r.diagnostics.containment!;
      assert.equal(c.basis, 'protocol-violation');
      assert.match(c.protocolViolation ?? '', /malformed/);
      assert.equal(r.diagnostics.termination?.status, 'unknown', 'a protocol violation is never contained');
      assert.equal(r.treeTerminated, 'unknown');
      assert.ok(r.diagnostics.reasons.some((x) => /broke the control protocol/.test(x)));
      const u = ctx.registry.unresolved();
      assert.equal(u.length, 1);
      assert.equal(u[0]!.reason, 'containment-evidence-invalid');
      assert.ok(u[0]!.pids.includes(c.providerPid!), 'the provider root stays on record');
      const blocked = await runAttempt(winFakeSpec({ scenario: 'echo', runId, turnKey: 'next', stdinText: 'x' }), ctx);
      assert.equal(blocked.outcome, 'blocked_unresolved_work');
      assert.equal(blocked.dispatched, false);
    } finally {
      await cleanupWatched(w);
    }
  });

  await t.test('job member lists (unit, C-1/C-2)', () => {
    const run3 = '{"t":"terminating","reason":"cancelled","active":2,"pids":[43196,,"pids":[],"pidsTotal":null}';
    assert.equal(parseLauncherLine(run3), null, 'the run-3 line is rejected');
    for (const reason of ['cancelled', 'timed_out', 'attempt-end', 'shutdown']) {
      const m = parseLauncherLine(`{"t":"terminating","reason":"${reason}","active":3,"pids":[11,22,33],"pidsTotal":3,"pidsComplete":true}`);
      assert.deepEqual(m, { t: 'terminating', reason, active: 3, pids: [11, 22, 33], pidsTotal: 3, pidsComplete: true }, reason);
    }
    const term = (pids: string, total: string, complete: string): unknown => parseLauncherLine(`{"t":"terminating","reason":"cancelled","active":1,"pids":${pids},"pidsTotal":${total},"pidsComplete":${complete}}`);
    assert.notEqual(term('[]', 'null', 'false'), null, 'unreadable list');
    assert.notEqual(term('[]', '0', 'true'), null, 'empty job');
    assert.notEqual(term('[5]', '70', 'false'), null, 'truncated list');
    assert.equal(term('[]', 'null', 'true'), null, 'complete with unknown total');
    assert.equal(term('[5]', 'null', 'false'), null, 'PIDs with unknown total');
    assert.equal(term('[5]', '2', 'true'), null, 'complete but count differs from total');
    assert.equal(term('[5,5]', '2', 'true'), null, 'duplicate PID');
    assert.equal(term('[0]', '1', 'true'), null, 'PID 0');
    assert.equal(term('[4294967296]', '1', 'true'), null, 'PID above 32 bits');
    assert.equal(term(`[${Array.from({ length: 65 }, (_, i) => i + 1).join(',')}]`, '65', 'true'), null, 'more than 64 PIDs');
    assert.equal(term('[5]', '1', '"yes"'), null, 'pidsComplete must be boolean');
    assert.equal(parseLauncherLine('{"t":"terminating","reason":"cancelled","active":1,"pids":[5],"pidsTotal":1}'), null, 'pidsComplete is required');
    assert.deepEqual(parseLauncherLine('{"t":"job-not-empty","active":2,"ms":5000,"pids":[7,8],"pidsTotal":2,"pidsComplete":true}'), { t: 'job-not-empty', active: 2, ms: 5000, pids: [7, 8], pidsTotal: 2, pidsComplete: true });
    assert.equal(parseLauncherLine('{"t":"job-not-empty","active":2,"ms":5000}'), null, 'job-not-empty needs its member list (C-2)');
  });

  await t.test('message validation (unit)', () => {
    const ready = '{"t":"ready","protocol":1,"v":"1.1.0","variant":"production","attempt":"a-1","pid":42,"created":133795498223456789,"limits":"kill-on-close,die-on-unhandled-exception,no-breakaway","inJob":true,"launcherInJob":true}';
    const r = parseLauncherLine(ready);
    assert.equal(r?.t, 'ready');
    assert.equal(r?.t === 'ready' && r.created, '133795498223456789', 'FILETIME kept exact as a string');
    assert.equal(parseLauncherLine(ready.replace('"pid":42', '"pid":-1')), null);
    assert.equal(parseLauncherLine(ready.replace('"pid":42', '"pid":0')), null);
    assert.equal(parseLauncherLine(ready.replace('}', ',"x":1}')), null, 'extra field');
    assert.equal(parseLauncherLine(ready.replace('"inJob":true', '"inJob":"yes"')), null);
    assert.equal(parseLauncherLine('{"t":"job-not-empty","active":0,"ms":1,"pids":[],"pidsTotal":0,"pidsComplete":true}'), null, 'job-not-empty needs a positive count');
    assert.equal(parseLauncherLine('{"t":"terminating","reason":"cancelled","active":1,"pids":[0],"pidsTotal":1,"pidsComplete":true}'), null);
    assert.equal(parseLauncherLine('{"t":"unknown"}'), null);
    assert.equal(parseLauncherLine('[1]'), null);
    assert.equal(parseLauncherLine('not json'), null);
    assert.equal(parseLauncherLine('{"t":"setup-failed","stage":"create job","win32":5,"simulated":false}'), null, 'stage must be a token');
    assert.deepEqual(parseLauncherLine('{"t":"exited","code":3221225477,"active":2}'), { t: 'exited', code: 3221225477, active: 2 });
  });

  await t.test('channel framing: oversized line and a partial final line are violations; terminate is sent once', async () => {
    const s = new PassThrough();
    const written: string[] = [];
    s.on('data', () => undefined);
    const origWrite = s.write.bind(s);
    (s as unknown as { write: (c: string) => boolean }).write = (c: string) => {
      written.push(c);
      return origWrite(c);
    };
    const ch = new LauncherChannel(s);
    assert.equal(ch.sendTerminate('cancelled'), true);
    assert.equal(ch.sendTerminate('timed_out'), false, 'never a second terminate');
    assert.deepEqual(written, ['{"t":"terminate","reason":"cancelled"}\n']);
    const s2 = new PassThrough();
    const ch2 = new LauncherChannel(s2);
    s2.emit('data', Buffer.from('y'.repeat(2_000)));
    assert.match(ch2.violation ?? '', /line limit/);
    const s3 = new PassThrough();
    const ch3 = new LauncherChannel(s3);
    s3.emit('data', Buffer.from('{"t":"exited","code":0,'));
    s3.emit('end');
    assert.match(ch3.violation ?? '', /incomplete/);
  });
});

test('T37 job not emptied, or launcher ended without a report: never claimed as contained without evidence', { skip: SKIP }, async (t) => {
  await t.test('job-not-empty -> survivors, unresolved work, next launch blocked', async () => {
    const runId = newRunId('t37');
    const ctx = winHarness(runId, 'skip-terminate');
    const ac = new AbortController();
    const pidFile = path.join(tempDir('t37'), 'pids.txt');
    const p = runAttempt(winFakeSpec({ scenario: 'spawn-grandchild', scenarioArgs: ['--pid-file', pidFile, '--lifetime', '8000'], runId, signal: ac.signal, deadlineMs: 30_000 }), ctx);
    const w = watchPids(pidFile, 8_000);
    try {
      await w.waitFor(3);
      ac.abort();
      const r = await p;
      assert.equal(r.outcome, 'cancelled');
      const c = r.diagnostics.containment!;
      assert.equal(c.basis, 'job-not-empty');
      assert.equal(r.diagnostics.termination?.status, 'survivors');
      assert.equal(r.treeTerminated, false);
      assert.equal(ctx.registry.hasUnresolvedWork(), true);
      // C-2 (004A.3): the members still listed at the bound are reported as survivors.
      assert.ok(c.remainingMembers.length >= 1, 'job-not-empty carries the remaining members');
      assert.equal(c.remainingMembersComplete, true);
      assert.equal(c.remainingMembersTotal, c.remainingMembers.length);
      for (const p of c.remainingMembers) assert.ok(r.diagnostics.termination!.survivors.includes(p), `remaining member ${p} reported as a survivor`);
      const u = ctx.registry.unresolved()[0]!;
      assert.equal(u.reason, 'survivors');
      for (const p of c.remainingMembers) assert.ok(u.pids.includes(p), `remaining member ${p} recorded as unresolved`);
      const blocked = await runAttempt(winFakeSpec({ scenario: 'echo', runId, turnKey: 'next', stdinText: 'x' }), ctx);
      assert.equal(blocked.outcome, 'blocked_unresolved_work');
      assert.equal(blocked.dispatched, false);
    } finally {
      await cleanupWatched(w);
    }
  });

  await t.test('launcher crash after ready: provider ended by the job, outcome is not success, basis kill-on-close', async () => {
    const runId = newRunId('t37crash');
    const ctx = winHarness(runId, 'crash-after-ready');
    const r = await runAttempt(winFakeSpec({ scenario: 'slow', runId, deadlineMs: 20_000 }), ctx);
    assert.notEqual(r.outcome, 'success');
    assert.equal(r.exitCode, null, 'no provider exit was reported');
    assert.equal(r.diagnostics.containment?.basis, 'kill-on-close');
    assert.ok(r.diagnostics.reasons.some((x) => /ended before the provider reported its exit/.test(x)));
  });

  await t.test('launcher ignores attempt-end: ended through its handle after the bound', async () => {
    const runId = newRunId('t37hang');
    const ctx = harness({ runIds: [runId], platform: WIN, containment: cloudContainment({ mode: 'ignore-terminate', terminateTimeoutMs: 1_000 }), terminateDeps: HOST_INSPECTION });
    const t0 = Date.now();
    const r = await runAttempt(winFakeSpec({ scenario: 'echo', runId, stdinText: 'hang' }), ctx);
    assert.equal(r.outcome, 'success', 'the provider itself finished normally');
    assert.ok(Date.now() - t0 < 10_000);
    assert.equal(r.diagnostics.containment?.basis, 'kill-on-close');
    assert.ok(r.diagnostics.termination?.actions.some((a) => /own process handle/.test(a)));
  });
});

test('T38 check 4b: containment unavailable is refused before reservation; zero processes', { skip: SKIP }, async (t) => {
  const cases: [string, ReturnType<typeof cloudContainment>, RegExp][] = [
    ['hash mismatch', cloudContainment({ sha256: '0'.repeat(64) }), /launcher-hash-mismatch/],
    ['missing launcher', { ...cloudContainment(), launcherPath: path.join(tempDir('t38'), 'absent.exe') }, /launcher-missing/],
    ['Windows 8.1', cloudContainment({ osRelease: '6.3.9600' }), /windows-build-unsupported/],
    ['Windows 10 before 10240', cloudContainment({ osRelease: '10.0.9926' }), /windows-build-unsupported/],
    ['relative launcher path', { ...cloudContainment(), launcherPath: 'boardroom-job-launcher.exe' }, /not-absolute/],
  ];
  for (const [name, cfg, reason] of cases) {
    await t.test(name, async () => {
      const runId = newRunId('t38');
      const ctx = harness({ runIds: [runId], platform: WIN, containment: cfg, terminateDeps: HOST_INSPECTION });
      const before = getLaunchLog().length;
      const r = await runAttempt(winFakeSpec({ scenario: 'echo', runId, stdinText: 'x' }), ctx);
      assert.equal(r.outcome, 'unsupported');
      assert.match(r.diagnostics.reasons[0] ?? '', reason);
      assert.equal(r.dispatched, false);
      assert.equal(r.attemptId, null, 'refused before any reservation');
      assert.equal(getLaunchLog().length, before, 'zero processes');
      assert.equal(ctx.registry.getRun(runId)?.attemptsReserved, 0, 'no budget consumed');
    });
  }
  await t.test('the cloud fake launcher is refused on real Windows, and only with its own variant', () => {
    assert.deepEqual(checkContainmentAvailable(cloudContainment(), 'win32'), { ok: false, reason: 'launcher-config-invalid (the cloud fake launcher is never used on Windows)' });
    assert.equal(checkContainmentAvailable({ ...cloudContainment(), expectedVariant: 'production' }, 'linux').ok, false);
    assert.equal(checkContainmentAvailable(cloudContainment(), 'linux').ok, true);
  });
});

test('T39 Stop and deadline in each launcher state: one terminate, one result, late output discarded', { skip: SKIP }, async (t) => {
  await t.test('before ready (launcher never reports): cancelled, launcher ended, bounded', async () => {
    const runId = newRunId('t39a');
    const ctx = harness({ runIds: [runId], platform: WIN, containment: cloudContainment({ mode: 'no-ready', readyTimeoutMs: 20_000, terminateTimeoutMs: 1_000 }), terminateDeps: HOST_INSPECTION });
    const ac = new AbortController();
    const t0 = Date.now();
    const p = runAttempt(winFakeSpec({ scenario: 'echo', runId, stdinText: 'never delivered', signal: ac.signal }), ctx);
    await sleep(500);
    ac.abort();
    const r = await p;
    assert.equal(r.outcome, 'cancelled');
    assert.ok(Date.now() - t0 < 10_000);
    assert.equal(r.diagnostics.containment?.providerPid, null);
    assert.equal(r.replyText, undefined);
  });

  await t.test('after ready (streaming provider): cancelled, job emptied, output after Stop discarded', async () => {
    const runId = newRunId('t39b');
    const ctx = winHarness(runId);
    const ac = new AbortController();
    const p = runAttempt(winFakeSpec({ scenario: 'stream-forever', runId, signal: ac.signal, deadlineMs: 30_000 }), ctx);
    await sleep(800);
    const stopAt = Date.now();
    ac.abort();
    const r = await p;
    assert.equal(r.outcome, 'cancelled');
    assert.equal(r.diagnostics.containment?.terminateReason, 'cancelled');
    assert.equal(r.diagnostics.containment?.basis, 'job-empty');
    assert.equal(r.treeTerminated, true);
    const ev = r.diagnostics.termination!;
    assert.ok(Date.parse(ev.startedAt) >= stopAt - 50);
    assert.equal(ev.actions.filter((a) => a.startsWith('terminate(')).length, 1, 'exactly one terminate');
  });

  await t.test('deadline: timed_out with terminate(timed_out)', async () => {
    const runId = newRunId('t39c');
    const ctx = winHarness(runId);
    const r = await runAttempt(winFakeSpec({ scenario: 'slow', runId, deadlineMs: 700 }), ctx);
    assert.equal(r.outcome, 'timed_out');
    assert.equal(r.diagnostics.containment?.terminateReason, 'timed_out');
    assert.equal(r.treeTerminated, true);
  });

  await t.test('after the provider exited: a late Stop does not change the result', async () => {
    const runId = newRunId('t39d');
    const ctx = harness({ runIds: [runId], platform: WIN, containment: cloudContainment({ mode: 'ignore-terminate', terminateTimeoutMs: 1_500 }), terminateDeps: HOST_INSPECTION });
    const ac = new AbortController();
    const p = runAttempt(winFakeSpec({ scenario: 'echo', runId, stdinText: 'done', signal: ac.signal }), ctx);
    await sleep(900);
    ac.abort();
    const r = await p;
    assert.equal(r.outcome, 'success');
    assert.equal(r.replyText, 'done');
    assert.equal(r.diagnostics.termination?.actions.filter((a) => a.startsWith('terminate(')).length, 1, 'only terminate(attempt-end)');
  });

  await t.test('application shutdown: every running attempt is stopped through its launcher', async () => {
    const runId = newRunId('t39e');
    const ctx = winHarness(runId);
    const p = runAttempt(winFakeSpec({ scenario: 'stream-forever', runId, deadlineMs: 30_000 }), ctx);
    await sleep(800);
    assert.ok(stopAllAttempts() >= 1);
    const r = await p;
    assert.equal(r.outcome, 'cancelled');
    assert.equal(r.diagnostics.containment?.terminateReason, 'shutdown');
    assert.equal(r.treeTerminated, true);
  });
});

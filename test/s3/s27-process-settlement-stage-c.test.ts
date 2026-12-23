/**
 * S27: Review 025 corrections A-025-06 (no fixture cleanup while a process
 * that could use the fixture is active or unresolved) and A-025-05 (stage D
 * depends only on the latest, complete, clean stage C evidence for the
 * exact source and binaries), Assignment 005B.3E.1. EC-2 only: fake
 * processes, real short-lived Node child processes started by this test,
 * real POSIX fixture folders and synthetic stage C run folders. On 8c23bdd
 * runWithBase cleaned up before any process check and stageCPassed accepted
 * any older pass: the assertions below fail there.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { markDeclared, stageCPassed, stopReason } from '../../tools/native-s3/run.ts';
import { binaryFacts } from '../native-s3/cases/stage-a.ts';
import { STAGE_C_CASES } from '../native-s3/cases/stage-c.ts';
import { createFixtureBase, NO_LEDGER, verifyTemp } from '../native-s3/support/boundary.ts';
import { runWithBase } from '../native-s3/support/cleanup.ts';
import { reconcileInventory } from '../native-s3/support/completion.ts';
import { type CaseRecord, emptyAccounting, exitCodeOf, type NativeReport, NATIVE_SUITE_SCHEMA, NATIVE_SUITE_TOOL } from '../native-s3/support/evidence.ts';
import { childProcessTracked, helperSessionTracked, oracleTracked, ProcessLedger, type TrackedProcess } from '../native-s3/support/processes.ts';
import { type Call, fakeTemp, faults, posixPorts, removeTemp } from './support/native-fixture-ports.ts';
import { OwnedTree } from './support/owned-tree.ts';
import { sfs } from './support/sim-namespace.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

const FAST = { waitMs: 200, terminateWaitMs: 2_000 };

function realChild(): { tracked: TrackedProcess; child: ReturnType<typeof spawn>; exited: Promise<number | null> } {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  let done = false;
  const exited = new Promise<number | null>((r) => child.once('exit', (c) => {
    done = true;
    r(c);
  }));
  return { tracked: childProcessTracked('writer child', child, exited, () => done), child, exited };
}

/** A process that never ends and cannot be ended (its handle does nothing): only time passes. */
function stuck(role: string, withHandle: boolean): TrackedProcess & { terminations: number } {
  const p = {
    role,
    terminations: 0,
    waitEnded: async (ms: number) => {
      await new Promise((r) => setTimeout(r, Math.min(ms, 50)));
      return { state: 'alive' as const, how: `no exit observed within ${ms} ms` };
    },
    terminate: null as TrackedProcess['terminate'],
  };
  if (withHandle) p.terminate = async () => void p.terminations++;
  return p;
}

async function world() {
  const temp = fakeTemp();
  const f = faults();
  const calls: Call[] = [];
  const io = posixPorts(temp, f, calls);
  const v = await verifyTemp(io);
  assert.ok(v.ok);
  const r = await createFixtureBase(io, v.temp, NO_LEDGER);
  assert.ok(r.ok);
  return { b: r.base, f, calls, io, temp, done: () => removeTemp(temp) };
}

test('A-025-06 settlement: a positively observed end, termination through the own handle, or unresolved', async (t) => {
  await t.test('writer still active: ended through its own handle, then its exit observed', async () => {
    const c = realChild();
    const l = new ProcessLedger();
    l.track(c.tracked);
    const s = await l.settle(FAST);
    assert.deepEqual(s.processes.map((p) => p.outcome), ['terminated']);
    assert.equal(s.unresolved.length, 0);
    await c.exited;
  });
  await t.test('helper still active (session): terminate, exit observed', async () => {
    let exited = false;
    const l = new ProcessLedger();
    l.track(helperSessionTracked('helper', { spawnedPid: 4242, waitExit: async () => (exited ? { kind: 'exited', code: 1 } : { kind: 'timeout' }), terminate: async () => void (exited = true) }));
    const s = await l.settle(FAST);
    assert.equal(s.processes[0]!.outcome, 'terminated');
  });
  await t.test('timeout alone is never proof: a process that ignores termination stays unresolved', async () => {
    const p = stuck('helper', true);
    const l = new ProcessLedger();
    l.track(p);
    const s = await l.settle(FAST);
    assert.equal(s.unresolved.length, 1);
    assert.equal(p.terminations, 1, 'one termination through the own handle, no retry loop, no other means');
    assert.match(s.unresolved[0]!.how, /still not observed to end after termination/);
  });
  await t.test('unknown helper termination: a query error or malformed answer is unresolved, never ended', async () => {
    for (const answer of [{ kind: 'error', code: 'query-exit-1' }, { kind: 'process', creationTime: 'garbage' }] as const) {
      const l = new ProcessLedger();
      l.track(oracleTracked('helper recorded in the journal', 77, '133000000000000000', { query: () => answer }));
      const s = await l.settle(FAST);
      assert.equal(s.unresolved.length, 1, JSON.stringify(answer));
    }
  });
  await t.test('parent ended but its helper is still the same process: unresolved, and never terminated by process ID', async () => {
    const parent = realChild();
    parent.child.kill();
    await parent.exited;
    const queried: number[] = [];
    const l = new ProcessLedger();
    l.track(parent.tracked);
    l.discover(() => [oracleTracked('helper started by the child', 77, '133000000000000000', { query: (pid) => (queried.push(pid), { kind: 'process', creationTime: '133000000000000000' }) }, 20)]);
    const s = await l.settle(FAST);
    assert.deepEqual(s.processes.map((p) => p.outcome), ['ended', 'unresolved']);
    assert.match(s.unresolved[0]!.how, /holds no handle to end it/);
    assert.ok(queried.every((p) => p === 77));
  });
  await t.test('process identity mismatch: the ID now names another process, which is never touched; ours is ended', async () => {
    const l = new ProcessLedger();
    const tracked = oracleTracked('helper', 77, '133000000000000000', { query: () => ({ kind: 'process', creationTime: '133999999999999999' }) });
    assert.equal(tracked.terminate, null, 'a process this run holds no handle to is never terminated');
    l.track(tracked);
    const s = await l.settle(FAST);
    assert.equal(s.processes[0]!.outcome, 'ended');
    assert.match(s.processes[0]!.how, /another creation time/);
  });
  await t.test('a failing discovery is itself unresolved', async () => {
    const l = new ProcessLedger();
    l.discover(() => {
      throw new Error('journal unreadable');
    });
    assert.equal((await l.settle(FAST)).unresolved.length, 1);
  });
});

test('A-025-06 runWithBase: no fixture operation while a process is unresolved, also when the body threw', async (t) => {
  await t.test('body throws before its own process cleanup; the process is ended first, then safe cleanup', async () => {
    const w = await world();
    try {
      const l = new ProcessLedger();
      const c = realChild();
      const r = await runWithBase(
        w.b,
        w.io,
        async (b) => {
          assert.equal(b.mkdir('wr').ok, true);
          l.track(c.tracked);
          throw new Error('body failed before ending its writer');
        },
        { beforeCleanup: async () => ((await l.settle(FAST)).unresolved.length === 0 ? null : 'unresolved') },
      );
      assert.equal(r.bodyError, 'body failed before ending its writer');
      assert.equal(r.cleanupSkipped, null);
      assert.equal(r.cleanup?.complete, true, 'confirmed termination followed by safe cleanup');
    } finally {
      w.done();
    }
  });
  for (const name of ['helper still active', 'writer still active', 'unknown helper termination', 'parent terminated but child unresolved']) {
    await t.test(`${name}: cleanup not started, every object preserved, no fixture call`, async () => {
      const w = await world();
      try {
        const l = new ProcessLedger();
        l.track(stuck(name, name !== 'unknown helper termination' && name !== 'parent terminated but child unresolved'));
        let mark = 0;
        const r = await runWithBase(
          w.b,
          w.io,
          async (b) => {
            assert.equal(b.mkdir('wr').ok, true);
            assert.equal(b.mkdir('wr/attempts').ok, true);
            mark = w.calls.length;
            return 'PASS';
          },
          {
            beforeCleanup: async () => {
              const s = await l.settle(FAST);
              return s.unresolved.length === 0 ? null : `unresolved process: ${s.unresolved.map((u) => u.role).join(', ')}`;
            },
          },
        );
        assert.equal(r.value, 'PASS');
        assert.equal(r.cleanup, null);
        assert.match(r.cleanupError ?? '', /^cleanup not started: unresolved process/);
        assert.deepEqual(w.calls.slice(mark), [], 'not one lstat, probe, rmdir or unlink on the fixture');
        assert.deepEqual(r.preserved.map((p) => p.rel), ['wr', 'wr/attempts', '']);
        assert.ok(sfs.existsSync(w.b.abs('wr/attempts')));
      } finally {
        w.done();
      }
    });
  }
  await t.test('settlement throwing is treated as unresolved', async () => {
    const w = await world();
    try {
      const r = await runWithBase(w.b, w.io, async () => 'PASS', {
        beforeCleanup: async () => {
          throw new Error('ledger broken');
        },
      });
      assert.match(r.cleanupSkipped ?? '', /process settlement failed: ledger broken/);
      assert.ok(sfs.existsSync(w.b.path), 'the base is preserved');
    } finally {
      w.done();
    }
  });
});

function rec(over: Partial<CaseRecord> = {}): CaseRecord {
  return { id: 'S3-W99', title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0, ...over };
}

test('A-025-06 stop rules: --keep-going never overrides unresolved processes, skipped or failed cleanup, or undeclared leftovers', () => {
  const left = (l: CaseRecord['fixtures']['left']) => ({ ...emptyAccounting(), left: l });
  const stops: [string, CaseRecord][] = [
    ['unresolved process', rec({ settlement: [{ role: 'helper', outcome: 'unresolved', how: 'x' }] })],
    ['cleanup not started', rec({ cleanupSkipped: 'unresolved process: helper' })],
    ['cleanup exception', rec({ cleanupError: 'cleanup could not run: probe unavailable' })],
    ['unsafe boundary leftover', rec({ fixtures: left([{ base: 'b', rel: '', reason: 'the fixture boundary could not be re-established (...)' }]) })],
    ['undeclared leftover', rec({ fixtures: left([{ base: 'b', rel: 'wr', reason: 'identity changed since creation' }]) })],
  ];
  for (const [name, r] of stops) {
    assert.ok(stopReason(r, true) !== null, `${name}: stops even with --keep-going`);
    assert.ok(stopReason({ ...r, outcome: 'FAIL' }, true) !== null, `${name} with a failure`);
  }
  assert.equal(stopReason(rec({ outcome: 'FAIL', failureKind: 'assertion' }), true), null, '--keep-going continues past an ordinary assertion failure (008F)');
  assert.match(stopReason(rec({ outcome: 'FAIL', failureKind: 'assertion' }), false) ?? '', /did not pass/);
  const declared = markDeclared(
    [
      { base: 'b', rel: 'w12a', reason: 'not removed: not proven created by this run (observed: the helper gave no usable result)' },
      { base: 'b', rel: '', reason: 'contains objects that were left in place; not removed' },
    ],
    ['w12a'],
  );
  assert.deepEqual(declared.map((d) => d.declared), [true, true]);
  assert.equal(stopReason(rec({ fixtures: left(declared) }), false), null, 'declared helper output does not stop the stage');
  // Declared only when the reason is the missing creation evidence, never for a boundary, identity or removal problem.
  assert.deepEqual(markDeclared([{ base: 'b', rel: 'w12a', reason: 'identity changed since creation' }], ['w12a']).map((d) => d.declared), [false]);
  assert.deepEqual(markDeclared([{ base: 'b', rel: 'other', reason: 'not removed: not proven created by this run (observed)' }, { base: 'b', rel: '', reason: 'contains objects that were left in place; not removed' }], ['w12a']).map((d) => d.declared), [false, false]);
  // 005B.3E.2: exit 6 needs every condition of completion.ts, including the A-025-07 reconciliation (s28 covers each one).
  const withPath = (l: CaseRecord['fixtures']['left']) => l.map((x) => ({ ...x, caseId: 'S3-W99', path: `T\\${x.base}${x.rel === '' ? '' : `\\${x.rel}`}`, provenance: x.rel === '' ? undefined : 'observed' }));
  const report = (l: CaseRecord['fixtures']['left'], unresolved: string[] = []) => {
    const items = withPath(l);
    const bases = items.length > 0 ? [{ name: 'b', caseId: 'S3-W99', status: 'left' as const }] : [];
    const reconciliation = reconcileInventory({ createsFixtures: true, before: { status: 'collected', names: [] }, after: { status: 'collected', names: items.length > 0 ? ['b'] : [] }, bases, left: items, vanished: 0 });
    return exitCodeOf({ cases: [rec({ fixtures: { ...emptyAccounting(), left: items, bases }, cleanupError: items.length > 0 ? 'fixture left in place: x' : null })], unresolvedProcesses: unresolved, reconciliation });
  };
  assert.equal(report(declared), 6, 'passed with declared preserved objects: exit 6');
  assert.equal(report([{ base: 'b', rel: 'x', reason: 'y' }]), 3);
  assert.equal(report(declared, ['S3-W12: helper']), 3, 'an unresolved process outranks declared preservation');
  assert.equal(report([]), 0);
});

// ---------------------------------------------------------------- A-025-05 stage C evidence

const FP = '0123456789abcdef';

function passingReport(started: string, over: Partial<NativeReport> = {}): NativeReport {
  const cases: CaseRecord[] = STAGE_C_CASES.map((c) => rec({ id: c.id }));
  return {
    schemaVersion: NATIVE_SUITE_SCHEMA,
    tool: NATIVE_SUITE_TOOL,
    toolVersion: '0.3.0',
    assignment: '005B.3E.2',
    stage: 'C',
    tier: 'ec3a',
    startedAt: started,
    endedAt: started,
    source: { gitRevision: null, sourceFingerprint: FP },
    environment: { platform: 'win32', node: '24.0.0', powershell: '5.1', osRelease: '10' },
    binaries: binaryFacts(),
    cases,
    totals: { PASS: cases.length, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 },
    fixtures: { ...emptyAccounting(), container: { name: 'br-s3-x', status: 'removed', reason: null } },
    leftovers: { before: [], after: [] },
    acknowledgedHistorical: { source: 'E-20261220T113732Z', wording: 'w', before: [], after: [], separation: { before: 'separated', after: 'separated' } }, // 005B.3F.3D (schema 5)
    inventory: { before: 'collected', after: 'collected' },
    reconciliation: { ok: true, problems: [], inventoryUnavailable: false, historical: [], preserved: [] },
    completion: 'PASS',
    completionReasons: [],
    unresolvedProcesses: [],
    stop: null,
    excludedAssertions: [],
    exitCode: 0,
    sanitization: { status: 'PASS', findings: [] },
    notice: [],
    ...over,
  };
}

/** Run folders are host evidence read by the runner's own file code: a host scratch tree (A-028-01, A-028-05). */
const EVIDENCE = new Map<string, OwnedTree>();
function writeRun(root: string, name: string, o: { report?: NativeReport | string | null; complete?: boolean; gateFp?: string; auth?: object | null } = {}): void {
  const t = EVIDENCE.get(root)!;
  const dir = nodePath.join(root, name);
  t.mkdir(dir);
  // 005B.3F.2: a design R stage C run records its private-creation authorization in gate.json.
  t.createFile(nodePath.join(dir, 'gate.json'), `${JSON.stringify({ stage: 'C', fingerprint: o.gateFp ?? FP, token: 'x', at: name, ...(o.auth === null ? {} : { stageCPrivateCreation: o.auth ?? { fingerprint: o.gateFp ?? FP, testHelperSha256Prefix: binaryFacts().testVariantHelper } }) })}\n`);
  t.createFile(nodePath.join(dir, 'ledger.jsonl'), `${JSON.stringify({ event: 'base-intent', base: 'br-s3-x' })}\n${o.complete === false ? '' : `${JSON.stringify({ event: 'run-complete' })}\n`}`);
  const r = o.report === undefined ? passingReport(name) : o.report;
  if (r === null) return;
  const text = typeof r === 'string' ? r : `${JSON.stringify(r, null, 2)}\n`;
  t.createFile(nodePath.join(dir, 'local-detail.json'), text);
  t.createFile(nodePath.join(dir, 'report.json'), text);
}

async function withRoot(body: (root: string) => void): Promise<void> {
  const t = OwnedTree.create('br-s3ev-');
  EVIDENCE.set(t.root, t);
  try {
    body(t.root);
  } finally {
    // Synthetic run folders only, each recorded at its creation; removed by proven identity (never listed).
    EVIDENCE.delete(t.root);
    t.settle();
  }
}

test('A-025-05 stage C evidence: only the latest run counts, and only a complete clean pass for this code and these binaries', async (t) => {
  const OLD = 'C-20261220T100000Z';
  const NEW = 'C-20261220T110000Z';
  await t.test('fresh legitimate pass: accepted', () =>
    withRoot((root) => {
      writeRun(root, NEW);
      assert.deepEqual(stageCPassed(FP, root), { ok: true, run: NEW });
    }));
  const refusedWhen: [string, (root: string) => void, RegExp][] = [
    ['older pass, newer failure', (root) => (writeRun(root, OLD), writeRun(root, NEW, { report: passingReport(NEW, { exitCode: 1, totals: { PASS: 3, FAIL: 1, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 } }) })), /exit code 1/],
    ['older pass, newer interrupted run (no report)', (root) => (writeRun(root, OLD), writeRun(root, NEW, { report: null, complete: false })), /interrupted/],
    ['older pass, newer run with a report but no completion record', (root) => (writeRun(root, OLD), writeRun(root, NEW, { complete: false })), /interrupted \(the ledger does not end with exactly one run-complete\)/],
    ['older pass, newer malformed report', (root) => (writeRun(root, OLD), writeRun(root, NEW, { report: '{"stage":"C",' })), /malformed/],
    ['older pass, newer run for another fingerprint', (root) => (writeRun(root, OLD), writeRun(root, NEW, { gateFp: 'fedcba9876543210', report: passingReport(NEW, { source: { gitRevision: null, sourceFingerprint: 'fedcba9876543210' } }) })), /another fingerprint/],
    ['wrong fingerprint', (root) => writeRun(root, NEW, { report: passingReport(NEW, { source: { gitRevision: null, sourceFingerprint: 'fedcba9876543210' } }) }), /another source fingerprint/],
    ['binaries differ from the ones present now', (root) => writeRun(root, NEW, { report: passingReport(NEW, { binaries: { ...binaryFacts(), productionHelper: '0000000000000000' } }) }), /recorded binaries differ/],
    ['leftover fixtures (even with exit 0)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { fixtures: { ...emptyAccounting(), left: [{ base: 'br-s3-x', rel: '', reason: 'r' }] } }) }), /fixtures were left/],
    ['fixture folders present after the run', (root) => writeRun(root, NEW, { report: passingReport(NEW, { leftovers: { before: [], after: ['br-s3-x'] } }) }), /present after the run/],
    ['unresolved processes (even with exit 0)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { unresolvedProcesses: ['S3-W23: writer'] }) }), /unresolved processes/],
    ['conditional completion (exit 6) is never a stage C pass (005B.3E.2)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { exitCode: 6 }) }), /exit code 6/],
    ['completion not PASS although exit 0 (005B.3E.2)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { completion: 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED' }) }), /completion CONDITIONAL_COMPLETION_REVIEW_REQUIRED/],
    ['unreconciled inventory (A-025-07)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { reconciliation: { ok: false, problems: ['x'], inventoryUnavailable: false, historical: [], preserved: [] } }) }), /did not reconcile/],
    // T-11 (005B.3F.2): a stale or unauthorized stage C pass never satisfies stage D.
    ['no stage C private-creation authorization recorded (T-11)', (root) => writeRun(root, NEW, { auth: null }), /no stage C private-creation authorization recorded/],
    ['the authorization names another test-variant helper (T-11)', (root) => writeRun(root, NEW, { auth: { fingerprint: FP, testHelperSha256Prefix: '0000000000000000' } }), /another fingerprint or another test-variant helper/],
    ['the authorization names another fingerprint (T-11)', (root) => writeRun(root, NEW, { auth: { fingerprint: 'fedcba9876543210', testHelperSha256Prefix: binaryFacts().testVariantHelper } }), /another fingerprint or another test-variant helper/],
    ['a pre-design-R (%TEMP%) layout (T-11)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { fixtures: { ...emptyAccounting(), layout: 'legacy', container: { name: 'br-s3-x', status: 'removed', reason: null } } }) }), /not a design R run/],
    ['no run container recorded (T-11)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { fixtures: { ...emptyAccounting(), container: null } }) }), /run container was not removed/],
    ['the run container was left (T-11)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { fixtures: { ...emptyAccounting(), container: { name: 'br-s3-x', status: 'left', reason: 'r' } } }) }), /run container was not removed \(left\)/],
    ['an unproven run-level object was left (T-11)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { fixtures: { ...emptyAccounting(), container: { name: 'br-s3-x', status: 'removed', reason: null }, runLeft: [{ base: 'br-s3-y', container: 'br-s3-y', rel: '', reason: 'interrupted' }] } }) }), /run container or an unproven object was left/],
    ['a run-level problem (T-11)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { runProblem: { kind: 'blocked', detail: 'x' } }) }), /could not prepare its fixture parent/],
    ['inventory not collected (A-025-07)', (root) => writeRun(root, NEW, { report: passingReport(NEW, { inventory: { before: 'collected', after: 'unavailable: EACCES' } }) }), /inventory was not collected/],
    ['a case settlement unresolved', (root) => {
      const r = passingReport(NEW);
      r.cases[0]!.settlement = [{ role: 'w', outcome: 'unresolved', how: 'x' }];
      writeRun(root, NEW, { report: r });
    }, /left a process unresolved/],
    ['a cleanup failure', (root) => {
      const r = passingReport(NEW);
      r.cases[1]!.cleanupError = 'cleanup could not run';
      writeRun(root, NEW, { report: r });
    }, /test or cleanup failure/],
    ['a required case missing', (root) => writeRun(root, NEW, { report: passingReport(NEW, { cases: passingReport(NEW).cases.slice(1) }) }), /required case S3-W\d\d missing/],
    ['a case BLOCKED', (root) => {
      const r = passingReport(NEW);
      r.cases[0]!.outcome = 'BLOCKED';
      writeRun(root, NEW, { report: r });
    }, /BLOCKED/],
    ['sanitization failed (no shareable report)', (root) => {
      writeRun(root, NEW, { report: passingReport(NEW, { sanitization: { status: 'FAIL', findings: ['user name'] } }) });
      hostFs.unlinkSync(nodePath.join(root, NEW, 'report.json'));
    }, /report.json missing/],
    ['stopped early', (root) => writeRun(root, NEW, { report: passingReport(NEW, { stop: 'S3-W22: a process was not observed to end' }) }), /stopped early/],
    ['another suite schema', (root) => writeRun(root, NEW, { report: passingReport(NEW, { schemaVersion: 1 }) }), /another suite version/],
    ['an ambiguous folder name', (root) => (writeRun(root, OLD), EVIDENCE.get(root)!.mkdir(nodePath.join(root, 'C-latest'))), /unexpected name/],
    ['no stage C run at all', () => undefined, /no stage C run found/],
  ];
  for (const [name, setup, re] of refusedWhen) {
    await t.test(`${name}: refused, no fallback to an older pass`, () =>
      withRoot((root) => {
        setup(root);
        const r = stageCPassed(FP, root);
        assert.equal(r.ok, false);
        assert.match((r as { reason: string }).reason, re);
      }));
  }
  await t.test('deterministic order: the later folder name wins whatever the creation order on disk', () =>
    withRoot((root) => {
      writeRun(root, NEW, { report: passingReport(NEW, { exitCode: 1 }) });
      writeRun(root, OLD); // written last, but older by name
      assert.equal(stageCPassed(FP, root).ok, false);
    }));
});

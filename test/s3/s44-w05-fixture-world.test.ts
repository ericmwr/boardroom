/**
 * S3 suite s44 (Assignment 008F): the causes of the native S3-W05 failure
 * of 008E (D-20261223T101606Z) and of the failures that waited behind it.
 * EC-2 only: the integration world of s18 (simulated drive, emulated probe,
 * simulated helper), POSIX fixture ports and pure decisions; nothing native
 * runs and nothing here is Windows evidence.
 *
 *   F-008F-1  V8 saw the real profile's provider files above the fixture
 *   F-008F-2  the work root was registered before its evidence existed
 *   F-008F-3  a half-written marker was left without its evidence
 *   plus the diagnostics, the journal states and the continuation rules.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { ANCESTOR_NAMES } from '../../src/readiness/isolation.ts';
import type { WorkRootIo } from '../../src/readiness/work-root.ts';
import { type ContainerListing, continuationProblem, stopReason } from '../../tools/native-s3/run.ts';
import { createFixtureBase, type LedgerEvent, verifyTemp } from '../native-s3/support/boundary.ts';
import { expect, Expectation } from '../native-s3/support/case.ts';
import { decideCompletion, reconcileInventory } from '../native-s3/support/completion.ts';
import { type CaseRecord, emptyAccounting } from '../native-s3/support/evidence.ts';
import { classOfRefusal, refusedBeforeStarting, type WriterFacts } from '../native-s3/support/failure-class.ts';
import { exclusiveCreate } from '../native-s3/support/exclusive-file.ts';
import { fixtureWorkRootIo, isV8NameAboveContainer } from '../native-s3/support/fixture-io.ts';
import { describeJournal, journalText } from '../native-s3/support/journal-state.ts';
import { REPO_ROOT, WORK_ROOT } from '../readiness/helpers.ts';
import { world } from './support/integration-world.ts';
import { faults, fakeTemp, posixPorts, removeTemp } from './support/native-fixture-ports.ts';
import { sfs, simCreator } from './support/sim-namespace.ts';
import { readSourceText } from './support/source-text.ts';

const src = (...p: string[]): string => readSourceText(nodePath.join(REPO_ROOT, ...p));

// ---------------------------------------------------------------- F-008F-1: the W05 refusal

test('F-008F-1 a provider file above the work root reproduces the native W05 result: refused at T6 UNCERTAIN, empty journal, and the reason now names the rule', async () => {
  const x = world('s44a');
  hostFs.writeFileSync(x.drive.hostOf('C:\\CLAUDE.md'), 'x');
  const r = await x.run();
  assert.deepEqual([r.outcome, r.refusal, r.classification?.r, r.appended.length], ['refused', 'not-continuable', 'UNCERTAIN', 0]);
  assert.equal(x.spawned.count, 0, 'no helper was started');
  const j = journalText(hostFs.readFileSync(x.loc.file));
  assert.deepEqual(j, { state: 'empty', kinds: [] }, 'the journal was bootstrapped and never written');
  assert.match(r.refusalDetail ?? '', /^UNCERTAIN:.*the path failed the S2 rules \(V8: Instruction or configuration names above the work root: CLAUDE\.md/);
  assert.ok(!(r.refusalDetail ?? '').includes(x.w.profile) && !/[A-Za-z]:\\/.test(r.refusalDetail ?? ''), 'no path in the reason');
});

test('F-008F-1 the fixture io removes exactly that cause, and production never uses it', async () => {
  const x = world('s44b', { wrap: { io: (io) => fixtureWorkRootIo(io, ['C:\\']) } });
  hostFs.writeFileSync(x.drive.hostOf('C:\\CLAUDE.md'), 'x');
  hostFs.mkdirSync(x.drive.hostOf('C:\\.claude'));
  const r = await x.run();
  assert.equal(r.outcome, 'ready', `${r.refusal} ${r.refusalDetail}`);
  for (const dir of ['src', 'tools']) {
    for (const f of hostFs.readdirSync(nodePath.join(REPO_ROOT, dir), { recursive: true, encoding: 'utf8' })) if (f.endsWith('.ts')) assert.doesNotMatch(src(dir, f), /fixture-io/, f);
  }
  const env = src('test', 'native-s3', 'support', 'native-env.ts');
  assert.equal(env.match(/io: worldIo\(w\)/g)?.length, 2, 'the writer ports and the fixture readiness use the same fixture io');
  assert.doesNotMatch(env, /io: NATIVE_WORK_ROOT_IO/);
});

test('F-008F-1 only V8 names directly in folders above the run container are masked', () => {
  const local = 'C:\\Users\\someone\\AppData\\Local';
  const above = ['C:\\', 'C:\\Users', 'C:\\Users\\someone', 'C:\\Users\\someone\\AppData', local];
  const box = `${local}\\br-s3-x`;
  for (const n of ANCESTOR_NAMES) for (const a of above) assert.equal(isV8NameAboveContainer(nodePath.win32.join(a, n.name), above), true, `${a} ${n.name}`);
  assert.equal(isV8NameAboveContainer('c:\\users\\SOMEONE\\claude.MD', above), true, 'Windows names are case-insensitive');
  for (const p of [...above, box, `${box}\\CLAUDE.md`, `${box}\\b-1\\.claude`, `${box}\\b-1\\wr`, `${local}\\Boardroom`, 'C:\\Users\\someone\\notes.md', 'C:\\Users\\other\\CLAUDE.md', 'D:\\CLAUDE.md']) assert.equal(isV8NameAboveContainer(p, above), false, p);
  assert.equal(isV8NameAboveContainer('C:\\Users\\.claude', ['C:\\', 'C:\\Users', 'C:\\Users\\.claude']), false, 'a component of the chain itself is always really inspected');
  const seen: string[] = [];
  const io = fixtureWorkRootIo({ lstat: (p: string) => (seen.push(p), 'real'), realpath: 'r', readdir: 'd' } as unknown as WorkRootIo, above);
  assert.throws(() => io.lstat('C:\\Users\\someone\\CLAUDE.md'), { code: 'ENOENT' });
  assert.equal(io.lstat(`${box}\\CLAUDE.md`) as unknown, 'real');
  assert.deepEqual(seen, [`${box}\\CLAUDE.md`]);
  assert.deepEqual([io.realpath, io.readdir] as unknown[], ['r', 'd'], 'everything else is the real access');
});

test('F-008F-1 the refusal policy is unchanged: a work root the probe cannot verify is still refused, with its own reason', async () => {
  const deny = (io: WorkRootIo): WorkRootIo => ({
    ...io,
    lstat: (p) => {
      if (p === WORK_ROOT) throw Object.assign(new Error('denied'), { code: 'EPERM' });
      return io.lstat(p);
    },
  });
  const x = world('s44c', { wrap: { io: (io) => fixtureWorkRootIo(deny(io), ['C:\\']) } });
  const r = await x.run();
  assert.deepEqual([r.outcome, r.refusal, r.classification?.r, x.spawned.count, r.appended.length], ['refused', 'not-continuable', 'UNCERTAIN', 0, 0]);
  assert.match(r.refusalDetail ?? '', /not verified by both reparse-point detections/);
});

// ---------------------------------------------------------------- F-008F-2: evidence before registration

test('F-008F-2 the journal names the created folder at after-created, not yet at after-result; registration waits for it', async () => {
  const x = world('s44d');
  const seen: Record<string, number> = {};
  x.ports.checkpoint = (n) => {
    if (n === 'after-result' || n === 'after-created') seen[n] = journalText(hostFs.readFileSync(x.loc.file)).kinds.filter((k) => k === 'workroot-created').length;
  };
  assert.equal((await x.run()).outcome, 'ready');
  assert.deepEqual(seen, { 'after-result': 0, 'after-created': 1 });
  for (const f of [['cases', 'stage-d-routine.ts'], ['children', 'writer-child.ts']]) {
    const calls = src('test', 'native-s3', ...f).split('\n').filter((l) => /if \(n(ame)? === .*registerJournaledRoot/.test(l));
    assert.equal(calls.length, 1, f.join('/'));
    assert.match(calls[0]!, /=== 'after-created'\) registerJournaledRoot/);
  }
});

// ---------------------------------------------------------------- F-008F-3: evidence before content

test('F-008F-3 a file is registered with its evidence before its content is written (a writer that dies in between leaves a removable object)', async () => {
  const temp = fakeTemp();
  try {
    const events: LedgerEvent[] = [];
    const io = posixPorts(temp, faults(), []);
    const v = await verifyTemp(io);
    assert.ok(v.ok);
    const b = await createFixtureBase(io, v.temp, { append: (e) => events.push(e) });
    assert.ok(b.ok);
    let atWrite: string[] = [];
    const r = b.base.createFile(
      'm.json',
      simCreator((abs, created) => {
        exclusiveCreate(abs, created, (fd) => {
          atWrite = events.flatMap((e) => (e.event === 'object-registered' && e.rel === 'm.json' ? [e.provenance] : []));
          hostFs.writeSync(fd, 'half');
          throw new Error('the writer stops here');
        });
      }),
    );
    assert.equal(r.ok, false);
    assert.deepEqual(atWrite, ['created'], 'the evidence was already out when the content began');
    const o = b.base.registered().filter((e) => e.rel === 'm.json');
    assert.deepEqual(o.map((e) => [e.provenance, e.basis]), [['created', 'exclusive-file']], 'registered once');
    assert.equal(sfs.readFileSync(b.base.abs('m.json'), 'utf8'), 'half');
  } finally {
    removeTemp(temp);
  }
});

// ---------------------------------------------------------------- journal states and diagnostics

test('an absent or empty journal is never reported like a torn or malformed one', () => {
  const j = (s: string | null) => journalText(s === null ? null : Buffer.from(s));
  const line = '{"kind":"workroot-created"}\n';
  assert.deepEqual([j(null), j(''), j(line), j(`${line}{"ki`), j(`{"ki`), j(`x\n${line}`), j('\n'), j('7\n')].map((x) => [x.state, x.kinds.length]), [
    ['absent', 0], ['empty', 0], ['whole', 1], ['torn-tail', 1], ['torn-tail', 0], ['malformed-line', 1], ['malformed-line', 0], ['malformed-line', 0],
  ]);
  assert.equal(describeJournal(j('')), '0 records, 0 workroot-created, journal file empty (no record was ever written)');
  assert.equal(describeJournal(j(`${line}{"ki`)), '1 records, 1 workroot-created, TORN last line');
});

test('writer children report the refusal and stop details, and the cases print them', () => {
  assert.match(src('test', 'native-s3', 'children', 'writer-child.ts'), /refusal: r\.refusal, refusalDetail: r\.refusalDetail, stop: r\.stop\?\.cause \?\? null, stopDetail: r\.stop\?\.detail \?\? null/);
  const cases = src('test', 'native-s3', 'cases', 'stage-d-routine.ts');
  assert.doesNotMatch(cases, /NOT WHOLE|refusalDetail: null \}/);
  assert.ok((cases.match(/childSummary\(/g) ?? []).length >= 9);
});

// ---------------------------------------------------------------- continuation (task section 5)

function rec(over: Partial<CaseRecord> = {}): CaseRecord {
  return { id: 'S3-W05', title: 't', evidence: 'native', expected: '', outcome: 'FAIL', failureKind: 'continuable', detail: [], bodyError: 'x', cleanupError: null, fixtures: { ...emptyAccounting(), basesCreated: 1, bases: [{ name: 'b-1', caseId: 'S3-W05', status: 'removed' }] }, processes: [{ role: 'w', ended: true }], settlement: [{ role: 'w', outcome: 'ended', how: 'exit' }], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0, ...over };
}
const EMPTY: ContainerListing = { status: 'collected', names: [] };

test('A-042-01 a failure is safety-critical unless its call names it continuable', () => {
  assert.throws(() => expect(false, 'm'), (e) => e instanceof Expectation && e.failureClass === 'safety-critical');
  assert.throws(() => expect(false, 'm', 'continuable'), (e) => e instanceof Expectation && e.failureClass === 'continuable');
  assert.match(src('tools', 'native-s3', 'run.ts'), /rec\.failureKind = e instanceof Expectation \? e\.failureClass : 'exception';/);
});

const V8 = 'UNCERTAIN:disk-uncertain (the path failed the S2 rules (V8: Instruction or configuration names above the work root: CLAUDE.md, .git (inside a Git work tree).))';
const refusal = (over: Partial<WriterFacts> = {}): WriterFacts => ({ outcome: 'refused', refusal: 'not-continuable', refusalDetail: V8, r: 'UNCERTAIN', appended: [], ...over });

test('A-042-01 continuable: only a writer refused before starting, writer-busy or V8 alone', async () => {
  assert.equal(classOfRefusal(refusal()), 'continuable');
  assert.equal(classOfRefusal(refusal({ refusal: 'writer-busy', refusalDetail: null, r: null })), 'continuable');
  // The real refusal of the 008E run (reproduced) is continuable, and the stage goes on.
  const x = world('s44e');
  hostFs.writeFileSync(x.drive.hostOf('C:\\CLAUDE.md'), 'x');
  const r = await x.run();
  const cls = classOfRefusal({ outcome: r.outcome, refusal: r.refusal, refusalDetail: r.refusalDetail, r: r.classification?.r, appended: r.appended });
  assert.equal(cls, 'continuable', r.refusalDetail ?? '');
  assert.equal(stopReason(rec({ failureKind: cls }), true), null);
  assert.equal(continuationProblem(rec({ failureKind: cls }), EMPTY), null);
});

test('A-042-01 mandatory stop: authorization, pinning, identity, reparse, creation, confinement and anything unclassified', () => {
  for (const [name, f] of Object.entries({
    'elevated or unknown session': refusal({ refusal: 'session-token-elevated', refusalDetail: null, r: null }),
    'C0 owner or rights': refusal({ refusal: 'c0-ancestor-rights', refusalDetail: null, r: 'R1' }),
    'something already at the target': refusal({ refusal: 'c0-target-exists', refusalDetail: null, r: 'R1' }),
    'helper refusal (pin, identity or reparse ancestor)': refusal({ outcome: 'stopped', refusal: null, refusalDetail: null, r: 'R1', appended: ['workroot-intent', 'workroot-helper'] }),
    'identity differs (R5)': refusal({ refusalDetail: 'R5:identity-differs', r: 'R5' }),
    'an unjournaled folder (R2)': refusal({ refusalDetail: 'R2:exists-not-owned', r: 'R2' }),
    'reparse point (V7)': refusal({ refusalDetail: 'UNCERTAIN:x (the path failed the S2 rules (V7: An ancestor of the work root is a reparse point.))' }),
    'V8 together with V7': refusal({ refusalDetail: V8.replace('))', ' V7: An ancestor is a link.))') }),
    'missing parent (V9)': refusal({ refusalDetail: 'UNCERTAIN:x (the path failed the S2 rules (V9: More than one level is missing.))' }),
    'not verified by both detections': refusal({ refusalDetail: 'UNCERTAIN:x (The work root was not verified by both reparse-point detections.)' }),
    'a damaged journal': refusal({ refusal: 'journal-corrupt', refusalDetail: null, r: null }),
    'a record was written': refusal({ appended: ['workroot-intent'] }),
    'no reason given': refusal({ refusalDetail: null }),
    'no record list': refusal({ appended: undefined }),
    'an unknown child line': {},
    'an unexpected ready': { outcome: 'ready', appended: [] },
  })) {
    assert.equal(refusedBeforeStarting(f), false, name);
    assert.equal(classOfRefusal(f), 'safety-critical', name);
    assert.equal(classOfRefusal(refusal(), f), 'safety-critical', `${name}, next to an ordinary refusal`);
    assert.match(stopReason(rec({ failureKind: classOfRefusal(f) }), true) ?? '', /safety-critical failure.*--keep-going does not apply/, name);
  }
  assert.equal(classOfRefusal(), 'safety-critical', 'no facts');
});

test('A-042-01 only the listed checks can be continuable, each through the shared rule and after its safety checks', () => {
  const classed: string[] = [];
  for (const f of hostFs.readdirSync(nodePath.join(REPO_ROOT, 'test', 'native-s3', 'cases'))) {
    const text = src('test', 'native-s3', 'cases', f);
    assert.doesNotMatch(text, /'continuable'|new Expectation/, `${f}: a class comes only from failure-class.ts`);
    for (const l of text.split('\n')) if (/\bexpect\(/.test(l) && /classOfRefusal/.test(l)) classed.push(`${f}: ${/['`]([^'`]*)['`], (?:rec\.kinds|classOf)/.exec(l)?.[1] ?? l}`);
  }
  const D = 'stage-d-routine.ts: ';
  assert.deepEqual(classed, [
    `${D}the fixture creation did not reach ready`,
    `${D}not exactly one creation reached ready`,
    `${D}the writer did not stop at \${at}`,
    `${D}C6 was not resumed`,
    `${D}the writer did not reach the open transaction`,
    `${D}a writer was refused twice`,
    `${D}the writer did not tear an append`,
    `${D}the writer did not stop at \${at}`,
  ]);
  const text = src('test', 'native-s3', 'cases', 'stage-d-routine.ts');
  const order = (...marks: string[]) => marks.map((m) => text.indexOf(m)).every((n, i, all) => n > 0 && (i === 0 || n > all[i - 1]!));
  assert.ok(order("'more than one creation'", "'not exactly one creation reached ready'"), 'W05: no second creation is ever hidden behind a continuable failure');
  assert.ok(order("'a root that was not refused is not OK on a TRUSTED journal'", "'a writer was refused twice'"), 'W26');
});

test('continuation: only a failure named continuable, only with --keep-going', () => {
  assert.equal(stopReason(rec(), true), null);
  assert.match(stopReason(rec(), false) ?? '', /use --keep-going/);
  assert.equal(continuationProblem(rec(), EMPTY), null);
  for (const [name, over] of Object.entries({
    'a safety-critical failure': { failureKind: 'safety-critical' },
    'another exception': { failureKind: 'exception' },
    'an unclassified failure': { failureKind: undefined },
    'a harness error (also a child that refused its authorization)': { outcome: 'HARNESS_ERROR' },
    'a blocked precondition': { outcome: 'BLOCKED' },
    'an unended process': { processes: [{ role: 'w', ended: false }] },
    'an unresolved process': { settlement: [{ role: 'w', outcome: 'unresolved', how: '' }] },
    'cleanup not started': { cleanupSkipped: 'x' },
    'cleanup failed': { cleanupError: 'cleanup could not run: x' },
    'a leftover': { fixtures: { ...emptyAccounting(), left: [{ base: 'b-1', rel: 'wr', reason: 'identity changed since creation' }] } },
    'a vanished object': { fixtures: { ...emptyAccounting(), vanished: 1 } },
    'an unaccounted base': { fixtures: { ...emptyAccounting(), bases: [{ name: 'b-1', caseId: 'S3-W05', status: 'unaccounted' }] } },
  } as Record<string, Partial<CaseRecord>>)) {
    assert.notEqual(stopReason(rec(over), true), null, `${name} stops`);
    if (!('outcome' in over) && !('failureKind' in over)) assert.notEqual(stopReason(rec({ ...over, outcome: 'PASS' }), true), null, `${name} stops after a PASS too`);
  }
});

test('continuation: the run container must be confirmed intact and empty after the failed case', () => {
  assert.match(continuationProblem(rec(), { status: 'unavailable', reason: 'identity changed' }) ?? '', /could not be confirmed \(identity changed\)/);
  assert.match(continuationProblem(rec(), { status: 'not-applicable' }) ?? '', /could not be confirmed/);
  assert.match(continuationProblem(rec(), { status: 'collected', names: ['b-x'] }) ?? '', /not empty \(1 unexpected entry\)/);
  const left = { ...emptyAccounting(), left: [{ base: 'b-1', rel: 'w24b', reason: 'not removed: not proven created by this run', declared: true }], bases: [{ name: 'b-1', caseId: 'S3-W24', status: 'left' as const }] };
  assert.match(continuationProblem(rec({ fixtures: left }), EMPTY) ?? '', /not all removed/, 'not even past a declared preservation');
  const run = src('tools', 'native-s3', 'run.ts');
  assert.match(run, /stop = stopReason\(rec, keepGoing\);\n.*\n\s+if \(stop === null && rec\.outcome === 'FAIL' && container !== null\) stop = continuationProblem\(rec, await ownContainerListing\(container, null\)\);/);
});

test('continuation: a failed case keeps the run failed whatever follows, and a preserved object is still named', () => {
  const pass = rec({ id: 'S3-W12', outcome: 'PASS', bodyError: null });
  const kept = rec({ id: 'S3-W24', outcome: 'PASS', bodyError: null, fixtures: { ...emptyAccounting(), left: [{ base: 'b-2', rel: 'w24b', reason: 'not removed: not proven created by this run', declared: true }], bases: [{ name: 'b-2', caseId: 'S3-W24', status: 'left' }] } });
  const reconciliation = reconcileInventory({ createsFixtures: false, before: { status: 'collected', names: [] }, after: { status: 'collected', names: [] }, bases: [], left: [], vanished: 0 });
  const d = decideCompletion({ cases: [rec(), pass], preStop: null, reconciliation, unresolvedProcesses: [] });
  assert.deepEqual([d.exitCode, d.completion], [1, 'FAIL']);
  const e = decideCompletion({ cases: [rec(), pass, kept], preStop: null, reconciliation, unresolvedProcesses: [] });
  assert.deepEqual([e.exitCode, e.completion], [1, 'FAIL']);
  assert.ok(e.reasons.some((x) => /1 object\(s\) left in place \(1 declared\): never remove them before Architect review/.test(x)));
});

/**
 * AT-44 to AT-50: cloud rehearsal of the Windows attempt verification suite
 * (Assignment 010D). The real runner, case bodies, production attempt code and
 * accepted S3 fixture rules on a simulated drive, probe, helper and launcher.
 * It shows that the suite works and that its claims can fail; it is never
 * Windows evidence.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mock, test } from 'node:test';
import { runSuite } from '../../tools/native-attempts/run.ts';
import { BODIES } from '../native-attempts/cases.ts';
import { AREAS, CASES } from '../native-attempts/inventory.ts';
import type { SuiteReport } from '../native-attempts/support/report.ts';
import { PHASES } from '../native-attempts/support/timing.ts';
import { type Rehearsal, rehearsal, type RehearsalOptions } from './native-sim/parts.ts';
import { SKIP } from './support.ts';

async function session(o: RehearsalOptions = {}, only?: string[], r: Rehearsal = rehearsal(o)): Promise<{ report: SuiteReport; r: Rehearsal; shared: string | null }> {
  const report = await runSuite(r.parts, { fingerprint: 'f'.repeat(16), log: () => undefined, ...(only !== undefined ? { only } : {}) });
  const dir = path.join(r.parts.outputRoot, fs.readdirSync(r.parts.outputRoot)[0]!);
  return { report, r, shared: fs.existsSync(path.join(dir, 'report.md')) ? fs.readFileSync(path.join(dir, 'report.md'), 'utf8') : null };
}
const outcomes = (r: SuiteReport): string[] => r.cases.map((c) => `${c.id} ${c.evidence === 'not-run' ? 'not-run' : c.outcome}`);
const failedClaims = (r: SuiteReport): string[] => r.cases.flatMap((c) => c.assertions.filter((a) => a.status === 'failed').map((a) => a.id));
const left = (r: Rehearsal): string[] => fs.readdirSync(r.local);

test('AT-44: the whole session passes, decides every claim of all seven areas and leaves nothing', { skip: SKIP }, async () => {
  assert.deepEqual(Object.keys(BODIES).sort(), CASES.map((c) => c.id).sort());
  for (const n of Object.keys(AREAS)) assert.ok(CASES.some((c) => c.claims.some((k) => k.area === Number(n))), `area ${n} has a claim`);
  const ids = CASES.flatMap((c) => c.claims.map((k) => k.id));
  assert.equal(new Set(ids).size, ids.length);

  const { report, r, shared } = await session();
  assert.deepEqual([report.exitCode, report.completion, report.stop], [0, 'PASS', null], JSON.stringify(report.completionReasons));
  assert.ok(report.cases.every((c) => c.assertions.length === CASES.find((d) => d.id === c.id)!.claims.length && c.assertions.every((a) => a.status === 'observed')), JSON.stringify(report.cases.flatMap((c) => c.assertions.filter((a) => a.status !== 'observed'))));
  assert.deepEqual(left(r), []);
  assert.equal(report.fixtures.created, report.fixtures.removed);
  assert.equal(report.timing!.samples, 10);
  assert.ok(PHASES.every((p) => report.timing!.phases[p].worst >= report.timing!.phases[p].typical));
  // Never mistakable for Windows evidence, and shareable.
  assert.equal(report.evidence, 'simulated');
  assert.ok(report.cases.every((c) => c.evidence === 'simulated'));
  assert.match(shared!, /SIMULATED \(cloud rehearsal\)\. This is not Windows evidence/);
  assert.doesNotMatch(shared!, /S-1-5-21|br-ready-|[0-9a-f]{8}-[0-9a-f]{4}-4/);
});

test('AT-45: what the system does not allow or show is reported as not observed, never as a pass of that claim', { skip: SKIP }, async () => {
  const real = fs.symlinkSync;
  const m = mock.method(fs, 'symlinkSync', (to: string, at: string, type?: 'junction') => (type === 'junction' ? real(to, at, type) : assert.fail(Object.assign(new Error('EPERM'), { code: 'EPERM' }))));
  try {
    const { report } = await session({ deletion: 'posix' }, ['NA-03', 'NA-04']);
    assert.equal(report.exitCode, 0, JSON.stringify(report.completionReasons));
    const open = report.cases.flatMap((c) => c.assertions.filter((a) => a.status === 'not-observed').map((a) => a.id));
    assert.deepEqual(open, ['symlinks-removed', 'symlink-targets', 'pending-at-removal', 'pending-at-inventory']);
  } finally {
    m.mock.restore();
  }
});

test('AT-46: independent failures are all collected in one session, each with its trace', { skip: SKIP }, async () => {
  const { report, r } = await session(
    {
      // Two unrelated defects: a removal that ignores a lock, and files that do not inherit.
      tamper: (p) => ({ ...p, lock: () => () => undefined, security: async (items) => ({ ...(await p.security(items)), entries: (await p.security(items)).entries.map((e, i) => (items[i]!.file ? { ...e!, sddl: 'O:SYG:SYD:' } : e)) }) }),
    },
    ['NA-01', 'NA-04', 'NA-05'],
  );
  assert.deepEqual(outcomes(report), ['NA-01 FAIL', 'NA-04 FAIL', 'NA-05 PASS']);
  assert.deepEqual(failedClaims(report), ['content-inherits', 'locked', 'locked-restart', 'locked-later']);
  assert.equal(report.exitCode, 1);
  assert.equal(report.stop, null);
  assert.match(report.cases[1]!.assertions[0]!.evidence, /last attempt: state closed.*calls: .*unlink note\.txt ok/);
  assert.deepEqual(left(r), [], 'the fixtures of failed cases are removed too');
});

test('AT-47: a failed safety claim stops the session at once', { skip: SKIP }, async () => {
  // A second process that never ends, as far as anyone can see.
  const { report } = await session({ tamper: (p) => ({ ...p, look: async () => ({ state: 'unknown', created: null, createdMs: null }) }) }, ['NA-02', 'NA-05']);
  assert.deepEqual(outcomes(report), ['NA-02 FAIL', 'NA-05 not-run']);
  assert.deepEqual(failedClaims(report), ['cancelled-processes']);
  assert.match(report.stop!, /safety-critical/);
  assert.equal(report.exitCode, 1);
});

test('AT-48: an exception stops the session, and while a process is not proven ended every fixture stays', { skip: SKIP }, async () => {
  const thrown = await session({ tamper: () => assert.fail('no platform') as never }, ['NA-01', 'NA-05']);
  assert.deepEqual(outcomes(thrown.report), ['NA-01 FAIL', 'NA-05 not-run']);
  assert.match(thrown.report.stop!, /fixture was left|exception/);

  let looks = 0;
  const { report, r } = await session({ tamper: (p) => ({ ...p, look: async (pid) => (++looks <= 3 ? p.look(pid) : { state: 'unknown', created: null, createdMs: null }) }) }, ['NA-09']);
  assert.equal(report.cases[0]!.outcome, 'FAIL');
  assert.match(report.stop!, /not observed to end/);
  assert.match(report.cases[0]!.cleanupSkipped!, /unresolved process/);
  assert.ok(report.fixtures.left.length > 1 && left(r).length === 1, 'nothing was removed');
});

test('AT-49: a fixture of an earlier run means nothing is run', { skip: SKIP }, async () => {
  const r = rehearsal();
  fs.mkdirSync(path.join(r.local, 'br-s3-ABCDEFGHJKLMNPQRSTUVWXYZ'));
  const { report } = await session({}, undefined, r);
  assert.equal(report.exitCode, 5);
  assert.ok(report.cases.every((c) => c.evidence === 'not-run'));
  assert.deepEqual(left(r), ['br-s3-ABCDEFGHJKLMNPQRSTUVWXYZ']);
});

test('AT-50: a step a case cannot carry out is a harness error, not a result about the product', { skip: SKIP }, async () => {
  const m = mock.method(fs, 'linkSync', () => assert.fail(Object.assign(new Error('EIO'), { code: 'EIO' })));
  try {
    const { report, r } = await session({}, ['NA-06', 'NA-05']);
    assert.deepEqual(outcomes(report), ['NA-05 PASS', 'NA-06 FAIL']);
    assert.match(report.stop!, /exception failure/);
    assert.deepEqual(left(r), []);
  } finally {
    m.mock.restore();
  }
});

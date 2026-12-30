/** PJ-45 to PJ-49 (Assignment 016C): cloud rehearsal of the Windows check X0 on simulated parts. Never Windows evidence. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { runSuite } from '../../tools/native-attempts/run.ts';
import { projectSuite, singleSuite } from '../../tools/native-projects/run.ts';
import { SchemaTooNewError } from '../../src/app/db.ts';
import { refusalOf } from '../native-projects/cases.ts';
import type { SuiteReport } from '../native-attempts/support/report.ts';
import { AREAS, CASES } from '../native-projects/inventory.ts';
import { type SimOptions, simulated } from './native-sim/world.ts';

async function session(o: SimOptions = {}, only?: string[]): Promise<{ report: SuiteReport; left: string[]; shared: string }> {
  const s = simulated(o);
  const report = await runSuite(s.parts, { fingerprint: 'f'.repeat(16), log: () => undefined, ...(only !== undefined ? { only } : {}) }, projectSuite(s.open));
  const dir = path.join(s.parts.outputRoot, fs.readdirSync(s.parts.outputRoot)[0]!);
  return { report, left: fs.readdirSync(s.r.local), shared: fs.readFileSync(path.join(dir, 'report.md'), 'utf8') };
}
/** The simulated drive needs a POSIX host. */
const SKIP = process.platform === 'win32' ? 'cloud rehearsal' : false;
const failed = (r: SuiteReport): string[] => r.cases.flatMap((c) => c.assertions.filter((a) => a.status === 'failed').map((a) => a.id));
const why = (r: SuiteReport): string => JSON.stringify([r.completionReasons, r.stop, r.cases.map((c) => [c.id, c.outcome, c.bodyError, c.detail]), failed(r)], null, 1);

test('PJ-45 the whole session decides every claim, leaves nothing and is labelled as simulated', { skip: SKIP }, async () => {
  assert.deepEqual(Object.keys(projectSuite(async () => assert.fail()).bodies).sort(), CASES.map((c) => c.id));
  const ids = CASES.flatMap((c) => c.claims.map((k) => k.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const n of Object.keys(AREAS)) assert.ok(CASES.some((c) => c.claims.some((k) => k.area === Number(n))));
  const { report, left, shared } = await session();
  assert.deepEqual([report.exitCode, report.completion], [0, 'PASS'], why(report));
  assert.deepEqual(report.cases.flatMap((c) => c.assertions.filter((a) => a.status !== 'observed').map((a) => a.id)), []);
  assert.deepEqual(left, []);
  assert.equal(report.fixtures.created, report.fixtures.removed);
  assert.match(shared, /^# Local project snapshots, Windows check X0: PASS/);
  assert.match(shared, /SIMULATED \(cloud rehearsal\)\. This is not Windows evidence/);
  assert.match(shared, /time for 1000 files: preview .* creation .* text search .* deletion /);
  assert.match(shared, /invented source files: \d+ objects made, \d+ removed, 0 left/);
  // Shareable: no path, account, planted value or private name.
  assert.doesNotMatch(shared, /S-1-5-21|Geheim|marzipan|\/tmp\/|br-ready-/);
});

test('PJ-46 a wrong behaviour of the system is found by its claim', { skip: SKIP }, async () => {
  const names = await session({ tamper: (w) => ({ ...w, attributes: () => ({ ...w.attributes(), list: async () => null }) }) }, ['XP-01']);
  assert.equal(names.report.exitCode, 1);
  assert.ok(failed(names.report).includes('names-agree'));
  const open = await session({ tamper: (w) => ({ ...w, inheritsPrivate: async () => false }) }, ['XP-04', 'XP-06']);
  assert.deepEqual([failed(open.report), open.report.cases[1]!.evidence], [['storage-private'], 'not-run'], 'a failed safety claim ends the session');
  assert.deepEqual(open.left, [], 'the fixtures of the failed case are still removed');
  const unmarked = await session({ tamper: (w) => ({ ...w, markOnlineOnly: () => false }) }, ['XP-02']);
  assert.equal(unmarked.report.exitCode, 0);
  assert.equal(unmarked.report.cases[0]!.assertions.find((a) => a.id === 'online-only-left-out')!.status, 'not-observed');
});

test('PJ-47 something unknown in the source folder is never removed: everything stays, exit 3', { skip: SKIP }, async () => {
  const { report, left } = await session({ tamper: (w) => ({ ...w, removeFolderLink: (p) => {
    if (p.endsWith('linked')) fs.writeFileSync(path.join(path.dirname(p), 'from-somebody-else.txt'), 'x');
    w.removeFolderLink(p);
  } }) }, ['XP-02', 'XP-06']);
  assert.equal(report.exitCode, 3, why(report));
  assert.equal(left.length, 1, 'the run folder stays');
  assert.ok(report.fixtures.left.length > 0);
  assert.equal(report.cases[1]!.evidence, 'not-run');
});

test('PJ-54 XP-06 alone: every claim of the way back, a report that says it is partial, and only the exact refusal counts', { skip: SKIP }, async () => {
  const s = simulated({});
  const report = await runSuite(s.parts, { fingerprint: 'f'.repeat(16), log: () => undefined }, singleSuite(projectSuite(s.open)));
  assert.deepEqual([report.exitCode, report.cases.map((c) => c.id)], [0, ['XP-06']], why(report));
  assert.deepEqual(report.cases[0]!.assertions.map((a) => [a.id, a.status]), ['update', 'older-refuses', 'file-released', 'way-back'].map((id) => [id, 'observed']));
  assert.deepEqual(fs.readdirSync(s.r.local), []);
  const dir = path.join(s.parts.outputRoot, fs.readdirSync(s.parts.outputRoot)[0]!);
  assert.match(fs.readFileSync(path.join(dir, 'report.md'), 'utf8'), /^# Windows check X0, ONLY XP-06: PASS/);
  assert.match(singleSuite(projectSuite(s.open)).text.native, /Partial session: only XP-06 was run/);
  assert.equal(refusalOf(() => { throw new SchemaTooNewError('x'); }), 'SchemaTooNewError');
  assert.equal(refusalOf(() => { throw new Error('database is locked'); }), 'another error');
  assert.equal(refusalOf(() => undefined), 'accepted');
});

/** AT-51, AT-53 to AT-55 and AT-60: start condition, separation and arithmetic of the Windows attempt verification suite (Assignment 010D). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CASES } from '../native-attempts/inventory.ts';
import { Claims } from '../native-attempts/support/claims.ts';
import { COMMAND, evaluateGate, type GateInput, SCRIPT } from '../native-attempts/support/gate.ts';
import { type Marks, sampleOf, spread, timingReport } from '../native-attempts/support/timing.ts';
import { REPO_ROOT } from '../readiness/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';

const FP = '0123456789abcdef';
const HELPER = 'fedcba9876543210';
const ok: GateInput = {
  platform: 'win32',
  argv: ['--run', `--confirm=${FP}:${HELPER}`],
  env: { npm_lifecycle_event: SCRIPT, npm_lifecycle_script: COMMAND },
  fingerprint: FP,
  nodeVersion: '24.20.0',
  binaries: { testVariantHelper: HELPER, pinsMatch: { productionHelper: true, testVariantHelper: true, launcher: true } },
};

test('AT-51: the gate opens only for this script, this code, this helper, on Windows', () => {
  assert.deepEqual(evaluateGate(ok), { ok: true, mode: 'run' });
  assert.deepEqual(evaluateGate({ ...ok, argv: ['--preview'] }), { ok: true, mode: 'preview' });
  const refused: [string, Partial<GateInput>, RegExp][] = [
    ['no npm evidence', { env: {} }, /npm run/],
    ['another script', { env: { npm_lifecycle_event: 'test:all', npm_lifecycle_script: COMMAND } }, /npm run/],
    ['another command line', { env: { npm_lifecycle_event: SCRIPT, npm_lifecycle_script: 'node x.ts' } }, /npm run/],
    ['test runner', { env: { ...ok.env, NODE_TEST_CONTEXT: 'child' } }, /test runner/],
    ['other system', { platform: 'linux' }, /Windows only/],
    ['other Node', { nodeVersion: '22.1.0' }, /Node\.js 24/],
    ['a changed binary', { binaries: { ...ok.binaries, pinsMatch: { ...ok.binaries.pinsMatch, launcher: false } } }, /pinned/],
    ['no option', { argv: [] }, /exactly one/],
    ['no confirmation', { argv: ['--run'] }, /exactly one/],
    ['an extra option', { argv: [...ok.argv, '--keep-going'] }, /exactly one/],
    ['a bare confirmation', { argv: ['--run', '--confirm'] }, /--confirm=/],
    ['other code', { argv: ['--run', `--confirm=${HELPER}:${HELPER}`] }, /source fingerprint/],
    ['another helper', { argv: ['--run', `--confirm=${FP}:${FP}`] }, /fixture helper/],
    ['no fingerprint', { fingerprint: '' }, /fingerprint/],
  ];
  for (const [what, change, why] of refused) {
    const g = evaluateGate({ ...ok, ...change });
    assert.ok(!g.ok && why.test(g.reason), what);
  }
});

test('AT-53: the suite has no recursive, permission, ownership or alternative-descriptor call, and nothing else can start it', () => {
  const files = (dir: string): string[] => fs.readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const own = [...files('test/native-attempts'), ...files('tools/native-attempts')];
  assert.ok(own.length >= 14);
  for (const f of own) {
    // The one exception is the output folder below the repository.
    const s = readSourceText(path.join(REPO_ROOT, f)).replace('fs.mkdirSync(parts.outputRoot, { recursive: true });', '');
    assert.doesNotMatch(s, /recursive: true|rmSync|icacls|takeown|Set-Acl|chownSync|empty-dacl|no-user-entry|null-dacl|taskkill/, f);
    assert.equal(/chmodSync/.test(s), f === 'test/native-attempts/support/bench.ts', `${f}: only Bench.setReadOnly changes an attribute`);
    assert.doesNotMatch(s, /\bchmodSync/, `${f}: only through the open handle of the verified file`);
    // A retry is a new try only through AttemptBase.change, which checks again (A-049-02).
    assert.equal((s.match(/\bpatiently\(/g) ?? []).length, f === 'test/native-attempts/support/base.ts' ? 1 : 0, f);
    assert.doesNotMatch(s, /BoardroomRuntime|C:\\\\Users/, `${f}: no production location`);
    assert.doesNotMatch(f, /\.test\.ts$/, 'never discovered as a test');
  }
  // The fixture helper is asked for the private descriptor without a fault, in one place.
  const users = own.filter((f) => /createTestVariantHelperLauncher\(/.test(readSourceText(path.join(REPO_ROOT, f))));
  assert.deepEqual(users, ['tools/native-attempts/run.ts']);
  assert.match(readSourceText(path.join(REPO_ROOT, users[0]!)), /createTestVariantHelperLauncher\(target, \{ descriptor: 'private', fault: 'none' \}, process\.env\)/);
  const scripts = (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
  assert.deepEqual(Object.entries(scripts).filter(([, v]) => /native-attempts/.test(v)), [[SCRIPT, COMMAND]]);
});

test('AT-54: claims: undecided and failed ones fail the case, a failure stays, a safety failure is thrown at once', () => {
  const defs = [
    { id: 'a', area: 0, text: '' },
    { id: 'b', area: 0, text: '', optional: true as const },
  ];
  const fresh = (): Claims => new Claims(defs, () => undefined);
  let c = fresh();
  assert.throws(() => c.settle(), { failureClass: 'continuable', message: /a$/ });
  c.ok('a', true, 'x');
  c.unseen('b', 'cannot happen here');
  c.settle();
  c = fresh();
  c.explain = () => 'trace';
  c.ok('a', false, 'x');
  c.ok('a', true, 'y');
  assert.deepEqual(c.records()[0], { id: 'a', status: 'failed', evidence: 'x | trace' });
  assert.throws(() => c.settle(), { failureClass: 'continuable' });
  c = fresh();
  c.unseen('a', 'not seen');
  assert.throws(() => c.settle(), /1 claim/);
  assert.throws(() => fresh().safe('a', false, 'x'), { failureClass: 'safety-critical' });
  assert.throws(() => c.ok('z', true, ''), /unknown claim/);
  // A-049-01: a safety claim stops the run however it fails: reported by ok(), or never decided.
  const strict = [defs[0]!, { id: 's', area: 0, text: '', safety: true as const }];
  assert.throws(() => new Claims(strict, () => undefined).ok('s', false, 'x'), { failureClass: 'safety-critical' });
  c = new Claims(strict, () => undefined);
  c.ok('a', true, 'x');
  assert.throws(() => c.settle(), { failureClass: 'safety-critical', message: /s$/ });
  c.ok('s', true, 'x');
  c.settle();
});

test('AT-60: the foundational claims are the reviewed ones (A-049-01)', () => {
  assert.deepEqual(
    CASES.flatMap((c) => c.claims.filter((k) => k.safety === true).map((k) => k.id)),
    ['folder-contract-c', 'content-inherits', 'private-temp', 'verified-first', 'real-containment', 'cancelled-processes', 'timed-out-processes', 'junction-targets', 'symlink-targets', 'hard-link-outside', 'hard-link-inside', 'hard-link-blocks', 'acknowledge-early', 'hard-link-target', 'crash-processes', 'crash-running', 'crash-acknowledge-early', 'foreign-entry'],
  );
});

test('AT-55: timing arithmetic', () => {
  const m: Marks = { called: 0, admit: 10, admitted: 110, dispatched: 310, exited: 1310, settled: 1360, finish: 1400, inventoried: 1700, removed: 1900, returned: 1910 };
  const p = [
    { at: 20, ms: 80 },
    { at: 120, ms: 120 },
  ];
  const s = sampleOf(m, p)!;
  assert.deepEqual(s.phases, { checks: 10, admission: 100, preparation: 200, execution: 1000, settlement: 50, inventory: 300, cleanup: 200, release: 10 });
  assert.deepEqual([s.total, s.overhead, s.probes, s.probeMs], [1870, 870, 2, 200], 'the suite\'s own work between settled and finish is not counted');
  const { removed: _r, ...partial } = m;
  assert.equal(sampleOf(partial, p), null);
  assert.deepEqual(spread([5, 1, 9, 3]), { typical: 3, worst: 9, best: 1 });
  assert.equal(spread([]), null);
  assert.equal(timingReport([s], p)!.probeShare, 23);
  assert.equal(timingReport([], p), null);
});

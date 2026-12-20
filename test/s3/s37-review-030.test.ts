/**
 * s37 (Assignment 005B.3F.3D.1): Architect Review 030 corrections.
 *
 * A-030-01: no listing (readdir) of a location before both locations are
 * established and shown to be separate; a %TEMP% lexically inside a
 * Design R entry is refused before anything is probed or inspected.
 * A-030-02: the acknowledged historical record of a stage C report is
 * validated exactly (both lists, strings, frozen names, no duplicates,
 * equal membership) before it can make stage D eligible.
 *
 * The entry-point tests use only localFixtureInventory, latestStageCEvidence
 * and reconcileInventory; they were run unchanged against the reviewed head
 * ec4d8b1 to demonstrate the defects (record section 14). The last test
 * covers the new pure helpers directly. Simulated Windows paths only.
 */
import assert from 'node:assert/strict';
import nodePath from 'node:path';
import test from 'node:test';
import { binaryFacts } from '../native-s3/cases/stage-a.ts';
import { STAGE_C_CASES } from '../native-s3/cases/stage-c.ts';
import { localFixtureInventory } from '../native-s3/cases/stage-e.ts';
import { type InventoryResult, reconcileInventory } from '../native-s3/support/completion.ts';
import { type CaseRecord, emptyAccounting, type NativeReport, NATIVE_SUITE_SCHEMA, NATIVE_SUITE_TOOL } from '../native-s3/support/evidence.ts';
import { acknowledgedListProblem, ACKNOWLEDGED_HISTORICAL, lexicallyProhibited, validateAcknowledgedRecord } from '../native-s3/support/legacy-names.ts';
import { latestStageCEvidence } from '../native-s3/support/stage-c-evidence.ts';
import { type Call, type FakeWinNode, fakeWinInventory, parentFirstViolations, winChain } from './support/native-fixture-ports.ts';

const ACK = [...ACKNOWLEDGED_HISTORICAL];
const [A, B, C] = [ACK[0]!, ACK[1]!, ACK[7]!];
const L = 'C:\\Users\\someone\\AppData\\Local';
const T = `${L}\\Temp`;
const CONTAINER = `${L}\\br-s3-${'Q'.repeat(24)}`;

const run = async (nodes: Record<string, FakeWinNode>, temp: string) => {
  const calls: Call[] = [];
  const r = await localFixtureInventory(fakeWinInventory(nodes, { env: L, known: L, temp }, calls));
  return { r, calls };
};
const f = (p: string) => p.toLowerCase();
const atOrBelow = (p: string, root: string) => f(p) === f(root) || f(p).startsWith(`${f(root)}\\`);
const listed = (calls: Call[]) => calls.filter((c) => c.op === 'readdir').map((c) => c.path);

// ---------------------------------------------------------------- A-030-01

test('A-030-01: %TEMP% inside a Design R container is refused before anything at or beneath the container is probed, inspected or listed', async () => {
  for (const temp of [`${CONTAINER}\\Temp`, `${CONTAINER}\\b-${'x'.repeat(24)}\\Temp`, `${L}\\BR-S3-${'z'.repeat(24)}\\Temp`, `${L}\\br-s3-s20-abc123\\Temp`]) {
    const container = temp.slice(0, temp.indexOf('\\', L.length + 1));
    const nodes: Record<string, FakeWinNode> = { ...winChain(L, { entries: [nodePath.win32.basename(container)] }), ...winChain(temp, { entries: [...ACK] }) };
    const { r, calls } = await run(nodes, temp);
    assert.equal(r.status, 'unavailable', temp);
    assert.match((r as { reason: string }).reason, /inside a %LOCALAPPDATA%\\br-s3-\* \(Design R\) entry/);
    assert.deepEqual(calls.filter((c) => atOrBelow(c.path, container)), [], `${temp}: no operation at or beneath the container`);
    assert.deepEqual(listed(calls), [], 'nothing listed; never an empty successful inventory');
  }
});

test('A-030-01: %TEMP% equal to a Design R container, or to Local, is refused before any operation', async () => {
  for (const temp of [CONTAINER, L, L.toUpperCase()]) {
    const nodes: Record<string, FakeWinNode> = { ...winChain(L, { entries: [nodePath.win32.basename(CONTAINER)] }), [CONTAINER]: { entries: [...ACK] }, [L.toUpperCase()]: { entries: [...ACK] } };
    const { r, calls } = await run(nodes, temp);
    assert.equal(r.status, 'unavailable', temp);
    assert.deepEqual(calls, [], `${temp}: not even probed`);
  }
});

test('A-030-01: %TEMP% resolving to a protected fixture location (subst or link seen only by its real path) is never listed', async () => {
  const nodes: Record<string, FakeWinNode> = { ...winChain(L, { entries: [] }), ...winChain('S:\\Temp', { entries: [...ACK], realpath: `${CONTAINER}\\Temp` }) };
  const { r, calls } = await run(nodes, 'S:\\Temp');
  assert.equal(r.status, 'unavailable');
  assert.ok(!listed(calls).some((p) => f(p) === f('S:\\Temp')), 'the %TEMP% folder is never listed');
  assert.deepEqual(listed(calls), [], 'nothing listed before the location is accepted');
});

test('A-030-01: an identity alias or contradictory chain observation refuses before any resolution or listing', async () => {
  const lid = 500n;
  const worlds: [string, Record<string, FakeWinNode>, string][] = [
    // An 8.3 short-name spelling of Local, with %TEMP% below it inside a run container.
    ['short-name alias into a container', { ...winChain(L, { entries: [], id: lid }), 'C:\\Users\\SOMEON~1': { id: 101n }, 'C:\\Users\\someone': { id: 101n }, 'C:\\Users\\SOMEON~1\\AppData': { id: 102n }, 'C:\\Users\\someone\\AppData': { id: 102n }, 'C:\\Users\\SOMEON~1\\AppData\\Local': { id: lid }, [`C:\\Users\\SOMEON~1\\AppData\\Local\\br-s3-${'Q'.repeat(24)}`]: { id: 103n }, [`C:\\Users\\SOMEON~1\\AppData\\Local\\br-s3-${'Q'.repeat(24)}\\Temp`]: { entries: [...ACK] } }, `C:\\Users\\SOMEON~1\\AppData\\Local\\br-s3-${'Q'.repeat(24)}\\Temp`],
    // A subst drive whose root is Local.
    ['subst root = Local', { ...winChain(L, { entries: [], id: lid }), 'S:\\': { id: lid }, 'S:\\Temp': { entries: [...ACK] } }, 'S:\\Temp'],
    // The same directory under a second spelling observed as two directories (contradictory).
    ['contradictory observation', { ...winChain(L, { entries: [] }), 'C:\\Users\\SOMEONE': { id: 900n }, 'C:\\Users\\SOMEONE\\Temp': { entries: [...ACK] } }, 'C:\\Users\\SOMEONE\\Temp'],
    // Same directory identity as Local under another path.
    ['same identity', { ...winChain(L, { entries: [], id: lid }), ...winChain('D:\\X', { entries: [...ACK], id: lid }) }, 'D:\\X'],
    // Incomplete identity.
    ['incomplete identity', { ...winChain(L, { entries: [] }), [T]: { entries: [...ACK], id: 0n } }, T],
  ];
  for (const [what, nodes, temp] of worlds) {
    const { r, calls } = await run(nodes, temp);
    assert.equal(r.status, 'unavailable', what);
    assert.match((r as { reason: string }).reason, /historical exception refused/, what);
    assert.deepEqual(listed(calls), [], `${what}: nothing listed`);
    assert.deepEqual(calls.filter((c) => c.op === 'realpath'), [], `${what}: nothing resolved`);
    assert.deepEqual(parentFirstViolations(calls, 'win32'), [], what);
  }
});

test('A-030-01: the ordinary layout lists exactly Local and %TEMP%, and only after both were established, resolved and separated', async () => {
  const { r, calls } = await run({ ...winChain(L, { entries: [] }), [T]: { entries: [...ACK, 'br-s3-s20-abc124'] } }, T);
  assert.equal(r.status, 'collected');
  assert.deepEqual(listed(calls), [L, T]);
  const firstList = calls.findIndex((c) => c.op === 'readdir');
  const lastOther = calls.map((c) => c.op !== 'readdir').lastIndexOf(true);
  assert.ok(firstList > lastOther, 'every probe, lstat and realpath precedes the first listing');
  assert.deepEqual(calls.filter((c) => c.op === 'realpath').map((c) => c.path), [L, T]);
  assert.deepEqual(parentFirstViolations(calls, 'win32'), []);
});

test('A-030-01: a legacy %TEMP% that fails G9 is still listed read-only (no security read; G9 gates creation, not accounting)', async () => {
  // The inventory ports have no security observation at all: the %TEMP% access list (G9 FAIL on Eric's PC) is never read here.
  const ports = fakeWinInventory({ ...winChain(L, { entries: [] }), [T]: { entries: [...ACK] } }, { env: L, known: L, temp: T }, []);
  assert.equal('security' in ports, false);
  const { r, calls } = await run({ ...winChain(L, { entries: [] }), [T]: { entries: [...ACK] } }, T);
  assert.equal(r.status, 'collected');
  assert.deepEqual((r as Extract<InventoryResult, { status: 'collected' }>).acknowledged, [...ACK].sort());
  assert.deepEqual(calls.filter((c) => c.op === 'security'), []);
});

// ---------------------------------------------------------------- A-030-02

const FP = '0123456789abcdef';
const RUN = 'C-20261220T110000Z';
const rec = (id: string): CaseRecord => ({ id, title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0 });

function evidence(ah: unknown): { ok: boolean; reason?: string } {
  const report = {
    schemaVersion: NATIVE_SUITE_SCHEMA, tool: NATIVE_SUITE_TOOL, toolVersion: 'x', assignment: 'x', stage: 'C', tier: 'ec3a', startedAt: RUN, endedAt: RUN,
    source: { gitRevision: null, sourceFingerprint: FP }, environment: { platform: 'win32', node: '24', powershell: '5.1', osRelease: '10' }, binaries: binaryFacts(),
    cases: STAGE_C_CASES.map((c) => rec(c.id)), totals: { PASS: STAGE_C_CASES.length, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 },
    fixtures: { ...emptyAccounting(), container: { name: 'br-s3-x', status: 'removed', reason: null } }, leftovers: { before: [], after: [] },
    ...(ah === undefined ? {} : { acknowledgedHistorical: ah }),
    inventory: { before: 'collected', after: 'collected' }, reconciliation: { ok: true, problems: [], inventoryUnavailable: false, historical: [], preserved: [] },
    completion: 'PASS', completionReasons: [], unresolvedProcesses: [], stop: null, excludedAssertions: [], exitCode: 0, sanitization: { status: 'PASS', findings: [] }, notice: [],
  } as unknown as NativeReport;
  const root = '/br-sim/evidence';
  const files = new Map<string, string>([
    [nodePath.join(root, RUN, 'gate.json'), JSON.stringify({ stage: 'C', fingerprint: FP, stageCPrivateCreation: { fingerprint: FP, testHelperSha256Prefix: binaryFacts().testVariantHelper } })],
    [nodePath.join(root, RUN, 'ledger.jsonl'), `${JSON.stringify({ event: 'run-complete' })}\n`],
    [nodePath.join(root, RUN, 'local-detail.json'), JSON.stringify(report)],
    [nodePath.join(root, RUN, 'report.json'), JSON.stringify(report)],
  ]);
  return latestStageCEvidence({ root, fingerprint: FP, binaries: binaryFacts(), required: STAGE_C_CASES.map((c) => c.id), io: { readdir: () => [RUN], readFile: (p) => { const t = files.get(p); if (t === undefined) throw new Error('ENOENT'); return t; } } });
}
const ah = (before: unknown, after: unknown) => ({ source: 'E-20261220T113732Z', wording: 'w', before, after, separation: { before: 'separated', after: 'separated' } });
const shuffled = <T,>(xs: readonly T[], seed: number): T[] => {
  const out = [...xs];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

test('A-030-02: malformed, duplicated or contradictory acknowledged records refuse stage D eligibility', () => {
  const refused: [string, unknown][] = [
    ['[A,A] versus [A,B]', ah([A, A], [A, B])],
    ['[A,B] versus [A,A]', ah([A, B], [A, A])],
    ['identical duplicated arrays', ah([A, A], [A, A])],
    ['duplicate case variants', ah([A, A.toUpperCase()], [A, A.toUpperCase()])],
    ['unknown name before', ah(['br-s3-s20-abc124'], [])],
    ['unknown name after', ah([], ['br-s3-s20-abc124'])],
    ['unknown name in both', ah(['br-s3-s21-zzzzzz'], ['br-s3-s21-zzzzzz'])],
    ['non-string before', ah([42], [])],
    ['non-string after', ah([A], [A, null])],
    ['before missing', { source: 'x', after: [] }],
    ['after missing', { source: 'x', before: [] }],
    ['before not a list', ah('br-s3-s20-5VRP00', [A])],
    ['after an object', ah([], { 0: A })],
    ['the account is null', null],
    ['the account is a list', [A]],
    ['the account is missing', undefined],
    ['different valid subsets of equal size', ah([A, B], [A, C])],
    ['one more after', ah([A], [A, B])],
  ];
  for (const [what, record] of refused) {
    const e = evidence(record);
    assert.equal(e.ok, false, what);
    assert.match(e.reason ?? '', /acknowledged/, what);
  }
});

test('A-030-02: valid records stay valid (empty, subsets, reordered, all 20 in different orders)', () => {
  const accepted: [string, unknown][] = [
    ['empty', ah([], [])],
    ['one', ah([C], [C])],
    ['subset', ah(ACK.slice(3, 9), ACK.slice(3, 9))],
    ['reordered subset', ah([A, B, C], [C, A, B])],
    ['all 20', ah(ACK, ACK)],
  ];
  for (let seed = 1; seed <= 5; seed++) accepted.push([`all 20 shuffled ${seed}`, ah(shuffled(ACK, seed), shuffled(ACK, seed * 7 + 3))]);
  for (const [what, record] of accepted) assert.deepEqual(evidence(record), { ok: true, run: RUN }, what);
});

test('A-030-02: the run reconciliation reports a duplicated or unknown acknowledged record as a problem, never a pass', () => {
  const coll = (acknowledged: string[]): InventoryResult => ({ status: 'collected', names: [], acknowledged });
  for (const [b, a] of [[[A, A], [A, A]], [[A, A], [A, B]], [['br-s3-s20-abc124'], ['br-s3-s20-abc124']]] as string[][][]) {
    const r = reconcileInventory({ createsFixtures: true, before: coll(b!), after: coll(a!), bases: [], left: [], vanished: 0, container: null });
    assert.equal(r.ok, false, JSON.stringify([b, a]));
  }
  assert.equal(reconcileInventory({ createsFixtures: true, before: coll([B, A]), after: coll([A, B]), bases: [], left: [], vanished: 0, container: null }).ok, true);
});

test('A-030-01/02 (pure helpers): lexical eligibility and exact record validation', () => {
  assert.equal(lexicallyProhibited('win32', L, T), null);
  assert.equal(lexicallyProhibited('win32', L, 'D:\\Temp'), null);
  assert.equal(lexicallyProhibited('win32', L, 'C:\\Users\\someone\\AppData'), null);
  assert.equal(lexicallyProhibited('win32', L, `${L}\\Boardroom\\Temp`), null);
  for (const t of [L, L.toLowerCase(), CONTAINER, `${CONTAINER}\\Temp`, `${L}\\Br-S3-x\\Temp`, `${L}\\br-s3-s21-abcdef`]) assert.notEqual(lexicallyProhibited('win32', L, t), null, t);
  assert.equal(acknowledgedListProblem([]), null);
  assert.equal(acknowledgedListProblem([...ACK]), null);
  assert.equal(acknowledgedListProblem([A, A]), 'a name occurs twice');
  assert.equal(acknowledgedListProblem([A.toLowerCase()]), 'a name is not in the recorded set');
  assert.equal(acknowledgedListProblem([1]), 'an element is not a name');
  assert.equal(acknowledgedListProblem('x'), 'not a list');
  assert.deepEqual(validateAcknowledgedRecord([B, A], [A, B]), { ok: true });
  assert.equal(validateAcknowledgedRecord([A, A], [A, B]).ok, false);
  assert.equal(validateAcknowledgedRecord([A, B], [A, A]).ok, false);
});

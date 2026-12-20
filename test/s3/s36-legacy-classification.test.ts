/**
 * s36 (Assignment 005B.3F.3D): legacy fixture name classification
 * (approved proposal 005B.3F.3C, decisions O-L1 to O-L6) and the Architect
 * refinement A-029-01 (listing location separation). Acceptance matrix
 * L-01 to L-15 plus the assignment's additional checks.
 *
 * Every inventory here runs over simulated Windows paths (fakeWinInventory,
 * EC-2): no real %TEMP% or %LOCALAPPDATA% is read, no native stage runs.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { acknowledgedSection } from '../../tools/native-s3/run.ts';
import { binaryFacts } from '../native-s3/cases/stage-a.ts';
import { STAGE_C_CASES } from '../native-s3/cases/stage-c.ts';
import { describeBlocking, LEGACY_TEMP_MARK, localFixtureInventory } from '../native-s3/cases/stage-e.ts';
import { BASE_PREFIX, BASE_SUFFIX } from '../native-s3/support/boundary.ts';
import { conditionalBlockers, decideCompletion, type InventoryResult, reconcileInventory } from '../native-s3/support/completion.ts';
import { RANDOM_PART } from '../native-s3/support/container.ts';
import { type CaseRecord, emptyAccounting, type NativeReport, NATIVE_SUITE_SCHEMA, NATIVE_SUITE_TOOL, renderMarkdown, sanitizationFindings, sanitizeContext } from '../native-s3/support/evidence.ts';
import { ACKNOWLEDGED_HISTORICAL, ACKNOWLEDGED_SOURCE, ACKNOWLEDGED_WORDING, asciiFold, BLOCKING_CLASSES, classifyInventory, classifyListedName, isAcknowledgedHistorical, isCandidate, type ListingLocation, locationSeparation, NATIVE_NAME, reconcileAcknowledged, REGRESSION_NAME, type Separation } from '../native-s3/support/legacy-names.ts';
import { latestStageCEvidence } from '../native-s3/support/stage-c-evidence.ts';
import { FIXTURE_RANDOM } from '../../src/workroot/helper-native.ts';
import { type Call, type FakeWinNode, fakeWinInventory, parentFirstViolations, winChain } from './support/native-fixture-ports.ts';
import { REPO_ROOT } from '../native-s3/support/native-env.ts';

/**
 * Independent transcription of the assignment text (Assignment 005B.3F.3D,
 * section 3, from E-20261220T113732Z). The module's constant must equal it
 * exactly: same names, same spelling, same case, same order.
 */
const ASSIGNMENT_NAMES = [
  'br-s3-s20-5VRP00', 'br-s3-s20-5yG5v4', 'br-s3-s20-evBjZ7', 'br-s3-s20-tLTSjA', 'br-s3-s20-xP3T9u',
  'br-s3-s21-2tTwRN', 'br-s3-s21-3Rt74G', 'br-s3-s21-agW11b', 'br-s3-s21-dBjGLU', 'br-s3-s21-L49npH',
  'br-s3-s21-M2cBnH', 'br-s3-s21-m7LR6X', 'br-s3-s21-Pm1FZ3', 'br-s3-s21-QSNDts', 'br-s3-s21-tozDBJ',
  'br-s3-s21-tQw4rX', 'br-s3-s21-uNX4gZ', 'br-s3-s21-UsJDZt', 'br-s3-s21-wLJu6t', 'br-s3-s21-zug33X',
];

const ACK = ACKNOWLEDGED_HISTORICAL;
const SEP: Separation = { separated: true };
const L = 'C:\\Users\\someone\\AppData\\Local';
const T = `${L}\\Temp`;
const native = (prefix = ''): string => `${BASE_PREFIX}${(prefix + randomBytes(18).toString('base64url')).slice(0, 24)}`;
const regression = (n: 's20' | 's21'): string => {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return `br-s3-${n}-${Array.from(randomBytes(6), (b) => chars[b % 62]).join('')}`;
};
/** A world with Local and %TEMP% = Local\Temp (the ordinary layout on Eric's PC). */
const ordinary = (localEntries: string[], tempEntries: string[], o: { local?: FakeWinNode; temp?: FakeWinNode } = {}) => ({ ...winChain(L, { entries: localEntries, ...o.local }), [T]: { entries: tempEntries, ...o.temp } });
const inv = (nodes: Record<string, FakeWinNode>, temp = T, calls: Call[] = []) => localFixtureInventory(fakeWinInventory(nodes, { env: L, known: L, temp }, calls));
const collected = (r: InventoryResult) => {
  assert.equal(r.status, 'collected', JSON.stringify(r));
  return r as Extract<InventoryResult, { status: 'collected' }>;
};

// ---------------------------------------------------------------- L-01 and the exact transcription

test('L-01: the frozen inventory is exactly the 20 names of the assignment (spelling, case, order), 5 s20 + 15 s21, all in the grammar, no duplicates', () => {
  assert.deepEqual([...ACK], ASSIGNMENT_NAMES, 'exact transcription');
  assert.equal(ACKNOWLEDGED_SOURCE, 'E-20261220T113732Z');
  assert.ok(Object.isFrozen(ACK), 'frozen');
  assert.equal(ACK.length, 20);
  assert.equal(ACK.filter((n) => n.startsWith('br-s3-s20-')).length, 5);
  assert.equal(ACK.filter((n) => n.startsWith('br-s3-s21-')).length, 15);
  assert.equal(new Set(ACK).size, 20, 'no duplicates');
  assert.equal(new Set(ACK.map(asciiFold)).size, 20, 'no case-fold duplicates');
  assert.equal(new Set(ACK.map((n) => n.toUpperCase())).size, 20, 'no Unicode upper-case duplicates');
  for (const n of ACK) {
    assert.match(n, REGRESSION_NAME);
    assert.equal(n.length, 16);
    assert.ok(/^[\x21-\x7e]+$/.test(n), 'printable ASCII only');
    assert.ok(isAcknowledgedHistorical(n));
  }
  // The grammar is anchored, ASCII-only, without flags.
  assert.equal(REGRESSION_NAME.source, '^br-s3-s2[01]-[A-Za-z0-9]{6}$');
  assert.equal(REGRESSION_NAME.flags, '');
  // The names carry no personal data and pass the shareable-report sanitization.
  assert.deepEqual(sanitizationFindings([ACK.join('\n')], sanitizeContext({}, REPO_ROOT, true)), []);
});

// ---------------------------------------------------------------- L-02, L-03 disjointness

test('L-02/L-03: native names (24-character random part, also beginning s20- or s21-) never match the regression grammar and always block', () => {
  assert.equal(BASE_SUFFIX.source, '^[A-Za-z0-9_-]{24}$');
  assert.equal(RANDOM_PART.source, BASE_SUFFIX.source);
  assert.equal(FIXTURE_RANDOM.source, '^[A-Za-z0-9_-]{24}$');
  const header = hostFs.readFileSync(nodePath.join(REPO_ROOT, 'native', 'win-workroot-helper', 'helper-pure.h'), 'utf8');
  assert.match(header, /#define HP_FIXTURE_RANDOM 24u/);
  for (let i = 0; i < 10_000; i++) {
    const n = native(i % 3 === 0 ? 's20-' : i % 3 === 1 ? 's21-' : '');
    assert.match(n, NATIVE_NAME);
    assert.doesNotMatch(n, REGRESSION_NAME);
    assert.equal(classifyListedName('legacy-temp', n, SEP), 'POSSIBLE_NATIVE_OR_UNKNOWN');
    assert.equal(classifyListedName('design-r-local', n, SEP), 'FIXTURE_CONTAINER_OR_UNKNOWN');
  }
  // A native name whose first characters equal an acknowledged name's suffix still blocks (no prefix exception).
  for (const a of ACK) {
    const n = `${a}${'A'.repeat(14)}`;
    assert.match(n, NATIVE_NAME);
    assert.equal(classifyListedName('legacy-temp', n, SEP), 'POSSIBLE_NATIVE_OR_UNKNOWN');
  }
});

// ---------------------------------------------------------------- L-04, L-05 decision table and failure cases

test('L-04/L-05: the decision table, row by row, and every failure case of the proposal', () => {
  const a = ACK[0]!;
  const rows: [string, 'design-r-local' | 'legacy-temp', string | null][] = [
    ['Boardroom', 'legacy-temp', null],
    ['b-xyz', 'design-r-local', null],
    ['br-s3', 'legacy-temp', null],
    ['xbr-s3-s20-5VRP00', 'legacy-temp', null],
    [a, 'design-r-local', 'FIXTURE_CONTAINER_OR_UNKNOWN'],
    [a, 'legacy-temp', 'ACKNOWLEDGED_HISTORICAL_REGRESSION'],
    [a.toUpperCase(), 'legacy-temp', 'AMBIGUOUS_CASE_VARIANT'],
    [a.toLowerCase(), 'legacy-temp', 'AMBIGUOUS_CASE_VARIANT'],
    [`BR-S3-${a.slice(6)}`, 'legacy-temp', 'AMBIGUOUS_CASE_VARIANT'],
    [`br-s3-S20-${a.slice(10)}`, 'legacy-temp', 'AMBIGUOUS_CASE_VARIANT'],
    ['br-s3-s20-abc124', 'legacy-temp', 'UNEXPECTED_REGRESSION_FORMAT'],
    ['br-s3-s21-zzzzzz', 'legacy-temp', 'UNEXPECTED_REGRESSION_FORMAT'],
    ['br-s3-s22-abc123', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['br-s3-s20-abc12', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['br-s3-s20-abc1234', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['br-s3-s20-abc_12', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['br-s3-s20-abc-12', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    [`${a}.txt`, 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    [`${a}.`, 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    [`${a} `, 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    [`${a}\n`, 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    [`${a}:stream`, 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    [`${a.slice(0, 10)}５${a.slice(11)}`, 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'], // full-width digit
    ['br-s3-', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['br-s3-x', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['ſbr-s3-x', 'legacy-temp', null],
    ['bR-s3-old', 'legacy-temp', 'POSSIBLE_NATIVE_OR_UNKNOWN'],
    ['br-ſ3-s20-5VRP00', 'legacy-temp', 'AMBIGUOUS_CASE_VARIANT'], // U+017F upper-cases to S: case-equivalent, blocks
  ];
  for (const [name, listing, want] of rows) assert.equal(classifyListedName(listing, name, SEP), want, `${listing} ${JSON.stringify(name)}`);
  // Row 7 (listing unavailable) is covered by L-11; LOCATION_NOT_SEPARATED by the A-029-01 tests.
  for (const n of [...ACK, 'br-s3-s20-abc124', native()]) assert.equal(classifyListedName('legacy-temp', n, { separated: false, reason: 'x' }), 'LOCATION_NOT_SEPARATED');
  assert.ok(!BLOCKING_CLASSES.includes('ACKNOWLEDGED_HISTORICAL_REGRESSION'));
});

test('case variants of every acknowledged name block; new names in the regression grammar block (no broad s20/s21 exception)', () => {
  for (const a of ACK) {
    const variants = new Set<string>([a.toUpperCase(), a.toLowerCase(), asciiFold(a).replace(/^br/, 'Br')]);
    for (let i = 10; i < 16; i++) {
      const c = a[i]!;
      const flipped = c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase();
      if (flipped !== c) variants.add(a.slice(0, i) + flipped + a.slice(i + 1));
    }
    variants.delete(a);
    assert.ok(variants.size >= 2);
    for (const v of variants) {
      assert.ok(isCandidate(v));
      assert.ok(!isAcknowledgedHistorical(v), v);
      assert.equal(classifyListedName('legacy-temp', v, SEP), 'AMBIGUOUS_CASE_VARIANT', v);
    }
  }
  let fresh = 0;
  for (let i = 0; i < 2_000; i++) {
    const n = regression(i % 2 === 0 ? 's20' : 's21');
    if (ACK.includes(n)) continue;
    fresh++;
    const cls = classifyListedName('legacy-temp', n, SEP);
    assert.ok(cls === 'UNEXPECTED_REGRESSION_FORMAT' || cls === 'AMBIGUOUS_CASE_VARIANT', `${n}: ${cls}`);
  }
  assert.ok(fresh > 1_900);
});

// ---------------------------------------------------------------- inventories over simulated Windows folders

test('L-06/L-07: acknowledged names under %LOCALAPPDATA% block; upper-case candidates in either listing block (F-3F3C-1)', async () => {
  const r = collected(await inv(ordinary([...ACK], [])));
  assert.deepEqual(r.acknowledged, []);
  assert.deepEqual(r.names, [...ACK].sort());
  assert.ok(r.blocking!.every((b) => b.cls === 'FIXTURE_CONTAINER_OR_UNKNOWN'));
  const up = `BR-S3-${'A'.repeat(24)}`;
  const r2 = collected(await inv(ordinary([up], [up, `Br-s3-${'b'.repeat(24)}`])));
  assert.deepEqual(r2.names.sort(), [up, `${LEGACY_TEMP_MARK}${up}`, `${LEGACY_TEMP_MARK}Br-s3-${'b'.repeat(24)}`].sort());
});

test('ordinary layout (%TEMP% beneath %LOCALAPPDATA%): all 20 acknowledged, nothing blocks; subsets are supported; unknown names cannot hide among the 20', async () => {
  const all = collected(await inv(ordinary(['Boardroom', 'Temp'], [...ACK, 'other', 'Low'])));
  assert.deepEqual(all.separation, { separated: true });
  assert.deepEqual(all.names, [], 'the run may proceed (no earlier-fixtures stop)');
  assert.deepEqual(all.acknowledged, [...ACK].sort());
  assert.equal(describeBlocking(all), '');
  for (const subset of [[], ACK.slice(0, 1), ACK.slice(3, 9), ACK.filter((_, i) => i % 2 === 0)]) {
    const r = collected(await inv(ordinary([], [...subset])));
    assert.deepEqual(r.names, []);
    assert.deepEqual(r.acknowledged, [...subset].sort());
  }
  for (const extra of ['br-s3-s20-abc124', ACK[5]!.toUpperCase(), native('s21-'), `${ACK[0]}.txt`, `BR-S3-${'x'.repeat(24)}`]) {
    const r = collected(await inv(ordinary([], [...ACK, extra])));
    assert.deepEqual(r.names, [`${LEGACY_TEMP_MARK}${extra}`], extra);
    assert.deepEqual(r.acknowledged, [...ACK].sort());
    assert.match(describeBlocking(r), /^1 x [A-Z_]+: /);
  }
});

test('L-11: a %TEMP% chain with a junction or a failing listing is unavailable, never empty and never acknowledged', async () => {
  for (const temp of [{ reparse: true }, { readdirError: 'EACCES' }, { kind: 'link' as const }, { noAttr: true }, { lstatError: 'EPERM' }, { realpath: 'D:\\elsewhere' }]) {
    const r = await inv(ordinary([], [...ACK], { temp: { entries: [...ACK], ...temp } }));
    assert.equal(r.status, 'unavailable', JSON.stringify(temp));
  }
  const r = await inv({ ...winChain(L, { entries: [] }), 'C:\\Users\\someone\\AppData\\Local\\Temp': { entries: [...ACK] } }, 'C:\\Users\\someone\\AppData\\Local\\Temp\\missing');
  assert.equal(r.status, 'unavailable');
});

test('L-10: no file operation targets an individual acknowledged entry (operation trace; parent first)', async () => {
  const calls: Call[] = [];
  const nodes: Record<string, FakeWinNode> = ordinary([], [...ACK, 'br-s3-s20-abc124']);
  for (const a of ACK) nodes[`${T}\\${a}`] = { kind: 'link', entries: ['x'] }; // whatever is there is never looked at
  collected(await inv(nodes, T, calls));
  const beneath = calls.filter((c) => c.path.toLowerCase().startsWith(`${T.toLowerCase()}\\`));
  assert.deepEqual(beneath, [], 'nothing beneath %TEMP% is touched');
  assert.deepEqual(calls.filter((c) => c.op === 'readdir').map((c) => c.path), [L, T], 'exactly one listing of each folder');
  assert.deepEqual(parentFirstViolations(calls, 'win32'), []);
  // Classification itself is pure: the module imports no file system and calls no file operation.
  const src = hostFs.readFileSync(nodePath.join(REPO_ROOT, 'test', 'native-s3', 'support', 'legacy-names.ts'), 'utf8');
  assert.doesNotMatch(src, /from 'node:(fs|fs\/promises|child_process|os)'|\b(readdir|lstat|stat|realpath|rmdir|unlink|rename|chmod|open|mkdir|attributes)(Sync)?\(/);
});

// ---------------------------------------------------------------- A-029-01 location separation

test('A-029-01 (A-030-01 since 005B.3F.3D.1): identical, case-variant, aliased, subst, same-identity and container-internal %TEMP% locations refuse before any listing', async () => {
  const lid = 500n;
  const base = () => winChain(L, { entries: [], id: lid });
  // 005B.3F.3D.1 (A-030-01): a refused separation is an unavailable inventory, decided before any listing.
  const refuse = async (nodes: Record<string, FakeWinNode>, temp: string, what: string) => {
    const calls: Call[] = [];
    const r = await inv(nodes, temp, calls);
    assert.equal(r.status, 'unavailable', what);
    assert.match((r as { reason: string }).reason, /historical exception refused: |never listed/, what);
    assert.deepEqual(calls.filter((c) => c.op === 'readdir'), [], `${what}: nothing listed`);
    return r;
  };
  // Identical path: the same folder is both listings.
  await refuse({ ...winChain(L, { entries: [...ACK], id: lid }) }, L, 'identical');
  // Case variant of Local (same directory).
  const LC = 'C:\\Users\\someone\\AppData\\LOCAL';
  await refuse({ ...base(), [LC]: { entries: [...ACK], id: lid } }, LC, 'case variant, same identity');
  await refuse({ ...base(), [LC]: { entries: [...ACK], id: 900n } }, LC, 'case variant, inconsistent identity');
  // A different path naming the same directory (directory identity equivalence).
  await refuse({ ...base(), ...winChain('D:\\X', { entries: [...ACK], id: lid }) }, 'D:\\X', 'same identity');
  // A subst drive whose root is Local: S:\Temp is Local\Temp by another representation.
  await refuse({ ...base(), [T]: { entries: [...ACK], id: 600n }, 'S:\\': { id: lid }, 'S:\\Temp': { entries: [...ACK], id: 600n } }, 'S:\\Temp', 'subst drive');
  // An 8.3 short-name ancestor (same directory, second spelling).
  const SHORT = 'C:\\Users\\SOMEON~1';
  const someone = 'C:\\Users\\someone';
  const nodes: Record<string, FakeWinNode> = { ...winChain(L, { entries: [], id: lid }), [someone]: { id: 700n }, [SHORT]: { id: 700n }, [`${SHORT}\\AppData`]: { id: 701n }, [`${someone}\\AppData`]: { id: 701n }, [`${SHORT}\\AppData\\Local`]: { id: lid }, [`${SHORT}\\AppData\\Local\\Temp`]: { entries: [...ACK] } };
  await refuse(nodes, `${SHORT}\\AppData\\Local\\Temp`, 'short-name alias');
  // %TEMP% inside a Design R run container.
  const C = `${L}\\br-s3-${'Q'.repeat(24)}`;
  await refuse({ ...base(), [C]: {}, [`${C}\\Temp`]: { entries: [...ACK] } }, `${C}\\Temp`, 'inside a run container');
  // Incomplete identity observation (file ID 0).
  await refuse({ ...base(), [T]: { entries: [...ACK], id: 0n } }, T, 'incomplete identity');
});

test('A-029-01: the ordinary ancestor/descendant layouts and separate drives are supported', async () => {
  for (const [temp, nodes] of [
    [T, ordinary([], [...ACK])],
    ['C:\\Users\\someone\\AppData', { ...winChain(L, { entries: [] }), 'C:\\Users\\someone\\AppData': { entries: ['Local', 'Roaming', ...ACK] } }],
    ['D:\\Temp', { ...winChain(L, { entries: [] }), ...winChain('D:\\Temp', { entries: [...ACK] }) }],
    ['C:\\Windows\\Temp', { ...winChain(L, { entries: [] }), ...winChain('C:\\Windows\\Temp', { entries: [...ACK] }) }],
  ] as const) {
    const r = collected(await inv(nodes as Record<string, FakeWinNode>, temp));
    assert.deepEqual(r.separation, { separated: true }, temp);
    assert.deepEqual(r.acknowledged, [...ACK].sort(), temp);
    assert.deepEqual(r.names, [], temp);
  }
});

test('A-029-01 (pure): incomplete, inconsistent or contradictory observations refuse', () => {
  const st = (ino: bigint, dev = 7n) => ({ kind: 'dir' as const, identity: { dev, ino, birth: null } });
  const lc = ['C:\\', 'C:\\L'];
  const tc = ['C:\\', 'C:\\L', 'C:\\L\\Temp'];
  const local = (o: Partial<ListingLocation> = {}): ListingLocation => ({ path: 'C:\\L', real: 'C:\\L', comps: lc, stats: [st(1n), st(2n)], ...o });
  const temp = (o: Partial<ListingLocation> = {}): ListingLocation => ({ path: 'C:\\L\\Temp', real: 'C:\\L\\Temp', comps: tc, stats: [st(1n), st(2n), st(3n)], ...o });
  assert.deepEqual(locationSeparation('win32', local(), temp()), { separated: true });
  const cases: [string, ListingLocation, ListingLocation][] = [
    ['missing stat', local(), temp({ stats: [st(1n), st(2n)] })],
    ['not a directory', local(), temp({ stats: [st(1n), st(2n), { kind: 'link', identity: { dev: 7n, ino: 3n, birth: null } }] })],
    ['ino 0', local(), temp({ stats: [st(1n), st(2n), st(0n)] })],
    ['empty chain', local(), temp({ comps: [], stats: [] })],
    ['chain ends elsewhere', local(), temp({ comps: ['C:\\', 'C:\\L', 'C:\\L\\Other'] })],
    ['real path differs', local(), temp({ real: 'C:\\X' })],
    ['same path, other case', local(), temp({ path: 'c:\\l', real: 'c:\\l', comps: ['C:\\', 'c:\\l'], stats: [st(1n), st(9n)] })],
    ['same real path', local(), temp({ real: 'C:\\L' })],
    ['same leaf identity', local(), temp({ stats: [st(1n), st(2n), st(2n)] })],
    ['Local observed as another directory inside the %TEMP% chain', local(), temp({ stats: [st(1n), st(8n), st(3n)] })],
    ['the root observed under two identities', local(), temp({ stats: [st(1n, 8n), st(2n), st(3n)] })],
  ];
  for (const [what, l, t] of cases) {
    const s = locationSeparation('win32', l, t);
    assert.equal(s.separated, false, what);
    assert.match((s as { reason: string }).reason, /^historical exception refused: /, what);
  }
});

// ---------------------------------------------------------------- L-08, L-09 the run: gate and reconciliation

const coll = (names: string[], acknowledged: string[]): InventoryResult => ({ status: 'collected', names, acknowledged });
const rec = (over: Partial<CaseRecord> = {}): CaseRecord => ({ id: 'S3-W12', title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0, ...over });

test('L-08: before a stage C run, the 20 acknowledged names alone do not stop it; one more name stops it (exit 5) with its class', async () => {
  const run = (await import('node:fs')).readFileSync(nodePath.join(REPO_ROOT, 'tools', 'native-s3', 'run.ts'), 'utf8');
  // The runner's precondition counts `names` (the blocking names) only, and names the classes.
  assert.match(run, /const before = beforeInv\.status === 'collected' \? beforeInv\.names : \[\];/);
  assert.match(run, /else if \(createsFixtures && before\.length > 0\) preStop = \{ kind: 'earlier-fixtures', detail: `earlier fixture folders are still present \(\$\{before\.length\}: \$\{describeBlocking\(beforeInv\)\}\)/);
  const only = collected(await inv(ordinary([], [...ACK])));
  assert.equal(only.names.length, 0);
  const more = collected(await inv(ordinary([], [...ACK, 'br-s3-s21-newone'])));
  assert.equal(more.names.length, 1);
  assert.match(describeBlocking(more), /UNEXPECTED_REGRESSION_FORMAT: a regression-format name not in the recorded set appeared/);
  const d = decideCompletion({ cases: [], preStop: { kind: 'earlier-fixtures', detail: describeBlocking(more) }, reconciliation: reconcileInventory({ createsFixtures: true, before: more, after: more, bases: [], left: [], vanished: 0, container: null }), unresolvedProcesses: [] });
  assert.deepEqual([d.exitCode, d.completion], [5, 'BLOCKED']);
});

test('L-09 (O-L3): acknowledged names unchanged across the run reconcile; one appearing or disappearing is a reconciliation problem (exit 3, never 0 or 6)', () => {
  const A = [...ACK];
  for (const form of ['single-level', 'design-r'] as const) {
    const r = (b: string[], a: string[]) => reconcileInventory({ createsFixtures: form === 'design-r', before: coll([], b), after: coll([], a), bases: [], left: [], vanished: 0, ...(form === 'design-r' ? { container: { name: `br-s3-${'c'.repeat(24)}`, status: 'removed' as const, reason: null } } : {}) });
    const same = r(A, A);
    assert.equal(same.ok, true, form);
    assert.deepEqual(same.acknowledged, A);
    assert.deepEqual(same.historical, [], 'acknowledged names are never "earlier runs\' bases"');
    assert.deepEqual(same.preserved, []);
    assert.equal(decideCompletion({ cases: [rec()], preStop: null, reconciliation: same, unresolvedProcesses: [] }).exitCode, 0);
    const subsetSame = r(A.slice(0, 4), A.slice(0, 4));
    assert.equal(subsetSame.ok, true, 'a subset present before and after is fine');
    for (const [b, a, re] of [[A.slice(1), A, /appeared/], [A, A.slice(1), /disappeared/], [[], [A[0]!], /appeared/], [[A[0]!], [], /disappeared/]] as const) {
      const x = r([...b], [...a]);
      assert.equal(x.ok, false, form);
      assert.equal(x.inventoryUnavailable, false);
      assert.match(x.problems.join(' '), re);
      const d = decideCompletion({ cases: [rec()], preStop: null, reconciliation: x, unresolvedProcesses: [] });
      assert.deepEqual([d.exitCode, d.completion], [3, 'FAIL']);
      assert.ok(conditionalBlockers([], x).some((m) => /does not reconcile/.test(m)), 'never eligible for exit 6');
    }
  }
  assert.match(reconcileAcknowledged([], ['br-s3-s20-abc124']).join(' '), /not in the recorded set/);
});

test('listing failures never produce clean completion, before or after; unavailable is never treated as empty', () => {
  const A = [...ACK];
  for (const [before, after] of [[{ status: 'unavailable', reason: 'EACCES' }, coll([], A)], [coll([], A), { status: 'unavailable', reason: 'EIO' }]] as [InventoryResult, InventoryResult][]) {
    const x = reconcileInventory({ createsFixtures: true, before, after, bases: [], left: [], vanished: 0, container: null });
    assert.equal(x.inventoryUnavailable, true);
    assert.deepEqual(decideCompletion({ cases: [rec()], preStop: null, reconciliation: x, unresolvedProcesses: [] }).exitCode, 1);
  }
});

// ---------------------------------------------------------------- L-12 stage C evidence

test('L-12: stage C evidence accepts acknowledged names only as an unchanged subset of the frozen set', () => {
  const FP = '0123456789abcdef';
  const RUN = 'C-20261220T110000Z';
  const root = '/br-sim/evidence';
  const report = (ah: NativeReport['acknowledgedHistorical'] | undefined, leftoversAfter: string[] = []): NativeReport => ({
    schemaVersion: NATIVE_SUITE_SCHEMA, tool: NATIVE_SUITE_TOOL, toolVersion: 'x', assignment: 'x', stage: 'C', tier: 'ec3a', startedAt: RUN, endedAt: RUN,
    source: { gitRevision: null, sourceFingerprint: FP }, environment: { platform: 'win32', node: '24', powershell: '5.1', osRelease: '10' }, binaries: binaryFacts(),
    cases: STAGE_C_CASES.map((c) => rec({ id: c.id })), totals: { PASS: STAGE_C_CASES.length, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 },
    fixtures: { ...emptyAccounting(), container: { name: 'br-s3-x', status: 'removed', reason: null } }, leftovers: { before: [], after: leftoversAfter },
    ...(ah === undefined ? {} : { acknowledgedHistorical: ah }),
    inventory: { before: 'collected', after: 'collected' }, reconciliation: { ok: true, problems: [], inventoryUnavailable: false, historical: [], preserved: [] },
    completion: 'PASS', completionReasons: [], unresolvedProcesses: [], stop: null, excludedAssertions: [], exitCode: 0, sanitization: { status: 'PASS', findings: [] }, notice: [],
  });
  const check = (r: NativeReport) => {
    const files = new Map<string, string>([
      [nodePath.join(root, RUN, 'gate.json'), JSON.stringify({ stage: 'C', fingerprint: FP, stageCPrivateCreation: { fingerprint: FP, testHelperSha256Prefix: binaryFacts().testVariantHelper } })],
      [nodePath.join(root, RUN, 'ledger.jsonl'), `${JSON.stringify({ event: 'run-complete' })}\n`],
      [nodePath.join(root, RUN, 'local-detail.json'), JSON.stringify(r)],
      [nodePath.join(root, RUN, 'report.json'), JSON.stringify(r)],
    ]);
    return latestStageCEvidence({ root, fingerprint: FP, binaries: binaryFacts(), required: STAGE_C_CASES.map((c) => c.id), io: { readdir: () => [RUN], readFile: (p) => { const t = files.get(p); if (t === undefined) throw new Error('ENOENT'); return t; } } });
  };
  const ah = (before: string[], after: string[]) => ({ source: ACKNOWLEDGED_SOURCE, wording: ACKNOWLEDGED_WORDING, before, after, separation: { before: 'separated', after: 'separated' } });
  assert.deepEqual(check(report(ah([], []))), { ok: true, run: RUN });
  assert.deepEqual(check(report(ah([...ACK], [...ACK]))), { ok: true, run: RUN });
  assert.deepEqual(check(report(ah(ACK.slice(2, 5), ACK.slice(2, 5)))), { ok: true, run: RUN });
  assert.match((check(report(undefined)) as { reason: string }).reason, /acknowledged historical account is missing/);
  assert.match((check(report(ah([], ['br-s3-s20-abc124']))) as { reason: string }).reason, /not in the recorded set/);
  assert.match((check(report(ah([ACK[0]!.toUpperCase()], [ACK[0]!.toUpperCase()]))) as { reason: string }).reason, /not in the recorded set/);
  assert.match((check(report(ah([...ACK], ACK.slice(1)))) as { reason: string }).reason, /changed during the run/);
  assert.match((check(report(ah([], []), [`${LEGACY_TEMP_MARK}br-s3-s20-abc124`])) as { reason: string }).reason, /present after the run/);
});

// ---------------------------------------------------------------- L-13 wording and reports

test('L-13: acknowledged entries are reported separately and never described as removed, verified, safe, owned or cleaned', () => {
  const forbidden = /\b(owned|owner|boardroom's|verified|safe|removed|cleaned|clean|adopted)\b/i;
  assert.doesNotMatch(ACKNOWLEDGED_WORDING, forbidden);
  assert.match(ACKNOWLEDGED_WORDING, /origin and current content not established; never touched/);
  const sec = acknowledgedSection(coll([], [...ACK]), coll([], [...ACK]));
  assert.deepEqual(sec, { source: ACKNOWLEDGED_SOURCE, wording: ACKNOWLEDGED_WORDING, before: [...ACK], after: [...ACK], separation: { before: 'not evaluated', after: 'not evaluated' } });
  assert.deepEqual(acknowledgedSection({ status: 'unavailable', reason: 'x' }, { status: 'not-applicable' }).before, null, 'not collected is never an empty list');
  const r: NativeReport = {
    schemaVersion: NATIVE_SUITE_SCHEMA, tool: NATIVE_SUITE_TOOL, toolVersion: 'x', assignment: 'x', stage: 'E', tier: 'read-only', startedAt: 's', endedAt: 'e',
    source: { gitRevision: null, sourceFingerprint: 'f' }, environment: { platform: 'win32', node: '24', powershell: null, osRelease: '10' },
    binaries: { productionHelper: 'p', testVariantHelper: 't', launcher: 'l', pinsMatch: { productionHelper: true, testVariantHelper: true, launcher: true } },
    cases: [], totals: { PASS: 0, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 }, fixtures: emptyAccounting(), leftovers: { before: [], after: [] },
    acknowledgedHistorical: sec, inventory: { before: 'collected', after: 'collected' }, reconciliation: { ok: true, problems: [], inventoryUnavailable: false, historical: [], preserved: [], acknowledged: [...ACK] },
    completion: 'PASS', completionReasons: [], unresolvedProcesses: [], stop: null, excludedAssertions: [], exitCode: 0, sanitization: { status: 'PASS', findings: [] }, notice: [],
  };
  const md = renderMarkdown(r);
  const section = md.slice(md.indexOf('## Acknowledged historical regression names'), md.indexOf('## Notice'));
  assert.ok(section.length > 0);
  for (const a of ACK) assert.ok(section.includes(`- ${a}\n`), a);
  assert.doesNotMatch(section, forbidden);
  assert.match(md, /\| Blocking fixture entries \(%LOCALAPPDATA%\\br-s3-\*, legacy %TEMP%\) before \/ after \| 0 \/ 0/);
  assert.deepEqual(sanitizationFindings([md, JSON.stringify(r)], sanitizeContext({}, REPO_ROOT, true)), []);
  // Stage E keeps three separate accounts.
  const e = hostFs.readFileSync(nodePath.join(REPO_ROOT, 'test', 'native-s3', 'cases', 'stage-e.ts'), 'utf8');
  assert.match(e, /blocking %LOCALAPPDATA%/);
  assert.match(e, /acknowledged historical regression names \(legacy %TEMP% listing, not blocking\)/);
  assert.match(e, /current-run objects: none \(stage E creates nothing\)/);
  assert.match(e, /expect\(left\.length === 0, 'blocking fixture folders/);
});

// ---------------------------------------------------------------- L-14 source rules

test('L-14: the frozen names and the exception live only in legacy-names.ts and its inventory and evidence callers; never in cleanup, creation or production code', () => {
  const read = (...p: string[]) => hostFs.readFileSync(nodePath.join(REPO_ROOT, ...p), 'utf8');
  const allowed = new Set(['legacy-names.ts', 'stage-c-evidence.ts']);
  const dirs = [['test', 'native-s3', 'support'], ['test', 'native-s3', 'cases'], ['tools', 'native-s3'], ['src', 'workroot'], ['src', 'readiness'], ['tools', 'readiness']];
  for (const d of dirs) {
    for (const f of hostFs.readdirSync(nodePath.join(REPO_ROOT, ...d)).filter((x) => x.endsWith('.ts'))) {
      const s = read(...d, f);
      for (const a of ACK) assert.ok(!s.includes(a) || f === 'legacy-names.ts', `${d.join('/')}/${f} spells an acknowledged name`);
      if (!allowed.has(f)) assert.doesNotMatch(s, /ACKNOWLEDGED_HISTORICAL\b|isAcknowledgedHistorical/, `${d.join('/')}/${f}`);
      if (d[0] === 'src' || d[1] === 'readiness') assert.doesNotMatch(s, /legacy-names/, `${d.join('/')}/${f} imports the classification`);
    }
  }
  for (const f of ['cleanup.ts', 'boundary.ts', 'descriptor-guard.ts', 'g10.ts', 'exclusive-file.ts', 'processes.ts']) assert.doesNotMatch(read('test', 'native-s3', 'support', f), /legacy-names/, f);
  // container.ts uses only the case-insensitive selection and the separation verdict.
  const c = read('test', 'native-s3', 'support', 'container.ts');
  assert.match(c, /import \{ isCandidate, lexicallyProhibited, locationSeparation, type Separation \} from '\.\/legacy-names\.ts';/);
  assert.doesNotMatch(c, /startsWith\(BASE_PREFIX\)\)\.sort\(\)/, 'no case-sensitive selection remains in the inventory');
});

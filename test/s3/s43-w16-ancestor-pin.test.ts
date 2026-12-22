/**
 * Ancestor pinning corrections after native Stage D run D-20261222T160336Z
 * (Assignment 008D): S3-W16 renamed a "pinned" ancestor.
 *
 *   F-008D-1  the pins held no access that Windows sharing checks consider,
 *             so the missing FILE_SHARE_DELETE had no effect;
 *   F-008D-2  the case attempted the rename after a fixed 700 ms, without
 *             evidence that the pins were held.
 *
 * EC-2 only. The sharing rule below is a model of Microsoft's published
 * algorithm (MS-FSA 2.1.5.1.2.2) applied to the access masks read from
 * helper.c. It explains the defect and stops it returning; it is never
 * evidence that Windows refuses the rename. Only native S3-W16 is.
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildHelperSpawn, NativeHelperLauncher, PRODUCTION_HELPER, type SpawnFunction, TEST_FAULTS, TEST_VARIANT_HELPER, type TestVariantOptions, verifyHelperBinary } from '../../src/workroot/helper-native.ts';
import type { HelperLauncher } from '../../src/workroot/helper-protocol.ts';
import { isPinnedLine, runHelperDirect } from '../native-s3/support/native-env.ts';
import { type PinnedRenameEvidence, pinnedRenameProblem } from '../native-s3/support/pin-evidence.ts';
import { readSourceText } from './support/source-text.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const FAKE = path.join(HERE, 'support', 'fake-native-helper.ts');
const helperC = readSourceText(path.join(REPO, 'native', 'win-workroot-helper', 'helper.c'));
const helperCode = helperC.replace(/\/\*[\s\S]*?\*\//g, '');

// ---------------------------------------------------------------- F-008D-1: the sharing rule

/** winnt.h values. */
const RIGHTS: Record<string, number> = { FILE_READ_DATA: 0x1, FILE_LIST_DIRECTORY: 0x1, FILE_WRITE_DATA: 0x2, FILE_APPEND_DATA: 0x4, FILE_EXECUTE: 0x20, FILE_READ_ATTRIBUTES: 0x80, DELETE: 0x10000, READ_CONTROL: 0x20000, SYNCHRONIZE: 0x100000 };
const SHARE = { READ: 1, WRITE: 2, DELETE: 4 };
const maskOf = (expr: string): number =>
  expr.split('|').reduce((m, x) => {
    const v = RIGHTS[x.trim()];
    assert.ok(v !== undefined, `unknown right ${x.trim()}`);
    return m | v;
  }, 0);

const R = RIGHTS.FILE_READ_DATA! | RIGHTS.FILE_EXECUTE!;
const W = RIGHTS.FILE_WRITE_DATA! | RIGHTS.FILE_APPEND_DATA!;
const D = RIGHTS.DELETE!;
interface Open {
  access: number;
  share: number;
}
/** MS-FSA 2.1.5.1.2.2: does a new open of the same directory fail with STATUS_SHARING_VIOLATION? */
function violates(existing: Open, wanted: Open): boolean {
  const checked = R | W | D;
  if ((wanted.access & checked) === 0 || (existing.access & checked) === 0) return false;
  const denied = (a: Open, b: Open): boolean => ((a.share & SHARE.READ) === 0 && (b.access & R) !== 0) || ((a.share & SHARE.WRITE) === 0 && (b.access & W) !== 0) || ((a.share & SHARE.DELETE) === 0 && (b.access & D) !== 0);
  return denied(existing, wanted) || denied(wanted, existing);
}
/** What a rename or removal opens the folder with. */
const RENAME: Open = { access: D | RIGHTS.SYNCHRONIZE! | RIGHTS.FILE_READ_ATTRIBUTES!, share: SHARE.READ | SHARE.WRITE | SHARE.DELETE };
const PIN_SHARE = SHARE.READ | SHARE.WRITE;

test('s43 F-008D-1: the pins of helper.c take part in sharing checks; the access used until 008C did not', () => {
  const pin = maskOf(/#define PIN_ACCESS \(([^)]*)\)/.exec(helperCode)![1]!);
  assert.equal(pin, 0x120081, 'list directory, read attributes, read control, synchronize; nothing that writes or deletes');
  assert.match(helperCode, /CreateFileW\(p, access, FILE_SHARE_READ \| FILE_SHARE_WRITE, NULL/, 'the modelled sharing mode');
  assert.equal(violates({ access: pin, share: PIN_SHARE }, RENAME), true, 'renaming a pinned ancestor is a sharing violation');
  const before = maskOf('FILE_READ_ATTRIBUTES | READ_CONTROL | SYNCHRONIZE');
  assert.equal(violates({ access: before, share: PIN_SHARE }, RENAME), false, 'the observed S3-W16 failure: a metadata-only handle blocks nothing');
  // Compatible with ordinary use of the same folders, and with a second helper pinning the same chain.
  for (const other of [{ access: pin, share: PIN_SHARE }, { access: R, share: 7 }, { access: W, share: 7 }, { access: before, share: 0 }]) assert.equal(violates({ access: pin, share: PIN_SHARE }, other), false, JSON.stringify(other));
  // A process that already holds an ancestor open for DELETE makes the pin itself fail: refused before creation, never unpinned.
  assert.equal(violates({ access: D, share: 7 }, { access: pin, share: PIN_SHARE }), true);
});

test('s43 F-008D-1: every ancestor is opened with PIN_ACCESS only, without a weaker fallback, and guarded at compile time', () => {
  const body = helperCode.slice(helperCode.indexOf('static const char *pin_ancestors('), helperCode.indexOf('static BOOL allow('));
  assert.deepEqual(body.match(/open_dir\([^)]*\)/g), ['open_dir(prefix, PIN_ACCESS)']);
  assert.match(body, /if \(h == INVALID_HANDLE_VALUE\) \{\s*\*win32 = GetLastError\(\);\s*return open_error_reason\(\*win32\);/);
  assert.match(helperCode, /_Static_assert\(\(PIN_ACCESS & SHARE_CHECKED_ACCESS\) != 0,/);
  // The signal comes after the chain comparison and before the one write; no pin is released in between.
  const chain = helperCode.indexOf('if (!hp_chain_equal(');
  const signal = helperCode.indexOf('hp_msg_pinned(&g_line)');
  const write = helperCode.indexOf('if (!CreateDirectoryW(g_path, &sa))');
  assert.ok(chain > 0 && signal > chain && write > signal);
  assert.doesNotMatch(helperCode.slice(chain, write), /cleanup\(|close_handle\(/);
});

// ---------------------------------------------------------------- F-008D-2: synchronization

const ANCESTORS = [{ volumeSerial: 'a1b2c3d4', fileId: '5' }];
const LOCAL = 'C:\\Users\\u\\AppData\\Local';
const LEAF = `${LOCAL}\\br-s3-${'A'.repeat(24)}\\b-${'b'.repeat(24)}\\w16`;
const ENV = { SystemRoot: 'C:\\Windows', LOCALAPPDATA: LOCAL };

function spec(fault: TestVariantOptions['fault']) {
  const v = verifyHelperBinary(TEST_VARIANT_HELPER);
  assert.ok(v.ok);
  const s = buildHelperSpawn(v.helper, LEAF, ENV, { descriptor: 'private', fault });
  assert.ok(s.ok);
  return { helper: v.helper, spec: s.spec };
}
/** The test-variant launcher with its start pointed at the fake helper (the binary is only hashed). */
function launcher(fault: TestVariantOptions['fault'], scenario: string): HelperLauncher {
  const { helper, spec: sp } = spec(fault);
  const fake: SpawnFunction = (): ChildProcess => spawn(process.execPath, [FAKE, scenario, JSON.stringify({ ancestors: ANCESTORS, variant: 'test' })], { stdio: ['pipe', 'pipe', 'pipe'] });
  return new NativeHelperLauncher(helper, sp, { spawn: fake });
}

test('s43 F-008D-2: the attempt runs exactly once, after the pinned line and before the result; the streams stay clean', async () => {
  let calls = 0;
  const run = await runHelperDirect(launcher('signal-after-pin', 'pinned'), ANCESTORS, { onPinned: () => void calls++ });
  assert.deepEqual([calls, run.pinned, run.violation, run.result?.outcome, run.exitCode, run.completion], [1, true, null, 'created', 0, 'clean']);
});

test('s43 F-008D-2: without the pinned line the attempt never runs, whatever the helper answers', async () => {
  for (const [scenario, outcome] of [['ok', 'created'], ['refused', 'refused']] as const) {
    let calls = 0;
    const run = await runHelperDirect(launcher('signal-after-pin', scenario), ANCESTORS, { onPinned: () => void calls++ });
    assert.deepEqual([calls, run.pinned, run.result?.outcome], [0, false, outcome], scenario);
  }
});

test('s43: the third line is allowed for signal-after-pin only; the production limit stays two', async () => {
  for (const fault of TEST_FAULTS) assert.equal(spec(fault).spec.maxLines, fault === 'signal-after-pin' ? 3 : 2, fault);
  const p = verifyHelperBinary(PRODUCTION_HELPER);
  assert.ok(p.ok);
  const s = buildHelperSpawn(p.helper, 'C:\\BoardroomRuntime-A', ENV);
  assert.ok(s.ok && s.spec.maxLines === 2);
  const run = await runHelperDirect(launcher('none', 'pinned'), ANCESTORS);
  assert.equal(run.result, null);
  assert.equal(run.completion, 'violation: too-many-lines');
  for (const x of ['{"protocol":2,"phase":"pinned","x":1}', '{"protocol":1,"phase":"pinned"}', ' {"protocol":2,"phase":"pinned"}', '']) assert.equal(isPinnedLine(x), false, x);
});

test('s43: S3-W16 passes only on complete evidence; a successful rename always fails', () => {
  const good: PinnedRenameEvidence = { pinned: true, rename: { outcome: 'refused', code: 'EBUSY' }, targetAfter: 'absent', helperCreated: true, exitCode: 0, completion: 'clean' };
  assert.equal(pinnedRenameProblem(good), null);
  const bad: [Partial<PinnedRenameEvidence>, RegExp][] = [
    [{ rename: { outcome: 'succeeded', code: null } }, /could be renamed \(N7\)/],
    [{ rename: { outcome: 'succeeded', code: null }, pinned: false }, /could be renamed \(N7\)/],
    [{ pinned: false }, /never reported/],
    [{ rename: { outcome: 'not-attempted', code: null } }, /not attempted/],
    [{ rename: { outcome: 'refused', code: 'EPERM' } }, /not with a sharing violation/],
    [{ rename: { outcome: 'refused', code: null } }, /not with a sharing violation/],
    [{ targetAfter: 'present' }, /not proven held/],
    [{ targetAfter: 'unknown' }, /not proven held/],
    [{ helperCreated: false }, /did not go on/],
    [{ exitCode: null }, /did not go on/],
    [{ completion: 'unresolved: stdout-not-ended' }, /did not go on/],
  ];
  for (const [change, want] of bad) assert.match(pinnedRenameProblem({ ...good, ...change }) ?? 'null', want, JSON.stringify(change));
});

test('s43: the native case uses the signal and the evidence rule, and no elapsed time', () => {
  const src = readSourceText(path.join(REPO, 'test', 'native-s3', 'cases', 'stage-d-helper.ts'));
  const w16 = src.slice(src.indexOf("id: 'S3-W16'"), src.indexOf("id: 'S3-W17'"));
  assert.match(w16, /'signal-after-pin'/);
  assert.match(w16, /onPinned: \(\) => \{/);
  assert.match(w16, /pinnedRenameProblem\(/);
  assert.match(w16, /expect\(problem === null/);
  assert.doesNotMatch(w16, /sleep\(|setTimeout|pause-after-pin/);
});

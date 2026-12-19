/**
 * T41 (Assignment 004A.3, correction C-1): the launcher's real message
 * formatting code, compiled for the host and checked against Boardroom's
 * parser.
 *
 * Windows run 3 (RC-1) showed that the C code producing the job member list
 * was compiled wrongly at -O2 because it read past a one-element array
 * (undefined behaviour). The cloud never ran that C code, so the defect was
 * invisible here. This test compiles native/win-job-launcher/launcher-msg.h,
 * the same header the launcher includes, through test/native/launcher-msg-driver.c
 * at -O0 and at the shipped -O2 (plus an UndefinedBehaviorSanitizer and
 * AddressSanitizer build where the host supports it), and checks every line:
 *
 * - 0 to 65 job members, the largest PID values, ERROR_MORE_DATA, failed and
 *   too-short queries, a buffer ending inside an entry, inconsistent and huge
 *   counts, PID 0 and PIDs above 32 bits;
 * - each line parses with parseLauncherLine, fits in 1 KiB and lists exactly
 *   the PIDs an independent TypeScript model expects (capped at 64, with the
 *   total, and pidsComplete true only when nothing is missing or doubtful);
 * - the optimized and unoptimized builds produce identical output.
 *
 * The host compiler is not the mingw-w64 cross compiler, so this test checks
 * the C logic, not the Windows binary; T40 ties the binary to the source.
 * Skipped on Windows and where no host C compiler is installed.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { parseLauncherLine } from '../../src/m0/windows-containment.ts';
import { IS_WINDOWS, REPO_ROOT, tempDir } from './helpers.ts';

const DRIVER = path.join(REPO_ROOT, 'test', 'native', 'launcher-msg-driver.c');
// The launcher's own warning flags (native/win-job-launcher/build.sh), without the Windows-only ones.
const WARN = ['-std=c11', '-Wall', '-Wextra', '-Werror', '-Wshadow', '-Wstrict-prototypes'];
const MAX_LINE = 1024;
const MAX_REPORTED = 64;
const HEADER = 8;
const ENTRY = 8;
/** What the driver writes beyond the entries it stores (memset 0xAB). */
const GARBAGE = 0xababababababababn;

function hostCompiler(): string | null {
  if (IS_WINDOWS) return null;
  for (const cc of ['cc', 'gcc', 'clang']) {
    try {
      execFileSync(cc, ['--version'], { stdio: 'ignore' });
      return cc;
    } catch {
      /* try the next one */
    }
  }
  return null;
}
const CC = hostCompiler();
const SKIP = CC === null ? (IS_WINDOWS ? 'host C compiler test runs in the cloud; T40 covers the Windows binary' : 'no host C compiler installed') : false;

function build(flags: string[], label: string): string {
  const out = path.join(tempDir(`t41-${label}`), 'driver');
  execFileSync(CC!, [...WARN, ...flags, '-o', out, DRIVER], { stdio: ['ignore', 'pipe', 'pipe'] });
  return out;
}

interface Case {
  name: string;
  kind: string;
  readable: boolean;
  moreData: boolean;
  bytes: number;
  assigned: number;
  listed: number;
  stored: bigint[];
  line: string;
  overflow: boolean;
}

function run(exe: string): Case[] {
  const out = execFileSync(exe, { encoding: 'utf8' });
  return out
    .trimEnd()
    .split('\n')
    .map((row) => {
      const f = row.split('\t');
      assert.equal(f.length, 10, `driver row has 10 fields: ${row}`);
      return {
        name: f[0]!,
        kind: f[1]!,
        readable: f[2] === '1',
        moreData: f[3] === '1',
        bytes: Number(f[4]),
        assigned: Number(f[5]),
        listed: Number(f[6]),
        stored: f[7] === '' ? [] : f[7]!.split(',').map((v) => BigInt(v)),
        line: f[8]!,
        overflow: f[9] === '1',
      };
    });
}

/** Independent model of what the list must say (PROTOCOL.md, "Job member lists"). */
function expectedList(c: Case): { pids: number[]; pidsTotal: number | null; pidsComplete: boolean } {
  if (!c.readable || c.bytes < HEADER) return { pids: [], pidsTotal: null, pidsComplete: false };
  const fit = Math.floor((c.bytes - HEADER) / ENTRY);
  let complete = !c.moreData && c.listed === c.assigned;
  let usable = c.listed;
  if (usable > fit) {
    usable = fit;
    complete = false;
  }
  const pids: number[] = [];
  for (let i = 0; i < usable; i++) {
    const v = i < c.stored.length ? c.stored[i]! : GARBAGE;
    if (v === 0n || v > 0xffffffffn) {
      complete = false;
      continue;
    }
    if (pids.length === MAX_REPORTED) {
      complete = false;
      break;
    }
    pids.push(Number(v));
  }
  return { pids, pidsTotal: c.assigned, pidsComplete: complete };
}

function checkAll(cases: Case[]): void {
  assert.ok(cases.length >= 150, `driver produced ${cases.length} cases`);
  for (const c of cases) {
    const where = `${c.name}/${c.kind}`;
    assert.equal(c.overflow, false, `${where}: line overflow`);
    assert.ok(Buffer.byteLength(c.line) + 1 <= MAX_LINE, `${where}: ${c.line.length} bytes exceeds the 1 KiB line limit`);
    const m = parseLauncherLine(c.line);
    assert.notEqual(m, null, `${where}: Boardroom rejects the launcher's line: ${c.line}`);
    if (c.kind === 'job-empty') {
      assert.deepEqual(m, { t: 'job-empty', activeBefore: 4294967295, ms: 4294967295 });
      continue;
    }
    assert.ok(m!.t === 'terminating' || m!.t === 'job-not-empty');
    assert.equal(m!.t, c.kind, where);
    const want = expectedList(c);
    const got = m as { pids: number[]; pidsTotal: number | null; pidsComplete: boolean };
    assert.deepEqual({ pids: got.pids, pidsTotal: got.pidsTotal, pidsComplete: got.pidsComplete }, want, where);
  }
  // Direct statements, independent of the model.
  const term = (name: string) => parseLauncherLine(cases.find((c) => c.name === name && c.kind === 'terminating')!.line) as { pids: number[]; pidsTotal: number | null; pidsComplete: boolean };
  for (let n = 0; n <= 64; n++) {
    const m = term(`members-${n}`);
    assert.deepEqual(m.pids, Array.from({ length: n }, (_, i) => 40000 + i * 7), `members-${n}: every member listed in order`);
    assert.equal(m.pidsTotal, n);
    assert.equal(m.pidsComplete, true, `members-${n}: complete`);
  }
  const m65 = term('members-65');
  assert.equal(m65.pids.length, 64, '65 members: 64 listed');
  assert.equal(m65.pidsTotal, 65);
  assert.equal(m65.pidsComplete, false, '65 members: never reported complete');
  assert.equal(term('more-data-100').pidsComplete, false, 'ERROR_MORE_DATA is never complete');
  assert.equal(term('more-data-100').pidsTotal, 100);
  const qf = term('query-failed');
  assert.deepEqual([qf.pids, qf.pidsTotal, qf.pidsComplete], [[], null, false], 'a failed query reports an unknown, incomplete list');
  assert.equal(term('buffer-ends-mid-entry').pids.length, 2, 'only whole entries inside the buffer are read');
  assert.equal(term('buffer-ends-mid-entry').pidsComplete, false);
  assert.equal(term('listed-max-u32').pids.length, 64, 'a huge count is clamped to the buffer, then to 64');
  assert.equal(term('listed-max-u32').pidsComplete, false);
  assert.equal(term('assigned-above-listed').pidsComplete, false, 'inconsistent counts are incomplete');
  assert.equal(term('assigned-below-listed').pidsComplete, false, 'inconsistent counts are incomplete');
  assert.deepEqual(term('pid-zero').pids, [41000, 41002], 'PID 0 is never reported');
  assert.equal(term('pid-zero').pidsComplete, false);
  assert.deepEqual(term('pid-above-u32').pids, [41000, 41002], 'a PID above 32 bits is never reported');
  assert.equal(term('pid-above-u32').pidsComplete, false);
  assert.equal(term('max-pid-values-64').pids[0], 4294967295);
  // Every one of the four terminate reasons appears and parses.
  const reasons = new Set(cases.filter((c) => c.kind === 'terminating').map((c) => (parseLauncherLine(c.line) as { reason: string }).reason));
  assert.deepEqual([...reasons].sort(), ['attempt-end', 'cancelled', 'shutdown', 'timed_out']);
}

test('T41 launcher message formatting (real C code) parses and lists job members exactly', { skip: SKIP }, async (t) => {
  let o2: Case[] = [];
  await t.test('shipped optimization (-O2)', () => {
    o2 = run(build(['-O2'], 'o2'));
    checkAll(o2);
  });
  await t.test('unoptimized (-O0) gives byte-identical lines', () => {
    const o0 = run(build(['-O0'], 'o0'));
    checkAll(o0);
    assert.deepEqual(
      o0.map((c) => c.line),
      o2.map((c) => c.line),
    );
  });
  await t.test('undefined-behaviour and address sanitizers (-O2), where supported', (st) => {
    let exe: string;
    try {
      exe = build(['-O2', '-fsanitize=undefined,address', '-fno-sanitize-recover=all', '-fno-omit-frame-pointer'], 'san');
    } catch {
      st.skip('the host compiler cannot build with sanitizers');
      return;
    }
    const san = run(exe);
    checkAll(san);
    assert.deepEqual(
      san.map((c) => c.line),
      o2.map((c) => c.line),
    );
  });
  await t.test('the 004A serializer pattern fails this test (the test can detect RC-1)', () => {
    // The pre-004A.3 line for two members, as observed in Windows run 3.
    assert.equal(parseLauncherLine('{"t":"terminating","reason":"cancelled","active":2,"pids":[43196,,"pids":[],"pidsTotal":null}'), null);
  });
});

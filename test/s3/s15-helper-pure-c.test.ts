/**
 * S3-L36 (Assignment 005B.3C): the native helper's pure code
 * (native/win-workroot-helper/helper-pure.h), compiled for the host and
 * checked against independent TypeScript models and Boardroom's parsers.
 *
 * Builds: -O0 and -O2, each as the production build and as the test-variant
 * build (-DBOARDROOM_WORKROOT_TESTING), plus AddressSanitizer and
 * UndefinedBehaviorSanitizer builds of both (-fno-sanitize-recover=all, so
 * any report fails the run). Every build must give identical answers to its
 * flavour's other builds.
 *
 * Covered: command-line tokenizer (quotes, separators, token counts,
 * embedded quotes, empty, overlong, non-ASCII, the exact command line the
 * Node wrapper builds), lexical rules V1 to V3 (compared with the S2
 * lexicalCheck on edge cases and a seeded random corpus), ancestor
 * splitting, the go reader, the fixture boundary, SDDL alphabet, deadline
 * arithmetic, and every output line (parsed with parseReady / parseResult,
 * longest line within 4096 bytes, overflow detection).
 *
 * The host compiler is not the mingw-w64 cross compiler: this checks the C
 * logic, not the Windows binary (S3-L37 ties the binary to the source).
 * Skipped on Windows and where no host C compiler is installed.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lexicalCheck, MAX_WORK_ROOT_LENGTH } from '../../src/readiness/work-root.ts';
import { buildHelperSpawn, fixtureDescriptorOk, fixtureLocalOk, fixtureTargetShape, PRODUCTION_HELPER, TEST_VARIANT_HELPER, verifyHelperBinary } from '../../src/workroot/helper-native.ts';
import { authorizationFrame, HELPER_LINE_MAX_BYTES, HELPER_PROTOCOL, parseAuthorizationFrame, parseReady, parseResult } from '../../src/workroot/helper-protocol.ts';
import { readSourceText } from './support/source-text.ts';
import { isPinnedLine } from '../native-s3/support/native-env.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DRIVER = path.join(REPO, 'test', 'native', 'workroot-helper-pure-driver.c');
const WARN = ['-std=c11', '-D_GNU_SOURCE', '-Wall', '-Wextra', '-Werror', '-Wshadow', '-Wstrict-prototypes'];
const IS_WINDOWS = process.platform === 'win32';

function hostCompiler(): string | null {
  if (IS_WINDOWS) return null;
  for (const cc of ['cc', 'gcc', 'clang']) {
    try {
      execFileSync(cc, ['--version'], { stdio: 'ignore' });
      return cc;
    } catch {
      /* next */
    }
  }
  return null;
}
const CC = hostCompiler();
const SKIP = CC === null ? (IS_WINDOWS ? 'host C compiler test runs in the cloud' : 'no host C compiler installed') : false;

let workDir: string | null = null;
function outDir(): string {
  workDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'br-s3l36-'));
  return workDir;
}
test.after(() => {
  if (workDir !== null) fs.rmSync(workDir, { recursive: true, force: true }); // this run's own temporary build folder
});

function sanitizerAvailable(): boolean {
  if (CC === null) return false;
  try {
    const exe = path.join(outDir(), 'probe');
    const src = path.join(outDir(), 'probe.c');
    fs.writeFileSync(src, 'int main(void){return 0;}\n');
    execFileSync(CC, ['-fsanitize=address,undefined', '-o', exe, src], { stdio: 'ignore' });
    execFileSync(exe, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function build(label: string, flags: string[]): string {
  const exe = path.join(outDir(), `drv-${label}`);
  execFileSync(CC!, [...WARN, ...flags, '-o', exe, DRIVER], { stdio: ['ignore', 'pipe', 'pipe'] });
  return exe;
}

function runDriver(exe: string, commands: string[]): string[] {
  const out = execFileSync(exe, { input: `${commands.join('\n')}\n`, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ASAN_OPTIONS: 'detect_leaks=1:abort_on_error=1', UBSAN_OPTIONS: 'halt_on_error=1:print_stacktrace=1' } });
  const lines = out.split('\n');
  lines.pop();
  assert.equal(lines.length, commands.length, 'one answer per command');
  return lines;
}

const u16 = (s: string): string => (s.length === 0 ? '-' : [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join(''));
const fromU16 = (h: string): string => (h === '-' ? '' : String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16))));
const bytes = (s: string): string => (s.length === 0 ? '-' : Buffer.from(s, 'latin1').toString('hex'));

// ---------------------------------------------------------------- independent TypeScript models

const DESCRIPTORS = ['private', 'extra-users-read', 'not-protected', 'null-dacl', 'empty-dacl', 'deny-user-ea', 'owner-rights', 'no-user-entry'];
const FAULTS = ['none', 'exit-after-create', 'pause-after-pin', 'bad-output', 'signal-after-pin'];

/** The accepted command-line shape, written from PROTOCOL.md section 2 (not from the C code). */
function modelCmdline(cl: string, testing: boolean): { path: string; d: number; f: number } | null {
  if (cl.length === 0 || cl.length > 1024) return null;
  const prog = cl.startsWith('"') ? /^"[^"]*"/.exec(cl) : /^[^ \t]+/.exec(cl);
  if (prog === null) return null;
  const rest = cl.slice(prog[0].length);
  const m = testing ? /^ create "([^"]*)" ([a-z-]+) ([a-z-]+)$/.exec(rest) : /^ create "([^"]*)"$/.exec(rest);
  if (m === null) return null;
  const p = m[1]!;
  if (p.length === 0 || p.length > 100 || /[\x00-\x1f]/.test(p)) return null;
  if (!testing) return { path: p, d: 0, f: 0 };
  const d = DESCRIPTORS.indexOf(m[2]!);
  const f = FAULTS.indexOf(m[3]!);
  return d < 0 || f < 0 ? null : { path: p, d, f };
}

function modelLex(p: string): number {
  const r = lexicalCheck(p, 'win32');
  return r.ok ? 0 : Number(r.rule!.slice(1));
}

function modelAncestorEnds(p: string): number[] {
  const ends = [3];
  for (let k = 3; k < p.length; k++) if (p[k] === '\\') ends.push(k);
  return ends;
}

/** A seeded generator (no Math.random: the corpus is the same on every run). */
function rng(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x100000000;
  };
}

const LEX_EDGE = [
  '', 'C', 'C:', 'C:\\', 'c:\\x', 'C:\\x', 'C:/x', 'C:\\x/y', '\\\\server\\share\\x', '\\\\?\\C:\\x', '\\\\.\\C:\\x', '//?/C:/x', '1:\\x', 'CC:\\x',
  'C:\\x\\', 'C:\\\\x', 'C:\\.', 'C:\\..', 'C:\\x\\.', 'C:\\x\\..\\y', 'C:\\x.', 'C:\\x ', 'C:\\ x', 'C:\\.x', 'C:\\x:y', 'C:\\x*', 'C:\\x?', 'C:\\x"', 'C:\\x<', 'C:\\x>', 'C:\\x|',
  'C:\\x\ty', 'C:\\x\u0001', 'C:\\x\u001f', 'C:\\x\u007f', 'C:\\CON', 'C:\\con', 'C:\\Con.txt', 'C:\\CON .txt', 'C:\\CON\u00a0.txt', 'C:\\CON\u3000', 'C:\\CONX', 'C:\\CO', 'C:\\PRN', 'C:\\AUX', 'C:\\NUL', 'C:\\NUL.x.y',
  'C:\\COM0', 'C:\\COM9', 'C:\\com1', 'C:\\COM\u00b9', 'C:\\COM\u00b2', 'C:\\COM\u00b3', 'C:\\COM\u2074', 'C:\\COM10', 'C:\\LPT1', 'C:\\lpt\u00b3', 'C:\\CONIN$', 'C:\\conout$', 'C:\\CONOUT$.log', 'C:\\CONIN',
  'C:\\\u017fon', 'C:\\\u0131', 'C:\\caf\u00e9', 'C:\\\u4e2d\u6587', 'C:\\\ud83d\ude00', 'C:\\\ud800', 'C:\\a\\b\\c\\d', `C:\\${'a'.repeat(97)}`, `C:\\${'a'.repeat(98)}`, `C:\\${'a\\'.repeat(48)}a`, `C:\\${'a\\'.repeat(49)}a`,
];

function lexCorpus(): string[] {
  const r = rng(0x5eed2026);
  const pool = ['a', 'Z', '0', '.', ' ', '\\', '/', ':', '*', '"', '\u00a0', '\u00b9', '\u00e9', '\u3000', '\u0001', 'C', 'O', 'N', 'L', 'P', 'T', 'M', '1', '$', '-', '_', '\ud800', '\u2028'];
  const out: string[] = [];
  for (let i = 0; i < 4000; i++) {
    const n = Math.floor(r() * 24);
    let s = r() < 0.8 ? `${'CDX'[Math.floor(r() * 3)]}:\\` : '';
    for (let k = 0; k < n; k++) s += pool[Math.floor(r() * pool.length)];
    out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------- the test

test('S3-L36 native helper pure code: host-compiled at -O0, -O2 and with sanitizers', { skip: SKIP }, async (t) => {
  const san = sanitizerAvailable();
  const flavours: { testing: boolean; builds: { label: string; exe: string }[] }[] = [];
  for (const testing of [false, true]) {
    const def = testing ? ['-DBOARDROOM_WORKROOT_TESTING'] : [];
    const builds = [
      { label: `${testing ? 't' : 'p'}-O0`, exe: build(`${testing ? 't' : 'p'}-O0`, ['-O0', ...def]) },
      { label: `${testing ? 't' : 'p'}-O2`, exe: build(`${testing ? 't' : 'p'}-O2`, ['-O2', ...def]) },
    ];
    if (san) builds.push({ label: `${testing ? 't' : 'p'}-san`, exe: build(`${testing ? 't' : 'p'}-san`, ['-O1', '-g', '-fsanitize=address,undefined', '-fno-sanitize-recover=all', '-fno-omit-frame-pointer', ...def]) });
    flavours.push({ testing, builds });
  }
  await t.test(`sanitizer builds ${san ? 'included' : 'NOT available on this host (recorded)'}`, () => {
    assert.ok(san, 'AddressSanitizer and UndefinedBehaviorSanitizer are expected on the cloud host');
  });

  /** Runs the commands on every build of a flavour; all answers must agree; returns them. */
  const all = (testing: boolean, commands: string[]): string[] => {
    const f = flavours.find((x) => x.testing === testing)!;
    const answers = f.builds.map((b) => runDriver(b.exe, commands));
    for (let i = 1; i < answers.length; i++) assert.deepEqual(answers[i], answers[0], `${f.builds[i]!.label} agrees with ${f.builds[0]!.label}`);
    return answers[0]!;
  };

  const prodHelper = verifyHelperBinary(PRODUCTION_HELPER);
  const testHelper = verifyHelperBinary(TEST_VARIANT_HELPER);
  assert.ok(prodHelper.ok && testHelper.ok);

  await t.test('command-line tokenizer: production and test-variant shapes, against the model', () => {
    const P = '"C:\\Boardroom\\native\\win-workroot-helper\\bin\\boardroom-workroot.exe"';
    const lines: string[] = [
      `${P} create "C:\\x"`, `boardroom-workroot.exe create "C:\\x"`, `${P} create "C:\\x" `, `${P}  create "C:\\x"`, `${P} create  "C:\\x"`, `${P}\tcreate "C:\\x"`,
      `${P} create C:\\x`, `${P} create "C:\\x`, `${P} create ""`, `${P} create "C:\\x""`, `${P} create "C:\\a"b"`, `${P} create "C:\\x" extra`, `${P} Create "C:\\x"`, `${P} create`, `${P}`, '', '"', '""', `"${P}`,
      `${P} create "C:\\x" private none`, `${P} create "C:\\x" null-dacl exit-after-create`, `${P} create "C:\\x" no-user-entry bad-output`, `${P} create "C:\\x" deny-user-ea pause-after-pin`, `${P} create "C:\\x" private signal-after-pin`,
      `${P} create "C:\\x" private`, `${P} create "C:\\x" private none extra`, `${P} create "C:\\x" Private none`, `${P} create "C:\\x" bogus none`, `${P} create "C:\\x" private bogus`, `${P} create "C:\\x" private  none`,
      `${P} create "${'a'.repeat(100)}"`, `${P} create "${'a'.repeat(101)}"`, `${P} create "C:\\x\u0001"`, `${P} create "C:\\caf\u00e9\\\u4e2d"`, `${P} create "C:\\\ud800"`,
      `x create "${'b'.repeat(100)}"${' '.repeat(1024)}`, `"${'p'.repeat(1010)}" create "C:\\x"`, `"${'p'.repeat(1000)}" create "C:\\x"`,
      `${P} create "C:\\x" ${'a'.repeat(33)} none`,
    ];
    for (const testing of [false, true]) {
      const answers = all(testing, lines.map((l) => `cmd ${u16(l)}`));
      lines.forEach((l, i) => {
        const m = modelCmdline(l, testing);
        const got = answers[i]!;
        if (m === null) assert.equal(got, 'usage', `${testing ? 'test' : 'prod'}: ${JSON.stringify(l.slice(0, 90))}`);
        else assert.equal(got, `ok ${u16(m.path)} ${m.d} ${m.f}`, JSON.stringify(l.slice(0, 90)));
      });
    }
  });

  await t.test('the exact command lines the Node wrapper builds are accepted and yield the target unchanged', () => {
    const targets = ['C:\\BoardroomRuntime', 'D:\\a b\\c', 'C:\\caf\u00e9\\\u4e2d\u6587', `C:\\${'x'.repeat(97)}`];
    const prod = targets.map((tg) => {
      const s = buildHelperSpawn(prodHelper.helper, tg, {});
      assert.ok(s.ok);
      return { tg, cl: s.spec.commandLine };
    });
    const pa = all(false, prod.map((x) => `cmd ${u16(x.cl)}`));
    prod.forEach((x, i) => assert.equal(pa[i], `ok ${u16(x.tg)} 0 0`));
    // The production tokenizer refuses a test-variant command line; the test variant refuses a production one.
    const root = 'C:\\Users\\u\\AppData\\Local';
    const tgt = `${root}\\br-s3-${'A'.repeat(24)}\\b-${'b'.repeat(24)}\\r1`;
    const ts = buildHelperSpawn(testHelper.helper, tgt, { LOCALAPPDATA: root }, { descriptor: 'empty-dacl', fault: 'pause-after-pin' });
    assert.ok(ts.ok);
    assert.deepEqual(all(false, [`cmd ${u16(ts.spec.commandLine)}`]), ['usage']);
    assert.deepEqual(all(true, [`cmd ${u16(ts.spec.commandLine)}`]), [`ok ${u16(tgt)} 4 2`]);
    assert.deepEqual(all(true, [`cmd ${u16(prod[0]!.cl)}`]), ['usage']);
  });

  await t.test('lexical rules V1 to V3 agree with the S2 lexicalCheck on edge cases and a seeded random corpus', () => {
    const corpus = [...LEX_EDGE, ...lexCorpus()];
    const answers = all(false, corpus.map((p) => `lex ${u16(p)}`));
    let disagreements = 0;
    corpus.forEach((p, i) => {
      if (Number(answers[i]) !== modelLex(p)) {
        disagreements++;
        assert.equal(Number(answers[i]), modelLex(p), JSON.stringify(p));
      }
    });
    assert.equal(disagreements, 0);
    assert.ok(corpus.filter((p) => modelLex(p) === 0).length > 50, 'the corpus contains valid paths too');
  });

  await t.test('ancestor chain: drive root, then every prefix up to the parent', () => {
    const paths = ['C:\\x', 'C:\\a\\b', 'C:\\a\\b\\c\\d', `C:\\${'a\\'.repeat(48)}a`, `C:\\${'a\\'.repeat(49)}a`];
    const answers = all(false, paths.map((p) => `anc ${u16(p)}`));
    paths.forEach((p, i) => {
      const ends = modelAncestorEnds(p);
      assert.equal(answers[i], ends.length <= 50 ? `${ends.length} ${ends.join(',')}` : '0 ', p);
    });
  });

  await t.test('authorization frame (A-023-01, A-023-03): exactly one complete frame; the C parser agrees with the TypeScript model', () => {
    const F2 = 'go 2 a1b2c3d4:5 a1b2c3d4:a0\n';
    const chain50 = Array.from({ length: 50 }, (_, k) => ({ volumeSerial: 'ffffffff', fileId: (0xfffffffffffff00n + BigInt(k)).toString(16) }));
    const max = authorizationFrame(chain50)!;
    assert.equal(Buffer.byteLength(max) <= 1306, true, 'longest valid frame');
    // [input, expected status (0 ok, 1 empty, 2 incomplete, 3 malformed)]
    const cases: [string, number][] = [
      [F2, 0], ['go 1 0:0\n', 0], ['go 1 ffffffff:ffffffffffffffff\n', 0], [max, 0],
      ['', 1], ['g', 2], ['go', 2], ['go 2 a1b2c3d4:5', 2], ['go\n', 3], ['go 2 a1b2c3d4:5\n', 3], // empty, partial, count mismatch
      [F2 + F2, 3], [F2 + 'x', 3], [F2 + '\n', 3], ['x' + F2, 3], // duplicate and trailing bytes
      ['go 3 a1b2c3d4:5 a1b2c3d4:a0\n', 3], ['go 1 a1b2c3d4:5 a1b2c3d4:a0\n', 3], // too few, too many entries
      ['go 0\n', 3], ['go 02 a:5 a:6\n', 3], ['go 51 ' + '1:1 '.repeat(50) + '1:1\n', 3], ['go 100\n', 3], // count rules
      ['go 1 A1B2C3D4:5\n', 3], ['go 1 0a1:5\n', 3], ['go 1 a1:05\n', 3], ['go 1 123456789:5\n', 3], ['go 1 1:12345678901234567\n', 3], // canonical hex only
      ['go 1 1:-5\n', 3], ['go 1 1:5:6\n', 3], ['go 1  1:5\n', 3], ['go 1 1:5 \n', 3], ['go 1 1;5\n', 3], ['go 1 :5\n', 3], ['go 1 1:\n', 3],
      ['go 1 1:5\r\n', 3], ['GO 1 1:5\n', 3], ['go\t1 1:5\n', 3], ['go 1 1:5\u00ff\n', 3], [max.slice(0, -1) + ' 1:1\n', 3],
      ['go 1 1:5'.padEnd(1401, ' '), 3], // oversize without a line feed is malformed, not incomplete
    ];
    const toBytes = (x: string): Buffer => Buffer.from(x, 'latin1');
    for (const testing of [false, true]) {
      const ans = all(testing, cases.map(([b]) => `auth ${bytes(b)}`));
      cases.forEach(([b, want], i) => {
        assert.equal(ans[i]!.split(' ')[0], String(want), JSON.stringify(b.slice(0, 60)));
        const model = parseAuthorizationFrame(toBytes(b));
        assert.equal(model.kind, ['ok', 'empty', 'incomplete', 'malformed'][want], `TS model: ${JSON.stringify(b.slice(0, 60))}`);
        if (model.kind === 'ok') assert.equal(ans[i], `0 ${model.ancestors.length} ${model.ancestors.map((a) => `${a.volumeSerial}:${a.fileId}`).join(',')}`);
      });
    }
    // Seeded random frames and mutations: the C parser and the TS model never disagree.
    let seed = 0x5eed;
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const alphabet = 'go 0123456789abcdefABx:\n\r-';
    const inputs: string[] = [];
    for (let k = 0; k < 2000; k++) {
      const chain = Array.from({ length: 1 + rnd(4) }, () => ({ volumeSerial: rnd(3) === 0 ? '0' : (1 + rnd(0xfffffff)).toString(16), fileId: rnd(3) === 0 ? '0' : (1 + rnd(0x7fffffff)).toString(16) }));
      let f = authorizationFrame(chain)!;
      const m = rnd(4);
      for (let j = 0; j < m; j++) {
        const at = rnd(f.length + 1);
        const op = rnd(3);
        const ch = alphabet[rnd(alphabet.length)]!;
        f = op === 0 ? f.slice(0, at) + ch + f.slice(at) : op === 1 ? f.slice(0, at) + f.slice(at + 1) : f.slice(0, at) + ch + f.slice(at + 1);
      }
      inputs.push(f);
    }
    const ans = all(false, inputs.map((f) => `auth ${bytes(f)}`));
    let disagreements = 0;
    inputs.forEach((f, i) => {
      const model = parseAuthorizationFrame(toBytes(f));
      const want = { ok: 0, empty: 1, incomplete: 2, malformed: 3 }[model.kind];
      if (ans[i]!.split(' ')[0] !== String(want)) disagreements++;
      else if (model.kind === 'ok' && ans[i] !== `0 ${model.ancestors.length} ${model.ancestors.map((a) => `${a.volumeSerial}:${a.fileId}`).join(',')}`) disagreements++;
    });
    assert.equal(disagreements, 0, 'C and TypeScript agree on every random frame');
  });

  await t.test('pinned chain against the authorized chain (A-023-01): equal only with the same count, order and identities', () => {
    const F = bytes('go 3 a1:5 a1:a0 a1:b7\n');
    const cases: [string, string][] = [
      ['a1:5,a1:a0,a1:b7', '1'],
      ['a1:5,a1:a0', '0'], // pinned chain shorter (count mismatch)
      ['a1:5,a1:a0,a1:b7,a1:c1', '0'], // longer
      ['a1:a0,a1:5,a1:b7', '0'], // reordered
      ['a2:5,a1:a0,a1:b7', '0'], // volume serial differs
      ['a1:5,a1:a1,a1:b7', '0'], // file ID differs
      ['a1:5,a1:a0,a1:b8', '0'], // last (the parent) differs
      ['-', '0'], // nothing pinned
    ];
    for (const testing of [false, true]) {
      assert.deepEqual(all(testing, cases.map(([c]) => `chain ${F} ${c}`)), cases.map(([, r]) => r));
      assert.deepEqual(all(testing, [`chain ${bytes('go 1 a1:5')} a1:5`, `chain ${bytes('go 1 a1:5\n\n')} a1:5`, `chain - a1:5`]), ['x', 'x', 'x'], 'malformed, partial or empty evidence never compares equal');
    }
  });

  await t.test('design R fixture boundary (test variant only; absent from the production build; 005B.3F.2)', () => {
    const local = 'C:\\Users\\caf\u00e9\\AppData\\Local';
    const R = 'Ab-_09'.padEnd(24, 'x');
    const C = `${local}\\br-s3-${R}`;
    const B = `${C}\\b-${R}`;
    const targets = [
      C, B, `${B}\\r1`, `${B}\\r-1_x`, `${B}\\${'r'.repeat(32)}`, `${C.toLowerCase()}`, `${B.replace('Users', 'USERS')}\\r1`, `${local.replace('AppData', 'aPPdATA')}\\br-s3-${R}\\b-${R}\\r1`, `${B.replace('caf\u00e9', 'CAF\u00c9')}\\r1`,
      // malformed names, wrong depth, alternate roots
      `${local}\\br-s3-${R.slice(1)}`, `${local}\\br-s3-${R}x`, `${local}\\BR-S3-${R}`, `${local}\\br-s3-${R.slice(1)}.`, `${local}\\br-s3-${R}\\`, `${C}\\b-${R.slice(1)}`, `${C}\\B-${R}`, `${C}\\b-${R}x`, `${C}\\r1`,
      `${B}\\`, `${B}\\${'r'.repeat(33)}`, `${B}\\r.1`, `${B}\\a\\b`, `${B}\\r1\u00e9`, `${local}\\Temp\\br-s3-${R}`, `${local}\\BoardroomTest\\b-${R}`, `${local}`, `${local}\\`, 'C:\\BoardroomRuntime', `${local}x\\br-s3-${R}`, `D:\\Users\\caf\u00e9\\AppData\\Local\\br-s3-${R}`,
    ];
    const shapeNo = (x: string | null): string => (x === null ? '0' : x === 'container' ? '1' : x === 'base' ? '2' : '3');
    const ans = all(true, targets.map((p) => `fix ${u16(local)} ${u16(p)}`));
    targets.forEach((p, i) => assert.equal(ans[i], shapeNo(fixtureTargetShape(local, p)), JSON.stringify(p)));
    assert.deepEqual(ans.slice(0, 8), ['1', '2', '3', '3', '3', '1', '3', '3'], 'the three shapes are recognized');
    assert.ok(ans.slice(8).every((a) => a === '0'), 'everything else is refused');
    // <local> itself: no trailing separator, plain components (native and Node agree).
    const locals = [local, `${local}\\`, 'C:\\', 'C:', 'C:\\a\\..\\b', 'C:\\a\\.\\b', 'C:\\a\\\\b', 'C:/x', 'C:\\a"b', 'C:\\a:b', 'C:\\a\u0001', '1:\\x', 'C:\\x'];
    const la = all(true, locals.map((l) => `localagree ${u16(l)} ${u16(l)}`));
    locals.forEach((l, i) => assert.equal(la[i], `${fixtureLocalOk(l) ? 1 : 0} 1`, JSON.stringify(l)));
    // The two sources must name the same folder (ASCII letters folded, nothing else).
    assert.deepEqual(all(true, [`localagree ${u16(local)} ${u16(local.toUpperCase().replace('CAF\u00c9', 'CAF\u00e9'))}`, `localagree ${u16(local)} ${u16(local.replace('caf\u00e9', 'CAF\u00c9'))}`, `localagree ${u16(local)} ${u16(`${local}\\Temp`)}`, `localagree ${u16(local)} ${u16('D:\\Users\\caf\u00e9\\AppData\\Local')}`]), ['1 1', '1 0', '1 0', '1 0']);
    // Descriptor per shape: container (1) and base (2) private only; leaf (3) the test variants; null DACL never; outside (0) never.
    const names = ['private', 'extra-users-read', 'not-protected', 'null-dacl', 'empty-dacl', 'deny-user-ea', 'owner-rights', 'no-user-entry'];
    for (const shape of [0, 1, 2, 3] as const) {
      const got = all(true, names.map((n) => `fixdesc ${shape} ${n}`));
      names.forEach((n, i) => {
        const node = shape === 0 ? false : fixtureDescriptorOk(shape === 1 ? 'container' : shape === 2 ? 'base' : 'leaf', n);
        assert.equal(got[i], node ? '1' : '0', `shape ${shape} ${n}`);
      });
    }
    assert.deepEqual(all(true, ['fixdesc 1 private', 'fixdesc 2 private', 'fixdesc 1 empty-dacl', 'fixdesc 2 not-protected', 'fixdesc 3 null-dacl', 'fixdesc 3 empty-dacl', 'fixdesc 1 bogus']), ['1', '1', '0', '0', '0', '1', '0']);
    assert.deepEqual(all(false, [`fix ${u16(local)} ${u16(C)}`, 'fixdesc 1 private', `localagree ${u16(local)} ${u16(local)}`]), ['na', 'na', 'na']);
  });

  await t.test('design R path budget: exactly 100 UTF-16 units accepted, 101 refused (V3), native and Node agree; limits unchanged (005B.3F.2)', () => {
    // A representative Local of 33 units (the largest the layout serves; no personal path): C:\\Users\\<10 letters>\\AppData\\Local.
    const local33 = 'C:\\Users\\abcdefghij\\AppData\\Local';
    assert.equal(local33.length, 33);
    const R = 'Q'.repeat(24);
    const base = (l: string) => `${l}\\br-s3-${R}\\b-${R}`;
    const at100 = `${base(local33)}\\w06m\\w06`; // the longest helper target any stage C or D case uses (8 units below its base)
    const leaf100 = `${base(local33)}\\abcdefgh`; // a test-variant leaf of the same length
    const local34 = 'C:\\Users\\abcdefghijk\\AppData\\Local';
    const at101 = `${base(local34)}\\w06m\\w06`;
    const leaf101 = `${base(local34)}\\abcdefgh`;
    assert.deepEqual([at100.length, leaf100.length, at101.length, leaf101.length], [100, 100, 101, 101]);
    for (const testing of [false, true]) {
      const lex = all(testing, [at100, leaf100, at101, leaf101].map((p) => `lex ${u16(p)}`));
      assert.deepEqual(lex, [at100, leaf100, at101, leaf101].map((p) => String(modelLex(p))), 'native lexical rules equal Node lexicalCheck');
      assert.deepEqual(lex.map((x) => x === '0'), [true, true, false, false], 'exactly 100 accepted, 101 refused');
      assert.equal(Number(lex[2]), 3, 'refused by V3, the 100-unit limit');
    }
    const cl = (p: string) => `"C:\\h.exe" create "${p}" private none`;
    assert.deepEqual(all(true, [cl(leaf100), cl(leaf101)].map((c) => `cmd ${u16(c)}`)).map((x) => x.startsWith('ok ')), [true, false], 'the test variant accepts a 100-unit design R target and refuses 101');
    assert.deepEqual(all(true, [`fix ${u16(local33)} ${u16(leaf100)}`, `fix ${u16(local34)} ${u16(leaf101)}`]), ['3', '3'], 'the shape rule itself does not shorten the limit');
    assert.equal(MAX_WORK_ROOT_LENGTH, 100, 'the approved work-root limit is unchanged');
    // 005B.3F.3G: LF-normalized (a CRLF checkout must not decide this check).
    assert.match(readSourceText(path.join(REPO, 'native', 'win-workroot-helper', 'helper-pure.h')), /#define HP_MAX_PATH 100u\n/, 'HP_MAX_PATH is unchanged');
  });

  await t.test('SDDL alphabet and length', () => {
    const cases = ['O:S-1-5-21-1-2-3-1001D:PAI(A;OICI;FA;;;SY)', 'O:BAD:P', '', 'O:BA D:P', 'O:BA"', 'O:\u00e9', 'x'.repeat(512), 'x'.repeat(513)];
    const ans = all(false, cases.map((c) => `sddl ${u16(c)}`));
    cases.forEach((c, i) => assert.equal(ans[i], /^[A-Za-z0-9:;()-]{1,512}$/.test(c) ? `1 ${c}` : '0', c.slice(0, 40)));
  });

  await t.test('self-deadline arithmetic: [created, created + 5 s], a clock behind the creation time is expired', () => {
    const c = 133800000000000000n;
    const cases: [bigint, string][] = [[c, '1'], [c + 50000000n, '1'], [c + 50000001n, '0'], [c - 1n, '0'], [18446744073709551615n, '0']];
    assert.deepEqual(all(false, cases.map(([n]) => `deadline ${c} ${n}`)), cases.map(([, r]) => r));
  });

  await t.test('the pinned line (008D): exactly the line the native suite reads; absent from the production build', () => {
    assert.deepEqual(all(false, ['pinned']), ['na']);
    const m = /^0 (.*)\|0a$/.exec(all(true, ['pinned'])[0]!);
    assert.ok(m !== null && isPinnedLine(m[1]!));
    assert.equal(parseResult(m[1]!), null, 'never readable as a result');
  });

  await t.test('every output line parses with the protocol parser; longest line within 4096 bytes; overflow detected', () => {
    const cmds = [
      'ready 4321 133800000000000000', 'ready 4294967295 9223372036854775807', 'usage', 'notauth incomplete', 'refused ancestor-identity-mismatch 0', 'refused exists 183', 'refused token-elevated 0', 'refused os-error 4294967295', 'unverifiable 5',
      'created a1b2c3d4 5000000001a2f3 133800000000000001 2 1 ok O:S-1-5-21-1-2-3-1001D:PAI(A;OICI;FA;;;S-1-5-21-1-2-3-1001)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)',
      `created ffffffff ffffffffffffffff 9223372036854775807 50 4294967295 extra-entry ${'S'.repeat(512)}`, // the longest possible line (SDDL at its 512 limit)
      'created 0 0 0 1 0 not-empty -',
      'created a1 1 1 51 1 ok O:BAD:P',
      'refused bad"reason 0',
      'created a1 1 1 1 1 o\\k -',
    ];
    for (const testing of [false, true]) {
      const ans = all(testing, cmds);
      const parsed = ans.map((a) => {
        const m = /^([01]) (.*)\|([0-9a-f]{2})$/.exec(a);
        assert.ok(m !== null, a);
        return { overflow: m[1] === '1', text: m[2]!, last: m[3]! };
      });
      for (const [i, p] of parsed.entries()) {
        if (i >= 12) {
          assert.equal(p.overflow, true, `${cmds[i]} must overflow`);
          continue;
        }
        assert.equal(p.overflow, false, cmds[i]);
        assert.equal(p.last, '0a', 'ends with a line feed');
        assert.ok(Buffer.byteLength(p.text) <= HELPER_LINE_MAX_BYTES);
        assert.match(p.text, /^[\x20-\x7e]+$/);
        const j = JSON.parse(p.text) as { protocol: number; phase: string; variant?: string };
        assert.equal(j.protocol, HELPER_PROTOCOL);
        if (j.phase === 'ready') {
          assert.ok(parseReady(p.text) !== null, p.text);
          assert.equal(j.variant, testing ? 'test' : 'production');
        } else if (j.phase === 'result') {
          assert.ok(parseResult(p.text) !== null, p.text.slice(0, 200));
        }
      }
      const longest = parsed[10]!.text;
      assert.ok(Buffer.byteLength(longest) > 2500 && Buffer.byteLength(longest) <= HELPER_LINE_MAX_BYTES, `worst case ${Buffer.byteLength(longest)} bytes`);
    }
  });
});

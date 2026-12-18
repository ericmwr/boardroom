/**
 * T33 (Assignment 004A): the provider command line handed to the Windows
 * launcher is built with libuv's quoting rules and round-trips through the
 * Microsoft C runtime parsing rules, so arguments reach the provider exactly
 * as they did when Node.js started it directly. Native Windows evidence for
 * the same property is W2 (SIM-ARGS through the real launcher).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWindowsCommandLine, MAX_WINDOWS_CMDLINE_UNITS, parseWindowsCommandLine, quoteWindowsArg } from '../../src/m0/windows-cmdline.ts';
import { buildLauncherInvocation, type ContainmentConfig } from '../../src/m0/windows-containment.ts';

/** The T3 hostile set (test/m0a/t01-t03) plus the diagnostic SIM-ARGS set. */
const HOSTILE = [
  'a & b',
  'x | y',
  '%PATH%',
  '^caret^',
  '"quoted"',
  "it's",
  'semi;colon',
  '$HOME',
  'new\nline',
  'café 漢字',
  '--flag-like',
  '',
  'trailing\\',
  'tab\there',
  'back\\"slash-quote',
  'C:\\Program Files\\x\\',
  '\\\\server\\share',
  '""',
  '\\',
  '\\\\"',
  ' leading space',
  'emoji 😀',
  '<redirect> >out',
  '`backtick`',
  '!bang!',
];

test('T33 Windows command line for the launcher (libuv quoting, CRT round trip)', async (t) => {
  await t.test('libuv reference vectors', () => {
    // From the comments in libuv src/win/process.c quote_cmd_arg.
    assert.equal(quoteWindowsArg('hello"world'), '"hello\\"world"');
    assert.equal(quoteWindowsArg('hello""world'), '"hello\\"\\"world"');
    assert.equal(quoteWindowsArg('hello\\world'), 'hello\\world');
    assert.equal(quoteWindowsArg('hello\\\\world'), 'hello\\\\world');
    assert.equal(quoteWindowsArg('hello\\"world'), '"hello\\\\\\"world"');
    assert.equal(quoteWindowsArg('hello\\\\"world'), '"hello\\\\\\\\\\"world"');
    assert.equal(quoteWindowsArg('hello world\\'), '"hello world\\\\"');
    assert.equal(quoteWindowsArg(''), '""');
    assert.equal(quoteWindowsArg('plain'), 'plain');
    assert.equal(quoteWindowsArg('two words'), '"two words"');
  });

  await t.test('the hostile argument set round-trips exactly', () => {
    const file = 'C:\\Program Files\\nodejs\\node.exe';
    const cmd = buildWindowsCommandLine(file, HOSTILE);
    assert.deepEqual(parseWindowsCommandLine(cmd), [file, ...HOSTILE]);
  });

  await t.test('randomized arguments round-trip exactly', () => {
    const alphabet = ['a', 'Z', '0', ' ', '\t', '"', '\\', '&', '|', '^', '%', '!', 'é', '漢', '\n', "'", ';'];
    let seed = 0x4a17;
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let i = 0; i < 2_000; i++) {
      const args: string[] = [];
      const count = rnd(6);
      for (let j = 0; j < count; j++) {
        let a = '';
        const len = rnd(9);
        for (let k = 0; k < len; k++) a += alphabet[rnd(alphabet.length)]!;
        args.push(a);
      }
      const file = 'C:\\x y\\node.exe';
      assert.deepEqual(parseWindowsCommandLine(buildWindowsCommandLine(file, args)), [file, ...args], JSON.stringify(args));
    }
  });

  await t.test('launcher invocation: base64url UTF-16LE fields, ASCII-only arguments, length bound', () => {
    const cfg: ContainmentConfig = { launcherPath: 'C:\\b\\boardroom-job-launcher.exe', expectedSha256: '0'.repeat(64), expectedVariant: 'production' };
    const inv = buildLauncherInvocation(cfg, 'C:\\Program Files\\nodejs\\node.exe', ['C:\\r\\fake.mjs', 'args-echo', ...HOSTILE], '0b9f1c2e-1111-4222-8333-944455556666');
    assert.ok(!('refused' in inv));
    if ('refused' in inv) return;
    assert.equal(inv.file, cfg.launcherPath);
    assert.deepEqual(inv.stdio, ['pipe', 'pipe', 'pipe', 'pipe'], 'three standard pipes plus the control channel');
    for (const a of inv.args) assert.match(a, /^[A-Za-z0-9_\-]+$/, 'every launcher argument is plain ASCII (no quoting needed)');
    const arg = (name: string): string => inv.args[inv.args.indexOf(name) + 1]!;
    assert.equal(arg('--protocol'), '1');
    assert.equal(Buffer.from(arg('--app'), 'base64url').toString('utf16le'), 'C:\\Program Files\\nodejs\\node.exe');
    const cmd = Buffer.from(arg('--cmdline'), 'base64url').toString('utf16le');
    assert.deepEqual(parseWindowsCommandLine(cmd), ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\fake.mjs', 'args-echo', ...HOSTILE]);
    assert.equal(arg('--attempt'), '0b9f1c2e-1111-4222-8333-944455556666');

    const long = buildLauncherInvocation(cfg, 'C:\\n.exe', ['x'.repeat(MAX_WINDOWS_CMDLINE_UNITS)], 'a');
    assert.ok('refused' in long, 'a command line over the Windows limit is refused, never truncated');
    const encodedTooLong = buildLauncherInvocation(cfg, 'C:\\n.exe', ['x'.repeat(14_000)], 'a');
    assert.ok('refused' in encodedTooLong, 'the encoded launcher command line is bounded too');
    const badId = buildLauncherInvocation(cfg, 'C:\\n.exe', [], 'bad id"');
    assert.ok('refused' in badId);
  });
});

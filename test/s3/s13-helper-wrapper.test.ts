/**
 * S3.2 Node wrapper for the native creation helper (Assignment 005B.3C).
 * Matrix rows: S3-L35 (binary verification before C1), S3-L14 (wrapper part:
 * protocol violations), plus the assignment's simulated protocol cases:
 * wrong PID, malformed creation time, go before a successful flush, missing
 * or duplicate ready lines, invalid, truncated or unexpected output,
 * unexpected exit codes, exit before go, unconfirmed termination, timeout
 * and contradictory identity evidence.
 *
 * EC-2 only. No Windows binary is executed: the committed binaries are only
 * hashed, and the wrapper's process start is pointed (by injection) at a
 * fake helper script run by this Node, speaking protocol 1 over real pipes.
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runWorkRootTransaction, type TransactionResult } from '../../src/workroot/creation.ts';
import {
  buildHelperSpawn,
  c0HelperObservation,
  createProductionHelperLauncher,
  createTestVariantHelperLauncher,
  fixtureDescriptorOk,
  fixtureTargetShape,
  type HelperBinarySpec,
  NativeHelperLauncher,
  NativeHelperSession,
  PINNED_WORKROOT_HELPER_SHA256,
  PINNED_WORKROOT_TESTVARIANT_SHA256,
  PRODUCTION_HELPER,
  PRODUCTION_HELPER_PATH,
  type SpawnFunction,
  TEST_VARIANT_HELPER,
  TEST_VARIANT_HELPER_PATH,
  verifyHelperBinary,
} from '../../src/workroot/helper-native.ts';
import { EXIT_SIGNALLED, HELPER_EXIT } from '../../src/workroot/helper-protocol.ts';
import { PATH_A, simPorts, SimStore, SimWorld } from './support/sim.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const FAKE = path.join(HERE, 'support', 'fake-native-helper.ts');
const TARGET = 'C:\\BoardroomRuntime-A';
const ENV = { SystemRoot: 'C:\\Windows', PATH: 'C:\\should-not-be-passed', USERPROFILE: 'C:\\Users\\someone' };

function tmp(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `br-s3l35-${label}-`));
}
function copyTo(src: string, dir: string, name: string): string {
  const p = path.join(dir, name);
  fs.copyFileSync(src, p);
  return p;
}

// ---------------------------------------------------------------- S3-L35

test('S3-L35 binary verification before C1: the committed binaries match their independent pins', () => {
  assert.equal(fs.readFileSync(path.join(REPO, 'native', 'win-workroot-helper', 'bin', 'SHA256SUMS'), 'utf8').trim(), `${PINNED_WORKROOT_HELPER_SHA256}  boardroom-workroot.exe`);
  assert.equal(fs.readFileSync(path.join(REPO, 'test', 'fixtures', 'win-workroot-helper', 'SHA256SUMS'), 'utf8').trim(), `${PINNED_WORKROOT_TESTVARIANT_SHA256}  boardroom-workroot-testvariant.exe`);
  assert.notEqual(PINNED_WORKROOT_HELPER_SHA256, PINNED_WORKROOT_TESTVARIANT_SHA256);
  const p = verifyHelperBinary(PRODUCTION_HELPER);
  assert.ok(p.ok && p.helper.variant === 'production' && p.helper.path === PRODUCTION_HELPER_PATH);
  const t = verifyHelperBinary(TEST_VARIANT_HELPER);
  assert.ok(t.ok && t.helper.variant === 'test' && t.helper.path === TEST_VARIANT_HELPER_PATH);
  assert.ok(Object.isFrozen(PRODUCTION_HELPER) && Object.isFrozen(TEST_VARIANT_HELPER));
  assert.ok(path.isAbsolute(PRODUCTION_HELPER_PATH) && PRODUCTION_HELPER_PATH.startsWith(REPO), 'fixed path inside the repository, never a PATH lookup');
});

test('S3-L35 refusals: missing, wrong hash, wrong variant, substitution, not a regular file, too large, relative path, foreign pin', async (t) => {
  const dir = tmp('verify');
  try {
    const cases: [string, HelperBinarySpec, string][] = [];
    cases.push(['missing', { ...PRODUCTION_HELPER, path: path.join(dir, 'absent.exe') }, 'helper-missing']);
    const changed = copyTo(PRODUCTION_HELPER_PATH, dir, 'changed.exe');
    const b = fs.readFileSync(changed);
    b[b.length - 1] = b[b.length - 1]! ^ 0xff;
    fs.writeFileSync(changed, b);
    cases.push(['one byte changed', { ...PRODUCTION_HELPER, path: changed }, 'helper-hash-mismatch']);
    cases.push(['test variant under the production pin', { ...PRODUCTION_HELPER, path: copyTo(TEST_VARIANT_HELPER_PATH, dir, 'boardroom-workroot.exe') }, 'helper-test-variant-under-production-pin']);
    cases.push(['production binary passed as the test variant', { ...TEST_VARIANT_HELPER, path: copyTo(PRODUCTION_HELPER_PATH, dir, 'boardroom-workroot-testvariant.exe') }, 'helper-production-binary-as-test-variant']);
    cases.push(['the launcher instead of the helper', { ...PRODUCTION_HELPER, path: path.join(REPO, 'native', 'win-job-launcher', 'bin', 'boardroom-job-launcher.exe') }, 'helper-hash-mismatch']);
    const link = path.join(dir, 'link.exe');
    fs.symlinkSync(PRODUCTION_HELPER_PATH, link);
    cases.push(['symbolic link to the real helper', { ...PRODUCTION_HELPER, path: link }, 'helper-not-regular-file']);
    fs.mkdirSync(path.join(dir, 'folder.exe'));
    cases.push(['a folder', { ...PRODUCTION_HELPER, path: path.join(dir, 'folder.exe') }, 'helper-not-regular-file']);
    const big = path.join(dir, 'big.exe');
    fs.writeFileSync(big, Buffer.alloc(1024 * 1024 + 1));
    cases.push(['too large', { ...PRODUCTION_HELPER, path: big }, 'helper-too-large']);
    cases.push(['relative path', { ...PRODUCTION_HELPER, path: 'native/win-workroot-helper/bin/boardroom-workroot.exe' }, 'helper-path-not-absolute']);
    cases.push(['production variant with the test pin', { ...PRODUCTION_HELPER, sha256: PINNED_WORKROOT_TESTVARIANT_SHA256 }, 'helper-pin-not-for-variant']);
    cases.push(['test variant with the production pin', { ...TEST_VARIANT_HELPER, sha256: PINNED_WORKROOT_HELPER_SHA256 }, 'helper-pin-not-for-variant']);
    for (const [name, spec, reason] of cases) {
      await t.test(name, () => {
        const v = verifyHelperBinary(spec);
        assert.equal(v.ok, false);
        assert.equal(!v.ok && v.reason, reason);
        assert.equal(c0HelperObservation(v).helper, reason === 'helper-missing' ? 'missing' : 'hash-mismatch');
      });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true }); // test temporary folder of this run only (Linux)
  }
});

test('S3-L35 a refused binary stops the creation routine before C1: no record, no process', async () => {
  for (const spec of [{ ...PRODUCTION_HELPER, path: path.join(os.tmpdir(), 'br-s3l35-definitely-absent.exe') }, { ...PRODUCTION_HELPER, path: TEST_VARIANT_HELPER_PATH }]) {
    const world = new SimWorld();
    const store = new SimStore();
    const c0 = c0HelperObservation(verifyHelperBinary(spec));
    const sim = simPorts(world, store, { c0 });
    const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    assert.equal(r.outcome, 'refused');
    assert.match(r.refusal!, /^c0-helper-(missing|hash-mismatch)$/);
    assert.deepEqual(store.kinds(), [], 'nothing journaled');
    assert.equal(sim.helper.sessions.length, 0, 'no helper started');
  }
});

test('S3-L35 production cannot select the test variant; no PATH lookup; no shell', async (t) => {
  const prod = verifyHelperBinary(PRODUCTION_HELPER);
  const testv = verifyHelperBinary(TEST_VARIANT_HELPER);
  assert.ok(prod.ok && testv.ok);
  await t.test('production spawn: exact command line, verbatim, no shell, not detached, minimal environment', () => {
    const s = buildHelperSpawn(prod.helper, TARGET, ENV);
    assert.ok(s.ok);
    assert.equal(s.spec.file, PRODUCTION_HELPER_PATH);
    assert.deepEqual(s.spec.args, ['create', `"${TARGET}"`]);
    assert.equal(s.spec.commandLine, `"${PRODUCTION_HELPER_PATH}" create "${TARGET}"`);
    assert.equal(s.spec.options.shell, false);
    assert.equal(s.spec.options.detached, false);
    assert.equal(s.spec.options.windowsVerbatimArguments, true);
    assert.deepEqual(s.spec.options.stdio, ['pipe', 'pipe', 'pipe']);
    assert.deepEqual(s.spec.options.env, { SystemRoot: 'C:\\Windows' }, 'no PATH, no profile variables');
  });
  await t.test('test options with the production binary are refused', () => {
    const s = buildHelperSpawn(prod.helper, TARGET, ENV, { descriptor: 'private', fault: 'none' });
    assert.deepEqual(s, { ok: false, reason: 'test-options-for-production' });
  });
  await t.test('the production factory takes no variant, binary or pin parameter', () => {
    assert.equal(createProductionHelperLauncher.length, 2); // (target, env, deps = {}): nothing else
    const r = createProductionHelperLauncher(TARGET, ENV);
    assert.ok(r.ok);
    assert.equal(r.commandLine.split(' ').length, 3, 'no descriptor or fault token');
    const src = fs.readFileSync(path.join(REPO, 'src', 'workroot', 'helper-native.ts'), 'utf8');
    const body = src.slice(src.indexOf('export function createProductionHelperLauncher'), src.indexOf('/** Tests only (S3.4'));
    assert.doesNotMatch(body, /TEST_VARIANT|testvariant|TestVariantOptions/);
    assert.doesNotMatch(src, /shell:\s*true|execSync|execFile|exec\(|\bPATH\b\s*:/);
  });
  await t.test('test variant: fixed lists only; design R fixture targets only (Node side of the boundary, 005B.3F.2)', () => {
    const local = 'C:\\Users\\u\\AppData\\Local';
    const env = { ...ENV, LOCALAPPDATA: local };
    const C = `${local}\\br-s3-${'A'.repeat(23)}1`;
    const B = `${C}\\b-${'b'.repeat(23)}2`;
    const leaf = `${B}\\root1`;
    const ok = buildHelperSpawn(testv.helper, leaf, env, { descriptor: 'empty-dacl', fault: 'none' });
    assert.ok(ok.ok);
    assert.deepEqual(ok.spec.args, ['create', `"${leaf}"`, 'empty-dacl', 'none']);
    assert.deepEqual(ok.spec.options.env, { SystemRoot: 'C:\\Windows', LOCALAPPDATA: local }, 'the root is passed as LOCALAPPDATA only; never TMP or TEMP');
    for (const [t2, shape] of [[C, 'container'], [B, 'base'], [leaf, 'leaf']] as const) {
      assert.equal(fixtureTargetShape(local, t2), shape);
      assert.ok(buildHelperSpawn(testv.helper, t2, env, { descriptor: 'private', fault: 'none' }).ok, `${shape}: private accepted`);
    }
    // A weakened descriptor at the container or case-base depth is refused before any process starts; the null DACL anywhere.
    for (const d of ['extra-users-read', 'not-protected', 'null-dacl', 'empty-dacl', 'deny-user-ea', 'owner-rights', 'no-user-entry'] as const) {
      assert.deepEqual(buildHelperSpawn(testv.helper, C, env, { descriptor: d, fault: 'none' }), { ok: false, reason: 'fixture-descriptor-not-allowed' }, `container ${d}`);
      assert.deepEqual(buildHelperSpawn(testv.helper, B, env, { descriptor: d, fault: 'none' }), { ok: false, reason: 'fixture-descriptor-not-allowed' }, `base ${d}`);
      assert.equal(fixtureDescriptorOk('leaf', d), d !== 'null-dacl', `leaf ${d}`);
    }
    assert.deepEqual(buildHelperSpawn(testv.helper, leaf, env, { descriptor: 'null-dacl', fault: 'none' }), { ok: false, reason: 'fixture-descriptor-not-allowed' });
    assert.deepEqual(buildHelperSpawn(testv.helper, leaf, env), { ok: false, reason: 'test-options-missing' });
    assert.deepEqual(buildHelperSpawn(testv.helper, leaf, env, { descriptor: 'O:BAD:P' as never, fault: 'none' }), { ok: false, reason: 'test-option-unknown' });
    // No caller-selected anchor: an extra key (the 005B.3E tempRoot, or a localRoot) is refused; the anchor is LOCALAPPDATA only.
    for (const extra of [{ tempRoot: 'C:\\T' }, { localRoot: 'C:\\Elsewhere' }, { anchor: local }]) {
      assert.deepEqual(buildHelperSpawn(testv.helper, leaf, env, { descriptor: 'private', fault: 'none', ...extra } as never), { ok: false, reason: 'test-option-unknown' }, JSON.stringify(extra));
    }
    assert.deepEqual(buildHelperSpawn(testv.helper, leaf, ENV, { descriptor: 'private', fault: 'none' }), { ok: false, reason: 'fixture-local-unavailable' }, 'no LOCALAPPDATA: nothing to anchor to');
    assert.deepEqual(buildHelperSpawn(testv.helper, leaf, { ...ENV, LOCALAPPDATA: 'C:\\Other\\Root' }, { descriptor: 'private', fault: 'none' }), { ok: false, reason: 'target-outside-fixture-base' }, 'another anchor in the environment does not cover this target');
    assert.deepEqual(buildHelperSpawn(testv.helper, leaf, { ...ENV, localappdata: local }, { descriptor: 'private', fault: 'none' }).ok, true, 'the variable name compares case-insensitively, as on Windows');
    const temp = `${local}\\Temp`;
    for (const target of [
      'C:\\BoardroomRuntime', `${local}\\other\\root1`, `${local}\\br-s3-AbC123\\root1`, `${temp}\\br-s3-${'A'.repeat(24)}\\root1`, `${local}\\BoardroomTest\\b-${'b'.repeat(24)}\\r1`,
      `${C}\\root1`, `${B}\\a\\b`, `${B}\\ro.ot`, `${C}\\b-${'b'.repeat(23)}`, `${C}\\b-${'b'.repeat(25)}`, `${local}\\br-s3-${'A'.repeat(23)}`, `${local}\\br-s3-${'A'.repeat(25)}`,
      `${local}\\BR-S3-${'A'.repeat(24)}`, `${C}\\B-${'b'.repeat(24)}`, `${local}\\br-s3-${'A'.repeat(23)}.`, `${B}\\${'r'.repeat(33)}`,
    ]) {
      assert.equal(fixtureTargetShape(local, target), null, target);
      assert.deepEqual(createTestVariantHelperLauncher(target, { descriptor: 'private', fault: 'none' }, env).ok, false, target);
    }
  });
  await t.test('targets that are not lexically valid never reach a command line', () => {
    for (const target of ['C:\\', 'relative', 'C:\\a"b', 'C:\\a\\..\\b', '\\\\?\\C:\\x', 'C:\\CON', `C:\\${'x'.repeat(100)}`]) {
      assert.deepEqual(buildHelperSpawn(prod.helper, target, ENV), { ok: false, reason: 'target-not-lexically-valid' }, target);
    }
  });
  await t.test('the binary is verified again immediately before every start', async () => {
    const dir = tmp('respawn');
    try {
      const copy = copyTo(PRODUCTION_HELPER_PATH, dir, 'boardroom-workroot.exe');
      const v = verifyHelperBinary({ ...PRODUCTION_HELPER, path: copy });
      assert.ok(v.ok);
      const s = buildHelperSpawn(v.helper, TARGET, ENV);
      assert.ok(s.ok);
      let spawned = 0;
      const launcher = new NativeHelperLauncher(v.helper, s.spec, { spawn: (() => { spawned++; throw new Error('not reached'); }) as SpawnFunction });
      fs.writeFileSync(copy, 'replaced'); // swapped after verification
      const session = await launcher.spawn();
      assert.equal(spawned, 0, 'not started');
      assert.equal(session.spawnedPid, null);
      assert.deepEqual(await session.readLine(10), { kind: 'violation', detail: 'binary-changed: helper-hash-mismatch' });
      assert.deepEqual(await session.waitExit(10), { kind: 'exited', code: -1 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------- protocol over real pipes (fake helper)

interface Run {
  r: TransactionResult;
  kinds: string[];
  writes: string[];
  child: ChildProcess | null;
}

const ANCESTORS = [
  { volumeSerial: 'a1b2c3d4', fileId: '5' },
  { volumeSerial: 'a1b2c3d4', fileId: 'a0' },
];
/** The authorization frame for ANCESTORS, the chain the simulated C0 authorizes (A-023-01). */
const FRAME = 'go 2 a1b2c3d4:5 a1b2c3d4:a0\n';

/** The production launcher with its process start pointed at the fake helper (the real binary is only hashed). */
function fakeLauncher(scenario: string, extra: object = {}): { launcher: NativeHelperLauncher; state: { child: ChildProcess | null; writes: string[] } } {
  const state = { child: null as ChildProcess | null, writes: [] as string[] };
  const fakeSpawn: SpawnFunction = (_file, _args, _options) => {
    const child = spawn(process.execPath, [FAKE, scenario, JSON.stringify({ ancestors: ANCESTORS, ...extra })], { stdio: ['pipe', 'pipe', 'pipe'] });
    const w = child.stdin!.write.bind(child.stdin!);
    child.stdin!.write = ((chunk: unknown, ...rest: unknown[]) => {
      state.writes.push(String(chunk));
      return (w as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof child.stdin.write;
    state.child = child;
    return child;
  };
  const r = createProductionHelperLauncher(TARGET, ENV, { spawn: fakeSpawn });
  assert.ok(r.ok, 'the committed production binary verifies');
  return { launcher: r.launcher, state };
}

async function runWith(scenario: string, o: { extra?: object; store?: SimStore; endToEnd?: boolean } = {}): Promise<Run> {
  const world = new SimWorld();
  const store = o.store ?? new SimStore();
  const { launcher, state } = fakeLauncher(scenario, o.extra);
  const sim = simPorts(world, store);
  sim.ports.helper = launcher;
  if (o.endToEnd === true) {
    // C4 to C6 stubs consistent with the identity the fake helper reports (no simulated folder exists).
    sim.ports.verify = async ({ helperIdentity }) => ({ identity: { ...helperIdentity }, ancestors: ANCESTORS.map((a) => ({ ...a })), contractAHelper: 'pass', contractAProbe: 'pass', entries: 0 });
    sim.ports.writeMarker = async () => ({ ok: true, identity: { volumeSerial: 'a1b2c3d4', fileId: '2f01', creationTime: '133900000000000000' }, digest: 'a'.repeat(64), size: 60 });
    sim.ports.createAttempts = async () => ({ ok: true, identity: { volumeSerial: 'a1b2c3d4', fileId: '2f02', creationTime: '133900000000000001' }, contractB: 'pass' });
  }
  const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
  return { r, kinds: store.kinds(), writes: state.writes, child: state.child };
}

function exitedChild(c: ChildProcess | null): boolean {
  return c !== null && (c.exitCode !== null || c.signalCode !== null);
}

test('S3.2 protocol: the normal path over real pipes reaches workroot-ready; go sent once, after the flushed helper record', async () => {
  const { r, kinds, writes, child } = await runWith('ok', { endToEnd: true });
  assert.equal(r.outcome, 'ready', JSON.stringify(r.stop));
  assert.deepEqual(kinds, ['intent', 'helper', 'created', 'verified', 'marker', 'ready']);
  assert.deepEqual(writes, [FRAME]);
  assert.ok(exitedChild(child), 'exit observed (H6)');
});

test('S3.2 protocol: a truthful refusal is journaled as workroot-refused', async () => {
  const { r, kinds } = await runWith('refused');
  assert.deepEqual([r.stop?.cause, r.stop?.detail, r.reportedStatus], ['helper-refused', 'exists', 'EXISTS_NOT_OWNED']);
  assert.deepEqual(kinds, ['intent', 'helper', 'refused']);
});

test('S3.2 protocol violations before go: nothing more is journaled, go is never sent, the exit is observed', async (t) => {
  const cases: [string, RegExp][] = [
    ['wrong-pid', /pid-mismatch/],
    ['bad-creation-time', /creation-time-outside-spawn-window/],
    ['future-creation-time', /creation-time-outside-spawn-window/],
    ['leading-zero-creation-time', /^ready line$/],
    ['wrong-variant', /wrong-variant/],
    ['missing-ready', /^ready line$/],
    ['non-ascii-ready', /non-ascii-or-control/],
    ['cr-ready', /non-ascii-or-control/],
  ];
  for (const [scenario, detail] of cases) {
    await t.test(scenario, async () => {
      const { r, kinds, writes, child } = await runWith(scenario);
      assert.equal(r.stop?.cause, 'helper-protocol');
      assert.equal(r.stop?.afterRecord, 'workroot-intent');
      assert.match(r.stop!.detail!, detail);
      assert.deepEqual(kinds, ['intent'], 'no helper record: replay lets the disk decide at once');
      assert.deepEqual(writes, [], 'go never sent');
      assert.ok(exitedChild(child), 'exit observed after end of input');
    });
  }
});

test('S3.2 protocol: the ready line times out (no output): go never sent, nothing more journaled', async () => {
  const { r, kinds, writes, child } = await runWith('silent');
  assert.deepEqual([r.stop?.cause, r.stop?.detail], ['helper-protocol', 'ready line']);
  assert.deepEqual(kinds, ['intent']);
  assert.deepEqual(writes, []);
  assert.ok(exitedChild(child));
});

test('S3.2 protocol: go is never sent before a successful flush of workroot-helper', async (t) => {
  for (const fault of ['flush', 'append'] as const) {
    await t.test(fault, async () => {
      const store = new SimStore();
      store.faults = fault === 'flush' ? { flushFail: ['workroot-helper'] } : { appendFail: { 'workroot-helper': { mode: 'nothing' } } };
      const { r, writes, child } = await runWith('ok', { store });
      assert.equal(r.stop?.cause, fault === 'flush' ? 'flush-failed' : 'append-failed');
      assert.deepEqual(writes, [], 'no go');
      assert.ok(exitedChild(child), 'the helper read end of input and exited');
    });
  }
});

test('S3.2 protocol violations after go: outcome unknown, no workroot-created, exit observed', async (t) => {
  const cases: [string, RegExp][] = [
    ['duplicate-ready', /^result line: line$/],
    ['truncated', /unterminated-line/],
    ['oversize', /line-too-long/],
    ['contradictory-identity', /contradictory evidence: file-id-of-ancestor/],
    ['contradictory-volume', /contradictory evidence: volume-differs/],
    ['contradictory-sddl', /contradictory evidence: verify-ok-but-sddl-not-contract-a/],
    ['extra-output', /^output violation: (unexpected-output|too-many-lines)$/],
    ['too-many-lines', /^output violation: (unexpected-output|too-many-lines)$/],
    ['stderr', /^output violation: stderr-output$/],
    ['exit-code', /^exit 1$/],
    ['no-result', /^result line: eof$/],
  ];
  for (const [scenario, detail] of cases) {
    await t.test(scenario, async () => {
      const { r, kinds, writes, child } = await runWith(scenario);
      assert.equal(r.stop?.cause, 'helper-protocol', JSON.stringify(r.stop));
      assert.equal(r.stop?.afterRecord, 'workroot-helper');
      assert.match(r.stop!.detail!, detail);
      assert.deepEqual(kinds, ['intent', 'helper'], 'helper record only: replay needs termination evidence, then the disk decides');
      assert.deepEqual(writes, [FRAME]);
      assert.ok(exitedChild(child));
    });
  }
});

test('S3.2 protocol: exit before go: the go reaches nobody; outcome unknown; exit observed', async () => {
  const { r, kinds, child } = await runWith('exit-before-go');
  assert.equal(r.stop?.cause, 'helper-protocol');
  assert.match(r.stop!.detail!, /^result line: (eof|violation)/);
  assert.deepEqual(kinds, ['intent', 'helper']);
  assert.ok(exitedChild(child));
});

test('S3.2 protocol: created but unverifiable: never journaled as created, never removed, reported not owned', async () => {
  const { r, kinds } = await runWith('unverifiable');
  assert.deepEqual([r.stop?.cause, r.reportedStatus], ['created-unverifiable', 'EXISTS_NOT_OWNED']);
  assert.deepEqual(kinds, ['intent', 'helper']);
});

/**
 * A child-process stand-in whose exit is never observed unless the test
 * emits it (005B.3F.3A, A-028-02): the deterministic observation of an
 * unresolved termination on every host. Its kill() only records the request.
 */
class UnobservedChild extends EventEmitter {
  readonly pid = 4747;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly kills: string[] = [];
  kill(signal?: NodeJS.Signals | number): boolean {
    this.kills.push(String(signal ?? 'SIGTERM'));
    return true;
  }
}

test('S3.2 session: unconfirmed termination stays unconfirmed (elapsed time proves nothing); injected observation, every host', async () => {
  const child = new UnobservedChild();
  const s = new NativeHelperSession(child as unknown as ChildProcess, { variant: 'production', spawnCalledMs: Date.now() }, Date.now);
  assert.equal(s.spawnedPid, 4747);
  assert.deepEqual(await s.waitExit(50), { kind: 'timeout' });
  await s.terminate();
  assert.deepEqual(child.kills, ['SIGTERM'], 'one termination request, through the process handle only');
  assert.deepEqual(await s.waitExit(300), { kind: 'timeout' }, 'a termination request is not an observed exit');
  assert.deepEqual(await s.completion(50), { kind: 'unresolved', detail: 'exit-not-observed' }, 'the caller must treat the helper as unresolved');
  await s.terminate();
  assert.deepEqual(await s.waitExit(300), { kind: 'timeout' }, 'more elapsed time and a second request prove nothing either');
  child.emit('exit', null, 'SIGTERM');
  assert.deepEqual(await s.waitExit(50), { kind: 'exited', code: EXIT_SIGNALLED }, 'only the observed exit ends it');
});

test('S3.2 session: real-process termination is reported only from the observed exit (POSIX: SIGTERM ignored stays unresolved; Windows: TerminateProcess, then the exit is observed)', async () => {
  const { launcher, state } = fakeLauncher('never-exit');
  const s = (await launcher.spawn()) as NativeHelperSession;
  try {
    const ready = await s.readLine(3000);
    assert.equal(ready.kind, 'line');
    assert.deepEqual(await s.sendGo(FRAME), { kind: 'sent' });
    assert.equal((await s.readLine(3000)).kind, 'line');
    assert.deepEqual(await s.waitExit(200), { kind: 'timeout' }, 'a helper that does not exit is never reported as exited');
    await s.terminate();
    if (process.platform === 'win32') {
      // Node's kill() is TerminateProcess on Windows: a signal handler cannot ignore it. The session still reports the
      // exit only once the child's own exit event arrived (Windows evidence pending: Native Windows Regression Run 2).
      const after = await s.waitExit(10_000);
      assert.deepEqual(after, { kind: 'exited', code: EXIT_SIGNALLED });
      assert.ok(exitedChild(state.child), 'the exit came from the process itself');
    } else {
      // POSIX: the fake ignores SIGTERM, so no exit is observed and the helper stays unresolved.
      assert.deepEqual(await s.waitExit(300), { kind: 'timeout' }, 'no exit observed: the caller must treat the helper as unresolved');
      assert.equal(exitedChild(state.child), false);
    }
  } finally {
    state.child?.kill('SIGKILL');
  }
  assert.equal((await s.waitExit(10_000)).kind, 'exited', 'only an observed exit ends it');
});

test('S3.2 session: a process that never started reports no process ID and a not-started exit', async () => {
  const s = new NativeHelperSession(null, { variant: 'production', spawnCalledMs: Date.now() }, Date.now);
  assert.equal(s.spawnedPid, null);
  assert.deepEqual(await s.readLine(5), { kind: 'violation', detail: 'spawn-failed' });
  assert.deepEqual(await s.waitExit(5), { kind: 'exited', code: -1 });
  assert.deepEqual(await s.sendGo(FRAME), { kind: 'failed', detail: 'not-started' }); // never written anywhere
  assert.equal(HELPER_EXIT.RESULT, 0);
});

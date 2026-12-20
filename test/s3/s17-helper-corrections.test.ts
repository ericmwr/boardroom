/**
 * Assignment 005B.3C.1: regressions for the Architect's Review 023
 * corrections (EC-2 only; no Windows binary is executed).
 *
 *   A-023-01 pre-creation ancestor identity: the writer sends the exact
 *            ancestor chain C0 authorized; the helper compares it with the
 *            chain it pinned before CreateDirectoryW (native comparison:
 *            s15 host C; here the frame, the orchestrator and the wrapper).
 *   A-023-02 complete output validation: both output streams must end and
 *            close cleanly after the observed exit; deterministic event
 *            orders through a scripted child process.
 *   A-023-03 single authorization frame: one frame, then end of input.
 *
 * Where practical each case was first run against the 005B.3C source
 * (9f03be2) to show the previous behaviour; see the implementation record
 * section 14.
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { authorizationFrame, AUTH_FRAME_MAX_BYTES, HELPER_PROTOCOL, type HelperSession, parseAuthorizationFrame } from '../../src/workroot/helper-protocol.ts';
import { NativeHelperSession } from '../../src/workroot/helper-native.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { classifyPath, selectPath } from '../../src/workroot/replay.ts';
import { createdLine, readyLine, refusedLine } from './support/protocol-lines.ts';
import { type HelperScript, PATH_A, simPorts, SimStore, SimWorld, T0, USER } from './support/sim.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, 'support', 'fake-native-helper.ts');
const A = [
  { volumeSerial: 'a1b2c3d4', fileId: '5' },
  { volumeSerial: 'a1b2c3d4', fileId: 'a0' },
];
const FRAME = 'go 2 a1b2c3d4:5 a1b2c3d4:a0\n';

// ------------------------------------------------------------------ A-023-01

test('A-023-01 authorization frame: the exact ordered chain, canonical forms only, bounded', () => {
  assert.equal(authorizationFrame(A), FRAME);
  assert.deepEqual(parseAuthorizationFrame(Buffer.from(FRAME)), { kind: 'ok', ancestors: A });
  const fifty = Array.from({ length: 50 }, (_, k) => ({ volumeSerial: 'ffffffff', fileId: (0xfffffffffffff00n + BigInt(k)).toString(16) }));
  const f50 = authorizationFrame(fifty)!;
  assert.ok(f50.length <= AUTH_FRAME_MAX_BYTES);
  assert.deepEqual(parseAuthorizationFrame(Buffer.from(f50)), { kind: 'ok', ancestors: fifty });
  for (const bad of [
    [],
    [...fifty, { volumeSerial: '1', fileId: '1' }],
    [{ volumeSerial: 'A1B2C3D4', fileId: '5' }],
    [{ volumeSerial: '0a1', fileId: '5' }],
    [{ volumeSerial: 'a1', fileId: '05' }],
    [{ volumeSerial: '123456789', fileId: '5' }],
    [{ volumeSerial: 'a1', fileId: '12345678901234567' }],
    [{ volumeSerial: '', fileId: '5' }],
    [{ volumeSerial: 'a1', fileId: '5 ' }],
  ]) {
    assert.equal(authorizationFrame(bad), null, JSON.stringify(bad).slice(0, 80));
  }
});

async function run(script: HelperScript, world = new SimWorld()) {
  const store = new SimStore();
  const sim = simPorts(world, store, { helper: script });
  const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: new Date(T0 + 60_000) });
  return { r, store, world, sim, c: await classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle()) };
}

test('A-023-01 orchestrator: the frame names exactly the chain C0 authorized; agreement creates', async () => {
  const { r, sim, world } = await run({});
  assert.equal(r.outcome, 'ready', JSON.stringify(r.stop));
  const s = sim.helper.last;
  assert.equal(s.frame, authorizationFrame(world.ancestors));
  assert.equal(s.frame, FRAME);
});

test('A-023-01 orchestrator: a pinned chain that differs is refused before creation; nothing is created', async (t) => {
  const cases: [string, { volumeSerial: string; fileId: string }[]][] = [
    ['volume serial of the root differs', [{ volumeSerial: 'a1b2c3d5', fileId: '5' }, A[1]!]],
    ['file ID of the parent differs', [A[0]!, { volumeSerial: 'a1b2c3d4', fileId: 'a1' }]],
    ['reordered', [A[1]!, A[0]!]],
    ['pinned chain shorter (count)', [A[0]!]],
    ['pinned chain longer (count)', [...A, { volumeSerial: 'a1b2c3d4', fileId: 'b7' }]],
  ];
  for (const [name, pinned] of cases) {
    await t.test(name, async () => {
      const { r, store, world, sim, c } = await run({ pinned });
      assert.deepEqual([r.stop?.cause, r.stop?.detail, r.reportedStatus], ['helper-refused', 'ancestor-identity-mismatch', 'ABSENT']);
      assert.deepEqual(store.kinds(), ['intent', 'helper', 'refused']);
      assert.equal(sim.helper.last.created, false);
      assert.equal(world.folders.has(PATH_A), false, 'nothing created');
      assert.equal(c.status, 'ABSENT');
    });
  }
});

test('A-023-01 orchestrator: ancestor evidence the helper cannot be given exactly starts nothing (stopped before C1)', async (t) => {
  for (const [name, chain] of [
    ['leading zero in a file ID', [{ volumeSerial: 'a1b2c3d4', fileId: '05' }]],
    ['volume serial wider than 32 bits', [{ volumeSerial: '1a1b2c3d4', fileId: '5' }]],
    ['more than 50 ancestors', Array.from({ length: 51 }, (_, k) => ({ volumeSerial: 'a1', fileId: (k + 1).toString(16) }))],
  ] as [string, { volumeSerial: string; fileId: string }[]][]) {
    await t.test(name, async () => {
      const world = new SimWorld();
      world.ancestors = chain;
      const { r, store, sim } = await run({}, world);
      assert.deepEqual([r.stop?.cause, r.stop?.afterRecord, r.stop?.detail], ['helper-protocol', null, 'authorization: ancestor evidence not in helper form']);
      assert.deepEqual(store.kinds(), [], 'no record');
      assert.equal(sim.helper.sessions.length, 0, 'no helper started');
    });
  }
});

// ------------------------------------------------------------------ A-023-03

test('A-023-03 orchestrator: a frame that is not delivered whole never authorizes; nothing is journaled as created', async () => {
  const { r, store, sim, world } = await run({ sendGo: 'fail' });
  assert.equal(r.stop?.cause, 'helper-protocol');
  assert.match(r.stop!.detail!, /^authorization not delivered: stdin-error$/);
  assert.deepEqual(store.kinds(), ['intent', 'helper']);
  assert.equal(sim.helper.last.created, false);
  assert.equal(world.folders.has(PATH_A), false);
});

test('A-023-03 orchestrator: no frame is sent after a failed flush or append of workroot-helper', async (t) => {
  for (const fault of ['flush', 'append'] as const) {
    await t.test(fault, async () => {
      const world = new SimWorld();
      const store = new SimStore();
      store.faults = fault === 'flush' ? { flushFail: ['workroot-helper'] } : { appendFail: { 'workroot-helper': { mode: 'nothing' } } };
      const sim = simPorts(world, store);
      const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
      assert.equal(r.stop?.cause, fault === 'flush' ? 'flush-failed' : 'append-failed');
      assert.equal(sim.helper.last.frame, null, 'no frame');
      assert.deepEqual(sim.helper.last.log, ['close-input']);
    });
  }
});

/** Starts the fake helper directly and feeds standard input by script (the helper side of H5). */
async function helperSide(feed: (stdin: NonNullable<ChildProcess['stdin']>) => Promise<void> | void, config: object = {}): Promise<{ lines: string[]; code: number | null; ms: number }> {
  const t0 = Date.now();
  const child = spawn(process.execPath, [FAKE, 'ok', JSON.stringify({ ancestors: A, deadlineMs: 600, ...config })], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout!.on('data', (b: Buffer) => (out += b.toString('ascii')));
  const exited = new Promise<number | null>((res) => child.on('exit', (code) => res(code)));
  // Wait for the ready line before feeding input.
  await new Promise<void>((res) => {
    const check = (): void => (out.includes('\n') ? res() : void setTimeout(check, 5));
    check();
  });
  await feed(child.stdin!);
  const code = await exited;
  return { lines: out.trim().split('\n'), code, ms: Date.now() - t0 };
}
const end = (s: NonNullable<ChildProcess['stdin']>, ...chunks: string[]): void => {
  for (const c of chunks) s.write(c);
  s.end();
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('A-023-03 helper side over real pipes (fake helper modelling the C parser): one complete frame, then end of input', async (t) => {
  const cases: [string, (s: NonNullable<ChildProcess['stdin']>) => Promise<void> | void, RegExp, number][] = [
    ['exact frame followed by end of input', (s) => end(s, FRAME), /"outcome":"created"/, 0],
    ['empty input', (s) => end(s), /"reason":"eof"/, 3],
    ['partial frame', (s) => end(s, 'go 2 a1b2c3d4:5'), /"reason":"incomplete"/, 3],
    ['duplicate frame', (s) => end(s, FRAME, FRAME), /"reason":"malformed"/, 3],
    ['trailing bytes', (s) => end(s, FRAME, 'x'), /"reason":"malformed"/, 3],
    ['frame in two writes', async (s) => {
      s.write(FRAME.slice(0, 7));
      await wait(50);
      end(s, FRAME.slice(7));
    }, /"outcome":"created"/, 0],
    ['delayed additional input after the frame', async (s) => {
      s.write(FRAME);
      await wait(100);
      end(s, 'go 1 a1b2c3d4:5\n');
    }, /"reason":"malformed"/, 3],
    ['input stream left open after the frame: the deadline refuses', (s) => void s.write(FRAME), /"reason":"deadline-exceeded"/, 0],
    ['oversize input', (s) => end(s, 'g'.repeat(AUTH_FRAME_MAX_BYTES + 1)), /"reason":"malformed"/, 3],
    ['frame naming another chain', (s) => end(s, 'go 2 a1b2c3d4:5 a1b2c3d4:a1\n'), /"reason":"ancestor-identity-mismatch"/, 0],
  ];
  for (const [name, feed, want, code] of cases) {
    await t.test(name, async () => {
      const r = await helperSide(feed);
      assert.equal(r.lines.length, 2, r.lines.join(' | '));
      assert.match(r.lines[1]!, want);
      assert.match(r.lines[1]!, new RegExp(`^\\{"protocol":${HELPER_PROTOCOL},`));
      assert.equal(r.code, code);
    });
  }
});

// ------------------------------------------------------------------ A-023-02 (scripted child)

class FakeStream extends EventEmitter {}
class FakeStdin extends EventEmitter {
  written: string[] = [];
  destroyed = false;
  writable = true;
  writableFinished = false;
  fail: 'none' | 'error' | 'never-finish' | 'close-early' = 'none';
  write(chunk: string, _enc?: unknown, cb?: (e?: Error | null) => void): boolean {
    this.written.push(chunk);
    if (this.fail === 'error') queueMicrotask(() => cb?.(new Error('EPIPE')));
    else queueMicrotask(() => cb?.(null));
    return true;
  }
  end(): void {
    this.writable = false;
    if (this.fail === 'error') queueMicrotask(() => this.emit('error', new Error('EPIPE')));
    else if (this.fail === 'close-early') queueMicrotask(() => this.emit('close'));
    else if (this.fail === 'none')
      queueMicrotask(() => {
        this.writableFinished = true;
        this.emit('finish');
        this.emit('close');
      });
  }
  destroy(): void {
    this.destroyed = true;
  }
}
class FakeChild extends EventEmitter {
  pid = 4242;
  stdin = new FakeStdin();
  stdout: FakeStream | null = new FakeStream();
  stderr: FakeStream | null = new FakeStream();
  kill(): boolean {
    return true;
  }
}

const toFiletime = (ms: number): string => ((BigInt(ms) + 11644473600000n) * 10000n).toString();
function session(child: FakeChild): NativeHelperSession {
  return new NativeHelperSession(child as unknown as ChildProcess, { variant: 'production', spawnCalledMs: Date.now() }, Date.now);
}
/** A child that has written its ready and a valid result line. */
function withLines(child: FakeChild): void {
  child.stdout!.emit('data', Buffer.from(`${readyLine({ pid: 4242, creationTime: toFiletime(Date.now()) })}\n`));
  child.stdout!.emit('data', Buffer.from(`${refusedLine('exists', 183)}\n`));
}
async function readBoth(s: HelperSession): Promise<void> {
  assert.equal((await s.readLine(50)).kind, 'line');
  assert.equal((await s.readLine(50)).kind, 'line');
}

type Ev = 'exit' | 'out.end' | 'out.close' | 'err.end' | 'err.close';
function emit(child: FakeChild, e: Ev): void {
  if (e === 'exit') child.emit('exit', 0, null);
  else if (e === 'out.end') child.stdout!.emit('end');
  else if (e === 'out.close') child.stdout!.emit('close');
  else if (e === 'err.end') child.stderr!.emit('end');
  else child.stderr!.emit('close');
}

function orders(): Ev[][] {
  const evs: Ev[] = ['exit', 'out.end', 'out.close', 'err.end', 'err.close'];
  const res: Ev[][] = [];
  const perm = (rest: Ev[], acc: Ev[]): void => {
    if (rest.length === 0) {
      if (acc.indexOf('out.end') < acc.indexOf('out.close') && acc.indexOf('err.end') < acc.indexOf('err.close')) res.push(acc);
      return;
    }
    rest.forEach((e, i) => perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, e]));
  };
  perm(evs, []);
  return res;
}

test('A-023-02 normal completion in every valid event order is clean (exit and stream completion tracked separately)', async () => {
  const all = orders();
  assert.equal(all.length, 30);
  for (const order of all) {
    const child = new FakeChild();
    const s = session(child);
    withLines(child);
    await readBoth(s);
    const pending = s.completion(500);
    for (const e of order) {
      await wait(0);
      emit(child, e);
    }
    assert.deepEqual(await pending, { kind: 'clean' }, order.join(','));
  }
});

test('A-023-02 stream failures prevent acceptance', async (t) => {
  const cases: [string, (c: FakeChild) => void, string, string][] = [
    ['stdout error after a valid result', (c) => {
      c.stdout!.emit('error', new Error('EIO'));
      c.emit('exit', 0, null);
      c.stdout!.emit('close');
      emit(c, 'err.end');
      emit(c, 'err.close');
    }, 'violation', 'stdout-error'],
    ['stderr error with otherwise valid output', (c) => {
      emit(c, 'exit');
      emit(c, 'out.end');
      emit(c, 'out.close');
      c.stderr!.emit('error', new Error('EIO'));
      emit(c, 'err.close');
    }, 'violation', 'stderr-error'],
    ['stderr data arriving after the process exit', (c) => {
      emit(c, 'exit');
      emit(c, 'out.end');
      emit(c, 'out.close');
      c.stderr!.emit('data', Buffer.from('late diagnostic\n'));
      emit(c, 'err.end');
      emit(c, 'err.close');
    }, 'violation', 'stderr-output'],
    ['stdout closed before it ended (premature close)', (c) => {
      emit(c, 'exit');
      emit(c, 'out.close');
      emit(c, 'err.end');
      emit(c, 'err.close');
    }, 'violation', 'stdout-closed-before-end'],
    ['stderr closed before it ended (premature close)', (c) => {
      emit(c, 'exit');
      emit(c, 'out.end');
      emit(c, 'out.close');
      emit(c, 'err.close');
    }, 'violation', 'stderr-closed-before-end'],
    ['unexpected further line after the result', (c) => {
      c.stdout!.emit('data', Buffer.from('{}\n'));
      for (const e of ['exit', 'out.end', 'out.close', 'err.end', 'err.close'] as Ev[]) emit(c, e);
    }, 'violation', 'too-many-lines'],
    ['unterminated bytes at the end of stdout', (c) => {
      c.stdout!.emit('data', Buffer.from('{'));
      for (const e of ['exit', 'out.end', 'out.close', 'err.end', 'err.close'] as Ev[]) emit(c, e);
    }, 'violation', 'unterminated-line'],
    ['streams never finish after the exit (stream timeout)', (c) => emit(c, 'exit'), 'unresolved', 'stdout-not-ended,stderr-not-ended'],
    ['stdout ended but never closed', (c) => {
      for (const e of ['exit', 'out.end', 'err.end', 'err.close'] as Ev[]) emit(c, e);
    }, 'unresolved', 'stdout-not-closed'],
    ['streams complete but no exit observed', (c) => {
      for (const e of ['out.end', 'out.close', 'err.end', 'err.close'] as Ev[]) emit(c, e);
    }, 'unresolved', 'exit-not-observed'],
  ];
  for (const [name, act, kind, detail] of cases) {
    await t.test(name, async () => {
      const child = new FakeChild();
      const s = session(child);
      withLines(child);
      await readBoth(s);
      act(child);
      const t0 = Date.now();
      assert.deepEqual(await s.completion(150), { kind, detail });
      assert.ok(Date.now() - t0 < 1000, 'bounded: never waits indefinitely');
    });
  }
  for (const missing of ['stdout', 'stderr'] as const) {
    await t.test(`${missing} missing`, async () => {
      const child = new FakeChild();
      child[missing] = null;
      const s = session(child);
      child.emit('exit', 0, null);
      assert.deepEqual(await s.completion(50), { kind: 'violation', detail: `${missing}-missing` });
    });
  }
});

test('A-023-03 wrapper: the frame is written once and standard input is closed; a failed delivery is never success', async (t) => {
  for (const [fail, want] of [
    ['none', { kind: 'sent' }],
    ['error', { kind: 'failed', detail: 'stdin-error' }],
    ['close-early', { kind: 'failed', detail: 'stdin-closed' }],
    ['never-finish', { kind: 'failed', detail: 'stdin-timeout' }],
  ] as const) {
    await t.test(fail, async () => {
      const child = new FakeChild();
      child.stdin.fail = fail;
      const s = session(child);
      assert.deepEqual(await s.sendGo(FRAME), want);
      assert.deepEqual(child.stdin.written, [FRAME], 'exactly one frame');
      assert.equal(child.stdin.writable, false, 'end of input requested');
      assert.deepEqual(await s.sendGo(FRAME), { kind: 'failed', detail: 'already-sent' }, 'never a second frame');
      assert.deepEqual(child.stdin.written, [FRAME]);
    });
  }
});

test('A-023-02 orchestrator: a protocol failure after possible creation never establishes ownership or later mutation', async () => {
  // A created result, exit 0, then a standard-error byte: no workroot-created, no verify, marker or attempts.
  const world = new SimWorld();
  const store = new SimStore();
  const sim = simPorts(world, store);
  const calls: string[] = [];
  sim.ports.verify = async () => {
    calls.push('verify');
    throw new Error('must not be called');
  };
  sim.ports.writeMarker = async () => {
    calls.push('marker');
    throw new Error('must not be called');
  };
  sim.ports.createAttempts = async () => {
    calls.push('attempts');
    throw new Error('must not be called');
  };
  sim.ports.helper = {
    spawn: async () => {
      const child = new FakeChild();
      const s = session(child);
      child.stdout!.emit('data', Buffer.from(`${readyLine({ pid: 4242, creationTime: toFiletime(Date.now() - 50) })}\n`));
      child.stdin.on('finish', () => {
        setTimeout(() => {
          child.stdout!.emit('data', Buffer.from(`${createdLine({ identity: { volumeSerial: 'a1b2c3d4', fileId: '1f00', creationTime: toFiletime(Date.now()) }, ancestors: A })}\n`));
          child.emit('exit', 0, null);
          emit(child, 'out.end');
          emit(child, 'out.close');
          child.stderr!.emit('data', Buffer.from('x'));
          emit(child, 'err.end');
          emit(child, 'err.close');
        }, 5);
      });
      return s;
    },
  };
  const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
  assert.deepEqual([r.stop?.cause, r.stop?.detail], ['helper-protocol', 'output violation: stderr-output']);
  assert.deepEqual(store.kinds(), ['intent', 'helper'], 'never workroot-created');
  assert.deepEqual(calls, []);
});

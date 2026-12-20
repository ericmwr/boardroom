/**
 * S3.2 final helper protocol in the orchestrator (Assignment 005B.3C;
 * F-3B-5 resolved). Pure: simulated helper sessions only. Covers the line
 * parsers (S3-L14 state part), the ready-line identity checks, trailing
 * output, contradictory evidence, "created but unverifiable", and the
 * existing positive-termination rule (no classification from elapsed time).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { createdContradiction, filetimeToUnixMs, parseReady, parseResult, readyContradiction } from '../../src/workroot/helper-protocol.ts';
import { analyzeJournal } from '../../src/workroot/journal.ts';
import { CREATED_VERIFY, REFUSAL_REASONS } from '../../src/workroot/journal-schema.ts';
import { classifyPath, selectPath } from '../../src/workroot/replay.ts';
import { CONTRACT_A_SDDL, createdLine, readyLine, refusedLine, unverifiableLine } from './support/protocol-lines.ts';
import { type HelperScript, PATH_A, simPorts, SimStore, SimWorld, T0, USER } from './support/sim.ts';

const ID = { volumeSerial: 'a1b2c3d4', fileId: '1f00', creationTime: '133800000000000100' };
const ANC = [
  { volumeSerial: 'a1b2c3d4', fileId: '5' },
  { volumeSerial: 'a1b2c3d4', fileId: 'a0' },
];

test('S3.2 ready line: strict keys, canonical numbers, known variant', () => {
  const ok = readyLine({ pid: 4321, creationTime: '133800000000000000' });
  assert.deepEqual(parseReady(ok), { pid: 4321, creationTime: '133800000000000000', variant: 'production', helper: '2.0.0' });
  assert.equal(parseReady(readyLine({ pid: 4321, creationTime: '133800000000000000', variant: 'test' }))!.variant, 'test');
  const bad = [
    readyLine({ pid: 0, creationTime: '1' }),
    readyLine({ pid: 4321, creationTime: '0' }),
    readyLine({ pid: 4321, creationTime: '0133' }),
    readyLine({ pid: 4321, creationTime: '9223372036854775808' }), // above INT64
    readyLine({ pid: 4321, creationTime: '-5' }),
    readyLine({ pid: 4294967296, creationTime: '1' }),
    readyLine({ pid: 4321, creationTime: '1', variant: 'faults' }),
    readyLine({ pid: 4321, creationTime: '1', helper: 'x' }),
    ok.replace('"protocol":2', '"protocol":1'), // protocol 1 is retired (005B.3C.1)
    ok.replace('{"protocol"', '{"extra":0,"protocol"'),
    ok.replace(',"variant":"production"', ''),
    `${ok} `.repeat(400),
    ok.replace('ready', 'r\u00e9ady'),
    '',
    'null',
    '[]',
  ];
  for (const b of bad) assert.equal(parseReady(b), null, b.slice(0, 120));
});

test('S3.2 result line: every refusal reason and verify value of protocol 2, and nothing else', () => {
  for (const reason of REFUSAL_REASONS) assert.deepEqual(parseResult(refusedLine(reason, 5)), { outcome: 'refused', reason, win32: 5 });
  assert.equal(parseResult(refusedLine('usage')), null);
  assert.equal(parseResult(refusedLine('exists', -1)), null);
  for (const verify of CREATED_VERIFY) {
    const r = parseResult(createdLine({ identity: ID, ancestors: ANC, verify, sddl: verify === 'ok' ? CONTRACT_A_SDDL : '' }));
    assert.ok(r !== null && r.outcome === 'created' && r.verify === verify, verify);
  }
  assert.equal(parseResult(createdLine({ identity: ID, ancestors: ANC, verify: 'ok', sddl: '' })), null, 'ok needs the SDDL');
  assert.equal(parseResult(createdLine({ identity: ID, ancestors: ANC, verify: 'nope' })), null);
  assert.equal(parseResult(createdLine({ identity: ID, ancestors: ANC, sddl: 'O:BAD:P(A;;FA;;;"x")' })), null, 'SDDL alphabet');
  assert.equal(parseResult(createdLine({ identity: ID, ancestors: ANC, sddl: `O:${'S'.repeat(600)}` })), null, 'SDDL length');
  assert.deepEqual(parseResult(unverifiableLine(5)), { outcome: 'created-unverifiable', win32: 5 });
  // Identity forms: lowercase, no prefix, no leading zeros, 32-bit serial, 64-bit file ID.
  for (const identity of [
    { ...ID, volumeSerial: '0xa1b2c3d4' },
    { ...ID, volumeSerial: 'A1B2C3D4' },
    { ...ID, volumeSerial: '0a1b2c3d4' },
    { ...ID, volumeSerial: '1a1b2c3d4' },
    { ...ID, fileId: '01f00' },
    { ...ID, fileId: '1'.repeat(17) },
    { ...ID, creationTime: '0133' },
    { ...ID, creationTime: 133800000000000100 },
  ]) {
    assert.equal(parseResult(createdLine({ identity: identity as never, ancestors: ANC })), null, JSON.stringify(identity));
  }
  assert.equal(parseResult(createdLine({ identity: ID, ancestors: [] })), null, 'at least the drive root');
  assert.equal(parseResult(createdLine({ identity: ID, ancestors: Array.from({ length: 51 }, (_, i) => ({ volumeSerial: 'a1b2c3d4', fileId: (i + 1).toString(16) })) })), null, 'at most 50');
  const created = parseResult(createdLine({ identity: ID, ancestors: ANC }));
  assert.ok(created !== null && created.outcome === 'created');
  assert.match(created.sddlDigest, /^[0-9a-f]{64}$/, 'the digest is computed by Node from the reported SDDL');
});

test('S3.2 ready line against the started process: variant, version, PID, creation time inside the spawn window', () => {
  const t = Date.parse('2026-12-20T00:00:00Z');
  const ft = ((BigInt(t) + 11644473600000n) * 10000n).toString();
  assert.equal(filetimeToUnixMs(ft), t);
  const ready = parseReady(readyLine({ pid: 77, creationTime: ft }))!;
  const base = { variant: 'production' as const, spawnedPid: 77, spawnCalledMs: t - 10, readyReceivedMs: t + 50 };
  assert.equal(readyContradiction(ready, base), null);
  assert.equal(readyContradiction(ready, { ...base, variant: 'test' }), 'wrong-variant');
  assert.equal(readyContradiction(ready, { ...base, spawnedPid: 78 }), 'pid-mismatch');
  assert.equal(readyContradiction(ready, { ...base, spawnedPid: null }), 'no-process-id');
  assert.equal(readyContradiction(ready, { ...base, spawnCalledMs: t + 2500, readyReceivedMs: t + 2600 }), 'creation-time-outside-spawn-window');
  assert.equal(readyContradiction(ready, { ...base, spawnCalledMs: t - 9000, readyReceivedMs: t - 2500 }), 'creation-time-outside-spawn-window');
  assert.equal(readyContradiction({ ...ready, helper: '1.0.1' }, base), 'wrong-helper-version');
});

test('S3.2 contradictory identity evidence in a created result', () => {
  const ready = { pid: 1, creationTime: '133800000000000000', variant: 'production' as const, helper: '1.0.0' };
  const mk = (o: Partial<{ identity: typeof ID; ancestors: typeof ANC; sddl: string; verify: string }>) => {
    const r = parseResult(createdLine({ identity: o.identity ?? ID, ancestors: o.ancestors ?? ANC, sddl: o.sddl, verify: o.verify }));
    assert.ok(r !== null && r.outcome === 'created');
    return createdContradiction(ready, r);
  };
  assert.equal(mk({}), null);
  assert.equal(mk({ identity: { ...ID, volumeSerial: 'b' } }), 'volume-differs');
  assert.equal(mk({ identity: { ...ID, fileId: 'a0' } }), 'file-id-of-ancestor');
  assert.equal(mk({ ancestors: [ANC[0]!, ANC[0]!] }), 'duplicate-ancestor');
  assert.equal(mk({ identity: { ...ID, creationTime: '133799999999999999' } }), 'folder-older-than-helper');
  assert.equal(mk({ sddl: CONTRACT_A_SDDL.replace('(A;OICI;FA;;;SY)', '(A;OICI;FA;;;SY)(A;OICI;0x1200a9;;;BU)') }), 'verify-ok-but-sddl-not-contract-a');
  assert.equal(mk({ sddl: CONTRACT_A_SDDL.replace('D:PAI', 'D:AI') }), 'verify-ok-but-sddl-not-contract-a');
  assert.equal(mk({ sddl: 'O:D:P' }), 'sddl-unparseable');
  assert.equal(mk({ verify: 'extra-entry', sddl: '' }), null, 'a recorded verification failure needs no SDDL');
});

async function run(script: HelperScript) {
  const world = new SimWorld();
  const store = new SimStore();
  const sim = simPorts(world, store, { helper: script });
  const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
  const s = sim.helper.sessions[0]!;
  const a = analyzeJournal({ contractJ: { status: 'holds' }, bytes: store.bytes, currentUserSidDigest: USER, now: new Date(T0 + 60_000) });
  return { r, store, world, s, c: await classifyPath(selectPath(a, PATH_A), world.observe(PATH_A), world.oracle()) };
}

test('S3.2 orchestrator: the ready line must name the process actually started', async (t) => {
  for (const [name, script] of [
    ['reported PID differs', { ready: 'wrong-pid' }],
    ['launcher reports no process ID', { spawnedPid: null }],
    ['launcher reports another process ID', { spawnedPid: 1 }],
  ] as [string, HelperScript][]) {
    await t.test(name, async () => {
      const { r, store, s, c } = await run(script);
      assert.equal(r.stop?.cause, 'helper-protocol');
      assert.match(r.stop!.detail!, /pid mismatch|no process ID/);
      assert.deepEqual(store.kinds(), ['intent']);
      assert.equal(s.go, false, 'go never sent');
      assert.equal(s.created, false);
      assert.equal(c.r, 'R1');
    });
  }
});

test('S3.2 orchestrator: missing, duplicate and violating ready lines; result before ready', async (t) => {
  for (const [name, script, kinds] of [
    ['result line first', { ready: 'result-first' }, ['intent']],
    ['stream violation instead of the ready line', { ready: 'violation' }, ['intent']],
    ['ready line twice (second instead of the result)', { onGo: 'duplicate-ready' }, ['intent', 'helper']],
  ] as [string, HelperScript, string[]][]) {
    await t.test(name, async () => {
      const { r, store, s } = await run(script);
      assert.equal(r.stop?.cause, 'helper-protocol');
      assert.deepEqual(store.kinds(), kinds);
      assert.equal(s.go, kinds.length === 2);
    });
  }
});

test('S3.2 orchestrator: nothing may follow the result line; output must complete cleanly (A-023-02)', async (t) => {
  for (const trailing of ['extra-line', 'violation', 'no-end', 'stderr', 'stream-error'] as const) {
    await t.test(trailing, async () => {
      const { r, store, c } = await run({ trailing });
      assert.equal(r.stop?.cause, 'helper-protocol');
      assert.match(r.stop!.detail!, trailing === 'no-end' ? /^output unresolved: / : /^output violation: /);
      assert.deepEqual(store.kinds(), ['intent', 'helper'], 'the folder exists but is never recorded as created');
      assert.equal(c.r, 'R2', 'the helper ended; the disk decides; unknown provenance');
      assert.equal(c.status, 'EXISTS_NOT_OWNED');
    });
  }
});

test('S3.2 orchestrator: a stream violation in place of the result, and contradictory evidence: outcome unknown', async (t) => {
  for (const onGo of ['violation', 'contradictory'] as const) {
    await t.test(onGo, async () => {
      const { r, store, c, world } = await run({ onGo });
      assert.equal(r.stop?.cause, 'helper-protocol');
      assert.deepEqual(store.kinds(), ['intent', 'helper']);
      assert.equal(c.r, 'R2');
      assert.ok(world.folders.has(PATH_A), 'never removed');
    });
  }
});

test('S3.2 orchestrator: created but unverifiable: no created record, not removed, R2 on replay', async () => {
  const { r, store, c, world } = await run({ onGo: 'unverifiable' });
  assert.deepEqual([r.stop?.cause, r.reportedStatus], ['created-unverifiable', 'EXISTS_NOT_OWNED']);
  assert.deepEqual(store.kinds(), ['intent', 'helper']);
  assert.equal(c.r, 'R2');
  assert.ok(world.folders.has(PATH_A));
});

test('S3.2 orchestrator: exit before go, unexpected exit codes', async (t) => {
  await t.test('exit before go: go reaches nobody, nothing created, R1 on replay', async () => {
    const { r, store, s, c } = await run({ onGo: 'exit-before-go' });
    assert.equal(r.stop?.cause, 'helper-protocol');
    assert.deepEqual(store.kinds(), ['intent', 'helper']);
    assert.equal(s.created, false);
    assert.equal(c.r, 'R1');
  });
  for (const exitCode of [1, 2, 3, 4, 70, -1, -2]) {
    await t.test(`exit ${exitCode} after a created result`, async () => {
      const { r, store, c } = await run({ exitCode });
      assert.deepEqual([r.stop?.cause, r.stop?.detail], ['helper-protocol', `exit ${exitCode}`]);
      assert.deepEqual(store.kinds(), ['intent', 'helper']);
      assert.equal(c.r, 'R2');
    });
  }
});

test('S3.2 orchestrator: positive termination is unchanged; a helper whose exit is never observed is unresolved', async () => {
  const { r, store, c } = await run({ exit: 'never' });
  assert.equal(r.stop?.cause, 'helper-exit-unobserved');
  assert.deepEqual(store.kinds(), ['intent', 'helper']);
  assert.equal(c.r, 'HELPER_UNRESOLVED', 'the oracle still sees the process: blocked, whatever time has passed');
});

/**
 * S3.1 journal core (Assignment 005B.3B): schema, canonical serialization,
 * digests, strict validation, bounds, tail classes TC0 to TC3, corruption,
 * trust states, byte-for-byte preservation and the read-only boundary.
 * Matrix rows: S3-L12, S3-L20, S3-L22, S3-L24, S3-L27, S3-L49, S3-L50,
 * S3-L52. EC-2 only; nothing here touches the file system.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { analyzeJournal, type JournalAnalysis } from '../../src/workroot/journal.ts';
import { canonicalJson, common, JOURNAL_TOOL, MAX_JOURNAL_BYTES, MAX_RECORD_BYTES, parseLine, recordDigest, RECORD_KINDS, serializeRecord, type RecordBody } from '../../src/workroot/journal-schema.ts';
import { runWorkRootTransaction } from '../../src/workroot/creation.ts';
import { classifyPath, selectPath } from '../../src/workroot/replay.ts';
import { History, OTHER_USER, PATH_A, PATH_B, simPorts, SimStore, SimWorld, T0, USER, uuid } from './support/sim.ts';

const NOW = new Date(T0 + 3_600_000);
const analyze = (bytes: Uint8Array | null, contractJ: Parameters<typeof analyzeJournal>[0]['contractJ'] = { status: 'holds' }): JournalAnalysis => analyzeJournal({ contractJ, bytes, currentUserSidDigest: USER, now: NOW });
const sha = (b: Uint8Array | null): string => createHash('sha256').update(b ?? Buffer.alloc(0)).digest('hex');

/** A complete history with one record of every kind (for rootId 1 at path A). */
function fullJournal(): { store: SimStore; world: SimWorld; lines: Buffer[] } {
  const store = new SimStore();
  const world = new SimWorld();
  new History(store, world).full(uuid(1));
  const lines = store.bytes!.toString('ascii').split('\n').filter((l) => l.length > 0).map((l) => Buffer.from(`${l}\n`, 'ascii'));
  return { store, world, lines };
}

test('S3.1 schema: canonical serialization, digest and strict parsing', async (t) => {
  await t.test('every S3 record kind serializes canonically and parses back exactly', () => {
    const { lines } = fullJournal();
    assert.deepEqual(lines.map((l) => (JSON.parse(l.toString()) as { kind: string }).kind), [...RECORD_KINDS].filter((k) => k !== 'workroot-refused'));
    for (const l of lines) {
      const body = l.subarray(0, l.length - 1);
      const p = parseLine(body);
      assert.ok(p.ok, `parses: ${p.ok ? '' : p.reason}`);
      assert.equal(canonicalJson(p.record), body.toString('ascii'), 'the line is the canonical form');
      assert.equal(recordDigest(p.record), p.record.digest);
    }
  });

  await t.test('canonical JSON sorts keys and refuses values outside the schema', () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 'x', c: 'y' }] }), '{"a":[2,{"c":"y","d":"x"}],"b":1}');
    assert.throws(() => canonicalJson({ a: 'é' }));
    assert.throws(() => canonicalJson({ a: -1 }));
    assert.throws(() => canonicalJson({ a: 1.5 }));
    assert.throws(() => canonicalJson({ a: null }));
  });

  await t.test('structural damage: digest mismatch, non-canonical text, duplicate keys, invalid UTF-8, NUL, partial JSON', () => {
    const { lines } = fullJournal();
    const body = lines[0]!.subarray(0, lines[0]!.length - 1).toString('ascii');
    const rec = JSON.parse(body) as Record<string, unknown>;
    const cases: [string, Uint8Array][] = [
      ['digest mismatch', Buffer.from(body.replace(/"at":"[^"]+"/, '"at":"2026-12-19T12:00:09.999Z"'))],
      ['extra whitespace', Buffer.from(body.replace('{', '{ '))],
      ['key order', Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(rec).reverse())))],
      ['duplicate key', Buffer.from(body.replace('{', `{"tool":"x",`))],
      ['invalid UTF-8', Buffer.concat([Buffer.from(body.slice(0, 10)), Buffer.from([0xc3, 0x28]), Buffer.from(body.slice(10))])],
      ['NUL byte', Buffer.concat([Buffer.from(body.slice(0, 10)), Buffer.from([0]), Buffer.from(body.slice(10))])],
      ['partial JSON', Buffer.from(body.slice(0, body.length - 5))],
    ];
    for (const [name, bytes] of cases) {
      const p = parseLine(bytes);
      assert.ok(!p.ok && p.damage === 'structural', `${name} is structural damage`);
    }
  });

  await t.test('semantic violations: unknown schema, unknown kind (deferred kinds included), extra or missing field, bad format', () => {
    const body = { ...common(uuid(9), new Date(T0)), kind: 'workroot-refused', reason: 'exists' } as const;
    const variants: Record<string, unknown>[] = [
      { ...body, schema: 2 },
      { ...body, kind: 'workroot-abandoned' },
      { ...body, kind: 'journal-sealed' },
      { ...body, extra: 'x' },
      { ...common(uuid(9), new Date(T0)), kind: 'workroot-refused' },
      { ...body, rootId: 'not-a-uuid' },
      { ...body, reason: 'not-a-code' },
    ];
    for (const v of variants) {
      const sealed = { ...v, digest: recordDigest(v) };
      const p = parseLine(Buffer.from(canonicalJson(sealed)));
      assert.ok(!p.ok && p.damage === 'semantic', `semantic: ${JSON.stringify(v).slice(0, 60)}`);
    }
    assert.throws(() => serializeRecord({ ...body, reason: 'nope' } as unknown as RecordBody), /invalid workroot-refused/);
  });
});

test('S3-L22 journal over 1 MiB and line over 4 KiB', async (t) => {
  await t.test('a journal over 1 MiB is UNTRUSTED, no evidence', () => {
    const a = analyze(Buffer.alloc(MAX_JOURNAL_BYTES + 1, 0x41));
    assert.equal(a.state, 'UNTRUSTED');
    assert.equal(a.reason, 'journal-oversize');
    assert.deepEqual(a.records, []);
  });
  await t.test('a line over 4 KiB is CORRUPT wherever it is (no writer produces it, so it is never a torn append)', () => {
    const { lines } = fullJournal();
    const big = Buffer.from(`${'x'.repeat(MAX_RECORD_BYTES + 1)}\n`);
    for (const bytes of [Buffer.concat([big, ...lines]), Buffer.concat([...lines, big]), Buffer.concat([...lines, big.subarray(0, big.length - 1)])]) {
      const a = analyze(bytes);
      assert.equal(a.state, 'CORRUPT');
      assert.equal(a.reason, 'line-over-bound');
      assert.deepEqual(a.records, []);
    }
  });
});

test('S3-L12 torn final line for each record kind: TAIL_UNRESOLVED, never evidence, bytes unchanged', async (t) => {
  const { lines } = fullJournal();
  for (let k = 0; k < lines.length; k++) {
    const kind = (JSON.parse(lines[k]!.toString()) as { kind: string }).kind;
    await t.test(`${kind}: TC1 (complete, no line feed) and TC2 (torn at several points)`, () => {
      const prefix = Buffer.concat(lines.slice(0, k));
      const tc1 = Buffer.concat([prefix, lines[k]!.subarray(0, lines[k]!.length - 1)]);
      const before = sha(tc1);
      const a1 = analyze(tc1);
      assert.equal(a1.state, 'TAIL_UNRESOLVED');
      assert.equal(a1.tail, 'TC1');
      assert.deepEqual(a1.records, [], 'the torn record and the valid prefix give no evidence (journal-wide)');
      assert.equal(a1.validLineCount, k);
      assert.equal(a1.unresolved!.offset, prefix.length);
      assert.equal(a1.unresolved!.length, lines[k]!.length - 1);
      assert.match(a1.unresolved!.sha256Prefix, /^[0-9a-f]{16}$/);
      assert.equal(sha(tc1), before, 'analysis never changes the bytes');
      for (const cut of [1, 17, Math.floor(lines[k]!.length / 2), lines[k]!.length - 2]) {
        const tc2 = Buffer.concat([prefix, lines[k]!.subarray(0, cut)]);
        const a2 = analyze(tc2);
        assert.equal(a2.state, 'TAIL_UNRESOLVED');
        assert.equal(a2.tail, 'TC2');
        assert.deepEqual(a2.records, []);
      }
    });
  }
  await t.test('TC3: invalid terminated lines after the last valid record', () => {
    const bytes = Buffer.concat([...lines, Buffer.from('{"torn\n'), Buffer.from('garbage\n')]);
    const a = analyze(bytes);
    assert.equal(a.state, 'TAIL_UNRESOLVED');
    assert.equal(a.tail, 'TC3');
    assert.equal(a.unresolved!.offset, Buffer.concat(lines).length);
  });
  await t.test('TC0: empty file and clean journal are TRUSTED', () => {
    assert.equal(analyze(Buffer.alloc(0)).state, 'TRUSTED');
    const a = analyze(Buffer.concat(lines));
    assert.equal(a.state, 'TRUSTED');
    assert.equal(a.tail, 'TC0');
    assert.equal(a.records.length, lines.length);
  });
});

test('S3-L20 malformed, digest-failed, unknown, duplicate, out-of-order and foreign records', async (t) => {
  const { lines } = fullJournal();
  await t.test('a non-final malformed line or digest failure before a valid record: CORRUPT', () => {
    const damaged = Buffer.from(lines[1]!.toString().replace(/"pid":\d+/, '"pid":1'));
    for (const bad of [Buffer.from('{"oops"\n'), damaged]) {
      const a = analyze(Buffer.concat([lines[0]!, bad, ...lines.slice(2)]));
      assert.equal(a.state, 'CORRUPT');
      assert.equal(a.reason, 'damage-before-valid-record');
      assert.deepEqual(a.records, []);
    }
  });
  await t.test('unknown schema or kind anywhere (even last): CORRUPT', () => {
    for (const v of [{ schema: 2 }, { kind: 'workroot-abandoned', reason: 'x', observed: 'path-absent' }]) {
      const rec = { ...common(uuid(1), new Date(T0 + 99_000)), kind: 'workroot-refused', reason: 'exists', ...v };
      const line = Buffer.from(`${canonicalJson({ ...rec, digest: recordDigest(rec) })}\n`);
      assert.equal(analyze(Buffer.concat([...lines, line])).state, 'CORRUPT');
      assert.equal(analyze(Buffer.concat([line, ...lines])).state, 'CORRUPT');
    }
  });
  await t.test('duplicate intent for one rootId, and created before intent: CORRUPT (impossible sequence)', () => {
    const dup = analyze(Buffer.concat([lines[0]!, lines[0]!]));
    assert.equal(dup.state, 'CORRUPT');
    assert.equal(dup.reason, 'impossible-sequence');
    const order = analyze(Buffer.concat([lines[2]!, lines[0]!]));
    assert.equal(order.state, 'CORRUPT');
    assert.equal(analyze(Buffer.concat([lines[0]!, lines[2]!])).state, 'CORRUPT', 'created without a helper record');
    assert.equal(analyze(Buffer.concat([lines[0]!, lines[1]!, lines[2]!, lines[4]!])).state, 'CORRUPT', 'marker without verified');
  });
  await t.test("another account's userSidDigest: no evidence for that rootId; the path is blocked and creation refused", async () => {
    const store = new SimStore();
    const world = new SimWorld();
    new History(store, world).intent(uuid(5), PATH_A, OTHER_USER);
    const a = analyze(store.bytes);
    assert.equal(a.state, 'TRUSTED');
    assert.deepEqual(a.foreignRootIds, [uuid(5)]);
    const sel = selectPath(a, PATH_A);
    assert.deepEqual(sel, { kind: 'contradictory', reason: 'foreign-user' });
    const c = await classifyPath(sel, { path: 'absent' }, world.oracle());
    assert.equal(c.r, 'R8');
    assert.equal(c.finding, 'journal-foreign-user');
    assert.equal(c.continuation, 'none');
    const sim = simPorts(world, store);
    const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_A });
    assert.equal(r.refusal, 'journal-contradictory');
    assert.equal(store.writes().length, 0);
  });
});

test('S3-L27 contract J failures: UNTRUSTED, no evidence, journal not read, creation refused', async (t) => {
  const failures = ['not-private', 'wrong-owner', 'deny-entry', 'other-principal', 'hard-link', 'reparse-point', 'not-regular-file'] as const;
  for (const reason of failures) {
    await t.test(reason, async () => {
      const { store, world } = fullJournal();
      const a = analyze(store.bytes, { status: 'fails', reason });
      assert.equal(a.state, 'UNTRUSTED');
      assert.deepEqual(a.records, []);
      store.contract = { status: 'fails', reason };
      const sim = simPorts(world, store, { pathDigest: PATH_B });
      const before = sha(store.bytes);
      const r = await runWorkRootTransaction(sim.ports, { pathDigest: PATH_B });
      assert.equal(r.refusal, 'journal-untrusted');
      assert.deepEqual(store.ops, ['contractJ'], 'nothing else: no folder creation, no read, no write');
      assert.equal(sha(store.bytes), before);
    });
  }
  await t.test('contract J uncertain (probe unavailable, timeout, elevated token): UNCERTAIN, creation refused', async () => {
    for (const reason of ['probe-unavailable', 'probe-timeout', 'elevated-token'] as const) {
      assert.equal(analyze(Buffer.alloc(0), { status: 'uncertain', reason }).state, 'UNCERTAIN');
      const store = new SimStore();
      store.contract = { status: 'uncertain', reason };
      const r = await runWorkRootTransaction(simPorts(new SimWorld(), store).ports, { pathDigest: PATH_A });
      assert.equal(r.refusal, 'journal-uncertain');
      assert.equal(store.writes().length, 0);
    }
  });
});

test('S3-L49 TC1 read repeatedly, then an authorized creation: refused before any append, bytes identical', async () => {
  const { lines } = fullJournal();
  const store = new SimStore();
  store.bytes = Buffer.concat([...lines.slice(0, 2), lines[2]!.subarray(0, lines[2]!.length - 1)]);
  const before = sha(store.bytes);
  for (let i = 0; i < 5; i++) {
    const a = analyze(store.bytes);
    assert.equal(a.state, 'TAIL_UNRESOLVED');
    assert.equal(a.tail, 'TC1');
    assert.equal(sha(store.bytes), before);
  }
  const world = new SimWorld();
  for (const p of [PATH_A, PATH_B]) {
    const r = await runWorkRootTransaction(simPorts(world, store, { pathDigest: p }).ports, { pathDigest: p });
    assert.equal(r.refusal, 'journal-tail-unresolved');
    assert.equal(r.refusalDetail, 'TC1');
  }
  assert.equal(store.ops.filter((o) => o.startsWith('append') || o === 'flush' || o === 'create').length, 0);
  assert.equal(sha(store.bytes), before);
  assert.equal(world.folders.size, 0, 'no helper ran');
});

test('S3-L50 TC2 and TC3, then repeated creations and resumes for several paths: every attempt refused, nothing appended', async () => {
  const { lines, world: w0 } = fullJournal();
  void w0;
  const tc2 = Buffer.concat([...lines.slice(0, 4), lines[4]!.subarray(0, 30)]);
  const tc3 = Buffer.concat([...lines.slice(0, 4), Buffer.from('{"bad"\n')]);
  for (const [name, bytes] of [['TC2', tc2], ['TC3', tc3]] as const) {
    const store = new SimStore();
    store.bytes = Buffer.from(bytes);
    const before = sha(store.bytes);
    // Path A has a verified root (a resume C5 would be possible on a clean journal); B and C are new paths.
    const world = new SimWorld();
    world.createFolder(PATH_A);
    for (let i = 0; i < 3; i++) {
      for (const p of [PATH_A, PATH_B, 'c'.repeat(64)]) {
        const r = await runWorkRootTransaction(simPorts(world, store, { pathDigest: p }).ports, { pathDigest: p });
        assert.equal(r.refusal, 'journal-tail-unresolved', `${name} attempt ${i}`);
        assert.equal(r.refusalDetail, name);
      }
    }
    assert.equal(store.ops.filter((o) => o.startsWith('append') || o === 'flush').length, 0);
    assert.equal(sha(store.bytes), before, `${name}: bytes unchanged`);
  }
});

test('S3-L52 middle corruption: CORRUPT, every write refused', async () => {
  const { lines } = fullJournal();
  const store = new SimStore();
  store.bytes = Buffer.concat([lines[0]!, Buffer.from('not json\n'), ...lines.slice(1)]);
  const before = sha(store.bytes);
  assert.equal(analyze(store.bytes).state, 'CORRUPT');
  const world = new SimWorld();
  for (const p of [PATH_A, PATH_B]) {
    const r = await runWorkRootTransaction(simPorts(world, store, { pathDigest: p }).ports, { pathDigest: p });
    assert.equal(r.refusal, 'journal-corrupt');
  }
  assert.equal(store.writes().length, 0);
  assert.equal(sha(store.bytes), before);
  const c = await classifyPath(selectPath(analyze(store.bytes), PATH_A), { path: 'absent' }, world.oracle());
  assert.equal(c.d, 'D16');
  assert.equal(c.finding, 'journal-corrupt');
});

test('S3-L24 the journal never holds a path, account name, SID or a file name from inside a folder', async () => {
  // Records written by a full creation, a refusal, a resume and the replay histories above.
  const store = new SimStore();
  const world = new SimWorld();
  const r1 = await runWorkRootTransaction(simPorts(world, store).ports, { pathDigest: PATH_A });
  assert.equal(r1.outcome, 'ready');
  world.createFolder(PATH_B);
  world.diskOverride = { path: 'absent' }; // the folder appears between T6 and C2 (race): the helper refuses
  const r2 = await runWorkRootTransaction(simPorts(world, store, { pathDigest: PATH_B, c0: { target: 'absent' }, rootIds: { next: 50 } }).ports, { pathDigest: PATH_B });
  world.diskOverride = null;
  assert.equal(r2.stop?.cause, 'helper-refused');
  new History(store, world).intent(uuid(70), 'd'.repeat(64));
  const text = store.bytes!.toString('ascii');
  const values: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') values.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const l of text.split('\n').filter((x) => x.length > 0)) walk(JSON.parse(l));
  assert.ok(values.length > 30);
  for (const v of values) {
    assert.doesNotMatch(v, /[\\/]/, `no path separator in ${v}`);
    assert.doesNotMatch(v, /S-1-\d/i, 'no SID');
    assert.doesNotMatch(v, /boardroom-work-root|attempts|BoardroomRuntime|Users|AppData/i, 'no file or folder name');
  }
  // Only the tool field is free text, and it is a fixed constant.
  assert.ok(text.split('\n').filter((x) => x.length > 0).every((l) => (JSON.parse(l) as { tool: string }).tool === JOURNAL_TOOL));
});

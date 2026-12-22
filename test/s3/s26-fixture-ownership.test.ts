/**
 * S26: Review 025 corrections A-025-02 (only objects proven created by
 * this run are eligible for automatic removal) and A-025-03 (the null-DACL
 * variant is unavailable to the native suite), Assignment 005B.3E.1.
 * EC-2 only: real POSIX folders and simulated probe facts. On 8c23bdd an
 * object registered by presence alone (registerHelperResult, adopt) was
 * removed by cleanup, and `--without-null-dacl` was the only way to keep
 * the null DACL out of a stage D run: the assertions below fail there.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { fileIdentityFromStats } from '../../src/workroot/file-identity.ts';
import type { HelperResult } from '../../src/workroot/helper-protocol.ts';
import { createFixtureBase, type FixtureBase, identityFromFileIdentity, type LedgerEvent, NO_LEDGER, restoreFixtureBase, sameIdentity, verifyTemp } from '../native-s3/support/boundary.ts';
import { cleanupBase } from '../native-s3/support/cleanup.ts';
import { DESCRIPTORS, NATIVE_DESCRIPTORS } from '../native-s3/support/descriptors.ts';
import { exclusiveWrite, identityOfStats } from '../native-s3/support/exclusive-file.ts';
import { parseEvidenceLine, testVariantLauncher } from '../native-s3/support/native-env.ts';
import { type Call, fakeTemp, faults, posixPorts, removeTemp } from './support/native-fixture-ports.ts';
import { sfs, simCreator } from './support/sim-namespace.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

const REPO = nodePath.resolve(import.meta.dirname, '..', '..');

async function world(events: LedgerEvent[] = []) {
  const temp = fakeTemp();
  const f = faults();
  const calls: Call[] = [];
  const io = posixPorts(temp, f, calls);
  const v = await verifyTemp(io);
  assert.ok(v.ok);
  const r = await createFixtureBase(io, v.temp, { append: (e) => events.push(e) });
  assert.ok(r.ok);
  return { b: r.base, f, calls, io, temp, done: () => removeTemp(temp) };
}

const prov = (b: FixtureBase, rel: string) => b.registered().find((o) => o.rel === rel)?.provenance;
const created = (p: string): HelperResult => {
  const st = sfs.lstatSync(p, { bigint: true });
  return { outcome: 'created', identity: fileIdentityFromStats(st), ancestorIdentities: [], linkCount: 1, verify: 'ok', sddl: 'O:S-1-5-18D:PAI', sddlDigest: 'x'.repeat(64) } as HelperResult;
};

test('A-025-02 identity forms: helper/journal identities map to lstat at FILETIME resolution', () => {
  const p = fakeTemp();
  try {
    const st = sfs.lstatSync(p, { bigint: true });
    const id = identityFromFileIdentity(fileIdentityFromStats(st));
    assert.ok(id !== null);
    assert.equal(sameIdentity(id, identityOfStats(st)), true);
    assert.equal(identityFromFileIdentity({ volumeSerial: 'XYZ', fileId: '1', creationTime: '1' }), null, 'non-canonical values are no evidence');
  } finally {
    removeTemp(p);
  }
});

test('A-025-02 legitimate creation: exclusive mkdir, exclusive file, helper result with the same identity are proven created and removed', async () => {
  const w = await world();
  try {
    assert.equal(w.b.mkdir('d').ok, true);
    assert.equal(w.b.createFile('d/f.txt', simCreator(exclusiveWrite('x'))).ok, true);
    sfs.mkdirSync(w.b.abs('wr')); // stands in for the helper's CreateDirectoryW
    assert.equal(w.b.registerHelperResult('wr', 'private', created(w.b.abs('wr')))?.provenance, 'created');
    assert.deepEqual(w.b.registered().map((o) => [o.rel, o.provenance, o.basis]), [
      ['d', 'created', 'exclusive-mkdir'],
      ['d/f.txt', 'created', 'exclusive-file'],
      ['wr', 'created', 'helper-result'],
    ]);
    const r = await cleanupBase(w.b, w.io);
    assert.equal(r.complete, true);
  } finally {
    w.done();
  }
});

test('A-025-02 an existing object at the expected path is observed, never adopted as ours', async (t) => {
  await t.test('mkdir on an existing folder (EEXIST)', async () => {
    const w = await world();
    try {
      sfs.mkdirSync(w.b.abs('x'));
      assert.equal(w.b.mkdir('x').ok, false);
      assert.equal(prov(w.b, 'x'), 'observed');
      assert.match(w.b.registered()[0]!.basis, /existed before this run's creation attempt \(EEXIST\)/);
      const r = await cleanupBase(w.b, w.io);
      assert.match(r.left.find((l) => l.rel === 'x')!.reason, /not proven created by this run/);
      assert.ok(sfs.existsSync(w.b.abs('x')));
    } finally {
      w.done();
    }
  });
  await t.test('exclusive file creation on an existing file (EEXIST)', async () => {
    const w = await world();
    try {
      sfs.writeFileSync(w.b.abs('f.txt'), 'someone else');
      assert.equal(w.b.createFile('f.txt', simCreator(exclusiveWrite('mine'))).ok, false);
      assert.equal(prov(w.b, 'f.txt'), 'observed');
      const r = await cleanupBase(w.b, w.io);
      assert.equal(sfs.readFileSync(w.b.abs('f.txt'), 'utf8'), 'someone else');
      assert.equal(r.complete, false);
    } finally {
      w.done();
    }
  });
  await t.test('a helper result without creation evidence (no result, refusal, created-unverifiable, wrong identity)', async () => {
    const w = await world();
    try {
      const wrongId = (() => {
        const r = created(w.b.path) as Extract<HelperResult, { outcome: 'created' }>;
        return r; // the base's identity, not the folder's
      })();
      const results: [string, HelperResult | null, RegExp][] = [
        ['h1', null, /no usable result \(outcome unknown\)/],
        ['h2', { outcome: 'refused', reason: 'exists', win32: 183 } as HelperResult, /the helper refused \(exists\)/],
        ['h3', { outcome: 'created-unverifiable', win32: 5 } as HelperResult, /created-unverifiable/],
        ['h4', wrongId, /different identity than the creation evidence/],
        ['h5', { ...wrongId, identity: { volumeSerial: 'g', fileId: '1', creationTime: '1' } } as HelperResult, /non-canonical identity/],
      ];
      for (const [name, res, re] of results) {
        sfs.mkdirSync(w.b.abs(name)); // present at the expected path, after a prior absence
        const o = w.b.registerHelperResult(name, 'private', res);
        assert.equal(o?.provenance, 'observed', name);
        assert.match(o!.basis, re, name);
      }
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      assert.deepEqual(r.removed, [], 'expected name, prior absence and a matching descriptor are not evidence: nothing removed');
      assert.ok(!w.calls.slice(mark).some((c) => c.op === 'rmdir' && c.path !== w.b.path));
    } finally {
      w.done();
    }
  });
});

test('A-025-02 failed, unconfirmed and replaced creations', async (t) => {
  await t.test('creation failed but something appeared: observed', async () => {
    const w = await world();
    try {
      const r = w.b.mkdir('y', {
        mkdir: (p) => {
          sfs.mkdirSync(p);
          throw Object.assign(new Error('EIO'), { code: 'EIO' });
        },
      });
      assert.equal(r.ok, false);
      assert.equal(prov(w.b, 'y'), 'observed');
      assert.match(w.b.registered()[0]!.basis, /the creation failed/);
    } finally {
      w.done();
    }
  });
  await t.test('failed creation with nothing present: nothing registered', async () => {
    const w = await world();
    try {
      w.f.mkdirError.set(w.b.abs('z'), 'EACCES');
      assert.equal(w.b.mkdir('z').ok, false);
      assert.deepEqual(w.b.registered(), []);
    } finally {
      w.done();
    }
  });
  await t.test('a file whose creating identity was never reported: observed (8c23bdd: registered as ours)', async () => {
    const w = await world();
    try {
      const r = w.b.createFile('u.txt', (p) => sfs.writeFileSync(p, 'x', { flag: 'wx' }));
      assert.equal(r.ok, true);
      assert.equal(prov(w.b, 'u.txt'), 'observed');
      assert.match(w.b.registered()[0]!.basis, /identity was not reported/);
    } finally {
      w.done();
    }
  });
  await t.test('interrupted after exclusive creation (write failed): still proven created', async () => {
    const w = await world();
    try {
      const r = w.b.createFile('p.txt', (p, made) => {
        const fd = sfs.openSync(p, 'wx');
        made(identityOfStats(sfs.fstatSync(fd, { bigint: true })));
        sfs.closeSync(fd);
        throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
      });
      assert.equal(r.ok, false);
      assert.equal(prov(w.b, 'p.txt'), 'created');
      assert.equal((await cleanupBase(w.b, w.io)).complete, true);
    } finally {
      w.done();
    }
  });
  await t.test('replaced between creation and registration: observed, never removed', async () => {
    const w = await world();
    try {
      const r = w.b.createFile('q.txt', (p, made) => {
        simCreator(exclusiveWrite('mine'))(p, made);
        sfs.unlinkSync(p);
        sfs.writeFileSync(p, 'replacement');
      });
      assert.equal(r.ok, true);
      assert.equal(prov(w.b, 'q.txt'), 'observed');
      await cleanupBase(w.b, w.io);
      assert.equal(sfs.readFileSync(w.b.abs('q.txt'), 'utf8'), 'replacement');
    } finally {
      w.done();
    }
  });
});

test('A-025-02 child and parent-side adoption: only matching evidence proves creation', async () => {
  const events: LedgerEvent[] = [];
  const w = await world(events);
  try {
    assert.equal(w.b.mkdir('u').ok, true);
    // A test-owned child (here: a restored base in this process) creates beneath a proven parent.
    const child = restoreFixtureBase(JSON.parse(JSON.stringify(w.b.snapshot())), w.io, { append: (e) => events.push(e) });
    assert.ok(child.ok);
    assert.equal(child.base.mkdir('u/c1').ok, true);
    const evLine = events.filter((e) => e.event === 'object-registered' && e.rel === 'u/c1').at(-1) as Extract<LedgerEvent, { event: 'object-registered' }>;
    assert.equal(evLine.provenance, 'created');
    const ev = parseEvidenceLine(JSON.stringify({ evidence: { rel: 'u/c1', kind: 'dir', identity: evLine.identity } }));
    assert.ok(ev !== null);
    assert.equal('ok' in w.b.adopt('u/c1', 'dir', { kind: 'child-record', identity: ev.identity }), false, 'registered');
    assert.equal(prov(w.b, 'u/c1'), 'created');
    // Incomplete or malformed child evidence is no evidence.
    for (const bad of ['', '{', '{"evidence":{}}', '{"evidence":{"rel":"u/c2","kind":"dir"}}', '{"evidence":{"rel":"u/c2","kind":"junction","identity":"1:2:3"}}', '{"evidence":{"rel":"u/c2","kind":"dir","identity":"x"},"extra":1}']) assert.equal(parseEvidenceLine(bad), null, bad);
    // Present without evidence, or with evidence for another object: observed.
    sfs.mkdirSync(w.b.abs('u/c2'));
    assert.equal(prov(w.b, 'u/c2'), undefined);
    w.b.adopt('u/c2', 'dir', null, { why: 'present, but no creation evidence from this run names it' });
    assert.equal(prov(w.b, 'u/c2'), 'observed');
    sfs.mkdirSync(w.b.abs('u/c3'));
    w.b.adopt('u/c3', 'dir', { kind: 'child-record', identity: ev.identity });
    assert.equal(prov(w.b, 'u/c3'), 'observed', 'evidence for another identity');
    sfs.mkdirSync(w.b.abs('u/c4'));
    w.b.adopt('u/c4', 'dir', { kind: 'journal-record', record: 'workroot-created 00000000', identity: { dev: 1n, ino: 2n, birth: null } });
    assert.equal(prov(w.b, 'u/c4'), 'observed');
    // Nothing is ever created beneath an observed object.
    assert.match((w.b.mkdir('u/c2/deeper') as { reason: string }).reason, /not proven created by this run/);
    const r = await cleanupBase(w.b, w.io);
    assert.ok(r.removed.some((x) => x.rel === 'u/c1'));
    for (const rel of ['u/c2', 'u/c3', 'u/c4']) assert.match(r.left.find((l) => l.rel === rel)!.reason, /not proven created/);
  } finally {
    w.done();
  }
});

test('A-025-02 a child process restores provenance from the snapshot and never upgrades it', async () => {
  const w = await world();
  try {
    sfs.mkdirSync(w.b.abs('obs'));
    w.b.adopt('obs', 'dir', null);
    const snap = JSON.parse(JSON.stringify(w.b.snapshot())) as ReturnType<FixtureBase['snapshot']>;
    assert.equal(snap.objects[0]!.provenance, 'observed');
    const child = restoreFixtureBase(snap, w.io, NO_LEDGER);
    assert.ok(child.ok);
    assert.match((child.base.mkdir('obs/x') as { reason: string }).reason, /not proven created by this run/);
    const forged = { ...snap, objects: snap.objects.map((o) => ({ ...o, provenance: 'bogus' as 'created' })) };
    const c2 = restoreFixtureBase(forged, w.io, NO_LEDGER);
    assert.ok(c2.ok);
    assert.equal(c2.base.registered()[0]!.provenance, 'unknown', 'an unrecognized provenance is never read as created');
  } finally {
    w.done();
  }
});

test('A-025-02 a rename onto a different object downgrades the provenance', async () => {
  const w = await world();
  try {
    assert.equal(w.b.mkdir('a').ok, true);
    const r = w.b.renameRegistered('a', 'b', (from, to) => {
      sfs.renameSync(from, to);
      sfs.rmdirSync(to);
      sfs.mkdirSync(to); // something else now has the new name
    });
    assert.equal(r.ok, true);
    assert.equal(prov(w.b, 'b'), 'observed');
  } finally {
    w.done();
  }
});

test('A-025-03 the null-DACL variant is unavailable natively; the empty DACL and the simulation stay', () => {
  assert.equal(DESCRIPTORS.find((d) => d.name === 'null-dacl')?.native, 'excluded');
  assert.deepEqual(DESCRIPTORS.filter((d) => d.native === 'excluded').map((d) => d.name), ['null-dacl']);
  assert.ok(!NATIVE_DESCRIPTORS.includes('null-dacl'));
  // 008A (4C-1): the empty DACL is no longer native either; its evaluator and cleanup simulations stay (s23, s24, s42).
  assert.ok(!NATIVE_DESCRIPTORS.includes('empty-dacl'), 'the empty DACL is simulation-only since 008A');
  assert.equal(DESCRIPTORS.find((d) => d.name === 'empty-dacl')?.native, 'simulation-only');
  assert.throws(() => testVariantLauncher(path.join(fakeTempName(), 'w10null'), 'null-dacl', 'none'), /excluded from native execution \(A-025-03\)/);
  // No case, child or runner source names the null DACL for creation, and no gate option mentions it.
  const files = [
    ...hostFs.readdirSync(nodePath.join(REPO, 'test/native-s3/cases')).map((f) => `test/native-s3/cases/${f}`),
    'test/native-s3/children/writer-child.ts',
    'tools/native-s3/run.ts',
    'test/native-s3/support/gate.ts',
  ];
  for (const f of files) assert.doesNotMatch(hostFs.readFileSync(nodePath.join(REPO, f), 'utf8'), /'null-dacl'|without-null-dacl|withoutNullDacl/, f);
});

function fakeTempName(): string {
  return path.join(path.sep, 'nonexistent-br-s3-base');
}

/**
 * S25: Review 025 corrections A-025-01 (cleanup establishes the trusted
 * ancestor chain before inspecting any descendant) and A-025-04 (a
 * junction is removed only when every detection agrees), Assignment
 * 005B.3E.1. EC-2 only: real POSIX folders, simulated probe and link facts,
 * every port call recorded. On 8c23bdd the cleanup asked the probe for
 * every registered object before the base was verified, and removed a
 * junction when either detection reported a link: the "never inspected"
 * and "both detections" assertions below fail there.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { createFixtureBase, type FixtureBase, NO_LEDGER, verifyTemp } from '../native-s3/support/boundary.ts';
import { cleanupBase, type CleanupResult } from '../native-s3/support/cleanup.ts';
import { exclusiveWrite } from '../native-s3/support/exclusive-file.ts';
import { type Call, fakeTemp, faults, posixPorts, removeTemp } from './support/native-fixture-ports.ts';
import { sfs, simCreator } from './support/sim-namespace.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

async function world() {
  const temp = fakeTemp();
  const f = faults();
  const calls: Call[] = [];
  const io = posixPorts(temp, f, calls);
  const v = await verifyTemp(io);
  assert.ok(v.ok);
  const r = await createFixtureBase(io, v.temp, NO_LEDGER);
  assert.ok(r.ok);
  return { b: r.base, f, calls, io, temp, done: () => removeTemp(temp) };
}

/** wr/attempts/a.txt, sib/keep.txt, junction j -> sib. */
function populate(b: FixtureBase): void {
  for (const d of ['wr', 'wr/attempts', 'sib']) assert.equal(b.mkdir(d).ok, true, d);
  assert.equal(b.createFile('wr/attempts/a.txt', simCreator(exclusiveWrite('a'))).ok, true);
  assert.equal(b.createFile('sib/keep.txt', simCreator(exclusiveWrite('k'))).ok, true);
  assert.equal(b.junction('j', 'sib', (t, l) => sfs.symlinkSync(t, l, 'dir')).ok, true);
}

const below = (b: FixtureBase, rel: string) => (c: Call) => c.path === b.abs(rel) || c.path.startsWith(`${b.abs(rel)}/`);
const mutations = (calls: Call[]) => calls.filter((c) => c.op === 'rmdir' || c.op === 'unlink');
const reasonOf = (r: CleanupResult, rel: string) => r.left.find((l) => l.rel === rel)?.reason ?? '';

test('A-025-01 the boundary first: temp chain and base by lstat, then one probe request for them, before any descendant', async () => {
  const w = await world();
  try {
    populate(w.b);
    const mark = w.calls.length;
    const r = await cleanupBase(w.b, w.io);
    assert.equal(r.complete, true);
    const ops = w.calls.slice(mark);
    const firstDescendant = ops.findIndex((c) => c.path.startsWith(`${w.b.path}/`));
    const boundaryProbe = ops.findIndex((c) => c.op === 'attributes' && c.path === w.b.path);
    assert.ok(boundaryProbe !== -1 && boundaryProbe < firstDescendant, 'the base is confirmed by the probe before anything below it is looked at');
    for (const c of w.b.temp.chain) assert.ok(ops.findIndex((x) => x.op === 'lstat' && x.path === c.path) < firstDescendant, 'every temp ancestor is re-checked first');
    // Each level's probe request comes after its parent level was verified (root to leaf).
    const probeAt = (rel: string) => ops.findIndex((c) => c.op === 'attributes' && c.path === w.b.abs(rel));
    assert.ok(probeAt('wr') < probeAt('wr/attempts') && probeAt('wr/attempts') < probeAt('wr/attempts/a.txt'));
  } finally {
    w.done();
  }
});

test('A-025-01 a replaced base: nothing below it is inspected or removed (no bulk probe of descendants)', async () => {
  const w = await world();
  try {
    populate(w.b);
    const moved = `${w.b.path}-moved`;
    sfs.renameSync(w.b.path, moved);
    sfs.mkdirSync(w.b.path); // a look-alike with the same names
    sfs.mkdirSync(w.b.abs('wr'));
    sfs.mkdirSync(w.b.abs('wr/attempts'));
    sfs.writeFileSync(w.b.abs('wr/attempts/a.txt'), 'not ours');
    const mark = w.calls.length;
    const r = await cleanupBase(w.b, w.io);
    const ops = w.calls.slice(mark);
    assert.equal(r.complete, false);
    assert.deepEqual(mutations(ops), [], 'nothing removed');
    assert.ok(!ops.some((c) => c.path.startsWith(`${w.b.path}/`)), 'no descendant was looked at (lstat, probe, link facts)');
    assert.match(reasonOf(r, ''), /fixture boundary could not be re-established \(the fixture base is not the object verified before/);
    assert.match(reasonOf(r, 'wr/attempts/a.txt'), /not inspected: the fixture boundary could not be re-established/);
    assert.equal(sfs.readFileSync(w.b.abs('wr/attempts/a.txt'), 'utf8'), 'not ours');
    // Put the original back: then everything registered is removed as usual.
    for (const x of ['wr/attempts/a.txt']) sfs.unlinkSync(w.b.abs(x));
    for (const x of ['wr/attempts', 'wr', '']) sfs.rmdirSync(x === '' ? w.b.path : w.b.abs(x));
    sfs.renameSync(moved, w.b.path);
    assert.equal((await cleanupBase(w.b, w.io)).complete, true);
  } finally {
    w.done();
  }
});

test('A-025-01 the temporary folder or the base cannot be confirmed: no descendant inspection', async (t) => {
  for (const [name, mod] of [
    ['temp ancestor access denied', (w: Awaited<ReturnType<typeof world>>) => w.f.lstatError.set(w.b.temp.chain.at(-1)!.path, 'EACCES')],
    ['temp folder access denied', (w: Awaited<ReturnType<typeof world>>) => w.f.lstatError.set(w.b.temp.path, 'EACCES')],
    ['probe evidence unavailable for the base', (w: Awaited<ReturnType<typeof world>>) => w.f.noAttributes.add(w.b.path)],
    ['probe reports the base as a reparse point', (w: Awaited<ReturnType<typeof world>>) => w.f.reparse.add(w.b.path)],
    ['probe evidence unavailable for the temporary folder', (w: Awaited<ReturnType<typeof world>>) => w.f.noAttributes.add(w.b.temp.path)],
  ] as const) {
    await t.test(name, async () => {
      const w = await world();
      try {
        populate(w.b);
        mod(w);
        const mark = w.calls.length;
        const r = await cleanupBase(w.b, w.io);
        const ops = w.calls.slice(mark);
        assert.equal(r.complete, false);
        assert.deepEqual(mutations(ops), []);
        assert.ok(!ops.some((c) => c.path.startsWith(`${w.b.path}/`)), 'no descendant was looked at');
        assert.equal(r.left.length, w.b.registered().length + 1, 'every registered object and the base are reported as left');
      } finally {
        w.f.lstatError.clear();
        w.done();
      }
    });
  }
});

test('A-025-01 an intermediate parent replaced, missing, redirected or denied: nothing beneath it is inspected', async (t) => {
  await t.test('replaced by a look-alike folder with the same child names', async () => {
    const w = await world();
    try {
      populate(w.b);
      sfs.renameSync(w.b.abs('wr'), `${w.b.path}/wr-old`);
      sfs.mkdirSync(w.b.abs('wr'));
      sfs.mkdirSync(w.b.abs('wr/attempts'));
      sfs.writeFileSync(w.b.abs('wr/attempts/a.txt'), 'not ours');
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      const ops = w.calls.slice(mark);
      assert.match(reasonOf(r, 'wr'), /identity changed since creation/);
      assert.match(reasonOf(r, 'wr/attempts'), /not inspected: its parent was not verified/);
      assert.match(reasonOf(r, 'wr/attempts/a.txt'), /not inspected: its parent was not verified/);
      assert.ok(!ops.some(below(w.b, 'wr/attempts')), 'nothing below the replaced parent is looked at');
      assert.ok(r.removed.some((x) => x.rel === 'sib') && r.removed.some((x) => x.rel === 'j'), 'independent registered siblings are still removed');
      assert.equal(sfs.readFileSync(w.b.abs('wr/attempts/a.txt'), 'utf8'), 'not ours');
    } finally {
      w.done();
    }
  });
  await t.test('missing: its registered children are reported gone without being looked for', async () => {
    const w = await world();
    try {
      populate(w.b);
      sfs.unlinkSync(w.b.abs('wr/attempts/a.txt'));
      sfs.rmdirSync(w.b.abs('wr/attempts'));
      sfs.rmdirSync(w.b.abs('wr'));
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      assert.deepEqual(r.vanished.sort(), ['wr', 'wr/attempts', 'wr/attempts/a.txt']);
      assert.ok(!w.calls.slice(mark).some(below(w.b, 'wr/attempts')), 'children of a missing parent are not looked for');
      assert.equal(r.complete, true);
    } finally {
      w.done();
    }
  });
  await t.test('redirected (the probe alone reports a reparse point on the parent)', async () => {
    const w = await world();
    try {
      populate(w.b);
      w.f.reparse.add(w.b.abs('wr'));
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      assert.match(reasonOf(r, 'wr'), /unexpected reparse point/);
      assert.ok(!w.calls.slice(mark).some(below(w.b, 'wr/attempts')));
      assert.deepEqual(mutations(w.calls.slice(mark)).filter(below(w.b, 'wr')), []);
    } finally {
      w.done();
    }
  });
  await t.test('access denied on the parent', async () => {
    const w = await world();
    try {
      populate(w.b);
      w.f.lstatError.set(w.b.abs('wr'), 'EACCES');
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      assert.match(reasonOf(r, 'wr'), /cannot be inspected \(EACCES\)/);
      assert.match(reasonOf(r, 'wr/attempts/a.txt'), /not inspected: its parent was not verified/);
      assert.ok(!w.calls.slice(mark).some(below(w.b, 'wr/attempts')));
    } finally {
      w.f.lstatError.clear();
      w.done();
    }
  });
  await t.test('probe evidence unavailable for the parent', async () => {
    const w = await world();
    try {
      populate(w.b);
      w.f.noAttributes.add(w.b.abs('wr'));
      const mark = w.calls.length;
      const r = await cleanupBase(w.b, w.io);
      assert.match(reasonOf(r, 'wr'), /second detection missing/);
      assert.ok(!w.calls.slice(mark).some(below(w.b, 'wr/attempts')));
    } finally {
      w.done();
    }
  });
});

test('A-025-01 deepest first after safe inspection; each object and its parent re-checked immediately before removal', async () => {
  const w = await world();
  try {
    populate(w.b);
    const target = w.b.abs('wr/attempts/a.txt');
    const ops: Call[] = [];
    let swapped = false;
    const io = {
      ...w.io,
      unlink: (p: string) => {
        ops.push({ op: 'unlink', path: p });
        w.io.unlink(p);
      },
      lstat: (p: string) => {
        // Swap the file right after inspection, before its removal re-check.
        if (!swapped && p === target && w.calls.filter((c) => c.op === 'attributes' && c.path === target).length > 0) {
          swapped = true;
          sfs.unlinkSync(target);
          sfs.writeFileSync(target, 'swapped');
        }
        return w.io.lstat(p);
      },
    };
    const r = await cleanupBase(w.b, io);
    assert.match(reasonOf(r, 'wr/attempts/a.txt'), /changed between inspection and removal/);
    assert.ok(!ops.some((c) => c.path === target), 'the swapped file is not removed');
    assert.equal(sfs.readFileSync(target, 'utf8'), 'swapped');
    assert.match(reasonOf(r, 'wr'), /contains an object that was left/);
  } finally {
    w.done();
  }
});

test('A-025-02 in cleanup: objects not proven created by this run are never inspected for removal or removed', async () => {
  const w = await world();
  try {
    populate(w.b);
    sfs.mkdirSync(w.b.abs('helperout'));
    assert.equal(w.b.registerHelperResult('helperout', 'private', null)?.provenance, 'observed');
    const mark = w.calls.length;
    const r = await cleanupBase(w.b, w.io);
    assert.match(reasonOf(r, 'helperout'), /not removed: not proven created by this run \(observed: the helper gave no usable result/);
    assert.equal(r.left.find((l) => l.rel === 'helperout')?.provenance, 'observed');
    assert.ok(!w.calls.slice(mark).some((c) => c.path === w.b.abs('helperout')), 'not even inspected');
    assert.ok(sfs.existsSync(w.b.abs('helperout')));
  } finally {
    w.done();
  }
});

test('A-025-04 junction removal requires lstat, probe and link facts to agree, the registered target and identity', async (t) => {
  type Case = [string, (w: Awaited<ReturnType<typeof world>>) => void, RegExp | null];
  const cases: Case[] = [
    ['all detections agree, registered target, same identity: removed', () => undefined, null],
    ['lstat: not a link (replaced by a folder)', (w) => {
      sfs.unlinkSync(w.b.abs('j'));
      sfs.mkdirSync(w.b.abs('j'));
    }, /a junction must be a link by lstat/],
    ['probe: no reparse point although lstat reports a link', (w) => w.f.noReparse.add(w.b.abs('j')), /detections disagree/],
    ['probe: evidence missing', (w) => w.f.noAttributes.add(w.b.abs('j')), /second detection missing/],
    ['link facts: missing', (w) => w.f.noLinkFacts.add(w.b.abs('j')), /third detection missing/],
    ['link facts: a symbolic link, not a junction', (w) => w.f.linkType.set(w.b.abs('j'), 'symbolic-link'), /not a junction \(symbolic-link\)/],
    ['link facts: another reparse type', (w) => w.f.linkType.set(w.b.abs('j'), 'other'), /not a junction \(other\)/],
    ['link facts: no link type (inconsistent with lstat and the probe)', (w) => w.f.linkType.set(w.b.abs('j'), 'none'), /not a junction \(none\)/],
    ['target unreadable', (w) => w.f.linkTarget.set(w.b.abs('j'), null), /target could not be read/],
    ['target changed to another registered sibling', (w) => {
      assert.equal(w.b.mkdir('sib2').ok, true);
      sfs.unlinkSync(w.b.abs('j'));
      sfs.symlinkSync(w.b.abs('sib2'), w.b.abs('j'), 'dir');
      w.f.linkTarget.set(w.b.abs('j'), w.b.abs('sib2'));
    }, /identity changed since creation/],
    ['target reported elsewhere (same entry)', (w) => w.f.linkTarget.set(w.b.abs('j'), '/'), /no longer points to its registered sibling/],
    ['identity changed (recreated to the same target)', (w) => {
      sfs.unlinkSync(w.b.abs('j'));
      sfs.symlinkSync(w.b.abs('sib'), w.b.abs('j'), 'dir');
    }, /identity changed since creation/],
  ];
  for (const [name, mod, re] of cases) {
    await t.test(name, async () => {
      const w = await world();
      try {
        populate(w.b);
        mod(w);
        // The historical volume junction is never recreated: every link here points to a sibling inside the base.
        if (sfs.lstatSync(w.b.abs('j')).isSymbolicLink()) assert.ok(sfs.readlinkSync(w.b.abs('j')).startsWith(`${w.b.path}/`));
        const mark = w.calls.length;
        const r = await cleanupBase(w.b, w.io);
        const ops = w.calls.slice(mark);
        assert.ok(!ops.some((c) => c.path.startsWith(`${w.b.abs('j')}/`)), 'nothing inside the junction is ever looked at');
        assert.ok(!ops.some((c) => c.op === 'linkFacts' && c.path !== w.b.abs('j')), 'link facts are read for registered junctions only');
        if (re === null) {
          assert.ok(r.removed.some((x) => x.rel === 'j' && x.op === 'rmdir'));
          assert.equal(r.complete, true);
        } else {
          assert.match(reasonOf(r, 'j'), re);
          assert.ok(!mutations(ops).some((c) => c.path === w.b.abs('j')), 'the junction entry is not removed');
          assert.ok(r.left.some((l) => l.rel === 'j' && l.kind === 'junction'), 'explicit leftover evidence');
        }
      } finally {
        w.done();
      }
    });
  }
});

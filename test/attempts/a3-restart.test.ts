/** Assignment 010B: interruption at every journal boundary, restart, durable eligibility. Cloud evidence only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AttemptRegistry, type WorkdirEvent } from '../../src/m0/attempt-registry.ts';
import { stopAllAttempts } from '../../src/m0/spawn-attempt.ts';
import { sleep, tempDir } from '../m0a/helpers.ts';
import { attemptNames, type Bench, bench, folderOf, kinds, newWorld, restart, run, SKIP, snapshot } from './support.ts';

const inside = (b: Bench): string => b.host(folderOf(b.registry.attempts().at(-1)!.attemptId));

/** Makes the journal unwritable from the given folder entry on, as a crash directly before it would. */
function crashBefore(b: Bench, kind: WorkdirEvent['e']): void {
  const record = b.registry.recordWorkdir.bind(b.registry);
  b.registry.recordWorkdir = (ev) => {
    if (ev.e === kind) throw new Error('simulated crash');
    record(ev);
  };
}

test('AT-30 a crash directly before each folder entry: no reply, no reuse, a truthful restart (RW-L19, RW-L41, RW-L42, RW-L46)', { skip: SKIP }, async (t) => {
  // What the next start does with the folder: 'none' = never made, 'kept' = left as it is, 'removed'.
  const cases: [WorkdirEvent['e'], 'none' | 'kept' | 'removed', string | null, string | null][] = [
    ['workdir-intent', 'none', null, null],
    ['workdir', 'kept', 'C1', null],
    ['workdir-verified', 'kept', 'C1', null],
    ['workdir-integrity', 'kept', 'C4', 'unresolved'],
    ['workdir-cleanup', 'removed', null, null],
    ['workdir-removed', 'removed', null, null],
    ['workdir-final', 'removed', null, null],
    ['eligibility', 'removed', null, null],
  ];
  for (const [kind, then, cls, unresolved] of cases) {
    await t.test(kind, async () => {
      const b = await bench('crash');
      crashBefore(b, kind);
      await assert.rejects(run(b), /simulated crash/, 'the caller gets no result, so no reply');
      const blocked = await run(b);
      assert.notEqual(blocked.outcome, 'success', 'this process launches nothing more');
      assert.equal(blocked.dispatched, false);
      const before = attemptNames(b);

      const s = await restart(b);
      const a = s.registry.attempts()[0]!;
      const report = await s.folders.startup();
      const w = s.registry.getAttempt(a.attemptId)!.workdir;
      assert.equal(s.registry.integrity().status, 'ok');
      assert.equal(s.registry.unresolved().length > 0, unresolved !== null);
      if (then === 'none') {
        assert.deepEqual([w, before], [null, []]);
      } else {
        assert.deepEqual(w!.eligibility, { eligible: false, reason: 'final-evidence-missing' });
        assert.equal(report.withheld, 1);
        assert.deepEqual(attemptNames(b), then === 'kept' ? before : []);
        assert.deepEqual(report.kept.map((k) => k.class), cls === null ? [] : [cls]);
        assert.equal(then === 'removed', w!.removed);
      }
      assert.equal(s.registry.getRun(b.runId)!.attemptsReserved, 1, 'the attempt stays counted');
      if (unresolved !== null) assert.equal((await run(s)).outcome, 'blocked_unresolved_work');
      else {
        const next = await run(s);
        assert.equal(next.outcome, 'success', next.diagnostics.reasons.join());
        assert.notEqual(next.attemptId, a.attemptId, 'a new attempt never takes the old folder');
      }
      // A second restart finds nothing new to decide.
      const again = await restart(s);
      assert.equal((await again.folders.startup()).withheld, 0);
    });
  }
});

test('AT-31 a crash while the provider runs: the folder is kept untouched until a person accounts for the processes', { skip: SKIP }, async () => {
  const b = await bench('running');
  const p = run(b, { scenario: 'slow' });
  while (b.registry.attempts()[0]?.containment == null) await sleep(50);
  fs.writeFileSync(path.join(inside(b), 'partial.txt'), 'partial');
  const s = await restart(b, snapshot(b));
  const report = await s.folders.startup();
  const id = s.registry.attempts()[0]!.attemptId;
  assert.deepEqual(report.kept, [{ attemptId: id, class: 'C4', reason: 'settlement-evidence-missing', blocks: false }]);
  assert.deepEqual(s.calls, [], 'nothing created or removed');
  assert.deepEqual(fs.readdirSync(inside(b)).sort(), ['partial.txt', 'tmp']);
  assert.equal((await run(s)).outcome, 'blocked_unresolved_work');
  assert.deepEqual(await s.folders.acknowledge(id, 'x'), { ok: false, reason: 'processes-unresolved' });
  await stopAllAttempts();
  await p;
  // Accounting for the processes never releases or removes the folder by itself.
  s.registry.acknowledgeUnresolved(id, 'checked by hand');
  fs.mkdirSync(inside(b), { recursive: true });
  const again = await restart(s);
  const r2 = await again.folders.startup();
  assert.deepEqual([r2.removed, r2.kept.map((k) => k.class), r2.blocker], [0, ['C4'], null]);
  assert.ok(fs.existsSync(inside(b)));
});

test('AT-32 a crash in the middle of the removal: the next start proves everything again and finishes it (RW-L42)', { skip: SKIP }, async () => {
  const b = await bench('mid');
  let copy = '';
  const unlink = b.io.unlink;
  b.io.unlink = (p) => {
    if (b.calls.some((c) => c.startsWith('unlink'))) {
      copy ||= snapshot(b);
      throw Object.assign(new Error('x'), { code: 'EBUSY' });
    }
    unlink(p);
  };
  await run(b);
  const s = await restart(b, copy);
  const report = await s.folders.startup();
  assert.deepEqual([report.removed, report.withheld, report.blocker], [1, 1, null]);
  assert.deepEqual(attemptNames(b), []);
  assert.deepEqual(s.registry.attempts()[0]!.workdir!.eligibility, { eligible: false, reason: 'final-evidence-missing' });
});

test('AT-33 leftovers of finished attempts: retried once per start; the reply decision never changes (RW-L20, RW-L48)', { skip: SKIP }, async (t) => {
  const leftover = async (code = 'EBUSY'): Promise<{ b: Bench; id: string }> => {
    const b = await bench('left');
    b.io.unlink = () => {
      throw Object.assign(new Error('x'), { code });
    };
    const r = await run(b);
    assert.deepEqual([r.accepted, r.workdir!.removed], [true, false]);
    return { b, id: r.attemptId! };
  };
  await t.test('the lock is gone: removed', async () => {
    const { b, id } = await leftover();
    const s = await restart(b);
    assert.deepEqual([(await s.folders.startup()).removed, attemptNames(b)], [1, []]);
    assert.equal(s.registry.getAttempt(id)!.workdir!.eligibility!.eligible, true);
    assert.equal(s.registry.getAttempt(id)!.workdir!.final!.class, 'A1');
  });
  await t.test('still locked: kept, not blocking', async () => {
    const { b } = await leftover();
    const s = await restart(b);
    s.io.unlink = b.io.unlink;
    const r = await s.folders.startup();
    assert.deepEqual([r.removed, r.blocker, r.kept.map((k) => k.class)], [0, null, ['A1']]);
  });
  await t.test('replaced meanwhile: quarantined, launches stop, the earlier decision stays', async () => {
    const { b, id } = await leftover();
    const dir = b.host(folderOf(id));
    fs.renameSync(dir, path.join(b.x.w.root, 'moved'));
    fs.mkdirSync(dir);
    const s = await restart(b);
    const r = await s.folders.startup();
    assert.deepEqual([r.removed, r.blocker], [0, 'kept-folder-b1']);
    assert.ok(fs.existsSync(dir));
    assert.equal(s.registry.getAttempt(id)!.workdir!.eligibility!.eligible, true);
    assert.deepEqual(kinds(b.journal, id).at(-1), 'workdir-quarantined');
  });
  await t.test('gone although Boardroom never removed it: reported and blocking', async () => {
    const { b, id } = await leftover();
    // Before any removal began: replay without the removal entries.
    const lines = fs.readFileSync(b.journal, 'utf8').split('\n').filter((l) => l !== '' && !l.includes('"workdir-cleanup'));
    const copy = path.join(tempDir('edited'), 'attempts.jsonl');
    fs.writeFileSync(copy, `${lines.join('\n')}\n`);
    fs.renameSync(b.host(folderOf(id)), path.join(b.x.w.root, 'moved'));
    const s = await restart(b, copy);
    assert.equal((await s.folders.startup()).blocker, 'kept-folder-b1');
  });
  await t.test('read-only: never tried again', async () => {
    const b = await bench('left-ro');
    b.answers.set('note.txt', { attributes: 0x21 });
    assert.equal((await run(b)).workdir!.class, 'A2');
    const s = await restart(b);
    const r = await s.folders.startup();
    assert.deepEqual([s.calls, r.kept.map((k) => k.class), r.blocker], [[], ['A2'], null]);
  });
});

test('AT-34 entries no journal accounts for are counted, never named, touched or adopted (RW-L22)', { skip: SKIP }, async () => {
  const x = await newWorld('at-foreign');
  const at = x.drive.hostOf('C:\\BoardroomRuntime\\attempts');
  for (const n of ['a-11111111-1111-4111-8111-111111111111', 'stranger']) fs.mkdirSync(path.join(at, n));
  const b = await bench('foreign', { x, start: false });
  const r = await b.folders.startup();
  assert.deepEqual([r.blocker, r.foreignEntries, r.kept], ['foreign-entry', 2, []]);
  assert.doesNotMatch(JSON.stringify(r), /stranger|1111/);
  assert.equal((await run(b)).outcome, 'blocked_isolation');
  assert.deepEqual([b.calls, fs.readdirSync(at).length], [[], 2]);
});

test('AT-35 an unreliable journal or work root: the start-up pass changes nothing', { skip: SKIP }, async () => {
  const b = await bench('bad');
  b.io.unlink = () => {
    throw Object.assign(new Error('x'), { code: 'EBUSY' });
  };
  await run(b);
  const torn = snapshot(b);
  fs.appendFileSync(torn, '{"e":"workdir-rem');
  const s = await restart(b, torn);
  assert.deepEqual([(await s.folders.startup()).blocker, s.calls], ['attempt-journal-unreliable', []]);
  const u = await restart(b);
  u.presence.value = { kind: 'error', code: 'x' } as typeof u.presence.value;
  assert.match((await u.folders.startup()).blocker!, /^work-root-/);
  assert.deepEqual(u.calls, []);
  assert.equal((await run(u)).diagnostics.reasons[0], 'startup-pass-needed');
  u.presence.value = { kind: 'none' };
  assert.equal((await u.folders.startup()).removed, 1, 'it may run again after it could not run');
});

test('AT-36 folder entries out of order or malformed are refused, and corrupt on replay; old journals stay valid (RW-L25)', async () => {
  const file = path.join(tempDir('order'), 'j.jsonl');
  const reg = new AttemptRegistry({ journalPath: file });
  reg.createRun('r', 2);
  const res = reg.reserve('r', 't');
  assert.ok(res.ok);
  const attemptId = res.attemptId;
  const identity = { volumeSerial: '1', fileId: '2', creationTime: '3' };
  const bad = (ev: WorkdirEvent): void => assert.throws(() => reg.recordWorkdir(ev), /out of order|invalid|without/);
  bad({ e: 'workdir', attemptId, identity });
  reg.recordWorkdir({ e: 'workdir-intent', attemptId, rootId: 'root' });
  bad({ e: 'workdir-intent', attemptId, rootId: 'root' });
  bad({ e: 'workdir-verified', attemptId });
  bad({ e: 'workdir', attemptId, identity: { ...identity, fileId: 'C:\\x' } });
  reg.recordWorkdir({ e: 'workdir', attemptId, identity });
  bad({ e: 'workdir-integrity', attemptId, verdict: 'verified', class: 'none', reason: 'complete', files: 0, folders: 0, links: 0 });
  bad({ e: 'workdir-quarantined', attemptId, class: 'B1', reason: 'A name with spaces' });
  reg.recordWorkdir({ e: 'workdir-verified', attemptId });
  bad({ e: 'eligibility', attemptId, eligible: true, reason: 'verified' });
  reg.close(attemptId, 'cancelled');
  bad({ e: 'workdir-cleanup', attemptId });
  reg.recordWorkdir({ e: 'workdir-integrity', attemptId, verdict: 'verified', class: 'none', reason: 'complete', files: 0, folders: 0, links: 0 });
  bad({ e: 'workdir-removed', attemptId, entriesRemoved: 0 });
  bad({ e: 'eligibility', attemptId, eligible: true, reason: 'verified' });
  reg.recordWorkdir({ e: 'eligibility', attemptId, eligible: false, reason: 'no-accepted-reply' });
  bad({ e: 'eligibility', attemptId, eligible: false, reason: 'again' });
  assert.equal(AttemptRegistry.recover(file).registry.integrity().status, 'ok');
  fs.appendFileSync(file, `${JSON.stringify({ e: 'eligibility', attemptId, eligible: true, reason: 'verified' })}\n`);
  const again = AttemptRegistry.recover(file).registry;
  assert.equal(again.integrity().status, 'corrupt');
  assert.equal(again.getAttempt(attemptId)!.workdir!.eligibility!.eligible, false);
});

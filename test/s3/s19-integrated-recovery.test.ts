/**
 * S19: recovery states, consistency and contention through the integrated
 * paths (Assignment 005B.3D; S3-L05, S3-L23, S3-L28, S3-L45, S3-L46,
 * S3-L51; proposal sections 7, 19, 22 to 25). EC-2 only: the simulated
 * C:\ and access lists are emulated, the writer is the real orchestrator
 * with the S3.3 ports, and every verdict is the production readiness
 * path's (no synthetic evidence). Nothing here proves anything about
 * Windows, NTFS or the named pipe.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Checkpoint } from '../../src/workroot/creation.ts';
import { SID, WORK_ROOT } from '../readiness/helpers.ts';
import { readiness, world, type World } from './support/integration-world.ts';

class Crash extends Error {}

/** Runs a transaction that crashes at one checkpoint (the process "dies" there; the lock is released). */
async function crashAt(x: World, at: Checkpoint): Promise<void> {
  x.ports.checkpoint = (n) => {
    if (n === at) throw new Crash(at);
  };
  await assert.rejects(x.run(), Crash);
  delete x.ports.checkpoint;
}

const markerHost = (x: World): string => path.join(x.drive.hostOf(WORK_ROOT), 'boardroom-work-root.json');

test('every recovery state through the integrated readiness path (section 7 table)', async (t) => {
  await t.test('R1: no journal, absent root -> ABSENT (S2 behaviour)', async () => {
    const x = world('s19-r1');
    const a = await readiness(x);
    assert.equal(a.environment.workRoot.status, 'ABSENT');
    assert.equal(a.environment.workRootJournal.recovery?.r, 'R1');
  });
  await t.test('R2: trusted journal for another path, existing folder -> EXISTS_NOT_OWNED, marker never read', async () => {
    const other = world('s19-r2', { workRoot: 'C:\\OtherRoot' });
    assert.equal((await other.run()).outcome, 'ready');
    fs.mkdirSync(other.drive.hostOf(WORK_ROOT));
    fs.writeFileSync(path.join(other.drive.hostOf(WORK_ROOT), 'boardroom-work-root.json'), '{}');
    const a = await readiness(other);
    assert.equal(a.environment.workRootJournal.trust, 'TRUSTED');
    assert.equal(a.environment.workRootJournal.recovery?.r, 'R2');
    assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
    assert.equal(a.environment.workRoot.marker.state, 'present-not-read');
  });
  await t.test('R3a: crash after the created record -> INCOMPLETE, verification unknown', async () => {
    const x = world('s19-r3a');
    await crashAt(x, 'after-created');
    const a = await readiness(x);
    assert.equal(a.environment.workRoot.status, 'INCOMPLETE');
    assert.deepEqual([a.environment.workRootJournal.recovery?.r, a.environment.workRootJournal.recovery?.finding], ['R3a', 'verification-unknown']);
    assert.equal(a.environment.workRoot.ownershipEvidence, 'journal');
  });
  await t.test('R3b (D5): crash after the verified record -> INCOMPLETE, resume C5; resumed writer completes; then OK', async () => {
    const x = world('s19-r3b');
    await crashAt(x, 'after-verified');
    const a = await readiness(x);
    assert.equal(a.environment.workRoot.status, 'INCOMPLETE');
    assert.deepEqual([a.environment.workRootJournal.recovery?.r, a.environment.workRootJournal.recovery?.continuation], ['R3b', 'resume-c5']);
    const r = await x.run();
    assert.equal(r.operation, 'resume-c5');
    assert.equal(r.outcome, 'ready');
    assert.equal((await readiness(x)).environment.workRoot.status, 'OK');
  });
  await t.test('interrupted resumed C5 (D6): marker written, record missing -> INCOMPLETE marker-not-journaled; never resumed again', async () => {
    const x = world('s19-c5');
    await crashAt(x, 'after-verified');
    await crashAt(x, 'after-marker-write');
    const a = await readiness(x);
    assert.equal(a.environment.workRoot.status, 'INCOMPLETE');
    assert.deepEqual([a.environment.workRootJournal.recovery?.d, a.environment.workRootJournal.recovery?.finding], ['D6', 'marker-not-journaled']);
    const r = await x.run();
    assert.equal(r.outcome, 'refused');
    assert.equal(r.refusal, 'not-continuable');
  });
  await t.test('R4 (D10) and interrupted resumed C6 (D11)', async () => {
    const x = world('s19-r4');
    await crashAt(x, 'after-marker');
    let a = await readiness(x);
    assert.deepEqual([a.environment.workRoot.status, a.environment.workRootJournal.recovery?.r, a.environment.workRootJournal.recovery?.continuation], ['INCOMPLETE', 'R4', 'resume-c6']);
    await crashAt(x, 'after-attempts');
    a = await readiness(x);
    assert.deepEqual([a.environment.workRoot.status, a.environment.workRootJournal.recovery?.d, a.environment.workRootJournal.recovery?.finding], ['INCOMPLETE', 'D11', 'attempts-not-journaled']);
  });
  await t.test('R5: unexpected entry, identity differs, marker differs -> INVALID', async () => {
    const x = world('s19-r5');
    assert.equal((await x.run()).outcome, 'ready');
    fs.writeFileSync(path.join(x.drive.hostOf(WORK_ROOT), 'notes.txt'), 'x');
    let a = await readiness(x);
    assert.deepEqual([a.environment.workRoot.status, a.environment.workRootJournal.recovery?.finding], ['INVALID', 'unexpected-entry']);
    fs.renameSync(path.join(x.drive.hostOf(WORK_ROOT), 'notes.txt'), path.join(x.w.root, 'notes.txt'));
    assert.equal((await readiness(x)).environment.workRoot.status, 'OK');
    fs.renameSync(x.drive.hostOf(WORK_ROOT), path.join(x.w.root, 'moved-root'));
    fs.mkdirSync(x.drive.hostOf(WORK_ROOT));
    a = await readiness(x);
    assert.deepEqual([a.environment.workRoot.status, a.environment.workRootJournal.recovery?.finding], ['INVALID', 'identity-differs']);
    assert.equal(a.environment.workRoot.marker.state, 'absent');
  });
  await t.test('R6: complete and verified now -> OK with journal evidence', async () => {
    const x = world('s19-r6');
    assert.equal((await x.run()).outcome, 'ready');
    const a = await readiness(x);
    assert.equal(a.environment.workRoot.status, 'OK');
    assert.equal(a.environment.workRootJournal.recovery?.r, 'R6');
  });
  await t.test('R7: journaled root missing -> ABSENT with its finding; never re-created', async () => {
    const x = world('s19-r7');
    assert.equal((await x.run()).outcome, 'ready');
    fs.renameSync(x.drive.hostOf(WORK_ROOT), path.join(x.w.root, 'moved-root'));
    const a = await readiness(x);
    assert.deepEqual([a.environment.workRoot.status, a.environment.workRootJournal.recovery?.r, a.environment.workRootJournal.recovery?.finding], ['ABSENT', 'R7', 'journaled-root-missing']);
    const r = await x.run();
    assert.equal(r.outcome, 'refused');
    assert.equal(x.spawned.count, 1, 'no second creation');
  });
  await t.test('R8: a record whose digest no longer matches -> CORRUPT; existing folder EXISTS_NOT_OWNED', async () => {
    const x = world('s19-r8');
    assert.equal((await x.run()).outcome, 'ready');
    // Change one character inside the first record's digest: a complete, terminated line that fails its digest.
    const lines = fs.readFileSync(x.loc.file, 'utf8').split('\n');
    lines[0] = lines[0]!.replace(/"digest":"([0-9a-f]{63})([0-9a-f])"/, (_m, a: string, b: string) => `"digest":"${a}${b === '0' ? '1' : '0'}"`);
    fs.writeFileSync(x.loc.file, lines.join('\n'));
    const a = await readiness(x);
    assert.equal(a.environment.workRootJournal.trust, 'CORRUPT');
    assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
    assert.equal(a.environment.workRoot.ownershipEvidence, 'none');
  });
  await t.test('R8 (foreign user): a journal written for another account gives no evidence', async () => {
    const x = world('s19-foreign');
    assert.equal((await x.run()).outcome, 'ready');
    const a = await readiness(x, {}, { token: { userSid: SID.otherUser, groupSids: [], elevated: false } });
    assert.notEqual(a.environment.workRoot.status, 'OK');
    assert.equal(a.environment.workRoot.ownershipEvidence, 'none');
  });
  await t.test('NO_EVIDENCE: contract J fails on the state folder -> journal UNTRUSTED, S2 verdict kept', async () => {
    const x = world('s19-untrusted');
    assert.equal((await x.run()).outcome, 'ready');
    const a = await readiness(x, {}, { paths: { [x.loc.stateDir]: { sddl: `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;${SID.user})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICI;0x1200a9;;;BU)` } } });
    assert.equal(a.environment.workRootJournal.chain.status, 'FAILS');
    assert.equal(a.environment.workRootJournal.trust, 'UNTRUSTED');
    assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
  });
  await t.test('UNCERTAIN: the state folder cannot be read (access denied) -> journal UNCERTAIN; existing root UNCERTAIN', async () => {
    const x = world('s19-denied');
    assert.equal((await x.run()).outcome, 'ready');
    const a = await readiness(x, {}, { paths: { [x.loc.stateDir]: { attributes: null, sddl: null, error: 'attributes-unavailable' } } });
    assert.equal(a.environment.workRootJournal.chain.status, 'UNCERTAIN');
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
  });
});

test('S3-L23: marker rootId, digest or identity differing from the journal -> R5 INVALID', async (t) => {
  for (const [name, change] of [
    ['rootId', (p: string) => fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/"rootId":"[0-9a-f-]+"/, '"rootId":"11111111-2222-4333-8444-555555555555"'))],
    ['digest', (p: string) => fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('Do not edit', 'Do not change'))],
    [
      'identity',
      (p: string) => {
        const text = fs.readFileSync(p);
        fs.renameSync(p, `${p}.moved-out`);
        fs.renameSync(`${p}.moved-out`, path.join(path.dirname(path.dirname(path.dirname(p))), 'marker-moved'));
        fs.writeFileSync(p, text);
      },
    ],
  ] as const) {
    await t.test(name, async () => {
      const x = world(`s19-l23-${name}`);
      assert.equal((await x.run()).outcome, 'ready');
      change(markerHost(x));
      const a = await readiness(x);
      assert.equal(a.environment.workRoot.status, 'INVALID', a.environment.workRoot.reason);
      assert.equal(a.environment.workRootJournal.recovery?.r, 'R5');
    });
  }
});

test('S3-L28: elevated token in readiness with a TRUSTED journal and a perfect root -> UNCERTAIN, never OK (I-2)', async () => {
  const x = world('s19-l28');
  assert.equal((await x.run()).outcome, 'ready');
  const a = await readiness(x, {}, { token: { userSid: SID.user, groupSids: [], elevated: true } });
  assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
  assert.notEqual(a.environment.workRoot.ownershipEvidence, 'journal');
});

test('S3-L51: a valid prefix followed by a damaged tail: no path OK; existing EXISTS_NOT_OWNED; absent ABSENT', async () => {
  const x = world('s19-l51');
  assert.equal((await x.run()).outcome, 'ready');
  fs.appendFileSync(x.loc.file, '{"kind":"workroot-int');
  const a = await readiness(x);
  assert.equal(a.environment.workRootJournal.trust, 'TAIL_UNRESOLVED');
  assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
  assert.equal(a.environment.workRootJournal.recovery?.finding, 'journal-tail-unresolved');
  assert.match(a.environment.workRootJournal.nextAction, /left it exactly as it is/);
  const b = await readiness(x, { workRootOverride: 'C:\\NotYetCreated' });
  assert.equal(b.environment.workRoot.status, 'ABSENT');
  // The writer refuses every write while the tail is unresolved; nothing is truncated or repaired.
  const size = fs.statSync(x.loc.file).size;
  const y = await x.run();
  assert.equal(y.refusal, 'journal-tail-unresolved');
  assert.equal(fs.statSync(x.loc.file).size, size);
});

test('S3-L45: readiness during each step of a transaction and across an entire transaction (G1 to G6)', async (t) => {
  await t.test('writer active at every checkpoint -> UNCERTAIN (writer-active), never OK', async () => {
    const x = world('s19-l45-active');
    const seen: string[] = [];
    x.ports.checkpoint = async (n) => {
      const a = await readiness(x, { journalWriterPresence: async () => ({ kind: 'active' }) });
      seen.push(`${n}:${a.environment.workRoot.status}:${a.environment.workRootJournal.view.reason}`);
    };
    assert.equal((await x.run()).outcome, 'ready');
    assert.ok(seen.length >= 10);
    for (const s of seen) assert.match(s, /:UNCERTAIN:writer-active$/, s);
  });
  await t.test('no writer seen, but the journal changes at every step -> never OK from a mixed observation', async () => {
    const x = world('s19-l45-mixed');
    const seen: string[] = [];
    x.ports.checkpoint = async (n) => {
      const a = await readiness(x);
      seen.push(`${n}:${a.environment.workRoot.status}`);
    };
    assert.equal((await x.run()).outcome, 'ready');
    for (const s of seen) if (!s.startsWith('after-ready:')) assert.doesNotMatch(s, /:OK$/, `${s}: OK only once the ready record is flushed`);
  });
  await t.test('an entire transaction between G1 and G5: the generation differs at G6 -> one repeat; never OK from objects the probe snapshot did not see', async () => {
    const x = world('s19-l45-span');
    let calls = 0;
    const a = await readiness(x, {
      journalWriterPresence: async () => {
        calls++;
        if (calls === 2) assert.equal((await x.run()).outcome, 'ready'); // between G1 and G5 of round 1
        return { kind: 'none' };
      },
    });
    // Round 2 is consistent, but the single probe snapshot predates the new folders: Node and the probe
    // disagree, so nothing created during the inspection is verified (fail closed; record section 8).
    assert.equal(a.environment.workRootJournal.view.rounds, 2);
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
    assert.equal(a.environment.workRootJournal.chain.status, 'UNCERTAIN');
  });
  await t.test('the journal changes in both rounds -> UNCERTAIN (journal-changed-during-inspection)', async () => {
    const x = world('s19-l45-twice');
    assert.equal((await x.run()).outcome, 'ready');
    let calls = 0;
    const a = await readiness(x, {
      journalWriterPresence: async () => {
        calls++;
        if (calls % 2 === 0) fs.utimesSync(x.loc.file, new Date(), new Date(Date.now() + calls * 1000)); // metadata change only
        return { kind: 'none' };
      },
    });
    assert.equal(a.environment.workRoot.status, 'UNCERTAIN');
    assert.equal(a.environment.workRootJournal.view.reason, 'journal-changed-during-inspection');
  });
  await t.test('an unexpected synchronization error -> UNCERTAIN', async () => {
    const x = world('s19-l45-sync');
    assert.equal((await x.run()).outcome, 'ready');
    const a = await readiness(x, { journalWriterPresence: async () => ({ kind: 'error', code: 'EPERM' }) });
    assert.deepEqual([a.environment.workRoot.status, a.environment.workRootJournal.view.reason], ['UNCERTAIN', 'synchronization-error']);
  });
});

test('S3-L05 S3-L46: two writers race on one path with no journal folders: one creation, one journal, no interleaving', async () => {
  const a = world('s19-race');
  const b = world('s19-race', { shareWith: a, rootId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d' });
  const [ra, rb] = await Promise.all([a.run(), b.run()]);
  const outcomes = [ra, rb].map((r) => r.outcome).sort();
  assert.ok(['already-ready,ready', 'ready,refused'].includes(outcomes.join(',')), JSON.stringify([ra, rb].map((r) => [r.outcome, r.refusal])));
  for (const r of [ra, rb]) if (r.outcome === 'refused') assert.ok(['writer-busy', 'not-continuable'].includes(r.refusal!), r.refusal!);
  assert.equal(a.spawned.count + b.spawned.count, 1, 'one helper start');
  const lines = fs.readFileSync(a.loc.file, 'utf8').split('\n').filter((l) => l.length > 0);
  assert.equal(lines.filter((l) => l.includes('"workroot-created"')).length, 1);
  assert.equal(fs.readdirSync(a.loc.stateDir).length, 1, 'one journal file');
  const ra2 = await readiness(a);
  assert.equal(ra2.environment.workRootJournal.trust, 'TRUSTED');
  assert.equal(ra2.environment.workRoot.status, 'OK');
});

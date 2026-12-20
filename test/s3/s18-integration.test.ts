/**
 * S18: S3.3 integration end to end (Assignment 005B.3D; S3-L01 and the
 * integrated forms of A-022-03, A-023-01 and the F-3C contract A rule).
 * EC-2 only.
 *
 * The S3.1 orchestrator runs with the real S3.3 ports: the file journal
 * store at a fixture %LOCALAPPDATA%, contract J from the emulated probe,
 * the S2 validator for every observation, and the S3.2 production wrapper
 * whose process start is pointed at a simulated helper (the committed
 * production binary is hashed, never run). Windows observations are
 * emulated: a simulated C:\ inside the fixture, synthetic access lists and
 * token. Then the production readiness path recognizes the work root from
 * the journal alone. Nothing here proves anything about Windows or NTFS.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SDDL_A, SID, WORK_ROOT } from '../readiness/helpers.ts';
import { readiness, ROOT_ID, world } from './support/integration-world.ts';

test('S3-L01: creation through the integrated ports, then journal-derived OK in production readiness', async () => {
  const x = world('s18-e2e');
  // Before: S2 behaviour, the journal is absent and the work root ABSENT.
  const before = await readiness(x);
  assert.equal(before.environment.workRoot.status, 'ABSENT');
  assert.equal(before.environment.workRootJournal.trust, 'ABSENT');
  const r = await x.run();
  assert.equal(r.outcome, 'ready', JSON.stringify({ refusal: r.refusal, detail: r.refusalDetail, stop: r.stop }));
  assert.equal(r.operation, 'new-creation');
  assert.equal(x.spawned.count, 1, 'one helper start');
  assert.deepEqual(r.appended.map((a) => a.kind), ['workroot-intent', 'workroot-helper', 'workroot-created', 'workroot-verified', 'workroot-marker', 'workroot-ready']);
  assert.ok(r.appended.every((a) => a.written === true && a.flushed === true));
  assert.ok(fs.existsSync(path.join(x.drive.hostOf(WORK_ROOT), 'attempts')));
  // After: the production readiness path (no synthetic evidence) recognizes it from the journal.
  const a = await readiness(x);
  const wr = a.environment.workRoot;
  assert.equal(wr.status, 'OK', wr.reason);
  assert.equal(wr.ownershipEvidence, 'journal');
  assert.equal(wr.marker.state, 'valid');
  const j = a.environment.workRootJournal;
  assert.equal(j.trust, 'TRUSTED');
  assert.equal(j.chain.status, 'HOLDS');
  assert.equal(j.recordCount, 6);
  assert.equal(j.rootIdPrefix, ROOT_ID.replace(/-/g, '').slice(0, 8));
  assert.equal(j.recovery?.r, 'R6');
  assert.equal(j.view.reason, 'consistent');
  // Work-root OK alone authorizes nothing (S3-L38 boundary).
  for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
  // A second transaction on the same path: already ready, nothing started or written.
  const again = await x.run();
  assert.equal(again.outcome, 'already-ready');
  assert.equal(x.spawned.count, 1);
  assert.deepEqual(again.appended, []);
});

test('A-023-01 integrated: the helper refuses when the authorized chain differs from the one it pins (A-023-01, integrated)', async () => {
  // The simulated helper pins another folder's identity as C:\ (as if C:\ were replaced after C0).
  const x = world('s18-chain', {
    helperChain: (w) => {
      const other = path.join(w.root, 'other-drive-root');
      fs.mkdirSync(other);
      return [other];
    },
  });
  const r = await x.run();
  assert.equal(r.outcome, 'stopped', JSON.stringify(r));
  assert.equal(r.stop?.cause, 'helper-refused');
  assert.equal(x.spawned.count, 1);
  assert.equal(fs.existsSync(x.drive.hostOf(WORK_ROOT)), false, 'nothing created');
  const a = await readiness(x);
  assert.equal(a.environment.workRoot.status, 'ABSENT', a.environment.workRoot.reason);
  assert.equal(a.environment.workRootJournal.trust, 'TRUSTED');
  assert.equal(a.environment.workRootJournal.recovery?.finding, 'interrupted-or-refused-attempt');
});

test('integrated T6: a folder that exists before creation is never adopted; the helper never starts', async () => {
  const x = world('s18-exists');
  fs.mkdirSync(x.drive.hostOf(WORK_ROOT));
  const r = await x.run();
  assert.equal(r.outcome, 'refused');
  assert.equal(r.refusal, 'not-continuable', 'the fresh replay (T6) classifies an unjournaled folder as R2 before C0 is reached');
  assert.equal(r.classification?.status, 'EXISTS_NOT_OWNED');
  assert.equal(x.spawned.count, 0, 'the helper never starts');
  const a = await readiness(x);
  assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
  assert.equal(a.environment.workRoot.ownershipEvidence, 'none');
});

test('A-022-03 integrated: an elevated token is refused before any journal mutation', async () => {
  const x = world('s18-elevated', { security: { token: { userSid: SID.user, groupSids: [], elevated: true } } });
  const r = await x.run();
  assert.equal(r.outcome, 'refused');
  assert.equal(r.refusal, 'session-token-elevated');
  assert.equal(fs.existsSync(x.loc.stateDir), false, 'no journal folder was created');
  assert.equal(x.spawned.count, 0);
});

test('F-3C integrated: a created result whose descriptor is not contract A is a protocol violation; nothing is journaled as created and readiness is never OK', async () => {
  const x = world('s18-contract', { helperSddl: SDDL_A.replace('D:PAI', 'D:AI') });
  const r = await x.run();
  assert.equal(r.outcome, 'stopped', JSON.stringify(r));
  assert.equal(r.stop?.cause, 'helper-protocol');
  assert.deepEqual(r.appended.map((a) => a.kind), ['workroot-intent', 'workroot-helper']);
  const a = await readiness(x);
  // Readiness never queries processes: the helper is not shown to have ended, so the creation stays unresolved.
  assert.equal(a.environment.workRootJournal.recovery?.finding, 'creation-unresolved');
  assert.equal(a.environment.workRoot.status, 'EXISTS_NOT_OWNED');
  assert.equal(a.environment.workRoot.ownershipEvidence, 'none');
});

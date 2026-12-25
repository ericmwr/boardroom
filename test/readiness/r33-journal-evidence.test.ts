/**
 * R33: readiness with the work-root journal (Assignment 005B.3D, S3.3;
 * S3-L03, S3-L19, S3-L30, S3-L32, S3-L33, S3-L34, S3-L67; proposal
 * section 10; A-019-01 to A-019-03). Confined fixtures only: the journal
 * lives in the fixture's %LOCALAPPDATA%, the work root on the simulated
 * drive, access lists come from the emulated probe. Every verdict is the
 * production readiness path's (no synthetic evidence).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { assessReadiness, workRootActions } from '../../src/readiness/assess.ts';
import { FakeLockRegistry } from '../../src/workroot/writer-lock.ts';
import { operatorMessage, type Classification, type Finding } from '../../src/workroot/replay.ts';
import { readinessSelfCheck } from '../../tools/readiness/report.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { readiness, readinessOptions, ROOT_ID, world } from '../s3/support/integration-world.ts';
import { ANTHROPIC_VALID, bindDrive, buildWorkRoot, fakeOpts, installFakeClaudeNpm, mockProbe, REPARSE, SDDL_A, SDDL_B, SID, securityFixture, syntheticEvidence, tempDir, withFsRecorder, WORK_ROOT } from './helpers.ts';

/** Records every file-system call that could change anything (the calls still happen). */
async function withWriteSpy<T>(fn: () => Promise<T>): Promise<{ result: T; writes: string[] }> {
  const writes: string[] = [];
  const f = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  const names = ['mkdirSync', 'writeFileSync', 'appendFileSync', 'writeSync', 'renameSync', 'rmSync', 'rmdirSync', 'unlinkSync', 'chmodSync', 'symlinkSync', 'copyFileSync', 'truncateSync', 'ftruncateSync', 'utimesSync', 'fsyncSync'];
  const saved = new Map<string, (...a: unknown[]) => unknown>();
  for (const n of names) {
    saved.set(n, f[n]!);
    f[n] = (...a: unknown[]) => {
      writes.push(`${n} ${String(a[0])}`);
      return saved.get(n)!(...a);
    };
  }
  const open = f.openSync!;
  f.openSync = (...a: unknown[]) => {
    const flags = a[1];
    if (flags !== undefined && flags !== 'r' && (typeof flags !== 'number' || (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_TRUNC)) !== 0)) writes.push(`openSync-write ${String(a[0])}`);
    return open(...a);
  };
  try {
    return { result: await fn(), writes };
  } finally {
    for (const [n, v] of saved) f[n] = v;
    f.openSync = open;
  }
}

test('S3-L19: journal absent: behaviour identical to S2 (no evidence)', async () => {
  for (const shape of ['absent', 'empty', 'marked', 'foreign'] as const) {
    const x = world(`r33-l19-${shape}`);
    if (shape !== 'absent') buildWorkRoot(x.drive, WORK_ROOT, shape === 'empty' ? { marker: null, attempts: false } : {});
    if (shape === 'foreign') fs.writeFileSync(path.join(x.drive.hostOf(WORK_ROOT), 'notes.txt'), 'x');
    const withJournalPath = (await readiness(x)).environment.workRoot;
    // S2 reference: evidence that proves nothing behaves exactly as S2's production had no evidence.
    const s2 = (await readiness(x, { workRootOwnershipEvidence: syntheticEvidence(false) })).environment.workRoot;
    assert.equal(withJournalPath.status, s2.status, shape);
    assert.equal(withJournalPath.ownershipEvidence, 'none');
    assert.equal(withJournalPath.marker.state, s2.marker.state, shape);
    assert.equal(withJournalPath.reason.startsWith(s2.reason), true, `${shape}: S2's reason is kept`);
    assert.deepEqual(new Map(withJournalPath.rules.map((r) => [r.id, r.result])), new Map(s2.rules.map((r) => [r.id, r.result])), shape);
  }
});

test('S3-L03: pre-existing folders next to a TRUSTED journal: never adopted, marker never read', async (t) => {
  for (const [shape, expected] of [
    ['empty', 'EXISTS_NOT_OWNED'],
    ['valid-looking marker and perfect contract A', 'EXISTS_NOT_OWNED'],
    ['non-empty', 'FOREIGN'],
  ] as const) {
    await t.test(shape, async () => {
      const x = world(`r33-l03-${shape.length}`, { workRoot: 'C:\\OtherRoot' });
      assert.equal((await x.run()).outcome, 'ready'); // a TRUSTED journal exists, for another path
      if (shape === 'empty') fs.mkdirSync(x.drive.hostOf(WORK_ROOT));
      else if (shape === 'non-empty') {
        fs.mkdirSync(x.drive.hostOf(WORK_ROOT));
        fs.writeFileSync(path.join(x.drive.hostOf(WORK_ROOT), 'notes.txt'), 'x');
      } else buildWorkRoot(x.drive, WORK_ROOT);
      const { result: a, ops } = await withFsRecorder(() => readiness(x));
      assert.equal(a.environment.workRootJournal.trust, 'TRUSTED');
      assert.equal(a.environment.workRoot.status, expected);
      assert.equal(a.environment.workRoot.ownershipEvidence, 'none');
      assert.deepEqual(ops.filter((o) => o.op === 'open' && o.path.endsWith('boardroom-work-root.json')), [], 'marker content never opened');
    });
  }
});

test('S3-L32: zero writes, and the A-019 order, in every R-state', async (t) => {
  const states: [string, (x: ReturnType<typeof world>) => Promise<void>][] = [
    ['R1 no journal', async () => undefined],
    ['R6', async (x) => void (await x.run())],
    ['R5', async (x) => {
      await x.run();
      fs.writeFileSync(path.join(x.drive.hostOf(WORK_ROOT), 'notes.txt'), 'x');
    }],
    ['R7', async (x) => {
      await x.run();
      fs.renameSync(x.drive.hostOf(WORK_ROOT), path.join(x.w.root, 'moved'));
    }],
    ['tail unresolved', async (x) => {
      await x.run();
      fs.appendFileSync(x.loc.file, '{"partial');
    }],
  ];
  for (const [name, setup] of states) {
    await t.test(name, async () => {
      const x = world(`r33-l32-${name.length}`);
      await setup(x);
      const before = fs.existsSync(x.loc.file) ? fs.readFileSync(x.loc.file) : null;
      const opts = readinessOptions(x); // fixture set-up happens before the spies
      const { result: spied, writes } = await withWriteSpy(() => withFsRecorder(() => assessReadiness(opts)));
      assert.deepEqual(writes, [], 'readiness writes nothing');
      assert.deepEqual(fs.existsSync(x.loc.file) ? fs.readFileSync(x.loc.file) : null, before, 'journal bytes unchanged');
      const ops = spied.ops;
      const probe = ops.findIndex((o) => o.op === 'probe');
      const journalOpen = ops.findIndex((o) => o.op === 'open' && o.path === x.loc.file);
      const markerOpen = ops.findIndex((o) => o.op === 'open' && o.path.endsWith('boardroom-work-root.json'));
      assert.ok(probe >= 0);
      for (const [i, o] of ops.entries()) if (o.path.startsWith(x.loc.folders[0]!)) assert.ok(i > probe, `${o.op} below %LOCALAPPDATA%\\Boardroom before the probe`);
      if (journalOpen >= 0) {
        for (const c of [...x.loc.chain.map((c) => c.path), x.loc.file]) {
          const l = ops.findIndex((o) => o.op === 'lstat' && o.path === c);
          assert.ok(l >= 0 && l < journalOpen, `lstat of every chain component before the journal is opened (${c === x.loc.file ? 'file' : 'folder'})`);
        }
      }
      if (markerOpen >= 0) assert.ok(journalOpen >= 0 && markerOpen > journalOpen, 'the marker is read only after the journal (identity match first)');
      // The marker is read only where the folder's identity and ancestors matched a live rootId (R6; R5 by an extra entry).
      if (name === 'R6' || name === 'R5') assert.ok(markerOpen > 0, `${name}: identity matched, marker read`);
      else assert.equal(markerOpen, -1, `${name}: no identity match, marker never opened`);
    });
  }
});

test('S3-L30: a journal chain component with the ReparsePoint attribute that lstat reports as plain: not verified, journal not read', async () => {
  const x = world('r33-l30');
  assert.equal((await x.run()).outcome, 'ready');
  const { result: a, ops } = await withFsRecorder(() => readiness(x, {}, { paths: { [x.loc.folders[0]!]: { ...REPARSE } } }));
  assert.equal(a.environment.workRootJournal.chain.status, 'FAILS');
  assert.equal(a.environment.workRootJournal.trust, 'UNTRUSTED');
  assert.deepEqual(ops.filter((o) => o.path === x.loc.file), [], 'the journal is not even inspected');
  assert.deepEqual(ops.filter((o) => o.path.startsWith(x.loc.stateDir)), [], 'nothing below the reparse point');
  assert.notEqual(a.environment.workRoot.status, 'OK');
});

test('S3-L33: schema 5 report with a TRUSTED journal and an OK root: sanitized, JSON and Markdown consistent', async () => {
  const x = world('r33-l33');
  installFakeClaudeNpm(x.w);
  assert.equal((await x.run()).outcome, 'ready');
  const out = tempDir('r33-l33-out');
  const lines: string[] = [];
  const io = { stdout: (s: string) => lines.push(s), stderr: (s: string) => lines.push(s) };
  const deps = { env: x.w.env, platform: 'win32' as const, homeDir: x.w.profile, probe: bindDrive(mockProbe(() => ANTHROPIC_VALID, null, securityFixture()), x.drive), workRootIo: x.drive, journalWriterPresence: async () => ({ kind: 'none' as const }) };
  assert.equal(await runReadiness(['--work-root', WORK_ROOT, '--out', out], io, deps), 0);
  const files = fs.readdirSync(out);
  const md = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.md'))!), 'utf8');
  const jsonText = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.json'))!), 'utf8');
  const json = JSON.parse(jsonText) as { schemaVersion: number; selfCheck: { status: string; findings: string[] }; assessment: { environment: { workRoot: { status: string; ownershipEvidence: string }; workRootJournal: { trust: string; rootIdPrefix: string; recordCount: number; recovery: { r: string } } } } };
  assert.equal(json.schemaVersion, 7);
  assert.equal(json.selfCheck.status, 'PASS', json.selfCheck.findings.join(', '));
  const wr = json.assessment.environment.workRoot;
  const j = json.assessment.environment.workRootJournal;
  assert.deepEqual([wr.status, wr.ownershipEvidence, j.trust, j.recordCount, j.recovery.r], ['OK', 'journal', 'TRUSTED', 6, 'R6']);
  assert.equal(j.rootIdPrefix, ROOT_ID.slice(0, 8));
  for (const needle of ['## Work-root journal', '| Trust state | **TRUSTED** |', `| Root ID (prefix) | ${ROOT_ID.slice(0, 8)} |`, '| Records | 6', 'R6']) assert.ok(md.includes(needle), needle);
  for (const text of [md, jsonText, lines.join('')]) {
    assert.ok(!text.includes('tester'), 'no user name');
    assert.ok(!text.includes(x.w.root), 'no absolute fixture path');
    assert.ok(!text.includes(ROOT_ID), 'no full rootId');
    assert.doesNotMatch(text, /S-1-\d+(-\d+)+/, 'no raw SID');
    assert.doesNotMatch(text, /[0-9a-f]{32,}/, 'no full hash, digest or identity');
    assert.doesNotMatch(text, /pathDigest|userSidDigest|ancestorIdentities|volumeSerial|workroot-intent/, 'no journal content');
  }
  // The strengthened self-check catches each of these if one ever slipped through.
  assert.ok(readinessSelfCheck([`root ${ROOT_ID}`]).some((f) => /uuid/.test(f)));
  assert.ok(readinessSelfCheck(['"pathDigest": "x"']).some((f) => /journal-record-content/.test(f)));
  assert.ok(readinessSelfCheck([`id ${'ab'.repeat(16)}`]).some((f) => /long-hex/.test(f)));
  assert.ok(readinessSelfCheck([`owner ${SID.user}`]).some((f) => /SID/.test(f)));
});

test('S3-L34: --init preview and --init --apply leave the journal and the work root untouched', async () => {
  const x = world('r33-l34');
  installFakeClaudeNpm(x.w);
  assert.equal((await x.run()).outcome, 'ready');
  const bytes = fs.readFileSync(x.loc.file);
  const st = fs.lstatSync(x.loc.file, { bigint: true });
  const rootEntries = fs.readdirSync(x.drive.hostOf(WORK_ROOT)).sort();
  const locks = new FakeLockRegistry();
  const paths = { [x.loc.folders[0]!]: { sddl: SDDL_A }, [x.loc.folders[1]!]: { sddl: SDDL_B } };
  for (const args of [[], ['--apply', '--confirm=0123456789abcdef']]) {
    const lines: string[] = [];
    const io = { stdout: (t: string) => lines.push(t), stderr: (t: string) => lines.push(t) };
    const deps = { env: x.w.env, platform: 'win32' as const, homeDir: x.w.profile, probe: bindDrive(mockProbe(() => ANTHROPIC_VALID, null, securityFixture({ paths })), x.drive), workRootIo: x.drive, journalWriterPresence: async () => ({ kind: 'none' as const }), homeInit: { lock: () => locks.provider('writer'), realpath: (p: string) => p }, fingerprint: () => '0123456789abcdef' };
    assert.equal(await runReadiness(['--init', '--provider', 'claude', ...args, '--work-root', WORK_ROOT, '--out', tempDir('r33-l34-out')], io, deps), 0, lines.join(''));
    assert.match(lines.join(''), /never created by initialization/);
    assert.deepEqual(fs.readFileSync(x.loc.file), bytes);
    const now = fs.lstatSync(x.loc.file, { bigint: true });
    assert.deepEqual([now.ino, now.size, now.mtimeNs], [st.ino, st.size, st.mtimeNs]);
    assert.deepEqual(fs.readdirSync(x.drive.hostOf(WORK_ROOT)).sort(), rootEntries);
  }
});

test('S3-L67: no operator message recommends deleting, removing or renaming a folder', () => {
  const findings: Finding[] = ['none', 'interrupted-or-refused-attempt', 'no-ownership-proof', 'verification-unknown', 'verification-failed', 'marker-not-journaled', 'marker-unproven', 'attempts-not-journaled', 'unexpected-entry', 'identity-differs', 'ancestor-differs', 'contract-a-failed', 'contract-b-failed', 'marker-missing', 'marker-differs', 'attempts-missing-or-differs', 'journaled-root-missing', 'journal-contradictory', 'journal-foreign-user', 'journal-tail-unresolved', 'journal-corrupt', 'journal-untrusted', 'journal-uncertain', 'creation-unresolved', 'inspection-uncertain'];
  const texts: string[] = [];
  for (const finding of findings) {
    for (const status of ['OK', 'ABSENT', 'EXISTS_NOT_OWNED', 'INCOMPLETE', 'INVALID', 'UNCERTAIN'] as const) {
      const c: Classification = { r: 'R2', d: null, status, readiness: 'BLOCKED', continuation: 'none', verification: 'not-applicable', finding, rootIdPrefix: null, history: { refused: 0, dangling: 0 } };
      texts.push(operatorMessage(c));
    }
  }
  const wd = { isolation: 'NO_CONTAMINATION_FOUND', isolationReason: '' } as unknown as Parameters<typeof workRootActions>[0];
  for (const status of ['NOT_CONFIGURED', 'ABSENT', 'EXISTS_NOT_OWNED', 'FOREIGN', 'INCOMPLETE', 'INVALID', 'UNCERTAIN', 'OK'] as const) {
    texts.push(...workRootActions(wd, { status, reason: '' } as unknown as Parameters<typeof workRootActions>[1]));
  }
  for (const t of texts) {
    for (const sentence of t.split(/(?<=\.)\s+/)) {
      if (/\b(delet|remov|renam|eras|rmdir)/i.test(sentence)) assert.match(sentence, /\b(not|never|no|nothing|without)\b/i, `recommends a destructive step: "${sentence}"`);
    }
  }
});

test('production evidence enters only through the journal reader; option evidence of another kind is ignored', async () => {
  const x = world('r33-evidence');
  buildWorkRoot(x.drive, WORK_ROOT);
  const forged = { kind: 'journal', provesCreation: () => true } as unknown as ReturnType<typeof syntheticEvidence>;
  const a = await assessReadiness(fakeOpts(x.w, { workRootIo: x.drive, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: forged, probe: bindDrive(mockProbe(() => null, null, securityFixture({ workRoot: SDDL_A })), x.drive) }));
  assert.notEqual(a.environment.workRoot.status, 'OK');
  assert.equal(a.environment.workRoot.ownershipEvidence, 'none');
});

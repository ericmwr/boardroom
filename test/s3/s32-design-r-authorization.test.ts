/**
 * S32: design R authorization separation (Assignment 005B.3F.2; plan
 * 005B.3F.1A section 2.3): the per-stage descriptor policy (T-10), the
 * null DACL never selectable (T-13), stages A, B and E never creating a
 * container, and the separate stage C private-creation approval reaching
 * gate.json and stage D's prerequisite (T-08 and T-11 are in s24 and s27).
 * EC-2 only.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { NATIVE_DESCRIPTORS } from '../native-s3/support/descriptors.ts';
import { activateDescriptorPolicy, guardDescriptor, resetDescriptorPolicy, STAGE_DESCRIPTORS } from '../native-s3/support/descriptor-guard.ts';
import { evaluateGate, type NativeAuthorization } from '../native-s3/support/gate.ts';
import { testVariantLauncher } from '../native-s3/support/native-env.ts';
import { hostPathOf, listRepoFiles, toRepoPath } from './support/repo-paths.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const FP = '0123456789abcdef';
const HP = '1111222233334444';
const ALL = ['private', 'extra-users-read', 'not-protected', 'null-dacl', 'empty-dacl', 'deny-user-ea', 'owner-rights', 'no-user-entry'];

function auth(stage: 'A' | 'B' | 'C' | 'D' | 'E'): NativeAuthorization {
  const argv = { A: ['--stage', 'A'], B: ['--stage', 'B', '--confirm-read-only'], C: ['--stage', 'C', `--confirm-native-run=${FP}`, `--stage-c-private-creation-approved=${FP}:${HP}`], D: ['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`], E: ['--stage', 'E'] }[stage];
  const g = evaluateGate({ platform: 'win32', argv, env: { npm_lifecycle_event: 'native:s3', npm_lifecycle_script: 'node tools/native-s3/run.ts' }, fingerprint: FP, stageCPassed: () => ({ ok: true }), testHelper: { sha256Prefix: HP, pinMatches: true } });
  assert.ok(g.ok && !g.list, stage);
  return g.auth;
}

test('T-10 descriptor policy per stage: C private only, D the E-2 (ii) variants, A, B and E nothing; refused before any process starts', () => {
  resetDescriptorPolicy();
  try {
    assert.throws(() => guardDescriptor('private'), /no native stage is active/, 'without an issued authorization nothing may start');
    assert.throws(() => activateDescriptorPolicy({ stage: 'C', tier: 'ec3a', fingerprint: FP } as unknown as NativeAuthorization), /without an authorization issued by the gate/);
    for (const stage of ['A', 'B', 'C', 'D', 'E'] as const) {
      activateDescriptorPolicy(auth(stage));
      for (const d of ALL) {
        const allowed = STAGE_DESCRIPTORS[stage].includes(d);
        if (allowed) guardDescriptor(d);
        else assert.throws(() => guardDescriptor(d), /may not create the .* descriptor/, `${stage} ${d}`);
      }
    }
    assert.deepEqual(STAGE_DESCRIPTORS.C, ['private']);
    assert.deepEqual([STAGE_DESCRIPTORS.A, STAGE_DESCRIPTORS.B, STAGE_DESCRIPTORS.E], [[], [], []]);
    assert.deepEqual(STAGE_DESCRIPTORS.D, NATIVE_DESCRIPTORS);
    // The real launcher factory applies the guard before the wrapper is even asked for a launcher.
    activateDescriptorPolicy(auth('C'));
    assert.throws(() => testVariantLauncher('C:\\x', 'extra-users-read', 'none'), /stage C may not create the extra-users-read descriptor/);
    assert.throws(() => testVariantLauncher('C:\\x', 'private', 'none'), /test-variant helper not usable/, 'private passes the guard; the wrapper then applies its own rules');
  } finally {
    resetDescriptorPolicy();
  }
});

test('T-13 the null DACL is never selectable natively: no stage policy, no launcher, no gate option, no environment variable', () => {
  for (const s of Object.values(STAGE_DESCRIPTORS)) assert.ok(!s.includes('null-dacl'));
  assert.ok(!NATIVE_DESCRIPTORS.includes('null-dacl' as never));
  resetDescriptorPolicy();
  try {
    activateDescriptorPolicy(auth('D'));
    assert.throws(() => testVariantLauncher('C:\\x', 'null-dacl' as never, 'none'), /excluded from native execution/);
  } finally {
    resetDescriptorPolicy();
  }
  const g = evaluateGate({ platform: 'win32', argv: ['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`, '--null-dacl'], env: { npm_lifecycle_event: 'native:s3', npm_lifecycle_script: 'node tools/native-s3/run.ts', BOARDROOM_NULL_DACL: '1' }, fingerprint: FP, stageCPassed: () => ({ ok: true }), testHelper: { sha256Prefix: HP, pinMatches: true } });
  assert.equal(g.ok, false);
  for (const f of fs.readdirSync(path.join(REPO, 'test', 'native-s3'), { recursive: true }) as string[]) {
    if (!f.endsWith('.ts')) continue;
    assert.doesNotMatch(fs.readFileSync(path.join(REPO, 'test', 'native-s3', f), 'utf8'), /process\.env\.\w*NULL/i, `${f}: no environment switch`);
  }
});

test('stages A, B and E never create a run container or a case base; only the runner of stages C and D does', () => {
  const dir = path.join(REPO, 'test', 'native-s3', 'cases');
  for (const f of ['stage-a.ts', 'stage-b.ts', 'stage-e.ts']) {
    const t = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(t, /createRunContainer|createCaseBase|createPrivate\(|windowsContainerRemovePorts|mkdirSync|rmdirSync/, f);
  }
  // 005B.3F.3A (A-028-04): entries are normalized to '/' before any comparison (Node lists them with the host separator).
  const users = listRepoFiles(path.join(REPO, 'test')).concat(listRepoFiles(path.join(REPO, 'tools')).map((x) => `../tools/${x}`)).filter((f) => f.endsWith('.ts') && !f.startsWith('s3/') && !f.includes('support/container.ts'));
  const creators = users.filter((f) => /createRunContainer\(|createCaseBase\(/.test(fs.readFileSync(hostPathOf(path.join(REPO, 'test'), f), 'utf8')));
  // 010D: the Windows attempt suite creates its fixtures with the same functions, behind its own gate.
  assert.deepEqual(creators.sort(), ['../tools/native-attempts/run.ts', '../tools/native-s3/run.ts'], 'outside the cloud simulations, only the two native runners create fixtures');
  const run = fs.readFileSync(path.join(REPO, 'tools', 'native-s3', 'run.ts'), 'utf8');
  assert.match(run, /if \(stop === null && createsFixtures\) \{/, 'the container is prepared only for stages C and D');
  assert.match(run, /const createsFixtures = stage === 'C' \|\| stage === 'D';/);
  assert.match(run, /stageCPrivateCreation = auth\.stageCPrivateCreation \?\? null;/, 'gate.json records the approval exactly as the gate issued it');
  assert.ok(run.indexOf('activateDescriptorPolicy(auth)') < run.indexOf('verifyLocalParent('), 'the stage policy is active before anything is prepared');
});

test('the stage C approval is a separate, explicit confirmation bound to the fingerprint and the pinned test helper', () => {
  const c = auth('C');
  assert.deepEqual({ ...c.stageCPrivateCreation }, { fingerprint: FP, testHelperSha256Prefix: HP });
  assert.equal(auth('D').stageCPrivateCreation, undefined);
  const base = { platform: 'win32' as const, env: { npm_lifecycle_event: 'native:s3', npm_lifecycle_script: 'node tools/native-s3/run.ts' }, fingerprint: FP, stageCPassed: () => ({ ok: true as const }), testHelper: { sha256Prefix: HP, pinMatches: true } };
  // The native-run confirmation alone is not enough, and the approval alone is not enough.
  assert.equal(evaluateGate({ ...base, argv: ['--stage', 'C', `--confirm-native-run=${FP}`] }).ok, false);
  assert.equal(evaluateGate({ ...base, argv: ['--stage', 'C', `--stage-c-private-creation-approved=${FP}:${HP}`] }).ok, false);
  // A changed test helper (a rebuild after approval) invalidates the approval.
  const g = evaluateGate({ ...base, argv: ['--stage', 'C', `--confirm-native-run=${FP}`, `--stage-c-private-creation-approved=${FP}:${HP}`], testHelper: { sha256Prefix: '9999888877776666', pinMatches: true } });
  assert.equal(g.ok, false);
  assert.match((g as { reason: string }).reason, /another test-variant helper/);
});

test('A-028-04 repository paths: both separator styles normalize to one form before matching', () => {
  for (const [given, want] of [
    ['s3\\s33-review-027.test.ts', 's3/s33-review-027.test.ts'],
    ['s3/s33-review-027.test.ts', 's3/s33-review-027.test.ts'],
    ['native-s3\\support\\container.ts', 'native-s3/support/container.ts'],
    ['../tools/native-s3\\run.ts', '../tools/native-s3/run.ts'],
    ['.\\s3\\x.ts', 's3/x.ts'],
    ['s3//x.ts', 's3/x.ts'],
  ] as const) assert.equal(toRepoPath(given), want, given);
  // The exact entries Native Windows Regression Run 1 reported as unexpected now match the filters.
  const windowsListing = ['s3\\s31-design-r-container.test.ts', 's3\\s33-review-027.test.ts', 'native-s3\\support\\container.ts', 'native-s3\\cases\\stage-c.ts'].map(toRepoPath);
  assert.deepEqual(windowsListing.filter((f) => !f.startsWith('s3/') && !f.includes('support/container.ts')), ['native-s3/cases/stage-c.ts']);
  assert.equal(toRepoPath(`..${'\\'}tools${'\\'}native-s3${'\\'}run.ts`), '../tools/native-s3/run.ts');
  // The listing helper itself returns '/' form on this host.
  for (const f of listRepoFiles(path.join(REPO, 'test', 'native-s3'))) assert.doesNotMatch(f, /\\/, f);
});

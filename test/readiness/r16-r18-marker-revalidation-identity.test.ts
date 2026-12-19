/**
 * Assignment 004B.2: ownership markers (F-008), revalidation before writes
 * (F-009) and executable content identity (C7, F-010).
 * Disposable fixtures and synthetic executables only.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { applyInitialization, inspectHome, resolveProvidersRoot, revalidatePlan, validateMarker } from '../../src/readiness/homes.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { APPROVED_EXECUTABLE_IDENTITIES, authorizationFor, computeExecutableIdentity, verifyIdentityBeforeExecution } from '../../src/readiness/identity.ts';
import { HOME_MARKER_FILE, MARKER_SCHEMA, markerContent, templateSetHash, templateSetId } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS, type ApprovedExecutableIdentity, type InitPlan } from '../../src/readiness/types.ts';
import { ANTHROPIC_VALID, fakeOpts, fakeWindows, IS_WINDOWS, installFakeClaudeNpm, mockProbe, probeResult, REPO_ROOT, snapshotTree, tempDir, withProcessRecorder, writeFakeExe, writeFile, nodeGuard } from './helpers.ts';

const rootOf = (w: ReturnType<typeof fakeWindows>): string => path.join(w.localAppData, 'Boardroom', 'providers');
const rootInfo = (w: ReturnType<typeof fakeWindows>) => resolveProvidersRoot({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, repoRoot: REPO_ROOT }, nodeGuard());
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

async function initialized(prefix: string) {
  const w = fakeWindows(prefix);
  const r = applyInitialization((await assessReadiness(fakeOpts(w))).initPlan);
  assert.equal(r.failed, 0);
  return w;
}

test('R16 ownership marker: schema, identity, template set and strict validation (F-008)', async (t) => {
  await t.test('the marker carries schema version, Boardroom and provider identity, and the template-set identity', () => {
    for (const p of READINESS_PROVIDERS) {
      const m = JSON.parse(markerContent(p)) as Record<string, unknown>;
      assert.equal(m.schema, MARKER_SCHEMA);
      assert.equal(m.schemaVersion, 2);
      assert.equal(m.boardroom, 'provider-home');
      assert.equal(m.provider, p);
      assert.equal(m.templateSet, templateSetId(p));
      assert.equal(m.templateSetHash, templateSetHash(p));
      assert.match(String(m.note), /not a security boundary/);
      assert.equal(validateMarker(markerContent(p), p).state, 'valid');
    }
  });

  await t.test('malformed markers are detected (negative cases)', () => {
    const good = JSON.parse(markerContent('claude')) as Record<string, unknown>;
    const variants: [string, string | null][] = [
      ['not JSON', '{ not json'],
      ['array', '[]'],
      ['unreadable', null],
      ['missing field', JSON.stringify({ ...good, createdBy: undefined })],
      ['wrong type', JSON.stringify({ ...good, schemaVersion: '2' })],
      ['unknown field', JSON.stringify({ ...good, extra: 1 })],
      ['bad hash', JSON.stringify({ ...good, templateSetHash: 'XYZ' })],
      ['wrong schema id', JSON.stringify({ ...good, schema: 'something-else' })],
      ['empty string', JSON.stringify({ ...good, homeVariable: '' })],
    ];
    for (const [label, text] of variants) assert.equal(validateMarker(text, 'claude').state, 'malformed', label);
  });

  await t.test('conflicting, outdated and future markers are detected', () => {
    const good = JSON.parse(markerContent('claude')) as Record<string, unknown>;
    assert.equal(validateMarker(markerContent('codex'), 'claude').state, 'conflicting', 'another provider');
    assert.equal(validateMarker(JSON.stringify({ ...good, homeVariable: 'CODEX_HOME' }), 'claude').state, 'conflicting', 'another home variable');
    assert.equal(validateMarker(JSON.stringify({ boardroom: 'provider-home', provider: 'claude', templateVersion: 1 }), 'claude').state, 'unsupported-version', '004B v1 marker');
    assert.equal(validateMarker(JSON.stringify({ ...good, schemaVersion: 3 }), 'claude').state, 'unsupported-version');
    assert.equal(validateMarker(JSON.stringify({ ...good, templateSet: 'claude-templates-v0', templateSetHash: '0123456789abcdef' }), 'claude').state, 'template-set-mismatch');
  });

  for (const [label, content, expectedStatus] of [
    ['malformed marker', '{ broken', 'INVALID'],
    ['conflicting marker', markerContent('grok'), 'INVALID'],
    ['marker of another template set', JSON.stringify({ ...JSON.parse(markerContent('claude')), templateSet: 'claude-templates-v0', templateSetHash: '0123456789abcdef' }, null, 2), 'MODIFIED'],
  ] as const) {
    await t.test(`a home with a ${label} is ${expectedStatus}, blocked, and nothing in it changes`, async () => {
      const w = fakeWindows('r16-home');
      const home = path.join(rootOf(w), 'claude');
      writeFile(path.join(home, HOME_MARKER_FILE), content);
      const before = snapshotTree(home);
      const a = await assessReadiness(fakeOpts(w));
      const c = a.providers.find((p) => p.provider === 'claude')!;
      assert.equal(c.home.status, expectedStatus);
      assert.ok(a.initPlan.blocked.some((b) => b.provider === 'claude'));
      assert.ok(!a.initPlan.steps.some((s) => s.provider === 'claude' && (s.action === 'create-file' || s.action === 'create-directory')));
      const r = applyInitialization(a.initPlan);
      assert.equal(r.failed, 0);
      assert.deepEqual(snapshotTree(home), before);
      assert.equal(fs.existsSync(path.join(home, 'settings.json')), false);
      assert.ok(fs.existsSync(path.join(rootOf(w), 'codex', HOME_MARKER_FILE)), 'other providers proceed');
    });
  }

  await t.test('an unmarked populated directory is never adopted; a marker that is a directory is invalid', async () => {
    const w = fakeWindows('r16-unmarked');
    writeFile(path.join(rootOf(w), 'codex', 'notes.txt'), 'someone else\n');
    fs.mkdirSync(path.join(rootOf(w), 'grok', HOME_MARKER_FILE), { recursive: true });
    const a = await assessReadiness(fakeOpts(w));
    assert.equal(a.providers.find((p) => p.provider === 'codex')!.home.status, 'FOREIGN');
    assert.equal(a.providers.find((p) => p.provider === 'grok')!.home.status, 'INVALID');
    applyInitialization(a.initPlan);
    assert.deepEqual(fs.readdirSync(path.join(rootOf(w), 'codex')), ['notes.txt']);
  });

  await t.test('template drift: an isolation file that differs or is missing is reported and never overwritten', async () => {
    const w = await initialized('r16-drift');
    const cfg = path.join(rootOf(w), 'grok', 'config.toml');
    fs.appendFileSync(cfg, '\n[extra]\nx = 1\n');
    const h = inspectHome(rootInfo(w), 'grok', nodeGuard());
    assert.equal(h.status, 'MODIFIED');
    assert.match(h.reason, /drift/i);
    assert.deepEqual(h.templateFiles, [{ name: 'config.toml', state: 'differs' }]);
    const a = await assessReadiness(fakeOpts(w));
    applyInitialization(a.initPlan);
    assert.match(fs.readFileSync(cfg, 'utf8'), /\[extra\]/);
    assert.ok(a.providers.find((p) => p.provider === 'grok')!.nextActions.some((n) => /drift/i.test(n)));
  });
});

test('R17 revalidation immediately before writes (F-009)', async (t) => {
  await t.test('the plan records conditions, and an unchanged plan revalidates cleanly', async () => {
    const w = fakeWindows('r17-ok');
    const a = await assessReadiness(fakeOpts(w));
    assert.ok(a.initPlan.preconditions.length > 0);
    assert.deepEqual(revalidatePlan(a.initPlan), []);
    const r = applyInitialization(a.initPlan);
    assert.equal(r.preflight.ok, true);
    assert.equal(r.failed, 0);
  });

  const scenario = async (prefix: string, prepare: (w: ReturnType<typeof fakeWindows>) => Promise<void> | void, mutate: (w: ReturnType<typeof fakeWindows>, plan: InitPlan) => void, pattern: RegExp) => {
    const w = fakeWindows(prefix);
    await prepare(w);
    const plan = (await assessReadiness(fakeOpts(w))).initPlan;
    mutate(w, plan);
    const before = snapshotTree(w.root);
    const r = applyInitialization(plan);
    assert.equal(r.preflight.ok, false);
    assert.ok(r.preflight.problems.some((p) => pattern.test(p)), r.preflight.problems.join(' | '));
    assert.equal(r.created, 0);
    assert.ok(r.steps.filter((s) => s.action === 'create-directory' || s.action === 'create-file').every((s) => s.outcome === 'not-attempted'));
    assert.deepEqual(snapshotTree(w.root), before, 'nothing written');
  };

  await t.test('a directory that appears after planning stops everything', () =>
    scenario('r17-appear', () => undefined, (w) => fs.mkdirSync(path.join(rootOf(w), 'claude'), { recursive: true }), /now exists/));

  await t.test('a file added to an empty home after planning stops everything', () =>
    scenario('r17-file', (w) => void fs.mkdirSync(path.join(rootOf(w), 'codex'), { recursive: true }), (w) => writeFile(path.join(rootOf(w), 'codex', 'new.txt'), 'x'), /entries changed/));

  await t.test('a providers root replaced by a different directory stops everything', () =>
    scenario(
      'r17-replace',
      (w) => void fs.mkdirSync(rootOf(w), { recursive: true }),
      (w) => {
        fs.renameSync(rootOf(w), `${rootOf(w)}-old`);
        fs.mkdirSync(rootOf(w));
      },
      /replaced/,
    ));

  await t.test('a marker changed after planning stops everything', async () => {
    const w = await initialized('r17-marker');
    fs.rmSync(path.join(rootOf(w), 'codex', 'config.toml'));
    const plan = (await assessReadiness(fakeOpts(w))).initPlan;
    fs.writeFileSync(path.join(rootOf(w), 'codex', HOME_MARKER_FILE), markerContent('grok'));
    const r = applyInitialization(plan);
    assert.equal(r.preflight.ok, false);
    assert.ok(r.preflight.problems.some((p) => /marker/.test(p)));
    assert.equal(fs.existsSync(path.join(rootOf(w), 'codex', 'config.toml')), false);
  });

  await t.test('steps account for directories and files created earlier in the same plan', async () => {
    const w = fakeWindows('r17-chain');
    const a = await assessReadiness(fakeOpts(w));
    const r = applyInitialization(a.initPlan);
    assert.equal(r.failed, 0);
    assert.equal(r.created, a.initPlan.steps.filter((s) => s.action !== 'keep' && s.action !== 'skip').length);
  });

  await t.test('per-step checks: a template is never written without a valid marker beside it', async () => {
    const w = fakeWindows('r17-nomarker');
    const plan = (await assessReadiness(fakeOpts(w))).initPlan;
    const reduced: InitPlan = { ...plan, steps: plan.steps.filter((s) => !(s.provider === 'claude' && s.template === 'boardroom-home-marker')) };
    const r = applyInitialization(reduced);
    const failed = r.steps.find((s) => s.outcome === 'failed')!;
    assert.match(failed.detail, /marker/);
    assert.equal(fs.existsSync(path.join(rootOf(w), 'claude', 'settings.json')), false);
    assert.ok(r.steps.slice(r.steps.indexOf(failed) + 1).every((s) => s.outcome === 'not-attempted'), 'fail closed after the first failure');
  });

  await t.test('per-step checks: a parent the plan does not cover is refused', async () => {
    const w = fakeWindows('r17-uncovered');
    const plan = (await assessReadiness(fakeOpts(w))).initPlan;
    const stray: InitPlan = { ...plan, steps: [{ action: 'create-directory', path: path.join(w.root, 'elsewhere', 'x'), provider: null, reason: 'test' }] };
    const r = applyInitialization(stray);
    assert.equal(r.steps[0]!.outcome, 'failed');
    assert.equal(fs.existsSync(path.join(w.root, 'elsewhere')), false);
  });
});

test('R18 executable content identity is separate from publisher verification and grants no execution (C7, F-010)', async (t) => {
  await t.test('the full SHA-256 is computed from the file bytes; reports carry only a 16-character prefix', async () => {
    const w = fakeWindows('r18-hash');
    const exe = installFakeClaudeNpm(w);
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null)) }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    const full = sha(fs.readFileSync(exe));
    assert.equal(c.executable.status, 'NATIVE_VERIFIED');
    assert.equal(c.executable.identity?.status, 'COMPUTED');
    assert.equal(c.executable.identity?.sha256, full);
    assert.equal(c.executable.identity?.sha256Prefix, full.slice(0, 16));
    assert.equal(c.executable.authorization.executionAuthorized, false);
    assert.equal(c.executable.authorization.approval, 'NO_APPROVED_IDENTITY');
    assert.equal(APPROVED_EXECUTABLE_IDENTITIES.length, 0, 'no identity is approved in this assignment');
    assert.equal(c.stages[1]!.status, 'COMPLETE_OFFLINE');
    assert.match(c.stages[1]!.remaining, /Execution authorized: no/);
    assert.notEqual(c.readiness, 'READY_FOR_PROVIDER_COMMAND_CHECKS');
    assert.ok(c.missingPrerequisites.some((m) => /Approved execution identity/.test(m)));
  });

  await t.test('an unsigned or unexpected executable still gets an identity, and stays rejected or unverified', async () => {
    const w = fakeWindows('r18-unsigned');
    const exe = installFakeClaudeNpm(w);
    const a = await assessReadiness(fakeOpts(w, { probe: mockProbe((f) => (f === exe ? probeResult({ signatureStatus: 'NotSigned' }) : null)) }));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'NATIVE_REJECTED');
    assert.equal(c.executable.identity?.status, 'COMPUTED');
    assert.equal(c.readiness, 'BLOCKED');
    assert.equal(c.stages[1]!.status, 'BLOCKED');
  });

  await t.test('an approved identity that matches is a precondition only; one that differs blocks', async () => {
    const w = fakeWindows('r18-approved');
    const exe = installFakeClaudeNpm(w);
    const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null));
    const approved = (h: string): ApprovedExecutableIdentity[] => [{ provider: 'claude', sha256: h, publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }];
    const match = await assessReadiness(fakeOpts(w, { probe, approvedIdentities: approved(sha(fs.readFileSync(exe))) }));
    const m = match.providers.find((p) => p.provider === 'claude')!;
    assert.equal(m.executable.authorization.approval, 'MATCHES_APPROVED_IDENTITY');
    assert.equal(m.executable.authorization.executionAuthorized, false);
    fs.appendFileSync(exe, 'updated');
    const differs = await assessReadiness(fakeOpts(w, { probe, approvedIdentities: approved(sha(Buffer.from('old content'))) }));
    const d = differs.providers.find((p) => p.provider === 'claude')!;
    assert.equal(d.executable.authorization.approval, 'DIFFERS_FROM_APPROVED_IDENTITY');
    assert.equal(d.readiness, 'BLOCKED');
    assert.ok(d.nextActions.some((n) => /no longer matches/.test(n)));
  });

  await t.test('pre-execution full-hash check: match, change, update, disappearance, non-file, prefix (negative cases)', () => {
    const dir = tempDir('r18-verify');
    const exe = writeFakeExe(path.join(dir, 'tool.exe'));
    const full = sha(fs.readFileSync(exe));
    assert.equal(verifyIdentityBeforeExecution(exe, full).verdict, 'MATCH');
    assert.equal(verifyIdentityBeforeExecution(exe, full.toUpperCase()).verdict, 'MATCH');
    assert.equal(verifyIdentityBeforeExecution(exe, full.slice(0, 16)).verdict, 'INVALID_EXPECTED_HASH', 'a prefix never authorizes execution');
    fs.appendFileSync(exe, 'x');
    const changed = verifyIdentityBeforeExecution(exe, full);
    assert.equal(changed.verdict, 'HASH_MISMATCH');
    assert.equal(changed.ok, false);
    fs.rmSync(exe);
    assert.equal(verifyIdentityBeforeExecution(exe, full).verdict, 'EXECUTABLE_MISSING');
    fs.mkdirSync(exe);
    assert.equal(verifyIdentityBeforeExecution(exe, full).verdict, 'NOT_A_REGULAR_FILE');
  });

  await t.test('an unreadable executable has no identity', { skip: IS_WINDOWS || (typeof process.getuid === 'function' && process.getuid() === 0) ? 'needs POSIX permissions as a non-root user' : false }, () => {
    const exe = writeFakeExe(path.join(tempDir('r18-unreadable'), 'tool.exe'));
    fs.chmodSync(exe, 0o000);
    try {
      assert.equal(computeExecutableIdentity(exe).status, 'UNREADABLE');
      assert.equal(verifyIdentityBeforeExecution(exe, '0'.repeat(64)).verdict, 'EXECUTABLE_UNREADABLE');
    } finally {
      fs.chmodSync(exe, 0o644);
    }
  });

  await t.test('identity failures never authorize and never fall back', () => {
    assert.equal(authorizationFor('claude', null).approval, 'NOT_APPLICABLE');
    const missing = computeExecutableIdentity(path.join(tempDir('r18-missing'), 'none.exe'));
    assert.equal(missing.status, 'MISSING');
    const auth = authorizationFor('claude', missing, [{ provider: 'claude', sha256: '0'.repeat(64), publisher: 'x', version: 'x', approvedIn: 'test' }]);
    assert.equal(auth.approval, 'DIFFERS_FROM_APPROVED_IDENTITY');
    assert.equal(auth.executionAuthorized, false);
  });

  await t.test('ambiguous executables: every native candidate is identified, none is selected or authorized', async () => {
    const w = fakeWindows('r18-ambiguous');
    installFakeClaudeNpm(w);
    writeFakeExe(path.join(w.profile, '.local', 'bin', 'claude.exe'));
    const a = await assessReadiness(fakeOpts(w));
    const c = a.providers.find((p) => p.provider === 'claude')!;
    assert.equal(c.executable.status, 'AMBIGUOUS');
    assert.equal(c.executable.selected, null);
    assert.equal(c.executable.identity, null);
    assert.equal(c.executable.authorization.approval, 'NOT_APPLICABLE');
    const natives = c.executable.candidates.filter((x) => x.usable);
    assert.equal(natives.length, 2);
    assert.ok(natives.every((x) => x.identity?.status === 'COMPUTED'));
    assert.notEqual(natives[0]!.identity?.sha256, undefined);
  });

  await t.test('hashing starts no process (no metadata probe configured)', async () => {
    const w = fakeWindows('r18-noproc');
    installFakeClaudeNpm(w);
    const { result, calls } = await withProcessRecorder(() => assessReadiness(fakeOpts(w)));
    assert.equal(calls.length, 0);
    assert.equal(result.providers.find((p) => p.provider === 'claude')!.executable.identity?.status, 'COMPUTED');
  });
});

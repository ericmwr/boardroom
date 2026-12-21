/**
 * Assignment 005B.2B (S2): native Windows fixture checks, evidence class
 * EC-3a (disposable fixtures under %TEMP%, created without elevation and
 * without setting any permission). Skipped elsewhere: a cloud run can
 * never stand in for these (ADR-002).
 *
 *   RW-W10  the real probe reports the ReparsePoint attribute of a junction
 *           and reads no access list for it; a plain folder's SDDL parses
 *   RW-W08  a junction as the work root or as an ancestor is refused by lstat
 *   RW-W29  withdrawn from this suite (005B.2E): it created a junction to
 *           the system drive's volume GUID path, which Node's lstat does
 *           not report as a link, and its cleanup failed on Eric's PC. The
 *           same refusal is now proven without any real volume in R32
 *           (EC-2, simulated lstat behaviour) and by RW-L29 (R25).
 *
 * Every file-system read of the work-root walk is confined to the fixture:
 * folders above it (the real profile) are answered as plain, empty folders,
 * so nothing outside the fixture is listed. The probe is only ever given
 * fixture paths. Fixtures are removed afterwards by removeFixtureSafely
 * (005B.2E), which never enters a link or reparse point and never removes
 * recursively; a test failure is never hidden by the cleanup.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { buildProbeTree, type ProbeNode } from '../../src/readiness/fs-guard.ts';
import { ATTRIBUTE_REPARSE_POINT, buildProbeInvocation, defaultRunner, parseDescriptorView, parseProbeOutput, type SecurityProbeResult } from '../../src/readiness/metadata-probe.ts';
import { parseSddl } from '../../src/readiness/sddl.ts';
import { resolveDescriptorSids } from '../../src/readiness/sddl-resolution.ts';
import { NATIVE_WORK_ROOT_IO, prepareWorkRoot, type ProbeAnswer, type WorkRootIo, type WorkRootOutcome } from '../../src/readiness/work-root.ts';
import { IS_WINDOWS, REPO_ROOT, SDDL_DRIVE_ROOT, withDisposableFixture } from './helpers.ts';
import { classifySddlRejection, describeAcceptedSddl, isRid500Account, principalTokens } from './sddl-diagnostic.ts';

const SKIP = IS_WINDOWS ? false : 'Windows only (EC-3a native fixtures)';

function fixture(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `br-s2-${prefix}-`));
}

/** Native reads inside the fixture; folders above it look like plain, empty folders (no real listing). */
function confinedNativeIo(root: string): WorkRootIo {
  const inside = (p: string): boolean => p.toLowerCase() === root.toLowerCase() || p.toLowerCase().startsWith(`${root.toLowerCase()}\\`);
  const above = (p: string): boolean => root.toLowerCase().startsWith(p.toLowerCase().replace(/\\?$/, '\\'));
  const enoent = (): never => {
    throw Object.assign(new Error('outside the fixture'), { code: 'ENOENT' });
  };
  return {
    lstat: (p) => (inside(p) ? NATIVE_WORK_ROOT_IO.lstat(p) : above(p) ? fs.lstatSync(root) : enoent()),
    identity: (p) => (inside(p) ? NATIVE_WORK_ROOT_IO.identity(p) : null),
    realpath: (p) => (inside(p) ? NATIVE_WORK_ROOT_IO.realpath(p) : p),
    readdir: (p) => (inside(p) ? NATIVE_WORK_ROOT_IO.readdir(p) : []),
    leafIdentity: (p) => (inside(p) ? NATIVE_WORK_ROOT_IO.leafIdentity(p) : null),
    openRead: (p, max) => (inside(p) ? NATIVE_WORK_ROOT_IO.openRead(p, max) : null),
  };
}

/** Validation inputs that let the walk run under %TEMP% (V5 is UNCERTAIN, not FAIL, without anchors). */
function inputs(root: string, configured: string) {
  return { platform: 'win32' as const, env: createEnvView({}, 'win32'), profileDir: 'Q:\\NoProfile', repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured, io: confinedNativeIo(root) };
}

const insideOf = (root: string) => (p: string): boolean => p.toLowerCase() === root.toLowerCase() || p.toLowerCase().startsWith(`${root.toLowerCase()}\\`);

/**
 * Runs the real probe script (one Windows PowerShell 5.1 process) on a tree
 * rooted at the fixture folder only, so nothing above the fixture is read.
 * The tree is passed straight to the script (fixture-rooted trees are not a
 * production request shape, so createWindowsProbe's validation is bypassed
 * here on purpose; the script itself is unchanged).
 */
async function runProbeScript(nodes: ProbeNode[], volumeRoot: string | null): Promise<SecurityProbeResult> {
  const inv = buildProbeInvocation({ systemRoot: process.env.SystemRoot ?? 'C:\\Windows', parentEnv: process.env }, [], { nodes, volumeRoot });
  const r = await defaultRunner(inv.executable, inv.args, inv.env, 90_000);
  assert.equal(r.code, 0, `probe exit ${String(r.code)} ${r.spawnError ?? ''}`);
  // 005B.3F.4A (A-034-01 audit): both expectation arrays, as the production probe passes them (no R30 node asks for a file list today).
  const out = parseProbeOutput(r.stdout, 0, nodes.length, nodes.map((n) => n.acl), nodes.map((n) => n.fileAcl === true));
  assert.ok(out.security !== null && out.security !== undefined, out.error ?? 'no security section');
  assert.equal(out.security!.error, null, out.security!.error ?? '');
  // 005B.3F.3H: the raw wire entries, kept only for the sanitized diagnostic below (never printed).
  lastRawPaths = ((JSON.parse(r.stdout) as { security?: { paths?: unknown } }).security?.paths ?? []) as unknown[];
  return out.security!;
}

let lastRawPaths: unknown[] = [];

/** Sanitized: the raw text's parser verdict category and how many relative aliases the descriptor's numeric view resolved. */
function rawDiagnostic(i: number): string {
  const raw = lastRawPaths[i] as { sddl?: unknown; descriptor?: unknown } | undefined;
  if (raw === undefined || typeof raw.sddl !== 'string') return 'raw entry unavailable';
  const view = parseDescriptorView(raw.descriptor);
  const r = view === null ? null : resolveDescriptorSids(raw.sddl, view);
  return `raw text ${classifySddlRejection(raw.sddl)}; numeric view ${view === null ? 'malformed' : r!.status}${r !== null && r.status === 'consistent' ? `; relative aliases resolved ${r.resolved}` : ''}`;
}

/**
 * Validation with a probe answer: real probe results for every node inside
 * the fixture, synthetic plain-folder answers for the folders above it
 * (which the confined I/O also presents as plain, empty folders).
 */
async function validateNative(root: string, configured: string): Promise<WorkRootOutcome> {
  const prepared = prepareWorkRoot(inputs(root, configured));
  const nodes = buildProbeTree(prepared.needs!.targets);
  const inside = insideOf(root);
  const idx = nodes.map((_, i) => i).filter((i) => inside(nodes[i]!.path));
  const sub = idx.map((i) => ({ path: nodes[i]!.path, parent: idx.indexOf(nodes[i]!.parent), acl: nodes[i]!.acl }));
  const sec = await runProbeScript(sub, `${root.slice(0, 2)}\\`);
  const paths = nodes.map((n, i) => (idx.includes(i) ? sec.paths[idx.indexOf(i)]! : { attributes: 0x10, sddl: n.acl ? SDDL_DRIVE_ROOT : null, error: null }));
  const answer: ProbeAnswer = { nodes, result: { token: sec.token, volume: sec.volume, paths, error: null } };
  return prepared.finish(answer);
}

test('R30 RW-W10 real probe: a junction reports ReparsePoint and no access list; a plain folder SDDL parses', { skip: SKIP }, async (t) => {
  await withDisposableFixture(fixture('w10'), async (root) => {
    const plain = path.join(root, 'plain');
    const link = path.join(root, 'junction');
    fs.mkdirSync(plain);
    fs.symlinkSync(plain, link, 'junction');
    fs.mkdirSync(path.join(plain, 'child'));
    fs.writeFileSync(path.join(plain, 'file.txt'), 'x');
    const sec = await runProbeScript(
      [
        { path: root, parent: -1, acl: false },
        { path: plain, parent: 0, acl: true },
        { path: link, parent: 0, acl: true },
        { path: path.join(link, 'child'), parent: 2, acl: true },
        { path: path.join(plain, 'file.txt'), parent: 1, acl: true },
        { path: path.join(root, 'missing'), parent: 0, acl: true },
        { path: path.join(root, 'missing', 'below'), parent: 5, acl: true },
      ],
      `${root.slice(0, 2)}\\`,
    );
    const out = { security: sec };
    const [top, p, j, belowJunction, file, missing, belowMissing] = sec.paths;
    assert.ok(top !== null && top !== undefined && top.sddl === null && top.error === null, 'a folder whose access list was not requested: attributes only');
    // A-019-01 native evidence: nothing below the junction or below an absent folder is inspected.
    assert.deepEqual(belowJunction, { attributes: null, sddl: null, error: 'skipped-unverified-parent' });
    assert.deepEqual(belowMissing, { attributes: null, sddl: null, error: 'skipped-unverified-parent' });
    assert.deepEqual(missing, { attributes: null, sddl: null, error: 'not-found' });
    assert.ok(file !== null && file !== undefined && file.sddl === null && file.error === null && (file.attributes! & 0x10) === 0, 'a file: attributes only, no access list');
    assert.ok(p !== null && p !== undefined && p.sddl !== null && p.error === null, 'plain folder access list read');
    // 005B.3F.3G (A-032-02): diagnostic instrumentation only. The assertion is unchanged and still
    // fails on a rejection; it now names the sanitized rejection category (never the raw SDDL, a SID,
    // a user name or a path) and records the token's elevation, for the next hosted observation.
    const verdict = classifySddlRejection(p!.sddl!);
    t.diagnostic(`005B.3F.3G R30 plain folder descriptor: ${verdict === 'accepted' ? describeAcceptedSddl(p!.sddl!, sec.token?.userSid ?? null) : `rejected: ${verdict}; principals ${principalTokens(p!.sddl!, sec.token?.userSid ?? null)}`}; token elevated ${String(sec.token?.elevated)}; token user is a RID-500 account ${String(isRid500Account(sec.token?.userSid))}`);
    // 005B.3F.3H (A-033-01): the raw Get-Acl text and the resolution from the same descriptor (sanitized).
    t.diagnostic(`005B.3F.3H R30 plain folder: ${rawDiagnostic(1)}`);
    assert.ok(parseSddl(p!.sddl!).ok, `the strict parser accepts real NTFS SDDL (${verdict}; token elevated ${String(sec.token?.elevated)})`);
    assert.ok(j !== null && j !== undefined);
    assert.notEqual(j!.attributes! & ATTRIBUTE_REPARSE_POINT, 0);
    assert.equal(j!.error, 'reparse-point');
    assert.equal(j!.sddl, null, 'no access list read through the junction');
    assert.equal(typeof out.security!.token?.elevated, 'boolean');
    assert.ok(out.security!.volume !== null);
  });
});

test('R30 RW-W08 a junction as the work root or as an ancestor is refused (probe and lstat, native)', { skip: SKIP }, async () => {
  await withDisposableFixture(fixture('w08'), async (root) => {
    const target = path.join(root, 'target');
    fs.mkdirSync(path.join(target, 'inner'), { recursive: true });
    const asRoot = path.join(root, 'runtime-junction');
    fs.symlinkSync(target, asRoot, 'junction');
    const asAncestor = path.join(root, 'parent-junction');
    fs.symlinkSync(target, asAncestor, 'junction');
    for (const configured of [asRoot, path.join(asAncestor, 'inner')]) {
      const r = (await validateNative(root, configured)).report;
      assert.equal(r.status, 'INVALID', configured === asRoot ? 'junction as work root' : 'junction as ancestor');
      assert.match(r.reason, /^V7: .*symbolic link or junction/);
      assert.equal(r.marker.state, 'not-inspected');
    }
    assert.ok(fs.existsSync(path.join(target, 'inner')), 'nothing changed through the junction');
  });
});

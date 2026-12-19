/**
 * Assignment 005B.2B (S2): native Windows fixture checks, evidence class
 * EC-3a (disposable fixtures under %TEMP%, created without elevation and
 * without setting any permission). Skipped elsewhere: a cloud run can
 * never stand in for these (ADR-002).
 *
 *   RW-W10  the real probe reports the ReparsePoint attribute of a junction
 *           and reads no access list for it; a plain folder's SDDL parses
 *   RW-W08  a junction as the work root or as an ancestor is refused by lstat
 *   RW-W29  a junction to a volume GUID path (only if creatable without
 *           elevation; otherwise reported as not testable, covered by RW-L29)
 *
 * Every file-system read of the work-root walk is confined to the fixture:
 * folders above it (the real profile) are answered as plain, empty folders,
 * so nothing outside the fixture is listed. The probe is only ever given
 * fixture paths. Fixtures are removed afterwards; nothing else is changed.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { ATTRIBUTE_REPARSE_POINT, createWindowsProbe } from '../../src/readiness/metadata-probe.ts';
import { parseSddl } from '../../src/readiness/sddl.ts';
import { NATIVE_WORK_ROOT_IO, validateWorkRootOffline, type WorkRootIo } from '../../src/readiness/work-root.ts';
import { IS_WINDOWS, REPO_ROOT } from './helpers.ts';

const SKIP = IS_WINDOWS ? false : 'Windows only (EC-3a native fixtures)';

function fixture(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `br-s2-${prefix}-`));
}

/** Removes the fixture: junctions first, by removing the link itself (never its target), then the rest. */
function removeFixture(root: string): void {
  for (const name of fs.readdirSync(root)) {
    const p = path.join(root, name);
    if (fs.lstatSync(p).isSymbolicLink()) fs.rmdirSync(p);
  }
  fs.rmSync(root, { recursive: true, force: true });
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
    readSmallFile: (p, max) => (inside(p) ? NATIVE_WORK_ROOT_IO.readSmallFile(p, max) : null),
  };
}

/** Validation inputs that let the walk run under %TEMP% (V5 is UNCERTAIN, not FAIL, without anchors). */
function inputs(root: string, configured: string) {
  return { platform: 'win32' as const, env: createEnvView({}, 'win32'), profileDir: 'Q:\\NoProfile', repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured, io: confinedNativeIo(root) };
}

function probe() {
  return createWindowsProbe({ systemRoot: process.env.SystemRoot ?? 'C:\\Windows', parentEnv: process.env, timeoutMs: 90_000 });
}

test('R30 RW-W10 real probe: a junction reports ReparsePoint and no access list; a plain folder SDDL parses', { skip: SKIP }, async () => {
  const root = fixture('w10');
  try {
    const plain = path.join(root, 'plain');
    const link = path.join(root, 'junction');
    fs.mkdirSync(plain);
    fs.symlinkSync(plain, link, 'junction');
    const out = await probe().probe([], { paths: [plain, link], chainLength: 0, volumeRoot: `${root.slice(0, 2)}\\` });
    assert.equal(out.error, null, out.error ?? '');
    assert.ok(out.security !== null && out.security !== undefined);
    assert.equal(out.security!.error, null, out.security!.error ?? '');
    const [p, j] = out.security!.paths;
    assert.ok(p !== null && p !== undefined && p.sddl !== null && p.error === null, 'plain folder access list read');
    assert.ok(parseSddl(p!.sddl!).ok, 'the strict parser accepts real NTFS SDDL');
    assert.ok(j !== null && j !== undefined);
    assert.notEqual(j!.attributes! & ATTRIBUTE_REPARSE_POINT, 0);
    assert.equal(j!.error, 'reparse-point');
    assert.equal(j!.sddl, null, 'no access list read through the junction');
    assert.equal(typeof out.security!.token?.elevated, 'boolean');
    assert.ok(out.security!.volume !== null);
  } finally {
    removeFixture(root);
  }
});

test('R30 RW-W08 a junction as the work root or as an ancestor is refused (lstat, native)', { skip: SKIP }, () => {
  const root = fixture('w08');
  try {
    const target = path.join(root, 'target');
    fs.mkdirSync(path.join(target, 'inner'), { recursive: true });
    const asRoot = path.join(root, 'runtime-junction');
    fs.symlinkSync(target, asRoot, 'junction');
    const asAncestor = path.join(root, 'parent-junction');
    fs.symlinkSync(target, asAncestor, 'junction');
    for (const configured of [asRoot, path.join(asAncestor, 'inner')]) {
      const r = validateWorkRootOffline(inputs(root, configured)).report;
      assert.equal(r.status, 'INVALID', configured === asRoot ? 'junction as work root' : 'junction as ancestor');
      assert.match(r.reason, /^V7: .*symbolic link or junction/);
      assert.equal(r.marker.state, 'not-inspected');
    }
    assert.ok(fs.existsSync(path.join(target, 'inner')), 'nothing changed through the junction');
  } finally {
    removeFixture(root);
  }
});

test('R30 RW-W29 a junction to a volume GUID path as an ancestor (if creatable without elevation)', { skip: SKIP }, async (t) => {
  const root = fixture('w29');
  try {
    let guid: string | null = null;
    try {
      const mountvol = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'mountvol.exe');
      const text = execFileSync(mountvol, [`${root.slice(0, 2)}\\`, '/L'], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
      guid = /\\\\\?\\Volume\{[0-9a-fA-F-]{36}\}\\/.exec(text)?.[0] ?? null;
    } catch {
      guid = null;
    }
    const link = path.join(root, 'volume-junction');
    let created = false;
    if (guid !== null) {
      try {
        fs.symlinkSync(guid, link, 'junction');
        created = true;
      } catch {
        created = false;
      }
    }
    if (!created) {
      t.skip('not testable without elevation on this machine; covered by RW-L29 (R25)');
      return;
    }
    const r = validateWorkRootOffline(inputs(root, path.join(link, 'BoardroomRuntime'))).report;
    assert.equal(r.status, 'INVALID');
    assert.match(r.reason, /^V7: /);
    const out = await probe().probe([], { paths: [link], chainLength: 0, volumeRoot: null });
    assert.equal(out.security?.paths[0]?.error, 'reparse-point');
    assert.equal(out.security?.paths[0]?.sddl, null);
  } finally {
    removeFixture(root);
  }
});

/**
 * Fixtures for the provider-readiness tests (Assignment 004B).
 *
 * Everything here is synthetic: fake native executables are files that only
 * carry a PE ("MZ") header, launchers are text files in npm's format, and
 * provider homes live in temporary directories. No genuine provider is
 * involved, and the sentinel values below are not credentials.
 */
import fs from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReadinessOptions } from '../../src/readiness/assess.ts';
import { NULL_PROBE, type FileProbeResult, type MetadataProbe, type SecurityPathResult, type SecurityProbeRequest, type SecurityProbeResult, type SystemProbeResult } from '../../src/readiness/metadata-probe.ts';
import type { WorkRootIo, WorkRootOwnershipEvidence } from '../../src/readiness/work-root.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');
export const IS_WINDOWS = process.platform === 'win32';

/** Synthetic values that must never appear in any output. */
export const SENTINELS: Readonly<Record<string, string>> = {
  OPENAI_API_KEY: 'SENTINEL-readiness-openai-4b01',
  ANTHROPIC_API_KEY: 'SENTINEL-readiness-anthropic-4b02',
  XAI_API_KEY: 'SENTINEL-readiness-xai-4b03',
  GROK_CLAUDE_SKILLS_ENABLED: 'SENTINEL-readiness-grokcompat-4b04',
};

/** Content placed in fake personal provider files; must never be copied. */
export const PERSONAL_SENTINEL = 'SENTINEL-personal-config-4b05';

export function tempDir(prefix: string): string {
  // A hyphenated name keeps long POSIX paths from resembling base64 in the report scanner.
  return fs.mkdtempSync(path.join(os.tmpdir(), `br-ready-${prefix}-`));
}

export function writeFile(p: string, content: string | Buffer): string {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}

/** A synthetic "native executable": a PE header and padding. It cannot run. */
export function writeFakeExe(p: string): string {
  const buf = Buffer.alloc(512, 0);
  buf.write('MZ', 0, 'latin1');
  return writeFile(p, buf);
}

/** npm cmd-shim launcher text pointing at a target relative to its folder. */
export function npmCmdShim(relTarget: string, viaNode = false): string {
  const t = relTarget.replace(/\//g, '\\');
  return viaNode
    ? `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${t}" %*\r\n`
    : `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\${t}"   %*\r\n`;
}

export function npmPs1Shim(relTarget: string): string {
  return `#!/usr/bin/env pwsh\n$basedir=Split-Path $MyInvocation.MyCommand.Definition -Parent\n$ret=0\nif ($MyInvocation.ExpectingInput) {\n  $input | & "$basedir/${relTarget}"   $args\n} else {\n  & "$basedir/${relTarget}"   $args\n}\nexit $ret\n`;
}

export interface FakeWindows {
  root: string;
  profile: string;
  appData: string;
  localAppData: string;
  npmPrefix: string;
  systemRoot: string;
  env: Record<string, string>;
}

/** A simulated Windows user layout inside a temporary directory (no real user paths). */
export function fakeWindows(prefix: string, extraEnv: Record<string, string> = {}): FakeWindows {
  const root = tempDir(prefix);
  const profile = path.join(root, 'Users', 'tester');
  const appData = path.join(profile, 'AppData', 'Roaming');
  const localAppData = path.join(profile, 'AppData', 'Local');
  const npmPrefix = path.join(appData, 'npm');
  const systemRoot = path.join(root, 'Windows');
  for (const d of [appData, localAppData, npmPrefix, systemRoot]) fs.mkdirSync(d, { recursive: true });
  const env: Record<string, string> = {
    PATH: [npmPrefix, path.join(systemRoot, 'System32')].join(';'),
    PATHEXT: '.COM;.EXE;.BAT;.CMD',
    APPDATA: appData,
    LOCALAPPDATA: localAppData,
    USERPROFILE: profile,
    SystemRoot: systemRoot,
    PROCESSOR_ARCHITECTURE: 'AMD64',
    ...extraEnv,
  };
  return { root, profile, appData, localAppData, npmPrefix, systemRoot, env };
}

/** Claude installed through npm, as observed on Eric's PC (paths built from the fake roots). */
export function installFakeClaudeNpm(w: FakeWindows, version = '2.1.322'): string {
  const pkg = path.join(w.npmPrefix, 'node_modules', '@anthropic-ai', 'claude-code');
  writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-code', version, bin: { claude: 'bin/claude.exe' } }));
  const exe = writeFakeExe(path.join(pkg, 'bin', 'claude.exe'));
  writeFile(path.join(w.npmPrefix, 'claude.cmd'), npmCmdShim('node_modules/@anthropic-ai/claude-code/bin/claude.exe'));
  writeFile(path.join(w.npmPrefix, 'claude.ps1'), npmPs1Shim('node_modules/@anthropic-ai/claude-code/bin/claude.exe'));
  writeFile(path.join(w.npmPrefix, 'claude'), '#!/bin/sh\n# npm POSIX launcher (unused on Windows)\n');
  return exe;
}

export function probeResult(over: Partial<FileProbeResult> = {}): FileProbeResult {
  return { signatureStatus: null, signerSubject: null, timestamped: null, fileVersion: null, productVersion: null, companyName: null, productName: null, originalFilename: null, error: null, ...over };
}

export const ANTHROPIC_VALID = probeResult({ signatureStatus: 'Valid', signerSubject: 'CN="Anthropic, PBC", O="Anthropic, PBC", L=San Francisco, S=California, C=US', timestamped: true, fileVersion: '2.1.322.0', productVersion: '2.1.322.0', companyName: 'Anthropic, PBC' });

/** A mock metadata probe that records what it was asked and answers from a function. */
export function mockProbe(answer: (file: string) => FileProbeResult | null, system: SystemProbeResult | null = null, security?: (r: SecurityProbeRequest) => SecurityProbeResult | null): MetadataProbe & { calls: string[][]; securityCalls: SecurityProbeRequest[] } {
  const calls: string[][] = [];
  const securityCalls: SecurityProbeRequest[] = [];
  return {
    name: 'mock probe',
    available: true,
    calls,
    securityCalls,
    probe: async (files, req) => {
      calls.push([...files]);
      if (req !== undefined) securityCalls.push({ ...req, paths: [...req.paths] });
      return { files: files.map((f) => answer(f)), system, ...(req !== undefined ? { security: security === undefined ? null : security(req) } : {}), error: null };
    },
  };
}

// ---------------------------------------------------------------------------
// 005B.2B: simulated Windows drive and synthetic security data (confined fixtures)
// ---------------------------------------------------------------------------

/** Synthetic SIDs (not real accounts). */
export const SID = {
  user: 'S-1-5-21-1111111111-2222222222-3333333333-1001',
  otherUser: 'S-1-5-21-1111111111-2222222222-3333333333-1002',
  users: 'S-1-5-32-545',
  authenticatedUsers: 'S-1-5-11',
  everyone: 'S-1-1-0',
} as const;

/** Contract A exactly (protected, three explicit Full control OICI entries). */
export const SDDL_A = `O:${SID.user}G:${SID.user}D:PAI(A;OICI;FA;;;${SID.user})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
/** Contract B / C exactly (inherited from a contract A root). */
export const SDDL_B = `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;${SID.user})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)`;
/** A drive root with the documented Windows defaults (owner TrustedInstaller; Authenticated Users create-folder on itself only). */
export const SDDL_DRIVE_ROOT = 'O:S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464G:S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464D:PAI(A;OICI;FA;;;BA)(A;OICIIO;GA;;;CO)(A;OICI;FA;;;SY)(A;OICI;0x1200a9;;;BU)(A;OICIIO;SDGXGWGR;;;AU)(A;;LC;;;AU)';
/** A folder created below a drive root with default (inherited) permissions: not private. */
export const SDDL_DEFAULT_INHERITED = `O:${SID.user}G:${SID.user}D:AI(A;ID;FA;;;${SID.user})(A;OICIIOID;GA;;;CO)(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;0x1200a9;;;BU)(A;ID;0x1301bf;;;AU)(A;OICIIOID;SDGXGWGR;;;AU)`;
/** A dedicated home inheriting the profile's permissions (contract D met). */
export const SDDL_HOME = `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${SID.user})`;

export const TOKEN = { userSid: SID.user, groupSids: [SID.users, SID.authenticatedUsers, SID.everyone], elevated: false };

export interface SecurityFixtureOptions {
  token?: SecurityProbeResult['token'];
  volume?: SecurityProbeResult['volume'];
  /** Per simulated or host path (case-insensitive): a replacement result. */
  paths?: Record<string, Partial<SecurityPathResult> | null>;
  /** Default SDDL by role. */
  driveRoot?: string;
  ancestor?: string;
  workRoot?: string;
  attempts?: string;
  home?: string;
  /** The simulated work root, so the fixture can tell it from its ancestors (default C:\\BoardroomRuntime). */
  workRootPath?: string;
}

/**
 * Synthetic security answers, by role: drive root, other ancestors, the work
 * root, attempts\ (chain positions) and dedicated homes (after the chain).
 * Mirrors the probe's taint rule: nothing below a reparse point is read.
 */
export function securityFixture(o: SecurityFixtureOptions = {}): (r: SecurityProbeRequest) => SecurityProbeResult {
  return (r) => {
    let taint = false;
    const paths = r.paths.map((p, k): SecurityPathResult | null => {
      const inChain = k < r.chainLength;
      if (inChain && taint) return { attributes: null, sddl: null, error: 'skipped-below-reparse-point' };
      const wr = (o.workRootPath ?? 'C:\\BoardroomRuntime').toLowerCase();
      const lp = p.toLowerCase();
      const role = !inChain ? (o.home ?? SDDL_HOME) : k === 0 ? (o.driveRoot ?? SDDL_DRIVE_ROOT) : lp === wr ? (o.workRoot ?? SDDL_A) : lp === `${wr}\\attempts` ? (o.attempts ?? SDDL_B) : (o.ancestor ?? SDDL_DRIVE_ROOT);
      const base: SecurityPathResult = { attributes: 0x10, sddl: role, error: null };
      const key = Object.keys(o.paths ?? {}).find((x) => x.toLowerCase() === p.toLowerCase());
      if (key === undefined) return base;
      const over = o.paths![key];
      if (over === null) return null;
      const res = { ...base, ...over };
      if (inChain && (res.error === 'reparse-point' || res.error === 'attributes-unavailable')) taint = true;
      return res;
    });
    return { token: o.token === undefined ? TOKEN : o.token, volume: o.volume === undefined ? { driveType: 'Fixed', driveFormat: 'NTFS' } : o.volume, paths, error: null };
  };
}

/** A reparse point as the probe reports it (attributes include 0x400; access list not read). */
export const REPARSE: Partial<SecurityPathResult> = { attributes: 0x410, sddl: null, error: 'reparse-point' };

/**
 * A simulated Windows drive inside the fixture: X:\a\b maps to
 * <fixture>/drive-X/a/b. Every work-root read goes through it, so nothing
 * outside the fixture (the real C:\ or the real profile) is ever touched.
 */
export function fixtureDriveIo(base: string): WorkRootIo & { hostOf: (p: string) => string } {
  const hostOf = (p: string): string => {
    const m = /^([A-Za-z]):(?:[\\/](.*))?$/.exec(p);
    if (m === null) throw Object.assign(new Error('outside the simulated drive'), { code: 'ENOENT' });
    const rest = (m[2] ?? '').split(/[\\/]+/).filter((x) => x.length > 0);
    return path.join(base, `drive-${m[1]!.toUpperCase()}`, ...rest);
  };
  const realBase = (): string => fs.realpathSync.native(base);
  return {
    hostOf,
    lstat: (p) => fs.lstatSync(hostOf(p)),
    identity: (p) => {
      try {
        const st = fs.lstatSync(hostOf(p), { bigint: true });
        return st.isSymbolicLink() || !st.isDirectory() ? null : `${st.dev}:${st.ino}`;
      } catch {
        return null;
      }
    },
    realpath: (p) => {
      const real = fs.realpathSync.native(hostOf(p));
      const rb = realBase();
      const rel = path.relative(rb, real);
      if (rel.startsWith('..') || path.isAbsolute(rel)) return real; // resolved outside the simulated drive
      const [drive, ...rest] = rel.split(path.sep);
      return `${drive!.replace(/^drive-/, '')}:\\${rest.join('\\')}`;
    },
    readdir: (p) => fs.readdirSync(hostOf(p)),
    readSmallFile: (p, max) => {
      try {
        const st = fs.lstatSync(hostOf(p));
        if (!st.isFile() || st.size > max) return null;
        return fs.readFileSync(hostOf(p), 'utf8');
      } catch {
        return null;
      }
    },
  };
}

/** Creates the simulated drive C:\ inside a fixture folder. */
export function simulatedDrive(root: string, letter = 'C'): WorkRootIo & { hostOf: (p: string) => string } {
  fs.mkdirSync(path.join(root, `drive-${letter}`), { recursive: true });
  return fixtureDriveIo(root);
}

/** Synthetic ownership evidence for confined tests only (production has none before step S3). */
export function syntheticEvidence(proves = true): WorkRootOwnershipEvidence {
  return { kind: 'synthetic-test-only', provesCreation: () => proves };
}

/** Builds a Boardroom-shaped work root on the simulated drive (marker + attempts\), as step S4 would. */
export function buildWorkRoot(io: { hostOf: (p: string) => string }, w: string, opts: { marker?: string | null; attempts?: boolean } = {}): void {
  const host = io.hostOf(w);
  fs.mkdirSync(host, { recursive: true });
  if (opts.attempts !== false) fs.mkdirSync(path.join(host, 'attempts'));
  const marker = opts.marker === undefined ? JSON.stringify({ schema: 'boardroom-work-root', version: 1, rootId: '3f2c8a4e-1b7d-4c2a-9e5f-0a1b2c3d4e5f', createdBy: 'test fixture', note: 'synthetic' }) : opts.marker;
  if (marker !== null) fs.writeFileSync(path.join(host, 'boardroom-work-root.json'), marker);
}

export interface SnapshotEntry {
  size: number;
  mtimeMs: number;
  content: string;
}

/** Content snapshot of every file under a directory. */
export function snapshotTree(dir: string): Map<string, SnapshotEntry> {
  const out = new Map<string, SnapshotEntry>();
  const walk = (d: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const st = fs.statSync(p);
        out.set(p, { size: st.size, mtimeMs: st.mtimeMs, content: fs.readFileSync(p, 'latin1') });
      }
    }
  };
  walk(dir);
  return out;
}

const PROCESS_FUNCTIONS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;

/**
 * Record every child_process call made while `fn` runs, without letting any
 * of them start a process. Patches the built-in module and re-syncs its ESM
 * exports so modules that imported the functions see the recorder too.
 */
export async function withProcessRecorder<T>(fn: () => Promise<T>): Promise<{ result: T; calls: { fn: string; file: string }[] }> {
  const require = createRequire(import.meta.url);
  const cp = require('node:child_process') as Record<string, unknown>;
  const saved = new Map<string, unknown>();
  const calls: { fn: string; file: string }[] = [];
  for (const name of PROCESS_FUNCTIONS) {
    saved.set(name, cp[name]);
    cp[name] = (file: unknown) => {
      calls.push({ fn: name, file: String(file) });
      throw new Error(`process creation blocked by test recorder (${name})`);
    };
  }
  syncBuiltinESMExports();
  try {
    const result = await fn();
    return { result, calls };
  } finally {
    for (const [name, f] of saved) cp[name] = f;
    syncBuiltinESMExports();
  }
}

/**
 * A directory link without administrator rights: an NTFS junction on Windows
 * (the case Boardroom must refuse on Eric's PC), a symbolic link elsewhere.
 */
export function makeDirLink(target: string, link: string): void {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(target, link, IS_WINDOWS ? 'junction' : 'dir');
}

/**
 * Standard assessment options for a fake Windows layout. Every work-root
 * read is confined to a simulated drive inside the fixture (R24 pattern);
 * production code never supplies workRootIo.
 */
export function fakeOpts(w: FakeWindows, extra: Partial<ReadinessOptions> = {}): ReadinessOptions {
  return { platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: NULL_PROBE, workRootIo: simulatedDrive(w.root), ...extra };
}

/** The simulated drive of a fake Windows layout (same mapping as fakeOpts). */
export function driveOf(w: FakeWindows): WorkRootIo & { hostOf: (p: string) => string } {
  return simulatedDrive(w.root);
}

export const WORK_ROOT = 'C:\\BoardroomRuntime';

/**
 * Everything a provider needs for the top offline readiness level in a
 * confined fixture: verified publisher (mock probe), synthetic security data
 * for the work root and the homes, a Boardroom-shaped work root on the
 * simulated drive with synthetic ownership evidence (test only), and an
 * approved identity for the given executable.
 */
export function readyOptions(w: FakeWindows, exe: string, sha256: string, extra: Partial<ReadinessOptions> = {}, security: SecurityFixtureOptions = {}): ReadinessOptions {
  const drive = driveOf(w);
  if (!fs.existsSync(drive.hostOf(WORK_ROOT))) buildWorkRoot(drive, WORK_ROOT);
  const probe = mockProbe((f) => (f === exe ? ANTHROPIC_VALID : null), null, securityFixture(security));
  return fakeOpts(w, {
    probe,
    workRootIo: drive,
    workRootOverride: WORK_ROOT,
    workRootOwnershipEvidence: syntheticEvidence(),
    approvedIdentities: [{ provider: 'claude', sha256, publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }],
    ...extra,
  });
}

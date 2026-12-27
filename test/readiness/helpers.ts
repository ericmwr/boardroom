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
import { type FileProbeResult, type MetadataProbe, type SecurityPathResult, type SecurityProbeRequest, type SecurityProbeResult, type SystemProbeResult } from '../../src/readiness/metadata-probe.ts';
import type { WorkRootIo, WorkRootOwnershipEvidence } from '../../src/readiness/work-root.ts';
import { NATIVE_VERIFIED_BYTES_IO, NATIVE_VERIFIED_READ_IO, type FsGuard } from '../../src/readiness/fs-guard.ts';
import { homesGuard } from '../../src/readiness/homes.ts';
import { HOME_MARKER_FILE, markerContent, TEMPLATES } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS, type ReadinessProvider } from '../../src/readiness/types.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');
export const IS_WINDOWS = process.platform === 'win32';
/** The original lstat, captured before any recorder runs: the emulated probe's own reads are not Boardroom's reads. */
const rawLstat = fs.lstatSync;

/** Synthetic values that must never appear in any output. */
export const SENTINELS: Readonly<Record<string, string>> = {
  OPENAI_API_KEY: 'SENTINEL-readiness-openai-4b01',
  ANTHROPIC_API_KEY: 'SENTINEL-readiness-anthropic-4b02',
  XAI_API_KEY: 'SENTINEL-readiness-xai-4b03',
  GROK_CLAUDE_SKILLS_ENABLED: 'SENTINEL-readiness-grokcompat-4b04',
};

/** Content placed in fake personal provider files; must never be copied. */
export const PERSONAL_SENTINEL = 'SENTINEL-personal-config-4b05';

/**
 * 005B.2E: every folder tempDir() creates is a physical fixture root (a real
 * folder of the host). The emulated probe tells physical fixture paths from
 * simulated drive paths by this registry, never by the form of the path: on
 * native Windows both have drive letters.
 */
const PHYSICAL_FIXTURE_ROOTS: string[] = [];

export function tempDir(prefix: string): string {
  // A hyphenated name keeps long POSIX paths from resembling base64 in the report scanner.
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `br-ready-${prefix}-`));
  PHYSICAL_FIXTURE_ROOTS.push(d);
  return d;
}

/** The physical fixture roots registered so far (005B.2E). */
export function physicalFixtureRoots(): readonly string[] {
  return PHYSICAL_FIXTURE_ROOTS;
}

/**
 * How the emulated probe answers a node path (005B.2E):
 * - physical: inside a registered physical fixture root, or one of the host
 *   folders above such a root (the drive root, the temporary folder...):
 *   answered from the host file system, as the real probe would;
 * - simulated: any other drive-letter path while a simulated drive is
 *   bound: answered from the simulated drive inside the fixture;
 * - physical also for any other non-drive-letter path (POSIX hosts);
 * - unmapped: a drive-letter path with no simulated drive bound
 *   (answered as unreadable).
 * Drive-letter paths compare with Windows rules (case-insensitive), others
 * with POSIX rules, whatever the host platform is.
 */
export type FixturePathKind = 'physical' | 'simulated' | 'unmapped';

const DRIVE_FORM = /^[A-Za-z]:[\\/]/;

function relation(p: string, root: string): 'inside' | 'above' | 'unrelated' {
  const win = DRIVE_FORM.test(p);
  if (win !== DRIVE_FORM.test(root)) return 'unrelated';
  const api = win ? path.win32 : path.posix;
  const a = win ? api.normalize(p).toLowerCase() : api.normalize(p);
  const b = win ? api.normalize(root).toLowerCase() : api.normalize(root);
  const under = (x: string, base: string): boolean => {
    const rel = api.relative(base, x);
    return rel === '' || (!rel.startsWith('..') && !api.isAbsolute(rel));
  };
  if (under(a, b)) return 'inside';
  if (under(b, a)) return 'above';
  return 'unrelated';
}

export function classifyFixturePath(p: string, physicalRoots: readonly string[], simulatedDriveBound: boolean): { kind: FixturePathKind; aboveFixture: boolean } {
  let above = false;
  for (const r of physicalRoots) {
    const rel = relation(p, r);
    if (rel === 'inside') return { kind: 'physical', aboveFixture: false };
    if (rel === 'above') above = true;
  }
  if (above) return { kind: 'physical', aboveFixture: true };
  if (!DRIVE_FORM.test(p)) return { kind: 'physical', aboveFixture: false };
  return { kind: simulatedDriveBound ? 'simulated' : 'unmapped', aboveFixture: false };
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

/**
 * Fixture setup only (010A): complete dedicated homes below a providers root,
 * written directly. It says nothing about the initialization, which the r38
 * tests cover; inspection tests need homes that merely exist.
 */
export function buildHomes(root: string, providers: readonly ReadinessProvider[] = READINESS_PROVIDERS): string {
  for (const p of providers) {
    writeFile(path.join(root, p, HOME_MARKER_FILE), markerContent(p));
    for (const t of TEMPLATES[p]) writeFile(path.join(root, p, t.fileName), t.content);
  }
  return root;
}

/** The default providers root of a fake Windows profile. */
export const providersRootOf = (w: FakeWindows): string => path.join(w.localAppData, 'Boardroom', 'providers');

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

/** The nested npm layout of @openai/codex on Windows x64; the executable is synthetic and only hashed. */
export function installFakeCodexNpm(w: FakeWindows, version = '0.180.0'): string {
  const pkg = path.join(w.npmPrefix, 'node_modules', '@openai', 'codex');
  writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version, bin: { codex: 'bin/codex.js' } }));
  writeFile(path.join(pkg, 'bin', 'codex.js'), '#!/usr/bin/env node\n');
  writeFile(path.join(w.npmPrefix, 'codex.cmd'), npmCmdShim('node_modules/@openai/codex/bin/codex.js', true));
  const platformPkg = path.join(pkg, 'node_modules', '@openai', 'codex-win32-x64');
  writeFile(path.join(platformPkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version: `${version}-win32-x64` }));
  return writeFakeExe(path.join(platformPkg, 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe'));
}

export function probeResult(over: Partial<FileProbeResult> = {}): FileProbeResult {
  return { signatureStatus: null, signerSubject: null, timestamped: null, fileVersion: null, productVersion: null, companyName: null, productName: null, originalFilename: null, error: null, ...over };
}

export const ANTHROPIC_VALID = probeResult({ signatureStatus: 'Valid', signerSubject: 'CN="Anthropic, PBC", O="Anthropic, PBC", L=San Francisco, S=California, C=US', timestamped: true, fileVersion: '2.1.322.0', productVersion: '2.1.322.0', companyName: 'Anthropic, PBC' });

/** Where the official Windows installer puts Grok Build; the executable is synthetic and only hashed. */
export function installFakeGrok(w: FakeWindows): string {
  return writeFakeExe(path.join(w.profile, '.grok', 'bin', 'grok.exe'));
}

export const XCORP_VALID = probeResult({ signatureStatus: 'Valid', signerSubject: 'CN=X Corp., O=X Corp., L=Bastrop, S=Texas, C=US', timestamped: true });

export const OPENAI_VALID = probeResult({ signatureStatus: 'Valid', signerSubject: 'CN="OpenAI OpCo, LLC", O="OpenAI OpCo, LLC", L=San Francisco, S=California, C=US', timestamped: true });

/** Maps a simulated drive-letter path to its host path inside a fixture. */
export type HostOf = (p: string) => string;

/** Answers a security request; drive maps simulated drive-letter paths (null when no simulated drive is bound). */
export type SecurityAnswer = (r: SecurityProbeRequest, drive: HostOf | null) => SecurityProbeResult | null;

export type MockProbe = MetadataProbe & { calls: string[][]; securityCalls: SecurityProbeRequest[]; drive: HostOf | null };

/**
 * A mock metadata probe that records what it was asked and answers from a
 * function. Security: by default the emulated probe (securityFixture());
 * null = the probe gives no security answer.
 */
export function mockProbe(answer: (file: string) => FileProbeResult | null, system: SystemProbeResult | null = null, security?: SecurityAnswer | null): MockProbe {
  const calls: string[][] = [];
  const securityCalls: SecurityProbeRequest[] = [];
  const sec = security === undefined ? securityFixture() : security;
  const probe: MockProbe = {
    name: 'mock probe',
    available: true,
    calls,
    securityCalls,
    drive: null,
    probe: async (files, req) => {
      calls.push([...files]);
      fsLog?.push({ op: 'probe', path: '' });
      if (req !== undefined) securityCalls.push({ ...req, nodes: req.nodes.map((n) => ({ ...n })) });
      return { files: files.map((f) => answer(f)), system, ...(req !== undefined ? { security: sec === null ? null : sec(req, probe.drive) } : {}), error: null };
    },
  };
  return probe;
}

/** The emulated probe with no file answers (the default probe of fakeOpts). */
export function emulatedProbe(security: SecurityFixtureOptions = {}): MockProbe {
  return mockProbe(() => null, null, securityFixture(security));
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

/** A file inheriting a private folder's permissions (contract J on the work-root journal; 005B.3D). */
export const SDDL_PRIVATE_FILE = `O:${SID.user}G:${SID.user}D:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;FA;;;${SID.user})`;

export const TOKEN = { userSid: SID.user, groupSids: [SID.users, SID.authenticatedUsers, SID.everyone], elevated: false };

export interface SecurityFixtureOptions {
  token?: SecurityProbeResult['token'];
  volume?: SecurityProbeResult['volume'];
  /** Per node path (simulated or host, case-insensitive): a replacement result (null = malformed entry). */
  paths?: Record<string, Partial<SecurityPathResult> | null>;
  /** Default SDDL by role. */
  driveRoot?: string;
  ancestor?: string;
  workRoot?: string;
  attempts?: string;
  home?: string;
  /**
   * 005B.3D: physical folders at or below the fake profile (segments
   * Users\tester) answer with this access list (default SDDL_HOME: private
   * to the user, contract J), and files requested with fileAcl with
   * privateFile (default SDDL_PRIVATE_FILE).
   */
  private?: string;
  privateFile?: string;
  /** The simulated work root, so the fixture can tell it from its ancestors (default C:\\BoardroomRuntime). */
  workRootPath?: string;
  /** Physical fixture roots (default: every folder tempDir() created; 005B.2E). */
  physicalRoots?: readonly string[];
  /** Host path of a physical node path (default: the path itself). Lets a POSIX host emulate Windows-form physical fixture paths (R32). */
  physicalHostOf?: (p: string) => string;
}

const HOME_NAMES = new Set(['codex', 'claude', 'grok']);

/**
 * The emulated probe (005B.2C): answers a tree request the way the real
 * probe script does, from the fixture's real file system (simulated drive
 * paths through the bound drive): a node is inspected only when its parent
 * node is a plain directory; absent = not-found; a link = reparse point
 * (0x410, no access list); a directory = 0x10 with an SDDL by role; a file
 * = 0x20 with no access list. Overrides replace a node's answer, and the
 * parent rule then applies to its children exactly as in the script.
 * Which file system answers a node is decided by classifyFixturePath
 * (005B.2E): registered physical fixture paths from the host, other
 * drive-letter paths from the simulated drive, never by path form alone.
 */
export function securityFixture(o: SecurityFixtureOptions = {}): SecurityAnswer {
  return (r, drive) => {
    const wr = (o.workRootPath ?? 'C:\\BoardroomRuntime').toLowerCase();
    const ok: boolean[] = [];
    const paths = r.nodes.map((n, i): SecurityPathResult | null => {
      let res: SecurityPathResult | null;
      if (n.parent >= 0 && ok[n.parent] !== true) res = { attributes: null, sddl: null, error: 'skipped-unverified-parent' };
      else {
        const isDrive = DRIVE_FORM.test(n.path);
        const cls = classifyFixturePath(n.path, o.physicalRoots ?? PHYSICAL_FIXTURE_ROOTS, drive !== null);
        let host: string | null = null;
        try {
          host = cls.kind === 'physical' ? (o.physicalHostOf ?? ((x: string) => x))(n.path) : cls.kind === 'simulated' ? drive!(n.path) : null;
        } catch {
          host = null;
        }
        // A host folder above the fixture that the simulated drive also holds (other than the drive root) is ambiguous: refuse it.
        if (cls.aboveFixture && drive !== null && isDrive && path.win32.parse(n.path).root.toLowerCase() !== path.win32.normalize(n.path).toLowerCase()) {
          let simulatedExists = false;
          try {
            rawLstat(drive(n.path));
            simulatedExists = true;
          } catch {
            simulatedExists = false;
          }
          if (simulatedExists) throw new Error(`ambiguous fixture path ${n.path}: both a host folder above the fixture and a simulated-drive folder`);
        }
        let st: fs.Stats | null = null;
        let code: string | null = null;
        if (host === null) code = 'EACCES';
        else {
          try {
            st = rawLstat(host);
          } catch (e) {
            code = (e as NodeJS.ErrnoException).code ?? 'error';
          }
        }
        const lp = n.path.toLowerCase();
        const sep = isDrive ? '\\' : '/';
        const segs = lp.split(/[\\/]+/).filter((x) => x.length > 0);
        const isHome = cls.kind === 'physical' && segs.length >= 2 && HOME_NAMES.has(segs[segs.length - 1]!) && segs[segs.length - 2] === 'providers';
        const ui = segs.findIndex((x, k) => x === 'users' && segs[k + 1] === 'tester');
        const inProfile = cls.kind === 'physical' && ui >= 0 && segs.length >= ui + 2;
        const role = n.parent === -1 ? (o.driveRoot ?? SDDL_DRIVE_ROOT) : lp === wr ? (o.workRoot ?? SDDL_A) : lp === `${wr}${sep}attempts` ? (o.attempts ?? SDDL_B) : isHome ? (o.home ?? SDDL_HOME) : inProfile ? (o.private ?? SDDL_HOME) : (o.ancestor ?? SDDL_DRIVE_ROOT);
        if (st === null) res = { attributes: null, sddl: null, error: code === 'ENOENT' || code === 'ENOTDIR' ? 'not-found' : 'attributes-unavailable' };
        else if (st.isSymbolicLink()) res = { ...(REPARSE as SecurityPathResult) };
        else if (st.isDirectory()) res = { attributes: 0x10, sddl: n.acl ? role : null, error: null };
        else res = { attributes: 0x20, sddl: n.fileAcl === true ? (o.privateFile ?? SDDL_PRIVATE_FILE) : null, error: null };
      }
      const key = Object.keys(o.paths ?? {}).find((x) => x.toLowerCase() === n.path.toLowerCase());
      if (key !== undefined) {
        const over = o.paths![key];
        res = over === null ? null : { ...(res ?? { attributes: null, sddl: null, error: null }), ...over };
      }
      ok[i] = res !== null && res.attributes !== null && (res.attributes & 0x10) !== 0 && (res.attributes & 0x400) === 0 && (res.error === null || res.error === 'acl-unavailable');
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
    leafIdentity: (p) => {
      try {
        const st = fs.lstatSync(hostOf(p), { bigint: true });
        return st.isFile() ? `${st.dev}:${st.ino}` : null;
      } catch {
        return null;
      }
    },
    openRead: (p, max) => {
      try {
        return NATIVE_VERIFIED_READ_IO.openRead(hostOf(p), max);
      } catch {
        return null;
      }
    },
    // 005B.3D: identities (dev:ino:birthtime) and verified marker bytes, from the simulated drive only.
    bigStat: (p) => {
      try {
        return fs.lstatSync(hostOf(p), { bigint: true });
      } catch {
        return null;
      }
    },
    // 005B.3D.1: the shared opened-file validation, on the simulated drive only.
    openedFile: {
      lstat: (p) => NATIVE_VERIFIED_BYTES_IO.openedFile.lstat(hostOf(p)),
      openRead: (p) => NATIVE_VERIFIED_BYTES_IO.openedFile.openRead(hostOf(p)),
      fstat: (fd) => NATIVE_VERIFIED_BYTES_IO.openedFile.fstat(fd),
      read: (fd, buf, off, len, pos) => NATIVE_VERIFIED_BYTES_IO.openedFile.read(fd, buf, off, len, pos),
      close: (fd) => NATIVE_VERIFIED_BYTES_IO.openedFile.close(fd),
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
  // 011B: fixtures hold synthetic programs, so no identity is approved unless the test names one; never the repository's own list.
  // 005B.3D: writer presence is answered by the test (no writer), never by a real pipe or socket.
  const o: ReadinessOptions = { platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: emulatedProbe(), workRootIo: simulatedDrive(w.root), journalWriterPresence: async () => ({ kind: 'none' }), approvedIdentities: [], ...extra };
  bindDrive(o.probe, o.workRootIo);
  return o;
}

/** Lets an emulated probe see the simulated drive of the run (no effect on other probes). */
export function bindDrive<T extends MetadataProbe | undefined>(probe: T, io: unknown): T {
  const hostOf = (io as { hostOf?: HostOf } | undefined)?.hostOf;
  if (probe !== undefined && 'drive' in probe && (probe as MockProbe).drive === null && typeof hostOf === 'function') (probe as MockProbe).drive = hostOf;
  return probe;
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
  probe.drive = drive.hostOf;
  return fakeOpts(w, {
    probe,
    workRootIo: drive,
    workRootOverride: WORK_ROOT,
    workRootOwnershipEvidence: syntheticEvidence(),
    approvedIdentities: [{ provider: 'claude', sha256, publisher: 'Anthropic, PBC', version: '2.1.322', approvedIn: 'test' }],
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// 005B.2C: file-system operation recording (ordering evidence)
// ---------------------------------------------------------------------------

export interface FsOp {
  op: 'probe' | 'lstat' | 'stat' | 'readdir' | 'open' | 'readFile' | 'realpath' | 'exists';
  path: string;
}

let fsLog: FsOp[] | null = null;

const RECORDED: readonly [string, FsOp['op']][] = [
  ['lstatSync', 'lstat'],
  ['statSync', 'stat'],
  ['readdirSync', 'readdir'],
  ['openSync', 'open'],
  ['readFileSync', 'readFile'],
  ['existsSync', 'exists'],
];

/**
 * Records, in order, every synchronous file-system call made while fn runs
 * (through the built-in module, so production code and the confined test
 * I/O are both covered), together with each mock-probe run ('probe'). The
 * calls still happen; nothing is blocked.
 */
export async function withFsRecorder<T>(fn: () => Promise<T>): Promise<{ result: T; ops: FsOp[] }> {
  const require = createRequire(import.meta.url);
  const nfs = require('node:fs') as Record<string, unknown> & { realpathSync: Record<string, unknown> };
  const saved = new Map<string, unknown>();
  const ops: FsOp[] = [];
  for (const [name, op] of RECORDED) {
    const orig = nfs[name] as (...a: unknown[]) => unknown;
    saved.set(name, orig);
    nfs[name] = function (this: unknown, ...args: unknown[]) {
      if (typeof args[0] === 'string') ops.push({ op, path: args[0] });
      return orig.apply(this, args);
    };
  }
  const origNative = nfs.realpathSync.native as (...a: unknown[]) => unknown;
  nfs.realpathSync.native = (...args: unknown[]) => {
    if (typeof args[0] === 'string') ops.push({ op: 'realpath', path: args[0] });
    return origNative(...args);
  };
  syncBuiltinESMExports();
  fsLog = ops;
  try {
    const result = await fn();
    return { result, ops: [...ops] };
  } finally {
    fsLog = null;
    for (const [name, f] of saved) nfs[name] = f;
    nfs.realpathSync.native = origNative;
    syncBuiltinESMExports();
  }
}

/**
 * An lstat-only guard for tests of home logic that does not concern the
 * probe (the POSIX rule). Production on Windows never builds a guard
 * without the probe tree (assess.ts, homesGuard).
 */
export function nodeGuard(): FsGuard {
  return homesGuard('linux', null);
}

// ---------------------------------------------------------------------------
// 005B.2E: fixture removal that never traverses a reparse point
// ---------------------------------------------------------------------------

export interface SafeRemoval {
  /** True when the whole fixture was removed. */
  removed: boolean;
  /** Entries left in place, with the reason (nothing beneath them was touched). */
  left: { path: string; reason: string }[];
  /** Every removal performed, in order (for tests of the remover itself). */
  ops: { op: 'rmdir' | 'unlink'; path: string; link: boolean }[];
}

export interface SafeRemoveIo {
  readdir: (p: string) => fs.Dirent[];
  lstat: (p: string) => fs.Stats;
  rmdir: (p: string) => void;
  unlink: (p: string) => void;
}

const NATIVE_REMOVE_IO: SafeRemoveIo = {
  readdir: (p) => fs.readdirSync(p, { withFileTypes: true }),
  lstat: (p) => fs.lstatSync(p),
  rmdir: (p) => fs.rmdirSync(p),
  unlink: (p) => fs.unlinkSync(p),
};

/**
 * Removes a disposable fixture without ever entering a link, junction or
 * other reparse point (005B.2E, RW-W29 cleanup finding):
 * - an entry is a link when either detection says so: the directory
 *   listing's type (on Windows libuv types every entry that carries the
 *   ReparsePoint attribute as a link, from the listing itself, without
 *   opening it) or lstat (which on Windows does not report a junction to a
 *   volume GUID path as a link, and may follow it or fail);
 * - a link is removed as the entry itself (rmdir, else unlink; both open
 *   the reparse point, never its target) and never listed;
 * - a folder is entered only when the listing and lstat both say plain
 *   directory; anything unexpected (lstat failure, disagreement, failed
 *   removal) is left in place with its reason, and nothing beneath it or
 *   above it is forced;
 * - removal is never recursive at the file-system level (no rmSync with
 *   recursive), so no single call can reach outside what was listed.
 * The root must be a direct child of the expected parent (the temporary
 * folder by default) whose name starts with "br-".
 */
export function removeFixtureSafely(root: string, o: { parent?: string; io?: SafeRemoveIo } = {}): SafeRemoval {
  const io = o.io ?? NATIVE_REMOVE_IO;
  const parent = o.parent ?? os.tmpdir();
  const out: SafeRemoval = { removed: false, left: [], ops: [] };
  if (path.dirname(root) !== parent || !path.basename(root).startsWith('br-')) {
    out.left.push({ path: root, reason: 'not a disposable fixture folder (refused)' });
    return out;
  }
  const leave = (p: string, reason: string): false => {
    out.left.push({ path: p, reason });
    return false;
  };
  const removeLink = (p: string): boolean => {
    try {
      io.rmdir(p);
      out.ops.push({ op: 'rmdir', path: p, link: true });
      return true;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'ENOTDIR') return leave(p, `link not removed (${code ?? 'error'})`);
    }
    try {
      io.unlink(p);
      out.ops.push({ op: 'unlink', path: p, link: true });
      return true;
    } catch (e) {
      return leave(p, `link not removed (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    }
  };
  const removeDir = (dir: string): boolean => {
    let entries: fs.Dirent[];
    try {
      entries = io.readdir(dir);
    } catch (e) {
      return leave(dir, `not listed (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    }
    let all = true;
    for (const d of entries) {
      const p = path.join(dir, d.name);
      if (d.isSymbolicLink()) {
        all = removeLink(p) && all;
        continue;
      }
      let st: fs.Stats;
      try {
        st = io.lstat(p);
      } catch (e) {
        all = leave(p, `lstat failed (${(e as NodeJS.ErrnoException).code ?? 'error'}); not entered`) && all;
        continue;
      }
      if (st.isSymbolicLink()) all = removeLink(p) && all;
      else if (d.isDirectory() && st.isDirectory()) all = removeDir(p) && all;
      else if (d.isFile() && st.isFile()) {
        try {
          io.unlink(p);
          out.ops.push({ op: 'unlink', path: p, link: false });
        } catch (e) {
          all = leave(p, `file not removed (${(e as NodeJS.ErrnoException).code ?? 'error'})`) && all;
        }
      } else all = leave(p, 'the listing and lstat disagree, or an unexpected type; not entered') && all;
    }
    if (!all) return false;
    try {
      io.rmdir(dir);
      out.ops.push({ op: 'rmdir', path: dir, link: false });
      return true;
    } catch (e) {
      return leave(dir, `folder not removed (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    }
  };
  let st: fs.Stats;
  try {
    st = io.lstat(root);
  } catch (e) {
    leave(root, `lstat failed (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    return out;
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    leave(root, 'the fixture root is not a plain folder; not entered');
    return out;
  }
  out.removed = removeDir(root);
  return out;
}

/**
 * Runs a test body with a disposable fixture and removes it safely
 * afterwards. A failure of the body is reported first and is never hidden
 * by the cleanup; a fixture that could not be removed fails the test
 * separately, naming what was left in place.
 */
export async function withDisposableFixture<T>(root: string, body: (root: string) => Promise<T> | T, io?: SafeRemoveIo): Promise<T> {
  let result: T | undefined;
  let failure: unknown = null;
  let failed = false;
  try {
    result = await body(root);
  } catch (e) {
    failure = e;
    failed = true;
  }
  const removal = removeFixtureSafely(root, io === undefined ? {} : { io });
  const cleanupError = removal.removed ? null : new Error(`fixture left in place (not removed, nothing beneath a link touched): ${removal.left.map((l) => `${l.path}: ${l.reason}`).join('; ')}`);
  if (failed) {
    if (cleanupError !== null && failure instanceof Error) failure.message += `\n(cleanup also reported: ${cleanupError.message})`;
    throw failure;
  }
  if (cleanupError !== null) throw cleanupError;
  return result as T;
}

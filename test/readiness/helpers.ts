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
import { NULL_PROBE, type FileProbeResult, type MetadataProbe, type SystemProbeResult } from '../../src/readiness/metadata-probe.ts';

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
export function mockProbe(answer: (file: string) => FileProbeResult | null, system: SystemProbeResult | null = null): MetadataProbe & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    name: 'mock probe',
    available: true,
    calls,
    probe: async (files) => {
      calls.push([...files]);
      return { files: files.map((f) => answer(f)), system, error: null };
    },
  };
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

/** Standard assessment options for a fake Windows layout. */
/**
 * lstat that sees only the fixture: folders above the temporary directory
 * belong to the machine running the tests (on Windows, %TEMP% lies inside the
 * real user profile) and are reported as absent. Test-only; production code
 * always uses fs.lstatSync (R24).
 */
export function fixtureOnlyLstat(w: Pick<FakeWindows, 'root'>): (p: string) => fs.Stats {
  return (p: string) => {
    if (p !== w.root && !p.startsWith(w.root + path.sep)) throw Object.assign(new Error('outside fixture'), { code: 'ENOENT' });
    return fs.lstatSync(p);
  };
}

export function fakeOpts(w: FakeWindows, extra: Partial<ReadinessOptions> = {}): ReadinessOptions {
  return { platform: 'win32', env: w.env, homeDir: w.profile, repoRoot: REPO_ROOT, probe: NULL_PROBE, isolationLstat: fixtureOnlyLstat(w), ...extra };
}

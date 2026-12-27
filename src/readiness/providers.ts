/**
 * Provider specifications for readiness discovery: command names, supported
 * installation locations, expected publishers and home variables.
 *
 * Locations are built from environment-variable roots (APPDATA,
 * LOCALAPPDATA, USERPROFILE), never from a hard-coded user name. Each
 * location states its basis: documented by the provider, taken from the
 * published package layout, or inferred.
 */
import path from 'node:path';
import { PROVIDER_HOME_VARIABLES } from '../m0/billing-guard.ts';
import type { EnvView } from './env-access.ts';
import type { InstallMethod, ReadinessProvider } from './types.ts';

export type LocationBasis = 'documented' | 'package-layout' | 'inferred';

export interface KnownLocation {
  label: string;
  installMethod: InstallMethod;
  basis: LocationBasis;
  reference: string;
  path: string;
}

export interface ProviderSpec {
  id: ReadinessProvider;
  displayName: string;
  /** Bare command name searched on PATH. */
  command: string;
  homeVariable: string;
  /**
   * Authenticode publishers that count as verified. Empty when the provider
   * documents none: a valid signature is then reported but stays unverified
   * until Eric confirms the publisher and a reviewed change adds it here.
   */
  expectedPublishers: readonly string[];
  publisherReference: string;
  /**
   * Paths of the native executable relative to an npm global prefix (the
   * folder that holds the npm .cmd launchers). Empty when the provider has no
   * npm package that ships a native executable.
   */
  npmNativeRelativePaths: readonly string[];
}

export const PROVIDER_SPECS: Readonly<Record<ReadinessProvider, ProviderSpec>> = {
  claude: {
    id: 'claude',
    displayName: 'Anthropic Claude Code',
    command: 'claude',
    homeVariable: PROVIDER_HOME_VARIABLES.claude,
    expectedPublishers: ['Anthropic, PBC'],
    publisherReference: 'code.claude.com/docs/en/setup (Windows binaries signed by "Anthropic, PBC") [003B A4]',
    // @anthropic-ai/claude-code package.json "bin": { "claude": "bin/claude.exe" } (registry, 2.1.352).
    npmNativeRelativePaths: [path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')],
  },
  codex: {
    id: 'codex',
    displayName: 'OpenAI Codex',
    command: 'codex',
    homeVariable: PROVIDER_HOME_VARIABLES.codex,
    // Not documented by OpenAI: read from the certificate of the published codex.exe 0.180.0, which is
    // byte-identical to the program on Eric's PC (012A record, section 3). It names a publisher, it approves nothing.
    expectedPublishers: ['OpenAI OpCo, LLC'],
    publisherReference: 'Certificate of codex.exe 0.180.0 from npm @openai/codex (012A record, section 3); confirmed by Eric with the merge of 012A',
    // @openai/codex bin/codex.js is a Node launcher; the native codex.exe ships in the
    // platform package (aliased @openai/codex-win32-x64 / -arm64), nested or hoisted
    // (published layout of @openai/codex 0.179.0: vendor/<triple>/bin/codex.exe).
    npmNativeRelativePaths: [
      path.join('node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe'),
      path.join('node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe'),
      path.join('node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-arm64', 'vendor', 'aarch64-pc-windows-msvc', 'bin', 'codex.exe'),
      path.join('node_modules', '@openai', 'codex-win32-arm64', 'vendor', 'aarch64-pc-windows-msvc', 'bin', 'codex.exe'),
    ],
  },
  grok: {
    id: 'grok',
    displayName: 'xAI Grok Build',
    command: 'grok',
    homeVariable: PROVIDER_HOME_VARIABLES.grok,
    // Pinned as the only accepted signer in the official Windows installer and seen on the installed grok.exe
    // by the Architect (013A). Eric's merge of 013A confirms it.
    expectedPublishers: ['X Corp.'],
    publisherReference: 'Signer that the official Grok Build Windows installer accepts; signature of the installed 2.0.25 checked by the Architect (013A record, section 3); confirmed by Eric with the merge of 013A',
    npmNativeRelativePaths: [],
  },
};

/** Supported installation locations for a provider on this platform (paths may not exist). */
export function knownLocations(provider: ReadinessProvider, platform: NodeJS.Platform, env: EnvView): KnownLocation[] {
  const out: KnownLocation[] = [];
  const spec = PROVIDER_SPECS[provider];
  if (platform === 'win32') {
    const appData = env.get('APPDATA');
    const localAppData = env.get('LOCALAPPDATA');
    const profile = env.get('USERPROFILE');
    if (appData !== undefined) {
      for (const rel of spec.npmNativeRelativePaths) {
        out.push({
          label: 'npm global package under the default npm prefix (%APPDATA%\\npm)',
          installMethod: 'npm',
          basis: 'package-layout',
          reference: 'Published npm package layout; default Windows npm prefix %APPDATA%\\npm [INFER]',
          path: path.join(appData, 'npm', rel),
        });
      }
    }
    if (provider === 'claude' && profile !== undefined) {
      out.push({
        label: 'Claude native installer location (%USERPROFILE%\\.local\\bin)',
        installMethod: 'native-installer',
        basis: 'documented',
        reference: 'code.claude.com/docs/en/setup [003B A4]',
        path: path.join(profile, '.local', 'bin', 'claude.exe'),
      });
    }
    if (provider === 'claude' && localAppData !== undefined) {
      out.push({
        label: 'WinGet command link (%LOCALAPPDATA%\\Microsoft\\WinGet\\Links)',
        installMethod: 'winget',
        basis: 'inferred',
        reference: 'WinGet portable-package link folder [INFER]; package Anthropic.ClaudeCode [003B A4]',
        path: path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'claude.exe'),
      });
    }
    if (provider === 'grok' && profile !== undefined) {
      out.push({
        label: 'Grok PowerShell installer location (%USERPROFILE%\\.grok\\bin)',
        installMethod: 'grok-installer',
        basis: 'documented',
        reference: 'Grok Build user guide, Getting started: "The PowerShell installer automatically adds %USERPROFILE%\\.grok\\bin to your User PATH"',
        path: path.join(profile, '.grok', 'bin', 'grok.exe'),
      });
    }
    return out;
  }
  // POSIX: not the target platform; listed so the tool behaves sensibly in cloud runs.
  const home = env.get('HOME');
  if (home !== undefined && provider === 'claude') {
    out.push({ label: 'Claude native installer location (~/.local/bin)', installMethod: 'native-installer', basis: 'documented', reference: '[003B A4]', path: path.join(home, '.local', 'bin', 'claude') });
  }
  if (home !== undefined && provider === 'grok') {
    out.push({ label: 'Grok installer location (~/.grok/bin)', installMethod: 'grok-installer', basis: 'documented', reference: 'Grok Build install.sh BIN_DIR', path: path.join(home, '.grok', 'bin', 'grok') });
  }
  return out;
}

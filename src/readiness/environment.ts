/**
 * Passive environment readiness: Windows build and architecture, Smart App
 * Control (where readable), current elevation, Git for Windows, personal
 * provider configuration presence, Claude managed settings presence and
 * environment-variable conflicts (names only).
 *
 * Nothing here changes a setting, requests elevation, runs Git or reads the
 * contents of any configuration.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyEnvironmentNames, type EnvView } from './env-access.ts';
import type { SystemProbeResult } from './metadata-probe.ts';
import { pathMatches } from './discovery.ts';
import { fact, unavailable, type EnvironmentReport, type Fact, type GitCandidate, type ProvidersRootInfo, type S4PreviewReport, type WorkingDirectoryReport, type WorkRootJournalReport, type WorkRootReport } from './types.ts';

export interface EnvironmentInputs {
  platform: NodeJS.Platform;
  env: EnvView;
  homeDir: string;
  providersRoot: ProvidersRootInfo;
  workRoot: WorkRootReport;
  /** Schema 4 (005B.3D). */
  workRootJournal: WorkRootJournalReport;
  /** Schema 5 (009A), advisory. */
  s4Preview: S4PreviewReport;
  workingDirectory: WorkingDirectoryReport;
  system: SystemProbeResult | null;
  probe: { name: string; ran: boolean; error: string | null };
  /** Git candidates with their version metadata (filled by the caller from the same probe run). */
  git: GitCandidate[];
  /** Injectable for tests. */
  osRelease?: string;
  osArch?: string;
  isRoot?: boolean | null;
}

function exists(p: string | null): boolean {
  if (p === null) return false;
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/** Git executables to look for (not executed). */
export function gitCandidatePaths(platform: NodeJS.Platform, env: EnvView): string[] {
  const out = new Set<string>(pathMatches('git', platform, env).filter((p) => (platform === 'win32' ? p.toLowerCase().endsWith('.exe') : true)));
  if (platform === 'win32') {
    for (const v of ['PROGRAMFILES', 'PROGRAMW6432']) {
      const pf = env.get(v);
      if (pf !== undefined) out.add(path.join(pf, 'Git', 'cmd', 'git.exe'));
    }
    const lad = env.get('LOCALAPPDATA');
    if (lad !== undefined) out.add(path.join(lad, 'Programs', 'Git', 'cmd', 'git.exe'));
  }
  return [...out].filter((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
}

/** Smart App Control from VerifiedAndReputablePolicyState: 0 off, 1 on, 2 evaluation. */
export function smartAppControlFact(platform: NodeJS.Platform, system: SystemProbeResult | null): Fact<string> {
  if (platform !== 'win32') return unavailable('not Windows');
  const raw = system?.smartAppControlRaw ?? null;
  if (raw === null) return unavailable('registry value HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy\\VerifiedAndReputablePolicyState not readable');
  const label = raw === 0 ? 'off' : raw === 1 ? 'on' : raw === 2 ? 'evaluation' : `unrecognized value ${raw}`;
  return fact(label, 'inferred', 'registry value VerifiedAndReputablePolicyState (widely used, not a documented Microsoft interface); confirm in Windows Security > App & browser control');
}

export function buildEnvironmentReport(i: EnvironmentInputs): EnvironmentReport {
  const win = i.platform === 'win32';
  const release = i.osRelease ?? os.release();
  const sys = i.system;
  const build: Fact<string> = win
    ? sys?.currentBuild !== null && sys?.currentBuild !== undefined
      ? fact(sys.ubr !== null ? `${sys.currentBuild}.${sys.ubr}` : sys.currentBuild, 'confirmed', 'registry CurrentBuild.UBR')
      : release.split('.')[2] !== undefined
        ? fact(release.split('.')[2]!, 'confirmed', 'os.release() (no update revision)')
        : unavailable('no build information')
    : unavailable('not Windows');
  const osArch = i.osArch ?? os.arch();
  const procArchW = win ? (i.env.get('PROCESSOR_ARCHITEW6432') ?? null) : null;
  const procArch = win ? (i.env.get('PROCESSOR_ARCHITECTURE') ?? null) : null;
  const osArchitecture: Fact<string> = win
    ? procArchW !== null
      ? fact(procArchW, 'confirmed', 'PROCESSOR_ARCHITEW6432 (this process runs under emulation)')
      : procArch !== null
        ? fact(procArch, 'confirmed', 'PROCESSOR_ARCHITECTURE')
        : fact(osArch, 'inferred', 'Node.js os.arch()')
    : fact(osArch, 'confirmed', 'Node.js os.arch()');

  let elevated: Fact<boolean>;
  if (win) {
    elevated = sys?.elevated === null || sys?.elevated === undefined ? unavailable('token membership could not be read') : fact(sys.elevated, 'confirmed', 'WindowsPrincipal.IsInRole(Administrator) for the current token (elevation is never requested)');
  } else {
    const root = i.isRoot !== undefined ? i.isRoot : typeof process.getuid === 'function' ? process.getuid() === 0 : null;
    elevated = root === null ? unavailable('uid not available') : fact(root, 'confirmed', 'effective uid');
  }

  const profile = win ? (i.env.get('USERPROFILE') ?? i.homeDir) : i.homeDir;
  const appData = win ? (i.env.get('APPDATA') ?? null) : null;
  const personal = [
    { label: 'Claude personal configuration directory (~/.claude)', path: path.join(profile, '.claude') },
    { label: 'Claude personal global config (~/.claude.json)', path: path.join(profile, '.claude.json') },
    { label: 'Codex personal home (~/.codex)', path: path.join(profile, '.codex') },
    { label: 'Grok personal home (~/.grok)', path: path.join(profile, '.grok') },
  ].map((x) => ({ ...x, present: exists(x.path) }));

  const pf = win ? (i.env.get('PROGRAMFILES') ?? null) : null;
  const managedPath = win && pf !== null ? path.join(pf, 'ClaudeCode', 'managed-settings.json') : null;
  const claudeManagedSettings: Fact<'present' | 'absent'> =
    managedPath === null ? unavailable(win ? 'ProgramFiles not set' : 'not Windows') : fact(exists(managedPath) ? 'present' : 'absent', 'inferred', '%ProgramFiles%\\ClaudeCode\\managed-settings.json (presence only; location per Claude managed-settings docs, recheck); Grok also reads part of it [003B G8]');
  const anthropicDir = appData !== null ? path.join(appData, 'Anthropic') : null;
  const anthropicProfilesDirectory: Fact<'present' | 'absent'> =
    anthropicDir === null ? unavailable(win ? 'APPDATA not set' : 'not Windows') : fact(exists(anthropicDir) ? 'present' : 'absent', 'confirmed', '%APPDATA%\\Anthropic presence only (Anthropic profiles can outrank a claude.ai sign-in [003B A3])');

  return {
    platform: i.platform,
    osRelease: fact(release, 'confirmed', 'Node.js os.release()'),
    windowsBuild: build,
    windowsDisplayVersion: win ? (sys?.displayVersion ? fact(sys.displayVersion, 'confirmed', 'registry DisplayVersion') : unavailable('registry DisplayVersion not readable')) : unavailable('not Windows'),
    windowsEdition: win ? (sys?.editionId ? fact(sys.editionId, 'confirmed', 'registry EditionID (Core = Home)') : unavailable('registry EditionID not readable')) : unavailable('not Windows'),
    osArchitecture,
    nodeArchitecture: fact(process.arch, 'confirmed', 'Node.js process.arch'),
    smartAppControl: smartAppControlFact(i.platform, sys),
    elevated,
    git: { status: i.git.length > 0 ? 'FOUND' : 'NOT_FOUND', candidates: i.git },
    claudeManagedSettings,
    anthropicProfilesDirectory,
    personalConfigurations: personal,
    envFindings: classifyEnvironmentNames(i.env),
    providersRoot: i.providersRoot,
    workRoot: i.workRoot,
    workRootJournal: i.workRootJournal,
    s4Preview: i.s4Preview,
    workingDirectory: i.workingDirectory,
    probe: i.probe,
  };
}

/**
 * Child environment allowlist (proposal section 7.2, tests T8, T9, T19).
 *
 * The child never inherits process.env. Only allowlisted names are copied
 * from the given parent environment; everything else is dropped. Credential
 * and routing names can never be added, even explicitly. process.env is never
 * mutated.
 */
import path from 'node:path';
import { isDenylistedName, PROVIDER_FIXED_VARIABLES, PROVIDER_HOME_VARIABLES, PROVIDER_PARTS_VARIABLE } from './billing-guard.ts';
import { READER_TICKET_VARIABLE } from './claude-investigation.ts';
import type { ChildEnvPlan, ProviderId } from './types.ts';

/** Names copied from the parent when present (compared case-insensitively). */
export const ENV_ALLOWLIST: readonly string[] = [
  // Windows
  'SYSTEMROOT',
  'WINDIR',
  'PATH',
  'PATHEXT',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'COMSPEC',
  // POSIX
  'HOME',
  'TMPDIR',
  'LANG',
  'LC_ALL',
];

/**
 * Names the Windows process-creation layer adds to a child environment by
 * itself (Assignment 002.3, Windows evidence for T8).
 *
 * Node.js passes the custom environment to libuv, and libuv's Windows
 * make_program_env() (deps/uv/src/win/process.c, the `required_vars` table,
 * libuv 1.52.1 bundled with Node.js 24) adds each of these names when the
 * given block lacks it, copying the value from the Boardroom process's own
 * environment with GetEnvironmentVariableW. They therefore reach the child
 * without passing through ENV_ALLOWLIST. None is a credential or a paid-
 * routing name (checked by test T8), and the list is not part of the
 * allowlist: Boardroom never copies them on purpose. Names that begin with
 * '=' (per-drive current directories) are Windows-internal and are treated
 * the same way.
 */
export const WINDOWS_RUNTIME_ADDED_NAMES: readonly string[] = [
  'HOMEDRIVE',
  'HOMEPATH',
  'LOGONSERVER',
  'PATH',
  'SYSTEMDRIVE',
  'SYSTEMROOT',
  'TEMP',
  'USERDOMAIN',
  'USERNAME',
  'USERPROFILE',
  'WINDIR',
];

/**
 * Classify a variable name seen in a child environment (names only; values
 * are never inspected). 'runtime-added' is only possible on Windows.
 */
export function classifyChildEnvName(name: string, platform: NodeJS.Platform = process.platform): 'allowlisted' | 'boardroom' | 'runtime-added' | 'unexpected' {
  const upper = name.toUpperCase();
  // Boardroom adds these itself (provider homes are never inherited, but are set by Boardroom).
  if (BOARDROOM_ADDABLE_NAMES.includes(name) || name === PROVIDER_PARTS_VARIABLE.name || Object.values(PROVIDER_FIXED_VARIABLES).some((v) => Object.hasOwn(v, name)) || Object.values(PROVIDER_HOME_VARIABLES).includes(name)) return 'boardroom';
  if (isDenylistedName(name)) return 'unexpected';
  if (ENV_ALLOWLIST.includes(upper)) return 'allowlisted';
  if (platform === 'win32' && (WINDOWS_RUNTIME_ADDED_NAMES.includes(upper) || name.startsWith('='))) return 'runtime-added';
  return 'unexpected';
}

/** Boardroom-owned names that may be added explicitly. */
export const BOARDROOM_ADDABLE_NAMES: readonly string[] = ['BOARDROOM_CHANNEL_MARKER', 'BOARDROOM_ATTEMPT_ID', READER_TICKET_VARIABLE];

export interface ChildEnvOptions {
  /** Parent environment to copy allowlisted names from. Defaults to process.env. */
  parentEnv?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  provider: ProviderId;
  /** Dedicated provider home directory (simulated in M0A). */
  providerHome?: string;
  /** Override PATH for the child (tests use a PATH with no provider directories). */
  pathOverride?: string;
  /** Extra Boardroom-owned variables (names must be in BOARDROOM_ADDABLE_NAMES). */
  extra?: Record<string, string>;
}

export function buildChildEnv(options: ChildEnvOptions): ChildEnvPlan {
  const parent = options.parentEnv ?? process.env;
  const env: Record<string, string> = {};
  const passedNames: string[] = [];
  const droppedNames: string[] = [];
  const addedNames: string[] = [];

  for (const name of Object.keys(parent)) {
    const value = parent[name];
    if (value === undefined) continue;
    const allowed = ENV_ALLOWLIST.includes(name.toUpperCase()) && !isDenylistedName(name);
    if (!allowed) {
      droppedNames.push(name);
      continue;
    }
    if (options.pathOverride !== undefined && name.toUpperCase() === 'PATH') continue;
    env[name] = value;
    passedNames.push(name);
  }

  if (options.pathOverride !== undefined) {
    env.PATH = options.pathOverride;
    addedNames.push('PATH');
  }

  if (options.provider !== 'fake' && options.providerHome !== undefined) {
    const homeVar = PROVIDER_HOME_VARIABLES[options.provider];
    env[homeVar] = options.providerHome;
    addedNames.push(homeVar);
    if (options.provider === PROVIDER_PARTS_VARIABLE.provider) {
      env[PROVIDER_PARTS_VARIABLE.name] = path.join(options.providerHome, PROVIDER_PARTS_VARIABLE.folder);
      addedNames.push(PROVIDER_PARTS_VARIABLE.name);
    }
    for (const [name, value] of Object.entries(PROVIDER_FIXED_VARIABLES[options.provider] ?? {})) {
      env[name] = value;
      addedNames.push(name);
    }
  }

  for (const [name, value] of Object.entries(options.extra ?? {})) {
    if (!BOARDROOM_ADDABLE_NAMES.includes(name) || isDenylistedName(name)) {
      throw new Error(`refusing to add non-Boardroom variable to child environment: ${name.slice(0, 40)}`);
    }
    env[name] = value;
    addedNames.push(name);
  }

  passedNames.sort();
  droppedNames.sort();
  return { env, passedNames, droppedNames, addedNames };
}

const TEMP_NAMES: readonly string[] = ['TEMP', 'TMP', 'TMPDIR'];

/**
 * The same plan with the attempt's own temporary folder (AM-5, 010B). Every
 * spelling of the parent's TEMP, TMP and TMPDIR is removed; TEMP and TMP are
 * always set, so Windows process creation adds no inherited TEMP
 * (WINDOWS_RUNTIME_ADDED_NAMES), and TMPDIR only where the plan had one.
 */
export function withAttemptTemp(plan: ChildEnvPlan, tempDir: string): ChildEnvPlan {
  const isTemp = (n: string): boolean => TEMP_NAMES.includes(n.toUpperCase());
  const env = Object.fromEntries(Object.entries(plan.env).filter(([n]) => !isTemp(n)));
  const set = Object.keys(plan.env).some((n) => n.toUpperCase() === 'TMPDIR') ? TEMP_NAMES : TEMP_NAMES.slice(0, 2);
  for (const n of set) env[n] = tempDir;
  return { env, passedNames: plan.passedNames.filter((n) => !isTemp(n)), droppedNames: plan.droppedNames, addedNames: [...plan.addedNames.filter((n) => !isTemp(n)), ...set] };
}

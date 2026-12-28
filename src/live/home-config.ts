/**
 * What may exist in a dedicated provider home after sign-in (Assignment 011A;
 * owner decision E-9; Codex since 012A, Grok since 013A).
 *
 * The provider's program owns its sign-in and state files there. Boardroom decides from
 * NAMES at the top level only which entries are the program's own and which would
 * be configuration nobody approved. It never opens, measures, hashes or
 * reports the name of anything except its own two files and the three Grok
 * entries under GROK_CHECKED (013B). An unknown name blocks: a new version that adds a file needs a reviewed change
 * here, never an automatic acceptance.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HOME_MARKER_FILE, markerContent, TEMPLATES } from '../readiness/templates.ts';

export type HomeEntryClass = 'boardroom' | 'provider-managed' | 'configuration' | 'unknown';

/** Files and folders the Claude Code documentation describes as written by Claude Code itself. */
const CLAUDE_MANAGED: ReadonlySet<string> = new Set([
  '.credentials.json', '.claude.json', '.last-cleanup',
  'backups', 'cache', 'debug', 'file-history', 'history.jsonl', 'ide', 'logs', 'paste-cache', 'plans', 'plugins', 'policy-limits.json', 'policy-limits.stamp.json', 'policy-limits.json.stamp.json',
  'projects', 'remote-settings-consent.json', 'remote-settings.json', 'session-env', 'sessions', 'shell-snapshots', 'skills', 'stats-cache.json', 'statsig', 'tasks', 'telemetry', 'todos', 'usage-data',
]);
/** Short-lived companions of the two state files (lock, backup, temporary copy). */
const CLAUDE_COMPANION = /^\.(?:claude|credentials)\.json\.(?:lock|backup|corrupted|tmp)(?:[.-][A-Za-z0-9.-]{1,64})?$/;
/** Names Claude Code reads as instructions or configuration. */
const CLAUDE_CONFIGURATION: ReadonlySet<string> = new Set(['claude.md', 'claude.local.md', 'agents.md', 'rules', 'agents', 'commands', 'output-styles', 'workflows', 'hooks', 'keybindings.json', 'themes', 'settings.local.json', 'managed-settings.json', '.mcp.json', 'mcp.json', '.claude']);


/**
 * Codex 0.180.0: names it writes itself while signing in or answering (012A
 * record, section 5). The two locks are exact names seen on Eric's PC after
 * the sign-in and found in the program's credential storage code (A-052-03,
 * 012B record, section 3). Never replace them by a pattern for lock files.
 */
const CODEX_MANAGED: ReadonlySet<string> = new Set([
  'auth.json', 'auth.json.lock', 'auth.lock', 'installation_id', 'models_cache.json', 'version.json', 'cloud-config-bundle-cache.json', 'cap_sid', 'history.jsonl', 'session_index.jsonl', 'rollout-maintenance.lock',
  'log', 'sessions', 'archived_sessions', 'shell_snapshots', 'tmp', '.tmp', '.sandbox', '.sandbox-bin', '.sandbox-secrets',
]);
const CODEX_DATABASE = /^(?:state|logs|goals|queue|memories|memories_v2|thread_history)_\d{1,3}\.sqlite(?:-wal|-shm|-journal)?$/;
/** Names Codex reads as instructions or configuration. Profiles are any `<name>.config.toml`. */
const CODEX_CONFIGURATION: ReadonlySet<string> = new Set(['agents.md', 'agents.override.md', 'rules', 'hooks', 'hooks.json', 'prompts', 'agents', 'plugins', 'memories', 'environments.toml', 'managed_config.toml', 'requirements.toml', '.agents', '.codex']);

/**
 * Grok Build 2.0.25: names found in the program and its built-in guide (013A
 * record, section 6). The sign-in files and their locks are exact names. Not listed on purpose, so they block: folders
 * into which the program would load further programs or updates (bin,
 * downloads, vendor, installed-plugins).
 */
const GROK_MANAGED: ReadonlySet<string> = new Set([
  'auth.json', 'auth.json.lock', 'auth.json.commit.lock', 'auth-xai-subscription-token.json', 'auth.json.xai-subscription.lock', 'auth.json.xai-subscription-exchange.lock',
  'xai-subscription-route.json', 'xai-subscription-refused-pick.json', 'xai-subscription-logouts',
  'version.json', 'models_cache.json', 'remote-settings.json', 'campaigns_state.json', 'active_sessions.json', 'active_sessions.lock', '.config-init.lock', 'prompt_history.jsonl', 'leader.log',
  'sessions', 'logs', 'crash', 'debug', 'daemon', 'agent-host', 'upload_queue', 'docs', 'bundled',
  'runtime', // compared file by file in program-parts.ts
  'memtrace', 'managed_config.lock', 'sign-in-page.json', // also checked in GROK_CHECKED
]);
/**
 * Three entries seen after the sign-in (A-055-01, 013B record, section 3),
 * accepted only in exactly this form:
 *   memtrace             folder of the program's own memory-use numbers; never read as settings
 *   managed_config.lock  empty; held while organization settings are written. Those settings
 *                        have other names and stay blocked
 *   sign-in-page.json    which sign-in page was used last; holds no sign-in. The page decides which
 *                        account a later `grok login` opens, so only the one Eric used is accepted
 */
export const GROK_SIGN_IN_PAGE = '{"page":"cursor"}';
const GROK_CHECKED: ReadonlyMap<string, string> = new Map([['memtrace', 'folder'], ['managed_config.lock', ''], ['sign-in-page.json', GROK_SIGN_IN_PAGE]]);
/** Names Grok reads as instructions, configuration, extensions or permissions. */
const GROK_CONFIGURATION: ReadonlySet<string> = new Set([
  'agents.md', 'grok.md', 'claude.md', 'agents', 'rules', 'roles', 'personas', 'skills', 'commands', 'workflows', 'plugins', 'installed-plugins', 'trusted-plugins', 'marketplace-cache', 'extensions', 'hooks', 'hooks-paths', 'hooks.json', 'team_hooks.json',
  'memory', 'memory-v2', 'mcp.json', '.mcp.json', 'mcp_credentials.json', 'lsp.json', 'settings.json', 'managed_config.toml', 'managed_config.sig.json', 'requirements.toml', 'sandbox.toml', 'sandbox_grants.toml', 'trusted_folders.toml', 'pager.toml', 'workspaced.toml', '.grok',
]);

export type LiveProvider = 'claude' | 'codex' | 'grok';

interface HomeRules {
  own: ReadonlyMap<string, string>;
  configuration: (lowerCaseName: string) => boolean;
  managed: (name: string) => boolean;
  /** A folder the program fills itself but which could also hold additions: its names, one level deep, must all be listed. */
  only: ReadonlyMap<string, readonly string[]>;
  /** Entries accepted only as a plain folder ('folder') or as a plain file with exactly this content. */
  checked?: ReadonlyMap<string, string>;
}

const ownFiles = (p: LiveProvider): ReadonlyMap<string, string> => new Map([[HOME_MARKER_FILE, markerContent(p)], ...TEMPLATES[p].map((t): [string, string] => [t.fileName, t.content])]);

const RULES: Readonly<Record<LiveProvider, HomeRules>> = {
  claude: { own: ownFiles('claude'), configuration: (n) => CLAUDE_CONFIGURATION.has(n), managed: (n) => CLAUDE_MANAGED.has(n) || CLAUDE_COMPANION.test(n), only: new Map() },
  codex: {
    own: ownFiles('codex'),
    configuration: (n) => CODEX_CONFIGURATION.has(n) || n.endsWith('.config.toml'),
    managed: (n) => CODEX_MANAGED.has(n) || CODEX_DATABASE.test(n) || n === 'skills',
    only: new Map([['skills', ['.system']]]),
  },
  grok: { own: ownFiles('grok'), configuration: (n) => GROK_CONFIGURATION.has(n), managed: (n) => GROK_MANAGED.has(n), only: new Map(), checked: GROK_CHECKED },
};

export function classifyHomeEntry(name: string, provider: LiveProvider = 'claude'): HomeEntryClass {
  const r = RULES[provider];
  if (r.own.has(name)) return 'boardroom';
  // Windows names are case-insensitive, so a differently spelled own file is not Boardroom's.
  if (r.configuration(name.toLowerCase())) return 'configuration';
  return r.managed(name) ? 'provider-managed' : 'unknown';
}

export type HomeConfigProblem = 'home-not-listed' | 'home-configuration-added' | 'home-unknown-entry' | 'home-entry-unexpected' | 'home-configuration-changed';

const PROGRAM: Readonly<Record<LiveProvider, { name: string; program: string }>> = { claude: { name: 'Claude', program: 'Claude Code' }, codex: { name: 'Codex', program: 'Codex' }, grok: { name: 'Grok', program: 'Grok Build' } };

export function homeConfigText(problem: HomeConfigProblem, provider: LiveProvider): string {
  const { name, program } = PROGRAM[provider];
  switch (problem) {
    case 'home-not-listed':
      return `The dedicated ${name} home could not be listed.`;
    case 'home-configuration-added':
      return `The dedicated ${name} home contains instruction or configuration entries that Boardroom did not create.`;
    case 'home-unknown-entry':
      return `The dedicated ${name} home contains entries that are neither Boardroom's nor known ${program} files. A review is needed before a live call.`;
    case 'home-entry-unexpected':
      return `A known file or folder in the dedicated ${name} home does not have the reviewed form, for example after another sign-in. A review is needed before a live call.`;
    case 'home-configuration-changed':
      return `Boardroom's own ${name} settings are missing or were changed.`;
  }
}

/** Names of a plain folder, or null: a link, a file or an unreadable folder is never accepted. */
function plainNames(folder: string): string[] | null {
  try {
    return fs.lstatSync(folder).isDirectory() ? fs.readdirSync(folder) : null;
  } catch {
    return null;
  }
}

/** A plain file under one name with exactly this content; nothing larger is read. */
function isExactly(file: string, content: string): boolean {
  try {
    const st = fs.lstatSync(file);
    return st.isFile() && st.nlink === 1 && st.size === Buffer.byteLength(content) && (content === '' || fs.readFileSync(file, 'utf8') === content);
  } catch {
    return false;
  }
}

/** Synchronous, so it can also run directly before a launch. Null when only expected entries exist and Boardroom's files are unchanged. */
export function homeConfigProblem(home: string, provider: LiveProvider = 'claude'): { problem: HomeConfigProblem | null; providerManaged: number } {
  const rules = RULES[provider];
  let names: string[];
  try {
    names = fs.readdirSync(home);
  } catch {
    return { problem: 'home-not-listed', providerManaged: 0 };
  }
  const classes = names.map((n) => classifyHomeEntry(n, provider));
  const providerManaged = classes.filter((c) => c === 'provider-managed').length;
  const problem = (p: HomeConfigProblem): { problem: HomeConfigProblem; providerManaged: number } => ({ problem: p, providerManaged });
  if (classes.includes('configuration')) return problem('home-configuration-added');
  if (classes.includes('unknown')) return problem('home-unknown-entry');
  for (const [folder, allowed] of rules.only) {
    if (names.includes(folder) && plainNames(path.join(home, folder))?.every((n) => allowed.includes(n)) !== true) return problem('home-configuration-added');
  }
  for (const [name, form] of rules.checked ?? []) {
    if (names.includes(name) && !(form === 'folder' ? plainNames(path.join(home, name)) !== null : isExactly(path.join(home, name), form))) return problem('home-entry-unexpected');
  }
  for (const [name, content] of rules.own) if (!isExactly(path.join(home, name), content)) return problem('home-configuration-changed');
  return { problem: null, providerManaged };
}

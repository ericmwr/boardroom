/**
 * What may exist in the dedicated Claude home after sign-in (Assignment 011A;
 * owner decision E-9).
 *
 * Claude Code owns its sign-in and state files there. Boardroom decides from
 * NAMES at the top level only which entries are Claude's own and which would
 * be configuration nobody approved. It never opens, measures, hashes or
 * reports the name of anything except its own two files. An unknown name
 * blocks: a new Claude Code version that adds a file needs a reviewed change
 * here, never an automatic acceptance.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HOME_MARKER_FILE, markerContent, TEMPLATES } from '../readiness/templates.ts';

export type HomeEntryClass = 'boardroom' | 'provider-managed' | 'configuration' | 'unknown';

/** Files and folders the Claude Code documentation describes as written by Claude Code itself. */
const PROVIDER_MANAGED: ReadonlySet<string> = new Set([
  '.credentials.json', '.claude.json', '.last-cleanup',
  'backups', 'cache', 'debug', 'file-history', 'history.jsonl', 'ide', 'logs', 'paste-cache', 'plans', 'plugins', 'policy-limits.json', 'policy-limits.stamp.json', 'policy-limits.json.stamp.json',
  'projects', 'remote-settings-consent.json', 'remote-settings.json', 'session-env', 'sessions', 'shell-snapshots', 'skills', 'stats-cache.json', 'statsig', 'tasks', 'telemetry', 'todos', 'usage-data',
]);
/** Short-lived companions of the two state files (lock, backup, temporary copy). */
const STATE_COMPANION = /^\.(?:claude|credentials)\.json\.(?:lock|backup|corrupted|tmp)(?:[.-][A-Za-z0-9.-]{1,64})?$/;
/** Names Claude Code reads as instructions or configuration. */
const CONFIGURATION: ReadonlySet<string> = new Set(['claude.md', 'claude.local.md', 'agents.md', 'rules', 'agents', 'commands', 'output-styles', 'workflows', 'hooks', 'keybindings.json', 'themes', 'settings.local.json', 'managed-settings.json', '.mcp.json', 'mcp.json', '.claude']);

const OWN: ReadonlyMap<string, string> = new Map([[HOME_MARKER_FILE, markerContent('claude')], ...TEMPLATES.claude.map((t): [string, string] => [t.fileName, t.content])]);

export function classifyHomeEntry(name: string): HomeEntryClass {
  if (OWN.has(name)) return 'boardroom';
  // Windows names are case-insensitive, so a differently spelled own file is not Boardroom's.
  const n = name.toLowerCase();
  if (CONFIGURATION.has(n)) return 'configuration';
  if (PROVIDER_MANAGED.has(name) || STATE_COMPANION.test(name)) return 'provider-managed';
  return 'unknown';
}

export type HomeConfigProblem = 'home-not-listed' | 'home-configuration-added' | 'home-unknown-entry' | 'home-configuration-changed';

export const HOME_CONFIG_TEXT: Readonly<Record<HomeConfigProblem, string>> = {
  'home-not-listed': 'The dedicated Claude home could not be listed.',
  'home-configuration-added': 'The dedicated Claude home contains instruction or configuration entries that Boardroom did not create.',
  'home-unknown-entry': 'The dedicated Claude home contains entries that are neither Boardroom\'s nor known Claude Code files. A review is needed before a live call.',
  'home-configuration-changed': 'Boardroom\'s own Claude settings are missing or were changed.',
};

/** Synchronous, so it can also run directly before a launch. Null when only expected entries exist and Boardroom's files are unchanged. */
export function homeConfigProblem(home: string): { problem: HomeConfigProblem | null; providerManaged: number } {
  let names: string[];
  try {
    names = fs.readdirSync(home);
  } catch {
    return { problem: 'home-not-listed', providerManaged: 0 };
  }
  const classes = names.map(classifyHomeEntry);
  const providerManaged = classes.filter((c) => c === 'provider-managed').length;
  const problem = (p: HomeConfigProblem): { problem: HomeConfigProblem; providerManaged: number } => ({ problem: p, providerManaged });
  if (classes.includes('configuration')) return problem('home-configuration-added');
  if (classes.includes('unknown')) return problem('home-unknown-entry');
  for (const [name, content] of OWN) {
    try {
      const p = path.join(home, name);
      const st = fs.lstatSync(p);
      if (!st.isFile() || st.nlink !== 1 || st.size !== Buffer.byteLength(content) || fs.readFileSync(p, 'utf8') !== content) return problem('home-configuration-changed');
    } catch {
      return problem('home-configuration-changed');
    }
  }
  return { problem: null, providerManaged };
}

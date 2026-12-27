/**
 * Reviewed isolation configuration templates for Boardroom's dedicated
 * provider homes (003B section 6, option 6.4 A: settings live in config
 * files inside each dedicated home, so the M0A billing guard is unchanged).
 *
 * Templates are fixed text in this file. They are never built from, merged
 * with or copied from any personal provider configuration, and they contain
 * no credential, API-key or routing setting.
 *
 * LAUNCH_REQUIREMENTS documents the per-launch flags a future, separately
 * authorized integration must pass. They are documentation only: this
 * assignment never runs a provider.
 */
import { createHash } from 'node:crypto';
import { PROVIDER_HOME_VARIABLES } from '../m0/billing-guard.ts';
import type { ReadinessProvider } from './types.ts';

const HOME_VARIABLES: Readonly<Record<ReadinessProvider, string>> = PROVIDER_HOME_VARIABLES;

export const TEMPLATE_VERSION = 1;
export const HOME_MARKER_FILE = 'boardroom-home.json';

export interface TemplateSetting {
  key: string;
  value: string;
  purpose: string;
  reference: string;
  /** True when the setting was introduced recently or its behaviour changes between versions. */
  versionDependent: boolean;
}

export interface TemplateFile {
  provider: ReadinessProvider;
  id: string;
  fileName: string;
  description: string;
  content: string;
  settings: TemplateSetting[];
}

const CLAUDE_SETTINGS = `${JSON.stringify(
  {
    env: {
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_AUTOUPDATER: '1',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    },
    autoMemoryEnabled: false,
    disableAllHooks: true,
    disableBundledSkills: true,
    disableClaudeAiConnectors: true,
    enableAllProjectMcpServers: false,
    enabledPlugins: {},
  },
  null,
  2,
)}\n`;

const GROK_CONFIG = `# Boardroom-owned Grok Build configuration (template ${TEMPLATE_VERSION}, Assignment 013A).
# Used only when GROK_HOME points to this directory. Do not add personal settings here.
# No model.api_key or model.env_key: a subscription sign-in is the only intended credential.
# Model selection is NOT set here: every future Boardroom launch must pass an explicit
# first-party Grok model with -m (third-party models in Grok Build bill credits from first use).
disable_web_search = true

[cli]
auto_update = false

[auth]
preferred_method = "oidc"

[models]
max_retries = 0
headless_retry_deadline_secs = 100

[memory]
enabled = false

[memory_v2]
enabled = false

[workflows]
enabled = false

[goal]
enabled = false

[subagents]
enabled = false

[managed_mcps]
enabled = false
gateway_tools_enabled = false

[features]
telemetry = false
feedback = false
codebase_indexing = false
campaigns = false
image_gen = false
video_gen = false
web_fetch = false
title_refresh = false
session_recap = false
turn_summary = false
send_feedback_tool = false
shared_daemon = false
# Offers "Use your SuperGrok" at sign-in when the account holds such a plan. It needs the
# provider's own settings service, so remote_fetch is left at its default.
xai_subscription_route = true

[session]
load_envrc = false

[compat.claude]
skills = false
rules = false
agents = false
mcps = false
hooks = false
sessions = false

[compat.cursor]
skills = false
rules = false
agents = false
mcps = false
hooks = false
sessions = false

[compat.codex]
skills = false
hooks = false
sessions = false
`;

const CODEX_CONFIG = `# Boardroom-owned Codex configuration (template ${TEMPLATE_VERSION}, Assignment 004B).
# Used only when CODEX_HOME points to this directory (for example at sign-in).
# Boardroom launches pass --ignore-user-config, so launch-time settings are repeated with -c.
# Credentials stay in this directory's own file store; ChatGPT sign-in is the only permitted method.
cli_auth_credentials_store = "file"
forced_login_method = "chatgpt"
`;

export const TEMPLATES: Readonly<Record<ReadinessProvider, readonly TemplateFile[]>> = {
  claude: [
    {
      provider: 'claude',
      id: 'claude-settings-v1',
      fileName: 'settings.json',
      description: 'User-scope settings inside CLAUDE_CONFIG_DIR: no auto memory, no CLAUDE.md files, no hooks, no bundled skills, no claude.ai connectors, no project MCP servers, no plugins, no auto-update.',
      content: CLAUDE_SETTINGS,
      settings: [
        { key: 'env.CLAUDE_CODE_DISABLE_AUTO_MEMORY', value: '"1"', purpose: 'Disable auto memory', reference: 'code.claude.com/docs/en/env-vars [003B A10]', versionDependent: true },
        { key: 'env.CLAUDE_CODE_DISABLE_CLAUDE_MDS', value: '"1"', purpose: 'Do not load any CLAUDE.md (user, project, auto memory)', reference: 'code.claude.com/docs/en/env-vars [003B A10]', versionDependent: true },
        { key: 'env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', value: '"1"', purpose: 'No non-essential network traffic', reference: 'code.claude.com/docs/en/env-vars [003B A10]', versionDependent: false },
        { key: 'env.DISABLE_AUTOUPDATER', value: '"1"', purpose: 'No background auto-update of the binary Boardroom verified', reference: 'code.claude.com/docs/en/setup [003B A4]', versionDependent: false },
        { key: 'env.ENABLE_CLAUDEAI_MCP_SERVERS', value: '"false"', purpose: 'Do not fetch claude.ai connectors (MCP servers)', reference: 'code.claude.com/docs/en/env-vars, /mcp [003B A10]', versionDependent: true },
        { key: 'autoMemoryEnabled', value: 'false', purpose: 'Disable auto memory (settings form)', reference: 'code.claude.com/docs/en/memory', versionDependent: true },
        { key: 'disableAllHooks', value: 'true', purpose: 'No hooks, status line or file-suggestion commands', reference: 'code.claude.com/docs/en/settings-reference', versionDependent: false },
        { key: 'disableBundledSkills', value: 'true', purpose: 'No bundled skills or workflows', reference: 'code.claude.com/docs/en/settings-reference', versionDependent: true },
        { key: 'disableClaudeAiConnectors', value: 'true', purpose: 'No claude.ai connectors (settings form of ENABLE_CLAUDEAI_MCP_SERVERS=false)', reference: 'code.claude.com/docs/en/settings-reference, /mcp [003B A9, A10]', versionDependent: true },
        { key: 'enableAllProjectMcpServers', value: 'false', purpose: 'Never auto-approve project .mcp.json servers', reference: 'code.claude.com/docs/en/settings-reference', versionDependent: false },
        { key: 'enabledPlugins', value: '{}', purpose: 'No plugins ("A marketplace plugin with no entry at any scope stays off")', reference: 'code.claude.com/docs/en/settings-reference', versionDependent: false },
      ],
    },
  ],
  grok: [
    {
      provider: 'grok',
      id: 'grok-config-v2',
      fileName: 'config.toml',
      description: 'Grok config inside GROK_HOME: Claude and Cursor compatibility scanning off (skills, rules, agent instructions, MCP, hooks, sessions), subscription sign-in only, memory, workflows, goals, subagents, connectors, media and web tools off, no retries, auto-update off, telemetry off, .envrc loading off.',
      content: GROK_CONFIG,
      settings: [
        { key: '[cli] auto_update', value: 'false', purpose: 'No auto-update of the verified binary', reference: 'Grok Build settings reference [003B G7]; user guide 05-configuration', versionDependent: false },
        { key: '[memory] enabled', value: 'false', purpose: 'No cross-session memory ("An explicit false turns it off even when a managed remote setting enables it")', reference: 'Grok Build user guide 05-configuration [003B G7]', versionDependent: false },
        { key: '[features] telemetry / feedback', value: 'false', purpose: 'No telemetry or feedback traffic', reference: 'Grok Build settings reference', versionDependent: false },
        { key: '[features] codebase_indexing', value: 'false', purpose: 'No code indexing of the working directory', reference: 'Grok Build settings reference', versionDependent: true },
        { key: '[session] load_envrc', value: 'false', purpose: 'Do not load .envrc variables into commands', reference: 'Grok Build settings reference', versionDependent: false },
        { key: '[compat.claude] skills/rules/agents/mcps/hooks/sessions', value: 'false', purpose: "Do not scan Eric's Claude configuration (~/.claude skills, rules, CLAUDE*.md, ~/.claude.json MCP, settings.json hooks)", reference: 'Grok Build user guide 05-configuration "Harness compatibility" [003B G7]', versionDependent: true },
        { key: '[compat.cursor] skills/rules/agents/mcps/hooks/sessions', value: 'false', purpose: 'Do not scan Cursor configuration', reference: 'Grok Build user guide 05-configuration [003B G7]', versionDependent: true },
        { key: '[compat.codex] skills/hooks/sessions', value: 'false', purpose: 'Do not scan Codex skills, hooks or sessions', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: true },
        { key: 'disable_web_search', value: 'true', purpose: 'No web search', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: false },
        { key: '[auth] preferred_method', value: '"oidc"', purpose: 'Only a browser sign-in is used automatically, never an API key', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: false },
        { key: '[models] max_retries / headless_retry_deadline_secs', value: '0 / 100', purpose: 'No repeated model call by this program, and an end before the time limit', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: true },
        { key: '[memory_v2], [workflows], [goal], [subagents] enabled', value: 'false', purpose: 'No memory, workflows, goals or further agents', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: true },
        { key: '[managed_mcps] enabled / gateway_tools_enabled', value: 'false', purpose: 'No connectors delivered by the service', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: true },
        { key: '[features] campaigns, image_gen, video_gen, web_fetch, title_refresh, session_recap, turn_summary, send_feedback_tool, shared_daemon', value: 'false', purpose: 'No remotely sent setting changes, no media or fetch tools, no extra model calls for titles or summaries, no shared background service', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: true },
        { key: '[features] xai_subscription_route', value: 'true', purpose: 'Lets an existing SuperGrok plan be chosen at sign-in, if the provider offers it', reference: 'Settings reference inside grok 2.0.25 (013A record, section 6)', versionDependent: true },
      ],
    },
  ],
  codex: [
    {
      provider: 'codex',
      id: 'codex-config-v1',
      fileName: 'config.toml',
      description: 'Codex config inside CODEX_HOME, read at sign-in: credentials kept in this directory\'s file store; only ChatGPT (subscription) sign-in is permitted.',
      content: CODEX_CONFIG,
      settings: [
        { key: 'cli_auth_credentials_store', value: '"file"', purpose: 'Keep the sign-in inside this CODEX_HOME (auth.json), not in a shared OS keyring', reference: 'learn.chatgpt.com/docs/auth.md [003B C3]; codex-rs config types (file = CODEX_HOME/auth.json)', versionDependent: false },
        { key: 'forced_login_method', value: '"chatgpt"', purpose: 'An API-key credential makes Codex log out and exit instead of billing the API', reference: 'learn.chatgpt.com/docs/auth.md [003B C3]; codex-rs login auth manager', versionDependent: false },
      ],
    },
  ],
};

export const MARKER_SCHEMA = 'boardroom.provider-home-marker';
export const MARKER_SCHEMA_VERSION = 2;
const MARKER_CREATED_BY = 'Boardroom provider readiness initialization (Assignment 004B.2)';
const MARKER_NOTE = 'This directory belongs to Boardroom. Do not copy personal configuration or credentials into it. This marker is an organizational safeguard, not a security boundary.';

/** Identity of the template set a home was initialized with (F-008). */
export function templateSetId(provider: ReadinessProvider): string {
  return `${provider}-templates-v${TEMPLATE_VERSION}`;
}

/** Short hash over every template of the provider (identifier, file name and content). */
export function templateSetHash(provider: ReadinessProvider): string {
  return shortHash(TEMPLATES[provider].map((t) => `${t.id}\n${t.fileName}\n${t.content}`).join('\n---\n'));
}

export interface MarkerFields {
  schema: string;
  schemaVersion: number;
  boardroom: 'provider-home';
  provider: ReadinessProvider;
  homeVariable: string;
  templateSet: string;
  templateSetHash: string;
  createdBy: string;
  note: string;
}

export const MARKER_KEYS: readonly (keyof MarkerFields)[] = ['schema', 'schemaVersion', 'boardroom', 'provider', 'homeVariable', 'templateSet', 'templateSetHash', 'createdBy', 'note'];

/** Marker content for a provider home. Deterministic, so drift can be detected by hash. */
export function markerContent(provider: ReadinessProvider, homeVariable: string = HOME_VARIABLES[provider]): string {
  const m: MarkerFields = {
    schema: MARKER_SCHEMA,
    schemaVersion: MARKER_SCHEMA_VERSION,
    boardroom: 'provider-home',
    provider,
    homeVariable,
    templateSet: templateSetId(provider),
    templateSetHash: templateSetHash(provider),
    createdBy: MARKER_CREATED_BY,
    note: MARKER_NOTE,
  };
  return `${JSON.stringify(m, null, 2)}\n`;
}

/** Short content hash (16 hex characters; long hashes would trip the report's secret scanner). */
export function shortHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

export interface LaunchRequirement {
  item: string;
  purpose: string;
  reference: string;
  status: 'documented' | 'pending-native-verification';
}

/** Documentation for the future integration. Never executed by this assignment. */
export const LAUNCH_REQUIREMENTS: Readonly<Record<ReadinessProvider, readonly LaunchRequirement[]>> = {
  claude: [
    { item: 'CLAUDE_CONFIG_DIR=<Boardroom claude home>', purpose: 'Dedicated configuration, history and sign-in', reference: '[003B A3]', status: 'documented' },
    { item: 'claude -p (prompt on stdin)', purpose: 'Headless print mode', reference: '[003B A1]', status: 'documented' },
    { item: '--tools "" --disallowedTools "mcp__*" --permission-mode dontAsk --max-turns 1', purpose: 'No tools, no MCP tools, bounded', reference: '[003B A2]', status: 'documented' },
    { item: '--no-session-persistence --setting-sources user --strict-mcp-config --disable-slash-commands', purpose: 'No saved sessions, no project settings, no MCP config other than given', reference: '[003B A2, A9]', status: 'documented' },
    { item: '--safe-mode (candidate)', purpose: 'Disables CLAUDE.md, skills, plugins, hooks, MCP and auto memory', reference: '[003B A9, U10]', status: 'pending-native-verification' },
    { item: 'Never --bare', purpose: 'Bare mode does not use the claude.ai sign-in', reference: '[003B A1]', status: 'documented' },
    { item: 'Empty working directory with no CLAUDE.md or .claude in any parent', purpose: 'Untrusted-folder hooks still run in -p', reference: '[003B A1]', status: 'documented' },
  ],
  codex: [
    { item: 'CODEX_HOME=<Boardroom codex home>', purpose: 'Dedicated configuration and sign-in', reference: '[003B C3]', status: 'documented' },
    { item: 'codex exec ... - (prompt on stdin)', purpose: 'Headless mode', reference: '[003B C1]', status: 'documented' },
    { item: '--ignore-user-config --ignore-rules --ephemeral --sandbox read-only --skip-git-repo-check', purpose: 'No user config, no rules, no saved session, read-only, outside Git', reference: '[003B C1]', status: 'documented' },
    { item: '-c forced_login_method="chatgpt" -c web_search="disabled"', purpose: 'Subscription-only sign-in; no web search', reference: '[003B C3, C5]', status: 'documented' },
    { item: 'OPENAI_API_KEY never passed (allowlist); guard unchanged', purpose: 'Billing guard blocks Codex while the name is in the parent environment', reference: 'src/m0/billing-guard.ts; [003B D4]', status: 'documented' },
    { item: 'AGENTS.md handling outside a Git repository', purpose: 'Confirm no parent-folder instructions are loaded', reference: '[003B U9]', status: 'pending-native-verification' },
  ],
  grok: [
    { item: 'GROK_HOME=<Boardroom grok home>', purpose: 'Dedicated config, sign-in, sessions and logs', reference: '[003B G7]', status: 'documented' },
    { item: 'Bare -p with the prompt on stdin', purpose: 'Headless mode without command-line length limits', reference: '[003B G19 changelog 1.0.91; U2]', status: 'pending-native-verification' },
    { item: '-m <first-party Grok model> on every launch', purpose: 'Third-party models bill credits from the first request', reference: '[003B G15, G16]', status: 'documented' },
    { item: '--no-memory --disable-web-search --no-plan --no-subagents --max-turns 1 --no-auto-update', purpose: 'Bounded, no memory, no web, no auto-update', reference: '[003B G2, G3]', status: 'documented' },
    { item: 'Tool denial (--tools empty list or --disallowed-tools)', purpose: 'No tools in headless mode', reference: '[003B G3, G4; U3]', status: 'pending-native-verification' },
    { item: '-s <new UUID>; never -r, -c or --fork-session', purpose: 'No resumed sessions (guard already forbids resume flags)', reference: '[003B G2, G3]', status: 'documented' },
    { item: 'grok inspect --json in the empty working directory', purpose: 'Isolation proof without a model call (separately authorized step)', reference: '[003B G3]', status: 'pending-native-verification' },
  ],
};

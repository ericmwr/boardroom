/**
 * Billing guard (proposal sections 7.2 and 8.4, tests T10, T19).
 *
 * Runs before dispatch. Works on variable NAMES only: it never reads, hashes,
 * measures or prints a value. Any ambiguity refuses the launch with
 * 'blocked_billing' and no process is created.
 *
 * What this guard can and cannot prove: it prevents Boardroom from handing a
 * child process an API key or a paid routing variable, and it refuses launches
 * when the parent environment is configured in a way that could route a
 * provider to paid usage. It cannot see account-side settings (credit balance,
 * auto-reload, extra usage, top-up). Those stay UNKNOWN until M0B.
 */
import path from 'node:path';
import type { ChildEnvPlan, ProviderId } from './types.ts';

/** Exact credential and routing variable names (proposal 8.4). */
export const CREDENTIAL_VARIABLE_NAMES: readonly string[] = [
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'CODEX_ACCESS_TOKEN',
  'OPENAI_BASE_URL',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_PROFILE',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'XAI_API_KEY',
  // The unified Grok Build program (2.x) also accepts these (013A record, section 3). Exact names: other
  // CURSOR_* names are set by the Cursor editor's own terminal and route nothing.
  'CURSOR_API_KEY',
  'CURSOR_API_KEY_FILE',
  'CURSOR_AUTH_TOKEN',
  'CURSOR_AUTH_TOKEN_FILE',
  'CURSOR_ACCESS_TOKEN',
  'CURSOR_API_ENDPOINT',
  'CURSOR_API_BASE_URL',
  'CURSOR_API_URL',
  'CURSOR_BACKEND_URL',
];

/** Any variable whose name starts with one of these is treated as provider-specific. */
export const CREDENTIAL_VARIABLE_PREFIXES: readonly string[] = ['GROK_', 'CODEX_', 'ANTHROPIC_', 'CLAUDE_CODE_', 'OPENAI_', 'XAI_'];

/** Dedicated provider home variables (candidate ADR-005; simulated in M0A). */
export const PROVIDER_HOME_VARIABLES: Readonly<Record<Exclude<ProviderId, 'fake'>, string>> = {
  codex: 'CODEX_HOME',
  claude: 'CLAUDE_CONFIG_DIR',
  grok: 'GROK_HOME',
};

/**
 * A second variable Boardroom sets itself, always to one fixed folder inside
 * the dedicated home (013A). The unified Grok Build program unpacks further
 * programs and otherwise shares them with the personal Grok folder.
 */
export const PROVIDER_PARTS_VARIABLE = { provider: 'grok', name: 'GROK_AGENT_HOST_RUNTIME_DIR', folder: 'runtime' } as const;

/**
 * Fixed settings Boardroom gives a provider's process itself, with exactly
 * these values (013D; evidence in the 013D record, sections 2 and 4). An
 * inherited value never reaches the process.
 */
export const PROVIDER_FIXED_VARIABLES: Readonly<Partial<Record<ProviderId, Readonly<Record<string, string>>>>> = {
  grok: {
    // Grok's background service reaches xAI with HTTP/1.1 instead of HTTP/2. A request: the service can still decide otherwise.
    GROK_HTTP_COMPATIBILITY: 'http1.1',
    // Never a background service that another Grok window started with other settings.
    GROK_SHARED_DAEMON: '0',
    // The account's own connectors are not listed. No tool of theirs was ever allowed.
    GROK_AGENT_HOST_HOSTED_MCP: '0',
  },
};

/** Proxy variables: reported (routing), not blocking. */
export const PROXY_VARIABLE_NAMES: readonly string[] = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'];

function upper(name: string): string {
  return name.toUpperCase();
}

/** True when a variable name is a credential, routing or provider-specific name. */
export function isDenylistedName(name: string): boolean {
  const n = upper(name);
  if (CREDENTIAL_VARIABLE_NAMES.includes(n)) return true;
  if (n === 'CLAUDE_CONFIG_DIR') return true;
  return CREDENTIAL_VARIABLE_PREFIXES.some((p) => n.startsWith(p));
}

/** Which provider a denylisted name routes to (by documented naming), or null. */
export function providerForVariable(name: string): Exclude<ProviderId, 'fake'> | null {
  const n = upper(name);
  if (n.startsWith('OPENAI_') || n.startsWith('CODEX_')) return 'codex';
  if (n.startsWith('ANTHROPIC_') || n.startsWith('CLAUDE_CODE_') || n === 'CLAUDE_CONFIG_DIR') return 'claude';
  if (n.startsWith('XAI_') || n.startsWith('GROK_') || (n.startsWith('CURSOR_') && CREDENTIAL_VARIABLE_NAMES.includes(n))) return 'grok';
  return null;
}

/** Flags that resume sessions, bypass approvals or widen access. Never allowed. */
const GENERIC_FORBIDDEN_ARGS: readonly string[] = [
  'resume',
  '--resume',
  '--continue',
  '--fork-session',
  '--yolo',
  '--always-approve',
  'danger-full-access',
  '--with-api-key',
  '--api-key',
  'login',
  'logout',
];

const PROVIDER_FORBIDDEN_ARGS: Readonly<Record<ProviderId, readonly string[]>> = {
  // Codex uses -c for config overrides, which are allowed; resume is a subcommand.
  codex: ['--last', '--full-auto', '--add-dir'],
  // Claude: -c continue, -r resume.
  claude: ['-c', '-r', '--add-dir', '--allow-dangerously-skip-permissions', '--permission-mode=bypassPermissions', 'bypassPermissions'],
  // Grok: -c continue, -r resume.
  grok: ['-c', '-r', '--fork', '--add-dir', '--trust', '--allow', '--allowedTools', '--allowed-tools', 'bypassPermissions', '--permission-mode=bypassPermissions'],
  fake: [],
};

/** Grok takes the prompt as the value of -p / --single; that value is not scanned as a flag. */
const PROMPT_VALUE_FLAGS: Readonly<Record<ProviderId, readonly string[]>> = {
  codex: [],
  claude: [],
  grok: ['-p', '--single'],
  fake: [],
};

export interface GuardInput {
  provider: ProviderId | string;
  args: readonly string[];
  /** Names present in the parent environment. Names only. */
  parentEnvNames: readonly string[];
  childEnv: ChildEnvPlan;
  /** Dedicated provider home (simulated in M0A). Required for real provider labels. */
  providerHome?: string;
}

export type GuardResult = { ok: true; warnings: string[] } | { ok: false; reasons: string[]; warnings: string[] };

const KNOWN_PROVIDERS: readonly ProviderId[] = ['codex', 'claude', 'grok', 'fake'];

export function checkBillingGuard(input: GuardInput): GuardResult {
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (!KNOWN_PROVIDERS.includes(input.provider as ProviderId)) {
    return { ok: false, reasons: [`unknown provider label: ${String(input.provider).slice(0, 32)}`], warnings };
  }
  const provider = input.provider as ProviderId;
  const homeVar = provider === 'fake' ? null : PROVIDER_HOME_VARIABLES[provider];
  const fixed = PROVIDER_FIXED_VARIABLES[provider] ?? {};

  // 1. The planned child environment must not contain any denylisted name,
  //    except the provider's own dedicated home variable, Grok's fixed folder inside it and fixed settings with their exact value.
  for (const name of Object.keys(input.childEnv.env)) {
    if (!isDenylistedName(name)) continue;
    if (homeVar !== null && upper(name) === homeVar) continue;
    if (name === PROVIDER_PARTS_VARIABLE.name && provider === PROVIDER_PARTS_VARIABLE.provider && input.providerHome !== undefined && input.childEnv.env[name] === path.join(input.providerHome, PROVIDER_PARTS_VARIABLE.folder)) continue;
    if (fixed[name] !== undefined && input.childEnv.env[name] === fixed[name]) continue;
    reasons.push(`child environment contains denylisted variable ${upper(name)}`);
  }
  for (const [name, value] of Object.entries(fixed)) if (input.childEnv.env[name] !== value) reasons.push(`child environment lacks the fixed setting ${name}`);

  // 2. Parent environment: a credential or routing variable for this provider
  //    makes the configuration ambiguous, even though the allowlist strips it.
  //    A parent home variable is a warning only: the child receives Boardroom's
  //    dedicated home instead.
  for (const name of input.parentEnvNames) {
    if (!isDenylistedName(name)) continue;
    const routed = providerForVariable(name);
    if (routed === null) {
      reasons.push(`parent environment contains unclassified credential-like variable ${upper(name)}`);
      continue;
    }
    if (provider === 'fake' || routed !== provider) {
      warnings.push(`parent variable ${upper(name)} stripped (routes to ${routed}, not ${provider})`);
      continue;
    }
    if (upper(name) === homeVar) {
      warnings.push(`parent variable ${upper(name)} ignored; dedicated provider home is used instead`);
      continue;
    }
    reasons.push(`parent environment contains ${upper(name)}, which may route ${provider} to API or paid billing`);
  }

  // 3. Real provider labels require a dedicated provider home (decision 9.A, simulated in M0A).
  if (homeVar !== null) {
    if (input.providerHome === undefined || input.providerHome.length === 0) {
      reasons.push(`no dedicated provider home configured for ${provider} (${homeVar})`);
    } else if (input.childEnv.env[homeVar] !== input.providerHome) {
      reasons.push(`child ${homeVar} does not match the dedicated provider home`);
    }
  }

  // 4. Forbidden flags.
  const forbidden = new Set([...GENERIC_FORBIDDEN_ARGS, ...PROVIDER_FORBIDDEN_ARGS[provider]]);
  const valueFlags = PROMPT_VALUE_FLAGS[provider];
  for (let i = 0; i < input.args.length; i++) {
    const arg = input.args[i]!;
    if (valueFlags.includes(arg)) {
      i++; // skip the prompt value
      continue;
    }
    const flagPart = arg.includes('=') && arg.startsWith('-') ? arg.slice(0, arg.indexOf('=')) : arg;
    if (forbidden.has(arg) || forbidden.has(flagPart) || /^--dangerously/i.test(arg)) {
      reasons.push(`forbidden argument ${flagPart.slice(0, 40)}`);
    }
  }

  return reasons.length > 0 ? { ok: false, reasons, warnings } : { ok: true, warnings };
}

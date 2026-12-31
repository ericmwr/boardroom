/**
 * The one Claude Code command line for an investigation through the Reader
 * (Assignment 016D-1; specification 0.4, RDR-2, RDR-7, RDR-8). Separate from
 * arguments.ts, which stays as it is. Sources and status of every argument:
 * docs/research/016D-1-claude-model-and-connection.md.
 *
 * The only part that differs between launches is the port of the Reader. The
 * secret is not here: the program reads it from the one named variable. No
 * question text and no project path is ever part of it.
 *
 * Differences from an ordinary question, each with its reason:
 *  - `--safe-mode` would switch off every MCP server, also the Reader. `--restricted` takes its place:
 *    no commands, no web access, and no settings except the ones given here and managed ones (which the gate refuses).
 *  - `--allowedTools` names the five tools one by one; `--strict-mcp-config` with `--mcp-config` loads the Reader only.
 *  - the extensions that are part of the program are switched off by name (016D-1D).
 *  - streamed output, so the list of tools can be checked before project text is given.
 *
 * Never added: --bare, --fallback-model, --continue, --resume, --add-dir, a second server, a permission bypass.
 */
import { INVESTIGATION_INSTRUCTIONS } from '../investigation/instructions.ts';
import { LIMITS } from '../investigation/limits.ts';
import { READER_SERVER, READER_TICKET_VARIABLE, READER_TOOLS, reportedToolName } from '../m0/claude-investigation.ts';
import { BUILT_IN_EXTENSIONS } from '../m0/claude-start-report.ts';
import { LIVE_SETTINGS } from './arguments.ts';
import { MODEL_NAME } from './policy.ts';

/**
 * The settings of an ordinary question, and every extension that is part of
 * Claude Code switched off by name (016D-1D): the documentation says that
 * `disableAllHooks` does not reach these, and `--restricted` is not said to. That the switch works through `--settings`
 * is an inference until it was seen on the PC. What stays on, or is new, is still
 * refused by `initProblem`: this list never admits anything.
 */
export const INVESTIGATION_SETTINGS = { ...LIVE_SETTINGS, enabledPlugins: Object.fromEntries(BUILT_IN_EXTENSIONS.map((n) => [`${n}@builtin`, false])) } as const;

const READER_URL = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/reader$/;

/** The Reader as the program sees it. `alwaysLoad`: its tools are listed at once, without a tool that searches for tools. */
export function readerConnection(url: string): string {
  const port = Number(READER_URL.exec(url)?.[1] ?? 0);
  if (port < 1 || port > 65_535) throw new Error('not the address of the Reader');
  return JSON.stringify({ mcpServers: { [READER_SERVER]: { type: 'http', url, headers: { Authorization: `Bearer \${${READER_TICKET_VARIABLE}}` }, alwaysLoad: true } } });
}

export function claudeInvestigationArguments(model: string, url: string): readonly string[] {
  if (!MODEL_NAME.test(model)) throw new Error('an investigation needs a full model name');
  return Object.freeze([
    '--print',
    '--input-format', 'text',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', model,
    // Not a limit of its own: the Reader's limits end earlier. It stops a program that goes round in circles without calls.
    '--max-turns', String(LIMITS.steps + 8),
    '--tools', '',
    '--allowedTools', READER_TOOLS.map(reportedToolName).join(','),
    '--strict-mcp-config',
    '--mcp-config', readerConnection(url),
    '--disable-slash-commands',
    '--no-chrome',
    '--restricted',
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--no-session-persistence',
    '--settings', JSON.stringify(INVESTIGATION_SETTINGS),
    '--system-prompt', INVESTIGATION_INSTRUCTIONS,
  ]);
}

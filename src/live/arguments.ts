/**
 * The one Claude Code command line Boardroom can use (Assignment 011A).
 *
 * A fixed list: nothing the user types, no path and no channel content is ever
 * part of it. The question goes to standard input only. Sources and the
 * status of every argument: docs/milestones/011A-live-claude-ask-record.md.
 *
 * Never added: --bare (does not use the subscription sign-in),
 * --fallback-model, --continue, --resume, --add-dir, --mcp-config, any
 * permission bypass.
 */
import { MODEL_NAME } from './policy.ts';

/** Replaces Claude Code's own system prompt. Shown to the user in the confirmation. */
export const LIVE_SYSTEM_PROMPT =
  'You are Claude, answering one question in Boardroom, a local discussion application. Answer in plain text or Markdown. You have no tools, no files, no internet access and no memory of earlier conversations; if a question needs them, say so. Reply once; there is no follow-up.';

/**
 * Settings for this launch only. They outrank the settings file in the
 * dedicated home. The `env` entries are the documented way to give Claude Code
 * these switches without passing CLAUDE_CODE_* variables to the process, which
 * the billing guard refuses.
 */
export const LIVE_SETTINGS = {
  forceLoginMethod: 'claudeai',
  switchModelsOnFlag: false,
  enableArtifact: false,
  autoMemoryEnabled: false,
  syncClaudeAiSkills: false,
  syncClaudeAiPlugins: false,
  disableAllHooks: true,
  env: {
    CLAUDE_CODE_MAX_RETRIES: '0',
    CLAUDE_CODE_NONSTREAMING_TIMEOUT_RETRIES: '0',
    CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK: '1',
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  },
} as const;

export function claudeArguments(model: string): readonly string[] {
  if (!MODEL_NAME.test(model)) throw new Error('a live launch needs a full model name');
  return Object.freeze([
    '--print',
    '--input-format', 'text',
    '--output-format', 'json',
    '--model', model,
    '--max-turns', '1',
    '--tools', '',
    '--disallowedTools', 'mcp__*',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-chrome',
    '--safe-mode',
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--no-session-persistence',
    '--setting-sources', 'user',
    '--settings', JSON.stringify(LIVE_SETTINGS),
    '--system-prompt', LIVE_SYSTEM_PROMPT,
  ]);
}

const RELEASE_DATE = /^-20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;

/**
 * The reported name is the approved model. One difference is accepted: a
 * release date added to an undated name, because Anthropic publishes the dated
 * name as the exact release behind the undated one. Everything else is another
 * model, also a context suffix such as "[1m]", which Boardroom never requests.
 */
export function isPinnedModel(reported: string, model: string): boolean {
  if (reported === model) return true;
  return reported.startsWith(model) && !/-\d{8}$/.test(model) && RELEASE_DATE.test(reported.slice(model.length));
}

/** Why the reported models do not prove that the approved model alone was used, or null (A-050-01). */
export function modelProblem(reported: readonly string[] | undefined, model: string): string | null {
  if (reported === undefined || reported.length === 0) return 'model-not-reported';
  if (!reported.every((m) => isPinnedModel(m, model))) return reported.some((m) => isPinnedModel(m, model)) ? 'model-mixed' : 'model-not-approved';
  return reported.length === 1 ? null : 'model-ambiguous';
}

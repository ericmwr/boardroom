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

/** The reported name is the pinned model, optionally with its release date or context suffix. */
export function isPinnedModel(reported: string, model: string): boolean {
  return reported.startsWith(model) && /^(?:-\d{8})?(?:\[[0-9a-z]+\])?$/.test(reported.slice(model.length));
}

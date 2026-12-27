/**
 * The one Grok Build command line Boardroom can use (Assignment 013A), for
 * grok 2.0.25. The same rules as for Claude and Codex: a fixed list, nothing
 * the user types, no path and no channel content. "-p" without a prompt reads
 * the question from standard input; it stays the last argument. Sources and
 * the status of every argument: docs/milestones/013A-live-grok-ask-record.md,
 * section 5.
 *
 * Tools are held back four times: only one harmless tool is allowed, every
 * other known one is removed by name, every kind of action is denied, and
 * nothing may be approved while nobody is asked. parseGrokLive refuses an
 * answer if any tool that could act was offered or used all the same.
 *
 * Never added: --allow, --always-approve, --yolo, --trust, --add-dir,
 * --resume, --continue, --plugin-dir, --worktree, --agent, a fast model.
 */
import { GROK_MODEL_NAME } from './policy.ts';

/** Replaces Grok's own system prompt. Shown to the user in the confirmation. Not a security boundary. */
export const GROK_INSTRUCTIONS =
  'You are Grok, answering one question in Boardroom, a local discussion application. Answer in plain text or Markdown. You have no usable tools, no files, no internet access and no memory of earlier conversations; if a question needs them, say so. Do not call any tool. Reply once; there is no follow-up.';

/** The lowest level the current models list. */
export const GROK_REASONING_EFFORT = 'low';

/** Names of both generations of the program: its own ids and the names the model sees. A name it does not know only causes a warning. */
export const GROK_TOOLS_OFF: readonly string[] = [
  'run_terminal_cmd', 'Shell', 'Await', 'Execute', 'kill_task', 'get_task_output', 'wait_tasks', 'monitor',
  'read_file', 'hashline_read', 'list_dir', 'grep', 'hashline_grep', 'lsp', 'ReadLints',
  'search_replace', 'hashline_edit', 'write', 'StrReplace', 'EditNotebook', 'Delete',
  'web_search', 'web_fetch', 'x_search', 'XSearch',
  'task', 'Agent', 'workflow', 'skill', 'memory_search', 'memory_get',
  'search_tool', 'use_tool', 'CallMcpTool', 'GetMcpTools', 'FetchMcpResource', 'ListMcpResources',
  'image_gen', 'image_edit', 'image_to_video', 'reference_to_video', 'GenerateImage', 'GenerateVideo',
  'scheduler_create', 'scheduler_delete', 'scheduler_list', 'CreateGoal', 'UpdateGoal', 'update_goal',
  'enter_plan_mode', 'exit_plan_mode', 'CreatePlan', 'SwitchMode', 'ask_user_question', 'AskQuestion', 'send_feedback', 'SendFeedback',
];

/** Every kind of rule the program knows; a rule without a pattern matches everything of its kind. */
export const GROK_DENIED: readonly string[] = ['Bash', 'Read', 'Grep', 'Edit', 'Write', 'WebFetch', 'MCPTool'];

export function grokArguments(model: string): readonly string[] {
  if (!GROK_MODEL_NAME.test(model)) throw new Error('a live launch needs a full model name');
  return Object.freeze([
    '--no-auto-update',
    '--output-format', 'streaming-messages-json',
    '--model', model,
    '--effort', GROK_REASONING_EFFORT,
    '--max-turns', '1',
    '--permission-mode', 'dontAsk',
    '--tools', 'todo_write',
    '--disallowed-tools', GROK_TOOLS_OFF.join(','),
    ...GROK_DENIED.flatMap((r) => ['--deny', r]),
    '--disable-web-search',
    '--no-subagents',
    '--no-plan',
    '--no-memory',
    '--no-wait-for-background',
    '--system-prompt-override', GROK_INSTRUCTIONS,
    '--verbatim',
    '-p',
  ]);
}

/** Grok names one exact model; no other form of the name is accepted. */
export function grokModelProblem(reported: readonly string[] | undefined, model: string): string | null {
  if (reported === undefined || reported.length === 0) return 'model-not-reported';
  if (reported.every((m) => m === model)) return null;
  return reported.includes(model) ? 'model-mixed' : 'model-not-approved';
}

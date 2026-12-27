/**
 * The one Codex command line Boardroom can use (Assignment 012A), for
 * codex-cli 0.180.0. The same rules as for Claude (arguments.ts): a fixed
 * list, nothing the user types, no path and no channel content; the question
 * goes to standard input only (the final "-"). Sources and the status of every
 * argument: docs/milestones/012A-live-codex-ask-record.md, section 4.
 *
 * --strict-config makes Codex refuse to start when it does not know one of
 * these settings, instead of ignoring it.
 *
 * Never added: --full-auto, --add-dir, --trust, resume, any
 * --dangerously-* flag, any sandbox other than read-only, --search, --oss,
 * --profile, a model provider.
 */
import { CODEX_MODEL_NAME } from './policy.ts';

/** Sent as Codex developer instructions. Shown to the user in the confirmation. Not a security boundary. */
export const CODEX_INSTRUCTIONS =
  'You are Codex, answering one question in Boardroom, a local discussion application. Answer in plain text or Markdown. You have no usable tools, no files, no internet access and no memory of earlier conversations; if a question needs them, say so. Do not call any tool. Reply once; there is no follow-up.';

/** The lowest effort every current model offers. "ultra" is never used: it starts further agents. */
export const CODEX_REASONING_EFFORT = 'low';

/** Codex features that could act, read, connect or start something. Each is switched off by name. */
export const CODEX_FEATURES_OFF = [
  'shell_tool', 'view_image', 'code_mode_host', 'apps', 'plugins', 'remote_plugin', 'hooks', 'memories', 'goals', 'browser_use', 'computer_use',
  'in_app_browser', 'image_generation', 'tool_suggest', 'shell_snapshot', 'skill_mcp_dependency_install',
] as const;

/** Settings for this launch only; they outrank the settings file in the dedicated home. Values are TOML. */
export const CODEX_SETTINGS: readonly string[] = [
  'approval_policy="never"',
  'forced_login_method="chatgpt"',
  'cli_auth_credentials_store="file"',
  `model_reasoning_effort="${CODEX_REASONING_EFFORT}"`,
  'model_reasoning_summary="none"',
  'hide_agent_reasoning=true',
  'web_search="disabled"',
  'project_doc_max_bytes=0',
  'project_root_markers=[]',
  'history.persistence="none"',
  'check_for_update_on_startup=false',
  'analytics.enabled=false',
  'feedback.enabled=false',
  'allow_login_shell=false',
  'agents.enabled=false',
  'tools.update_plan.enabled=false',
  'skills.bundled.enabled=false',
  'skills.include_instructions=false',
  'include_apps_instructions=false',
  'include_permissions_instructions=false',
  'include_collaboration_mode_instructions=false',
  'include_environment_context=false',
  ...CODEX_FEATURES_OFF.map((f) => `features.${f}=false`),
  `developer_instructions=${JSON.stringify(CODEX_INSTRUCTIONS)}`,
];

export function codexArguments(model: string): readonly string[] {
  if (!CODEX_MODEL_NAME.test(model)) throw new Error('a live launch needs a full model name');
  return Object.freeze([
    'exec',
    '--json',
    '--strict-config',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--sandbox', 'read-only',
    '--color', 'never',
    '--model', model,
    ...CODEX_SETTINGS.flatMap((s) => ['-c', s]),
    '-',
  ]);
}

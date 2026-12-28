/**
 * What differs between the live providers (Assignment 012A; Grok since 013A). Everything else,
 * the gate, the adapter, attempt isolation and the harness, is one code path.
 * A provider without a profile cannot be live.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { OutboundTurn } from '../app/providers/contract.ts';
import { PROVIDER_FIXED_VARIABLES } from '../m0/billing-guard.ts';
import type { OutputFormat } from '../m0/types.ts';
import type { EnvView } from '../readiness/env-access.ts';
import type { EnvironmentReport } from '../readiness/types.ts';
import { claudeArguments, LIVE_SYSTEM_PROMPT, modelProblem } from './arguments.ts';
import { CODEX_INSTRUCTIONS, CODEX_REASONING_EFFORT, codexArguments } from './codex-arguments.ts';
import { GROK_REASONING_EFFORT, grokArguments, grokModelProblem } from './grok-arguments.ts';
import { composeGrokPrompt, grokPromptProblem } from './grok-prompt.ts';
import type { LiveProvider } from './home-config.ts';
import { CODEX_LIVE_AUTHORIZATION, CODEX_MODEL_NAME, GROK_LIVE_AUTHORIZATION, GROK_MODEL_NAME, LIVE_AUTHORIZATION, type LiveAuthorization, MODEL_NAME } from './policy.ts';

export const LIVE_PROVIDERS: readonly LiveProvider[] = ['claude', 'codex', 'grok'];

export interface LiveProfile {
  id: LiveProvider;
  /** The model's voice ("Claude") and the program that is started ("Claude Code"). */
  name: string;
  program: string;
  authorization: Readonly<LiveAuthorization>;
  modelName: RegExp;
  /** Requested reasoning effort, or null when Boardroom sets none. */
  reasoning: string | null;
  /** Fixed instructions sent beside the text; empty when `outbound` puts them into it. */
  instructions: string;
  /** The exact text this provider receives for a turn. Applied once, by the coordinator, before the text is shown and hashed. */
  outbound: (turn: OutboundTurn) => string;
  /** Null when the text has this provider's form; checked by the adapter before a launch. */
  promptProblem: (prompt: string) => string | null;
  /** Connection setting requested from the program; never proof of what it used. */
  requestedTransport: string | null;
  outputFormat: OutputFormat;
  args: (model: string) => readonly string[];
  /** Null when the evidence is enough, otherwise a fixed code. */
  modelProblem: (reported: readonly string[] | undefined, model: string) => string | null;
  /** False when the program never says which model answered. */
  reportsModel: boolean;
  /** Configuration outside the dedicated home; only a definite absence counts. */
  outsideClear: (e: EnvironmentReport, env: EnvView) => boolean;
  outsideText: { clear: string; found: string };
}

const AS_RENDERED = { outbound: (t: OutboundTurn) => t.text, promptProblem: () => null, requestedTransport: null };

export const PROFILES: Readonly<Record<LiveProvider, LiveProfile>> = {
  claude: {
    id: 'claude', name: 'Claude', program: 'Claude Code',
    authorization: LIVE_AUTHORIZATION, modelName: MODEL_NAME, reasoning: null, instructions: LIVE_SYSTEM_PROMPT, ...AS_RENDERED, outputFormat: 'claude-live',
    args: claudeArguments, modelProblem, reportsModel: true,
    // The whole managed folder, not only the one file readiness names: it can also hold drop-in settings, connectors and instructions.
    outsideClear: (e, env) => [e.claudeManagedSettings, e.anthropicProfilesDirectory].every((f) => f.value === 'absent') && folderAbsent(env.get('PROGRAMFILES'), 'ClaudeCode'),
    outsideText: { clear: 'No managed Claude settings and no Anthropic profile on this computer.', found: 'Managed Claude settings or an Anthropic profile may override the dedicated folder.' },
  },
  codex: {
    id: 'codex', name: 'Codex', program: 'Codex',
    authorization: CODEX_LIVE_AUTHORIZATION, modelName: CODEX_MODEL_NAME, reasoning: CODEX_REASONING_EFFORT, instructions: CODEX_INSTRUCTIONS, ...AS_RENDERED, outputFormat: 'codex-live',
    args: codexArguments,
    // Codex 0.180.0 names no model in its output; a reported re-route is refused by the output rules (record, limitation X-1).
    modelProblem: (reported) => (reported === undefined ? null : 'model-evidence-malformed'), reportsModel: false,
    // System-wide settings and requirements still apply with --ignore-user-config.
    outsideClear: (_e, env) => folderAbsent(env.get('PROGRAMDATA'), 'OpenAI', 'Codex'),
    outsideText: { clear: 'No system-wide Codex settings on this computer.', found: 'System-wide Codex settings may override the dedicated folder, or it could not be checked.' },
  },
  grok: {
    id: 'grok', name: 'Grok', program: 'Grok Build',
    authorization: GROK_LIVE_AUTHORIZATION, modelName: GROK_MODEL_NAME, reasoning: GROK_REASONING_EFFORT, instructions: '', outputFormat: 'grok-live',
    outbound: composeGrokPrompt, promptProblem: grokPromptProblem, requestedTransport: PROVIDER_FIXED_VARIABLES.grok!.GROK_HTTP_COMPATIBILITY!,
    args: grokArguments, modelProblem: grokModelProblem, reportsModel: true,
    // The unified program also reads the Cursor editor's system folder and hook file, whatever its own home is.
    outsideClear: (_e, env) => folderAbsent(env.get('PROGRAMDATA'), 'Cursor') && folderAbsent(env.get('USERPROFILE'), '.cursor', 'hooks.json'),
    outsideText: { clear: 'No Cursor settings or hooks on this computer that Grok Build would also use.', found: 'Settings or hooks of the Cursor editor may also apply to Grok Build, or it could not be checked.' },
  },
};

/** Only a definite "not there" counts. Policies in the Windows registry are not visible here (011A limitation L-3, 012A limitation X-5). */
function folderAbsent(root: string | undefined, ...names: string[]): boolean {
  if (root === undefined || root === '') return false;
  try {
    fs.lstatSync(path.join(root, ...names));
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

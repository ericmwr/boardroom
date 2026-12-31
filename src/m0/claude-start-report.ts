/**
 * What the start report of Claude Code said about extensions, as fixed words
 * and counts, and which documented event Boardroom does not know (Assignment
 * 016D-1D). Pure. It decides nothing: `initProblem` alone refuses, and it
 * refuses every extension, also the ones named here.
 *
 * Kept: the form of the field, how many entries it has, where they come from
 * in three groups, and names that stand word for word in the list below. Never
 * kept: any other name, a path, a version, a message or any other field.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Extensions that are part of Claude Code itself. The names stand as text in
 * the official program file of 2.1.358 (read as data, never started); eight of
 * them are also in its public documentation. Being listed is no approval.
 */
export const BUILT_IN_EXTENSIONS = [
  'cc-plugin-agents-md', 'cc-plugin-btw', 'cc-plugin-buddy', 'cc-plugin-claude-test', 'cc-plugin-diff', 'cc-plugin-easel', 'cc-plugin-example-prompts',
  'cc-plugin-flag-gate', 'cc-plugin-keep-awake', 'cc-plugin-mermaid', 'cc-plugin-mods-guide', 'cc-plugin-plan', 'cc-plugin-plugin-authoring',
  'cc-plugin-privacy', 'cc-plugin-promos', 'cc-plugin-responsive-mode', 'cc-plugin-telemetry', 'cc-plugin-terminal-progress', 'cc-plugin-tips',
  'cc-plugin-title-mark', 'cc-plugin-verbs', 'cc-plugin-you-should-know', 'claude-platform',
] as const;
/** Only an organization's managed settings decide about these two; a setting of Boardroom has no effect on them. */
export const POLICY_EXTENSIONS = ['cc-plugin-hipaa-default', 'cc-plugin-sec-default'] as const;

const KNOWN: readonly string[] = [...BUILT_IN_EXTENSIONS, ...POLICY_EXTENSIONS];
const MOST = 99;

export interface StartReportFacts {
  field: 'absent' | 'null' | 'list' | 'object' | 'other';
  /** Entries of the list, counted up to 99. */
  entries: number;
  /** Known names whose entry says that it is part of the program. That is the program's own statement, never proof. */
  builtIn: string[];
  /** Known names whose entry names another place: possibly something that only uses the name. */
  knownNameElsewhere: string[];
  /** Entries that say they are part of the program, with a name that is not on the list. */
  builtInUnknown: number;
  /** Everything else, for example an installed extension. */
  elsewhere: number;
  /** Load errors that the report lists; null when that field has an unexpected form. */
  errors: number | null;
}

export function startReportFacts(e: Obj): StartReportFacts {
  const p = e.plugins;
  const list = Array.isArray(p) ? p : [];
  const f: StartReportFacts = {
    field: p === undefined ? 'absent' : p === null ? 'null' : Array.isArray(p) ? 'list' : isObj(p) ? 'object' : 'other',
    entries: Math.min(list.length, MOST), builtIn: [], knownNameElsewhere: [], builtInUnknown: 0, elsewhere: 0,
    errors: e.plugin_errors === undefined ? 0 : Array.isArray(e.plugin_errors) ? Math.min(e.plugin_errors.length, MOST) : null,
  };
  for (const x of list.slice(0, MOST) as unknown[]) {
    const o = isObj(x) ? x : {};
    // The word of our own list, never the text of the report.
    const name = KNOWN.find((k) => k === o.name);
    const inside = o.path === 'builtin' && (o.source === undefined || (typeof o.name === 'string' && o.source === `${o.name}@builtin`));
    if (name === undefined) f[inside ? 'builtInUnknown' : 'elsewhere']++;
    else {
      const names = inside ? f.builtIn : f.knownNameElsewhere;
      if (!names.includes(name)) names.push(name);
    }
  }
  f.builtIn.sort();
  f.knownNameElsewhere.sort();
  return f;
}

/** Public names of streamed events that Boardroom refuses as unknown (type declarations of the official Agent SDK 0.3.358). Being listed is no approval. */
const DOCUMENTED_EVENTS: readonly string[] = [
  'auth_status', 'conversation_reset', 'prompt_suggestion', 'stream_event', 'tool_progress', 'tool_use_summary',
  ...['background_tasks_changed', 'commands_changed', 'control_request_progress', 'elicitation_complete', 'files_persisted', 'hook_progress', 'hook_response', 'hook_started', 'informational',
    'local_command_output', 'memory_recall', 'mirror_error', 'model_refusal_no_fallback', 'notification', 'plugin_install', 'session_writes_lost', 'task_notification', 'task_progress', 'task_started',
    'task_updated', 'worker_shutting_down'].map((s) => `system/${s}`),
];

/** The public name of an unknown event, or 'undocumented'. Never its content and never a name that is not on the list. */
export function unknownEventName(e: Obj): string {
  const name = e.type === 'system' ? `system/${String(e.subtype)}` : e.type;
  return DOCUMENTED_EVENTS.find((k) => k === name) ?? 'undocumented';
}

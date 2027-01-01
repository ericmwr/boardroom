/**
 * What a line looked like, without what it said (Assignment 016D-1F). Pure.
 *
 * A shape is made of fixed words, counts and, at most, one name that stands
 * letter for letter in a list below. A name on no list is never given, not even
 * in part, as a length or as a digest. No value, no other field name, no text.
 *
 * Being on a list is no approval: it only lets the report say the name.
 */
import { unknownEventName } from '../../src/m0/claude-start-report.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const system = (names: string): string[] => names.trim().split(/\s+/).map((n) => `system/${n}`);

/** Signs of a turn: the types and system events that only come with a question or an answer. */
export const TURN: readonly string[] = [
  'assistant', 'user', 'result', 'stream_event', 'rate_limit_event', 'tool_progress', 'tool_use_summary',
  ...system('init api_retry compact_boundary thinking_tokens model_refusal_fallback model_refusal_no_fallback permission_denied turn_starting turn_began_before_init turn_duration turn_preempted turn_handoff_available'),
];
/** Expected beside the answers; counted under these words. */
export const HARMLESS: readonly string[] = ['keep_alive', 'system/status'];
/** Declared in the official Agent SDK 0.3.358, but on neither list above nor on that of `unknownEventName`. */
export const ALSO_DOCUMENTED: readonly string[] = ['active_goal', 'control_cancel_request', 'system/session_state_changed'];
/**
 * One-way messages with which Claude Code's built-in extensions draw on a screen
 * (`@internal`, in no public declaration; read in the program file 2.1.335, the
 * names also stand in 2.1.358). They ask for nothing and need no answer.
 */
export const DRAWING: readonly string[] = system('ui_audio ui_focus ui_invalidate ui_log ui_notify ui_notify_cancel ui_panes ui_placed ui_scroll ui_status ui_toast');
/** Further undeclared names of both program files. Their meaning was not reviewed; only the names were. */
export const INTERNAL: readonly string[] = [
  'autocompact_state', 'bash_command', 'command_lifecycle', 'queued_notification', 'session_notice', 'transcript_mirror', 'workflow_launch',
  ...system(`agents_killed api_error away_summary bridge_state bridge_status checkpoint_done cloud_session_delta cloud_session_status code_change_published dev_intent
    feedback_draft_queued file_attachments_missing file_snapshot foreground_shell_task_rows inherited_asks_settled instruction_size_warning late_allow_not_run local_command
    memory_saved model_consent_fallback model_fallback peer_message_hold per_turn_effort_changed permission_check_status permission_retry post_turn_summary rewind_stand_in
    scheduled_task_fire session_metadata session_title_changed shell_cwd slack_tag_title start_folder stop_hook_summary task_list_statuses task_summary tool_host_result
    vcs_state_changed voice_call_talk`),
];
/** What a program may ask its host (declared, or answered by the official client). */
export const ASKED: readonly string[] = [
  'can_use_tool', 'elicitation', 'hook_callback', 'host_auth_token_refresh', 'mcp_message', 'oauth_token_refresh', 'remote_control_work_secret', 'request_user_dialog', 'ui_copy', 'ui_prompt_fill',
  'ui_prompt_paint', 'ui_prompt_read', 'ui_prompt_suggest', 'ui_read_selection', 'ui_view',
].map((n) => `control_request/${n}`);

export type Form =
  | 'text-beginning-like-json' | 'other-text' // not JSON
  | 'null' | 'list' | 'text' | 'number' | 'true-or-false' // JSON, but no object
  | 'no-type' | 'type-not-text' | 'unknown-type'
  | 'no-subtype' | 'subtype-not-text' | 'unknown-subtype'
  | 'listed-name';
export type Where = 'before-first-answer' | 'between-answers' | 'after-answers';
export interface Shape {
  form: Form;
  /** Only with 'listed-name', 'no-subtype', 'subtype-not-text' and 'unknown-subtype', and only from a list here. */
  name: string | null;
  where: Where;
  /** Whole lines before the first one of this shape, up to 99. */
  linesBefore: number;
  /** Fields of the first one, up to 99; null when it is no object. */
  fields: number | null;
  /** How often, up to 99. */
  count: number;
}
/** More different shapes than this are only counted. */
export const MAX_SHAPES = 8;
export const cap = (n: number): number => Math.min(n, 99);

const LISTED: ReadonlySet<string> = new Set([...TURN, ...HARMLESS, ...ALSO_DOCUMENTED, ...DRAWING, ...INTERNAL, ...ASKED, 'control_response', 'auth_status']);

/** The form of a parsed line and its name, if that name is on a list. */
export function formOf(o: unknown): Pick<Shape, 'form' | 'name' | 'fields'> {
  const of = (form: Form, name: string | null = null): Pick<Shape, 'form' | 'name' | 'fields'> => ({ form, name, fields: isObj(o) ? cap(Object.keys(o).length) : null });
  if (o === null) return of('null');
  if (Array.isArray(o)) return of('list');
  if (!isObj(o)) return of(typeof o === 'string' ? 'text' : typeof o === 'number' ? 'number' : 'true-or-false');
  if (!Object.hasOwn(o, 'type')) return of('no-type');
  if (typeof o.type !== 'string') return of('type-not-text');
  const inner = o.type === 'control_request' ? (isObj(o.request) ? o.request : {}) : o;
  if (o.type === 'system' || o.type === 'control_request') {
    if (!Object.hasOwn(inner, 'subtype')) return of('no-subtype', o.type);
    if (typeof inner.subtype !== 'string') return of('subtype-not-text', o.type);
    const name = `${o.type}/${inner.subtype}`;
    return LISTED.has(name) || (o.type === 'system' && unknownEventName(o) !== 'undocumented') ? of('listed-name', name) : of('unknown-subtype', o.type);
  }
  return LISTED.has(o.type) || unknownEventName(o) !== 'undocumented' ? of('listed-name', o.type) : of('unknown-type');
}

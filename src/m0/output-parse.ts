/**
 * Structured output parsing (proposal 7.2; tests T7, T11, T16, T20, T21).
 *
 * Parsers are written against hand-made fixtures built from DOCUMENTED shapes
 * (test/fixtures/provider-output/README.md). They are not verified against
 * real CLI output; that happens in M0B. Anything that does not match a known
 * shape is 'invalid' -> outcome invalid_output. Nothing here guesses a reply
 * out of noisy text.
 *
 * - Claude Code: one JSON object; `is_error` is checked before `result`
 *   [DOC A1, A2]. `stop_reason: "refusal"` as a refusal marker is an
 *   ASSUMPTION.
 * - Codex: JSON Lines events (`thread.started`, `turn.started`,
 *   `turn.completed`, `turn.failed`, `item.*`, `error`) [DOC C1]. The
 *   agent-message item fields (`item.type == "agent_message"`, `item.text`)
 *   are an ASSUMPTION.
 * - Grok Build: one JSON object at the end [DOC G2]; field names are not
 *   documented, so this parser is PROVISIONAL (`result`, optional `is_error`).
 */
import type { OutputFormat, Outcome } from './types.ts';

export type ParseResult =
  | { kind: 'reply'; text: string; models?: string[] }
  | { kind: 'refusal'; text: string; models?: string[] }
  | { kind: 'error'; category: 'login_required' | 'quota_reached' | 'provider_error'; note: string }
  | { kind: 'invalid'; note: string };

/** A short-lived server-side limit, documented as not the user's own usage limit (011A). */
const TEMPORARY_LIMIT = /temporarily limiting requests/i;
const LOGIN_PATTERNS = /login expired|oauth token revoked|token has expired|authentication required|login reached its time limit|not logged in|please run \/login|\blogin required\b|authentication[_ ]failed|invalid api key|unauthori[sz]ed|oauth token (?:has )?expired|sign in again/i;
const QUOTA_PATTERNS = /hit your (?:session|weekly|opus|sonnet)\b.{0,20}\blimit|usage credits (?:required|ran out)|out of usage credits|credit balance is too low|rejected \(429\)|usage limit|rate[_ ]limit|\bquota\b|limit reached|too many requests|insufficient credits|billing_error/i;

function classifyErrorText(text: string): 'login_required' | 'quota_reached' | 'provider_error' {
  if (TEMPORARY_LIMIT.test(text)) return 'provider_error';
  if (LOGIN_PATTERNS.test(text)) return 'login_required';
  if (QUOTA_PATTERNS.test(text)) return 'quota_reached';
  return 'provider_error';
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseSingleObject(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return null;
  try {
    const v: unknown = JSON.parse(trimmed);
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}

/** Documented by code.claude.com/docs (headless, errors; read 2026-12-26), not yet observed natively. */
function claudeErrorCategory(obj: Record<string, unknown>, text: string): 'login_required' | 'quota_reached' | 'provider_error' {
  const errors = Array.isArray(obj.errors) ? obj.errors.filter((e): e is string => typeof e === 'string').join(' ') : '';
  const all = `${text} ${errors}`;
  if (TEMPORARY_LIMIT.test(all)) return 'provider_error';
  if (obj.api_error_status === 401 || obj.api_error_status === 403) return 'login_required';
  if (obj.api_error_status === 429) return 'quota_reached';
  return classifyErrorText(all);
}

/** Names of the models listed in modelUsage; anything that is not a plain name is dropped. */
function claudeModels(obj: Record<string, unknown>): { models?: string[] } {
  if (!isRecord(obj.modelUsage)) return {};
  const models = Object.keys(obj.modelUsage).filter((m) => /^[A-Za-z0-9][A-Za-z0-9._:@\[\]-]{0,79}$/.test(m)).slice(0, 8);
  return models.length > 0 ? { models } : {};
}

export function parseClaude(stdout: string): ParseResult {
  const obj = parseSingleObject(stdout);
  if (obj === null) {
    // A missing sign-in can be printed as one plain line instead of JSON.
    const line = stdout.trim();
    if (line.length <= 200 && !line.includes('\n') && /^not logged in\b/i.test(line)) return { kind: 'error', category: 'login_required', note: 'plain-text sign-in message' };
    return { kind: 'invalid', note: 'stdout is not a single JSON object' };
  }
  if (obj.type !== 'result') return { kind: 'invalid', note: 'missing type "result"' };
  if (typeof obj.is_error !== 'boolean') return { kind: 'invalid', note: 'missing boolean is_error' };
  const text = typeof obj.result === 'string' ? obj.result : '';
  if (obj.is_error) {
    // Documented: on an API error is_error is true while subtype may still be "success".
    const category = claudeErrorCategory(obj, `${text} ${typeof obj.subtype === 'string' ? obj.subtype : ''}`);
    return { kind: 'error', category, note: `is_error=true (subtype ${typeof obj.subtype === 'string' ? obj.subtype.slice(0, 40) : 'absent'})` };
  }
  // Any documented sign that the run did not simply complete one turn is refused (011A).
  if (typeof obj.subtype === 'string' && obj.subtype !== 'success') return { kind: 'error', category: claudeErrorCategory(obj, text), note: `subtype ${obj.subtype.slice(0, 40)}` };
  if (typeof obj.terminal_reason === 'string' && obj.terminal_reason !== 'completed') return { kind: 'error', category: claudeErrorCategory(obj, text), note: `terminal_reason ${obj.terminal_reason.slice(0, 40)}` };
  if (typeof obj.result !== 'string') return { kind: 'invalid', note: 'missing string result' };
  if (typeof obj.num_turns === 'number' && obj.num_turns > 1) return { kind: 'invalid', note: 'more than one turn reported' };
  if (Array.isArray(obj.earlier_results) && obj.earlier_results.length > 0) return { kind: 'invalid', note: 'more than one result reported' };
  if (Array.isArray(obj.permission_denials) && obj.permission_denials.length > 0) return { kind: 'invalid', note: 'a tool request was reported' };
  if (obj.stop_reason === 'refusal') return { kind: 'refusal', text, ...claudeModels(obj) };
  return { kind: 'reply', text, ...claudeModels(obj) };
}

export function parseCodex(stdout: string): ParseResult {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { kind: 'invalid', note: 'no JSONL events' };
  const events: Record<string, unknown>[] = [];
  for (const line of lines) {
    try {
      const v: unknown = JSON.parse(line);
      if (!isRecord(v) || typeof v.type !== 'string') return { kind: 'invalid', note: 'event without string type' };
      events.push(v);
    } catch {
      return { kind: 'invalid', note: 'non-JSON line in JSONL stream' };
    }
  }
  const failure = events.find((e) => e.type === 'turn.failed' || e.type === 'error');
  if (failure !== undefined) {
    const err = isRecord(failure.error) ? failure.error : failure;
    const message = typeof err.message === 'string' ? err.message : '';
    return { kind: 'error', category: classifyErrorText(message), note: `${String(failure.type)} event` };
  }
  if (!events.some((e) => e.type === 'turn.completed')) return { kind: 'invalid', note: 'no turn.completed event' };
  const messages = events
    .filter((e) => e.type === 'item.completed' && isRecord(e.item) && e.item.type === 'agent_message' && typeof e.item.text === 'string')
    .map((e) => (e.item as Record<string, unknown>).text as string);
  if (messages.length === 0) return { kind: 'invalid', note: 'no agent_message item' };
  return { kind: 'reply', text: messages[messages.length - 1]! };
}

export function parseGrok(stdout: string): ParseResult {
  const obj = parseSingleObject(stdout);
  if (obj === null) return { kind: 'invalid', note: 'stdout is not a single JSON object (provisional parser)' };
  if (obj.is_error === true) {
    const text = typeof obj.result === 'string' ? obj.result : typeof obj.error === 'string' ? obj.error : '';
    return { kind: 'error', category: classifyErrorText(text), note: 'is_error=true (provisional parser)' };
  }
  if (typeof obj.result !== 'string') return { kind: 'invalid', note: 'missing string result (provisional parser)' };
  return { kind: 'reply', text: obj.result };
}

export function parseOutput(format: OutputFormat, stdout: string): ParseResult {
  switch (format) {
    case 'claude':
      return parseClaude(stdout);
    case 'codex':
      return parseCodex(stdout);
    case 'grok':
      return parseGrok(stdout);
  }
}

export interface ClassifyInput {
  parse: ParseResult;
  exitCode: number | null;
  /** Signal that ended the process when it was NOT sent by the harness. */
  externalSignal: string | null;
  stdoutTruncated: boolean;
  stdoutBytes: number;
}

/** Map parser result and exit status to an outcome. Harness-initiated stops are decided by the caller. */
export function classifyOutcome(input: ClassifyInput): Outcome {
  if (input.externalSignal !== null) return 'interrupted';
  if (input.stdoutTruncated) return 'invalid_output';
  const p = input.parse;
  if (p.kind === 'error') {
    if (p.category === 'login_required') return 'login_required';
    if (p.category === 'quota_reached') return 'quota_reached';
    return 'unknown_failure';
  }
  if (p.kind === 'reply') return input.exitCode === 0 ? 'success' : 'unknown_failure';
  if (p.kind === 'refusal') return input.exitCode === 0 ? 'refusal' : 'unknown_failure';
  // invalid
  if (input.exitCode === 0) return 'invalid_output';
  return input.stdoutBytes > 0 ? 'interrupted' : 'unknown_failure';
}

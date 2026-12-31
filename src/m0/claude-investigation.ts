/**
 * What Claude Code may report when it investigates through the Reader
 * (Assignment 016D-1; specification 0.4, RDR-7, RDR-8). Used only for the
 * output format 'claude-investigation'. The rules for ordinary questions
 * (parseClaudeLive) are separate and unchanged: they keep refusing any tool.
 *
 * The output is one JSON object per line. Everything not listed here makes the
 * answer unusable with a fixed code. Field names come from the public
 * description of Claude Code's streamed output (read 2026-12-30) and are not yet
 * observed natively for a run with tools.
 */
import { createHash } from 'node:crypto';
import { claudeErrorResult, claudeModelEvidence, claudeStopProblem, hasDuplicateKey, isCount, isRecord, undated } from './output-parse.ts';
import { startReportFacts, unknownEventName } from './claude-start-report.ts';
import type { StartReportFacts } from './claude-start-report.ts';
import type { ParseResult } from './output-parse.ts';
import type { ReportedCall } from './types.ts';

/** The one server and the five tools of the first version (RDR-3). */
export const READER_SERVER = 'boardroom';
export const READER_TOOLS = ['project_overview', 'find_files', 'search_text', 'read_lines', 'report_gap'] as const;
export type ReaderTool = (typeof READER_TOOLS)[number];
/** The one name of the variable that carries the secret into the program (never the command line). */
export const READER_TICKET_VARIABLE = 'BOARDROOM_READER_TICKET';

const PREFIX = `mcp__${READER_SERVER}__`;
export const reportedToolName = (t: ReaderTool): string => PREFIX + t;
const ALLOWED: ReadonlySet<string> = new Set(READER_TOOLS.map(reportedToolName));

type Obj = Record<string, unknown>;

/** Same content, same text: keys in order, no spaces. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (isRecord(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** Why the program's first line does not show exactly the Reader and nothing else, or null. */
export function initProblem(e: Obj): string | null {
  const { tools, mcp_servers: servers } = e;
  if (!Array.isArray(tools) || !tools.every((t) => typeof t === 'string') || !Array.isArray(servers)) return 'tool-list-missing';
  if (tools.some((t) => !ALLOWED.has(t as string))) return 'tools-offered';
  if (servers.length !== 1 || !isRecord(servers[0]) || servers[0].name !== READER_SERVER) return servers.length === 0 ? 'reader-not-connected' : 'connector-offered';
  if (servers[0].status !== 'connected' || (Array.isArray(e.mcp_server_errors) && e.mcp_server_errors.length > 0)) return 'reader-not-connected';
  if (tools.length !== ALLOWED.size || new Set(tools).size !== ALLOWED.size) return 'reader-tools-incomplete';
  if (e.plugins !== undefined && !(Array.isArray(e.plugins) && e.plugins.length === 0)) return 'extension-loaded';
  // "none": no API key. The subscription sign-in is not an API key.
  if (e.apiKeySource !== 'none' && e.apiKeySource !== 'oauth') return 'sign-in-not-subscription';
  if (typeof e.model !== 'string') return 'model-not-reported';
  return null;
}

/** The text of one reported result, or null when any part of it is not plain text. Nothing is left out before the comparison (A-078-01). */
function resultText(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content) || content.length === 0) return null;
  const parts = content.map((c) => (isRecord(c) && c.type === 'text' && typeof c.text === 'string' ? c.text : null));
  return parts.includes(null) ? null : parts.join('');
}

/** Notices that say nothing about tools, models or the answer. */
const SILENT_NOTICES: ReadonlySet<string> = new Set(['status', 'thinking_tokens', 'session_state_changed']);

/** Reads the stream one event at a time, so the same rules can also watch a running program. */
export class InvestigationReport {
  problem: string | null = null;
  /** The provider's own error result, classified as for ordinary questions. */
  error: ParseResult | null = null;
  initSeen = false;
  /** Fixed words and counts about extensions, kept whatever the check decides (016D-1D). */
  start: StartReportFacts | null = null;
  /** The public name of the first event that is not known here, or 'undocumented'. */
  unknownEvent: string | null = null;
  model: string | null = null;
  readonly calls: ReportedCall[] = [];
  result: Obj | null = null;
  readonly #open = new Map<string, ReportedCall>();
  readonly #ids = new Set<string>();

  #bad(code: string): void {
    this.problem ??= code;
  }

  #unknown(e: Obj): void {
    this.unknownEvent ??= unknownEventName(e);
    this.#bad('event-unknown');
  }

  line(text: string): void {
    if (text.trim() === '') return;
    let e: unknown;
    try {
      e = JSON.parse(text);
    } catch {
      return this.#bad('output-malformed');
    }
    if (!isRecord(e) || typeof e.type !== 'string') return this.#bad('output-malformed');
    if (hasDuplicateKey(text)) return this.#bad('duplicate-field');
    this.#event(e);
  }

  #event(e: Obj): void {
    if (this.result !== null && !(e.type === 'system' && SILENT_NOTICES.has(String(e.subtype)))) return this.#bad(e.type === 'result' ? 'more-than-one-result' : 'output-after-completion');
    if (e.type === 'system') return this.#system(e);
    if (e.type === 'rate_limit_event') {
      const i = e.rate_limit_info;
      if (!isRecord(i)) return this.#bad('output-malformed');
      if (i.overageEnabled === true) this.#bad('extra-usage-enabled');
      return;
    }
    if (e.type === 'result') {
      this.result = e;
      this.error = claudeErrorResult(e);
      return;
    }
    if (!this.initSeen) return this.#bad('start-report-missing');
    if (e.type === 'assistant') return this.#assistant(e);
    if (e.type === 'user') return this.#user(e);
    this.#unknown(e);
  }

  #system(e: Obj): void {
    if (e.subtype === 'init') {
      if (this.initSeen) return this.#bad('start-report-repeated');
      this.initSeen = true;
      this.start = startReportFacts(e);
      this.model = typeof e.model === 'string' ? e.model : null;
      const p = initProblem(e);
      if (p !== null) this.#bad(p);
      return;
    }
    const s = String(e.subtype);
    if (SILENT_NOTICES.has(s)) return;
    if (s === 'compact_boundary') return this.#bad('context-compacted');
    if (s === 'api_retry') return this.#bad('retry-reported');
    if (s === 'permission_denied') return this.#bad('tool-requested');
    if (s === 'model_refusal_fallback') return this.#bad('model-rerouted');
    this.#unknown(e);
  }

  #assistant(e: Obj): void {
    const m = e.message;
    if (!isRecord(m) || !Array.isArray(m.content) || (e.parent_tool_use_id !== undefined && e.parent_tool_use_id !== null)) return this.#bad('output-malformed');
    // A reported error carries a made-up model name; the result line classifies it.
    const failed = e.error !== undefined && e.error !== null;
    if (failed) this.#bad('error-reported');
    else if (typeof m.model !== 'string' || this.model === null || undated(m.model) !== undated(this.model)) this.#bad('model-rerouted');
    for (const b of m.content) {
      if (!isRecord(b)) return this.#bad('output-malformed');
      if (b.type === 'text' || b.type === 'thinking' || b.type === 'redacted_thinking') continue;
      if (b.type !== 'tool_use') return this.#bad('tool-requested'); // for example a tool that runs at the company
      if (typeof b.name !== 'string' || typeof b.id !== 'string' || !isRecord(b.input)) return this.#bad('output-malformed');
      if (!ALLOWED.has(b.name)) return this.#bad('tool-requested');
      if (this.#ids.has(b.id)) return this.#bad('tool-call-repeated');
      const call: ReportedCall = { tool: b.name.slice(PREFIX.length), argumentsSha256: createHash('sha256').update(canonicalJson(b.input)).digest('hex'), resultSha256: null, resultBytes: null };
      this.#ids.add(b.id);
      this.#open.set(b.id, call);
      this.calls.push(call);
    }
  }

  #user(e: Obj): void {
    const m = e.message;
    if (!isRecord(m) || !Array.isArray(m.content) || m.content.length === 0 || (e.parent_tool_use_id !== undefined && e.parent_tool_use_id !== null)) return this.#bad('output-malformed');
    for (const b of m.content) {
      if (!isRecord(b) || b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') return this.#bad('input-added');
      const call = this.#open.get(b.tool_use_id);
      if (call === undefined) return this.#bad('tool-result-unexpected');
      this.#open.delete(b.tool_use_id);
      const text = resultText(b.content);
      if (text === null) continue; // no readable text: the comparison with the ledger refuses it
      call.resultSha256 = createHash('sha256').update(text).digest('hex');
      call.resultBytes = Buffer.byteLength(text, 'utf8');
    }
  }

  /** The verdict on the complete output. */
  finish(): ParseResult {
    const bad = (note: string): ParseResult => ({ kind: 'invalid', note, calls: this.calls });
    // Another tool, another model or another sign-in is named first: it matters more than how the run ended.
    if (this.problem !== null && /^(?:tool|connector|extension|model-rerouted|sign-in|extra-usage)/.test(this.problem)) return bad(this.problem);
    if (this.error !== null) return this.error;
    if (this.problem !== null) return bad(this.problem);
    if (!this.initSeen) return bad('start-report-missing');
    const r = this.result;
    if (r === null) return bad('answer-missing');
    if (this.#open.size > 0) return bad('tool-call-unanswered');
    if (r.stop_reason === 'refusal' && typeof r.result === 'string') return { kind: 'refusal', text: r.result };
    if (r.num_turns === undefined || !isCount(r.num_turns, 1)) return bad(r.num_turns === undefined ? 'turn-count-missing' : 'turn-count-malformed');
    const stop = claudeStopProblem(r);
    if (stop !== null) return bad(stop);
    if (typeof r.result !== 'string' || r.result.trim() === '') return bad('answer-missing');
    const evidence = claudeModelEvidence(r.modelUsage);
    if ('problem' in evidence) return bad(evidence.problem);
    if (!evidence.models.some((m) => undated(m) === undated(this.model ?? ''))) return bad('model-rerouted');
    return { kind: 'reply', text: r.result, models: evidence.models, calls: this.calls };
  }
}

export function parseClaudeInvestigation(stdout: string): ParseResult {
  const line = stdout.trim();
  if (line.length <= 200 && !line.includes('\n') && /^not logged in\b/i.test(line)) return { kind: 'error', category: 'login_required', note: 'plain-text sign-in message' };
  const r = new InvestigationReport();
  for (const l of stdout.split(/\r?\n/)) r.line(l);
  return r.finish();
}

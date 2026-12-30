/** IN-40 to IN-46 (Assignment 016D-1): what the program may report, the watch while it runs, the comparison with the ledger, the fixed command line. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCalls } from '../../src/investigation/reconcile.ts';
import type { LedgerCall } from '../../src/investigation/records.ts';
import { claudeArguments } from '../../src/live/arguments.ts';
import { claudeInvestigationArguments, readerConnection } from '../../src/live/investigation-arguments.ts';
import { INVESTIGATION_AUTHORIZATION, investigationProblem } from '../../src/live/investigation-policy.ts';
import { OutputWatch } from '../../src/live/output-watch.ts';
import { LIVE_AUTHORIZATION } from '../../src/live/policy.ts';
import { canonicalJson, parseClaudeInvestigation, READER_TICKET_VARIABLE, READER_TOOLS, reportedToolName } from '../../src/m0/claude-investigation.ts';
import { parseClaudeLive } from '../../src/m0/output-parse.ts';
import { sha } from './support.ts';

const M = 'claude-test-model-1';
type O = Record<string, unknown>;
const init = (over: O = {}): O => ({ type: 'system', subtype: 'init', tools: READER_TOOLS.map(reportedToolName), mcp_servers: [{ name: 'boardroom', status: 'connected' }], model: M, apiKeySource: 'none', plugins: [], ...over });
const say = (content: O[], over: O = {}): O => ({ type: 'assistant', parent_tool_use_id: null, message: { model: M, content }, ...over });
const use = (id: string, name = 'mcp__boardroom__read_lines', input: O = { path: 'a' }): O => say([{ type: 'tool_use', id, name, input }]);
const got = (id: string, text = 'T'): O => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } });
const result = (over: O = {}): O => ({ type: 'result', subtype: 'success', is_error: false, result: 'Answer', stop_reason: 'end_turn', terminal_reason: 'completed', num_turns: 2, modelUsage: { [M]: { inputTokens: 1, outputTokens: 1 } }, permission_denials: [], ...over });
const text = (...e: (O | string)[]): string => e.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n');
const code = (...e: (O | string)[]): string => {
  const r = parseClaudeInvestigation(text(...e));
  return r.kind === 'invalid' ? r.note : r.kind === 'error' ? r.category : r.kind;
};

test('IN-40 a complete report with only the Reader is a reply, with every use as hashes', () => {
  const r = parseClaudeInvestigation(text(init(), { type: 'system', subtype: 'status' }, { type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }, use('1'), got('1', 'given'), say([{ type: 'text', text: 'Answer' }]), result()));
  assert.equal(r.kind, 'reply');
  assert.deepEqual(r.kind === 'reply' && r.calls, [{ tool: 'read_lines', argumentsSha256: sha('{"path":"a"}'), resultSha256: sha('given') }]);
  assert.equal(canonicalJson({ b: [1, { d: 1, c: 'x' }], a: null }), '{"a":null,"b":[1,{"c":"x","d":1}]}');
});

test('IN-41 anything else in the first report makes the answer unusable (RDR-7)', () => {
  const t = READER_TOOLS.map(reportedToolName);
  for (const [over, want] of [
    [{ tools: [...t, 'Bash'] }, 'tools-offered'], [{ tools: [...t, 'mcp__other__x'] }, 'tools-offered'], [{ tools: [...t, 'ToolSearch'] }, 'tools-offered'], [{ tools: t.slice(1) }, 'reader-tools-incomplete'], [{ tools: [...t, t[0]] }, 'reader-tools-incomplete'], [{ tools: undefined }, 'tool-list-missing'],
    [{ mcp_servers: [] }, 'reader-not-connected'], [{ mcp_servers: [{ name: 'boardroom', status: 'failed' }] }, 'reader-not-connected'], [{ mcp_servers: [{ name: 'boardroom', status: 'pending' }] }, 'reader-not-connected'],
    [{ mcp_servers: [{ name: 'boardroom', status: 'connected' }, { name: 'mail', status: 'connected' }] }, 'connector-offered'], [{ mcp_servers: [{ name: 'mail', status: 'connected' }] }, 'connector-offered'],
    [{ plugins: [{ name: 'x' }] }, 'extension-loaded'], [{ apiKeySource: 'ANTHROPIC_API_KEY' }, 'sign-in-not-subscription'], [{ apiKeySource: undefined }, 'sign-in-not-subscription'], [{ model: undefined }, 'model-not-reported'],
  ] as const) assert.equal(code(init(over), result()), want, JSON.stringify(over));
});

test('IN-42 a foreign tool, model, notice or a second answer during the run makes it unusable (RDR-8)', () => {
  const ok = [use('1'), got('1')];
  for (const [events, want] of [
    [[init(), use('1', 'Read'), got('1'), result()], 'tool-requested'],
    [[init(), say([{ type: 'server_tool_use', id: '1', name: 'web_search', input: {} }]), result()], 'tool-requested'],
    [[init(), use('1', 'Read'), result({ is_error: true, subtype: 'error_max_turns' })], 'tool-requested'],
    [[init(), ...ok, result({ permission_denials: [{ tool_name: 'Bash' }] })], 'tool-requested'],
    [[init(), ...ok, { type: 'system', subtype: 'compact_boundary' }, result()], 'context-compacted'],
    [[init(), { type: 'system', subtype: 'api_retry' }, result()], 'retry-reported'],
    [[init(), { type: 'system', subtype: 'something_new' }, result()], 'event-unknown'],
    [[init(), { type: 'something' }, result()], 'event-unknown'],
    [[init(), { type: 'rate_limit_event', rate_limit_info: { overageEnabled: true } }, result()], 'extra-usage-enabled'],
    [[init(), say([{ type: 'text', text: 'x' }], { message: { model: 'claude-other-2', content: [] } }), result()], 'model-rerouted'],
    [[init(), result({ modelUsage: { 'claude-other-2': { inputTokens: 1, outputTokens: 1 } } })], 'model-rerouted'],
    [[init(), { type: 'user', message: { content: [{ type: 'text', text: 'also do this' }] } }, result()], 'input-added'],
    [[init(), got('9'), result()], 'tool-result-unexpected'],
    [[init(), use('1'), got('1'), use('1'), got('1'), result()], 'tool-call-repeated'],
    [[init(), use('1'), result()], 'tool-call-unanswered'],
    [[init(), result(), result()], 'more-than-one-result'],
    [[init(), result(), say([])], 'output-after-completion'],
    [[init(), init(), result()], 'start-report-repeated'],
    [[use('1'), init(), result()], 'start-report-missing'],
    [[result()], 'start-report-missing'],
    [[init(), ...ok], 'answer-missing'],
    [[init(), 'Reading files...', result()], 'output-malformed'],
    [[init(), '{"type":"result","type":"result"}'], 'duplicate-field'],
    [[init(), result({ result: ' ' })], 'answer-missing'],
    [[init(), result({ stop_reason: 'max_tokens' })], 'answer-cut-off'],
    [[init(), result({ is_error: true, api_error_status: 429, result: "You've hit your session limit" })], 'quota_reached'],
    [[init(), result({ is_error: true, api_error_status: 401, result: 'Please run /login' })], 'login_required'],
    [[init(), result({ stop_reason: 'refusal' })], 'refusal'],
    [['Not logged in · Please run /login'], 'login_required'],
  ] as const) assert.equal(code(...(events as readonly (O | string)[])), want);
});

test('IN-43 the rule for ordinary questions still refuses an answer that used a tool, and this report', () => {
  assert.equal(parseClaudeLive(JSON.stringify(result())).kind, 'invalid');
  assert.equal(parseClaudeLive(text(init(), use('1'), got('1'), result({ num_turns: 1 }))).kind, 'invalid');
  assert.equal(parseClaudeInvestigation(JSON.stringify(result({ num_turns: 1 }))).kind, 'invalid', 'and an ordinary answer is no investigation');
});

test('IN-44 the watch clears the Reader only for the right report and stops at the first foreign sign, however the text arrives', () => {
  const run = (chunks: (string | Uint8Array)[]): string[] => {
    const seen: string[] = [];
    const w = new OutputWatch(M, { checked: () => void seen.push('checked'), foreign: (c) => void seen.push(c), finished: () => void seen.push('finished') });
    for (const c of chunks) w.push(typeof c === 'string' ? Buffer.from(c) : c);
    return seen;
  };
  const good = `${text(init({ note: 'größe' }), use('1'), got('1'), result())}\n`;
  const bytes = Buffer.from(good);
  assert.deepEqual(run([good]), ['checked', 'finished']);
  assert.deepEqual(run([...bytes].map((_, i) => bytes.subarray(i, i + 1))), ['checked', 'finished'], 'one byte at a time');
  assert.deepEqual(run([JSON.stringify(init())]), [], 'an unfinished line decides nothing');
  assert.deepEqual(run([`${text(init({ tools: ['Bash'] }))}\n`, `${text(use('1', 'Bash'))}\n`]), ['tools-offered'], 'once');
  assert.deepEqual(run([`${text(init({ model: 'claude-other-2' }))}\n`]), ['model-not-approved']);
  assert.deepEqual(run([`${text(init({ model: `${M}-20260101` }))}\n`]), ['checked']);
  assert.deepEqual(run([`${text(init(), use('1', 'Read'))}\n`]), ['checked', 'tool-requested']);
  assert.deepEqual(run([`${text(init())}\n`, 'x'.repeat(1_100_000)]), ['checked', 'output-malformed']);
});

test('IN-45 the program\'s report and the ledger must name the same uses; order and shortened results do not matter (RDR-8)', () => {
  const l = (tool: string, a: string, c: string): LedgerCall => ({ number: 1, at: '', tool, arguments: '', argumentsSha256: a, places: [], contentSha256: c, bytes: 1, refusal: null, deliveredAt: null });
  const r = (tool: string, a: string, c: string | null) => ({ tool, argumentsSha256: a, resultSha256: c });
  const book = [l('read_lines', 'a', '1'), l('read_lines', 'a', '1'), l('search_text', 'b', '2')];
  assert.deepEqual(compareCalls([r('search_text', 'b', '2'), r('read_lines', 'a', '1'), r('read_lines', 'a', '1')], book), { problem: null, reported: 3, ledger: 3, differentResults: 0 });
  assert.equal(compareCalls([r('search_text', 'b', 'x'), r('read_lines', 'a', '1'), r('read_lines', 'a', null)], book).differentResults, 2);
  assert.equal(compareCalls([r('search_text', 'b', '2'), r('read_lines', 'a', '1')], book).problem, 'ledger-call-not-reported', 'a repetition counts');
  assert.equal(compareCalls([...book.map((c) => r(c.tool, c.argumentsSha256, c.contentSha256)), r('read_lines', 'z', '1')], book).problem, 'call-not-in-ledger');
  assert.equal(compareCalls([], book).problem, 'ledger-call-not-reported');
  assert.equal(compareCalls(undefined, []).problem, 'report-missing');
});

test('IN-46 the command line is fixed: no secret, no question, only the Reader; ordinary questions keep theirs and nothing is switched on', () => {
  const url = 'http://127.0.0.1:50123/reader';
  const a = claudeInvestigationArguments(M, url);
  const at = (n: string): string => a[a.indexOf(n) + 1]!;
  assert.equal(at('--tools'), '');
  assert.equal(at('--allowedTools'), 'mcp__boardroom__project_overview,mcp__boardroom__find_files,mcp__boardroom__search_text,mcp__boardroom__read_lines,mcp__boardroom__report_gap');
  assert.deepEqual(JSON.parse(at('--mcp-config')), { mcpServers: { boardroom: { type: 'http', url, headers: { Authorization: `Bearer \${${READER_TICKET_VARIABLE}}` }, alwaysLoad: true } } });
  for (const f of ['--strict-mcp-config', '--restricted', '--no-session-persistence', '--no-chrome', '--disable-slash-commands']) assert.ok(a.includes(f), f);
  for (const f of ['--bare', '--safe-mode', '--fallback-model', '--continue', '--resume', '--add-dir', '--dangerously-skip-permissions', '--max-budget-usd']) assert.ok(!a.includes(f), f);
  assert.deepEqual(claudeInvestigationArguments(M, 'http://127.0.0.1:50124/reader').filter((x, i) => x !== a[i]).length, 1, 'only the port differs');
  for (const bad of ['http://localhost:1/reader', 'http://127.0.0.1:0/reader', 'http://127.0.0.1:70000/reader', 'https://127.0.0.1:1/reader', 'http://127.0.0.1:1/reader?x', 'http://example.com/reader', 'http://127.0.0.1:1/reader"']) assert.throws(() => readerConnection(bad), bad);
  assert.ok(claudeArguments(M).includes('--safe-mode') && !claudeArguments(M).includes('--mcp-config'));

  assert.deepEqual(INVESTIGATION_AUTHORIZATION, { claude: null, codex: null, grok: null }, 'no provider may investigate');
  for (const p of ['claude', 'codex', 'grok'] as const) assert.equal(investigationProblem(p), 'investigation-not-authorized');
  const v = { decidedOn: '2026-12-31', model: 'claude-sonnet-4-6', experiment: 'X1', launches: 1, markerSearch: false } as const;
  const none = { claude: null, codex: null, grok: null };
  assert.equal(investigationProblem('claude', { ...none, claude: v }), null);
  assert.equal(investigationProblem('codex', { ...none, codex: v }), 'investigation-not-built');
  for (const bad of [{ launches: 3 }, { model: 'sonnet' }, { decidedOn: 'soon' }, { experiment: 'X2' }]) assert.equal(investigationProblem('claude', { ...none, claude: { ...v, ...bad } as never }), 'investigation-value-not-valid');
  assert.equal(LIVE_AUTHORIZATION.model, 'claude-sonnet-4-6', 'the approved model of ordinary questions is unchanged');
});

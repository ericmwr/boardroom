/** IN-40 to IN-48 (Assignment 016D-1): what the program may report, the watch while it runs, the comparison with the ledger, the fixed command line. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCalls, contentDeliveries } from '../../src/investigation/reconcile.ts';
import type { LedgerCall } from '../../src/investigation/records.ts';
import { claudeArguments, LIVE_SETTINGS } from '../../src/live/arguments.ts';
import { claudeInvestigationArguments, INVESTIGATION_SETTINGS, readerConnection } from '../../src/live/investigation-arguments.ts';
import { INVESTIGATION_AUTHORIZATION, investigationProblem } from '../../src/live/investigation-policy.ts';
import { OutputWatch } from '../../src/live/output-watch.ts';
import { LIVE_AUTHORIZATION } from '../../src/live/policy.ts';
import { BUILT_IN_EXTENSIONS, POLICY_EXTENSIONS, startReportFacts } from '../../src/m0/claude-start-report.ts';
import { canonicalJson, parseClaudeInvestigation, READER_TICKET_VARIABLE, READER_TOOLS, reportedToolName } from '../../src/m0/claude-investigation.ts';
import { parseClaudeLive } from '../../src/m0/output-parse.ts';
import { sha, storeOf } from './support.ts';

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
  assert.deepEqual(r.kind === 'reply' && r.calls, [{ tool: 'read_lines', argumentsSha256: sha('{"path":"a"}'), resultSha256: sha('given'), resultBytes: 5 }]);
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

test('IN-49 every extension is refused, whatever it calls itself; what is kept are fixed words and counts (016D-1D)', () => {
  const own = (name: string): O => ({ name, path: 'builtin', source: `${name}@builtin` });
  const none = { entries: 0, builtIn: [], knownNameElsewhere: [], builtInUnknown: 0, elsewhere: 0, errors: 0 };
  const PRIVATE = 'C:\\Users\\Somebody\\secret-extension';
  for (const [plugins, want] of [
    [null, { ...none, field: 'null' }], [{}, { ...none, field: 'object' }], ['none', { ...none, field: 'other' }], [false, { ...none, field: 'other' }],
    [[own('cc-plugin-verbs'), own('cc-plugin-agents-md')], { ...none, field: 'list', entries: 2, builtIn: ['cc-plugin-agents-md', 'cc-plugin-verbs'] }],
    [[own('cc-plugin-sec-default')], { ...none, field: 'list', entries: 1, builtIn: ['cc-plugin-sec-default'] }],
    [[own('cc-plugin-somebody')], { ...none, field: 'list', entries: 1, builtInUnknown: 1 }],
    [[{ name: 'cc-plugin-verbs', path: PRIVATE }], { ...none, field: 'list', entries: 1, knownNameElsewhere: ['cc-plugin-verbs'] }],
    [[{ name: 'cc-plugin-verbs', path: 'builtin', source: `verbs@${PRIVATE}` }], { ...none, field: 'list', entries: 1, knownNameElsewhere: ['cc-plugin-verbs'] }],
    [[{ name: PRIVATE, path: PRIVATE, version: PRIVATE }, null, 'x', [own('cc-plugin-verbs')]], { ...none, field: 'list', entries: 4, elsewhere: 4 }],
    [Array.from({ length: 500 }, () => ({ name: PRIVATE })), { ...none, field: 'list', entries: 99, elsewhere: 99 }],
  ] as const) {
    const e = init({ plugins, session_id: PRIVATE, cwd: PRIVATE });
    assert.equal(code(e, result()), 'extension-loaded', JSON.stringify(want));
    const facts = startReportFacts(e);
    assert.deepEqual(facts, want);
    assert.ok(!/Users|secret|Somebody|somebody/.test(JSON.stringify(facts)));
    // The watch keeps the same facts although it stops at this line.
    const seen: string[] = [];
    const w = new OutputWatch(M, { checked: () => seen.push('checked'), foreign: (c) => seen.push(c), finished: () => seen.push('finished') });
    assert.equal(w.start, null);
    w.push(Buffer.from(`${JSON.stringify(e)}\n`));
    assert.deepEqual([seen, w.start], [['extension-loaded'], want]);
  }
  // As before 016D-1D: a missing field and an empty list pass this one check.
  for (const [plugins, field] of [[undefined, 'absent'], [[], 'list']] as const) {
    assert.deepEqual(startReportFacts(init({ plugins })), { ...none, field });
    assert.notEqual(code(init({ plugins }), use('1'), got('1'), result()), 'extension-loaded');
  }
  assert.equal(startReportFacts(init({ plugin_errors: [{ message: PRIVATE }] })).errors, 1);
  assert.equal(startReportFacts(init({ plugin_errors: PRIVATE })).errors, null);
});

test('IN-65 an unknown event still ends the run; only its public name is kept (016D-1D)', () => {
  for (const [event, want] of [
    [{ type: 'system', subtype: 'commands_changed', commands: ['PRIVATE'] }, 'system/commands_changed'], [{ type: 'tool_progress', tool_name: 'PRIVATE' }, 'tool_progress'],
    [{ type: 'system', subtype: 'PRIVATE' }, 'undocumented'], [{ type: 'PRIVATE' }, 'undocumented'], [{ type: 'commands_changed' }, 'undocumented'],
  ] as const) {
    assert.equal(code(init(), event, result()), 'event-unknown');
    const seen: string[] = [];
    const w = new OutputWatch(M, { checked: () => seen.push('checked'), foreign: (c) => seen.push(c), finished: () => seen.push('finished') });
    w.push(Buffer.from(`${text(init(), event)}\n`));
    assert.deepEqual([seen, w.unknownEvent], [['checked', 'event-unknown'], want]);
  }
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

test('IN-48 a reported result that is not plain text has no result; nothing is left out silently', () => {
  for (const content of [[], [{ type: 'image', source: {} }], [{ type: 'text', text: 'given' }, { type: 'image', source: {} }], undefined, 5]) {
    const p = parseClaudeInvestigation(text(init(), use('1'), { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '1', content }] } }, result()));
    assert.deepEqual(p.kind === 'reply' && p.calls!.map((c) => [c.resultSha256, c.resultBytes]), [[null, null]]);
  }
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

const l = (tool: string, a: string, c: string, over: Partial<LedgerCall> = {}): LedgerCall => ({ number: 1, at: '', tool, arguments: '', argumentsSha256: a, places: [], contentSha256: c, bytes: 100, refusal: null, deliveredAt: null, ...over });
const r = (tool: string, a: string, c: string | null, bytes = 100) => ({ tool, argumentsSha256: a, resultSha256: c, resultBytes: c === null ? null : bytes });

test('IN-45 report and ledger must name the same uses with the same results; only the order is free (RDR-8, A-078-01)', () => {
  const book = [l('read_lines', 'a', '1'), l('read_lines', 'a', '1'), l('search_text', 'b', '2')];
  const same = { problem: null, reported: 3, ledger: 3, differentResults: 0, shorterResults: 0, missingResults: 0 };
  const [a, b] = [r('read_lines', 'a', '1'), r('search_text', 'b', '2')];
  for (const order of [[a, a, b], [a, b, a], [b, a, a]]) assert.deepEqual(compareCalls(order, book), same, 'another order, with a repetition');
  const of = (...x: ReturnType<typeof r>[]) => {
    const c = compareCalls(x, book);
    return [c.problem, c.differentResults, c.shorterResults, c.missingResults];
  };
  // Same parameters, other result; the wrong one first must not take the row of a right one.
  assert.deepEqual(of(a, a, r('search_text', 'b', 'x')), ['result-differs', 1, 0, 0]);
  assert.deepEqual(of(r('read_lines', 'a', 'x', 101), a, b), ['result-differs', 1, 0, 0]);
  assert.deepEqual(of(a, a, r('search_text', 'b', 'x', 99)), ['result-shorter', 0, 1, 0]);
  assert.deepEqual(of(a, a, r('search_text', 'b', null)), ['result-not-reported', 0, 0, 1]);
  assert.deepEqual(of(r('search_text', 'b', 'x', 5), r('read_lines', 'a', 'y'), r('read_lines', 'a', null)), ['result-differs', 1, 1, 1], 'mixed: every kind is counted');
  assert.deepEqual(of(r('search_text', 'b', '1'), a, r('read_lines', 'a', '2')), ['result-differs', 2, 0, 0], 'two results exchanged between two uses');
  // Repetitions count on both sides.
  assert.equal(of(a, b)[0], 'ledger-call-not-reported');
  assert.equal(of(a, a, a, b)[0], 'call-not-in-ledger');
  assert.equal(of(a, a, b, r('read_lines', 'z', '1'))[0], 'call-not-in-ledger');
  assert.equal(of()[0], 'ledger-call-not-reported');
  assert.equal(compareCalls(undefined, []).problem, 'report-missing');
  // Nothing on both sides is no difference. That it is no investigation either is IN-47 and IN-62.
  assert.equal(compareCalls([], []).problem, null);
});

test('IN-47 only confirmed, not refused uses that gave lines with text count as project text (A-078-02)', () => {
  const store = storeOf({ 'a.md': '# A\n\nText.\n', 'empty.md': '', 'secret.txt': 'password = "Kuchen-4711-Geheim"\n' });
  const on = { deliveredAt: '2026-12-30T12:00:00.000Z' };
  const count = (...calls: LedgerCall[]): number => contentDeliveries(store, 1, calls);
  const read = (places: LedgerCall['places'], over: Partial<LedgerCall> = {}): LedgerCall => l('read_lines', 'a', '1', { ...on, places, ...over });
  assert.equal(count(), 0);
  assert.equal(count(read([['a.md', 1, 3]]), l('search_text', 'b', '1', { ...on, places: [['a.md', 3, 3]] })), 2);
  assert.equal(count(read([['a.md', 1, 3]], { deliveredAt: null })), 0, 'not confirmed');
  assert.equal(count(read([], { refusal: 'no-such-file' })), 0, 'refused');
  for (const tool of ['project_overview', 'find_files']) assert.equal(count(l(tool, 'a', '1', { ...on, places: [['a.md']] })), 0, 'names only');
  assert.equal(count(l('report_gap', 'a', '1', on), l('search_text', 'b', '1', on)), 0, 'a gap, and a search without a hit');
  assert.equal(count(read([['a.md', 2, 2]]), read([['empty.md', 1, 1]]), read([['secret.txt', 1, 1]])), 0, 'empty and withheld lines');
  store.close();
});

test('IN-46 the command line is fixed: no secret, no question, only the Reader; ordinary questions keep theirs; only X1 with Claude has a value (016D-1C)', () => {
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

  // Extensions of the program are switched off by name, for investigations only; everything else is as for ordinary questions (016D-1D).
  const { enabledPlugins, ...rest } = JSON.parse(at('--settings')) as O;
  assert.deepEqual(rest, LIVE_SETTINGS);
  assert.deepEqual(enabledPlugins, INVESTIGATION_SETTINGS.enabledPlugins);
  assert.deepEqual(Object.entries(enabledPlugins as O), BUILT_IN_EXTENSIONS.map((n) => [`${n}@builtin`, false]), 'only false, never true');
  assert.equal(new Set([...BUILT_IN_EXTENSIONS, ...POLICY_EXTENSIONS]).size, 25);
  assert.ok(!claudeArguments(M).join().includes('enabledPlugins'));

  assert.deepEqual(INVESTIGATION_AUTHORIZATION, { claude: { decidedOn: '2026-12-30', model: 'claude-sonnet-5-6', experiment: 'X1', launches: 1, markerSearches: 1 }, codex: null, grok: null }, 'exactly what Eric decided');
  assert.ok(Object.isFrozen(INVESTIGATION_AUTHORIZATION) && Object.isFrozen(INVESTIGATION_AUTHORIZATION.claude));
  assert.equal(investigationProblem('claude'), null);
  for (const p of ['codex', 'grok'] as const) assert.equal(investigationProblem(p), 'investigation-not-authorized');
  const v = { decidedOn: '2026-12-31', model: 'claude-sonnet-4-6', experiment: 'X1', launches: 1, markerSearches: 0 } as const;
  const none = { claude: null, codex: null, grok: null };
  assert.equal(investigationProblem('claude', none), 'investigation-not-authorized');
  assert.equal(investigationProblem('claude', { ...none, claude: v }), null);
  assert.equal(investigationProblem('codex', { ...none, codex: v }), 'investigation-not-built');
  for (const bad of [{ launches: 3 }, { markerSearches: 2 }, { model: 'sonnet' }, { decidedOn: 'soon' }, { experiment: 'X2' }]) assert.equal(investigationProblem('claude', { ...none, claude: { ...v, ...bad } as never }), 'investigation-value-not-valid');
  assert.equal(LIVE_AUTHORIZATION.model, 'claude-sonnet-4-6', 'the approved model of ordinary questions is unchanged');
});

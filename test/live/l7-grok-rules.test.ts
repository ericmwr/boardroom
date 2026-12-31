/** Live suite, part 7 (Assignment 013A): Grok authorization, arguments, dedicated-home rules, unpacked programs and output rules. Pure or read-only. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { GROK_DENIED, GROK_TOOLS_OFF, grokArguments, grokModelProblem } from '../../src/live/grok-arguments.ts';
import { classifyHomeEntry, GROK_SIGN_IN_PAGE, homeConfigProblem, homeConfigText } from '../../src/live/home-config.ts';
import { CODEX_LIVE_AUTHORIZATION, GROK_LIVE_AUTHORIZATION, GROK_MODEL_NAME, LIVE_AUTHORIZATION, livePolicies } from '../../src/live/policy.ts';
import { programPartsProblem, programPartsText, REVIEWED_PROGRAM_PARTS, type ReviewedParts } from '../../src/live/program-parts.ts';
import { checkBillingGuard } from '../../src/m0/billing-guard.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { classifyOutcome, grokSaysNotSignedIn, parseGrokLive } from '../../src/m0/output-parse.ts';
import { buildWindowsCommandLine, parseWindowsCommandLine } from '../../src/m0/windows-cmdline.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { buildHomes, REPO_ROOT, tempDir } from '../readiness/helpers.ts';
import { checkGrokParts } from '../../tools/grok-parts/run.ts';
import { GROK_MODEL, PARTS_ARCHIVE, PARTS_HOST, partsRoot, recordParts, unpackParts } from './support.ts';

test('LV-66 the repository authorizes for Grok exactly what Eric approved in 013B and 014B: 13 calls, one model, low effort, one executable with its reviewed programs; Claude and Codex are unchanged', () => {
  assert.deepEqual({ ...GROK_LIVE_AUTHORIZATION }, { callBudget: 13, nativeIsolationRecord: LIVE_AUTHORIZATION.nativeIsolationRecord, signInConfirmed: true, model: 'grok-4.7' });
  assert.deepEqual(APPROVED_EXECUTABLE_IDENTITIES.map((a) => a.provider), ['claude', 'claude', 'codex', 'grok']);
  const sha256 = 'A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3'.toLowerCase();
  assert.deepEqual(APPROVED_EXECUTABLE_IDENTITIES.find((a) => a.provider === 'grok'), { provider: 'grok', sha256, publisher: 'X Corp.', version: '2.0.25', approvedIn: '013B' });
  const a = grokArguments(GROK_LIVE_AUTHORIZATION.model!);
  assert.deepEqual([a[a.indexOf('--model') + 1], a[a.indexOf('--effort') + 1]], ['grok-4.7', 'low']);
  assert.deepEqual([LIVE_AUTHORIZATION.callBudget, LIVE_AUTHORIZATION.signInConfirmed, CODEX_LIVE_AUTHORIZATION.callBudget, CODEX_LIVE_AUTHORIZATION.signInConfirmed], [13, true, 13, true]);
  assert.equal(livePolicies().grok.providerTimeoutMs, 300_000);
  assert.deepEqual(REVIEWED_PROGRAM_PARTS, { [sha256]: { archive: 'a559578bd459b3b9c26e9126eeabe055512abef32f1bb035c0284c4dfa1b5401', checksums: '0bbbb6b6693fcdaa8cfdc160b9edc2b9bbeea97af08c6b06da482de00541c117' } }, 'the archive and checksum list of exactly the approved program');
});

test('LV-67 Grok arguments: fixed, one turn, low effort, every acting tool off and denied, no update, no question text, no bypass', () => {
  const a = grokArguments(GROK_MODEL);
  assert.equal(a.at(-1), '-p', 'the question comes from standard input');
  const after = (f: string): string => a[a.indexOf(f) + 1]!;
  assert.deepEqual(['--output-format', '--model', '--effort', '--max-turns', '--permission-mode', '--tools'].map(after), ['streaming-messages-json', GROK_MODEL, 'low', '1', 'dontAsk', 'todo_write']);
  for (const f of ['--no-auto-update', '--disable-web-search', '--no-subagents', '--no-plan', '--no-memory', '--verbatim']) assert.ok(a.includes(f), f);
  assert.equal(after('--disallowed-tools'), GROK_TOOLS_OFF.join(','));
  for (const t of ['run_terminal_cmd', 'read_file', 'search_replace', 'web_search', 'x_search', 'task', 'use_tool', 'Shell', 'Agent', 'todo_write', 'TodoWrite']) assert.ok(GROK_TOOLS_OFF.includes(t), t);
  assert.deepEqual(a.filter((_, i) => a[i - 1] === '--deny'), [...GROK_DENIED]);
  assert.doesNotMatch(a.join('\n'), /system-prompt|--rules|You are Grok/, 'the instructions are part of the question text (013D)');
  assert.doesNotMatch(a.join('\n'), /yolo|always-approve|bypass|--allow|--trust|--add-dir|--resume|--continue|--session|--fork|--plugin|--agent|api[-_]key|-fast/i);
  const childEnv = buildChildEnv({ parentEnv: { XAI_API_KEY: 'x', CURSOR_API_KEY: 'x' }, provider: 'grok', providerHome: '/h' });
  assert.deepEqual(childEnv.env, { GROK_HOME: '/h', GROK_AGENT_HOST_RUNTIME_DIR: path.join('/h', 'runtime'), GROK_HTTP_COMPATIBILITY: 'http1.1', GROK_SHARED_DAEMON: '0', GROK_AGENT_HOST_HOSTED_MCP: '0' }, 'only the dedicated home, its own programs folder and the fixed settings are added');
  const guard = (over: object = {}): boolean => checkBillingGuard({ provider: 'grok', args: a, parentEnvNames: [], childEnv, providerHome: '/h', ...over }).ok;
  assert.equal(guard(), true, 'the billing guard accepts exactly this list');
  for (const name of ['XAI_API_KEY', 'GROK_API_KEY', 'CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN', 'CURSOR_API_ENDPOINT']) assert.equal(guard({ parentEnvNames: [name] }), false, name);
  assert.equal(guard({ parentEnvNames: ['CURSOR_TRACE_ID'] }), true, 'a name that routes nothing');
  assert.equal(guard({ childEnv: { ...childEnv, env: { ...childEnv.env, GROK_AGENT_HOST_RUNTIME_DIR: '/elsewhere' } } }), false, 'the programs folder is fixed');
  for (const extra of ['--always-approve', '--yolo', '--trust', '--allow', '--resume']) assert.equal(guard({ args: [extra, ...a] }), false, extra);
  const line = ['C:\\x\\grok.exe', ...a];
  assert.deepEqual(parseWindowsCommandLine(buildWindowsCommandLine(line[0]!, a)), line, 'survives Windows quoting unchanged');
  for (const bad of ['grok', 'grok-latest', 'grok-0', 'grok-0.1-fast', 'grok-0.1-test-fast', 'composer-2.5', '--yolo', 'gpt-0.1-test', 'grok-0.1-Test', 'grok-0.1-test ']) {
    assert.ok(!GROK_MODEL_NAME.test(bad), bad);
    assert.throws(() => grokArguments(bad), /full model name/);
  }
  assert.ok(GROK_MODEL_NAME.test('grok-4.7'), 'the recommended model could be named');
  assert.deepEqual([[GROK_MODEL], [GROK_MODEL, 'x'], ['x'], [], undefined].map((m) => grokModelProblem(m, GROK_MODEL)), [null, 'model-mixed', 'model-not-approved', 'model-not-reported', 'model-not-reported']);
});

test('LV-68 dedicated Grok home: its own files are accepted by exact name and never opened; anything else blocks', (t) => {
  const home = path.join(buildHomes(tempDir('live-grok-home'), ['grok']), 'grok');
  assert.deepEqual(homeConfigProblem(home, 'grok'), { problem: null, providerManaged: 0 });
  for (const f of ['auth.json', 'auth.json.lock', 'version.json', 'models_cache.json']) fs.writeFileSync(path.join(home, f), 'SENTINEL');
  for (const d of ['sessions', 'logs', 'runtime']) fs.mkdirSync(path.join(home, d));
  const opened: string[] = [];
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (...a: Parameters<typeof fs.readFileSync>) => (opened.push(path.basename(String(a[0]))), read(...a)));
  assert.deepEqual(homeConfigProblem(home, 'grok'), { problem: null, providerManaged: 7 });
  assert.deepEqual(opened.sort(), ['boardroom-home.json', 'config.toml'], 'the sign-in is never opened');
  t.mock.restoreAll();
  for (const [name, problem] of [['AGENTS.md', 'home-configuration-added'], ['Claude.md', 'home-configuration-added'], ['hooks', 'home-configuration-added'], ['skills', 'home-configuration-added'], ['plugins', 'home-configuration-added'], ['mcp.json', 'home-configuration-added'], ['managed_config.toml', 'home-configuration-added'], ['trusted_folders.toml', 'home-configuration-added'], ['memory', 'home-configuration-added'], ['bin', 'home-unknown-entry'], ['downloads', 'home-unknown-entry'], ['vendor', 'home-unknown-entry'], ['auth.json.bak', 'home-unknown-entry'], ['auth.lock', 'home-unknown-entry'], ['something-new', 'home-unknown-entry']] as const) {
    fs.mkdirSync(path.join(home, name));
    assert.equal(homeConfigProblem(home, 'grok').problem, problem, name);
    fs.rmdirSync(path.join(home, name));
  }
  fs.appendFileSync(path.join(home, 'config.toml'), '\n');
  assert.equal(homeConfigProblem(home, 'grok').problem, 'home-configuration-changed');
  // The three rule sets never mix.
  assert.equal(classifyHomeEntry('auth.json', 'claude'), 'unknown');
  assert.equal(classifyHomeEntry('.credentials.json', 'grok'), 'unknown');
  assert.equal(classifyHomeEntry('auth.json.commit.lock', 'codex'), 'unknown');
});

test('LV-89 the Grok home as seen on the PC after the sign-in: exactly these twelve entries pass, the three new ones only in their reviewed form (A-055-01)', (t) => {
  const home = path.join(buildHomes(tempDir('live-grok-observed'), ['grok']), 'grok');
  const at = (n: string): string => path.join(home, n);
  const judge = (): string | null => homeConfigProblem(home, 'grok').problem;
  for (const d of ['agent-host', 'docs', 'logs', 'memtrace', 'runtime']) fs.mkdirSync(at(d));
  for (const f of ['auth.json', 'auth.json.commit.lock', 'auth.json.lock']) fs.writeFileSync(at(f), 'SENTINEL');
  fs.writeFileSync(at('managed_config.lock'), '');
  fs.writeFileSync(at('sign-in-page.json'), GROK_SIGN_IN_PAGE);
  assert.equal(Buffer.byteLength(GROK_SIGN_IN_PAGE), 17, 'the size seen on the PC; the program\'s other two values give 15 and 23');
  assert.deepEqual(fs.readdirSync(home).sort(), ['agent-host', 'auth.json', 'auth.json.commit.lock', 'auth.json.lock', 'boardroom-home.json', 'config.toml', 'docs', 'logs', 'managed_config.lock', 'memtrace', 'runtime', 'sign-in-page.json']);
  const touched: string[] = [];
  for (const m of ['readFileSync', 'openSync'] as const) {
    const original = fs[m] as (...a: unknown[]) => unknown;
    t.mock.method(fs, m, (...a: unknown[]) => (touched.push(path.basename(String(a[0]))), original(...a)));
  }
  assert.deepEqual(homeConfigProblem(home, 'grok'), { problem: null, providerManaged: 10 });
  assert.deepEqual([...new Set(touched)].sort(), ['boardroom-home.json', 'config.toml', 'sign-in-page.json'], 'no sign-in or lock file is opened');
  t.mock.restoreAll();
  fs.writeFileSync(path.join(at('memtrace'), '1-2.jsonl'), '{}');
  assert.equal(judge(), null, 'its measurements may grow');
  for (const n of ['memtrace', 'managed_config.lock', 'sign-in-page.json']) {
    const aside = path.join(path.dirname(home), 'aside');
    fs.renameSync(at(n), aside);
    assert.equal(judge(), null, `${n} is not required`);
    fs.symlinkSync(aside, at(n));
    assert.equal(judge(), 'home-entry-unexpected', `${n} as a link`);
    fs.unlinkSync(at(n));
    if (n === 'memtrace') fs.writeFileSync(at(n), '');
    else fs.mkdirSync(at(n));
    assert.equal(judge(), 'home-entry-unexpected', `${n} of another type`);
    fs.rmSync(at(n), { recursive: true });
    if (n !== 'memtrace') {
      fs.linkSync(aside, at(n));
      assert.equal(judge(), 'home-entry-unexpected', `${n} with a second name`);
      fs.unlinkSync(at(n));
      for (const content of ['x', '{"page":"grok"}', '{"page":"organization"}', '{"page":"cursos"}', '{"page":"cursor"}\n', '{"page":"CURSOR"}', ...(n === 'sign-in-page.json' ? [''] : [GROK_SIGN_IN_PAGE])]) {
        fs.writeFileSync(at(n), content);
        assert.equal(judge(), 'home-entry-unexpected', `${n}: ${JSON.stringify(content)}`);
        fs.unlinkSync(at(n));
      }
    }
    fs.renameSync(aside, at(n));
    assert.equal(judge(), null);
  }
  assert.doesNotMatch(homeConfigText('home-entry-unexpected', 'grok'), /[\\/]|\.json|\.lock|memtrace/, 'the message names no entry');
  for (const name of ['memtrace2', 'memtrace.json', 'MemTrace', '.memtrace', 'managed_config.lock.lock', 'managed_config', 'managed_config.json', 'managed_config.lock.bak', 'Managed_Config.lock', 'requirements.lock', 'config.toml.lock', 'config.lock', 'sign-in-page.json.tmp', 'sign-in-page.lock', 'sign-in-page', 'sign-in-page2.json', 'sign_in_page.json', 'cursor-cli-login.json', 'x.lock', 'x.json', 'trace-exports']) {
    assert.equal(classifyHomeEntry(name, 'grok'), 'unknown', name);
    fs.writeFileSync(at(name), '');
    assert.equal(judge(), 'home-unknown-entry', name);
    fs.unlinkSync(at(name));
  }
  for (const name of ['managed_config.toml', 'Managed_Config.TOML', 'managed_config.sig.json', 'requirements.toml', 'AGENTS.md', 'hooks', 'hooks.json', 'plugins', 'installed-plugins', 'trusted_folders.toml', 'sandbox_grants.toml', 'mcp.json', 'settings.json', 'skills']) {
    fs.writeFileSync(at(name), '');
    assert.equal(judge(), 'home-configuration-added', name);
    fs.unlinkSync(at(name));
  }
  assert.equal(judge(), null);
  for (const p of ['claude', 'codex'] as const) for (const n of ['memtrace', 'managed_config.lock', 'sign-in-page.json']) assert.equal(classifyHomeEntry(n, p), 'unknown', `${n} is a rule for Grok only`);
});

test('LV-69 unpacked programs: only the complete, unchanged and unlinked reviewed set passes; nothing is written', () => {
  const make = (): { home: string; root: string; reviewed: Record<string, ReviewedParts> } => {
    const home = tempDir('live-grok-parts');
    return { home, root: partsRoot(home), reviewed: { exe: unpackParts(home) } };
  };
  const ok = make();
  assert.equal(programPartsProblem('grok', 'exe', ok.home, ok.reviewed), null);
  assert.equal(programPartsProblem('grok', 'other', ok.home, ok.reviewed), 'parts-unknown-program');
  assert.equal(programPartsProblem('grok', 'toString', ok.home, ok.reviewed), 'parts-unknown-program');
  assert.equal(programPartsProblem('claude', 'other', '/nowhere', {}), null, 'no rule for the other providers');
  assert.equal(programPartsProblem('grok', 'exe', tempDir('live-grok-none'), ok.reviewed), 'parts-missing');
  fs.mkdirSync(path.join(ok.root, 'node-compile-cache'));
  fs.writeFileSync(path.join(ok.root, 'node-compile-cache', 'x'), 'cache');
  assert.equal(programPartsProblem('grok', 'exe', ok.home, ok.reviewed), null, 'limitation G-3: the cache is not compared');
  const node = (r: string): string => path.join(r, 'node', 'bin', 'node.exe');
  for (const [what, change] of [
    ['changed', (r) => fs.appendFileSync(node(r), 'x')],
    ['removed', (r) => fs.unlinkSync(node(r))],
    ['added', (r) => fs.writeFileSync(path.join(r, 'node', 'extra.dll'), '')],
    ['cache elsewhere', (r) => { fs.mkdirSync(path.join(r, 'node', 'node-compile-cache')); fs.writeFileSync(path.join(r, 'node', 'node-compile-cache', 'x'), ''); }],
    ['list changed', (r) => fs.appendFileSync(path.join(r, 'SHA256SUMS'), '\n')],
    ['list removed', (r) => fs.unlinkSync(path.join(r, 'SHA256SUMS'))],
    ['linked', (r) => { const aside = path.join(path.dirname(path.dirname(r)), 'aside'); fs.renameSync(node(r), aside); fs.symlinkSync(aside, node(r)); }],
    ['hard link', (r) => fs.linkSync(node(r), path.join(path.dirname(path.dirname(r)), 'second'))],
    ['second name of the list', (r) => fs.linkSync(path.join(r, 'SHA256SUMS'), path.join(path.dirname(path.dirname(r)), 'second-list'))],
  ] as [string, (r: string) => void][]) {
    const w = make();
    change(w.root);
    assert.equal(programPartsProblem('grok', 'exe', w.home, w.reviewed), 'parts-changed', what);
  }
});

const M = GROK_MODEL;
const I = { type: 'system', subtype: 'init', session_id: 's', apiKeySource: 'oauth', model: M, permissionMode: 'dontAsk', tools: ['todo_write'], mcp_servers: [] };
const say = (content: unknown, over: object = {}): object => ({ type: 'assistant', session_id: 's', parent_tool_use_id: null, message: { model: M, content, stop_reason: 'end_turn', ...over } });
const A = say([{ type: 'text', text: 'x' }]);
const E = { type: 'result', subtype: 'success', is_error: false, session_id: 's', num_turns: 1, result: 'x', stop_reason: 'end_turn', usage: { server_tool_use: { web_search_requests: 0 } }, modelUsage: { [M]: {} } };
const lines = (...e: (object | string)[]): string => e.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') + '\n';
const code = (...e: (object | string)[]): string => {
  const r = parseGrokLive(lines(...e));
  return r.kind === 'error' ? `${r.category}:${r.note}` : r.kind === 'invalid' ? r.note : r.kind;
};

test('LV-70 Grok output: only one start, one final answer and one successful end is a reply; reasoning is never part of it', () => {
  assert.deepEqual(parseGrokLive(lines(I, say([{ type: 'thinking', thinking: 'SECRET-THOUGHT' }, { type: 'text', text: 'x' }]), E)), { kind: 'reply', text: 'x', models: [M] });
  assert.deepEqual(parseGrokLive(lines(I, A, { ...E, modelUsage: {} })), { kind: 'reply', text: 'x', models: [M] }, 'documented: the list may be empty; the two other places still name the model');
  assert.deepEqual(parseGrokLive(lines(I, A, { ...E, modelUsage: { [M]: {}, 'b-1': {} } })), { kind: 'reply', text: 'x', models: [M, 'b-1'] }, 'the model rule refuses it');
  for (const [want, events] of [
    ['no-output', ['']],
    ['output-malformed', [I, 'plain text', A, E]],
    ['output-malformed', ['[1]']],
    ['output-malformed', [I, say('x'), E]],
    ['output-malformed', [I, say([{ type: 'text' }]), E]],
    ['output-malformed', [I, JSON.stringify(A).slice(0, 20)]],
    ['duplicate-field', [I, A, JSON.stringify(E).replace('"result":"x"', '"result":"a","result":"x"')]],
    ['turn-not-completed', [I, A]],
    ['more-than-one-result', [I, A, E, E]],
    ['start-not-one', [A, E]],
    ['start-not-one', [I, I, A, E]],
    ['start-not-one', [A, I, E]],
    ['output-after-completion', [I, E, A]],
    ['session-not-one', [I, A, { ...E, session_id: 't' }]],
    ['answer-missing', [I, E]],
    ['answer-missing', [I, say([]), E]],
    ['more-than-one-answer', [I, A, A, E]],
    ['answer-contradictory', [I, A, { ...E, result: 'y' }]],
    ['completion-contradictory', [I, A, { ...E, stop_reason: 'max_tokens' }]],
    ['stop-reason-missing', [I, A, { ...E, stop_reason: null }]],
    ['completion-contradictory', [I, A, { ...E, stop_reason: 'pause_turn' }]],
    ['turn-count-missing', [I, A, { ...E, num_turns: undefined }]],
    ['turn-count-not-one', [I, A, { ...E, num_turns: 2 }]],
    ['turn-count-not-one', [I, A, { ...E, subtype: 'error_max_turns', is_error: true }]],
    ['event-unknown', [I, { type: 'stream_event' }, A, E]],
    ['event-unknown', [I, { type: 'system', subtype: 'status' }, A, E]],
    ['completion-contradictory', [I, A, E, { type: 'error', message: 'x' }]],
    ['completion-contradictory', [I, A, E, { ...E, is_error: true, subtype: 'error_during_execution' }]],
    ['model-evidence-malformed', [I, A, { ...E, modelUsage: undefined }]],
    ['model-not-reported', [{ ...I, model: 'unknown' }, A, E]],
    ['refusal', [I, { ...E, stop_reason: 'refusal', result: '' }]],
  ] as [string, (object | string)[]][]) assert.equal(code(...events), want, JSON.stringify(events));
});

test('LV-71 Grok output: a tool, a connector, a wider permission or another sign-in withholds the answer', () => {
  assert.equal(code(I, say([{ type: 'tool_use', name: 'x' }]), A, E), 'tool-requested');
  assert.equal(code(I, say([{ type: 'server_tool_use', name: 'web_search' }]), A, E), 'tool-requested');
  assert.equal(code(I, say([{ type: 'text', text: 'x' }], { stop_reason: 'tool_use' }), E), 'tool-requested');
  assert.equal(code(I, { type: 'user', message: {} }, A, E), 'tool-requested');
  assert.equal(code(I, { ...A, parent_tool_use_id: 'p' }, E), 'tool-requested', 'another agent answered');
  assert.equal(code(I, A, { ...E, usage: { server_tool_use: { web_search_requests: 1 } } }), 'tool-requested');
  assert.equal(code(I, say([{ type: 'tool_use' }]), { type: 'error', message: 'usage limit' }), 'tool-requested', 'named first, whatever happened afterwards');
  assert.equal(code({ ...I, tools: ['read_file'] }, A, E), 'tools-offered');
  assert.equal(code({ ...I, tools: undefined }, A, E), 'tool-evidence-missing');
  assert.equal(code({ ...I, mcp_servers: [{ name: 'c' }] }, A, E), 'connector-offered');
  assert.equal(code({ ...I, permissionMode: 'bypassPermissions' }, A, E), 'permission-unexpected');
  for (const s of ['user', 'none', undefined]) assert.equal(code({ ...I, apiKeySource: s }, A, E), 'sign-in-not-subscription', String(s));
});

test('LV-72 Grok errors keep a fixed class; a plan it does not accept is never called a used-up limit; an error never turns into an answer', () => {
  const f = (message: string): string => code(I, { ...E, subtype: 'error_during_execution', is_error: true, result: '', errors: [message] });
  assert.equal(f("You've hit your usage limit"), 'quota_reached:usage-limit');
  assert.equal(f("Rate limited: You've hit your usage limit. Your SuperGrok subscription doesn't cover this account."), 'provider_error:subscription-restricted');
  assert.equal(f('This new version of Grok Build requires you to be on a unified X Subscription plan.'), 'provider_error:subscription-restricted');
  assert.equal(f('401 Unauthorized'), 'login_required:sign-in');
  assert.equal(f('unknown model id'), 'provider_error:model-unavailable');
  assert.equal(f('API error (status 503)'), 'provider_error:provider-busy');
  assert.equal(f('anything SECRET'), 'provider_error:provider-error');
  assert.equal(code({ type: 'error', message: 'Not signed in' }), 'login_required:sign-in');
  assert.equal(grokSaysNotSignedIn('Error: Not signed in. Run `grok login`'), true);
  assert.equal(grokSaysNotSignedIn('requires you to be on a unified X Subscription plan; sign in again'), false);
  assert.equal(grokSaysNotSignedIn('panic'), false);
  const end = (exitCode: number, ...e: object[]): string => classifyOutcome({ parse: parseGrokLive(lines(...e)), exitCode, externalSignal: null, stdoutTruncated: false, stdoutBytes: 9 });
  assert.equal(end(0, I, A, E), 'success');
  assert.equal(end(1, I, A, E), 'unknown_failure', 'a complete answer with an error exit code is not trusted');
  assert.equal(end(0, I, say([{ type: 'text', text: 'x' }], { stop_reason: 'refusal' }), { ...E, stop_reason: 'refusal' }), 'refusal');
  assert.equal(end(0, I, A, { ...E, stop_reason: 'refusal' }), 'invalid_output', 'contradictory (A-054-01)');
  assert.equal(end(0, I, say([{ type: 'text', text: 'x' }], { stop_reason: 'refusal' }), E), 'invalid_output', 'contradictory (A-054-01)');
});

test('LV-85 Grok output: the answer and the result must both say how it ended, and say the same; every other combination is withheld (A-054-01)', () => {
  const T = 'PARTIAL-SENTINEL';
  const VALUES = ['end_turn', 'max_tokens', 'model_context_window_exceeded', 'refusal', 'tool_use', 'stop_sequence', 'pause_turn', 'cancelled', 'End_Turn', '', 7, null, undefined];
  const same: Record<string, string> = { end_turn: 'reply', max_tokens: 'answer-cut-off', model_context_window_exceeded: 'answer-cut-off', refusal: 'refusal' };
  for (const a of VALUES) {
    for (const r of VALUES) {
      const out = lines(I, say([{ type: 'text', text: T }], { stop_reason: a }), { ...E, result: T, stop_reason: r });
      const parsed = parseGrokLive(out);
      const got = parsed.kind === 'invalid' ? parsed.note : parsed.kind;
      const want = [a, r].includes('tool_use') ? 'tool-requested' : [a, r].some((x) => x === null || x === undefined) ? 'stop-reason-missing' : a !== r ? 'completion-contradictory' : same[String(a)] ?? 'stop-reason-unexpected';
      assert.equal(got, want, `answer ${String(a)}, result ${String(r)}`);
      const eligible = parsed.kind === 'reply';
      assert.equal(eligible, a === 'end_turn' && r === 'end_turn', `answer ${String(a)}, result ${String(r)}`);
      if (!eligible) assert.ok(!JSON.stringify(parsed).includes(T), 'the withheld text is not passed on');
    }
  }
  // Documented: a response without content has no assistant line. Then the result alone says how it ended, never as an answer.
  for (const [r, want] of [['refusal', 'refusal'], ['max_tokens', 'answer-cut-off'], ['end_turn', 'answer-missing'], ['pause_turn', 'stop-reason-unexpected'], [undefined, 'stop-reason-missing']] as const) assert.equal(code(I, { ...E, result: '', stop_reason: r }), want, String(r));
  // A cut-off first part followed by a good one, and a stop reason given twice, are no complete answer.
  assert.equal(code(I, say([{ type: 'text', text: 'x' }], { stop_reason: 'max_tokens' }), A, E), 'completion-contradictory');
  assert.equal(code(I, JSON.stringify(A).replace('"stop_reason":"end_turn"', '"stop_reason":"refusal","stop_reason":"end_turn"'), E), 'duplicate-field');
});

test('LV-86 grok:parts: the read-only check before the sign-in uses the launch rule, names no path and changes nothing (A-054-03)', (t) => {
  const make = (unpacked = true): { env: Record<string, string>; root: string; home: string; reviewed: Record<string, ReviewedParts>; all: () => string[] } => {
    const base = tempDir('live-grok-cmd');
    const env = { USERPROFILE: path.join(base, 'user'), LOCALAPPDATA: path.join(base, 'local') };
    const bin = path.join(env.USERPROFILE, '.grok', 'bin');
    const home = path.join(env.LOCALAPPDATA, 'Boardroom', 'providers', 'grok');
    fs.mkdirSync(bin, { recursive: true });
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(bin, 'grok.exe'), 'synthetic grok');
    fs.writeFileSync(path.join(home, 'auth.json'), 'SENTINEL');
    const sums = unpacked ? unpackParts(home) : { archive: PARTS_ARCHIVE, checksums: '0'.repeat(64) };
    const all = (): string[] => (fs.readdirSync(base, { recursive: true }) as string[]).sort().map((f) => `${f} ${fs.statSync(path.join(base, f)).mtimeMs}`);
    return { env, home, root: partsRoot(home), reviewed: { [createHash('sha256').update('synthetic grok').digest('hex')]: sums }, all };
  };
  const ok = make();
  const before = ok.all();
  const opened: string[] = [];
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (...a: Parameters<typeof fs.readFileSync>) => (opened.push(path.basename(String(a[0]))), read(...a)));
  const good = checkGrokParts(ok);
  t.mock.restoreAll();
  assert.equal(good.code, 0);
  assert.match(good.text, /^RESULT: ALL UNPACKED PROGRAMS MATCH/);
  assert.ok(!opened.includes('auth.json'), 'the sign-in is never opened');
  assert.deepEqual(ok.all(), before, 'nothing was written');

  const changed = make();
  fs.appendFileSync(path.join(changed.root, 'node', 'bin', 'node.exe'), 'x');
  const layout = make();
  fs.writeFileSync(path.join(layout.home, 'runtime', PARTS_HOST.replace('SYNTHETIC-PC', 'OTHER-PC')), '');
  const record = make();
  fs.utimesSync(path.join(record.root, 'node', 'bin', 'node.exe'), 1, 1);
  const noProgram = make();
  fs.unlinkSync(path.join(noProgram.env.USERPROFILE!, '.grok', 'bin', 'grok.exe'));
  for (const [what, w, text] of [
    ['changed', changed, programPartsText('parts-changed')],
    ['another layout', layout, programPartsText('parts-layout')],
    ['another record', record, programPartsText('parts-record')],
    ['not unpacked', make(false), programPartsText('parts-missing')],
    ['another program', { ...make(), reviewed: undefined }, programPartsText('parts-unknown-program')],
    ['no program', noProgram, 'was not found or could not be read'],
    ['no folders', { env: {} }, 'are not known here'],
    ['relative folder', { env: { USERPROFILE: 'x', LOCALAPPDATA: 'y' } }, 'are not known here'],
  ] as const) {
    const r = checkGrokParts({ env: w.env, ...('reviewed' in w && w.reviewed !== undefined ? { reviewed: w.reviewed } : {}) });
    assert.equal(r.code, 3, what);
    assert.ok(r.text.startsWith('RESULT: REFUSED. ') && r.text.endsWith(' Do not sign in.') && r.text.includes(text), `${what}: ${r.text}`);
    assert.doesNotMatch(r.text, /[\\/]|live-grok-cmd|SYNTHETIC|OTHER|4444|5e5e/, 'no path, computer name or machine id');
  }

  // Outside the application start, only the two read-only commands, the extension check (its command lines) and the experiment X1 reach src/live; grok:parts only for the one rule.
  const tools = path.join(REPO_ROOT, 'tools');
  const users = (fs.readdirSync(tools, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && /from '[^']*\/live\//.test(fs.readFileSync(path.join(tools, f), 'utf8')));
  assert.deepEqual(users.sort(), [path.join('extension-check', 'setup.ts'), path.join('grok-evidence', 'run.ts'), path.join('grok-parts', 'run.ts'), path.join('investigation-x1', 'run.ts')], 'the two read-only commands (013A.1, 013C), X1 (016D-1) and the command lines of 016D-1E');
  const source = fs.readFileSync(path.join(tools, 'grok-parts', 'run.ts'), 'utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]), ['node:crypto', 'node:fs', 'node:path', 'node:url', '../../src/live/program-parts.ts']);
  assert.deepEqual([...new Set([...source.matchAll(/\bfs\.(\w+)/g)].map((m) => m[1]))], ['readFileSync']);
});

test('LV-87 the real layout of the unpacked programs: the one named folder and its two empty marker files, nothing else (013A.2)', () => {
  const make = (): { home: string; runtime: string; root: string; reviewed: Record<string, ReviewedParts> } => {
    const home = tempDir('live-grok-layout');
    return { home, runtime: path.join(home, 'runtime'), root: partsRoot(home), reviewed: { exe: unpackParts(home) } };
  };
  const judge = (w: ReturnType<typeof make>): string | null => programPartsProblem('grok', 'exe', w.home, w.reviewed);
  const LOCK = `.lock-${PARTS_ARCHIVE}`;
  const ID = '00000000-1111-2222-3333-444444444444';

  const ok = make();
  assert.deepEqual(fs.readdirSync(ok.runtime).sort(), [PARTS_ARCHIVE, LOCK, PARTS_HOST].sort());
  const before = (fs.readdirSync(ok.home, { recursive: true }) as string[]).sort().map((f) => `${f} ${fs.lstatSync(path.join(ok.home, f)).mtimeMs}`);
  assert.equal(judge(ok), null);
  assert.deepEqual((fs.readdirSync(ok.home, { recursive: true }) as string[]).sort().map((f) => `${f} ${fs.lstatSync(path.join(ok.home, f)).mtimeMs}`), before, 'nothing was written');
  for (const n of [LOCK, PARTS_HOST]) fs.utimesSync(path.join(ok.runtime, n), 1, 1);
  assert.equal(judge(ok), null, 'the times of the two marker files change with every use');
  for (const pc of ['a', 'X'.repeat(64)]) {
    const w = make();
    fs.renameSync(path.join(w.runtime, PARTS_HOST), path.join(w.runtime, `.host-${PARTS_ARCHIVE}@windows@${pc}@@${ID.toUpperCase()}`));
    assert.equal(judge(w), null, 'any computer');
  }

  const add = (name: string) => (w: ReturnType<typeof make>): void => fs.writeFileSync(path.join(w.runtime, name), '');
  const rename = (from: string, to: string) => (w: ReturnType<typeof make>): void => fs.renameSync(path.join(w.runtime, from), path.join(w.runtime, to));
  const other = 'ab'.repeat(32);
  const layout: [string, (w: ReturnType<typeof make>) => void][] = [
    ['unknown file', add('x')],
    ['unknown hidden file', add('.x')],
    ['second folder', (w) => fs.mkdirSync(path.join(w.runtime, other))],
    ['folder of another archive', rename(PARTS_ARCHIVE, other)],
    ['folder in capitals', rename(PARTS_ARCHIVE, PARTS_ARCHIVE.toUpperCase())],
    ['second host', add(PARTS_HOST.replace('SYNTHETIC-PC', 'OTHER-PC'))],
    ['second lock', add(`.lock-${other}`)],
    ['unlocked copy', add(`.unlocked-${PARTS_ARCHIVE}`)],
    ['unfinished copy', (w) => fs.mkdirSync(path.join(w.runtime, `.staging-${PARTS_ARCHIVE}-1`))],
    ['no lock', (w) => fs.unlinkSync(path.join(w.runtime, LOCK))],
    ['no host', (w) => fs.unlinkSync(path.join(w.runtime, PARTS_HOST))],
    ['lock of another archive', rename(LOCK, `.lock-${other}`)],
    ['host of another archive', rename(PARTS_HOST, PARTS_HOST.replace(PARTS_ARCHIVE, other))],
    ['lock with a suffix', rename(LOCK, `${LOCK}.exe`)],
    ...[`@linux@PC@@${ID}`, `@windows@@@${ID}`, `@windows@PC@${ID}`, `@windows@PC@x@${ID}`, `@windows@P C@@${ID}`, `@windows@P.C@@${ID}`, `@windows@${'X'.repeat(65)}@@${ID}`, '@windows@PC@@', `@windows@PC@@${ID}.exe`, `@windows@PC@@${ID.replaceAll('-', '')}`, `@windows@PC@@${ID.replace('4', 'g')}`, `@windows@PC@@${ID}\n`, ''].map((x): [string, (w: ReturnType<typeof make>) => void] => [`host name ${JSON.stringify(x)}`, rename(PARTS_HOST, `.host-${PARTS_ARCHIVE}${x}`)]),
    ...[LOCK, PARTS_HOST].flatMap((n): [string, (w: ReturnType<typeof make>) => void][] => [
      ['not empty', (w) => fs.writeFileSync(path.join(w.runtime, n), 'x')],
      ['a folder', (w) => { fs.unlinkSync(path.join(w.runtime, n)); fs.mkdirSync(path.join(w.runtime, n)); }],
      ['a link', (w) => { fs.renameSync(path.join(w.runtime, n), path.join(w.home, 'aside')); fs.symlinkSync(path.join(w.home, 'aside'), path.join(w.runtime, n)); }],
      ['a second name', (w) => fs.linkSync(path.join(w.runtime, n), path.join(w.home, 'aside'))],
    ]),
    ['programs behind a link', (w) => { fs.renameSync(w.root, path.join(w.home, 'aside')); fs.symlinkSync(path.join(w.home, 'aside'), w.root); }],
    ['everything behind a link', (w) => { fs.renameSync(w.runtime, path.join(w.home, 'aside')); fs.symlinkSync(path.join(w.home, 'aside'), w.runtime); }],
  ];
  for (const [what, change] of layout) {
    const w = make();
    change(w);
    assert.equal(judge(w), 'parts-layout', what);
  }
});

test("LV-88 Grok's own list of its files: exactly the reviewed names with their present size and time; it never replaces the hashes (013A.2)", () => {
  const make = (): { home: string; root: string; record: string; reviewed: Record<string, ReviewedParts> } => {
    const home = tempDir('live-grok-record');
    return { home, root: partsRoot(home), record: path.join(partsRoot(home), '.unpacked'), reviewed: { exe: unpackParts(home) } };
  };
  const judge = (w: ReturnType<typeof make>): string | null => programPartsProblem('grok', 'exe', w.home, w.reviewed);
  const edit = (f: (s: string) => string) => (w: ReturnType<typeof make>): void => fs.writeFileSync(w.record, f(fs.readFileSync(w.record, 'utf8')));
  for (const [what, change] of [
    ['empty', edit(() => '')],
    ['cut off', edit((s) => s.slice(0, -1))],
    ['a file missing', edit((s) => s.slice(s.indexOf('\n') + 1))],
    ['a file twice', edit((s) => s + s.slice(0, s.indexOf('\n') + 1))],
    ['an unknown file', edit((s) => `${s}1 1 x\n`)],
    ['the list itself', edit((s) => `${s}1 1 SHA256SUMS\n`)],
    ['a path outside', edit((s) => s.replace('host-dist/', '../host-dist/'))],
    ['Windows separators', edit((s) => s.replaceAll('/', '\\'))],
    ['Windows line ends', edit((s) => s.replaceAll('\n', '\r\n'))],
    ['an empty line', edit((s) => `${s}\n`)],
    ['another size', edit((s) => s.replace(/^\d+/, '1'))],
    ['another time', edit((s) => s.replace(/^(\d+) \d+/, '$1 1700000000000000000'))],
    ['no time', edit((s) => s.replace(/^(\d+) \d+/, '$1'))],
    ['a leading zero', edit((s) => `0${s}`)],
    ['a touched program', (w) => fs.utimesSync(path.join(w.root, 'node', 'bin', 'node.exe'), 1, 1)],
  ] as [string, (w: ReturnType<typeof make>) => void][]) {
    const w = make();
    change(w);
    assert.equal(judge(w), 'parts-record', what);
  }
  for (const [what, change] of [
    ['missing', (w) => fs.unlinkSync(w.record)],
    ['too large', (w) => fs.writeFileSync(w.record, 'x'.repeat(1024 * 1024 + 1))],
    ['a link', (w) => { fs.renameSync(w.record, path.join(w.home, 'aside')); fs.symlinkSync(path.join(w.home, 'aside'), w.record); }],
    ['a second one', (w) => fs.writeFileSync(path.join(w.root, 'node', '.unpacked'), '')],
    ['a changed program with a fitting list', (w) => { fs.writeFileSync(path.join(w.root, 'node', 'bin', 'node.exe'), 'SYNTHETIC node/bin/node.exe'); recordParts(w.home); }],
  ] as [string, (w: ReturnType<typeof make>) => void][]) {
    const w = make();
    change(w);
    assert.equal(judge(w), 'parts-changed', what);
  }
});

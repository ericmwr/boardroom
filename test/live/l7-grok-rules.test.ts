/** Live suite, part 7 (Assignment 013A): Grok authorization, arguments, dedicated-home rules, unpacked programs and output rules. Pure or read-only. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { GROK_DENIED, GROK_INSTRUCTIONS, GROK_TOOLS_OFF, grokArguments, grokModelProblem } from '../../src/live/grok-arguments.ts';
import { classifyHomeEntry, homeConfigProblem } from '../../src/live/home-config.ts';
import { CODEX_LIVE_AUTHORIZATION, GROK_LIVE_AUTHORIZATION, GROK_MODEL_NAME, LIVE_AUTHORIZATION, LIVE_POLICY } from '../../src/live/policy.ts';
import { programPartsProblem, programPartsText, REVIEWED_PROGRAM_PARTS } from '../../src/live/program-parts.ts';
import { checkBillingGuard } from '../../src/m0/billing-guard.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { classifyOutcome, grokSaysNotSignedIn, parseGrokLive } from '../../src/m0/output-parse.ts';
import { buildWindowsCommandLine, parseWindowsCommandLine } from '../../src/m0/windows-cmdline.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { buildHomes, REPO_ROOT, tempDir } from '../readiness/helpers.ts';
import { checkGrokParts } from '../../tools/grok-parts/run.ts';
import { GROK_MODEL, unpackParts } from './support.ts';

test('LV-66 the repository authorizes nothing for Grok; the values for Claude and Codex are the ones Eric approved (013A)', () => {
  assert.deepEqual({ ...GROK_LIVE_AUTHORIZATION }, { callBudget: 0, nativeIsolationRecord: LIVE_AUTHORIZATION.nativeIsolationRecord, signInConfirmed: false, model: null });
  assert.deepEqual(APPROVED_EXECUTABLE_IDENTITIES.map((a) => a.provider), ['claude', 'codex'], 'no Grok program is approved');
  assert.deepEqual([LIVE_AUTHORIZATION.callBudget, LIVE_AUTHORIZATION.signInConfirmed, CODEX_LIVE_AUTHORIZATION.callBudget, CODEX_LIVE_AUTHORIZATION.signInConfirmed], [3, true, 3, true]);
  assert.deepEqual([LIVE_POLICY.providerTimeoutMs, LIVE_POLICY.overallTimeoutMs, LIVE_POLICY.sharedHistoryAllowed], [120_000, 360_000, false]);
  assert.deepEqual(REVIEWED_PROGRAM_PARTS, { [('A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3').toLowerCase()]: '0bbbb6b6693fcdaa8cfdc160b9edc2b9bbeea97af08c6b06da482de00541c117' }, 'the checksum list of the program Eric installed; not an approval to run it');
});

test('LV-67 Grok arguments: fixed, one turn, low effort, every acting tool off and denied, no update, no question text, no bypass', () => {
  const a = grokArguments(GROK_MODEL);
  assert.equal(a.at(-1), '-p', 'the question comes from standard input');
  const after = (f: string): string => a[a.indexOf(f) + 1]!;
  assert.deepEqual(['--output-format', '--model', '--effort', '--max-turns', '--permission-mode', '--tools'].map(after), ['streaming-messages-json', GROK_MODEL, 'low', '1', 'dontAsk', 'todo_write']);
  for (const f of ['--no-auto-update', '--disable-web-search', '--no-subagents', '--no-plan', '--no-memory', '--verbatim']) assert.ok(a.includes(f), f);
  assert.equal(after('--disallowed-tools'), GROK_TOOLS_OFF.join(','));
  for (const t of ['run_terminal_cmd', 'read_file', 'search_replace', 'web_search', 'x_search', 'task', 'use_tool', 'Shell', 'Agent']) assert.ok(GROK_TOOLS_OFF.includes(t), t);
  assert.deepEqual(a.filter((_, i) => a[i - 1] === '--deny'), [...GROK_DENIED]);
  assert.equal(after('--system-prompt-override'), GROK_INSTRUCTIONS);
  assert.doesNotMatch(a.filter((x) => x !== GROK_INSTRUCTIONS).join('\n'), /yolo|always-approve|bypass|--allow|--trust|--add-dir|--resume|--continue|--session|--fork|--plugin|--agent|api[-_]key|-fast/i);
  const childEnv = buildChildEnv({ parentEnv: { XAI_API_KEY: 'x', CURSOR_API_KEY: 'x' }, provider: 'grok', providerHome: '/h' });
  assert.deepEqual(childEnv.env, { GROK_HOME: '/h', GROK_AGENT_HOST_RUNTIME_DIR: path.join('/h', 'runtime') }, 'only the dedicated home and its own programs folder are added');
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
  for (const [name, problem] of [['AGENTS.md', 'home-configuration-added'], ['Claude.md', 'home-configuration-added'], ['hooks', 'home-configuration-added'], ['skills', 'home-configuration-added'], ['plugins', 'home-configuration-added'], ['installed-plugins', 'home-configuration-added'], ['mcp.json', 'home-configuration-added'], ['managed_config.toml', 'home-configuration-added'], ['trusted_folders.toml', 'home-configuration-added'], ['memory', 'home-configuration-added'], ['bin', 'home-unknown-entry'], ['downloads', 'home-unknown-entry'], ['vendor', 'home-unknown-entry'], ['auth.json.bak', 'home-unknown-entry'], ['auth.lock', 'home-unknown-entry'], ['something-new', 'home-unknown-entry']] as const) {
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

test('LV-69 unpacked programs: only the complete, unchanged and unlinked reviewed set passes; nothing is written', () => {
  const make = (): { home: string; root: string; reviewed: Record<string, string> } => {
    const home = tempDir('live-grok-parts');
    return { home, root: path.join(home, 'runtime', 'synthetic'), reviewed: { exe: unpackParts(home) } };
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
    ['linked', (r) => { fs.renameSync(node(r), `${r}.exe`); fs.symlinkSync(`${r}.exe`, node(r)); }],
    ['hard link', (r) => fs.linkSync(node(r), path.join(path.dirname(path.dirname(r)), 'second'))],
    ['second set', (r) => fs.mkdirSync(path.join(path.dirname(r), 'other'))],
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
  const make = (unpacked = true): { env: Record<string, string>; root: string; home: string; reviewed: Record<string, string>; all: () => string[] } => {
    const base = tempDir('live-grok-cmd');
    const env = { USERPROFILE: path.join(base, 'user'), LOCALAPPDATA: path.join(base, 'local') };
    const bin = path.join(env.USERPROFILE, '.grok', 'bin');
    const home = path.join(env.LOCALAPPDATA, 'Boardroom', 'providers', 'grok');
    fs.mkdirSync(bin, { recursive: true });
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(bin, 'grok.exe'), 'synthetic grok');
    fs.writeFileSync(path.join(home, 'auth.json'), 'SENTINEL');
    const sums = unpacked ? unpackParts(home) : '0'.repeat(64);
    const all = (): string[] => (fs.readdirSync(base, { recursive: true }) as string[]).sort().map((f) => `${f} ${fs.statSync(path.join(base, f)).mtimeMs}`);
    return { env, home, root: path.join(home, 'runtime', 'synthetic'), reviewed: { [createHash('sha256').update('synthetic grok').digest('hex')]: sums }, all };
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
  const noProgram = make();
  fs.unlinkSync(path.join(noProgram.env.USERPROFILE!, '.grok', 'bin', 'grok.exe'));
  for (const [what, w, text] of [
    ['changed', changed, programPartsText('parts-changed')],
    ['not unpacked', make(false), programPartsText('parts-missing')],
    ['another program', { ...make(), reviewed: undefined }, programPartsText('parts-unknown-program')],
    ['no program', noProgram, 'was not found or could not be read'],
    ['no folders', { env: {} }, 'are not known here'],
    ['relative folder', { env: { USERPROFILE: 'x', LOCALAPPDATA: 'y' } }, 'are not known here'],
  ] as const) {
    const r = checkGrokParts({ env: w.env, ...('reviewed' in w && w.reviewed !== undefined ? { reviewed: w.reviewed } : {}) });
    assert.equal(r.code, 3, what);
    assert.ok(r.text.startsWith('RESULT: REFUSED. ') && r.text.endsWith(' Do not sign in.') && r.text.includes(text), `${what}: ${r.text}`);
    assert.doesNotMatch(r.text, /[\\/]|live-grok-cmd/, 'no path');
  }

  // Outside the application start, this command alone reaches src/live, and only for the one rule.
  const tools = path.join(REPO_ROOT, 'tools');
  const users = (fs.readdirSync(tools, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && /from '[^']*\/live\//.test(fs.readFileSync(path.join(tools, f), 'utf8')));
  assert.deepEqual(users, [path.join('grok-parts', 'run.ts')]);
  const source = fs.readFileSync(path.join(tools, 'grok-parts', 'run.ts'), 'utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]), ['node:crypto', 'node:fs', 'node:path', 'node:url', '../../src/live/program-parts.ts']);
  assert.deepEqual([...new Set([...source.matchAll(/\bfs\.(\w+)/g)].map((m) => m[1]))], ['readFileSync']);
});

/** Live suite, part 5 (Assignment 012A): Codex authorization, arguments, dedicated-home rules and output rules. Pure or read-only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CODEX_FEATURES_OFF, CODEX_INSTRUCTIONS, codexArguments } from '../../src/live/codex-arguments.ts';
import { classifyHomeEntry, homeConfigProblem } from '../../src/live/home-config.ts';
import { CODEX_LIVE_AUTHORIZATION, CODEX_MODEL_NAME, LIVE_AUTHORIZATION, LIVE_POLICY } from '../../src/live/policy.ts';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { checkBillingGuard } from '../../src/m0/billing-guard.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { classifyOutcome, CODEX_CODE_MODE_OFF, parseCodexLive } from '../../src/m0/output-parse.ts';
import { buildWindowsCommandLine, parseWindowsCommandLine } from '../../src/m0/windows-cmdline.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { buildHomes, tempDir } from '../readiness/helpers.ts';
import { CODEX_MODEL } from './support.ts';

test('LV-43 the repository authorizes for Codex exactly what Eric approved in 012B: three calls, one model, low effort, one executable', () => {
  assert.deepEqual({ ...CODEX_LIVE_AUTHORIZATION }, { callBudget: 3, nativeIsolationRecord: LIVE_AUTHORIZATION.nativeIsolationRecord, signInConfirmed: true, model: 'gpt-6.2-sol' });
  assert.deepEqual(APPROVED_EXECUTABLE_IDENTITIES.filter((a) => a.provider !== 'claude'), [{ provider: 'codex', sha256: '1CED3037C27AB68BD7E53E7EF5801293FEA743EC7474B6318D2788C8D0BBF9A2'.toLowerCase(), publisher: 'OpenAI OpCo, LLC', version: '0.180.0', approvedIn: '012B' }]);
  assert.notEqual(CODEX_LIVE_AUTHORIZATION, LIVE_AUTHORIZATION, 'Claude and Codex are authorized separately');
  const a = codexArguments(CODEX_LIVE_AUTHORIZATION.model!);
  assert.equal(a[a.indexOf('--model') + 1], 'gpt-6.2-sol');
  assert.ok(a.includes('model_reasoning_effort="low"'));
  assert.deepEqual([LIVE_POLICY.providerTimeoutMs, LIVE_POLICY.overallTimeoutMs, LIVE_POLICY.sharedHistoryAllowed], [120_000, 360_000, false]);
});

test('LV-44 Codex arguments: fixed, strict, read-only, every acting feature off, no question text, no bypass, no other billing route', () => {
  const a = codexArguments(CODEX_MODEL);
  assert.equal(a[0], 'exec');
  assert.equal(a.at(-1), '-', 'the question comes from standard input');
  for (const f of ['--json', '--strict-config', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check']) assert.ok(a.includes(f), f);
  assert.equal(a[a.indexOf('--sandbox') + 1], 'read-only');
  assert.equal(a[a.indexOf('--model') + 1], CODEX_MODEL);
  const settings = a.filter((_, i) => a[i - 1] === '-c');
  assert.equal(new Set(settings.map((s) => s.split('=')[0])).size, settings.length, 'no setting is given twice');
  for (const s of ['approval_policy="never"', 'forced_login_method="chatgpt"', 'cli_auth_credentials_store="file"', 'web_search="disabled"', 'project_doc_max_bytes=0', 'agents.enabled=false', 'skills.include_instructions=false', 'include_environment_context=false', 'model_reasoning_effort="low"']) assert.ok(settings.includes(s), s);
  for (const f of CODEX_FEATURES_OFF) assert.ok(settings.includes(`features.${f}=false`), f);
  assert.ok(settings.every((s) => !/features\.[a-z_]+=true/.test(s)), 'no feature is switched on');
  assert.ok(settings.includes(`developer_instructions=${JSON.stringify(CODEX_INSTRUCTIONS)}`));
  assert.doesNotMatch(a.join('\n'), /dangerous|full-auto|--trust|--add-dir|resume|--last|--search|--oss|--profile|model_provider|base_url|api_key|experimental_|mcp_servers|workspace-write/i);
  const childEnv = buildChildEnv({ parentEnv: { OPENAI_API_KEY: 'x' }, provider: 'codex', providerHome: '/h' });
  assert.deepEqual(Object.keys(childEnv.env), ['CODEX_HOME'], 'only the dedicated home is added');
  assert.equal(checkBillingGuard({ provider: 'codex', args: a, parentEnvNames: [], childEnv, providerHome: '/h' }).ok, true, 'the billing guard accepts exactly this list');
  assert.equal(checkBillingGuard({ provider: 'codex', args: a, parentEnvNames: ['OPENAI_API_KEY'], childEnv, providerHome: '/h' }).ok, false);
  const line = ['C:\\x\\codex.exe', ...a];
  assert.deepEqual(parseWindowsCommandLine(buildWindowsCommandLine(line[0]!, a)), line, 'survives Windows quoting unchanged');
  for (const bad of ['gpt', 'latest', 'gpt-0.1', 'o3', '--oss', 'claude-test-model-1', 'gpt-0.1-Test', 'gpt-0.1-test ']) {
    assert.ok(!CODEX_MODEL_NAME.test(bad), bad);
    assert.throws(() => codexArguments(bad), /full model name/);
  }
});

test('LV-45 dedicated Codex home: Codex\'s own files are accepted by name and never opened; anything else blocks', async (t) => {
  const home = path.join(buildHomes(tempDir('live-codex-home'), ['codex']), 'codex');
  assert.deepEqual(homeConfigProblem(home, 'codex'), { problem: null, providerManaged: 0 });
  for (const f of ['auth.json', 'installation_id', 'models_cache.json', 'version.json', 'state_5.sqlite', 'state_5.sqlite-wal', 'logs_2.sqlite']) fs.writeFileSync(path.join(home, f), 'SENTINEL');
  for (const d of ['log', 'tmp', 'sessions']) fs.mkdirSync(path.join(home, d));
  fs.mkdirSync(path.join(home, 'skills', '.system'), { recursive: true });
  const opened: string[] = [];
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (...a: Parameters<typeof fs.readFileSync>) => (opened.push(path.basename(String(a[0]))), read(...a)));
  assert.deepEqual(homeConfigProblem(home, 'codex'), { problem: null, providerManaged: 11 });
  assert.deepEqual(opened.sort(), ['boardroom-home.json', 'config.toml'], 'the sign-in is never opened');
  t.mock.restoreAll();

  for (const [name, problem] of [['AGENTS.md', 'home-configuration-added'], ['Agents.Override.md', 'home-configuration-added'], ['hooks.json', 'home-configuration-added'], ['rules', 'home-configuration-added'], ['work.config.toml', 'home-configuration-added'], ['environments.toml', 'home-configuration-added'], ['something-new.json', 'home-unknown-entry'], ['Config.toml.bak', 'home-unknown-entry']] as const) {
    fs.writeFileSync(path.join(home, name), '');
    assert.equal(homeConfigProblem(home, 'codex').problem, problem, name);
    fs.unlinkSync(path.join(home, name));
  }
  fs.mkdirSync(path.join(home, 'skills', 'mine'));
  assert.equal(homeConfigProblem(home, 'codex').problem, 'home-configuration-added', 'a skill Codex did not install');
  fs.rmdirSync(path.join(home, 'skills', 'mine'));
  fs.appendFileSync(path.join(home, 'config.toml'), '\n');
  assert.equal(homeConfigProblem(home, 'codex').problem, 'home-configuration-changed');
  // The two rule sets never mix.
  assert.equal(classifyHomeEntry('auth.json', 'claude'), 'unknown');
  assert.equal(classifyHomeEntry('.credentials.json', 'codex'), 'unknown');
  assert.equal(classifyHomeEntry('settings.json', 'codex'), 'unknown');
});

test('LV-62 the home as Eric saw it after the sign-in: exactly these seven entries pass; any other lock or sign-in name blocks (A-052-03)', (t) => {
  const home = path.join(buildHomes(tempDir('live-codex-observed'), ['codex']), 'codex');
  for (const f of ['auth.json', 'auth.json.lock', 'auth.lock']) fs.writeFileSync(path.join(home, f), 'SENTINEL');
  for (const d of ['log', 'tmp']) fs.mkdirSync(path.join(home, d));
  assert.deepEqual(fs.readdirSync(home).sort(), ['auth.json', 'auth.json.lock', 'auth.lock', 'boardroom-home.json', 'config.toml', 'log', 'tmp']);
  const touched: string[] = [];
  for (const m of ['readFileSync', 'openSync', 'lstatSync', 'statSync'] as const) {
    const original = fs[m] as (...a: unknown[]) => unknown;
    t.mock.method(fs, m, (...a: unknown[]) => (touched.push(path.basename(String(a[0]))), original(...a)));
  }
  assert.deepEqual(homeConfigProblem(home, 'codex'), { problem: null, providerManaged: 5 });
  assert.deepEqual([...new Set(touched)].sort(), ['boardroom-home.json', 'config.toml'], 'sign-in and lock files are neither opened nor measured');
  t.mock.restoreAll();
  for (const f of ['auth.json', 'auth.json.lock', 'auth.lock']) assert.equal(fs.readFileSync(path.join(home, f), 'utf8'), 'SENTINEL', 'unchanged');

  for (const name of ['.lock', 'lock', 'auth.lock.lock', 'auth.json.lock.lock', 'auth.lock.json', 'auth.json.lock.1', 'auth.json.lock.bak', 'auth.json.bak', 'auth.json.tmp', 'auth2.json', 'auth.toml', 'xauth.lock', 'config.toml.lock', 'config.lock', 'boardroom-home.json.lock', 'installation_id.lock', 'gateway_oauth.json', 'gateway_oauth.lock', 'daemon.lock', 'accounts']) {
    assert.equal(classifyHomeEntry(name, 'codex'), 'unknown', name);
    fs.writeFileSync(path.join(home, name), '');
    assert.equal(homeConfigProblem(home, 'codex').problem, 'home-unknown-entry', name);
    fs.unlinkSync(path.join(home, name));
  }
  for (const name of ['AUTH.LOCK', 'Auth.json.lock', 'auth.lock ', ' auth.lock', 'auth.json.lock\n']) assert.equal(classifyHomeEntry(name, 'codex'), 'unknown', JSON.stringify(name));
  for (const name of ['AGENTS.md', 'hooks.json', 'requirements.toml', 'auth.config.toml']) {
    fs.writeFileSync(path.join(home, name), '');
    assert.equal(homeConfigProblem(home, 'codex').problem, 'home-configuration-added', name);
    fs.unlinkSync(path.join(home, name));
  }
  fs.appendFileSync(path.join(home, 'config.toml'), '\n');
  assert.equal(homeConfigProblem(home, 'codex').problem, 'home-configuration-changed');
  for (const name of ['auth.json.lock', 'auth.lock']) assert.equal(classifyHomeEntry(name, 'claude'), 'unknown', 'not a rule for the Claude folder');
});

const T = { type: 'thread.started', thread_id: 't' };
const B = { type: 'turn.started' };
const item = (type: string, over: object = {}, event = 'item.completed'): object => ({ type: event, item: { id: 'i', type, ...over } });
const A = item('agent_message', { text: 'x' });
const E = { type: 'turn.completed', usage: { input_tokens: 5, cached_input_tokens: 0, output_tokens: 2, reasoning_output_tokens: 0 } };
const W = item('error', { message: CODEX_CODE_MODE_OFF, severity: 'warning' });
const lines = (...e: (object | string)[]): string => e.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') + '\n';
const code = (...e: (object | string)[]): string => {
  const r = parseCodexLive(lines(...e));
  return r.kind === 'error' ? `${r.category}:${r.note}` : r.kind === 'invalid' ? r.note : r.kind;
};

test('LV-46 Codex output: only one complete turn with one final answer is a reply; reasoning is never part of it', () => {
  const r = parseCodexLive(lines(T, W, B, item('reasoning', { text: 'SECRET-THOUGHT' }), item('agent_message', { text: '' }, 'item.started'), A, E));
  assert.deepEqual(r, { kind: 'reply', text: 'x' }, 'no reasoning and no invented model name');
  assert.equal(code(T, B, A, E), 'reply');
  for (const [want, events] of [
    ['no-output', ['']],
    ['output-malformed', [T, B, 'plain text', A, E]],
    ['output-malformed', [T, B, '[1]', A, E]],
    ['output-malformed', [T, B, JSON.stringify(A).slice(0, 20)]],
    ['duplicate-field', [T, B, '{"type":"item.completed","item":{"type":"agent_message","text":"a","text":"b"}}', E]],
    ['turn-not-completed', [T, B, A]],
    ['turn-count-not-one', [T, B, A, E, E]],
    ['turn-count-not-one', [T, B, B, A, E]],
    ['turn-count-not-one', [T, A, E]],
    ['thread-not-one', [B, A, E]],
    ['thread-not-one', [T, T, B, A, E]],
    ['thread-not-one', [B, T, A, E]],
    ['output-after-completion', [T, B, A, E, item('reasoning')]],
    ['output-out-of-order', [T, A, B, E]],
    ['answer-missing', [T, B, E]],
    ['answer-missing', [T, B, item('agent_message', { text: '  \n' }), E]],
    ['more-than-one-answer', [T, B, A, A, E]],
    ['answer-not-final', [T, B, item('agent_message', { text: 'x', phase: 'commentary' }), A, E]],
    ['usage-malformed', [T, B, A, { type: 'turn.completed' }]],
    ['usage-malformed', [T, B, A, { ...E, usage: { input_tokens: 5, output_tokens: 0 } }]],
    ['usage-malformed', [T, B, A, { ...E, usage: { input_tokens: 5, output_tokens: 2, cached_input_tokens: '1' } }]],
    ['event-unknown', [T, B, { type: 'turn.paused' }, A, E]],
    ['warning-reported', [T, item('error', { message: 'something else', severity: 'warning' }), B, A, E]],
    ['error-reported', [T, item('error', { message: CODEX_CODE_MODE_OFF }), B, A, E]],
    ['completion-contradictory', [T, B, A, { type: 'error', message: 'reconnecting 1/5' }, E]],
    ['completion-contradictory', [T, B, A, E, { type: 'turn.failed', error: { message: 'x' } }]],
  ] as const) assert.equal(code(...events), want, JSON.stringify(events));
});

test('LV-47 Codex output: every tool trace and every reported re-route withholds the answer', () => {
  for (const type of ['command_execution', 'file_change', 'mcp_tool_call', 'tool_call', 'collab_tool_call', 'web_search', 'todo_list', 'function_call_output', 'sub_agent_activity', 'something_new']) {
    for (const event of ['item.started', 'item.updated', 'item.completed']) assert.equal(code(T, B, item(type, {}, event), A, E), 'tool-requested', `${type} ${event}`);
  }
  assert.equal(code(T, B, item('web_search'), { type: 'turn.failed', error: { message: "You've hit your usage limit" } }), 'tool-requested', 'named first, whatever happened afterwards');
  assert.equal(code(T, B, item('error', { message: 'model rerouted: gpt-0.1-test -> gpt-0.2-other (capacity)' }), A, E), 'model-rerouted');
});

test('LV-48 Codex errors keep a fixed class; an error code of the program never turns into an answer', () => {
  const f = (message: string): string => code(T, B, { type: 'turn.failed', error: { message } });
  assert.equal(f("You've hit your usage limit. Upgrade to Pro"), 'quota_reached:usage-limit');
  assert.equal(f('Your workspace is out of credits.'), 'quota_reached:usage-limit');
  assert.equal(f('unexpected status 401 Unauthorized'), 'login_required:sign-in');
  assert.equal(f('ChatGPT login is required, but an API key is currently being used. Logging out.'), 'login_required:sign-in');
  assert.equal(f('usage_not_included'), 'quota_reached:usage-limit');
  assert.equal(f('workspace_access_denied'), 'provider_error:subscription-restricted');
  assert.equal(f("The 'x' model is not supported when using Codex with a ChatGPT account."), 'provider_error:subscription-restricted');
  assert.equal(f('The model `x` does not exist'), 'provider_error:model-unavailable');
  assert.equal(f('exceeded retry limit, last status: 429 Too Many Requests'), 'provider_error:provider-busy');
  assert.equal(f('anything SECRET'), 'provider_error:provider-error');
  assert.equal(code(T, B, { type: 'turn.failed' }), 'provider_error:provider-error');
  assert.equal(code({ type: 'error', message: 'Not logged in' }), 'login_required:sign-in');
  const end = (exitCode: number, ...e: object[]): string => classifyOutcome({ parse: parseCodexLive(lines(...e)), exitCode, externalSignal: null, stdoutTruncated: false, stdoutBytes: 9 });
  assert.equal(end(1, T, B, { type: 'turn.failed', error: { message: 'content_policy_violation' } }), 'refusal');
  assert.equal(end(1, T, B, A, E), 'unknown_failure', 'a complete answer with an error exit code is not trusted');
  assert.equal(end(0, T, B, A, E), 'success');
});

test('LV-49 the attempt journal names the provider of a run; older entries stay valid; an unknown provider is damage', () => {
  const file = path.join(tempDir('live-provider-journal'), 'attempts.jsonl');
  fs.writeFileSync(file, '');
  const r = AttemptRegistry.recover(file).registry;
  r.createRun('old', 1);
  r.createRun('new', 1, 'codex');
  const again = AttemptRegistry.recover(file).registry;
  assert.equal(again.integrity().status, 'ok');
  assert.equal(again.getRun('old')!.provider, undefined);
  assert.equal(again.getRun('new')!.provider, 'codex');
  fs.appendFileSync(file, `${fs.readFileSync(file, 'utf8').trim().split('\n').at(-1)!.replace('"new"', '"x"').replace('codex', 'other')}\n`);
  assert.notEqual(AttemptRegistry.recover(file).registry.integrity().status, 'ok');
});

#!/usr/bin/env node
// SIMULATED Grok Build (Assignment 013A). TEST FIXTURE ONLY: it is not Grok,
// contacts nothing and knows no sign-in. It receives the exact arguments,
// environment, folder and input that the approved executable would receive,
// records them, and prints synthetic lines in the documented
// "streaming-messages-json" form.
//
// argv: <plan as JSON: {scenario, record, reply?, delayMs?, lines?}> <the real arguments...>
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';

const plan = JSON.parse(process.argv[2]);
const args = process.argv.slice(3);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const stdin = Buffer.concat(chunks).toString('utf8');
const home = process.env.GROK_HOME ?? '';
fs.appendFileSync(plan.record, `${JSON.stringify({ args, stdin, cwd: process.cwd(), envNames: Object.keys(process.env).sort(), home: process.env.GROK_HOME ?? null, parts: process.env.GROK_AGENT_HOST_RUNTIME_DIR ?? null, fixed: { http: process.env.GROK_HTTP_COMPATIBILITY ?? null, shared: process.env.GROK_SHARED_DAEMON ?? null, connectors: process.env.GROK_AGENT_HOST_HOSTED_MCP ?? null }, temp: process.env.TEMP ?? null, pid: process.pid })}\n`);

const model = args[args.indexOf('--model') + 1];
const ids = { session_id: 'synthetic-session' };
const init = (over = {}) => ({ type: 'system', subtype: 'init', ...ids, apiKeySource: 'oauth', model, cwd: process.cwd(), permissionMode: 'dontAsk', tools: ['todo_write'], slash_commands: ['help'], mcp_servers: [], skills: [], uuid: 'u0', ...over });
const text = plan.reply ?? 'SYNTHETIC GROK ANSWER: rent before you buy.';
const say = (content, over = {}) => ({ type: 'assistant', message: { id: 'msg_0', type: 'message', role: 'assistant', model, content, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 900, output_tokens: 12 }, ...over }, parent_tool_use_id: null, ...ids, uuid: 'u1' });
const answer = (t = text) => say([{ type: 'thinking', thinking: 'HIDDEN-REASONING-SENTINEL', signature: '' }, { type: 'text', text: t }]);
const end = (over = {}) => ({ type: 'result', subtype: 'success', is_error: false, duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: text, stop_reason: 'end_turn', total_cost_usd: 0, usage: { input_tokens: 900, output_tokens: 12, server_tool_use: { web_search_requests: 0 } }, modelUsage: { [model]: { inputTokens: 900, outputTokens: 12 } }, ...ids, uuid: 'u2', ...over });
const failed = (message) => end({ subtype: 'error_during_execution', is_error: true, result: '', stop_reason: null, errors: [message], modelUsage: {} });
const good = () => [init(), answer(), end()];
const print = (events, code = 0) => process.stdout.write(events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n') + '\n', () => process.exit(code));

/** The five entries Grok 2.0.25 added on its first question (013C), in the reviewed form. */
const firstUse = () => {
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
    fs.writeFileSync(path.join(home, rel), text);
  };
  put('agent_id', '01234567-89ab-5cde-8f01-23456789abcd');
  put('worktrees.db', `SQLite format 3\0${'x'.repeat(100)}`);
  put('ai-tracking/ai-code-tracking.db', `SQLite format 3\0${'x'.repeat(100)}`);
  put('installed-plugins/registry.lock', '');
  for (const id of ['goal', 'loop']) put(`managed-skills/${id}/SKILL.md`, 'SYNTHETIC-SKILL-TEXT');
  put('managed-skills/.sync-manifest.json', JSON.stringify({ version: 1, skills: { goal: { lastSyncedAt: 1 }, loop: { lastSyncedAt: 1 } }, lastInventoryAt: 1 }));
  for (const d of ['bundled', 'sessions']) fs.mkdirSync(path.join(home, d), { recursive: true });
};
const hang = () => void setInterval(() => {}, 1000);

const scenarios = {
  'first-use': () => (firstUse(), print(good())),
  'first-use-hang': () => (firstUse(), hang()),
  'adds-configuration-hang': () => (fs.mkdirSync(path.join(home, 'skills'), { recursive: true }), hang()),
  'partial-hang': () => (process.stdout.write(`${JSON.stringify(init())}\n`), hang()),
  'reasoning-hang': () => (process.stdout.write(`${JSON.stringify(init())}\n${JSON.stringify(say([{ type: 'thinking', thinking: 'HIDDEN-REASONING-SENTINEL', signature: '' }]))}\n`), hang()),
  'cut-off-hang': () => (process.stdout.write(`${JSON.stringify(init())}\n${JSON.stringify(answer()).split('GROK ANSWER')[0]}`), hang()),
  'answer-hang': () => (process.stdout.write(`${JSON.stringify(init())}\n${JSON.stringify(answer())}\n`), hang()),
  'final-hang': () => (process.stdout.write(`${good().map((e) => JSON.stringify(e)).join('\n')}\n`), hang()),
  'stall-hang': () => (process.stderr.write('SECRET-STDERR [mcp] listing the hosted MCP servers failed: x\n[NAL client stall detector] Bidirectional stream stall detected\n[HttpProtocolSessionFallback] http1Sse fallback applied (this session only; issuer x)\n'), hang()),
  'asks-hang': () => (process.stderr.write('SECRET-STDERR Press Enter to continue\n'), hang()),
  'helper-stays': () => { // a background service that outlives the program, as Grok's own can
    spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }).unref();
    print(good());
  },
  success: () => print(good()),
  'slow-success': () => setTimeout(() => print(good()), plan.delayMs ?? 1500),
  'own-files': () => { // Grok Build maintains its own state (E-9, 013A)
    for (const f of ['auth.json', 'auth.json.lock', 'version.json', 'active_sessions.json']) fs.writeFileSync(path.join(home, f), 'synthetic');
    fs.writeFileSync(path.join(home, 'managed_config.lock'), '');
    for (const d of ['sessions', 'logs', 'memtrace']) fs.mkdirSync(path.join(home, d), { recursive: true });
    // Its start marks the unpacked copy as used and fills Node's compile cache (013A.2).
    const runtime = path.join(home, 'runtime');
    for (const n of fs.readdirSync(runtime).filter((x) => x.startsWith('.'))) fs.utimesSync(path.join(runtime, n), new Date(), new Date());
    fs.mkdirSync(path.join(runtime, '5e'.repeat(32), 'node-compile-cache'), { recursive: true });
    fs.writeFileSync(path.join(runtime, '5e'.repeat(32), 'node-compile-cache', 'x'), 'synthetic');
    print(good());
  },
  'adds-configuration': () => {
    fs.mkdirSync(path.join(home, 'skills'));
    print(good());
  },
  'other-sign-in-page': () => {
    fs.writeFileSync(path.join(home, 'sign-in-page.json'), '{"page":"grok"}');
    print(good());
  },
  'changes-settings': () => {
    fs.appendFileSync(path.join(home, 'config.toml'), '\n');
    print(good());
  },
  'changes-parts': () => {
    fs.appendFileSync(path.join(home, 'runtime', '5e'.repeat(32), 'node', 'bin', 'node.exe'), 'x');
    print(good());
  },
  'hard-link': () => { // a file with a second name is never removed (010B, class B4)
    fs.writeFileSync('a.txt', 'synthetic');
    fs.linkSync('a.txt', 'b.txt');
    print(good());
  },
  malformed: () => print(['Here is your answer, not JSON']),
  truncated: () => print(good().slice(0, -1)),
  oversized: () => print([init(), answer('x'.repeat(2 * 1024 * 1024)), end()]),
  tool: () => print([init(), say([{ type: 'tool_use', id: 'c', name: 'read_file', input: {} }], { stop_reason: 'tool_use' }), { type: 'user', message: { role: 'user', content: [] }, parent_tool_use_id: null, ...ids }, answer(), end()]),
  'tools-offered': () => print([init({ tools: ['todo_write', 'run_terminal_command'] }), answer(), end()]),
  'api-key': () => print([init({ apiKeySource: 'user' }), answer(), end()]),
  'other-model': () => print([init(), answer(), end({ modelUsage: { [model]: {}, 'other-model-1': {} } })]),
  contradictory: () => print([...good(), { type: 'error', message: 'late failure' }]),
  'not-signed-in': () => process.stderr.write('Error: Not signed in. Run `grok login` or set XAI_API_KEY.\n', () => process.exit(1)),
  login: () => print([{ type: 'error', message: 'Unauthorized (401): sign in again' }], 1),
  quota: () => print([init(), failed("You've hit your usage limit. Get more usage to continue.")], 1),
  restricted: () => print([init(), failed("Rate limited: You've hit your usage limit. Your SuperGrok subscription doesn't cover this account. Unify your accounts to switch it to an X Subscription plan.")], 1),
  'unsupported-model': () => print([{ type: 'error', message: 'unknown model id' }], 1),
  'api-error': () => print([init(), failed('API error (status 503): service unavailable')], 1),
  refusal: () => print([init(), say([{ type: 'text', text }], { stop_reason: 'refusal' }), end({ stop_reason: 'refusal' })]),
  // The two places disagree about how the answer ended (A-054-01).
  'answer-refused': () => print([init(), say([{ type: 'text', text }], { stop_reason: 'refusal' }), end()]),
  'answer-cut-off': () => print([init(), say([{ type: 'text', text }], { stop_reason: 'max_tokens' }), end()]),
  crash: () => process.exit(7),
  hang: () => setInterval(() => {}, 1000),
  custom: () => print(plan.lines ?? []),
};
(scenarios[plan.scenario] ?? (() => process.exit(64)))();

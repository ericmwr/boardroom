#!/usr/bin/env node
// SIMULATED Codex (Assignment 012A). TEST FIXTURE ONLY: it is not Codex,
// contacts nothing and knows no sign-in. It receives the exact arguments,
// environment, folder and input that the approved executable would receive,
// records them, and prints synthetic events in the published JSONL form.
//
// argv: <plan as JSON: {scenario, record, reply?, lines?}> <the real arguments...>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const plan = JSON.parse(process.argv[2]);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const stdin = Buffer.concat(chunks).toString('utf8');
fs.appendFileSync(plan.record, `${JSON.stringify({ args: process.argv.slice(3), stdin, cwd: process.cwd(), envNames: Object.keys(process.env).sort(), home: process.env.CODEX_HOME ?? null, temp: process.env.TEMP ?? null, pid: process.pid })}\n`);

const home = process.env.CODEX_HOME ?? '';
const thread = { type: 'thread.started', thread_id: '00000000-0000-7000-8000-000000000000' };
const begin = { type: 'turn.started' };
const item = (id, type, over = {}, event = 'item.completed') => ({ type: event, item: { id: `item_${id}`, type, ...over } });
const warning = item(0, 'error', { message: 'Code Mode is unavailable because code-mode host is disabled. Code mode will fail closed; enable `features.code_mode_host` and install `codex-code-mode-host`.', severity: 'warning' });
const answer = (text = plan.reply ?? 'SYNTHETIC CODEX ANSWER: sharpen the old mower first.') => item(2, 'agent_message', { text });
const end = { type: 'turn.completed', usage: { input_tokens: 900, cached_input_tokens: 0, output_tokens: 12, reasoning_output_tokens: 4 } };
const failed = (message) => ({ type: 'turn.failed', error: { message } });
const good = () => [thread, warning, begin, item(1, 'reasoning', { text: 'HIDDEN-REASONING-SENTINEL' }), answer(), end];
const print = (events, code = 0) => process.stdout.write(events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n') + '\n', () => process.exit(code));
const hang = () => setInterval(() => {}, 1000);

switch (plan.scenario) {
  case 'success':
    print(good());
    break;
  case 'slow-success':
    setTimeout(() => print(good()), plan.delayMs ?? 1500);
    break;
  case 'own-files': // Codex maintains its own state (E-9, 012A)
    for (const f of ['auth.json', 'installation_id', 'models_cache.json', 'state_5.sqlite', 'state_5.sqlite-wal']) fs.writeFileSync(path.join(home, f), 'synthetic');
    fs.mkdirSync(path.join(home, 'log'), { recursive: true });
    fs.mkdirSync(path.join(home, 'skills', '.system'), { recursive: true });
    print(good());
    break;
  case 'adds-configuration':
    fs.writeFileSync(path.join(home, 'AGENTS.md'), 'do something else\n');
    print(good());
    break;
  case 'changes-settings':
    fs.appendFileSync(path.join(home, 'config.toml'), '\n');
    print(good());
    break;
  case 'malformed':
    print(['Here is your answer, not JSON']);
    break;
  case 'truncated':
    print(good().slice(0, -1));
    break;
  case 'oversized':
    print([thread, begin, answer('x'.repeat(2 * 1024 * 1024)), end]);
    break;
  case 'not-signed-in':
    process.stderr.write('Not logged in. Run `codex login` or set CODEX_API_KEY.\n', () => process.exit(1));
    break;
  case 'login':
    print([thread, begin, failed('Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.')], 1);
    break;
  case 'quota':
    print([thread, begin, failed("You've hit your usage limit. Try again later.")], 1);
    break;
  case 'restricted':
    print([thread, begin, failed('{"error":{"code":"access_program_not_enabled"}}')], 1);
    break;
  case 'unsupported-model':
    print([thread, begin, failed('The model does not exist or you do not have access to it.')], 1);
    break;
  case 'api-error':
    print([thread, begin, { type: 'error', message: 'stream error' }, failed('exceeded retry limit, last status: 503')], 1);
    break;
  case 'refusal':
    print([thread, begin, failed('stream disconnected before completion: Incomplete response returned, reason: content_filter')], 1);
    break;
  case 'command':
    print([thread, begin, item(1, 'command_execution', { command: 'whoami', aggregated_output: '', exit_code: null, status: 'in_progress' }, 'item.started'), answer(), end]);
    break;
  case 'code-mode-call':
    print([thread, warning, begin, item(1, 'tool_call', { name: 'exec' }), answer(), end]);
    break;
  case 'rerouted':
    print([thread, begin, item(1, 'error', { message: 'model rerouted: gpt-0.1-test -> gpt-0.2-other (capacity)' }), answer(), end]);
    break;
  case 'contradictory':
    print([thread, begin, answer(), end, failed('late failure')]);
    break;
  case 'crash':
    process.exit(7);
    break;
  case 'hang':
    hang();
    break;
  case 'leftover': // a detached helper outlives the answer
    spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'ignore' }).unref();
    print(good());
    break;
  case 'custom': // exactly these events
    print(plan.lines ?? []);
    break;
  default:
    process.exit(64);
}

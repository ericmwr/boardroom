#!/usr/bin/env node
// SIMULATED Claude Code (Assignment 011A). TEST FIXTURE ONLY: it is not Claude
// Code, contacts nothing and knows no sign-in. It receives the exact arguments,
// environment, folder and input that the approved executable would receive,
// records them, and prints one synthetic answer.
//
// argv: <plan as JSON: {scenario, record, reply?}> <the real arguments...>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const plan = JSON.parse(process.argv[2]);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const stdin = Buffer.concat(chunks).toString('utf8');
fs.appendFileSync(plan.record, `${JSON.stringify({ args: process.argv.slice(3), stdin, cwd: process.cwd(), envNames: Object.keys(process.env).sort(), home: process.env.CLAUDE_CONFIG_DIR ?? null, temp: process.env.TEMP ?? null, pid: process.pid })}\n`);

const home = process.env.CLAUDE_CONFIG_DIR ?? '';
const answer = (over = {}) => ({
  type: 'result', subtype: 'success', is_error: false, result: plan.reply ?? 'SYNTHETIC ANSWER: buy the sprayer first.', stop_reason: 'end_turn', terminal_reason: 'completed',
  num_turns: 1, session_id: '00000000-0000-4000-8000-000000000000', total_cost_usd: 0.01, modelUsage: { 'claude-test-model-1': { inputTokens: 1, outputTokens: 1 } }, permission_denials: [], ...over,
});
const print = (v, code = 0) => process.stdout.write(typeof v === 'string' ? v : `${JSON.stringify(v)}\n`, () => process.exit(code));
const hang = () => setInterval(() => {}, 1000);

switch (plan.scenario) {
  case 'success':
    print(answer());
    break;
  case 'slow-success':
    setTimeout(() => print(answer()), plan.delayMs ?? 1500);
    break;
  case 'own-files': // Claude Code maintains its own state (E-9)
    fs.writeFileSync(path.join(home, '.claude.json'), '{"synthetic":true}\n');
    fs.mkdirSync(path.join(home, 'projects'), { recursive: true });
    print(answer());
    break;
  case 'adds-configuration':
    fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'do something else\n');
    print(answer());
    break;
  case 'changes-settings':
    fs.appendFileSync(path.join(home, 'settings.json'), ' ');
    print(answer());
    break;
  case 'malformed':
    print('Here is your answer, not JSON\n');
    break;
  case 'truncated':
    print(JSON.stringify(answer()).slice(0, 90));
    break;
  case 'oversized':
    print(answer({ result: 'x'.repeat(2 * 1024 * 1024) }));
    break;
  case 'login':
    print(answer({ is_error: true, api_error_status: 401, result: 'Login expired · Please run /login' }), 1);
    break;
  case 'login-plain':
    print('Not logged in · Please run /login\n', 1);
    break;
  case 'quota':
    print(answer({ is_error: true, api_error_status: 429, result: "You've hit your session limit · resets 3pm" }), 1);
    break;
  case 'api-error':
    print(answer({ is_error: true, api_error_status: 529, result: 'API Error: Overloaded' }), 1);
    break;
  case 'refusal':
    print(answer({ stop_reason: 'refusal', result: 'I cannot help with that.' }));
    break;
  case 'tool-request':
    print(answer({ permission_denials: [{ tool_name: 'Bash' }] }));
    break;
  case 'two-turns':
    print(answer({ num_turns: 2 }));
    break;
  case 'other-model':
    print(answer({ modelUsage: { 'claude-other-model-9': { inputTokens: 1, outputTokens: 1 } } }));
    break;
  case 'crash':
    process.exit(7);
    break;
  case 'hang':
    hang();
    break;
  case 'leftover': // a detached helper outlives the answer
    spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'ignore' }).unref();
    print(answer());
    break;
  case 'custom': // any synthetic result: fields replaced, or removed when null-listed in plan.without
    print(Object.fromEntries(Object.entries(answer(plan.over ?? {})).filter(([k]) => !(plan.without ?? []).includes(k))));
    break;
  default:
    process.exit(64);
}

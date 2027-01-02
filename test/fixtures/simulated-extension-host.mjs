#!/usr/bin/env node
// SIMULATED Claude Code for the question-free extension check (Assignments 016D-1E, 016D-1F). TEST FIXTURE ONLY:
// it is not Claude Code, knows no sign-in and contacts nothing but the proxy on 127.0.0.1 it is given.
// It answers the two documented control requests; the plan makes it misbehave.
//
// argv: <plan as JSON> <the real arguments...>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';

const plan = JSON.parse(process.argv[2]);
const args = process.argv.slice(3);
const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
const setup = args.includes('--safe-mode') ? 'ordinary' : settings.enabledPlugins === undefined ? 'default' : 'proposed';
const say = (o) => process.stdout.write(typeof o === 'string' ? `${o}\n` : `${JSON.stringify(o)}\n`);
const note = (o) => plan.record !== undefined && fs.appendFileSync(plan.record, `${JSON.stringify({ setup, ...o })}\n`);
const bad = plan.only === undefined || plan.only === setup ? plan : {};
note({ args, cwd: process.cwd(), env: process.env });

const NAMES = plan.names ?? ['cc-plugin-diff', 'cc-plugin-tips'];
const list = () => {
  if (setup === 'ordinary' && plan.ordinary !== true) return [];
  const on = NAMES.filter((n) => plan.ignoresSetting === true || settings.enabledPlugins?.[`${n}@builtin`] !== false);
  return [...on.map((n) => ({ name: n, path: 'builtin', source: `${n}@builtin` })), ...(plan.foreign ?? [])];
};
const connect = (line) => new Promise((ok) => {
  const s = net.connect({ host: '127.0.0.1', port: Number(new URL(process.env.HTTPS_PROXY).port) }, () => s.write(line));
  s.on('error', ok);
  s.on('close', ok);
  s.resume();
});

const home = process.env.CLAUDE_CONFIG_DIR;
fs.writeFileSync(path.join(home, '.claude.json'), '{"synthetic":"SENTINEL"}');
fs.mkdirSync(path.join(home, 'backups'));
fs.writeFileSync(path.join(home, 'backups', '.claude.json.backup.1'), 'SENTINEL');
fs.writeFileSync(path.join(process.env.TEMP, 'SENTINEL.tmp'), 'x');
if (bad.link !== undefined) fs.symlinkSync(bad.link, path.join(home, 'SENTINEL-link'));
if (bad.signIn) fs.writeFileSync(path.join(home, '.credentials.json'), 'SENTINEL');
if (bad.touch !== undefined) fs.writeFileSync(bad.touch, 'changed');
if (bad.tries) for (const l of ['CONNECT api.anthropic.com:443 HTTP/1.1\r\n\r\n', 'CONNECT registry.npmjs.org:443 HTTP/1.1\r\n\r\n', 'GET http://sentinel.example/x HTTP/1.1\r\n\r\n', '\x16\x03\x01 SENTINEL\r\n']) await connect(l);
if (bad.child) spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
if (bad.errorText) process.stderr.write('SENTINEL error text');
if (bad.first !== undefined) for (const l of bad.first) say(l);
if (bad.cut !== undefined) process.stdout.write(bad.cut);
if (bad.chunk !== undefined) process.stdout.write(bad.chunk.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n'); // several lines in one write
if (bad.flood !== undefined) for (let i = 0; i < bad.flood; i++) process.stdout.write(`${JSON.stringify({ type: 'keep_alive', x: 'x'.repeat(1024 * 1024) })}\n`);
if (bad.long) process.stdout.write('x'.repeat(5 * 1024 * 1024));
if (bad.quits) process.exit(1);

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const m = JSON.parse(line);
  note({ got: m });
  const q = m.request.subtype;
  // The answer and the lines around it go out in one write: a program that is ended after the answer has then said all of them.
  const lines = [];
  const say = (o) => lines.push(typeof o === 'string' ? o : JSON.stringify(o));
  const out = () => process.stdout.write(lines.map((l) => `${l}\n`).join(''));
  const answer = (response) => say({ type: 'control_response', response: { subtype: 'success', request_id: bad.otherId === q ? 'SENTINEL' : m.request_id, response } });
  if (bad.silent === q) return;
  if (bad.refuses === q) {
    say({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'SENTINEL refused' } });
    for (const l of bad.after?.[q] ?? []) say(l);
    return out();
  }
  for (const l of bad.before?.[q] ?? []) say(l);
  if (q === 'initialize') answer({ commands: [{ name: 'SENTINEL' }], agents: [], models: [], account: bad.account ?? { tokenSource: 'none', apiProvider: 'firstParty' }, claude_code_version: bad.version ?? '2.1.358' });
  else answer({ commands: [], agents: [], mcpServers: [], plugins: list(), error_count: plan.errorsIn?.[setup] ?? bad.errors ?? 0, ...(bad.answer ?? {}) });
  for (const l of bad.after?.[q] ?? []) say(l);
  out();
});
rl.on('close', () => {
  note({ closed: true });
  if (bad.last !== undefined) say(bad.last);
  if (!bad.hangs) process.exit(bad.code ?? 0);
  setInterval(() => {}, 1000);
});

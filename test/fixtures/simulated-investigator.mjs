#!/usr/bin/env node
// SIMULATED investigating Claude Code (Assignment 016D-1). TEST FIXTURE ONLY:
// it is not Claude Code, knows no sign-in and contacts nothing except the
// Reader whose address on 127.0.0.1 it is given. It reads that address and the name of
// the secret's variable from its real arguments, uses the tools a plan names, and
// prints a synthetic report in the documented streamed form.
//
// argv: <plan as JSON> <the real arguments...>
import fs from 'node:fs';
import http from 'node:http';

const plan = JSON.parse(process.argv[2]);
const args = process.argv.slice(3);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const note = (o) => plan.record !== undefined && fs.appendFileSync(plan.record, `${JSON.stringify({ at: Date.now(), pid: process.pid, ...o })}\n`);
note({ t: 'start', role: 'provider', args, stdin: Buffer.concat(chunks).toString('utf8'), cwd: process.cwd(), envNames: Object.keys(process.env).sort(), home: process.env.CLAUDE_CONFIG_DIR ?? null, temp: process.env.TEMP ?? null });

const server = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.boardroom;
const authorization = server.headers.Authorization.replace(/\$\{([A-Z_]+)\}/, (_, n) => process.env[n] ?? '');
const model = plan.model ?? args[args.indexOf('--model') + 1];
const url = new URL(server.url);

/** One request; answers the status and the JSON, or the reason why there was none. */
const post = (message, headers = {}, path = url.pathname) =>
  new Promise((resolve) => {
    const q = http.request({ host: url.hostname, port: url.port, path, method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization, ...headers } }, (s) => {
      let t = '';
      s.on('data', (c) => (t += c));
      s.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(t);
        } catch {
          // an empty answer
        }
        resolve({ status: s.statusCode, json });
      });
      s.on('error', () => resolve({ status: 0, json: null }));
    });
    q.on('error', (e) => resolve({ status: 0, json: null, error: e.code }));
    q.end(JSON.stringify(message));
  });
let id = 0;
const rpc = (method, params, headers) => post({ jsonrpc: '2.0', id: id++, method, params }, headers);
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const session = '00000000-0000-4000-8000-000000000000';
const use = (n, name, input) => say({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { model, role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${n}`, name, input }] } });
const got = (n, content, isError) => say({ type: 'user', session_id: session, parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `toolu_${n}`, content: Array.isArray(content) ? content : [{ type: 'text', text: content }], is_error: isError }] } });
/** Calls one tool and reports it, unless the plan hides one of the two. */
const step = async (s, n) => {
  if (s.wait !== undefined) await wait(s.wait);
  if (s.foreign !== undefined) use(n, s.foreign, s.args ?? {});
  else if (!s.hide) use(n, `mcp__boardroom__${s.tool}`, s.reportedArgs ?? s.args ?? {});
  let r = { status: 0, json: null };
  if (!s.invent && s.foreign === undefined) r = await rpc('tools/call', { name: s.tool, arguments: s.args ?? {} });
  const text = r.json?.result?.content?.[0]?.text ?? '';
  note({ step: n, status: r.status, text, isError: r.json?.result?.isError ?? null });
  const shown = s.shorten !== undefined ? text.slice(0, s.shorten) : (s.reportedResult ?? text);
  if (!s.hide && !s.noResult) got(n, shown, r.json?.result?.isError === true);
  return text;
};

for (let i = 0; i < (plan.wrongSecrets ?? 0); i++) note({ wrong: (await rpc('tools/list', {}, { authorization: 'Bearer wrong' })).status });
note({ discover: (await rpc('server/discover', {})).json?.error?.code ?? null });
await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'simulated', version: '1' } });
await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
const tools = (await rpc('tools/list', {})).json?.result?.tools?.map((t) => `mcp__boardroom__${t.name}`) ?? [];
if (plan.before !== undefined) step(plan.before, 900); // used before the list of tools was reported
if (plan.beforeMs !== undefined) await wait(plan.beforeMs);
// Extensions that belong to the program itself, unless the given settings switch them off by name (as read in the public package of an earlier release).
const off = JSON.parse(args[args.indexOf('--settings') + 1]).enabledPlugins ?? {};
const own = (plan.builtIn ?? []).filter((n) => off[`${n}@builtin`] !== false || (plan.cannotSwitchOff ?? []).includes(n)).map((name) => ({ name, path: 'builtin', source: `${name}@builtin` }));
if (plan.noStart !== true)
  say({ type: 'system', subtype: 'init', session_id: session, tools: [...tools, ...(plan.extraTools ?? [])], mcp_servers: [{ name: 'boardroom', status: 'connected' }, ...(plan.extraServers ?? [])], model, permissionMode: 'dontAsk', apiKeySource: 'none', slash_commands: [], plugins: own, ...plan.init });

const texts = plan.together ? await Promise.all((plan.steps ?? []).map(step)) : [];
if (!plan.together) for (const [n, s] of (plan.steps ?? []).entries()) texts.push(await step(s, n));
for (const l of plan.lines ?? []) say(l);
if (plan.early) process.exit(plan.exit ?? 0);
if (plan.hang) note({ t: 'ready' });
if (plan.hang) await new Promise(() => setInterval(() => {}, 1000));
if (plan.home !== undefined) for (const [name, content] of Object.entries(plan.home)) fs.writeFileSync(`${process.env.CLAUDE_CONFIG_DIR}/${name}`, content === '<results>' ? texts.join('\n') : content);
say({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { model, role: 'assistant', content: [{ type: 'text', text: plan.reply ?? 'SYNTHETIC ANSWER' }] } });
const result = { type: 'result', subtype: 'success', is_error: false, result: plan.reply ?? 'SYNTHETIC ANSWER', stop_reason: 'end_turn', terminal_reason: 'completed', num_turns: 1 + (plan.steps?.length ?? 0), session_id: session, total_cost_usd: 0.01, modelUsage: { [model]: { inputTokens: 1, outputTokens: 1 } }, permission_denials: [], ...plan.over };
if (plan.noResult !== true) say(result);
if (plan.after !== undefined) await step(plan.after, 901);
process.exitCode = plan.exit ?? 0;

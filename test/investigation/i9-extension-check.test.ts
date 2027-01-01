/** IN-94 to IN-105 (Assignment 016D-1E): the question-free extension check, with a simulated program and the cloud launcher. Never evidence about Claude Code or Windows. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { claudeArguments, LIVE_SETTINGS } from '../../src/live/arguments.ts';
import { claudeInvestigationArguments, INVESTIGATION_SETTINGS } from '../../src/live/investigation-arguments.ts';
import { checkBillingGuard, isDenylistedName } from '../../src/m0/billing-guard.ts';
import { WINDOWS_RUNTIME_ADDED_NAMES } from '../../src/m0/child-env.ts';
import { Answers, type StopWord } from '../../tools/extension-check/answers.ts';
import { Barrier, groupOf, NETWORK_ADVICE, networkProblem } from '../../tools/extension-check/barrier.ts';
import { type CheckParts, type CheckResult, outsidePlaces, runCheck } from '../../tools/extension-check/check.ts';
import { CheckFolder, LIMIT } from '../../tools/extension-check/folder.ts';
import { reportText } from '../../tools/extension-check/report.ts';
import { COMMAND, type Host, main, OUTPUT, reviewedProgram, SCRIPT } from '../../tools/extension-check/run.ts';
import { checkArguments, checkEnvironment, FOLDERS, requestLine, REQUESTS, SETUPS } from '../../tools/extension-check/setup.ts';
import { cloudContainment, REPO_ROOT, tempDir } from '../m0a/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';

const SKIP = process.platform === 'win32' ? 'cloud launcher' : false;
const PROGRAM = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-extension-host.mjs');
type Plan = Record<string, unknown>;

interface World { parts: CheckParts; parent: string; personal: string; notes: () => Record<string, unknown>[] }
function world(plan: Plan = {}, over: Partial<CheckParts> & { mode?: string } = {}): World {
  const base = tempDir('extension-check');
  const parent = path.join(base, 'programs');
  const personal = path.join(base, 'user');
  fs.mkdirSync(parent);
  fs.mkdirSync(path.join(personal, '.claude'), { recursive: true });
  const record = path.join(base, 'record.jsonl');
  const { mode, ...parts } = over;
  return {
    parent, personal,
    notes: () => (fs.existsSync(record) ? fs.readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>) : []),
    parts: {
      parent, program: { file: process.execPath, prefix: [PROGRAM, JSON.stringify({ record, ...plan })], problem: () => null },
      containment: cloudContainment({ terminateTimeoutMs: 5_000, readyTimeoutMs: 5_000, ...(mode !== undefined ? { mode } : {}) }),
      windows: { systemRoot: '/windows', systemDrive: 'C:' }, outside: () => outsidePlaces({ USERPROFILE: personal }), network: () => null, time: { answerMs: 5_000, endMs: 3_000 }, ...parts,
    },
  };
}
const shared = (r: CheckResult): string => reportText(r, { fingerprint: 'f'.repeat(16), at: '2026-12-31T12:00:00.000Z', simulated: true });

test('IN-94 the command lines are the real ones with the documented changes only; two messages exist and none is a question', () => {
  const real = claudeInvestigationArguments('claude-sonnet-5-6', 'http://127.0.0.1:1/reader');
  const differs = (a: readonly string[], b: readonly string[]): string[] => a.flatMap((x, i) => (x === b[i] ? [] : [a[i - 1]!]));
  assert.deepEqual(differs(checkArguments('proposed'), real), ['--input-format', '--mcp-config']);
  assert.equal(checkArguments('proposed').length, real.length);
  assert.deepEqual(differs(checkArguments('default'), checkArguments('proposed')), ['--settings'], 'one difference between the two starts');
  const settings = (s: 'default' | 'proposed'): unknown => JSON.parse(checkArguments(s)[checkArguments(s).indexOf('--settings') + 1]!);
  assert.deepEqual([settings('default'), settings('proposed')], [LIVE_SETTINGS, INVESTIGATION_SETTINGS]);
  const ask = claudeArguments('claude-sonnet-4-6');
  assert.deepEqual(differs(checkArguments('ordinary').slice(0, -1), ask), ['--input-format', '--output-format']);
  assert.equal(checkArguments('ordinary').at(-1), '--verbose');
  for (const s of SETUPS) {
    assert.ok(checkArguments(s).includes('--print') && !checkArguments(s).some((a) => /127\.0\.0\.1|^--bare$|fallback|resume|continue/.test(a)), s);
    assert.ok(checkBillingGuard({ provider: 'claude', args: checkArguments(s), parentEnvNames: [], childEnv: { env: { CLAUDE_CONFIG_DIR: 'x' }, passedNames: [], droppedNames: [], addedNames: [] }, providerHome: 'x' }).ok, 'the same forbidden arguments as for every launch');
  }
  assert.deepEqual(REQUESTS.map((r) => JSON.parse(requestLine(r)) as unknown), [
    { type: 'control_request', request_id: 'boardroom-check-initialize', request: { subtype: 'initialize' } },
    { type: 'control_request', request_id: 'boardroom-check-reload_plugins', request: { subtype: 'reload_plugins' } },
  ]);
});

test('IN-95 the program gets an invented Windows user: nothing of the real one, no credential, every name that Windows would add', () => {
  const root = 'C:\\Users\\Someone\\AppData\\Local\\BoardroomPrograms\\extension-check-1';
  const env = checkEnvironment(root, 4711, { systemRoot: 'C:\\Windows', systemDrive: 'C:' }, path.win32);
  for (const n of WINDOWS_RUNTIME_ADDED_NAMES) assert.ok(env[n] !== undefined && env[n] !== '', n);
  assert.deepEqual(Object.keys(env).filter(isDenylistedName).sort(), ['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'CLAUDE_CONFIG_DIR']);
  for (const n of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'CLAUDE_CONFIG_DIR']) assert.ok(env[n]!.startsWith(`${root}\\`), n);
  assert.equal(`${env.HOMEDRIVE}${env.HOMEPATH}`, env.USERPROFILE);
  assert.deepEqual([env.HTTPS_PROXY, env.HTTP_PROXY, env.NO_PROXY], ['http://127.0.0.1:4711', 'http://127.0.0.1:4711', '']);
  assert.deepEqual(['USERNAME', 'USERDOMAIN', 'LOGONSERVER'].map((n) => env[n]), ['check', 'CHECK', 'CHECK']);
});

test('IN-96 a whole check: listed without the switch, gone with it, own look at ordinary questions; two messages each; nothing left', { skip: SKIP }, async () => {
  const w = world({ tries: true, errorText: true });
  const r = await runCheck(w.parts);
  assert.deepEqual([r.verdict, r.ordinary, r.findings], ['SWITCHED_OFF', 0, []], JSON.stringify(r, null, 1));
  assert.deepEqual(r.starts.map((s) => [s.setup, s.reached, s.stop, s.ended, s.settled, s.folder]), SETUPS.map((s) => [s, 'reloaded', null, 'by-itself', true, 'removed']));
  const [a, b] = r.starts as [CheckResult['starts'][0], CheckResult['starts'][0]];
  assert.deepEqual([a.said.extensions!.builtIn, a.said.extensions!.entries, b.said.extensions!.entries], [['cc-plugin-diff', 'cc-plugin-tips'], 2, 0]);
  assert.deepEqual([a.said.account, a.said.version], ['none', 'expected']);
  assert.deepEqual(a.tries, { anthropic: 1, downloads: 1, other: 1, unreadable: 1 });
  assert.deepEqual(a.made, { home: 3, user: 0, temp: 1, work: 0, names: ['.claude.json', 'backups'], otherNames: 0 });
  assert.deepEqual(fs.readdirSync(w.parent), []);
  const notes = w.notes();
  assert.deepEqual(notes.flatMap((n) => (n.got === undefined ? [] : [(n.got as { type: string; request: { subtype: string } }).request.subtype])), SETUPS.flatMap(() => [...REQUESTS]));
  assert.ok(notes.every((n) => n.got === undefined || (n.got as { type: string }).type === 'control_request'));
  const roots = notes.filter((n) => n.cwd !== undefined).map((n) => path.dirname(n.cwd as string));
  assert.equal(new Set(roots).size, 3, 'a new folder for every start');
  for (const n of notes.filter((x) => x.env !== undefined)) assert.deepEqual(Object.keys(n.env as object).filter((k) => !Object.hasOwn(checkEnvironment('/x', 1, w.parts.windows), k)), []);
  assert.doesNotMatch(shared(r), /SENTINEL|sentinel|\/tmp|extension-check-|127\.0\.0\.1|@/);
});

test('IN-97 the four conclusions: not reproduced, still listed, something from elsewhere, and extensions in ordinary questions', { skip: SKIP }, async () => {
  assert.equal((await runCheck(world({ names: [] }).parts)).verdict, 'NOT_REPRODUCED');
  assert.equal((await runCheck(world({ ignoresSetting: true }).parts)).verdict, 'STILL_LISTED');
  const r = await runCheck(world({ names: ['cc-plugin-new-SENTINEL'], foreign: [{ name: 'SENTINEL', path: '/SENTINEL' }, { name: 'cc-plugin-diff', path: '/SENTINEL' }], ordinary: true }).parts);
  assert.deepEqual([r.verdict, r.ordinary], ['STILL_LISTED', 3]);
  assert.deepEqual(r.starts[1]!.said.extensions, { field: 'list', entries: 3, builtIn: [], knownNameElsewhere: ['cc-plugin-diff'], builtInUnknown: 1, elsewhere: 1, errors: 0 });
  assert.doesNotMatch(shared(r), /SENTINEL/);
});

test('IN-104 disconnected means that only the loopback address is in use; no adapter is excused by its name (A-102-01)', () => {
  type All = ReturnType<typeof import('node:os').networkInterfaces>;
  const a = (address: string, mac = '00:15:5d:00:00:01', internal = false): NonNullable<All[string]> => [{ address, internal, mac, netmask: '255.255.240.0', family: address.includes(':') ? 'IPv6' : 'IPv4', cidr: null, scopeid: 0 } as never];
  const own: All = { 'Loopback Pseudo-Interface 1': [...a('127.0.0.1', '00:00:00:00:00:00', true), ...a('::1', '00:00:00:00:00:00', true)] };
  const cases: [string, All, ReturnType<typeof networkProblem>][] = [
    ['disconnected: Windows lists unused adapters not at all', own, null],
    ['loopback over IPv4 only', { lo: a('127.0.0.1', '', true) }, null],
    ['an external switch with the address of the home network', { ...own, 'vEthernet (External)': a('192.168.0.4', '3c:52:82:00:00:01') }, 'virtual-switch-in-use'],
    ['an external switch with a public IPv6 address', { ...own, 'vEthernet (New Virtual Switch)': a('2001:db8::1') }, 'virtual-switch-in-use'],
    ['an external switch still waiting for its address', { ...own, 'vEthernet (External)': a('169.254.3.4') }, 'virtual-switch-in-use'],
    ['the default switch: probably internal, not proven', { ...own, 'vEthernet (Default Switch)': a('172.20.0.1') }, 'virtual-switch-in-use'],
    ['the switch of WSL', { ...own, 'vEthernet (WSL (Hyper-V firewall))': a('172.30.0.1') }, 'virtual-switch-in-use'],
    ['a renamed switch', { ...own, Office: a('172.20.0.1') }, 'network-connected'],
    ['a switch beside a cable', { ...own, 'vEthernet (Default Switch)': a('172.20.0.1'), Ethernet: a('192.168.0.4') }, 'network-connected'],
    ['a cable', { ...own, Ethernet: a('192.168.0.4') }, 'network-connected'],
    ['wireless, IPv6 only', { ...own, 'Wi-Fi': a('2001:db8::1') }, 'network-connected'],
    ['a cable without an address from the router', { ...own, Ethernet: a('169.254.3.4') }, 'network-connected'],
    ['a link-local IPv6 address', { ...own, Ethernet: a('fe80::1') }, 'network-connected'],
    ['a VPN', { ...own, Tunnel: a('10.8.0.2') }, 'network-connected'],
    ['a name that only claims to be the loopback adapter', { 'Loopback Pseudo-Interface 1': a('192.168.0.4') }, 'network-connected'],
    ['an unclear mark', { ...own, Ethernet: [{ address: '192.168.0.4' } as never] }, 'network-connected'],
    ['no answer', {}, 'network-unknown'],
    ['a list without an address', { Ethernet: [], Other: undefined }, 'network-unknown'],
  ];
  for (const [what, all, want] of cases) assert.equal(networkProblem(() => all), want, what);
  assert.equal(networkProblem(() => { throw new Error('SENTINEL'); }), 'network-unknown');
  for (const t of Object.values(NETWORK_ADVICE)) assert.match(t, /procedure|send these lines/);
});

test('IN-105 load errors never count as success: any number but 0 in any start needs a review, and all three starts are still made (A-102-02)', { skip: SKIP }, async () => {
  const cases: [string, Plan, string[], number][] = [
    ['proposed: empty list with one error', { errorsIn: { proposed: 1 } }, ['proposed: load-errors'], 0],
    ['proposed: still listed and an error', { errorsIn: { proposed: 1 }, ignoresSetting: true }, ['proposed: load-errors'], 0],
    ['default: listed and an error', { errorsIn: { default: 3 } }, ['default: load-errors'], 0],
    ['default: nothing listed, but an error, is not "not reproduced"', { names: [], errorsIn: { default: 1 } }, ['default: load-errors'], 0],
    ['ordinary: nothing listed, but an error, is not "none active"', { errorsIn: { ordinary: 1 } }, ['ordinary: load-errors'], 0],
    ['ordinary: listed and an error', { errorsIn: { ordinary: 2 }, ordinary: true }, ['ordinary: load-errors'], 2],
    ['all three', { errors: 200 }, ['default: load-errors', 'proposed: load-errors', 'ordinary: load-errors'], 0],
  ];
  for (const [what, plan, findings, ordinary] of cases) {
    const r = await runCheck(world(plan).parts);
    assert.deepEqual([r.verdict, r.findings, r.starts.length, r.ordinary], ['REVIEW', findings, 3, ordinary], what);
    const text = shared(r);
    assert.match(text, /^# Extension check: REVIEW/);
    assert.doesNotMatch(text, /setting works|does not show|is not enough/, what);
    assert.equal(text.match(/\(the list may be incomplete\)/g)!.length, findings.length, what);
    assert.equal(/perhaps too few because of load errors/.test(text), findings.some((f) => f.startsWith('ordinary')), what);
  }
  for (const errors of [-1, 1.5, '0', null]) assert.deepEqual((await runCheck(world({ answer: { error_count: errors }, only: 'default' }).parts)).findings, ['default: answer-form'], 'an unusual number ends the start');
  const clean = reportText(await runCheck(world().parts), { fingerprint: 'f'.repeat(16), at: 'x', simulated: false });
  assert.match(clean, /no start reported a load error[^]*loopback address was in use; it was not watched in between[^]*0 extensions listed; in this unsigned environment only/);
  assert.doesNotMatch(clean, /no network|incomplete|too few/);
});

test('IN-98 a danger ends the whole check; what was only not understood ends its start; both unanswered and without their text', { skip: SKIP }, async () => {
  const cases: [string, Plan, StopWord | string, string, number?][] = [
    ['an account', { account: { email: 'SENTINEL@example.com' } }, 'account-seen', 'started'],
    ['a plan', { account: { tokenSource: 'claude.ai' } }, 'account-seen', 'started'],
    ['another backend', { account: { apiProvider: 'gateway' } }, 'account-seen', 'started'],
    ['another version', { version: '2.1.359' }, 'version-differs', 'started'],
    ['a turn', { first: [{ type: 'system', subtype: 'init', plugins: [{ name: 'SENTINEL' }] }] }, 'turn-seen', 'started'],
    ['a result at the end', { last: { type: 'result', result: 'SENTINEL' } }, 'turn-seen', 'reloaded'],
    ['a request of the program', { first: [{ type: 'control_request', request_id: 'x', request: { subtype: 'can_use_tool' } }] }, 'program-asked', 'started'],
    ['an unknown line', { first: [{ type: 'SENTINEL' }] }, 'unknown-line', 'initialized', 3],
    ['no JSON', { first: ['SENTINEL'] }, 'not-json', 'started', 3],
    ['a foreign answer', { otherId: 'initialize' }, 'foreign-answer', 'started'],
    ['a refusal of the second message', { refuses: 'reload_plugins' }, 'request-refused', 'initialized', 3],
    ['another form', { answer: { plugins: { a: 1 } } }, 'answer-form', 'initialized', 3],
    ['a list that was held back', { answer: { held: true } }, 'answer-form', 'initialized', 3],
    ['no answer', { silent: 'reload_plugins' }, 'no-answer-in-time', 'initialized', 3],
    ['an early end', { quits: true }, 'ended-before-answer', 'started', 3],
  ];
  for (const [what, plan, stop, reached, starts = 1] of cases) {
    const w = world(plan);
    if (plan.silent !== undefined) w.parts.time = { answerMs: 1_000, endMs: 1_000 };
    const r = await runCheck(w.parts);
    assert.deepEqual([r.verdict, r.starts.length, r.starts[0]!.stop, r.starts[0]!.reached, r.starts[0]!.folder], ['REVIEW', starts, stop, reached, 'removed'], `${what}: ${JSON.stringify(r)}`);
    assert.ok(r.starts[0]!.settled, what);
    const sent = w.notes().filter((n) => n.got !== undefined && n.setup === 'default').length;
    assert.ok(sent <= (reached === 'started' || stop === 'unknown-line' ? 1 : 2), `${what}: no further message after the stop`);
    assert.doesNotMatch(shared(r), /SENTINEL/, what);
    assert.deepEqual(fs.readdirSync(w.parent), [], what);
  }
  const later = await runCheck(world({ only: 'proposed', first: [{ type: 'assistant' }] }).parts);
  assert.deepEqual([later.verdict, later.starts.map((s) => s.stop)], ['REVIEW', [null, 'turn-seen']], 'and no third start');
});

test('IN-99 what does not end is ended with the whole job; without that proof nothing is looked at or removed', { skip: SKIP }, async () => {
  const slow = world({ hangs: true, child: true });
  slow.parts.time = { answerMs: 5_000, endMs: 500 };
  const r = await runCheck(slow.parts);
  assert.deepEqual([r.verdict, ...r.starts.map((s) => s.ended)], ['SWITCHED_OFF', 'by-boardroom', 'by-boardroom', 'by-boardroom'], JSON.stringify(r));
  assert.ok(r.starts.every((s) => s.settled));
  const left = await runCheck(world({ child: true }).parts);
  assert.deepEqual([left.starts[0]!.ended, left.starts[0]!.otherProcesses, left.starts[0]!.settled], ['by-itself', 1, true], 'a process that stays behind is counted and ended');

  for (const mode of ['no-ready', 'malformed-ready', 'wrong-variant', 'setup-failed:create-job', 'ignore-terminate', 'crash-after-ready']) {
    const w = world(mode === 'crash-after-ready' ? { silent: 'initialize' } : {}, { mode, containment: cloudContainment({ mode, readyTimeoutMs: 500, terminateTimeoutMs: 500 }) });
    const x = await runCheck(w.parts);
    assert.deepEqual([x.verdict, x.starts.length], ['REVIEW', 1], `${mode}: ${JSON.stringify(x)}`);
    const settled = mode === 'setup-failed:create-job';
    assert.equal(x.starts[0]!.settled, settled, mode);
    assert.equal(x.starts[0]!.folder, settled ? 'removed' : 'kept', mode);
    assert.equal(fs.readdirSync(w.parent).length, settled ? 0 : 1, mode);
    if (mode !== 'ignore-terminate' && mode !== 'crash-after-ready') assert.deepEqual(w.notes().filter((n) => n.got !== undefined), [], `${mode}: no message without containment`);
  }
});

test('IN-100 nothing starts with a network, another program, another launcher or a parent that is no folder', { skip: SKIP }, async () => {
  const w = world();
  const cases: [Partial<CheckParts>, string][] = [
    [{ network: () => 'network-connected' }, 'network-connected'], [{ program: { ...w.parts.program, problem: () => 'program-not-reviewed' } }, 'program-not-reviewed'],
    [{ containment: cloudContainment({ sha256: '0'.repeat(64) }) }, 'containment'], [{ parent: PROGRAM }, 'folder'],
  ];
  for (const [over, refusal] of cases) {
    const r = await runCheck({ ...w.parts, ...over });
    assert.deepEqual([r.verdict, r.starts.length, r.starts[0]!.stop, r.starts[0]!.refusal, r.starts[0]!.reached], ['REVIEW', 1, 'refused-before-start', refusal, 'nothing'], refusal);
    assert.deepEqual(fs.readdirSync(w.parent), [], refusal);
  }
  let asked = 0;
  const later = await runCheck({ ...w.parts, network: () => (asked++ < 2 ? null : 'network-connected') });
  assert.deepEqual(later.starts.map((s) => s.refusal), [null, 'network-connected'], 'asked again before every start');
  let looks = 0;
  const during = await runCheck({ ...w.parts, network: () => (looks++ === 0 ? null : 'network-connected') });
  assert.deepEqual([during.verdict, during.starts.length, during.findings], ['REVIEW', 1, ['default: afterwards-network-connected']], 'a connection that came up during a start ends the check');
});

test('IN-101 cleanup removes exactly what was looked at and keeps everything when in doubt', { skip: SKIP }, async () => {
  const w = world();
  const target = path.join(w.personal, 'keep.txt');
  fs.writeFileSync(target, 'keep');
  const linked = await runCheck(world({ link: w.personal }).parts);
  assert.deepEqual([linked.verdict, linked.starts.length, linked.starts[0]!.folder], ['REVIEW', 1, 'link-or-unknown-kind']);
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
  const touched = world({});
  touched.parts.program = { ...touched.parts.program, prefix: [PROGRAM, JSON.stringify({ touch: path.join(touched.personal, '.claude', 'x') })] };
  assert.deepEqual((await runCheck(touched.parts)).findings, ['default: outside-changed-personal-claude-folder']);
  assert.deepEqual((await runCheck(world({ signIn: true }).parts)).findings, ['default: sign-in-file-made']);

  const make = (n: string): CheckFolder => new CheckFolder(w.parent, n);
  assert.throws(() => (make('a'), make('a')), /EEXIST/, 'never an existing folder');
  const b = make('b');
  assert.equal(b.remove(), 'not-listed', 'nothing without a look');
  fs.writeFileSync(b.at('home/one'), '1');
  assert.deepEqual(b.list(), { home: 1, user: 0, temp: 0, work: 0, names: [], otherNames: 1 });
  fs.rmdirSync(b.at('work'));
  fs.mkdirSync(b.at('work'));
  fs.writeFileSync(b.at('work/late'), 'late');
  assert.notEqual(b.remove(), null);
  assert.ok(fs.existsSync(b.at('work/late')), 'what was not seen stays');
  const c = make('c');
  fs.linkSync(target, c.at('home/second-name'));
  assert.equal(c.list(), 'link-or-unknown-kind');
  const d = make('d');
  for (let i = 0; i <= LIMIT.entries; i++) fs.writeFileSync(d.at(`temp/${i}`), '');
  assert.equal(d.list(), 'too-many-entries');
  assert.equal(d.remove(), 'not-listed');
  const e = make('e');
  fs.renameSync(e.root, `${e.root}-moved`);
  fs.mkdirSync(e.root);
  assert.equal(e.list(), 'changed', 'another folder under the same name');
  assert.ok(FOLDERS.every((f) => fs.existsSync(path.join(`${e.root}-moved`, f))));
});

test('IN-102 the proxy refuses everything and keeps groups only; answers survive any split of the output', async () => {
  for (const [line, g] of [
    ['CONNECT api.anthropic.com:443 HTTP/1.1', 'anthropic'], ['CONNECT claude.ai:443 HTTP/1.1', 'anthropic'], ['CONNECT notanthropic.com:443 HTTP/1.1', 'other'], ['CONNECT anthropic.com.example:443 HTTP/1.1', 'other'],
    ['GET http://storage.googleapis.com/x?y=1 HTTP/1.1', 'downloads'], ['CONNECT [::1]:443 HTTP/1.1', 'other'], ['', 'unreadable'], ['SSH-2.0-x', 'unreadable'],
  ] as const) assert.equal(groupOf(line), g, line);
  const b = await Barrier.start();
  const answer = await new Promise<string>((ok) => {
    let t = '';
    const s = net.connect({ host: '127.0.0.1', port: b.port }, () => s.write('CONNECT api.anthropic.com:443 HTTP/1.1\r\n\r\n'));
    s.on('data', (c) => (t += c)).on('close', () => ok(t));
  });
  assert.match(answer, /^HTTP\/1\.1 403 /);
  await b.close();
  assert.deepEqual(b.tries, { anthropic: 1, downloads: 0, other: 0, unreadable: 0 });

  const text = [{ type: 'keep_alive' }, { type: 'system', subtype: 'commands_changed' }, { type: 'system', subtype: 'status' }, { type: 'control_response', response: { subtype: 'success', request_id: 'boardroom-check-reload_plugins', response: { plugins: [{ name: 'claude-platform', path: 'builtin' }, 'ü'], error_count: 1 } } }].map((o) => `${JSON.stringify(o)}\r\n`).join('');
  for (const size of [1, 7, 100_000]) {
    const a = new Answers();
    a.expect('reload_plugins');
    const bytes = Buffer.from(text);
    for (let i = 0; i < bytes.length; i += size) a.push(bytes.subarray(i, i + size));
    a.end();
    assert.deepEqual([a.said.stop, a.said.events, a.said.extensions!.builtIn, a.said.extensions!.errors], [null, { keep_alive: 1, 'system/commands_changed': 1, 'system/status': 1 }, ['claude-platform'], 1]);
  }
  const cut = new Answers();
  cut.push(Buffer.from('{"type":'));
  cut.end();
  assert.equal(cut.said.stop, 'not-json');
  const long = new Answers();
  for (let i = 0; i < 5; i++) long.push(Buffer.alloc(1024 * 1024, 0x20));
  assert.equal(long.said.stop, 'line-too-long');
});

test('IN-103 the command: Windows, npm, exact confirmation, once; preview writes nothing; it reaches no budget, sign-in, record or X1 material', { skip: SKIP }, async () => {
  const w = world();
  const repo = tempDir('extension-check-repo');
  const log: string[] = [];
  const [fingerprint, program] = ['0123456789abcdef', reviewedProgram()];
  let made = 0;
  const env = { npm_lifecycle_event: SCRIPT, npm_lifecycle_script: COMMAND, UserProfile: 'C:\\Users\\S', LOCALAPPDATA: 'C:\\l', APPDATA: 'C:\\a', SystemRoot: 'C:\\Windows', SystemDrive: 'C:', ProgramFiles: 'C:\\p' };
  const host = (over: Partial<Host> = {}): Host => ({ platform: 'win32', nodeVersion: '24.24.0', env, repo, fingerprint, program, log: (s) => log.push(s), parts: (sha) => (made++, assert.equal(sha, program), w.parts), ...over });
  const confirm = `--confirm=${fingerprint}:${program.slice(0, 16)}`;
  for (const [argv, over] of [
    [[], {}], [['--run'], {}], [['--run', '--confirm=x'], {}], [['--run', `--confirm=${'0'.repeat(16)}:${program.slice(0, 16)}`], {}], [['--run', confirm, 'more'], {}], [['--preview', confirm], {}],
    [['--run', confirm], { platform: 'linux' }], [['--run', confirm], { nodeVersion: '22.1.0' }], [['--run', confirm], { env: { ...env, npm_lifecycle_event: 'x' } }],
    [['--run', confirm], { env: { ...env, NODE_TEST_CONTEXT: 'child' } }], [['--run', confirm], { env: { ...env, LOCALAPPDATA: undefined } }], [['--run', confirm], { fingerprint: '' }],
  ] as [string[], Partial<Host>][]) assert.equal(await main(argv, host(over)), 2, JSON.stringify([argv, over]));
  assert.equal(made, 0, 'refused before anything is looked at');
  assert.equal(await main(['--preview'], host()), 0);
  assert.match(log.at(-1)!, new RegExp(`npm\\.cmd run --silent ${SCRIPT} -- --run ${confirm}`));
  assert.deepEqual(fs.readdirSync(repo), []);
  assert.equal(await main(['--preview'], host({ parts: () => ({ ...w.parts, network: () => 'network-connected' }) })), 2);
  assert.equal(await main(['--run', confirm], host({ parts: () => ({ ...w.parts, network: () => 'network-connected' }) })), 2);
  assert.match(log.at(-1)!, /network-connected\. An adapter is in use\./);
  assert.equal(await main(['--preview'], host({ parts: () => ({ ...w.parts, network: () => 'virtual-switch-in-use' }) })), 2);
  assert.match(log.slice(-2).join(''), /virtual-switch-in-use\. Only adapters named vEthernet[^]*NOT READY/);
  assert.deepEqual([fs.readdirSync(repo), w.notes()], [[], []], 'a refusal uses nothing up');
  assert.equal(await main(['--run', confirm], host()), 0, log.join(''));
  assert.deepEqual(fs.readdirSync(path.join(repo, OUTPUT)).sort(), ['report.md', 'used.json']);
  const starts = w.notes().filter((n) => n.args !== undefined).length;
  assert.equal(starts, 3);
  assert.equal(await main(['--run', confirm], host()), 2, 'only once');
  assert.equal(w.notes().filter((n) => n.args !== undefined).length, starts);

  assert.equal(program.slice(0, 16), '3aa9da6362ba934b');
  const dir = path.join(REPO_ROOT, 'tools', 'extension-check');
  const sources = fs.readdirSync(dir).map((f) => readSourceText(path.join(dir, f)));
  const imports = [...new Set(sources.flatMap((s) => [...s.matchAll(/from '(\.\.[^']+)'/g)].map((m) => m[1]!)))].sort();
  assert.deepEqual(imports, ['../../src/live/arguments.ts', '../../src/live/investigation-arguments.ts', '../../src/m0/claude-start-report.ts', '../../src/m0/windows-containment.ts', '../../src/readiness/identity.ts', '../diagnostics/source-info.ts']);
  const all = sources.join('\n');
  assert.equal(all.match(/\bspawn\(/g)!.length, 1);
  assert.doesNotMatch(all, /readFileSync|rmSync|fs\.rm\(|chmod|type: 'user'|'login'/);
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts[SCRIPT], COMMAND);
  assert.deepEqual(Object.entries(pkg.scripts).filter(([k, v]) => k !== SCRIPT && v.includes('extension-check')), []);
});

/** IN-106 to IN-114 (Assignment 016D-1F): what the program may say before, between and after the two answers. Simulated program; never evidence about Claude Code or Windows. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runSuite } from '../../tools/native-attempts/run.ts';
import { Answers, STILL_READABLE, type StopWord } from '../../tools/extension-check/answers.ts';
import { type CheckResult, endsAll, runCheck } from '../../tools/extension-check/check.ts';
import { reportText } from '../../tools/extension-check/report.ts';
import { ALSO_DOCUMENTED, ASKED, DRAWING, formOf, HARMLESS, INTERNAL, MAX_SHAPES, TURN } from '../../tools/extension-check/shapes.ts';
import { COMMAND, INVESTIGATION_SUITE, main, SCRIPT, scopeOf, SINGLE, singleSuite } from '../../tools/native-investigation/run.ts';
import { rehearsal } from '../attempts/native-sim/parts.ts';
import { evaluateGate } from '../native-attempts/support/gate.ts';
import { cloudContainment, REPO_ROOT, tempDir } from '../m0a/helpers.ts';

const SKIP = process.platform === 'win32' ? 'cloud launcher' : false;
const PROGRAM = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-extension-host.mjs');

interface Ran { r: CheckResult; text: string; sent: (setup: string) => string[] }
async function check(plan: Record<string, unknown>, answerMs = 5_000): Promise<Ran> {
  const base = tempDir('start-protocol');
  const parent = path.join(base, 'programs');
  fs.mkdirSync(parent);
  const record = path.join(base, 'record.jsonl');
  const r = await runCheck({
    parent, program: { file: process.execPath, prefix: [PROGRAM, JSON.stringify({ record, ...plan })], problem: () => null },
    containment: cloudContainment({ terminateTimeoutMs: 5_000, readyTimeoutMs: 5_000 }), windows: { systemRoot: '/windows', systemDrive: 'C:' }, outside: () => ({}), network: () => null, time: { answerMs, endMs: 3_000 },
  });
  assert.deepEqual(fs.readdirSync(parent), []);
  const notes = fs.readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { setup: string; got?: { request: { subtype: string } } });
  const text = reportText(r, { fingerprint: 'f'.repeat(16), at: 'x', simulated: true });
  assert.doesNotMatch(text, /SENTINEL|sentinel/, JSON.stringify(plan));
  return { r, text, sent: (s) => notes.flatMap((n) => (n.setup === s && n.got !== undefined ? [n.got.request.subtype] : [])) };
}
const ui = (name: string): object => ({ type: 'system', subtype: name, plugin: 'SENTINEL', text: 'SENTINEL', session_id: 'SENTINEL' });
const shapes = (r: CheckResult): (string | null)[][] => r.starts.map((s) => s.said.shapes.map((x) => `${x.name ?? x.form} ${x.where}`));

test('IN-106 every unusual line gets a fixed form; a name only if it stands on a list, and never a part, length or digest of another', () => {
  const S = 'SENTINEL';
  const cases: [unknown, string, string | null, number | null][] = [
    [null, 'null', null, null], [[S], 'list', null, null], [S, 'text', null, null], [7, 'number', null, null], [true, 'true-or-false', null, null],
    [{}, 'no-type', null, 0], [{ [S]: 1, subtype: 'x' }, 'no-type', null, 2], [{ type: 5 }, 'type-not-text', null, 1], [{ type: null }, 'type-not-text', null, 1], [{ type: { [S]: S } }, 'type-not-text', null, 1],
    [{ type: S }, 'unknown-type', null, 1], [{ type: 'ui_invalidate' }, 'unknown-type', null, 1], [{ type: 'Active_goal' }, 'unknown-type', null, 1], [{ type: 'constructor' }, 'unknown-type', null, 1], [{ type: '' }, 'unknown-type', null, 1],
    [{ type: 'system/ui_log' }, 'listed-name', 'system/ui_log', 1],
    [{ type: 'system' }, 'no-subtype', 'system', 1], [{ type: 'system', subtype: [S] }, 'subtype-not-text', 'system', 2], [{ type: 'system', subtype: S }, 'unknown-subtype', 'system', 2], [{ type: 'system', subtype: 'ui_new' }, 'unknown-subtype', 'system', 2],
    [{ type: 'system', subtype: 'ui_invalidate', x: S }, 'listed-name', 'system/ui_invalidate', 3], [{ type: 'active_goal' }, 'listed-name', 'active_goal', 1],
    [{ type: 'control_request', request: { subtype: 'can_use_tool' } }, 'listed-name', 'control_request/can_use_tool', 2], [{ type: 'control_request', request: { subtype: S } }, 'unknown-subtype', 'control_request', 2],
    [{ type: 'control_request', request: S }, 'no-subtype', 'control_request', 2], [Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${S}${i}`, 1])), 'no-type', null, 99],
  ];
  for (const [o, form, name, fields] of cases) assert.deepEqual(formOf(o), { form, name, fields }, JSON.stringify(o)?.slice(0, 80));
  const lists = [TURN, HARMLESS, ALSO_DOCUMENTED, DRAWING, INTERNAL, ASKED];
  const all = lists.flat();
  assert.equal(new Set(all).size, all.length, 'a name has one place');
  for (const n of all) assert.match(n, /^((system|control_request)\/)?[a-z_]+$/);
  assert.ok(DRAWING.every((n) => n.startsWith('system/ui_')), 'only drawing messages let the check go on');
});

test('IN-107 a drawing message before the first answer: named, both messages still go out, all three starts are made, and the result is a review', { skip: SKIP }, async () => {
  const { r, text, sent } = await check({ only: 'default', first: [ui('ui_invalidate'), ui('ui_invalidate')], after: { initialize: [ui('ui_panes')], reload_plugins: [ui('ui_invalidate')] } });
  assert.deepEqual([r.verdict, r.findings], ['REVIEW', ['default: unusual-lines']], JSON.stringify(r));
  assert.deepEqual(shapes(r), [['system/ui_invalidate before-first-answer', 'system/ui_panes between-answers', 'system/ui_invalidate after-answers'], [], []]);
  assert.deepEqual(r.starts.map((s) => [s.stop, s.reached, s.said.extensions!.entries]), [[null, 'reloaded', 2], [null, 'reloaded', 0], [null, 'reloaded', 0]], 'the lists are there for the review');
  assert.deepEqual(sent('default'), ['initialize', 'reload_plugins']);
  assert.match(text, /# Extension check: REVIEW[^]*Lines that need a look: listed-name system\/ui_invalidate, before-first-answer, lines before it 0, fields 5, seen 2 times; listed-name/);
});

test('IN-108 a line that is not understood allows no further message and never counts as planned, but the other starts are made', { skip: SKIP }, async () => {
  for (const [line, shape] of [[{ type: 'system', subtype: 'SENTINEL' }, 'system'], [{ type: 'system', subtype: 'session_metadata', x: 'SENTINEL' }, 'system/session_metadata'], [{ type: 'active_goal' }, 'active_goal'], [null, 'null'], [['SENTINEL'], 'list'], [{ SENTINEL: 1 }, 'no-type']] as [unknown, string][]) {
    const { r, sent } = await check({ only: 'default', first: [JSON.stringify(line)] });
    assert.deepEqual([r.verdict, r.findings, r.starts.length], ['REVIEW', ['default: unknown-line'], 3], shape);
    assert.deepEqual(shapes(r)[0], [`${shape} before-first-answer`]);
    assert.deepEqual([r.starts[0]!.reached, r.starts[0]!.said.extensions, sent('default'), sent('proposed').length], ['initialized', null, ['initialize'], 2], 'the answer already asked for is still read');
  }
  const between = await check({ only: 'proposed', after: { initialize: [{ type: 'SENTINEL' }] } });
  assert.deepEqual([between.r.verdict, between.r.findings, shapes(between.r)[1]], ['REVIEW', ['proposed: unknown-line'], ['unknown-type between-answers']]);
  const last = await check({ only: 'ordinary', last: { type: 'SENTINEL' } });
  assert.deepEqual([last.r.verdict, last.r.findings, shapes(last.r)[2]], ['REVIEW', ['ordinary: unknown-line'], ['unknown-type after-answers']], 'also after the last answer');
  const silent = await check({ only: 'default', first: [{ type: 'SENTINEL' }], silent: 'initialize' }, 600);
  assert.deepEqual([silent.r.findings, silent.r.starts.length, shapes(silent.r)[0]], [['default: no-answer-in-time'], 3, ['unknown-type before-first-answer']]);
  const half = await check({ only: 'default', cut: '{"type":"SENT', quits: true });
  assert.deepEqual([half.r.findings, half.r.starts.length], [['default: not-json'], 1], 'half a line cannot be judged');
});

test('IN-109 a turn, a request or a sign-in ends everything at any place, also after an unusual line, and is named from the lists only', { skip: SKIP }, async () => {
  const ends: [object, string, string][] = [
    [{ type: 'system', subtype: 'status', status: 'requesting' }, 'turn-seen', 'system/status'], [{ type: 'system', subtype: 'api_retry' }, 'turn-seen', 'system/api_retry'], [{ type: 'system', subtype: 'turn_starting' }, 'turn-seen', 'system/turn_starting'],
    [{ type: 'assistant', message: 'SENTINEL' }, 'turn-seen', 'assistant'], [{ type: 'auth_status', output: ['SENTINEL'] }, 'account-seen', 'auth_status'], [{ type: 'control_request', request: { subtype: 'ui_prompt_read' } }, 'program-asked', 'control_request/ui_prompt_read'],
    [{ type: 'control_request', request: { subtype: 'SENTINEL' } }, 'program-asked', 'control_request'],
  ];
  for (const [line, stop, name] of ends) {
    for (const plan of [{ first: [ui('ui_log'), line] }, { first: [{ type: 'SENTINEL' }, line] }]) {
      const { r, sent } = await check(plan);
      assert.deepEqual([r.verdict, r.starts.length, r.starts[0]!.stop, shapes(r)[0]![1]], ['REVIEW', 1, stop, `${name} before-first-answer`], JSON.stringify(r));
      assert.ok(sent('default').length <= 1);
    }
  }
  const late = await check({ last: { type: 'result' }, first: [ui('ui_log')] });
  assert.deepEqual([late.r.starts.length, late.r.starts[0]!.stop], [1, 'turn-seen']);
  const after = await check({ first: [{ type: 'SENTINEL' }], after: { initialize: [{ type: 'user' }] } });
  assert.deepEqual([after.r.starts.length, after.r.starts[0]!.stop], [1, 'turn-seen'], 'a danger wins over the smaller reason');
});

test('IN-110 the described lines are bounded, the same kind is counted once per place, and a strange answer is explained in fixed words', () => {
  const say = (...o: unknown[]): Answers => {
    const a = new Answers();
    a.expect('initialize');
    a.push(Buffer.from(o.map((x) => `${typeof x === 'string' ? x : JSON.stringify(x)}\n`).join('')));
    return a;
  };
  const answer = (response: unknown, request_id: unknown = 'boardroom-check-initialize'): object => ({ type: 'control_response', response: { subtype: 'success', request_id, response } });
  const many = say({ type: 'keep_alive', startup_mark: 'SENTINEL' }, ...Array.from({ length: 150 }, () => ({ type: 'x' })), ...DRAWING.map((n) => ({ type: 'system', subtype: n.slice(7) })));
  assert.deepEqual([many.said.shapes.length, many.said.moreShapes, many.said.shapes[0], many.said.events], [MAX_SHAPES, 1 + DRAWING.length - MAX_SHAPES, { form: 'unknown-type', name: null, fields: 1, where: 'before-first-answer', linesBefore: 1, count: 99 }, { keep_alive: 1 }]);
  for (const [line, stop, detail] of [
    [answer({}, 'SENTINEL'), 'foreign-answer', 'another-number'], [answer({}, null), 'foreign-answer', 'another-number'], [{ type: 'control_response' }, 'foreign-answer', 'no-object'], [{ type: 'control_response', response: {} }, 'foreign-answer', 'no-number'],
    [answer(['SENTINEL']), 'answer-form', 'initialize-no-object'], [answer({ account: 'SENTINEL' }), 'account-seen', 'another-form'], [answer({ account: { email: 'SENTINEL', tokenSource: 'SENTINEL', organization: '' } }), 'account-seen', 'email-tokenSource'],
  ] as const) assert.deepEqual([say(line).said.stop, say(line).said.detail], [stop, detail]);
  for (const [line, form] of [['{"SENTINEL', 'text-beginning-like-json'], ['SENTINEL', 'other-text']] as const) assert.deepEqual([say(line).said.stop, say(line).said.shapes[0]!.form], ['not-json', form]);
  assert.deepEqual(say({ type: 'system', subtype: 'status', status: null }).said.stop, null);
  for (const a of [many, say('SENTINEL'), say({ type: 'SENTINEL', SENTINEL: 'SENTINEL' })]) assert.doesNotMatch(JSON.stringify(a.said), /SENTINEL/);
});

test('IN-111 XI-06 can be repeated alone, with a confirmation that opens nothing else, and its report says that it is a part', { skip: SKIP }, async () => {
  const [FP, HELPER] = ['0123456789abcdef', 'fedcba9876543210'];
  const c = `--confirm=${FP}:${HELPER}`;
  const gate = (argv: string[]): boolean => {
    const s = scopeOf(argv);
    return s !== null && evaluateGate({
      platform: 'win32', argv: s.argv, env: { npm_lifecycle_event: SCRIPT, npm_lifecycle_script: COMMAND }, fingerprint: FP, nodeVersion: '24.20.0',
      binaries: { testVariantHelper: HELPER, pinsMatch: { productionHelper: true, testVariantHelper: true, launcher: true } },
    }, SCRIPT, COMMAND).ok;
  };
  assert.ok(gate(['--run', c]) && gate(['--run', `--case=${SINGLE}`, `${c}:${SINGLE}`]));
  for (const argv of [['--run', `--case=${SINGLE}`, c], ['--run', `${c}:${SINGLE}`], ['--run', '--case=XI-01', `${c}:XI-01`], ['--run', `--case=${SINGLE}`], ['--run', `${c}:${SINGLE}`, `--case=${SINGLE}`], ['--run', `--case=${SINGLE}`, `${c}:${SINGLE}`, '--more']]) assert.equal(gate(argv), false, argv.join(' '));
  assert.deepEqual(scopeOf(['--preview', `--case=${SINGLE}`]), { single: true, argv: ['--preview'] });
  const log: string[] = [];
  assert.equal(await main(['--run', `--case=${SINGLE}`, c], (s) => log.push(s)), 2);
  assert.match(log.join(''), /Refused: --case=XI-06 needs/);

  const s = rehearsal({});
  const report = await runSuite(s.parts, { fingerprint: 'f'.repeat(16), log: () => undefined }, singleSuite(INVESTIGATION_SUITE));
  assert.deepEqual([report.exitCode, report.completion, report.cases.map((x) => x.id)], [0, 'PASS', [SINGLE]], JSON.stringify(report.cases, null, 1));
  const shared = fs.readFileSync(path.join(s.parts.outputRoot, fs.readdirSync(s.parts.outputRoot)[0]!, 'report.md'), 'utf8');
  assert.match(shared, /^# Offline Windows check of investigations, ONLY XI-06: PASS/);
  assert.match(singleSuite(INVESTIGATION_SUITE).text.native, /Partial session: only XI-06 was run\. It says nothing about the other cases/);
  assert.doesNotMatch(shared, /RDR-|SENTINEL/);
});

const DANGERS: [object, StopWord][] = [[{ type: 'auth_status', output: ['SENTINEL'] }, 'account-seen'], [{ type: 'assistant', message: 'SENTINEL' }, 'turn-seen'], [{ type: 'control_request', request: { subtype: 'can_use_tool' } }, 'program-asked']];
const UNREADABLE: StopWord[] = ['not-json', 'line-too-long', 'too-much-output', 'output-not-read-to-its-end'];

test('IN-112 output that cannot be read ends the whole check, whatever follows it, in one piece or in several (A-106-01)', { skip: SKIP }, async () => {
  const one = async (plan: Record<string, unknown>, stop: StopWord, asked: number): Promise<void> => {
    const { r, text, sent } = await check(plan);
    assert.deepEqual([r.verdict, r.starts.length, r.findings], ['REVIEW', 1, [`default: ${stop}`]], JSON.stringify(plan).slice(0, 200));
    assert.match(text, /what came after it was not looked at/);
    assert.ok(sent('default').length <= asked && sent('proposed').length === 0 && sent('ordinary').length === 0);
  };
  // The danger stands only in the first start: if another start followed, nothing there would show it.
  for (const [danger] of DANGERS) {
    await one({ only: 'default', chunk: ['SENTINEL', danger] }, 'not-json', 1);
    await one({ only: 'default', first: ['{"type":"SENTINEL', danger] }, 'not-json', 1);
    await one({ only: 'default', after: { initialize: ['SENTINEL', danger] } }, 'not-json', 2);
  }
  await one({ only: 'default', last: 'SENTINEL' }, 'not-json', 2);
  await one({ only: 'default', long: true }, 'line-too-long', 1);
  await one({ only: 'default', flood: 9, first: [] }, 'too-much-output', 1);
  await one({ only: 'default', first: [{ type: 'SENTINEL' }], after: { initialize: ['SENTINEL'] } }, 'not-json', 1);
});

test('IN-113 after a refused or strange answer reading goes on: a danger behind it ends the whole check, and without one the other starts are made (A-106-01)', { skip: SKIP }, async () => {
  for (const [danger, stop] of DANGERS) {
    for (const plan of [
      { answer: { plugins: 'SENTINEL' }, after: { reload_plugins: [danger] } }, { refuses: 'initialize', after: { initialize: [danger] } }, { refuses: 'reload_plugins', after: { reload_plugins: [{ type: 'keep_alive' }, { type: 'SENTINEL' }, danger] } },
    ]) {
      const { r, sent } = await check({ only: 'default', ...plan });
      assert.deepEqual([r.verdict, r.starts.length, r.findings, r.starts[0]!.said.detail], ['REVIEW', 1, [`default: ${stop}`], null], JSON.stringify(plan));
      assert.equal(sent('proposed').length, 0);
    }
  }
  for (const plan of [{ refuses: 'initialize' }, { answer: { plugins: 1 } }]) {
    const { r, sent } = await check({ only: 'default', ...plan });
    assert.deepEqual([r.verdict, r.starts.length, sent('proposed').length], ['REVIEW', 3, 2]);
  }
});

test('IN-114 the reader in every split: what follows a readable stop is still judged, what follows an unreadable one never counts as read (A-106-01)', () => {
  const say = (text: string, size: number, complete = true): Answers => {
    const a = new Answers();
    a.expect('initialize');
    const bytes = Buffer.from(text);
    for (let i = 0; i < bytes.length; i += size) a.push(bytes.subarray(i, i + size));
    a.end(complete);
    return a;
  };
  const refused = '{"type":"control_response","response":{"subtype":"error","request_id":"boardroom-check-initialize","error":"SENTINEL"}}';
  const strange = '{"type":"control_response","response":{"subtype":"success","request_id":"boardroom-check-initialize","response":"SENTINEL"}}';
  for (const size of [1, 13, 1_000_000]) {
    for (const [danger, stop] of DANGERS) {
      const d = JSON.stringify(danger);
      for (const first of [refused, strange]) {
        assert.equal(say(`${first}\n`, size).said.stop, first === refused ? 'request-refused' : 'answer-form');
        assert.deepEqual([say(`${first}\n${d}\n`, size).said.stop, say(`${first}\n${d}\n`, size).said.detail], [stop, null]);
        assert.equal(say(`${first}\n{"type":"x"}\n\n${d}\nSENTINEL\n`, size).said.stop, stop, 'the first danger stays');
        assert.equal(say(`${first}\nSENTINEL\n${d}\n`, size).said.stop, 'not-json');
        assert.equal(say(`${first}\n${d}`, size).said.stop, 'not-json', 'an unfinished line');
        assert.equal(say(`${first}\n`, size, false).said.stop, 'output-not-read-to-its-end');
        assert.equal(say(`${first}\n${first}\n`, size).said.stop, 'foreign-answer', 'a second answer to one question');
      }
      assert.equal(say(`SENTINEL\n${d}\n`, size).said.stop, 'not-json');
    }
    assert.doesNotMatch(JSON.stringify(say(`${strange}\n{"type":"SENTINEL"}\n`, size).said), /SENTINEL/);
  }
  const big = new Answers();
  for (let i = 0; i < 9; i++) big.push(Buffer.from(`${JSON.stringify({ type: 'keep_alive', x: 'x'.repeat(1024 * 1024) })}\n`));
  assert.equal(big.said.stop, 'too-much-output');
  const long = say(`${refused}\n`, 1_000);
  for (let i = 0; i < 5; i++) long.push(Buffer.alloc(1024 * 1024, 0x20));
  assert.equal(long.said.stop, 'line-too-long', 'also behind a readable stop');

  // Which stops let another start follow: none of the unreadable ones, and no danger.
  const empty = { setup: 'default', reached: 'started', refusal: null, ended: 'by-boardroom', said: new Answers().said, settled: true, otherProcesses: 0, errorTextBytes: 0, tries: { anthropic: 0, downloads: 0, other: 0, unreadable: 0 }, made: null, folder: 'removed', outsideChanged: [], networkAfter: null } as const;
  const all = (stop: StopWord): boolean => endsAll({ ...empty, stop, outsideChanged: [] });
  for (const w of [...UNREADABLE, ...DANGERS.map(([, x]) => x), 'foreign-answer', 'version-differs'] as StopWord[]) assert.equal(all(w), true, w);
  for (const w of [...STILL_READABLE, 'unknown-line'] as StopWord[]) assert.equal(all(w), false, w);
});

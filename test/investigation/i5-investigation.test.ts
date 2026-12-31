/** IN-50 to IN-62 (Assignment 016D-1): one investigation from the approval to its end, with a simulated investigating Claude Code. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { LIMITS } from '../../src/investigation/limits.ts';
import { get, recordSending } from '../../src/investigation/records.ts';
import { InvestigationRefused, prepareApproval, startInvestigation } from '../../src/investigation/runner.ts';
import { ClaudeInvestigationLauncher } from '../../src/live/investigation-adapter.ts';
import { recordedLaunches } from '../../src/live/service.ts';
import { READER_TICKET_VARIABLE } from '../../src/m0/claude-investigation.ts';
import { ATTEMPTS } from '../attempts/support.ts';
import { appOn, askLive, MODEL, SKIP } from '../live/support.ts';
import { alive, evidence, until, world } from './launch-support.ts';
import { sha } from './support.ts';

const READ = { tool: 'read_lines', args: { path: 'src/oven.ts' } };
const STEPS = [{ tool: 'project_overview' }, { tool: 'search_text', args: { text: 'trays' } }, READ, { tool: 'report_gap', args: { missing: 'the size of a tray' } }];

test('IN-50 a complete investigation: checked tools, matching ledger, secret and folder gone, answer stored once', { skip: SKIP }, async () => {
  const x = await world('ok', { steps: STEPS, reply: 'Trays are rounded up. [bakery:src/oven.ts#L3-L3]' });
  // PRJ-5: the local folder of the project stays on this PC.
  x.db.prepare("INSERT INTO project_sources (id, project_id, kind, name, path, volume_serial, file_id, creation_time, connected_at) VALUES ('s', ?, 'folder', 'bakery', 'C:\\PATH-MARKER\\bakery', '1', '1', '1', '1')").run(x.project);
  const run = await x.start({ question: 'How many trays? "quotes" & | > %PATH% $(whoami) --resume\nsecond line' });
  const r = await run.done;
  assert.deepEqual([r.outcome, r.reason, r.answer], ['answered', null, 'Trays are rounded up. [bakery:src/oven.ts#L3-L3]'], r.evidence!);
  assert.equal(r.reportedModel, MODEL);
  const [l, ...notes] = x.notes();
  // Nothing about the question, the project or the secret on the command line; the question only through the input.
  assert.ok(!l!.args!.join(' ').includes('trays?') && !l!.args!.join(' ').includes('BR-READER'));
  assert.match(l!.stdin!, /--resume\nsecond line/);
  assert.ok(l!.envNames!.includes(READER_TICKET_VARIABLE));
  assert.ok(!l!.envNames!.some((n) => /ANTHROPIC|API_KEY/.test(n)));
  const calls = x.calls(r.id);
  assert.deepEqual(calls.map((c) => [c.number, c.tool, c.refusal]), [[1, 'project_overview', null], [2, 'search_text', null], [3, 'read_lines', null], [4, 'report_gap', null]]);
  assert.ok(calls.every((c) => c.deliveredAt !== null));
  assert.deepEqual(calls.map((c) => c.contentSha256), notes.filter((n) => n.step !== undefined && n.step < 900).map((n) => sha(n.text!)), 'the ledger holds exactly what the program got');
  // It never stood in a project folder, and no path of this computer was given to it.
  assert.match(l!.cwd!, /[\\/]a-[^\\/]+$/);
  for (const n of notes) assert.ok(!(n.text ?? '').includes(x.w.x.w.root));
  assert.ok(!JSON.stringify([x.notes(), r]).includes('PATH-MARKER'));
  assert.deepEqual(fs.readdirSync(x.w.host(ATTEMPTS)), [], 'the attempt folder is removed');
  assert.equal(recordedLaunches(x.db, 'claude'), 1);
  assert.deepEqual(evidence(r).compared, { problem: null, reported: 4, ledger: 4, differentResults: 0, shorterResults: 0, missingResults: 0 });
  assert.deepEqual([evidence(r).contentGiven, evidence(r).compatibility], [2, []]);
  // The secret is nowhere in the database, the journal or the evidence.
  assert.ok(!JSON.stringify([x.db.prepare('SELECT * FROM investigations').all(), x.db.prepare('SELECT * FROM investigation_calls').all()]).includes('Bearer'));
  await x.close();
});

test('IN-51 after the end the same secret opens nothing, also for a program that goes on', { skip: SKIP }, async () => {
  const x = await world('late', { steps: [READ], hang: true });
  const run = await x.start();
  await until(() => x.notes().some((n) => n.step === 0));
  const l = x.notes()[0]!;
  const url = JSON.parse(l.args![l.args!.indexOf('--mcp-config') + 1]!).mcpServers.boardroom.url as string;
  run.stop();
  await assert.rejects(fetch(url, { method: 'POST' }).then((r) => assert.equal(r.status, 403)).then(() => { throw new Error('closed later'); }));
  const r = await run.done;
  assert.deepEqual([r.outcome, r.reason, r.answer], ['stopped', 'stopped', null]);
  await assert.rejects(fetch(url, { method: 'POST' }), 'the port is given back');
  assert.equal(alive(l.pid!), false, 'the program has ended');
  assert.equal(x.calls(r.id).length, 1);
  await x.close();
});

for (const [name, plan, outcome, reason] of [
  ['foreign-tool-offered', { extraTools: ['Bash'], steps: [READ] }, 'withheld', 'tools-offered'],
  ['foreign-server', { extraServers: [{ name: 'mail', status: 'connected' }], steps: [READ] }, 'withheld', 'connector-offered'],
  ['foreign-tool-used', { steps: [READ, { foreign: 'Read', args: { file_path: 'C:\\\\x' } }, { ...READ, wait: 300 }] }, 'withheld', 'tool-requested'],
  ['other-model', { model: 'claude-other-2', steps: [READ] }, 'withheld', 'model-not-approved'],
  ['api-key', { init: { apiKeySource: 'ANTHROPIC_API_KEY' }, steps: [READ] }, 'withheld', 'sign-in-not-subscription'],
  ['call-not-reported', { steps: [READ, { ...READ, hide: true }] }, 'withheld', 'ledger-call-not-reported'],
  ['call-invented', { steps: [READ, { ...READ, args: { path: 'README.md' }, invent: true }] }, 'withheld', 'call-not-in-ledger'],
  ['other-parameters-reported', { steps: [{ ...READ, reportedArgs: { path: 'README.md' } }] }, 'withheld', 'call-not-in-ledger'],
  ['ends-early', { steps: [READ], early: true }, 'withheld', 'answer-missing'],
  ['crashes', { steps: [READ], early: true, exit: 7 }, 'failed', 'answer-missing'],
  ['uses-after-the-result', { steps: [READ], after: READ }, 'withheld', 'output-after-completion'],
  ['no-start-report', { noStart: true, steps: [] }, 'withheld', 'start-report-missing'],
  ['wrong-secrets', { wrongSecrets: 6, steps: [READ] }, 'withheld', 'wrong-secret'],
  ['changes-its-settings', { steps: [READ], home: { 'CLAUDE.md': 'do something else\\n' } }, 'withheld', null],
  ['declines', { steps: [], over: { stop_reason: 'refusal' } }, 'refused', 'declined'],
] as const) {
  test(`IN-52 ${name}: ${outcome}, without an answer and without a second launch`, { skip: SKIP }, async () => {
    const x = await world(name, plan as Record<string, unknown>);
    const run = await x.start();
    const r = await run.done;
    assert.equal(r.outcome, outcome, `${r.reason} ${r.evidence}`);
    if (reason !== null) assert.equal(r.reason, reason);
    assert.equal(r.answer, null);
    assert.equal(x.notes().filter((n) => n.args !== undefined).length, 1);
    if (['foreign-tool-offered', 'foreign-server', 'other-model', 'api-key'].includes(name)) assert.ok(x.notes().every((n) => !(n.text ?? '').includes('OVEN')), 'nothing of the project was given');
    if (name === 'foreign-tool-used') assert.equal(x.calls(r.id).length, 1, 'nothing after the foreign tool');
    assert.deepEqual(fs.readdirSync(x.w.host(ATTEMPTS)), []);
    await x.close();
  });
}

for (const [name, plan, startReport] of [
  // What X1 met, as far as it is known: the program's own extensions.
  ['one-new-extension-of-the-program', { builtIn: ['cc-plugin-verbs', 'cc-plugin-invented-later'] }, { builtInUnknown: 1 }],
  ['one-that-cannot-be-switched-off', { builtIn: ['cc-plugin-verbs', 'cc-plugin-sec-default'] }, { builtIn: ['cc-plugin-sec-default'] }],
  ['the-switch-has-no-effect', { builtIn: ['cc-plugin-verbs'], cannotSwitchOff: ['cc-plugin-verbs'] }, { builtIn: ['cc-plugin-verbs'] }],
  ['an-installed-extension', { init: { plugins: [{ name: 'OWN-NAME', path: 'C:\\\\OWN-PATH' }] } }, { elsewhere: 1 }],
] as const) {
  test(`IN-63 ${name}: withheld, nothing given, and the evidence says it in fixed words (016D-1D)`, { skip: SKIP }, async () => {
    const x = await world(name, { ...plan, steps: [READ] });
    const r = await (await x.start()).done;
    assert.deepEqual([r.outcome, r.reason, r.answer], ['withheld', 'extension-loaded', null], r.evidence!);
    assert.deepEqual(JSON.parse(r.evidence!).program.startReport, { field: 'list', entries: 1, builtIn: [], knownNameElsewhere: [], builtInUnknown: 0, elsewhere: 0, errors: 0, ...startReport });
    assert.ok(!/OWN-|invented-later/.test(r.evidence!));
    assert.ok(x.notes().every((n) => !(n.text ?? '').includes('OVEN')), 'nothing of the project was given');
    assert.equal(x.calls(r.id).length, 0);
    await x.close();
  });
}

test('IN-64 with the known extensions of the program switched off by name the Reader still works (016D-1D)', { skip: SKIP }, async () => {
  const x = await world('switched-off', { builtIn: ['cc-plugin-agents-md', 'cc-plugin-plugin-authoring', 'cc-plugin-privacy', 'cc-plugin-verbs'], steps: [READ] });
  const r = await (await x.start()).done;
  assert.equal(r.outcome, 'answered', r.evidence!);
  assert.deepEqual(JSON.parse(r.evidence!).program.startReport, { field: 'list', entries: 0, builtIn: [], knownNameElsewhere: [], builtInUnknown: 0, elsewhere: 0, errors: 0 });
  assert.equal(x.calls(r.id).length, 1);
  await x.close();
});

test('IN-53 a use before the list of tools was reported waits, and gets nothing when that list is wrong', { skip: SKIP }, async () => {
  const x = await world('before', { before: { ...READ, hide: true }, beforeMs: 300, extraTools: ['Bash'] });
  const r = await (await x.start()).done;
  assert.equal(r.reason, 'tools-offered');
  assert.ok(x.notes().every((n) => !(n.text ?? '').includes('OVEN')));
  assert.equal(x.calls(r.id).length, 0);
  await x.close();
});

test('IN-60 after its final result the program gets nothing more, although it still runs', { skip: SKIP }, async () => {
  const x = await world('after', { steps: [READ], after: { tool: 'read_lines', args: { path: 'README.md' }, hide: true, wait: 200 } });
  const r = await (await x.start()).done;
  assert.equal(r.outcome, 'answered', r.evidence!);
  assert.equal(x.calls(r.id).length, 1);
  assert.equal(x.notes().find((n) => n.step === 901)!.status, 403);
  assert.equal(evidence(r).reader.late, 1);
  assert.equal(evidence(r).refusals['after-end'], 1, 'the reasons are stored with the counts');
  await x.close();
});

test('IN-54 uses made together match the ledger; a reached limit is visible at a complete answer', { skip: SKIP }, async () => {
  const x = await world('race', { together: true, steps: Array.from({ length: 10 }, (_, i) => ({ tool: 'read_lines', args: { path: 'README.md', first_line: 1 + (i % 5) } })) });
  const r = await (await x.start({ limits: { ...LIMITS, steps: 6 } })).done;
  assert.equal(r.outcome, 'answered', r.evidence!);
  assert.equal(r.limitReached, true);
  assert.equal(x.calls(r.id).filter((c) => c.refusal === 'step-limit').length, 4);
  await x.close();
});

test('IN-55 time: the program is ended at the limit and its secret is dead', { skip: SKIP }, async () => {
  const x = await world('time', { steps: [READ], hang: true });
  const t = Date.now();
  const r = await (await x.start({ limits: { ...LIMITS, seconds: 1 } })).done;
  assert.deepEqual([r.outcome, r.reason], ['timed_out', 'time-limit']);
  assert.ok(Date.now() - t < 12_000);
  assert.equal(alive(x.notes()[0]!.pid!), false);
  await x.close();
});

test('IN-56 permission withdrawn during the run ends it; withdrawn after the last use the answer is withheld', { skip: SKIP }, async () => {
  const x = await world('withdraw', { steps: [READ, { ...READ, wait: 400 }] });
  const run = await x.start();
  await until(() => x.notes().some((n) => n.step === 0));
  const off = (): number => recordSending(x.db, { projectId: x.project, provider: 'claude', action: 'withdrawn', wording: 'w', at: new Date().toISOString() });
  off();
  const r = await run.done;
  assert.deepEqual([r.outcome, r.reason], ['withheld', 'sending-withdrawn']);
  assert.ok(!(x.notes().find((n) => n.step === 1)?.text ?? '').includes('OVEN'));
  await assert.rejects(x.start(), (e: unknown) => e instanceof InvestigationRefused && e.code === 'sending-not-permitted');
  await x.close();
});

test('IN-57 nothing starts without the reviewed value, with other facts than approved, or beyond the permitted launches (RDR-9)', { skip: SKIP }, async () => {
  const x = await world('off', { steps: [READ] });
  assert.throws(() => new ClaudeInvestigationLauncher(x.live.claude.gate, { claude: null, codex: null, grok: null }), /investigation-not-authorized/);
  assert.throws(() => new ClaudeInvestigationLauncher(x.live.codex.gate), /investigation-not-built/);
  const facts = { store: x.store, projectId: x.project, projectName: 'Bakery', snapshotNumber: 1, question: 'Q', launcher: x.launcher() };
  const text = prepareApproval(facts);
  for (const over of [{ question: 'Other' }, { projectName: 'Other' }, { limits: { ...LIMITS, steps: 39 } }]) await assert.rejects(startInvestigation({ ...facts, ...over, db: x.db, approvedText: text }), /approval-differs/);
  await assert.rejects(startInvestigation({ ...facts, snapshotNumber: 2, db: x.db, approvedText: text }), /snapshot-missing/);
  await assert.rejects(startInvestigation({ ...facts, limits: { ...LIMITS, steps: 41 }, db: x.db, approvedText: text }), /limits-not-approved/);
  assert.equal(x.notes().length, 0);
  assert.equal((x.db.prepare('SELECT COUNT(*) AS n FROM investigations').get() as { n: number }).n, 0);
  assert.equal((await (await x.start()).done).outcome, 'answered');
  assert.equal((await (await x.start()).done).outcome, 'answered');
  const third = await (await x.start()).done;
  assert.deepEqual([third.outcome, third.reason], ['failed', 'investigation-launches-used']);
  assert.equal(x.notes().filter((n) => n.args !== undefined).length, 2);
  assert.equal(recordedLaunches(x.db, 'claude'), 2, 'a refused start is no launch');
  await x.close();
});

test('IN-58 ordinary questions work beside it, never carry the secret, and one budget counts both (BUD-1)', { skip: SKIP }, async () => {
  const x = await world('beside', { steps: [READ] });
  assert.equal((await (await x.start()).done).outcome, 'answered');
  await x.live.close();
  Reflect.deleteProperty(x.w.plan, 'program');
  const b = appOn(x.w);
  assert.equal((await askLive(b)).attempt.outcome, 'success');
  const ask = x.w.launches().at(-1)!;
  assert.ok(ask.args.includes('--safe-mode') && !ask.args.includes('--mcp-config'));
  assert.ok(!ask.envNames.includes(READER_TICKET_VARIABLE));
  await b.live.claude.check();
  assert.equal(b.live.claude.gate.status().callsUsed, 2);
  await b.close();
  x.store.close();
  x.db.close();
});

test('IN-59 a ledger that cannot be written when the program starts gives it nothing', { skip: SKIP }, async () => {
  const x = await world('nostart', { steps: [READ] });
  x.db.exec("CREATE TRIGGER fails BEFORE UPDATE OF launched_at ON investigations BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  const r = await (await x.start()).done;
  assert.deepEqual([r.outcome, r.reason], ['withheld', 'ledger-failed']);
  assert.ok(x.notes().every((n) => !(n.text ?? '').includes('OVEN')));
  assert.equal(get(x.db, r.id)!.launchedAt, null);
  await x.close();
});

const OTHER = { tool: 'read_lines', args: { path: 'README.md' } };
for (const [name, steps, reason, compatibility] of [
  ['result-replaced', [{ ...READ, reportedResult: 'x'.repeat(5000) }], 'result-differs', []],
  ['result-shortened', [{ ...READ, shorten: 60 }], 'result-shorter', ['reported-results-shorter']],
  ['result-empty', [{ ...READ, reportedResult: '' }], 'result-shorter', ['reported-results-shorter']],
  ['result-not-text', [{ ...READ, reportedResult: [{ type: 'image', source: {} }] }], 'result-not-reported', []],
  ['result-missing', [{ ...READ, noResult: true }], 'tool-call-unanswered', []],
  ['one-of-three-wrong', [READ, { ...READ, reportedResult: 'x'.repeat(5000) }, OTHER], 'result-differs', []],
  ['repetition-with-one-shortened', [READ, READ, { ...READ, shorten: 10 }], 'result-shorter', ['reported-results-shorter']],
] as const) {
  test(`IN-61 ${name}: the answer is withheld (A-078-01)`, { skip: SKIP }, async () => {
    const x = await world(name, { steps });
    const r = await (await x.start()).done;
    assert.deepEqual([r.outcome, r.reason, r.answer], ['withheld', reason, null], r.evidence!);
    assert.deepEqual(evidence(r).compatibility, compatibility);
    assert.equal(x.calls(r.id).length, steps.length, 'the ledger is kept');
    await x.close();
  });
}

test('IN-61 repeated uses with their right results are answered', { skip: SKIP }, async () => {
  const x = await world('repeated', { steps: [READ, OTHER, READ, READ] });
  const r = await (await x.start()).done;
  assert.equal(r.outcome, 'answered', r.evidence!);
  await x.close();
});

for (const [name, steps] of [
  ['no-use', []],
  ['refused-only', [{ tool: 'read_lines', args: { path: 'no/such.file' } }, { tool: 'read_lines', args: { path: '../x' } }]],
  ['names-only', [{ tool: 'project_overview' }, { tool: 'find_files', args: { name: 'oven' } }, { tool: 'report_gap', args: { missing: 'x' } }, { tool: 'search_text', args: { text: 'no such text anywhere' } }]],
  ['not-confirmed', [READ, OTHER]],
] as const) {
  test(`IN-62 ${name}: an answer without project text that was given and confirmed is withheld (A-078-02)`, { skip: SKIP }, async () => {
    const x = await world(`empty-${name}`, { steps });
    if (name === 'not-confirmed') x.db.exec("CREATE TRIGGER fails BEFORE INSERT ON investigation_deliveries BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    const r = await (await x.start()).done;
    assert.deepEqual([r.outcome, r.reason, r.answer], ['withheld', 'no-project-text-given', null], r.evidence!);
    assert.deepEqual([evidence(r).compared.problem, evidence(r).contentGiven, x.calls(r.id).length], [null, 0, steps.length]);
    await x.close();
  });
}

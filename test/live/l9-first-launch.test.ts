/** Live suite, part 9 (Assignment 013C): Grok's first question on the PC: its new folder entries, outcome and findings, stages and evidence, and the read-only report. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { AttemptEvidence } from '../../src/app/providers/contract.ts';
import { store } from '../../src/app/store.ts';
import { GROK_CHECKED } from '../../src/live/grok-home-entries.ts';
import { classifyHomeEntry, homeConfigProblem, homeConfigText } from '../../src/live/home-config.ts';
import { LIVE_PROVIDERS } from '../../src/live/profile.ts';
import { errorSigns, outputShape } from '../../src/m0/output-signs.ts';
import { runView } from '../../src/server/views.ts';
import { grokEvidence } from '../../tools/grok-evidence/run.ts';
import { lineTime, logText, mask, VOCABULARY } from '../../tools/grok-evidence/masking.ts';
import { buildHomes, REPO_ROOT, snapshotTree, tempDir } from '../readiness/helpers.ts';
import { appOn, askLive, type Bench, CODEX_AUTHORIZED, GROK_AUTHORIZED, liveWorld, type LiveWorld, outcome, SKIP, startLive } from './support.ts';

const ALL = { hooks: { codexAuthorization: CODEX_AUTHORIZED, grokAuthorization: GROK_AUTHORIZED } };
const THREE = { codex: 'home', grok: 'parts' } as const;
const DB = `SQLite format 3\0${'x'.repeat(200)}`;
const ID = '01234567-89ab-5cde-8f01-23456789abcd';
const MANIFEST = { version: 1, skills: { goal: { lastSyncedAt: 1 }, loop: { lastSyncedAt: 2 } }, lastInventoryAt: 3 };

const put = (home: string, rel: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
  fs.writeFileSync(path.join(home, rel), text);
};
/** The five entries as Grok 2.0.25 leaves them. */
function firstUse(home: string): void {
  put(home, 'agent_id', ID);
  put(home, 'worktrees.db', DB);
  put(home, 'ai-tracking/ai-code-tracking.db', DB);
  put(home, 'installed-plugins/registry.lock', '');
  put(home, 'managed-skills/goal/SKILL.md', '# goal');
  put(home, 'managed-skills/loop/SKILL.md', '# loop');
  put(home, 'managed-skills/loop/references/more.md', '# more');
  put(home, 'managed-skills/.sync-manifest.json', JSON.stringify(MANIFEST, null, 2));
}
const newHome = (name: string): string => path.join(buildHomes(tempDir(`live-${name}`), ['grok']), 'grok');
const until = async (f: () => boolean, ms = 8000): Promise<void> => {
  for (const t = Date.now(); !f(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() - t > ms) throw new Error('timed out waiting');
};
const events = (b: Bench, runId: string, type: string) => store.events(b.db, runId).filter((e) => e.type === type).map((e) => JSON.parse(e.data) as Record<string, unknown>);
const evidence = (b: Bench, runId: string): AttemptEvidence => {
  const all = events(b, runId, 'attempt_evidence');
  assert.equal(all.length, 1, 'one evidence record per attempt');
  return all[0] as unknown as AttemptEvidence;
};

test('LV-93 the five new Grok entries pass in their reviewed form, one by one and together; no database, identifier or text is reported (A-056-02)', () => {
  const home = newHome('first-use');
  assert.equal(homeConfigProblem(home, 'grok').problem, null);
  firstUse(home);
  assert.deepEqual(homeConfigProblem(home, 'grok'), { problem: null, providerManaged: 5 });
  for (const f of ['worktrees.db-wal', 'worktrees.db-shm', 'worktrees.db-journal', 'ai-tracking/ai-code-tracking.db-journal', 'ai-tracking/ai-code-tracking.db-wal']) put(home, f, 'x');
  put(home, 'installed-plugins/registry.json', JSON.stringify({ version: 1, repos: {} }, null, 2));
  assert.equal(homeConfigProblem(home, 'grok').problem, null, 'helper files a stopped program leaves behind, and an empty plugin list');
  for (const n of ['agent_id', 'worktrees.db', 'ai-tracking', 'installed-plugins', 'managed-skills']) {
    fs.rmSync(path.join(home, n), { recursive: true });
    assert.equal(homeConfigProblem(home, 'grok').problem, null, `${n} is not required`);
  }
  for (const p of ['claude', 'codex'] as const) for (const n of GROK_CHECKED.keys()) assert.notEqual(classifyHomeEntry(n, p), 'provider-managed', `${n} is a rule for Grok only`);
});

test('LV-94 every other content, type, link or name in the new entries is refused', () => {
  const U = 'home-entry-unexpected';
  const C = 'home-configuration-added';
  const big = 'x'.repeat(300 * 1024);
  const cases: [string, string, (home: string) => void][] = [
    ['identifier of another form', U, (h) => put(h, 'agent_id', 'not-an-identifier-but-36-characters-')],
    ['identifier and more', U, (h) => put(h, 'agent_id', `${ID}\n`)],
    ['identifier as a folder', U, (h) => { fs.unlinkSync(path.join(h, 'agent_id')); fs.mkdirSync(path.join(h, 'agent_id')); }],
    ['not a database', U, (h) => put(h, 'worktrees.db', '#!/bin/sh')],
    ['database helper as a folder', U, (h) => fs.mkdirSync(path.join(h, 'worktrees.db-wal'))],
    ['second file beside the tracking database', U, (h) => put(h, 'ai-tracking/hooks.json', '{}')],
    ['tracking database without its mark', U, (h) => put(h, 'ai-tracking/ai-code-tracking.db', 'text')],
    ['folder in the tracking folder', U, (h) => fs.mkdirSync(path.join(h, 'ai-tracking', 'x'))],
    ['an installed plugin', C, (h) => put(h, 'installed-plugins/tool-0a1b2c3d/plugin.json', '{}')],
    ['a listed plugin', C, (h) => put(h, 'installed-plugins/registry.json', '{"version":1,"repos":{"x":{}}}')],
    ['a plugin list with another field', C, (h) => put(h, 'installed-plugins/registry.json', '{"version":1,"repos":{},"hooks":[]}')],
    ['a broken plugin list', C, (h) => put(h, 'installed-plugins/registry.json', '{')],
    ['a plugin list of another type', C, (h) => put(h, 'installed-plugins/registry.json', '{"version":1,"repos":[]}')],
    ['a lock with content', C, (h) => put(h, 'installed-plugins/registry.lock', 'x')],
    ['another file beside the plugin list', C, (h) => put(h, 'installed-plugins/hooks.json', '')],
    ['a third skill', C, (h) => put(h, 'managed-skills/deploy/SKILL.md', '#')],
    ['a skill file at the top', C, (h) => put(h, 'managed-skills/SKILL.md', '#')],
    ['a script in a skill', C, (h) => put(h, 'managed-skills/goal/run.ps1', 'x')],
    ['a script that looks like text', C, (h) => put(h, 'managed-skills/goal/run.md.exe', 'x')],
    ['a hidden file in a skill', C, (h) => put(h, 'managed-skills/goal/.md', 'x')],
    ['settings in a skill', C, (h) => put(h, 'managed-skills/goal/hooks/hooks.json', '{}')],
    ['a very large skill text', C, (h) => put(h, 'managed-skills/goal/SKILL.md', big)],
    ['folders in folders', C, (h) => put(h, 'managed-skills/goal/a/b/c/d.md', 'x')],
    ['very many texts', C, (h) => { for (let i = 0; i < 41; i++) put(h, `managed-skills/goal/n${i}.md`, 'x'); }],
    ['a skill list that names another skill', C, (h) => put(h, 'managed-skills/.sync-manifest.json', JSON.stringify({ ...MANIFEST, skills: { deploy: { lastSyncedAt: 1 } } }))],
    ['a skill list with another field', C, (h) => put(h, 'managed-skills/.sync-manifest.json', JSON.stringify({ ...MANIFEST, run: 'x' }))],
    ['a skill list with more about a skill', C, (h) => put(h, 'managed-skills/.sync-manifest.json', JSON.stringify({ ...MANIFEST, skills: { goal: { lastSyncedAt: 1, command: 'x' } } }))],
    ['a broken skill list', C, (h) => put(h, 'managed-skills/.sync-manifest.json', 'x')],
    ['a skill as a link', C, (h) => { fs.rmSync(path.join(h, 'managed-skills', 'goal'), { recursive: true }); fs.symlinkSync(path.join(h, 'managed-skills', 'loop'), path.join(h, 'managed-skills', 'goal')); }],
    ['a skill text with a second name', C, (h) => fs.linkSync(path.join(h, 'managed-skills', 'goal', 'SKILL.md'), path.join(path.dirname(h), 'second'))],
    ['other spelling: plugins', C, (h) => fs.renameSync(path.join(h, 'installed-plugins'), path.join(h, 'Installed-Plugins'))],
    ['other spelling: skills', C, (h) => fs.renameSync(path.join(h, 'managed-skills'), path.join(h, 'Managed-Skills'))],
    ['other spelling: identifier', 'home-unknown-entry', (h) => fs.renameSync(path.join(h, 'agent_id'), path.join(h, 'Agent_Id'))],
    ['a neighbour of the database', 'home-unknown-entry', (h) => put(h, 'worktrees.db.bak', DB)],
    ['the folder of working copies', 'home-unknown-entry', (h) => fs.mkdirSync(path.join(h, 'worktrees'))],
    ['ordinary skills', C, (h) => put(h, 'skills/x/SKILL.md', '#')],
    ['ordinary plugins', C, (h) => fs.mkdirSync(path.join(h, 'plugins'))],
    ['hooks', C, (h) => fs.mkdirSync(path.join(h, 'hooks'))],
  ];
  for (const n of ['agent_id', 'worktrees.db', 'ai-tracking', 'installed-plugins', 'managed-skills']) {
    const p = n === 'installed-plugins' || n === 'managed-skills' ? C : U;
    cases.push([`${n} as a link`, p, (h) => { const aside = path.join(path.dirname(h), 'aside'); fs.renameSync(path.join(h, n), aside); fs.symlinkSync(aside, path.join(h, n)); }]);
    if (n.includes('-')) cases.push([`${n} as a file`, p, (h) => { fs.rmSync(path.join(h, n), { recursive: true }); fs.writeFileSync(path.join(h, n), ''); }]);
    else cases.push([`${n} with a second name`, p, (h) => fs.linkSync(path.join(h, n), path.join(path.dirname(h), 'second'))]);
  }
  for (const [what, want, change] of cases) {
    const home = newHome('first-bad');
    firstUse(home);
    change(home);
    const { problem } = homeConfigProblem(home, 'grok');
    assert.equal(problem, want, what);
    assert.doesNotMatch(homeConfigText(problem!, 'grok'), /[\\/]|agent_id|\.db|skills|plugins/, 'the message names no entry');
  }
});

test('LV-95 the first question creates the known entries: the answer is accepted, the next check and question still pass, and Claude and Codex are not affected', { skip: SKIP }, async () => {
  const w = await liveWorld('first-use', THREE);
  w.plan.scenario = 'first-use';
  const b = appOn(w, ALL);
  for (let i = 0; i < 2; i++) {
    const r = await askLive(b, undefined, 'grok');
    assert.equal(r.run.status, 'completed', String(r.attempt.ineligible_reason));
    const e = evidence(b, r.run.id);
    assert.deepEqual([e.primary, e.findings, e.terminalEventSeen, e.events], ['answered', [], true, { system: 1, assistant: 1, result: 1 }]);
  }
  w.plan.scenario = 'success';
  for (const p of ['claude', 'codex'] as const) assert.equal((await askLive(b, undefined, p)).run.status, 'completed');
  assert.deepEqual(LIVE_PROVIDERS.map((p) => b.live[p].view().callsUsed), [1, 1, 2]);
  await b.close();
});

for (const provider of LIVE_PROVIDERS) {
  test(`LV-96 ${provider}: a timeout stays a timeout when its folder also changed; both are recorded, the call counts and nothing is accepted (A-056-03)`, { skip: SKIP }, async () => {
    const w = await liveWorld(`both-${provider}`, THREE);
    w.plan.scenario = 'hang';
    const b = appOn(w, { ...ALL, policy: { providerTimeoutMs: 3_000 } }); // long enough to hand over the question on a busy computer
    await b.live[provider].check();
    Object.assign(b.plan, { provider });
    const s = startLive(b, 'q', { provider });
    assert.ok(s.ok);
    await until(() => w.launches().length === 1);
    fs.mkdirSync(path.join({ claude: w.home, codex: w.codexHome, grok: w.grokHome }[provider], 'hooks')); // while the program runs
    await b.coord.quiesce();
    const r = outcome(b, s.runId!);
    const reason = String(r.attempt.ineligible_reason);
    assert.deepEqual([r.attempt.outcome, r.attempt.eligible, r.attempt.reply_text, r.run.status, r.replies.length], ['timed_out', 0, null, 'incomplete', 0]);
    assert.match(reason, /did not finish within 3 seconds and was stopped\. Its provider folder also changed during the attempt: .* No answer was accepted\.$/);
    assert.doesNotMatch(reason, /[\\/]|hooks|containment|empty reply/);
    const integrity = JSON.parse(r.attempt.integrity_json!) as Record<string, unknown>;
    assert.deepEqual([integrity.containment, integrity.processTree, integrity.unresolvedWork], ['job-object-contained', 'terminated', false], 'what the launcher proved is kept');
    const e = evidence(b, r.run.id);
    assert.deepEqual([e.primary, e.findings.map((f) => f.code), e.outputBytes, e.endedByItself, e.processesSettled, e.workFolderRemoved], ['timeout-without-any-output', ['home-configuration-added'], 0, false, true, true]);
    assert.ok(e.questionHandedOverMs !== null && e.endedMs! >= 2_900, 'the question was handed over and the input closed');
    assert.equal(b.live[provider].view().callsUsed, 1);
    await b.live[provider].check();
    assert.equal(b.live[provider].view().ready, false, 'the change still blocks the next question');
    await b.close();
  });
}

test('LV-97 Stop wins over a folder change; the change is still recorded once the program has ended', { skip: SKIP }, async () => {
  const w = await liveWorld('stop-change', { grok: 'parts' });
  Object.assign(w.plan, { provider: 'grok', scenario: 'adds-configuration-hang' });
  const b = appOn(w, ALL);
  await b.live.grok.check();
  const s = startLive(b, 'q', { provider: 'grok' });
  await until(() => fs.existsSync(path.join(w.grokHome, 'skills')));
  assert.ok(b.coord.execute({ kind: 'stop-run', actor: 'human', runId: s.runId! }).ok);
  await b.coord.quiesce();
  const r = outcome(b, s.runId!);
  assert.deepEqual([r.run.status, r.attempt.outcome, r.replies.length, r.attempt.adapter_settled], ['cancelled', 'cancelled', 0, 1]);
  const e = evidence(b, r.run.id);
  assert.deepEqual([e.primary, e.findings.map((f) => f.code)], ['stopped', ['home-configuration-added']]);
  assert.deepEqual(runView(b.db, r.run).attempts[0]!.evidence!.findings.map((f) => f.code), ['home-configuration-added'], 'the browser sees it');
  assert.equal(events(b, r.run.id, 'attempt_stage').at(-1)!.stage, 'ending', 'steps are reported after Stop too');
  await b.close();
});

for (const [scenario, primary, more] of [
  ['first-use-hang', 'timeout-without-any-output', { findings: [], terminalEventSeen: false, errorSigns: [] }],
  ['partial-hang', 'timeout-after-start-lines-only', { events: { system: 1 }, terminalEventSeen: false, answerText: 'none' }],
  ['reasoning-hang', 'timeout-before-any-answer-text', { events: { system: 1, assistant: 1 }, answerText: 'none' }],
  ['cut-off-hang', 'timeout-during-the-answer', { events: { system: 1, 'not-json': 1 }, answerText: 'started' }],
  ['answer-hang', 'timeout-after-the-answer-text', { events: { system: 1, assistant: 1 }, terminalEventSeen: false, answerText: 'printed' }],
  ['final-hang', 'timeout-after-the-final-line', { events: { system: 1, assistant: 1, result: 1 }, terminalEventSeen: true }],
  ['asks-hang', 'timeout-asking-for-input', { outputBytes: 0, errorSigns: ['asks-for-input'] }],
] as const) {
  test(`LV-98 Grok ${scenario}: the record says "${primary}" and keeps no text`, { skip: SKIP }, async () => {
    const w = await liveWorld(`stage-${scenario}`, { grok: 'parts' });
    w.plan.scenario = scenario;
    const b = appOn(w, { ...ALL, policy: { providerTimeoutMs: 700 } });
    const r = await askLive(b, undefined, 'grok');
    assert.deepEqual([r.attempt.outcome, r.attempt.reply_text, r.replies.length], ['timed_out', null, 0], 'a complete answer from a program that never ended is not taken either');
    const e = evidence(b, r.run.id);
    assert.equal(e.primary, primary);
    for (const [k, v] of Object.entries(more)) assert.deepEqual(e[k as keyof AttemptEvidence], v, k);
    assert.doesNotMatch(JSON.stringify(store.events(b.db, r.run.id)), /SECRET-STDERR|SYNTHETIC GROK ANSWER|Press Enter/);
    await b.close();
  });
}

test('LV-99 the real steps are recorded in order and once; a refused start ends at the first one; simulated discussions report none', { skip: SKIP }, async () => {
  const w = await liveWorld('steps', { grok: 'parts' });
  const b = appOn(w, ALL);
  const ok = await askLive(b, undefined, 'grok');
  assert.deepEqual(events(b, ok.run.id, 'attempt_stage').map((e) => e.stage), ['checking', 'preparing', 'starting', 'waiting', 'ending']);
  assert.deepEqual(runView(b.db, ok.run).attempts[0]!.stages.map((x) => x.stage), ['checking', 'preparing', 'starting', 'waiting', 'ending']);
  await b.live.grok.check();
  const s = startLive(b, 'q', { provider: 'grok' });
  fs.mkdirSync(path.join(w.grokHome, 'hooks')); // between the check and the launch
  await b.coord.quiesce();
  const r = outcome(b, s.runId!);
  assert.equal(r.attempt.outcome, 'unavailable');
  assert.deepEqual(events(b, r.run.id, 'attempt_stage').map((e) => e.stage), ['checking']);
  assert.equal(b.live.grok.view().callsUsed, 1, 'nothing was started, so nothing was used');
  const sim = b.coord.execute({ kind: 'start-run', actor: 'human', requestId: 'simulated-request-1', channelId: b.channelId, mode: 'ask', provider: 'grok', question: 'q', contextMessageIds: [] });
  assert.ok(sim.ok);
  await b.coord.quiesce();
  assert.deepEqual([events(b, sim.runId!, 'attempt_stage'), events(b, sim.runId!, 'attempt_evidence')], [[], []]);
  assert.deepEqual(runView(b.db, store.run(b.db, sim.runId!)!).attempts[0]!.evidence, null);
  await b.close();
});

test('LV-100 a background process that stays after the answer is ended with the attempt; the answer counts', { skip: SKIP }, async () => {
  const w = await liveWorld('helper-stays', { grok: 'parts' });
  w.plan.scenario = 'helper-stays';
  const b = appOn(w, ALL);
  const r = await askLive(b, undefined, 'grok');
  assert.equal(r.run.status, 'completed', String(r.attempt.ineligible_reason));
  assert.equal(evidence(b, r.run.id).processesSettled, true);
  await b.close();
});

test('LV-101 processes that cannot be accounted for are a finding beside the timeout, not instead of it', { skip: SKIP }, async () => {
  const w = await liveWorld('both-unresolved', { grok: 'parts', launcherMode: 'skip-terminate' });
  w.plan.scenario = 'hang';
  const b = appOn(w, { ...ALL, policy: { providerTimeoutMs: 500 } });
  const r = await askLive(b, undefined, 'grok');
  assert.equal(r.attempt.outcome, 'timed_out');
  const e = evidence(b, r.run.id);
  assert.ok(e.findings.some((f) => f.code === 'processes-not-settled'));
  assert.equal(e.processesSettled, false);
  assert.notEqual((JSON.parse(r.attempt.integrity_json!) as { containment: string }).containment, 'job-object-contained', 'never claimed without proof');
  await b.close();
});

test('LV-102 output is described by fixed codes only', () => {
  assert.deepEqual(outputShape('{"type":"system"}\n{"type":"SECRET"}\nplain SECRET\n{"type":"result","x":"SECRET"}\n'), { events: { system: 1, other: 1, 'not-json': 1, result: 1 }, terminalEventSeen: true, answerText: 'none' });
  assert.deepEqual(outputShape(''), { events: {}, terminalEventSeen: false, answerText: 'none' });
  assert.deepEqual(errorSigns('SECRET http/2 stream reset; retrying in 3s'), ['stream', 'retry']);
  assert.deepEqual(errorSigns('Not signed in'), ['asks-for-sign-in']);
  assert.deepEqual(errorSigns('hello'), []);
});

/** A PC after the first question: journal, folder and log files, all synthetic. */
function pc(): { env: Record<string, string>; home: string; base: string } {
  const base = tempDir('live-evidence');
  const env = { USERPROFILE: path.join(base, 'user'), LOCALAPPDATA: path.join(base, 'local'), HTTPS_PROXY: 'http://SECRET-PROXY:1' };
  const home = path.join(env.LOCALAPPDATA, 'Boardroom', 'providers', 'grok');
  fs.mkdirSync(path.dirname(home), { recursive: true });
  fs.cpSync(newHome('evidence'), home, { recursive: true });
  const start = Date.now() - 120_000;
  const filetime = String(BigInt(start + 11_644_473_600_000) * 10_000n);
  const line = (o: object): string => `${JSON.stringify(o)}\n`;
  put(env.LOCALAPPDATA, 'Boardroom/state/attempts.jsonl', [
    { e: 'run', runId: 'r1', attemptBudget: 1 }, { e: 'reserve', attemptId: 'a1', runId: 'r1', turnKey: 't', at: '2026-12-27T10:00:00.000Z' }, { e: 'dispatch', attemptId: 'a1' }, { e: 'close', attemptId: 'a1', outcome: 'success' },
    { e: 'run', runId: 'r3', attemptBudget: 1, provider: 'grok' }, { e: 'reserve', attemptId: 'a3', runId: 'r3', turnKey: 't', at: new Date(start - 3000).toISOString() }, { e: 'dispatch', attemptId: 'a3' }, { e: 'spawn', attemptId: 'a3', pid: 4711, posixGroup: false },
    { e: 'containment', attemptId: 'a3', mode: 'windows-job', providerPid: 4712, providerCreated: filetime }, { e: 'close', attemptId: 'a3', outcome: 'timed_out' },
  ].map(line).join(''));
  firstUse(home);
  put(home, 'installed-plugins/SECRET-PLUGIN/x', 'SECRET');
  put(home, 'auth.json', 'SECRET-TOKEN');
  put(home, 'sessions/SECRET-FOLDER/abc/updates.jsonl', 'SECRET-CONVERSATION error timeout');
  const t = (s: number): string => new Date(start + s * 1000).toISOString();
  put(home, 'agent-host/run-1/daemon.log', [
    `${t(1)} [managed-skills] synced 2 skills; goal ready`,
    `${t(3)} [rpc] RunSSE failed: ConnectError: [unavailable] stream reset by eric@example.com ECONNRESET 10.1.2.3 at C:\\Users\\Eric\\client`,
    `${t(8)} [rpc] RunSSE failed: ConnectError: [unavailable] stream reset by other@example.com ECONNRESET 10.9.9.9 at D:\\server`,
    `${t(8)} [rpc] PrivateClientName failed`,
    `${t(8)} open C:\\Work\\Main Client\\PrivateClientService\\server log failed: timeout`,
    `${t(8)} PrivateClientError in xai_grok_private_client: request failed, token sk-SECRET123 refused`,
    `${t(9)} [agent-messages] {"text":"SECRET-ANSWER error"}`,
    `${t(10)} nothing of interest SECRET`,
    `${t(2)} [AiConnectTransportHandler] transports rebuilt (init): none -> http1_sse, http1 reason client_disabled`,
    `2026-12-01T00:00:00.000Z error SECRET from an earlier day`,
  ].join('\n'));
  put(home, 'logs/unified.jsonl', `${JSON.stringify({ ts: t(5), lvl: 'warn', msg: 'waiting for the turn SECRET-NAME', ctx: { title: 'client session', error: 'HTTP/2 stream reset' }, prompt: 'SECRET-QUESTION 713' })}\n`);
  put(home, 'logs/session-messages.jsonl', 'SECRET error error');
  return { env, home, base };
}

test('LV-103 grok:evidence: one read-only report; it opens no sign-in, conversation, setting or database and shows no private word', (t) => {
  const w = pc();
  const before = snapshotTree(w.base);
  const opened: string[] = [];
  for (const m of ['readFileSync', 'openSync'] as const) {
    const original = fs[m] as (...a: unknown[]) => unknown;
    t.mock.method(fs, m, (...a: unknown[]) => (opened.push(path.basename(String(a[0]))), original(...a)));
  }
  const r = grokEvidence({ env: w.env });
  t.mock.restoreAll();
  const text = r.lines.join('\n');
  assert.equal(r.code, 0);
  for (const n of ['auth.json', 'updates.jsonl', 'session-messages.jsonl']) assert.ok(!opened.includes(n), n);
  assert.doesNotMatch(text, /SECRET|Private|private_|title|client|example|Eric|10\.1|4711|4712|01234567|live-evidence|[A-Z]:\\|\/tmp|713/);
  assert.match(text, /outcome timed_out; steps reserve, dispatch, spawn, containment, close/);
  assert.match(text, /live calls used: Claude 1, Codex 0, Grok 1/);
  assert.match(text, /count from the start of the Grok process/);
  assert.match(text, /installed-plugins: folder; .*home-configuration-added/);
  assert.match(text, /registry\.lock: 0 bytes/);
  assert.match(text, /and 2 more with other names/);
  assert.match(text, /managed-skills: folder; .*reviewed form/);
  assert.match(text, /1 file\(s\), \d+ bytes; first written/);
  assert.match(text, /1x \+1\.0s \[managed-skills\]/);
  assert.match(text, /2x \+3\.0s to \+8\.0s \[rpc\] RunSSE failed ConnectError unavailable stream reset by … ECONNRESET … \{network, stream, service\}/);
  assert.match(text, /1x \+5\.0s warn … waiting for the turn … http\/2 stream reset \{stream\}/);
  assert.match(text, /1x \+8\.0s \[rpc\] … failed\n/);
  assert.match(text, /1x \+8\.0s … \{time\}/, 'a line with a path keeps its category only');
  assert.match(text, /HTTPS_PROXY/);
  assert.match(text, /by kind: .*network 2x \(\+3\.0s to \+8\.0s\)/);
  assert.match(text, /6\. CONNECTION[^\n]*\n   1x \+2\.0s prepared for HTTP\/1\.1 \(event stream\), as requested by this computer\n7\./);
  assert.match(text, /^SOURCE [0-9a-f]{16}$/m);
  assert.match(text, /RESULT: REPORT COMPLETE/);
  assert.deepEqual(snapshotTree(w.base), before, 'nothing was changed');
  assert.equal(grokEvidence({ env: {} }).code, 3);
  assert.equal(grokEvidence({ env: { USERPROFILE: w.base, LOCALAPPDATA: w.base } }).code, 3);
});

test('LV-104 grok:evidence can only read; log words come from a fixed list', () => {
  const dir = path.join(REPO_ROOT, 'tools', 'grok-evidence');
  const source = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.deepEqual([...new Set([...source.matchAll(/\bfs\.([a-z]\w+)/g)].map((m) => m[1]))].sort(), ['closeSync', 'lstatSync', 'openSync', 'readFileSync', 'readSync', 'readdirSync']);
  assert.deepEqual([...new Set([...source.matchAll(/openSync\([^)]*\)/g)].map((m) => m[0]))], ["openSync(file, 'r')"]);
  assert.doesNotMatch(source, /child_process|node:net|node:http|fetch\(|spawn\(/);
  assert.equal(lineTime('2026-12-28T10:00:00.123456Z x'), Date.parse('2026-12-28T10:00:00.123Z'));
  assert.equal(lineTime('no time'), null);
});

const said = (line: string): string => mask(logText(line)) ?? '';

test('LV-105 grok:evidence shows no unknown method, module, service, error name, path part or credential (A-057-01)', () => {
  assert.equal(mask('[rpc] PrivateClientName failed'), 'rpc … failed');
  for (const line of [
    'open C:\\Work\\PrivateClientService\\server.log failed', 'open C:\\Main Client\\PrivateClientService\\session store failed', '/srv/PrivateClientService/client session failed',
    'file:///srv/PrivateClientService/x closed', 'GET https://PrivateClientService.example/server?token=client failed with 503', '\\\\PrivateClientService\\client stream closed',
    'xai_grok_private_client: request failed', 'xai_agent_private: connection closed', 'PrivateClientError: failed to connect', 'PrivateClientTimeout PrivateClientException closed stream',
    'EPRIVATECLIENT ERR_PRIVATE_CLIENT NGHTTP2_PRIVATE CERT_PRIVATE request failed', 'aiserver.v1.PrivateClientService/PrivateMethod failed: timeout', '[rpc] privateClientName failed the request',
    'authorization: Bearer sk-ant-PRIVATE0123456789 refused', 'token=xai-PRIVATE0123456789 expired session', 'api_key="PRIVATE client session" rejected request', 'eyJPRIVATE.eyJPRIVATE.PRIVATE token refused',
    'session private-client-session closed', 'title "client session plan" failed request', "name 'client session plan' failed request", 'title "client session plan', 'private@client.example request refused', 'Pr\u00edvate stream-client server_client closed connection',
    '{"msg":"request failed","ctx":{"title":"client session plan","PrivateClientName":"client session","error":"PrivateClientService closed"}}', '{"msg":"client session plan',
  ]) {
    const shown = said(line);
    assert.doesNotMatch(shown, /private|pr\u00edvate|sk-|xai|eyJ|example|plan|main|store|\bclient\b|[\\/@=_](?!\d)/i, `${line} gave ${shown}`);
  }
  // Every shown word is a complete entry of the fixed list; a listed word with anything added to it is not shown.
  for (const w of VOCABULARY) {
    assert.equal(mask(`request ${w} failed`)!.split(' {')[0], `request ${w} failed`);
    for (const x of [`Private${w}`, `${w}Private`, `${w}-7f3a`, `${w}.private`, `${w}_x`]) {
      const shown = (mask(`request ${x} failed`, 1) ?? '').split(' {')[0];
      assert.equal(shown, w.includes('/') ? 'request …' : 'request … failed', x);
    }
  }
  assert.equal(mask('REQUEST FAILED'), 'request failed', 'the spelling of the list, not of the line');
  assert.equal(mask('Eric Mustermann asked 713'), null);
  assert.equal(mask('stream closed for Eric with 429 after 713 ms'), 'stream closed for … with 429 after … {limit, stream}');
  assert.equal(mask('x'.repeat(5000)), null);
});

test('LV-106 grok:evidence keeps the known signals', () => {
  for (const [line, want] of [
    ['[rpc] GetManagedSkills failed: ConnectError: [unauthenticated] not signed in (401)', 'rpc GetManagedSkills failed ConnectError unauthenticated not signed in 401 {asks-for-sign-in}'],
    ['connect ECONNREFUSED 10.1.2.3:443', 'connect ECONNREFUSED … {network}'],
    ['ConnectError: [deadline_exceeded] request timed out', 'ConnectError … request timed out {time}'],
    ['[agent-host-daemon] privacy mode unavailable, retrying: fetch failed', 'agent-host-daemon privacy mode unavailable retrying fetch failed {retry, service}'],
    ['stream closed with error code NGHTTP2_REFUSED_STREAM', 'stream closed with error code NGHTTP2_REFUSED_STREAM {stream}'],
    ['ERR_HTTP2_GOAWAY_SESSION: session closed', 'ERR_HTTP2_GOAWAY_SESSION session closed {stream}'],
    ['GatewayRateLimitedError: too many requests, status 429', 'GatewayRateLimitedError too … requests status 429 {limit}'],
    ['server error: 503 unavailable, retry 2/5 waiting', 'server error 503 unavailable retry … waiting {retry, service}'],
    ['{"ts":"2026-12-28T10:00:00Z","lvl":"warn","msg":"daemon call retried","ctx":{"code":"ECONNRESET","status":502}}', 'warn … daemon call retried … ECONNRESET … 502 {network, service}'],
    ['UNABLE_TO_VERIFY_LEAF_SIGNATURE tls handshake failed', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE tls handshake failed {network}'],
  ] as const) assert.equal(said(line), want);
  // A path hides the rest of the line, but not the kind of trouble.
  assert.match(said('request to C:\\Work\\x failed: ETIMEDOUT, retrying'), /^request to … \{network, time, retry\}$/);
});

test('LV-107 grok:evidence shows only Boardroom\'s own codes from the attempt record', () => {
  const w = pc();
  const file = path.join(w.env.LOCALAPPDATA!, 'Boardroom', 'state', 'attempts.jsonl');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"outcome":"timed_out"', '"outcome":"private_client"') + '{"e":"private-client","attemptId":"a3"}\n');
  const text = grokEvidence({ env: w.env }).lines.join('\n');
  assert.doesNotMatch(text, /private/i);
  assert.match(text, /outcome other; steps reserve, dispatch, spawn, containment, close, other/);
});

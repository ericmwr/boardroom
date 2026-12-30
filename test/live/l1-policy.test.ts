/** Live suite, part 1 (Assignment 011A): authorizations, policy, arguments, dedicated-home rules, output rules. Pure or read-only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { claudeArguments, isPinnedModel, LIVE_SYSTEM_PROMPT, modelProblem } from '../../src/live/arguments.ts';
import { classifyHomeEntry, homeConfigProblem } from '../../src/live/home-config.ts';
import { LIVE_AUTHORIZATION, livePolicies } from '../../src/live/policy.ts';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { classifyOutcome, parseClaude, parseClaudeLive, parseOutput } from '../../src/m0/output-parse.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { type HarnessContext, runAttempt } from '../../src/m0/spawn-attempt.ts';
import type { ApprovedProviderPolicy, LaunchSpec } from '../../src/m0/types.ts';
import { buildWindowsCommandLine, parseWindowsCommandLine } from '../../src/m0/windows-cmdline.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { fakeSpec } from '../m0a/helpers.ts';
import { buildHomes, REPO_ROOT, tempDir } from '../readiness/helpers.ts';

test('LV-01 the repository authorizes exactly what Eric approved in 011B, 014B and 016D-1B: 13 calls, one model, two Claude executables, an existing evidence record', () => {
  assert.deepEqual({ ...LIVE_AUTHORIZATION }, { callBudget: 13, nativeIsolationRecord: 'docs/reviews/M0B-prep/011B-windows-evidence-record.md, run 20261227T004030-649Z', signInConfirmed: true, model: 'claude-sonnet-4-6' });
  assert.deepEqual(APPROVED_EXECUTABLE_IDENTITIES.filter((a) => a.provider === 'claude'), [{ provider: 'claude', sha256: '345996B4BDBAE21D817F750FAE2F34CBF8D81224A5444C78136091D121BEB298'.toLowerCase(), publisher: 'Anthropic, PBC', version: '2.1.322.0', approvedIn: '011B' }, { provider: 'claude', sha256: '3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454', publisher: 'Anthropic, PBC', version: '2.1.358.0', approvedIn: '016D-1B', onlyWhenNamed: true }]);
  const [record, run] = LIVE_AUTHORIZATION.nativeIsolationRecord!.split(', run ');
  assert.ok(fs.readFileSync(path.join(REPO_ROOT, record!), 'utf8').includes(run!), 'the named record contains the named run');
  assert.equal(claudeArguments(LIVE_AUTHORIZATION.model!)[claudeArguments(LIVE_AUTHORIZATION.model!).indexOf('--model') + 1], 'claude-sonnet-4-6');
});

test('LV-02 each provider has its own time limit, bounded overall, without history; an option can only shorten it (014B)', () => {
  const limits = (requested?: number) => Object.values(livePolicies(requested)).map((p) => [p.providerTimeoutMs, p.overallTimeoutMs]);
  assert.deepEqual(Object.keys(livePolicies()), ['claude', 'codex', 'grok']);
  assert.deepEqual(limits(), [[120_000, 360_000], [120_000, 360_000], [300_000, 540_000]]);
  assert.ok(Object.values(livePolicies()).every((p) => !p.sharedHistoryAllowed));
  assert.deepEqual(limits(30_000), [[30_000, 270_000], [30_000, 270_000], [30_000, 270_000]]);
  assert.deepEqual(limits(200_000), [[120_000, 360_000], [120_000, 360_000], [200_000, 440_000]], 'a longer value never lengthens Claude or Codex');
  assert.deepEqual(limits(300_000), limits());
  for (const bad of [300_001, 4_999, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => livePolicies(bad), /live provider timeout/);
});

test('LV-03 the arguments are fixed, carry no question text and survive Windows quoting unchanged', () => {
  const a = claudeArguments('claude-test-model-1');
  const after = (flag: string): string | undefined => a[a.indexOf(flag) + 1];
  assert.equal(after('--tools'), '', 'every built-in tool is off');
  assert.equal(after('--disallowedTools'), 'mcp__*');
  assert.equal(after('--max-turns'), '1');
  assert.equal(after('--output-format'), 'json');
  assert.equal(after('--model'), 'claude-test-model-1');
  assert.equal(after('--system-prompt'), LIVE_SYSTEM_PROMPT);
  for (const f of ['--print', '--strict-mcp-config', '--disable-slash-commands', '--no-chrome', '--safe-mode', '--no-session-persistence']) assert.ok(a.includes(f), f);
  // --bare does not use the subscription sign-in; the others continue sessions, add models or widen permissions.
  for (const f of ['--bare', '--continue', '--resume', '--fallback-model', '--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', '--mcp-config', '--add-dir', '--plugin-dir', '--agents', '--verbose']) assert.ok(!a.includes(f), f);
  const settings = JSON.parse(after('--settings')!) as { forceLoginMethod: string; disableAllHooks: boolean; syncClaudeAiSkills: boolean; syncClaudeAiPlugins: boolean; env: Record<string, string> };
  assert.equal(settings.forceLoginMethod, 'claudeai', 'subscription sign-in only');
  assert.equal(settings.disableAllHooks, true);
  assert.equal(settings.syncClaudeAiSkills, false);
  assert.equal(settings.syncClaudeAiPlugins, false);
  assert.equal(settings.env.CLAUDE_CODE_MAX_RETRIES, '0');
  assert.ok(!Object.keys(settings.env).some((k) => /KEY|TOKEN|BASE_URL|BEDROCK|VERTEX/i.test(k)), 'no credential or endpoint');
  const line = ['C:\\x\\claude.exe', ...a];
  assert.deepEqual(parseWindowsCommandLine(buildWindowsCommandLine(line[0]!, a)), line);
});

test('LV-04 only the approved model name, or its dated form, counts as the approved model', () => {
  assert.ok(isPinnedModel('claude-test-model-1', 'claude-test-model-1'));
  assert.ok(!isPinnedModel('claude-other-model-9', 'claude-test-model-1'));
  assert.ok(!isPinnedModel('claude-test-model-10', 'claude-test-model-1'));
  assert.ok(isPinnedModel('claude-test-model-1-20260115', 'claude-test-model-1'));
  for (const other of ['claude-test-model-1[1m]', 'claude-test-model-1-20260115[1m]', 'claude-test-model-1-20261315', 'claude-test-model-1-2026011', 'claude-test-model-1-latest', 'Claude-Test-Model-1', 'us.claude-test-model-1', 'claude-test-model', '']) {
    assert.ok(!isPinnedModel(other, 'claude-test-model-1'), other);
  }
  // A dated approval names one release: neither another date nor the undated name is it.
  assert.ok(isPinnedModel('claude-test-model-1-20260115', 'claude-test-model-1-20260115'));
  for (const other of ['claude-test-model-1', 'claude-test-model-1-20260116', 'claude-test-model-1-20260115-20260115']) assert.ok(!isPinnedModel(other, 'claude-test-model-1-20260115'), other);
});

test('LV-36 every reported model must be the approved one, and there must be exactly one (A-050-01)', () => {
  const M = 'claude-test-model-1';
  assert.equal(modelProblem([M], M), null);
  assert.equal(modelProblem([`${M}-20260115`], M), null);
  assert.equal(modelProblem(undefined, M), 'model-not-reported');
  assert.equal(modelProblem([], M), 'model-not-reported');
  assert.equal(modelProblem(['claude-other-model-9'], M), 'model-not-approved');
  assert.equal(modelProblem([M, 'claude-other-model-9'], M), 'model-mixed');
  assert.equal(modelProblem([...Array.from({ length: 20 }, (_, i) => `${M}-202601${String(i + 10)}`), 'claude-other-model-9'], M), 'model-mixed', 'the last of many still counts');
  assert.equal(modelProblem([M, `${M}-20260115`], M), 'model-ambiguous');
});

const USAGE = { inputTokens: 3, outputTokens: 7 };
const LIVE = { type: 'result', subtype: 'success', is_error: false, result: 'x', num_turns: 1, stop_reason: 'end_turn', terminal_reason: 'completed', permission_denials: [], modelUsage: { 'claude-test-model-1': USAGE } };
const without = (k: keyof typeof LIVE): object => Object.fromEntries(Object.entries(LIVE).filter(([n]) => n !== k));
const live = (o: object | string): string => {
  const r = parseClaudeLive(typeof o === 'string' ? o : JSON.stringify(o));
  return r.kind === 'error' ? r.category : r.kind === 'invalid' ? r.note : r.kind;
};

test('LV-37 live output: missing, empty, malformed or contradictory model evidence is refused, never repaired (A-050-01)', () => {
  assert.deepEqual(parseClaudeLive(JSON.stringify(LIVE)), { kind: 'reply', text: 'x', models: ['claude-test-model-1'] });
  const usage = (modelUsage: unknown): string => live({ ...LIVE, modelUsage });
  assert.equal(live(without('modelUsage')), 'model-not-reported');
  assert.equal(usage({}), 'model-not-reported');
  for (const bad of [null, 'claude-test-model-1', ['claude-test-model-1'], 1, { '': USAGE }, { 'two words': USAGE }, { [`c${'x'.repeat(200)}`]: USAGE }, { 'claude-test-model-1': null }, { 'claude-test-model-1': {} }, { 'claude-test-model-1': { ...USAGE, outputTokens: 0 } }, { 'claude-test-model-1': { ...USAGE, outputTokens: '7' } }, { 'claude-test-model-1': { ...USAGE, inputTokens: -1 } }, { 'claude-test-model-1': USAGE, '<b>x</b>': USAGE }]) {
    assert.equal(usage(bad), 'model-evidence-malformed', JSON.stringify(bad));
  }
  const entry = (over: object): string => usage({ 'claude-test-model-1': { ...USAGE, ...over } });
  assert.equal(entry({ canonicalModel: 'claude-test-model-1', provider: 'firstParty', costBasis: 'list' }), 'reply');
  assert.equal(usage({ 'claude-test-model-1-20260115': { ...USAGE, canonicalModel: 'claude-test-model-1' } }), 'reply');
  for (const c of ['claude-other-model-9', '', null, 5]) assert.equal(entry({ canonicalModel: c }), 'model-evidence-contradictory', String(c));
  for (const p of ['bedrock', 'gateway', null]) assert.equal(entry({ provider: p }), 'model-provider-unexpected', String(p));
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`claude-model-${i}`, USAGE]));
  assert.equal((parseClaudeLive(JSON.stringify({ ...LIVE, modelUsage: many })) as { models: string[] }).models.length, 30, 'nothing is cut off before the decision');
  // JSON.parse would silently keep only the last of two entries.
  const text = JSON.stringify(LIVE);
  assert.equal(live(text.replace('"modelUsage":', '"modelUsage":{"claude-other-model-9":{"inputTokens":1,"outputTokens":1}},"modelUsage":')), 'duplicate-field');
  assert.equal(live(text.replace('"num_turns":1', '"num_turns":2,"num\\u005fturns" : 1')), 'duplicate-field');
  assert.equal(live({ ...LIVE, result: 'quotes " and \\ and {"a":1,"a":2} are only text' }), 'reply');
});

test('LV-38 live output: exactly one completed turn; anything missing or unexpected is refused (A-050-02)', () => {
  const v = (over: object): string => live({ ...LIVE, ...over });
  assert.equal(live(without('num_turns')), 'turn-count-missing');
  for (const n of ['1', null, 1.5, -1, true, [1]]) assert.equal(v({ num_turns: n }), 'turn-count-malformed', String(n));
  for (const n of [0, 2, 50]) assert.equal(v({ num_turns: n }), 'turn-count-not-one', String(n));
  assert.equal(live(without('stop_reason')), 'stop-reason-missing');
  assert.equal(v({ stop_reason: null }), 'stop-reason-missing');
  assert.equal(v({ stop_reason: 'max_tokens' }), 'answer-cut-off');
  assert.equal(v({ stop_reason: 'model_context_window_exceeded' }), 'answer-cut-off');
  assert.equal(v({ stop_reason: 'tool_use' }), 'tool-requested');
  for (const s of ['pause_turn', 'stop_sequence', 'something_new', '', 'END_TURN', 1]) assert.equal(v({ stop_reason: s }), 'stop-reason-unexpected', String(s));
  for (const s of [null, 1]) assert.equal(v({ terminal_reason: s }), 'end-reason-unexpected', String(s));
  assert.equal(live(without('terminal_reason')), 'reply', 'optional in the published format');
  assert.equal(live(without('permission_denials')), 'tool-evidence-missing');
  assert.equal(v({ permission_denials: [{ tool_name: 'Bash' }] }), 'tool-requested');
  assert.equal(v({ deferred_tool_use: { id: 'x', name: 'Bash', input: {} } }), 'tool-requested');
  for (const o of [{ earlier_results: [{}] }, { earlier_results: 'x' }, { queued_turn_count: 1 }, { result_index: 1 }]) assert.equal(v(o), 'more-than-one-result', JSON.stringify(o));
  assert.equal(v({ queued_turn_count: 0, result_index: 0, earlier_results: [], api_error_status: null }), 'reply');
  assert.equal(v({ api_error_status: 500 }), 'error-status-reported');
  assert.equal(live(without('subtype')), 'subtype-missing');
  assert.equal(live(without('result')), 'missing string result');
});

test('LV-39 live output keeps the known refusal and error classes; the historical rule is unchanged and cannot start a provider', () => {
  assert.equal(live({ ...LIVE, stop_reason: 'refusal' }), 'refusal');
  assert.equal(live({ ...without('modelUsage'), stop_reason: 'refusal' }), 'refusal', 'a refusal is never a reply, whatever else is missing');
  assert.equal(live({ ...LIVE, is_error: true, api_error_status: 401 }), 'login_required');
  assert.equal(live({ ...LIVE, is_error: true, api_error_status: 429, num_turns: 0 }), 'quota_reached');
  assert.equal(live({ ...LIVE, is_error: true, api_error_status: 529 }), 'provider_error');
  assert.equal(live({ ...LIVE, subtype: 'error_max_turns' }), 'provider_error');
  for (const t of ['max_turns', 'budget_exhausted', 'tool_deferred']) assert.equal(live({ ...LIVE, terminal_reason: t }), 'provider_error', t);
  assert.equal(live('Not logged in · Please run /login'), 'login_required');
  assert.equal(live(JSON.stringify(LIVE).slice(0, 60)), 'stdout is not a single JSON object');
  assert.equal(classifyOutcome({ parse: parseClaudeLive(JSON.stringify(LIVE)), exitCode: 0, externalSignal: null, stdoutTruncated: true, stdoutBytes: 9 }), 'invalid_output');

  const historical = '{"type":"result","subtype":"success","is_error":false,"result":"x"}';
  assert.deepEqual(parseOutput('claude', historical), { kind: 'reply', text: 'x' });
  assert.equal(parseOutput('claude-live', historical).kind, 'invalid');
});

test('LV-05 dedicated home: Claude Code\'s own files are accepted by name and never opened; anything else blocks', async (t) => {
  const home = path.join(buildHomes(tempDir('live-home'), ['claude']), 'claude');
  assert.deepEqual(homeConfigProblem(home), { problem: null, providerManaged: 0 });
  for (const f of ['.credentials.json', '.claude.json', '.claude.json.backup.1700000000000', 'history.jsonl']) fs.writeFileSync(path.join(home, f), 'SENTINEL');
  for (const d of ['projects', 'sessions']) fs.mkdirSync(path.join(home, d));
  const opened: string[] = [];
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (...a: Parameters<typeof fs.readFileSync>) => (opened.push(path.basename(String(a[0]))), read(...a)));
  assert.deepEqual(homeConfigProblem(home), { problem: null, providerManaged: 6 });
  assert.deepEqual(opened.sort(), ['boardroom-home.json', 'settings.json']);
  t.mock.restoreAll();

  for (const [name, problem] of [['CLAUDE.md', 'home-configuration-added'], ['settings.local.json', 'home-configuration-added'], ['agents', 'home-configuration-added'], ['Hooks', 'home-configuration-added'], ['something-new.json', 'home-unknown-entry']] as const) {
    fs.writeFileSync(path.join(home, name), '');
    assert.equal(homeConfigProblem(home).problem, problem, name);
    fs.unlinkSync(path.join(home, name));
  }
  fs.appendFileSync(path.join(home, 'settings.json'), '\n');
  assert.equal(homeConfigProblem(home).problem, 'home-configuration-changed');
  fs.unlinkSync(path.join(home, 'settings.json'));
  assert.equal(homeConfigProblem(home).problem, 'home-configuration-changed');
  assert.equal(homeConfigProblem(path.join(home, 'absent')).problem, 'home-not-listed');
  assert.equal(classifyHomeEntry('SETTINGS.JSON'), 'unknown', 'a differently spelled own file is not Boardroom\'s');
});

test('LV-06 output rules: only one completed answer without tool requests is a reply', () => {
  const ok = { type: 'result', subtype: 'success', is_error: false, result: 'x', num_turns: 1 };
  const kind = (o: object): string => {
    const r = parseClaude(JSON.stringify(o));
    return r.kind === 'error' ? r.category : r.kind;
  };
  assert.equal(kind(ok), 'reply');
  assert.equal(kind({ ...ok, num_turns: 2 }), 'invalid');
  assert.equal(kind({ ...ok, earlier_results: [{}] }), 'invalid');
  assert.equal(kind({ ...ok, permission_denials: [{}] }), 'invalid');
  assert.equal(kind({ ...ok, subtype: 'error_max_turns' }), 'provider_error');
  assert.equal(kind({ ...ok, is_error: true, api_error_status: 401 }), 'login_required');
  assert.equal(kind({ ...ok, is_error: true, api_error_status: 429 }), 'quota_reached');
  assert.equal(kind({ ...ok, is_error: true, result: 'Server is temporarily limiting requests (not your usage limit)' }), 'provider_error');
  assert.equal(parseClaude('Not logged in · Please run /login').kind, 'error');
  assert.equal(parseClaude('I am not logged in to anything, but here is an answer').kind, 'invalid');
});

/** Every import target of the TypeScript files directly in a folder. */
function importsOf(dir: string): [string, string][] {
  return fs.readdirSync(path.join(REPO_ROOT, dir)).filter((f) => f.endsWith('.ts'))
    .flatMap((f) => [...fs.readFileSync(path.join(REPO_ROOT, dir, f), 'utf8').matchAll(/(?:from|import)\s*\(?'([^']+)'/g)].map((m): [string, string] => [`${dir}/${f}`, m[1]!]));
}

test('LV-07 boundaries: src/live starts no process, opens no connection, supplies isolation, and is reached only from the application start', () => {
  for (const [f, m] of importsOf('src/live')) assert.doesNotMatch(m, /^node:(child_process|https?|http2|net|tls|dgram|dns|worker_threads|vm)$/, `${f}: ${m}`);
  for (const dir of ['src/app', 'src/app/providers', 'src/m0', 'src/readiness', 'src/workroot', 'src/attempts']) for (const [f, m] of importsOf(dir)) assert.doesNotMatch(m, /(^|\/)live\//, `${f}: ${m}`);
  const users = importsOf('src/server').filter(([, m]) => m.includes('/live/')).map(([f]) => f);
  assert.deepEqual([...new Set(users)], ['src/server/main.ts']);
  const adapter = fs.readFileSync(path.join(REPO_ROOT, 'src/live/adapter.ts'), 'utf8');
  assert.equal(adapter.match(/runAttempt\(/g)!.length, 1, 'one launch site');
  assert.match(adapter, /isolation: f\.isolation/);
  // The application's own start supplies none of the test-only parts.
  const main = fs.readFileSync(path.join(REPO_ROOT, 'src/server/main.ts'), 'utf8');
  assert.match(main, /createLiveService\(\{[^;]*recordedLaunches: \(provider\) => recordedLaunches\(db, provider\) \}\);/);
});

test('LV-08 the harness refuses a provider launch without isolation, without Windows containment, for another program or with other arguments', async () => {
  const w = { exe: path.join(tempDir('live-harness'), 'claude.exe') };
  fs.writeFileSync(w.exe, 'MZ fixture, never executed');
  const args = [...claudeArguments('claude-test-model-1')];
  const home = tempDir('live-harness-home');
  const base = fakeSpec({ scenario: 'success', runId: 'run-live-harness', turnKey: 't' });
  const spec = { ...base, provider: 'claude' as const, executable: { ...base.executable, name: 'claude', absolutePath: w.exe, launcherKind: 'exe' as const }, args, outputFormat: 'claude-live' as const, providerHome: home, env: buildChildEnv({ parentEnv: {}, provider: 'claude', providerHome: home }), parentEnvNames: [] };
  const policy: ApprovedProviderPolicy = { mode: 'approved-provider', provider: 'claude', executablePath: w.exe, sha256: '0'.repeat(64), args, revalidate: () => null };
  const isolation = {} as unknown as NonNullable<HarnessContext['isolation']>;
  const reason = async (s: LaunchSpec, over: Partial<HarnessContext>): Promise<string> => {
    const registry = new AttemptRegistry({});
    registry.createRun(s.runId, 1);
    const r = await runAttempt(s, { registry, policy, workRoot: tempDir('live-harness-work'), platform: 'win32', isolation, ...over });
    assert.equal(r.dispatched, false);
    assert.equal(r.accepted, false);
    return r.diagnostics.reasons[0]!;
  };
  const without: Partial<HarnessContext> = {};
  Object.defineProperty(without, 'isolation', { value: undefined, enumerable: true });
  assert.match(await reason(spec, without), /provider-needs-attempt-isolation/);
  assert.match(await reason(spec, { platform: 'linux' }), /provider-needs-windows-containment/);
  for (const outputFormat of ['codex', 'claude'] as const) assert.match(await reason({ ...spec, outputFormat }, {}), /provider-not-approved/);
  assert.match(await reason({ ...spec, executable: { ...spec.executable, absolutePath: `${w.exe}2` } }, {}), /executable-not-approved/);
  assert.match(await reason({ ...spec, args: [...args.slice(0, -1), 'another instruction'] }, {}), /arguments-not-approved/);
  assert.match(await reason(spec, { policy: { ...policy, sha256: '' } }), /approved-identity-invalid/);
});

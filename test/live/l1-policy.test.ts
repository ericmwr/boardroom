/** Live suite, part 1 (Assignment 011A): authorizations, policy, arguments, dedicated-home rules, output rules. Pure or read-only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { claudeArguments, isPinnedModel, LIVE_SYSTEM_PROMPT } from '../../src/live/arguments.ts';
import { classifyHomeEntry, homeConfigProblem } from '../../src/live/home-config.ts';
import { LIVE_AUTHORIZATION, LIVE_POLICY, tightenedPolicy } from '../../src/live/policy.ts';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { parseClaude } from '../../src/m0/output-parse.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { type HarnessContext, runAttempt } from '../../src/m0/spawn-attempt.ts';
import type { ApprovedProviderPolicy, LaunchSpec } from '../../src/m0/types.ts';
import { buildWindowsCommandLine, parseWindowsCommandLine } from '../../src/m0/windows-cmdline.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { fakeSpec } from '../m0a/helpers.ts';
import { buildHomes, REPO_ROOT, tempDir } from '../readiness/helpers.ts';

test('LV-01 the repository authorizes nothing: zero calls, no isolation record, no sign-in, no model, no approved executable', () => {
  assert.deepEqual({ ...LIVE_AUTHORIZATION }, { callBudget: 0, nativeIsolationRecord: null, signInConfirmed: false, model: null });
  assert.equal(APPROVED_EXECUTABLE_IDENTITIES.length, 0);
});

test('LV-02 the policy is 120 seconds for Claude Code, bounded overall, without history; options can only shorten it', () => {
  assert.equal(LIVE_POLICY.providerTimeoutMs, 120_000);
  assert.equal(LIVE_POLICY.overallTimeoutMs, 360_000);
  assert.equal(LIVE_POLICY.sharedHistoryAllowed, false);
  assert.equal(tightenedPolicy(30_000).providerTimeoutMs, 30_000);
  assert.equal(tightenedPolicy(30_000).overallTimeoutMs, 270_000);
  for (const bad of [120_001, 4_999, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => tightenedPolicy(bad), /live provider timeout/);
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
  const adapter = fs.readFileSync(path.join(REPO_ROOT, 'src/live/claude-adapter.ts'), 'utf8');
  assert.equal(adapter.match(/runAttempt\(/g)!.length, 1, 'one launch site');
  assert.match(adapter, /isolation: f\.isolation/);
  // The application's own start supplies none of the test-only parts.
  const main = fs.readFileSync(path.join(REPO_ROOT, 'src/server/main.ts'), 'utf8');
  assert.match(main, /createLiveService\(\{[^;]*recordedLaunches: \(\) => recordedLaunches\(db\) \}\);/);
});

test('LV-08 the harness refuses a provider launch without isolation, without Windows containment, for another program or with other arguments', async () => {
  const w = { exe: path.join(tempDir('live-harness'), 'claude.exe') };
  fs.writeFileSync(w.exe, 'MZ fixture, never executed');
  const args = [...claudeArguments('claude-test-model-1')];
  const home = tempDir('live-harness-home');
  const base = fakeSpec({ scenario: 'success', runId: 'run-live-harness', turnKey: 't' });
  const spec = { ...base, provider: 'claude' as const, executable: { ...base.executable, name: 'claude', absolutePath: w.exe, launcherKind: 'exe' as const }, args, outputFormat: 'claude' as const, providerHome: home, env: buildChildEnv({ parentEnv: {}, provider: 'claude', providerHome: home }), parentEnvNames: [] };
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
  assert.match(await reason({ ...spec, outputFormat: 'codex' }, {}), /provider-not-approved/);
  assert.match(await reason({ ...spec, executable: { ...spec.executable, absolutePath: `${w.exe}2` } }, {}), /executable-not-approved/);
  assert.match(await reason({ ...spec, args: [...args.slice(0, -1), 'another instruction'] }, {}), /arguments-not-approved/);
  assert.match(await reason(spec, { policy: { ...policy, sha256: '' } }), /approved-identity-invalid/);
});

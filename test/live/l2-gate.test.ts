/** Live suite, part 2 (Assignment 011A): the gate. Simulated Windows parts; no provider. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { READINESS_VALID_MS } from '../../src/live/gate.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { LIVE_AUTHORIZATION, type LiveAuthorization } from '../../src/live/policy.ts';
import { ANTHROPIC_VALID, probeResult, SDDL_DEFAULT_INHERITED, snapshotTree, withFsRecorder, withProcessRecorder } from '../readiness/helpers.ts';
import { appOn, askLive, AUTHORIZED, type Bench, liveWorld, type LiveWorld, NOTHING_AUTHORIZED, service, SKIP, startLive } from './support.ts';

const state = (b: Bench, id: string): string => b.live.claude.gate.status().checks.find((c) => c.id === id)!.state;

/** The check must fail at exactly this line, a live start must be refused, and nothing may be started. */
async function blocks(w: LiveWorld, id: string, o: Parameters<typeof appOn>[1] = {}): Promise<void> {
  const b = appOn(w, o);
  await b.live.claude.check();
  assert.notEqual(state(b, id), 'ok', id);
  assert.equal(b.live.claude.view().ready, false);
  const r = startLive(b);
  assert.equal(r.ok, false);
  assert.equal(r.ok === false && r.code, 'live_not_ready');
  assert.equal(w.launches().length, 0);
  await b.close();
}

test('LV-10 with nothing authorized a complete check on a perfect computer still refuses, and leaves no attempt journal', { skip: SKIP }, async () => {
  const w = await liveWorld('unauthorized');
  const before = snapshotTree(w.x.w.root);
  await blocks(w, 'budget', { hooks: { authorization: NOTHING_AUTHORIZED, approvedIdentities: [] } });
  assert.deepEqual(snapshotTree(w.x.w.root), before, 'nothing on the computer changed');
});

test('LV-11 every single missing authorization keeps live mode off', { skip: SKIP }, async () => {
  const w = await liveWorld('each');
  for (const [id, over] of [['budget', { callBudget: 0 }], ['isolation', { nativeIsolationRecord: null }], ['signin', { signInConfirmed: false }], ['model', { model: null }], ['model', { model: '--fallback-model' }]] as const) {
    await blocks(w, id, { hooks: { authorization: { ...AUTHORIZED, ...over } } });
  }
  // A value of the wrong kind authorizes nothing either.
  for (const [id, over] of [
    ['budget', { callBudget: Number.NaN }], ['budget', { callBudget: Number.POSITIVE_INFINITY }], ['budget', { callBudget: 1.5 }], ['budget', { callBudget: -1 }], ['budget', { callBudget: '5' }],
    ['isolation', { nativeIsolationRecord: '' }], ['isolation', { nativeIsolationRecord: ' ' }], ['isolation', { nativeIsolationRecord: undefined }], ['isolation', { nativeIsolationRecord: true }],
    ['signin', { signInConfirmed: 'yes' }], ['signin', { signInConfirmed: 1 }], ['model', { model: 'opus' }], ['model', { model: '' }], ['model', { model: 'claude-test-model-1[1m]' }],
  ] as const) await blocks(w, id, { hooks: { authorization: { ...AUTHORIZED, ...over } as unknown as LiveAuthorization } });
  await blocks(w, 'identity', { hooks: { approvedIdentities: [] } });
  assert.equal(fs.existsSync(w.journal), false, 'the journal is not even created');
});

test('LV-12 wrong or unsigned executable, billing names, changed settings, outside configuration, readable folders: each blocks', { skip: SKIP }, async () => {
  const w = await liveWorld('blocks');
  await blocks(w, 'executable', { hooks: { approvedIdentities: [{ ...w.hooks.approvedIdentities![0]!, sha256: '0'.repeat(64) }] } });
  w.fileAnswer.value = probeResult({ signatureStatus: 'NotSigned' });
  await blocks(w, 'executable');
  w.fileAnswer.value = { ...w.fileAnswer.value, signatureStatus: 'Valid', signerSubject: 'CN="Someone Else", O="Someone Else"' };
  await blocks(w, 'executable');
  w.fileAnswer.value = ANTHROPIC_VALID;

  const env = w.x.w.env;
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_OAUTH_TOKEN']) {
    env[name] = 'SENTINEL-never-shown';
    const b = appOn(w);
    await b.live.claude.check();
    assert.equal(state(b, 'billing'), 'blocked', name);
    assert.ok(!JSON.stringify(b.live.claude.view()).includes('SENTINEL'), 'a name may be shown, never a value');
    await b.close();
    delete env[name];
  }

  const managed = path.join(env.PROGRAMFILES!, 'ClaudeCode');
  fs.mkdirSync(managed);
  await blocks(w, 'overrides');
  fs.rmdirSync(managed);
  const profiles = path.join(env.APPDATA!, 'Anthropic');
  fs.mkdirSync(profiles);
  await blocks(w, 'overrides');
  fs.rmdirSync(profiles);

  const claudeMd = path.join(w.home, 'CLAUDE.md');
  fs.writeFileSync(claudeMd, 'x');
  await blocks(w, 'config');
  fs.unlinkSync(claudeMd);
  w.answers.set(w.home, { sddl: SDDL_DEFAULT_INHERITED });
  await blocks(w, 'home');
  w.answers.delete(w.home);
  w.answers.set(w.stateDir, { sddl: SDDL_DEFAULT_INHERITED });
  await blocks(w, 'workroot');
});

test('LV-13 start-up, display, idle time and preview touch no file, no process and no probe', { skip: SKIP }, async () => {
  const w = await liveWorld('passive');
  const probes = w.probe.calls.length;
  const { result, calls } = await withProcessRecorder(async () => withFsRecorder(async () => {
    const b = appOn(w);
    b.live.claude.view();
    b.coord.previewStart({ channelId: b.channelId, mode: 'ask', provider: 'claude', question: 'q', contextMessageIds: [], execution: 'live' });
    await new Promise((r) => setTimeout(r, 300));
    b.live.claude.view();
    await b.close();
  }));
  assert.deepEqual(calls, []);
  assert.deepEqual(result.ops.filter((o) => o.path.startsWith(w.x.w.root) || o.op === 'probe'), []);
  assert.equal(w.probe.calls.length, probes);
  assert.equal(w.launches().length, 0);
});

test('LV-14 a passed check is needed, ages, and is used up by an attempt', { skip: SKIP }, async () => {
  const w = await liveWorld('age');
  let now = Date.now();
  const b = appOn(w, { now: () => new Date(now) });
  assert.match(b.live.claude.gate.blocker()!.message, /Check readiness before/);
  await Promise.all([b.live.claude.check(), b.live.claude.check()]);
  assert.equal(b.live.claude.gate.blocker(), null);
  now += READINESS_VALID_MS + 1;
  assert.match(b.live.claude.gate.blocker()!.message, /too old/);
  now -= READINESS_VALID_MS;
  await askLive(b);
  assert.match(b.live.claude.gate.blocker()!.message, /Check readiness before/);
  await b.close();
});

test('LV-15 one Boardroom window holds the attempt journal; a second is refused until it closes', { skip: SKIP }, async () => {
  const w = await liveWorld('second');
  const a = appOn(w);
  await a.live.claude.check();
  assert.equal(a.live.claude.view().ready, true);
  const b = appOn(w);
  await b.live.claude.check();
  assert.match(b.live.claude.view().reason!, /attempt-journal-in-use/);
  await a.close();
  await b.live.claude.check();
  assert.equal(b.live.claude.view().ready, true);
  await b.close();
});

test('LV-16 the attempt journal is separate and private; the work-root journal is never written', { skip: SKIP }, async () => {
  const w = await liveWorld('journal');
  const workRootJournal = path.join(w.stateDir, 'work-root.jsonl');
  const before = fs.readFileSync(workRootJournal);
  const b = appOn(w);
  await askLive(b);
  assert.deepEqual(fs.readFileSync(workRootJournal), before);
  const text = fs.readFileSync(w.journal, 'utf8');
  assert.ok(/"e":"dispatch"/.test(text));
  assert.ok(!text.includes('sprayer'), 'no question or answer text');

  // Replaced by an identical copy while Boardroom runs: refused for the rest of this start.
  fs.renameSync(w.journal, `${w.journal}.old`);
  fs.copyFileSync(`${w.journal}.old`, w.journal);
  await b.live.claude.check();
  assert.match(b.live.claude.view().reason!, /attempt-journal-replaced/);
  await b.close();
});

test('LV-17 a damaged attempt journal is kept as it is and blocks', { skip: SKIP }, async () => {
  const w = await liveWorld('damaged');
  fs.writeFileSync(w.journal, 'not a journal line\n{"e":"x"}\n');
  await blocks(w, 'journal');
  assert.equal(fs.readFileSync(w.journal, 'utf8'), 'not a journal line\n{"e":"x"}\n');
});

test('LV-18 the call budget counts launches across restarts, also when the journal was removed', { skip: SKIP }, async () => {
  const w = await liveWorld('budget');
  const one = { hooks: { authorization: { ...AUTHORIZED, callBudget: 1 } } };
  const a = appOn(w, one);
  assert.equal((await askLive(a)).run.status, 'completed');
  await a.live.claude.check();
  assert.match(a.live.claude.view().reason!, /All 1 authorized call\(s\) are used/);
  fs.unlinkSync(w.journal);
  await a.live.close();
  // The same database with a fresh gate and no journal.
  const again = service(w, a.db, one);
  await again.claude.check();
  assert.match(again.claude.view().reason!, /All 1 authorized call\(s\) are used/);
  await again.close();
  await a.close();
  assert.equal(w.launches().length, 1);
});

test('LV-41 the repository\'s own budget: 13 launches over all time, across restarts and databases, then refused (011B, 014B)', { skip: SKIP }, async () => {
  const w = await liveWorld('repository-budget');
  w.plan.scenario = 'custom';
  w.plan.over = { modelUsage: { [LIVE_AUTHORIZATION.model!]: { inputTokens: 1, outputTokens: 1 } } };
  const own = { hooks: { authorization: LIVE_AUTHORIZATION } };
  for (let used = 0; used < 13; used++) {
    const b = appOn(w, own); // a new start with a new, empty database: only the attempt journal remembers
    await b.live.claude.check();
    assert.equal(b.live.claude.view().callsUsed, used);
    assert.equal((await askLive(b)).run.status, 'completed');
    await b.close();
  }
  const last = appOn(w, own);
  await last.live.claude.check();
  assert.match(last.live.claude.view().reason!, /All 13 authorized call\(s\) are used/);
  const refused = startLive(last);
  assert.equal(refused.ok === false && refused.code, 'live_not_ready');
  await last.close();
  assert.equal(w.launches().length, 13);
  for (const l of w.launches()) assert.equal(l.args[l.args.indexOf('--model') + 1], 'claude-sonnet-4-6');
});

test('LV-42 with the repository\'s own approvals any other Claude executable is blocked (011B)', { skip: SKIP }, async () => {
  const w = await liveWorld('repository-identity');
  await blocks(w, 'executable', { hooks: { authorization: LIVE_AUTHORIZATION, approvedIdentities: APPROVED_EXECUTABLE_IDENTITIES } });
  assert.equal(fs.existsSync(w.journal), false);
});

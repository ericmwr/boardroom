/**
 * Live suite, part 15 (Assignments 016D-1A, 016D-1B): two Claude Code programs side by
 * side and the way back. Simulated Windows parts and simulated programs; both
 * "claude.exe" files are invented and only hashed. Cloud evidence only.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { claudeProgramProblem, programTooOld } from '../../src/live/claude-program.ts';
import { classifyHomeEntry } from '../../src/live/home-config.ts';
import { INVESTIGATION_AUTHORIZATION } from '../../src/live/investigation-policy.ts';
import { LIVE_AUTHORIZATION } from '../../src/live/policy.ts';
import { APPROVED_EXECUTABLE_IDENTITIES } from '../../src/readiness/identity.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { ANTHROPIC_VALID, probeResult, tempDir, writeFakeExe } from '../readiness/helpers.ts';
import { readSourceText } from '../s3/support/source-text.ts';
import { appOn, askLive, AUTHORIZED, type Bench, CODEX_AUTHORIZED, liveWorld, type LiveWorld, SKIP, startLive } from './support.ts';

/** An invented newer program in a folder of its own, beside the installed one. */
function stage(w: LiveWorld): { exe: string; both: NonNullable<LiveWorld['hooks']['approvedIdentities']>; onlyOld: NonNullable<LiveWorld['hooks']['approvedIdentities']> } {
  const exe = writeFakeExe(path.join(w.x.w.localAppData, 'BoardroomPrograms', 'claude-2.1.358', 'claude.exe'));
  fs.appendFileSync(exe, 'newer');
  w.moreFiles.set(exe, ANTHROPIC_VALID);
  const onlyOld = w.hooks.approvedIdentities!;
  return { exe, onlyOld, both: [...onlyOld, { provider: 'claude', sha256: createHash('sha256').update(fs.readFileSync(exe)).digest('hex'), publisher: 'Anthropic, PBC', version: '2.1.358', approvedIn: 'test', onlyWhenNamed: true }] };
}
const line = (b: Bench): { state: string; detail: string } => b.live.claude.gate.status().checks.find((c) => c.id === 'executable')!;
async function refused(w: LiveWorld, o: Parameters<typeof appOn>[1], says: RegExp): Promise<void> {
  const b = appOn(w, o);
  await b.live.claude.check();
  assert.equal(line(b).state, 'blocked');
  assert.match(line(b).detail, says);
  assert.equal(startLive(b).ok, false);
  await b.close();
}

test('LV-123 as committed: exactly two Claude programs, the newer one only when named; model and budget are unchanged; neither fits a model it is too old for (016D-1B)', () => {
  const claude = APPROVED_EXECUTABLE_IDENTITIES.filter((a) => a.provider === 'claude');
  assert.deepEqual(claude.map((a) => [a.version, a.sha256.slice(0, 16), a.onlyWhenNamed ?? false]), [['2.1.322.0', '345996b4bdbae21d', false], ['2.1.358.0', '3aa9da6362ba934b', true]]);
  assert.equal(LIVE_AUTHORIZATION.model, 'claude-sonnet-4-6');
  assert.equal(LIVE_AUTHORIZATION.callBudget, 13);
  // X1 (016D-1C): the only approved program that is new enough for its model is the one that must be named.
  assert.deepEqual(claude.filter((a) => !programTooOld(INVESTIGATION_AUTHORIZATION.claude!.model, a.version)).map((a) => [a.version, a.onlyWhenNamed]), [['2.1.358.0', true]]);
  assert.deepEqual(claude.map((a) => programTooOld('claude-sonnet-4-6', a.version)), [false, false]);
  assert.deepEqual(claude.map((a) => programTooOld('claude-sonnet-5-6', a.version)), [true, false]);
});

test('LV-124 the approved newer program beside the installed one: chosen by the option, and without the option the old one runs again', { skip: SKIP }, async () => {
  const w = await liveWorld('side-by-side');
  const s = stage(w);
  const installed = fs.readFileSync(w.exe);
  const hooks = { approvedIdentities: s.both };
  // Before, new, way back, new again: one budget, one record, one home.
  const order: [string | undefined, string, RegExp][] = [[undefined, w.exe, /version 2\.1\.322\.$/], [s.exe, s.exe, /version 2\.1\.358, named with --claude-program\.$/], [undefined, w.exe, /version 2\.1\.322\.$/], [s.exe, s.exe, /2\.1\.358/]];
  for (const [i, [claudeProgram, expected, says]] of order.entries()) {
    const b = appOn(w, { hooks, ...(claudeProgram !== undefined ? { claudeProgram } : {}) });
    const o = await askLive(b);
    assert.equal(o.run.status, 'completed');
    assert.equal(o.replies.length, 1);
    assert.equal(w.started().at(-1), expected);
    await b.live.claude.check();
    assert.match(line(b).detail, says);
    assert.equal(b.live.claude.view().callsUsed, i + 1, 'the same budget pays for both programs');
    await b.close();
  }
  assert.equal(w.launches().length, 4);
  assert.deepEqual(w.launches().map((l) => l.args), Array(4).fill(w.launches()[0]!.args), 'the same command line for both');
  assert.deepEqual(new Set(w.launches().map((l) => l.home)).size, 1);
  assert.deepEqual(fs.readFileSync(w.exe), installed, 'the installed program was not touched');
});

test('LV-125 a named program that is not approved, not signed, missing or half copied starts nothing, and the installed one never takes its place', { skip: SKIP }, async () => {
  const w = await liveWorld('named-refused');
  const s = stage(w);
  await refused(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.onlyOld } }, /named with --claude-program is not the approved version\. It was not run/);
  // The approval of the new one alone does not cover the installed one either.
  await refused(w, { hooks: { approvedIdentities: s.both.filter((a) => a.version !== '2.1.322') } }, /The installed program is not the approved version/);
  w.moreFiles.set(s.exe, probeResult({ signatureStatus: 'HashMismatch' }));
  await refused(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.both } }, /could not be verified\. The installed one is not used in its place/);
  w.moreFiles.set(s.exe, ANTHROPIC_VALID);
  await refused(w, { claudeProgram: path.join(path.dirname(s.exe), 'other', 'claude.exe'), hooks: { approvedIdentities: s.both } }, /could not be verified/);
  fs.truncateSync(s.exe, 300);
  await refused(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.both } }, /not an approved version/);
  assert.deepEqual(w.started(), []);
  // The way back after any of these: the same computer without the option.
  const b = appOn(w, { hooks: { approvedIdentities: s.both } });
  assert.equal((await askLive(b)).run.status, 'completed');
  assert.deepEqual(w.started(), [w.exe]);
  await b.close();
});

test('LV-126 the named program changes after the check: nothing is started, and nothing else is tried', { skip: SKIP }, async () => {
  const w = await liveWorld('named-changed');
  const s = stage(w);
  const b = appOn(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.both } });
  await b.live.claude.check();
  assert.equal(b.live.claude.gate.blocker(), null);
  fs.appendFileSync(s.exe, 'x');
  const r = startLive(b);
  assert.ok(r.ok);
  await b.coord.quiesce();
  assert.deepEqual(w.started(), []);
  assert.equal(w.launches().length, 0);
  await b.close();
});

test('LV-127 a failed question with the new program is one launch; the old one answers afterwards on its own approval', { skip: SKIP }, async () => {
  const w = await liveWorld('named-fails');
  const s = stage(w);
  w.plan.scenario = 'custom';
  w.plan.over = { modelUsage: { 'claude-other-model-9': { inputTokens: 1, outputTokens: 1 } } }; // the new program changes the model
  const n = appOn(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.both } });
  const bad = await askLive(n);
  assert.notEqual(bad.run.status, 'completed');
  assert.equal(bad.replies.length, 0);
  await n.close();
  assert.deepEqual(w.started(), [s.exe], 'no second try with either program');
  w.plan.scenario = 'success';
  delete w.plan.over;
  const o = appOn(w, { hooks: { approvedIdentities: s.both } });
  assert.equal((await askLive(o)).run.status, 'completed');
  assert.deepEqual(w.started(), [s.exe, w.exe]);
  assert.equal(o.live.claude.gate.remaining(), AUTHORIZED.callBudget - 2);
  await o.close();
});

test('LV-128 an entry that the new program leaves in the folder blocks both programs until it is reviewed: the way back does not hide it', { skip: SKIP }, async () => {
  const w = await liveWorld('named-entry');
  const s = stage(w);
  for (const name of ['.storage-write.lock', '.credentials.json.sealed', 'something-new']) {
    fs.writeFileSync(path.join(w.home, name), '');
    for (const claudeProgram of [s.exe, undefined]) {
      const b = appOn(w, { hooks: { approvedIdentities: s.both }, ...(claudeProgram !== undefined ? { claudeProgram } : {}) });
      await b.live.claude.check();
      assert.equal(b.live.claude.gate.status().checks.find((c) => c.id === 'config')!.state, 'blocked', name);
      assert.equal(startLive(b).ok, false);
      await b.close();
    }
    fs.unlinkSync(path.join(w.home, name));
  }
  assert.deepEqual(w.started(), []);
});

test('LV-129 the option concerns Claude only: Codex is found and judged as before', { skip: SKIP }, async () => {
  const w = await liveWorld('named-codex', { codex: 'home' });
  const s = stage(w);
  const b = appOn(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.onlyOld, codexAuthorization: CODEX_AUTHORIZED } });
  await b.live.claude.check();
  assert.equal(line(b).state, 'blocked');
  assert.equal((await askLive(b, 'A question', 'codex')).run.status, 'completed');
  assert.deepEqual(w.started(), [w.codexExe]);
  await b.close();
});

test('LV-130 the path of the option and the minimum version of a model', () => {
  for (const ok of ['C:\\Users\\someone\\AppData\\Local\\BoardroomPrograms\\claude-2.1.358\\claude.exe', 'D:/programs/Claude.exe', 'c:\\claude.exe', 'C:\\Program Files\\claude 2.1\\claude.exe']) assert.equal(claudeProgramProblem(ok), null, ok);
  // Without a drive Windows adds the current one (root-relative), or that drive's current folder (drive-relative): A-082-03.
  for (const relative of ['\\claude.exe', '/claude.exe', '\\programs\\claude.exe', '/programs/claude.exe', '\\programs/claude.exe', 'C:claude.exe', 'C:programs\\claude.exe', 'C:programs/claude.exe', 'CD:\\claude.exe', '1:\\claude.exe']) assert.match(claudeProgramProblem(relative) ?? '', /starting with its drive/, relative);
  for (const bad of ['', 'claude.exe', '\\\\.\\C:\\x\\claude.exe', '//?/C:/x/claude.exe', 'C:\\\\x\\claude.exe', 'C:\\x\\.\\claude.exe', 'C:\\x\\claude.exe\\', 'C:\\x\\claude.exe:other', 'C:\\x\\note.txt:claude.exe', 'C:\\x\\claude.exe.', 'C:\\x\\claude.exe ', 'C:\\Users\\a\\AppData\\Local\\Boardroom.\\claude.exe', '\\\\server\\share\\claude.exe', '//server/share/claude.exe', '\\\\?\\C:\\x\\claude.exe', 'C:\\x\\..\\claude.exe', 'C:\\x\\claude.cmd', 'C:\\x\\', 'C:\\Users\\a\\AppData\\Local\\Boardroom\\claude.exe', 'c:\\users\\a\\appdata\\local\\BOARDROOM\\x\\claude.exe']) assert.notEqual(claudeProgramProblem(bad), null, bad);
  assert.equal(programTooOld('claude-sonnet-4-6', '2.1.322.0'), false);
  for (const [v, old] of [['2.1.322.0', true], ['2.1.353', true], ['2.1.354', false], ['2.1.358', false], ['2.2.0', false], ['2.0.999', true], ['', true], ['new', true]] as const) assert.equal(programTooOld('claude-sonnet-5-6', v), old, v);
  // The application refuses before it opens or creates anything.
  const db = path.join(tempDir('named-main'), 'x.sqlite');
  const main = (...a: string[]) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'src', 'server', 'main.ts'), '--db', db, ...a], { encoding: 'utf8' });
  for (const [a, says] of [[['--work-root', 'C:\\x', '--claude-program', 'claude.exe'], /needs the full path/], [['--work-root', 'C:\\x', '--claude-program', '\\x\\claude.exe'], /starting with its drive/], [['--work-root', 'C:\\x', '--claude-program', '/x/claude.exe'], /starting with its drive/], [['--work-root', 'C:\\x', '--claude-program', 'C:x\\claude.exe'], /starting with its drive/], [['--claude-program', 'C:\\x\\claude.exe'], /needs --work-root/], [['--work-root', 'C:\\x', '--claude-program'], /needs the full path/]] as const) {
    const r = main(...a);
    assert.equal(r.status, 1);
    assert.match(r.stderr, says);
  }
  assert.equal(fs.existsSync(db), false);
});

test('LV-131 an ordinary model that needs a newer program is refused with the old one', { skip: SKIP }, async () => {
  const w = await liveWorld('too-old');
  const s = stage(w);
  const hooks = { approvedIdentities: s.both, authorization: { ...AUTHORIZED, model: 'claude-sonnet-5-6' } };
  await refused(w, { hooks }, /Version 2\.1\.322 is too old for the approved model/);
  const b = appOn(w, { hooks, claudeProgram: s.exe });
  await b.live.claude.check();
  assert.equal(b.live.claude.gate.blocker(), null);
  await b.close();
  assert.deepEqual(w.started(), []);
});

test('LV-132 the procedures before the approved question start the program only for its version and its sign-in state (A-082-01)', () => {
  const blocks = (n: string): string[] => [...readSourceText(path.join(REPO_ROOT, 'docs', 'milestones', n)).matchAll(/```powershell\n([\s\S]*?)```/g)].map((m) => m[1]!);
  const verify = blocks('016D-1A-P2-verification.md');
  const final = blocks('016D-1B-windows-procedures.md');
  const rehearsals = [...verify, ...final].filter((b) => b.includes('Ask-Program'));
  assert.equal(rehearsals.length, 2);
  for (const b of [...blocks('016D-1A-P1-staging.md'), ...verify, ...final, ...blocks('016D-1A-P4-recovery.md')]) {
    assert.doesNotMatch(b, /--print|(?<!node )\s-p\s|--model|\|\s*&\s*\$/, 'no question');
    assert.doesNotMatch(b, /&\s*\$(?:new|old|program)\b/, 'no start outside the checked function');
  }
  for (const b of rehearsals) {
    assert.match(b, /if \(@\("--version", "auth status"\) -cnotcontains \$command\) \{ Fail /);
    assert.equal(b.match(/Process\]::Start\(/g)!.length, 1);
    assert.deepEqual([...new Set([...b.matchAll(/Ask-Program \$program "([^"]*)"/g)].map((m) => m[1]))].sort(), ['--version', 'auth status']);
    // Every start is followed by the comparison of the folder.
    for (const line of b.split('\n').filter((l) => /^\s*"\d\. /.test(l))) assert.match(line, /; After$/, line);
  }
});

test('LV-133 the newer program at the installed place, for example after an update, is not accepted without the option; nothing is substituted (016D-1B)', { skip: SKIP }, async () => {
  const w = await liveWorld('updated-in-place');
  const s = stage(w);
  const old = fs.readFileSync(w.exe);
  fs.copyFileSync(s.exe, w.exe);
  await refused(w, { hooks: { approvedIdentities: s.both } }, /version 2\.1\.358, which is approved only when it is named with --claude-program\. It was not run/);
  assert.deepEqual(w.started(), []);
  // Named, the staged file answers. With the old file back, the ordinary start works again.
  const n = appOn(w, { claudeProgram: s.exe, hooks: { approvedIdentities: s.both } });
  assert.equal((await askLive(n)).run.status, 'completed');
  await n.close();
  fs.writeFileSync(w.exe, old);
  const o = appOn(w, { hooks: { approvedIdentities: s.both } });
  assert.equal((await askLive(o)).run.status, 'completed');
  await o.close();
  assert.deepEqual(w.started(), [s.exe, w.exe]);
});

test('LV-134 .claude.json and backups, seen in the rehearsal, are covered by the existing names; no neighbouring name is (016D-1B)', { skip: SKIP }, async () => {
  for (const n of ['.claude.json', 'backups']) assert.equal(classifyHomeEntry(n), 'provider-managed', n);
  for (const n of ['claude.json', '.Claude.json', '.claude.json.old', '.claude.json2', 'backup', 'Backups', 'backups.json', '.backups', '.storage-write.lock', '.credentials.json.sealed']) assert.equal(classifyHomeEntry(n), 'unknown', n);
  for (const n of ['settings.local.json', 'CLAUDE.md', '.mcp.json', 'hooks']) assert.equal(classifyHomeEntry(n), 'configuration', n);
  const w = await liveWorld('rehearsal-names');
  const s = stage(w);
  fs.writeFileSync(path.join(w.home, '.claude.json'), '{}');
  fs.mkdirSync(path.join(w.home, 'backups'), { recursive: true });
  for (const claudeProgram of [s.exe, undefined]) {
    const b = appOn(w, { hooks: { approvedIdentities: s.both }, ...(claudeProgram !== undefined ? { claudeProgram } : {}) });
    await b.live.claude.check();
    assert.equal(b.live.claude.gate.blocker(), null);
    await b.close();
  }
  // Boardroom's own settings stay protected whatever else is there.
  fs.appendFileSync(path.join(w.home, 'settings.json'), ' ');
  for (const claudeProgram of [s.exe, undefined]) {
    const b = appOn(w, { hooks: { approvedIdentities: s.both }, ...(claudeProgram !== undefined ? { claudeProgram } : {}) });
    await b.live.claude.check();
    assert.notEqual(b.live.claude.gate.blocker(), null);
    assert.equal(startLive(b).ok, false);
    await b.close();
  }
  assert.deepEqual(w.started(), []);
});

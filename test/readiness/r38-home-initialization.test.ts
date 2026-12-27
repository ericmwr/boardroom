/**
 * R38 (Assignment 010A; A-020-01, ADR-005/E-11, 10A-1): provider-home
 * initialization, end to end through `npm run readiness`' own function, on
 * confined fixtures: a disposable fake Windows profile, the emulated probe
 * and a simulated writer lock. No Windows result is claimed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { HOME_INIT_REFUSALS, type HomeInitCode, type HomeInitHooks, NODE_HOME_WRITE_IO } from '../../src/readiness/home-init.ts';
import { createdLine, HOME_RECORD_FILE, homeObjects, parseHomeRecord, startLine } from '../../src/readiness/home-record.ts';
import { HOME_MARKER_FILE, markerContent, TEMPLATES } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS, type ReadinessProvider } from '../../src/readiness/types.ts';
import { FakeLockRegistry, type LockProvider } from '../../src/workroot/writer-lock.ts';
import { type RunDeps, runReadiness } from '../../tools/readiness/run.ts';
import { toRepoPath } from '../s3/support/repo-paths.ts';
import { emulatedProbe, type FakeWindows, fakeWindows, makeDirLink, type MockProbe, mockProbe, PERSONAL_SENTINEL, REPARSE, REPO_ROOT, SDDL_A, SDDL_B, SDDL_HOME, SDDL_PRIVATE_FILE, type SecurityFixtureOptions, SID, snapshotTree, tempDir, TOKEN, withFsRecorder, withProcessRecorder, writeFile } from './helpers.ts';

const FP = '0123456789abcdef';
const GROUP = 'S-1-5-21-4444444444-5555555555-6666666666-1010';
/** The profile chain as observed on Windows (005B.3F): another group may read it, and an ordinary folder in Local would inherit that. */
const LOCAL_SDDL = `${SDDL_HOME}(A;OICIID;0x1200a9;;;${GROUP})`;

interface World {
  w: FakeWindows;
  app: string;
  /** Host path of a home object key ('providers', 'claude', 'claude/settings.json'), of the record or of the Boardroom folder (''). */
  at: (key: string) => string;
  sec: SecurityFixtureOptions & { paths: NonNullable<SecurityFixtureOptions['paths']> };
  probe: MockProbe;
  locks: FakeLockRegistry;
  hooks: HomeInitHooks;
  deps: RunDeps;
}

/** `app: false`: the Boardroom folder does not exist. `state: false`: it holds no state folder. */
function world(prefix: string, o: { app?: boolean; state?: boolean } = {}): World {
  const w = fakeWindows(`r38-${prefix}`);
  const app = path.join(w.localAppData, 'Boardroom');
  if (o.app !== false) fs.mkdirSync(app);
  if (o.app !== false && o.state !== false) writeFile(path.join(app, 'state', 'work-root.jsonl'), 'not read here\n');
  const sec: World['sec'] = { token: TOKEN, paths: { [w.profile]: { sddl: LOCAL_SDDL }, [path.dirname(w.localAppData)]: { sddl: LOCAL_SDDL }, [w.localAppData]: { sddl: LOCAL_SDDL }, [app]: { sddl: SDDL_A }, [path.join(app, 'state')]: { sddl: SDDL_B } } };
  // Read at every call, so a test may change an access list during a run.
  const probe = emulatedProbe({ get paths() { return sec.paths; }, get token() { return sec.token; }, get privateFile() { return sec.privateFile; } } as SecurityFixtureOptions);
  const locks = new FakeLockRegistry();
  const hooks: HomeInitHooks = { lock: () => locks.provider('writer'), realpath: (p) => p, sleep: async () => undefined };
  const at = (key: string): string => (key === '' || key === HOME_RECORD_FILE ? path.join(app, key) : path.join(app, 'providers', ...(key === 'providers' ? [] : key.split('/'))));
  return { w, app, at, sec, probe, locks, hooks, deps: { env: w.env, platform: 'win32', homeDir: w.profile, probe, homeInit: hooks, fingerprint: () => FP } };
}

async function run(x: World, argv: string[], deps: Partial<RunDeps> = {}): Promise<{ code: number; out: string; reports: string }> {
  let out = '';
  const reports = tempDir('r38-out');
  const code = await runReadiness([...argv, '--out', reports], { stdout: (s) => (out += s), stderr: (s) => (out += s) }, { ...x.deps, ...deps });
  // Whatever happened, nothing personal and no raw identity reaches the console.
  assert.ok(!out.includes('tester') && !out.includes(x.w.root) && !out.includes(PERSONAL_SENTINEL), out);
  assert.doesNotMatch(out, /S-1-\d+(-\d+)+|[0-9a-f]{32}/);
  return { code, out, reports };
}
const preview = (x: World, p: ReadinessProvider = 'claude', deps: Partial<RunDeps> = {}) => run(x, ['--init', '--provider', p], deps);
const apply = (x: World, p: ReadinessProvider = 'claude', deps: Partial<RunDeps> = {}) => run(x, ['--init', '--provider', p, '--apply', `--confirm=${FP}`], deps);

const covered = new Set<HomeInitCode>();
/** The output names exactly this refusal, with its full explanation. */
function refused(out: string, code: HomeInitCode, where?: string): void {
  assert.ok(out.includes(`[${code}`), `${code} expected:\n${out}`);
  assert.ok(out.includes(HOME_INIT_REFUSALS[code]), out);
  if (where !== undefined) assert.ok(out.includes(`${where}: ${HOME_INIT_REFUSALS[code]}`), out);
  covered.add(code);
}
/** Preview and apply both refuse with this code, and neither changes anything. */
async function refusesBefore(x: World, code: HomeInitCode, where?: string, p: ReadinessProvider = 'claude', deps: Partial<RunDeps> = {}): Promise<void> {
  const before = snapshotTree(x.w.root);
  for (const r of [await preview(x, p, deps), await apply(x, p, deps)]) {
    assert.equal(r.code, 3, r.out);
    refused(r.out, code, where);
    assert.deepEqual(fs.readdirSync(r.reports), [], 'no report');
  }
  assert.deepEqual(snapshotTree(x.w.root), before, 'nothing changed');
  assert.equal(x.locks.isHeld('writer'), false);
}
async function initialized(prefix: string, p: ReadinessProvider = 'claude'): Promise<World> {
  const x = world(prefix);
  const r = await apply(x, p);
  assert.equal(r.code, 0, r.out);
  return x;
}
const CLAUDE = homeObjects('claude').map((o) => o.key);
const fileKeys = (p: ReadinessProvider): string[] => homeObjects(p).filter((o) => o.type === 'file').map((o) => o.key);

test('R38 Claude alone: preview writes nothing, apply creates exactly the reviewed objects and confirms them', async () => {
  const x = world('claude');
  const before = snapshotTree(x.w.root);
  const p = await preview(x);
  assert.equal(p.code, 0, p.out);
  assert.match(p.out, /RESULT: CAN BE INITIALIZED\. Nothing was changed\./);
  assert.ok(p.out.includes(`Source fingerprint: ${FP}`));
  for (const k of [HOME_RECORD_FILE, ...CLAUDE]) assert.match(p.out, new RegExp(`create\\s+(directory|file)\\s+${k.replace(/\./g, '\\.')}`));
  assert.doesNotMatch(p.out, /codex|grok/i);
  assert.deepEqual(snapshotTree(x.w.root), before);
  assert.deepEqual(fs.readdirSync(p.reports), [], 'the preview writes no report');

  const r = await apply(x);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /RESULT: claude HOME CREATED AND CONFIRMED\. No sign-in was made and no provider is authorized\./);
  assert.deepEqual(fs.readdirSync(x.app).sort(), [HOME_RECORD_FILE, 'providers', 'state'].sort());
  assert.deepEqual(fs.readdirSync(x.at('providers')), ['claude'], 'no Codex or Grok home');
  assert.deepEqual(fs.readdirSync(x.at('claude')).sort(), [HOME_MARKER_FILE, ...TEMPLATES.claude.map((t) => t.fileName)].sort());
  assert.equal(fs.readFileSync(x.at(`claude/${HOME_MARKER_FILE}`), 'utf8'), markerContent('claude'));
  for (const t of TEMPLATES.claude) assert.equal(fs.readFileSync(x.at(`claude/${t.fileName}`), 'utf8'), t.content);
  assert.deepEqual([...parseHomeRecord(fs.readFileSync(x.at(HOME_RECORD_FILE)))!.created.keys()], CLAUDE);

  const [json, md] = ['.json', '.md'].map((e) => fs.readFileSync(path.join(r.reports, fs.readdirSync(r.reports).find((f) => f.endsWith(e))!), 'utf8')) as [string, string];
  const report = JSON.parse(json) as { mode: string; initialization: unknown; assessment: { providers: { provider: string; home: { status: string }; executable: { authorization: { executionAuthorized: boolean } } }[] } };
  assert.equal(report.mode, 'initialization');
  assert.deepEqual(report.initialization, { provider: 'claude', created: [HOME_RECORD_FILE, ...CLAUDE], confirmed: true });
  assert.deepEqual(report.assessment.providers.map((q) => q.home.status), READINESS_PROVIDERS.map((q) => (q === 'claude' ? 'INITIALIZED' : 'ABSENT')));
  assert.ok(report.assessment.providers.every((q) => !q.executable.authorization.executionAuthorized));
  assert.match(md, /## Provider-home initialization/);
  for (const t of [json, md]) assert.ok(!t.includes('tester') && !t.includes(x.w.root));
});

test('R38 a duplicate initialization is refused and changes nothing; a later sign-in store is tolerated, never named or read', async () => {
  const x = await initialized('twice');
  writeFile(path.join(x.at('claude'), '.credentials.json'), PERSONAL_SENTINEL);
  const before = snapshotTree(x.w.root);
  const again = await apply(x);
  assert.equal(again.code, 3);
  assert.match(again.out, /already initialized; it is never initialized twice/);
  const { result: p, ops } = await withFsRecorder(() => preview(x));
  assert.equal(p.code, 0, p.out);
  assert.match(p.out, /ALREADY INITIALIZED/);
  assert.doesNotMatch(p.out, /credentials/);
  assert.ok(!ops.some((o) => o.path.includes('.credentials.json')), 'never touched');
  assert.deepEqual(snapshotTree(x.w.root), before);
});

test('R38 Codex beside a Claude home that is signed in and in use (012A): preview writes nothing, apply adds only Codex objects, no personal Codex folder is touched', async () => {
  const x = await initialized('beside');
  for (const f of ['.credentials.json', '.claude.json', 'history.jsonl']) writeFile(path.join(x.at('claude'), f), PERSONAL_SENTINEL);
  writeFile(path.join(x.at('claude'), 'projects', 'one', 'session.jsonl'), PERSONAL_SENTINEL);
  const before = snapshotTree(x.w.root);
  const record = fs.readFileSync(x.at(HOME_RECORD_FILE), 'utf8');
  const p = await preview(x, 'codex');
  assert.equal(p.code, 0, p.out);
  assert.deepEqual(snapshotTree(x.w.root), before);
  const { result: r, ops } = await withFsRecorder(() => apply(x, 'codex'));
  assert.equal(r.code, 0, r.out);
  assert.ok(!ops.some((o) => /\.credentials\.json|history\.jsonl|session\.jsonl/.test(o.path)), 'nothing of the sign-in or history is looked at');
  const after = snapshotTree(x.w.root);
  for (const [k, v] of before) if (!k.endsWith(HOME_RECORD_FILE)) assert.deepEqual(after.get(k), v, k);
  const added = [...after.keys()].filter((k) => !before.has(k));
  assert.equal(added.length, fileKeys('codex').length);
  assert.ok(added.every((k) => /codex/.test(k)), added.join());
  assert.ok(fs.readFileSync(x.at(HOME_RECORD_FILE), 'utf8').startsWith(record), 'the record is only extended');
  // After a Codex sign-in neither home is initialized again, and Claude is still complete.
  writeFile(path.join(x.at('codex'), 'auth.json'), PERSONAL_SENTINEL);
  const again = await apply(x, 'codex');
  assert.equal(again.code, 3, again.out);
  for (const q of ['claude', 'codex'] as const) assert.match((await preview(x, q)).out, /ALREADY INITIALIZED/);
});

test('R38 Grok beside Claude and Codex homes that are signed in and in use (013A): preview writes nothing, apply adds only Grok objects, no personal Grok folder is touched', async () => {
  const x = await initialized('third');
  assert.equal((await apply(x, 'codex')).code, 0);
  for (const f of ['claude/.credentials.json', 'claude/history.jsonl', 'codex/auth.json', 'codex/auth.json.lock', 'codex/auth.lock', 'codex/log/codex-tui.log']) writeFile(x.at(f), PERSONAL_SENTINEL);
  const personal = writeFile(path.join(x.w.profile, '.grok', 'config.toml'), PERSONAL_SENTINEL);
  const before = snapshotTree(x.w.root);
  const record = fs.readFileSync(x.at(HOME_RECORD_FILE), 'utf8');
  assert.equal((await preview(x, 'grok')).code, 0);
  assert.deepEqual(snapshotTree(x.w.root), before);
  const { result: r, ops } = await withFsRecorder(() => apply(x, 'grok'));
  assert.equal(r.code, 0, r.out);
  assert.ok(!ops.some((o) => /\.credentials\.json|history\.jsonl|auth\.json|auth\.lock|codex-tui/.test(o.path)), 'nothing of the two sign-ins is looked at');
  assert.ok(!ops.some((o) => o.path === personal), 'the personal Grok settings are not opened');
  const after = snapshotTree(x.w.root);
  for (const [k, v] of before) if (!k.endsWith(HOME_RECORD_FILE)) assert.deepEqual(after.get(k), v, k);
  const added = [...after.keys()].filter((k) => !before.has(k));
  assert.equal(added.length, fileKeys('grok').length);
  assert.ok(added.every((k) => /grok/.test(k)), added.join());
  assert.ok(fs.readFileSync(x.at(HOME_RECORD_FILE), 'utf8').startsWith(record), 'the record is only extended');
  for (const q of ['claude', 'codex', 'grok'] as const) assert.match((await preview(x, q)).out, /ALREADY INITIALIZED/);
});

test('R38 provider selection: each home on its own, in any order; earlier homes stay byte for byte unchanged', async () => {
  for (const order of [['claude', 'codex', 'grok'], ['grok', 'claude', 'codex']] as ReadinessProvider[][]) {
    const x = world('select');
    const done: ReadinessProvider[] = [];
    for (const p of order) {
      const before = snapshotTree(x.at(''));
      const r = await apply(x, p);
      assert.equal(r.code, 0, r.out);
      done.push(p);
      assert.deepEqual(fs.readdirSync(x.at('providers')).sort(), [...done].sort());
      const after = snapshotTree(x.at(''));
      for (const q of done.filter((d) => d !== p)) for (const [k, v] of before) if (k.includes(q)) assert.deepEqual(after.get(k), v, k);
      if (p === 'claude') writeFile(path.join(x.at('claude'), '.credentials.json'), PERSONAL_SENTINEL);
    }
  }
});

test('R38 the preconditions: session, location, chain and the private Boardroom folder', async (t) => {
  const cases: [string, HomeInitCode, () => World | Promise<World>, Partial<RunDeps>?][] = [
    ['not Windows', 'windows-only', () => world('linux'), { platform: 'linux' }],
    ['no probe answer', 'probe-unavailable', () => world('noprobe'), { probe: mockProbe(() => null, null, null) }],
    ['session unknown', 'session-unknown', () => { const x = world('token'); x.sec.token = null; return x; }],
    ['elevated session', 'session-elevated', () => { const x = world('elevated'); x.sec.token = { ...TOKEN, elevated: true }; return x; }],
    ['LOCALAPPDATA missing', 'location-refused', () => { const x = world('noenv'); delete (x.w.env as Record<string, string | undefined>).LOCALAPPDATA; return x; }],
    ['inside a Git work tree', 'location-refused', () => { const x = world('git'); fs.mkdirSync(path.join(x.w.localAppData, '.git')); return x; }],
    ['a folder above owned by another user', 'chain-refused', () => { const x = world('owner'); x.sec.paths[x.w.localAppData] = { sddl: LOCAL_SDDL.replace(`O:${SID.user}`, `O:${SID.otherUser}`) }; return x; }],
    ['a folder above that others may write to', 'chain-refused', () => { const x = world('write'); x.sec.paths[x.w.localAppData] = { sddl: LOCAL_SDDL.replace('0x1200a9', 'FA') }; return x; }],
    ['a folder above is a reparse point (probe only)', 'chain-refused', () => { const x = world('chainlink'); x.sec.paths[path.dirname(x.w.localAppData)] = REPARSE; return x; }],
    ['the state folder is not private', 'chain-refused', () => { const x = world('state'); x.sec.paths[path.join(x.app, 'state')] = { sddl: LOCAL_SDDL }; return x; }],
    ['the Boardroom folder is missing', 'app-folder-missing', () => world('noapp', { app: false })],
    ['the Boardroom folder merely inherits a private list', 'app-folder-not-private', () => { const x = world('inherited'); x.sec.paths[x.app] = { sddl: SDDL_HOME }; return x; }],
    ['the Boardroom folder is reached under another name', 'path-not-final', () => { const x = world('alias'); x.hooks.realpath = (p) => `${p}-real`; return x; }],
    ['the real path cannot be read', 'unverified', () => { const x = world('noreal'); x.hooks.realpath = () => { throw new Error('x'); }; return x; }],
    ['something unknown in the Boardroom folder', 'unexpected-entry', () => { const x = world('appentry'); writeFile(path.join(x.app, 'secret-name.txt'), 'x'); return x; }],
    ['a writer is running', 'writer-active', async () => { const x = world('busy'); x.hooks.lock = () => ({ tryAcquire: async () => ({ kind: 'busy' }), probe: async () => ({ kind: 'active' }) }); return x; }],
    ['the lock cannot be asked', 'writer-lock-unavailable', () => { const x = world('lockerr'); x.hooks.lock = () => x.locks.provider('writer', { probe: [{ kind: 'error', code: 'EPERM' }] }); return x; }],
  ];
  for (const [label, code, make, deps] of cases) {
    await t.test(label, async () => {
      const x = await make();
      await refusesBefore(x, code, undefined, 'claude', deps);
      assert.ok(!(await preview(x, 'claude', deps)).out.includes('secret-name'), 'an unknown entry is counted, never named');
    });
  }
  await t.test('a private Boardroom folder without a state folder is enough', async () => {
    assert.equal((await apply(world('nostate', { state: false }))).code, 0);
  });
  await t.test('another fingerprint than the confirmed one: nothing is even inspected', async () => {
    const x = world('fp');
    const r = await apply(x, 'claude', { fingerprint: () => 'f'.repeat(16) });
    assert.equal(r.code, 3);
    assert.match(r.out, /not the fingerprint of this source/);
    assert.equal(x.probe.calls.length, 0);
  });
});

/** Replaces a file by another one with the same content (another identity). */
function replaceFile(p: string): void {
  const bytes = fs.readFileSync(p);
  fs.renameSync(p, path.join(tempDir('r38-away'), 'old'));
  fs.writeFileSync(p, bytes);
}
/** Replaces a folder by another one holding the very same children. */
function replaceDir(p: string): void {
  const old = path.join(path.dirname(path.dirname(p)), `moved-${path.basename(p)}`);
  fs.renameSync(p, old);
  fs.mkdirSync(p);
  for (const e of fs.readdirSync(old)) fs.renameSync(path.join(old, e), path.join(p, e));
  fs.rmdirSync(old);
}
const withGroup = (sddl: string, flags: string): string => `${sddl}(A;${flags};0x1200a9;;;${GROUP})`;
const settings = 'claude/settings.json';

/** What each mutation of an initialized Claude home must lead to, for the same home and (last column) for another one. */
const MUTATIONS: [string, HomeInitCode, string, (x: World) => void, boolean][] = [
  ['the home replaced by a folder with the same content', 'identity-changed', 'claude', (x) => replaceDir(x.at('claude')), true],
  ['the providers folder replaced', 'identity-changed', 'providers', (x) => replaceDir(x.at('providers')), true],
  ['a file replaced by one with the same content', 'identity-changed', settings, (x) => replaceFile(x.at(settings)), false],
  ['a file edited', 'content-changed', settings, (x) => fs.appendFileSync(x.at(settings), '\n'), false],
  ['the marker edited', 'content-changed', `claude/${HOME_MARKER_FILE}`, (x) => fs.writeFileSync(x.at(`claude/${HOME_MARKER_FILE}`), markerContent('grok')), false],
  ['a file missing', 'recorded-missing', settings, (x) => fs.rmSync(x.at(settings)), false],
  ['the home missing', 'recorded-missing', 'claude', (x) => fs.renameSync(x.at('claude'), path.join(x.w.root, 'elsewhere')), true],
  ['a file with a second hard link', 'unverified', settings, (x) => fs.linkSync(x.at(settings), path.join(x.w.root, 'second')), false],
  ['a file replaced by a folder', 'wrong-type', settings, (x) => { fs.rmSync(x.at(settings)); fs.mkdirSync(x.at(settings)); }, false],
  ['the home replaced by a file', 'wrong-type', 'claude', (x) => { fs.renameSync(x.at('claude'), path.join(x.w.root, 'elsewhere')); fs.writeFileSync(x.at('claude'), ''); }, true],
  ['the home is a link (lstat)', 'reparse-point', 'claude', (x) => { const to = path.join(x.w.root, 'elsewhere'); fs.renameSync(x.at('claude'), to); makeDirLink(to, x.at('claude')); }, true],
  ['the home is a reparse point (probe only)', 'reparse-point', 'claude', (x) => { x.sec.paths[x.at('claude')] = REPARSE; }, true],
  ['a file is a reparse point (probe only)', 'reparse-point', settings, (x) => { x.sec.paths[x.at(settings)] = REPARSE; }, false],
  ['the home cannot be read by the probe', 'unverified', 'claude', (x) => { x.sec.paths[x.at('claude')] = { attributes: null, sddl: null, error: 'attributes-unavailable' }; }, true],
  ['the home readable by another group', 'permissions-differ', 'claude', (x) => { x.sec.paths[x.at('claude')] = { sddl: withGroup(SDDL_HOME, 'OICIID') }; }, true],
  ['the home with its own (not inherited) list', 'permissions-differ', 'claude', (x) => { x.sec.paths[x.at('claude')] = { sddl: SDDL_A }; }, true],
  ['a file readable by another group', 'permissions-differ', settings, (x) => { x.sec.paths[x.at(settings)] = { sddl: withGroup(SDDL_PRIVATE_FILE, 'ID') }; }, false],
  ['a file with a protected list', 'permissions-differ', settings, (x) => { x.sec.paths[x.at(settings)] = { sddl: SDDL_PRIVATE_FILE.replace('D:AI', 'D:PAI') }; }, false],
  ['permissions unreadable', 'permissions-unknown', 'claude', (x) => { x.sec.paths[x.at('claude')] = { sddl: null, error: 'acl-unavailable' }; }, true],
  ['something else beside the homes', 'unexpected-entry', 'providers', (x) => writeFile(path.join(x.at('providers'), 'secret-name'), ''), true],
  ['another home nobody recorded', 'not-recorded', 'codex', (x) => fs.mkdirSync(x.at('codex')), true],
  ['the record cut short', 'record-damaged', 'creation record', (x) => fs.truncateSync(x.at(HOME_RECORD_FILE), fs.statSync(x.at(HOME_RECORD_FILE)).size - 3), true],
  ['the record edited', 'record-damaged', 'creation record', (x) => fs.writeFileSync(x.at(HOME_RECORD_FILE), fs.readFileSync(x.at(HOME_RECORD_FILE), 'utf8').replace('"seq":2', '"seq": 2')), true],
  ['the record empty', 'record-damaged', 'creation record', (x) => fs.writeFileSync(x.at(HOME_RECORD_FILE), ''), true],
  ['the record missing', 'not-recorded', 'providers', (x) => fs.rmSync(x.at(HOME_RECORD_FILE)), true],
  ['the record readable by another group', 'permissions-differ', 'creation record', (x) => { x.sec.paths[x.at(HOME_RECORD_FILE)] = { sddl: withGroup(SDDL_PRIVATE_FILE, 'ID') }; }, true],
  ['the record is a reparse point (probe only)', 'reparse-point', 'creation record', (x) => { x.sec.paths[x.at(HOME_RECORD_FILE)] = REPARSE; }, true],
  ['the record is a folder', 'wrong-type', 'creation record', (x) => { fs.rmSync(x.at(HOME_RECORD_FILE)); fs.mkdirSync(x.at(HOME_RECORD_FILE)); }, true],
  ['the Boardroom folder replaced', 'record-other-folder', 'creation record', (x) => replaceDir(x.app), true],
];

test('R38 changed identities, permissions, reparse points, content and entries: refused, and nothing is repaired', async (t) => {
  for (const [label, code, where, mutate, blocksOthers] of MUTATIONS) {
    await t.test(label, async () => {
      const x = await initialized('mutate');
      mutate(x);
      await refusesBefore(x, code, where);
      if (blocksOthers && where !== 'codex') await refusesBefore(x, code, where, 'codex');
      assert.ok(!(await preview(x)).out.includes('secret-name'));
    });
  }
  await t.test('homes that exist without a record are never adopted, whatever they hold', async () => {
    for (const make of [(x: World) => fs.mkdirSync(x.at('providers')), (x: World) => fileKeys('claude').forEach((k) => writeFile(x.at(k), k.endsWith(HOME_MARKER_FILE) ? markerContent('claude') : TEMPLATES.claude.find((q) => k.endsWith(q.fileName))!.content))]) {
      const x = world('adopt');
      make(x);
      await refusesBefore(x, 'not-recorded', 'providers');
    }
  });
});

class Crash extends Error {}
type Point = Parameters<NonNullable<HomeInitHooks['checkpoint']>>[0];
const POINTS: Point[] = ['observed', 'created', 'verified', 'recorded'];
const STEPS = ['creation record', ...CLAUDE];

test('R38 interrupted between any two writes: continued only from proven objects, otherwise refused', async (t) => {
  for (const step of STEPS) {
    for (const point of POINTS.filter((p) => !(step === 'creation record' && (p === 'verified' || p === 'recorded')))) {
      await t.test(`${point} ${step}`, async () => {
        const x = world('crash');
        x.hooks.checkpoint = (p, o) => {
          if (p === point && o === step) throw new Crash();
        };
        await assert.rejects(apply(x), Crash);
        delete x.hooks.checkpoint;
        assert.equal(x.locks.isHeld('writer'), false);
        if ((point === 'created' || point === 'verified') && step !== 'creation record') {
          // It exists, but nothing proves that Boardroom created it.
          await refusesBefore(x, 'not-recorded', step);
          return;
        }
        const existing = new Map([...snapshotTree(x.app)].filter(([k]) => !k.endsWith(HOME_RECORD_FILE)));
        const p = await preview(x);
        assert.equal(p.code, 0, p.out);
        const nothingYet = point === 'observed' && step === 'creation record';
        const complete = point === 'recorded' && step === CLAUDE.at(-1);
        assert.match(p.out, nothingYet ? /CAN BE INITIALIZED/ : complete ? /ALREADY INITIALIZED/ : /CAN BE CONTINUED\. What exists is proven, valid and unchanged/);
        const r = await apply(x);
        assert.equal(r.code, complete ? 3 : 0, r.out);
        const after = snapshotTree(x.app);
        for (const [k, v] of existing) assert.equal(after.get(k)?.content, v.content, `kept: ${k}`);
        assert.match((await preview(x)).out, /ALREADY INITIALIZED/);
      });
    }
  }
  await t.test('an interrupted home that was changed meanwhile is not continued', async () => {
    for (const [mutate, code, where] of [
      [(x: World) => writeFile(path.join(x.at('claude'), 'secret-name'), ''), 'unexpected-entry', 'claude'],
      [(x: World) => replaceDir(x.at('claude')), 'identity-changed', 'claude'],
      [(x: World) => fs.appendFileSync(x.at(`claude/${HOME_MARKER_FILE}`), ' '), 'content-changed', `claude/${HOME_MARKER_FILE}`],
    ] as [(x: World) => void, HomeInitCode, string][]) {
      const x = world('crash-mutate');
      x.hooks.checkpoint = (p, o) => {
        if (p === 'recorded' && o === `claude/${HOME_MARKER_FILE}`) throw new Crash();
      };
      await assert.rejects(apply(x), Crash);
      delete x.hooks.checkpoint;
      mutate(x);
      await refusesBefore(x, code, where);
    }
  });
});

test('R38 changes during a run are found before the next write; the run stops, keeps everything and claims nothing', async (t) => {
  /** Mutates at a checkpoint; returns the objects created before the stop. */
  const during = async (point: Point, step: string, mutate: (x: World) => void, code: HomeInitCode, where: string, o: Parameters<typeof world>[1] = {}): Promise<World> => {
    const x = world('during', o);
    let frozen: ReturnType<typeof snapshotTree> | null = null;
    x.hooks.checkpoint = (p, k) => {
      if (p !== point || k !== step) return;
      mutate(x);
      frozen = snapshotTree(x.w.root);
    };
    const r = await apply(x);
    assert.notEqual(frozen, null);
    refused(r.out, code, where);
    const none = !/^ {2}created /m.test(r.out);
    assert.equal(r.code, none ? 3 : 1, r.out);
    assert.match(r.out, none ? /RESULT: REFUSED\. Nothing was created/ : /RESULT: NOT COMPLETED\. Nothing was removed or repaired\. Do not remove, rename or repeat anything/);
    if (point === 'recorded' || point === 'created' || point === 'verified') assert.deepEqual(snapshotTree(x.w.root), frozen, 'no write after the change');
    assert.equal(x.locks.isHeld('writer'), false, 'the lock is released');
    assert.deepEqual(fs.readdirSync(r.reports), []);
    return x;
  };
  const cases: [string, Point, string, (x: World) => void, HomeInitCode, string, Parameters<typeof world>[1]?][] = [
    ['the home becomes readable by another group', 'recorded', 'claude', (x) => { x.sec.paths[x.at('claude')] = { sddl: withGroup(SDDL_HOME, 'OICIID') }; }, 'permissions-differ', 'claude'],
    ['the home becomes a reparse point (probe only)', 'recorded', 'claude', (x) => { x.sec.paths[x.at('claude')] = REPARSE; }, 'reparse-point', 'claude'],
    ['the home is replaced', 'recorded', 'claude', (x) => replaceDir(x.at('claude')), 'identity-changed', 'claude'],
    ['the Boardroom folder loses its private list', 'recorded', 'providers', (x) => { x.sec.paths[x.app] = { sddl: SDDL_HOME }; }, 'app-folder-not-private', 'Boardroom folder'],
    ['the session changes', 'recorded', 'providers', (x) => { x.sec.token = { ...TOKEN, elevated: true }; }, 'session-elevated', 'Boardroom folder'],
    ['Local is replaced around an unchanged Boardroom folder', 'recorded', 'providers', (x) => replaceDir(x.w.localAppData), 'chain-changed', 'Boardroom folder'],
    ['a known name appears in the Boardroom folder', 'recorded', 'providers', (x) => fs.mkdirSync(path.join(x.app, 'state')), 'app-folder-changed', 'Boardroom folder', { state: false }],
    ['an unknown entry appears in the home', 'recorded', `claude/${HOME_MARKER_FILE}`, (x) => writeFile(path.join(x.at('claude'), 'x'), ''), 'unexpected-entry', 'claude'],
    ['the record is replaced by an identical copy', 'recorded', 'claude', (x) => replaceFile(x.at(HOME_RECORD_FILE)), 'record-changed', 'creation record'],
    ['the record is replaced after the check: the opened file itself is checked before the first byte', 'verified', 'claude', (x) => replaceFile(x.at(HOME_RECORD_FILE)), 'record-write-failed', 'claude'],
    ['a new folder has other permissions', 'created', 'providers', (x) => { x.sec.paths[x.at('providers')] = { sddl: withGroup(SDDL_HOME, 'OICIID') }; }, 'permissions-differ', 'providers'],
    ['a new file is edited before it is verified', 'created', settings, (x) => fs.appendFileSync(x.at(settings), 'x'), 'content-changed', settings],
    // A-046-01: between an object's creation and its record line.
    ['unrecorded: Local is replaced', 'created', 'claude', (x) => replaceDir(x.w.localAppData), 'chain-changed', 'Boardroom folder'],
    ['unrecorded: a folder above becomes a reparse point (probe only)', 'created', 'claude', (x) => { x.sec.paths[x.w.localAppData] = REPARSE; }, 'chain-refused', 'Boardroom folder'],
    ['unrecorded: others may write to a folder above', 'created', settings, (x) => { x.sec.paths[x.w.localAppData] = { sddl: LOCAL_SDDL.replace('0x1200a9', 'FA') }; }, 'chain-refused', 'Boardroom folder'],
    ['unrecorded: the Boardroom folder loses its private list', 'created', 'claude', (x) => { x.sec.paths[x.app] = { sddl: SDDL_HOME }; }, 'app-folder-not-private', 'Boardroom folder'],
    ['unrecorded: the parent folder is replaced', 'created', 'claude', (x) => replaceDir(x.at('providers')), 'identity-changed', 'providers'],
    ['unrecorded: the parent folder is a link (lstat)', 'created', settings, (x) => { const to = path.join(x.w.root, 'elsewhere'); fs.renameSync(x.at('claude'), to); makeDirLink(to, x.at('claude')); }, 'reparse-point', 'claude'],
    ['unrecorded: the new file is readable by another group', 'created', settings, (x) => { x.sec.paths[x.at(settings)] = { sddl: withGroup(SDDL_PRIVATE_FILE, 'ID') }; }, 'permissions-differ', settings],
    ['unrecorded: the record is replaced by an identical copy', 'created', 'claude', (x) => replaceFile(x.at(HOME_RECORD_FILE)), 'record-changed', 'creation record'],
    ['unrecorded: the record gains a valid line', 'created', 'claude', (x) => fs.appendFileSync(x.at(HOME_RECORD_FILE), createdLine(2, { key: 'claude', type: 'directory', identity: { volumeSerial: '1', fileId: '2', creationTime: '3' }, sha256: null })), 'record-changed', 'creation record'],
    ['unrecorded: the record is readable by another group', 'created', 'claude', (x) => { x.sec.paths[x.at(HOME_RECORD_FILE)] = { sddl: withGroup(SDDL_PRIVATE_FILE, 'ID') }; }, 'permissions-differ', 'creation record'],
    ['unrecorded: the new folder itself is replaced', 'created', 'claude', (x) => replaceDir(x.at('claude')), 'identity-changed', 'claude'],
    ['unrecorded: the new file itself is replaced by an identical one', 'created', settings, (x) => replaceFile(x.at(settings)), 'identity-changed', settings],
    ['unrecorded: another home appears beside the new object', 'created', 'claude', (x) => fs.mkdirSync(x.at('codex')), 'not-recorded', 'codex'],
    ['unrecorded: a file of a known name appears in the new home', 'created', 'claude', (x) => writeFile(x.at(settings), TEMPLATES.claude[0]!.content), 'not-recorded', settings],
    ['unrecorded: an unknown entry appears beside the last file', 'created', CLAUDE.at(-1)!, (x) => writeFile(path.join(x.at('claude'), 'x'), ''), 'unexpected-entry', 'claude'],
    ['the record file appears at the last moment', 'observed', 'creation record', (x) => writeFile(x.at(HOME_RECORD_FILE), 'x'), 'appeared-before-creation', 'creation record'],
    ['the home appears at the last moment', 'observed', 'claude', (x) => fs.mkdirSync(x.at('claude')), 'appeared-before-creation', 'claude'],
    ['a file appears at the last moment', 'observed', settings, (x) => writeFile(x.at(settings), 'theirs'), 'appeared-before-creation', settings],
  ];
  for (const [label, point, step, mutate, code, where, o] of cases) await t.test(label, async () => void (await during(point, step, mutate, code, where, o)));

  await t.test('a file that appeared keeps its content', async () => {
    const x = await during('observed', settings, (y) => void writeFile(y.at(settings), 'theirs'), 'appeared-before-creation', settings);
    assert.equal(fs.readFileSync(x.at(settings), 'utf8'), 'theirs');
  });
  await t.test('the source changes after the preview part: nothing is created', async () => {
    const x = world('source');
    let n = 0;
    const before = snapshotTree(x.w.root);
    const r = await apply(x, 'claude', { fingerprint: () => (n++ === 0 ? FP : 'e'.repeat(16)) });
    assert.equal(r.code, 3);
    refused(r.out, 'source-changed');
    assert.deepEqual(snapshotTree(x.w.root), before);
  });
  await t.test('failed creations and a failed record line', async () => {
    const io = NODE_HOME_WRITE_IO;
    const fail = (): never => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' });
    };
    for (const [write, code, after] of [
      [{ ...io, mkdir: fail }, 'create-failed', null],
      [{ ...io, createFile: (p, b) => (p.endsWith('settings.json') ? (fs.writeFileSync(p, b.slice(0, 5)), fail()) : io.createFile(p, b)) }, 'create-failed', settings],
      [{ ...io, createFile: (p, b) => io.createFile(p, p.endsWith('settings.json') ? b.slice(0, 5) : b) }, 'create-failed', settings],
      [{ ...io, append: fail }, 'record-write-failed', 'providers'],
    ] as [NonNullable<HomeInitHooks['write']>, HomeInitCode, string | null][]) {
      const x = world('iofail');
      x.hooks.write = write;
      const r = await apply(x);
      assert.equal(r.code, 1);
      refused(r.out, code);
      delete x.hooks.write;
      // What the failure left behind is not proven, so it blocks; a clean failure can be continued.
      if (after !== null) await refusesBefore(x, 'not-recorded', after);
      else assert.equal((await apply(x)).code, 0);
    }
  });
  await t.test('created but not confirmed by readiness: said plainly, exit 1', async () => {
    const x = world('unconfirmed');
    // The probe answers the initialization, then gives nothing to the final assessment.
    const inner = x.probe.probe;
    x.probe.probe = async (files, req) => {
      const r = await inner(files, req);
      return x.locks.log.includes('release') ? { ...r, security: null } : r;
    };
    const r = await apply(x);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /CREATED BUT NOT CONFIRMED/);
  });
});

test('R38 every write, record lines included (A-046-01), follows its own fresh probe answer and complete root-to-leaf check, and is verified before the next', async () => {
  const x = world('fresh');
  const log: string[] = [];
  const io = NODE_HOME_WRITE_IO;
  const probe = x.probe.probe;
  x.probe.probe = (f, r) => (log.push('probe'), probe(f, r));
  x.hooks.realpath = (p) => (log.push('checked'), p); // reached only after both detections passed for the whole chain
  x.hooks.write = { mkdir: (p) => (log.push('write'), io.mkdir(p)), createFile: (p, b) => (log.push('write'), io.createFile(p, b)), append: (p, b, c) => (log.push('append'), io.append(p, b, c)) };
  assert.equal((await apply(x)).code, 0);
  const sequence = log.slice(0, log.lastIndexOf('checked') + 1).join(' ');
  const objects = Array.from({ length: CLAUDE.length }, () => 'write probe checked append probe checked').join(' ');
  // Preview part, first check under the lock, the record, every object: complete checks before the creation, before its record line and after it.
  assert.equal(sequence, `probe checked probe checked write probe checked ${objects}`);
  assert.deepEqual(x.locks.log, ['acquire:acquired', 'release']);
});

test('R38 one writer at a time: the same lock as the work-root creation', async () => {
  const x = world('race');
  const both = await Promise.all([apply(x), apply(x)]);
  assert.deepEqual(both.map((r) => r.code).sort(), [0, 3], both.map((r) => r.out).join('\n'));
  refused(both.find((r) => r.code === 3)!.out, 'writer-active');
  assert.match((await preview(x)).out, /ALREADY INITIALIZED/);
  // The lock fails only when it is really needed.
  const y = world('race2');
  y.hooks.lock = (): LockProvider => y.locks.provider('writer', { acquire: [{ kind: 'error', code: 'EPERM' }] });
  const r = await apply(y);
  assert.equal(r.code, 3);
  refused(r.out, 'writer-lock-unavailable');
  assert.deepEqual(fs.readdirSync(y.app), ['state']);
});

test('R38 personal configuration is never opened or copied, and no process is started', async () => {
  const x = world('personal');
  const personal = ['.claude/settings.json', '.claude/CLAUDE.md', '.claude/.credentials.json', '.claude/plugins/p.json', '.claude.json', '.codex/auth.json', '.grok/config.toml'].map((f) => writeFile(path.join(x.w.profile, ...f.split('/')), `{"k":"${PERSONAL_SENTINEL}"}`));
  const before = new Map(personal.map((p) => [p, fs.readFileSync(p, 'utf8')]));
  const { result, calls } = await withProcessRecorder(() => withFsRecorder(() => apply(x)));
  assert.equal(result.result.code, 0, result.result.out);
  assert.deepEqual(calls, []);
  assert.ok(!result.ops.some((o) => (o.op === 'open' || o.op === 'readFile') && personal.includes(o.path)), 'presence only');
  for (const [p, c] of before) assert.equal(fs.readFileSync(p, 'utf8'), c);
  for (const [k, v] of snapshotTree(x.app)) assert.ok(!v.content.includes(PERSONAL_SENTINEL), k);
});

test('R38 the initialization reaches no provider, process or application code, and its writes stay in one place', () => {
  const read = (rel: string): string => fs.readFileSync(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
  const walk = (start: string): string[] => {
    const seen = new Set<string>();
    const visit = (rel: string): void => {
      if (seen.has(rel)) return;
      seen.add(rel);
      const text = read(rel);
      assert.doesNotMatch(text, /await import\(|require\(/, `${rel}: no dynamic import`);
      for (const m of text.matchAll(/^(?:import|export)(?! type )[^;]*? from '(\.[^']+)'/gm)) visit(toRepoPath(path.posix.join(path.posix.dirname(rel), m[1]!)));
    };
    visit(start);
    return [...seen];
  };
  const starters = (files: string[]): string[] => files.filter((f) => /from 'node:(child_process|cluster|worker_threads)'/.test(read(f)));
  assert.deepEqual(starters(walk('src/readiness/home-init.ts')).filter((f) => f !== 'src/readiness/metadata-probe.ts'), []);
  const all = walk('tools/readiness/run.ts');
  assert.deepEqual(starters(all), ['src/readiness/metadata-probe.ts'], 'only the read-only probe');
  for (const f of all) assert.doesNotMatch(f, /^src\/(app|server)\/|spawn-attempt|^tools\/native|^test\/|helper-native|app-folder/, f);
  // No removal, rename, permission change or copy, and no folder creation that could reach the Boardroom folder.
  const own = read('src/readiness/home-init.ts');
  assert.doesNotMatch(own, /\b(rm|rmdir|unlink|rename|chmod|chown|copyFile|cp|truncate|symlink|link|writeFile|appendFile)(Sync)?\(/);
  assert.equal(own.match(/mkdirSync\(/g)!.length, 1);
  assert.doesNotMatch(own, /recursive: true/);
  for (const f of ['homes.ts', 'assess.ts', 'home-record.ts', 'inherited-file.ts']) assert.doesNotMatch(read(`src/readiness/${f}`), /mkdirSync|writeSync|writeFileSync|O_CREAT/, `${f} is read-only`);
  assert.doesNotMatch(read('tools/readiness/run.ts').split('const isMain')[1]!, /homeInit|fingerprint/, 'the entry point passes no test hook');
});

test('R38 the creation record accepts exactly what Boardroom writes', () => {
  const app = { volumeSerial: 'a1', fileId: '1', creationTime: '5' };
  const obj = (key: string, n: number) => ({ key, type: (key.includes('/') ? 'file' : 'directory') as 'file' | 'directory', identity: { ...app, fileId: String(n) }, sha256: key.includes('/') ? 'c'.repeat(64) : null });
  const lines = (...keys: string[]): string => startLine(app) + keys.map((k, i) => createdLine(i + 1, obj(k, i + 2))).join('');
  const ok = (t: string): boolean => parseHomeRecord(Buffer.from(t)) !== null;
  assert.ok(ok(lines()));
  assert.ok(ok(lines(...CLAUDE)));
  assert.ok(ok(lines(...CLAUDE, ...homeObjects('codex').slice(1).map((o) => o.key))));
  const good = lines(...CLAUDE);
  for (const [label, bad] of [
    ['empty', ''], ['no final newline', good.slice(0, -1)], ['blank line', `${good}\n`], ['no start', createdLine(0, obj('providers', 2))], ['two starts', startLine(app) + startLine(app)],
    ['order', lines('claude')], ['marker skipped', lines('providers', 'claude', settings)], ['duplicate', lines('providers', 'providers')], ['unknown object', lines('providers', 'other')], ['path escape', lines('providers', '../x')],
    ['sequence', startLine(app) + createdLine(2, obj('providers', 2))], ['type', good.replace('"type":"directory"', '"type":"file"')], ['extra field', good.replace('"seq":1,', '"seq":1,"x":1,')], ['CRLF', good.replace(/\n/g, '\r\n')], ['version', good.replace('"version":1', '"version":2')], ['identity', good.replace('"fileId":"2"', '"fileId":"zz"')], ['array', '[]\n'], ['null', 'null\n'],
  ] as const) assert.equal(ok(bad), false, label);
  assert.equal(parseHomeRecord(Uint8Array.of(0xff, 0x0a)), null);
});

test('R38 every refusal has a sanitized explanation and was exercised above', () => {
  assert.deepEqual((Object.keys(HOME_INIT_REFUSALS) as HomeInitCode[]).filter((c) => !covered.has(c)), []);
  for (const t of Object.values(HOME_INIT_REFUSALS)) assert.doesNotMatch(t, /[A-Za-z]:\\|S-1-|please|\bdelete\b|\bremove it\b/i);
});

/**
 * R37: the advisory S4 preview (Assignment 009A): the proposed contract J
 * (D-3: AM-1 with AM-4/G10) and the private Boardroom folder (AM-2),
 * evaluated read-only beside the accepted contract J. Confined fixtures
 * and synthetic access lists only (EC-2): the shapes follow the Windows
 * evidence of 005B.3F (profile owned by SYSTEM; another local group may
 * read the profile chain), with synthetic SIDs. Nothing here is Windows
 * evidence and nothing here approves or performs a creation.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateContractD } from '../../src/readiness/sddl.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { readiness, world, type World } from '../s3/support/integration-world.ts';
import { bindDrive, mockProbe, REPARSE, SDDL_A, SDDL_HOME, SDDL_PRIVATE_FILE, SID, securityFixture, type SecurityFixtureOptions, tempDir, TOKEN, WORK_ROOT } from './helpers.ts';

const GROUP = 'S-1-5-21-4444444444-5555555555-6666666666-1010';
const CAPABILITY = 'S-1-15-3-1024-1065365936-1281604716-3511738428-1654721687-432734479-3232135806-4053264122-3456934681';
const OWN = `(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;${SID.user})`;
const READ = `(A;OICI;0x1200a9;;;${GROUP})`;
/** The profile chain as observed: SYSTEM owns the profile; another group reads it all. */
const PROFILE = `O:SYG:SYD:P${OWN}${READ}(A;;0x100020;;;${CAPABILITY})`;
const LOCAL = `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${SID.user})(A;OICIID;0x1200a9;;;${GROUP})`;
/** What an ordinary mkdir below that Local would inherit. */
const PLAIN_CHILD = LOCAL;

const P = (x: World) => ({ profile: x.w.profile, appData: path.dirname(x.w.localAppData), local: x.w.localAppData, boardroom: x.loc.folders[0]!, state: x.loc.stateDir });

/** Access lists of the observed chain, with replacements by component. */
function observed(x: World, over: Partial<Record<'profile' | 'appData' | 'local' | 'boardroom' | 'state', string>> = {}): SecurityFixtureOptions {
  const p = P(x);
  const paths: NonNullable<SecurityFixtureOptions['paths']> = { [p.profile]: { sddl: over.profile ?? PROFILE }, [p.appData]: { sddl: over.appData ?? LOCAL }, [p.local]: { sddl: over.local ?? LOCAL } };
  for (const k of ['boardroom', 'state'] as const) if (over[k] !== undefined) paths[p[k]] = { sddl: over[k]! };
  return { paths };
}
const preview = async (x: World, s: SecurityFixtureOptions) => (await readiness(x, {}, s)).environment.s4Preview;

test('R37-01 the observed profile chain: the accepted contract J refuses, the proposed one holds, and no status changes', async () => {
  const x = world('r37-01');
  const a = await readiness(x, {}, observed(x));
  const e = a.environment;
  assert.equal(e.workRootJournal.chain.status, 'FAILS', 'the accepted rule still refuses');
  assert.equal(e.workRootJournal.trust, 'UNTRUSTED');
  const s = e.s4Preview;
  assert.deepEqual([s.currentChain, s.proposedChain.status, s.creationRights, s.boardroomFolder, s.feasibility], ['FAILS', 'HOLDS', 'PASS', 'absent', 'FEASIBLE_IF_APPROVED'], JSON.stringify(s));
  assert.equal(s.steps.length, 3);
  assert.deepEqual([s.authoritative, s.creationAuthorized], [false, false]);
  assert.notEqual(e.workRoot.status, 'OK');
  for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_NON_MODEL_COMMANDS');
  assert.ok(!fs.existsSync(P(x).boardroom) && !fs.existsSync(x.drive.hostOf(WORK_ROOT)), 'nothing was created');
});

test('R37-02 each unsafe profile chain is refused or undetermined, never feasible', async (t) => {
  const foreign = (mask: string, flags = '') => `(A;${flags};${mask};;;${GROUP})`;
  const cases: [string, Parameters<typeof observed>[1], 'NOT_FEASIBLE' | 'UNDETERMINED', RegExp][] = [
    ['another principal may create folders in Local', { local: LOCAL + foreign('0x4') }, 'NOT_FEASIBLE', /G10/],
    ['another principal may create files in Local', { local: LOCAL + foreign('0x2') }, 'NOT_FEASIBLE', /G10/],
    ['another principal may delete children of Local', { local: LOCAL + foreign('0x40') }, 'NOT_FEASIBLE', /G9/],
    ['another principal may delete AppData', { appData: LOCAL + foreign('SD') }, 'NOT_FEASIBLE', /G9/],
    ['another principal may change the profile permissions', { profile: PROFILE + foreign('WD') }, 'NOT_FEASIBLE', /G9/],
    ['the profile belongs to another account', { profile: PROFILE.replace('O:SY', `O:${SID.otherUser}`) }, 'NOT_FEASIBLE', /A-3A-1/],
    ['a null access list on Local', { local: `O:${SID.user}D:NO_ACCESS_CONTROL` }, 'NOT_FEASIBLE', /G9|G10/],
    ['an unreadable access list on Local', { local: 'not a descriptor' }, 'UNDETERMINED', /could not be evaluated/],
  ];
  for (const [name, over, want, why] of cases) {
    await t.test(name, async () => {
      const x = world('r37-02');
      const s = await preview(x, observed(x, over));
      assert.equal(s.feasibility, want, JSON.stringify(s));
      assert.match(s.reasons.join(' '), why);
      assert.deepEqual(s.steps, []);
    });
  }
  await t.test('a reparse point in the chain', async () => {
    const x = world('r37-02r');
    const o = observed(x);
    o.paths![P(x).appData] = { ...REPARSE };
    assert.equal((await preview(x, o)).feasibility, 'NOT_FEASIBLE');
  });
  await t.test('an elevated token evaluates nothing', async () => {
    const x = world('r37-02e');
    const s = await preview(x, { ...observed(x), token: { ...TOKEN, elevated: true } });
    assert.deepEqual([s.feasibility, s.creationRights], ['UNDETERMINED', 'NOT_EVALUATED']);
  });
});

test('R37-03 the Boardroom folder: an ordinary folder inherits the foreign read entry and is refused; a private one lets its children inherit privacy', async () => {
  const x = world('r37-03');
  fs.mkdirSync(P(x).boardroom);
  const bad = await preview(x, observed(x, { boardroom: PLAIN_CHILD }));
  assert.deepEqual([bad.boardroomFolder, bad.feasibility], ['refused', 'NOT_FEASIBLE']);
  assert.match(bad.reasons.join(' '), /never repairs or adopts/);
  // Created with the helper's private descriptor (contract A form); state\ is an ordinary folder inside it.
  fs.mkdirSync(P(x).state);
  const good = await preview(x, observed(x, { boardroom: SDDL_A, state: SDDL_HOME }));
  assert.deepEqual([good.currentChain, good.proposedChain.status, good.boardroomFolder, good.feasibility], ['FAILS', 'HOLDS', 'private', 'FEASIBLE_IF_APPROVED']);
  assert.match(good.steps[0]!, /existing private/);
  // The same inheritance satisfies contract D for the later provider homes; the ordinary form does not.
  assert.equal(evaluateContractD(SDDL_HOME, { token: TOKEN }).outcome, 'MET');
  assert.equal(evaluateContractD(PLAIN_CHILD, { token: TOKEN }).outcome, 'NOT_MET');
  // A readable state folder below a private Boardroom folder is refused too.
  assert.equal((await preview(x, observed(x, { boardroom: SDDL_A, state: PLAIN_CHILD }))).feasibility, 'NOT_FEASIBLE');
});

test('R37-04 the work root: an existing folder, a refused location and an existing journal are never feasible', async () => {
  const x = world('r37-04');
  fs.mkdirSync(x.drive.hostOf(WORK_ROOT));
  const s = await preview(x, observed(x));
  assert.equal(s.feasibility, 'NOT_FEASIBLE');
  assert.match(s.reasons.join(' '), /already exists/);
  // V8: a provider instruction file above the work root.
  const y = world('r37-04b');
  fs.writeFileSync(path.join(y.drive.hostOf('C:\\'), 'CLAUDE.md'), 'synthetic');
  assert.notEqual((await preview(y, observed(y))).feasibility, 'FEASIBLE_IF_APPROVED');
  // V5: a work root inside the profile.
  const inside = (await readiness(y, { workRootOverride: path.join(y.w.profile, 'work') }, observed(y))).environment.s4Preview;
  assert.notEqual(inside.feasibility, 'FEASIBLE_IF_APPROVED');
  // A journal exists: present, never read by the preview.
  const z = world('r37-04c');
  fs.mkdirSync(P(z).state, { recursive: true });
  fs.writeFileSync(z.loc.file, 'not read');
  const o = observed(z, { boardroom: SDDL_A, state: SDDL_HOME });
  o.paths![z.loc.file] = { sddl: SDDL_PRIVATE_FILE };
  const j = await preview(z, o);
  assert.deepEqual([j.proposedChain.status, j.feasibility], ['HOLDS', 'UNDETERMINED']);
});

test('R37-05 the report: advisory section, sanitized, and absent evidence is not evaluated', async () => {
  const x = world('r37-06');
  const run = async (args: string[]) => {
    const out = tempDir('r37-out');
    const io = { stdout: () => undefined, stderr: () => undefined };
    const deps = { env: x.w.env, platform: 'win32' as const, homeDir: x.w.profile, probe: bindDrive(mockProbe(() => null, null, securityFixture(observed(x))), x.drive), workRootIo: x.drive, journalWriterPresence: async () => ({ kind: 'none' as const }) };
    assert.equal(await runReadiness([...args, '--out', out], io, deps), 0);
    const text = (ext: string) => fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith(ext))!), 'utf8');
    return { md: text('.md'), json: text('.json') };
  };
  const r = await run(['--work-root', WORK_ROOT]);
  assert.ok(r.md.includes('## S4 preview (advisory)') && r.md.includes('**FEASIBLE_IF_APPROVED**') && r.md.includes('It authorizes nothing'));
  assert.ok(r.md.includes('| %LOCALAPPDATA%\\Boardroom | absent |'));
  for (const t of [r.md, r.json]) {
    assert.ok(!t.includes('tester') && !t.includes(x.w.root));
    assert.doesNotMatch(t, /S-1-\d+(-\d+)+/);
  }
  assert.ok((await run([])).md.includes('| Feasibility | **NOT_EVALUATED** |'), 'no work root configured');
});

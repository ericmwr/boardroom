/**
 * R37: contract J on a profile chain other principals may read (Assignment
 * 009B, owner decision S4-1: D-3 with AM-1 and AM-4/G10). It replaces the
 * 009A preview tests: the proposed rule is the production rule now.
 * Confined fixtures and synthetic access lists only (EC-2): the shapes
 * follow the Windows evidence of 005B.3F (profile owned by SYSTEM; another
 * local group may read the chain), with synthetic SIDs. Nothing here is
 * Windows evidence.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateContractD } from '../../src/readiness/sddl.ts';
import { readiness, world, type World } from '../s3/support/integration-world.ts';
import { REPARSE, SDDL_A, SDDL_HOME, SID, type SecurityFixtureOptions, TOKEN, WORK_ROOT } from './helpers.ts';

const GROUP = 'S-1-5-21-4444444444-5555555555-6666666666-1010';
const CAPABILITY = 'S-1-15-3-1024-1065365936-1281604716-3511738428-1654721687-432734479-3232135806-4053264122-3456934681';
const OWN = `(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;${SID.user})`;
const PROFILE = `O:SYG:SYD:P${OWN}(A;OICI;0x1200a9;;;${GROUP})(A;;0x100020;;;${CAPABILITY})`;
const LOCAL = `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${SID.user})(A;OICIID;0x1200a9;;;${GROUP})`;
/** What an ordinary mkdir below that Local would inherit. */
const PLAIN_CHILD = LOCAL;

const P = (x: World) => ({ profile: x.w.profile, appData: path.dirname(x.w.localAppData), local: x.w.localAppData, boardroom: x.loc.folders[0]!, state: x.loc.stateDir });
function observed(x: World, over: Partial<Record<'profile' | 'appData' | 'local' | 'boardroom' | 'state', string>> = {}): SecurityFixtureOptions {
  const p = P(x);
  const paths: NonNullable<SecurityFixtureOptions['paths']> = { [p.profile]: { sddl: over.profile ?? PROFILE }, [p.appData]: { sddl: over.appData ?? LOCAL }, [p.local]: { sddl: over.local ?? LOCAL } };
  for (const k of ['boardroom', 'state'] as const) if (over[k] !== undefined) paths[p[k]] = { sddl: over[k]! };
  return { paths };
}
const chain = async (x: World, s: SecurityFixtureOptions) => (await readiness(x, {}, s)).environment.workRootJournal.chain;

test('R37-01 a chain others may read but not change holds, and grants nothing', async () => {
  const x = world('r37-01');
  const a = await readiness(x, {}, observed(x));
  const j = a.environment.workRootJournal;
  assert.deepEqual([j.chain.status, j.trust], ['HOLDS', 'ABSENT'], j.chain.reason);
  assert.equal(a.environment.workRoot.status, 'ABSENT');
  for (const p of a.providers) assert.notEqual(p.readiness, 'READY_FOR_NON_MODEL_COMMANDS');
  assert.ok(!fs.existsSync(P(x).boardroom) && !fs.existsSync(x.drive.hostOf(WORK_ROOT)), 'readiness created nothing');
});

test('R37-02 every unsafe profile chain is refused or undetermined', async (t) => {
  const foreign = (mask: string) => `(A;;${mask};;;${GROUP})`;
  const cases: [string, Parameters<typeof observed>[1], 'FAILS' | 'UNCERTAIN', RegExp][] = [
    ['another principal may create folders in Local', { local: LOCAL + foreign('0x4') }, 'FAILS', /G10.*foreign-create-rights/],
    ['another principal may create files in Local', { local: LOCAL + foreign('0x2') }, 'FAILS', /G10.*foreign-create-rights/],
    ['an undecidable creation entry on Local', { local: `${LOCAL}(OA;;0x4;;;${GROUP})` }, 'UNCERTAIN', /./],
    ['another principal may delete children of Local', { local: LOCAL + foreign('0x40') }, 'FAILS', /G9/],
    ['another principal may delete AppData', { appData: LOCAL + foreign('SD') }, 'FAILS', /G9/],
    ['another principal may change the profile permissions', { profile: PROFILE + foreign('WD') }, 'FAILS', /G9/],
    ['the profile belongs to another account', { profile: PROFILE.replace('O:SY', `O:${SID.otherUser}`) }, 'FAILS', /A-3A-1/],
    ['a null access list on Local', { local: `O:${SID.user}D:NO_ACCESS_CONTROL` }, 'FAILS', /G9/],
    ['an unreadable access list on Local', { local: 'not a descriptor' }, 'UNCERTAIN', /could not be evaluated/],
  ];
  for (const [name, over, want, why] of cases) {
    await t.test(name, async () => {
      const x = world('r37-02');
      const c = await chain(x, observed(x, over));
      assert.equal(c.status, want, c.reason);
      assert.match(c.reason, why);
    });
  }
  await t.test('G10 applies to Local only: creation rights on AppData without delete rights do not reach Local', async () => {
    const x = world('r37-02a');
    assert.equal((await chain(x, observed(x, { appData: LOCAL + foreign('0x4') }))).status, 'HOLDS');
  });
  await t.test('a reparse point in the chain', async () => {
    const x = world('r37-02r');
    const o = observed(x);
    o.paths![P(x).appData] = { ...REPARSE };
    assert.equal((await chain(x, o)).status, 'FAILS');
  });
  await t.test('an elevated token evaluates nothing', async () => {
    const x = world('r37-02e');
    assert.equal((await chain(x, { ...observed(x), token: { ...TOKEN, elevated: true } })).status, 'UNCERTAIN');
  });
});

test('R37-03 Boardroom-owned folders stay strictly private', async () => {
  const x = world('r37-03');
  fs.mkdirSync(P(x).boardroom);
  const bad = await chain(x, observed(x, { boardroom: PLAIN_CHILD }));
  assert.equal(bad.status, 'FAILS');
  assert.match(bad.reason, /not-private/);
  assert.match((await chain(x, observed(x, { boardroom: SDDL_A.replace(`O:${SID.user}`, 'O:SY') }))).reason, /wrong-owner/, 'the wider owner set is for the profile chain only');
  fs.mkdirSync(P(x).state);
  assert.equal((await chain(x, observed(x, { boardroom: SDDL_A, state: SDDL_HOME }))).status, 'HOLDS');
  assert.equal((await chain(x, observed(x, { boardroom: SDDL_A, state: PLAIN_CHILD }))).status, 'FAILS');
  // The same inheritance satisfies contract D for the later provider homes; the ordinary form does not.
  assert.equal(evaluateContractD(SDDL_HOME, { token: TOKEN }).outcome, 'MET');
  assert.equal(evaluateContractD(PLAIN_CHILD, { token: TOKEN }).outcome, 'NOT_MET');
});

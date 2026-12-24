/**
 * S30: design R fixture parent (Assignment 005B.3F.2; D-2 approved by
 * Eric; plan 005B.3F.1A sections 1.2 to 1.4): G10 (T-01 to T-03), the two
 * sources of the Local folder, the real Local chain (T-04), the path budget
 * of the layout, and production contract J unchanged (T-12). EC-2 only:
 * POSIX folders stand in for the Local chain and the owner/access facts are
 * simulated; nothing here is Windows or NTFS evidence.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { journalLocationAt } from '../../src/workroot/journal-location.ts';
import { CONTAINER_UNITS, CASE_BASE_UNITS, layoutLengths, LONGEST_CASE_TARGET, MAX_TARGET_UNITS, resolveLocal, verifyLocalParent } from '../native-s3/support/container.ts';
import { evaluateCreationRights } from '../native-s3/support/g10.ts';
import { type Call, containerSim, fakeTemp, faults, OTHER, posixContainerPorts, PRIVATE_SDDL, removeTemp, TOKEN, USER } from './support/native-fixture-ports.ts';
import { sfs } from './support/sim-namespace.ts';
import { toRepoPath } from './support/repo-paths.ts';
import { sourceSha256 } from './support/source-text.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

const REPO = nodePath.resolve(import.meta.dirname, '..', '..');
const ctx = { token: TOKEN };
const local = (aces: string, owner = 'SY') => `O:${owner}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${USER})${aces}`;
const CODEX = 'S-1-5-21-4444444444-5555555555-6666666666-1010'; // stands in for CodexSandboxUsers: just another principal
const CAP = 'S-1-15-3-1024-1065365936-1281604716-3511738428-1654721687-432734479-3232135806-4053264122-3456934681';

test('T-01 G10: a foreign creation right on Local fails; read and traverse pass; nobody is trusted by name', () => {
  assert.equal(evaluateCreationRights(local(''), ctx).verdict, 'PASS');
  assert.equal(evaluateCreationRights(local(`(A;OICIID;0x1200a9;;;${CODEX})(A;;0x100020;;;${CAP})(A;OICIID;0x1200a9;;;BU)`), ctx).verdict, 'PASS', 'read/execute and traverse entries create nothing');
  for (const [mask, right] of [['0x2', 'FILE_ADD_FILE'], ['0x4', 'FILE_ADD_SUBDIRECTORY'], ['GW', 'GENERIC_WRITE'], ['GA', 'GENERIC_ALL'], ['FA', 'FILE_ADD_FILE'], ['0x1301bf', 'FILE_ADD_FILE'], ['0x1200ad', 'FILE_ADD_SUBDIRECTORY']] as const) {
    for (const who of [CODEX, CAP, 'BU', 'AU', 'WD', OTHER]) {
      const r = evaluateCreationRights(local(`(A;;${mask};;;${who})`), ctx);
      assert.equal(r.verdict, 'FAIL', `${mask} for ${who}`);
      assert.ok(r.findings.some((f) => f.includes(right)), `${mask} names ${right}`);
    }
  }
  // The three trusted principals may hold anything.
  for (const who of ['SY', 'BA', USER]) assert.equal(evaluateCreationRights(local(`(A;;GA;;;${who})`), ctx).verdict, 'PASS', who);
  // Deny entries only remove rights.
  assert.equal(evaluateCreationRights(local(`(D;;FA;;;${CODEX})`), ctx).verdict, 'PASS');
  assert.equal(evaluateCreationRights('O:SYD:NO_ACCESS_CONTROL', ctx).verdict, 'FAIL', 'a null DACL lets everyone create');
});

test('T-02 G10: an inherit-only foreign creation entry is ignored for Local itself; the same entry made effective fails', () => {
  assert.equal(evaluateCreationRights(local(`(A;OICIIOID;0x1301bf;;;${CODEX})`), ctx).verdict, 'PASS', 'inherit-only: applies to children only');
  assert.equal(evaluateCreationRights(local(`(A;OICIID;0x1301bf;;;${CODEX})`), ctx).verdict, 'FAIL', 'effective and inherited');
  assert.equal(evaluateCreationRights(local(`(A;OICI;0x1301bf;;;${CODEX})`), ctx).verdict, 'FAIL', 'effective and explicit');
});

test('T-03 G10: missing, unparseable, unknown-type, object or callback evidence is UNCERTAIN, never PASS', () => {
  const unc = (sddl: string | null, why: string, c: Parameters<typeof evaluateCreationRights>[1] = ctx) => assert.equal(evaluateCreationRights(sddl, c).verdict, 'UNCERTAIN', why);
  unc(null, 'descriptor not read');
  unc('not an sddl', 'unparseable');
  unc('O:SY', 'no DACL');
  unc(local(''), 'no token', { token: null });
  unc(local(''), 'elevated token', { token: { ...TOKEN, elevated: true } });
  unc(local(`(OA;;0x4;;;${CODEX})`), 'object entry with a creation right');
  unc(local(`(XA;;0x2;;;${CODEX};(x))`), 'callback entry with a creation right');
  unc(local(`(A;;0x10000000000;;;${CODEX})`), 'bits outside the file-system set');
  // A FAIL is never softened by an uncertain entry.
  assert.equal(evaluateCreationRights(local(`(OA;;0x4;;;${CODEX})(A;;0x4;;;${CODEX})`), ctx).verdict, 'FAIL');
});

test('Local from two sources: both required, plain, and naming the same folder (source disagreement refuses)', () => {
  const L = 'C:\\Users\\abcdefgh\\AppData\\Local';
  assert.deepEqual(resolveLocal(L, L, 'win32'), { ok: true, local: L });
  assert.deepEqual(resolveLocal(L, L.toUpperCase(), 'win32'), { ok: true, local: L }, 'ASCII case only');
  const no = (env: string | undefined, known: string | null, re: RegExp) => {
    const r = resolveLocal(env, known, 'win32');
    assert.equal(r.ok, false, `${String(env)} / ${String(known)}`);
    assert.match((r as { reason: string }).reason, re);
  };
  no(undefined, L, /LOCALAPPDATA is not set/);
  no('', L, /LOCALAPPDATA is not set/);
  no(L, null, /known-folder source .* could not be read/);
  no(L, 'C:\\Users\\other\\AppData\\Local', /disagree/);
  no(L, `${L}\\Temp`, /disagree/);
  no(L, 'D:\\Users\\abcdefgh\\AppData\\Local', /disagree/);
  no(`${L}\\`, L, /not a plain absolute/);
  no('C:\\Users\\x\\..\\y', L, /not a plain absolute/);
  no('relative\\Local', L, /not a plain absolute/);
  no(L, 'C:\\Users\\abcdefgh\\AppData\\Local\\..\\Local', /known-folder Local path is not a plain/);
});

async function chainSetup(mod: (f: ReturnType<typeof faults>, local: string, root: string) => void = () => undefined) {
  const root = fakeTemp();
  const L = path.join(root, 'L');
  sfs.mkdirSync(L);
  const f = faults();
  const sim = containerSim();
  mod(f, L, root);
  const calls: Call[] = [];
  const ports = posixContainerPorts(L, f, sim, calls);
  return {
    root,
    local: L,
    f,
    sim,
    ports,
    calls,
    done: () => {
      sfs.rmdirSync(L);
      removeTemp(root);
    },
  };
}

test('T-04 the real Local chain: owner set (SYSTEM-owned profile passes as an ancestor), G9, G10, both detections, token; nothing created', async () => {
  const s = await chainSetup((f, L, root) => f.sddl.set(path.dirname(root), `O:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)(A;;0x100020;;;${CAP})`));
  try {
    const v = await verifyLocalParent(s.ports);
    assert.equal(v.ok, true, v.ok ? '' : v.reason);
    const ok = v as Extract<typeof v, { ok: true }>;
    assert.equal(ok.v.local.path, s.local);
    assert.equal(ok.v.facts.length, s.local.split('/').length, 'every component, root first');
    assert.equal(ok.v.facts.at(-1)!.g10, 'PASS');
    assert.ok(ok.v.facts.some((x) => x.owner === 'system'), 'a SYSTEM-owned ancestor is in the accepted owner set');
    assert.ok(!s.calls.some((c) => c.op === 'mkdir' || c.op === 'createPrivate'), 'verification creates nothing');
    // In a fixture world below the container, the real profile chain is an ancestor of the fixture profile (contract J unchanged).
    const fixtureProfile = path.join(s.local, 'br-s3-x', 'b-y', 'u', 'prof');
    const jl = journalLocationAt(path.join(fixtureProfile, 'lad'), fixtureProfile, 'linux');
    assert.ok(jl.ok);
    for (const c of jl.location.chain) if (fixtureProfile.startsWith(`${c.path}/`) || c.path === '/') assert.equal(c.role, 'ancestor', c.path);
  } finally {
    s.done();
  }
  const refusals: [string, (f: ReturnType<typeof faults>, L: string, root: string) => void, RegExp][] = [
    ['G10 FAIL on Local (G9 passes: no delete or ownership right)', (f, L) => f.sddl.set(L, `${PRIVATE_SDDL}(A;OICI;0x1200ad;;;${CODEX})`), /Local: G10 FAIL/],
    ['G10 UNCERTAIN on Local', (f, L) => f.sddl.set(L, `${PRIVATE_SDDL}(OA;;0x4;;;${CODEX})`), /Local: G10 UNCERTAIN/],
    ['G9 FAIL on an ancestor', (f, L, root) => f.sddl.set(root, `O:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;0x1301bf;;;${CODEX})`), /G9 FAIL/],
    ['owner outside the set', (f, L, root) => f.sddl.set(root, `O:${OTHER}D:PAI(A;OICI;FA;;;SY)`), /outside the accepted owner set/],
    ['owner unreadable', (f, L) => f.sddl.set(L, null), /could not be read/],
    ['elevated token', (f) => (f.token = { ...TOKEN, elevated: true }), /elevated/],
    ['no token', (f) => (f.token = null), /token could not be read/],
    ['probe reports a reparse point', (f, L) => f.reparse.add(L), /second detection/],
    ['probe attributes unreadable', (f, L, root) => f.noAttributes.add(root), /second detection/],
    ['resolves elsewhere', (f, L) => f.realpathOverride.set(L, '/elsewhere'), /link, junction, subst drive or short name/],
    ['ancestor not inspectable', (f, L, root) => f.lstatError.set(root, 'EACCES'), /cannot be inspected \(EACCES\)/],
    ['two sources disagree', (f) => (f.env.LOCALAPPDATA = '/somewhere/else'), /disagree/],
    ['LOCALAPPDATA unset', (f) => (f.env.LOCALAPPDATA = undefined), /not set/],
  ];
  for (const [label, mod, re] of refusals) {
    const r = await chainSetup(mod);
    try {
      const v = await verifyLocalParent(r.ports);
      assert.equal(v.ok, false, label);
      assert.match((v as { reason: string }).reason, re, label);
      assert.ok(!r.calls.some((c) => c.op === 'mkdir' || c.op === 'createPrivate'), `${label}: nothing created`);
    } finally {
      r.done();
    }
  }
  // Contradictory evidence: a component replaced between the first lstat and the re-check refuses.
  const c = await chainSetup();
  try {
    let n = 0;
    const lstat = c.ports.lstat;
    const ports = { ...c.ports, lstat: (p: string) => {
        const st = lstat(p);
        return p === c.local && ++n === 2 ? { ...st, identity: { ...st.identity, ino: st.identity.ino + 1n } } : st;
      } };
    const v = await verifyLocalParent(ports);
    assert.equal(v.ok, false);
    assert.match((v as { reason: string }).reason, /changed during verification \(contradictory evidence\)/);
  } finally {
    c.done();
  }
});

test('path budget: container L+31, base L+58, longest target L+67 within 100 units; Local up to 33 fits, 34 does not', () => {
  assert.equal(MAX_TARGET_UNITS, 100);
  assert.equal(CONTAINER_UNITS, 31);
  assert.equal(CASE_BASE_UNITS, 27);
  assert.equal(LONGEST_CASE_TARGET, 8, 'w06m\\w06 and w07j\\w07 (005B.3F.2 shortened the fixed names)');
  assert.deepEqual(layoutLengths(31), { local: 31, container: 62, base: 89, longestTarget: 98, fits: true, maxLocal: 33 }, 'a representative 31-unit Local (C:\\Users\\<8 letters>\\AppData\\Local)');
  assert.equal(layoutLengths(33).longestTarget, 100);
  assert.equal(layoutLengths(33).fits, true, 'exactly 100 units');
  assert.equal(layoutLengths(34).longestTarget, 101);
  assert.equal(layoutLengths(34).fits, false, 'one over');
  // Every fixed name below a base in stage C and D cases is within the budget.
  for (const f of ['stage-c.ts', 'stage-d-helper.ts', 'stage-d-routine.ts']) {
    const text = hostFs.readFileSync(nodePath.join(REPO, 'test', 'native-s3', 'cases', f), 'utf8');
    for (const m of text.matchAll(/b\.abs\('([^']+)'\)/g)) {
      const rel = m[1]!.replace(/\\\\/g, '\\');
      if (/attempts|usability/.test(rel)) continue; // inside a created work root, never a helper target
      assert.ok(rel.length <= LONGEST_CASE_TARGET, `${f}: ${rel} (${rel.length} units)`);
    }
  }
});

test('T-12 production contract J, G9 and the journal location change only by an approved assignment', () => {
  // Content identity of the production modules. 009B re-pinned the location and evidence modules for the approved
  // amendment S4-1 (D-3: AM-1 with AM-4/G10); sddl.ts (G9, contracts A to D) is still the PR #14 (05f637c) content.
  // 005B.3F.3G (A-032-04): hashed with LF line endings (the source fingerprint's convention), so a CRLF
  // checkout of unchanged source matches; any other byte change still fails. The pins are unchanged.
  for (const [f, want] of Object.entries(JOURNAL_PINS)) {
    const got = sourceSha256(nodePath.join(REPO, f));
    assert.equal(got, want, `${f} changed`);
  }
  for (const dir of ['src', 'tools/readiness']) {
    for (const f of hostFs.readdirSync(nodePath.join(REPO, dir), { recursive: true }) as string[]) {
      if (!f.endsWith('.ts')) continue;
      const t = hostFs.readFileSync(nodePath.join(REPO, dir, f), 'utf8');
      const at = `${dir}/${toRepoPath(f)}`;
      // The fixture module stays fixture-only; production G10 lives in one pure module, used by contract J only (009B).
      assert.doesNotMatch(t, /evaluateCreationRights|native-s3\/support\/g10|from '[^']*test\//, `${at}: never the fixture rule`);
      if (/creation-rights\.ts'/.test(t)) assert.equal(at, 'src/readiness/journal-evidence.ts', 'G10 has one consumer');
      if (/\bG10\b/.test(t)) assert.ok(['src/readiness/creation-rights.ts', 'src/readiness/journal-evidence.ts', 'src/workroot/journal-location.ts'].includes(at), `${at}: names G10`);
    }
  }
});

/** SHA-256 of the production contract J modules, with LF line endings as committed (sddl.ts: 05f637c; the others: 009B). */
const JOURNAL_PINS: Record<string, string> = {
  'src/workroot/journal-location.ts': 'e4a4b9eb7db72d8ae304245e35e116d7af0964e325b0d0ae0252db790a40f0c4',
  'src/readiness/journal-evidence.ts': '125757697a38db37fbb46c86a7fb1b53a620b32f8ae00cff618ab82eaa4632f8',
  'src/readiness/sddl.ts': '1abca373dea7f52ede1a181db715748811aa25aceb7c13de92c51518ba977c6a',
};

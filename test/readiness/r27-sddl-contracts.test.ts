/**
 * Assignment 005B.2B (S2): strict SDDL parsing and the permission contracts
 * A to D and rule G9 on injected security descriptors (RW-L10, RW-L30 and
 * RW-L31 parser portion, RW-L32, RW-L33, RW-L34). Pure functions: no file
 * system, no process. These are access-list checks, not an effective-access
 * calculation (ADR-007 section 5.5).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateAncestorRights, evaluateContractA, evaluateContractD, evaluateInheritedContract, parseSddl, PrincipalClassifier, type EvaluationContext } from '../../src/readiness/sddl.ts';
import { SDDL_A, SDDL_B, SDDL_DEFAULT_INHERITED, SDDL_DRIVE_ROOT, SDDL_HOME, SID, TOKEN } from './helpers.ts';

const ctx: EvaluationContext = { token: TOKEN };
const U = SID.user;
const OWN = `O:${U}G:${U}`;
const A3 = `(A;OICI;FA;;;${U})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
const B3 = `(A;OICIID;FA;;;${U})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)`;

test('R27 strict SDDL parser (G1)', async (t) => {
  await t.test('parses owner, group, protection and entries', () => {
    const p = parseSddl(SDDL_A);
    assert.ok(p.ok);
    if (!p.ok) return;
    assert.equal(p.sd.owner, U);
    assert.equal(p.sd.dacl!.protected, true);
    assert.equal(p.sd.dacl!.autoInherited, true);
    assert.equal(p.sd.dacl!.aces.length, 3);
    assert.deepEqual(p.sd.dacl!.aces.map((a) => a.sid), [U, 'S-1-5-18', 'S-1-5-32-544']);
    assert.ok(parseSddl(SDDL_DRIVE_ROOT).ok, 'documented drive-root defaults');
    assert.ok(parseSddl(SDDL_DEFAULT_INHERITED).ok);
  });

  await t.test('anything not fully understood fails', () => {
    const bad: [string, RegExp][] = [
      ['', /empty/],
      [`${OWN}D:PAI(A;OICI;FA;;;${U})(A;OICI;FA;;;SY`, /unterminated|truncated/],
      [`${OWN}D:PAI(A;OICI;FA;;;${U})x`, /unexpected text/],
      [`${OWN}D:PAI(A;OICI;ZZ;;;${U})`, /not parseable/],
      [`${OWN}D:PAI(A;QQ;FA;;;${U})`, /not parseable/],
      [`${OWN}D:PAI(A;OICI;FA;;;QQ)`, /not parseable/],
      [`O:QQG:${U}D:P`, /owner/],
      [`${OWN}D:P(XA;;FA;;;WD;(Member_of {SID(BA)}))`, /characters/],
      [`${OWN}D:P(A;;FA;;;${U})S:(AU;SA;FA;;;WD)`, /SACL/],
      [`${OWN}D:P(A;;FA;;;${U};extra)`, /not parseable/],
      [`${OWN}D:P(A;;FA;;;${U})`.replace('D:P', 'D:P\n'), /characters/],
      ['x'.repeat(17 * 1024), /too long/],
    ];
    for (const [s, re] of bad) {
      const p = parseSddl(s);
      assert.equal(p.ok, false, s.slice(0, 60));
      if (!p.ok) assert.match(p.reason, re, s.slice(0, 60));
    }
  });

  await t.test('principal labels never carry a raw SID', () => {
    const pc = new PrincipalClassifier(U);
    assert.equal(pc.label(U), 'current user');
    assert.equal(pc.label('S-1-5-18'), 'SYSTEM');
    assert.equal(pc.label('S-1-5-32-544'), 'Administrators');
    for (const sid of [SID.otherUser, SID.users, SID.authenticatedUsers, SID.everyone]) assert.doesNotMatch(pc.label(sid), /S-1-/);
  });
});

test('R27 contract A on the work root (RW-L10)', async (t) => {
  await t.test('only the exact private set passes', () => {
    const r = evaluateContractA(SDDL_A, ctx);
    assert.equal(r.outcome, 'MET');
    assert.equal(r.confidentiality, 'PRIVATE');
    assert.equal(r.usability, 'USABLE');
    assert.equal(r.owner, 'CURRENT_USER');
  });

  await t.test('an extra principal of any kind is not private', () => {
    for (const p of ['BU', 'AU', 'WD', 'IU', 'CO', 'OW', SID.otherUser, 'S-1-5-21-9-9-9-500']) {
      const r = evaluateContractA(`${OWN}D:PAI${A3}(A;OICI;0x1200a9;;;${p})`, ctx);
      assert.equal(r.outcome, 'NOT_MET', p);
      assert.equal(r.confidentiality, 'NOT_PRIVATE', p);
      assert.ok(r.findings.some((f) => f.startsWith('G6')), p);
      assert.ok(r.entries.every((e) => !/S-1-/.test(e.principal)), 'no raw SID in reported entries');
    }
  });

  await t.test('inheritance not protected, an inherited entry, IO or NP flags', () => {
    const notProtected = evaluateContractA(`${OWN}D:AI${A3}`, ctx);
    assert.equal(notProtected.outcome, 'NOT_MET');
    assert.equal(notProtected.confidentiality, 'NOT_PRIVATE');
    const inherited = evaluateContractA(`${OWN}D:PAI${A3.replace(`(A;OICI;FA;;;SY)`, '(A;OICIID;FA;;;SY)')}`, ctx);
    assert.equal(inherited.outcome, 'NOT_MET');
    for (const f of ['OICIIO', 'OICINP']) {
      const r = evaluateContractA(`${OWN}D:PAI${A3.replace(`(A;OICI;FA;;;${U})`, `(A;${f};FA;;;${U})`)}`, ctx);
      assert.equal(r.outcome, 'NOT_MET', f);
      assert.equal(r.usability, 'NOT_USABLE', `${f} on the user's entry`);
    }
    const partial = evaluateContractA(`${OWN}D:PAI${A3.replace('(A;OICI;FA;;;SY)', '(A;OICI;0x1200a9;;;SY)')}`, ctx);
    assert.equal(partial.outcome, 'NOT_MET', 'SYSTEM not Full control');
    const missing = evaluateContractA(`${OWN}D:PAI(A;OICI;FA;;;${U})(A;OICI;FA;;;SY)`, ctx);
    assert.equal(missing.outcome, 'NOT_MET', 'Administrators missing');
  });

  await t.test('owner Administrators or another principal (G7)', () => {
    const ba = evaluateContractA(`O:BAG:BAD:PAI${A3}`, ctx);
    assert.equal(ba.outcome, 'NOT_MET');
    assert.equal(ba.owner, 'ADMINISTRATORS');
    assert.equal(ba.usability, 'NOT_USABLE');
    assert.equal(ba.confidentiality, 'PRIVATE');
    const other = evaluateContractA(`O:${SID.otherUser}G:${U}D:PAI${A3}`, ctx);
    assert.equal(other.owner, 'OTHER');
    assert.equal(other.confidentiality, 'NOT_PRIVATE');
    assert.equal(other.usability, 'NOT_USABLE');
  });
});

test('R27 contracts B and C on children (RW-L30, RW-L31 parser portion)', async (t) => {
  await t.test('a protected root with correctly inherited children passes', () => {
    assert.equal(evaluateContractA(SDDL_A, ctx).outcome, 'MET');
    for (const c of ['B', 'C'] as const) {
      const r = evaluateInheritedContract(c, SDDL_B, ctx);
      assert.equal(r.outcome, 'MET', c);
      assert.equal(r.usability, 'USABLE', c);
    }
  });

  await t.test('unexpected inherited access, protection or an explicit entry on a child', () => {
    for (const c of ['B', 'C'] as const) {
      const extra = evaluateInheritedContract(c, `${OWN}D:AI${B3}(A;OICIID;0x1200a9;;;BU)`, ctx);
      assert.equal(extra.outcome, 'NOT_MET', `${c} extra inherited`);
      assert.equal(extra.confidentiality, 'NOT_PRIVATE');
      const prot = evaluateInheritedContract(c, `${OWN}D:PAI${B3}`, ctx);
      assert.equal(prot.outcome, 'NOT_MET', `${c} protected`);
      const explicit = evaluateInheritedContract(c, `${OWN}D:AI${B3}(A;OICI;FA;;;${U})`, ctx);
      assert.equal(explicit.outcome, 'NOT_MET', `${c} explicit entry`);
      const defaults = evaluateInheritedContract(c, SDDL_DEFAULT_INHERITED, ctx);
      assert.equal(defaults.outcome, 'NOT_MET', `${c} default drive inheritance`);
      assert.equal(defaults.confidentiality, 'NOT_PRIVATE');
    }
  });
});

test('R27 null, empty and absent DACLs (RW-L32)', () => {
  const nul = evaluateContractA(`${OWN}D:NO_ACCESS_CONTROL`, ctx);
  assert.equal(nul.outcome, 'NOT_MET');
  assert.equal(nul.confidentiality, 'NOT_PRIVATE');
  const empty = evaluateContractA(`${OWN}D:P`, ctx);
  assert.equal(empty.outcome, 'NOT_MET');
  assert.equal(empty.usability, 'NOT_USABLE');
  const absent = evaluateContractA(OWN, ctx);
  assert.equal(absent.outcome, 'UNCERTAIN');
  const truncated = evaluateContractA(SDDL_A.slice(0, -5), ctx);
  assert.equal(truncated.outcome, 'UNCERTAIN');
  assert.ok(truncated.findings[0]!.startsWith('G1'));
  assert.equal(evaluateContractA(null, ctx).outcome, 'UNCERTAIN');
});

test('R27 insufficient owner rights, deny and other entry types (RW-L33)', async (t) => {
  await t.test('the current user lacks Full control: not usable', () => {
    const r = evaluateContractA(`${OWN}D:PAI${A3.replace(`(A;OICI;FA;;;${U})`, `(A;OICI;0x1200a9;;;${U})`)}`, ctx);
    assert.equal(r.outcome, 'NOT_MET');
    assert.equal(r.usability, 'NOT_USABLE');
  });

  await t.test('any deny entry or unknown entry type is UNCERTAIN, never evaluated or worked around (G5)', () => {
    for (const ace of [`(D;OICI;FA;;;${U})`, '(D;OICI;WD;;;BU)', `(D;OICI;FA;;;${SID.otherUser})`, `(OA;;FA;bf967aba-0de6-11d0-a285-00aa003049e2;;${U})`, `(AU;SA;FA;;;${U})`]) {
      const r = evaluateContractA(`${OWN}D:PAI${A3}${ace}`, ctx);
      assert.equal(r.outcome, 'UNCERTAIN', ace);
      assert.notEqual(r.usability, 'USABLE', ace);
    }
    // Rights outside the file-system set (MAXIMUM_ALLOWED) are never treated as understood.
    const odd = evaluateContractD(`${OWN}D:AI${B3}(A;OICIID;0x02000000;;;SY)`, ctx);
    assert.equal(odd.outcome, 'UNCERTAIN');
    assert.ok(odd.findings.some((f) => /outside the file-system set/.test(f)));
  });

  await t.test('elevated token or missing token: owner and access not evaluated (I-2)', () => {
    const elevated = evaluateContractA(SDDL_A, { token: { ...TOKEN, elevated: true } });
    assert.equal(elevated.outcome, 'UNCERTAIN');
    assert.equal(elevated.owner, 'UNCERTAIN');
    assert.match(elevated.findings[0]!, /I-2/);
    assert.equal(evaluateContractA(SDDL_A, { token: null }).outcome, 'UNCERTAIN');
  });
});

test('R27 contract D on dedicated homes (I-3)', () => {
  assert.equal(evaluateContractD(SDDL_HOME, ctx).privacy, 'PRIVATE');
  assert.equal(evaluateContractD(`${OWN}D:AI${B3}(A;OICIID;0x1200a9;;;BU)`, ctx).privacy, 'NOT_PRIVATE');
  assert.equal(evaluateContractD(`${OWN}D:NO_ACCESS_CONTROL`, ctx).privacy, 'NOT_PRIVATE');
  assert.equal(evaluateContractD(`${OWN}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;0x1200a9;;;${U})`, ctx).privacy, 'NOT_USABLE');
  assert.equal(evaluateContractD(`${OWN}D:AI${B3}(D;OICI;FA;;;BU)`, ctx).privacy, 'UNCERTAIN');
  assert.equal(evaluateContractD(null, ctx).privacy, 'UNCERTAIN');
  assert.equal(evaluateContractD(SDDL_HOME, { token: { ...TOKEN, elevated: true } }).privacy, 'UNCERTAIN');
});

test('R27 ancestor rights G9 (RW-L34)', async (t) => {
  await t.test('documented drive-root defaults pass (Authenticated Users may only create folders; inherit-only entries ignored)', () => {
    const r = evaluateAncestorRights(SDDL_DRIVE_ROOT, ctx);
    assert.equal(r.verdict, 'PASS', r.findings.join(' '));
    assert.doesNotMatch(r.owner ?? '', /S-1-/);
  });

  await t.test('another principal with DELETE, WRITE_DAC, WRITE_OWNER, GENERIC_ALL or FILE_DELETE_CHILD fails', () => {
    for (const right of ['SD', 'WD', 'WO', 'GA', 'DT', 'FA', '0x1301bf']) {
      for (const who of ['BU', 'AU', SID.otherUser]) {
        const r = evaluateAncestorRights(`O:SYG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;${right};;;${who})`, ctx);
        assert.equal(r.verdict, 'FAIL', `${right} for ${who}`);
        assert.ok(r.findings.some((f) => f.startsWith('G9')));
      }
    }
  });

  await t.test('inherit-only entries and deny entries do not grant rights on the ancestor itself', () => {
    assert.equal(evaluateAncestorRights('O:SYG:SYD:PAI(A;OICI;FA;;;SY)(A;OICIIO;FA;;;BU)', ctx).verdict, 'PASS');
    assert.equal(evaluateAncestorRights('O:SYG:SYD:PAI(A;OICI;FA;;;SY)(D;;SD;;;BU)', ctx).verdict, 'PASS');
    assert.equal(evaluateAncestorRights(`O:SYG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;${U})`, ctx).verdict, 'PASS', 'the current user is trusted');
  });

  await t.test('null DACL fails; unreadable, unknown-type or elevated cases are UNCERTAIN', () => {
    assert.equal(evaluateAncestorRights('O:SYG:SYD:NO_ACCESS_CONTROL', ctx).verdict, 'FAIL');
    assert.equal(evaluateAncestorRights(null, ctx).verdict, 'UNCERTAIN');
    assert.equal(evaluateAncestorRights('O:SYG:SYD:PAI(A;OICI;FA;;;SY', ctx).verdict, 'UNCERTAIN');
    assert.equal(evaluateAncestorRights('O:SYG:SYD:PAI(A;OICI;FA;;;SY)(OA;;SD;bf967aba-0de6-11d0-a285-00aa003049e2;;BU)', ctx).verdict, 'UNCERTAIN');
    assert.equal(evaluateAncestorRights(SDDL_DRIVE_ROOT, { token: { ...TOKEN, elevated: true } }).verdict, 'UNCERTAIN');
  });
});

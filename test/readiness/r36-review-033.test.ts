/**
 * Assignment 005B.3F.3H.1: Architect findings of Review 033 at the
 * descriptor resolution boundary (src/readiness/sddl-resolution.ts and the
 * probe's numeric view reader in metadata-probe.ts).
 *
 * A-033-02: every ACE flag must agree exactly between the parsed SDDL text
 * and the numeric view; flags whose meaning depends on the ACE type are
 * accepted only where the definition applies, otherwise the descriptor is
 * inconsistent.
 *   winnt.h: OBJECT_INHERIT_ACE 0x01, CONTAINER_INHERIT_ACE 0x02,
 *   NO_PROPAGATE_INHERIT_ACE 0x04, INHERIT_ONLY_ACE 0x08, INHERITED_ACE
 *   0x10, CRITICAL_ACE_FLAG 0x20, SUCCESSFUL_ACCESS_ACE_FLAG 0x40,
 *   TRUST_PROTECTED_FILTER_ACE_FLAG 0x40, FAILED_ACCESS_ACE_FLAG 0x80.
 *   Microsoft "ACE strings": OI, CI, NP, IO, ID, SA, FA, TP, CR. ACE_HEADER:
 *   SA and FA are used with system-audit ACEs.
 *
 * A-033-03: numeric SIDs at this boundary are structurally valid: revision
 * 1, a decimal identifier authority and 1 to 15 sub-authorities, each in
 * canonical decimal form within the unsigned 32-bit range.
 *
 * Every view below is written out by hand (not built from the SDDL), and
 * every test uses only interfaces that existed before 005B.3F.3H.1, so the
 * file runs unchanged against the previous revision (see the record).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDescriptorView, parseSecuritySection } from '../../src/readiness/metadata-probe.ts';
import { parseSddl } from '../../src/readiness/sddl.ts';
import { resolveDescriptorSids, type DescriptorView } from '../../src/readiness/sddl-resolution.ts';

const PRESENT = 0x0004;
const BA = 'S-1-5-32-544';
const SY = 'S-1-5-18';
const WD = 'S-1-1-0';
const FA = 0x1f01ff;
const AUDIT = 2;
const ALLOW = 0;
const DENY = 1;

/** A one-entry DACL descriptor: O:BA G:SY D:(type;flags;FA;;;WD), with the view's flag byte given separately. */
function one(typeToken: string, flagText: string, viewType: number, viewFlags: number): { sddl: string; view: DescriptorView } {
  return { sddl: `O:BAG:SYD:(${typeToken};${flagText};FA;;;WD)`, view: { control: PRESENT, owner: BA, group: SY, aces: [{ type: viewType, flags: viewFlags, mask: FA, sid: WD }] } };
}

function status(x: { sddl: string; view: DescriptorView }): string {
  return resolveDescriptorSids(x.sddl, x.view).status;
}

test('R36 A-033-02 supported flags: exact matches are consistent (inheritance on every type, SA and FA on audit entries)', () => {
  const ok: [string, string, number, number][] = [
    ['A', '', ALLOW, 0x00],
    ['A', 'OICI', ALLOW, 0x03],
    ['A', 'OICIID', ALLOW, 0x13],
    ['A', 'OICINPIOID', ALLOW, 0x1f],
    ['D', 'CIIO', DENY, 0x0a],
    ['AU', 'SA', AUDIT, 0x40],
    ['AU', 'FA', AUDIT, 0x80],
    ['AU', 'SAFA', AUDIT, 0xc0],
    ['AU', 'OICISAFA', AUDIT, 0xc3],
    ['AU', 'IDFA', AUDIT, 0x90],
  ];
  for (const [t, f, vt, vf] of ok) {
    const d = one(t, f, vt, vf);
    assert.ok(parseSddl(d.sddl).ok, d.sddl);
    assert.equal(status(d), 'consistent', `${t};${f} with 0x${vf.toString(16)}`);
  }
});

test('R36 A-033-02 distinct nonzero, missing and extra flags are inconsistent (the previous presence-only check accepted these)', () => {
  const bad: [string, string, string, number, number][] = [
    ['distinct: SA in text, FAILED (0x80) in the view', 'AU', 'SA', AUDIT, 0x80],
    ['distinct: FA in text, SUCCESSFUL (0x40) in the view', 'AU', 'FA', AUDIT, 0x40],
    ['missing: SAFA in text, only 0x40 in the view', 'AU', 'SAFA', AUDIT, 0x40],
    ['missing: SAFA in text, only 0x80 in the view', 'AU', 'SAFA', AUDIT, 0x80],
    ['extra: SA in text, 0xC0 in the view', 'AU', 'SA', AUDIT, 0xc0],
    ['extra: SA in text, CRITICAL (0x20) also in the view', 'AU', 'SA', AUDIT, 0x60],
    ['extra: OICISA in text, 0xE3 in the view', 'AU', 'OICISA', AUDIT, 0xe3],
  ];
  for (const [name, t, f, vt, vf] of bad) assert.equal(status(one(t, f, vt, vf)), 'inconsistent', name);
});

test('R36 A-033-02 type-dependent flags: SA/FA outside audit entries, TP and CR are refused, never matched by bit alone', () => {
  const bad: [string, string, string, number, number][] = [
    ['SA (0x40) on an allow entry', 'A', 'OICISA', ALLOW, 0x43],
    ['FA (0x80) on a deny entry', 'D', 'FA', DENY, 0x80],
    ['TP shares bit 0x40 with SA: not established for an audit entry', 'AU', 'TP', AUDIT, 0x40],
    ['TP on an allow entry', 'A', 'TP', ALLOW, 0x40],
    ['CR (0x20) on an allow entry', 'A', 'CR', ALLOW, 0x20],
    ['CR on an audit entry', 'AU', 'CR', AUDIT, 0x20],
    ['a token named twice (SASA)', 'AU', 'SASA', AUDIT, 0x40],
  ];
  for (const [name, t, f, vt, vf] of bad) assert.equal(status(one(t, f, vt, vf)), 'inconsistent', name);
  // A bit no token names, with no other flag in the text.
  assert.equal(status(one('A', 'OICI', ALLOW, 0x23)), 'inconsistent');
  // Inheritance checks unchanged.
  assert.equal(status(one('A', 'OICI', ALLOW, 0x13)), 'inconsistent', 'ID missing from the text');
  assert.equal(status(one('A', 'OICIID', ALLOW, 0x03)), 'inconsistent', 'ID missing from the view');
});

const MAX = '4294967295';
const ABOVE = '4294967296';

test('R36 A-033-03 numeric SIDs in the view: valid maximum values pass, anything out of range or malformed is refused', () => {
  const view = (sid: string): unknown => ({ control: PRESENT, owner: sid, group: sid, aces: [{ type: 0, flags: 0, mask: FA, sid }] });
  const valid = [SY, BA, `S-1-5-21-${MAX}-${MAX}-${MAX}-${MAX}`, `S-1-${MAX}-0`, `S-1-0-0`, `S-1-5-${new Array(15).fill(MAX).join('-')}`];
  for (const s of valid) assert.notEqual(parseDescriptorView(view(s)), null, s);
  const invalid: [string, string][] = [
    ['sub-authority one above the maximum', `S-1-5-21-${ABOVE}-1-1-500`],
    ['RID one above the maximum', `S-1-5-21-1-2-3-${ABOVE}`],
    ['ten-digit value far above the maximum', 'S-1-5-21-9999999999-2-3-1001'],
    ['identifier authority above the 32-bit decimal form', `S-1-${ABOVE}-1`],
    ['leading zero', 'S-1-5-21-01-2-3-500'],
    ['leading zero in the RID', 'S-1-5-21-1-2-3-0500'],
    ['empty component', 'S-1-5--18'],
    ['trailing separator (truncated)', 'S-1-5-21-1-2-3-'],
    ['no sub-authority', 'S-1-5'],
    ['16 sub-authorities', `S-1-5-${new Array(16).fill('1').join('-')}`],
    ['revision 2', 'S-2-5-18'],
    ['lower case', 's-1-5-18'],
    ['sign', 'S-1-5-+18'],
    ['letters', 'S-1-5-1a'],
    ['hexadecimal authority', 'S-1-0x5-18'],
  ];
  for (const [name, s] of invalid) {
    for (const where of ['owner', 'group', 'ace'] as const) {
      const v = view(SY) as { owner: string; group: string; aces: { sid: string }[] };
      if (where === 'owner') v.owner = s;
      else if (where === 'group') v.group = s;
      else v.aces[0]!.sid = s;
      assert.equal(parseDescriptorView(v), null, `${name} (${where})`);
      const sec = parseSecuritySection({ token: null, volume: null, paths: [{ attributes: 0x10, sddl: `O:BAG:SYD:(A;;FA;;;SY)`, descriptor: v, error: null }] }, 1);
      assert.equal(sec?.paths[0], null, `${name} (${where}): malformed, never a usable access list`);
    }
  }
});

test('R36 A-033-03 the resolver itself refuses out-of-range, malformed or incomplete numeric SIDs at every position', () => {
  const la = (sid: string): { sddl: string; view: DescriptorView } => ({ sddl: 'O:BAG:SYD:(A;OICI;FA;;;LA)', view: { control: PRESENT, owner: BA, group: SY, aces: [{ type: 0, flags: 0x03, mask: FA, sid }] } });
  assert.equal(status(la(`S-1-5-21-${MAX}-${MAX}-${MAX}-500`)), 'consistent', 'valid maximum domain parts');
  for (const [name, sid] of [
    ['domain part one above the maximum', `S-1-5-21-${ABOVE}-2-3-500`],
    ['ten-digit domain part', 'S-1-5-21-9999999999-2-3-500'],
    ['leading zero in the RID (same number)', 'S-1-5-21-1-2-3-0500'],
    ['wrong RID', 'S-1-5-21-1-2-3-501'],
    ['missing domain component', 'S-1-5-21-1-2-500'],
    ['extra domain component', 'S-1-5-21-1-2-3-4-500'],
    ['not domain relative', 'S-1-5-32-500'],
  ] as const) assert.equal(status(la(sid)), 'inconsistent', name);
  // Owner, group and entries are held to the same rule even where the text names the same string:
  // the strict parser accepts these texts, so only the boundary validation refuses them.
  for (const odd of ['S-1-5-018', `S-1-5-21-1-2-3-${ABOVE}`]) {
    assert.ok(parseSddl(`O:${odd}`).ok, `the unchanged strict parser accepts ${odd}`);
    assert.equal(status({ sddl: `O:${odd}G:SYD:(A;;FA;;;SY)`, view: { control: PRESENT, owner: odd, group: SY, aces: [{ type: 0, flags: 0, mask: FA, sid: SY }] } }), 'inconsistent', `owner ${odd}`);
    assert.equal(status({ sddl: `O:BAG:${odd}D:(A;;FA;;;SY)`, view: { control: PRESENT, owner: BA, group: odd, aces: [{ type: 0, flags: 0, mask: FA, sid: SY }] } }), 'inconsistent', `group ${odd}`);
    assert.equal(status({ sddl: `O:BAG:SYD:(A;;FA;;;${odd})`, view: { control: PRESENT, owner: BA, group: SY, aces: [{ type: 0, flags: 0, mask: FA, sid: odd }] } }), 'inconsistent', `entry ${odd}`);
  }
});

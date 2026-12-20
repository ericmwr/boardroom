/**
 * Assignment 005B.3F.3H (A-033-01): regressions from Windows CI run 2
 * (GitHub-hosted, elevated; reviewed revision 9d5b95f).
 *
 * Run 2 confirmed the cause of A-032-02: R30's real plain-folder
 * descriptor was refused because allow entry 3 of 3 names the SDDL alias
 * LA. Get-Acl's SDDL text abbreviates a machine-relative SID (here the
 * runner's RID-500 account) to an alias that says nothing about which
 * machine it belongs to, and the strict parser rightly refuses it.
 *
 * Correction at the probe's representation boundary: the probe reports,
 * from the same Get-Acl object, the descriptor's numeric view (control
 * flags, owner, group and every DACL entry with its numeric SID), and
 * `resolveDescriptorSids` replaces only relative aliases by the numeric SID
 * at the same position, then checks the whole descriptor against that view.
 * The strict parser is unchanged and still refuses every alias it cannot
 * resolve. Nothing here infers an identity from the current user, the
 * elevation, a RID suffix or a machine name.
 *
 * Synthetic SIDs only. The hosted-runner descriptor below is an
 * illustrative reconstruction from the sanitized run 2 categories (owner
 * BA, a numeric principal, allow entries for BA, SY and LA, entry 3 of 3
 * refused), not the real descriptor, which was never printed.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDescriptorView, parseProbeOutput, parseSecuritySection, PROBE_SCRIPT } from '../../src/readiness/metadata-probe.ts';
import { evaluateAncestorRights, evaluateContractA, evaluateContractD, parseSddl } from '../../src/readiness/sddl.ts';
import { CONTROL, RELATIVE_SID_ALIASES, resolveDescriptorSids, type DescriptorView } from '../../src/readiness/sddl-resolution.ts';
import { viewOf, wirePath } from './descriptor-view.ts';
import { SDDL_A, SDDL_B, SDDL_DRIVE_ROOT, SDDL_HOME, SID } from './helpers.ts';

const MACHINE = 'S-1-5-21-4444444444-5555555555-6666666666';
const LA_SID = `${MACHINE}-500`;
const NONE_GROUP = `${MACHINE}-513`;
/** Illustrative hosted-runner shape: owner BA, numeric group, inherited allow entries for BA, SY and LA (entry 3 of 3). */
const HOSTED = `O:BAG:${NONE_GROUP}D:AI(A;OICIID;FA;;;BA)(A;OICIID;FA;;;SY)(A;OICIID;FA;;;LA)`;
const HOSTED_VIEW = viewOf(HOSTED, { LA: LA_SID });

const clone = (v: DescriptorView): DescriptorView => JSON.parse(JSON.stringify(v)) as DescriptorView;

test('R35 A-033-01 the run 2 shape: LA in allow entry 3 of 3 resolves from the descriptor\'s own numeric SID', () => {
  // The strict parser's refusal of the raw text is preserved.
  const raw = parseSddl(HOSTED);
  assert.equal(raw.ok, false);
  const r = resolveDescriptorSids(HOSTED, HOSTED_VIEW);
  assert.equal(r.status, 'consistent');
  if (r.status !== 'consistent') return;
  assert.equal(r.resolved, 1);
  assert.equal(r.sddl, `O:BAG:${NONE_GROUP}D:AI(A;OICIID;FA;;;BA)(A;OICIID;FA;;;SY)(A;OICIID;FA;;;${LA_SID})`);
  // Only the SID token changed: putting the alias back gives the original text.
  assert.equal(r.sddl.replace(LA_SID, 'LA'), HOSTED);
  const p = parseSddl(r.sddl);
  assert.ok(p.ok);
  // R30's original assertion, on the probe's parsed output for this shape.
  const out = parseProbeOutput(JSON.stringify({ files: [], system: null, security: { token: { userSid: LA_SID, groupSids: [], elevated: true }, volume: { driveType: 'Fixed', driveFormat: 'NTFS' }, paths: [wirePath(0x10, HOSTED, { LA: LA_SID })] } }), 0, 1, [true]);
  assert.equal(out.security?.error, null);
  const sddl = out.security!.paths[0]!.sddl!;
  assert.ok(parseSddl(sddl).ok, 'the strict parser accepts the resolved real-shape SDDL');
});

test('R35 A-033-01 identity is never inferred: elevation, token user and RID do not decide anything', () => {
  const r = resolveDescriptorSids(HOSTED, HOSTED_VIEW);
  assert.equal(r.status, 'consistent');
  if (r.status !== 'consistent') return;
  // The resolver takes no token: the same input gives the same output whoever runs it.
  assert.equal(resolveDescriptorSids.length, 2);
  // Elevated (the hosted runner): still I-2 UNCERTAIN, exactly as before.
  const elevated = evaluateContractD(r.sddl, { token: { userSid: LA_SID, groupSids: [], elevated: true } });
  assert.equal(elevated.outcome, 'UNCERTAIN');
  assert.match(elevated.findings.join(' '), /I-2/);
  // A non-elevated token of another account: the resolved RID-500 SID is "other", never the current user.
  const other = evaluateContractD(r.sddl, { token: { userSid: SID.user, groupSids: [], elevated: false } });
  assert.equal(other.confidentiality, 'NOT_PRIVATE');
  assert.ok(other.entries.some((e) => /^other \(\d\)$/.test(e.principal)));
  // The same SID is the current user only when the token's own SID equals it (identity by equality, never by suffix).
  const same = evaluateContractD(r.sddl, { token: { userSid: LA_SID, groupSids: [], elevated: false } });
  assert.ok(same.entries.some((e) => e.principal === 'current user'));
  // The probe script builds the view only from the descriptor: no lookup, translation or token in the access-list read.
  const aclRead = PROBE_SCRIPT.slice(PROBE_SCRIPT.indexOf('$acl = '), PROBE_SCRIPT.indexOf("$r.error = 'acl-unavailable'"));
  assert.doesNotMatch(aclRead, /Translate|NTAccount|LookupAccount|WindowsIdentity|GetCurrent|USERNAME|COMPUTERNAME|MachineName/);
});

test('R35 A-033-01 every relative alias: resolved only from a matching numeric SID at its own position', () => {
  // Exactly the documented aliases whose RID is a DOMAIN_USER_RID_* or DOMAIN_GROUP_RID_* value (numbers from winnt.h).
  // Built-in aliases such as RS (DOMAIN_ALIAS_RID_RAS_SERVERS, S-1-5-32-553) are not relative and are never resolved here.
  assert.deepEqual(RELATIVE_SID_ALIASES, { LA: 500, LG: 501, DA: 512, DU: 513, DG: 514, DC: 515, DD: 516, CA: 517, SA: 518, EA: 519, PA: 520, RO: 498, CN: 522, AP: 525, KA: 526, EK: 527 });
  const rs = 'O:BAG:SYD:(A;;FA;;;RS)';
  assert.equal(resolveDescriptorSids(rs, { control: CONTROL.DACL_PRESENT, owner: 'S-1-5-32-544', group: 'S-1-5-18', aces: [{ type: 0, flags: 0, mask: 0x1f01ff, sid: 'S-1-5-32-553' }] }).status, 'unparseable', 'RS stays refused');
  // The two alias tables never overlap, and the strict parser still refuses every relative alias on its own.
  for (const alias of Object.keys(RELATIVE_SID_ALIASES)) {
    assert.equal(parseSddl(`O:${alias}`).ok, false, `${alias} stays unresolved by the parser`);
    assert.equal(parseSddl(`D:(A;;FA;;;${alias})`).ok, false);
  }
  for (const [alias, rid] of Object.entries(RELATIVE_SID_ALIASES)) {
    const text = `O:${alias}G:${alias}D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;${alias})`;
    const good = viewOf(text, { [alias]: `${MACHINE}-${rid}` });
    const r = resolveDescriptorSids(text, good);
    assert.equal(r.status, 'consistent', alias);
    assert.equal(r.status === 'consistent' ? r.resolved : -1, 3, `${alias}: owner, group and entry`);
    // Wrong RID, a non-domain SID, or no SID at the position: never resolved.
    const wrongRid = viewOf(text, { [alias]: `${MACHINE}-${rid + 1}` });
    assert.equal(resolveDescriptorSids(text, wrongRid).status, 'inconsistent', `${alias} wrong RID`);
    const builtin = viewOf(text, { [alias]: `S-1-5-32-${rid}` });
    assert.equal(resolveDescriptorSids(text, builtin).status, 'inconsistent', `${alias} not machine or domain relative`);
  }
  // The alias resolves from its own position only: a view whose entry 2 holds another SID is refused even if the owner has the right one.
  const text = `O:LAG:LAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;LA)`;
  const v = viewOf(text, { LA: LA_SID });
  v.aces![1]!.sid = `${MACHINE}-1001`;
  assert.equal(resolveDescriptorSids(text, v).status, 'inconsistent');
});

test('R35 A-033-01 other unresolved aliases stay refused (the strict parser keeps the original text)', () => {
  for (const alias of ['ZZ', 'XX', 'QQ']) {
    const text = `O:BAG:SYD:AI(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${alias})`;
    const view = viewOf(`O:BAG:SYD:AI(A;OICIID;FA;;;BA)(A;OICIID;FA;;;SY)`);
    const r = resolveDescriptorSids(text, view);
    assert.equal(r.status, 'unparseable', alias);
    assert.equal(r.status === 'unparseable' ? r.sddl : null, text, 'unchanged, so the parser\'s refusal stands');
    const s = parseSecuritySection({ token: null, volume: null, paths: [{ attributes: 0x10, sddl: text, descriptor: view, error: null }] }, 1);
    assert.equal(s?.paths[0]?.sddl, text);
    assert.equal(evaluateContractA(text, { token: { userSid: SID.user, groupSids: [], elevated: false } }).outcome, 'UNCERTAIN');
  }
});

test('R35 A-033-01 numeric identities: unchanged when they agree, refused when they do not', () => {
  for (const text of [SDDL_A, SDDL_B, SDDL_DRIVE_ROOT, SDDL_HOME]) {
    const r = resolveDescriptorSids(text, viewOf(text));
    assert.equal(r.status, 'consistent');
    assert.deepEqual(r.status === 'consistent' ? [r.sddl, r.resolved] : null, [text, 0], 'no alias: the text is passed on unchanged');
  }
  const v = viewOf(SDDL_A);
  v.aces![0]!.sid = SID.otherUser;
  assert.equal(resolveDescriptorSids(SDDL_A, v).status, 'inconsistent', 'a numeric SID that differs from the descriptor');
  const w = viewOf(SDDL_A);
  w.aces![2]!.sid = 'S-1-5-32-545';
  assert.equal(resolveDescriptorSids(SDDL_A, w).status, 'inconsistent', 'a well-known alias (BA) whose numeric SID differs');
});

test('R35 A-033-01 semantic preservation: every part of the descriptor must agree, and nothing is dropped', () => {
  const base = HOSTED_VIEW;
  const mutate = (f: (v: DescriptorView) => void): DescriptorView => {
    const v = clone(base);
    f(v);
    return v;
  };
  const cases: [string, DescriptorView, RegExp][] = [
    ['owner', mutate((v) => (v.owner = 'S-1-5-18')), /owner differs/],
    ['owner absent', mutate((v) => (v.owner = null)), /owner differs/],
    ['group', mutate((v) => (v.group = 'S-1-5-32-545')), /group differs/],
    ['entry order (alias position)', mutate((v) => v.aces!.reverse()), /alias LA does not match/],
    ['entry order', mutate((v) => ([v.aces![0], v.aces![1]] = [v.aces![1]!, v.aces![0]!])), /entry 1 of 3: SID differs/],
    ['inheritance flags', mutate((v) => (v.aces![0]!.flags &= ~0x10)), /inheritance flags differ/],
    ['inherit-only', mutate((v) => (v.aces![1]!.flags |= 0x08)), /inheritance flags differ/],
    ['other flags', mutate((v) => (v.aces![1]!.flags |= 0x80)), /other entry flags differ/],
    ['access mask', mutate((v) => (v.aces![2]!.mask = 0x1200a9)), /access mask differs/],
    ['type', mutate((v) => (v.aces![2]!.type = 1)), /type differs/],
    ['unsupported type', mutate((v) => (v.aces![0]!.type = 17)), /type differs/],
    ['protection', mutate((v) => (v.control |= CONTROL.DACL_PROTECTED)), /protection differs/],
    ['auto-inherited', mutate((v) => (v.control &= ~CONTROL.DACL_AUTO_INHERITED)), /auto-inherited/],
    ['auto-inherit-required', mutate((v) => (v.control |= CONTROL.DACL_AUTO_INHERIT_REQ)), /auto-inherit-required/],
    ['entry dropped (incomplete view)', mutate((v) => v.aces!.pop()), /alias LA has no numeric SID|entry count/],
    ['entry added (not in the text)', mutate((v) => v.aces!.push({ type: 0, flags: 0x1b, mask: 0x1f01ff, sid: 'S-1-1-0' })), /entry count differs/],
    ['custom entry without mask and SID', mutate((v) => (v.aces![0] = { type: 0, flags: 0x1b, mask: null, sid: null })), /no plain mask and SID/],
    ['null DACL in the view', mutate((v) => (v.aces = null)), /alias LA has no numeric SID|null and empty/],
    ['DACL not present in the view', mutate((v) => (v.control &= ~CONTROL.DACL_PRESENT)), /DACL presence differs/],
  ];
  for (const [name, view, why] of cases) {
    const r = resolveDescriptorSids(HOSTED, view);
    assert.equal(r.status, 'inconsistent', name);
    assert.match(r.status === 'inconsistent' ? r.reason : '', why, name);
    assert.doesNotMatch(r.status === 'inconsistent' ? r.reason : '', /S-1-/, 'a reason never names a SID');
  }
  // Null versus empty versus absent DACL stay distinct.
  const nullDacl = 'O:BAG:SYD:NO_ACCESS_CONTROL';
  const empty = 'O:BAG:SYD:P';
  const absent = 'O:BAG:SY';
  assert.equal(resolveDescriptorSids(nullDacl, viewOf(nullDacl)).status, 'consistent');
  assert.equal(resolveDescriptorSids(empty, viewOf(empty)).status, 'consistent');
  assert.equal(resolveDescriptorSids(absent, viewOf(absent)).status, 'consistent');
  assert.equal(resolveDescriptorSids(nullDacl, viewOf(empty)).status, 'inconsistent');
  assert.equal(resolveDescriptorSids(empty, viewOf(nullDacl)).status, 'inconsistent');
  assert.equal(resolveDescriptorSids(absent, viewOf(empty)).status, 'inconsistent');
  assert.equal(resolveDescriptorSids(empty, viewOf(absent)).status, 'inconsistent');
  // The resolved descriptor parses to the same structure as the original with only the SID replaced.
  const r = resolveDescriptorSids(HOSTED, HOSTED_VIEW);
  const p = r.status === 'consistent' ? parseSddl(r.sddl) : null;
  assert.ok(p?.ok);
  const expected = parseSddl(HOSTED.replace(';LA)', `;${LA_SID})`));
  assert.ok(expected.ok);
  assert.deepEqual(p.sd, expected.sd);
});

test('R35 A-033-01 malformed descriptors and incomplete conversion fail closed', () => {
  // Text the parser refuses keeps its refusal (truncated, conditional entry, audit part).
  for (const text of [`O:BAG:SYD:AI(A;OICIID;FA;;;BA`, `O:BAG:SYD:AI(XA;OICIID;FA;;;SY;(Member_of {SID(BA)}))`, `O:BAG:SYD:AI(A;OICIID;FA;;;SY)S:AI(AU;SA;FA;;;WD)`, `O:LAG:SYD:AI(A;OICIID;FA;;;SY;extra)`]) {
    const r = resolveDescriptorSids(text, HOSTED_VIEW);
    assert.notEqual(r.status, 'consistent', text);
    assert.equal(parseSddl(r.status === 'unparseable' ? r.sddl : text).ok, false);
  }
  // The numeric view is read strictly.
  const bad: [string, unknown][] = [
    ['extra key', { ...HOSTED_VIEW, extra: 1 }],
    ['missing key', { control: 4, owner: null, group: null }],
    ['control out of range', { ...HOSTED_VIEW, control: 0x10000 }],
    ['control not a number', { ...HOSTED_VIEW, control: '4' }],
    ['owner not a SID', { ...HOSTED_VIEW, owner: 'BUILTIN\\Administrators' }],
    ['group alias instead of numeric', { ...HOSTED_VIEW, group: 'LA' }],
    ['entry extra key', { ...HOSTED_VIEW, aces: [{ type: 0, flags: 0, mask: 1, sid: 'S-1-5-18', name: 'x' }] }],
    ['mask out of range', { ...HOSTED_VIEW, aces: [{ type: 0, flags: 0, mask: 2 ** 32, sid: 'S-1-5-18' }] }],
    ['mask without SID', { ...HOSTED_VIEW, aces: [{ type: 0, flags: 0, mask: 1, sid: null }] }],
    ['type not a number', { ...HOSTED_VIEW, aces: [{ type: 'A', flags: 0, mask: 1, sid: 'S-1-5-18' }] }],
    ['flags out of range', { ...HOSTED_VIEW, aces: [{ type: 0, flags: 256, mask: 1, sid: 'S-1-5-18' }] }],
    ['too many entries', { ...HOSTED_VIEW, aces: new Array(257).fill({ type: 0, flags: 0, mask: 1, sid: 'S-1-5-18' }) }],
    ['aces not a list', { ...HOSTED_VIEW, aces: 'none' }],
  ];
  for (const [name, view] of bad) {
    assert.equal(parseDescriptorView(view), null, name);
    const s = parseSecuritySection({ token: null, volume: null, paths: [{ attributes: 0x10, sddl: HOSTED, descriptor: view, error: null }] }, 1);
    assert.equal(s?.paths[0], null, name);
    assert.match(s?.error ?? '', /malformed/);
  }
  // A text without its view, a view without its text, and an inconsistent pair: malformed, never a usable access list.
  for (const entry of [
    { attributes: 0x10, sddl: HOSTED, descriptor: null, error: null },
    { attributes: 0x10, sddl: null, descriptor: HOSTED_VIEW, error: null },
    { attributes: 0x10, sddl: HOSTED, error: null },
    { attributes: 0x10, sddl: HOSTED, descriptor: viewOf(SDDL_A), error: null },
    { attributes: 0x10, sddl: null, descriptor: HOSTED_VIEW, error: 'acl-unavailable' },
  ]) {
    const s = parseSecuritySection({ token: null, volume: null, paths: [entry] }, 1);
    assert.equal(s?.paths[0], null, JSON.stringify(Object.keys(entry)));
    assert.doesNotMatch(s?.error ?? '', /S-1-/);
  }
  // The probe's own failure (Get-Acl or the view): neither part, acl-unavailable, UNCERTAIN downstream.
  const s = parseSecuritySection({ token: null, volume: null, paths: [{ attributes: 0x10, sddl: null, descriptor: null, error: 'acl-unavailable' }] }, 1);
  assert.deepEqual(s?.paths[0], { attributes: 0x10, sddl: null, error: 'acl-unavailable' });
  // PowerShell's signed AccessMask is read as unsigned (GENERIC_READ = 0x80000000).
  const gr = 'O:BAG:SYD:(A;;GR;;;SY)';
  const signed = viewOf(gr);
  signed.aces![0]!.mask = -0x80000000;
  const parsed = parseDescriptorView(signed);
  assert.equal(parsed?.aces?.[0]?.mask, 0x80000000);
  assert.equal(resolveDescriptorSids(gr, parsed!).status, 'consistent');
  // PowerShell 5.1 one-element unwrapping of the entry list is tolerated, as elsewhere.
  const one = 'O:BAG:SYD:P(A;OICI;FA;;;SY)';
  const unwrapped = { ...viewOf(one), aces: viewOf(one).aces![0] };
  assert.equal(resolveDescriptorSids(one, parseDescriptorView(unwrapped)!).status, 'consistent');
});

test('R35 A-033-01 privacy: reports and verdicts on a resolved descriptor carry classes, never SIDs', () => {
  const r = resolveDescriptorSids(HOSTED, HOSTED_VIEW);
  assert.equal(r.status, 'consistent');
  if (r.status !== 'consistent') return;
  const token = { userSid: SID.user, groupSids: [], elevated: false };
  const all = JSON.stringify([evaluateContractA(r.sddl, { token }), evaluateContractD(r.sddl, { token }), evaluateAncestorRights(r.sddl, { token })]);
  assert.doesNotMatch(all, /S-1-|4444444444|LA_SID/);
});

test('R35 A-033-01 probe script: one Get-Acl per read, both parts from that one object, PowerShell 5.1 forms, ordering unchanged', () => {
  const s = PROBE_SCRIPT;
  // Two read sites (plain directory, plain fileAcl file), each with exactly one Get-Acl.
  assert.equal(s.match(/Get-Acl /g)?.length, 2);
  assert.equal(s.match(/\$acl\.GetSecurityDescriptorBinaryForm\(\)/g)?.length, 2, 'the binary form of the same object');
  assert.equal(s.match(/\$t = \[string\]\$acl\.Sddl/g)?.length, 2, 'the SDDL text of the same object');
  assert.match(s, /\[System\.Security\.AccessControl\.RawSecurityDescriptor\]::new\(/, 'available in Windows PowerShell 5.1 (.NET Framework)');
  assert.match(s, /\$e -is \[System\.Security\.AccessControl\.KnownAce\]/, 'entries without a plain mask and SID are listed, not dropped');
  assert.match(s, /\$r\.sddl = \$t; \$r\.descriptor = \$d/, 'both parts are set together, only after the whole read succeeded');
  assert.match(s, /catch \{ \$r\.sddl = \$null; \$r\.descriptor = \$null; \$r\.error = 'acl-unavailable' \}/);
  // Ordering and reparse protection as before: attributes, reparse check, then the access list; the skip comes first.
  const iSkip = s.indexOf("'skipped-unverified-parent'");
  const iAttr = s.indexOf('$a = [int]$it.Attributes');
  const iReparse = s.indexOf('($a -band 1024)');
  const iAcl = s.indexOf('Get-Acl -LiteralPath');
  assert.ok(iSkip < iAttr && iAttr < iReparse && iReparse < iAcl);
  // Deep enough for the view (out > security > paths > entry > descriptor > aces > ace).
  const depth = Number(/-Depth (\d+)/.exec(s)?.[1]);
  assert.ok(depth >= 8);
  assert.doesNotMatch(s, /Set-Acl|SetAccessControl|SetSecurityDescriptor|Translate\(/);
});

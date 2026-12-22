/**
 * S42 (Assignment 008A): 4C-3, the structural cleanability screen of every
 * descriptor the native suite may create, and the recurrence guards that
 * keep the retired descriptors out (4C-1, 4C-2). EC-2 only: descriptor text
 * and source text. A passing screen is never evidence of a Windows removal.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { DESCRIPTORS, NATIVE_DESCRIPTORS, syntheticSddl } from '../native-s3/support/descriptors.ts';
import { activateDescriptorPolicy, guardDescriptor, resetDescriptorPolicy, STAGE_DESCRIPTORS } from '../native-s3/support/descriptor-guard.ts';
import { evaluateGate } from '../native-s3/support/gate.ts';
import { testVariantLauncher } from '../native-s3/support/native-env.ts';
import { fileMask, REQUIRED, screenCleanability } from './support/cleanability.ts';
import { hostPathOf, listRepoFiles } from './support/repo-paths.ts';
import { readSourceText } from './support/source-text.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const USER = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
const BASE = syntheticSddl('private', USER);
const FULL = `(A;OICI;FA;;;${USER})`;
const screen = (sddl: string | undefined, parent = BASE) => screenCleanability(sddl, parent, USER);
const dacl = (aces: string, control = 'PAI') => screen(`O:${USER}D:${control}${aces}`);

test('4C-3 every native descriptor passes the screen, from its own entries (no parent-supplied right is relied on)', () => {
  assert.ok(NATIVE_DESCRIPTORS.length > 0);
  for (const d of NATIVE_DESCRIPTORS) {
    const s = screen(syntheticSddl(d, USER));
    assert.ok(s.cleanable, `${d}: the current user could not reopen or remove a fixture with this descriptor (missing ${s.missing.join(', ')}${s.refused !== null ? `; ${s.refused}` : ''}); keep it simulation-only`);
    assert.deepEqual(new Set(Object.values(s.sources)), new Set(['object']), d);
  }
});

test('4C-1, 4C-2 the retired descriptors fail the screen for the recorded reason', () => {
  for (const d of ['empty-dacl', 'no-user-entry'] as const) {
    const s = screen(syntheticSddl(d, USER));
    assert.deepEqual([s.cleanable, s.missing, s.refused], [false, ['SYNCHRONIZE'], null], d);
    assert.deepEqual(s.sources, { READ_CONTROL: 'owner', READ_ATTRIBUTES: 'parent', DELETE: 'parent' }, `${d}: the rest comes from the owner and the private parent`);
  }
  assert.match(screen(syntheticSddl('null-dacl', USER)).refused!, /missing or null DACL/);
});

test('4C-3 effective rights, not text: allows, group allows, denies, owner rights, inheritance and the parent', () => {
  const minimal = '0x130080'; // READ_CONTROL | SYNCHRONIZE | READ_ATTRIBUTES | DELETE
  assert.ok(dacl(`(A;;${minimal};;;${USER})`).cleanable);
  // Group and Administrators allows are never counted.
  for (const g of ['WD', 'BU', 'AU', 'IU', 'BA', 'SY']) assert.deepEqual(dacl(`(A;OICI;FA;;;${g})`).missing, ['SYNCHRONIZE'], g);
  // Each required right, denied to the user or to any group, whatever the order; never made up by the parent.
  for (const [name, bit] of Object.entries(REQUIRED)) {
    const hex = `0x${bit.toString(16)}`;
    for (const who of [USER, 'WD', 'BU', 'AU', 'IU', 'BA', 'OW']) {
      const d = `(D;;${hex};;;${who})`;
      assert.ok(dacl(d + FULL).missing.includes(name), `${name} denied to ${who}`);
      assert.ok(dacl(FULL + d).missing.includes(name), `${name} denied to ${who}, after the allow`);
    }
  }
  assert.ok(dacl(`(D;;FA;;;SY)${FULL}`).cleanable, 'the user is never SYSTEM');
  for (const generic of ['GR', 'GW', 'GX', 'GA']) assert.ok(dacl(`(D;;${generic};;;WD)${FULL}`).missing.includes('SYNCHRONIZE'), `${generic} includes SYNCHRONIZE`);
  assert.equal(fileMask(0x80000000), 0x120089);
  assert.equal(fileMask(0x10000000), 0x1f01ff);
  assert.ok(dacl(`(D;;0x10;;;${USER})${FULL}`).cleanable, 'denying only extended-attribute writes stays cleanable');
  // Owner rights replace the implicit READ_CONTROL; they count as the owner's own entry.
  const noRead = `(A;;0x110080;;;${USER})`; // everything but READ_CONTROL
  assert.equal(dacl(noRead).sources.READ_CONTROL, 'owner');
  assert.deepEqual(dacl(`${noRead}(A;;0x80;;;OW)`).missing, ['READ_CONTROL'], 'an OWNER RIGHTS entry removes the implicit right');
  assert.ok(dacl(`(A;;${minimal};;;OW)`).cleanable);
  // Inherit-only entries do not apply to the folder itself.
  assert.deepEqual(dacl(`(A;OICIIO;FA;;;${USER})`).missing, ['SYNCHRONIZE']);
  // Unprotected: the private parent's inheritable entries apply; a protected folder gets none.
  assert.ok(dacl('(A;OICI;FA;;;SY)', 'AI').cleanable);
  assert.ok(!dacl('(A;OICI;FA;;;SY)').cleanable);
  // The parent supplies only what its own effective rights allow.
  const attrs = `O:${USER}D:PAI(A;;0x120000;;;${USER})`;
  assert.deepEqual(screen(attrs).sources, { READ_CONTROL: 'object', SYNCHRONIZE: 'object', READ_ATTRIBUTES: 'parent', DELETE: 'parent' });
  assert.deepEqual(screen(attrs, `O:${USER}D:PAI(D;;0x40;;;WD)${FULL}`).missing, ['DELETE'], 'no delete-child on the parent');
  assert.deepEqual(screen(attrs, `O:${USER}D:PAI(A;;0x120000;;;${USER})`).missing, ['READ_ATTRIBUTES', 'DELETE']);
});

test('4C-3 what cannot be judged fails: no synthetic form, malformed text, foreign owner, unknown entries', () => {
  for (const [s, why] of [
    [undefined, /no synthetic form/],
    [`O:${USER}D:PAI(A;OICI;FA;;;`, /not parseable/],
    [`O:SYD:PAI${FULL}`, /not the owner/],
    [`O:${USER}`, /missing or null DACL/],
    [`O:${USER}D:PAI(AU;SA;FA;;;${USER})${FULL}`, /unknown effect/],
  ] as const) {
    const r = screen(s);
    assert.equal(r.cleanable, false);
    assert.match(r.refused!, why);
  }
});

test('recurrence guard: the native descriptor list is closed; a new or re-enabled descriptor needs this list and the screen', () => {
  assert.deepEqual([...NATIVE_DESCRIPTORS], ['private', 'extra-users-read', 'not-protected', 'deny-user-ea', 'owner-rights']);
  assert.deepEqual(STAGE_DESCRIPTORS.D, NATIVE_DESCRIPTORS);
  // Refused before any process starts, under a stage D authorization.
  const FP = '0123456789abcdef';
  const g = evaluateGate({ platform: 'win32', argv: ['--stage', 'D', `--confirm-native-run=${FP}`, `--e2ii-approved=${FP}`], env: { npm_lifecycle_event: 'native:s3', npm_lifecycle_script: 'node tools/native-s3/run.ts' }, fingerprint: FP, stageCPassed: () => ({ ok: true }), testHelper: { sha256Prefix: '1111222233334444', pinMatches: true } });
  assert.ok(g.ok && !g.list);
  resetDescriptorPolicy();
  try {
    activateDescriptorPolicy(g.auth);
    for (const d of DESCRIPTORS.filter((x) => x.native === 'excluded')) {
      assert.throws(() => guardDescriptor(d.name), /may not create/, d.name);
      assert.throws(() => testVariantLauncher('C:\\x', d.name, 'none'), /excluded from native execution/, d.name);
    }
  } finally {
    resetDescriptorPolicy();
  }
});

test('recurrence guard: no native source names a retired descriptor or an unprovable fault, and the test variant starts only at the two guarded places', () => {
  const dir = path.join(REPO, 'test', 'native-s3');
  const files = listRepoFiles(dir).filter((f) => f.endsWith('.ts')).map((f) => [f, readSourceText(hostPathOf(dir, f))] as const);
  files.push(['tools/native-s3/run.ts', readSourceText(path.join(REPO, 'tools', 'native-s3', 'run.ts'))]);
  assert.ok(files.length > 20);
  const starters: string[] = [];
  for (const [f, text] of files) {
    if (f !== 'support/descriptors.ts') assert.doesNotMatch(text, /['"`](?:null-dacl|empty-dacl|no-user-entry)['"`]/, `${f}: a retired descriptor`);
    assert.doesNotMatch(text, /['"`](?:exit-after-create|bad-output)['"`]/, `${f}: a fault whose folder can never be proven created`);
    if (/createTestVariantHelperLauncher\(/.test(text)) starters.push(f);
  }
  assert.deepEqual(starters.sort(), ['children/writer-child.ts', 'support/native-env.ts']);
  const child = files.find(([f]) => f === 'children/writer-child.ts')![1];
  assert.match(child, /h\.descriptor !== 'private'\) refuse\(/);
  assert.match(child, /h\.fault !== 'pause-after-pin'\) refuse\(/);
});

test('the screened text is what the pinned helper source applies: descriptors.ts agrees with helper.c entry by entry', () => {
  const c = readSourceText(path.join(REPO, 'native', 'win-workroot-helper', 'helper.c'));
  const body = c.slice(c.indexOf('static BOOL build_descriptor('), c.indexOf('static const char *verify_descriptor('));
  const sid: Record<string, string> = { g_user_sid: USER, g_system_sid: 'SY', g_admins_sid: 'BA', g_users_sid: 'BU', g_owner_rights_sid: 'OW' };
  const mask: Record<string, string> = { FILE_ALL_ACCESS: 'FA', '0x1200a9u': '0x1200a9', FILE_WRITE_EA: '0x10' };
  for (const d of DESCRIPTORS.filter((x) => x.name !== 'null-dacl')) {
    const label = `case HP_DESC_${d.name.toUpperCase().replace(/-/g, '_')}:`;
    assert.equal(body.split(label).length, 2, label);
    const from = body.indexOf(label);
    const block = body.slice(from, body.indexOf('break;', from));
    const aces = [...block.matchAll(/(allow|AddAccessDeniedAceEx)\(acl, (?:ACL_REVISION, )?(oici|0), (\w+), (?:\(PSID\))?(\w+)\)/g)].map((m) => {
      assert.ok(mask[m[3]!] !== undefined && sid[m[4]!] !== undefined, `${d.name}: ${m[0]}`);
      return `(${m[1] === 'allow' ? 'A' : 'D'};${m[2] === 'oici' ? 'OICI' : ''};${mask[m[3]!]};;;${sid[m[4]!]})`;
    });
    assert.equal(aces.length, (block.match(/allow\(|AddAccessDeniedAceEx\(/g) ?? []).length, `${d.name}: every entry was read`);
    const synthetic = syntheticSddl(d.name, USER);
    const explicit = (synthetic.match(/\([^)]*\)/g) ?? []).filter((x) => !x.split(';')[1]!.includes('ID'));
    assert.deepEqual(aces, explicit, d.name);
    assert.equal(/control = 0;/.test(block), !synthetic.includes('D:PAI'), `${d.name}: protection`);
  }
});

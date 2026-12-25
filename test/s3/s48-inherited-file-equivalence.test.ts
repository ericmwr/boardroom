/**
 * s48 (Assignment 010A): the production rule for a file that inherits a
 * private folder's access list (src/readiness/inherited-file.ts) gives the
 * same verdict as the accepted native-suite rule, which stays unchanged with
 * its evidence. Pure functions on synthetic access lists (EC-2). It lives in
 * the S3 suite because the readiness suite may not import the native suite
 * (s24).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateInheritedFile } from '../../src/readiness/inherited-file.ts';
import { evaluateInheritedFile as nativeRule } from '../native-s3/support/file-inheritance.ts';
import { SDDL_PRIVATE_FILE, SID, TOKEN } from '../readiness/helpers.ts';

test('S3-file rule: the production form agrees with the accepted native-suite rule', () => {
  const sddls: (string | null)[] = [null, 'junk', `O:${SID.user}`, `D:AI(A;ID;FA;;;SY)`, `O:${SID.user}D:NO_ACCESS_CONTROL`, `O:${SID.user}D:`, SDDL_PRIVATE_FILE];
  for (const [from, to] of [
    ['D:AI', 'D:'], ['D:AI', 'D:PAI'], ['D:AI', 'D:P'], [`O:${SID.user}`, `O:${SID.otherUser}`], [`O:${SID.user}`, 'O:SY'], [`O:${SID.user}`, 'O:BA'],
    ['(A;ID;FA;;;SY)', ''], ['(A;ID;FA;;;SY)', '(A;ID;FA;;;BA)'], ['(A;ID;FA;;;SY)', '(A;ID;FA;;;BU)'], [';;;SY)', `;;;${SID.otherUser})`],
    ['(A;ID;FA;;;SY)', '(A;ID;0x1200a9;;;SY)'], ['(A;ID;FA;;;SY)', '(A;ID;GA;;;SY)'], ['(A;ID;FA;;;SY)', '(D;ID;FA;;;SY)'], ['(A;ID;FA;;;SY)', '(OA;ID;FA;;;SY)'], ['(A;ID;FA;;;SY)', '(XA;ID;FA;;;SY;(Member_of {SID(BA)}))'],
    ...['', 'OICIID', 'OIID', 'CIID', 'NPID', 'IOID'].map((f) => ['(A;ID;FA;;;SY)', `(A;${f};FA;;;SY)`]),
    ...['BU', 'WD', 'AU', SID.otherUser, SID.user].flatMap((p) => [['(A;ID;FA;;;SY)', `(A;ID;FA;;;SY)(A;ID;FR;;;${p})`], ['(A;ID;FA;;;SY)', `(A;;FA;;;${p})(A;ID;FA;;;SY)`]]),
  ] as [string, string][]) {
    assert.ok(SDDL_PRIVATE_FILE.includes(from), from);
    sddls.push(SDDL_PRIVATE_FILE.replace(from, to));
  }
  const verdicts = new Set<string>();
  for (const token of [TOKEN, { ...TOKEN, elevated: true }, null]) {
    for (const s of sddls) {
      const got = evaluateInheritedFile(s, { token });
      verdicts.add(got);
      assert.equal(got, nativeRule(s, { token }).outcome, String(s));
    }
  }
  assert.deepEqual([...verdicts].sort(), ['MET', 'NOT_MET', 'UNCERTAIN'], 'the table reaches every verdict');
});

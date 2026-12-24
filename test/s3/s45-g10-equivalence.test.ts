/**
 * s45 (Assignments 009A, 009B): the production G10 rule of contract J
 * (src/readiness/creation-rights.ts) gives the same verdict as the accepted
 * fixture rule, which stays byte-identical with the accepted S3 evidence.
 * Pure functions on synthetic access lists (EC-2). It lives in the S3 suite
 * because the readiness suite may not import the native suite (s24).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateParentCreation } from '../../src/readiness/creation-rights.ts';
import { evaluateCreationRights } from '../native-s3/support/g10.ts';
import { SID, TOKEN } from '../readiness/helpers.ts';

const GROUP = 'S-1-5-21-4444444444-5555555555-6666666666-1010';
const CAPABILITY = 'S-1-15-3-1024-1065365936-1281604716-3511738428-1654721687-432734479-3232135806-4053264122-3456934681';
const OWN = `(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;${SID.user})`;

test('S3-G10 the production form of G10 agrees with the accepted fixture rule', () => {
  const verdicts = new Set<string>();
  const list = ['', '(A;;0x2;;;X)', '(A;;0x4;;;X)', '(A;;GW;;;X)', '(A;;GA;;;X)', '(A;;FA;;;X)', '(A;;0x1200a9;;;X)', '(A;;0x100020;;;X)', '(A;OICIIO;FA;;;X)', '(D;;FA;;;X)', '(A;;0x2000000;;;X)', '(XA;;FA;;;X;(Member_of {SID(BA)}))', '(OA;;0x2;;;X)', '(OA;;0x1200a9;;;X)', '(OA;;0x2;;;X)(A;;FA;;;X)', '(A;;FA;;;X)(OA;;0x2;;;X)'];
  const who = [GROUP, CAPABILITY, 'BU', 'WD', 'SY', 'BA', SID.user];
  const sddls: (string | null)[] = [null, 'junk', `O:${SID.user}`, `O:${SID.user}D:NO_ACCESS_CONTROL`, `O:${SID.user}D:`];
  for (const a of list) for (const w of who) sddls.push(`O:${SID.user}D:AI${OWN}${a.replaceAll('X)', `${w})`).replaceAll(';X;', `;${w};`)}`);
  for (const token of [TOKEN, { ...TOKEN, elevated: true }, null]) {
    for (const s of sddls) {
      const got = evaluateParentCreation(s, { token });
      verdicts.add(got);
      assert.equal(got, evaluateCreationRights(s, { token }).verdict, String(s));
    }
  }
  assert.deepEqual([...verdicts].sort(), ['FAIL', 'PASS', 'UNCERTAIN'], 'the table reaches every verdict');
});

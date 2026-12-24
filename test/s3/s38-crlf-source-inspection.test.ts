/**
 * Assignment 005B.3F.3G (A-032-03, A-032-04): source inspection and
 * text-source hashes are independent of the checkout's line endings.
 *
 * Windows CI run 1 (hosted runner, reviewed revision 6fc51e2) checked the
 * repository out with CRLF line endings. Two tests failed on that alone:
 * S3-L40 (s23) extracted `windowsRemovePorts` with a regex that needs LF
 * line boundaries, and T-12 (s30) hashed `src/workroot/journal-location.ts`
 * raw, giving db59465f... (CRLF) instead of the pinned 075bca54... (LF).
 * Both now go through `support/source-text.ts`, which applies the source
 * fingerprint's convention (CRLF to LF, nothing else) and refuses binary
 * content. Every example here is built in memory from the committed files:
 * no file is written.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { DEFAULT_LAUNCHER_PATH } from '../../src/m0/windows-containment.ts';
import { PRODUCTION_HELPER_PATH, TEST_VARIANT_HELPER_PATH } from '../../src/workroot/helper-native.ts';
import { sourceFingerprint } from '../../tools/diagnostics/source-info.ts';
import { normalizeSourceBytes, readSourceText, sourceSha256, sourceSha256Of } from './support/source-text.ts';

const REPO = nodePath.resolve(import.meta.dirname, '..', '..');
const rawSha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
/** The committed (LF) form, whatever this checkout uses. */
const lfOf = (file: string): Buffer => normalizeSourceBytes(fs.readFileSync(nodePath.join(REPO, file)));
const crlf = (b: Buffer): Buffer => Buffer.from(b.toString('latin1').replace(/\n/g, '\r\n'), 'latin1');

// 009B changed the file under S4-1, so both forms are the current ones; the runner's observed pair is in the header.
const JOURNAL_LOCATION_LF = 'e4a4b9eb7db72d8ae304245e35e116d7af0964e325b0d0ae0252db790a40f0c4';
const JOURNAL_LOCATION_CRLF = '4934a7a440b9ad6ee92d0b59fc4a80a4745c160bab0645da037fa634264254fc';

test('A-032-04 the LF and CRLF checkouts of journal-location.ts have two raw hashes and one normalized identity', () => {
  const lf = lfOf('src/workroot/journal-location.ts');
  const cr = crlf(lf);
  // Old behaviour (raw bytes): the two checkouts disagree, exactly as observed.
  assert.equal(rawSha(lf), JOURNAL_LOCATION_LF);
  assert.equal(rawSha(cr), JOURNAL_LOCATION_CRLF);
  // New behaviour: one normalized identity, equal to the T-12 pin.
  assert.equal(sourceSha256Of(lf), JOURNAL_LOCATION_LF);
  assert.equal(sourceSha256Of(cr), JOURNAL_LOCATION_LF);
  assert.equal(sourceSha256(nodePath.join(REPO, 'src/workroot/journal-location.ts')), JOURNAL_LOCATION_LF, 'this checkout');
});

test('A-032-04 a real source change still changes the normalized hash (content, a lone CR, a removed or added line)', () => {
  const lf = lfOf('src/workroot/journal-location.ts');
  const text = lf.toString('latin1');
  const variants = [
    text.replace('export', 'exports'), // one identifier
    text.replace('\n', '\r'), // a lone CR is content, not a line ending
    text.replace(/\n[^\n]*\n/, '\n'), // a line removed
    `${text}\n`, // a trailing line added
    text.replace(/\n/, '\n\n'), // an empty line added
    text.replace(' ', '\t'), // other whitespace is content
  ];
  for (const v of variants) {
    const b = Buffer.from(v, 'latin1');
    assert.notEqual(sourceSha256Of(b), JOURNAL_LOCATION_LF);
    assert.notEqual(sourceSha256Of(crlf(b)), JOURNAL_LOCATION_LF);
  }
});

test('A-032-04 the normalization matches the source fingerprint\'s convention and refuses binary content', () => {
  // Same rule as tools/diagnostics/source-info.ts (CRLF -> LF over latin1), so the pins and the fingerprint agree.
  const fpSrc = fs.readFileSync(nodePath.join(REPO, 'tools', 'diagnostics', 'source-info.ts'), 'utf8');
  assert.match(fpSrc, /toString\('latin1'\)\.replace\(\/\\r\\n\/g, '\\n'\)/);
  assert.equal(normalizeSourceBytes(Buffer.from('a\r\nb\rc\n\r\n', 'latin1')).toString('latin1'), 'a\nb\rc\n\n');
  assert.equal(normalizeSourceBytes(Buffer.from('\u00e9\r\n', 'utf8')).toString('utf8'), '\u00e9\n', 'multibyte UTF-8 preserved');
  // Binary identities are never normalized: the launcher and helper binaries hold NUL bytes and are refused.
  for (const p of [DEFAULT_LAUNCHER_PATH, PRODUCTION_HELPER_PATH, TEST_VARIANT_HELPER_PATH]) {
    assert.ok(fs.existsSync(p), p);
    assert.throws(() => sourceSha256(p), /binary content/);
  }
  assert.throws(() => sourceSha256Of(Buffer.from([0x61, 0x00, 0x0d, 0x0a])), /binary content/);
  // The fingerprint itself is unchanged by line endings (already true; recorded for completeness).
  assert.match(sourceFingerprint(REPO).fingerprint, /^[0-9a-f]{16}$/);
});

/** The s23 (S3-L40) structural extraction, as it is now done: LF-normalized text, unchanged pattern. */
function removePortsBlock(text: string): string | null {
  return /export function windowsRemovePorts[\s\S]*?\n}\n/.exec(text)?.[0] ?? null;
}

test('A-032-03 the windowsRemovePorts extraction: LF and CRLF read the same; the old raw read failed on CRLF', () => {
  const file = nodePath.join(REPO, 'test', 'native-s3', 'support', 'native-env.ts');
  const lf = normalizeSourceBytes(fs.readFileSync(file));
  const cr = crlf(lf);
  // Old behaviour: the raw CRLF text does not match the LF-only pattern (the hosted runner's failure).
  assert.equal(removePortsBlock(cr.toString('utf8')), null);
  assert.ok(removePortsBlock(lf.toString('utf8')) !== null);
  // New behaviour: normalized first, both forms give the identical block.
  const a = removePortsBlock(normalizeSourceBytes(lf).toString('utf8'));
  const b = removePortsBlock(normalizeSourceBytes(cr).toString('utf8'));
  assert.ok(a !== null);
  assert.equal(a, b);
  assert.equal(readSourceText(file), lf.toString('utf8'));
});

test('A-032-03 every prohibited-operation assertion still fires on a CRLF source', () => {
  const file = nodePath.join(REPO, 'test', 'native-s3', 'support', 'native-env.ts');
  const lf = normalizeSourceBytes(fs.readFileSync(file)).toString('utf8');
  const block = removePortsBlock(lf)!;
  const prohibited = /recursive|rmSync|readdir|chmod|chown|\battrib\b|force/;
  assert.doesNotMatch(block, prohibited);
  assert.match(block, /fs\.rmdirSync\(p\)/);
  assert.match(block, /fs\.unlinkSync\(p\)/);
  // A forbidden operation inserted into the function is found whatever the line endings.
  for (const insert of ['fs.rmSync(p, { recursive: true, force: true });', 'fs.readdirSync(p);', 'fs.chmodSync(p, 0o777);']) {
    const mutated = lf.replace(block, block.replace(/\n}\n$/, `\n  ${insert}\n}\n`));
    for (const form of [Buffer.from(mutated, 'utf8'), crlf(Buffer.from(mutated, 'utf8'))]) {
      const got = removePortsBlock(normalizeSourceBytes(form).toString('utf8'));
      assert.ok(got !== null);
      assert.match(got, prohibited, insert);
    }
  }
  // The module-wide rules of S3-L40 also hold on a CRLF form (comments stripped as in s23).
  const strip = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const f of ['cleanup.ts', 'boundary.ts']) {
    const lfText = normalizeSourceBytes(fs.readFileSync(nodePath.join(REPO, 'test', 'native-s3', 'support', f))).toString('utf8');
    const crText = normalizeSourceBytes(crlf(Buffer.from(lfText, 'utf8'))).toString('utf8');
    assert.equal(strip(crText), strip(lfText));
    assert.match(strip(`${crText}\r\nfs.readdirSync(x);\r\n`.replace(/\r\n/g, '\n')), /\breaddir/);
  }
});

test('A-032-03 adjacent check: the helper path budget define reads the same from LF and CRLF', () => {
  const lf = normalizeSourceBytes(fs.readFileSync(nodePath.join(REPO, 'native', 'win-workroot-helper', 'helper-pure.h')));
  assert.doesNotMatch(crlf(lf).toString('utf8'), /#define HP_MAX_PATH 100u\n/, 'old behaviour: the raw CRLF text fails the LF pattern');
  for (const form of [lf, crlf(lf)]) assert.match(normalizeSourceBytes(form).toString('utf8'), /#define HP_MAX_PATH 100u\n/);
  assert.doesNotMatch(normalizeSourceBytes(Buffer.from(lf.toString('latin1').replace('HP_MAX_PATH 100u', 'HP_MAX_PATH 101u'), 'latin1')).toString('utf8'), /#define HP_MAX_PATH 100u\n/);
});

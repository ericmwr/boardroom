/**
 * Line-ending normalization for structural source inspection and text-source
 * hashes (Assignment 005B.3F.3G, A-032-03 and A-032-04).
 *
 * A Windows checkout can convert committed LF line endings to CRLF
 * (Windows CI run 1: `core.autocrlf` on the hosted runner), so a test that
 * inspects or hashes a source file must not depend on the checkout's line
 * endings. The convention is the source fingerprint's
 * (`tools/diagnostics/source-info.ts`): every CRLF pair becomes LF, byte for
 * byte; a lone CR is content and stays (so it still changes a hash). Nothing
 * else is touched: no trimming, no Unicode normalization, no other
 * whitespace.
 *
 * Text only. A file holding a NUL byte is refused, so binary identities
 * (executables, native pins) can never be hashed through this module; they
 * are always compared on their raw bytes. The workflow identity
 * (A-031-03, Git blob bytes) is not computed here either.
 *
 * Reads only, never writes; repository files only.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';

/** CRLF to LF at byte level; refuses binary content (a NUL byte). */
export function normalizeSourceBytes(bytes: Uint8Array): Buffer {
  const b = Buffer.from(bytes);
  if (b.includes(0)) throw new Error('binary content: text-source normalization refused (compare raw bytes instead)');
  return Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
}

/** SHA-256 (hex) of the normalized source bytes. */
export function sourceSha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(normalizeSourceBytes(bytes)).digest('hex');
}

/** SHA-256 (hex) of a repository source file, independent of the checkout's line endings. */
export function sourceSha256(file: string): string {
  return sourceSha256Of(fs.readFileSync(file));
}

/** A repository source file as UTF-8 text with LF line endings, for structural inspection. */
export function readSourceText(file: string): string {
  return normalizeSourceBytes(fs.readFileSync(file)).toString('utf8');
}

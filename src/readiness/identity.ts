/**
 * Executable content identity (Assignment 004B.2, C7 and F-010).
 *
 * Four questions stay separate, and no answer implies the next:
 *  1. discovery      - is there exactly one native executable? (discovery.ts)
 *  2. publisher      - does its Authenticode signature name the documented
 *                      publisher? (discovery.ts signatureVerdict)
 *  3. content        - which exact bytes are they? (this module: SHA-256)
 *  4. authorization  - may Boardroom run them? Never decided here. A newly
 *                      discovered hash is only a fact; it becomes an approved
 *                      execution identity only through a reviewed change to
 *                      APPROVED_EXECUTABLE_IDENTITIES under a future,
 *                      separately authorized assignment, and even then a
 *                      launch path must hold its own authorization.
 *
 * Hashing reads the file's bytes. It never executes, loads or maps the file
 * for execution. The full hash stays in memory; reports carry a 16-character
 * prefix (the report secret scanner treats 64-hex runs as possible secrets).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { ApprovedExecutableIdentity, ExecutableIdentity, ExecutionAuthorization, ReadinessProvider } from './types.ts';

const CHUNK = 1024 * 1024;
export const IDENTITY_PREFIX_LENGTH = 16;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * Approved execution identities. Adding, replacing or removing an entry
 * requires a reviewed change under a separately authorized assignment (F-010).
 * Every other executable, an updated Claude Code, Codex or Grok Build included, stays blocked.
 */
export const APPROVED_EXECUTABLE_IDENTITIES: readonly ApprovedExecutableIdentity[] = [
  // Inspected by the Architect on Eric's PC: Authenticode Valid.
  { provider: 'claude', sha256: '345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298', publisher: 'Anthropic, PBC', version: '2.1.322.0', approvedIn: '011B' },
  // A second Claude Code beside the first, used only when named with --claude-program. Inspected on Eric's PC: Authenticode Valid; the same bytes as the published npm package win32-x64 2.1.358.
  { provider: 'claude', sha256: '3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454', publisher: 'Anthropic, PBC', version: '2.1.358.0', approvedIn: '016D-1B', onlyWhenNamed: true },
  // Inspected on Eric's PC: Authenticode Valid; the same bytes as the published npm package 0.180.0-win32-x64.
  { provider: 'codex', sha256: '1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2', publisher: 'OpenAI OpCo, LLC', version: '0.180.0', approvedIn: '012B' },
  // Inspected on Eric's PC: Authenticode Valid; the same bytes as the published release. Its unpacked programs are pinned in src/live/program-parts.ts.
  { provider: 'grok', sha256: 'a9dbc7d1083fac53dae9d4d9f3601b1622290fb2b86ef4468add647ac8bdf1d3', publisher: 'X Corp.', version: '2.0.25', approvedIn: '013B' },
];

function identity(status: ExecutableIdentity['status'], reason: string, extra: Partial<ExecutableIdentity> = {}): ExecutableIdentity {
  return { status, sha256: null, sha256Prefix: null, sizeBytes: null, modifiedMs: null, reason, ...extra };
}

/**
 * SHA-256 of a file's content, read in chunks through a single handle.
 * Size and modification time are compared before and after reading, so a
 * file that changes while it is read is reported as CHANGED_DURING_READ
 * instead of producing a hash of mixed content.
 */
export function computeExecutableIdentity(file: string): ExecutableIdentity {
  let before: fs.Stats;
  try {
    before = fs.statSync(file);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? identity('MISSING', 'The file no longer exists.') : identity('UNREADABLE', `The file's metadata could not be read (${code ?? 'error'}).`);
  }
  if (!before.isFile()) return identity('NOT_A_REGULAR_FILE', 'The path is not a regular file.');
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch (e) {
    return identity('UNREADABLE', `The file could not be opened for reading (${(e as NodeJS.ErrnoException).code ?? 'error'}).`, { sizeBytes: before.size, modifiedMs: before.mtimeMs });
  }
  const hash = createHash('sha256');
  let total = 0;
  try {
    const opened = fs.fstatSync(fd);
    const buf = Buffer.alloc(CHUNK);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, null);
      if (n === 0) break;
      hash.update(buf.subarray(0, n));
      total += n;
    }
    const after = fs.fstatSync(fd);
    if (opened.size !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || total !== before.size) {
      return identity('CHANGED_DURING_READ', 'The file changed while it was being read; no identity is reported.', { sizeBytes: after.size, modifiedMs: after.mtimeMs });
    }
  } catch (e) {
    return identity('UNREADABLE', `The file could not be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).`, { sizeBytes: before.size, modifiedMs: before.mtimeMs });
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* already closed */
    }
  }
  const sha256 = hash.digest('hex');
  return {
    status: 'COMPUTED',
    sha256,
    sha256Prefix: sha256.slice(0, IDENTITY_PREFIX_LENGTH),
    sizeBytes: before.size,
    modifiedMs: before.mtimeMs,
    reason: 'SHA-256 of the file content (file read, never executed). Identification only: not an approved execution identity.',
  };
}

/** Compare a selected executable's identity with the approved list. Never grants execution. */
export function authorizationFor(
  provider: ReadinessProvider,
  id: ExecutableIdentity | null,
  approved: readonly ApprovedExecutableIdentity[] = APPROVED_EXECUTABLE_IDENTITIES,
): ExecutionAuthorization {
  const base = { executionAuthorized: false as const };
  if (id === null) return { ...base, approval: 'NOT_APPLICABLE', reason: 'No executable is selected. Execution is not authorized.' };
  const forProvider = approved.filter((a) => a.provider === provider);
  if (id.status !== 'COMPUTED' || id.sha256 === null) {
    return { ...base, approval: forProvider.length === 0 ? 'NO_APPROVED_IDENTITY' : 'DIFFERS_FROM_APPROVED_IDENTITY', reason: `The content identity could not be established (${id.status}). Execution is not authorized.` };
  }
  if (forProvider.length === 0) {
    return { ...base, approval: 'NO_APPROVED_IDENTITY', reason: 'No execution identity has been approved for this provider. A discovered hash never approves itself; approval needs a reviewed change under a separately authorized assignment. Execution is not authorized.' };
  }
  if (forProvider.some((a) => a.sha256 === id.sha256)) {
    return { ...base, approval: 'MATCHES_APPROVED_IDENTITY', reason: 'The content matches an approved identity. This is a precondition only: execution still needs its own authorization and a full-hash check immediately before launch.' };
  }
  return { ...base, approval: 'DIFFERS_FROM_APPROVED_IDENTITY', reason: 'The executable differs from every approved identity (for example after an update). It must not be run until a new identity is reviewed and approved.' };
}

export type PreExecutionVerdict = 'MATCH' | 'HASH_MISMATCH' | 'EXECUTABLE_MISSING' | 'EXECUTABLE_UNREADABLE' | 'NOT_A_REGULAR_FILE' | 'CHANGED_DURING_READ' | 'INVALID_EXPECTED_HASH';

/**
 * Full-hash comparison for use immediately before a future, separately
 * authorized launch. Fails closed on every outcome other than an exact match
 * of the full 64-character hash. Not called by the readiness diagnostic,
 * which never launches anything.
 *
 * Remaining gap (documented in ADR-005 / the readiness README): the file can
 * still be replaced between this check and process creation. A launch path
 * should keep the window small and re-check after exit.
 */
export function verifyIdentityBeforeExecution(file: string, expectedSha256: string): { verdict: PreExecutionVerdict; ok: boolean; observedPrefix: string | null; reason: string } {
  const expected = expectedSha256.toLowerCase();
  if (!SHA256_HEX.test(expected)) return { verdict: 'INVALID_EXPECTED_HASH', ok: false, observedPrefix: null, reason: 'The expected identity is not a full 64-character SHA-256. Prefixes are never accepted for execution.' };
  const id = computeExecutableIdentity(file);
  const prefix = id.sha256Prefix;
  switch (id.status) {
    case 'MISSING':
      return { verdict: 'EXECUTABLE_MISSING', ok: false, observedPrefix: null, reason: 'The executable has disappeared. Do not run anything; run readiness discovery again.' };
    case 'UNREADABLE':
      return { verdict: 'EXECUTABLE_UNREADABLE', ok: false, observedPrefix: null, reason: `The executable could not be read: ${id.reason}` };
    case 'NOT_A_REGULAR_FILE':
      return { verdict: 'NOT_A_REGULAR_FILE', ok: false, observedPrefix: null, reason: 'The path is no longer a regular file.' };
    case 'CHANGED_DURING_READ':
      return { verdict: 'CHANGED_DURING_READ', ok: false, observedPrefix: null, reason: 'The executable changed while it was being verified (an update may be in progress).' };
    default:
      break;
  }
  if (id.sha256 !== expected) return { verdict: 'HASH_MISMATCH', ok: false, observedPrefix: prefix, reason: 'The executable content differs from the approved identity (it was updated or replaced). Do not run it.' };
  return { verdict: 'MATCH', ok: true, observedPrefix: prefix, reason: 'The full SHA-256 matches the expected identity.' };
}

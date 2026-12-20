/**
 * S3.1 work-root ownership journal: record schema, canonical serialization
 * and per-record integrity digests (Assignment 005B.3B; architecture
 * proposal 005B.3A sections 6.4, 21.3, 22 and 27).
 *
 * Pure logic. Nothing here touches the file system, a process or a clock.
 *
 * Record kinds in S3 (proposal section 21.3): workroot-intent,
 * workroot-helper, workroot-refused, workroot-created, workroot-verified,
 * workroot-marker, workroot-ready. workroot-abandoned and journal-sealed
 * are deferred or withdrawn (section 26): an S3 reader treats them as an
 * unknown kind, which is corruption (fail closed).
 *
 * Canonical form: JSON with object keys sorted by code unit, no
 * whitespace, ASCII only, integers only. A record line must be byte for
 * byte the canonical serialization of the record it parses to; anything
 * else (extra spaces, another key order, duplicate keys, escapes that
 * change the bytes) is structural damage. The digest is the SHA-256 of the
 * canonical JSON of the record without its digest field. It detects torn
 * or damaged records and hand edits that break the format; it is not a
 * security seal (proposal section 6.8).
 *
 * No record holds a path, an account name, a SID or a file name from
 * inside a folder (ADR-007 section 10; matrix S3-L24): only digests,
 * identities as hex or decimal text, and fixed codes.
 */
import { createHash } from 'node:crypto';

export const JOURNAL_SCHEMA = 1;
/** Bytes per record line, excluding its line feed (proposal section 6.4). */
export const MAX_RECORD_BYTES = 4096;
/** Bytes per journal file (contract J, proposal section 6.2). */
export const MAX_JOURNAL_BYTES = 1024 * 1024;
/** Component and version written into every record's `tool` field. */
export const JOURNAL_TOOL = 'boardroom-s3.1-005B.3B';

export const RECORD_KINDS = [
  'workroot-intent',
  'workroot-helper',
  'workroot-refused',
  'workroot-created',
  'workroot-verified',
  'workroot-marker',
  'workroot-ready',
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/**
 * Helper refusal codes (protocol 2, 005B.3C.1; PROTOCOL.md section 6).
 * 005B.3C added ancestor-not-directory, token-integrity, token-appcontainer,
 * token-impersonating, token-uncertain, os-error and fixture-boundary (test
 * variant only); 005B.3C.1 added ancestor-identity-mismatch (A-023-01);
 * existing journals stay readable (only additions).
 */
export const REFUSAL_REASONS = [
  'exists',
  'parent-missing',
  'ancestor-reparse',
  'ancestor-not-directory',
  'ancestor-identity-mismatch',
  'path-not-canonical',
  'unsupported-volume',
  'token-elevated',
  'token-integrity',
  'token-appcontainer',
  'token-impersonating',
  'token-uncertain',
  'deadline-exceeded',
  'access-denied',
  'os-error',
  'fixture-boundary',
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** The helper's read-back verdict at creation (`verify` of workroot-created). */
export const CREATED_VERIFY = [
  'ok',
  'not-protected',
  'extra-entry',
  'missing-entry',
  'wrong-owner',
  'inherit-flags',
  'identity-mismatch',
  // 005B.3C (native helper checks; additions only)
  'access-mask',
  'entry-type',
  'null-dacl',
  'not-directory',
  'not-empty',
  'creation-time',
  'unreadable',
] as const;
export type CreatedVerify = (typeof CREATED_VERIFY)[number];

/** The failing C4 check recorded by workroot-verified with result failed. */
export const VERIFY_FAILED_CHECKS = ['identity-differs', 'ancestor-differs', 'helper-ancestor-differs', 'contract-a-helper', 'contract-a-probe', 'not-empty'] as const;
export type VerifyFailedCheck = (typeof VERIFY_FAILED_CHECKS)[number];

/** Identity of the work root, marker or attempts folder: volume serial, file ID, creation time (proposal 6.7, A-3A-5). */
export interface FileIdentity {
  volumeSerial: string;
  fileId: string;
  creationTime: string;
}
/** Identity of an existing ancestor at C0 (volume serial and file ID). */
export interface AncestorIdentity {
  volumeSerial: string;
  fileId: string;
}

interface Common {
  schema: 1;
  rootId: string;
  at: string;
  tool: string;
}
export interface IntentRecord extends Common {
  kind: 'workroot-intent';
  pathDigest: string;
  parentIdentity: AncestorIdentity;
  ancestorIdentities: AncestorIdentity[];
  helperSha256Prefix: string;
  userSidDigest: string;
}
export interface HelperRecord extends Common {
  kind: 'workroot-helper';
  pid: number;
  creationTime: string;
}
export interface RefusedRecord extends Common {
  kind: 'workroot-refused';
  reason: RefusalReason;
}
export interface CreatedRecord extends Common {
  kind: 'workroot-created';
  identity: FileIdentity;
  sddlDigest: string;
  ancestorIdentities: AncestorIdentity[];
  verify: CreatedVerify;
}
export interface VerifiedPassedRecord extends Common {
  kind: 'workroot-verified';
  result: 'passed';
  identity: FileIdentity;
  contractA: { helper: 'PASS'; probe: 'PASS' };
  entries: 0;
}
export interface VerifiedFailedRecord extends Common {
  kind: 'workroot-verified';
  result: 'failed';
  check: VerifyFailedCheck;
}
export type VerifiedRecord = VerifiedPassedRecord | VerifiedFailedRecord;
export interface MarkerRecord extends Common {
  kind: 'workroot-marker';
  markerIdentity: FileIdentity;
  markerDigest: string;
  markerSize: number;
}
export interface ReadyRecord extends Common {
  kind: 'workroot-ready';
  attemptsIdentity: FileIdentity;
  contractB: 'PASS';
}
/** A record without its digest (what a writer builds). */
export type RecordBody = IntentRecord | HelperRecord | RefusedRecord | CreatedRecord | VerifiedRecord | MarkerRecord | ReadyRecord;
/** A record with its digest (what is written and read). */
export type JournalRecord = RecordBody & { digest: string };

const HEX64 = /^[0-9a-f]{64}$/;
const HEX16 = /^[0-9a-f]{16}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TOOL = /^[a-z0-9][A-Za-z0-9.-]{0,63}$/;
const VOLUME_SERIAL = /^[0-9a-f]{1,16}$/;
const FILE_ID = /^[0-9a-f]{1,32}$/;
const DECIMAL = /^(0|[1-9][0-9]{0,24})$/;
/** Ancestors from the drive root to the parent: bounded (a long chain is refused by V-checks first). */
export const MAX_ANCESTORS = 64;
/** Marker size bound (the marker is a small JSON file). */
export const MAX_MARKER_BYTES = 4096;

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** True for an ASCII string without control characters. */
function isPrintableAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) return false;
  }
  return true;
}

/**
 * Canonical JSON: sorted keys, no whitespace. Only plain objects, arrays,
 * printable-ASCII strings and non-negative safe integers are representable;
 * anything else throws (a writer bug, never data).
 */
export function canonicalJson(value: unknown): string {
  if (typeof value === 'string') {
    if (!isPrintableAscii(value)) throw new TypeError('canonicalJson: non-ASCII or control character in string');
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('canonicalJson: only non-negative safe integers');
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  throw new TypeError(`canonicalJson: unsupported value of type ${value === null ? 'null' : typeof value}`);
}

/** Digest of a record body (canonical JSON without the digest field). */
export function recordDigest(body: RecordBody | Record<string, unknown>): string {
  const copy: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  delete copy.digest;
  return sha256Hex(canonicalJson(copy));
}

/** Seals a body with its digest and returns the line bytes, line feed included. Throws when the body is not a valid record. */
export function serializeRecord(body: RecordBody): Buffer {
  const record = { ...body, digest: recordDigest(body) } as JournalRecord;
  const v = validateRecord(record);
  if (!v.ok) throw new TypeError(`serializeRecord: invalid ${body.kind} record (${v.reason})`);
  const text = canonicalJson(record);
  if (Buffer.byteLength(text) > MAX_RECORD_BYTES) throw new TypeError('serializeRecord: record over the line bound');
  return Buffer.from(`${text}\n`, 'ascii');
}

/** Builds the common fields of a record. `at` is an ISO-8601 UTC timestamp with milliseconds. */
export function common(rootId: string, now: Date): Common {
  return { schema: 1, rootId, at: now.toISOString(), tool: JOURNAL_TOOL };
}

// ---------------------------------------------------------------- validation

type Check = { ok: true } | { ok: false; reason: string };
const OK: Check = { ok: true };
const fail = (reason: string): Check => ({ ok: false, reason });

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

function exactKeys(o: Record<string, unknown>, keys: readonly string[]): Check {
  const have = Object.keys(o).sort();
  const want = [...keys].sort();
  if (have.length !== want.length || have.some((k, i) => k !== want[i])) return fail(`fields differ from the schema (have ${have.join(',')})`);
  return OK;
}

function str(o: Record<string, unknown>, k: string, re: RegExp): Check {
  const v = o[k];
  return typeof v === 'string' && re.test(v) ? OK : fail(`field ${k} invalid`);
}

function oneOf(o: Record<string, unknown>, k: string, values: readonly string[]): Check {
  const v = o[k];
  return typeof v === 'string' && values.includes(v) ? OK : fail(`field ${k} invalid`);
}

export function isFileIdentity(v: unknown): v is FileIdentity {
  return (
    isPlainObject(v) &&
    exactKeys(v, ['volumeSerial', 'fileId', 'creationTime']).ok &&
    typeof v.volumeSerial === 'string' && VOLUME_SERIAL.test(v.volumeSerial) &&
    typeof v.fileId === 'string' && FILE_ID.test(v.fileId) &&
    typeof v.creationTime === 'string' && DECIMAL.test(v.creationTime)
  );
}

export function isAncestorIdentity(v: unknown): v is AncestorIdentity {
  return (
    isPlainObject(v) &&
    exactKeys(v, ['volumeSerial', 'fileId']).ok &&
    typeof v.volumeSerial === 'string' && VOLUME_SERIAL.test(v.volumeSerial) &&
    typeof v.fileId === 'string' && FILE_ID.test(v.fileId)
  );
}

function ancestors(o: Record<string, unknown>, k: string): Check {
  const v = o[k];
  return Array.isArray(v) && v.length >= 1 && v.length <= MAX_ANCESTORS && v.every(isAncestorIdentity) ? OK : fail(`field ${k} invalid`);
}

function all(...checks: Check[]): Check {
  return checks.find((c) => !c.ok) ?? OK;
}

const COMMON_KEYS = ['schema', 'kind', 'rootId', 'at', 'tool', 'digest'] as const;

/**
 * Strict semantic validation of a parsed record (schema, kind, exact field
 * set, types and formats). The digest itself is checked by the line parser.
 */
export function validateRecord(o: unknown): Check {
  if (!isPlainObject(o)) return fail('not an object');
  if (o.schema !== JOURNAL_SCHEMA) return fail('unknown schema');
  if (typeof o.kind !== 'string' || !(RECORD_KINDS as readonly string[]).includes(o.kind)) return fail('unknown kind');
  const base = all(str(o, 'rootId', UUID_V4), str(o, 'at', AT), str(o, 'tool', TOOL), str(o, 'digest', HEX64));
  if (!base.ok) return base;
  if (Number.isNaN(Date.parse(o.at as string))) return fail('field at invalid');
  const kind = o.kind as RecordKind;
  const keys = (extra: string[]): Check => exactKeys(o, [...COMMON_KEYS, ...extra]);
  switch (kind) {
    case 'workroot-intent':
      return all(
        keys(['pathDigest', 'parentIdentity', 'ancestorIdentities', 'helperSha256Prefix', 'userSidDigest']),
        str(o, 'pathDigest', HEX64),
        isAncestorIdentity(o.parentIdentity) ? OK : fail('field parentIdentity invalid'),
        ancestors(o, 'ancestorIdentities'),
        str(o, 'helperSha256Prefix', HEX16),
        str(o, 'userSidDigest', HEX64),
      );
    case 'workroot-helper':
      return all(
        keys(['pid', 'creationTime']),
        typeof o.pid === 'number' && Number.isSafeInteger(o.pid) && o.pid > 0 && o.pid <= 0xffffffff ? OK : fail('field pid invalid'),
        str(o, 'creationTime', DECIMAL),
      );
    case 'workroot-refused':
      return all(keys(['reason']), oneOf(o, 'reason', REFUSAL_REASONS));
    case 'workroot-created':
      return all(
        keys(['identity', 'sddlDigest', 'ancestorIdentities', 'verify']),
        isFileIdentity(o.identity) ? OK : fail('field identity invalid'),
        str(o, 'sddlDigest', HEX64),
        ancestors(o, 'ancestorIdentities'),
        oneOf(o, 'verify', CREATED_VERIFY),
      );
    case 'workroot-verified':
      if (o.result === 'passed') {
        const ca = o.contractA;
        return all(
          keys(['result', 'identity', 'contractA', 'entries']),
          isFileIdentity(o.identity) ? OK : fail('field identity invalid'),
          isPlainObject(ca) && exactKeys(ca, ['helper', 'probe']).ok && ca.helper === 'PASS' && ca.probe === 'PASS' ? OK : fail('field contractA invalid'),
          o.entries === 0 ? OK : fail('field entries invalid'),
        );
      }
      if (o.result === 'failed') return all(keys(['result', 'check']), oneOf(o, 'check', VERIFY_FAILED_CHECKS));
      return fail('field result invalid');
    case 'workroot-marker':
      return all(
        keys(['markerIdentity', 'markerDigest', 'markerSize']),
        isFileIdentity(o.markerIdentity) ? OK : fail('field markerIdentity invalid'),
        str(o, 'markerDigest', HEX64),
        typeof o.markerSize === 'number' && Number.isSafeInteger(o.markerSize) && o.markerSize > 0 && o.markerSize <= MAX_MARKER_BYTES ? OK : fail('field markerSize invalid'),
      );
    case 'workroot-ready':
      return all(keys(['attemptsIdentity', 'contractB']), isFileIdentity(o.attemptsIdentity) ? OK : fail('field attemptsIdentity invalid'), o.contractB === 'PASS' ? OK : fail('field contractB invalid'));
  }
}

/** Outcome of parsing one line (without its line feed). */
export type LineParse =
  | { ok: true; record: JournalRecord }
  /** structural: the bytes are not a whole, undamaged canonical record (torn, damaged, edited). */
  | { ok: false; damage: 'structural'; reason: string }
  /** semantic: whole and undamaged (digest matches) but not a valid S3 record (unknown schema or kind, bad field). */
  | { ok: false; damage: 'semantic'; reason: string }
  /** oversize: longer than any record a writer can produce; never a torn append. */
  | { ok: false; damage: 'oversize'; reason: string };

const UTF8 = new TextDecoder('utf-8', { fatal: true });

export function parseLine(bytes: Uint8Array): LineParse {
  if (bytes.length > MAX_RECORD_BYTES) return { ok: false, damage: 'oversize', reason: 'line over 4 KiB' };
  if (bytes.includes(0)) return { ok: false, damage: 'structural', reason: 'NUL byte' };
  let text: string;
  try {
    text = UTF8.decode(bytes);
  } catch {
    return { ok: false, damage: 'structural', reason: 'invalid UTF-8' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, damage: 'structural', reason: 'not complete JSON' };
  }
  if (!isPlainObject(parsed)) return { ok: false, damage: 'structural', reason: 'not a JSON object' };
  if (typeof parsed.digest !== 'string' || !HEX64.test(parsed.digest)) return { ok: false, damage: 'structural', reason: 'digest missing or malformed' };
  let canonical: string;
  let digest: string;
  try {
    canonical = canonicalJson(parsed);
    digest = recordDigest(parsed);
  } catch {
    return { ok: false, damage: 'structural', reason: 'not representable in canonical form' };
  }
  if (digest !== parsed.digest) return { ok: false, damage: 'structural', reason: 'digest mismatch' };
  if (canonical !== text) return { ok: false, damage: 'structural', reason: 'not in canonical form' };
  const v = validateRecord(parsed);
  if (!v.ok) return { ok: false, damage: 'semantic', reason: v.reason };
  return { ok: true, record: parsed as unknown as JournalRecord };
}

/** SHA-256 of the canonical, case-folded path (proposal section 6.4). The path itself is never stored. */
export function pathDigestOf(canonicalPath: string): string {
  return sha256Hex(canonicalPath.toLowerCase());
}

export function identityEquals(a: FileIdentity, b: FileIdentity): boolean {
  return a.volumeSerial === b.volumeSerial && a.fileId === b.fileId && a.creationTime === b.creationTime;
}

export function ancestorsEqual(a: readonly AncestorIdentity[], b: readonly AncestorIdentity[]): boolean {
  return a.length === b.length && a.every((x, i) => x.volumeSerial === b[i]!.volumeSerial && x.fileId === b[i]!.fileId);
}

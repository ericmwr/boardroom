/**
 * Creation-helper protocol 1: the go-handshake H1 to H7 and the exact line
 * formats of the native helper (Assignment 005B.3C, step S3.2; proposal
 * sections 4.3 and 23; the normative text is
 * native/win-workroot-helper/PROTOCOL.md).
 *
 * 005B.3B (S3.1) used a provisional simulated line format (finding F-3B-5,
 * "accepted for simulation only; finalized under S3.2"). This module now
 * holds the final format: the native helper (native/win-workroot-helper/)
 * writes exactly these lines, the Node wrapper (helper-native.ts) reads them
 * through the same HelperSession interface the simulation uses, and the
 * orchestrator (creation.ts) parses them with the functions below.
 *
 *   H1 spawn non-detached, standard input a pipe, no shell
 *   H2 helper -> {"protocol":1,"phase":"ready","helper":"1.0.0",
 *                 "variant":"production","pid":<n>,"creationTime":"<decimal>"}
 *      then it waits for standard input; no file-system action
 *   H3 writer appends and flushes workroot-helper {pid, creationTime}
 *   H4 only then the writer sends exactly "go\n"
 *   H5 the helper accepts go once, within its 5-second self-deadline; on end
 *      of input, any other byte or a second message it exits without creating
 *   H6 the writer waits for the exit (10 s, terminate, 5 s more); an exit that
 *      is never observed leaves the creation unresolved (elapsed time never
 *      proves termination)
 *   H7 the lock is released only after the exit was observed or the writer
 *      stopped
 *
 * Every function here is pure. Nothing reads the file system or a clock.
 */
import { evaluateContractA, parseSddl } from '../readiness/sddl.ts';
import { type AncestorIdentity, CREATED_VERIFY, type CreatedVerify, type FileIdentity, MAX_ANCESTORS, REFUSAL_REASONS, type RefusalReason, sha256Hex } from './journal-schema.ts';

export const HELPER_PROTOCOL = 1;
export const HELPER_VERSION = '1.0.0';
export const HELPER_VARIANTS = ['production', 'test'] as const;
export type HelperVariant = (typeof HELPER_VARIANTS)[number];

/** Longest output line without its line feed (native HP_MAX_LINE). */
export const HELPER_LINE_MAX_BYTES = 4096;
/** Longest SDDL the helper reports (native HP_MAX_SDDL). */
export const HELPER_SDDL_MAX = 512;
/** Most path components the helper pins (native HP_MAX_COMPONENTS): the drive root plus 49. */
export const HELPER_MAX_ANCESTORS = 50;
/** The whole of standard output: a ready line and a result line, each with its line feed. */
export const HELPER_STDOUT_MAX_BYTES = 2 * (HELPER_LINE_MAX_BYTES + 1);
/** The authorization message (H4), byte for byte. */
export const GO_MESSAGE = 'go\n';

export const READY_TIMEOUT_MS = 5000;
export const RESULT_TIMEOUT_MS = 10000;
export const EXIT_WAIT_MS = 10000;
export const EXIT_AFTER_TERMINATE_MS = 5000;
/** After the exit: how long the end of standard output may take to arrive (trailing-output check). */
export const TRAILING_WAIT_MS = 2000;

/** Exit codes (PROTOCOL.md section 7). Only EXIT_RESULT accompanies a result the writer acts on. */
export const HELPER_EXIT = { RESULT: 0, USAGE: 2, NOT_AUTHORIZED: 3, INTERNAL: 4, FAULT: 70 } as const;
/** The wrapper's own code for "no process was started" (never an operating-system exit code here). */
export const EXIT_NOT_STARTED = -1;
/** The wrapper's own code for "ended by a signal" (POSIX test hosts only). */
export const EXIT_SIGNALLED = -2;

export type ReadLine = { kind: 'line'; text: string } | { kind: 'eof' } | { kind: 'timeout' } | { kind: 'violation'; detail: string };
export type WaitExit = { kind: 'exited'; code: number } | { kind: 'timeout' };

export interface HelperSession {
  /**
   * The process ID of the process actually started, as the operating system
   * returned it to the spawning call; null when no process was started. The
   * ready line's pid must equal it.
   */
  readonly spawnedPid: number | null;
  readLine(timeoutMs: number): Promise<ReadLine>;
  sendGo(): Promise<void>;
  /** End of input: a helper that has not received go exits without creating (H5). */
  closeInput(): Promise<void>;
  waitExit(timeoutMs: number): Promise<WaitExit>;
  terminate(): Promise<void>;
}
export interface HelperLauncher {
  spawn(): Promise<HelperSession>;
}

export interface HelperReady {
  pid: number;
  creationTime: string;
  variant: HelperVariant;
  helper: string;
}
export type HelperResult =
  | { outcome: 'created'; identity: FileIdentity; ancestorIdentities: AncestorIdentity[]; linkCount: number; verify: CreatedVerify; sddl: string; sddlDigest: string }
  | { outcome: 'refused'; reason: RefusalReason; win32: number }
  | { outcome: 'created-unverifiable'; win32: number };

// Canonical forms. One spelling per value, so string equality is identity equality.
/** Unsigned decimal without leading zeros. */
const DECIMAL = /^(0|[1-9][0-9]{0,19})$/;
/** Lowercase hexadecimal without prefix or leading zeros: 32-bit volume serial. */
const HEX32 = /^(0|[1-9a-f][0-9a-f]{0,7})$/;
/** Same, 64-bit file index. */
const HEX64BIT = /^(0|[1-9a-f][0-9a-f]{0,15})$/;
const SEMVER = /^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/;
const SDDL_CHARS = /^[A-Za-z0-9:;()-]+$/;
const INT64_MAX = (1n << 63n) - 1n;
const UINT32_MAX = 0xffffffff;

function decimalInt64(v: unknown): v is string {
  return typeof v === 'string' && DECIMAL.test(v) && BigInt(v) <= INT64_MAX;
}
function uint32(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= UINT32_MAX;
}

/** One line as the helper may write it: printable ASCII only, bounded, no line feed or carriage return. */
export function lineShapeViolation(text: string): string | null {
  if (text.length > HELPER_LINE_MAX_BYTES) return 'line-too-long';
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) return 'non-ascii-or-control';
  }
  return null;
}

function strictObject(text: string): Record<string, unknown> | null {
  if (lineShapeViolation(text) !== null) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

const keysAre = (o: Record<string, unknown>, keys: string[]): boolean => {
  const a = Object.keys(o).sort();
  const b = [...keys].sort();
  return a.length === b.length && a.every((k, i) => k === b[i]);
};

function nativeIdentity(v: unknown): v is FileIdentity {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return keysAre(o, ['volumeSerial', 'fileId', 'creationTime']) && typeof o.volumeSerial === 'string' && HEX32.test(o.volumeSerial) && typeof o.fileId === 'string' && HEX64BIT.test(o.fileId) && decimalInt64(o.creationTime);
}
function nativeAncestor(v: unknown): v is AncestorIdentity {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return keysAre(o, ['volumeSerial', 'fileId']) && typeof o.volumeSerial === 'string' && HEX32.test(o.volumeSerial) && typeof o.fileId === 'string' && HEX64BIT.test(o.fileId);
}

/** Strict parse of the H2 line; null is a protocol violation. */
export function parseReady(text: string): HelperReady | null {
  const o = strictObject(text);
  if (o === null || !keysAre(o, ['protocol', 'phase', 'helper', 'variant', 'pid', 'creationTime'])) return null;
  if (o.protocol !== HELPER_PROTOCOL || o.phase !== 'ready') return null;
  if (typeof o.helper !== 'string' || !SEMVER.test(o.helper)) return null;
  if (typeof o.variant !== 'string' || !(HELPER_VARIANTS as readonly string[]).includes(o.variant)) return null;
  if (!uint32(o.pid) || o.pid === 0) return null;
  if (!decimalInt64(o.creationTime) || o.creationTime === '0') return null;
  return { pid: o.pid, creationTime: o.creationTime, variant: o.variant as HelperVariant, helper: o.helper };
}

/** Strict parse of the result line; null is a protocol violation. */
export function parseResult(text: string): HelperResult | null {
  const o = strictObject(text);
  if (o === null || o.protocol !== HELPER_PROTOCOL || o.phase !== 'result') return null;
  if (o.outcome === 'refused') {
    if (!keysAre(o, ['protocol', 'phase', 'outcome', 'reason', 'win32']) || !uint32(o.win32)) return null;
    return typeof o.reason === 'string' && (REFUSAL_REASONS as readonly string[]).includes(o.reason) ? { outcome: 'refused', reason: o.reason as RefusalReason, win32: o.win32 } : null;
  }
  if (o.outcome === 'created-unverifiable') {
    if (!keysAre(o, ['protocol', 'phase', 'outcome', 'win32']) || !uint32(o.win32)) return null;
    return { outcome: 'created-unverifiable', win32: o.win32 };
  }
  if (o.outcome === 'created') {
    if (!keysAre(o, ['protocol', 'phase', 'outcome', 'identity', 'ancestorIdentities', 'linkCount', 'verify', 'sddl'])) return null;
    if (!nativeIdentity(o.identity)) return null;
    const a = o.ancestorIdentities;
    if (!Array.isArray(a) || a.length < 1 || a.length > Math.min(HELPER_MAX_ANCESTORS, MAX_ANCESTORS) || !a.every(nativeAncestor)) return null;
    if (!uint32(o.linkCount)) return null;
    if (typeof o.verify !== 'string' || !(CREATED_VERIFY as readonly string[]).includes(o.verify)) return null;
    if (typeof o.sddl !== 'string' || o.sddl.length > HELPER_SDDL_MAX || (o.sddl.length > 0 && !SDDL_CHARS.test(o.sddl))) return null;
    if (o.verify === 'ok' && o.sddl.length === 0) return null;
    return { outcome: 'created', identity: o.identity, ancestorIdentities: a, linkCount: o.linkCount, verify: o.verify as CreatedVerify, sddl: o.sddl, sddlDigest: sha256Hex(o.sddl) };
  }
  return null;
}

/** FILETIME (100 ns units since 1601-01-01 UTC) as Unix milliseconds. */
export function filetimeToUnixMs(ft: string): number {
  return Number(BigInt(ft) / 10000n) - 11644473600000;
}

/** Slack allowed between the spawn window and the helper's reported creation time (clock granularity). */
export const CREATION_TIME_SLACK_MS = 2000;

/**
 * The ready line against the process the wrapper actually started (H2):
 * the expected variant, the same process ID, and a creation time inside the
 * spawn window [spawn called, ready line received] (with slack). A creation
 * time outside it is contradictory evidence about the helper's identity.
 */
export function readyContradiction(ready: HelperReady, expect: { variant: HelperVariant; spawnedPid: number | null; spawnCalledMs: number; readyReceivedMs: number }): string | null {
  if (ready.variant !== expect.variant) return 'wrong-variant';
  if (ready.helper !== HELPER_VERSION) return 'wrong-helper-version';
  if (expect.spawnedPid === null) return 'no-process-id';
  if (ready.pid !== expect.spawnedPid) return 'pid-mismatch';
  const ms = filetimeToUnixMs(ready.creationTime);
  if (ms < expect.spawnCalledMs - CREATION_TIME_SLACK_MS || ms > expect.readyReceivedMs + CREATION_TIME_SLACK_MS) return 'creation-time-outside-spawn-window';
  return null;
}

/**
 * Internal consistency of a created result (the helper's own evidence):
 * one volume for the folder and every ancestor, a file ID different from
 * every ancestor's, distinct ancestors, a folder not older than the helper
 * process, and, when the helper says "ok", an SDDL that itself meets
 * contract A for its own owner. A contradiction makes the result unusable
 * (protocol violation: outcome unknown), never a recorded creation.
 * Contract A for the real current user is evaluated again in C4.
 */
export function createdContradiction(ready: HelperReady, r: Extract<HelperResult, { outcome: 'created' }>): string | null {
  const ids = new Set<string>();
  for (const a of r.ancestorIdentities) {
    if (a.volumeSerial !== r.identity.volumeSerial) return 'volume-differs';
    if (a.fileId === r.identity.fileId) return 'file-id-of-ancestor';
    if (ids.has(a.fileId)) return 'duplicate-ancestor';
    ids.add(a.fileId);
  }
  if (BigInt(r.identity.creationTime) < BigInt(ready.creationTime)) return 'folder-older-than-helper';
  if (r.verify === 'ok') {
    const p = parseSddl(r.sddl);
    if (!p.ok || p.sd.owner === null) return 'sddl-unparseable';
    const own = evaluateContractA(r.sddl, { token: { userSid: p.sd.owner, groupSids: [], elevated: false } });
    if (own.outcome !== 'MET') return 'verify-ok-but-sddl-not-contract-a';
  }
  return null;
}

/**
 * H6: waits for the exit, bounded: EXIT_WAIT_MS, then terminate and up to
 * EXIT_AFTER_TERMINATE_MS more. Returns the exit code, or null when the
 * exit was never observed (S3-L72).
 */
export async function awaitExit(s: HelperSession): Promise<number | null> {
  const first = await s.waitExit(EXIT_WAIT_MS);
  if (first.kind === 'exited') return first.code;
  try {
    await s.terminate();
  } catch {
    // terminate failing is the same as the exit never being observed
  }
  const second = await s.waitExit(EXIT_AFTER_TERMINATE_MS);
  return second.kind === 'exited' ? second.code : null;
}

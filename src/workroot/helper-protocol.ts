/**
 * S3.1 creation-helper handshake H1 to H7, simulated side (Assignment
 * 005B.3B; proposal section 23).
 *
 * The orchestrator talks to the helper through HelperSession only. In
 * 005B.3B every session is a simulation (test support); the native helper
 * and its Node wrapper are 005B.3C (E-12, not approved) and must implement
 * the same interface. The line format below is the simulated protocol; the
 * native helper's exact output is fixed and reviewed in 005B.3C.
 *
 *   H1 spawn non-detached, standard input a pipe
 *   H2 helper -> {"creationTime":"<decimal>","phase":"ready","pid":<n>}
 *      then it blocks reading standard input; no file-system action
 *   H3 writer appends and flushes workroot-helper {pid, creationTime}
 *   H4 only then the writer sends go
 *   H5 the helper accepts go once; on end of input it exits without creating
 *   H6 the writer waits for the exit (10 s, terminate, 5 s more)
 *   H7 the lock is released only after the exit was observed or the
 *      writer stopped
 */
import { type AncestorIdentity, CREATED_VERIFY, type CreatedVerify, type FileIdentity, isAncestorIdentity, isFileIdentity, MAX_ANCESTORS, REFUSAL_REASONS, type RefusalReason } from './journal-schema.ts';

export const HELPER_LINE_MAX_BYTES = 2048;
export const READY_TIMEOUT_MS = 5000;
export const RESULT_TIMEOUT_MS = 10000;
export const EXIT_WAIT_MS = 10000;
export const EXIT_AFTER_TERMINATE_MS = 5000;

export type ReadLine = { kind: 'line'; text: string } | { kind: 'eof' } | { kind: 'timeout' };
export type WaitExit = { kind: 'exited'; code: number } | { kind: 'timeout' };

export interface HelperSession {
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
}
export type HelperResult =
  | { outcome: 'created'; identity: FileIdentity; sddlDigest: string; ancestorIdentities: AncestorIdentity[]; verify: CreatedVerify }
  | { outcome: 'refused'; reason: RefusalReason };

const DECIMAL = /^(0|[1-9][0-9]{0,24})$/;
const HEX64 = /^[0-9a-f]{64}$/;

function strictObject(text: string): Record<string, unknown> | null {
  if (Buffer.byteLength(text) > HELPER_LINE_MAX_BYTES) return null;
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

/** Strict parse of the H2 line; null is a protocol violation. */
export function parseReady(text: string): HelperReady | null {
  const o = strictObject(text);
  if (o === null || !keysAre(o, ['phase', 'pid', 'creationTime']) || o.phase !== 'ready') return null;
  if (typeof o.pid !== 'number' || !Number.isSafeInteger(o.pid) || o.pid <= 0 || o.pid > 0xffffffff) return null;
  if (typeof o.creationTime !== 'string' || !DECIMAL.test(o.creationTime)) return null;
  return { pid: o.pid, creationTime: o.creationTime };
}

/** Strict parse of the result line; null is a protocol violation. */
export function parseResult(text: string): HelperResult | null {
  const o = strictObject(text);
  if (o === null || o.phase !== 'result') return null;
  if (o.outcome === 'refused') {
    if (!keysAre(o, ['phase', 'outcome', 'reason'])) return null;
    return typeof o.reason === 'string' && (REFUSAL_REASONS as readonly string[]).includes(o.reason) ? { outcome: 'refused', reason: o.reason as RefusalReason } : null;
  }
  if (o.outcome === 'created') {
    if (!keysAre(o, ['phase', 'outcome', 'identity', 'sddlDigest', 'ancestorIdentities', 'verify'])) return null;
    if (!isFileIdentity(o.identity)) return null;
    if (typeof o.sddlDigest !== 'string' || !HEX64.test(o.sddlDigest)) return null;
    const a = o.ancestorIdentities;
    if (!Array.isArray(a) || a.length < 1 || a.length > MAX_ANCESTORS || !a.every(isAncestorIdentity)) return null;
    if (typeof o.verify !== 'string' || !(CREATED_VERIFY as readonly string[]).includes(o.verify)) return null;
    return { outcome: 'created', identity: o.identity, sddlDigest: o.sddlDigest, ancestorIdentities: a, verify: o.verify as CreatedVerify };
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

/**
 * File identities from Node's bigint lstat, in the journal's forms
 * (Assignment 005B.3D, step S3.3; proposal sections 6.7 and 10 item 3,
 * Architect finding A-3A-5).
 *
 * The helper reports the work root's identity from its own handle
 * (PROTOCOL.md section 5): volume serial (lowercase hex), 64-bit file ID
 * (lowercase hex) and creation time (Windows FILETIME, decimal). Readiness
 * and the writer's own observations (C4, marker, attempts\) see the same
 * objects through Node's bigint lstat. This module is the only conversion
 * between the two, so both sides compare like with like:
 *
 *   volumeSerial = st.dev  as lowercase hex
 *   fileId       = st.ino  as lowercase hex
 *   creationTime = st.birthtimeNs / 100 + 116444736000000000 (FILETIME)
 *
 * [Native assumption, S3-W03] On Windows, libuv fills dev with the
 * volume serial number, ino with the full 64-bit file index and birthtime
 * with the creation time at 100-nanosecond resolution, so the conversion
 * is exact. Nothing in the cloud establishes this; on Linux the values are
 * simply the host's own (device number, inode, birth time).
 *
 * Pure: no file-system access here.
 */
import type fs from 'node:fs';
import type { AncestorIdentity, FileIdentity } from './journal-schema.ts';

/** 100-nanosecond intervals between 1601-01-01 and 1970-01-01 (UTC). */
export const FILETIME_UNIX_EPOCH = 116444736000000000n;

/** Unix nanoseconds to a FILETIME decimal string (truncating below 100 ns; never negative). */
export function filetimeFromUnixNs(ns: bigint): string {
  const ft = ns / 100n + FILETIME_UNIX_EPOCH;
  return (ft < 0n ? 0n : ft).toString();
}

/** The fields an identity needs (bigint lstat, or an opened file's bigint fstat). */
export type IdentityStats = Pick<fs.BigIntStats, 'dev' | 'ino' | 'birthtimeNs'>;

/** The identity of an object from its bigint lstat or its opened descriptor's fstat (never from a followed link). */
export function fileIdentityFromStats(st: IdentityStats): FileIdentity {
  return { volumeSerial: st.dev.toString(16), fileId: st.ino.toString(16), creationTime: filetimeFromUnixNs(st.birthtimeNs) };
}

/** The identity of an ancestor (volume serial and file ID only, as C0 records it). */
export function ancestorIdentityFromStats(st: fs.BigIntStats): AncestorIdentity {
  return { volumeSerial: st.dev.toString(16), fileId: st.ino.toString(16) };
}


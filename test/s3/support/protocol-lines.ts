/**
 * Builders for helper protocol 2 lines (Assignment 005B.3C; the format
 * native/win-workroot-helper/PROTOCOL.md specifies and helper-pure.h
 * writes). Used by the simulated helpers and the fake native helper so
 * every test speaks the final format. EC-2 only.
 */
import type { AncestorIdentity, CreatedVerify, FileIdentity } from '../../../src/workroot/journal-schema.ts';
import { HELPER_PROTOCOL, HELPER_VERSION } from '../../../src/workroot/helper-protocol.ts';

/** A synthetic user SID (never a real account's). */
export const TEST_USER_SID = 'S-1-5-21-1000000001-1000000002-1000000003-1001';
/** Contract A exactly, as ConvertSecurityDescriptorToStringSecurityDescriptorW would write it for TEST_USER_SID. */
export const CONTRACT_A_SDDL = `O:${TEST_USER_SID}D:PAI(A;OICI;FA;;;${TEST_USER_SID})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;

export function readyLine(o: { pid: number; creationTime: string; variant?: string; helper?: string }): string {
  return JSON.stringify({ protocol: HELPER_PROTOCOL, phase: 'ready', helper: o.helper ?? HELPER_VERSION, variant: o.variant ?? 'production', pid: o.pid, creationTime: o.creationTime });
}

export function createdLine(o: { identity: FileIdentity; ancestors: AncestorIdentity[]; verify?: CreatedVerify | string; sddl?: string; linkCount?: number }): string {
  return JSON.stringify({ protocol: HELPER_PROTOCOL, phase: 'result', outcome: 'created', identity: o.identity, ancestorIdentities: o.ancestors, linkCount: o.linkCount ?? 1, verify: o.verify ?? 'ok', sddl: o.sddl ?? CONTRACT_A_SDDL });
}

export function refusedLine(reason: string, win32 = 0): string {
  return JSON.stringify({ protocol: HELPER_PROTOCOL, phase: 'result', outcome: 'refused', reason, win32 });
}

export function unverifiableLine(win32 = 5): string {
  return JSON.stringify({ protocol: HELPER_PROTOCOL, phase: 'result', outcome: 'created-unverifiable', win32 });
}

/**
 * Probe expectations and probe-entry readings for the S3 native suite
 * (Assignment 005B.3F.4A, A-034-01).
 *
 * Pure: no file system, no process, no environment. Nothing runs on import.
 *
 * A-034-01: the suite's own probe adapter (native-env.ts runProbe) passed
 * only the directory access-list expectations to parseProbeOutput, so the
 * parser treated every node as "no file access list wanted" and refused a
 * plain file that carried the access list the suite had asked for (fileAcl,
 * S3-W02 and S3-W09). The production probe (createWindowsProbe) always passed
 * both arrays. `probeExpectations` states both arrays once, aligned with the
 * nodes, so every native call site hands the parser exactly what the request
 * asked for.
 *
 * `readProbeEntry` tells the reasons for a missing access list apart (probe
 * did not run, section incomplete, entry refused by the parser, entry error,
 * no list requested) so a probe-result problem is never reported as an
 * inheritance finding. Its description holds only fixed status words, the
 * probe's fixed error codes and the parser's count-only section messages:
 * never a SID, a descriptor, a user name or a path.
 */
import type { ProbeNode } from '../../../src/readiness/fs-guard.ts';
import { parseProbeOutput, type SecurityPathResult, type SecurityProbeResult } from '../../../src/readiness/metadata-probe.ts';

/** The two expectation arrays of one probe request, index-aligned with its nodes. */
export interface ProbeExpectations {
  /** A directory's access list was requested (node.acl). */
  acl: boolean[];
  /** A plain file's access list was requested (node.fileAcl === true; 005B.3D contract J reading). */
  fileAcl: boolean[];
}

export function probeExpectations(nodes: readonly Pick<ProbeNode, 'acl' | 'fileAcl'>[]): ProbeExpectations {
  return { acl: nodes.map((n) => n.acl), fileAcl: nodes.map((n) => n.fileAcl === true) };
}

/**
 * The security section of one probe run's output, read with exactly the
 * request's expectations (A-034-01). Every production protection of the
 * parser applies unchanged: a reparse point carrying anything, an access
 * list that was not requested, a missing requested list, a malformed view
 * or an inconsistent descriptor is refused.
 */
export function parseNativeProbeSection(stdout: string, nodes: readonly Pick<ProbeNode, 'acl' | 'fileAcl'>[]): SecurityProbeResult | null {
  const e = probeExpectations(nodes);
  return parseProbeOutput(stdout, 0, nodes.length, e.acl, e.fileAcl).security ?? null;
}

export type ProbeEntryStatus =
  /** The probe did not run, exited non-zero or printed no security section. */
  | 'probe-failed'
  /** The section had no entry at this index (wrong count or missing list). */
  | 'section-incomplete'
  /** The parser refused this entry (for example an access list that was not requested). */
  | 'entry-malformed'
  /** The probe reported one of its fixed error codes for this entry. */
  | 'entry-error'
  /** An access list was read and accepted. */
  | 'acl-read'
  /** Accepted entry without an access list (none requested). */
  | 'no-acl';

export interface ProbeEntryReading {
  status: ProbeEntryStatus;
  sddl: string | null;
  attributes: number | null;
  /** The probe's fixed per-entry error code, or null. */
  error: string | null;
  /** The parser's section-level message (fixed text with counts only), or null. */
  sectionError: string | null;
}

export function readProbeEntry(sec: SecurityProbeResult | null, index: number): ProbeEntryReading {
  if (sec === null) return { status: 'probe-failed', sddl: null, attributes: null, error: null, sectionError: null };
  const sectionError = sec.error;
  if (!Number.isInteger(index) || index < 0 || index >= sec.paths.length) return { status: 'section-incomplete', sddl: null, attributes: null, error: null, sectionError };
  const r: SecurityPathResult | null | undefined = sec.paths[index];
  if (r === null || r === undefined) return { status: 'entry-malformed', sddl: null, attributes: null, error: null, sectionError };
  if (r.error !== null) return { status: 'entry-error', sddl: null, attributes: r.attributes, error: r.error, sectionError };
  return { status: r.sddl !== null ? 'acl-read' : 'no-acl', sddl: r.sddl, attributes: r.attributes, error: null, sectionError };
}

/** Sanitized one-line description (status words, fixed codes and counts only). */
export function describeProbeEntry(r: ProbeEntryReading): string {
  return `${r.status}${r.error !== null ? ` (${r.error})` : ''}${r.sectionError !== null ? `; section: ${r.sectionError}` : ''}`;
}

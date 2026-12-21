/**
 * R1-10 — the sanitized console report of the W10 recovery diagnostic
 * (Assignment 005B.3F.4D).
 *
 * Console output only: the diagnostic writes no file (no persistent
 * diagnostic writes). The report holds per-check outcomes, counts,
 * classifications, identity comparison results (equal / different /
 * unavailable) and stop reasons. It never holds a path, a machine or user
 * name, a SID, an object name of the retained fixtures, an identity value
 * or private configuration.
 *
 * Defence in depth: the texts the checks produce are fixed phrases with
 * counts, but every line still passes through `sanitizeLine`, and the whole
 * text is scanned afterwards (`outputFindings`); when anything is found the
 * detail is withheld and only check ids and statuses are printed.
 */
import os from 'node:os';
import { identifyingUserName, redact, scanForSecrets } from '../../src/m0/redact.ts';
import type { DiagnosticResult } from './diagnostic.ts';
import { HISTORICAL, RECOVERY_ASSIGNMENT, RECOVERY_TOOL, RECOVERY_TOOL_VERSION } from './expectations.ts';
import type { Mode } from './gate.ts';

export interface SanitizeInput {
  /** Path roots replaced by tokens (LOCALAPPDATA, USERPROFILE, TEMP, the workspace, the evidence folder). */
  roots: [string, string][];
  /** Strings that must never appear (user name, host name, home folder, fixture names, identity values, SID). */
  literals: string[];
}

const SID = /\bS-1-\d+(?:-\d+)+/g;
const FIXTURE_NAME = /\b(br-s3-|b-)[A-Za-z0-9_-]{24}\b/g;
const LONG_NUMBER = /\b\d{8,}\b/g;
const PERSONAL_PATH = /[A-Za-z]:\\Users\\(?!Public\b)[^\\\s"']+/;
const DRIVE_PATH = /\b[A-Za-z]:\\[^\s"']+/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The sanitization context for this process (values only from the environment, the workspace and the run). */
export function sanitizeInputFor(env: Readonly<Record<string, string | undefined>>, repoRoot: string, evidenceDir: string | null, secrets: readonly string[]): SanitizeInput {
  const get = (n: string): string | undefined => {
    const k = Object.keys(env).find((x) => x.toUpperCase() === n);
    const v = k === undefined ? undefined : env[k];
    return v !== undefined && v.length >= 3 ? v.replace(/[\\/]+$/, '') : undefined;
  };
  const roots: [string, string][] = [];
  const add = (v: string | undefined, t: string): void => {
    if (v !== undefined && v.length >= 3) roots.push([v, t]);
  };
  if (evidenceDir !== null) add(evidenceDir.replace(/[\\/]+$/, ''), '<evidence>');
  add(repoRoot.replace(/[\\/]+$/, ''), '<workspace>');
  add(get('LOCALAPPDATA'), '%LOCALAPPDATA%');
  add(get('APPDATA'), '%APPDATA%');
  add(get('TEMP'), '%TEMP%');
  add(get('TMP'), '%TEMP%');
  add(get('USERPROFILE'), '%USERPROFILE%');
  add(os.tmpdir().replace(/[\\/]+$/, ''), '%TEMP%');
  roots.sort((a, b) => b[0].length - a[0].length);
  const literals: string[] = [...secrets.filter((x) => (/^\d+$/.test(x) ? x.length >= 6 : x.length >= 3))];
  const u = identifyingUserName();
  if (u !== undefined && u.length >= 2) literals.push(u);
  if (os.homedir().length > 3) literals.push(os.homedir());
  if (os.hostname().length >= 3) literals.push(os.hostname());
  return { roots, literals };
}

export function sanitizeLine(s: string, c: SanitizeInput): string {
  let out = s;
  for (const [v, t] of c.roots) for (const form of new Set([v, v.replace(/\\/g, '/'), v.replace(/\//g, '\\')])) out = out.replace(new RegExp(escapeRe(form), 'gi'), t);
  for (const lit of [...c.literals].sort((a, b) => b.length - a.length)) out = out.replace(new RegExp(escapeRe(lit), 'gi'), '<withheld>');
  out = out.replace(SID, '<sid>').replace(FIXTURE_NAME, (_m, p: string) => `${p}<name>`).replace(LONG_NUMBER, '<n>').replace(DRIVE_PATH, '<path>');
  return redact(out, { literals: [], tmpDir: os.tmpdir() });
}

/** Finding ids only (never the matching text). Empty means the text may be shared. */
export function outputFindings(text: string, c: SanitizeInput): string[] {
  const f = new Set<string>();
  for (const s of scanForSecrets(text, [])) f.add(`secret-pattern:${s}`);
  if (new RegExp(SID.source).test(text)) f.add('sid');
  if (new RegExp(FIXTURE_NAME.source).test(text)) f.add('fixture-name');
  if (/\b\d{8,}\b/.test(text)) f.add('long-number');
  if (PERSONAL_PATH.test(text) || /\b[A-Za-z]:\\/.test(text)) f.add('path');
  for (const lit of c.literals) if (lit.length >= 3 && text.toLowerCase().includes(lit.toLowerCase())) f.add('identity-string');
  for (const [v] of c.roots) if (text.toLowerCase().includes(v.toLowerCase())) f.add('root-path');
  return [...f].sort();
}

export interface ReportHeader {
  fingerprint: string;
  revision: string | null;
  mode: Mode;
  listingAuthorized: boolean;
}

const LISTED = { local: 'the Local folder', container: 'the run container', base: 'the W10 base' } as const;

/** The whole console report, sanitized and checked; never throws. */
export function renderReport(r: DiagnosticResult, h: ReportHeader, c: SanitizeInput): { text: string; sanitization: 'PASS' | 'WITHHELD' } {
  const lines: string[] = [];
  lines.push(`${RECOVERY_TOOL} ${RECOVERY_TOOL_VERSION} (assignment ${RECOVERY_ASSIGNMENT}); read-only`);
  lines.push(`Diagnostic implementation identity: source fingerprint ${h.fingerprint}, revision ${h.revision === null ? 'not available (no .git)' : h.revision.slice(0, 12)}`);
  lines.push(`Historical evidence identity (examined, not this diagnostic): run ${HISTORICAL.runFolder}, tested revision ${HISTORICAL.revisionPrefix}, tested fingerprint ${HISTORICAL.fingerprint}`);
  lines.push(`Mode: ${h.mode}; exceptional base listing (R1-7): ${h.listingAuthorized ? 'authorized for this run' : 'NOT authorized'}`);
  lines.push('');
  for (const k of r.checks) {
    lines.push(`${k.id.padEnd(5)} ${k.status.padEnd(11)} [${k.evidence}] ${k.title}`);
    for (const f of k.facts) lines.push(`        - ${f}`);
    if (k.reason !== null) lines.push(`        ${k.status === 'SKIPPED' ? 'reason' : 'STOP'}: ${k.reason}`);
  }
  lines.push('');
  const counts = (['PASS', 'FAIL', 'UNAVAILABLE', 'SKIPPED', 'ERROR'] as const).map((s) => `${s} ${r.checks.filter((k) => k.status === s).length}`).join(', ');
  lines.push(`Checks: ${counts}`);
  lines.push(`Stopped at: ${r.stoppedAt ?? 'none'}`);
  lines.push(`Listings performed: ${r.listed.length === 0 ? 'none' : r.listed.map((x) => LISTED[x]).join(', ')}; w10e is never listed`);
  lines.push('The diagnostic itself created, changed, removed, adopted and wrote nothing, and wrote no file (npm and Windows activity are outside this statement).');
  lines.push(`Completion: ${r.completion} (exit ${r.exitCode})`);
  const body = lines.map((l) => sanitizeLine(l, c)).join('\n');
  const findings = outputFindings(body, c);
  if (findings.length === 0) return { text: `${body}\nSanitization: PASS\n`, sanitization: 'PASS' };
  const minimal = [lines[0]!, `Diagnostic implementation identity: source fingerprint ${h.fingerprint}`, ...r.checks.map((k) => `${k.id.padEnd(5)} ${k.status}`), `Completion: ${r.completion} (exit ${r.exitCode})`, `Sanitization: WITHHELD (detail withheld; findings: ${findings.join(', ')})`];
  return { text: `${minimal.join('\n')}\n`, sanitization: 'WITHHELD' };
}

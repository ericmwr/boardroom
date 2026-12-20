/**
 * Evidence of the S3 native suite (Assignment 005B.3E, task section 8).
 *
 * Every stage writes to its own folder
 * `diagnostics-output/native-s3/<stage>-<UTC time>/` (git-ignored):
 *
 *   report.md, report.json   shareable: sanitized, then checked; when the
 *                            check finds anything they are not written and
 *                            the run fails (the findings name patterns only)
 *   local-detail.json        stays on Eric's PC unless the Architect asks
 *                            for it: unsanitized case details (full fixture
 *                            paths, which contain the user name) for
 *                            independent inspection; never SIDs, journal
 *                            contents, credentials or full hashes
 *   ledger.jsonl             append-only record of every fixture base and
 *                            object intent and registration (random base
 *                            names, relative fixed names, identities); read
 *                            by later runs to report what an interrupted run
 *                            left behind
 *
 * Shareable reports never contain a user name, a SID, a full path, a full
 * (64-hex) hash or journal bytes: paths are reduced to %TEMP%,
 * %USERPROFILE%, %LOCALAPPDATA% or <repo>, SIDs to <sid>, hashes to
 * 16-character prefixes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { identifyingUserName, redact, scanForSecrets } from '../../../src/m0/redact.ts';
import type { Stage, Tier } from './gate.ts';
import type { LedgerEvent } from './boundary.ts';

export const NATIVE_SUITE_TOOL = 'boardroom-s3-native-suite';
export const NATIVE_SUITE_VERSION = '0.2.0';
export const NATIVE_SUITE_ASSIGNMENT = '005B.3E.1';
export const NATIVE_SUITE_SCHEMA = 2;

export type CaseOutcome = 'PASS' | 'FAIL' | 'SKIP' | 'NOT_TESTABLE' | 'BLOCKED' | 'HARNESS_ERROR';

/** One object left in place. `declared`: the case declares it may be preserved (helper output without creation evidence, A-025-02). */
export interface LeftItem {
  base: string;
  rel: string;
  reason: string;
  descriptor?: string;
  provenance?: string;
  declared?: boolean;
}

export interface FixtureAccounting {
  basesCreated: number;
  objectsCreated: number;
  removed: number;
  left: LeftItem[];
  vanished: number;
}

export interface CaseRecord {
  id: string;
  title: string;
  /** native: observed on this PC; simulated: logic only (cloud rows); not-run. */
  evidence: 'native' | 'simulated' | 'not-run';
  expected: string;
  outcome: CaseOutcome;
  /** Observations (sanitized in the shareable report). */
  detail: string[];
  /** The case's own failure, kept apart from any cleanup failure. */
  bodyError: string | null;
  cleanupError: string | null;
  fixtures: FixtureAccounting;
  /** Processes this case started and whether each was positively observed to end (the body's own account). */
  processes: { role: string; ended: boolean }[];
  /** A-025-06: the process ledger's settlement before cleanup (authoritative). */
  settlement: { role: string; outcome: 'ended' | 'terminated' | 'unresolved'; how: string }[];
  /** A-025-06: why cleanup was not started (an unresolved process), or null. */
  cleanupSkipped: string | null;
  /** A-025-03: assertions of this row excluded from native execution (reported, never counted as native coverage). */
  excluded: string[];
  durationMs: number;
}

export interface NativeReport {
  schemaVersion: number;
  tool: string;
  toolVersion: string;
  assignment: string;
  stage: Stage;
  tier: Tier;
  startedAt: string;
  endedAt: string;
  source: { gitRevision: string | null; sourceFingerprint: string };
  environment: { platform: string; node: string; powershell: string | null; osRelease: string };
  binaries: { productionHelper: string; testVariantHelper: string; launcher: string; pinsMatch: { productionHelper: boolean; testVariantHelper: boolean; launcher: boolean } };
  cases: CaseRecord[];
  totals: Record<CaseOutcome, number>;
  fixtures: FixtureAccounting;
  /** %TEMP%\br-s3-* names present before and after the run (names are random; counts matter). */
  leftovers: { before: string[]; after: string[] };
  unresolvedProcesses: string[];
  /** Why the remaining cases were not run, or null. */
  stop: string | null;
  /** A-025-03: assertions excluded from native execution in this run (by row). */
  excludedAssertions: string[];
  exitCode: number;
  sanitization: { status: 'PASS' | 'FAIL'; findings: string[] };
  notice: string[];
}

export function emptyAccounting(): FixtureAccounting {
  return { basesCreated: 0, objectsCreated: 0, removed: 0, left: [], vanished: 0 };
}

export function totalsOf(cases: readonly CaseRecord[]): Record<CaseOutcome, number> {
  const t: Record<CaseOutcome, number> = { PASS: 0, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 };
  for (const c of cases) t[c.outcome]++;
  return t;
}

/** Exit code: 0 only when nothing failed, nothing was blocked, no harness error and nothing was left behind. */
/**
 * 0 all passed, nothing left; 1 a failure or harness error; 3 something
 * left that no case declared, or a process not observed to end; 4 blocked;
 * 6 passed, but objects a case declared it may preserve (helper output
 * without creation evidence, A-025-02) were left for manual removal.
 */
export function exitCodeOf(r: Pick<NativeReport, 'totals' | 'fixtures' | 'unresolvedProcesses'>): number {
  if (r.totals.FAIL > 0 || r.totals.HARNESS_ERROR > 0) return 1;
  if (r.fixtures.left.some((l) => l.declared !== true) || r.unresolvedProcesses.length > 0) return 3;
  if (r.totals.BLOCKED > 0) return 4;
  if (r.fixtures.left.length > 0) return 6;
  return 0;
}

// ---------------------------------------------------------------- sanitization

export interface SanitizeContext {
  /** [value, token] pairs, replaced longest first, case-insensitively on Windows. */
  roots: [string, string][];
  /** Strings that must never appear (user name, home folder, host name). */
  literals: string[];
  windows: boolean;
}

const SID = /\bS-1-\d+(?:-\d+)+/g;
const UUID = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const HEX_LONG = /\b[0-9a-fA-F]{32,}\b/g;
const PERSONAL_PATH = /[A-Za-z]:\\Users\\(?!Public\b)[^\\\s"']+/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeContext(env: Readonly<Record<string, string | undefined>>, repoRoot: string, windows: boolean): SanitizeContext {
  const get = (n: string): string | undefined => {
    const k = Object.keys(env).find((x) => x.toUpperCase() === n);
    const v = k === undefined ? undefined : env[k];
    return v !== undefined && v.length >= 3 ? v.replace(/[\\/]+$/, '') : undefined;
  };
  const roots: [string, string][] = [];
  const add = (v: string | undefined, t: string): void => {
    if (v !== undefined) roots.push([v, t]);
  };
  add(os.tmpdir().replace(/[\\/]+$/, ''), '%TEMP%');
  add(get('TEMP'), '%TEMP%');
  add(get('TMP'), '%TEMP%');
  add(get('LOCALAPPDATA'), '%LOCALAPPDATA%');
  add(get('APPDATA'), '%APPDATA%');
  add(get('USERPROFILE'), '%USERPROFILE%');
  add(repoRoot.replace(/[\\/]+$/, ''), '<repo>');
  if (!windows) add(os.homedir(), '~');
  roots.sort((a, b) => b[0].length - a[0].length);
  const literals: string[] = [];
  const u = identifyingUserName();
  if (u !== undefined && u.length >= 2) literals.push(u);
  if (os.homedir().length > 3) literals.push(os.homedir());
  if (os.hostname().length >= 3) literals.push(os.hostname());
  return { roots, literals, windows };
}

export function sanitizeText(s: string, ctx: SanitizeContext): string {
  let out = s;
  for (const [v, t] of ctx.roots) {
    for (const form of new Set([v, v.replace(/\\/g, '/'), v.replace(/\//g, '\\')])) out = out.replace(new RegExp(escapeRe(form), ctx.windows ? 'gi' : 'g'), t);
  }
  out = out.replace(SID, '<sid>').replace(UUID, (_m, p: string) => `${p}…`).replace(HEX_LONG, (m) => `${m.slice(0, 16)}…`);
  return redact(out, { literals: ctx.literals, tmpDir: os.tmpdir() });
}

export function sanitizeValue<T>(v: T, ctx: SanitizeContext): T {
  if (typeof v === 'string') return sanitizeText(v, ctx) as unknown as T;
  if (Array.isArray(v)) return v.map((x) => sanitizeValue(x, ctx)) as unknown as T;
  if (typeof v === 'object' && v !== null) {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = sanitizeValue(x, ctx);
    return o as T;
  }
  return v;
}

/** Finding ids only (never the matching text). Empty means the text may be shared. */
export function sanitizationFindings(texts: readonly string[], ctx: SanitizeContext): string[] {
  const f = new Set<string>();
  for (const t of texts) {
    for (const s of scanForSecrets(t, [])) f.add(`secret-pattern:${s}`);
    if (new RegExp(SID.source).test(t)) f.add('sid');
    if (/\b[0-9a-fA-F]{64}\b/.test(t)) f.add('full-hash');
    if (PERSONAL_PATH.test(t)) f.add('personal-path');
    for (const lit of ctx.literals) {
      const re = new RegExp(`(^|[^A-Za-z0-9])${escapeRe(lit)}([^A-Za-z0-9]|$)`, 'i');
      if (re.test(t)) f.add('identity-string');
    }
  }
  return [...f].sort();
}

// ---------------------------------------------------------------- output

export const OUTPUT_ROOT_NAME = path.join('diagnostics-output', 'native-s3');

export function runFolderName(stage: Stage, at: Date): string {
  return `${stage}-${at.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
}

/** Append-only ledger file of one run (outside every fixture). */
export class FileLedger {
  readonly file: string;
  constructor(file: string) {
    this.file = file;
  }
  append(e: LedgerEvent): void {
    fs.appendFileSync(this.file, `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`, { encoding: 'utf8', flag: 'a' });
  }
}

/** Bases recorded by earlier runs' ledgers without a cleanup line: what an interrupted run may have left. */
export function unfinishedBasesFromLedgers(outputRoot: string, exceptFolder: string | null): string[] {
  let runs: string[];
  try {
    runs = fs.readdirSync(outputRoot);
  } catch {
    return [];
  }
  const open = new Set<string>();
  for (const r of runs) {
    if (r === exceptFolder) continue;
    let text: string;
    try {
      text = fs.readFileSync(path.join(outputRoot, r, 'ledger.jsonl'), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      let e: { event?: string; base?: string; left?: number };
      try {
        e = JSON.parse(line) as typeof e;
      } catch {
        continue; // a torn last line from an interrupted run
      }
      if (e.event === 'base-intent' && typeof e.base === 'string') open.add(e.base);
      if (e.event === 'cleanup' && typeof e.base === 'string' && e.left === 0) open.delete(e.base);
    }
  }
  return [...open].sort();
}

export function renderMarkdown(r: NativeReport): string {
  const lines: string[] = [];
  lines.push(`# Boardroom S3 native suite — stage ${r.stage}`, '');
  lines.push(`| Item | Value |`, `|---|---|`);
  lines.push(`| Tool | ${r.tool} ${r.toolVersion} (assignment ${r.assignment}, schema ${r.schemaVersion}) |`);
  lines.push(`| Stage / tier | ${r.stage} / ${r.tier} |`);
  lines.push(`| Started / ended | ${r.startedAt} / ${r.endedAt} |`);
  lines.push(`| Source | revision ${r.source.gitRevision ?? 'unavailable'}, fingerprint ${r.source.sourceFingerprint} |`);
  lines.push(`| Node / PowerShell / OS | ${r.environment.node} / ${r.environment.powershell ?? 'not queried'} / ${r.environment.platform} ${r.environment.osRelease} |`);
  lines.push(`| Helper (production) | ${r.binaries.productionHelper} (pin ${r.binaries.pinsMatch.productionHelper ? 'matches' : 'DOES NOT MATCH'}) |`);
  lines.push(`| Helper (test variant) | ${r.binaries.testVariantHelper} (pin ${r.binaries.pinsMatch.testVariantHelper ? 'matches' : 'DOES NOT MATCH'}) |`);
  lines.push(`| Launcher | ${r.binaries.launcher} (pin ${r.binaries.pinsMatch.launcher ? 'matches' : 'DOES NOT MATCH'}) |`);
  lines.push(`| Totals | ${Object.entries(r.totals).map(([k, v]) => `${k} ${v}`).join(', ')} |`);
  lines.push(`| Fixtures | bases ${r.fixtures.basesCreated}, objects ${r.fixtures.objectsCreated}, removed ${r.fixtures.removed}, left ${r.fixtures.left.length}, vanished ${r.fixtures.vanished} |`);
  lines.push(`| %TEMP%\\br-s3-* before / after | ${r.leftovers.before.length} / ${r.leftovers.after.length} |`);
  lines.push(`| Unresolved processes | ${r.unresolvedProcesses.length === 0 ? 'none' : r.unresolvedProcesses.join('; ')} |`);
  lines.push(`| Excluded from native execution | ${r.excludedAssertions.length === 0 ? 'none' : r.excludedAssertions.join('; ').replace(/\|/g, '\\|')} |`);
  lines.push(`| Stopped early | ${r.stop ?? 'no'} |`);
  lines.push(`| Sanitization | ${r.sanitization.status}${r.sanitization.findings.length > 0 ? ` (${r.sanitization.findings.join(', ')})` : ''} |`);
  lines.push(`| Exit code | ${r.exitCode} |`, '');
  lines.push('## Cases', '', '| Id | Evidence | Outcome | Expected | Observed |', '|---|---|---|---|---|');
  for (const c of r.cases) {
    const obs = [...c.detail, ...c.excluded.map((x) => `EXCLUDED (not native evidence): ${x}`), ...c.settlement.filter((p) => p.outcome !== 'ended').map((p) => `process ${p.role}: ${p.outcome} (${p.how})`), ...(c.bodyError !== null ? [`test failure: ${c.bodyError}`] : []), ...(c.cleanupError !== null ? [`cleanup: ${c.cleanupError}`] : [])].join('<br>').replace(/\|/g, '\\|');
    lines.push(`| ${c.id} | ${c.evidence} | ${c.outcome} | ${c.expected.replace(/\|/g, '\\|')} | ${obs} |`);
  }
  if (r.fixtures.left.length > 0) {
    lines.push('', '## Left in place (see the guide, stage E, for the manual steps)', '');
    for (const l of r.fixtures.left) lines.push(`- ${l.base}${l.rel === '' ? '' : `\\${l.rel}`}${l.descriptor !== undefined ? ` (descriptor ${l.descriptor})` : ''}${l.declared === true ? ' [declared by the case: preserved helper output]' : ''}: ${l.reason}`);
  }
  lines.push('', '## Notice', '', ...r.notice.map((n) => `- ${n}`), '');
  return lines.join('\n');
}

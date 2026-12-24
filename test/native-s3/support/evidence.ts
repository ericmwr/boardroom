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
import type { FailureClass } from './failure-class.ts';
import { type BaseAccount, type ContainerAccount, decideCompletion, type InventoryResult, type Reconciliation, type RunCompletion } from './completion.ts';

export const NATIVE_SUITE_TOOL = 'boardroom-s3-native-suite';
export const NATIVE_SUITE_VERSION = '0.8.1';
export const NATIVE_SUITE_ASSIGNMENT = '008F.1';
/**
 * Schema 4 (005B.3F.2, design R): run container and two-level reconciliation; gate.json records the stage C private-creation authorization.
 * Schema 5 (005B.3F.3D): `acknowledgedHistorical` (acknowledged historical regression names of the legacy %TEMP% listing, separate from the blocking `leftovers`) and `reconciliation.acknowledged`.
 */
export const NATIVE_SUITE_SCHEMA = 5;

export type CaseOutcome = 'PASS' | 'FAIL' | 'SKIP' | 'NOT_TESTABLE' | 'BLOCKED' | 'HARNESS_ERROR';

/** One object left in place. `declared`: the case declares it may be preserved (helper output without creation evidence, A-025-02). */
export interface LeftItem {
  base: string;
  rel: string;
  reason: string;
  descriptor?: string;
  provenance?: string;
  declared?: boolean;
  /** 005B.3E.2: the case that left it and its exact local path (local-detail.json; reduced to %TEMP%\... when shared). */
  caseId?: string;
  path?: string;
  /** 005B.3F.2: the run container this object lies in (for the container's own record: its name, with base = the same name and rel ''). */
  container?: string;
}

/**
 * 005B.3E.2 (A-025-08): one assertion of a case and whether it was actually
 * observed in this run. `excluded`: never executed natively (A-025-03);
 * `not-observed`: the branch did not occur or could not be established, so
 * the case takes no credit for it.
 */
export interface AssertionRecord {
  id: string;
  status: 'observed' | 'not-observed' | 'not-applicable' | 'excluded' | 'failed';
  evidence: string;
}

export interface FixtureAccounting {
  basesCreated: number;
  objectsCreated: number;
  removed: number;
  left: LeftItem[];
  vanished: number;
  /** A-025-07: each base this run created and how its cleanup account ended. */
  bases: BaseAccount[];
  /** 005B.3F.2: 'design-r' for native runs (run container under %LOCALAPPDATA%); 'legacy' only in simulations. */
  layout?: 'design-r' | 'legacy';
  /** 005B.3F.2: this run's container and how its account ended (null: none created). */
  container?: ContainerAccount | null;
  /** 005B.3F.2: run-level left records (the container, an unproven container or base), outside every case. */
  runLeft?: LeftItem[];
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
  /** 008F.1 (A-042-01): only `continuable` may be continued past; a missing value, a safety-critical expectation and any other exception always stop the stage. */
  failureKind?: FailureClass | 'exception';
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
  /** 005B.3E.2: assertions with their observation status (W24 branches A to D; W10's excluded assertion). */
  assertions: AssertionRecord[];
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
  /** %LOCALAPPDATA%\br-s3-* names present before and after the run (005B.3F.2; names are random; counts matter). */
  leftovers: { before: string[]; after: string[] };
  /**
   * 005B.3F.3D: acknowledged historical regression names in the legacy
   * %TEMP% listing (names only; null when that inventory was not collected),
   * with the A-029-01 location-separation verdict of each inventory. Never
   * fixtures, never this run's, never removed, verified, owned or cleaned.
   */
  acknowledgedHistorical?: { source: string; wording: string; before: string[] | null; after: string[] | null; separation: { before: string; after: string } };
  /** A-025-07: whether each physical inventory was collected, and the reconciliation with the registered accounting. */
  inventory: { before: InventoryResult['status'] | string; after: InventoryResult['status'] | string };
  reconciliation: Reconciliation;
  /** 005B.3E.2: the run-level class; CONDITIONAL_COMPLETION_REVIEW_REQUIRED is never a clean pass or native acceptance. */
  completion: RunCompletion;
  completionReasons: string[];
  unresolvedProcesses: string[];
  /** Why the remaining cases were not run, or null. */
  stop: string | null;
  /** A-025-03: assertions excluded from native execution in this run (by row). */
  excludedAssertions: string[];
  exitCode: number;
  sanitization: { status: 'PASS' | 'FAIL'; findings: string[] };
  notice: string[];
  /** 005B.3F.2: the authorization the gate recorded (stage C private creation), or null. */
  authorization?: { stageCPrivateCreation: { fingerprint: string; testHelperSha256Prefix: string } | null };
  /** 005B.3F.2: the design R parent-chain facts of this run (component labels, owner classes, G9, G10; never a path or SID), or null. */
  /** 005B.3F.2: why the run could not prepare its fixture parent or container, or null. */
  runProblem?: { kind: 'blocked' | 'harness'; detail: string } | null;
  parent?: { local: string; facts: { component: string; owner: string; g9: string; g10?: string }[]; layout: { local: number; container: number; base: number; longestTarget: number; maxLocal: number } } | null;
}

export function emptyAccounting(): FixtureAccounting {
  return { basesCreated: 0, objectsCreated: 0, removed: 0, left: [], vanished: 0, bases: [], layout: 'design-r', container: null, runLeft: [] };
}

export function totalsOf(cases: readonly CaseRecord[]): Record<CaseOutcome, number> {
  const t: Record<CaseOutcome, number> = { PASS: 0, FAIL: 0, SKIP: 0, NOT_TESTABLE: 0, BLOCKED: 0, HARNESS_ERROR: 0 };
  for (const c of cases) t[c.outcome]++;
  return t;
}

/**
 * Exit codes (005B.3E.2; decided in completion.ts after the A-025-07
 * reconciliation): 0 PASS, clean completion; 1 FAIL (a case failed) or
 * HARNESS_ERROR (including an inventory that could not be collected);
 * 2 refused by the gate; 3 FAIL: something left that no case declared, a
 * process not confirmed ended, a cleanup not started or failed, or an
 * accounting mismatch; 4 BLOCKED, or SKIP (nothing observed); 5 refused to
 * start because earlier fixtures are present; 6
 * CONDITIONAL_COMPLETION_REVIEW_REQUIRED (declared helper output preserved;
 * stop for Architect review).
 */
export function exitCodeOf(r: Pick<NativeReport, 'cases' | 'unresolvedProcesses' | 'reconciliation'> & { fixtures?: Pick<FixtureAccounting, 'runLeft'>; runProblem?: NativeReport['runProblem'] }): number {
  return decideCompletion({ cases: r.cases, preStop: null, reconciliation: r.reconciliation, unresolvedProcesses: r.unresolvedProcesses, runLeft: r.fixtures?.runLeft ?? [], runProblem: r.runProblem ?? null }).exitCode;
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
      // 005B.3F.2: run containers (the names the %LOCALAPPDATA%\br-s3-* inventory shows).
      const c = e as { container?: string; removed?: boolean };
      if (e.event === 'container-intent' && typeof c.container === 'string') open.add(c.container);
      if (e.event === 'container-cleanup' && typeof c.container === 'string' && c.removed === true) open.delete(c.container);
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
  lines.push(`| **Completion** | **${r.completion}**${r.completion === 'CONDITIONAL_COMPLETION_REVIEW_REQUIRED' ? ' (not a clean pass and not native acceptance: stop for Architect review)' : ''} |`);
  lines.push(`| Completion reasons | ${r.completionReasons.length === 0 ? 'none' : r.completionReasons.join('; ').replace(/\|/g, '\\|')} |`);
  lines.push(`| Totals (case outcomes) | ${Object.entries(r.totals).map(([k, v]) => `${k} ${v}`).join(', ')} |`);
  lines.push(`| Fixtures | bases ${r.fixtures.basesCreated}, objects ${r.fixtures.objectsCreated}, removed ${r.fixtures.removed}, left ${r.fixtures.left.length}, vanished ${r.fixtures.vanished} |`);
  lines.push(`| Blocking fixture entries (%LOCALAPPDATA%\\br-s3-*, legacy %TEMP%) before / after | ${r.leftovers.before.length} / ${r.leftovers.after.length} (inventory ${r.inventory.before} / ${r.inventory.after}) |`);
  const ah = r.acknowledgedHistorical;
  lines.push(`| Acknowledged historical regression names (legacy %TEMP%, not blocking) | ${ah === undefined ? 'not reported' : `${ah.before === null ? 'not collected' : ah.before.length} / ${ah.after === null ? 'not collected' : ah.after.length} (location: ${ah.separation.before} / ${ah.separation.after}); ${ah.wording.replace(/\|/g, '\\|')}`} |`);
  lines.push(`| Run container (design R) | ${r.fixtures.container === undefined || r.fixtures.container === null ? 'none created' : `${r.fixtures.container.status}${r.fixtures.container.reason !== null ? ` (${r.fixtures.container.reason.replace(/\|/g, '\\|')})` : ''}`} |`);
  lines.push(`| Stage C private-creation authorization | ${r.authorization?.stageCPrivateCreation ? `fingerprint ${r.authorization.stageCPrivateCreation.fingerprint}, test-variant helper ${r.authorization.stageCPrivateCreation.testHelperSha256Prefix}` : 'not applicable'} |`);
  lines.push(`| Fixture parent (Local chain) | ${r.parent === undefined || r.parent === null ? 'not evaluated' : `${r.parent.local}; ${r.parent.facts.map((f) => `${f.component}: owner ${f.owner}, G9 ${f.g9}${f.g10 !== undefined ? `, G10 ${f.g10}` : ''}`).join('; ')}; lengths Local ${r.parent.layout.local}, container ${r.parent.layout.container}, base ${r.parent.layout.base}, longest target ${r.parent.layout.longestTarget} (limit 100; Local at most ${r.parent.layout.maxLocal})`} |`);
  lines.push(`| Inventory reconciliation | ${r.reconciliation.ok ? 'reconciled' : `MISMATCH: ${r.reconciliation.problems.join('; ').replace(/\|/g, '\\|')}`}; earlier runs' bases ${r.reconciliation.historical.length} (not this run's; never adopted or removed); this run's preserved ${r.reconciliation.preserved.length} |`);
  lines.push(`| Unresolved processes | ${r.unresolvedProcesses.length === 0 ? 'none' : r.unresolvedProcesses.join('; ')} |`);
  lines.push(`| Excluded from native execution | ${r.excludedAssertions.length === 0 ? 'none' : r.excludedAssertions.join('; ').replace(/\|/g, '\\|')} |`);
  lines.push(`| Stopped early | ${r.stop ?? 'no'} |`);
  lines.push(`| Sanitization | ${r.sanitization.status}${r.sanitization.findings.length > 0 ? ` (${r.sanitization.findings.join(', ')})` : ''} |`);
  lines.push(`| Exit code | ${r.exitCode} |`, '');
  lines.push('## Cases', '', '| Id | Evidence | Outcome | Expected | Observed |', '|---|---|---|---|---|');
  for (const c of r.cases) {
    const obs = [...c.detail, ...c.assertions.map((a) => `assertion ${a.id}: ${a.status.toUpperCase()} (${a.evidence})`), ...c.excluded.map((x) => `EXCLUDED (not native evidence): ${x}`), ...c.settlement.filter((p) => p.outcome !== 'ended').map((p) => `process ${p.role}: ${p.outcome} (${p.how})`), ...(c.bodyError !== null ? [`test failure: ${c.bodyError}`] : []), ...(c.cleanupError !== null ? [`cleanup: ${c.cleanupError}`] : [])].join('<br>').replace(/\|/g, '\\|');
    const partial = c.outcome === 'PASS' && (c.excluded.length > 0 || c.assertions.some((a) => a.status === 'excluded')) ? ' (native assertions only; excluded assertion NOT observed)' : '';
    lines.push(`| ${c.id} | ${c.evidence} | ${c.outcome}${partial} | ${c.expected.replace(/\|/g, '\\|')} | ${obs} |`);
  }
  const runLeft = r.fixtures.runLeft ?? [];
  if (r.fixtures.left.length > 0 || runLeft.length > 0) {
    lines.push('', '## Left in place (do not remove anything before the Architect has reviewed this report; see the guide, stage E)', '');
    for (const l of runLeft) lines.push(`- run container ${l.path ?? l.base}${l.provenance !== undefined ? ` (provenance ${l.provenance})` : ''}${l.declared === true ? ' [holds only declared preserved helper output]' : ' [NOT declared]'}: ${l.reason}`);
    for (const l of r.fixtures.left) lines.push(`- ${l.caseId !== undefined ? `${l.caseId}: ` : ''}${l.path ?? `${l.base}${l.rel === '' ? '' : `\\${l.rel}`}`}${l.descriptor !== undefined ? ` (descriptor ${l.descriptor})` : ''}${l.provenance !== undefined ? ` (provenance ${l.provenance})` : ''}${l.declared === true ? ' [declared by the case: preserved helper output]' : ' [NOT declared]'}: ${l.reason}`);
  }
  if (ah !== undefined && ((ah.before ?? []).length > 0 || (ah.after ?? []).length > 0)) {
    lines.push('', `## Acknowledged historical regression names (legacy %TEMP%; ${ah.source})`, '', `Not blocking and not this run's. ${ah.wording}.`, '');
    for (const n of [...new Set([...(ah.before ?? []), ...(ah.after ?? [])])].sort()) lines.push(`- ${n}${(ah.before ?? []).includes(n) ? '' : ' (not present before the run)'}${(ah.after ?? []).includes(n) ? '' : ' (not present after the run)'}`);
  }
  lines.push('', '## Notice', '', ...r.notice.map((n) => `- ${n}`), '');
  return lines.join('\n');
}

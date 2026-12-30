/**
 * Report building, sanitization and self-check for the M0A diagnostic utility.
 *
 * Every string in the report passes through redact() (home directory, user
 * name, host name, temporary directory, key-like patterns, synthetic
 * sentinels). The finished Markdown and JSON are then scanned again; if the
 * scan finds anything, the reports are NOT written.
 */
import os from 'node:os';
import { identifyingUserName, redact, scanForSecrets } from '../../src/m0/redact.ts';
import type { CheckResult, EvidenceValue, Status } from './checks.ts';
import type { SessionBlock } from './session.ts';

/**
 * Schema 2 (Assignment 002.1): adds executionSafety and per-check sessionCleanup evidence.
 * Schema 3 (Assignment 002.3): adds source (Git revision when reliably available,
 * source fingerprint), environment.osVersion and sessionCleanup.cleanupCascadeGone.
 */
export const SCHEMA_VERSION = 3;
export const TOOL_NAME = 'boardroom-m0a-diagnostics';
export const TOOL_VERSION = '0.7.0';
/** The assignment whose code produced the report. Update with every assignment that changes the harness or the tools. */
export const ASSIGNMENT_ID = '016D-1A';

export interface DiagnosticReport {
  schemaVersion: number;
  tool: string;
  toolVersion: string;
  assignment: string;
  milestone: 'M0A';
  startedAt: string;
  endedAt: string;
  environment: { platform: string; arch: string; release: string; node: string; osVersion?: string };
  /** Which code produced the report (schema 3). gitRevision is null when it cannot be read reliably (for example a ZIP download). */
  source?: { gitRevision: string | null; gitRevisionNote: string; sourceFingerprint: string; fingerprintFiles: number };
  notice: string[];
  summary: Record<Status, number>;
  /** Session-level execution safety (F-005). */
  executionSafety: { unresolvedProcesses: boolean; sessionBlocks: SessionBlock[]; skippedChecks: string[] };
  checks: CheckResult[];
  selfCheck: { status: Status; findings: string[] };
}

export function sanitizeDeep<T>(value: T, literals: readonly string[], tmpDir: string): T {
  if (typeof value === 'string') return redact(value, { literals, tmpDir }) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => sanitizeDeep(v, literals, tmpDir)) as unknown as T;
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = sanitizeDeep(v, literals, tmpDir);
    return out as T;
  }
  return value;
}

export function summarize(checks: readonly CheckResult[]): Record<Status, number> {
  const s: Record<Status, number> = { PASS: 0, FAIL: 0, UNKNOWN: 0, NOT_APPLICABLE: 0 };
  for (const c of checks) s[c.status]++;
  return s;
}

/** Identity strings that must never appear in a report (checked, never printed). */
function identityLiterals(): string[] {
  const out: string[] = [];
  const u = identifyingUserName();
  if (u !== undefined) out.push(u);
  const home = os.homedir();
  if (home.length > 3) out.push(home);
  const host = os.hostname();
  if (host.length >= 3) out.push(host);
  return out;
}

/** Returns finding ids (never the matching text). Empty means clean. */
export function selfCheck(texts: readonly string[], syntheticSentinels: readonly string[]): string[] {
  const findings = new Set<string>();
  const ids = identityLiterals();
  for (const text of texts) {
    for (const f of scanForSecrets(text, syntheticSentinels)) findings.add(`secret-pattern:${f}`);
    for (const lit of ids) {
      // Word-boundary match so a short user name inside another word is not a false positive.
      const re = new RegExp(`(^|[^A-Za-z0-9])${lit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`, 'i');
      if (re.test(text)) findings.add('identity-string (user name, home directory or host name)');
    }
  }
  return [...findings].sort();
}

function fmtValue(v: EvidenceValue): string {
  if (v === null) return '—';
  if (Array.isArray(v)) {
    if (v.length === 0) return '(none)';
    if (v.every((x) => typeof x !== 'object' || x === null)) return v.map((x) => String(x)).join(', ');
    return '\n' + v.map((x) => `    - ${typeof x === 'object' && x !== null ? Object.entries(x).map(([k, y]) => `${k}=${fmtValue(y as EvidenceValue)}`).join(', ') : String(x)}`).join('\n');
  }
  if (typeof v === 'object') return Object.entries(v).map(([k, y]) => `${k}=${fmtValue(y)}`).join(', ');
  return String(v).replace(/\n/g, '\\n');
}

export function renderMarkdown(r: DiagnosticReport): string {
  const lines: string[] = [];
  lines.push(`# Boardroom M0A diagnostic report`);
  lines.push('');
  lines.push(`| Item | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| Tool | ${r.tool} ${r.toolVersion} (schema ${r.schemaVersion}) |`);
  lines.push(`| Assignment / milestone | ${r.assignment} / ${r.milestone} |`);
  lines.push(`| Started (UTC) | ${r.startedAt} |`);
  lines.push(`| Ended (UTC) | ${r.endedAt} |`);
  if (r.source !== undefined) {
    lines.push(`| Source revision | ${r.source.gitRevision ?? 'unavailable'} (${r.source.gitRevisionNote}) |`);
    lines.push(`| Source fingerprint | ${r.source.sourceFingerprint} (${r.source.fingerprintFiles} files) |`);
  }
  lines.push(`| Platform | ${r.environment.platform} ${r.environment.release} (${r.environment.arch})${r.environment.osVersion !== undefined ? `, ${r.environment.osVersion}` : ''} |`);
  lines.push(`| Node.js | ${r.environment.node} |`);
  lines.push(`| Result counts | PASS ${r.summary.PASS} · FAIL ${r.summary.FAIL} · UNKNOWN ${r.summary.UNKNOWN} · NOT_APPLICABLE ${r.summary.NOT_APPLICABLE} |`);
  lines.push(`| Report self-check | ${r.selfCheck.status} |`);
  lines.push(`| Unresolved fake processes | ${r.executionSafety.unresolvedProcesses ? `YES (${r.executionSafety.skippedChecks.length} later check(s) skipped)` : 'none'} |`);
  lines.push('');
  for (const n of r.notice) lines.push(`> ${n}`);
  lines.push('');
  lines.push('## Execution safety');
  lines.push('');
  if (!r.executionSafety.unresolvedProcesses) {
    lines.push('Every fake process started by the checks was confirmed gone by identity. No check was skipped.');
  } else {
    lines.push('Some fake processes could not be confirmed gone, so later checks that start processes were skipped.');
    for (const b of r.executionSafety.sessionBlocks) lines.push(`- ${b.checkId}: ${b.reason}${b.pids.length > 0 ? ` (PIDs ${b.pids.join(', ')})` : ''}`);
    if (r.executionSafety.skippedChecks.length > 0) lines.push(`- Skipped: ${r.executionSafety.skippedChecks.join(', ')}`);
  }
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| ID | Status | Check | Tests |');
  lines.push('|---|---|---|---|');
  for (const c of r.checks) lines.push(`| ${c.id} | **${c.status}** | ${c.title} | ${c.testRefs.join(', ') || '—'} |`);
  lines.push('');
  lines.push('## Details');
  for (const c of r.checks) {
    lines.push('');
    lines.push(`### ${c.id}: ${c.status}`);
    lines.push('');
    lines.push(`${c.title}`);
    lines.push('');
    lines.push(`- Reason: ${c.reason}`);
    if (c.action !== null) lines.push(`- Recommended action: ${c.action}`);
    lines.push(`- Duration: ${c.durationMs} ms`);
    const entries = Object.entries(c.evidence);
    if (entries.length > 0) {
      lines.push('- Evidence:');
      for (const [k, v] of entries) lines.push(`  - ${k}: ${fmtValue(v)}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * The report of the attempt verification suite (Assignment 010D). Shared files
 * go through the S3 suite's sanitizer and its check (evidence.ts); when the
 * check finds anything they are not written.
 */
import type { CaseRecord } from '../../native-s3/support/evidence.ts';
import { AREAS, CASES, type CaseDef } from '../inventory.ts';
import type { EvidenceKind } from './platform.ts';
import { PHASES, type Spread, type TimingReport } from './timing.ts';

export const TOOL = 'boardroom-attempt-verification';
export const TOOL_VERSION = '0.2.0';
export const ASSIGNMENT = '010D.1';

/** The words of one suite's report. */
export interface ReportText {
  title: string;
  native: string;
  coverage: string;
  areas: Readonly<Record<number, string>>;
}
export const ATTEMPT_TEXT: ReportText = {
  title: 'Attempt isolation verification',
  native: 'Windows evidence: the production attempt code, helper, probe and Job Object launcher with a fake provider.',
  coverage: 'Coverage by area (010B record, section 5)',
  areas: AREAS,
};

export interface SuiteReport {
  schema: 1;
  tool: string;
  toolVersion: string;
  assignment: string;
  /** Whether this is evidence about Windows at all. */
  evidence: EvidenceKind;
  startedAt: string;
  endedAt: string;
  source: { revision: string | null; fingerprint: string };
  environment: { platform: string; osRelease: string; node: string; powershell: string | null };
  binaries: { productionHelper: string; testVariantHelper: string; launcher: string };
  completion: string;
  completionReasons: string[];
  exitCode: number;
  stop: string | null;
  cases: CaseRecord[];
  timing: TimingReport | null;
  fixtures: { created: number; removed: number; left: { where: string; reason: string }[]; container: string };
  inventory: { before: string; after: string; problems: string[] };
  sanitization: string[];
}

/** Per area: how many of its claims were observed. Derived, so it cannot disagree with the cases. */
export function areaSummary(cases: readonly CaseRecord[], defs: readonly CaseDef[] = CASES, areas: Readonly<Record<number, string>> = AREAS): { area: string; observed: number; failed: number; notObserved: number; total: number }[] {
  return Object.entries(areas).map(([n, area]) => {
    const ids = defs.flatMap((d) => d.claims.filter((c) => c.area === Number(n)).map((c) => ({ caseId: d.id, id: c.id })));
    const status = ids.map((i) => cases.find((c) => c.id === i.caseId)?.assertions.find((a) => a.id === i.id)?.status ?? 'not-observed');
    const count = (s: string): number => status.filter((x) => x === s).length;
    return { area: `${n === '0' ? '-' : n}. ${area}`, observed: count('observed'), failed: count('failed'), notObserved: count('not-observed'), total: ids.length };
  });
}

const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const ms = (s: Spread): string => `${s.typical} | ${s.worst} | ${s.best}`;

export function renderMarkdown(r: SuiteReport, text: ReportText = ATTEMPT_TEXT, defs: readonly CaseDef[] = CASES): string {
  const out = [
    `# ${text.title}: ${r.completion}`,
    '',
    r.evidence === 'native' ? text.native : '**SIMULATED (cloud rehearsal). This is not Windows evidence.**',
    '',
    '| Item | Value |',
    '|---|---|',
    `| Tool | ${r.tool} ${r.toolVersion} (assignment ${r.assignment}) |`,
    `| Started / ended | ${r.startedAt} / ${r.endedAt} |`,
    `| Source | revision ${r.source.revision ?? 'unavailable'}, fingerprint ${r.source.fingerprint} |`,
    `| System | ${r.environment.platform} ${r.environment.osRelease}, Node ${r.environment.node}, PowerShell ${r.environment.powershell ?? 'not read'} |`,
    `| Pinned binaries | helper ${r.binaries.productionHelper}, fixture helper ${r.binaries.testVariantHelper}, launcher ${r.binaries.launcher} |`,
    `| Exit code | ${r.exitCode}${r.completionReasons.length > 0 ? ` (${cell(r.completionReasons.join('; '))})` : ''} |`,
    `| Stopped early | ${cell(r.stop ?? 'no')} |`,
    `| Fixtures | objects made ${r.fixtures.created}, removed ${r.fixtures.removed}, left ${r.fixtures.left.length}; run folder ${cell(r.fixtures.container)} |`,
    `| Inventory before / after | ${cell(r.inventory.before)} / ${cell(r.inventory.after)}${r.inventory.problems.length > 0 ? `; ${cell(r.inventory.problems.join('; '))}` : ''} |`,
    '',
    `## ${text.coverage}`,
    '',
    '| Area | Claims | Observed | Failed | Not observed |',
    '|---|---|---|---|---|',
    ...areaSummary(r.cases, defs, text.areas).map((a) => `| ${a.area} | ${a.total} | ${a.observed} | ${a.failed} | ${a.notObserved} |`),
    '',
  ];
  if (r.timing !== null) {
    const t = r.timing;
    out.push(
      '## Timing in milliseconds (evidence only, no limit applies)',
      '',
      `${t.samples} ordinary attempts; about ${t.probeShare} % of the overhead is waiting for PowerShell probes.`,
      '',
      '| Phase | Typical | Worst | Best |',
      '|---|---|---|---|',
      ...PHASES.map((p) => `| ${p} | ${ms(t.phases[p])} |`),
      `| **whole attempt** | ${ms(t.total)} |`,
      `| **overhead (all but execution)** | ${ms(t.overhead)} |`,
      `| one probe run | ${ms(t.probe)} |`,
      `| probe runs per attempt (count) | ${ms(t.probesPerAttempt)} |`,
      '',
    );
  }
  for (const c of r.cases) {
    const def = defs.find((d) => d.id === c.id);
    out.push(`## ${c.id} ${c.title}: ${c.outcome} (${c.evidence}, ${Math.round(c.durationMs / 1000)} s)`, '');
    if (c.assertions.length > 0) out.push('| Claim | Status | Observed |', '|---|---|---|', ...c.assertions.map((a) => `| ${a.id}: ${cell(def?.claims.find((x) => x.id === a.id)?.text ?? '')} | ${a.status} | ${cell(a.evidence)} |`), '');
    for (const l of [...c.detail, ...(c.bodyError !== null ? [`case: ${c.bodyError}`] : []), ...(c.cleanupError !== null ? [`cleanup: ${c.cleanupError}`] : []), ...c.settlement.filter((p) => p.outcome !== 'ended').map((p) => `process ${p.role}: ${p.outcome} (${p.how})`)]) out.push(`- ${cell(l)}`);
    out.push('');
  }
  if (r.fixtures.left.length > 0) out.push('## Left in place: remove nothing before the Architect has reviewed this report', '', ...r.fixtures.left.map((l) => `- ${cell(l.where)}: ${cell(l.reason)}`), '');
  return out.join('\n');
}

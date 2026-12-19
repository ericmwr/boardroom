/**
 * Provider-readiness report: sanitization, self-check and Markdown output.
 *
 * Every string passes through two steps before it is written:
 *  1. location roots are replaced with variable names (%LOCALAPPDATA%,
 *     %APPDATA%, %USERPROFILE%, %ProgramFiles%), so no user-specific
 *     absolute path appears;
 *  2. the M0A redaction (home directory, user and host names, temporary
 *     directory, key-like patterns).
 * The finished texts are then scanned with the M0A self-check; if anything
 * is found the reports are not written.
 */
import { redact } from '../../src/m0/redact.ts';
import { listNames } from '../../src/readiness/assess.ts';
import type { EnvView } from '../../src/readiness/env-access.ts';
import { LAUNCH_REQUIREMENTS, shortHash, TEMPLATES } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS, type Fact, type InitResult, type ReadinessAssessment } from '../../src/readiness/types.ts';
import { selfCheck } from '../diagnostics/report.ts';

export const READINESS_SCHEMA_VERSION = 2;
export const READINESS_TOOL_NAME = 'boardroom-provider-readiness';
export const READINESS_TOOL_VERSION = '0.2.0';
export const READINESS_ASSIGNMENT_ID = '004B.2';

/**
 * Fields never written to a report: full SHA-256 values (reports carry the
 * 16-character sha256Prefix; a 64-hex run would also trip the secret scan)
 * and the plan's internal directory preconditions (file identities and
 * entry names used only for revalidation before writes).
 */
export const OMITTED_REPORT_KEYS: ReadonlySet<string> = new Set(['sha256', 'preconditions']);

export interface ReadinessReport {
  schemaVersion: number;
  tool: string;
  toolVersion: string;
  assignment: string;
  milestone: 'M0B preparation';
  mode: 'discovery' | 'initialization';
  startedAt: string;
  endedAt: string;
  node: string;
  source: { gitRevision: string | null; sourceFingerprint: string } | null;
  notice: string[];
  summary: { provider: string; readiness: string; executable: string; signature: string; identity: string; version: string; home: string; billingEnvironment: string; isolation: string; executionAuthorized: false }[];
  assessment: ReadinessAssessment;
  templates: { provider: string; id: string; fileName: string; bytes: number; contentHash: string }[];
  initialization: { applied: boolean; result: InitResult | null };
  selfCheck: { status: 'PASS' | 'FAIL'; findings: string[] };
}

const ROOT_TOKENS: readonly [string, string][] = [
  ['LOCALAPPDATA', '%LOCALAPPDATA%'],
  ['APPDATA', '%APPDATA%'],
  ['PROGRAMFILES(X86)', '%ProgramFiles(x86)%'],
  ['PROGRAMW6432', '%ProgramW6432%'],
  ['PROGRAMFILES', '%ProgramFiles%'],
  ['SYSTEMROOT', '%SystemRoot%'],
  ['USERPROFILE', '%USERPROFILE%'],
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Build a function that replaces location roots with their variable names (longest first). */
export function rootTokenizer(view: EnvView, platform: NodeJS.Platform, providersRoot: string | null = null): (s: string) => string {
  const pairs: [string, string][] = [];
  // Paths inside the providers root are shown relative to it (the root itself is shown once, tokenized below).
  // This also keeps long POSIX paths from resembling base64 in the secret scan.
  if (providersRoot !== null && providersRoot.length >= 3) {
    const r = providersRoot.replace(/[\\/]+$/, '');
    pairs.push([`${r}${platform === 'win32' ? '\\' : '/'}`, `<providers-root>${platform === 'win32' ? '\\' : '/'}`]);
  }
  for (const [name, token] of ROOT_TOKENS) {
    const v = view.get(name);
    if (v !== undefined && v.length >= 3) pairs.push([v.replace(/[\\/]+$/, ''), token]);
  }
  pairs.sort((a, b) => b[0].length - a[0].length);
  return (s: string) => {
    let out = s;
    for (const [value, token] of pairs) {
      const variants = [value, value.replace(/\\/g, '/'), value.replace(/\//g, '\\')];
      for (const v of new Set(variants)) out = out.replace(new RegExp(escapeRe(v), platform === 'win32' ? 'gi' : 'g'), token);
    }
    return out;
  };
}

export function sanitizeReport<T>(value: T, tokenize: (s: string) => string, tmpDir: string, literals: readonly string[] = []): T {
  if (typeof value === 'string') return redact(tokenize(value), { tmpDir, literals }) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => sanitizeReport(v, tokenize, tmpDir, literals)) as unknown as T;
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (OMITTED_REPORT_KEYS.has(k)) continue;
      out[k] = sanitizeReport(v, tokenize, tmpDir, literals);
    }
    return out as T;
  }
  return value;
}

export function templateSummary(): ReadinessReport['templates'] {
  return READINESS_PROVIDERS.flatMap((p) => TEMPLATES[p].map((t) => ({ provider: p, id: t.id, fileName: t.fileName, bytes: Buffer.byteLength(t.content), contentHash: shortHash(t.content) })));
}

export function summarize(a: ReadinessAssessment): ReadinessReport['summary'] {
  return a.providers.map((p) => {
    const sel = p.executable.candidates.find((c) => c.path === p.executable.selected) ?? null;
    return {
      provider: p.displayName,
      readiness: p.readiness,
      executable: p.executable.status,
      signature: sel === null ? '—' : sel.signature.status === null ? 'unavailable' : `${sel.signature.status}${sel.signature.publisher !== null ? ` (${sel.signature.publisher})` : ''}`,
      identity: p.executable.identity === null ? '—' : p.executable.identity.status === 'COMPUTED' ? `sha256 ${p.executable.identity.sha256Prefix}` : p.executable.identity.status,
      version: sel === null || sel.version.value === null ? '—' : `${sel.version.value} (${sel.version.basis})`,
      home: p.home.status,
      billingEnvironment: p.billing.status,
      isolation: a.environment.workingDirectory.isolation,
      executionAuthorized: false,
    };
  });
}

/** Scan finished texts; returns finding ids (never the matching text). */
export function readinessSelfCheck(texts: readonly string[], literals: readonly string[] = []): string[] {
  return selfCheck(texts, literals);
}

function f<T>(x: Fact<T>): string {
  return x.value === null ? `unavailable (${x.source})` : `${String(x.value)} — ${x.basis} (${x.source})`;
}

function cell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function renderReadinessMarkdown(r: ReadinessReport): string {
  const L: string[] = [];
  const a = r.assessment;
  const env = a.environment;
  L.push('# Boardroom provider readiness report', '');
  L.push('| Item | Value |', '|---|---|');
  L.push(`| Tool | ${r.tool} ${r.toolVersion} (schema ${r.schemaVersion}) |`);
  L.push(`| Assignment / milestone | ${r.assignment} / ${r.milestone} |`);
  L.push(`| Mode | ${r.mode === 'discovery' ? 'Discovery (read-only)' : 'Initialization (explicitly requested)'} |`);
  L.push(`| Started / ended (UTC) | ${r.startedAt} / ${r.endedAt} |`);
  L.push(`| Platform | ${env.platform} ${env.osRelease.value ?? ''} |`);
  L.push(`| Node.js | ${r.node} |`);
  if (r.source !== null) L.push(`| Source | revision ${r.source.gitRevision ?? 'unavailable'}, fingerprint ${r.source.sourceFingerprint} |`);
  L.push(`| Metadata probe | ${env.probe.name}${env.probe.ran ? '' : ' (did not run)'}${env.probe.error !== null ? ` — ${env.probe.error}` : ''} |`);
  L.push(`| Report self-check | ${r.selfCheck.status} |`, '');
  for (const n of r.notice) L.push(`> ${n}`);
  L.push('', '## Readiness summary', '');
  L.push('**M0B live provider verification: NOT AUTHORIZED.** No readiness result grants authority to run a provider.', '');
  L.push('| Provider | Readiness | Executable | Signature | Content identity | Version | Dedicated home | Billing env. names | Isolation | Execution authorized |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const s of r.summary) L.push(`| ${s.provider} | **${s.readiness}** | ${s.executable} | ${cell(s.signature)} | ${cell(s.identity)} | ${cell(s.version)} | ${s.home} | ${s.billingEnvironment} | ${s.isolation} | no |`);
  L.push('', 'Authentication, subscription eligibility and billing behaviour: **NOT VERIFIED** for every provider (not attempted; executable discovery cannot establish them). "Billing env. names" is a local check of environment-variable names only, not account-side billing verification.', '');
  L.push('## Verification stages', '');
  L.push('Only stages 1 to 3 can be completed offline. COMPLETE_OFFLINE never means authorized to run.', '');
  L.push('| Provider | 1 Discovery | 2 Identity | 3 Config & isolation | 4 Authentication | 5 Billing & subscription | 6 Live M0B |', '|---|---|---|---|---|---|---|');
  for (const p of a.providers) L.push(`| ${p.displayName} | ${p.stages.map((st) => st.status).join(' | ')} |`);
  L.push('');
  L.push('Classifications: UNAVAILABLE (no executable) · BLOCKED (cannot be used without owner action) · PREREQUISITES_MISSING (usable after the listed items) · READY_FOR_PROVIDER_COMMAND_CHECKS (ready for the next, separately authorized step only).', '');

  for (const p of a.providers) {
    L.push(`## ${p.displayName}`, '');
    L.push(`- Readiness: **${p.readiness}** — ${p.readinessReason}`);
    L.push(`- Executable: **${p.executable.status}** — ${p.executable.selectionReason}`);
    L.push(`- Selected: ${p.executable.selected ?? 'none'}`);
    const idn = p.executable.identity;
    L.push(`- Content identity (SHA-256, file read, never executed): ${idn === null ? 'none' : idn.status === 'COMPUTED' ? `${idn.sha256Prefix}… (${idn.sizeBytes} bytes; first 16 hex characters shown)` : `${idn.status} — ${idn.reason}`}`);
    L.push(`- Execution authorization: **not authorized**. Approved identity: ${p.executable.authorization.approval}. ${p.executable.authorization.reason}`);
    L.push('', '| Stage | Status | Checked offline | Remaining |', '|---|---|---|---|');
    for (const st of p.stages) L.push(`| ${st.number}. ${st.name} | **${st.status}** | ${cell(st.checkedOffline)} | ${cell(st.remaining)} |`);
    L.push('');
    L.push(`- PATH matches (search order): ${p.executable.pathMatches.length === 0 ? 'none' : p.executable.pathMatches.join(' ; ')}`);
    if (p.executable.conflicts.length > 0) for (const c of p.executable.conflicts) L.push(`- Conflict: ${c}`);
    L.push('', '| Candidate | Kind | Install method | Found via | Signature | Publisher | SHA-256 (prefix) | Version | Size | Executed |', '|---|---|---|---|---|---|---|---|---|---|');
    if (p.executable.candidates.length === 0) L.push('| (none) | | | | | | | | | |');
    for (const c of p.executable.candidates) {
      L.push(
        `| ${cell(c.path)}${c.launcherTarget !== null ? ` → ${cell(c.launcherTarget)}` : ''} | ${c.kind} | ${c.installMethod} | ${cell(c.locations.join('; '))} | ${c.signature.status ?? 'unavailable'} (${c.signature.basis}) | ${cell(c.signature.publisher ?? '—')} | ${c.identity === null ? '—' : c.identity.status === 'COMPUTED' ? (c.identity.sha256Prefix ?? '—') : c.identity.status} | ${cell(c.version.value === null ? '—' : `${c.version.value} (${c.version.basis}: ${c.version.source})`)} | ${c.sizeBytes ?? '—'} | no |`,
      );
    }
    L.push('');
    L.push(`- Dedicated home (${p.home.homeVariable}): **${p.home.status}** — ${p.home.path ?? 'unavailable'}. ${p.home.reason}`);
    L.push(`  - Ownership marker: ${p.home.marker.state} — ${p.home.marker.reason}`);
    L.push(`  - Isolation files: ${p.home.templateFiles.map((t) => `${t.name}=${t.state}`).join(', ')}; other entries: ${p.home.otherEntryCount ?? 'not listed'} (names and contents never read)`);
    L.push(`- Billing environment: **${p.billing.status}**${p.billing.blockingNames.length > 0 ? ` — names: ${listNames(p.billing.blockingNames, 25)}` : ''} (values never read)${p.billing.homeVariableSetGlobally ? `; ${p.home.homeVariable} is set globally (left unchanged)` : ''}`);
    for (const n of p.billing.notes) L.push(`  - ${n}`);
    L.push(`- Missing prerequisites: ${p.missingPrerequisites.length === 0 ? 'none' : p.missingPrerequisites.join('; ')}`);
    L.push('- Recommended next actions:');
    for (const n of p.nextActions) L.push(`  - ${n}`);
    L.push('- Unverified assumptions:');
    for (const n of p.unverifiedAssumptions) L.push(`  - ${n}`);
    L.push('- Future launch requirements (documentation only, never executed here):');
    for (const lr of LAUNCH_REQUIREMENTS[p.provider]) L.push(`  - ${lr.item} — ${lr.purpose} [${lr.status}] ${lr.reference}`);
    L.push('');
  }

  L.push('## Environment', '', '| Item | Value |', '|---|---|');
  L.push(`| OS release | ${cell(f(env.osRelease))} |`);
  L.push(`| Windows build | ${cell(f(env.windowsBuild))} |`);
  L.push(`| Windows version | ${cell(f(env.windowsDisplayVersion))} |`);
  L.push(`| Windows edition | ${cell(f(env.windowsEdition))} |`);
  L.push(`| OS architecture | ${cell(f(env.osArchitecture))} |`);
  L.push(`| Node.js architecture | ${cell(f(env.nodeArchitecture))} |`);
  L.push(`| Smart App Control | ${cell(f(env.smartAppControl))} |`);
  L.push(`| Running elevated | ${cell(f(env.elevated))} |`);
  L.push(`| Git for Windows | ${env.git.status}${env.git.candidates.map((g) => ` · ${cell(g.path)} (${g.version.value ?? 'version unavailable'}; not executed)`).join('')} |`);
  L.push(`| Claude managed settings | ${cell(f(env.claudeManagedSettings))} |`);
  L.push(`| Anthropic profiles folder | ${cell(f(env.anthropicProfilesDirectory))} |`);
  L.push(`| Providers root | ${env.providersRoot.status}: ${cell(env.providersRoot.path ?? 'unavailable')} (${env.providersRoot.source}; ${cell(env.providersRoot.reason)}) |`);
  const wd = env.workingDirectory;
  L.push('', '## Working directory and parent-folder isolation', '');
  L.push(`- Working directory: **${wd.status}** — ${wd.path ?? 'unavailable'}. ${wd.reason}`);
  L.push(`- Isolation: **${wd.isolation}** — ${wd.isolationReason}`);
  L.push(`- Parent folders inspected: ${wd.ancestorsInspected}; names checked (presence only): ${wd.namesChecked.join(', ')}`);
  if (wd.findings.length === 0) L.push('- Findings: none');
  for (const fd of wd.findings) L.push(`- ${fd.classification}: ${fd.directory} → ${fd.name} (${fd.entryType}; ${fd.providers.join(', ')}) — ${fd.note}`);
  L.push('- Limitations:');
  for (const lm of wd.limitations) L.push(`  - ${lm}`);
  L.push('', 'Personal provider configuration (presence only; preserved, never read, never copied):', '');
  for (const pc of env.personalConfigurations) L.push(`- ${pc.label}: ${pc.present ? 'present' : 'absent'}`);
  L.push('', '## Environment variables (names only)', '');
  if (env.envFindings.length === 0) L.push('No credential, routing, provider-specific or proxy variable names are set.');
  for (const e of env.envFindings) L.push(`- ${e.name} (${e.category}${e.provider !== null ? `, ${e.provider}` : ''}): ${e.effect}`);

  L.push('', '## Proposed file-system changes (preview)', '');
  L.push(r.initialization.applied ? 'Initialization was explicitly requested; results follow the plan.' : 'Nothing below has been done. Initialization runs only with --init --apply, and only when separately authorized.');
  L.push('');
  if (a.initPlan.steps.length === 0) L.push('No steps.');
  for (const s of a.initPlan.steps) L.push(`- ${s.action}: ${s.path}${s.bytes !== undefined ? ` (${s.bytes} bytes, hash ${s.contentHash}, template ${s.template})` : ''} — ${s.reason}`);
  for (const b of a.initPlan.blocked) L.push(`- blocked (${b.provider ?? 'root'}): ${b.reason}`);
  if (r.initialization.result !== null) {
    L.push('', '## Initialization results', '');
    L.push(`Revalidation before writing: ${r.initialization.result.preflight.ok ? 'passed' : 'FAILED — nothing was written'}`);
    for (const pr of r.initialization.result.preflight.problems) L.push(`- changed: ${pr}`);
    for (const s of r.initialization.result.steps) L.push(`- ${s.outcome}: ${s.action} ${s.path} — ${s.detail}`);
    L.push('', `Created: ${r.initialization.result.created}; failed: ${r.initialization.result.failed}. Nothing was overwritten or deleted.`);
  }
  L.push('', '## Isolation templates', '', '| Provider | Template | File | Bytes | Hash |', '|---|---|---|---|---|');
  for (const t of r.templates) L.push(`| ${t.provider} | ${t.id} | ${t.fileName} | ${t.bytes} | ${t.contentHash} |`);
  L.push('', 'Full template text and documentation references: docs/readiness/README.md.', '');
  return L.join('\n');
}

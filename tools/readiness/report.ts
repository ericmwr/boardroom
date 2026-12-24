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
 *
 * Schema 3 (005B.2B, step S2): the runtime work root is tokenized as
 * <work-root>; ancestors appear only as <work-root>\.. labels; security
 * identifiers never appear (principal classes only), and the self-check
 * also refuses any SID-shaped text. Reports of schema 2 (Windows readiness
 * runs 1 and 2) stay historical evidence and are not rewritten.
 *
 * Schema 5 (009A) adds the advisory S4 preview (s4-preview.ts); every
 * schema 4 field is unchanged.
 */
import { redact } from '../../src/m0/redact.ts';
import { listNames } from '../../src/readiness/assess.ts';
import type { EnvView } from '../../src/readiness/env-access.ts';
import { LAUNCH_REQUIREMENTS, shortHash, TEMPLATES } from '../../src/readiness/templates.ts';
import { READINESS_PROVIDERS, type Fact, type InitResult, type ReadinessAssessment } from '../../src/readiness/types.ts';
import { selfCheck } from '../diagnostics/report.ts';

export const READINESS_SCHEMA_VERSION = 5;
export const READINESS_TOOL_NAME = 'boardroom-provider-readiness';
export const READINESS_TOOL_VERSION = '0.5.0';
export const READINESS_ASSIGNMENT_ID = '009A';

/**
 * Fields never written to a report: full SHA-256 values (reports carry the
 * 16-character sha256Prefix; a 64-hex run would also trip the secret scan)
 * and the plan's internal directory preconditions (file identities and
 * entry names used only for revalidation before writes).
 *
 * 'canonical' (005B.3F.3G, A-032-01): a candidate's de-duplication key is
 * its real path (lower-cased on Windows). A real path is resolved by the
 * file system (8.3 short names expanded, links and junctions followed), so
 * it need not begin with any environment root the tokenizer knows and can
 * carry a user or folder name outside every token. It is internal only;
 * the report shows each candidate's lexical path, which is tokenized.
 */
export const OMITTED_REPORT_KEYS: ReadonlySet<string> = new Set(['sha256', 'preconditions', 'canonical']);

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
  summary: { provider: string; readiness: string; executable: string; signature: string; identity: string; version: string; home: string; homePermissions: string; billingEnvironment: string; workRoot: string; isolation: string; executionAuthorized: false }[];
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
export function rootTokenizer(view: EnvView, platform: NodeJS.Platform, providersRoot: string | null = null, workRoot: string | null = null): (s: string) => string {
  /** [value, token, whole path component only] */
  const pairs: [string, string, boolean][] = [];
  // The runtime work root (005B.2B) is always shown as <work-root>, whatever it is named; only whole path components match.
  if (workRoot !== null && workRoot.length >= 2) pairs.push([workRoot.replace(/[\\/]+$/, ''), '<work-root>', true]);
  // Paths inside the providers root are shown relative to it (the root itself is shown once, tokenized below).
  // This also keeps long POSIX paths from resembling base64 in the secret scan.
  if (providersRoot !== null && providersRoot.length >= 3) {
    const r = providersRoot.replace(/[\\/]+$/, '');
    pairs.push([`${r}${platform === 'win32' ? '\\' : '/'}`, `<providers-root>${platform === 'win32' ? '\\' : '/'}`, false]);
  }
  for (const [name, token] of ROOT_TOKENS) {
    const v = view.get(name);
    if (v !== undefined && v.length >= 3) pairs.push([v.replace(/[\\/]+$/, ''), token, false]);
  }
  pairs.sort((a, b) => b[0].length - a[0].length);
  return (s: string) => {
    let out = s;
    for (const [value, token, whole] of pairs) {
      const variants = [value, value.replace(/\\/g, '/'), value.replace(/\//g, '\\')];
      for (const v of new Set(variants)) out = out.replace(new RegExp(`${escapeRe(v)}${whole ? '(?![^\\\\/\\s"\'|),;.:])' : ''}`, platform === 'win32' ? 'gi' : 'g'), token);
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
      homePermissions: p.home.privacy.privacy,
      billingEnvironment: p.billing.status,
      workRoot: a.environment.workRoot.status,
      isolation: a.environment.workingDirectory.isolation,
      executionAuthorized: false,
    };
  });
}

/** A security identifier (S-1-...). Reports carry principal classes only (005B.2B). */
export const SID_PATTERN = /\bS-1-\d+(?:-\d+)+/;

/** A full UUID (a journal rootId is reported by its first 8 hex characters only; 005B.3D). */
export const UUID_PATTERN = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
/** A run of 32 or more hex characters (full digests, identities); reports carry 16-character prefixes at most. */
export const LONG_HEX_PATTERN = /[0-9a-f]{32,}/i;
/** Journal record fields: a report never carries journal content (schema 4, 005B.3D). */
export const JOURNAL_CONTENT_PATTERN = /"?(pathDigest|userSidDigest|parentIdentity|ancestorIdentities|helperSha256Prefix|volumeSerial|fileId|creationTime|workroot-intent|workroot-helper|workroot-created|workroot-verified|workroot-marker|workroot-ready|workroot-refused)"?\s*[:=]/;

/** Scan finished texts; returns finding ids (never the matching text). */
export function readinessSelfCheck(texts: readonly string[], literals: readonly string[] = []): string[] {
  const findings = selfCheck(texts, literals);
  if (texts.some((t) => SID_PATTERN.test(t))) findings.push('security-identifier (raw SID)');
  if (texts.some((t) => UUID_PATTERN.test(t))) findings.push('full-uuid (journal rootId)');
  if (texts.some((t) => LONG_HEX_PATTERN.test(t))) findings.push('long-hex (digest or identity)');
  if (texts.some((t) => JOURNAL_CONTENT_PATTERN.test(t))) findings.push('journal-record-content');
  return [...new Set(findings)].sort();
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
  L.push('| Provider | Readiness | Executable | Signature | Content identity | Version | Dedicated home | Home permissions | Billing env. names | Work root | Isolation | Execution authorized |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const s of r.summary) L.push(`| ${s.provider} | **${s.readiness}** | ${s.executable} | ${cell(s.signature)} | ${cell(s.identity)} | ${cell(s.version)} | ${s.home} | ${s.homePermissions} | ${s.billingEnvironment} | ${s.workRoot} | ${s.isolation} | no |`);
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
    L.push(`  - Permissions (contract D, read only; never repaired): **${p.home.privacy.privacy}** — ${p.home.privacy.reason}`);
    if (p.home.privacy.contract !== null) L.push(`    - Owner ${p.home.privacy.contract.owner}; entries: ${p.home.privacy.contract.entries.map((e) => `${e.principal} ${e.type} ${e.rights}${e.flags.length > 0 ? ` ${e.flags}` : ''}`).join('; ') || 'none'}`);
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
  const wr = env.workRoot;
  L.push('', '## Runtime work root', '');
  L.push('Configured only with --work-root; no default, no environment variable, no configuration file. Read-only: this tool never creates, changes, adopts or repairs a work root, and never writes the work-root journal (ADR-007, steps S2 and S3.3). Work-root OK alone grants no authority to run a provider.', '');
  L.push('| Item | Value |', '|---|---|');
  L.push(`| Status | **${wr.status}** — ${cell(wr.reason)} |`);
  L.push(`| Path | ${wr.path === null ? 'not configured' : cell(wr.path)} |`);
  L.push(`| Exists | ${wr.exists === null ? 'not inspected' : wr.exists ? `yes (${wr.entryCount === null ? 'entries not listed' : `${wr.entryCount} entr${wr.entryCount === 1 ? 'y' : 'ies'}, names never read`})` : 'no'} |`);
  L.push(`| Volume | ${wr.volume.basis === 'probe' ? `${wr.volume.drive ?? '?'} ${wr.volume.driveType ?? '?'} ${wr.volume.driveFormat ?? '?'}` : wr.volume.basis} |`);
  L.push(`| Owner verdict | ${wr.owner} |`);
  L.push(`| Confidentiality / usability | ${wr.confidentiality} / ${wr.usability} |`);
  L.push(`| Running elevated | ${wr.elevated === null ? 'unknown' : wr.elevated ? 'yes (I-2: owner and access not evaluated)' : 'no'} |`);
  L.push(`| Ownership evidence | ${wr.ownershipEvidence === 'none' ? 'none (no trusted work-root journal record for this folder; an existing folder is never adopted)' : wr.ownershipEvidence === 'journal' ? 'trusted work-root journal (R6 verified now)' : 'SYNTHETIC TEST EVIDENCE (never in a real run)'} |`);
  L.push(`| Marker | ${wr.marker.state} — ${cell(wr.marker.reason)} |`);
  L.push(`| attempts\\ | ${wr.attempts.state}${wr.attempts.contract !== null ? ` (contract B ${wr.attempts.contract.outcome})` : ''} |`, '');
  L.push('| Rule | Result | Detail |', '|---|---|---|');
  for (const ru of wr.rules) L.push(`| ${ru.id} | ${ru.result} | ${cell(ru.detail)} |`);
  if (wr.ancestors.length > 0) {
    L.push('', '| Ancestor | Link (lstat) | ReparsePoint (probe) | G9 rights | Owner class | Notes |', '|---|---|---|---|---|---|');
    for (const an of wr.ancestors) L.push(`| ${cell(an.label)}${an.driveRoot ? ' (drive root)' : ''} | ${an.nodeLink ? 'yes' : 'no'} | ${an.reparse} | ${an.rights} | ${an.owner ?? '—'} | ${cell(an.findings.join(' '))} |`);
  }
  for (const [label, c] of [['Contract A (work root)', wr.contractA], ['Contract B (attempts\\)', wr.attempts.contract]] as const) {
    if (c === null) continue;
    L.push('', `- ${label}: **${c.outcome}**; confidentiality ${c.confidentiality}; usability ${c.usability}; owner ${c.owner}; protected ${c.protectedDacl === null ? 'unknown' : c.protectedDacl ? 'yes' : 'no'}`);
    L.push(`  - Entries by principal class: ${c.entries.map((e) => `${e.principal} ${e.type} ${e.rights}${e.flags.length > 0 ? ` ${e.flags}` : ''}`).join('; ') || 'none'}`);
    for (const fnd of c.findings) L.push(`  - ${fnd}`);
  }
  L.push('', 'Limitations:');
  for (const lm of wr.limitations) L.push(`- ${lm}`);
  const j = env.workRootJournal;
  L.push('', '## Work-root journal', '');
  L.push('Read-only: this tool never creates the journal or its folder, never appends, truncates, seals, rotates or repairs it, and never reports its content (since schema 4, step S3.3).', '');
  L.push('| Item | Value |', '|---|---|');
  L.push(`| Evaluation | ${j.evaluation} |`);
  L.push(`| Location | ${cell(j.location)} |`);
  L.push(`| Contract J | **${j.chain.status}** — ${cell(j.chain.reason)} |`);
  L.push(`| Trust state | **${j.trust}**${j.trustReason === null ? '' : ` (${cell(j.trustReason)})`} |`);
  L.push(`| Records | ${j.recordCount === null ? 'not read' : j.recordCount}${j.tail === null ? '' : `; tail ${j.tail}`} |`);
  L.push(`| Root ID (prefix) | ${j.rootIdPrefix ?? '—'} |`);
  L.push(`| Consistent view (G1 to G6) | ${cell(j.view.reason)}; rounds ${j.view.rounds} |`);
  L.push(`| Recovery classification | ${j.recovery === null ? '—' : `${j.recovery.r}${j.recovery.d === null ? '' : ` (${j.recovery.d})`}; ${j.recovery.status}; ${j.recovery.readiness}; finding ${j.recovery.finding}; verification ${j.recovery.verification}; continuation ${j.recovery.continuation} (never run by this tool); history ${j.recovery.history.refused} refused, ${j.recovery.history.dangling} interrupted`} |`);
  L.push(`| Next action | ${cell(j.nextAction)} |`);
  if (j.findings.length > 0) {
    L.push('', 'Journal findings:');
    for (const fd of j.findings) L.push(`- ${fd}`);
  }
  const s4 = env.s4Preview;
  L.push('', '## S4 preview (advisory)', '');
  L.push('What the creation of the real work root would meet under the **proposed**, not approved, rules (Assignment 009A). It authorizes nothing, creates nothing and changes no other result in this report; the accepted contract J above stays in force.', '');
  L.push('| Item | Value |', '|---|---|');
  L.push(`| Feasibility | **${s4.feasibility}** |`);
  L.push(`| Accepted contract J (in force) | ${s4.currentChain} |`);
  L.push(`| Proposed contract J | ${s4.proposedChain.status} — ${cell(s4.proposedChain.reason)} |`);
  L.push(`| No other principal may create entries in %LOCALAPPDATA% | ${s4.creationRights} |`);
  L.push(`| %LOCALAPPDATA%\\Boardroom | ${s4.boardroomFolder} |`, '');
  for (const x of s4.reasons) L.push(`- ${x}`);
  if (s4.steps.length > 0) L.push('', 'S4 would (only after approval):', '', ...s4.steps.map((x, i) => `${i + 1}. ${x}`));
  L.push('', 'Decisions needed first:', '', ...s4.decisionsNeeded.map((x) => `- ${x}`));
  const wd = env.workingDirectory;
  L.push('', '## Working directory and parent-folder isolation', '');
  L.push('Providers will run in a fresh attempts\\a-<id> folder below the runtime work root (step S5). Nothing is derived from the providers root.', '');
  L.push(`- Working directory (from the runtime work root): **${wd.status}** — ${wd.path ?? 'not configured'}. ${wd.reason}`);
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

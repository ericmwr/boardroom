/**
 * Boardroom offline provider-readiness diagnostic (Assignments 004B, 004B.2,
 * 005B.2B).
 *
 *   node tools/readiness/run.ts                 read-only discovery; writes sanitized reports
 *   node tools/readiness/run.ts --init          preview of the proposed file-system changes; writes nothing
 *   node tools/readiness/run.ts --init --apply  create the absent Boardroom-owned provider homes and
 *                                               isolation files (never overwrites; separately authorized)
 *
 * Options:
 *   --exe <provider>=<absolute path>   explicit native executable (provider: codex, claude, grok)
 *   --root <absolute path>             providers root instead of %LOCALAPPDATA%\Boardroom\providers
 *                                      (holds the dedicated homes only; it never decides where providers run)
 *   --work-root <absolute path>        runtime work root to validate, read-only (ADR-007, step S2). No
 *                                      default, no environment variable: without it the work root is
 *                                      NOT_CONFIGURED. Never created, changed or adopted by this tool,
 *                                      including by --init --apply.
 *   --out <absolute path>              report folder instead of diagnostics-output/
 *   --help
 *
 * Never starts a provider executable (no --version, --help, whoami, login
 * or status commands), never signs in, never sends a model or API request,
 * never installs, updates or removes anything, never reads a credential
 * value or a personal provider configuration. On Windows it starts one
 * Windows PowerShell process (system path) that reads file signatures,
 * version resources and three registry values, and (005B.2B) the
 * attributes and access lists of the work root's folders and the dedicated
 * homes, the work root's volume type and the current token's SIDs.
 *
 * Exit codes: 0 = done (read the report); 1 = usage error or failure;
 * 2 = reports withheld because the self-check found sensitive content.
 */
import type { Presence } from '../../src/workroot/writer-lock.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessReadiness, refreshHomes, type ReadinessOptions } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyInitialization } from '../../src/readiness/homes.ts';
import { createWindowsProbe, NULL_PROBE, type MetadataProbe } from '../../src/readiness/metadata-probe.ts';
import type { InitResult, ReadinessProvider } from '../../src/readiness/types.ts';
import type { WorkRootIo } from '../../src/readiness/work-root.ts';
import { sourceInfo } from '../diagnostics/source-info.ts';
import {
  READINESS_ASSIGNMENT_ID,
  READINESS_SCHEMA_VERSION,
  READINESS_TOOL_NAME,
  READINESS_TOOL_VERSION,
  readinessSelfCheck,
  renderReadinessMarkdown,
  rootTokenizer,
  sanitizeReport,
  summarize,
  templateSummary,
  type ReadinessReport,
} from './report.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');

export interface CliOptions {
  init: boolean;
  apply: boolean;
  help: boolean;
  root?: string;
  workRoot?: string;
  out?: string;
  exe: Partial<Record<ReadinessProvider, string>>;
}

export function parseArgs(argv: readonly string[]): CliOptions | { error: string } {
  const o: CliOptions = { init: false, apply: false, help: false, exe: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string | undefined => argv[++i];
    if (a === '--init') o.init = true;
    else if (a === '--apply') o.apply = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--root' || a === '--out') {
      const v = value();
      if (v === undefined || !path.isAbsolute(v)) return { error: `${a} needs an absolute path` };
      if (a === '--root') o.root = v;
      else o.out = v;
    } else if (a === '--work-root') {
      // Only presence is checked here; V1 to V12 run in the validation module, so a configured but
      // invalid value is reported as INVALID (fail closed) instead of silently falling back.
      const v = value();
      if (v === undefined || v.startsWith('--')) return { error: '--work-root needs a path' };
      if (o.workRoot !== undefined) return { error: '--work-root may be given only once' };
      o.workRoot = v;
    } else if (a === '--exe') {
      const v = value();
      const m = v === undefined ? null : /^(codex|claude|grok)=(.+)$/.exec(v);
      if (m === null || !path.isAbsolute(m[2]!)) return { error: '--exe needs <codex|claude|grok>=<absolute path>' };
      o.exe[m[1] as ReadinessProvider] = m[2]!;
    } else return { error: `unknown argument: ${a.slice(0, 40)}` };
  }
  if (o.apply && !o.init) return { error: '--apply is only valid together with --init' };
  return o;
}

const HELP = `Boardroom provider readiness (offline)
  node tools/readiness/run.ts                 read-only discovery and sanitized reports
  node tools/readiness/run.ts --init          show the proposed file-system changes (writes nothing)
  node tools/readiness/run.ts --init --apply  create absent Boardroom provider homes (separately authorized)
Options: --exe <codex|claude|grok>=<absolute path>  --root <absolute path>  --out <absolute path>
         --work-root <absolute path>  runtime work root to validate (read-only; no default; never created here)
`;

export interface RunIo {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
}

export interface RunDeps {
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  homeDir: string;
  probe?: MetadataProbe;
  now?: () => Date;
  /**
   * Test only (005B.2B): confines work-root reads to a simulated drive inside
   * a fixture. The command's own entry point never supplies it, and there is
   * deliberately no hook for ownership evidence (R24).
   */
  workRootIo?: WorkRootIo;
  /**
   * Test only (005B.3D): answers the journal writer-presence checks G1 and
   * G5 in confined fixtures. The command's own entry point never supplies
   * it; production probes the writer's named pipe (R24).
   */
  journalWriterPresence?: () => Promise<Presence>;
}

export async function runReadiness(argv: readonly string[], io: RunIo, deps: RunDeps): Promise<number> {
  const parsed = parseArgs(argv);
  if ('error' in parsed) {
    io.stderr(`readiness: ${parsed.error}\n${HELP}`);
    return 1;
  }
  if (parsed.help) {
    io.stdout(HELP);
    return 0;
  }
  const now = deps.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const view = createEnvView(deps.env, deps.platform);
  const systemRoot = view.get('SYSTEMROOT');
  const probe = deps.probe ?? (deps.platform === 'win32' && systemRoot !== undefined ? createWindowsProbe({ systemRoot, parentEnv: deps.env }) : NULL_PROBE);
  io.stdout(`Boardroom provider readiness ${READINESS_TOOL_VERSION} (Assignment ${READINESS_ASSIGNMENT_ID})\n`);
  io.stdout('Offline: no provider is started, no sign-in, no model or API request, nothing is installed, no credential value is read.\n\n');

  const options: ReadinessOptions = {
    platform: deps.platform,
    env: deps.env,
    homeDir: deps.homeDir,
    repoRoot: REPO_ROOT,
    probe,
    explicitExecutables: parsed.exe,
    ...(parsed.root !== undefined ? { providersRootOverride: parsed.root } : {}),
    ...(parsed.workRoot !== undefined ? { workRootOverride: parsed.workRoot } : {}),
    ...(deps.workRootIo !== undefined ? { workRootIo: deps.workRootIo } : {}),
    ...(deps.journalWriterPresence !== undefined ? { journalWriterPresence: deps.journalWriterPresence } : {}),
  };
  const assessment = await assessReadiness(options);
  const tokenize = rootTokenizer(view, deps.platform, assessment.initPlan.root.path, parsed.workRoot ?? null);
  const tmpDir = os.tmpdir();
  const clean = (s: string): string => sanitizeReport(s, tokenize, tmpDir);

  if (parsed.init && !parsed.apply) {
    io.stdout('Initialization PREVIEW. Nothing has been created or changed.\n\n');
    io.stdout(`Providers root: ${clean(assessment.initPlan.root.path ?? 'unavailable')} (${assessment.initPlan.root.status}: ${clean(assessment.initPlan.root.reason)})\n`);
    for (const s of assessment.initPlan.steps) io.stdout(`  ${s.action.padEnd(16)} ${clean(s.path)}${s.bytes !== undefined ? ` (${s.bytes} bytes, hash ${s.contentHash})` : ''}\n`);
    for (const b of assessment.initPlan.blocked) io.stdout(`  blocked (${b.provider ?? 'shared'}): ${clean(b.reason)}\n`);
    const changes = assessment.initPlan.steps.filter((s) => s.action === 'create-directory' || s.action === 'create-file').length;
    io.stdout(`\n${changes} change(s) proposed. Existing files are never overwritten; nothing is ever deleted.\n`);
    io.stdout('The runtime work root is never created by initialization (separately authorized step S4).\n');
    io.stdout('To carry them out (only when authorized): node tools/readiness/run.ts --init --apply\n');
    return 0;
  }

  let result: InitResult | null = null;
  let finalAssessment = assessment;
  if (parsed.init && parsed.apply) {
    io.stdout('Initialization requested (--init --apply). Creating only absent Boardroom-owned items.\n');
    result = applyInitialization(assessment.initPlan);
    if (!result.preflight.ok) {
      io.stdout('Revalidation FAILED: conditions changed since inspection. Nothing was written.\n');
      for (const pr of result.preflight.problems) io.stdout(`  changed: ${clean(pr)}\n`);
    }
    for (const s of result.steps) io.stdout(`  ${s.outcome.padEnd(15)} ${s.action.padEnd(16)} ${clean(s.path)}\n`);
    io.stdout(`Created ${result.created}, failed ${result.failed}. Nothing was overwritten or deleted.\n\n`);
    finalAssessment = await refreshHomes(assessment, options);
  }

  let src: ReadinessReport['source'] = null;
  try {
    const s = sourceInfo(REPO_ROOT);
    src = { gitRevision: s.gitRevision, sourceFingerprint: s.sourceFingerprint };
  } catch {
    src = null;
  }
  const draft: ReadinessReport = {
    schemaVersion: READINESS_SCHEMA_VERSION,
    tool: READINESS_TOOL_NAME,
    toolVersion: READINESS_TOOL_VERSION,
    assignment: READINESS_ASSIGNMENT_ID,
    milestone: 'M0B preparation',
    mode: parsed.init ? 'initialization' : 'discovery',
    startedAt,
    endedAt: now().toISOString(),
    node: process.version,
    source: src,
    notice: [
      'Offline readiness diagnostic. No provider executable was started (no --version, --help, whoami, login or status command).',
      'No sign-in, model request or API request was made. Nothing was installed, updated or removed.',
      'Environment variables were checked by name only; no credential value was read. Personal provider configuration was checked for presence only.',
      'Executable discovery cannot establish authentication, subscription eligibility or billing behaviour; they are NOT VERIFIED.',
      'Executable files were read to compute a SHA-256 content identity; reports show a 16-character prefix. A hash identifies content only: it is not an approved execution identity and grants no authority to run anything.',
      'Parent folders of the runtime work root were checked for instruction and configuration names by presence only; no such file was opened.',
      'The runtime work root and the dedicated homes were validated read-only (attributes first; access lists never read through a reparse point). Nothing was created, changed, adopted or repaired, and no permission was changed. The access-list check is not a complete effective-access calculation.',
      'Environment-variable name checks are not account-side billing verification.',
      'M0B live provider verification is NOT AUTHORIZED and is not authorized by this report.',
    ],
    summary: [],
    assessment: finalAssessment,
    templates: templateSummary(),
    initialization: { applied: result !== null, result },
    selfCheck: { status: 'PASS', findings: [] },
  };
  draft.summary = summarize(finalAssessment);
  const report = sanitizeReport(draft, tokenize, tmpDir);
  const json = JSON.stringify(report, null, 2);
  const md = renderReadinessMarkdown(report);
  const findings = readinessSelfCheck([json, md]);
  if (findings.length > 0) {
    io.stderr(`Self-check found possibly sensitive content (${findings.join('; ')}). Reports were NOT written.\n`);
    return 2;
  }
  const outDir = parsed.out ?? path.join(REPO_ROOT, 'diagnostics-output');
  fs.mkdirSync(outDir, { recursive: true });
  const base = `boardroom-readiness-${startedAt.replace(/[:.]/g, '-')}`;
  const jsonPath = path.join(outDir, `${base}.json`);
  const mdPath = path.join(outDir, `${base}.md`);
  fs.writeFileSync(jsonPath, json + '\n');
  fs.writeFileSync(mdPath, md);

  io.stdout(`  Runtime work root: ${report.assessment.environment.workRoot.status}${parsed.workRoot === undefined ? ' (no --work-root given; there is no default)' : ''}\n`);
  for (const s of report.summary) io.stdout(`  ${s.provider.padEnd(22)} ${s.readiness.padEnd(34)} executable ${s.executable}, identity ${s.identity}, home ${s.home} (permissions ${s.homePermissions}), billing environment names ${s.billingEnvironment}, work root ${s.workRoot}, isolation ${s.isolation}\n`);
  io.stdout('\nStages 1-3 (discovery, identity, configuration/isolation) are the only ones checked offline.\n');
  io.stdout('Authentication, subscription eligibility and billing behaviour: NOT VERIFIED (not attempted).\n');
  io.stdout('Execution authorized: no. M0B live verification: NOT AUTHORIZED.\n');
  io.stdout(`\nReports written (review them before sharing):\n  ${path.relative(process.cwd(), mdPath) || mdPath}\n  ${path.relative(process.cwd(), jsonPath) || jsonPath}\n`);
  return 0;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runReadiness(process.argv.slice(2), { stdout: (s) => process.stdout.write(s), stderr: (s) => process.stderr.write(s) }, { env: process.env, platform: process.platform, homeDir: os.homedir() }).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      process.stderr.write(`Readiness diagnostic failed: ${err instanceof Error ? err.message : 'unknown error'}\n`);
      process.exitCode = 1;
    },
  );
}


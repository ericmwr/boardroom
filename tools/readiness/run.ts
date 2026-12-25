/**
 * Boardroom offline provider-readiness diagnostic (Assignments 004B, 004B.2,
 * 005B.2B) and provider-home initialization (010A).
 *
 *   npm run readiness                                read-only discovery; writes sanitized reports
 *   npm run readiness -- --init --provider <p>       preview: checks everything and shows what would be
 *                                                    created for this one provider; writes nothing at all
 *   npm run readiness -- --init --provider <p> --apply --confirm=<fingerprint>
 *                                                    creates that provider's home once, then confirms it by a
 *                                                    complete readiness report (separately authorized)
 *
 * Options:
 *   --exe <provider>=<absolute path>   explicit native executable (provider: codex, claude, grok)
 *   --root <absolute path>             providers root instead of %LOCALAPPDATA%\Boardroom\providers
 *                                      (holds the dedicated homes only; it never decides where providers run).
 *                                      Discovery only: homes are initialized in the default location only
 *   --work-root <absolute path>        runtime work root to validate, read-only (ADR-007, step S2). No
 *                                      default, no environment variable: without it the work root is
 *                                      NOT_CONFIGURED. Never created, changed or adopted by this tool,
 *                                      including by --init.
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
 * Exit codes: 0 = done (read the report); 1 = usage error or failure, or an
 * initialization that started and did not finish or was not confirmed;
 * 2 = output withheld because the self-check found sensitive content;
 * 3 = initialization refused, nothing was created.
 */
import type { Presence } from '../../src/workroot/writer-lock.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessReadiness, type ReadinessOptions } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { applyHomeInit, HOME_INIT_REFUSALS, type HomeInitHooks, type HomeInitInputs, type HomeInitPreview, type HomeInitRefusal, previewHomeInit } from '../../src/readiness/home-init.ts';
import { providersRootLocation } from '../../src/readiness/homes.ts';
import { createWindowsProbe, NULL_PROBE, type MetadataProbe } from '../../src/readiness/metadata-probe.ts';
import type { ReadinessProvider } from '../../src/readiness/types.ts';
import type { WorkRootIo } from '../../src/readiness/work-root.ts';
import { sourceFingerprint, sourceInfo } from '../diagnostics/source-info.ts';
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
  type InitializationReport,
  type ReadinessReport,
} from './report.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');

export interface CliOptions {
  init: boolean;
  apply: boolean;
  /** The one provider whose home --init is about. */
  provider?: ReadinessProvider;
  confirm?: string;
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
    else if (a === '--provider') {
      const v = value();
      if (v !== 'codex' && v !== 'claude' && v !== 'grok') return { error: '--provider needs codex, claude or grok' };
      if (o.provider !== undefined) return { error: '--provider may be given only once; each home is initialized on its own' };
      o.provider = v;
    } else if (a.startsWith('--confirm=')) {
      if (o.confirm !== undefined) return { error: '--confirm may be given only once' };
      o.confirm = a.slice('--confirm='.length);
      if (!/^[0-9a-f]{16}$/.test(o.confirm)) return { error: '--confirm needs the 16-character fingerprint from the preview' };
    } else if (a === '--root' || a === '--out') {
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
  if ((o.apply || o.provider !== undefined || o.confirm !== undefined) && !o.init) return { error: '--provider, --apply and --confirm are only valid together with --init' };
  if (o.init && o.provider === undefined) return { error: '--init needs --provider <codex|claude|grok>' };
  if (o.apply !== (o.confirm !== undefined)) return { error: '--apply and --confirm=<fingerprint> must be given together' };
  if (o.init && o.root !== undefined) return { error: '--init works only in the default location; --root is for discovery' };
  return o;
}

const HELP = `Boardroom provider readiness (offline)
  npm run readiness                               read-only discovery and sanitized reports
  npm run readiness -- --init --provider <p>      preview one provider home (writes nothing)
  npm run readiness -- --init --provider <p> --apply --confirm=<fingerprint>
                                                  create that home once (only when separately authorized)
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
  /** Test only (010A): parts of the home initialization on confined fixtures. The command's own entry point never supplies them. */
  homeInit?: HomeInitHooks;
  fingerprint?: () => string;
}

const refusalText = (r: HomeInitRefusal): string => `${r.where}: ${HOME_INIT_REFUSALS[r.code]} [${r.code}${r.detail === null ? '' : `: ${r.detail}`}]`;

function previewLines(p: HomeInitPreview): string[] {
  if (p.refusal !== null) return [`  ${refusalText(p.refusal)}`];
  return p.steps.map((s) => `  ${s.action.padEnd(7)} ${s.type.padEnd(10)} ${s.object}${s.bytes === null ? '' : ` (${s.bytes} bytes, hash ${s.contentHash})`}`);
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
  const tmpDir = os.tmpdir();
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
  // Initialization first; its report is then a complete, independent assessment of what exists.
  let initialization: InitializationReport | null = null;
  if (parsed.init) {
    const input: HomeInitInputs = { provider: parsed.provider!, platform: deps.platform, env: view, homeDir: deps.homeDir, repoRoot: REPO_ROOT, probe };
    const fingerprint = deps.fingerprint ?? (() => sourceFingerprint(REPO_ROOT).fingerprint);
    const rootPath = providersRootLocation({ platform: deps.platform, env: view, homeDir: deps.homeDir, repoRoot: REPO_ROOT }).root;
    const clean = rootTokenizer(view, deps.platform, rootPath, parsed.workRoot ?? null);
    let started = false;
    /** Everything printed about the initialization passes here: tokenized, redacted, then checked as a whole. */
    const print = (lines: readonly string[], code: number): number => {
      const text = sanitizeReport(lines.join('\n'), clean, tmpDir);
      if (readinessSelfCheck([text]).length > 0) {
        io.stderr(`Output withheld: the self-check found possibly sensitive content. ${started ? 'An initialization HAD started; run the preview before anything else.' : 'Nothing was created.'}\n`);
        return 2;
      }
      io.stdout(`${text}\n`);
      return code;
    };
    const running = fingerprint();
    const top = [`Provider-home initialization: ${input.provider} only. Mode: ${parsed.apply ? 'APPLY' : 'PREVIEW (read-only)'}`, `Source fingerprint: ${running}`, 'The runtime work root and the Boardroom folder are never created by initialization.', ''];
    if (!parsed.apply) {
      const p = await previewHomeInit(input, deps.homeInit);
      const verdict = {
        CAN_INITIALIZE: 'RESULT: CAN BE INITIALIZED. Nothing was changed. Creating it needs its own authorization.',
        CAN_CONTINUE: 'RESULT: CAN BE CONTINUED. What exists is proven, valid and unchanged. Nothing was changed. Continuing needs its own authorization.',
        ALREADY_INITIALIZED: 'RESULT: ALREADY INITIALIZED. Nothing was changed.',
        REFUSED: 'RESULT: REFUSED. Nothing was changed.',
      }[p.state];
      return print([...top, ...previewLines(p), '', verdict], p.state === 'REFUSED' ? 3 : 0);
    }
    if (parsed.confirm !== running) return print([...top, 'RESULT: REFUSED. The confirmed fingerprint is not the fingerprint of this source. Nothing was inspected or created.'], 3);
    const o = await applyHomeInit(
      input,
      () => {
        started = fingerprint() === parsed.confirm;
        return started;
      },
      deps.homeInit,
    );
    if (!o.started) return print([...top, ...previewLines(o.preview), '', o.preview.state === 'ALREADY_INITIALIZED' ? 'RESULT: REFUSED. This home is already initialized; it is never initialized twice.' : 'RESULT: REFUSED. Nothing was created.'], 3);
    const made = o.created.map((c) => `  created ${c}`);
    if (o.refusal !== null) {
      const none = o.created.length === 0;
      return print([...top, ...made, `  STOPPED at ${refusalText(o.refusal)}`, '', none ? 'RESULT: REFUSED. Nothing was created.' : 'RESULT: NOT COMPLETED. Nothing was removed or repaired. Do not remove, rename or repeat anything. Run the preview and keep both outputs for review.'], none ? 3 : 1);
    }
    const c = print([...top, ...made, '', 'Every object was verified after its creation. Confirming by a complete readiness assessment.', ''], 0);
    if (c !== 0) return c;
    initialization = { provider: input.provider, created: o.created, confirmed: false };
  }

  const assessment = await assessReadiness(options);
  if (initialization !== null) {
    const h = assessment.providers.find((p) => p.provider === initialization!.provider)!.home;
    initialization.confirmed = h.status === 'INITIALIZED' && h.privacy.privacy === 'PRIVATE';
  }
  const tokenize = rootTokenizer(view, deps.platform, assessment.environment.providersRoot.path, parsed.workRoot ?? null);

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
      'The runtime work root and the dedicated homes were validated read-only (attributes first; access lists never read through a reparse point). Nothing existing was changed, adopted or repaired, and no permission was changed; only an explicitly confirmed initialization creates anything, and then only what this report lists. The access-list check is not a complete effective-access calculation.',
      'Environment-variable name checks are not account-side billing verification.',
      'M0B live provider verification is NOT AUTHORIZED and is not authorized by this report.',
    ],
    summary: [],
    assessment,
    templates: templateSummary(),
    initialization,
    selfCheck: { status: 'PASS', findings: [] },
  };
  draft.summary = summarize(assessment);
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
  if (initialization !== null) {
    io.stdout(initialization.confirmed ? `\nRESULT: ${initialization.provider} HOME CREATED AND CONFIRMED. No sign-in was made and no provider is authorized.\n` : '\nRESULT: CREATED BUT NOT CONFIRMED by readiness. Do not use, change or remove it; keep this output for review.\n');
    return initialization.confirmed ? 0 : 1;
  }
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


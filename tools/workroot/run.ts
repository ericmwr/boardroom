/**
 * Boardroom runtime work root: preview and creation (Assignment 009B, S4).
 *
 *   npm run workroot -- --work-root <path>
 *       read-only preview; changes nothing
 *   npm run workroot -- --work-root <path> --create --confirm=<fingerprint>
 *       creates the work root once; needs a separate authorization
 *
 * --work-root is always explicit: no default, no environment variable.
 * --create and --confirm belong together; the fingerprint is the one the
 * preview printed, and the source is checked again right before the first
 * write. Output goes to the console only, sanitized and self-checked.
 * No provider is ever started; a created work root authorizes none.
 *
 * Exit codes: 0 = preview: creation is possible or the work root is already
 * complete; creation: created and confirmed by readiness. 1 = usage error,
 * or a creation that started and did not finish or was not confirmed.
 * 2 = output withheld by the self-check. 3 = refused; nothing was started.
 */
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { createWindowsProbe } from '../../src/readiness/metadata-probe.ts';
import { createWorkRoot, type ProductionHooks, previewWorkRoot, type WorkRootInputs, type WorkRootPreview } from '../../src/workroot/production.ts';
import type { TransactionResult } from '../../src/workroot/creation.ts';
import { sourceFingerprint } from '../diagnostics/source-info.ts';
import { readinessSelfCheck, rootTokenizer, sanitizeReport } from '../readiness/report.ts';

export const WORKROOT_TOOL_VERSION = '0.1.0';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface WorkRootArgs {
  help: boolean;
  workRoot: string;
  create: boolean;
  confirm: string | null;
}

export function parseWorkRootArgs(argv: readonly string[]): WorkRootArgs | { error: string } {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return { help: true, workRoot: '', create: false, confirm: null };
  let workRoot: string | null = null;
  let create = false;
  let confirm: string | null = null;
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k]!;
    if (a === '--work-root') {
      const v = argv[++k];
      if (v === undefined || v === '' || v.startsWith('--')) return { error: '--work-root needs a path' };
      if (workRoot !== null) return { error: '--work-root may be given only once' };
      workRoot = v;
    } else if (a === '--create') {
      if (create) return { error: '--create may be given only once' };
      create = true;
    } else if (a.startsWith('--confirm=')) {
      if (confirm !== null) return { error: '--confirm may be given only once' };
      confirm = a.slice('--confirm='.length);
      if (!/^[0-9a-f]{16}$/.test(confirm)) return { error: '--confirm needs the 16-character fingerprint from the preview' };
    } else return { error: 'unknown argument' };
  }
  if (workRoot === null) return { error: '--work-root is required; there is no default location' };
  if (create !== (confirm !== null)) return { error: '--create and --confirm=<fingerprint> must be given together' };
  return { help: false, workRoot, create, confirm };
}

const HELP = `Boardroom runtime work root
  npm run workroot -- --work-root <path>
      preview; changes nothing
  npm run workroot -- --work-root <path> --create --confirm=<fingerprint>
      creates it once (only when separately authorized)
`;

export interface WorkRootRunDeps {
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  homeDir: string;
  nodeVersion: string;
  /** Test only: confined fixtures. The command's own entry point never supplies these. */
  hooks?: ProductionHooks;
  fingerprint?: () => string;
  repoRoot?: string;
}

function previewLines(p: WorkRootPreview): string[] {
  const out = p.checks.map((c) => `  ${c.result.padEnd(8)} ${c.name}: ${c.text}`);
  const o = p.ownership;
  if (o !== null) {
    out.push('', 'Ownership facts:', `  journal ${o.journal}, ${o.records} records; state ${o.state}, finding ${o.finding}`);
    out.push(`  folder ${o.folder}${o.contents === null ? '' : `; ${o.contents}`}`);
    out.push(`  folder identity matches the journal: ${o.identityMatchesJournal === null ? 'not applicable' : o.identityMatchesJournal ? 'yes' : 'NO'}`);
  }
  return out;
}

function transactionLines(r: TransactionResult): string[] {
  const out: string[] = [];
  if (r.outcome === 'refused') out.push(`REFUSED by the creation itself: ${r.refusal}${r.refusalDetail === null ? '' : ` (${r.refusalDetail})`}. No work root was created. The Boardroom folder, its state folder or journal may have been; the preview shows them.`);
  if (r.outcome === 'stopped') out.push(`STOPPED: ${r.stop?.cause}${r.stop?.detail === null || r.stop?.detail === undefined ? '' : ` (${r.stop.detail})`}. The creation did not finish.`);
  if (r.outcome === 'already-ready') out.push('The work root was completed by another run in the meantime; this run created nothing.');
  if (r.outcome === 'ready') out.push('The creation finished.');
  if (r.appended.length > 0) out.push(`Journal steps: ${r.appended.map((a) => `${a.kind}${a.flushed ? '' : ' (NOT confirmed on disk)'}`).join(', ')}`);
  if (r.lock.released === false) out.push('The writer lock was not released normally; it ends with this process.');
  return out;
}

export async function runWorkRoot(argv: readonly string[], io: { stdout: (s: string) => void; stderr: (s: string) => void }, d: WorkRootRunDeps): Promise<number> {
  const args = parseWorkRootArgs(argv);
  if ('error' in args) {
    io.stderr(`workroot: ${args.error}\n${HELP}`);
    return 1;
  }
  if (args.help) {
    io.stdout(HELP);
    return 0;
  }
  const repoRoot = d.repoRoot ?? REPO_ROOT;
  const fingerprint = d.fingerprint ?? (() => sourceFingerprint(repoRoot).fingerprint);
  const view = createEnvView(d.env, d.platform);
  const tokenize = rootTokenizer(view, d.platform, null, args.workRoot);
  let creationStarted = false;
  /** Everything printed passes here: tokenized, redacted, then checked as a whole. */
  const finish = (lines: readonly string[], code: number): number => {
    const text = sanitizeReport(lines.join('\n'), tokenize, os.tmpdir());
    if (readinessSelfCheck([text]).length > 0) {
      io.stderr(`Output withheld: the self-check found possibly sensitive content. ${creationStarted ? 'A creation HAD started; run the preview before anything else.' : 'Nothing was created.'}\n`);
      return 2;
    }
    io.stdout(`${text}\n`);
    return code;
  };
  const running = fingerprint();
  const head = [`Boardroom work root ${WORKROOT_TOOL_VERSION} (Assignment 009B)`, `Source fingerprint: ${running}`, `Mode: ${args.create ? 'CREATE' : 'preview (read-only)'}`, ''];
  if (args.create && args.confirm !== running) return finish([...head, 'REFUSED: the confirmed fingerprint is not the fingerprint of this source. Nothing was inspected or created.'], 3);

  const input: WorkRootInputs = { workRoot: args.workRoot, platform: d.platform, env: d.env, homeDir: d.homeDir, repoRoot, nodeVersion: d.nodeVersion };
  if (!args.create) {
    const p = await previewWorkRoot(input, d.hooks);
    const verdict = p.state === 'CAN_CREATE' ? 'RESULT: CAN BE CREATED. Nothing was changed. Creation needs its own authorization.' : p.state === 'ALREADY_CREATED' ? 'RESULT: ALREADY CREATED AND COMPLETE. Nothing was changed.' : 'RESULT: REFUSED. Nothing was changed.';
    return finish([...head, ...previewLines(p), '', verdict], p.state === 'REFUSED' ? 3 : 0);
  }

  const o = await createWorkRoot(
    input,
    () => {
      creationStarted = fingerprint() === args.confirm;
      return creationStarted;
    },
    d.hooks,
  );
  if (!o.started) return finish([...head, ...previewLines(o.preview), '', o.reason === 'source-changed' ? 'RESULT: REFUSED. The source changed during the run. Nothing was created.' : o.preview.state === 'ALREADY_CREATED' ? 'RESULT: REFUSED. The work root already exists and is complete; it is never created twice.' : 'RESULT: REFUSED. Nothing was created.'], 3);
  const lines = [...head, ...previewLines(o.preview), '', ...transactionLines(o.result), ''];
  if (o.result.outcome === 'already-ready') return finish([...lines, 'RESULT: REFUSED. The work root is complete already; it is never created twice.'], 3);
  if (o.result.outcome !== 'ready') return finish([...lines, 'RESULT: NOT CREATED COMPLETELY. Do not remove, rename or repeat anything. Run the preview, keep both outputs and follow the written recovery procedure.'], 1);

  // Independent confirmation: a complete read-only readiness assessment, not the creation's own result.
  const h = d.hooks;
  const digestLock = h?.lock;
  const a = await assessReadiness({
    platform: d.platform,
    env: d.env,
    homeDir: d.homeDir,
    repoRoot,
    probe: h?.probe ?? createWindowsProbe({ systemRoot: view.get('SYSTEMROOT')!, parentEnv: d.env }),
    workRootOverride: args.workRoot,
    ...(h?.workRootIo !== undefined ? { workRootIo: h.workRootIo } : {}),
    ...(digestLock !== undefined ? { journalWriterPresence: () => digestLock('').probe() } : {}),
  });
  const wr = a.environment.workRoot.status;
  const r = a.environment.workRootJournal.recovery?.r ?? 'none';
  lines.push(`Readiness: work root ${wr}, state ${r}.`);
  if (wr !== 'OK' || r !== 'R6') return finish([...lines, 'RESULT: CREATED BUT NOT CONFIRMED by readiness. Do not use, change or remove it; keep this output for review.'], 1);
  return finish([...lines, 'RESULT: CREATED AND CONFIRMED. This authorizes no provider.'], 0);
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runWorkRoot(process.argv.slice(2), { stdout: (s) => process.stdout.write(s), stderr: (s) => process.stderr.write(s) }, { env: process.env, platform: process.platform, homeDir: os.homedir(), nodeVersion: process.version }).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      // The message may hold a path, so it is not printed.
      process.stderr.write('workroot: unexpected failure. If --create was used, run the preview before anything else.\n');
      process.exitCode = 1;
    },
  );
}

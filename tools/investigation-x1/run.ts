/**
 * X1: the first real investigation by Claude Code, on an invented project
 * (Assignment 016D-1). Prepared, not authorized.
 *
 *   npm run investigation:x1 -- --preview
 *   npm run investigation:x1 -- --run --work-root <path> --confirm=<fingerprint>:<approval>
 *   npm run investigation:x1 -- --marker --confirm=<fingerprint>:<approval>
 *   npm run investigation:x1 -- --report
 *
 * --preview prints what would be approved; it reads the invented project and starts nothing.
 * --run is one launch of Claude Code with Eric's subscription. It is refused while
 *   src/live/investigation-policy.ts has no value for Claude; no option changes that.
 * --marker searches Claude's dedicated folder once for the test mark (G-6), also only if that value permits it.
 * --report prints the stored result of the last investigation again.
 *
 * The experiment has its own database (data/investigation-x1.sqlite). Eric's
 * discussions are not opened. The launch is counted in the same attempt record as every other launch.
 *
 * Exit codes: 0 = done (for --run: an answer passed every check). 1 = usage. 2 = refused, nothing started. 3 = ended without a usable answer.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Db, openDatabase, transaction } from '../../src/app/db.ts';
import { copyBeforeUpdate } from '../../src/app/safety-copy.ts';
import { acquireInstanceLease } from '../../src/app/instance-lease.ts';
import { approvalText } from '../../src/investigation/approval.ts';
import { LIMITS } from '../../src/investigation/limits.ts';
import { closeInterrupted, get, type InvestigationRow, ledger, recordSending, sendingGiven } from '../../src/investigation/records.ts';
import { InvestigationRefused, startInvestigation } from '../../src/investigation/runner.ts';
import type { LiveHooks } from '../../src/live/gate.ts';
import { ClaudeInvestigationLauncher } from '../../src/live/investigation-adapter.ts';
import { INVESTIGATION_AUTHORIZATION, type InvestigationAuthorizations, investigationProblem } from '../../src/live/investigation-policy.ts';
import { livePolicies } from '../../src/live/policy.ts';
import { createLiveService, hostInputs, recordedLaunches } from '../../src/live/service.ts';
import type { LiveGateInputs } from '../../src/live/gate.ts';
import { sourceFingerprint } from '../diagnostics/source-info.ts';
import { searchMarker } from './marker.ts';
import { materialStore, PROJECT_ID, PROJECT_NAME, X1_QUESTION } from './material.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SENDING_WORDING = 'Text of the invented project Crumbline may be sent to Anthropic for the experiment X1.';

export interface X1Deps {
  out: (line: string) => void;
  dbFile: string;
  inputs: Pick<LiveGateInputs, 'platform' | 'env' | 'homeDir'>;
  fingerprint: () => string;
  /** Tests only. */
  hooks?: LiveHooks;
  authorizations?: InvestigationAuthorizations;
  repoRoot?: string;
  onStop?: (stop: () => void) => void;
}

const short = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);

/** The exact text to approve. Before a decision the model is named as open. */
function approval(authorizations: InvestigationAuthorizations): string {
  const store = materialStore();
  try {
    return approvalText({ question: X1_QUESTION, projectName: PROJECT_NAME, snapshot: store.get(1)!, provider: 'claude', program: 'Claude Code', model: authorizations.claude?.model ?? '(not decided)', limits: LIMITS });
  } finally {
    store.close();
  }
}

export function reportText(db: Db, r: InvestigationRow, fingerprint: string): string {
  const calls = ledger(db, r.id);
  const e = r.evidence === null ? {} : (JSON.parse(r.evidence) as Record<string, unknown>);
  const { mark: _mark, ...shown } = e;
  const seconds = r.launchedAt !== null && r.endedAt !== null ? `${((Date.parse(r.endedAt) - Date.parse(r.launchedAt)) / 1000).toFixed(1)} s` : 'no launch';
  return [
    'X1 REPORT (invented project; no personal data)',
    `Source fingerprint: ${fingerprint}`,
    `Outcome: ${r.outcome ?? 'running'}${r.reason === null ? '' : ` (${r.reason})`}`,
    `Time: ${seconds}. Model requested: ${r.model}. Models reported: ${r.reportedModel ?? 'none'}.`,
    `Snapshot identity: ${r.snapshotIdentity}`,
    `Approval: ${r.approvalSha256.slice(0, 16)}`,
    `Limit reached: ${r.limitReached ? 'yes' : 'no'}. Tool uses: ${calls.length}. Bytes given: ${calls.filter((c) => c.refusal === null).reduce((s, c) => s + c.bytes, 0)}.`,
    '',
    'LEDGER (number, tool, parameters, what was given, bytes)',
    ...calls.map((c) => `${c.number}. ${c.tool} ${c.arguments} -> ${c.refusal !== null ? `refused: ${c.refusal}` : `${c.places.length > 12 ? `${c.places.length} places` : c.places.map((p) => (p.length === 1 ? p[0] : `${p[0]}#L${p[1]}-L${p[2]}`)).join(', ') || 'no place'}`}, ${c.bytes}${c.deliveredAt === null ? ', not confirmed' : ''}`),
    '',
    `EVIDENCE ${JSON.stringify(shown)}`,
    '',
    'ANSWER',
    r.answer ?? '(none that passed every check)',
  ].join('\n');
}

const last = (db: Db): InvestigationRow | null => {
  const r = db.prepare('SELECT id FROM investigations ORDER BY rowid DESC LIMIT 1').get() as { id: string } | undefined;
  return r === undefined ? null : get(db, r.id);
};

export async function runX1(args: readonly string[], d: X1Deps): Promise<number> {
  const { out } = d;
  const authorizations = d.authorizations ?? INVESTIGATION_AUTHORIZATION;
  const mode = args[0];
  const rest = args.slice(1);
  let confirm: string | null = null;
  let workRoot: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a.startsWith('--confirm=') && confirm === null) confirm = a.slice(10);
    else if (a === '--work-root' && workRoot === null && rest[i + 1] !== undefined) workRoot = rest[++i]!;
    else return out('Unknown option. See the X1 procedure.'), 1;
  }
  const plain = confirm === null && workRoot === null;
  if (!(mode === '--preview' && plain) && !(mode === '--report' && plain) && !(mode === '--run' && workRoot !== null) && !(mode === '--marker' && workRoot === null)) {
    out('Use one of: --preview | --run --work-root <path> --confirm=<...> | --marker --confirm=<...> | --report');
    return 1;
  }
  const fingerprint = d.fingerprint();
  const problem = investigationProblem('claude', authorizations);
  const text = approval(authorizations);
  const wanted = `${fingerprint}:${short(text)}`;

  if (mode === '--preview') {
    out('X1 PREVIEW. Nothing is started and nothing is sent.');
    out(`Source fingerprint: ${fingerprint}`);
    out(`Approval: ${short(text)}`);
    out(`Authorized: ${problem === null ? `yes, ${authorizations.claude!.launches} launch(es) over all time, marker search ${authorizations.claude!.markerSearch ? 'permitted' : 'not permitted'}` : `no (${problem})`}`);
    out('');
    out(text);
    return 0;
  }
  if (mode !== '--report') {
    if (problem !== null) return out(`REFUSED: ${problem}. Nothing was started. Eric has to authorize this experiment in a reviewed change first.`), 2;
    if (confirm !== wanted) return out('REFUSED: the confirmation does not belong to this version and this approval text. Nothing was started.'), 2;
    if (mode === '--marker' && !authorizations.claude!.markerSearch) return out('REFUSED: the marker search is not authorized.'), 2;
  }
  if (mode !== '--run' && !fs.existsSync(d.dbFile)) return out('There is no stored investigation.'), 2;

  fs.mkdirSync(path.dirname(d.dbFile), { recursive: true });
  if (fs.existsSync(d.dbFile)) copyBeforeUpdate(d.dbFile, new Date());
  const db = openDatabase(d.dbFile);
  let lease: ReturnType<typeof acquireInstanceLease> | null = null;
  try {
    if (mode === '--report') {
      const r = last(db);
      return out(r === null ? 'There is no stored investigation.' : reportText(db, r, fingerprint)), r === null ? 2 : 0;
    }
    try {
      lease = acquireInstanceLease(db, { label: 'investigation X1' });
    } catch {
      return out('REFUSED: another window is using the database of this experiment.'), 2;
    }
    closeInterrupted(db, new Date());
    if (mode === '--marker') {
      const r = last(db);
      const mark = r?.evidence == null ? null : ((JSON.parse(r.evidence) as { mark?: string }).mark ?? null);
      const given = r === null ? 0 : ledger(db, r.id).filter((c) => c.refusal === null && c.deliveredAt !== null).length;
      if (mark === null || given === 0) return out('REFUSED: no result was given in the last investigation, so a search would say nothing.'), 2;
      const base = d.inputs.env.LOCALAPPDATA;
      if (base === undefined || !path.isAbsolute(base)) return out('REFUSED: the dedicated folder could not be named.'), 2;
      const a = searchMarker(path.join(base, 'Boardroom', 'providers', 'claude'), mark);
      out(`MARKER ${a.found ? 'FOUND: yes' : `FOUND: no${a.complete ? '' : ' (incomplete)'}`}. Files searched: ${a.filesSearched}. Sign-in files not opened: ${a.signInFiles}. Other entries not searched: ${a.notSearched}.`);
      return 0;
    }

    const live = createLiveService({ ...d.inputs, workRoot: workRoot!, repoRoot: d.repoRoot ?? REPO, policies: livePolicies(null), recordedLaunches: (p) => recordedLaunches(db, p) }, d.hooks ?? {});
    const store = materialStore();
    try {
      const { gate } = live.claude;
      await gate.check();
      const blocked = gate.blocker();
      if (blocked !== null) {
        out(`REFUSED: ${blocked.message}`);
        for (const c of gate.status().checks) if (c.state !== 'ok') out(`  ${c.label}: ${c.state}`);
        return 2;
      }
      transaction(db, () => db.prepare("INSERT INTO projects (id, name, state, created_at) VALUES (?, ?, 'active', ?) ON CONFLICT DO NOTHING").run(PROJECT_ID, PROJECT_NAME, new Date().toISOString()));
      if (sendingGiven(db, PROJECT_ID, 'claude') === null) recordSending(db, { projectId: PROJECT_ID, provider: 'claude', action: 'given', wording: SENDING_WORDING, at: new Date().toISOString() });
      out('One investigation starts now. It can take up to 10 minutes. Ctrl+C stops it.');
      const running = await startInvestigation({ db, store, projectId: PROJECT_ID, projectName: PROJECT_NAME, snapshotNumber: 1, question: X1_QUESTION, approvedText: text, launcher: new ClaudeInvestigationLauncher(gate, authorizations) });
      d.onStop?.(() => running.stop());
      const renewal = setInterval(() => {
        try {
          lease!.renew();
        } catch {
          running.stop();
        }
      }, Math.floor(lease.ttlMs / 3));
      const r = await running.done.finally(() => clearInterval(renewal));
      const report = reportText(db, r, fingerprint);
      out(report);
      const file = `${d.dbFile.replace(/\.sqlite$/, '')}-${r.id.slice(4, 12)}.txt`;
      fs.writeFileSync(file, `${report}\n`, { flag: 'wx' });
      out('');
      out(`Saved as data/${path.basename(file)}`);
      return r.outcome === 'answered' ? 0 : 3;
    } catch (e) {
      if (e instanceof InvestigationRefused) return out(`REFUSED: ${e.code}. Nothing was started.`), 2;
      throw e;
    } finally {
      store.close();
      await live.close();
    }
  } finally {
    try {
      lease?.release();
    } catch {
      // already gone
    }
    db.close();
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let stop: (() => void) | null = null;
  let asked = false;
  const onSignal = (): void => {
    asked = true;
    process.stdout.write('Stopping. The Reader is closed; the program is being ended.\n');
    stop?.();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  runX1(process.argv.slice(2), {
    out: (l) => void process.stdout.write(`${l}\n`),
    dbFile: path.join(REPO, 'data', 'investigation-x1.sqlite'),
    inputs: hostInputs(),
    fingerprint: () => sourceFingerprint(REPO).fingerprint,
    onStop: (s) => {
      stop = s;
      if (asked) s();
    },
  }).then((c) => (process.exitCode = c), (e: unknown) => {
    process.stderr.write(`X1 failed: ${e instanceof Error ? e.message : 'unknown error'}\n`);
    process.exitCode = 3;
  });
}

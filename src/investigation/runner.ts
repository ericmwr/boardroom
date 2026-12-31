/**
 * One investigation from its approval to its end (Assignment 016D-1;
 * specification 0.4, sections 5 and 7; project-authority-and-security.md,
 * section 2). The provider's program is started through a port, so this file
 * knows no provider and starts nothing itself.
 *
 * Every doubt closes the Reader first and then ends the program. Nothing is
 * repeated, continued or replaced.
 */
import type { ReportedCall } from '../m0/types.ts';
import type { Db } from '../app/db.ts';
import type { SnapshotStore } from '../projects/snapshot-store.ts';
import { sha256Hex } from '../workroot/journal-schema.ts';
import { randomBytes } from 'node:crypto';
import { approvalText } from './approval.ts';
import { investigationPrompt, MAX_QUESTION_BYTES } from './instructions.ts';
import { type InvestigationLimits, LIMITS, limitsProblem } from './limits.ts';
import { newSecret, Reader } from './reader.ts';
import { compareCalls, contentDeliveries } from './reconcile.ts';
import { begin, finish, get, type InvestigationProviderId, type InvestigationRow, launched, ledger, sendingGiven } from './records.ts';

export interface LaunchRequest {
  investigationId: string;
  prompt: string;
  url: string;
  /** Valid for this attempt only. Never on a command line, never logged. */
  secret: string;
  deadlineMs: number;
  signal: AbortSignal;
  /** Directly before the program is created. Throws when the start could not be recorded; the program must then not be started or be ended. */
  onLaunch: () => void;
  /** The program's own report shows exactly the Reader's tools. */
  onToolsChecked: () => void;
  /** Another tool, server, sign-in or model was seen while the program runs: a fixed code. */
  onForeign: (code: string) => void;
  /** The program wrote its final result: it needs nothing more from the Reader. */
  onFinished: () => void;
}
export interface LaunchReport {
  /** A process of the program was created. */
  started: boolean;
  outcome: 'answer' | 'refusal' | 'withheld' | 'timed_out' | 'cancelled' | 'failed';
  /** A fixed code, or null. */
  code: string | null;
  answer: string | null;
  reportedModel: string | null;
  calls: readonly ReportedCall[] | undefined;
  /** Codes, counts and times only. */
  evidence: Record<string, unknown>;
}
export interface InvestigationLauncher {
  readonly id: InvestigationProviderId;
  readonly program: string;
  readonly model: string;
  launch(q: LaunchRequest): Promise<LaunchReport>;
}

export interface InvestigationOptions {
  db: Db;
  store: SnapshotStore;
  projectId: string;
  projectName: string;
  snapshotNumber: number;
  question: string;
  launcher: InvestigationLauncher;
  /** The exact text that was shown and approved; it must equal what these facts give now. */
  approvedText: string;
  /** Tests only, and only smaller ones. */
  limits?: InvestigationLimits;
  now?: () => Date;
  toolCheckMs?: number;
}

export class InvestigationRefused extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`the investigation was not started: ${code}`);
    this.code = code;
  }
}

export interface RunningInvestigation {
  readonly id: string;
  /** Closes the Reader at once, then ends the program. */
  stop(): void;
  readonly done: Promise<InvestigationRow>;
}

/** The text to show for approval, from the facts as they are now. */
export function prepareApproval(o: Omit<InvestigationOptions, 'approvedText' | 'db'>): string {
  const snapshot = o.store.get(o.snapshotNumber);
  if (snapshot === null) throw new InvestigationRefused('snapshot-missing');
  if (o.question.trim() === '' || !o.question.isWellFormed() || Buffer.byteLength(o.question, 'utf8') > MAX_QUESTION_BYTES) throw new InvestigationRefused('question-not-usable');
  const limits = o.limits ?? LIMITS;
  const bad = limitsProblem(limits);
  if (bad !== null) throw new InvestigationRefused(bad);
  return approvalText({ question: o.question, projectName: o.projectName, snapshot, provider: o.launcher.id, program: o.launcher.program, model: o.launcher.model, limits });
}

export async function startInvestigation(o: InvestigationOptions): Promise<RunningInvestigation> {
  const now = o.now ?? (() => new Date());
  const limits = o.limits ?? LIMITS;
  // The facts again, directly before the start (PRM-3): a changed one is not what was approved.
  if (prepareApproval(o) !== o.approvedText) throw new InvestigationRefused('approval-differs');
  const snapshot = o.store.get(o.snapshotNumber)!;
  if (!o.store.intact(snapshot)) throw new InvestigationRefused('snapshot-damaged');
  const sendingId = sendingGiven(o.db, o.projectId, o.launcher.id);
  if (sendingId === null) throw new InvestigationRefused('sending-not-permitted');

  const secret = newSecret();
  const id = begin(o.db, {
    projectId: o.projectId, snapshotNumber: snapshot.number, snapshotIdentity: snapshot.identity, sendingId, provider: o.launcher.id, model: o.launcher.model, question: o.question,
    approvalText: o.approvedText, approvedAt: now().toISOString(), limits, secretSha256: sha256Hex(secret),
  });

  /** In the frame of every result, so whatever the program keeps of a result contains it (G-6). It opens nothing. */
  const mark = `BR-READER-${randomBytes(12).toString('hex')}`;
  const abort = new AbortController();
  let ending: string | null = null;
  let toolsChecked = false;
  let reader: Reader | null = null;
  const end = (code: string): void => {
    reader?.end();
    ending ??= code;
    abort.abort();
  };
  const done = (async (): Promise<InvestigationRow> => {
    let report: LaunchReport = { started: false, outcome: 'failed', code: 'reader-not-started', answer: null, reportedModel: null, calls: undefined, evidence: {} };
    try {
      reader = await Reader.start(
        { db: o.db, investigationId: id, context: { store: o.store, snapshot, mark, limits }, now, onFatal: end, ...(o.toolCheckMs !== undefined ? { toolCheckMs: o.toolCheckMs } : {}) },
        sha256Hex(secret),
      );
      if (ending !== null) reader.end();
      else
        report = await o.launcher.launch({
          investigationId: id, prompt: investigationPrompt(o.question), url: reader.url, secret, deadlineMs: limits.seconds * 1000, signal: abort.signal,
          onLaunch: () => {
            try {
              launched(o.db, id, now());
            } catch (e) {
              end('ledger-failed');
              throw e;
            }
          },
          onToolsChecked: () => {
            toolsChecked = true;
            reader?.clear();
          },
          onForeign: end,
          onFinished: () => reader?.end(),
        });
    } catch {
      report = { ...report, code: reader === null ? 'reader-not-started' : 'launch-failed' };
    } finally {
      // The program has gone, or never was: from here the secret opens nothing, and the port is given back.
      await (reader as Reader | null)?.close();
    }
    const r = reader as Reader | null;
    const calls = ledger(o.db, id);
    const compared = compareCalls(report.calls, calls);
    let contentGiven: number | null = null;
    try {
      contentGiven = contentDeliveries(o.store, snapshot.number, calls);
    } catch {
      // The stored snapshot can no longer be read as it was: nothing proves what was given.
    }
    const [outcome, reason] = ((): [InvestigationRow['outcome'] & string, string | null] => {
      if (ending === 'stopped') return ['stopped', 'stopped'];
      if (ending === 'time-limit' || (ending === null && report.outcome === 'timed_out')) return ['timed_out', 'time-limit'];
      if (ending !== null) return ['withheld', ending];
      if (report.outcome === 'cancelled') return ['stopped', report.code ?? 'cancelled'];
      if (!report.started || report.outcome === 'failed') return ['failed', report.code];
      if (report.outcome === 'refusal') return ['refused', report.code];
      if (report.outcome === 'withheld' || report.answer === null) return ['withheld', report.code ?? 'answer-missing'];
      if (!toolsChecked) return ['withheld', 'tools-not-checked'];
      if (compared.problem !== null) return ['withheld', compared.problem];
      // An answer without any project text that was given and confirmed is no investigation, however good it sounds.
      if (contentGiven === null) return ['withheld', 'snapshot-damaged'];
      if (contentGiven === 0) return ['withheld', 'no-project-text-given'];
      // Withdrawn after the last call: the same as before it.
      if (sendingGiven(o.db, o.projectId, o.launcher.id) !== sendingId) return ['withheld', 'sending-withdrawn'];
      return ['answered', null];
    })();
    finish(o.db, id, {
      outcome, reason, limitReached: r?.limitReached ?? false, reportedModel: report.reportedModel, answer: outcome === 'answered' ? report.answer : null,
      evidence: JSON.stringify({ started: report.started, mark, toolsChecked, reader: r?.counts ?? null, refusals: r?.refusals ?? null, compared, contentGiven, compatibility: compared.shorterResults > 0 ? ['reported-results-shorter'] : [], notConfirmed: calls.filter((c) => c.deliveredAt === null).length, program: report.evidence }),
    }, now());
    return get(o.db, id)!;
  })();
  return { id, stop: () => end('stopped'), done };
}

/**
 * Investigations and their access ledger in the conversation database
 * (Assignment 016D-1, migration 9; specification 0.4, RDR-5, RDR-6, BUD-2).
 *
 * Every step is one transaction. A step that cannot be written throws, and the
 * caller then releases nothing. The database itself refuses changed facts, a
 * second launch, calls after the end and results above a limit.
 */
import { randomBytes } from 'node:crypto';
import { type Db, transaction } from '../app/db.ts';
import { sha256Hex } from '../workroot/journal-schema.ts';
import type { InvestigationLimits } from './limits.ts';

export type InvestigationProviderId = 'codex' | 'claude' | 'grok';
export type InvestigationOutcome = 'answered' | 'refused' | 'withheld' | 'stopped' | 'timed_out' | 'failed' | 'interrupted';

export interface NewInvestigation {
  projectId: string;
  snapshotNumber: number;
  snapshotIdentity: string;
  sendingId: number;
  provider: InvestigationProviderId;
  model: string;
  question: string;
  approvalText: string;
  approvedAt: string;
  limits: InvestigationLimits;
  secretSha256: string;
}

export type Place = readonly [path: string] | readonly [path: string, first: number, last: number];

export interface CallRecord {
  tool: string;
  arguments: string;
  argumentsSha256: string;
  /** A name alone, or a name with the first and last line that was given. */
  places: readonly Place[];
  contentSha256: string;
  bytes: number;
  refusal: string | null;
}
export interface LedgerCall extends CallRecord {
  number: number;
  at: string;
  /** Null: not confirmed. */
  deliveredAt: string | null;
}

export interface InvestigationRow {
  id: string;
  projectId: string;
  snapshotNumber: number;
  snapshotIdentity: string;
  sendingId: number;
  provider: InvestigationProviderId;
  model: string;
  question: string;
  approvalText: string;
  approvalSha256: string;
  limits: InvestigationLimits;
  state: 'running' | 'ended';
  launchedAt: string | null;
  deadlineAt: string | null;
  endedAt: string | null;
  outcome: InvestigationOutcome | null;
  reason: string | null;
  limitReached: boolean;
  reportedModel: string | null;
  answer: string | null;
  evidence: string | null;
}

type Row = Record<string, unknown>;
const text = (v: unknown): string | null => (v === null ? null : String(v));

/** Every step of the permission A4 for one project and one company. */
export function recordSending(db: Db, p: { projectId: string; provider: InvestigationProviderId; action: 'given' | 'withdrawn'; wording: string; at: string }): number {
  return transaction(db, () => Number(db.prepare('INSERT INTO project_sending (project_id, provider, action, wording, at) VALUES (?, ?, ?, ?, ?)').run(p.projectId, p.provider, p.action, p.wording, p.at).lastInsertRowid));
}
/** The step that counts now, or null when sending is not permitted. */
export function sendingGiven(db: Db, projectId: string, provider: InvestigationProviderId): number | null {
  const r = db.prepare('SELECT id, action FROM project_sending WHERE project_id = ? AND provider = ? ORDER BY id DESC LIMIT 1').get(projectId, provider) as Row | undefined;
  return r?.action === 'given' ? Number(r.id) : null;
}

export function begin(db: Db, n: NewInvestigation): string {
  const id = `inv_${randomBytes(16).toString('hex')}`;
  transaction(db, () =>
    db.prepare(
      `INSERT INTO investigations (id, project_id, snapshot_number, snapshot_identity, sending_id, provider, model, question, approval_text, approval_sha256, approved_at, max_steps, max_text_bytes, max_result_bytes, max_seconds, ticket_sha256, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running')`,
    ).run(id, n.projectId, n.snapshotNumber, n.snapshotIdentity, n.sendingId, n.provider, n.model, n.question, n.approvalText, sha256Hex(n.approvalText), n.approvedAt, n.limits.steps, n.limits.textBytes, n.limits.resultBytes, n.limits.seconds, n.secretSha256),
  );
  return id;
}

/** The program is about to be started: the launch counts and the time runs from here. */
export function launched(db: Db, id: string, now: Date): void {
  transaction(db, () => {
    const r = get(db, id);
    if (r === null || r.state !== 'running') throw new Error('the investigation is not running');
    db.prepare('UPDATE investigations SET launched_at = ?, deadline_at = ? WHERE id = ?').run(now.toISOString(), new Date(now.getTime() + r.limits.seconds * 1000).toISOString(), id);
  });
}

export type CallDecision =
  /** `fatal`: the investigation can not go on. */
  { ok: false; refusal: string; fatal: boolean } | { ok: true };

/** Everything that must hold for one call (PRM-3, RDR-5), read inside the caller's transaction. */
export function callAllowed(db: Db, id: string, now: Date): { decision: CallDecision; row: InvestigationRow | null; calls: number; released: number } {
  const row = get(db, id);
  const no = (refusal: string, fatal: boolean, calls = 0, released = 0) => ({ decision: { ok: false as const, refusal, fatal }, row, calls, released });
  if (row === null || row.state !== 'running') return no('investigation-ended', true);
  if (row.launchedAt === null || row.deadlineAt === null) return no('not-started', true);
  if (now.toISOString() >= row.deadlineAt) return no('time-limit', true);
  const c = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN refusal IS NULL THEN bytes ELSE 0 END), 0) AS b, COALESCE(SUM(refusal = 'text-limit'), 0) AS t FROM investigation_calls WHERE investigation_id = ?").get(id) as Row;
  const calls = Number(c.n);
  const released = Number(c.b);
  if (sendingGiven(db, row.projectId, row.provider) !== row.sendingId) return no('sending-withdrawn', true, calls, released);
  const p = db.prepare('SELECT state FROM projects WHERE id = ?').get(row.projectId) as Row | undefined;
  if (p?.state !== 'active') return no('project-not-available', true, calls, released);
  if (calls >= row.limits.steps) return no('step-limit', false, calls, released);
  // Once a result did not fit, the text limit stays reached; smaller results do not slip through afterwards.
  if (Number(c.t) > 0) return no('text-limit', false, calls, released);
  return { decision: { ok: true }, row, calls, released };
}

/** One ledger row. Must run inside a transaction together with callAllowed. */
export function insertCall(db: Db, id: string, number: number, at: string, c: CallRecord): void {
  db.prepare(
    'INSERT INTO investigation_calls (investigation_id, number, at, tool, arguments, arguments_sha256, places, content_sha256, bytes, refusal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(id, number, at, c.tool, c.arguments, c.argumentsSha256, JSON.stringify(c.places), c.contentSha256, c.bytes, c.refusal);
}

export function delivered(db: Db, id: string, number: number, at: string): void {
  transaction(db, () => db.prepare('INSERT INTO investigation_deliveries (investigation_id, number, at) VALUES (?, ?, ?)').run(id, number, at));
}

export interface Ending {
  outcome: InvestigationOutcome;
  reason: string | null;
  limitReached: boolean;
  reportedModel: string | null;
  answer: string | null;
  evidence: string | null;
}
export function finish(db: Db, id: string, e: Ending, now: Date): void {
  transaction(db, () => {
    const r = db.prepare("UPDATE investigations SET state = 'ended', ended_at = ?, outcome = ?, reason = ?, limit_reached = ?, reported_model = ?, answer = ?, evidence = ? WHERE id = ? AND state = 'running'")
      .run(now.toISOString(), e.outcome, e.reason, e.limitReached ? 1 : 0, e.reportedModel, e.answer, e.evidence, id);
    if (Number(r.changes) !== 1) throw new Error('the investigation has already ended');
  });
}

/** After a crash or a closed window: nothing continues, the ledger is closed as it is. Only for the instance that owns the database. */
export function closeInterrupted(db: Db, now: Date): number {
  return transaction(db, () => Number(db.prepare("UPDATE investigations SET state = 'ended', ended_at = ?, outcome = 'interrupted', reason = 'boardroom-closed' WHERE state = 'running'").run(now.toISOString()).changes));
}

export function get(db: Db, id: string): InvestigationRow | null {
  const r = db.prepare('SELECT * FROM investigations WHERE id = ?').get(id) as Row | undefined;
  if (r === undefined) return null;
  return {
    id: String(r.id), projectId: String(r.project_id), snapshotNumber: Number(r.snapshot_number), snapshotIdentity: String(r.snapshot_identity), sendingId: Number(r.sending_id),
    provider: r.provider as InvestigationProviderId, model: String(r.model), question: String(r.question), approvalText: String(r.approval_text), approvalSha256: String(r.approval_sha256),
    limits: { steps: Number(r.max_steps), textBytes: Number(r.max_text_bytes), resultBytes: Number(r.max_result_bytes), seconds: Number(r.max_seconds) },
    state: r.state as 'running' | 'ended', launchedAt: text(r.launched_at), deadlineAt: text(r.deadline_at), endedAt: text(r.ended_at), outcome: r.outcome as InvestigationOutcome | null, reason: text(r.reason),
    limitReached: Number(r.limit_reached) === 1, reportedModel: text(r.reported_model), answer: text(r.answer), evidence: text(r.evidence),
  };
}

export function ledger(db: Db, id: string): LedgerCall[] {
  const rows = db.prepare('SELECT c.*, d.at AS delivered_at FROM investigation_calls c LEFT JOIN investigation_deliveries d ON d.investigation_id = c.investigation_id AND d.number = c.number WHERE c.investigation_id = ? ORDER BY c.number').all(id) as Row[];
  return rows.map((r) => ({
    number: Number(r.number), at: String(r.at), tool: String(r.tool), arguments: String(r.arguments), argumentsSha256: String(r.arguments_sha256), places: JSON.parse(String(r.places)) as Place[],
    contentSha256: String(r.content_sha256), bytes: Number(r.bytes), refusal: text(r.refusal), deliveredAt: text(r.delivered_at),
  }));
}

/** One search for the test mark (G-6). `result` null: it was begun and never ended. */
export interface MarkSearch {
  number: number;
  investigationId: string;
  startedAt: string;
  endedAt: string | null;
  result: string | null;
}
export function markSearches(db: Db): MarkSearch[] {
  return (db.prepare('SELECT * FROM investigation_mark_searches ORDER BY number').all() as Row[]).map((r) => ({ number: Number(r.number), investigationId: String(r.investigation_id), startedAt: String(r.started_at), endedAt: text(r.ended_at), result: text(r.result) }));
}
/**
 * Uses up one permitted search for exactly this investigation. The row is on
 * disk before this returns; only then may the search begin. Null: the permission is already
 * used, also by a search that failed or was interrupted (A-078-03).
 */
export function beginMarkSearch(db: Db, s: { investigationId: string; decidedOn: string; permitted: number; at: string }): number | null {
  return transaction(db, () => {
    const number = 1 + Number((db.prepare('SELECT COUNT(*) AS n FROM investigation_mark_searches').get() as Row).n);
    if (number > s.permitted) return null;
    db.prepare('INSERT INTO investigation_mark_searches (number, investigation_id, decided_on, permitted, started_at) VALUES (?, ?, ?, ?, ?)').run(number, s.investigationId, s.decidedOn, s.permitted, s.at);
    return number;
  });
}
export function endMarkSearch(db: Db, number: number, result: string, at: string): void {
  transaction(db, () => {
    const r = db.prepare('UPDATE investigation_mark_searches SET ended_at = ?, result = ? WHERE number = ? AND ended_at IS NULL').run(at, result, number);
    if (Number(r.changes) !== 1) throw new Error('the search has already ended');
  });
}

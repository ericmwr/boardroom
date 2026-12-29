/**
 * Typed reads and writes over the M1 schema (Assignment 006A).
 * Multi-step changes are wrapped in transactions by the coordinator.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import type { ProviderId, TurnRole } from './providers/contract.ts';

export type RunStatus = 'running' | 'paused' | 'stopping' | 'completed' | 'incomplete' | 'cancelled' | 'interrupted';
export const ACTIVE_STATUSES: readonly RunStatus[] = ['running', 'paused', 'stopping'];

export interface ChannelRow { id: string; name: string; created_at: string }
export interface MessageRow {
  id: string; channel_id: string; seq: number; author_kind: 'human' | 'agent'; provider: ProviderId | null; text: string;
  request_id: string | null; run_id: string | null; attempt_id: string | null; simulated: number; created_at: string;
}
export type RunExecution = 'simulated' | 'live';
export interface RunRow {
  id: string; request_id: string; channel_id: string; mode: 'ask' | 'council'; ask_provider: ProviderId | null;
  question_message_id: string; question: string; status: RunStatus; status_reason: string | null; pause_requested: number;
  attempt_limit: number; attempts_used: number; next_turn: number; turn_deadline_ms: number; run_deadline_at: string;
  created_at: string; ended_at: string | null; reviewed_at: string | null;
  /** 011A: 'live' runs use the real Claude Code adapter; fixed when the run starts. */
  execution: RunExecution;
}
export interface AttemptRow {
  id: string; run_id: string; attempt_no: number; turn: number; speaker: ProviderId; role: TurnRole; status: 'dispatched' | 'settled';
  outcome: string | null; input_sha256: string; input_sources: string; input_chars: number; reply_text: string | null;
  reported_model: string | null; eligible: number; ineligible_reason: string | null; integrity_json: string | null;
  adapter_settled: number; late_result_at: string | null; dispatched_at: string; deadline_at: string; settled_at: string | null;
}
/** One exact text of one live Council turn, waiting for or bound to Eric's decision (014A). */
export interface ApprovalRow {
  id: string; run_id: string; turn: number; speaker: ProviderId; role: TurnRole; input_text: string; input_sha256: string;
  state: 'open' | 'used' | 'void'; created_at: string; expires_at: string; decided_at: string | null; void_reason: string | null; attempt_id: string | null;
  /** 1: released by Eric's approval of the whole Council, not by a decision about this text (015A). */
  automatic: number;
}
/** Eric's one approval of a whole live Council, given with its start (015A). */
export interface CouncilApprovalRow {
  run_id: string; scope_text: string; scope_sha256: string; created_at: string; expires_at: string; ended_at: string | null; end_reason: string | null;
}
export interface ContextRow { run_id: string; position: number; message_id: string; author_kind: 'human' | 'agent'; provider: ProviderId | null; text: string }
export interface EventRow { run_id: string; seq: number; at: string; type: string; data: string }

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '')}`;
}

function one<T>(db: Db, sql: string, ...args: (string | number | null)[]): T | undefined {
  return db.prepare(sql).get(...args) as T | undefined;
}
function all<T>(db: Db, sql: string, ...args: (string | number | null)[]): T[] {
  return db.prepare(sql).all(...args) as unknown as T[];
}

export const store = {
  channel: (db: Db, id: string) => one<ChannelRow>(db, 'SELECT * FROM channels WHERE id = ?', id),
  channelByName: (db: Db, name: string) => one<ChannelRow>(db, 'SELECT * FROM channels WHERE name = ?', name),
  channels: (db: Db) => all<ChannelRow>(db, 'SELECT * FROM channels ORDER BY created_at, name'),
  insertChannel(db: Db, name: string, now: string): ChannelRow {
    const row: ChannelRow = { id: newId('ch'), name, created_at: now };
    db.prepare('INSERT INTO channels (id, name, created_at) VALUES (?, ?, ?)').run(row.id, row.name, row.created_at);
    return row;
  },

  message: (db: Db, id: string) => one<MessageRow>(db, 'SELECT * FROM messages WHERE id = ?', id),
  messageByRequest: (db: Db, requestId: string) => one<MessageRow>(db, 'SELECT * FROM messages WHERE request_id = ?', requestId),
  messages: (db: Db, channelId: string) => all<MessageRow>(db, 'SELECT * FROM messages WHERE channel_id = ? ORDER BY seq', channelId),
  insertMessage(db: Db, m: Omit<MessageRow, 'id' | 'seq'>): MessageRow {
    const seq = Number((one<{ s: number }>(db, 'SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM messages WHERE channel_id = ?', m.channel_id))!.s);
    const row: MessageRow = { ...m, id: newId('msg'), seq };
    db.prepare(
      'INSERT INTO messages (id, channel_id, seq, author_kind, provider, text, request_id, run_id, attempt_id, simulated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(row.id, row.channel_id, row.seq, row.author_kind, row.provider, row.text, row.request_id, row.run_id, row.attempt_id, row.simulated, row.created_at);
    return row;
  },

  run: (db: Db, id: string) => one<RunRow>(db, 'SELECT * FROM runs WHERE id = ?', id),
  runByRequest: (db: Db, requestId: string) => one<RunRow>(db, 'SELECT * FROM runs WHERE request_id = ?', requestId),
  runs: (db: Db, channelId: string) => all<RunRow>(db, 'SELECT * FROM runs WHERE channel_id = ? ORDER BY created_at', channelId),
  activeRun: (db: Db) => one<RunRow>(db, "SELECT * FROM runs WHERE status IN ('running', 'paused', 'stopping')"),
  unreviewedInterrupted: (db: Db) => all<RunRow>(db, "SELECT * FROM runs WHERE status = 'interrupted' AND reviewed_at IS NULL ORDER BY created_at"),
  insertRun(db: Db, r: RunRow): void {
    db.prepare(
      `INSERT INTO runs (id, request_id, channel_id, mode, ask_provider, question_message_id, question, status, status_reason, pause_requested,
        attempt_limit, attempts_used, next_turn, turn_deadline_ms, run_deadline_at, created_at, ended_at, reviewed_at, execution)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(r.id, r.request_id, r.channel_id, r.mode, r.ask_provider, r.question_message_id, r.question, r.status, r.status_reason, r.pause_requested,
      r.attempt_limit, r.attempts_used, r.next_turn, r.turn_deadline_ms, r.run_deadline_at, r.created_at, r.ended_at, r.reviewed_at, r.execution);
  },
  /** Changes status only from one of the expected statuses; returns true when the row changed. */
  setRunStatus(db: Db, id: string, from: readonly RunStatus[], to: RunStatus, reason: string | null, now: string): boolean {
    const terminal = !ACTIVE_STATUSES.includes(to);
    const r = db.prepare(
      `UPDATE runs SET status = ?, status_reason = ?, ended_at = CASE WHEN ? THEN ? ELSE ended_at END, pause_requested = CASE WHEN ? = 'running' THEN 0 ELSE pause_requested END
       WHERE id = ? AND status IN (${from.map(() => '?').join(', ')})`,
    ).run(to, reason, terminal ? 1 : 0, now, to, id, ...from);
    return Number(r.changes) === 1;
  },

  context: (db: Db, runId: string) => all<ContextRow>(db, 'SELECT * FROM run_context WHERE run_id = ? ORDER BY position', runId),
  insertContext(db: Db, c: ContextRow): void {
    db.prepare('INSERT INTO run_context (run_id, position, message_id, author_kind, provider, text) VALUES (?, ?, ?, ?, ?, ?)').run(
      c.run_id, c.position, c.message_id, c.author_kind, c.provider, c.text);
  },

  attempt: (db: Db, id: string) => one<AttemptRow>(db, 'SELECT * FROM attempts WHERE id = ?', id),
  attempts: (db: Db, runId: string) => all<AttemptRow>(db, 'SELECT * FROM attempts WHERE run_id = ? ORDER BY attempt_no', runId),
  dispatchedAttempts: (db: Db) => all<AttemptRow>(db, "SELECT * FROM attempts WHERE status = 'dispatched'"),

  approval: (db: Db, id: string) => one<ApprovalRow>(db, 'SELECT * FROM live_approvals WHERE id = ?', id),
  openApproval: (db: Db, runId: string) => one<ApprovalRow>(db, "SELECT * FROM live_approvals WHERE run_id = ? AND state = 'open'", runId),
  insertApproval(db: Db, a: Pick<ApprovalRow, 'id' | 'run_id' | 'turn' | 'speaker' | 'role' | 'input_text' | 'input_sha256' | 'created_at' | 'expires_at' | 'automatic'>): void {
    db.prepare("INSERT INTO live_approvals (id, run_id, turn, speaker, role, input_text, input_sha256, state, created_at, expires_at, automatic) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)")
      .run(a.id, a.run_id, a.turn, a.speaker, a.role, a.input_text, a.input_sha256, a.created_at, a.expires_at, a.automatic);
  },
  /** Absent: this Council is approved turn by turn, and so is every Council from before 015A. */
  councilApproval: (db: Db, runId: string) => one<CouncilApprovalRow>(db, 'SELECT * FROM council_approvals WHERE run_id = ?', runId),
  openCouncilApprovals: (db: Db) => all<CouncilApprovalRow>(db, 'SELECT * FROM council_approvals WHERE ended_at IS NULL'),
  insertCouncilApproval(db: Db, a: Omit<CouncilApprovalRow, 'ended_at' | 'end_reason'>): void {
    db.prepare('INSERT INTO council_approvals (run_id, scope_text, scope_sha256, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(a.run_id, a.scope_text, a.scope_sha256, a.created_at, a.expires_at);
  },
  /** Ends it for good; true when it was still open. */
  endCouncilApproval(db: Db, runId: string, reason: string, now: string): boolean {
    return Number(db.prepare('UPDATE council_approvals SET ended_at = ?, end_reason = ? WHERE run_id = ? AND ended_at IS NULL').run(now, reason, runId).changes) === 1;
  },
  /** Withdraws the run's open approval, if any; it can never be used afterwards. Returns it. */
  voidApproval(db: Db, runId: string, reason: string, now: string): ApprovalRow | undefined {
    const open = store.openApproval(db, runId);
    if (open !== undefined) db.prepare("UPDATE live_approvals SET state = 'void', void_reason = ?, decided_at = ? WHERE id = ? AND state = 'open'").run(reason, now, open.id);
    return open;
  },

  events: (db: Db, runId: string) => all<EventRow>(db, 'SELECT * FROM run_events WHERE run_id = ? ORDER BY seq', runId),
  appendEvent(db: Db, runId: string, type: string, data: Record<string, unknown>, now: string): EventRow {
    const seq = Number((one<{ s: number }>(db, 'SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM run_events WHERE run_id = ?', runId))!.s);
    const row: EventRow = { run_id: runId, seq, at: now, type, data: JSON.stringify(data) };
    db.prepare('INSERT INTO run_events (run_id, seq, at, type, data) VALUES (?, ?, ?, ?, ?)').run(row.run_id, row.seq, row.at, row.type, row.data);
    return row;
  },
};

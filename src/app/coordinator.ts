/**
 * M1 conversation coordinator (Assignment 006A).
 *
 * Owns turn order, immutable input snapshots, deadlines, budgets,
 * cancellation and recovery (spec v0.3). Every change is a human command;
 * nothing runs while idle, and reading stored state never starts work.
 *
 * Run states:
 *   running   -> paused (pause requested or new human message, at a turn boundary)
 *   running   -> stopping (Stop while an attempt is dispatched) -> cancelled
 *   running   -> completed (every required turn produced an eligible reply)
 *   running   -> incomplete (a turn failed and the budget cannot cover the
 *                remaining required turns, run deadline, oversized input)
 *   paused    -> running (human resume) | cancelled (Stop)
 *   running | stopping -> interrupted (found active when the application starts;
 *                needs the human's acknowledgement before a new run)
 *
 * Attempt accounting: the attempt row and the budget charge are committed in
 * one transaction BEFORE the adapter is invoked. Every dispatched attempt
 * counts, including failures. No attempt is ever retried automatically. A
 * result is accepted only while its run is still running and its attempt is
 * still the dispatched one; anything later is recorded as rejected and never
 * becomes a message.
 */
import { createHash } from 'node:crypto';
import { type Db, transaction } from './db.ts';
import { parseCommand, CommandError, type Command } from './commands.ts';
import { buildTurnInput, DEFAULT_MAX_INPUT_CHARS, InputTooLargeError, type BuiltInput } from './context.ts';
import { decideEligibility, evidenceProblems, type IntegrityPolicy } from './integrity.ts';
import { planFor, ASK_ATTEMPT_LIMIT, COUNCIL_ATTEMPT_LIMIT, type PlannedTurn } from './plan.ts';
import { ATTEMPT_STAGES, type AttemptStageName, isProviderId, type OutboundTurn, PROVIDERS, PROVIDER_LABELS, type InvokeResult, type ProviderAdapter, type ProviderId } from './providers/contract.ts';
import { store, newId, type EventRow, type MessageRow, type RunExecution, type RunRow, type RunStatus } from './store.ts';

/** Spec v0.3 rule 6 defaults. */
export const DEFAULT_TURN_DEADLINE_MS = 120_000;
export const DEFAULT_RUN_DEADLINE_MS = 600_000;

/**
 * The live Ask of one provider (011A Claude, 012A Codex, 013A Grok). Absent: every live
 * command for it is refused. The coordinator keeps its own checks (Ask, one
 * attempt, approved text);
 * readiness and authorization belong to the option and to its adapter, which
 * checks everything again before a launch.
 */
export interface LiveOption {
  /** The real adapter: its own provider's id, simulated false. */
  adapter: ProviderAdapter;
  /** Name of the program that is started, for messages. */
  program: string;
  /** Whole operation: isolation checks before and after the provider's own deadline. */
  deadlineMs: number;
  sharedHistoryAllowed: boolean;
  /** The exact text this provider receives for a turn (013D). Pure; applied once, before the text is shown, hashed or sent. */
  outbound: (turn: OutboundTurn) => string;
  /** UTF-8 bytes the exact text may have. */
  maxInputBytes: number;
  /** Synchronous and passive: why a live start is refused right now, or null. */
  blocker: () => { code: string; message: string } | null;
}

/** Only these providers can ever be live. */
export type LiveOptions = Partial<Record<ProviderId, LiveOption>>;

export interface CoordinatorOptions {
  db: Db;
  /** Set only by the application when a live configuration exists (011A). */
  live?: LiveOptions;
  adapters: Readonly<Record<ProviderId, ProviderAdapter>>;
  turnDeadlineMs?: number;
  runDeadlineMs?: number;
  maxInputChars?: number;
  maxReplyChars?: number;
  now?: () => Date;
  /**
   * Called at the start of every coordinator transaction, inside it (Assignment 007A, A-039-02).
   * The application passes InstanceLease.assertHeld so that an instance that lost the database
   * lease never writes again, restart recovery included. Throwing aborts the transaction.
   */
  instanceGuard?: () => void;
  /**
   * Receives an error thrown by background work (the run loop or a settlement recorded after Stop or a
   * deadline), for example instance_lost once another instance took the lease (007A). Without it the
   * error stays an unhandled rejection, as in M1.
   */
  onBackgroundError?: (e: unknown) => void;
}

/** What a discussion would share, computed by the same rules as start-run without starting anything (007A). */
export type StartPreview =
  | {
      ok: true;
      mode: 'ask' | 'council';
      execution: RunExecution;
      /** SHA-256 of firstTurnInput; a live start must name it (011A). */
      inputSha256: string;
      provider: ProviderId | null;
      attemptLimit: number;
      /** Reasons a start would be refused right now (the preview itself is still shown). */
      blockers: { code: string; message: string; runId?: string }[];
      context: { messageId: string; seq: number; author: 'human' | ProviderId; text: string }[];
      question: string;
      plan: { turn: number; speaker: ProviderId; role: string; sees: number[]; instruction: string }[];
      /** The exact text the first speaker would receive (turn 1; first-round Council turns receive the same shared content). */
      firstTurnInput: string;
      sharedChars: number;
      maxInputChars: number;
      omittedHistory: number;
      tooLarge: string | null;
    }
  | { ok: false; code: string; message: string };

export type CommandResult =
  | { ok: true; channelId?: string; messageId?: string; runId?: string; note?: string }
  | { ok: false; code: string; message: string; runId?: string };

export interface RunEvent {
  runId: string;
  seq: number;
  at: string;
  type: string;
  data: Record<string, unknown>;
}

interface ActiveAttempt {
  runId: string;
  attemptId: string;
  controller: AbortController;
  abortReason: 'stop' | 'deadline' | null;
}

type Settlement = { kind: 'result'; result: InvokeResult } | { kind: 'error'; message: string } | { kind: 'aborted' };

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

export class Coordinator {
  readonly db: Db;
  private readonly adapters: Readonly<Record<ProviderId, ProviderAdapter>>;
  private readonly turnDeadlineMs: number;
  private readonly runDeadlineMs: number;
  private readonly maxInputChars: number | undefined;
  private readonly maxReplyChars: number | undefined;
  private readonly now: () => Date;
  private readonly live: LiveOptions;
  private readonly instanceGuard: (() => void) | undefined;
  private readonly onBackgroundError: ((e: unknown) => void) | undefined;
  private readonly listeners = new Set<(e: RunEvent) => void>();
  private pendingEmit: RunEvent[] = [];
  private active: ActiveAttempt | null = null;
  /** Attempts whose adapter has not settled yet (for example after Stop). They block new launches. */
  private readonly unsettled = new Map<string, Promise<unknown>>();
  private readonly drives = new Map<string, Promise<void>>();

  constructor(opts: CoordinatorOptions) {
    for (const p of PROVIDERS) {
      const a = opts.adapters[p];
      if (a === undefined || a.id !== p) throw new Error(`adapter for ${p} is missing or mislabelled`);
      // A real provider can never stand in for a simulated one; it is accepted only as `live`.
      if (a.simulated !== true) throw new Error(`adapter ${p} is not simulated; M1 runs simulated adapters only`);
    }
    for (const [id, o] of Object.entries(opts.live ?? {})) if (!isProviderId(id) || o.adapter.id !== id || o.adapter.simulated !== false) throw new Error('a live adapter must be the real adapter of its own provider');
    this.live = { ...opts.live };
    this.db = opts.db;
    this.adapters = opts.adapters;
    this.turnDeadlineMs = opts.turnDeadlineMs ?? DEFAULT_TURN_DEADLINE_MS;
    this.runDeadlineMs = opts.runDeadlineMs ?? DEFAULT_RUN_DEADLINE_MS;
    this.maxInputChars = opts.maxInputChars;
    this.maxReplyChars = opts.maxReplyChars;
    this.now = opts.now ?? (() => new Date());
    this.instanceGuard = opts.instanceGuard;
    this.onBackgroundError = opts.onBackgroundError;
    this.recoverAfterRestart();
  }

  onEvent(fn: (e: RunEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Resolves when the run's coordinator loop has nothing more to do (it may be paused or ended). */
  async settled(runId: string): Promise<RunRow> {
    await this.drives.get(runId);
    return store.run(this.db, runId)!;
  }

  /** Resolves when every adapter call this coordinator started has settled (including late ones). */
  async quiesce(): Promise<void> {
    while (this.unsettled.size > 0 || this.drives.size > 0) await Promise.allSettled([...this.unsettled.values(), ...this.drives.values()]);
  }

  hasUnresolvedWork(): boolean {
    return this.unsettled.size > 0;
  }

  // ---------------------------------------------------------------- commands

  /** The single entry point for every state change. Never throws for a bad command. */
  execute(input: unknown): CommandResult {
    let cmd: Command;
    try {
      cmd = parseCommand(input);
    } catch (e) {
      if (e instanceof CommandError) return { ok: false, code: e.code, message: e.message };
      throw e;
    }
    try {
      switch (cmd.kind) {
        case 'create-channel':
          return this.createChannel(cmd.name);
        case 'rename-channel':
          return this.renameChannel(cmd.channelId, cmd.name);
        case 'delete-channel':
          return this.deleteChannel(cmd.channelId, cmd.confirmName);
        case 'post-message':
          return this.postMessage(cmd);
        case 'start-run':
          return this.startRun(cmd);
        case 'stop-run':
          return this.stopRun(cmd.runId);
        case 'pause-run':
          return this.pauseRun(cmd.runId);
        case 'resume-run':
          return this.resumeRun(cmd.runId);
        case 'acknowledge-interrupted':
          return this.acknowledgeInterrupted(cmd.runId);
      }
    } catch (e) {
      if (e instanceof CommandError) return { ok: false, code: e.code, message: e.message };
      const msg = e instanceof Error ? e.message : String(e);
      // Database constraints are the last line of defence (one active run, unique request IDs...).
      if (/UNIQUE constraint failed: index 'runs_one_active'/.test(msg)) return { ok: false, code: 'run_active', message: 'another discussion run is active' };
      if (/UNIQUE constraint failed: (runs\.request_id|messages\.request_id)/.test(msg)) return { ok: false, code: 'duplicate_request', message: 'this request was already submitted' };
      if (/UNIQUE constraint failed: channels\.name/.test(msg)) return { ok: false, code: 'channel_exists', message: 'a channel with this name already exists' };
      if (typeof (e as { code?: unknown }).code === 'string' && (e as { code: string }).code === 'instance_lost') return { ok: false, code: 'instance_lost', message: msg };
      return { ok: false, code: 'rejected', message: msg };
    }
  }

  private createChannel(name: string): CommandResult {
    if (store.channelByName(this.db, name) !== undefined) return { ok: false, code: 'channel_exists', message: `channel "${name}" already exists` };
    const ch = this.tx(() => store.insertChannel(this.db, name, this.iso()));
    return { ok: true, channelId: ch.id };
  }

  private renameChannel(channelId: string, name: string): CommandResult {
    const ch = store.channel(this.db, channelId);
    if (ch === undefined) return { ok: false, code: 'unknown_channel', message: 'unknown channel' };
    if (ch.name === name) return { ok: true, channelId, note: 'name unchanged' };
    const other = store.channelByName(this.db, name);
    if (other !== undefined) return { ok: false, code: 'channel_exists', message: `channel "${name}" already exists` };
    this.tx(() => {
      this.db.prepare('UPDATE channels SET name = ? WHERE id = ?').run(name, channelId);
    });
    return { ok: true, channelId };
  }

  /**
   * Removes a channel and everything recorded in it from the local database (007A). Refused while one
   * of its runs is active or while an adapter call of one of its runs has not settled. Deleting local
   * history does not remove copies a provider may keep.
   */
  private deleteChannel(channelId: string, confirmName: string): CommandResult {
    const ch = store.channel(this.db, channelId);
    if (ch === undefined) return { ok: false, code: 'unknown_channel', message: 'unknown channel' };
    if (confirmName !== ch.name) return { ok: false, code: 'confirmation_mismatch', message: 'type the channel name exactly to confirm deletion' };
    const runs = store.runs(this.db, channelId);
    const active = runs.find((r) => (['running', 'paused', 'stopping'] as RunStatus[]).includes(r.status));
    if (active !== undefined) return { ok: false, code: 'run_active', message: 'this channel has an active discussion; stop it before deleting the channel', runId: active.id };
    // A-040-02: an interrupted discussion must be reviewed (acknowledge-interrupted) before its history can go.
    const unreviewed = runs.find((r) => r.status === 'interrupted' && r.reviewed_at === null);
    if (unreviewed !== undefined) return { ok: false, code: 'review_required', message: 'this channel has an interrupted discussion that has not been reviewed; review it before deleting the channel', runId: unreviewed.id };
    const runIds = new Set(runs.map((r) => r.id));
    for (const attemptId of this.unsettled.keys()) {
      const a = store.attempt(this.db, attemptId);
      if (a !== undefined && runIds.has(a.run_id)) return { ok: false, code: 'blocked_unresolved_work', message: 'provider work in this channel has not settled yet; try again when it has', runId: a.run_id };
    }
    this.tx(() => {
      this.db.prepare('INSERT INTO channel_deletions (channel_id) VALUES (?)').run(channelId);
      const inChannel = 'SELECT id FROM runs WHERE channel_id = ?';
      this.db.prepare(`DELETE FROM run_events WHERE run_id IN (${inChannel})`).run(channelId);
      this.db.prepare(`DELETE FROM run_context WHERE run_id IN (${inChannel})`).run(channelId);
      this.db.prepare(`DELETE FROM attempts WHERE run_id IN (${inChannel})`).run(channelId);
      this.db.prepare('DELETE FROM messages WHERE channel_id = ?').run(channelId);
      this.db.prepare('DELETE FROM runs WHERE channel_id = ?').run(channelId);
      this.db.prepare('DELETE FROM channels WHERE id = ?').run(channelId);
      this.db.prepare('DELETE FROM channel_deletions WHERE channel_id = ?').run(channelId);
    });
    return { ok: true, channelId };
  }

  /**
   * Read-only preview of a start-run (007A): validates the same fields, applies the same context rules
   * and reports the same blockers, and renders the first turn's exact input. Never starts anything.
   */
  previewStart(input: unknown): StartPreview {
    let cmd: Command;
    try {
      const o = (typeof input === 'object' && input !== null && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
      const allowed = ['channelId', 'mode', 'provider', 'question', 'contextMessageIds', 'execution'];
      for (const k of Object.keys(o)) if (!allowed.includes(k)) throw new CommandError('invalid_command', `unexpected field "${k}"`);
      cmd = parseCommand({ ...o, kind: 'start-run', actor: 'human', requestId: 'preview-only', ...(o.execution === 'live' ? { confirmedInputSha256: '0'.repeat(64) } : {}) });
    } catch (e) {
      if (e instanceof CommandError) return { ok: false, code: e.code, message: e.message };
      throw e;
    }
    if (cmd.kind !== 'start-run') return { ok: false, code: 'invalid_command', message: 'not a start-run' };
    if (store.channel(this.db, cmd.channelId) === undefined) return { ok: false, code: 'unknown_channel', message: 'unknown channel' };
    const blockers: { code: string; message: string; runId?: string }[] = [];
    const active = store.activeRun(this.db);
    if (active !== undefined) blockers.push({ code: 'run_active', message: 'another discussion run is active', runId: active.id });
    if (this.unsettled.size > 0) blockers.push({ code: 'blocked_unresolved_work', message: 'earlier provider work has not settled; no new launch until it does' });
    const unreviewed = store.unreviewedInterrupted(this.db);
    if (unreviewed.length > 0) blockers.push({ code: 'review_required', message: 'an interrupted run needs review before a new run', runId: unreviewed[0]!.id });
    const context = [];
    for (const id of cmd.contextMessageIds) {
      const m = store.message(this.db, id);
      if (m === undefined || m.channel_id !== cmd.channelId) return { ok: false, code: 'invalid_context', message: 'every selected message must exist in this channel' };
      context.push(m);
    }
    context.sort((a, b) => a.seq - b.seq);
    if (cmd.execution === 'live') {
      const refused = this.liveProblem(cmd.provider, context.length);
      if (refused !== null) blockers.push(refused);
    }
    const plan = planFor(cmd.mode, cmd.mode === 'ask' ? cmd.provider! : null);
    const maxInputChars = this.maxInputChars ?? DEFAULT_MAX_INPUT_CHARS;
    let firstTurnInput = '';
    let sharedChars = 0;
    let omittedHistory = 0;
    let tooLarge: string | null = null;
    try {
      const built = this.firstInput(cmd, context);
      firstTurnInput = built.prompt;
      sharedChars = built.items.reduce((n, i) => n + i.text.length, 0);
      omittedHistory = built.omittedHistory;
    } catch (e) {
      if (!(e instanceof InputTooLargeError)) throw e;
      tooLarge = e.message;
      blockers.push({ code: 'input_too_large', message: e.message });
    }
    return {
      ok: true, mode: cmd.mode, execution: cmd.execution, inputSha256: sha256(firstTurnInput), provider: cmd.mode === 'ask' ? cmd.provider! : null,
      attemptLimit: cmd.mode === 'ask' ? ASK_ATTEMPT_LIMIT : COUNCIL_ATTEMPT_LIMIT, blockers,
      context: context.map((m) => ({ messageId: m.id, seq: m.seq, author: m.author_kind === 'human' ? ('human' as const) : m.provider!, text: m.text })),
      question: cmd.question,
      plan: plan.map((p) => ({ turn: p.turn, speaker: p.speaker, role: p.role, sees: [...p.sees], instruction: p.instruction })),
      firstTurnInput, sharedChars, maxInputChars, omittedHistory, tooLarge,
    };
  }

  /**
   * The exact text one turn sends. For a live turn the provider's own form is applied here and nowhere
   * else, so the preview, the approved SHA-256 and the dispatch always use the same text (013D).
   */
  private exactInput(execution: RunExecution, planned: PlannedTurn, params: Parameters<typeof buildTurnInput>[0]): BuiltInput {
    const built = buildTurnInput(params);
    const live = execution === 'live' ? this.liveOf(planned.speaker) : undefined;
    if (live === undefined) return built;
    const prompt = live.outbound({ text: built.prompt, instruction: planned.instruction, items: built.items, omittedHistory: built.omittedHistory });
    const maxChars = params.maxChars ?? DEFAULT_MAX_INPUT_CHARS;
    if (prompt !== built.prompt && prompt.length > maxChars) throw new InputTooLargeError(`the complete text with Boardroom's instructions exceeds ${maxChars} characters`);
    if (Buffer.byteLength(prompt, 'utf8') > live.maxInputBytes) throw new InputTooLargeError(`the complete text exceeds ${live.maxInputBytes} bytes`);
    return { ...built, prompt };
  }

  /** The first turn's exact input for a start that has not happened yet. */
  private firstInput(cmd: Extract<Command, { kind: 'start-run' }>, context: readonly MessageRow[]): BuiltInput {
    const plan = planFor(cmd.mode, cmd.mode === 'ask' ? cmd.provider! : null);
    return this.exactInput(cmd.execution, plan[0]!, {
      runId: 'preview', mode: cmd.mode, planned: plan[0]!, totalTurns: plan.length,
      frozen: context.map((m) => ({ messageId: m.id, author: m.author_kind === 'human' ? ('human' as const) : m.provider!, text: m.text })),
      question: { messageId: 'preview-question', text: cmd.question }, eligible: [], maxChars: this.maxInputChars ?? DEFAULT_MAX_INPUT_CHARS,
    });
  }

  /** Why a live start is refused now (011A), or null. Passive: it never checks or starts anything outside this process. */
  private liveProblem(provider: ProviderId | undefined, sharedMessages: number): { code: string; message: string } | null {
    const live = this.liveOf(provider);
    if (live === undefined) return { code: 'live_unavailable', message: 'live mode is not configured for this start of Boardroom' };
    if (sharedMessages > 0 && !live.sharedHistoryAllowed) return { code: 'live_no_history', message: 'the first live Ask shares no earlier messages; remove the shared context' };
    return live.blocker();
  }

  /** Never another provider's option: a provider without its own is not live. */
  private liveOf(provider: ProviderId | null | undefined): LiveOption | undefined {
    return isProviderId(provider) ? this.live[provider] : undefined;
  }

  /** Attempt IDs whose adapter call has not settled (read-only view for the interface). */
  unsettledAttemptIds(): string[] {
    return [...this.unsettled.keys()];
  }

  private postMessage(cmd: Extract<Command, { kind: 'post-message' }>): CommandResult {
    const dup = store.messageByRequest(this.db, cmd.requestId);
    if (dup !== undefined) return { ok: false, code: 'duplicate_request', message: 'this message was already posted', };
    if (store.channel(this.db, cmd.channelId) === undefined) return { ok: false, code: 'unknown_channel', message: 'unknown channel' };
    let note: string | undefined;
    const msg = this.tx(() => {
      const m = store.insertMessage(this.db, { channel_id: cmd.channelId, author_kind: 'human', provider: null, text: cmd.text, request_id: cmd.requestId, run_id: null, attempt_id: null, simulated: 0, created_at: this.iso() });
      // Spec v0.3: a new human message during a run pauses further turns and offers a fresh run.
      const run = store.activeRun(this.db);
      if (run !== undefined && run.channel_id === cmd.channelId && run.status === 'running' && run.pause_requested === 0) {
        this.db.prepare("UPDATE runs SET pause_requested = 1 WHERE id = ? AND status = 'running'").run(run.id);
        this.event(run.id, 'pause_requested', { by: 'new-human-message', messageId: m.id });
        note = 'The active discussion will pause after the current turn. Start a fresh run to include this message.';
      }
      return m;
    });
    return note === undefined ? { ok: true, messageId: msg.id } : { ok: true, messageId: msg.id, note };
  }

  private startRun(cmd: Extract<Command, { kind: 'start-run' }>): CommandResult {
    const dup = store.runByRequest(this.db, cmd.requestId);
    if (dup !== undefined) return { ok: false, code: 'duplicate_request', message: 'this request already started a run; no second run was started', runId: dup.id };
    if (store.channel(this.db, cmd.channelId) === undefined) return { ok: false, code: 'unknown_channel', message: 'unknown channel' };
    const active = store.activeRun(this.db);
    if (active !== undefined) return { ok: false, code: 'run_active', message: 'another discussion run is active', runId: active.id };
    if (this.unsettled.size > 0) return { ok: false, code: 'blocked_unresolved_work', message: 'earlier provider work has not settled; no new launch until it does' };
    const unreviewed = store.unreviewedInterrupted(this.db);
    if (unreviewed.length > 0) return { ok: false, code: 'review_required', message: 'an interrupted run needs review before a new run', runId: unreviewed[0]!.id };

    const context = cmd.contextMessageIds.map((id) => {
      const m = store.message(this.db, id);
      if (m === undefined || m.channel_id !== cmd.channelId) throw new CommandError('invalid_context', 'every selected message must exist in this channel');
      return m;
    });
    context.sort((a, b) => a.seq - b.seq);

    const isLive = cmd.execution === 'live';
    if (isLive) {
      const refused = this.liveProblem(cmd.provider, context.length);
      if (refused !== null) return { ok: false, ...refused };
      let prompt: string;
      try {
        prompt = this.firstInput(cmd, context).prompt;
      } catch (e) {
        if (e instanceof InputTooLargeError) return { ok: false, code: 'input_too_large', message: e.message };
        throw e;
      }
      if (sha256(prompt) !== cmd.confirmedInputSha256) return { ok: false, code: 'confirmation_mismatch', message: 'the text to send is not the text you approved; review the preview again' };
    }
    const turnDeadlineMs = isLive ? this.liveOf(cmd.provider)!.deadlineMs : this.turnDeadlineMs;
    const runDeadlineMs = isLive ? this.liveOf(cmd.provider)!.deadlineMs : this.runDeadlineMs;
    const now = this.now();
    const runId = newId('run');
    this.tx(() => {
      const q = store.insertMessage(this.db, { channel_id: cmd.channelId, author_kind: 'human', provider: null, text: cmd.question, request_id: `${cmd.requestId}:question`, run_id: null, attempt_id: null, simulated: 0, created_at: now.toISOString() });
      store.insertRun(this.db, {
        id: runId, request_id: cmd.requestId, channel_id: cmd.channelId, mode: cmd.mode, ask_provider: cmd.mode === 'ask' ? cmd.provider! : null,
        question_message_id: q.id, question: cmd.question, status: 'running', status_reason: null, pause_requested: 0,
        attempt_limit: cmd.mode === 'ask' ? ASK_ATTEMPT_LIMIT : COUNCIL_ATTEMPT_LIMIT, attempts_used: 0, next_turn: 1,
        turn_deadline_ms: turnDeadlineMs, run_deadline_at: new Date(now.getTime() + runDeadlineMs).toISOString(),
        created_at: now.toISOString(), ended_at: null, reviewed_at: null, execution: cmd.execution,
      });
      context.forEach((m, i) => store.insertContext(this.db, { run_id: runId, position: i + 1, message_id: m.id, author_kind: m.author_kind, provider: m.provider, text: m.text }));
      this.event(runId, 'run_started', {
        mode: cmd.mode, execution: cmd.execution, provider: cmd.mode === 'ask' ? cmd.provider : null, questionMessageId: q.id,
        ...(isLive ? { confirmedInputSha256: cmd.confirmedInputSha256 } : {}),
        contextMessageIds: context.map((m) => m.id), attemptLimit: cmd.mode === 'ask' ? ASK_ATTEMPT_LIMIT : COUNCIL_ATTEMPT_LIMIT,
      });
    });
    this.launch(runId);
    return { ok: true, runId };
  }

  private stopRun(runId: string): CommandResult {
    const run = store.run(this.db, runId);
    if (run === undefined) return { ok: false, code: 'unknown_run', message: 'unknown run' };
    if (run.status === 'paused') {
      this.tx(() => {
        store.setRunStatus(this.db, runId, ['paused'], 'cancelled', 'stopped by Eric while paused', this.iso());
        this.event(runId, 'run_cancelled', { while: 'paused' });
      });
      return { ok: true, runId };
    }
    if (run.status !== 'running') return { ok: false, code: 'not_active', message: `run is ${run.status}`, runId };
    this.tx(() => {
      store.setRunStatus(this.db, runId, ['running'], 'stopping', 'stop requested by Eric', this.iso());
      this.event(runId, 'stop_requested', {});
    });
    if (this.active !== null && this.active.runId === runId && !this.active.controller.signal.aborted) {
      this.active.abortReason = 'stop';
      this.active.controller.abort();
    } else {
      // No attempt in flight here: the loop (or this call) ends the run at the next check.
      this.finishStopping(runId);
    }
    return { ok: true, runId };
  }

  private pauseRun(runId: string): CommandResult {
    const run = store.run(this.db, runId);
    if (run === undefined) return { ok: false, code: 'unknown_run', message: 'unknown run' };
    if (run.status !== 'running') return { ok: false, code: 'not_running', message: `run is ${run.status}`, runId };
    if (run.pause_requested === 1) return { ok: true, runId, note: 'pause already requested' };
    this.tx(() => {
      this.db.prepare("UPDATE runs SET pause_requested = 1 WHERE id = ? AND status = 'running'").run(runId);
      this.event(runId, 'pause_requested', { by: 'eric' });
    });
    if (this.active === null || this.active.runId !== runId) this.launch(runId);
    return { ok: true, runId, note: 'no further turn will be dispatched; the current turn finishes first' };
  }

  private resumeRun(runId: string): CommandResult {
    const run = store.run(this.db, runId);
    if (run === undefined) return { ok: false, code: 'unknown_run', message: 'unknown run' };
    if (run.status !== 'paused') return { ok: false, code: 'not_paused', message: `run is ${run.status}`, runId };
    if (this.unsettled.size > 0) return { ok: false, code: 'blocked_unresolved_work', message: 'earlier provider work has not settled', runId };
    this.tx(() => {
      store.setRunStatus(this.db, runId, ['paused'], 'running', null, this.iso());
      this.event(runId, 'run_resumed', { by: 'eric' });
    });
    this.launch(runId);
    return { ok: true, runId };
  }

  private acknowledgeInterrupted(runId: string): CommandResult {
    const run = store.run(this.db, runId);
    if (run === undefined) return { ok: false, code: 'unknown_run', message: 'unknown run' };
    if (run.status !== 'interrupted' || run.reviewed_at !== null) return { ok: false, code: 'not_interrupted', message: 'run is not an unreviewed interrupted run', runId };
    this.tx(() => {
      this.db.prepare('UPDATE runs SET reviewed_at = ? WHERE id = ?').run(this.iso(), runId);
      this.event(runId, 'interruption_acknowledged', {});
    });
    return { ok: true, runId };
  }

  // ---------------------------------------------------------------- execution

  private launch(runId: string): void {
    if (this.drives.has(runId)) return;
    const p = this.background(this.drive(runId)).finally(() => this.drives.delete(runId));
    this.drives.set(runId, p);
  }

  private async drive(runId: string): Promise<void> {
    for (;;) {
      const run = store.run(this.db, runId);
      if (run === undefined) return;
      if (run.status === 'stopping') return this.finishStopping(runId);
      if (run.status !== 'running') return;
      const plan = planFor(run.mode, run.ask_provider);
      if (run.pause_requested === 1) {
        this.tx(() => {
          store.setRunStatus(this.db, runId, ['running'], 'paused', 'paused before the next turn', this.iso());
          this.event(runId, 'run_paused', { nextTurn: run.next_turn });
        });
        return;
      }
      if (run.next_turn > plan.length) {
        this.tx(() => {
          store.setRunStatus(this.db, runId, ['running'], 'completed', `all ${plan.length} required turn(s) produced eligible replies`, this.iso());
          this.event(runId, 'run_completed', { turns: plan.length, attemptsUsed: run.attempts_used });
        });
        return;
      }
      const remainingTurns = plan.length - run.next_turn + 1;
      const remainingBudget = run.attempt_limit - run.attempts_used;
      if (remainingBudget < remainingTurns) return this.endIncomplete(runId, `attempt budget (${remainingBudget} left) cannot cover the ${remainingTurns} remaining required turn(s)`);
      if (run.execution === 'live' && this.liveOf(run.ask_provider) === undefined) return this.endIncomplete(runId, 'live mode is no longer configured');
      const nowMs = this.now().getTime();
      const runDeadline = Date.parse(run.run_deadline_at);
      if (nowMs >= runDeadline) return this.endIncomplete(runId, 'run deadline reached');
      const planned = plan[run.next_turn - 1]!;
      let input: BuiltInput;
      try {
        input = this.buildInput(run, planned, plan.length);
      } catch (e) {
        if (e instanceof InputTooLargeError) return this.endIncomplete(runId, e.message);
        throw e;
      }
      const deadlineMs = Math.max(1, Math.min(run.turn_deadline_ms, runDeadline - nowMs));
      const attemptId = this.reserveAttempt(run, planned, input, deadlineMs);
      if (attemptId === null) continue; // status changed in between; re-evaluate
      await this.dispatch(run, planned, attemptId, input, deadlineMs);
    }
  }

  private buildInput(run: RunRow, planned: PlannedTurn, totalTurns: number): BuiltInput {
    const frozen = store.context(this.db, run.id).map((c) => ({ messageId: c.message_id, author: c.author_kind === 'human' ? ('human' as const) : c.provider!, text: c.text }));
    // Only eligible replies of THIS run can feed later turns; withheld replies never do.
    const eligible = store.attempts(this.db, run.id).filter((a) => a.eligible === 1).map((a) => ({ turn: a.turn, attemptId: a.id, speaker: a.speaker, role: a.role, text: a.reply_text! }));
    return this.exactInput(run.execution, planned, {
      runId: run.id, mode: run.mode, planned, totalTurns, frozen, question: { messageId: run.question_message_id, text: run.question }, eligible,
      ...(this.maxInputChars !== undefined ? { maxChars: this.maxInputChars } : {}),
    });
  }

  /** Commits the attempt and charges the budget before anything is dispatched. */
  private reserveAttempt(run: RunRow, planned: PlannedTurn, input: BuiltInput, deadlineMs: number): string | null {
    const id = newId('att');
    const now = this.now();
    return this.tx(() => {
      const r = this.db.prepare("UPDATE runs SET attempts_used = attempts_used + 1 WHERE id = ? AND status = 'running' AND pause_requested = 0 AND attempts_used = ? AND next_turn = ?").run(run.id, run.attempts_used, planned.turn);
      if (Number(r.changes) !== 1) return null;
      this.db.prepare(
        `INSERT INTO attempts (id, run_id, attempt_no, turn, speaker, role, status, input_sha256, input_sources, input_chars, dispatched_at, deadline_at)
         VALUES (?, ?, ?, ?, ?, ?, 'dispatched', ?, ?, ?, ?, ?)`,
      ).run(id, run.id, run.attempts_used + 1, planned.turn, planned.speaker, planned.role, input.contentSha256,
        JSON.stringify(input.items.map((i) => ({ kind: i.kind, sourceId: i.sourceId }))), input.prompt.length, now.toISOString(), new Date(now.getTime() + deadlineMs).toISOString());
      this.event(run.id, 'attempt_dispatched', {
        attemptId: id, attemptNo: run.attempts_used + 1, turn: planned.turn, speaker: planned.speaker, role: planned.role,
        inputSha256: input.contentSha256, omittedHistory: input.omittedHistory, deadlineMs, attemptsRemaining: run.attempt_limit - run.attempts_used - 1,
      });
      return id;
    });
  }

  private async dispatch(run: RunRow, planned: PlannedTurn, attemptId: string, input: BuiltInput, deadlineMs: number): Promise<void> {
    const controller = new AbortController();
    const active: ActiveAttempt = { runId: run.id, attemptId, controller, abortReason: null };
    this.active = active;
    const timer = setTimeout(() => {
      if (!controller.signal.aborted) {
        active.abortReason = 'deadline';
        controller.abort();
      }
    }, deadlineMs);
    let decided = false;
    const adapter = run.execution === 'live' ? this.liveOf(planned.speaker)!.adapter : this.adapters[planned.speaker];
    const call: Promise<Settlement> = (async () => adapter.invoke({
      attemptId, runId: run.id, mode: run.mode, turn: planned.turn, role: planned.role, prompt: input.prompt, items: input.items, deadlineMs, signal: controller.signal,
      ...(run.execution === 'live' ? { onStage: (stage: AttemptStageName) => this.recordStage(run.id, attemptId, stage) } : {}),
    }))().then((result): Settlement => ({ kind: 'result', result }), (e: unknown): Settlement => ({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
    const tracked = this.background(call.then((s) => {
      this.unsettled.delete(attemptId);
      if (decided) this.recordAfterDecision(run.id, attemptId, s);
    }));
    this.unsettled.set(attemptId, tracked);
    const aborted = new Promise<Settlement>((resolve) => {
      if (controller.signal.aborted) resolve({ kind: 'aborted' });
      controller.signal.addEventListener('abort', () => resolve({ kind: 'aborted' }), { once: true });
    });
    const first = await Promise.race([call, aborted]);
    clearTimeout(timer);
    decided = true;
    if (this.active === active) this.active = null;
    this.settleAttempt(run, planned, attemptId, first, active.abortReason);
  }

  /** A real step of a live attempt (013C). It changes no state, and a failure to record it never reaches the adapter. */
  private recordStage(runId: string, attemptId: string, stage: AttemptStageName): void {
    if (!ATTEMPT_STAGES.includes(stage) || store.attempt(this.db, attemptId)?.adapter_settled !== 0) return;
    try {
      this.tx(() => this.event(runId, 'attempt_stage', { attemptId, stage }));
    } catch (e) {
      this.onBackgroundError?.(e);
    }
  }

  private settleAttempt(run: RunRow, planned: PlannedTurn, attemptId: string, s: Settlement, abortReason: 'stop' | 'deadline' | null): void {
    const now = this.iso();
    const adapterDone = s.kind !== 'aborted' ? 1 : 0;
    const policy: IntegrityPolicy = run.execution === 'live' ? 'process' : 'simulated';
    this.tx(() => {
      const current = store.run(this.db, run.id)!;
      this.recordEvidence(run, attemptId, s);
      let outcome: string;
      let reply: string | null = null;
      let model: string | null = null;
      let integrity: string | null = null;
      let reasons: string[] = [];
      let eligible = false;
      const expired = s.kind === 'aborted' ? null : this.deadlinePassed(attemptId, current);
      if (s.kind === 'aborted') {
        outcome = abortReason === 'deadline' ? 'timed_out' : 'cancelled';
        const runDeadlinePassed = this.now().getTime() >= Date.parse(current.run_deadline_at);
        reasons = [abortReason === 'deadline' ? (runDeadlinePassed ? 'run deadline reached' : 'turn deadline reached') : 'stopped by Eric'];
      } else if (current.status !== 'running') {
        // Stop was recorded before this result was settled: the result is discarded, never stored as a reply.
        outcome = 'cancelled';
        reasons = ['result arrived after Stop; discarded'];
      } else if (expired !== null) {
        // A-039-01: the absolute deadlines are checked here, independently of whether the timeout callback
        // has run yet. A result (or error) settling after its deadline is timed out; its output is discarded.
        outcome = 'timed_out';
        reasons = [`result arrived after the ${expired}; discarded`];
      } else if (s.kind === 'error') {
        outcome = 'unknown_failure';
        reasons = ['adapter error'];
      } else {
        const r = s.result;
        const d = decideEligibility({ result: r, expected: { attemptId, runId: run.id }, policy, ...(this.maxReplyChars !== undefined ? { maxReplyChars: this.maxReplyChars } : {}) });
        eligible = d.eligible;
        // The adapter's sentence already says how a live attempt ended.
        reasons = r.note === undefined || eligible ? d.reasons : [r.note, ...d.reasons.filter((x) => r.evidence === undefined || (x !== `outcome ${r.outcome}` && x !== 'empty reply'))];
        reply = typeof r.replyText === 'string' && r.replyText.length > 0 ? r.replyText : null;
        model = typeof r.reportedModel === 'string' ? r.reportedModel : null;
        integrity = JSON.stringify(r.integrity ?? null);
        if (r.outcome !== 'success') outcome = r.outcome;
        else if (eligible) outcome = 'success';
        else if (evidenceProblems(r.integrity, policy).length > 0 || r.attemptId !== attemptId || r.runId !== run.id) outcome = 'integrity_failed';
        else outcome = 'invalid_response';
      }
      const lateAt = s.kind === 'result' && s.result.outcome === 'success' && outcome === 'timed_out' && abortReason === null ? now : null;
      const changed = this.db.prepare(
        `UPDATE attempts SET status = 'settled', outcome = ?, reply_text = ?, reported_model = ?, eligible = ?, ineligible_reason = ?, integrity_json = ?, adapter_settled = ?, settled_at = ?
         WHERE id = ? AND status = 'dispatched'`,
      ).run(outcome, reply, model, eligible ? 1 : 0, eligible ? null : reasons.join('; '), integrity, adapterDone, now, attemptId);
      if (Number(changed.changes) === 1 && lateAt !== null) {
        this.db.prepare('UPDATE attempts SET late_result_at = ? WHERE id = ?').run(lateAt, attemptId);
        this.event(run.id, 'late_result_rejected', { attemptId, outcome: 'success', reason: reasons[0] });
      }
      if (Number(changed.changes) !== 1) {
        // Already settled elsewhere (for example marked interrupted by a restart): this result is stale and ignored.
        this.db.prepare('UPDATE attempts SET adapter_settled = 1, late_result_at = CASE WHEN ? THEN ? ELSE late_result_at END WHERE id = ?').run(s.kind === 'result' && s.result.outcome === 'success' ? 1 : 0, now, attemptId);
        this.event(run.id, 'stale_result_ignored', { attemptId, outcome: s.kind === 'result' ? s.result.outcome : s.kind });
        return;
      }

      if (eligible) {
        const m = store.insertMessage(this.db, { channel_id: run.channel_id, author_kind: 'agent', provider: planned.speaker, text: reply!, request_id: null, run_id: run.id, attempt_id: attemptId, simulated: run.execution === 'live' ? 0 : 1, created_at: now });
        this.db.prepare('UPDATE runs SET next_turn = next_turn + 1 WHERE id = ? AND next_turn = ?').run(run.id, planned.turn);
        this.event(run.id, 'turn_completed', { attemptId, turn: planned.turn, speaker: planned.speaker, role: planned.role, messageId: m.id, simulated: run.execution !== 'live' });
        return;
      }
      this.event(run.id, 'attempt_failed', { attemptId, turn: planned.turn, speaker: planned.speaker, outcome, reasons, adapterSettled: adapterDone === 1 });
      if (current.status === 'stopping' || abortReason === 'stop') {
        const pending = adapterDone === 0 ? `; ${run.execution === 'live' ? (this.liveOf(planned.speaker)?.program ?? 'the provider') : 'the simulated adapter'} has not settled yet and blocks new launches until it does` : '';
        if (store.setRunStatus(this.db, run.id, ['stopping', 'running'], 'cancelled', `stopped by Eric during turn ${planned.turn}${pending}`, now)) {
          this.event(run.id, 'run_cancelled', { during: planned.turn, unresolvedWork: adapterDone === 0 });
        }
        return;
      }
      if (current.status !== 'running') return;
      // A failed turn is never skipped and never retried automatically.
      const after = store.run(this.db, run.id)!;
      const plan = planFor(after.mode, after.ask_provider);
      const remainingTurns = plan.length - after.next_turn + 1;
      const remainingBudget = after.attempt_limit - after.attempts_used;
      const what = `turn ${planned.turn} (${PROVIDER_LABELS[planned.speaker]}, ${planned.role}) ended ${outcome}${outcome === 'timed_out' && run.execution !== 'live' ? ` (${reasons[0]})` : ''}`;
      if (outcome === 'quota_reached' || remainingBudget < remainingTurns) {
        const why = outcome === 'quota_reached' ? 'quota reached; no provider switch' : `${remainingBudget} attempt(s) left for ${remainingTurns} required turn(s)`;
        if (store.setRunStatus(this.db, run.id, ['running'], 'incomplete', `${what}; ${why}`, now)) this.event(run.id, 'run_incomplete', { reason: `${what}; ${why}` });
      } else if (store.setRunStatus(this.db, run.id, ['running'], 'paused', `${what}; an explicit resume retries this turn using the remaining budget`, now)) {
        this.event(run.id, 'run_paused', { nextTurn: after.next_turn, reason: what });
      }
    });
  }

  /** Which absolute deadline (attempt or run) has passed by the coordinator's clock, or null. */
  private deadlinePassed(attemptId: string, run: RunRow): string | null {
    const nowMs = this.now().getTime();
    const a = store.attempt(this.db, attemptId);
    if (a !== undefined && nowMs >= Date.parse(a.deadline_at)) return nowMs >= Date.parse(run.run_deadline_at) ? 'run deadline' : 'turn deadline';
    if (nowMs >= Date.parse(run.run_deadline_at)) return 'run deadline';
    return null;
  }

  /** Kept next to the outcome and never instead of it; also when Stop had already decided the attempt (A-056-03). */
  private recordEvidence(run: RunRow, attemptId: string, s: Settlement): void {
    if (run.execution === 'live' && s.kind === 'result' && s.result.evidence !== undefined) this.event(run.id, 'attempt_evidence', { attemptId, ...s.result.evidence });
  }

  /** Records what an adapter delivered after its attempt was already decided (Stop or deadline). */
  private recordAfterDecision(runId: string, attemptId: string, s: Settlement): void {
    const late = s.kind === 'result' && s.result.outcome === 'success';
    this.tx(() => {
      this.recordEvidence(store.run(this.db, runId)!, attemptId, s);
      this.db.prepare('UPDATE attempts SET adapter_settled = 1, late_result_at = CASE WHEN ? THEN ? ELSE late_result_at END WHERE id = ?').run(late ? 1 : 0, this.iso(), attemptId);
      this.event(runId, late ? 'late_result_rejected' : 'adapter_settled_after_abort', {
        attemptId, outcome: s.kind === 'result' ? s.result.outcome : s.kind,
      });
    });
  }

  private finishStopping(runId: string): void {
    this.tx(() => {
      if (store.setRunStatus(this.db, runId, ['stopping'], 'cancelled', 'stopped by Eric between turns', this.iso())) this.event(runId, 'run_cancelled', { during: null, unresolvedWork: false });
    });
  }

  private endIncomplete(runId: string, reason: string): void {
    this.tx(() => {
      if (store.setRunStatus(this.db, runId, ['running'], 'incomplete', reason, this.iso())) this.event(runId, 'run_incomplete', { reason });
    });
  }

  /** Spec v0.3 rule 5: on an ambiguous crash mark interrupted and require human review. Never resumes work. */
  private recoverAfterRestart(): void {
    const stale = this.db.prepare("SELECT * FROM runs WHERE status IN ('running', 'stopping')").all() as unknown as RunRow[];
    const orphan = store.dispatchedAttempts(this.db);
    if (stale.length === 0 && orphan.length === 0) return;
    this.tx(() => {
      const now = this.iso();
      for (const a of orphan) {
        this.db.prepare("UPDATE attempts SET status = 'settled', outcome = 'interrupted', ineligible_reason = ?, settled_at = ? WHERE id = ? AND status = 'dispatched'")
          .run('the application stopped while this attempt was dispatched; its result is unknown', now, a.id);
        this.event(a.run_id, 'attempt_interrupted', { attemptId: a.id, turn: a.turn, speaker: a.speaker });
      }
      const runIds = new Set([...stale.map((r) => r.id), ...orphan.map((a) => a.run_id)]);
      for (const id of runIds) {
        const from: RunStatus[] = ['running', 'stopping', 'paused'];
        if (store.setRunStatus(this.db, id, from, 'interrupted', 'the application stopped during this run; review required before a new run', now)) {
          this.event(id, 'run_interrupted', { reviewRequired: true });
        }
      }
    });
  }

  // ---------------------------------------------------------------- helpers

  private background(p: Promise<void>): Promise<void> {
    const report = this.onBackgroundError;
    return report === undefined ? p : p.catch(report);
  }

  private iso(): string {
    return this.now().toISOString();
  }

  private event(runId: string, type: string, data: Record<string, unknown>): void {
    const row: EventRow = store.appendEvent(this.db, runId, type, data, this.iso());
    this.pendingEmit.push({ runId, seq: row.seq, at: row.at, type, data });
  }

  private tx<T>(fn: () => T): T {
    const before = this.pendingEmit.length;
    let r: T;
    try {
      r = transaction(this.db, () => {
        this.instanceGuard?.();
        return fn();
      });
    } catch (e) {
      this.pendingEmit.length = before;
      throw e;
    }
    const out = this.pendingEmit.splice(before);
    for (const e of out) for (const l of this.listeners) {
      try {
        l(e);
      } catch {
        // A listener (for example the terminal view) never affects the run.
      }
    }
    return r;
  }
}

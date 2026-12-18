/**
 * Attempt registry (proposal 7.2; tests T15 to T18, T20, T22).
 *
 * - Every attempt gets a unique server-assigned id (crypto.randomUUID).
 * - An attempt is reserved, and written to the journal, before dispatch.
 * - One attempt per (runId, turnKey): a second start is refused and does not
 *   consume budget.
 * - Each run has an attempt budget (Council: 6, preserved unchanged).
 *   Reserved attempts consume budget whether they succeed or fail; there is no
 *   automatic retry and no recovery functionality.
 * - Results are accepted only for the live reservation; late or unknown
 *   results are rejected.
 * - Unresolved work (a process that survived termination, or was found alive
 *   after a parent crash) blocks every further launch until it is resolved.
 * - A quota or login outcome pauses the run: no retry, no provider switch.
 *
 * The journal is an append-only JSON-lines file written synchronously with
 * fsync. It holds ids, states, PIDs and start tokens only: never prompts,
 * arguments, environment values or replies.
 *
 * Assignment 002.1 corrections:
 * - F-003: a 'dispatch' entry is written immediately before the process is
 *   created, and the PID immediately after, with the start token following.
 *   Recovery can then tell "never dispatched" (safe, budget still consumed)
 *   from "may have launched, PID unknown" and "PID known, identity not
 *   recorded"; both of the latter block further launches until an operator
 *   acknowledges them. Nothing is ever retried.
 * - F-004: recovery distinguishes an incomplete final write (crash during the
 *   last append) from a malformed or inconsistent intermediate entry. Both
 *   block launches; the journal file is never rewritten or truncated, so the
 *   evidence is preserved. An incomplete final write can be acknowledged by
 *   the operator; a corrupt journal cannot, and must be archived and replaced.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { Outcome, ProcessIdentity } from './types.ts';

export type AttemptState = 'reserved' | 'running' | 'closed' | 'interrupted';

/**
 * How an interrupted attempt was left (F-003):
 * - never-dispatched: reserved, but the process was provably never created.
 * - launch-unaccounted: dispatch was journaled but no PID: a process may exist.
 * - identity-unrecorded: PID journaled, start token not: PID reuse cannot be ruled out.
 * - running: PID and start token journaled: identity can be verified.
 */
export type InterruptionKind = 'never-dispatched' | 'launch-unaccounted' | 'identity-unrecorded' | 'running';

/**
 * Windows Job Object containment of an attempt (Assignment 004A). The root
 * PID journaled by 'spawn' is then the launcher's; the provider runs inside
 * the job the launcher holds the only handle to, so the provider and every
 * descendant created inside the job ended when the launcher ended.
 */
export interface ContainmentRecord {
  mode: 'windows-job';
  providerPid: number;
  /** Provider creation time as Windows FILETIME (decimal string), from the launcher. */
  providerCreated: string;
}

export interface AttemptRecord {
  attemptId: string;
  runId: string;
  turnKey: string;
  state: AttemptState;
  reservedAt: string;
  /** A 'dispatch' entry was written: from then on a process may exist. */
  dispatched: boolean;
  /** startToken is null until the identity entry is written. */
  root: ProcessIdentity | null;
  posixGroup: boolean;
  descendants: ProcessIdentity[];
  outcome: Outcome | null;
  resultAccepted: boolean;
  interruption: InterruptionKind | null;
  containment: ContainmentRecord | null;
}

export interface RunRecord {
  runId: string;
  attemptBudget: number;
  attemptsReserved: number;
  paused: string | null;
}

/** 'containment-evidence-invalid' (004A.3, C-3): the Windows launcher broke the control protocol. */
export type UnresolvedReason = 'survivors' | 'identity-uncertain' | 'interrupted-running' | 'launch-unaccounted' | 'identity-unrecorded' | 'containment-evidence-invalid';

export interface UnresolvedWork {
  attemptId: string;
  /** Known PIDs (empty for launch-unaccounted: the PID was never recorded). */
  pids: number[];
  reason: UnresolvedReason;
}

export interface JournalIssue {
  /** 1-based line number in the journal file. */
  line: number;
  kind: 'incomplete-final-write' | 'malformed-entry' | 'invalid-entry' | 'inconsistent-entry';
  detail: string;
  /** First 16 hex characters of the SHA-256 of the line, as evidence (never the content). */
  sha256Prefix: string;
}

export interface JournalIntegrity {
  /**
   * ok: every entry replayed.
   * incomplete-final-write: only the last append was cut short; launches stay
   *   blocked until acknowledged with acknowledgeIncompleteWrite().
   * corrupt: an intermediate entry is malformed or inconsistent; state cannot
   *   be reconstructed reliably and launches stay blocked permanently.
   */
  status: 'ok' | 'incomplete-final-write' | 'corrupt';
  issues: JournalIssue[];
  /** Line numbers of incomplete final writes acknowledged by an operator. */
  acknowledgedLines: number[];
}

export type ReserveResult =
  | { ok: true; attemptId: string; attemptsRemaining: number }
  | { ok: false; outcome: 'rejected_duplicate' | 'blocked_unresolved_work' | 'budget_exhausted' | 'run_paused'; reason: string };

type JournalEvent =
  | { e: 'run'; runId: string; attemptBudget: number }
  | { e: 'reserve'; attemptId: string; runId: string; turnKey: string; at: string }
  | { e: 'dispatch'; attemptId: string }
  | { e: 'spawn'; attemptId: string; pid: number; posixGroup: boolean }
  | { e: 'identity'; attemptId: string; startToken: string | null }
  | { e: 'containment'; attemptId: string; mode: 'windows-job'; providerPid: number; providerCreated: string }
  | { e: 'desc'; attemptId: string; ids: ProcessIdentity[] }
  | { e: 'close'; attemptId: string; outcome: Outcome }
  | { e: 'accept'; attemptId: string }
  | { e: 'pause'; runId: string; reason: string }
  | { e: 'unresolved'; attemptId: string; pids: number[]; reason: UnresolvedReason }
  | { e: 'resolved'; attemptId: string }
  | { e: 'acknowledged'; attemptId: string; note: string }
  | { e: 'interrupted'; attemptId: string; kind: InterruptionKind }
  | { e: 'torn'; line: number; sha256Prefix: string }
  | { e: 'integrity-ack'; lines: number[]; note: string };

const UNRESOLVED_REASONS: readonly string[] = ['survivors', 'identity-uncertain', 'interrupted-running', 'launch-unaccounted', 'identity-unrecorded', 'containment-evidence-invalid'];
const INTERRUPTION_KINDS: readonly string[] = ['never-dispatched', 'launch-unaccounted', 'identity-unrecorded', 'running'];

function isStr(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}
function isPid(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}
function isIdentity(v: unknown): v is ProcessIdentity {
  const o = v as Record<string, unknown> | null;
  return typeof o === 'object' && o !== null && isPid(o.pid) && (o.startToken === null || typeof o.startToken === 'string');
}

/** Structural validation of one journal entry (F-004). */
function validEvent(v: unknown): v is JournalEvent {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  switch (o.e) {
    case 'run':
      return isStr(o.runId) && typeof o.attemptBudget === 'number' && Number.isInteger(o.attemptBudget) && o.attemptBudget >= 1;
    case 'reserve':
      return isStr(o.attemptId) && isStr(o.runId) && typeof o.turnKey === 'string' && isStr(o.at);
    case 'dispatch':
    case 'accept':
    case 'resolved':
      return isStr(o.attemptId);
    case 'spawn':
      return isStr(o.attemptId) && isPid(o.pid) && typeof o.posixGroup === 'boolean';
    case 'identity':
      return isStr(o.attemptId) && (o.startToken === null || typeof o.startToken === 'string');
    case 'containment':
      return isStr(o.attemptId) && o.mode === 'windows-job' && isPid(o.providerPid) && typeof o.providerCreated === 'string' && /^\d{1,20}$/.test(o.providerCreated);
    case 'desc':
      return isStr(o.attemptId) && Array.isArray(o.ids) && o.ids.every(isIdentity);
    case 'close':
      return isStr(o.attemptId) && isStr(o.outcome);
    case 'pause':
      return isStr(o.runId) && isStr(o.reason);
    case 'unresolved':
      return isStr(o.attemptId) && Array.isArray(o.pids) && o.pids.every(isPid) && typeof o.reason === 'string' && UNRESOLVED_REASONS.includes(o.reason);
    case 'acknowledged':
      return isStr(o.attemptId) && typeof o.note === 'string';
    case 'interrupted':
      return isStr(o.attemptId) && typeof o.kind === 'string' && INTERRUPTION_KINDS.includes(o.kind);
    case 'torn':
      return isPid(o.line) && isStr(o.sha256Prefix);
    case 'integrity-ack':
      return Array.isArray(o.lines) && o.lines.every(isPid) && typeof o.note === 'string';
    default:
      return false;
  }
}

function sha16(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

export class AttemptRegistry {
  readonly #runs = new Map<string, RunRecord>();
  readonly #attempts = new Map<string, AttemptRecord>();
  readonly #turns = new Map<string, string>(); // `${runId}\u0000${turnKey}` -> attemptId
  readonly #unresolved = new Map<string, UnresolvedWork>();
  readonly #journalPath: string | null;
  #replaying = false;
  #integrity: JournalIntegrity = { status: 'ok', issues: [], acknowledgedLines: [] };

  constructor(opts: { journalPath?: string } = {}) {
    this.#journalPath = opts.journalPath ?? null;
  }

  #write(ev: JournalEvent): void {
    if (this.#replaying || this.#journalPath === null) return;
    this.#appendRaw(JSON.stringify(ev) + '\n');
  }

  #appendRaw(text: string): void {
    if (this.#journalPath === null) return;
    const fd = fs.openSync(this.#journalPath, 'a');
    try {
      fs.writeSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  createRun(runId: string, attemptBudget: number): void {
    if (this.#runs.has(runId)) throw new Error('run already exists');
    if (!Number.isInteger(attemptBudget) || attemptBudget < 1) throw new Error('attempt budget must be a positive integer');
    this.#runs.set(runId, { runId, attemptBudget, attemptsReserved: 0, paused: null });
    this.#write({ e: 'run', runId, attemptBudget });
  }

  getRun(runId: string): RunRecord | undefined {
    const r = this.#runs.get(runId);
    return r === undefined ? undefined : { ...r };
  }

  getAttempt(attemptId: string): AttemptRecord | undefined {
    const a = this.#attempts.get(attemptId);
    return a === undefined ? undefined : AttemptRegistry.#copy(a);
  }

  attempts(): AttemptRecord[] {
    return [...this.#attempts.values()].map((a) => AttemptRegistry.#copy(a));
  }

  static #copy(a: AttemptRecord): AttemptRecord {
    return { ...a, root: a.root === null ? null : { ...a.root }, descendants: a.descendants.map((d) => ({ ...d })), containment: a.containment === null ? null : { ...a.containment } };
  }

  /** True when anything blocks new launches: unresolved processes or an unreliable journal. */
  hasUnresolvedWork(): boolean {
    return this.#unresolved.size > 0 || this.#integrityBlocks() !== null;
  }

  unresolved(): UnresolvedWork[] {
    return [...this.#unresolved.values()].map((u) => ({ ...u, pids: [...u.pids] }));
  }

  integrity(): JournalIntegrity {
    return { status: this.#integrity.status, issues: this.#integrity.issues.map((i) => ({ ...i })), acknowledgedLines: [...this.#integrity.acknowledgedLines] };
  }

  #integrityBlocks(): string | null {
    const i = this.#integrity;
    if (i.status === 'corrupt') return 'the attempt journal is corrupt (an intermediate entry could not be replayed); archive it for review and start a new journal';
    if (i.status === 'incomplete-final-write') return 'the attempt journal ends with an incomplete write; an operator must acknowledge it before new launches';
    return null;
  }

  /** Synchronous: two concurrent starts of the same turn cannot both succeed. */
  reserve(runId: string, turnKey: string, attemptIdOverride?: string): ReserveResult {
    const integrity = this.#integrityBlocks();
    if (integrity !== null) return { ok: false, outcome: 'blocked_unresolved_work', reason: integrity };
    if (this.#unresolved.size > 0) {
      return { ok: false, outcome: 'blocked_unresolved_work', reason: 'unresolved work from an earlier attempt blocks new launches' };
    }
    const run = this.#runs.get(runId);
    if (run === undefined) return { ok: false, outcome: 'run_paused', reason: 'unknown run' };
    if (run.paused !== null) return { ok: false, outcome: 'run_paused', reason: `run paused: ${run.paused}` };
    const key = `${runId}\u0000${turnKey}`;
    if (this.#turns.has(key)) return { ok: false, outcome: 'rejected_duplicate', reason: 'this run turn already has an attempt' };
    if (run.attemptsReserved >= run.attemptBudget) {
      return { ok: false, outcome: 'budget_exhausted', reason: `attempt budget of ${run.attemptBudget} exhausted` };
    }
    const attemptId = attemptIdOverride ?? randomUUID();
    if (this.#attempts.has(attemptId)) throw new Error('attempt id collision');
    const at = new Date().toISOString();
    // Journal first: the reservation is durable before anything is dispatched.
    this.#write({ e: 'reserve', attemptId, runId, turnKey, at });
    this.#applyReserve(runId, turnKey, attemptId, at);
    return { ok: true, attemptId, attemptsRemaining: run.attemptBudget - run.attemptsReserved };
  }

  #applyReserve(runId: string, turnKey: string, attemptId: string, at: string): void {
    const run = this.#runs.get(runId);
    if (run === undefined) throw new Error('reservation for an unknown run');
    if (this.#attempts.has(attemptId)) throw new Error('duplicate attempt id');
    const key = `${runId}\u0000${turnKey}`;
    if (this.#turns.has(key)) throw new Error('duplicate run turn');
    run.attemptsReserved++;
    this.#turns.set(key, attemptId);
    this.#attempts.set(attemptId, {
      attemptId,
      runId,
      turnKey,
      state: 'reserved',
      reservedAt: at,
      dispatched: false,
      root: null,
      posixGroup: false,
      descendants: [],
      outcome: null,
      resultAccepted: false,
      interruption: null,
      containment: null,
    });
  }

  /** Written immediately before the process is created (F-003). */
  recordDispatch(attemptId: string): void {
    const a = this.#mustGet(attemptId);
    if (a.state !== 'reserved' || a.dispatched) throw new Error('attempt is not awaiting dispatch');
    this.#write({ e: 'dispatch', attemptId });
    a.dispatched = true;
  }

  /** Written immediately after the process is created, before anything is awaited (F-003). */
  recordSpawn(attemptId: string, pid: number, posixGroup: boolean): void {
    const a = this.#mustGet(attemptId);
    if (!a.dispatched || a.root !== null) throw new Error('spawn recorded out of order');
    this.#write({ e: 'spawn', attemptId, pid, posixGroup });
    a.root = { pid, startToken: null };
    a.posixGroup = posixGroup;
    if (a.state === 'reserved') a.state = 'running';
  }

  /** Start token of the root, once read. A null token stays unverified. */
  recordIdentity(attemptId: string, identity: ProcessIdentity): void {
    const a = this.#mustGet(attemptId);
    if (a.root === null || a.root.pid !== identity.pid) throw new Error('identity does not match the recorded PID');
    this.#write({ e: 'identity', attemptId, startToken: identity.startToken });
    a.root = { pid: identity.pid, startToken: identity.startToken };
  }

  /** Windows (004A): the launcher reported the provider running inside the attempt's job. */
  recordContainment(attemptId: string, c: ContainmentRecord): void {
    const a = this.#mustGet(attemptId);
    if (a.root === null || a.containment !== null) throw new Error('containment recorded out of order');
    this.#write({ e: 'containment', attemptId, mode: c.mode, providerPid: c.providerPid, providerCreated: c.providerCreated });
    a.containment = { ...c };
  }

  recordDescendants(attemptId: string, ids: ProcessIdentity[]): void {
    const a = this.#mustGet(attemptId);
    const fresh = ids.filter((i) => !a.descendants.some((d) => d.pid === i.pid));
    if (fresh.length === 0) return;
    this.#write({ e: 'desc', attemptId, ids: fresh });
    a.descendants.push(...fresh);
  }

  /** Close the attempt. After this, no output or result for it is accepted. */
  close(attemptId: string, outcome: Outcome): void {
    const a = this.#mustGet(attemptId);
    if (a.state === 'closed' || a.state === 'interrupted') return;
    this.#write({ e: 'close', attemptId, outcome });
    a.state = 'closed';
    a.outcome = outcome;
  }

  /**
   * Accept a result exactly once, only while the reservation is live and the
   * ids match. Returns false for late, duplicate or unknown results.
   */
  acceptResult(runId: string, attemptId: string): boolean {
    const a = this.#attempts.get(attemptId);
    if (a === undefined || a.runId !== runId) return false;
    if (a.state !== 'running' || a.resultAccepted) return false;
    this.#write({ e: 'accept', attemptId });
    a.resultAccepted = true;
    return true;
  }

  pauseRun(runId: string, reason: string): void {
    const run = this.#runs.get(runId);
    if (run === undefined || run.paused !== null) return;
    this.#write({ e: 'pause', runId, reason });
    run.paused = reason;
  }

  markUnresolved(attemptId: string, pids: number[], reason: UnresolvedReason = 'survivors'): void {
    this.#mustGet(attemptId);
    this.#write({ e: 'unresolved', attemptId, pids: [...pids], reason });
    this.#unresolved.set(attemptId, { attemptId, pids: [...pids], reason });
  }

  /** Only call after verifying, by start token, that every listed process is gone. */
  markResolved(attemptId: string): void {
    if (!this.#unresolved.has(attemptId)) return;
    this.#write({ e: 'resolved', attemptId });
    this.#unresolved.delete(attemptId);
  }

  /**
   * Operator decision for work that cannot be verified automatically (for
   * example launch-unaccounted, where no PID was ever recorded). The note is
   * journaled and the attempt record is kept, so the uncertainty is recorded,
   * never silently discarded. The attempt still counts against the budget and
   * is never retried.
   */
  acknowledgeUnresolved(attemptId: string, note: string): void {
    if (!this.#unresolved.has(attemptId)) throw new Error('no unresolved work for this attempt');
    if (note.trim().length === 0) throw new Error('an operator note is required');
    this.#write({ e: 'acknowledged', attemptId, note });
    this.#unresolved.delete(attemptId);
  }

  /** Operator acknowledgement of an incomplete final journal write (not of corruption). */
  acknowledgeIncompleteWrite(note: string): void {
    if (this.#integrity.status === 'corrupt') throw new Error('a corrupt journal cannot be acknowledged; archive it and start a new journal');
    if (note.trim().length === 0) throw new Error('an operator note is required');
    const lines = this.#integrity.issues.filter((i) => i.kind === 'incomplete-final-write').map((i) => i.line);
    this.#write({ e: 'integrity-ack', lines, note });
    this.#applyIntegrityAck(lines);
  }

  #applyIntegrityAck(lines: number[]): void {
    for (const l of lines) if (!this.#integrity.acknowledgedLines.includes(l)) this.#integrity.acknowledgedLines.push(l);
    this.#recomputeIntegrity();
  }

  #recomputeIntegrity(): void {
    const i = this.#integrity;
    if (i.issues.some((x) => x.kind !== 'incomplete-final-write')) i.status = 'corrupt';
    else if (i.issues.some((x) => !i.acknowledgedLines.includes(x.line))) i.status = 'incomplete-final-write';
    else i.status = 'ok';
  }

  #mustGet(attemptId: string): AttemptRecord {
    const a = this.#attempts.get(attemptId);
    if (a === undefined) throw new Error('unknown attempt id');
    return a;
  }

  #apply(ev: JournalEvent, tornAcks: Map<number, string>, integrityAcks: number[][]): void {
    switch (ev.e) {
      case 'run':
        this.createRun(ev.runId, ev.attemptBudget);
        break;
      case 'reserve':
        this.#applyReserve(ev.runId, ev.turnKey, ev.attemptId, ev.at);
        break;
      case 'dispatch':
        this.recordDispatch(ev.attemptId);
        break;
      case 'spawn':
        this.recordSpawn(ev.attemptId, ev.pid, ev.posixGroup);
        break;
      case 'identity':
        this.recordIdentity(ev.attemptId, { pid: this.#mustGet(ev.attemptId).root?.pid ?? -1, startToken: ev.startToken });
        break;
      case 'containment':
        this.recordContainment(ev.attemptId, { mode: ev.mode, providerPid: ev.providerPid, providerCreated: ev.providerCreated });
        break;
      case 'desc':
        this.recordDescendants(ev.attemptId, ev.ids);
        break;
      case 'close':
        this.close(ev.attemptId, ev.outcome);
        break;
      case 'accept':
        this.#mustGet(ev.attemptId).resultAccepted = true;
        break;
      case 'pause':
        this.pauseRun(ev.runId, ev.reason);
        break;
      case 'unresolved':
        this.markUnresolved(ev.attemptId, ev.pids, ev.reason);
        break;
      case 'resolved':
        this.markResolved(ev.attemptId);
        break;
      case 'acknowledged':
        this.#mustGet(ev.attemptId);
        this.#unresolved.delete(ev.attemptId);
        break;
      case 'interrupted': {
        const a = this.#mustGet(ev.attemptId);
        a.state = 'interrupted';
        a.outcome = 'interrupted';
        a.interruption = ev.kind;
        break;
      }
      case 'torn':
        tornAcks.set(ev.line, ev.sha256Prefix);
        break;
      case 'integrity-ack':
        integrityAcks.push(ev.lines);
        break;
    }
  }

  /**
   * Rebuild a registry from a journal after a parent crash (T22, T27 to T29).
   *
   * Every attempt that was reserved or running without a close is marked
   * 'interrupted'. It still counts against the budget, its turn cannot be
   * started again, and nothing is retried. Depending on how far it got:
   * - never-dispatched: nothing else is needed.
   * - launch-unaccounted / identity-unrecorded / running: recorded as
   *   unresolved work, which blocks launches until the caller verifies its
   *   processes are gone (markResolved) or an operator acknowledges it.
   *
   * Journal integrity (F-004): an unparseable or inconsistent intermediate
   * entry makes the journal corrupt; an unparseable final line without its
   * newline is an incomplete final write. Either blocks launches. The file is
   * only ever appended to: a newline (and a 'torn' marker naming the line)
   * after an incomplete final write, so later appends cannot merge with it
   * and later recoveries recognize it.
   */
  static recover(journalPath: string): { registry: AttemptRegistry; interrupted: AttemptRecord[] } {
    const reg = new AttemptRegistry({ journalPath });
    const content = fs.existsSync(journalPath) ? fs.readFileSync(journalPath, 'utf8') : '';
    const terminated = content.length === 0 || content.endsWith('\n');
    const lines = content.split('\n');
    if (terminated) lines.pop();
    const tailIndex = terminated ? -1 : lines.length - 1;

    // Pass 1: torn markers written by earlier recoveries.
    const tornAcks = new Map<number, string>();
    for (const line of lines) {
      try {
        const v: unknown = JSON.parse(line);
        if (validEvent(v) && v.e === 'torn') tornAcks.set(v.line, v.sha256Prefix);
      } catch {
        /* handled in pass 2 */
      }
    }

    const issues: JournalIssue[] = [];
    const integrityAcks: number[][] = [];
    reg.#replaying = true;
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      let v: unknown;
      let parsed = true;
      try {
        v = JSON.parse(line);
      } catch {
        parsed = false;
      }
      if (!parsed || !validEvent(v)) {
        const sha = sha16(line);
        const kind: JournalIssue['kind'] = !parsed ? 'malformed-entry' : 'invalid-entry';
        if (idx === tailIndex || tornAcks.get(lineNo) === sha) {
          issues.push({ line: lineNo, kind: 'incomplete-final-write', detail: 'final append was cut short (crash during write)', sha256Prefix: sha });
        } else {
          issues.push({ line: lineNo, kind, detail: !parsed ? 'entry is not valid JSON' : 'entry does not match any known journal record', sha256Prefix: sha });
        }
        return;
      }
      if (v.e === 'torn') return; // already collected
      try {
        reg.#apply(v, tornAcks, integrityAcks);
      } catch (err) {
        issues.push({ line: lineNo, kind: 'inconsistent-entry', detail: `entry cannot be applied: ${(err as Error).message}`, sha256Prefix: sha16(line) });
      }
    });
    reg.#replaying = false;

    // Preserve the evidence and keep future appends on their own line.
    if (!terminated) {
      reg.#appendRaw('\n');
      const tail = issues.find((i) => i.line === tailIndex + 1 && i.kind === 'incomplete-final-write');
      if (tail !== undefined && !tornAcks.has(tail.line)) reg.#write({ e: 'torn', line: tail.line, sha256Prefix: tail.sha256Prefix });
    }
    reg.#integrity = { status: 'ok', issues, acknowledgedLines: [] };
    for (const acked of integrityAcks) for (const l of acked) if (!reg.#integrity.acknowledgedLines.includes(l)) reg.#integrity.acknowledgedLines.push(l);
    reg.#recomputeIntegrity();

    const interrupted: AttemptRecord[] = [];
    for (const a of reg.#attempts.values()) {
      if (a.state !== 'reserved' && a.state !== 'running') continue;
      const kind: InterruptionKind = !a.dispatched ? 'never-dispatched' : a.root === null ? 'launch-unaccounted' : a.root.startToken === null ? 'identity-unrecorded' : 'running';
      // Unresolved is journaled before 'interrupted', so a crash between the
      // two cannot lose it: the next recovery sees the attempt still open.
      if (kind !== 'never-dispatched') {
        const pids = a.root === null ? [] : [a.root.pid, ...a.descendants.map((d) => d.pid)];
        const reason: UnresolvedReason = kind === 'running' ? 'interrupted-running' : kind;
        reg.markUnresolved(a.attemptId, pids, reason);
      }
      reg.#write({ e: 'interrupted', attemptId: a.attemptId, kind });
      a.state = 'interrupted';
      a.outcome = 'interrupted';
      a.interruption = kind;
      interrupted.push(AttemptRegistry.#copy(a));
    }
    return { registry: reg, interrupted };
  }
}

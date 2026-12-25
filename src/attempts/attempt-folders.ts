/**
 * Attempt-folder lifecycle (Assignment 010B; ADR-007 sections 9 to 12, owner
 * decisions E-5, E-6 and AM-5). Implements the harness's AttemptIsolation.
 *
 *   startup()     once per process, before anything else: classifies what
 *                 earlier runs left, repeats only ordinary cleanup, and reports
 *   admit()       step 4c: the work root is OK (R6) now and nothing blocks
 *   prepare()     steps 5a to 5c: `attempts\a-<id>` and its `tmp`, created
 *                 exclusively and verified; never reused, never retried
 *   finish()      steps 8 to 11: inventory, removal or quarantine, final
 *                 verdict, durable eligibility
 *   acknowledge() an operator removed a kept folder by hand
 *
 * Every step is journaled (AttemptRegistry.recordWorkdir) before the next
 * one. A folder is touched again only while its journaled identity matches. A
 * failed journal write refuses every further launch in this process.
 *
 * There is no timer, no background activity and no retry here. A kept folder
 * is never repaired, renamed or moved: quarantine means "left exactly as it
 * is, reported, and never used again".
 */
import path from 'node:path';
import type { AttemptRecord, AttemptRegistry, WorkdirRecord } from '../m0/attempt-registry.ts';
import type { AttemptFolder, AttemptIsolation, ProcessSettlement } from '../m0/spawn-attempt.ts';
import type { WorkdirClass, WorkdirIdentity, WorkdirResult, WorkdirVerdict } from '../m0/types.ts';
import { evaluateInheritedContract } from '../readiness/sddl.ts';
import { identityEquals } from '../workroot/journal-schema.ts';
import { type Finding, type Inventory, removeContents, takeInventory } from './inventory.ts';
import { type AttemptFs, type AttemptHooks, AttemptRoot, type AttemptRootInputs, chainUnchanged, errorCode, folderIdentity, NATIVE_ATTEMPT_FS, type VerifiedRoot } from './root.ts';

const TEMP_NAME = 'tmp';
/** ADR-007 section 12: more kept folders than this block launches. */
export const MAX_KEPT_FOLDERS = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface AttemptFoldersOptions extends AttemptRootInputs {
  /** Must be journaled in production: one attempt journal per work root, held by one process. */
  registry: AttemptRegistry;
}

/** One folder Boardroom keeps. Ids and codes only. */
export interface KeptFolder {
  attemptId: string;
  class: WorkdirClass;
  reason: string;
  /** Launches stay refused until it is removed by hand and acknowledged. */
  blocks: boolean;
}

export interface AttemptFoldersStatus {
  /** null: a launch is allowed. Otherwise the first reason code. */
  blocker: string | null;
  kept: KeptFolder[];
  /** Entries in `attempts\` that no journaled attempt accounts for (never named or touched). */
  foreignEntries: number;
}

export interface StartupReport extends AttemptFoldersStatus {
  /** Folders of finished attempts removed by this pass. */
  removed: number;
  /** Attempts whose reply is withheld for good because their final evidence was missing. */
  withheld: number;
}

type Verified = { ok: true; root: VerifiedRoot } | { ok: false; finding: Finding };

const verdictOf = (c: WorkdirClass): WorkdirVerdict => (c === 'none' || c[0] === 'A' ? 'verified' : c[0] === 'B' ? 'failed' : 'unknown');
const NONE: Finding = { class: 'none', reason: 'complete' };

export class AttemptFolders implements AttemptIsolation {
  readonly #root: AttemptRoot;
  readonly #registry: AttemptRegistry;
  readonly #fs: AttemptFs;
  readonly #processPath: (p: string) => string;
  /** Attempts of this process between prepare() and the end of finish(). */
  readonly #active = new Map<string, Finding | null>();
  /** The latest observation that passed; only for synchronous identity checks. */
  #last: VerifiedRoot | null = null;
  #startup: 'needed' | 'running' | 'done' = 'needed';
  #faulted = false;

  constructor(o: AttemptFoldersOptions, hooks: AttemptHooks = {}) {
    this.#root = new AttemptRoot(o, hooks);
    this.#registry = o.registry;
    this.#fs = hooks.fs ?? NATIVE_ATTEMPT_FS;
    this.#processPath = hooks.processPath ?? ((p) => p);
  }

  fault(): void {
    this.#faulted = true;
  }

  // ------------------------------------------------------------ launch

  async admit(): Promise<string | null> {
    return (await this.status()).blocker;
  }

  /** Read-only. */
  async status(): Promise<AttemptFoldersStatus> {
    const none = (blocker: string): AttemptFoldersStatus => ({ blocker, kept: [], foreignEntries: 0 });
    if (this.#faulted) return none('isolation-fault');
    if (this.#startup !== 'done') return none('startup-pass-needed');
    const root = await this.#root.observe();
    if (!root.ok) return none(root.reason);
    this.#last = root;
    return this.#survey(root);
  }

  /** What `attempts\` holds, compared with the journal in one synchronous step. */
  #survey(root: VerifiedRoot): AttemptFoldersStatus {
    let names: string[];
    try {
      names = this.#fs.readdir(root.attemptsDir);
    } catch {
      return { blocker: 'attempts-not-listed', kept: [], foreignEntries: 0 };
    }
    const present = new Set(names);
    const known = new Set<string>();
    const kept: KeptFolder[] = [];
    let folders = 0;
    for (const a of this.#ofRoot(root.rootId)) {
      const w = a.workdir!;
      if (w.removed || w.acknowledged) continue;
      const name = `a-${a.attemptId}`;
      known.add(name);
      if (this.#active.has(a.attemptId)) continue;
      const why = keptBecause(w);
      const blocks = why.class[0] === 'B';
      if (present.has(name)) folders++;
      if (present.has(name) || blocks) kept.push({ attemptId: a.attemptId, ...why, blocks });
    }
    const foreignEntries = names.filter((n) => !known.has(n)).length;
    const worst = kept.find((k) => k.blocks);
    const blocker = this.#faulted ? 'isolation-fault' : worst !== undefined ? `kept-folder-${worst.class.toLowerCase()}` : foreignEntries > 0 ? 'foreign-entry' : folders > MAX_KEPT_FOLDERS ? 'too-many-kept-folders' : null;
    return { blocker, kept, foreignEntries };
  }

  #ofRoot(rootId: string): AttemptRecord[] {
    return this.#registry.attempts().filter((a) => a.workdir?.rootId === rootId);
  }

  #folder(attemptId: string): string {
    if (!UUID.test(attemptId)) throw new Error('an attempt folder needs a registry attempt id');
    return path.win32.join(this.#root.attemptsDir, `a-${attemptId}`);
  }

  async prepare(attemptId: string): Promise<AttemptFolder | { refused: string }> {
    const folder = this.#folder(attemptId);
    const temp = path.win32.join(folder, TEMP_NAME);
    const before = this.#last;
    if (before === null || this.#startup !== 'done') throw new Error('prepare() needs a passed admit()');
    this.#active.set(attemptId, null);
    const refuse = (refused: string, finding: Finding | null = null): { refused: string } => {
      this.#active.set(attemptId, finding);
      return { refused };
    };

    // 5a. Same tick as the reservation; the verified chain is compared once more before creating.
    this.#registry.recordWorkdir({ e: 'workdir-intent', attemptId, rootId: before.rootId });
    if (this.#faulted || !chainUnchanged(this.#fs, before)) return refuse('workdir-create-failed');
    try {
      this.#fs.mkdir(folder);
    } catch {
      return refuse('workdir-create-failed');
    }
    // 5b. Its identity, before anything is put into it.
    const identity = folderIdentity(this.#fs, folder);
    if (identity === null) return refuse('workdir-identity');
    this.#registry.recordWorkdir({ e: 'workdir', attemptId, identity });
    let tempIdentity: WorkdirIdentity | null;
    try {
      if (this.#fs.readdir(folder).length > 0) return refuse('workdir-not-empty', { class: 'B5', reason: 'workdir-not-empty' });
      this.#fs.mkdir(temp);
      tempIdentity = folderIdentity(this.#fs, temp);
    } catch {
      return refuse('workdir-create-failed');
    }
    if (tempIdentity === null) return refuse('workdir-identity', { class: 'B1', reason: 'workdir-identity' });

    // 5c. Location, detections, identity and contract C of both folders.
    const v = await this.#verify(folder, identity, before.rootId, [temp]);
    if (!v.ok) return refuse(v.finding.class === 'B1' ? 'workdir-identity' : 'workdir-isolation-failed', v.finding);
    const root = v.root;
    const confirm = (): string | null => {
      const refuseLate = (code: string, finding: Finding | null): string => refuse(code, finding).refused;
      const f = folderIdentity(this.#fs, folder);
      const t = folderIdentity(this.#fs, temp);
      if (!chainUnchanged(this.#fs, root) || f === null || t === null || !identityEquals(f, identity) || !identityEquals(t, tempIdentity)) return refuseLate('workdir-identity', { class: 'B1', reason: 'workdir-identity' });
      try {
        const names = this.#fs.readdir(folder);
        if (names.length !== 1 || names[0] !== TEMP_NAME || this.#fs.readdir(temp).length > 0) return refuseLate('workdir-not-empty', { class: 'B5', reason: 'workdir-not-empty' });
      } catch {
        return refuseLate('workdir-isolation-failed', null);
      }
      // Another attempt may have ended badly since admit().
      if (this.#survey(root).blocker !== null) return refuseLate('workdir-isolation-failed', null);
      this.#registry.recordWorkdir({ e: 'workdir-verified', attemptId });
      return null;
    };
    return { cwd: this.#processPath(folder), tempDir: this.#processPath(temp), confirm };
  }

  /** A fresh observation in which the work root is OK and the folder is the recorded, private one. */
  async #verify(folder: string, identity: WorkdirIdentity, rootId: string, inside: readonly string[] = []): Promise<Verified> {
    const bad = (c: WorkdirClass, reason: string): Verified => ({ ok: false, finding: { class: c, reason } });
    const root = await this.#root.observe([folder, ...inside]);
    if (!root.ok || root.rootId !== rootId) return bad('B5', 'work-root-unverified');
    for (const p of [folder, ...inside]) {
      const g = root.guard.dir(p);
      if (g.state === 'absent' || g.state === 'link' || g.state === 'reparse-point' || g.state === 'not-a-directory') return bad('B1', 'folder-replaced');
      if (g.state !== 'directory') return bad('B5', 'folder-unverified');
      if (p === folder) {
        const now = folderIdentity(this.#fs, p);
        if (now === null || !identityEquals(now, identity)) return bad('B1', 'folder-replaced');
      }
      const c = evaluateInheritedContract('C', g.probe?.sddl ?? null, root.ctx).outcome;
      if (c !== 'MET') return c === 'NOT_MET' ? bad('B2', 'folder-permissions') : bad('B5', 'folder-permissions-unread');
    }
    return chainUnchanged(this.#fs, root) ? { ok: true, root } : bad('B1', 'work-root-changed');
  }

  // ------------------------------------------------------------ after the attempt

  async finish(attemptId: string, o: { settlement: ProcessSettlement; replyCandidate: boolean; stopRequested: () => boolean }): Promise<WorkdirResult> {
    const w = this.#registry.getAttempt(attemptId)?.workdir ?? null;
    if (w === null || !this.#active.has(attemptId)) throw new Error('finish() needs a prepared attempt');
    const final = await this.#conclude(attemptId, w, o.settlement);
    const verdict = verdictOf(final.class);
    this.#registry.recordWorkdir({ e: 'workdir-final', attemptId, verdict, class: final.class, reason: final.reason });
    const reason = !o.replyCandidate ? 'no-accepted-reply' : o.settlement !== 'job-empty' ? 'containment-not-proven' : verdict !== 'verified' ? 'folder-not-verified' : this.#faulted ? 'isolation-fault' : o.stopRequested() ? 'stopped-before-release' : null;
    this.#registry.recordWorkdir({ e: 'eligibility', attemptId, eligible: reason === null, reason: reason ?? 'verified' });
    this.#active.delete(attemptId);
    return { verdict, class: final.class, reason: final.reason, removed: this.#registry.getAttempt(attemptId)!.workdir!.removed, eligible: reason === null, eligibilityReason: reason ?? 'verified' };
  }

  /** Steps 8 and 9: the provisional verdict, then removal or quarantine; returns what the final verdict is based on. */
  async #conclude(attemptId: string, w: WorkdirRecord, settlement: ProcessSettlement): Promise<Finding> {
    const folder = this.#folder(attemptId);
    if (w.identity === null) {
      // Nothing proves that the folder of that name, if there is one, is Boardroom's.
      const absent = this.#absent(folder);
      const f: Finding = { class: absent ? 'none' : 'C1', reason: absent ? 'folder-not-created' : 'folder-not-proven' };
      this.#registry.recordWorkdir({ e: 'workdir-integrity', attemptId, verdict: 'unknown', class: f.class, reason: f.reason, files: 0, folders: 0, links: 0 });
      if (!absent) this.#quarantine(attemptId, f);
      return absent ? { class: 'C1', reason: f.reason } : f;
    }
    let inventory: Inventory = { entries: [], finding: null };
    const early = this.#active.get(attemptId) ?? null;
    if (settlement === 'unresolved') inventory.finding = { class: 'C4', reason: 'processes-unresolved' };
    else if (settlement === 'unproven') inventory.finding = { class: 'B5', reason: 'containment-unproven' };
    else if (early !== null) inventory.finding = early;
    else inventory = await this.#inspect(folder, w.identity, w.rootId);

    const f = inventory.finding ?? NONE;
    const count = (kind: string): number => inventory.entries.filter((e) => e.kind === kind).length;
    this.#registry.recordWorkdir({ e: 'workdir-integrity', attemptId, verdict: verdictOf(f.class), class: f.class, reason: f.reason, files: count('file'), folders: count('folder'), links: count('link') });
    return this.#dispose(attemptId, folder, w, inventory);
  }

  async #inspect(folder: string, identity: WorkdirIdentity, rootId: string): Promise<Inventory> {
    const v = await this.#verify(folder, identity, rootId);
    return v.ok ? takeInventory(this.#root, this.#fs, folder, rootId) : { entries: [], finding: v.finding };
  }

  /** Phase 2 for a complete inventory without a finding; otherwise the folder is kept as it is. */
  async #dispose(attemptId: string, folder: string, w: WorkdirRecord, inventory: Inventory): Promise<Finding> {
    let f = inventory.finding;
    let removed = 0;
    if (f === null) {
      const v = await this.#verify(folder, w.identity!, w.rootId);
      if (!v.ok) f = v.finding;
      else {
        this.#registry.recordWorkdir({ e: 'workdir-cleanup', attemptId });
        const r = removeContents(v.root, this.#fs, folder, w.identity!, inventory.entries);
        removed = r.removed;
        f = r.finding;
      }
      if (f === null) {
        this.#registry.recordWorkdir({ e: 'workdir-removed', attemptId, entriesRemoved: removed });
        return NONE;
      }
    }
    if (f.class[0] === 'A') this.#registry.recordWorkdir({ e: 'workdir-cleanup-deferred', attemptId, class: f.class, reason: f.reason, remaining: inventory.entries.length + 1 - removed });
    else this.#quarantine(attemptId, f);
    return f;
  }

  #quarantine(attemptId: string, f: Finding): void {
    this.#registry.recordWorkdir({ e: 'workdir-quarantined', attemptId, class: f.class, reason: f.reason });
  }

  #absent(p: string): boolean {
    try {
      this.#fs.lstat(p);
      return false;
    } catch (e) {
      return errorCode(e) === 'ENOENT';
    }
  }

  // ------------------------------------------------------------ start-up pass

  /**
   * One foreground pass after the journal was replayed. Removes only folders
   * of finished attempts whose contents had a durable `verified` verdict, and
   * proves everything again first. It never changes a final verdict or an
   * eligibility, and never makes a reply eligible.
   */
  async startup(): Promise<StartupReport> {
    if (this.#startup !== 'needed') throw new Error('the start-up pass runs once per process');
    this.#startup = 'running';
    let removed = 0;
    let withheld = 0;
    const stopped = (blocker: string): StartupReport => {
      this.#startup = 'needed';
      return { blocker, kept: [], foreignEntries: 0, removed, withheld };
    };
    try {
      if (this.#faulted) return stopped('isolation-fault');
      if (this.#registry.integrity().status !== 'ok') return stopped('attempt-journal-unreliable');
      for (const a of this.#registry.attempts()) if (a.workdir !== null && this.#settleInterrupted(a)) withheld++;

      const root = await this.#root.observe();
      if (!root.ok) return stopped(root.reason);
      this.#last = root;
      for (const a of this.#ofRoot(root.rootId)) if (await this.#housekeep(a)) removed++;
      this.#startup = 'done';
      return { ...(await this.status()), removed, withheld };
    } catch (e) {
      this.fault();
      throw e;
    }
  }

  /** Durable conclusions a crash prevented; no file-system access. Returns true when the reply is withheld here. */
  #settleInterrupted(a: AttemptRecord): boolean {
    const attemptId = a.attemptId;
    const w = a.workdir!;
    const interrupted = a.state === 'interrupted';
    if (w.integrity === null && w.eligibility === null) {
      // The attempt is closed before its processes are shown to have ended, so without this entry that is unknown.
      const c4 = a.dispatched;
      if (c4 && !interrupted && !this.#registry.unresolved().some((u) => u.attemptId === attemptId)) this.#registry.markUnresolved(attemptId, a.root === null ? [] : [a.root.pid, ...a.descendants.map((d) => d.pid)], 'identity-uncertain');
      const f: Finding = c4 ? { class: 'C4', reason: 'settlement-evidence-missing' } : { class: 'C1', reason: 'interrupted-before-dispatch' };
      this.#registry.recordWorkdir({ e: 'workdir-integrity', attemptId, verdict: 'unknown', class: f.class, reason: f.reason, files: 0, folders: 0, links: 0 });
      if (w.identity !== null) this.#quarantine(attemptId, f);
    }
    if (w.eligibility !== null) return false;
    this.#registry.recordWorkdir({ e: 'eligibility', attemptId, eligible: false, reason: 'final-evidence-missing' });
    return true;
  }

  /** Returns true when this pass removed the folder. */
  async #housekeep(before: AttemptRecord): Promise<boolean> {
    const attemptId = before.attemptId;
    const w = this.#registry.getAttempt(attemptId)!.workdir!;
    if (w.removed || w.acknowledged || w.quarantined !== null) return false;
    const folder = this.#folder(attemptId);
    if (w.identity === null) {
      if (!this.#absent(folder)) this.#quarantine(attemptId, { class: 'C1', reason: 'folder-not-proven' });
      return false;
    }
    if (w.integrity!.verdict !== 'verified') {
      this.#quarantine(attemptId, w.integrity!);
      return false;
    }
    if (this.#absent(folder)) {
      if (!w.cleanupStarted) this.#quarantine(attemptId, { class: 'B1', reason: 'folder-missing' });
      else this.#registry.recordWorkdir({ e: 'workdir-removed', attemptId, entriesRemoved: 0 });
      return w.cleanupStarted;
    }
    // Read-only entries are never removed by Boardroom, so they are left to the operator.
    if ((w.deferred ?? w.integrity!).class === 'A2') return false;
    return (await this.#dispose(attemptId, folder, w, await this.#inspect(folder, w.identity, w.rootId))).class === 'none';
  }

  /**
   * Records that an operator removed a kept folder by hand. Accepted only when
   * the work root is OK now and the folder is really gone. It never changes
   * the attempt's verdict or eligibility and does not resolve processes.
   */
  async acknowledge(attemptId: string, note: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const a = this.#registry.getAttempt(attemptId);
    if (this.#faulted || this.#startup !== 'done') return { ok: false, reason: this.#faulted ? 'isolation-fault' : 'startup-pass-needed' };
    if (a === undefined || a.workdir === null || a.workdir.removed || a.workdir.acknowledged || this.#active.has(attemptId)) return { ok: false, reason: 'nothing-to-acknowledge' };
    if (this.#registry.unresolved().some((u) => u.attemptId === attemptId)) return { ok: false, reason: 'processes-unresolved' };
    if (note.trim().length === 0) return { ok: false, reason: 'note-missing' };
    const root = await this.#root.observe();
    if (!root.ok || root.rootId !== a.workdir.rootId) return { ok: false, reason: 'work-root-unverified' };
    if (!this.#absent(this.#folder(attemptId))) return { ok: false, reason: 'folder-still-present' };
    this.#registry.recordWorkdir({ e: 'workdir-ack', attemptId, note });
    return { ok: true };
  }
}

function keptBecause(w: WorkdirRecord): Finding {
  const f = w.quarantined ?? w.deferred ?? w.integrity;
  return f === null ? { class: 'C1', reason: 'interrupted' } : { class: f.class, reason: f.reason };
}

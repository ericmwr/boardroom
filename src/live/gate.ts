/**
 * The live gate (Assignment 011A): every authorization and readiness
 * prerequisite of a live Ask, in one place. One gate per provider (012A): its
 * authorizations, budget, checks and answers never count for another one.
 *
 *   status()   passive: the last answer, kept in memory. Used at start-up, for
 *              display and for the preview; it never touches the disk, a
 *              probe or a process.
 *   check()    only on Eric's explicit "Check readiness" and once more by the
 *              adapter for the approved launch. Runs the existing offline
 *              checks. It never starts a provider and never signs in.
 *
 * Reviewed authorizations come first. While one is missing, the read-only
 * checks still run for information, but the attempt journal is not created
 * and no attempt folder is looked at or cleaned up.
 */
import { AttemptFolders } from '../attempts/attempt-folders.ts';
import type { AttemptHooks } from '../attempts/root.ts';
import type { ContainmentConfig } from '../m0/windows-containment.ts';
import type { AttemptRegistry } from '../m0/attempt-registry.ts';
import type { TerminateDeps } from '../m0/process-tree.ts';
import { assessReadiness } from '../readiness/assess.ts';
import { createEnvView } from '../readiness/env-access.ts';
import { type HomeInitHooks, previewHomeInit } from '../readiness/home-init.ts';
import { APPROVED_EXECUTABLE_IDENTITIES, verifyIdentityBeforeExecution } from '../readiness/identity.ts';
import { createWindowsProbe, type MetadataProbe, NULL_PROBE } from '../readiness/metadata-probe.ts';
import type { ApprovedExecutableIdentity } from '../readiness/types.ts';
import type { LockProvider } from '../workroot/writer-lock.ts';
import { AttemptJournal } from './attempt-journal.ts';
import { programTooOld } from './claude-program.ts';
import { COUNCIL_AUTHORIZATION, type CouncilAuthorization } from './council-policy.ts';
import { homeConfigProblem, type HomeConfigProblem, homeConfigText, type LiveProvider } from './home-config.ts';
import { type LiveAuthorization, type LivePolicies, type LivePolicy, PROVIDER_TIMEOUT_MS } from './policy.ts';
import { type LiveProfile, PROFILES } from './profile.ts';
import { type PartsProblem, programPartsProblem, programPartsText, type ReviewedParts } from './program-parts.ts';

export type LiveCheckState = 'ok' | 'missing' | 'blocked' | 'not-checked';

export interface LiveCheck {
  id: string;
  label: string;
  state: LiveCheckState;
  /** One plain sentence; never a path, a name from a folder or a full hash. */
  detail: string;
}

export interface LiveStatus {
  ready: boolean;
  checking: boolean;
  checkedAt: string | null;
  checks: LiveCheck[];
  callBudget: number;
  /** Null until the attempt journal has been read in this process. */
  callsUsed: number | null;
}

export type ChangeCode = 'program-changed' | HomeConfigProblem | PartsProblem;

/** What the adapter needs for one launch; exists only after a complete pass. */
export interface LaunchFacts {
  provider: LiveProvider;
  executablePath: string;
  sha256: string;
  /** Version of the approved identity that matched. */
  version: string;
  home: string;
  model: string;
  registry: AttemptRegistry;
  isolation: AttemptFolders;
  /** Last synchronous check: a fixed code or null. */
  revalidate: () => string | null;
  /** After an attempt: fixed codes for what is no longer as it was approved before the launch; empty when nothing changed (A-056-03). */
  changed: () => ChangeCode[];
}

export interface LiveGateInputs {
  workRoot: string;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  repoRoot: string;
  policies: LivePolicies;
  /** The one Claude program to look at instead of the installed one (016D-1A). Chooses, never approves. */
  claudeProgram?: string;
  /** Live launches the conversation database remembers; guards against a journal that was removed. */
  recordedLaunches: (provider: LiveProvider) => number;
  now?: () => Date;
}

/** Test only: confined fixtures replace the operating-system parts. The application's own start never supplies any of these. */
export interface LiveHooks {
  /** Claude's authorization; Codex and Grok have their own. */
  authorization?: LiveAuthorization;
  codexAuthorization?: LiveAuthorization;
  grokAuthorization?: LiveAuthorization;
  /** Replaces COUNCIL_AUTHORIZATION (014A). */
  councilAuthorization?: CouncilAuthorization;
  /** Replaces REVIEWED_PROGRAM_PARTS. */
  programParts?: Readonly<Record<string, ReviewedParts>>;
  approvedIdentities?: readonly ApprovedExecutableIdentity[];
  probe?: MetadataProbe;
  attempt?: AttemptHooks;
  homeInit?: HomeInitHooks;
  attemptLock?: (userSidDigest: string) => LockProvider;
  containment?: ContainmentConfig;
  terminateDeps?: TerminateDeps;
  verifyTimeoutMs?: number;
}

/** A readiness answer is good for this long; afterwards Eric checks again. */
export const READINESS_VALID_MS = 10 * 60_000;

const labelsOf = (p: LiveProfile) => ({
  isolation: 'Windows isolation test (010D)',
  signin: `${p.name} sign-in`,
  model: 'Model',
  identity: `Approved ${p.name} executable`,
  budget: 'Authorized live calls',
  executable: `${p.program} program`,
  billing: 'No API billing settings',
  home: `Private ${p.name} folder`,
  config: `${p.name} settings unchanged`,
  overrides: `No outside ${p.name} configuration`,
  workroot: 'Work folder',
  clean: 'No outside instructions',
  journal: 'Attempt record',
  folders: 'Earlier attempts',
});
type CheckId = keyof ReturnType<typeof labelsOf>;

/**
 * What the providers share (012A): one attempt journal and one set of attempt
 * folders for the whole process, so that no provider can overlook what another
 * one left behind. Checks run one after the other because each of them may
 * open the journal or finish the start-up pass.
 */
export class SharedAttempts {
  readonly probe: MetadataProbe;
  readonly journal: AttemptJournal;
  #folders: AttemptFolders | null = null;
  #last: Promise<unknown> = Promise.resolve();

  constructor(i: LiveGateInputs, hooks: LiveHooks = {}) {
    const view = createEnvView(i.env, i.platform);
    const systemRoot = view.get('SYSTEMROOT');
    this.probe = hooks.probe ?? (i.platform === 'win32' && systemRoot !== undefined ? createWindowsProbe({ systemRoot, parentEnv: i.env }) : NULL_PROBE);
    this.journal = new AttemptJournal({ platform: i.platform, env: view, homeDir: i.homeDir, probe: this.probe, ...(hooks.attemptLock !== undefined ? { lock: hooks.attemptLock } : {}) });
  }

  folders(make: () => AttemptFolders): AttemptFolders {
    return (this.#folders ??= make());
  }

  inOrder<T>(f: () => Promise<T>): Promise<T> {
    const next = this.#last.then(f);
    this.#last = next.catch(() => undefined);
    return next;
  }
}

export class LiveGate {
  readonly policy: LivePolicy;
  readonly hooks: LiveHooks;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly platform: NodeJS.Platform;
  readonly profile: LiveProfile;
  readonly #i: LiveGateInputs;
  readonly #auth: LiveAuthorization;
  readonly #approved: readonly ApprovedExecutableIdentity[];
  readonly #shared: SharedAttempts;
  readonly #probe: MetadataProbe;
  readonly #journal: AttemptJournal;
  readonly #now: () => Date;
  #checks: LiveCheck[];
  #checkedAt: Date | null = null;
  #facts: LaunchFacts | null = null;
  #running: Promise<LiveStatus> | null = null;
  #closed = false;

  constructor(provider: LiveProvider, i: LiveGateInputs, shared: SharedAttempts, hooks: LiveHooks = {}) {
    this.profile = PROFILES[provider];
    this.#i = i;
    this.hooks = hooks;
    this.policy = i.policies[provider];
    if (!(this.policy.providerTimeoutMs <= PROVIDER_TIMEOUT_MS[provider])) throw new Error(`the time limit for ${provider} is longer than the approved one`);
    this.env = i.env;
    this.platform = i.platform;
    this.#auth = { claude: hooks.authorization, codex: hooks.codexAuthorization, grok: hooks.grokAuthorization }[provider] ?? this.profile.authorization;
    this.#approved = (hooks.approvedIdentities ?? APPROVED_EXECUTABLE_IDENTITIES).filter((a) => a.provider === provider);
    this.#now = i.now ?? (() => new Date());
    this.#shared = shared;
    this.#probe = shared.probe;
    this.#journal = shared.journal;
    this.#checks = this.#initial();
  }

  status(): LiveStatus {
    this.#budgetLine(); // a launch since the last check has used one call (A-052-02)
    return { ready: this.blocker() === null, checking: this.#running !== null, checkedAt: this.#checkedAt?.toISOString() ?? null, checks: this.#checks.map((c) => ({ ...c })), callBudget: this.#auth.callBudget, callsUsed: this.#used() };
  }

  /** Why a live Ask cannot start now, or null. Passive. */
  blocker(): { code: string; message: string } | null {
    const no = (message: string): { code: string; message: string } => ({ code: 'live_not_ready', message });
    const bad = this.#checks.find((c) => c.state === 'missing' || c.state === 'blocked');
    if (bad !== undefined) return no(`Live mode is not available. ${bad.label}: ${bad.detail}`);
    if (this.#running !== null) return no('The readiness check is still running.');
    if (this.#facts === null || this.#checkedAt === null) return no('Check readiness before sending a live question.');
    if (this.#now().getTime() - this.#checkedAt.getTime() > READINESS_VALID_MS) return no('The last readiness check is too old. Check readiness again.');
    return null;
  }

  /** Every attempt makes the last answer stale. */
  invalidate(): void {
    this.#facts = null;
    this.#checkedAt = null;
  }

  /** One complete pass; concurrent requests share it. */
  check(): Promise<LiveStatus> {
    if (this.#running !== null) return this.#running;
    const run = this.#shared.inOrder(() => this.#pass())
      .catch(() => {
        this.#facts = null;
        this.#set('journal', 'blocked', 'The check ended unexpectedly. Nothing was started.');
      })
      .then(() => {
        this.#running = null;
        this.#checkedAt = this.#now();
        return this.status();
      });
    this.#running = run;
    return run;
  }

  /** For the adapter: a fresh pass right before the launch, or the reason there is none. */
  async launchFacts(): Promise<{ ok: true; facts: LaunchFacts } | { ok: false; note: string }> {
    if (this.#running !== null) await this.#running;
    this.invalidate();
    const s = await this.check();
    const facts = this.#facts as LaunchFacts | null;
    if (facts !== null && s.ready) return { ok: true, facts };
    return { ok: false, note: this.blocker()?.message ?? 'The live checks did not pass.' };
  }

  /** Eric's decisions on a live Council (014A). */
  get councilAuthorization(): CouncilAuthorization {
    return this.hooks.councilAuthorization ?? COUNCIL_AUTHORIZATION;
  }

  /** Authorized launches that are left, or null until the attempt record has been read. */
  remaining(): number | null {
    const used = this.#used();
    return used === null ? null : Math.max(0, this.#auth.callBudget - used);
  }

  /** The approved model, or null; for display. */
  get model(): string | null {
    return this.#auth.model;
  }

  /** Nothing can be launched afterwards. The attempt journal is shared, so the service releases it. */
  async close(): Promise<void> {
    this.#closed = true;
    this.invalidate();
    await this.#running?.catch(() => undefined);
    this.#facts = null;
  }

  // ------------------------------------------------------------

  #initial(): LiveCheck[] {
    const checks = (Object.entries(labelsOf(this.profile)) as [CheckId, string][]).map(([id, label]): LiveCheck => ({ id, label, state: 'not-checked', detail: 'Not checked yet.' }));
    this.#checks = checks;
    this.#authorizations();
    return this.#checks;
  }

  #set(id: CheckId, state: LiveCheckState, detail: string): void {
    this.#checks = this.#checks.map((c) => (c.id === id ? { ...c, state, detail } : c));
  }

  /** The reviewed constants. Returns true when nothing is missing or invalid; a value of the wrong kind counts as missing. */
  #authorizations(): boolean {
    const a = this.#auth;
    const model = a.model;
    const modelOk = model !== null && this.profile.modelName.test(model);
    const approvedOk = this.#approved.length > 0;
    const isolationOk = typeof a.nativeIsolationRecord === 'string' && a.nativeIsolationRecord.trim() !== '';
    const signInOk = a.signInConfirmed === true;
    this.#set('isolation', isolationOk ? 'ok' : 'missing', isolationOk ? 'Passed and accepted.' : 'The Windows test of this version has not been accepted yet. It must pass before any live call.');
    this.#set('signin', signInOk ? 'ok' : 'missing', signInOk ? 'Confirmed by Eric. Boardroom does not read the sign-in.' : 'Not confirmed. Sign-in follows its own reviewed procedure.');
    this.#set('model', modelOk ? 'ok' : 'missing', modelOk ? `Requests ${model}${this.profile.reasoning === null ? '' : `, ${this.profile.reasoning} reasoning effort`}.` : 'No model has been chosen.');
    this.#set('identity', approvedOk ? 'ok' : 'missing', approvedOk ? 'An exact program version is approved.' : 'No program version has been approved for running.');
    this.#budgetLine();
    return isolationOk && signInOk && modelOk && approvedOk && this.#budgetOk;
  }

  get #budgetOk(): boolean {
    return Number.isSafeInteger(this.#auth.callBudget) && this.#auth.callBudget >= 1;
  }

  /** From the same count as callsUsed, so the checklist and the headline always agree. The last word before a launch stays with #overBudget. */
  #budgetLine(): void {
    const a = this.#auth;
    const used = this.#used();
    if (!this.#budgetOk) this.#set('budget', 'missing', 'No live call is authorized.');
    else if (used !== null && used >= a.callBudget) this.#set('budget', 'blocked', `All ${a.callBudget} authorized call(s) are used.`);
    else this.#set('budget', used === null ? 'not-checked' : 'ok', used === null ? `${a.callBudget} authorized; use not checked yet.` : `${a.callBudget - used} of ${a.callBudget} left.`);
  }

  /** This provider's launches in the journal. Entries from before 012A name no provider: only Claude Code could be started then. */
  #dispatched(r: AttemptRegistry): number {
    return r.attempts().filter((a) => a.dispatched && (r.getRun(a.runId)?.provider ?? 'claude') === this.profile.id).length;
  }

  /** Launches that count against the budget: dispatched in the journal, or remembered by the database, whichever is more. */
  #used(): number | null {
    const r = this.#journal.registry;
    return r === null ? null : Math.max(this.#dispatched(r), this.#i.recordedLaunches(this.profile.id));
  }

  async #pass(): Promise<void> {
    this.#facts = null;
    this.#initial();
    if (this.#closed) return;
    const authorized = this.#authorizations();
    if (this.#i.platform !== 'win32') {
      this.#set('executable', 'blocked', 'Live mode needs Windows.');
      return;
    }
    const { platform, env, homeDir, repoRoot, workRoot } = this.#i;
    const h = this.hooks;
    const P = this.profile;
    const named = P.id === 'claude' ? this.#i.claudeProgram : undefined;

    const a = await assessReadiness({
      platform, env, homeDir, repoRoot, workRootOverride: workRoot, probe: this.#probe, approvedIdentities: this.#approved,
      ...(named !== undefined ? { explicitExecutables: { claude: named } } : {}),
      ...(h.attempt?.workRootIo !== undefined ? { workRootIo: h.attempt.workRootIo } : {}),
      ...(h.attempt?.writerPresence !== undefined ? { journalWriterPresence: h.attempt.writerPresence } : {}),
    });
    const c = a.providers.find((p) => p.provider === P.id)!;
    const e = a.environment;

    const id = c.executable.identity;
    const match = this.#approved.find((x) => x.sha256 === id?.sha256);
    const version = match?.version ?? '';
    const which = named !== undefined ? 'The program named with --claude-program' : 'The installed program';
    if (c.executable.status !== 'NATIVE_VERIFIED' || c.executable.selected === null || id?.sha256 === null || id === null) this.#set('executable', 'blocked', named !== undefined ? `${which} could not be verified. The installed one is not used in its place.` : `No single, signed ${P.program} program could be verified.`);
    else if (this.#approved.length === 0) this.#set('executable', 'ok', `Signed by the expected publisher (identity ${id.sha256Prefix ?? 'unknown'}). This does not approve it.`);
    else if (c.executable.authorization.approval !== 'MATCHES_APPROVED_IDENTITY') this.#set('executable', 'blocked', `${which} is not ${this.#approved.length > 1 ? 'an' : 'the'} approved version. It was not run.`);
    else if (match?.onlyWhenNamed === true && named === undefined) this.#set('executable', 'blocked', `The installed program is version ${version}, which is approved only when it is named with --claude-program. It was not run.`);
    else if (P.id === 'claude' && programTooOld(this.#auth.model ?? '', version)) this.#set('executable', 'blocked', `Version ${version} is too old for the approved model.`);
    else this.#set('executable', 'ok', `Signed by the expected publisher and identical to the approved version ${version}${named !== undefined ? ', named with --claude-program' : ''}.`);

    this.#set('billing', c.billing.status === 'CLEAR' ? 'ok' : 'blocked', c.billing.status === 'CLEAR' ? `No setting that could route ${P.name} to paid API use.` : `Environment names that could cause API billing: ${c.billing.blockingNames.join(', ') || 'unclear'}. Start Boardroom from a window without them.`);

    const view = createEnvView(env, platform);
    const init = await previewHomeInit({ provider: P.id, platform, env: view, homeDir, repoRoot, probe: this.#probe }, h.homeInit ?? {});
    const homeOk = init.state === 'ALREADY_INITIALIZED' && c.home.path !== null && c.home.status === 'INITIALIZED' && c.home.privacy.privacy === 'PRIVATE';
    this.#set('home', homeOk ? 'ok' : 'blocked', homeOk ? 'Created by Boardroom, unchanged and private.' : `The dedicated ${P.name} folder is missing, changed or not private.`);
    if (homeOk) {
      const cfg = homeConfigProblem(c.home.path!, P.id);
      this.#set('config', cfg.problem === null ? 'ok' : 'blocked', cfg.problem === null ? `Only Boardroom's settings and ${P.program}'s own files (${cfg.providerManaged}).` : homeConfigText(cfg.problem, P.id));
      const parts = id?.sha256 == null ? null : programPartsProblem(P.id, id.sha256, c.home.path!, h.programParts);
      if (parts !== null && this.#checks.find((x) => x.id === 'executable')!.state === 'ok') this.#set('executable', 'blocked', programPartsText(parts));
    }
    const clear = P.outsideClear(e, view);
    this.#set('overrides', clear ? 'ok' : 'blocked', clear ? P.outsideText.clear : P.outsideText.found);

    this.#set('workroot', e.workRoot.status === 'OK' && e.workRoot.ownershipEvidence === 'journal' ? 'ok' : 'blocked', e.workRoot.status === 'OK' ? 'Created by Boardroom and private.' : `Not usable (${e.workRoot.status}).`);
    const isolation = e.workingDirectory.isolation;
    this.#set('clean', isolation === 'NO_CONTAMINATION_FOUND' ? 'ok' : 'blocked', isolation === 'NO_CONTAMINATION_FOUND' ? 'No instruction files above the work folder.' : 'Instruction files above the work folder, or it could not be checked.');

    const environmentOk = this.#checks.every((x) => x.state !== 'blocked');
    if (!authorized || !environmentOk) {
      const why = authorized ? 'Not checked while something above is blocked.' : 'Not opened until live calls are authorized.';
      this.#set('journal', 'not-checked', why);
      this.#set('folders', 'not-checked', why);
      return;
    }

    const j = await this.#journal.open();
    if (!j.ok) {
      this.#set('journal', 'blocked', `The private attempt record cannot be used (${j.reason}).`);
      return;
    }
    if (j.registry.integrity().status !== 'ok') {
      this.#set('journal', 'blocked', 'The private attempt record is damaged. It is kept as it is for review.');
      return;
    }
    this.#set('journal', 'ok', 'Private, and held by this Boardroom window only.');
    this.#authorizations(); // the budget line now knows the journal

    const folders = this.#shared.folders(() => new AttemptFolders({ workRoot, platform, env, homeDir, repoRoot, registry: j.registry }, { probe: this.#probe, ...h.attempt }));
    let blocker = (await folders.status()).blocker;
    if (blocker === 'startup-pass-needed') blocker = (await folders.startup()).blocker;
    if (blocker === null && j.registry.hasUnresolvedWork()) blocker = 'processes-unresolved';
    this.#set('folders', blocker === null ? 'ok' : 'blocked', blocker === null ? 'Nothing is left that blocks a new attempt.' : `An earlier attempt needs review first (${blocker}).`);
    if (this.#closed || this.#checks.some((x) => x.state !== 'ok')) return;

    const home = c.home.path!;
    const executablePath = c.executable.selected!;
    const sha256 = id!.sha256!;
    this.#facts = {
      provider: P.id, executablePath, sha256, version, home, model: this.#auth.model!, registry: j.registry, isolation: folders,
      revalidate: () => (this.#closed ? 'live-gate-closed' : !this.#journal.unchanged() ? 'attempt-journal-replaced' : (homeConfigProblem(home, P.id).problem ?? programPartsProblem(P.id, sha256, home, h.programParts) ?? this.#overBudget(j.registry))),
      changed: () => [verifyIdentityBeforeExecution(executablePath, sha256).ok ? null : ('program-changed' as const), homeConfigProblem(home, P.id).problem, programPartsProblem(P.id, sha256, home, h.programParts)].filter((c) => c !== null),
    };
  }

  /** The reservation being launched is not dispatched yet, so it is not counted here. */
  #overBudget(registry: AttemptRegistry): string | null {
    return this.#dispatched(registry) >= this.#auth.callBudget || (this.#used() ?? 0) >= this.#auth.callBudget ? 'live-budget-used' : null;
  }
}

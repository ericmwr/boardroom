/**
 * The real Claude Code adapter (Assignment 011A).
 *
 * One invoke is at most one launch of the approved, unmodified executable, in
 * the dedicated home, through the harness (src/m0/spawn-attempt.ts) with
 * attempt isolation and the Windows Job Object launcher. The complete gate
 * runs again first. There is no retry, no other provider, no other account and
 * no other billing route: every failure is returned as it is.
 *
 * Boardroom never reads, copies or asks for a credential. Whether Claude Code
 * is signed in is learned only from its own answer.
 */
import type { AdapterOutcome, IntegrityEvidence, InvokeRequest, InvokeResult, ProbeResult, ProviderAdapter } from '../app/providers/contract.ts';
import { buildChildEnv } from '../m0/child-env.ts';
import { runAttempt } from '../m0/spawn-attempt.ts';
import type { AttemptResult, Outcome } from '../m0/types.ts';
import { claudeArguments, isPinnedModel } from './arguments.ts';
import { changedDuringAttempt, type LiveGate } from './gate.ts';

const OUTCOMES: Readonly<Record<Outcome, { outcome: AdapterOutcome; note: string }>> = {
  success: { outcome: 'success', note: '' },
  refusal: { outcome: 'refusal', note: 'Claude declined to answer.' },
  invalid_output: { outcome: 'invalid_response', note: 'Claude Code returned output that was incomplete, too large or not in the expected form.' },
  timed_out: { outcome: 'timed_out', note: 'Claude Code did not finish in time and was stopped.' },
  cancelled: { outcome: 'cancelled', note: 'Stopped by you.' },
  login_required: { outcome: 'login_required', note: 'Claude Code reports that it is not signed in, or that the sign-in has expired. Boardroom never signs in for you.' },
  quota_reached: { outcome: 'quota_reached', note: 'Claude Code reports that your plan\'s usage limit is reached. Nothing else was tried.' },
  unavailable: { outcome: 'unavailable', note: 'Claude Code could not be started.' },
  unsupported: { outcome: 'unavailable', note: 'A safety check refused the launch.' },
  blocked_billing: { outcome: 'unavailable', note: 'The billing check refused the launch because it could lead to API charges.' },
  interrupted: { outcome: 'unknown_failure', note: 'Claude Code ended unexpectedly.' },
  unknown_failure: { outcome: 'unknown_failure', note: 'Claude Code reported an error.' },
  rejected_duplicate: { outcome: 'unavailable', note: 'This attempt was already used.' },
  blocked_unresolved_work: { outcome: 'unavailable', note: 'An earlier attempt has not been accounted for.' },
  budget_exhausted: { outcome: 'unavailable', note: 'This attempt was already used.' },
  run_paused: { outcome: 'unavailable', note: 'This attempt was already used.' },
  rejected_input: { outcome: 'invalid_response', note: 'The question is too long to send.' },
  blocked_isolation: { outcome: 'unavailable', note: 'The work folder or an earlier attempt folder blocks a new launch.' },
};

/** What the harness proved about one attempt. Anything it did not prove stays unknown. */
function evidenceOf(r: AttemptResult): IntegrityEvidence {
  const c = r.diagnostics.containment;
  const contained = r.accepted && r.workdir?.eligible === true && r.treeTerminated === true && c !== null && c.basis === 'job-empty' && c.launcherHashVerified && c.providerInJob === true && c.protocolViolation === null;
  return {
    source: 'process',
    processTree: r.treeTerminated === true ? 'terminated' : r.treeTerminated === false ? 'survivors' : 'unknown',
    containment: contained ? 'job-object-contained' : 'unknown',
    unresolvedWork: r.treeTerminated === false || r.treeTerminated === 'unknown',
    protocolViolation: c !== null && c.protocolViolation !== null,
    outputTruncated: r.diagnostics.stdoutTruncated,
  };
}

const NO_PROCESS: IntegrityEvidence = { source: 'process', processTree: 'unknown', containment: 'unknown', unresolvedWork: false, protocolViolation: false, outputTruncated: false };

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'claude' as const;
  readonly simulated = false;
  readonly #gate: LiveGate;

  constructor(gate: LiveGate) {
    this.#gate = gate;
  }

  /** Passive: the gate's last answer. */
  async probe(): Promise<ProbeResult> {
    const b = this.#gate.blocker();
    return b === null ? { available: true } : { available: false, reason: b.message };
  }

  async invoke(q: InvokeRequest): Promise<InvokeResult> {
    const ids = { attemptId: q.attemptId, runId: q.runId };
    const none = (outcome: AdapterOutcome, note: string): InvokeResult => ({ ...ids, outcome, integrity: NO_PROCESS, note });
    const policy = this.#gate.policy;
    if (q.mode !== 'ask' || q.turn !== 1 || q.role !== 'ask') return none('unsupported', 'Live mode supports one Ask only.');
    try {
      const ready = await this.#gate.launchFacts();
      if (q.signal.aborted) return none('cancelled', 'Stopped before Claude Code was started.');
      if (!ready.ok) return none('unavailable', ready.note);
      const f = ready.facts;
      const args = claudeArguments(f.model);
      f.registry.createRun(q.runId, 1);
      const h = this.#gate.hooks;
      const r = await runAttempt(
        {
          runId: q.runId, turnKey: q.attemptId, provider: 'claude', outputFormat: 'claude',
          executable: { name: 'claude', absolutePath: f.executablePath, launcherKind: 'exe', source: 'explicit', isShim: false, otherCandidates: [] },
          args, stdinText: q.prompt,
          env: buildChildEnv({ parentEnv: this.#gate.env, provider: 'claude', providerHome: f.home }),
          parentEnvNames: Object.keys(this.#gate.env), providerHome: f.home,
          deadlineMs: policy.providerTimeoutMs, maxStdinBytes: policy.maxPromptBytes, maxStdoutBytes: policy.maxStdoutBytes, maxStderrBytes: policy.maxStderrBytes,
          signal: q.signal,
        },
        {
          registry: f.registry, isolation: f.isolation, workRoot: '', platform: this.#gate.platform,
          policy: { mode: 'approved-provider', provider: 'claude', executablePath: f.executablePath, sha256: f.sha256, args, revalidate: f.revalidate },
          ...(h.containment !== undefined ? { containment: h.containment } : {}),
          ...(h.terminateDeps !== undefined ? { terminateDeps: h.terminateDeps } : {}),
          ...(h.verifyTimeoutMs !== undefined ? { verifyTimeoutMs: h.verifyTimeoutMs } : {}),
        },
      );
      return this.#result(ids, r, f.model, r.dispatched && changedDuringAttempt(f));
    } finally {
      this.#gate.invalidate();
    }
  }

  #result(ids: { attemptId: string; runId: string }, r: AttemptResult, model: string, changed: boolean): InvokeResult {
    const { outcome, note } = OUTCOMES[r.outcome];
    const code = r.diagnostics.reasons[0];
    const integrity = evidenceOf(r);
    const base = { ...ids, integrity };
    if (changed) return { ...base, outcome: 'unknown_failure', note: 'The Claude program or its settings changed during the attempt, so the answer was withheld.' };
    if (r.outcome === 'success' && !r.accepted) return { ...base, outcome: 'unknown_failure', note: `The answer was withheld because the attempt could not be verified afterwards (${r.workdir?.eligibilityReason ?? 'not-accepted'}).` };
    const models = r.reportedModels ?? [];
    if (r.outcome === 'success' && models.length > 0 && !models.some((m) => isPinnedModel(m, model))) return { ...base, outcome: 'invalid_response', note: 'Claude Code reported a different model than the one approved, so the answer was withheld.' };
    const reportedModel = models.length > 0 ? { reportedModel: models.join(', ') } : {};
    if (r.outcome === 'success') return { ...base, outcome, ...reportedModel, ...(r.replyText !== undefined ? { replyText: r.replyText } : {}) };
    return { ...base, outcome, ...reportedModel, note: code !== undefined && /^[a-z0-9:-]{1,80}$/.test(code) ? `${note} (${code})` : note };
  }
}

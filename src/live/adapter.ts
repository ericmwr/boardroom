/**
 * The real provider adapter (Assignment 011A for Claude Code, 012A for Codex,
 * 013A for Grok Build):
 * one launch site for every live provider; the differences are in profile.ts.
 *
 * One invoke is at most one launch of the approved, unmodified executable, in
 * the dedicated home, through the harness (src/m0/spawn-attempt.ts) with
 * attempt isolation and the Windows Job Object launcher. The complete gate
 * runs again first. There is no retry, no other provider, no other account and
 * no other billing route: every failure is returned as it is. What Codex and
 * Grok Build may repeat inside one launch is described in the 012A record (X-3)
 * and the 013A record (G-6).
 *
 * Boardroom never reads, copies or asks for a credential. Whether the
 * program is signed in is learned only from its own answer.
 */
import { COUNCIL_PLAN } from '../app/plan.ts';
import type { AdapterOutcome, AttemptStageName, IntegrityEvidence, InvokeRequest, InvokeResult, ProbeResult, ProviderAdapter } from '../app/providers/contract.ts';
import { buildChildEnv } from '../m0/child-env.ts';
import { codexSaysNotSignedIn, grokSaysNotSignedIn } from '../m0/output-parse.ts';
import { runAttempt } from '../m0/spawn-attempt.ts';
import type { AttemptResult, Outcome } from '../m0/types.ts';
import { attemptEvidence, findingsOf } from './attempt-evidence.ts';
import { automaticProblem, councilProblem } from './council-policy.ts';
import type { ChangeCode, LiveGate } from './gate.ts';
import type { LiveProvider } from './home-config.ts';
import type { LiveProfile } from './profile.ts';

const outcomes = ({ name, program }: LiveProfile, timeoutMs: number): Readonly<Record<Outcome, { outcome: AdapterOutcome; note: string }>> => ({
  success: { outcome: 'success', note: '' },
  refusal: { outcome: 'refusal', note: `${name} declined to answer.` },
  invalid_output: { outcome: 'invalid_response', note: `${program} returned output that was incomplete, too large or not in the expected form.` },
  timed_out: { outcome: 'timed_out', note: `${program} did not finish within ${Math.round(timeoutMs / 1000)} seconds and was stopped.` },
  cancelled: { outcome: 'cancelled', note: 'Stopped by you.' },
  login_required: { outcome: 'login_required', note: `${program} reports that it is not signed in, or that the sign-in has expired. Boardroom never signs in for you.` },
  quota_reached: { outcome: 'quota_reached', note: `${program} reports that your plan's usage limit is reached. Nothing else was tried.` },
  unavailable: { outcome: 'unavailable', note: `${program} could not be started.` },
  unsupported: { outcome: 'unavailable', note: 'A safety check refused the launch.' },
  blocked_billing: { outcome: 'unavailable', note: 'The billing check refused the launch because it could lead to API charges.' },
  interrupted: { outcome: 'unknown_failure', note: `${program} ended unexpectedly.` },
  unknown_failure: { outcome: 'unknown_failure', note: `${program} reported an error.` },
  rejected_duplicate: { outcome: 'unavailable', note: 'This attempt was already used.' },
  blocked_unresolved_work: { outcome: 'unavailable', note: 'An earlier attempt has not been accounted for.' },
  budget_exhausted: { outcome: 'unavailable', note: 'This attempt was already used.' },
  run_paused: { outcome: 'unavailable', note: 'This attempt was already used.' },
  rejected_input: { outcome: 'invalid_response', note: 'The question is too long to send.' },
  blocked_isolation: { outcome: 'unavailable', note: 'The work folder or an earlier attempt folder blocks a new launch.' },
});

/** What the harness proved about one attempt. Anything it did not prove stays unknown. */
function evidenceOf(r: AttemptResult): IntegrityEvidence {
  const c = r.diagnostics.containment;
  // What the launcher proved stays true when the answer is missing or withheld for another reason (A-056-03).
  const contained = r.treeTerminated === true && c !== null && c.basis === 'job-empty' && c.launcherHashVerified && c.providerInJob === true && c.protocolViolation === null;
  return {
    source: 'process',
    processTree: r.treeTerminated === true ? 'terminated' : r.treeTerminated === false ? 'survivors' : 'unknown',
    containment: contained ? 'job-object-contained' : 'unknown',
    unresolvedWork: r.treeTerminated === false || r.treeTerminated === 'unknown',
    protocolViolation: c !== null && c.protocolViolation !== null,
    outputTruncated: r.diagnostics.stdoutTruncated,
  };
}

/** What the output rules (parseClaudeLive, parseCodexLive, parseGrokLive) and the model check found, in Eric's words. The code follows in brackets. */
function withheldNote(code: string, { name, program }: LiveProfile): string {
  if (code === 'answer-cut-off') return `${name}'s answer was cut off at a length limit, so it was withheld.`;
  if (code === 'tool-requested') return `${name} asked to use a tool, which is not allowed here, so the answer was withheld.`;
  if (code === 'tools-offered' || code === 'connector-offered') return `${program} had tools or connections switched on that are not allowed here, so the answer was withheld.`;
  if (code === 'sign-in-not-subscription') return `${program} did not use your subscription sign-in, so the answer was withheld. Check your account for a charge.`;
  if (code === 'model-rerouted') return `${program} reported that another model answered than the one approved, so the answer was withheld.`;
  if (code === 'model-not-approved' || code === 'model-mixed') return `${program} reported a different model than the one approved, so the answer was withheld.`;
  if (code.startsWith('model-')) return `${program} did not report clearly that only the approved model answered, so the answer was withheld.`;
  if (code === 'warning-reported' || code === 'error-reported') return `${program} reported a problem together with its answer, so the answer was withheld.`;
  return `${program} did not report one complete answer, so it was withheld.`;
}
/** Model names for the attempt record. Shortened only here, after the decision. */
function recordedModels(models: readonly string[]): string {
  return models.length <= 8 ? models.join(', ') : `${models.slice(0, 8).join(', ')} and ${models.length - 8} more`;
}

const NO_PROCESS: IntegrityEvidence = { source: 'process', processTree: 'unknown', containment: 'unknown', unresolvedWork: false, protocolViolation: false, outputTruncated: false };

/** Extra words for provider errors whose cause Codex or Grok Build names. Fixed text; the provider's own message is never shown. */
const CAUSES: Readonly<Record<string, string>> = {
  'subscription-restricted': ' It says that your plan or workspace may not use this. Boardroom changes no plan and buys nothing.',
  'model-unavailable': ' It says that the approved model is not available to your account.',
  'provider-busy': ' The service was busy or limited the request; this is not your plan\'s usage limit.',
  'context-too-long': ' The question was too long for the model.',
};

export class LiveAdapter implements ProviderAdapter {
  readonly id: LiveProvider;
  readonly simulated = false;
  readonly #gate: LiveGate;

  constructor(gate: LiveGate) {
    this.#gate = gate;
    this.id = gate.profile.id;
  }

  /** Passive: the gate's last answer. */
  async probe(): Promise<ProbeResult> {
    const b = this.#gate.blocker();
    return b === null ? { available: true } : { available: false, reason: b.message };
  }

  async invoke(q: InvokeRequest): Promise<InvokeResult> {
    const ids = { attemptId: q.attemptId, runId: q.runId };
    const none = (outcome: AdapterOutcome, note: string): InvokeResult => ({ ...ids, outcome, integrity: NO_PROCESS, note });
    const { policy, profile } = this.#gate;
    const say = (stage: AttemptStageName): void => q.onStage?.(stage);
    if (q.mode === 'council') {
      // Checked here once more: nothing above this line can make an undecided Council run.
      const undecided = (q.automatic === true ? automaticProblem : councilProblem)(this.#gate.councilAuthorization);
      if (undecided !== null) return none('unsupported', undecided.message);
      if (!COUNCIL_PLAN.some((p) => p.turn === q.turn && p.role === q.role && p.speaker === this.id)) return none('unsupported', 'This turn is not in the fixed Council plan.');
    } else if (q.mode !== 'ask' || q.turn !== 1 || q.role !== 'ask') return none('unsupported', 'Live mode supports one Ask or the fixed Council only.');
    const form = profile.promptProblem(q.prompt);
    if (form !== null) return none('unsupported', `The prepared text does not have the form ${profile.name} needs, so nothing was started. (${form})`);
    // Each launch is a run of its own in the attempt record: one provider, one attempt, nothing to repeat.
    const launchRun = q.mode === 'council' ? `${q.runId}-t${q.turn}` : q.runId;
    try {
      say('checking');
      const ready = await this.#gate.launchFacts();
      if (q.signal.aborted) return none('cancelled', `Stopped before ${profile.program} was started.`);
      if (!ready.ok) return none('unavailable', ready.note);
      const f = ready.facts;
      const args = profile.args(f.model);
      f.registry.createRun(launchRun, 1, profile.id);
      const h = this.#gate.hooks;
      const r = await runAttempt(
        {
          runId: launchRun, turnKey: q.attemptId, provider: profile.id, outputFormat: profile.outputFormat,
          executable: { name: profile.id, absolutePath: f.executablePath, launcherKind: 'exe', source: 'explicit', isShim: false, otherCandidates: [] },
          args, stdinText: q.prompt,
          env: buildChildEnv({ parentEnv: this.#gate.env, provider: profile.id, providerHome: f.home }),
          parentEnvNames: Object.keys(this.#gate.env), providerHome: f.home,
          deadlineMs: policy.providerTimeoutMs, maxStdinBytes: policy.maxPromptBytes, maxStdoutBytes: policy.maxStdoutBytes, maxStderrBytes: policy.maxStderrBytes,
          signal: q.signal,
        },
        {
          onStage: say, registry: f.registry, isolation: f.isolation, workRoot: '', platform: this.#gate.platform,
          policy: { mode: 'approved-provider', provider: profile.id, executablePath: f.executablePath, sha256: f.sha256, args, revalidate: f.revalidate },
          ...(h.containment !== undefined ? { containment: h.containment } : {}),
          ...(h.terminateDeps !== undefined ? { terminateDeps: h.terminateDeps } : {}),
          ...(h.verifyTimeoutMs !== undefined ? { verifyTimeoutMs: h.verifyTimeoutMs } : {}),
        },
      );
      return this.#result(ids, r, f.model, r.dispatched ? f.changed() : []);
    } finally {
      this.#gate.invalidate();
    }
  }

  /** The outcome first, then what was found next to it: neither ever hides the other. */
  #result(ids: { attemptId: string; runId: string }, r: AttemptResult, model: string, changes: readonly ChangeCode[]): InvokeResult {
    const found = findingsOf(r, changes, this.#gate.profile);
    const primary = this.#outcome(r, model, changes.length > 0);
    const more = primary.outcome === 'success' ? [] : [...found.map((f) => f.text), ...(r.dispatched ? ['No answer was accepted.'] : [])];
    const note = [primary.note, ...more].filter((t) => t !== undefined && t !== '').join(' ');
    return { ...ids, integrity: evidenceOf(r), ...primary, ...(note !== '' ? { note } : {}), evidence: attemptEvidence(r, primary.outcome, found, this.#gate.profile.requestedTransport) };
  }

  #outcome(r: AttemptResult, model: string, changed: boolean): Pick<InvokeResult, 'outcome' | 'note' | 'replyText' | 'reportedModel'> {
    const P = this.#gate.profile;
    // Without a sign-in Codex and Grok can print nothing but a line on standard error; the line itself is never shown or kept.
    const saysSignedOut = { claude: () => false, codex: codexSaysNotSignedIn, grok: grokSaysNotSignedIn }[P.id];
    const signedOut = r.outcome === 'unknown_failure' && r.diagnostics.stdoutBytes === 0 && saysSignedOut(r.diagnostics.stderrExcerpt);
    const { outcome, note } = outcomes(P, this.#gate.policy.providerTimeoutMs)[signedOut ? 'login_required' : r.outcome];
    const code = r.diagnostics.reasons[0];
    if (r.outcome === 'success') {
      const reportedModel = r.reportedModels !== undefined ? { reportedModel: recordedModels(r.reportedModels) } : P.reportsModel || !r.accepted ? {} : { reportedModel: `${model} (requested; ${P.program} does not report the model)` };
      if (!r.accepted) return { outcome: 'integrity_failed', ...reportedModel, note: `${P.name} answered, but the attempt could not be verified afterwards, so the answer was withheld (${r.workdir?.eligibilityReason ?? 'not-accepted'}).` };
      const problem = P.modelProblem(r.reportedModels, model);
      if (problem !== null) return { outcome: 'invalid_response', ...reportedModel, note: `${withheldNote(problem, P)} (${problem})` };
      if (changed) return { outcome: 'integrity_failed', ...reportedModel, note: `${P.name} answered, but its program or folder changed during the attempt, so the answer was withheld.` };
      return { outcome, ...reportedModel, ...(r.replyText !== undefined ? { replyText: r.replyText } : {}) };
    }
    const found = r.diagnostics.parseNote;
    if (r.outcome === 'invalid_output' && !r.diagnostics.stdoutTruncated && found !== null && /^[a-z-]{1,40}$/.test(found)) return { outcome, note: `${withheldNote(found, P)} (${found})` };
    const cause = P.id !== 'claude' && r.outcome === 'unknown_failure' && found !== null ? CAUSES[found] : undefined;
    if (cause !== undefined) return { outcome, note: `${note}${cause} (${found})` };
    return { outcome, note: code !== undefined && /^[a-z0-9:-]{1,80}$/.test(code) ? `${note} (${code})` : note };
  }
}

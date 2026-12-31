/**
 * Starts the approved Claude Code for one investigation (Assignment 016D-1).
 * The launch goes the same way as every live question: the complete gate, the
 * approved unmodified program, the dedicated home, an empty attempt folder,
 * the Job Object launcher and the same budget. What is different is listed in
 * investigation-arguments.ts and in the answer rules of
 * src/m0/claude-investigation.ts.
 *
 * It is switched off while investigation-policy.ts has no value for Claude.
 */
import type { InvestigationLauncher, LaunchReport, LaunchRequest } from '../investigation/runner.ts';
import { LIMITS } from '../investigation/limits.ts';
import { buildChildEnv } from '../m0/child-env.ts';
import { READER_TICKET_VARIABLE } from '../m0/claude-investigation.ts';
import { runAttempt } from '../m0/spawn-attempt.ts';
import type { AttemptResult } from '../m0/types.ts';
import { modelProblem } from './arguments.ts';
import { attemptEvidence, findingsOf } from './attempt-evidence.ts';
import { programTooOld } from './claude-program.ts';
import type { ChangeCode, LaunchFacts, LiveGate } from './gate.ts';
import { claudeInvestigationArguments } from './investigation-arguments.ts';
import { INVESTIGATION_AUTHORIZATION, INVESTIGATION_RUN, type InvestigationAuthorizations, investigationProblem } from './investigation-policy.ts';
import { OutputWatch } from './output-watch.ts';

/** The report repeats every result as JSON (up to 400 KB) beside its own lines. Longer output is cut and the answer withheld. */
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const LAUNCHES_USED = 'investigation-launches-used';

export class ClaudeInvestigationLauncher implements InvestigationLauncher {
  readonly id = 'claude';
  readonly program = 'Claude Code';
  readonly model: string;
  readonly #gate: LiveGate;
  readonly #authorizations: InvestigationAuthorizations;

  /** `authorizations` is for tests only; the application's own start never supplies it. */
  constructor(gate: LiveGate, authorizations: InvestigationAuthorizations = INVESTIGATION_AUTHORIZATION) {
    const problem = gate.profile.id !== 'claude' ? 'investigation-not-built' : investigationProblem('claude', authorizations);
    if (problem !== null) throw new Error(problem);
    this.#gate = gate;
    this.#authorizations = authorizations;
    this.model = authorizations.claude!.model;
  }

  /** Launches of investigations in the attempt record, over all time. */
  #used(f: LaunchFacts): number {
    return f.registry.attempts().filter((a) => a.dispatched && INVESTIGATION_RUN.test(a.runId)).length;
  }

  async launch(q: LaunchRequest): Promise<LaunchReport> {
    const none = (outcome: LaunchReport['outcome'], code: string): LaunchReport => ({ started: false, outcome, code, answer: null, reportedModel: null, calls: undefined, evidence: {} });
    const problem = investigationProblem('claude', this.#authorizations);
    if (problem !== null) return none('failed', problem);
    if (!INVESTIGATION_RUN.test(q.investigationId)) return none('failed', 'investigation-number-not-valid');
    if (!(q.deadlineMs <= LIMITS.seconds * 1000)) return none('failed', 'limits-not-approved');
    const { policy, profile, hooks: h, env, platform } = this.#gate;
    const permitted = this.#authorizations.claude!.launches;
    try {
      const ready = await this.#gate.launchFacts();
      if (q.signal.aborted) return none('cancelled', 'stopped-before-start');
      if (!ready.ok) return none('failed', 'live-checks-not-passed');
      const f = ready.facts;
      if (programTooOld(this.model, f.version)) return none('failed', 'program-too-old-for-model');
      if (this.#used(f) >= permitted) return none('failed', LAUNCHES_USED);
      const args = claudeInvestigationArguments(this.model, q.url);
      f.registry.createRun(q.investigationId, 1, 'claude');
      const watch = new OutputWatch(this.model, { checked: q.onToolsChecked, foreign: q.onForeign, finished: q.onFinished });
      const r = await runAttempt(
        {
          runId: q.investigationId, turnKey: q.investigationId, provider: 'claude', outputFormat: 'claude-investigation',
          executable: { name: 'claude', absolutePath: f.executablePath, launcherKind: 'exe', source: 'explicit', isShim: false, otherCandidates: [] },
          args, stdinText: q.prompt,
          env: buildChildEnv({ parentEnv: env, provider: 'claude', providerHome: f.home, extra: { [READER_TICKET_VARIABLE]: q.secret } }),
          parentEnvNames: Object.keys(env), providerHome: f.home,
          deadlineMs: q.deadlineMs, maxStdinBytes: policy.maxPromptBytes, maxStdoutBytes: MAX_OUTPUT_BYTES, maxStderrBytes: policy.maxStderrBytes,
          signal: q.signal,
        },
        {
          onStage: (s) => {
            if (s === 'starting') q.onLaunch();
          },
          onOutput: (chunk) => watch.push(chunk),
          redactLiterals: [q.secret],
          registry: f.registry, isolation: f.isolation, workRoot: '', platform,
          policy: { mode: 'approved-provider', provider: 'claude', executablePath: f.executablePath, sha256: f.sha256, args, revalidate: () => f.revalidate() ?? (this.#used(f) >= permitted ? LAUNCHES_USED : null) },
          ...(h.containment !== undefined ? { containment: h.containment } : {}),
          ...(h.terminateDeps !== undefined ? { terminateDeps: h.terminateDeps } : {}),
          ...(h.verifyTimeoutMs !== undefined ? { verifyTimeoutMs: h.verifyTimeoutMs } : {}),
        },
      );
      const report = this.#report(r, r.dispatched ? f.changed() : [], profile);
      return { ...report, evidence: { ...report.evidence, startReport: watch.start, unknownEvent: watch.unknownEvent } };
    } finally {
      this.#gate.invalidate();
    }
  }

  #report(r: AttemptResult, changes: readonly ChangeCode[], profile: LiveGate['profile']): LaunchReport {
    const found = findingsOf(r, changes, profile);
    const make = (outcome: LaunchReport['outcome'], code: string | null, answer: string | null = null): LaunchReport => ({
      started: r.dispatched, outcome, code, answer, reportedModel: r.reportedModels?.slice(0, 8).join(', ') ?? null, calls: r.reportedCalls,
      evidence: { ...attemptEvidence(r, outcome === 'answer' ? 'success' : outcome === 'refusal' ? 'refusal' : outcome === 'timed_out' ? 'timed_out' : outcome === 'cancelled' ? 'cancelled' : outcome === 'withheld' ? 'invalid_response' : r.outcome === 'login_required' ? 'login_required' : r.outcome === 'quota_reached' ? 'quota_reached' : 'unknown_failure', found, null) },
    });
    const note = r.diagnostics.parseNote;
    const reason = r.diagnostics.reasons[0];
    const code = note !== null && /^[a-z-]{1,40}$/.test(note) ? note : reason !== undefined && /^[a-z0-9:-]{1,80}$/.test(reason) ? reason : r.outcome.replaceAll('_', '-');
    switch (r.outcome) {
      case 'success': {
        if (!r.accepted) return make('withheld', r.workdir?.eligibilityReason ?? 'not-accepted');
        const m = modelProblem(r.reportedModels, this.model);
        if (m !== null) return make('withheld', m);
        // The program, its home or its folder is not as it was: the answer may be right, but it cannot be relied on.
        if (found.length > 0) return make('withheld', found[0]!.code);
        return r.replyText === undefined ? make('withheld', 'answer-missing') : make('answer', null, r.replyText);
      }
      case 'refusal':
        return make('refusal', 'declined');
      case 'timed_out':
        return make('timed_out', 'time-limit');
      case 'cancelled':
        return make('cancelled', 'stopped');
      case 'invalid_output':
        return make('withheld', r.diagnostics.stdoutTruncated ? 'output-too-long' : code);
      default:
        return make('failed', code);
    }
  }
}

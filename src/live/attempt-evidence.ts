/**
 * What one live attempt showed, for the attempt record (Assignment 013C):
 * one primary classification, independent secondary findings, times and counts.
 *
 * The primary outcome and the findings never replace each other (A-056-03): a
 * timeout stays a timeout when the provider's folder also changed. Everything
 * here is a number or a fixed code; nothing the provider wrote, no path and no
 * name from a folder can get in.
 */
import { startLinesOnly } from '../app/evidence.ts';
import type { AdapterOutcome, AttemptEvidence, AttemptFinding } from '../app/providers/contract.ts';
import type { AttemptResult } from '../m0/types.ts';
import type { ChangeCode } from './gate.ts';
import type { LiveProfile } from './profile.ts';

function changeText(code: ChangeCode, { name }: LiveProfile): string {
  switch (code) {
    case 'program-changed':
      return `The ${name} program file changed during the attempt.`;
    case 'home-configuration-added':
      return `Its provider folder also changed during the attempt: it now holds instructions, settings or extensions that Boardroom did not create.`;
    case 'home-unknown-entry':
      return `Its provider folder also changed during the attempt: it now holds something that has not been reviewed.`;
    case 'home-configuration-changed':
      return `Boardroom's own ${name} settings were changed during the attempt.`;
    case 'home-entry-unexpected':
      return `Its provider folder also changed during the attempt: a known file or folder no longer has the reviewed form.`;
    case 'home-not-listed':
      return `Its provider folder could not be checked after the attempt.`;
    default:
      return `Further ${name} program files changed during the attempt or could not be checked afterwards.`;
  }
}

/** Integrity findings next to the outcome, whatever the outcome is. */
export function findingsOf(r: AttemptResult, changes: readonly ChangeCode[], profile: LiveProfile): AttemptFinding[] {
  const out: AttemptFinding[] = changes.map((code) => ({ code, text: changeText(code, profile) }));
  if (r.treeTerminated === false || r.treeTerminated === 'unknown') out.push({ code: 'processes-not-settled', text: `Boardroom could not confirm that every ${profile.program} process has ended, so new live questions are blocked.` });
  if (r.workdir !== undefined && (!r.workdir.removed || r.workdir.verdict !== 'verified')) out.push({ code: 'work-folder-not-clean', text: 'The private work folder of this attempt could not be verified and removed completely.' });
  return out;
}

/** The next failure must name its stage: before the program, before any output, during the answer, or its content. */
function classify(r: AttemptResult, outcome: AdapterOutcome, code: string | null): string {
  const a = r.diagnostics.activity;
  switch (outcome) {
    case 'success':
      return 'answered';
    case 'timed_out':
      if (a.inputClosedAt === null) return 'timeout-at-start';
      if (a.firstOutputAt === null) return a.errorSigns.includes('asks-for-input') ? 'timeout-asking-for-input' : 'timeout-without-any-output';
      if (a.terminalEventSeen) return 'timeout-after-the-final-line';
      if (a.answerText === 'printed') return 'timeout-after-the-answer-text';
      if (a.answerText === 'started') return 'timeout-during-the-answer';
      return startLinesOnly(a.events) ? 'timeout-after-start-lines-only' : 'timeout-before-any-answer-text';
    case 'login_required':
      return 'sign-in-refused';
    case 'quota_reached':
      return 'usage-limit';
    case 'cancelled':
      return 'stopped';
    case 'unavailable':
    case 'unsupported':
      return r.dispatched ? 'launch-failed' : 'not-launched';
    case 'invalid_response':
      return 'answer-not-valid';
    case 'integrity_failed':
      return 'answer-withheld-after-checks';
    default:
      if (code === 'subscription-restricted') return 'plan-refused';
      if (code === 'model-unavailable') return 'model-refused';
      return a.firstOutputAt === null ? 'ended-without-output' : 'provider-error';
  }
}

const since = (from: string | null, to: string | null): number | null => (from === null || to === null ? null : Math.max(0, Date.parse(to) - Date.parse(from)));

export function attemptEvidence(r: AttemptResult, outcome: AdapterOutcome, findings: readonly AttemptFinding[], requestedTransport: string | null): AttemptEvidence {
  const d = r.diagnostics;
  const a = d.activity;
  const c = d.containment;
  const code = d.parseNote !== null && /^[a-z-]{1,40}$/.test(d.parseNote) ? d.parseNote : null;
  return {
    primary: classify(r, outcome, code),
    code,
    findings: findings.map((f) => ({ ...f })),
    launched: r.dispatched,
    processStartedAt: a.processStartedAt,
    questionHandedOverMs: since(a.processStartedAt, a.inputClosedAt),
    firstOutputMs: since(a.processStartedAt, a.firstOutputAt),
    lastOutputMs: since(a.processStartedAt, a.lastOutputAt),
    endedMs: since(a.processStartedAt, d.exitObservedAt ?? d.deadlineReachedAt ?? d.cancelRequestedAt),
    endedByItself: d.exitObservedAt !== null && d.deadlineReachedAt === null && d.cancelRequestedAt === null,
    exitCode: r.exitCode,
    outputBytes: d.stdoutBytes,
    errorBytes: d.stderrBytes,
    events: { ...a.events },
    terminalEventSeen: a.terminalEventSeen,
    answerText: a.answerText,
    errorSigns: [...a.errorSigns],
    requestedTransport,
    processesAtEnd: c?.activeAtProviderExit ?? c?.jobMembersTotal ?? null,
    processesSettled: r.treeTerminated === true || r.treeTerminated === 'not-needed',
    workFolderRemoved: r.workdir?.removed ?? null,
  };
}

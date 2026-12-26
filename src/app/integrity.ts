/**
 * Response eligibility (Assignment 006A, M1; requirement accepted in 004A.4).
 *
 * A reply becomes eligible for the shared transcript and for downstream
 * provider context only when every check below passes. Otherwise it is stored
 * on its attempt (withheld), the attempt still counts against the budget, and
 * it is never retried automatically.
 *
 * Policy 'simulated' accepts simulated evidence from a simulated adapter. It
 * proves nothing about real process or Windows containment. Policy 'process'
 * states what a production adapter must supply; the coordinator selects it for
 * live runs (011A) and never for any other.
 */
import type { InvokeResult, IntegrityEvidence } from './providers/contract.ts';

export type IntegrityPolicy = 'simulated' | 'process';

export const DEFAULT_MAX_REPLY_CHARS = 32_000;

export interface EligibilityDecision {
  eligible: boolean;
  /** Plain-language reasons; empty when eligible. */
  reasons: string[];
}

export function evidenceProblems(e: IntegrityEvidence | undefined, policy: IntegrityPolicy): string[] {
  if (e === undefined || e === null || typeof e !== 'object') return ['no integrity evidence'];
  const p: string[] = [];
  if (e.unresolvedWork !== false) p.push('unresolved work reported');
  if (e.protocolViolation !== false) p.push('protocol violation reported');
  if (e.outputTruncated !== false) p.push('output truncated');
  if (policy === 'simulated') {
    if (e.source !== 'simulated') p.push('non-simulated evidence under the simulated policy');
    if (e.containment !== 'simulated') p.push(`containment "${String(e.containment)}" is not simulated evidence`);
    if (e.processTree !== 'not-applicable') p.push(`process tree "${String(e.processTree)}" reported by a simulated adapter`);
  } else {
    if (e.source !== 'process') p.push('production policy needs process evidence');
    if (e.containment !== 'job-object-contained') p.push(`containment "${String(e.containment)}"`);
    if (e.processTree !== 'terminated') p.push(`process tree "${String(e.processTree)}"`);
  }
  return p;
}

export function decideEligibility(params: {
  result: InvokeResult;
  expected: { attemptId: string; runId: string };
  policy: IntegrityPolicy;
  maxReplyChars?: number;
}): EligibilityDecision {
  const { result, expected } = params;
  const reasons: string[] = [];
  if (result.attemptId !== expected.attemptId || result.runId !== expected.runId) reasons.push('result does not match the dispatched run and attempt IDs');
  if (result.outcome !== 'success') reasons.push(`outcome ${result.outcome}`);
  const text = result.replyText;
  if (typeof text !== 'string' || text.trim().length === 0) reasons.push('empty reply');
  else {
    if (text.length > (params.maxReplyChars ?? DEFAULT_MAX_REPLY_CHARS)) reasons.push('reply exceeds the output bound');
    if (text.includes('\u0000')) reasons.push('reply contains NUL characters');
  }
  reasons.push(...evidenceProblems(result.integrity, params.policy));
  return { eligible: reasons.length === 0, reasons };
}

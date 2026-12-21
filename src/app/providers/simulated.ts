/**
 * Simulated provider adapters (Assignment 006A, M1).
 *
 * In-process only: no child process, no network, no authentication, no real
 * provider. Each reply is a deterministic fixture. A shared SimulationControl
 * injects behaviours per turn so tests and the demo can exercise refusal,
 * failure, timeout, cancellation, late results, integrity failure and quota
 * exhaustion through the real coordinator.
 */
import type { IntegrityEvidence, InvokeRequest, InvokeResult, ProbeResult, ProviderAdapter, ProviderId } from './contract.ts';
import { fixtureReply } from './fixtures.ts';

export type SimBehavior =
  | 'reply' // success after the delay; honours cancellation
  | 'refusal'
  | 'failure'
  | 'hang' // never answers; only the coordinator's deadline or Stop ends it (timeout case)
  | 'late' // ignores cancellation and the deadline; answers after lateMs
  | 'integrity-failure' // a reply, with evidence of unresolved work and a protocol violation
  | 'quota'
  | 'login-required'
  | 'invalid-response' // empty reply text
  | 'id-mismatch' // echoes a different attempt ID
  | 'throw'; // the adapter throws

export const SIM_BEHAVIORS: readonly SimBehavior[] = ['reply', 'refusal', 'failure', 'hang', 'late', 'integrity-failure', 'quota', 'login-required', 'invalid-response', 'id-mismatch', 'throw'];

export interface SimulationControl {
  /** Delay before a reply, in milliseconds. */
  delayMs: number;
  /** Delay of a 'late' result, in milliseconds. */
  lateMs: number;
  /** Behaviour per turn number; anything absent is 'reply'. Applies to every run until changed. */
  faults: Map<number, SimBehavior>;
  /** Every request any simulated adapter received, in order (for tests and the demo's audit view). */
  calls: InvokeRequest[];
  /** Results delivered after the request was aborted. */
  lateDeliveries: number;
}

export function newSimulationControl(init: Partial<Pick<SimulationControl, 'delayMs' | 'lateMs'>> = {}): SimulationControl {
  return { delayMs: init.delayMs ?? 0, lateMs: init.lateMs ?? 50, faults: new Map(), calls: [], lateDeliveries: 0 };
}

export const SIMULATED_EVIDENCE: Readonly<IntegrityEvidence> = Object.freeze({
  source: 'simulated',
  processTree: 'not-applicable',
  containment: 'simulated',
  unresolvedWork: false,
  protocolViolation: false,
  outputTruncated: false,
});

function sleep(ms: number, signal?: AbortSignal): Promise<'done' | 'aborted'> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) return resolve('aborted');
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve('done');
    }, ms);
    const onAbort = (): void => {
      clearTimeout(t);
      resolve('aborted');
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class SimulatedAdapter implements ProviderAdapter {
  readonly id: ProviderId;
  readonly simulated = true;
  readonly control: SimulationControl;

  constructor(id: ProviderId, control: SimulationControl) {
    this.id = id;
    this.control = control;
  }

  async probe(): Promise<ProbeResult> {
    return { available: true };
  }

  async invoke(req: InvokeRequest): Promise<InvokeResult> {
    this.control.calls.push(req);
    const behavior = this.control.faults.get(req.turn) ?? 'reply';
    const base = { attemptId: req.attemptId, runId: req.runId, reportedModel: `simulated-${this.id}`, integrity: { ...SIMULATED_EVIDENCE } };
    const cancelled = (): InvokeResult => ({ ...base, outcome: 'cancelled' });

    if (behavior === 'late') {
      // Ignores the signal on purpose: the coordinator must reject what arrives after Stop or the deadline.
      await sleep(this.control.lateMs);
      if (req.signal.aborted) this.control.lateDeliveries++;
      return { ...base, outcome: 'success', replyText: fixtureReply(this.id, req) };
    }
    if (behavior === 'hang') {
      await new Promise<void>((resolve) => {
        if (req.signal.aborted) return resolve();
        req.signal.addEventListener('abort', () => resolve(), { once: true });
      });
      return cancelled();
    }
    if ((await sleep(this.control.delayMs, req.signal)) === 'aborted') return cancelled();
    switch (behavior) {
      case 'reply':
        return { ...base, outcome: 'success', replyText: fixtureReply(this.id, req) };
      case 'refusal':
        return { ...base, outcome: 'refusal', replyText: 'Simulated refusal: this simulated provider declines to answer.' };
      case 'failure':
        return { ...base, outcome: 'failed' };
      case 'integrity-failure':
        return { ...base, outcome: 'success', replyText: fixtureReply(this.id, req), integrity: { ...SIMULATED_EVIDENCE, unresolvedWork: true, protocolViolation: true } };
      case 'quota':
        return { ...base, outcome: 'quota_reached' };
      case 'login-required':
        return { ...base, outcome: 'login_required' };
      case 'invalid-response':
        return { ...base, outcome: 'success', replyText: '' };
      case 'id-mismatch':
        return { ...base, attemptId: `${req.attemptId}-forged`, outcome: 'success', replyText: fixtureReply(this.id, req) };
      case 'throw':
        throw new Error('simulated adapter crash');
    }
  }
}

export function simulatedAdapters(control: SimulationControl): Record<ProviderId, SimulatedAdapter> {
  return { codex: new SimulatedAdapter('codex', control), claude: new SimulatedAdapter('claude', control), grok: new SimulatedAdapter('grok', control) };
}

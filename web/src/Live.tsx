/** Live Claude mode: availability, readiness checks and the confirmation of a live question (Assignment 011A). */
import type { ApiLive, ApiLiveCheck } from '../../src/server/api-types.ts';
import { Check, Cross } from './icons.tsx';
import { plural, time } from './format.ts';

export type Execution = 'simulated' | 'live';

const STATE_TEXT: Record<ApiLiveCheck['state'], string> = { ok: 'passed', missing: 'waiting', blocked: 'blocked', 'not-checked': 'not checked' };

/** Simulated or Live for the next discussion. Live cannot be chosen before every check has passed. */
export function ExecutionSwitch({ value, live, onChange }: { value: Execution; live: ApiLive; onChange: (e: Execution) => void }) {
  return (
    <div className="seg seg-execution" role="radiogroup" aria-label="Simulated or live">
      <button type="button" role="radio" aria-checked={value === 'simulated'} className={`seg-btn ${value === 'simulated' ? 'is-on' : ''}`} onClick={() => onChange('simulated')} title="Replies are labelled simulations. Nothing leaves this computer.">
        Simulated
      </button>
      <button type="button" role="radio" aria-checked={value === 'live'} className={`seg-btn seg-live ${value === 'live' ? 'is-on' : ''}`} disabled={!live.ready && value !== 'live'} onClick={() => onChange('live')}
        title={live.ready ? 'Send one question to the real Claude Code. You approve the exact text first.' : `Live is off. ${live.reason ?? ''}`}>
        Live
      </button>
    </div>
  );
}

function checkIcon(s: ApiLiveCheck['state']) {
  if (s === 'ok') return <Check />;
  if (s === 'blocked') return <Cross />;
  return null;
}

export function LivePanel({ live, busy, runActive, onCheck }: { live: ApiLive; busy: boolean; runActive: boolean; onCheck: () => void }) {
  const open = live.checks.filter((c) => c.state !== 'ok').length;
  return (
    <div className="insp-section live-section" aria-label="Live Claude">
      <h3 className="insp-h">Live Claude</h3>
      <div className={`live-state ${live.ready ? 'is-ready' : ''}`} role="status">
        {live.checking ? 'Checking…' : live.ready ? 'Ready for one question' : live.checks.length > 0 && live.checks.every((c) => c.state === 'ok') ? 'Needs a new check' : 'Off'}
      </div>
      {!live.checking && live.reason !== null && <p className="muted small">{live.reason}</p>}
      {live.configured && (
        <>
          <p className="small">
            {live.callsUsed === null ? `${plural(live.callBudget, 'live call')} authorized.` : `${plural(Math.max(0, live.callBudget - live.callsUsed), 'live call')} left of ${live.callBudget}.`}
            <span className="muted"> Codex, Grok and Council stay simulated.</span>
          </p>
          <details className="live-checks">
            <summary>{open === 0 ? `All ${live.checks.length} checks passed` : `${open} of ${live.checks.length} checks open`}</summary>
            <ul>
              {live.checks.map((c) => (
                <li key={c.id} className={`lc lc-${c.state}`}>
                  <span className="lc-dot" aria-hidden="true">{checkIcon(c.state)}</span>
                  <span><strong>{c.label}</strong> <span className="sr-only">({STATE_TEXT[c.state]})</span><br /><span className="muted">{c.detail}</span></span>
                </li>
              ))}
            </ul>
          </details>
          <button type="button" className="btn btn-small" disabled={busy || live.checking || runActive} onClick={onCheck} title={runActive ? 'Wait until the running discussion has ended' : 'Runs only local checks. Claude is not started or contacted.'}>
            {live.checking ? 'Checking…' : 'Check readiness'}
          </button>
          {live.checkedAt !== null && <span className="muted small live-when"> Last check {time(live.checkedAt)}</span>}
        </>
      )}
    </div>
  );
}

/** Titles for the end of a live Ask, by what happened to its one attempt. */
const LIVE_END: Record<string, string> = {
  timed_out: 'Timed out.', refusal: 'Claude declined to answer.', login_required: 'Claude sign-in needed.', quota_reached: 'Usage limit reached.', unavailable: 'Claude Code was not available.',
  invalid_response: 'No usable answer.', integrity_failed: 'Answer withheld.', cancelled: 'Stopped.', unknown_failure: 'Claude Code did not finish.', unsupported: 'Not supported.',
};
export function liveEndTitle(outcome: string | null | undefined): string {
  return LIVE_END[outcome ?? ''] ?? 'No answer.';
}

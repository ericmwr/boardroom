/** Live mode: availability and readiness checks of Claude, Codex and Grok, each on its own (Assignments 011A, 012A, 013A). */
import type { ApiAppState, ApiLive, ApiLiveCheck, ApiLiveProvider, ApiProviderId } from '../../src/server/api-types.ts';
import { Check, Cross } from './icons.tsx';
import { plural, PROVIDER_FULL, PROVIDER_NAME, time } from './format.ts';

export type Execution = 'simulated' | 'live';
export type LiveStates = ApiAppState['live'];

export const LIVE_PROVIDERS: readonly ApiLiveProvider[] = ['claude', 'codex', 'grok'];
export const isLiveProvider = (p: ApiProviderId): p is ApiLiveProvider => LIVE_PROVIDERS.includes(p);
/** Who receives a live question, and under which plan. */
export const RECIPIENT: Record<ApiLiveProvider, { company: string; plan: string; terms: string }> = {
  claude: { company: 'Anthropic', plan: 'Claude plan', terms: 'Anthropic may keep it under its own terms.' },
  codex: { company: 'OpenAI', plan: 'ChatGPT plan', terms: 'OpenAI may keep it under its own terms and, depending on your ChatGPT data settings, use it to improve its models.' },
  grok: { company: 'xAI', plan: 'SuperGrok or X subscription', terms: 'xAI may keep it under its own terms and, depending on your Grok and Cursor data settings, use it to improve its models. Grok Build signs in through Cursor and may also send it through Cursor\'s service. It also saves its own copy of the conversation in the dedicated Grok folder on this computer.' },
};

const STATE_TEXT: Record<ApiLiveCheck['state'], string> = { ok: 'passed', missing: 'waiting', blocked: 'blocked', 'not-checked': 'not checked' };

/** Simulated or Live for the next discussion. Live cannot be chosen before every check has passed for at least one provider. */
export function ExecutionSwitch({ value, live, onChange }: { value: Execution; live: LiveStates; onChange: (e: Execution) => void }) {
  const ready = LIVE_PROVIDERS.filter((p) => live[p].ready);
  return (
    <div className="seg seg-execution" role="radiogroup" aria-label="Simulated or live">
      <button type="button" role="radio" aria-checked={value === 'simulated'} className={`seg-btn ${value === 'simulated' ? 'is-on' : ''}`} onClick={() => onChange('simulated')} title="Replies are labelled simulations. Nothing leaves this computer.">
        Simulated
      </button>
      <button type="button" role="radio" aria-checked={value === 'live'} className={`seg-btn seg-live ${value === 'live' ? 'is-on' : ''}`} disabled={ready.length === 0 && value !== 'live'} onClick={() => onChange('live')}
        title={ready.length > 0 ? `Send one question to the real ${ready.map((p) => PROVIDER_FULL[p]).join(' or ')}. You approve the exact text first.` : `Live is off. ${LIVE_PROVIDERS.map((p) => `${PROVIDER_NAME[p]}: ${live[p].reason ?? ''}`).join(' ')}`}>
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

/** One provider's readiness at a time; looking at it starts nothing. */
export function LivePanel({ states, provider, onProvider, busy, runActive, onCheck }: { states: LiveStates; provider: ApiLiveProvider; onProvider: (p: ApiLiveProvider) => void; busy: boolean; runActive: boolean; onCheck: () => void }) {
  const live: ApiLive = states[provider];
  const name = PROVIDER_NAME[provider];
  const open = live.checks.filter((c) => c.state !== 'ok').length;
  return (
    <div className="insp-section live-section" aria-label={`Live ${name}`}>
      <h3 className="insp-h">Live {name}</h3>
      <div className="seg seg-providers live-tabs" role="tablist" aria-label="Live provider">
        {LIVE_PROVIDERS.map((p) => (
          <button key={p} type="button" role="tab" aria-selected={p === provider} className={`seg-btn prov-${p} ${p === provider ? 'is-on' : ''}`} onClick={() => onProvider(p)}>
            {PROVIDER_NAME[p]}
          </button>
        ))}
      </div>
      <div className={`live-state ${live.ready ? 'is-ready' : ''}`} role="status">
        {live.checking ? 'Checking…' : live.ready ? 'Ready for one question' : live.checks.length > 0 && live.checks.every((c) => c.state === 'ok') ? 'Needs a new check' : 'Off'}
      </div>
      {!live.checking && live.reason !== null && <p className="muted small">{live.reason}</p>}
      {live.configured && (
        <>
          <p className="small">
            {live.callsUsed === null ? `${plural(live.callBudget, 'live call')} authorized.` : `${plural(Math.max(0, live.callBudget - live.callsUsed), 'live call')} left of ${live.callBudget}.`}
            <span className="muted"> Only for {name}. Council stays simulated.</span>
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
          <button type="button" className="btn btn-small" disabled={busy || live.checking || runActive} onClick={onCheck} title={runActive ? 'Wait until the running discussion has ended' : `Runs only local checks. ${name} is not started or contacted.`}>
            {live.checking ? 'Checking…' : 'Check readiness'}
          </button>
          {live.checkedAt !== null && <span className="muted small live-when"> Last check {time(live.checkedAt)}</span>}
        </>
      )}
    </div>
  );
}

/** Titles for the end of a live Ask, by what happened to its one attempt. */
const liveEnd = (name: string, program: string): Record<string, string> => ({
  timed_out: 'Timed out.', refusal: `${name} declined to answer.`, login_required: `${name} sign-in needed.`, quota_reached: 'Usage limit reached.', unavailable: `${program} was not available.`,
  invalid_response: 'No usable answer.', integrity_failed: 'Answer withheld.', cancelled: 'Stopped.', unknown_failure: `${program} did not finish.`, unsupported: 'Not supported.',
});
export function liveEndTitle(outcome: string | null | undefined, provider: ApiProviderId): string {
  return liveEnd(PROVIDER_NAME[provider], PROVIDER_FULL[provider])[outcome ?? ''] ?? 'No answer.';
}

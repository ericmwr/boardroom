/** Live mode: availability and readiness checks of Claude, Codex and Grok, each on its own (Assignments 011A, 012A, 013A). */
import type { ApiAppState, ApiAttemptEvidence, ApiAttemptStage, ApiLive, ApiLiveCheck, ApiLiveProvider, ApiProviderId } from '../../src/server/api-types.ts';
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
export function LivePanel({ states, provider, onProvider, busy, runActive, councilOn, onCheck }: { states: LiveStates; councilOn: boolean; provider: ApiLiveProvider; onProvider: (p: ApiLiveProvider) => void; busy: boolean; runActive: boolean; onCheck: () => void }) {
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
        {live.checking ? 'Checking…' : runActive ? 'A discussion is running' : live.ready ? 'Ready for one question' : live.checks.length > 0 && live.checks.every((c) => c.state === 'ok') ? 'Needs a new check' : 'Off'}
      </div>
      {!live.checking && !runActive && live.reason !== null && <p className="muted small">{live.reason}</p>}
      {live.configured && (
        <>
          <p className="small">
            {live.callsUsed === null ? `${plural(live.callBudget, 'live call')} authorized.` : `${plural(Math.max(0, live.callBudget - live.callsUsed), 'live call')} left of ${live.callBudget}.`}
            <span className="muted"> Only for {name}. {councilOn ? 'A Council needs two.' : 'Council stays simulated.'}</span>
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

/** What Boardroom is doing during a live attempt. Real steps only; none of them claims that the model is working. */
export const STAGES: readonly ApiAttemptStage[] = ['checking', 'preparing', 'starting', 'waiting', 'ending'];
export function stageText(stage: ApiAttemptStage, provider: ApiProviderId): string {
  const program = PROVIDER_FULL[provider];
  return {
    checking: 'Checking readiness once more', preparing: 'Preparing a private work folder', starting: `Starting ${program}`,
    waiting: `${program} is running; waiting for its answer`, ending: `Ending ${program}, checking the result and cleaning up`,
  }[stage];
}

const PRIMARY: Record<string, string> = {
  'timeout-at-start': 'It did not get far enough to receive the question.', 'timeout-asking-for-input': 'It seems to have waited for an input that nobody can give here.',
  'timeout-without-any-output': 'It received the question but printed nothing at all.', 'timeout-after-start-lines-only': 'It started and reported that it was ready, but no part of an answer arrived.',
  'timeout-before-any-answer-text': 'It printed technical lines, but no part of an answer arrived.', 'timeout-during-the-answer': 'It had begun to print its answer but did not finish.',
  'timeout-after-the-answer-text': 'It had printed answer text, but never reported that the answer was complete.',
  'timeout-after-the-final-line': 'It printed its final line but did not end.', 'ended-without-output': 'It ended without printing anything.', 'launch-failed': 'It could not be started safely.', 'not-launched': 'It was not started, so no live call was used.',
};
const seconds = (ms: number | null): string => (ms === null ? 'not seen' : `${(ms / 1000).toFixed(1)} s`);

/** Technical details of a failed live attempt: numbers and fixed codes, for a review. */
export function AttemptDetails({ evidence: e }: { evidence: ApiAttemptEvidence }) {
  const rows: [string, string][] = [
    ['Classification', e.primary], ...(e.code === null ? [] : [['Reported cause', e.code] as [string, string]]),
    ['Also found', e.findings.map((f) => f.code).join(', ') || 'nothing'],
    ['Question handed over', seconds(e.questionHandedOverMs)], ['First output', seconds(e.firstOutputMs)], ['Last output', seconds(e.lastOutputMs)],
    ['Ended', e.launched ? `${seconds(e.endedMs)}, ${e.endedByItself ? `by itself${e.exitCode === null ? '' : ` (code ${e.exitCode})`}` : 'stopped by Boardroom'}` : 'never started'],
    ['Output', `${e.outputBytes.toLocaleString()} bytes; error output ${e.errorBytes.toLocaleString()} bytes`],
    ['Recognized lines', Object.entries(e.events).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'], ['Final line seen', e.terminalEventSeen ? 'yes' : 'no'],
    ...(e.answerText === undefined ? [] : [['Answer text', { none: 'none', started: 'begun, not complete', printed: 'printed' }[e.answerText]] as [string, string]]),
    ...(e.requestedTransport == null ? [] : [['Requested connection', `${e.requestedTransport} (what was used is not reported)`] as [string, string]]),
    ['Error output is about', e.errorSigns.join(', ') || 'nothing recognized'],
    ['Processes at the end', e.processesAtEnd === null ? 'not seen' : String(e.processesAtEnd)], ['All processes ended', e.processesSettled ? 'yes' : 'not confirmed'],
    ['Work folder removed', e.workFolderRemoved === null ? 'none was made' : e.workFolderRemoved ? 'yes' : 'no'],
  ];
  return (
    <>
      {PRIMARY[e.primary] !== undefined && <div className="small">{PRIMARY[e.primary]}</div>}
      <details className="attempt-details">
        <summary>Technical details</summary>
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </details>
    </>
  );
}

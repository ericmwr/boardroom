/**
 * The live Council in the browser (Assignment 014A): why it is available or
 * not, the review before it starts, and Eric's decision on every single turn.
 * Nothing here decides anything: the server checks every approval again.
 */
import { useEffect, useState } from 'react';
import type { ApiAppState, ApiCouncil, ApiLiveProvider, ApiProviderId, ApiRun, ApiStartPreview, ApiSynthesis } from '../../src/server/api-types.ts';
import { Modal } from './Dialogs.tsx';
import { LIVE_PROVIDERS, RECIPIENT } from './Live.tsx';
import { Alert, Check } from './icons.tsx';
import { clock, plural, PROVIDER_FULL, PROVIDER_NAME, ROLE_LONG, time } from './format.ts';

export const councilAuthorized = (c: ApiCouncil): boolean => c.decisions.length > 0 && c.decisions.every((d) => d.recorded);
const turnsText = (sees: readonly number[]): string => (sees.length === 1 ? `the answer of turn ${sees[0]}` : `the answers of turns ${sees.slice(0, -1).join(', ')} and ${sees.at(-1)}`);
/** What a planned turn receives, in words. */
export const receives = (sees: readonly number[]): string => (sees.length === 0 ? 'only your question' : `your question and ${turnsText(sees)}`);

function Launches({ council }: { council: ApiCouncil }) {
  return (
    <table className="launches">
      <caption className="sr-only">Live launches of each provider</caption>
      <thead><tr><th scope="col">Launches</th><th scope="col">Used</th><th scope="col">Left</th><th scope="col">Needed</th></tr></thead>
      <tbody>
        {council.providers.map((p) => {
          const short = p.remaining !== null && p.remaining < (p.reserved > 0 ? p.reserved : p.needed);
          return (
            <tr key={p.provider}>
              <th scope="row" className={`name-${p.provider}`}>{PROVIDER_NAME[p.provider]}</th>
              <td>{p.used === null ? '?' : p.used} of {p.authorized}</td>
              <td className={short ? 'warn' : ''}>{p.remaining === null ? 'not read yet' : p.remaining}</td>
              <td>{p.reserved > 0 ? `${p.reserved} held` : p.needed}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Always visible, so that the switched-off state explains itself. Looking at it starts nothing. */
export function CouncilPanel({ council, live, run, busy, runActive, onCheckAll }: { council: ApiCouncil; live: ApiAppState['live']; run: ApiRun | null; busy: boolean; runActive: boolean; onCheckAll: () => void }) {
  const on = councilAuthorized(council);
  const checking = LIVE_PROVIDERS.some((p) => live[p].checking);
  const recorded = council.decisions.filter((d) => d.recorded).length;
  const active = run !== null && run.phase !== null;
  return (
    <div className="insp-section council-section" aria-label="Live Council">
      <h3 className="insp-h">Live Council</h3>
      <div className={`live-state ${council.available || active ? 'is-ready' : ''}`} role="status">
        {checking ? 'Checking…' : active ? 'Running, one approved turn at a time' : runActive ? 'A discussion is running' : council.available ? 'Ready for one Council' : on ? 'Not ready' : 'Switched off'}
      </div>
      {!runActive && !checking && !council.available && council.reasons[0] !== undefined && <p className="muted small">{council.reasons[0]}</p>}
      {council.configured && <Launches council={council} />}
      {run?.working != null && <p className="muted small">Working time {clock(run.working.usedMs / 1000)} of at most {clock(run.working.limitMs / 1000)}. Your reading time does not count.</p>}
      {council.decisions.length > 0 && (
        <details className="council-checks">
          <summary>{recorded} of {council.decisions.length} decisions recorded</summary>
          <ul>
            {council.decisions.map((d) => (
              <li key={d.id} className={`lc ${d.recorded ? 'lc-ok' : 'lc-missing'}`}>
                <span className="lc-dot" aria-hidden="true">{d.recorded ? <Check /> : null}</span>
                <span><strong>{d.label}</strong> <span className="sr-only">({d.recorded ? 'recorded' : 'not recorded'})</span><br /><span className="muted">{d.question}</span></span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {council.configured && !runActive && (
        <button type="button" className="btn btn-small" disabled={busy || checking} onClick={onCheckAll} title="Runs only local checks, one provider after the other. No provider is started or contacted.">{checking ? 'Checking…' : 'Check all three'}</button>
      )}
      {!on && <p className="muted small">The simulated Council works as before.</p>}
    </div>
  );
}

/** Who gives whose answers to whom, in the order it happens. */
const SHARING: { to: ApiProviderId; text: string }[] = [
  { to: 'grok', text: 'turn 4 receives the answers of Codex (OpenAI) and Claude (Anthropic).' },
  { to: 'claude', text: 'turn 5 receives the critique by Grok (xAI), which may quote Codex.' },
  { to: 'codex', text: 'turn 6 receives every answer of Claude and Grok.' },
];

export function CouncilStartDialog({ preview, council, busy, onCancel, onConfirm }: { preview: Extract<ApiStartPreview, { ok: true }>; council: ApiCouncil; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const [approved, setApproved] = useState(false);
  const blocked = preview.blockers.length > 0;
  return (
    <Modal title="Start a live Council?" onClose={onCancel} wide>
      <div className="live-notice" role="note">
        <Alert size={16} />
        <span><strong>Starting sends nothing yet.</strong> Before each of the six turns you see the exact text and decide whether it is sent. Three companies are involved, and answers of one are given to another.</span>
      </div>
      {blocked && <div className="blockers" role="alert">{preview.blockers.map((b, i) => <div key={i}><Alert size={14} /> {b.message}</div>)}</div>}
      <h3 className="pv-h">Your question</h3>
      <div className="pv-box pv-question">{preview.question}</div>
      <div className="pv-grid">
        <div>
          <h3 className="pv-h">Six turns, in this order</h3>
          <ol className="pv-plan council-plan">
            {preview.plan.map((t) => (
              <li key={t.turn}><span className={`name-${t.speaker}`}>{PROVIDER_NAME[t.speaker]}</span> · {ROLE_LONG[t.role as keyof typeof ROLE_LONG]}<br /><span className="muted small">Receives {receives(t.sees)}.</span></li>
            ))}
          </ol>
        </div>
        <div>
          <h3 className="pv-h">Launches</h3>
          <Launches council={council} />
          <p className="small">One launch per turn, two for each provider, six at most. Nothing is repeated. If a turn fails, the Council ends as incomplete and the launches of later turns stay unused.</p>
          <h3 className="pv-h">Shared between companies</h3>
          <ul className="small council-sharing">
            {SHARING.map((s) => <li key={s.to}><span className={`name-${s.to}`}>{RECIPIENT[s.to].company}</span>: {s.text}</li>)}
          </ul>
        </div>
      </div>
      <h3 className="pv-h">What the companies may keep</h3>
      <ul className="small muted council-sharing">
        {LIVE_PROVIDERS.map((p) => <li key={p}>{PROVIDER_FULL[p]} sends each text to {RECIPIENT[p].company} under your {RECIPIENT[p].plan}. {RECIPIENT[p].terms}</li>)}
      </ul>
      <p className="small muted">No earlier messages, files or other channels are shared.</p>
      <label className="live-approve">
        <input type="checkbox" checked={approved} disabled={blocked || busy} data-autofocus onChange={(e) => setApproved(e.target.checked)} />
        <span>I understand which company would receive which answers. I approve this question and plan; every turn still needs my own approval.</span>
      </label>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Back to editing</button>
        <button type="button" className="btn btn-live" disabled={!approved || blocked || busy} onClick={onConfirm}>{busy ? 'Starting…' : 'Start live Council'}</button>
      </div>
    </Modal>
  );
}

export interface ApprovalActions {
  busy: boolean;
  onApprove: (run: ApiRun) => void;
  onPause: (runId: string) => void;
  onStop: (runId: string) => void;
}

/** One turn, one decision. Shown again with an empty checkbox for every new text (the caller sets the key). */
export function ApprovalCard({ run, live, a }: { run: ApiRun; live: ApiAppState['live']; a: ApprovalActions }) {
  const [approved, setApproved] = useState(false);
  const p = run.approval!;
  const provider = p.speaker as ApiLiveProvider;
  const s = live[provider];
  const name = PROVIDER_NAME[provider];
  const to = RECIPIENT[provider];
  const sources = [...new Set(p.shares.map((x) => x.speaker).filter((x) => x !== provider))].map((x) => RECIPIENT[x].company);
  useEffect(() => setApproved(false), [p.id]);
  return (
    <section className={`approval by-${provider}`} id={`approval-${p.id}`} aria-label={`Your approval for turn ${p.turn}`}>
      <h3><span className={`name-${provider}`}>Turn {p.turn} · {name} · {ROLE_LONG[p.role]}</span></h3>
      <p><strong>Send this to {to.company}?</strong> Nothing has been sent for this turn yet. {sources.length > 0 && <>It would give {to.company} answers written by {sources.join(' and ')} programs.</>}</p>
      <h4 className="pv-h">Earlier answers inside this text ({p.shares.length})</h4>
      {p.shares.length === 0 ? <div className="muted small">None. {name} receives only your question.</div> : p.shares.map((x) => (
        <details key={x.turn} className="shared-answer">
          <summary>Turn {x.turn} · <span className={`name-${x.speaker}`}>{PROVIDER_NAME[x.speaker]}</span> · {ROLE_LONG[x.role]} <span className="muted">({x.text.length.toLocaleString()} characters)</span></summary>
          <pre className="pv-input">{x.text}</pre>
        </details>
      ))}
      <h4 className="pv-h">Exact text to send ({p.text.length.toLocaleString()} characters)</h4>
      <pre className="pv-input" tabIndex={0} aria-label="Exact text to send">{p.text}</pre>
      {s.instructions !== '' && <><h4 className="pv-h">Fixed instructions sent with it</h4><pre className="pv-input pv-instructions">{s.instructions}</pre></>}
      <p className="small muted">Model: {s.model ?? 'none approved'}. {PROVIDER_FULL[provider]} gets up to {Math.round(s.providerTimeoutMs / 1000)} seconds. One launch, no tools, no files, no retry. {to.terms} You can approve this text until {time(p.expiresAt)}.</p>
      <label className={`live-approve by-${provider}`}>
        <input type="checkbox" checked={approved} disabled={a.busy} onChange={(e) => setApproved(e.target.checked)} />
        <span>I have read this text and approve sending it to {to.company} once, for turn {p.turn}.</span>
      </label>
      <div className="approval-actions">
        <button type="button" className={`btn btn-live by-${provider}`} disabled={!approved || a.busy} onClick={() => a.onApprove(run)}>Send turn {p.turn} to {name}</button>
        <button type="button" className="btn" disabled={a.busy} onClick={() => a.onPause(run.id)} title="Sends nothing and pauses the discussion">Cancel this turn</button>
        <button type="button" className="btn btn-stop" onClick={() => a.onStop(run.id)}>Stop the Council</button>
      </div>
    </section>
  );
}

/** What the synthesis says about itself. Boardroom repeats it and judges nothing. */
export function SynthesisNote({ synthesis: s }: { synthesis: ApiSynthesis }) {
  return (
    <div className={`synthesis-note ${s.disagreement === 'yes' ? 'is-open' : ''}`}>
      <strong>{s.disagreement === 'yes' ? 'A disagreement remains, according to this synthesis.' : s.disagreement === 'none-reported' ? 'The synthesis reports no remaining disagreement.' : 'The synthesis does not say whether a disagreement remains.'}</strong>{' '}
      <span className="muted">Agreement between the participants is not proof. {s.disagreement === 'not-stated' ? 'Compare the turns above.' : 'The turns above show how it came about.'}{s.disagreement !== 'not-stated' && s.missingSections.length > 0 ? ` ${plural(s.missingSections.length, 'requested section')} not found: ${s.missingSections.join(', ')}.` : ''}</span>
    </div>
  );
}

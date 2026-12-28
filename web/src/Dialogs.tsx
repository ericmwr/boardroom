/** Modal dialogs: start preview and channel deletion (Assignment 007A). */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ApiLiveProvider, ApiStartPreview } from '../../src/server/api-types.ts';
import { type LiveStates, RECIPIENT } from './Live.tsx';
import { Alert } from './icons.tsx';
import { PROVIDER_FULL, PROVIDER_NAME, ROLE_LABEL, plural } from './format.ts';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>('button, input'))?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide === true ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2 className="modal-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function PreviewDialog({ preview, userName, busy, onCancel, onConfirm }: { preview: Extract<ApiStartPreview, { ok: true }>; userName: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const [showInput, setShowInput] = useState(false);
  const blocked = preview.blockers.length > 0;
  const who = preview.mode === 'council' ? 'Codex, Claude Code and Grok Build' : PROVIDER_FULL[preview.provider!];
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !blocked && !busy) {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blocked, busy, onConfirm]);
  return (
    <Modal title="Review before starting" onClose={onCancel} wide>
      <p className="muted">
        Exactly this will be shared with {who}. All participants may receive the selected text and later replies through their providers. <strong>In this version every provider is simulated</strong>; nothing leaves this computer.
      </p>
      {blocked && (
        <div className="blockers" role="alert">
          {preview.blockers.map((b) => <div key={b.code}><Alert size={14} /> {b.message}</div>)}
        </div>
      )}
      <div className="pv-grid">
        <div>
          <h3 className="pv-h">Question</h3>
          <div className="pv-box pv-question">{preview.question}</div>
          <h3 className="pv-h">Channel history ({preview.context.length})</h3>
          {preview.context.length === 0 ? <div className="pv-box muted">None: this discussion starts fresh.</div> : (
            <div className="pv-box pv-list">
              {preview.context.map((c) => <div key={c.messageId}><strong>#{c.seq} {c.author === 'human' ? userName : PROVIDER_NAME[c.author]}:</strong> {c.text}</div>)}
            </div>
          )}
          {preview.omittedHistory > 0 && <p className="warn small">{plural(preview.omittedHistory, 'oldest selected message')} will be omitted to fit the {preview.maxInputChars.toLocaleString()}-character input bound.</p>}
        </div>
        <div>
          <h3 className="pv-h">Turns and budget</h3>
          <ol className="pv-plan">
            {preview.plan.map((t) => (
              <li key={t.turn}>
                <span className={`name-${t.speaker}`}>{PROVIDER_NAME[t.speaker]}</span> · {ROLE_LABEL[t.role as keyof typeof ROLE_LABEL]}
                <span className="muted small"> {t.sees.length === 0 ? (preview.mode === 'council' ? '· sees no other answer' : '') : `· sees turn${t.sees.length === 1 ? '' : 's'} ${t.sees.join(', ')}`}</span>
              </li>
            ))}
          </ol>
          <p className="small">{preview.mode === 'council'
            ? <>Up to <strong>{plural(preview.attemptLimit, 'attempt')}</strong>. If a required turn fails, the discussion ends as incomplete. No automatic retries.</>
            : <>One attempt. If the reply fails, the question ends as incomplete. No automatic retries.</>}</p>
          <p className="small muted">{preview.sharedChars.toLocaleString()} characters of shared text in the first turn (limit {preview.maxInputChars.toLocaleString()}).</p>
        </div>
      </div>
      <button type="button" className="link-button" aria-expanded={showInput} onClick={() => setShowInput(!showInput)}>{showInput ? 'Hide' : 'Show'} the exact input for turn 1</button>
      {showInput && <pre className="pv-input">{preview.tooLarge ?? preview.firstTurnInput}</pre>}
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Back to editing</button>
        <button type="button" className="btn btn-gold" data-autofocus disabled={blocked || busy} onClick={onConfirm}>
          {busy ? 'Starting…' : `Start ${preview.mode === 'council' ? 'Council' : 'Ask'}`}
        </button>
      </div>
      <p className="muted small right">Ctrl+Enter to start · Esc to go back</p>
    </Modal>
  );
}

/**
 * The confirmation of a live question. The exact text is always visible, and
 * sending needs an explicit approval of it; the server compares its SHA-256
 * with the text it is about to send.
 */
export function LiveConfirmDialog({ preview, states, busy, onCancel, onConfirm }: { preview: Extract<ApiStartPreview, { ok: true }>; states: LiveStates; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const provider = preview.provider as ApiLiveProvider; // a live preview exists only for these
  const live = states[provider];
  const name = PROVIDER_NAME[provider];
  const program = PROVIDER_FULL[provider];
  const to = RECIPIENT[provider];
  const [approved, setApproved] = useState(false);
  const blocked = preview.blockers.length > 0;
  const can = approved && !blocked && !busy;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && can) {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can, onConfirm]);
  return (
    <Modal title={`Send this to ${name}?`} onClose={onCancel} wide>
      <div className={`live-notice by-${provider}`} role="note">
        <Alert size={16} />
        <span><strong>This text will leave this computer.</strong> {program} sends it to {to.company} under your {to.plan}. {to.terms}</span>
      </div>
      {blocked && (
        <div className="blockers" role="alert">
          {preview.blockers.map((b) => <div key={b.code}><Alert size={14} /> {b.message}</div>)}
        </div>
      )}
      <h3 className="pv-h">Your question</h3>
      <div className="pv-box pv-question">{preview.question}</div>
      <h3 className="pv-h">Shared channel history ({preview.context.length})</h3>
      <div className="pv-box muted">{preview.context.length === 0 ? 'None. No earlier messages, project files or other channels are shared.' : 'The selected messages are part of the exact text below.'}</div>
      <h3 className="pv-h">Exact text to send ({preview.firstTurnInput.length.toLocaleString()} characters)</h3>
      <pre className="pv-input" tabIndex={0} aria-label="Exact text to send">{preview.tooLarge ?? preview.firstTurnInput}</pre>
      {live.instructions === '' ? <p className="small muted">Boardroom's fixed instructions are at the beginning of this text. They are a request to {name}; tools and files are blocked separately.</p> : (
        <>
          <h3 className="pv-h">Fixed instructions sent with it</h3>
          <pre className="pv-input pv-instructions">{live.instructions}</pre>
        </>
      )}
      <p className="small"><strong>Model:</strong> {live.model ?? 'None approved'}{live.reasoning !== null && `, ${live.reasoning} reasoning effort`}{provider === 'codex' && <span className="muted"> (requested; Codex does not report which model answered)</span>}{provider === 'grok' && <span className="muted"> (the answer is withheld if Grok Build names another model)</span>}</p>
      <p className="small muted">
        One attempt with no tools, no files and no automatic retry by Boardroom. {program} gets up to {Math.round(live.providerTimeoutMs / 1000)} seconds; with the safety checks the whole step ends within {Math.round(live.overallTimeoutMs / 60_000)} minutes. You can stop it at any time. {program} also adds technical details of its own, such as its version.
      </p>
      <label className={`live-approve by-${provider}`}>
        <input type="checkbox" checked={approved} disabled={blocked || busy} data-autofocus onChange={(e) => setApproved(e.target.checked)} />
        <span>I have read this text and approve sending it to {to.company} once.</span>
      </label>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Back to editing</button>
        <button type="button" className={`btn btn-live by-${provider}`} disabled={!can} onClick={onConfirm}>{busy ? 'Starting…' : `Send to ${name}`}</button>
      </div>
    </Modal>
  );
}

export function DeleteDialog({ name, busy, error, reviewFirst, onCancel, onConfirm }: { name: string; busy: boolean; error: string | null; reviewFirst: { run: () => void } | null; onCancel: () => void; onConfirm: (typed: string) => void }) {
  const [typed, setTyped] = useState('');
  const blocked = reviewFirst !== null;
  return (
    <Modal title={`Delete #${name}?`} onClose={onCancel}>
      <p>This permanently removes the channel, its messages and every discussion in it from this computer. It cannot be undone.</p>
      <p className="muted small">Deleting local history does not remove copies a provider may keep. A channel with a running or paused discussion cannot be deleted.</p>
      {blocked && (
        <div className="form-err delete-blocked" role="alert">
          <span>This channel has an interrupted discussion that you have not reviewed yet. Review it (Mark reviewed) before deleting the channel.</span>
          <button type="button" className="btn btn-small" onClick={reviewFirst.run}>Review it</button>
        </div>
      )}
      <label className="field">
        <span>Type the channel name to confirm</span>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} aria-label="Channel name to confirm" data-autofocus onKeyDown={(e) => { if (e.key === 'Enter' && typed === name && !busy && !blocked) onConfirm(typed); }} />
      </label>
      {error !== null && <div className="form-err" role="alert">{error}</div>}
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-danger" disabled={typed !== name || busy || blocked} onClick={() => onConfirm(typed)}>Delete channel</button>
      </div>
    </Modal>
  );
}

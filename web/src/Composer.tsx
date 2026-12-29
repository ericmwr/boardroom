/** Message composer: Ask/Council, provider, history selection, budget, keyboard controls (Assignment 007A). */
import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { ApiCouncilApprovalMode, ApiProvider, ApiProviderId } from '../../src/server/api-types.ts';
import { ExecutionSwitch, type Execution, isLiveProvider, type LiveStates } from './Live.tsx';
import { Folder, Send } from './icons.tsx';
import { PROVIDER_FULL, PROVIDER_NAME, plural } from './format.ts';

export interface ComposerDraft {
  text: string;
  mode: 'ask' | 'council';
  provider: ApiProviderId;
  execution: Execution;
  /** Live Council only (015A). Automatic unless Eric chooses otherwise. */
  councilApproval: ApiCouncilApprovalMode;
}

interface Props {
  live: LiveStates;
  /** Every decision for a live Council is recorded (014A). */
  councilOn: boolean;
  /** The decision that only the automatic Council needs is recorded (015A). */
  automaticOn: boolean;
  /** Switches to live mode with the provider that fits; the caller decides which. */
  onLive: () => void;
  draft: ComposerDraft;
  onDraft: (d: ComposerDraft) => void;
  providers: ApiProvider[];
  maxChars: number;
  selectedCount: number;
  onClearSelection: () => void;
  /** Why starting a discussion is not possible now (null when it is). */
  startBlocked: { text: string; action?: { label: string; run: () => void } } | null;
  /** Why posting a note is not possible now (null when it is). */
  noteBlocked: string | null;
  noteWarning: string | null;
  busy: boolean;
  onStart: () => void;
  onPostNote: () => void;
  focusNonce: number;
}

export function Composer(p: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { draft } = p;
  const isLive = draft.execution === 'live';
  const tooLong = draft.text.length > p.maxChars;
  const empty = draft.text.trim().length === 0;
  const provider = p.providers.find((x) => x.id === draft.provider);
  const providerBlocked = draft.mode === 'ask' && provider !== undefined && !provider.available;
  const canStart = !empty && !tooLong && p.startBlocked === null && !p.busy && !providerBlocked;
  const canNote = !empty && !tooLong && p.noteBlocked === null && !p.busy;

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }, [draft.text]);
  useEffect(() => {
    if (p.focusNonce > 0) ref.current?.focus();
  }, [p.focusNonce]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (e.shiftKey) {
        if (canNote) p.onPostNote();
      } else if (canStart) p.onStart();
    }
  };

  const budget = isLive && draft.mode === 'council' ? (draft.councilApproval === 'automatic' ? 'Live · Council · one approval for 6 turns' : 'Live · Council · you approve each of 6 turns') : isLive ? `Live · Ask ${PROVIDER_NAME[draft.provider]} · 1 attempt` : draft.mode === 'council' ? 'Council · 6 turns · at most 6 attempts' : `Ask ${PROVIDER_NAME[draft.provider]} · 1 attempt`;
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (canStart) p.onStart(); }} aria-label="Message composer">
      {p.startBlocked !== null && (
        <div className="composer-note" role="status">
          <span>{p.startBlocked.text}</span>
          {p.startBlocked.action !== undefined && <button type="button" className="btn btn-small" onClick={p.startBlocked.action.run}>{p.startBlocked.action.label}</button>}
        </div>
      )}
      <div className="composer-box">
        <textarea
          ref={ref}
          rows={2}
          value={draft.text}
          placeholder={draft.mode === 'council' ? 'Ask the Council a question…' : `Ask ${PROVIDER_NAME[draft.provider]} a question…`}
          aria-label="Your question or message"
          onChange={(e) => p.onDraft({ ...draft, text: e.target.value })}
          onKeyDown={onKey}
        />
        <div className="composer-bar">
          <ExecutionSwitch value={draft.execution} live={p.live} onChange={(execution) => (execution === 'live' ? p.onLive() : p.onDraft({ ...draft, execution }))} />
          <div className="seg" role="radiogroup" aria-label="Discussion mode">
            {(['ask', 'council'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={draft.mode === m} disabled={isLive && m === 'council' && !p.councilOn} title={isLive && m === 'council' && !p.councilOn ? 'Live Council is switched off. The Live Council section in the details says what is missing.' : undefined} className={`seg-btn ${draft.mode === m ? 'is-on' : ''}`} onClick={() => p.onDraft({ ...draft, mode: m })}>
                <span className="radio-dot" aria-hidden="true" />
                {m === 'ask' ? 'Ask' : 'Council'}
              </button>
            ))}
          </div>
          {isLive && draft.mode === 'council' && (
            <div className="seg" role="radiogroup" aria-label="Approval of the live Council">
              {(['automatic', 'manual'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={draft.councilApproval === m} disabled={m === 'automatic' && !p.automaticOn} className={`seg-btn ${draft.councilApproval === m ? 'is-on' : ''}`} onClick={() => p.onDraft({ ...draft, councilApproval: m })}
                  title={m === 'manual' ? 'You read and approve the exact text of every turn before it is sent.' : p.automaticOn ? 'You approve the whole discussion once. All six turns then run on their own; you can pause or stop at any time.' : 'Switched off until your decision on it is recorded.'}>
                  <span className="radio-dot" aria-hidden="true" />
                  {m === 'automatic' ? 'Automatic' : 'Manual'}
                </button>
              ))}
            </div>
          )}
          {draft.mode === 'ask' && (
            <div className="seg seg-providers" role="radiogroup" aria-label="Provider for Ask">
              {p.providers.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={draft.provider === x.id} disabled={!x.available || (isLive && !isLiveProvider(x.id))} title={isLive ? (isLiveProvider(x.id) ? `${PROVIDER_FULL[x.id]} (live)${p.live[x.id].ready ? '' : `: ${p.live[x.id].reason ?? 'not ready'}`}` : `${x.label} is not available in live mode`) : x.available ? `${x.label}${x.simulated ? ' (simulated)' : ''}` : `${x.label} unavailable: ${x.reason ?? 'unknown reason'}`}
                  className={`seg-btn prov-${x.id} ${draft.provider === x.id ? 'is-on' : ''}`} onClick={() => p.onDraft({ ...draft, provider: x.id })}>
                  {PROVIDER_NAME[x.id]}
                </button>
              ))}
            </div>
          )}
          <div className="composer-meta">
            <span className="budget" title="Each dispatched turn uses one attempt, including failures. If a required turn fails, the discussion ends as incomplete. No automatic retries.">{budget}</span>
            <span className={`history ${p.selectedCount > 0 ? 'is-on' : ''}`}>
              {p.selectedCount === 0 ? 'No history shared' : `${plural(p.selectedCount, 'message')} as context`}
              {p.selectedCount > 0 && <button type="button" className="link-button" onClick={p.onClearSelection}>Clear</button>}
            </span>
          </div>
          <div className="composer-actions">
            <button type="button" className="btn btn-ghost btn-small" disabled={!canNote} onClick={p.onPostNote} title={p.noteBlocked ?? 'Post to the channel without starting a discussion (Ctrl+Shift+Enter)'}>
              Post note
            </button>
            <button type="submit" className="send" disabled={!canStart} aria-label="Review and start discussion (Ctrl+Enter)" title="Review what will be shared, then start (Ctrl+Enter)">
              <Send />
            </button>
          </div>
        </div>
      </div>
      <div className="composer-foot">
        <span className={tooLong ? 'warn' : ''}>{tooLong ? `${(draft.text.length - p.maxChars).toLocaleString()} characters over the limit` : 'Ctrl+Enter to review and start · Ctrl+Shift+Enter to post a note'}</span>
        {p.noteWarning !== null && !empty && <span className="warn">{p.noteWarning}</span>}
        {isLive && !p.councilOn && <span>Live Council is switched off: your decisions on it are not recorded yet.</span>}
        {isLive && draft.mode === 'council' && p.councilOn && <span>{draft.councilApproval === 'automatic' ? 'Automatic: you approve once, then all six turns run.' : p.automaticOn ? 'Manual: you approve every turn before it is sent.' : 'Manual: you approve every turn. Automatic is switched off: your decision on it is not recorded yet.'}</span>}
        {providerBlocked && <span className="warn">{provider?.label} is unavailable: {provider?.reason}</span>}
        <span className="reserved" title="Planned for Assignment 007B; not available in this version"><Folder size={14} /> Project context: not available yet</span>
      </div>
    </form>
  );
}

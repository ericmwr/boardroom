/** Right inspector: mode, timeline, budget, run controls, frozen context (Assignment 007A). */
import { useState } from 'react';
import type { ApiCouncil, ApiLiveProvider, ApiMessage, ApiRun } from '../../src/server/api-types.ts';
import { councilAuthorized, CouncilPanel } from './Council.tsx';
import { LivePanel, type LiveStates } from './Live.tsx';
import { Bubble, Check, ChevronsLeft, ChevronsRight, Cross, Doc, Folder, Pause, Play, Stop } from './icons.tsx';
import { PROVIDER_FULL, PROVIDER_NAME, ROLE_LABEL, isActive, plural, runLabel } from './format.ts';

interface Props {
  open: boolean;
  onToggle: () => void;
  run: ApiRun | null;
  /** The application's one active run, wherever it is (Stop stays reachable). */
  activeRun: { id: string; status: string; channelName: string | null } | null;
  selected: ApiMessage[];
  userName: string;
  onDeselect: (id: string) => void;
  onCommand: (kind: 'pause-run' | 'resume-run' | 'stop-run' | 'acknowledge-interrupted', runId: string) => void;
  busy: boolean;
  unresolvedWork: boolean;
  live: LiveStates;
  council: ApiCouncil;
  onCheckAll: () => void;
  liveProvider: ApiLiveProvider;
  onLiveProvider: (p: ApiLiveProvider) => void;
  onCheckLive: () => void;
}

function excerpt(s: string, n = 90): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length <= n ? one : `${one.slice(0, n - 1)}…`;
}

/** Never waits for another command: Stop must work at any time while a discussion runs (A-056-04). */
export function StopButton({ runId, status, onCommand, compact }: { runId: string; status: string; onCommand: Props['onCommand']; compact?: boolean }) {
  const can = status === 'running' || status === 'paused';
  return (
    <button type="button" className={`btn btn-stop ${compact === true ? 'btn-icon' : ''}`} disabled={!can} onClick={() => onCommand('stop-run', runId)} aria-label="Stop the discussion" title={status === 'stopping' ? 'Stopping…' : 'Stop the discussion now'}>
      <Stop /> {compact === true ? null : status === 'stopping' ? 'Stopping…' : 'Stop'}
    </button>
  );
}

function Timeline({ run }: { run: ApiRun }) {
  return (
    <ol className="timeline" aria-label="Turns">
      {run.plan.map((t) => {
        const pausedHere = run.status === 'paused' && t.turn === run.nextTurn && t.state !== 'completed';
        const waiting = run.phase === 'approval' && t.turn === run.nextTurn;
        const icon = t.state === 'completed' ? <Check /> : t.state === 'failed' ? <Cross /> : t.state === 'active' ? <span className="spinner" /> : null;
        return (
          <li key={t.turn} className={`tl tl-${t.state} ${pausedHere || waiting ? 'tl-paused' : ''}`}>
            <span className="tl-dot" aria-hidden="true">{icon}</span>
            <span className="tl-num">{t.turn}</span>
            <span className="tl-label">
              <span className={`name-${t.speaker}`}>{PROVIDER_NAME[t.speaker]}</span> · {ROLE_LABEL[t.role]}
            </span>
            <span className="sr-only">{t.state}{pausedHere ? ', paused here' : ''}</span>
            {pausedHere && <span className="tl-tag">paused</span>}
            {waiting && <span className="tl-tag">your turn</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function Inspector(p: Props) {
  const [showContext, setShowContext] = useState(false);
  const r = p.run;
  if (!p.open) {
    return (
      <aside className="inspector is-collapsed" aria-label="Discussion details (collapsed)">
        <button type="button" className="icon-btn" onClick={p.onToggle} aria-label="Show discussion details" title="Show discussion details"><ChevronsLeft /></button>
        {p.activeRun !== null && (
          <>
            <span className={`rail-status st-${p.activeRun.status}`} title={`Discussion ${p.activeRun.status}`} />
            <StopButton runId={p.activeRun.id} status={p.activeRun.status} onCommand={p.onCommand} compact />
          </>
        )}
      </aside>
    );
  }
  const turnText = r === null ? '' : r.status === 'completed' ? `All ${r.totalTurns} turn${r.totalTurns === 1 ? '' : 's'} complete` : `Turn ${Math.min(r.nextTurn, r.totalTurns)} of ${r.totalTurns}`;
  const otherActive = p.activeRun !== null && (r === null || p.activeRun.id !== r.id) ? p.activeRun : null;
  return (
    <aside className="inspector" aria-label="Discussion details">
      <div className="insp-top">
        <button type="button" className="icon-btn" onClick={p.onToggle} aria-label="Hide discussion details" title="Hide discussion details"><ChevronsRight /></button>
        {r !== null && <span className={`pill st-${r.status}`}>{runLabel(r)}</span>}
      </div>

      {otherActive !== null && (
        <div className="insp-section insp-alert">
          <div>A discussion is {otherActive.status}{otherActive.channelName !== null ? ` in #${otherActive.channelName}` : ''}.</div>
          <StopButton runId={otherActive.id} status={otherActive.status} onCommand={p.onCommand} />
        </div>
      )}

      {r === null ? (
        <div className="insp-section">
          <h2 className="insp-title">New discussion</h2>
          <p className="muted">Choose Ask for one agent or Council for the six-turn discussion. You will see exactly what is shared before anything starts.</p>
        </div>
      ) : (
        <>
          <div className="insp-section">
            <h2 className="insp-title">{r.mode === 'council' ? 'Council' : 'Ask'}</h2>
            <div className="insp-sub">{turnText}</div>
            <div className="participants">
              {(r.mode === 'council' ? (['codex', 'claude', 'grok'] as const) : [r.askProvider!]).map((x) => (
                <span key={x} className={`chip chip-${x}`}>{PROVIDER_FULL[x]} <em>{r.execution === 'live' ? 'live' : 'simulated'}</em></span>
              ))}
            </div>
            <Timeline run={r} />
          </div>
          <div className="insp-section">
            <div className="budget-row">
              <span>Attempts remaining</span>
              <strong>{r.attemptsRemaining} of {r.attemptLimit}</strong>
            </div>
            <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={r.attemptLimit} aria-valuenow={r.attemptsRemaining} aria-label="Attempts remaining">
              <span style={{ width: `${(r.attemptsRemaining / r.attemptLimit) * 100}%` }} />
            </div>
            {isActive(r.status) && (
              <div className="controls">
                {r.status === 'paused' ? (
                  <button type="button" className="btn" disabled={p.busy || p.unresolvedWork} onClick={() => p.onCommand('resume-run', r.id)} title={p.unresolvedWork ? 'Earlier simulated work has not settled yet' : r.execution === 'live' ? (r.wholeApproval?.active === true ? 'Checks the next provider again, then continues with the remaining turns under your approval' : 'Checks the next provider again; nothing is sent without your approval') : 'Resume with the remaining budget'}>
                    <Play /> Resume
                  </button>
                ) : (
                  <button type="button" className="btn" disabled={p.busy || r.status !== 'running' || r.pauseRequested} onClick={() => p.onCommand('pause-run', r.id)} title={r.pauseRequested ? 'Pause already requested' : 'Pause after the current turn'}>
                    <Pause /> {r.pauseRequested ? 'Pausing…' : 'Pause'}
                  </button>
                )}
                <StopButton runId={r.id} status={r.status} onCommand={p.onCommand} />
              </div>
            )}
            {r.statusReason !== null && !isActive(r.status) && <p className="muted small reason">{r.statusReason}</p>}
            {r.reviewRequired && (
              <button type="button" className="btn btn-gold" disabled={p.busy} onClick={() => p.onCommand('acknowledge-interrupted', r.id)}>Mark interrupted discussion as reviewed</button>
            )}
          </div>
          <div className="insp-section">
            <h3 className="insp-h">Frozen context</h3>
            <ul className="facts">
              <li><Doc /> <span>Original question</span></li>
              <li><Bubble /> <span>{r.context.length === 0 ? 'No channel history shared' : plural(r.context.length, 'selected message')}</span></li>
            </ul>
            <button type="button" className="link-button" aria-expanded={showContext} onClick={() => setShowContext(!showContext)}>{showContext ? 'Hide' : 'Show'} what was shared</button>
            {showContext && (
              <div className="frozen">
                {r.context.map((c) => (
                  <div key={c.position} className="frozen-item"><strong>{c.authorKind === 'human' ? p.userName : PROVIDER_NAME[c.provider!]}:</strong> {excerpt(c.text, 160)}</div>
                ))}
                <div className="frozen-item"><strong>Question:</strong> {excerpt(r.question, 400)}</div>
                <p className="muted small">Frozen when the discussion started; later messages are never added.</p>
              </div>
            )}
          </div>
        </>
      )}

      <CouncilPanel council={p.council} live={p.live} run={r} busy={p.busy} runActive={p.activeRun !== null || p.unresolvedWork} onCheckAll={p.onCheckAll} />
      <LivePanel states={p.live} provider={p.liveProvider} onProvider={p.onLiveProvider} busy={p.busy} runActive={p.activeRun !== null || p.unresolvedWork} councilOn={councilAuthorized(p.council)} onCheck={p.onCheckLive} />

      <div className="insp-section">
        <h3 className="insp-h">Selected history</h3>
        {p.selected.length === 0 ? (
          <p className="muted small">None. Tick “Context” on messages to share them in the next discussion; otherwise it starts fresh.</p>
        ) : (
          <ul className="selected-list">
            {p.selected.map((m) => (
              <li key={m.id}>
                <span><strong>{m.provider === null ? p.userName : PROVIDER_NAME[m.provider]}:</strong> {excerpt(m.text, 70)}</span>
                <button type="button" className="icon-btn icon-sm" onClick={() => p.onDeselect(m.id)} aria-label="Remove from context"><Cross size={12} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="insp-section reserved-section" aria-label="Project context (not available yet)">
        <h3 className="insp-h"><Folder size={16} /> Project context</h3>
        <p className="muted small">Not available in this version. A later update will let a channel use a local project folder: chosen files, a preview and size estimate, exclusions and a frozen snapshot.</p>
      </div>
    </aside>
  );
}

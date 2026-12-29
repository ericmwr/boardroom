/** Central conversation transcript with sticky auto-scroll (Assignment 007A). */
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ApiChannelView, ApiMessage, ApiRun, ApiTurnRole } from '../../src/server/api-types.ts';
import { ArrowDown } from './icons.tsx';
import { type ApprovalActions, ApprovalCard } from './Council.tsx';
import type { LiveStates } from './Live.tsx';
import { FailedAttempt, MessageCard, RunStatusBanner, Thinking } from './Message.tsx';
import { PROVIDER_FULL, ROLE_LONG } from './format.ts';

const SECTION: Record<ApiTurnRole, string> = { ask: 'Answer', independent: 'Independent answers', critique: 'Critique', rebuttal: 'Rebuttal', summary: 'Final synthesis' };

interface Props {
  view: ApiChannelView;
  userName: string;
  focusRunId: string | null;
  selection: ReadonlySet<string>;
  maxSelection: number;
  onToggleSelect: (id: string) => void;
  onReview: (runId: string) => void;
  scrollToRun: { runId: string; nonce: number } | null;
  live: LiveStates;
  approval: ApprovalActions;
}

function RunBlock({ run, byId, p }: { run: ApiRun; byId: Map<string, ApiMessage>; p: Props }) {
  const question = byId.get(run.questionMessageId);
  const pick = (m: ApiMessage) => ({ selected: p.selection.has(m.id), canSelect: p.selection.size < p.maxSelection, onToggleSelect: p.onToggleSelect });
  let lastRole: ApiTurnRole | null = null;
  const dispatched = run.attempts.find((a) => a.status === 'dispatched');
  const activeTurn = dispatched === undefined ? null : run.plan.find((t) => t.turn === dispatched.turn) ?? null;
  return (
    <section className={`run ${run.id === p.focusRunId ? 'is-focus' : ''}`} id={`run-${run.id}`} aria-label={`${run.mode === 'council' ? 'Council' : 'Ask'} discussion`}>
      <div className="run-kicker">
        <span>{run.mode === 'council' ? 'Council · six turns' : `Ask · ${PROVIDER_FULL[run.askProvider!]}`}</span>
        {run.execution === 'live' && <span className="live-tag">live</span>}
        {run.councilApproval !== null && <span className="muted">· {run.councilApproval === 'automatic' ? 'one approval at the start' : 'every turn approved'}</span>}
        {run.context.length > 0 && <span className="muted">· {run.context.length} context message{run.context.length === 1 ? '' : 's'} frozen</span>}
      </div>
      {question !== undefined && <MessageCard message={question} userName={p.userName} {...pick(question)} />}
      {run.attempts.map((a) => {
        // Section dividers as in the mockup: Critique, Rebuttal and Final synthesis (one per section).
        const showDivider = run.mode === 'council' && a.role !== 'independent' && a.role !== lastRole;
        lastRole = a.role;
        const msg = a.messageId === null ? undefined : byId.get(a.messageId);
        return (
          <Fragment key={a.id}>
            {showDivider && <div className="section-divider"><span>{SECTION[a.role]}</span></div>}
            {a.eligible && msg !== undefined ? (
              <MessageCard message={msg} attempt={a} summary={a.role === 'summary'} synthesis={a.role === 'summary' ? run.synthesis : null} sees={run.mode === 'council' ? run.plan[a.turn - 1]!.sees : undefined} userName={p.userName} {...pick(msg)} />
            ) : a.status === 'dispatched' ? (
              activeTurn !== null && (run.status === 'running' || run.status === 'stopping') ? <Thinking attempt={a} paused={run.pauseRequested} live={run.execution === 'live'} automatic={run.wholeApproval?.active === true} timeoutMs={p.live[a.speaker].providerTimeoutMs} /> : null
            ) : (
              <FailedAttempt attempt={a} />
            )}
          </Fragment>
        );
      })}
      {run.phase === 'approval' && run.approval !== null && <ApprovalCard key={run.approval.id} run={run} live={p.live} a={p.approval} />}
      {run.phase === 'checking' && !run.pauseRequested && run.nextTurn <= run.totalTurns && (
        <div className="run-end muted" role="status">Checking {PROVIDER_FULL[run.plan[run.nextTurn - 1]!.speaker]} before turn {run.nextTurn} ({ROLE_LONG[run.plan[run.nextTurn - 1]!.role].toLowerCase()}). {run.wholeApproval?.active === true ? 'It is sent under your approval as soon as everything is in order.' : 'Nothing is sent before you approve it.'}</div>
      )}
      {run.phase === null && run.status === 'running' && dispatched === undefined && !run.pauseRequested && run.nextTurn <= run.totalTurns && (
        <div className="run-end muted">Preparing turn {run.nextTurn}…</div>
      )}
      <RunStatusBanner run={run} onReview={p.onReview} />
    </section>
  );
}

export function Transcript(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const byId = new Map(p.view.messages.map((m) => [m.id, m]));
  const runs = new Map(p.view.runs.map((r) => [r.id, r]));
  const signature = `${p.view.channel.id}:${p.view.messages.length}:${p.view.runs.map((r) => `${r.status}${r.attempts.length}${r.pauseRequested ? 'p' : ''}${r.phase ?? ''}`).join(',')}`;

  const onScroll = (): void => {
    const el = box.current;
    if (el === null) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setShowJump(false);
  };
  const toBottom = (smooth: boolean): void => {
    const el = box.current;
    if (el === null) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    atBottom.current = true;
    setShowJump(false);
  };

  useLayoutEffect(() => {
    atBottom.current = true;
    toBottom(false);
  }, [p.view.channel.id]);
  const waiting = p.view.runs.find((r) => r.approval !== null)?.approval?.id ?? null;
  const before = useRef<string | null>(null);
  // The newest answer of a Council that goes on by itself (015A).
  const automatic = p.view.runs.find((r) => r.wholeApproval !== null && r.status !== 'paused');
  const newest = automatic?.attempts.filter((a) => a.eligible).at(-1)?.messageId ?? null;
  const read = useRef(newest);
  useEffect(() => {
    // Whoever has just decided about a text wants to see what happens next.
    if (before.current !== null && waiting === null) atBottom.current = true;
    before.current = waiting;
    const arrived = newest !== null && newest !== read.current ? newest : null;
    read.current = newest;
    if (!atBottom.current) return setShowJump(true);
    // It is read from its beginning while the next turn runs below it; what follows does not move the page.
    const answer = arrived === null ? null : document.getElementById(`m-${arrived}`);
    if (answer !== null) {
      answer.scrollIntoView({ block: 'start' }); // its value is not returned: newer browsers give a promise, which React would call
      return;
    }
    // A text that waits for approval is read from its beginning.
    const card = waiting === null ? null : document.getElementById(`approval-${waiting}`);
    if (card === null) toBottom(false);
    else card.scrollIntoView({ block: 'start' });
  }, [signature, waiting, newest]);
  useEffect(() => {
    if (p.scrollToRun === null) return;
    const el = document.getElementById(`run-${p.scrollToRun.runId}`);
    if (el !== null) {
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      atBottom.current = false;
    }
  }, [p.scrollToRun]);

  const items = [...p.view.messages].sort((a, b) => a.seq - b.seq).filter((m) => m.authorKind === 'human');
  return (
    <div className="transcript-wrap">
      <div className="transcript" ref={box} onScroll={onScroll} role="log" aria-live="off" aria-label="Conversation">
        <div className="transcript-inner">
          {items.length === 0 && (
            <div className="empty">
              <h2>Nothing here yet</h2>
              <p>Ask one agent a question, or start a Council: Codex, Claude and Grok answer independently, Grok critiques, Claude responds and Codex summarizes.</p>
              <p className="muted">Every reply in simulated mode comes from a simulated provider.</p>
            </div>
          )}
          {items.map((m) => {
            const run = m.questionOf === null ? undefined : runs.get(m.questionOf);
            if (run !== undefined) return <RunBlock key={m.id} run={run} byId={byId} p={p} />;
            return (
              <div className="note" key={m.id}>
                <MessageCard message={m} userName={p.userName} selected={p.selection.has(m.id)} canSelect={p.selection.size < p.maxSelection} onToggleSelect={p.onToggleSelect} />
              </div>
            );
          })}
        </div>
      </div>
      {showJump && (
        <button type="button" className="jump" onClick={() => toBottom(true)}>
          <ArrowDown /> New activity
        </button>
      )}
    </div>
  );
}

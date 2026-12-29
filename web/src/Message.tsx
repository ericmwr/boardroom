/** Transcript entries: messages, failed attempts and run status (Assignment 007A). */
import { useEffect, useState } from 'react';
import type { ApiAttempt, ApiMessage, ApiProviderId, ApiRun, ApiSynthesis } from '../../src/server/api-types.ts';
import { receives, SynthesisNote } from './Council.tsx';
import { AttemptDetails, liveEndTitle, STAGES, stageText } from './Live.tsx';
import { CopyButton, Markdown } from './Markdown.tsx';
import { Alert, ProviderMark } from './icons.tsx';
import { clock, ROLE_LONG, OUTCOME_LABEL, PROVIDER_FULL, PROVIDER_NAME, ROLE_LABEL, initials, plural, time } from './format.ts';

const LONG_CHARS = 1400;
const LONG_LINES = 22;

export function Avatar({ provider, userName }: { provider: ApiProviderId | null; userName: string }) {
  if (provider === null) return <div className="avatar avatar-human" aria-hidden="true">{initials(userName)}</div>;
  return <div className={`avatar avatar-${provider}`} aria-hidden="true"><ProviderMark provider={provider} /></div>;
}

function Body({ text, full }: { text: string; full?: boolean }) {
  const lines = text.split('\n').length;
  const long = text.length > LONG_CHARS || lines > LONG_LINES;
  const [open, setOpen] = useState(full === true || !long);
  return (
    <>
      <div className={`msg-text ${long && !open ? 'is-clamped' : ''}`}>
        <Markdown text={text} />
      </div>
      {long && (
        <button type="button" className="link-button msg-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : `Show full reply (${plural(lines, 'line')}, ${text.length.toLocaleString()} characters)`}
        </button>
      )}
    </>
  );
}

export function MessageCard(props: {
  message: ApiMessage;
  userName: string;
  attempt?: ApiAttempt;
  summary?: boolean;
  synthesis?: ApiSynthesis | null;
  /** Council turns: the earlier turns this one was given. */
  sees?: readonly number[];
  selected: boolean;
  canSelect: boolean;
  onToggleSelect: (id: string) => void;
}) {
  const { message: m, attempt } = props;
  const name = m.provider === null ? props.userName : PROVIDER_NAME[m.provider];
  return (
    <article className={`msg ${m.provider === null ? 'msg-human' : `msg-agent msg-${m.provider}`} ${props.summary === true ? 'msg-summary' : ''} ${props.selected ? 'is-selected' : ''}`} id={`m-${m.id}`} aria-label={`${name}${attempt !== undefined ? `, turn ${attempt.turn}` : ''}`}>
      <Avatar provider={m.provider} userName={props.userName} />
      <div className="msg-main">
        <header className="msg-head">
          <span className={`msg-name name-${m.provider ?? 'human'}`}>{name}</span>
          {attempt !== undefined && <span className="msg-turn">Turn {attempt.turn}</span>}
          {attempt !== undefined && attempt.role !== 'independent' && attempt.role !== 'ask' && <span className="msg-role">{ROLE_LABEL[attempt.role]}</span>}
          {m.simulated && <span className="sim-tag" title="This reply is a labelled fixture from a simulated provider">simulated</span>}
          {!m.simulated && m.provider !== null && <span className="live-tag" title={`A real reply from ${PROVIDER_FULL[m.provider]}${attempt?.reportedModel != null ? `; model: ${attempt.reportedModel}` : ''}`}>live</span>}
          {m.questionOf !== null && <span className="msg-role">Question</span>}
          <time className="msg-time" dateTime={m.createdAt}>{time(m.createdAt)}</time>
          <label className={`pick ${props.selected ? 'is-on' : ''}`} title={props.canSelect ? 'Share this message as context in the next discussion' : 'Up to 50 messages can be selected'}>
            <input type="checkbox" checked={props.selected} disabled={!props.canSelect && !props.selected} onChange={() => props.onToggleSelect(m.id)} />
            <span>Context</span>
          </label>
        </header>
        {props.sees !== undefined && <div className="msg-received">Received {receives(props.sees)}</div>}
        <Body text={m.text} full={props.summary === true} />
        {props.synthesis != null && <SynthesisNote synthesis={props.synthesis} />}
        {m.provider !== null && <div className="msg-tools"><CopyButton text={m.text} label={props.summary === true ? 'Copy synthesis' : 'Copy'} what={props.summary === true ? 'Copy synthesis' : `Copy the reply by ${name}`} /></div>}
      </div>
    </article>
  );
}

export function FailedAttempt({ attempt }: { attempt: ApiAttempt }) {
  // Found after Stop had already decided the attempt: shown next to it, never instead of it.
  const late = (attempt.evidence?.findings ?? []).filter((f) => !(attempt.reason ?? '').includes(f.text));
  return (
    <div className="attempt-failed" role="note">
      <Alert />
      <div>
        <strong>Turn {attempt.turn} · {PROVIDER_FULL[attempt.speaker]} · {ROLE_LABEL[attempt.role]}</strong> — attempt {attempt.attemptNo} {OUTCOME_LABEL[attempt.outcome ?? ''] ?? attempt.outcome ?? 'ended'}.
        {attempt.reason !== null && <span className="muted"> {attempt.reason.replace(/\.$/, '')}.</span>}
        {late.map((f) => <span key={f.code} className="muted"> {f.text}</span>)}
        {attempt.evidence !== null && <AttemptDetails evidence={attempt.evidence} />}
        <div className="muted small">Not part of the discussion or any later context.{attempt.lateResultRejected ? ' A late result arrived and was rejected.' : ''}</div>
      </div>
    </div>
  );
}

/** Seconds since `from`, counted by this browser's clock. */
function useElapsed(from: string): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.floor((now - Date.parse(from)) / 1000));
}

function LiveProgress({ attempt, timeoutMs, automatic }: { attempt: ApiAttempt; timeoutMs: number; automatic: boolean }) {
  const current = attempt.stages.at(-1) ?? null;
  const total = useElapsed(attempt.dispatchedAt);
  const inStage = useElapsed(current?.at ?? attempt.dispatchedAt);
  const reached = current === null ? -1 : STAGES.indexOf(current.stage);
  return (
    <div className="live-progress">
      <ol aria-label="Steps of this live question">
        {STAGES.map((s, i) => {
          const state = i === reached ? 'now' : attempt.stages.some((x) => x.stage === s) ? 'done' : 'open';
          return (
            <li key={s} className={`lp lp-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
              <span className="lp-dot" aria-hidden="true">{state === 'done' ? '✓' : ''}</span>
              <span>{stageText(s, attempt.speaker)}{state === 'now' && s === 'waiting' && timeoutMs > 0 && <span className="muted" aria-hidden="true"> {clock(inStage)} of at most {clock(Math.round(timeoutMs / 1000))}</span>}</span>
            </li>
          );
        })}
      </ol>
      <div className="muted small"><span aria-hidden="true">{clock(total)} since {automatic ? 'this turn began' : 'you sent it'}. </span>You can stop at any time.</div>
    </div>
  );
}

export function Thinking({ attempt, paused, live, automatic, timeoutMs }: { attempt: ApiAttempt; paused: boolean; live: boolean; automatic: boolean; timeoutMs: number }) {
  const { speaker, turn, role } = attempt;
  return (
    <div className={`msg msg-agent msg-${speaker} msg-thinking`} aria-live="polite">
      <Avatar provider={speaker} userName="" />
      <div className="msg-main">
        <header className="msg-head">
          <span className={`msg-name name-${speaker}`}>{PROVIDER_NAME[speaker]}</span>
          <span className="msg-turn">Turn {turn}</span>
          {role !== 'independent' && role !== 'ask' && <span className="msg-role">{ROLE_LABEL[role]}</span>}
        </header>
        {live ? <LiveProgress attempt={attempt} timeoutMs={timeoutMs} automatic={automatic} /> : <div className="typing"><span /><span /><span /> <em>{paused ? 'finishing this turn, then pausing' : 'responding (simulated)'}</em></div>}
      </div>
    </div>
  );
}

export function RunStatusBanner({ run, onReview }: { run: ApiRun; onReview: (id: string) => void }) {
  const used = `${run.attemptsUsed} of ${run.attemptLimit} attempts used`;
  const council = run.execution === 'live' && run.mode === 'council';
  if (run.execution === 'live' && !council && (run.status === 'incomplete' || run.status === 'cancelled')) {
    const last = run.attempts.at(-1);
    const who = last?.speaker ?? 'claude';
    return (
      <div className="run-end run-end-bad" role="status">
        <strong>{run.status === 'cancelled' ? 'Stopped.' : liveEndTitle(last?.outcome, who)}</strong>{' '}
        {run.status === 'cancelled' ? `Anything ${PROVIDER_NAME[who]} had already produced was discarded.` : 'Your question is kept. Nothing was retried.'}
        {last !== undefined && last.outcome !== 'interrupted' && !last.adapterSettled && ` Boardroom is still confirming that ${PROVIDER_FULL[who]} has ended.`} {used}.
      </div>
    );
  }
  switch (run.status) {
    case 'completed':
      return <div className="run-end run-end-ok">Discussion complete · {used}{council && run.endedAt !== null && ` · ${clock((Date.parse(run.endedAt) - Date.parse(run.createdAt)) / 1000)} from start to end`}</div>;
    case 'paused':
      return (
        <div className="run-end run-end-paused" role="status">
          <strong>Paused before turn {run.nextTurn}.</strong> {run.statusReason === null ? '' : `${run.statusReason.replace(/\.$/, '')}.`} {council ? `Nothing is on its way. Resume checks ${PROVIDER_FULL[run.plan[run.nextTurn - 1]!.speaker]} again and ${run.wholeApproval?.active === true ? `continues with the remaining turns under your approval, which is valid until ${time(run.wholeApproval.expiresAt)}` : `shows you the text of turn ${run.nextTurn}`}; or Stop.` : `Resume to continue (${plural(run.attemptsRemaining, 'attempt')} left), or Stop.`}
        </div>
      );
    case 'incomplete': {
      const last = run.attempts.at(-1);
      if (council && last !== undefined && last.outcome !== 'reply') {
        return (
          <div className="run-end run-end-bad" role="status">
            <span><strong>Incomplete: no final synthesis.</strong> Turn {last.turn} ({PROVIDER_FULL[last.speaker]}, {ROLE_LONG[last.role].toLowerCase()}) gave no usable answer: {liveEndTitle(last.outcome, last.speaker).toLowerCase()} The earlier answers are kept and can be copied. Nothing was tried again and no later turn was sent. {used}.</span>
          </div>
        );
      }
      return (
        <div className="run-end run-end-bad" role="status">
          <strong>Incomplete: no final verdict.</strong> {run.statusReason ?? ''}
          {run.missingTurns.length > 0 && <> Missing turn{run.missingTurns.length === 1 ? '' : 's'}: {run.missingTurns.join(', ')}.</>} {used}.
        </div>
      );
    }
    case 'cancelled':
      return <div className="run-end run-end-bad" role="status"><strong>Stopped.</strong> {run.statusReason ?? ''} {run.missingTurns.length > 0 ? 'No final verdict.' : ''} {used}.</div>;
    case 'interrupted':
      return (
        <div className="run-end run-end-bad" role="status">
          <strong>Interrupted.</strong> Boardroom closed while this discussion was running; any reply in progress is unknown and was not kept.
          {run.reviewRequired ? <button type="button" className="btn btn-small" onClick={() => onReview(run.id)}>Mark as reviewed</button> : <span className="muted"> Reviewed.</span>}
        </div>
      );
    case 'stopping':
      return <div className="run-end run-end-paused" role="status">Stopping…</div>;
    case 'running':
      return run.pauseRequested ? <div className="run-end run-end-paused" role="status">Pause requested: the current turn finishes, then the discussion pauses.</div> : null;
  }
}

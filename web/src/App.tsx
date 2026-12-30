/**
 * Boardroom browser application shell (Assignment 007A, M3).
 *
 * State lives on the server. The browser keeps only view choices (selected
 * channel, collapsed panels, the history selection for the next discussion)
 * and re-reads stored state whenever the event stream reports a change, so a
 * refresh, a second tab or a reconnect shows the same discussion and never
 * starts work.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiAppState, ApiChannelView, ApiCommandResult, ApiLiveProvider, ApiRun, ApiSession, ApiStartPreview, ApiStreamEvent } from '../../src/server/api-types.ts';
import type { ProjectsView } from '../../src/projects/api-types.ts';
import { api, ApiError, loadSession, newRequestId, projectApi } from './api.ts';
import { Composer, type ComposerDraft } from './Composer.tsx';
import { councilAuthorized, CouncilProgress, CouncilStartDialog } from './Council.tsx';
import { DeleteDialog, LiveConfirmDialog, PreviewDialog } from './Dialogs.tsx';
import { Inspector, StopButton } from './Inspector.tsx';
import { isLiveProvider, LIVE_PROVIDERS } from './Live.tsx';
import { NewProjectDialog, type ProjectPlace, ProjectScreen } from './Projects.tsx';
import { Sidebar } from './Sidebar.tsx';
import { type ReadResult, Sync } from './sync.ts';
import { Transcript } from './Transcript.tsx';
import { ChevronsLeft, Logo, Menu } from './icons.tsx';
import { PROVIDER_FULL, PROVIDER_NAME, STATUS_LABEL, isActive, runLabel } from './format.ts';

type Fatal = { kind: 'no_session' } | { kind: 'offline' } | null;
type Toast = { id: number; text: string; tone: 'info' | 'error' };

const pref = {
  get: (k: string): string | null => {
    try {
      return localStorage.getItem(`boardroom.${k}`);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null): void => {
    try {
      if (v === null) localStorage.removeItem(`boardroom.${k}`);
      else localStorage.setItem(`boardroom.${k}`, v);
    } catch {
      // Preferences are optional.
    }
  },
};

function useNarrow(query: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = (): void => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}

export function App() {
  const [session, setSession] = useState<ApiSession | null>(null);
  const [fatal, setFatal] = useState<Fatal>(null);
  const [state, setState] = useState<ApiAppState | null>(null);
  const [view, setView] = useState<ApiChannelView | null>(null);
  const [channelId, setChannelId] = useState<string | null>(() => pref.get('channel'));
  const [focusRunId, setFocusRunId] = useState<string | null>(null);
  const [newMode, setNewMode] = useState(false);
  const [scrollToRun, setScrollToRun] = useState<{ runId: string; nonce: number } | null>(null);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<ComposerDraft>({ text: '', mode: 'council', provider: 'claude', execution: 'simulated', councilApproval: 'automatic' });
  const [liveView, setLiveView] = useState<ApiLiveProvider>('claude');
  const [focusNonce, setFocusNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ data: Extract<ApiStartPreview, { ok: true }>; requestId: string; start: Record<string, unknown> } | null>(null);
  const [projects, setProjects] = useState<ProjectsView | null>(null);
  const [place, setPlace] = useState<ProjectPlace | null>(null);
  const [connecting, setConnecting] = useState(false);
  /** Counts the reads of the stored state, so that an open project is read again with it. */
  const [reads, setReads] = useState(0);
  const withProjects = useRef(false);
  const [deleting, setDeleting] = useState<{ id: string; name: string; error: string | null } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [live, setLive] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const narrow = useNarrow('(max-width: 900px)');
  const medium = useNarrow('(max-width: 1280px)');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => pref.get('sidebar') === 'collapsed');
  const [navOpen, setNavOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(() => pref.get('inspector') !== 'collapsed' && !window.matchMedia('(max-width: 1280px)').matches);

  // Entering a narrow layout closes both drawers so the transcript stays readable.
  useEffect(() => {
    if (narrow) {
      setInspectorOpen(false);
      setNavOpen(false);
    }
  }, [narrow]);

  const channelRef = useRef(channelId);
  channelRef.current = channelId;

  const toast = useCallback((text: string, tone: Toast['tone'] = 'error') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const handleError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) setFatal({ kind: 'no_session' });
    else if (e instanceof ApiError) toast(e.message);
    else setLive('reconnecting');
  }, [toast]);

  const instanceRef = useRef<string | null>(null);
  const workingRef = useRef(false);
  workingRef.current = (projects?.work ?? null) !== null || state !== null && (state.activeRun !== null || state.unresolvedWork || LIVE_PROVIDERS.some((p) => state.live[p].checking));

  /** One read of the stored state. What it shows replaces what is on screen; it never starts anything. */
  const readState = useCallback(async (): Promise<ReadResult> => {
    try {
      const wanted = channelRef.current;
      const [s, x] = await Promise.all([api.state(), withProjects.current ? projectApi.all() : null]);
      const cid = wanted !== null && s.channels.some((c) => c.id === wanted) ? wanted : s.channels[0]?.id ?? null;
      const v = cid === null ? null : await api.channel(cid);
      if (channelRef.current !== wanted) return 'ok'; // another channel was chosen meanwhile; its own read follows
      setState(s);
      if (cid !== wanted) {
        channelRef.current = cid;
        setChannelId(cid);
        pref.set('channel', cid);
      }
      setView(v);
      setProjects(x);
      setReads((n) => n + 1);
      setFatal(null);
      return 'ok';
    } catch (e) {
      if (!(e instanceof ApiError) || e.status >= 500) return 'again';
      handleError(e);
      return 'stop';
    }
  }, [handleError]);

  const sync = useRef<Sync | null>(null);
  const refresh = useCallback(async () => {
    await sync.current?.refresh();
  }, []);

  // Live updates: every event only triggers a re-read of stored state (sync.ts).
  useEffect(() => {
    const newSession = (): void => void loadSession().then((s) => {
      instanceRef.current = s.instanceId;
      setSession(s);
    }, () => setFatal({ kind: 'no_session' }));
    const keeper = new Sync({
      read: readState,
      working: () => workingRef.current,
      connection: setLive,
      open: ({ alive, news, lost }) => {
        const es = new EventSource('/api/events');
        es.addEventListener('open', alive);
        es.addEventListener('beat', alive);
        es.addEventListener('error', lost);
        es.addEventListener('update', (ev) => {
          const e = JSON.parse((ev as MessageEvent<string>).data) as ApiStreamEvent;
          if (e.type === 'hello' && instanceRef.current !== null && e.instanceId !== instanceRef.current) newSession();
          news();
        });
        return { close: () => es.close(), ended: () => es.readyState === EventSource.CLOSED };
      },
    });
    sync.current = keeper;
    const wake = (): void => {
      if (document.visibilityState === 'visible') keeper.wake();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    loadSession().then((s) => {
      if (sync.current !== keeper) return;
      withProjects.current = s.projects;
      instanceRef.current = s.instanceId;
      setSession(s);
      keeper.start();
      void keeper.refresh();
    }, (e: unknown) => setFatal(e instanceof ApiError && e.status === 401 ? { kind: 'no_session' } : { kind: 'offline' }));
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      keeper.close();
      sync.current = null;
    };
  }, [readState]);

  const selectChannel = (id: string): void => {
    setPlace(null);
    if (id === channelRef.current) return setNavOpen(false);
    channelRef.current = id;
    setChannelId(id);
    pref.set('channel', id);
    setSelection(new Set());
    setFocusRunId(null);
    setNewMode(false);
    setView(null);
    setNavOpen(false);
    void refresh();
  };

  const command = async (cmd: Record<string, unknown>): Promise<ApiCommandResult | null> => {
    setBusy(true);
    try {
      const r = await api.command(cmd);
      if (!r.ok) toast(r.message);
      await refresh();
      return r;
    } catch (e) {
      handleError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const projectCommand = async (cmd: Record<string, unknown>): Promise<{ ok: boolean; message: string; projectId?: string }> => {
    try {
      const r = await projectApi.command(cmd);
      await refresh();
      return r.ok ? { ok: true, message: '', ...(r.projectId !== undefined ? { projectId: r.projectId } : {}) } : { ok: false, message: r.message };
    } catch (e) {
      handleError(e);
      return { ok: false, message: 'Boardroom could not be reached.' };
    }
  };

  // ------------------------------------------------------------ derived view
  const runs = view?.runs ?? [];
  const focusRun = newMode ? null : runs.find((r) => r.id === focusRunId) ?? runs.find((r) => isActive(r.status)) ?? runs.at(-1) ?? null;
  const channelName = (id: string | null): string | null => state?.channels.find((c) => c.id === id)?.name ?? null;
  const activeRun = state?.activeRun ?? null;
  const activeInfo = activeRun === null ? null : { id: activeRun.id, status: activeRun.status, channelName: channelName(activeRun.channelId) };
  const selectedMessages = useMemo(() => (view?.messages ?? []).filter((m) => selection.has(m.id)), [view, selection]);
  const review = state?.reviewRequired[0];

  const councilOn = state !== null && councilAuthorized(state.council);
  const automaticOn = councilOn && state.council.automatic?.recorded === true;
  /** What Eric sees as chosen is what is previewed: Automatic counts only once his decision on it is recorded (015A). */
  const councilApproval = automaticOn ? draft.councilApproval : 'manual';

  // One provider's readiness is shown at a time: the one a live question would go to, otherwise the one last looked at.
  const liveProvider: ApiLiveProvider = draft.execution === 'live' && isLiveProvider(draft.provider) ? draft.provider : liveView;
  const changeDraft = (d: ComposerDraft): void => {
    if (isLiveProvider(d.provider) && d.provider !== draft.provider) setLiveView(d.provider);
    setDraft(d);
  };
  const viewLive = (p: ApiLiveProvider): void => {
    setLiveView(p);
    if (draft.execution === 'live') setDraft({ ...draft, provider: p });
  };
  const goLive = (): void => {
    const provider = state !== null && !state.live[liveView].ready ? (LIVE_PROVIDERS.find((p) => state.live[p].ready) ?? liveView) : liveView;
    setLiveView(provider);
    setDraft({ ...draft, execution: 'live', mode: councilOn ? draft.mode : 'ask', provider });
  };
  const checkLive = (): void => {
    setBusy(true);
    api.checkLive(liveProvider).then((r) => {
      if (!r.ok) toast(r.message);
      return refresh();
    }).catch(handleError).finally(() => setBusy(false));
  };
  const checkAll = (): void => {
    setBusy(true);
    // Each request only starts that provider's local checks; the server runs them one after the other.
    Promise.all(LIVE_PROVIDERS.map((p) => api.checkLive(p))).then((all) => {
      const no = all.find((r) => !r.ok);
      if (no !== undefined && !no.ok) toast(no.message);
      return refresh();
    }).catch(handleError).finally(() => setBusy(false));
  };
  /** Exactly the text on screen: its own approval, turn, provider and hash. */
  const approveTurn = (run: ApiRun): void => {
    const a = run.approval;
    if (a !== null) void command({ kind: 'approve-turn', runId: run.id, approvalId: a.id, turn: a.turn, provider: a.speaker, confirmedInputSha256: a.sha256 });
  };
  const liveUnsettled = runs.filter((r) => r.execution === 'live').flatMap((r) => r.attempts).find((a) => !a.adapterSettled && a.outcome !== 'interrupted');

  const startBlocked = ((): { text: string; action?: { label: string; run: () => void } } | null => {
    if (view === null) return { text: 'Create or select a channel to start a discussion.' };
    if (review !== undefined) {
      return {
        text: 'An interrupted discussion needs your review before a new one can start.',
        action: { label: 'Review it', run: () => { if (review.channelId !== channelRef.current) selectChannel(review.channelId); setFocusRunId(review.id); setNewMode(false); setScrollToRun({ runId: review.id, nonce: Date.now() }); } },
      };
    }
    if (activeRun !== null) {
      const where = channelName(activeRun.channelId);
      return { text: `A discussion is ${STATUS_LABEL[activeRun.status].toLowerCase()}${where !== null && activeRun.channelId !== view.channel.id ? ` in #${where}` : ''}. Only one runs at a time: wait for it, or pause or stop it.` };
    }
    if (state?.unresolvedWork === true && liveUnsettled !== undefined) return { text: `Boardroom is still confirming that ${PROVIDER_FULL[liveUnsettled.speaker]} has ended. New discussions are blocked until it has.` };
    if (state?.unresolvedWork === true) return { text: 'Earlier simulated provider work has not settled yet. New discussions are blocked until it does.' };
    if (draft.execution === 'live' && draft.mode === 'council' && state !== null) {
      if (LIVE_PROVIDERS.some((p) => state.live[p].checking)) return { text: 'Live Council: the readiness checks are running.' };
      if (!state.council.available) return { text: `Live Council: ${state.council.reasons[0] ?? 'not ready.'}`, action: { label: 'Check all three', run: checkAll } };
      if (selection.size > 0) return { text: 'A live Council shares no earlier messages.', action: { label: 'Clear selection', run: () => setSelection(new Set()) } };
    } else if (draft.execution === 'live' && state !== null) {
      const s = state.live[liveProvider];
      if (s.checking) return { text: `Live ${PROVIDER_NAME[liveProvider]}: the readiness check is running.` };
      if (!s.ready) return { text: `${PROVIDER_NAME[liveProvider]}: ${s.reason ?? 'Live mode is not ready.'}`, ...(s.configured ? { action: { label: 'Check readiness', run: checkLive } } : {}) };
      if (selection.size > 0 && !s.sharedHistoryAllowed) return { text: 'The first live question shares no earlier messages.', action: { label: 'Clear selection', run: () => setSelection(new Set()) } };
    }
    return null;
  })();
  const noteWarning = activeRun !== null && view !== null && activeRun.channelId === view.channel.id && activeRun.status === 'running'
    ? 'Posting here pauses the running discussion after its current turn.' : null;

  const toggleSelect = (id: string): void => {
    setSelection((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (n.size < (session?.limits.maxContextMessages ?? 50)) n.add(id);
      return n;
    });
  };

  const openPreview = async (): Promise<void> => {
    if (view === null) return;
    setBusy(true);
    try {
      const start = {
        channelId: view.channel.id, mode: draft.mode, ...(draft.mode === 'ask' ? { provider: draft.provider } : {}),
        question: draft.text, contextMessageIds: [...selection], ...(draft.execution === 'live' ? { execution: 'live' as const } : {}),
        ...(draft.execution === 'live' && draft.mode === 'council' ? { councilApproval } : {}),
      };
      const p = await api.preview(start);
      if (!p.ok) toast(p.message);
      else setPreview({ data: p, requestId: newRequestId(), start: { ...start, ...(p.execution === 'live' ? { confirmedInputSha256: p.inputSha256 } : {}) } });
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  };

  const confirmStart = async (): Promise<void> => {
    if (preview === null) return;
    // Exactly what was previewed, never the draft as it is now.
    const r = await command({ kind: 'start-run', requestId: preview.requestId, ...preview.start });
    if (r !== null && (r.ok || r.code === 'duplicate_request')) {
      setPreview(null);
      setDraft({ ...draft, text: '' });
      setSelection(new Set());
      setNewMode(false);
      if (r.runId !== undefined) setFocusRunId(r.runId);
    } else if (r !== null) {
      setPreview(null);
    }
  };

  const postNote = async (): Promise<void> => {
    if (view === null) return;
    const r = await command({ kind: 'post-message', requestId: newRequestId(), channelId: view.channel.id, text: draft.text });
    if (r?.ok === true) {
      setDraft({ ...draft, text: '' });
      if (r.note !== undefined) toast(r.note, 'info');
    }
  };

  const runCommand = (kind: 'pause-run' | 'resume-run' | 'stop-run' | 'acknowledge-interrupted', runId: string): void => {
    void command({ kind, runId }).then((r) => {
      if (r?.ok === true && r.note !== undefined && kind === 'pause-run') toast('Pausing after the current turn.', 'info');
    });
  };

  // ------------------------------------------------------------ render
  if (fatal?.kind === 'no_session') {
    return (
      <div className="gate">
        <Logo size={44} className="brand-logo" />
        <h1>Boardroom</h1>
        <p>Open Boardroom from the link printed in its terminal window. That link signs this browser in to your local Boardroom.</p>
        <p className="muted small">Start it with <code>npm.cmd run boardroom</code> in the Boardroom folder.</p>
      </div>
    );
  }
  if (session === null || state === null) {
    return (
      <div className="gate">
        <Logo size={44} className="brand-logo" />
        <h1>Boardroom</h1>
        <p className="muted">{fatal?.kind === 'offline' ? 'Boardroom is not responding. Is it still running in its terminal window?' : 'Loading…'}</p>
      </div>
    );
  }

  const title = newMode || focusRun === null ? (view === null ? 'Boardroom' : newMode ? 'New discussion' : view.channel.name) : focusRun.question;
  const shownLive = !newMode && focusRun !== null ? focusRun.execution === 'live' : draft.execution === 'live';
  const showInspector = narrow ? inspectorOpen : true;
  /** The live Council on screen, with its own Stop. */
  const council = !newMode && focusRun !== null && isActive(focusRun.status) && focusRun.execution === 'live' && focusRun.mode === 'council' ? focusRun : null;
  const headerStop = activeInfo !== null && council === null && (narrow || !inspectorOpen || activeInfo.id !== focusRun?.id);

  return (
    <div className={`app ${sidebarCollapsed && !narrow ? 'sb-collapsed' : ''} ${narrow ? 'is-narrow' : ''} ${medium ? 'is-medium' : ''} ${inspectorOpen ? 'in-open' : 'in-closed'} ${place !== null ? 'in-project' : ''}`}>
      {(!narrow || navOpen) && !(sidebarCollapsed && !narrow) && (
        <Sidebar
          state={state} channelId={channelId} focusRunId={focusRun?.id ?? null} userName={session.userName}
          collapsed={false}
          onCollapse={() => { if (narrow) setNavOpen(false); else { setSidebarCollapsed(true); pref.set('sidebar', 'collapsed'); } }}
          onNewDiscussion={() => { setPlace(null); setNewMode(true); setFocusRunId(null); setSelection(new Set()); setFocusNonce((n) => n + 1); setNavOpen(false); }}
          onSelectChannel={selectChannel}
          onSelectRun={(cid, rid) => { setPlace(null); if (cid !== channelRef.current) selectChannel(cid); setNewMode(false); setFocusRunId(rid); setScrollToRun({ runId: rid, nonce: Date.now() }); setNavOpen(false); }}
          onCreate={async (name) => {
            const r = await command({ kind: 'create-channel', name });
            if (r === null) return 'Could not reach Boardroom.';
            if (!r.ok) return r.message;
            if (r.channelId !== undefined) selectChannel(r.channelId);
            return null;
          }}
          onRename={async (id, name) => {
            const r = await command({ kind: 'rename-channel', channelId: id, name });
            return r === null ? 'Could not reach Boardroom.' : r.ok ? null : r.message;
          }}
          onDelete={(id) => setDeleting({ id, name: channelName(id) ?? '', error: null })}
          projects={projects} place={place}
          onProject={(id, page) => { setPlace({ projectId: id, page }); setNavOpen(false); }}
          onNewProject={() => { setConnecting(true); setNavOpen(false); }}
        />
      )}
      {sidebarCollapsed && !narrow && (
        <nav className="sidebar-rail" aria-label="Navigation (collapsed)">
          <button type="button" className="icon-btn" onClick={() => { setSidebarCollapsed(false); pref.set('sidebar', null); }} aria-label="Expand navigation" title="Expand navigation">
            <Logo size={26} className="brand-logo" />
          </button>
        </nav>
      )}
      {narrow && navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}

      {place !== null && projects !== null && (
        <ProjectScreen
          key={place.projectId} place={place} projects={projects} channels={state.channels} reads={reads} connection={live} onPlace={setPlace} command={projectCommand} onError={handleError}
          onChannel={(id) => { if (id === channelRef.current) setPlace(null); else selectChannel(id); }}
          onMenu={narrow ? () => setNavOpen(true) : null}
          discussion={activeInfo === null ? null : <StopButton runId={activeInfo.id} status={activeInfo.status} onCommand={runCommand} />}
        />
      )}
      {place === null && <main className="workspace">
        <header className="ws-head">
          {narrow && <button type="button" className="icon-btn" onClick={() => setNavOpen(true)} aria-label="Open navigation"><Menu /></button>}
          <div className="ws-title">
            <h1 title={title}>{title}</h1>
            {shownLive
              ? <span className="badge-live" title="A live question goes to the real provider you chose after you approve the exact text.">Live</span>
              : <span className="badge-sim" title="Provider replies here are labelled simulations. No real provider is called.">Simulated</span>}
          </div>
          <div className="ws-sub">
            {view !== null && title !== view.channel.name && <span className="muted">#{view.channel.name}</span>}
            {focusRun !== null && <span className={`pill st-${focusRun.status}`}>{runLabel(focusRun)}</span>}
            {live !== 'live' && <span className="pill st-reconnecting" title="The live update stream is reconnecting; stored state is unchanged">{live === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</span>}
            {headerStop && activeInfo !== null && <StopButton runId={activeInfo.id} status={activeInfo.status} onCommand={runCommand} />}
            {(narrow || !inspectorOpen) && (
              <button type="button" className="icon-btn" onClick={() => { setInspectorOpen(true); if (!narrow) pref.set('inspector', null); }} aria-label="Show discussion details" title="Show discussion details"><ChevronsLeft /></button>
            )}
          </div>
        </header>

        {council !== null && <CouncilProgress run={council} a={{ busy, onPause: (id) => runCommand('pause-run', id), onResume: (id) => runCommand('resume-run', id), onStop: (id) => runCommand('stop-run', id) }} />}

        {view === null ? (
          <div className="transcript-wrap">
            <div className="empty empty-center">
              <h2>{state.channels.length === 0 ? 'Welcome to Boardroom' : 'Select a channel'}</h2>
              <p>{state.channels.length === 0 ? 'Create a channel to begin. Channels keep discussions and history separate.' : 'Choose a channel on the left.'}</p>
            </div>
          </div>
        ) : (
          <Transcript
            view={view} userName={session.userName} focusRunId={focusRun?.id ?? null} selection={selection}
            maxSelection={session.limits.maxContextMessages} onToggleSelect={toggleSelect}
            onReview={(id) => runCommand('acknowledge-interrupted', id)} scrollToRun={scrollToRun} live={state.live}
            approval={{ busy, onApprove: approveTurn, onPause: (id) => void command({ kind: 'pause-run', runId: id }), onStop: (id) => runCommand('stop-run', id) }}
          />
        )}

        <Composer
          draft={{ ...draft, councilApproval }} automaticOn={automaticOn} onDraft={changeDraft} onLive={goLive} live={state.live} councilOn={councilOn} providers={session.providers} maxChars={session.limits.maxTextChars}
          selectedCount={selection.size} onClearSelection={() => setSelection(new Set())}
          startBlocked={startBlocked} noteBlocked={view === null ? 'Select a channel first' : null} noteWarning={noteWarning}
          busy={busy} onStart={() => void openPreview()} onPostNote={() => void postNote()} focusNonce={focusNonce}
        />
      </main>}

      {place === null && narrow && inspectorOpen && <div className="scrim" onClick={() => setInspectorOpen(false)} />}
      {place === null && (showInspector || !narrow) && (!narrow || inspectorOpen) && (
        <Inspector
          open={inspectorOpen}
          onToggle={() => { const next = !inspectorOpen; setInspectorOpen(next); if (!narrow) pref.set('inspector', next ? null : 'collapsed'); }}
          run={focusRun} activeRun={activeInfo} selected={selectedMessages} userName={session.userName}
          onDeselect={toggleSelect} onCommand={runCommand} busy={busy} unresolvedWork={state.unresolvedWork} live={state.live} liveProvider={liveProvider} onLiveProvider={viewLive} onCheckLive={checkLive} council={state.council} onCheckAll={checkAll}
        />
      )}

      {preview !== null && preview.data.execution === 'live' && preview.data.mode === 'council' && (
        <CouncilStartDialog preview={preview.data} council={state.council} busy={busy} onCancel={() => setPreview(null)} onConfirm={() => void confirmStart()} />
      )}
      {preview !== null && preview.data.execution === 'live' && preview.data.mode === 'ask' && (
        <LiveConfirmDialog preview={preview.data} states={state.live} busy={busy} onCancel={() => setPreview(null)} onConfirm={() => void confirmStart()} />
      )}
      {preview !== null && preview.data.execution !== 'live' && (
        <PreviewDialog preview={preview.data} userName={session.userName} busy={busy} onCancel={() => setPreview(null)} onConfirm={() => void confirmStart()} />
      )}
      {connecting && (
        <NewProjectDialog command={projectCommand} onClose={() => setConnecting(false)} onCreated={(id) => { setConnecting(false); setPlace({ projectId: id, page: 'sources' }); }} />
      )}
      {deleting !== null && (
        <DeleteDialog
          name={deleting.name} busy={busy} error={deleting.error} onCancel={() => setDeleting(null)}
          reviewFirst={((): { run: () => void } | null => {
            // A-040-02: the coordinator refuses deletion while an interrupted discussion here is unreviewed.
            const pending = state?.reviewRequired.find((r) => r.channelId === deleting.id);
            if (pending === undefined) return null;
            return { run: () => { setDeleting(null); if (pending.channelId !== channelRef.current) selectChannel(pending.channelId); setFocusRunId(pending.id); setNewMode(false); setScrollToRun({ runId: pending.id, nonce: Date.now() }); } };
          })()}
          onConfirm={(typed) => {
            void command({ kind: 'delete-channel', channelId: deleting.id, confirmName: typed }).then((r) => {
              if (r?.ok === true) {
                setDeleting(null);
                if (deleting.id === channelRef.current) {
                  channelRef.current = null;
                  setChannelId(null);
                  pref.set('channel', null);
                  setSelection(new Set());
                  void refresh();
                }
              } else if (r !== null) setDeleting({ ...deleting, error: r.message });
            });
          }}
        />
      )}
      <div className="toasts" aria-live="assertive">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.tone}`} role={t.tone === 'error' ? 'alert' : 'status'}>{t.text}</div>)}
      </div>
    </div>
  );
}

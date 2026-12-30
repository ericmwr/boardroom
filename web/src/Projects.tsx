/**
 * Projects: overview, sources and snapshots, permissions (Assignment 016C).
 *
 * Every change is one command to the server; the screen shows stored state.
 * Memory and investigations are named as not available, because nothing of
 * them exists yet. No page here gives anything to a provider.
 */
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import type { PreviewView, ProjectsView, ProjectView, SnapshotView, Work } from '../../src/projects/api-types.ts';
import type { ApiAppState } from '../../src/server/api-types.ts';
import { ApiError, projectApi } from './api.ts';
import { Modal } from './Dialogs.tsx';
import { SnapshotBrowser, Tree } from './SnapshotBrowser.tsx';
import { Alert, Check, Folder, Menu } from './icons.tsx';
import { bytes, count, moment, plural, shown } from './format.ts';

export type ProjectPage = 'overview' | 'sources' | 'permissions' | 'memory' | 'investigations';
export interface ProjectPlace {
  projectId: string;
  page: ProjectPage;
  /** An opened snapshot. */
  snapshot?: number;
}
export const PROJECT_PAGES: readonly { id: ProjectPage; label: string; later?: boolean }[] = [
  { id: 'sources', label: 'Sources and snapshot' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'memory', label: 'Memory', later: true },
  { id: 'investigations', label: 'Investigations', later: true },
];
type Command = (cmd: Record<string, unknown>) => Promise<{ ok: boolean; message: string; projectId?: string }>;

const LATER: Record<'memory' | 'investigations', { title: string; text: string }> = {
  memory: { title: 'Memory', text: 'Later, decisions and facts that you approve will be kept here. Nothing of it exists in this version, and nothing is being remembered.' },
  investigations: { title: 'Investigations', text: 'Later, Claude, Codex or Grok will be able to read a snapshot after you approve it. In this version no provider can see a project, not even in a connected channel.' },
};

/** One field and its problem. */
export function NewProjectDialog({ command, onClose, onCreated }: { command: Command; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const n = name.trim().replace(/\s+/g, ' ');
    if (n === '') return;
    setBusy(true);
    void command({ kind: 'create-project', name: n }).then((r) => {
      setBusy(false);
      if (r.ok && r.projectId !== undefined) onCreated(r.projectId);
      else setError(r.message);
    });
  };
  return (
    <Modal title="Connect a project" onClose={onClose}>
      <form onSubmit={submit}>
        <p>Give the project a name. In the next step you choose its folder and see what a snapshot would contain, before anything is copied.</p>
        <label className="field"><span>Project name</span><input value={name} maxLength={63} data-autofocus onChange={(e) => { setName(e.target.value); setError(null); }} /></label>
        <p className="muted small">Each project has its own private storage on this PC, separate from other projects and from your discussions.</p>
        {error !== null && <div className="form-err" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-gold" disabled={busy || name.trim() === ''}>Create project</button>
        </div>
      </form>
    </Modal>
  );
}

/** A deletion that needs its exact name or number. */
function ConfirmDialog({ title, word, label, button, children, onClose, onConfirm }: { title: string; word: string; label: string; button: string; children: ReactNode; onClose: () => void; onConfirm: (typed: string) => Promise<string | null> }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (typed !== word || busy) return;
    setBusy(true);
    void onConfirm(typed).then((problem) => {
      setBusy(false);
      if (problem === null) onClose();
      else setError(problem);
    });
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        {children}
        <label className="field"><span>{label}</span><input value={typed} placeholder={word} data-autofocus onChange={(e) => setTyped(e.target.value)} /></label>
        {error !== null && <div className="form-err" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-danger" disabled={typed !== word || busy}>{button}</button>
        </div>
      </form>
    </Modal>
  );
}

const WORK: Record<Work['kind'], string> = {
  create: 'Setting up the private storage', connect: 'Checking the folder', inspect: 'Looking at the folder', capture: 'Storing the snapshot', 'delete-snapshot': 'Deleting the snapshot', 'delete-project': 'Deleting the project',
};

function Working({ work, onStop }: { work: Work; onStop: () => void }) {
  const walk = work.kind === 'inspect' || work.kind === 'capture';
  return (
    <div className="pj-work" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{work.stopping ? 'Stopping' : WORK[work.kind]}…{walk && <span className="muted"> {plural(work.listed, 'entry', 'entries')} seen, {plural(work.files, 'file')} read, {bytes(work.textBytes)}</span>}</span>
      {walk && <button type="button" className="btn btn-small btn-stop" onClick={onStop} disabled={work.stopping}>Stop</button>}
    </div>
  );
}

function Limits({ p }: { p: ProjectsView }) {
  return <p className="muted small">Limits of one snapshot: {count(p.limits.files)} files, {bytes(p.limits.textBytes)} of text, {bytes(p.limits.fileBytes)} for one file. These limits are provisional. Boardroom never cuts a snapshot short: above a limit nothing is stored and it says so.</p>;
}

const CLASS: Record<string, string> = {
  protected: 'Protected: never read into a snapshot',
  excluded: 'Excluded: usually not useful, or left out by you',
  unsupported: 'Not supported: this version cannot store it safely',
  unreadable: 'Not readable: could not be read or checked',
};

function LeftOutTable({ rows, withheld }: { rows: PreviewView['leftOut']; withheld: number }) {
  return (
    <table className="pj-table">
      <tbody>
        {Object.keys(CLASS).flatMap((c) => {
          const own = rows.filter((r) => r.class === c);
          return own.length === 0 ? [] : [
            <tr key={c} className="pj-class"><th colSpan={2} scope="colgroup">{CLASS[c]}</th></tr>,
            ...own.map((r) => <tr key={r.reason}><td>{r.text}{r.folders > 0 && <span className="muted"> {r.folders === r.count ? 'Whole folders, not looked into.' : `${plural(r.folders, 'whole folder')}, not looked into.`}</span>}</td><td className="num">{count(r.count)}</td></tr>),
          ];
        })}
        {rows.length === 0 && <tr><td colSpan={2} className="muted">Nothing is left out.</td></tr>}
        <tr className="pj-class"><th colSpan={2} scope="colgroup">In stored files</th></tr>
        <tr><td>Lines withheld as possible secrets</td><td className="num">{count(withheld)}</td></tr>
      </tbody>
    </table>
  );
}

function Changes({ c }: { c: NonNullable<PreviewView['changes']> }) {
  const all = [['added', 'New', c.added], ['changed', 'Changed', c.changed], ['removed', 'Gone', c.removed]] as const;
  if (c.added + c.changed + c.removed === 0) return <p>No stored file is different from S-{c.since}.</p>;
  return (
    <div className="pj-changes">
      <p>Compared with S-{c.since}: <strong>{count(c.added)} new, {count(c.changed)} changed, {count(c.removed)} gone.</strong> S-{c.since} stays as it is.</p>
      {all.filter(([, , n]) => n > 0).map(([k, label, n]) => (
        <details key={k} open={n <= 12}>
          <summary>{label} ({count(n)})</summary>
          <ul>{c.names[k].map((x) => <li key={x}><code>{shown(x)}</code></li>)}</ul>
          {n > c.names[k].length && <p className="muted small">and {count(n - c.names[k].length)} more</p>}
        </details>
      ))}
    </div>
  );
}

function Scope({ v, all, send, disabled }: { v: ProjectView; all: ProjectsView; send: (c: Record<string, unknown>) => Promise<boolean>; disabled: boolean }) {
  const [include, setInclude] = useState<string[]>(v.settings.include);
  const [patterns, setPatterns] = useState(v.settings.patterns.join('\n'));
  const saved = JSON.stringify([v.settings.include, v.settings.patterns]);
  useEffect(() => {
    setInclude(v.settings.include);
    setPatterns(v.settings.patterns.join('\n'));
  }, [saved]);
  const lines = patterns.split('\n').map((x) => x.trim()).filter((x) => x !== '');
  const changed = JSON.stringify([[...include].sort(), lines]) !== JSON.stringify([[...v.settings.include].sort(), v.settings.patterns]);
  return (
    <details className="pj-scope" open={changed || undefined}>
      <summary>Choose what is left out{v.settings.include.length + v.settings.patterns.length > 0 ? ' (changed by you)' : ''}</summary>
      <p className="muted small">Keys, passwords, databases and <code>.git</code> are always left out. That cannot be changed here.</p>
      <fieldset className="pj-groups" disabled={disabled}>
        <legend>Usually left out. Tick to include:</legend>
        {all.groups.map((g) => (
          <label key={g.id}><input type="checkbox" checked={include.includes(g.id)} onChange={(e) => setInclude(e.target.checked ? [...include, g.id] : include.filter((x) => x !== g.id))} /> {g.label}</label>
        ))}
      </fieldset>
      <label className="field"><span>Also leave out, one entry for each line (for example <code>docs/old/</code> or <code>*.csv</code>)</span>
        <textarea rows={3} value={patterns} disabled={disabled} spellCheck={false} onChange={(e) => setPatterns(e.target.value)} />
      </label>
      <button type="button" className="btn btn-small" disabled={disabled || !changed} onClick={() => void send({ kind: 'set-scope', projectId: v.id, include, patterns: lines })}>Save</button>
      {changed && <span className="muted small"> Look at the folder again after saving.</span>}
    </details>
  );
}

function Preview({ v, p, all, send, disabled, onError }: { v: ProjectView; p: PreviewView; all: ProjectsView; send: (c: Record<string, unknown>) => Promise<boolean>; disabled: boolean; onError: (e: unknown) => void }) {
  const load = useCallback((folder: string) => projectApi.previewFolder(v.id, folder), [v.id, p.madeAt]);
  const same = p.changes !== null && p.changes.added + p.changes.changed + p.changes.removed === 0;
  return (
    <section className="pj-preview" aria-label="Preview">
      <h2>{v.snapshots.length === 0 ? 'What the snapshot would contain' : 'What a new snapshot would contain'}</h2>
      <p className="muted small">Looked at {moment(p.madeAt)}. Nothing has been stored yet.</p>
      {p.over !== null && (
        <div className="blockers" role="alert">
          <div><Alert size={14} /> The folder is above the limit ({({ files: 'number of files', textBytes: 'amount of text', entries: 'number of entries', depth: 'depth of folders' } as Record<string, string>)[p.over] ?? p.over}), so no snapshot can be made. Leave more out, or connect a smaller folder.</div>
          {p.largest.map((f) => <div key={f.folder}><code>{f.folder === '' ? '(top folder)' : shown(f.folder)}</code>: {plural(f.files, 'file')}</div>)}
        </div>
      )}
      <div className="pj-numbers">
        <div><strong>{count(p.files)}</strong><span>files</span></div>
        <div><strong>{bytes(p.textBytes)}</strong><span>of text</span></div>
        <div><strong>{count(p.leftOut.reduce((n, r) => n + r.count, 0))}</strong><span>left out</span></div>
        <div className={p.withheldCount > 0 ? 'warn' : ''}><strong>{count(p.withheldCount)}</strong><span>{p.withheldCount === 1 ? 'line' : 'lines'} withheld</span></div>
      </div>
      {p.changes !== null && <Changes c={p.changes} />}
      <h3>Left out</h3>
      <LeftOutTable rows={p.leftOut} withheld={p.withheldCount} />
      {p.withheldCount > 0 && (
        <details open={p.withheldCount <= 12}>
          <summary>Withheld lines ({count(p.withheldCount)})</summary>
          <p className="muted small">The lines themselves are not shown or stored. The check finds many secrets, but not every one.</p>
          <ul>{p.withheld.map((w, i) => <li key={i}><code>{shown(w.path)}</code>, line {w.line}: {w.kind}</li>)}</ul>
          {p.withheldCount > p.withheld.length && <p className="muted small">and {count(p.withheldCount - p.withheld.length)} more</p>}
        </details>
      )}
      <details><summary>All files and folders</summary><Tree key={p.madeAt} load={load} onError={onError} /></details>
      {p.digest !== null && p.files > 0 && (
        <div className="pj-confirm">
          <p>{all.wording.A2}</p>
          {same && <p className="muted small">Nothing changed, so confirming makes no new snapshot.</p>}
          <button type="button" className="btn btn-gold" disabled={disabled} onClick={() => void send({ kind: 'capture', projectId: v.id, confirmedDigest: p.digest })}>Store this snapshot</button>
        </div>
      )}
      {p.files === 0 && <p>There is nothing to store: every file is left out.</p>}
    </section>
  );
}

export function ProjectScreen({ place, projects, channels, reads, connection, onPlace, onChannel, onMenu, command, onError, discussion }: {
  place: ProjectPlace; projects: ProjectsView; channels: ApiAppState['channels']; reads: number; connection: string; onPlace: (p: ProjectPlace | null) => void; onChannel: (id: string) => void; onMenu: (() => void) | null; command: Command; onError: (e: unknown) => void;
  /** The Stop of a running discussion, which stays reachable from here. */
  discussion: ReactNode;
}) {
  const id = place.projectId;
  const listed = projects.projects.find((p) => p.id === id);
  const [v, setV] = useState<ProjectView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'project' } | { kind: 'snapshot'; n: number } | null>(null);
  const [folder, setFolder] = useState('');
  const [channel, setChannel] = useState('');
  const exists = listed !== undefined;

  useEffect(() => {
    if (!exists) return;
    let current = true;
    projectApi.project(id).then((x) => { if (current) setV(x); }, (e: unknown) => {
      // It was deleted in the meantime: the list says so with the next read.
      if (current && !(e instanceof ApiError && e.status === 404)) onError(e);
    });
    return () => { current = false; };
  }, [id, reads, exists]);

  const send = async (c: Record<string, unknown>): Promise<boolean> => {
    setError(null);
    const r = await command(c);
    if (!r.ok) setError(r.message);
    return r.ok;
  };
  const working = projects.work !== null;
  const own = projects.work?.projectId === id ? projects.work : null;
  const newest = v?.snapshots[0];
  const snapshot = place.snapshot === undefined ? undefined : v?.snapshots.find((s) => s.number === place.snapshot);
  const page = PROJECT_PAGES.find((p) => p.id === place.page);
  const title = snapshot !== undefined ? `S-${snapshot.number}` : (page?.label ?? listed?.name ?? 'Project');
  const look = (): void => {
    void send({ kind: 'inspect', projectId: id });
    onPlace({ projectId: id, page: 'sources' });
  };
  const newer = v?.preview?.changes ?? null;
  const freshness = ((): string => {
    if (newest === undefined) return '';
    if (newer === null || newer.since !== newest.number) return v?.source === null ? 'No folder is connected' : 'Not compared with the folder since then';
    const n = newer.added + newer.changed + newer.removed;
    return n === 0 ? `Same as the folder ${moment(v!.preview!.madeAt)}` : `The folder has ${plural(n, 'newer change')}`;
  })();

  return (
    <main className="workspace project">
      <header className="ws-head">
        {onMenu !== null && <button type="button" className="icon-btn" onClick={onMenu} aria-label="Open navigation"><Menu /></button>}
        <div className="ws-title"><h1 title={title}>{title}</h1><span className="badge-local" title="Projects stay on this PC. No provider receives anything from them.">On this PC only</span></div>
        <div className="ws-sub">
          {listed !== undefined && title !== listed.name && <button type="button" className="link-button" onClick={() => onPlace({ projectId: id, page: 'overview' })}>{listed.name}</button>}
          {snapshot !== undefined && <button type="button" className="link-button" onClick={() => onPlace({ projectId: id, page: 'sources' })}>All snapshots</button>}
          {connection !== 'live' && <span className="pill st-reconnecting">{connection === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</span>}
          {discussion}
        </div>
      </header>

      {snapshot !== undefined && v !== null ? (
        <SnapshotBrowser key={snapshot.number} projectId={id} snapshot={snapshot} newest={snapshot === newest} onError={onError} />
      ) : (
        <div className="pj-scroll">
          <div className="pj-inner">
            {listed === undefined ? (
              <div className="empty">
                <h2>This project is not there any more</h2>
                <p>{projects.notice !== null && !projects.notice.ok ? projects.notice.message : 'It was deleted.'}</p>
                <button type="button" className="btn" onClick={() => onPlace(null)}>Back to the channels</button>
              </div>
            ) : (
              <>
                {own !== null && <Working work={own} onStop={() => void send({ kind: 'stop-work', projectId: id })} />}
                {error !== null && <div className="blockers" role="alert"><div><Alert size={14} /> {error}</div></div>}
                {v?.problem != null && <div className="blockers" role="alert"><div><Alert size={14} /> {v.problem.message}</div></div>}
                {own === null && v?.notice != null && <div className={`pj-notice ${v.notice.ok ? 'is-ok' : ''}`} role="status">{v.notice.ok ? <Check size={15} /> : <Alert size={15} />} <span>{v.notice.message}</span></div>}
                {v === null && own === null && <p className="muted">Opening the project's private storage…</p>}

                {(place.page === 'memory' || place.page === 'investigations') && (
                  <div className="empty pj-later"><h2>{LATER[place.page].title}: not available yet</h2><p>{LATER[place.page].text}</p></div>
                )}

                {v !== null && place.page === 'overview' && (
                  <>
                    <div className="pj-cards">
                      <div className="pj-card">
                        <span className="muted small">Snapshot</span>
                        <strong className="pj-big">{newest === undefined ? 'None yet' : `S-${newest.number}`}</strong>
                        {newest !== undefined && <><span className="pj-made">{moment(newest.madeAt)}, {plural(newest.files, 'file')}</span><span className={newer !== null && newer.added + newer.changed + newer.removed > 0 ? 'warn small' : 'muted small'}>{freshness}</span></>}
                      </div>
                      <div className="pj-card is-later"><span className="muted small">Approved memory</span><strong className="pj-big">Not yet</strong><span className="muted small">Not available in this version</span></div>
                      <div className="pj-card is-later"><span className="muted small">Investigations</span><strong className="pj-big">Not yet</strong><span className="muted small">No provider can read a project in this version</span></div>
                    </div>
                    <div className="pj-actions">
                      {newest !== undefined && <button type="button" className="btn btn-gold" onClick={() => onPlace({ projectId: id, page: 'sources', snapshot: newest.number })}>Open S-{newest.number}</button>}
                      {v.source === null
                        ? <button type="button" className={`btn ${newest === undefined ? 'btn-gold' : ''}`} onClick={() => onPlace({ projectId: id, page: 'sources' })}>Choose the folder</button>
                        : <button type="button" className={`btn ${newest === undefined ? 'btn-gold' : ''}`} disabled={working || v.problem !== null} onClick={look}>{newest === undefined ? 'Look at the folder' : 'Check for changes and refresh'}</button>}
                    </div>
                    <h2>Channels</h2>
                    <p className="muted small">A connected channel shows the project's name. Discussions in it receive nothing from the project in this version. A channel can belong to one project.</p>
                    <ul className="pj-channels">
                      {v.channels.map((c) => (
                        <li key={c.id}><button type="button" className="link-button" onClick={() => onChannel(c.id)}>#{c.name}</button><button type="button" className="btn btn-small btn-ghost" onClick={() => void send({ kind: 'disconnect-channel', channelId: c.id })} aria-label={`Disconnect #${c.name}`}>Disconnect</button></li>
                      ))}
                    </ul>
                    {((): ReactNode => {
                      const free = channels.filter((c) => !projects.channels.some((x) => x.channelId === c.id));
                      if (free.length === 0) return <p className="muted small">{channels.length === 0 ? 'There are no channels yet.' : 'Every channel already belongs to a project.'}</p>;
                      return (
                        <form className="pj-row" onSubmit={(e) => { e.preventDefault(); if (channel !== '') void send({ kind: 'connect-channel', projectId: id, channelId: channel }).then(() => setChannel('')); }}>
                          <select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel to connect"><option value="">Choose a channel</option>{free.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select>
                          <button type="submit" className="btn btn-small" disabled={channel === ''}>Connect channel</button>
                        </form>
                      );
                    })()}
                    <h2>Delete this project</h2>
                    <p className="muted small">Removes its snapshots from Boardroom's storage. Your folder and your channels stay.</p>
                    <button type="button" className="btn btn-small btn-stop" disabled={working} onClick={() => setDialog({ kind: 'project' })}>Delete project…</button>
                  </>
                )}

                {v !== null && place.page === 'sources' && (
                  <>
                    {v.source === null ? (
                      <form className="pj-card pj-connect" onSubmit={(e) => { e.preventDefault(); if (folder.trim() !== '') void send({ kind: 'connect-folder', projectId: id, path: folder }).then((ok) => { if (ok) setFolder(''); }); }}>
                        <strong>Choose the project folder</strong>
                        <label className="field"><span>Full path of the folder. In the Explorer, click into the address bar and copy it.</span><input value={folder} maxLength={4000} spellCheck={false} placeholder="C:\Projects\bakery-planner" onChange={(e) => { setFolder(e.target.value); setError(null); }} /></label>
                        <p>{projects.wording.A1}</p>
                        <button type="submit" className="btn btn-gold" disabled={working || folder.trim() === ''}>Connect this folder</button>
                      </form>
                    ) : (
                      <div className="pj-card">
                        <div className="pj-card-head"><strong><Folder size={16} /> {shown(v.source.name)}</strong><span className="tag">Folder on this PC</span></div>
                        <code className="pj-path">{shown(v.source.path)}</code>
                        <span className="muted small">Connected {moment(v.source.connectedAt)}. A snapshot contains the files as they are, including changes that are not committed, and no history.</span>
                        {newest !== undefined && <span className={newer !== null && newer.added + newer.changed + newer.removed > 0 ? 'warn small' : 'muted small'}>{freshness}</span>}
                        <Scope v={v} all={projects} send={send} disabled={working} />
                        <div className="pj-actions">
                          <button type="button" className={`btn ${v.preview === null ? 'btn-gold' : ''}`} disabled={working || v.problem !== null} onClick={look}>{newest === undefined ? (v.preview === null ? 'Look at the folder' : 'Look again') : 'Check for changes and refresh'}</button>
                          <button type="button" className="btn btn-ghost" disabled={working} title="No new snapshots. Existing ones and your folder stay." onClick={() => void send({ kind: 'disconnect-folder', projectId: id })}>Disconnect folder</button>
                        </div>
                      </div>
                    )}
                    {v.preview !== null && own === null && <Preview v={v} p={v.preview} all={projects} send={send} disabled={working} onError={onError} />}
                    <h2>Snapshots</h2>
                    {v.snapshots.length === 0 ? <p className="muted">None yet.</p> : <Snapshots list={v.snapshots} disabled={working} onOpen={(n) => onPlace({ projectId: id, page: 'sources', snapshot: n })} onDelete={(n) => setDialog({ kind: 'snapshot', n })} />}
                    <Limits p={projects} />
                  </>
                )}

                {v !== null && place.page === 'permissions' && (
                  <>
                    <p>No provider may receive anything from this project. Sharing with a company does not exist in this version; it will be a separate choice for each company, off at first.</p>
                    <h2>What you allowed</h2>
                    {v.permissions.length === 0 ? <p className="muted">Nothing yet.</p> : (
                      <table className="pj-table">
                        <thead><tr><th>When</th><th>Choice</th><th>Wording</th></tr></thead>
                        <tbody>{v.permissions.map((p, i) => <tr key={i}><td className="nowrap">{moment(p.at)}</td><td>{p.action === 'given' ? 'Allowed' : 'Withdrawn'}</td><td>{p.wording}</td></tr>)}</tbody>
                      </table>
                    )}
                    <p className="muted small">Disconnecting the folder withdraws the permission to look at it. This list cannot be changed.</p>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === 'project' && listed !== undefined && (
        <ConfirmDialog title={`Delete ${listed.name}?`} word={listed.name} label="Type the project name to confirm" button="Delete project" onClose={() => setDialog(null)}
          onConfirm={async (typed) => {
            const r = await command({ kind: 'delete-project', projectId: id, confirmName: typed });
            if (r.ok) onPlace(null);
            return r.ok ? null : r.message;
          }}>
          <p>This removes {plural(v?.snapshots.length ?? 0, 'snapshot')} and the project from Boardroom. It cannot be undone.</p>
          <p className="muted small">Your folder, your channels and their discussions stay. Your own backups are not affected. Deleted data may remain recoverable on the drive with special tools.</p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'snapshot' && (
        <ConfirmDialog title={`Delete S-${dialog.n}?`} word={`S-${dialog.n}`} label="Type its number to confirm" button="Delete snapshot" onClose={() => setDialog(null)}
          onConfirm={async (typed) => {
            const r = await command({ kind: 'delete-snapshot', projectId: id, number: dialog.n, confirm: typed });
            return r.ok ? null : r.message;
          }}>
          <p>This removes the files of S-{dialog.n} from Boardroom's storage. It cannot be undone.</p>
          <p className="muted small">Your folder and other snapshots stay. Your own backups are not affected. Deleted data may remain recoverable on the drive with special tools.</p>
        </ConfirmDialog>
      )}
    </main>
  );
}

function Snapshots({ list, disabled, onOpen, onDelete }: { list: SnapshotView[]; disabled: boolean; onOpen: (n: number) => void; onDelete: (n: number) => void }) {
  return (
    <>
      <table className="pj-table pj-snapshots">
        <thead><tr><th>Number</th><th>Made</th><th>State</th><th>Files</th><th className="pj-wide">Identity</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.number}>
              <td><strong>S-{s.number}</strong></td>
              <td className="nowrap">{moment(s.madeAt)}</td>
              <td>{s.remind ? <span className="tag tag-warn">Not used for {s.unusedDays} days</span> : <span className="tag tag-ok">Ready</span>}</td>
              <td>{count(s.files)}<span className="muted"> · {bytes(s.textBytes)}</span></td>
              <td className="pj-wide"><code title={s.identity}>{s.identity.slice(0, 12)}</code></td>
              <td className="pj-links"><button type="button" className="link-button" onClick={() => onOpen(s.number)} aria-label={`Open S-${s.number}`}>Open</button><button type="button" className="link-button" disabled={disabled} onClick={() => onDelete(s.number)} aria-label={`Delete S-${s.number}`}>Delete…</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">A snapshot never changes and is never deleted by itself. The identity is calculated from its files and settings: the same content gives the same identity.</p>
    </>
  );
}

/** Left navigation: brand, new discussion, channels, recent discussions, local user (Assignment 007A). */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ProjectsView } from '../../src/projects/api-types.ts';
import type { ApiAppState } from '../../src/server/api-types.ts';
import { ChevronsLeft, Folder, Hash, Logo, More, Plus } from './icons.tsx';
import { type ProjectPage, PROJECT_PAGES, type ProjectPlace } from './Projects.tsx';
import { STATUS_LABEL, initials } from './format.ts';

interface Props {
  state: ApiAppState;
  channelId: string | null;
  focusRunId: string | null;
  userName: string;
  collapsed: boolean;
  onCollapse: () => void;
  onNewDiscussion: () => void;
  onSelectChannel: (id: string) => void;
  onSelectRun: (channelId: string, runId: string) => void;
  onCreate: (name: string) => Promise<string | null>;
  onRename: (id: string, name: string) => Promise<string | null>;
  onDelete: (id: string) => void;
  /** 016C. Null while they are not part of this Boardroom. */
  projects: ProjectsView | null;
  place: ProjectPlace | null;
  onProject: (id: string, page: ProjectPage) => void;
  onNewProject: () => void;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,62}$/;

function NameInput({ initial, placeholder, onSubmit, onCancel }: { initial: string; placeholder: string; onSubmit: (v: string) => Promise<string | null>; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const name = v.trim().replace(/\s+/g, ' ');
    if (!NAME.test(name)) return setErr('Use 1 to 63 letters, digits, spaces, - or _, starting with a letter or digit.');
    const problem = await onSubmit(name);
    if (problem !== null) setErr(problem);
  };
  return (
    <form className="name-form" onSubmit={(e) => void submit(e)}>
      <input ref={ref} value={v} maxLength={63} placeholder={placeholder} aria-label={placeholder} onChange={(e) => { setV(e.target.value); setErr(null); }} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }} onBlur={() => { if (v.trim() === '' || v === initial) onCancel(); }} />
      {err !== null && <div className="form-err" role="alert">{err}</div>}
    </form>
  );
}

export function Sidebar(p: Props) {
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  useEffect(() => {
    if (menu === null) return;
    const close = (): void => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  const projectOf = (channelId: string): string | undefined => {
    const id = p.projects?.channels.find((c) => c.channelId === channelId)?.projectId;
    return p.projects?.projects.find((x) => x.id === id)?.name;
  };

  return (
    <nav className={`sidebar ${p.collapsed ? 'is-collapsed' : ''}`} aria-label="Channels and discussions">
      <div className="brand">
        <Logo className="brand-logo" />
        <span className="brand-name">Boardroom</span>
        <button type="button" className="icon-btn sidebar-collapse" onClick={p.onCollapse} aria-label="Collapse navigation" title="Collapse navigation"><ChevronsLeft /></button>
      </div>
      <button type="button" className="btn-new" onClick={p.onNewDiscussion} disabled={p.channelId === null} title={p.channelId === null ? 'Create a channel first' : 'Start a new discussion in this channel'}>
        <Plus /> <span>New discussion</span>
      </button>

      <div className="nav-scroll">
        <div className="nav-head">
          <span>Channels</span>
          <button type="button" className="icon-btn icon-sm" onClick={() => setCreating(true)} aria-label="Create channel" title="Create channel"><Plus size={15} /></button>
        </div>
        <ul className="nav-list">
          {p.state.channels.map((c) => (
            <li key={c.id} className={`nav-item ${c.id === p.channelId && p.place === null ? 'is-on' : ''}`}>
              {renaming === c.id ? (
                <NameInput initial={c.name} placeholder="Channel name" onCancel={() => setRenaming(null)} onSubmit={async (v) => { const r = await p.onRename(c.id, v); if (r === null) setRenaming(null); return r; }} />
              ) : (
                <>
                  <button type="button" className="nav-link" onClick={() => p.onSelectChannel(c.id)} aria-current={c.id === p.channelId && p.place === null ? 'page' : undefined}>
                    <Hash className="nav-hash" />
                    <span className="nav-label">
                      {c.name}
                      {projectOf(c.id) !== undefined && <small className="nav-project">{projectOf(c.id)}</small>}
                    </span>
                    {c.hasActiveRun && <span className="live-dot" title="Discussion in progress" />}
                  </button>
                  <button type="button" className="icon-btn icon-sm nav-more" aria-label={`Channel options for ${c.name}`} aria-haspopup="menu" aria-expanded={menu === c.id} onClick={(e) => { e.stopPropagation(); setMenu(menu === c.id ? null : c.id); }}><More /></button>
                  {menu === c.id && (
                    <div className="menu" role="menu">
                      <button type="button" role="menuitem" onClick={() => { setMenu(null); setRenaming(c.id); }}>Rename</button>
                      <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(null); p.onDelete(c.id); }}>Delete…</button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
          {creating && (
            <li className="nav-item">
              <NameInput initial="" placeholder="New channel name" onCancel={() => setCreating(false)} onSubmit={async (v) => { const r = await p.onCreate(v); if (r === null) setCreating(false); return r; }} />
            </li>
          )}
          {p.state.channels.length === 0 && !creating && (
            <li className="nav-empty">
              <button type="button" className="link-button" onClick={() => setCreating(true)}>Create your first channel</button>
            </li>
          )}
        </ul>

        {p.projects !== null && (
          <>
            <div className="nav-head nav-head-recent">
              <span>Projects</span>
              <button type="button" className="icon-btn icon-sm" onClick={p.onNewProject} disabled={!p.projects.available} aria-label="Connect a project" title="Connect a project"><Plus size={15} /></button>
            </div>
            <ul className="nav-list">
              {p.projects.projects.map((x) => (
                <li key={x.id}>
                  <div className={`nav-item ${x.id === p.place?.projectId && p.place.page === 'overview' ? 'is-on' : ''}`}>
                    <button type="button" className="nav-link" onClick={() => p.onProject(x.id, 'overview')} aria-current={x.id === p.place?.projectId && p.place.page === 'overview' ? 'page' : undefined}>
                      <Folder size={16} className="nav-hash" /> <span className="nav-label">{x.name}</span>
                      {p.projects?.work?.projectId === x.id && <span className="live-dot" title="Boardroom is working on this project" />}
                    </button>
                  </div>
                  {x.id === p.place?.projectId && (
                    <ul className="nav-list nav-sub" aria-label={`Pages of ${x.name}`}>
                      {PROJECT_PAGES.map((g) => (
                        <li key={g.id} className={`nav-item ${p.place?.page === g.id ? 'is-on' : ''}`}>
                          <button type="button" className="nav-link" onClick={() => p.onProject(x.id, g.id)} aria-current={p.place?.page === g.id ? 'page' : undefined}>
                            <span className="nav-label">{g.label}</span>
                            {g.later && <small className="nav-later">Not yet</small>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {p.projects.projects.length === 0 && (
                <li className="nav-empty">
                  {p.projects.available ? <button type="button" className="link-button" onClick={p.onNewProject}>Connect a project</button> : <span className="muted small">{p.projects.reason?.message ?? 'Checking the private storage…'}</span>}
                </li>
              )}
            </ul>
          </>
        )}

        {p.state.recentRuns.length > 0 && (
          <>
            <div className="nav-head nav-head-recent"><span>Recent</span></div>
            <ul className="nav-list">
              {p.state.recentRuns.map((r) => (
                <li key={r.id} className={`nav-item ${r.id === p.focusRunId && p.place === null ? 'is-on' : ''}`}>
                  <button type="button" className="nav-link nav-recent" onClick={() => p.onSelectRun(r.channelId, r.id)} title={`${r.title} · #${r.channelName} · ${STATUS_LABEL[r.status]}`}>
                    <span className="nav-label">{r.title}</span>
                    <span className={`recent-status st-${r.status}`}>{r.status === 'completed' ? '' : STATUS_LABEL[r.status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="me">
        <div className="avatar avatar-human avatar-sm" aria-hidden="true">{initials(p.userName)}</div>
        <div className="me-text">
          <span>{p.userName}</span>
          <small>Local · this computer only</small>
        </div>
      </div>
    </nav>
  );
}

/**
 * Reading a snapshot: folders, search and one file with line numbers
 * (Assignment 016C). Read-only. Everything comes from the snapshot's own list
 * in Boardroom's storage, never from the folder, and is shown as plain text.
 */
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { FolderView, LeftOutGroup, NameHits, SnapshotView, StoredFile, TextHits } from '../../src/projects/api-types.ts';
import { projectApi } from './api.ts';
import { Alert, Doc, Folder } from './icons.tsx';
import { bytes, count, moment, plural, shown } from './format.ts';

const join = (folder: string, name: string): string => (folder === '' ? name : `${folder}/${name}`);

/** One folder, read when it is opened. */
export function Tree({ load, folder = '', selected, onOpen, onError }: { load: (folder: string) => Promise<FolderView>; folder?: string; selected?: string | null; onOpen?: (path: string) => void; onError: (e: unknown) => void }) {
  const [view, setView] = useState<FolderView | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let current = true;
    load(folder).then((v) => { if (current) setView(v); }, (e: unknown) => {
      if (!current) return;
      setFailed(true);
      onError(e);
    });
    return () => { current = false; };
  }, [load, folder]);
  if (failed) return <p className="muted small tree-note">This folder cannot be shown.</p>;
  if (view === null) return <p className="muted small tree-note">Loading…</p>;
  const toggle = (name: string): void => {
    const n = new Set(open);
    if (!n.delete(name)) n.add(name);
    setOpen(n);
  };
  return (
    <ul className="tree" aria-label={folder === '' ? 'Files' : folder}>
      {view.folders.map((f) => (
        <li key={`d ${f.name}`}>
          <button type="button" className="tree-row" aria-expanded={open.has(f.name)} onClick={() => toggle(f.name)}>
            <span className="tree-arrow" aria-hidden="true">{open.has(f.name) ? '▾' : '▸'}</span><Folder size={15} />
            <span className="tree-name">{shown(f.name)}</span>
            <span className="tree-info">{count(f.files)}{f.leftOut > 0 ? ` · ${count(f.leftOut)} left out` : ''}</span>
          </button>
          {open.has(f.name) && <Tree load={load} folder={join(folder, f.name)} selected={selected ?? null} {...(onOpen !== undefined ? { onOpen } : {})} onError={onError} />}
        </li>
      ))}
      {view.files.map((f) => {
        const path = join(folder, f.name);
        const inner = (
          <>
            <Doc size={15} /><span className="tree-name">{shown(f.name)}</span>
            {f.withheld > 0 && <span className="tag tag-warn">{plural(f.withheld, 'line')} withheld</span>}
            <span className="tree-info">{bytes(f.size)}</span>
          </>
        );
        return (
          <li key={`f ${f.name}`}>
            {onOpen === undefined
              ? <div className="tree-row is-file">{inner}</div>
              : <button type="button" className={`tree-row is-file ${selected === path ? 'is-on' : ''}`} aria-current={selected === path ? 'true' : undefined} onClick={() => onOpen(path)}>{inner}</button>}
          </li>
        );
      })}
      {view.leftOut.map((x) => (
        <li key={`x ${x.name}`} className="tree-row is-file is-out" title={x.text}>
          <span className="tree-name">{shown(x.name)}{x.kind === 'dir' ? '/' : ''}</span><span className="tree-info">left out: {x.text}</span>
        </li>
      ))}
      {view.folders.length + view.files.length + view.leftOut.length === 0 && <li className="muted small tree-note">Nothing here.</li>}
    </ul>
  );
}

const LINE_PX = 20;

/** The text of one file. Two plain text blocks side by side, so that a long file stays fast. */
function FileText({ file, line }: { file: StoredFile; line: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current !== null) box.current.scrollTop = line === null ? 0 : Math.max(0, (line - 1) * LINE_PX - box.current.clientHeight / 3);
  }, [file, line]);
  return (
    <div className="viewer-text" ref={box} tabIndex={0} role="region" aria-label={`Text of ${file.path}`}>
      <div className="viewer-body">
        <pre className="viewer-numbers" aria-hidden="true">{Array.from({ length: file.lines }, (_, i) => i + 1).join('\n')}</pre>
        <pre className="viewer-lines">{shown(file.text)}</pre>
        {file.withheld.map((w) => <span key={w.line} className="viewer-mark is-withheld" style={{ top: (w.line - 1) * LINE_PX }} />)}
        {line !== null && <span className="viewer-mark" style={{ top: (line - 1) * LINE_PX }} />}
      </div>
    </div>
  );
}

function LeftOutList({ groups }: { groups: LeftOutGroup[] }) {
  if (groups.length === 0) return <p className="muted">Nothing was left out of this snapshot.</p>;
  return (
    <div className="left-out-list">
      {groups.map((g) => (
        <details key={g.reason}>
          <summary>{g.text} <span className="muted">({count(g.count)})</span></summary>
          <ul>{g.entries.map((e) => <li key={e.path}><code>{shown(e.path)}{e.kind === 'dir' ? '/' : ''}</code></li>)}</ul>
          {g.count > g.entries.length && <p className="muted small">and {count(g.count - g.entries.length)} more</p>}
        </details>
      ))}
    </div>
  );
}

type Hits = { kind: 'names'; q: string; r: NameHits } | { kind: 'text'; q: string; r: TextHits };

export function SnapshotBrowser({ projectId, snapshot, newest, onError }: { projectId: string; snapshot: SnapshotView; newest: boolean; onError: (e: unknown) => void }) {
  const n = snapshot.number;
  const [file, setFile] = useState<{ data: StoredFile; line: number | null } | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'names' | 'text'>('names');
  const [exact, setExact] = useState(false);
  const [hits, setHits] = useState<Hits | null>(null);
  const [searching, setSearching] = useState(false);
  const [leftOut, setLeftOut] = useState<LeftOutGroup[] | null>(null);
  const load = useCallback((folder: string) => projectApi.folder(projectId, n, folder), [projectId, n]);
  const wanted = useRef(0);

  const open = (path: string, line: number | null = null): void => {
    const mine = ++wanted.current;
    projectApi.file(projectId, n, path).then((data) => {
      if (mine !== wanted.current) return;
      setLeftOut(null);
      setFile({ data, line });
    }, onError);
  };
  const search = (e: FormEvent): void => {
    e.preventDefault();
    const words = q.trim();
    if (words.length < 2) return;
    setSearching(true);
    (kind === 'names' ? projectApi.names(projectId, n, words).then((r) => setHits({ kind: 'names', q: words, r })) : projectApi.text(projectId, n, words, exact).then((r) => setHits({ kind: 'text', q: words, r }))).catch(onError).finally(() => setSearching(false));
  };
  const showLeftOut = (): void => void projectApi.leftOut(projectId, n).then((g) => { wanted.current++; setFile(null); setLeftOut(g); }, onError);

  return (
    <div className="browser">
      <div className="browser-side">
        <form className="browser-search" onSubmit={search} role="search">
          <input value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'names' ? 'Search file names' : 'Search in the text'} aria-label={kind === 'names' ? 'Search file names' : 'Search in the text'} />
          <div className="browser-search-row">
            <label><input type="radio" name="kind" checked={kind === 'names'} onChange={() => setKind('names')} /> Names</label>
            <label><input type="radio" name="kind" checked={kind === 'text'} onChange={() => setKind('text')} /> Text</label>
            {kind === 'text' && <label><input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} /> Match case</label>}
            <button type="submit" className="btn btn-small" disabled={searching || q.trim().length < 2}>{searching ? 'Searching…' : 'Search'}</button>
          </div>
        </form>
        {hits !== null && (
          <div className="hits" aria-live="polite">
            <div className="hits-head">
              <span>{hits.kind === 'names' ? plural(hits.r.count, 'file') : `${hits.r.more ? 'More than ' : ''}${plural(hits.r.hits.length, 'place')} in ${plural(new Set(hits.r.hits.map((h) => h.path)).size, 'file')}`} with “{hits.q}”</span>
              <button type="button" className="link-button" onClick={() => setHits(null)}>Show all files</button>
            </div>
            <ul className="tree">
              {hits.kind === 'names'
                ? hits.r.paths.map((p) => <li key={p}><button type="button" className="tree-row is-file" onClick={() => open(p)}><Doc size={15} /><span className="tree-name">{shown(p)}</span></button></li>)
                : hits.r.hits.map((h, i) => (
                  <li key={i}>
                    <button type="button" className="tree-row is-hit" onClick={() => open(h.path, h.line)}>
                      <span className="hit-place">{shown(h.path)}:{h.line}</span>
                      <code className="hit-text">{shown(h.before)}<mark>{shown(h.hit)}</mark>{shown(h.after)}</code>
                    </button>
                  </li>
                ))}
            </ul>
            {hits.kind === 'names' && hits.r.count > hits.r.paths.length && <p className="muted small tree-note">The first {hits.r.paths.length} are shown.</p>}
            {hits.kind === 'text' && <p className="muted small tree-note">Files that were left out and withheld lines are not searched.</p>}
          </div>
        )}
        {hits === null && <Tree load={load} selected={file?.data.path ?? null} onOpen={open} onError={onError} />}
      </div>
      <section className="viewer" aria-label="File">
        {file !== null && (
          <>
            <header className="viewer-head">
              <strong>{shown(file.data.path)}</strong>
              <span className="muted small">{plural(file.data.lines, 'line')} · S-{n}, {moment(snapshot.madeAt)}{newest ? '' : ' · older snapshot'} · read-only</span>
              {file.data.withheld.length > 0 && <span className="viewer-warn"><Alert size={14} /> {plural(file.data.withheld.length, 'line')} withheld as a possible secret (line {file.data.withheld.map((w) => w.line).slice(0, 12).join(', ')}). The original is only in your folder.</span>}
            </header>
            <FileText file={file.data} line={file.line} />
          </>
        )}
        {file === null && leftOut !== null && (
          <div className="viewer-empty is-list"><h2>Left out of S-{n}</h2><LeftOutList groups={leftOut} /></div>
        )}
        {file === null && leftOut === null && (
          <div className="viewer-empty">
            <h2>S-{n}</h2>
            <p>{plural(snapshot.files, 'file')}, {bytes(snapshot.textBytes)}, made {moment(snapshot.madeAt)}. Choose a file on the left.</p>
            <p className="muted">This is the text as it was then. Later changes in your folder are not here.</p>
            {snapshot.leftOut > 0 && <button type="button" className="btn btn-small" onClick={showLeftOut}>What was left out ({count(snapshot.leftOut)})</button>}
          </div>
        )}
      </section>
    </div>
  );
}

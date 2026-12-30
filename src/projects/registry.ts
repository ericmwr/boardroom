/**
 * Projects in the conversation database (Assignment 016C, migration 8): names,
 * the connected folder, choices, connected channels and the history of
 * permissions. No text of a project is stored here. Every change runs under
 * the same instance check as the conversations.
 */
import { randomUUID } from 'node:crypto';
import { type Db, transaction } from '../app/db.ts';
import type { FileIdentity } from '../workroot/journal-schema.ts';
import type { PermissionView, ProjectState } from './api-types.ts';
import { type Group, isGroup, type ScopeSettings } from './rules.ts';

export interface Project {
  id: string;
  name: string;
  state: ProjectState;
  createdAt: string;
  settings: ScopeSettings;
}
export interface FolderSource {
  id: string;
  name: string;
  path: string;
  identity: FileIdentity;
  connectedAt: string;
}

/** The exact wording that is shown and stored. Neither names the project or its folder. */
export const WORDING = {
  A1: 'Boardroom may look at this folder on this PC when I ask it to: list its files, read them and count them. Nothing is copied, changed or sent to anyone.',
  A2: 'Boardroom may store the files shown in this preview as one snapshot in its private storage on this PC. The snapshot stays until I delete it. It is not given to any provider.',
} as const;

type Row = Record<string, unknown>;

export class Registry {
  readonly #db: Db;
  readonly #guard: () => void;
  readonly #now: () => string;
  constructor(db: Db, guard: () => void, now: () => string) {
    this.#db = db;
    this.#guard = guard;
    this.#now = now;
  }

  #change<T>(f: (now: string) => T): T {
    return transaction(this.#db, () => {
      this.#guard();
      return f(this.#now());
    });
  }
  #project(r: Row): Project {
    return {
      id: String(r.id), name: String(r.name), state: r.state as ProjectState, createdAt: String(r.created_at),
      settings: { include: (JSON.parse(String(r.include)) as unknown[]).filter(isGroup) as Group[], patterns: JSON.parse(String(r.patterns)) as string[] },
    };
  }

  list(): Project[] {
    return (this.#db.prepare("SELECT * FROM projects WHERE state <> 'deleted' ORDER BY name COLLATE NOCASE").all() as Row[]).map((r) => this.#project(r));
  }
  get(id: string): Project | null {
    const r = this.#db.prepare("SELECT * FROM projects WHERE id = ? AND state <> 'deleted'").get(id) as Row | undefined;
    return r === undefined ? null : this.#project(r);
  }
  nameTaken(name: string): boolean {
    return this.#db.prepare("SELECT 1 FROM projects WHERE name = ? COLLATE NOCASE AND state <> 'deleted'").get(name) !== undefined;
  }
  begin(name: string): string {
    const id = `proj_${randomUUID().replaceAll('-', '')}`;
    this.#change((now) => this.#db.prepare("INSERT INTO projects (id, name, state, created_at) VALUES (?, ?, 'creating', ?)").run(id, name, now));
    return id;
  }
  activate(id: string): void {
    this.#change(() => this.#db.prepare("UPDATE projects SET state = 'active' WHERE id = ? AND state = 'creating'").run(id));
  }
  setSettings(id: string, s: ScopeSettings): void {
    this.#change(() => this.#db.prepare('UPDATE projects SET include = ?, patterns = ? WHERE id = ?').run(JSON.stringify(s.include), JSON.stringify(s.patterns), id));
  }

  source(projectId: string): FolderSource | null {
    const r = this.#db.prepare('SELECT * FROM project_sources WHERE project_id = ? AND disconnected_at IS NULL').get(projectId) as Row | undefined;
    if (r === undefined) return null;
    return { id: String(r.id), name: String(r.name), path: String(r.path), identity: { volumeSerial: String(r.volume_serial), fileId: String(r.file_id), creationTime: String(r.creation_time) }, connectedAt: String(r.connected_at) };
  }
  connect(projectId: string, s: { name: string; path: string; identity: FileIdentity }): void {
    this.#change((now) => {
      this.#db
        .prepare("INSERT INTO project_sources (id, project_id, kind, name, path, volume_serial, file_id, creation_time, connected_at) VALUES (?, ?, 'folder', ?, ?, ?, ?, ?, ?)")
        .run(`src_${randomUUID().replaceAll('-', '')}`, projectId, s.name, s.path, s.identity.volumeSerial, s.identity.fileId, s.identity.creationTime, now);
      this.#permission(projectId, 'A1', 'given', null, now);
    });
  }
  disconnect(projectId: string): void {
    this.#change((now) => {
      // The path is not kept once the folder is disconnected.
      this.#db.prepare("UPDATE project_sources SET disconnected_at = ?, path = '' WHERE project_id = ? AND disconnected_at IS NULL").run(now, projectId);
      this.#permission(projectId, 'A1', 'withdrawn', null, now);
    });
  }
  #permission(projectId: string, permission: 'A1' | 'A2', action: 'given' | 'withdrawn', covers: string | null, now: string): void {
    this.#db.prepare('INSERT INTO project_permissions (project_id, permission, action, wording, covers, at) VALUES (?, ?, ?, ?, ?, ?)').run(projectId, permission, action, WORDING[permission], covers, now);
  }
  /** Eric confirmed one preview; `covers` is its digest. */
  confirmSnapshot(projectId: string, digest: string): void {
    this.#change((now) => this.#permission(projectId, 'A2', 'given', digest, now));
  }
  permissions(projectId: string): PermissionView[] {
    return (this.#db.prepare('SELECT permission, action, wording, at FROM project_permissions WHERE project_id = ? ORDER BY id DESC LIMIT 200').all(projectId) as Row[]).map((r) => ({ permission: r.permission, action: r.action, wording: r.wording, at: r.at }) as PermissionView);
  }

  channels(): { channelId: string; projectId: string; name: string }[] {
    return (this.#db.prepare('SELECT p.channel_id, p.project_id, c.name FROM project_channels p JOIN channels c ON c.id = p.channel_id ORDER BY c.name COLLATE NOCASE').all() as Row[]).map((r) => ({ channelId: String(r.channel_id), projectId: String(r.project_id), name: String(r.name) }));
  }
  channelExists(id: string): boolean {
    return this.#db.prepare('SELECT 1 FROM channels WHERE id = ?').get(id) !== undefined;
  }
  projectOf(channelId: string): string | null {
    const r = this.#db.prepare('SELECT project_id FROM project_channels WHERE channel_id = ?').get(channelId) as Row | undefined;
    return r === undefined ? null : String(r.project_id);
  }
  connectChannel(channelId: string, projectId: string): void {
    this.#change((now) => this.#db.prepare('INSERT INTO project_channels (channel_id, project_id, connected_at) VALUES (?, ?, ?)').run(channelId, projectId, now));
  }
  disconnectChannel(channelId: string): void {
    this.#change(() => this.#db.prepare('DELETE FROM project_channels WHERE channel_id = ?').run(channelId));
  }

  /** From here on the project cannot be used; its storage is removed next. */
  beginDeletion(projectId: string): void {
    const connected = this.source(projectId) !== null;
    this.#change((now) => {
      this.#db.prepare("UPDATE projects SET state = 'deleting' WHERE id = ? AND state = 'active'").run(projectId);
      this.#db.prepare('DELETE FROM project_channels WHERE project_id = ?').run(projectId);
      if (connected) this.#permission(projectId, 'A1', 'withdrawn', null, now);
      this.#db.prepare('DELETE FROM project_sources WHERE project_id = ?').run(projectId);
    });
  }
  /** Name and choices go; the number and the history of permissions stay. */
  endDeletion(projectId: string): void {
    this.#change((now) => this.#db.prepare("UPDATE projects SET state = 'deleted', name = '', deleted_at = ?, include = '[]', patterns = '[]' WHERE id = ?").run(now, projectId));
  }
}

/**
 * JSON shapes of the project functions (Assignment 016C). Shared by the service,
 * the local server and the browser, so this file imports nothing.
 */

export type ProjectState = 'creating' | 'active' | 'deleting';
export interface ScopeView {
  /** Default exclusions that Eric includes. */
  include: string[];
  patterns: string[];
}
export interface PermissionView {
  permission: 'A1' | 'A2';
  action: 'given' | 'withdrawn';
  wording: string;
  at: string;
}
export type WorkKind = 'create' | 'connect' | 'inspect' | 'capture' | 'delete-snapshot' | 'delete-project';
export interface Work {
  kind: WorkKind;
  projectId: string;
  startedAt: string;
  listed: number;
  files: number;
  textBytes: number;
  stopping: boolean;
}
export interface Notice {
  kind: WorkKind;
  ok: boolean;
  code: string;
  message: string;
  at: string;
}

export interface PreviewView {
  digest: string | null;
  madeAt: string;
  files: number;
  textBytes: number;
  folders: number;
  listed: number;
  over: string | null;
  largest: { folder: string; files: number }[];
  leftOut: { reason: string; class: string; text: string; count: number; folders: number }[];
  withheld: { path: string; line: number; kind: string }[];
  withheldCount: number;
  changes: ChangesView | null;
}
export interface ChangesView {
  since: number;
  added: number;
  changed: number;
  removed: number;
  /** At most 200 names of each kind. */
  names: { added: string[]; changed: string[]; removed: string[] };
}
export interface SnapshotView {
  number: number;
  madeAt: string;
  usedAt: string;
  identity: string;
  files: number;
  textBytes: number;
  leftOut: number;
  withheld: number;
  settings: ScopeView;
  unusedDays: number;
  remind: boolean;
}
export interface ProjectView {
  id: string;
  name: string;
  state: ProjectState;
  createdAt: string;
  settings: ScopeView;
  source: { name: string; path: string; connectedAt: string } | null;
  channels: { id: string; name: string }[];
  problem: { code: string; message: string } | null;
  snapshots: SnapshotView[];
  preview: PreviewView | null;
  work: Work | null;
  notice: Notice | null;
  permissions: PermissionView[];
}
export interface ProjectsView {
  available: boolean;
  /** Why projects cannot be used here. Null while it has not been checked. */
  reason: { code: string; message: string } | null;
  projects: { id: string; name: string; state: ProjectState; channels: number }[];
  channels: { channelId: string; projectId: string }[];
  work: Work | null;
  /** The last creation that did not work. */
  notice: Notice | null;
  groups: { id: string; label: string }[];
  limits: { files: number; textBytes: number; fileBytes: number };
  wording: { A1: string; A2: string };
}
export interface FolderView {
  folder: string;
  folders: { name: string; files: number; textBytes: number; leftOut: number }[];
  files: { name: string; size: number; lines: number; withheld: number }[];
  leftOut: { name: string; kind: 'dir' | 'file'; reason: string; text: string }[];
}

export interface LeftOutGroup {
  reason: string;
  class: string;
  text: string;
  count: number;
  /** At most 200. */
  entries: { path: string; kind: 'dir' | 'file' }[];
}
export interface StoredFile {
  path: string;
  text: string;
  lines: number;
  withheld: { line: number; kind: string }[];
}
export interface TextHit {
  path: string;
  line: number;
  /** Part of the line around the hit. */
  before: string;
  hit: string;
  after: string;
}
export interface TextHits {
  hits: TextHit[];
  /** There are more hits than shown. */
  more: boolean;
  /** Files that were searched. */
  files: number;
}
export interface NameHits {
  paths: string[];
  count: number;
}
export type ProjectResult = { ok: true; projectId?: string } | { ok: false; code: string; message: string };

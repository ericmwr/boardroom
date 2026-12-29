/**
 * Browser side of the local API (Assignment 007A). Every state change is one
 * coordinator command sent with the CSRF header; reads only fetch stored state.
 */
import type { FolderView, LeftOutGroup, NameHits, ProjectResult, ProjectsView, ProjectView, StoredFile, TextHits } from '../../src/projects/api-types.ts';
import type { ApiAppState, ApiChannelView, ApiCommandResult, ApiRun, ApiSession, ApiStartPreview } from '../../src/server/api-types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let csrf = '';

/** A local read answers at once; one that does not is given up and repeated (sync.ts). */
const READ_TIMEOUT_MS = 8_000;
/** Before a project's storage is opened, Windows is asked for its permissions; a search may read 300 MB. */
const PROJECT_READ_TIMEOUT_MS = 90_000;

async function read<T>(path: string, timeoutMs = READ_TIMEOUT_MS): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (res.ok) return (await res.json()) as T; // a cut-off body is a failed read, never an empty state
  const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
  throw new ApiError(res.status, body.code ?? 'error', body.message ?? `request failed (${res.status})`);
}

async function write<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'x-boardroom-csrf': csrf },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as T & { ok?: boolean; code?: string; message?: string };
  if (res.status === 401 || res.status === 403 || res.status >= 500) throw new ApiError(res.status, body.code ?? 'error', body.message ?? `request failed (${res.status})`);
  return body;
}

export async function loadSession(): Promise<ApiSession> {
  const s = await read<ApiSession>('/api/session');
  csrf = s.csrf;
  return s;
}

export const api = {
  state: () => read<ApiAppState>('/api/state'),
  channel: (id: string) => read<ApiChannelView>(`/api/channels/${encodeURIComponent(id)}`),
  run: (id: string) => read<ApiRun>(`/api/runs/${encodeURIComponent(id)}`),
  command: (cmd: Record<string, unknown>) => write<ApiCommandResult>('/api/commands', { ...cmd, actor: 'human' }),
  preview: (p: { channelId: string; mode: 'ask' | 'council'; provider?: string; question: string; contextMessageIds: string[]; execution?: 'live'; councilApproval?: 'automatic' | 'manual' }) => write<ApiStartPreview>('/api/preview', p),
  checkLive: (provider: 'claude' | 'codex' | 'grok') => write<{ ok: true } | { ok: false; code: string; message: string }>('/api/live/check', { provider }),
};

const inProject = <T>(id: string, rest: string, query: Record<string, string> = {}): Promise<T> =>
  read<T>(`/api/projects/${encodeURIComponent(id)}${rest}${Object.keys(query).length === 0 ? '' : `?${new URLSearchParams(query).toString()}`}`, PROJECT_READ_TIMEOUT_MS);

/** Projects and snapshots (016C). Every address names something in a stored list, never a file on the disk. */
export const projectApi = {
  all: () => read<ProjectsView>('/api/projects'),
  project: (id: string) => inProject<ProjectView>(id, ''),
  previewFolder: (id: string, folder: string) => inProject<FolderView>(id, '/preview', { folder }),
  folder: (id: string, n: number, folder: string) => inProject<FolderView>(id, `/snapshots/${n}/folder`, { folder }),
  file: (id: string, n: number, path: string) => inProject<StoredFile>(id, `/snapshots/${n}/file`, { path }),
  leftOut: (id: string, n: number) => inProject<LeftOutGroup[]>(id, `/snapshots/${n}/left-out`),
  names: (id: string, n: number, q: string) => inProject<NameHits>(id, `/snapshots/${n}/names`, { q }),
  text: (id: string, n: number, q: string, exactCase: boolean) => inProject<TextHits>(id, `/snapshots/${n}/text`, { q, ...(exactCase ? { case: '1' } : {}) }),
  command: (cmd: Record<string, unknown>) => write<ProjectResult>('/api/projects/commands', { ...cmd, actor: 'human' }),
};

export function newRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, '')}`;
}

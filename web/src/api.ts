/**
 * Browser side of the local API (Assignment 007A). Every state change is one
 * coordinator command sent with the CSRF header; reads only fetch stored state.
 */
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

async function read<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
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

export function newRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, '')}`;
}

/** Labels and small formatting helpers (Assignment 007A). */
import type { ApiProviderId, ApiRun, ApiRunStatus, ApiTurnRole } from '../../src/server/api-types.ts';

export const PROVIDER_NAME: Record<ApiProviderId, string> = { codex: 'Codex', claude: 'Claude', grok: 'Grok' };
export const PROVIDER_FULL: Record<ApiProviderId, string> = { codex: 'Codex', claude: 'Claude Code', grok: 'Grok Build' };

export const ROLE_LABEL: Record<ApiTurnRole, string> = { ask: 'Answer', independent: 'Answer', critique: 'Critique', rebuttal: 'Rebuttal', summary: 'Summary' };

export const ROLE_LONG: Record<ApiTurnRole, string> = { ask: 'Answer', independent: 'Independent answer', critique: 'Critique', rebuttal: 'Rebuttal', summary: 'Final synthesis' };

export const STATUS_LABEL: Record<ApiRunStatus, string> = {
  running: 'Running', paused: 'Paused', stopping: 'Stopping', completed: 'Completed', incomplete: 'Incomplete', cancelled: 'Stopped', interrupted: 'Interrupted',
};

export const OUTCOME_LABEL: Record<string, string> = {
  success: 'succeeded', refusal: 'was refused', failed: 'failed', timed_out: 'timed out', cancelled: 'was cancelled', quota_reached: 'reached its quota',
  login_required: 'needs sign-in', unavailable: 'was unavailable', unsupported: 'is unsupported', invalid_response: 'returned an invalid response',
  unknown_failure: 'failed unexpectedly', integrity_failed: 'failed its integrity check', interrupted: 'was interrupted',
};

export function isActive(s: ApiRunStatus): boolean {
  return s === 'running' || s === 'paused' || s === 'stopping';
}

/** The status in words; a live Council that waits for a decision says so (014A). */
export function runLabel(r: Pick<ApiRun, 'status' | 'phase'>): string {
  return r.phase === 'approval' ? 'Waiting for you' : STATUS_LABEL[r.status];
}

/** Seconds as m:ss. */
export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function time(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Day and time, inside a sentence. */
export function moment(iso: string): string {
  const d = new Date(iso);
  const at = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today ${at}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} ${at}`;
}

export function bytes(n: number): string {
  return n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1).replace('.0', '')} MB`;
}
export const count = (n: number): string => n.toLocaleString('en-US');

/** Characters that change the order or the lines of what is shown are made visible, so a file never looks different from what it says. */
export function shown(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '\ufffd');
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length === 0 ? '?' : parts.length === 1 ? parts[0]![0]! : `${parts[0]![0]}${parts[parts.length - 1]![0]}`).toUpperCase();
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Labels and small formatting helpers (Assignment 007A). */
import type { ApiProviderId, ApiRunStatus, ApiTurnRole } from '../../src/server/api-types.ts';

export const PROVIDER_NAME: Record<ApiProviderId, string> = { codex: 'Codex', claude: 'Claude', grok: 'Grok' };
export const PROVIDER_FULL: Record<ApiProviderId, string> = { codex: 'Codex', claude: 'Claude Code', grok: 'Grok Build' };

export const ROLE_LABEL: Record<ApiTurnRole, string> = { ask: 'Answer', independent: 'Answer', critique: 'Critique', rebuttal: 'Rebuttal', summary: 'Summary' };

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

export function time(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length === 0 ? '?' : parts.length === 1 ? parts[0]![0]! : `${parts[0]![0]}${parts[parts.length - 1]![0]}`).toUpperCase();
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

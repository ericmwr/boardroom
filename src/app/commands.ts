/**
 * Human commands and their strict validation (Assignment 006A, M1).
 *
 * Every state change goes through one of these commands. Validation rejects
 * anything that is not exactly one known shape: unknown kinds, extra fields
 * (for example an attempt to supply speakers, turn order or budget), a non-human
 * actor, wrong types or out-of-range values. This is not authentication: the
 * local session, Origin and CSRF checks for browser commands live in the
 * local server (src/server/, Assignment 007A).
 *
 * 007A adds rename-channel and delete-channel. Deletion is confirmed by the
 * channel's exact current name, checked again by the coordinator.
 *
 * 011A adds the live Ask: `execution: 'live'` is accepted only for an Ask to
 * Claude, Codex or Grok and only together with the SHA-256 of the exact text the human saw
 * and approved in the preview. A command without `execution` is simulated.
 *
 * 014A adds the live Council. Its start is approved like an Ask's, but sends
 * nothing: every one of its six turns needs its own `approve-turn`, which names
 * the approval shown, its turn, its provider and the SHA-256 of its exact text.
 *
 * 015A: `councilApproval: 'automatic'` starts a live Council whose six turns
 * run under this one approval. Left out, every turn is approved on its own. No
 * other command can choose or change this.
 */
import { isProviderId, type ProviderId } from './providers/contract.ts';

/** 'automatic': one approval for all six turns. 'manual': every turn is approved on its own. */
export type CouncilApprovalMode = 'automatic' | 'manual';

export type Command =
  | { kind: 'create-channel'; actor: 'human'; name: string }
  | { kind: 'rename-channel'; actor: 'human'; channelId: string; name: string }
  | { kind: 'delete-channel'; actor: 'human'; channelId: string; confirmName: string }
  | { kind: 'post-message'; actor: 'human'; requestId: string; channelId: string; text: string }
  | {
      kind: 'start-run';
      actor: 'human';
      requestId: string;
      channelId: string;
      mode: 'ask' | 'council';
      provider?: ProviderId;
      question: string;
      contextMessageIds: string[];
      execution: 'simulated' | 'live';
      /** Live only: SHA-256 of the previewed input text that the human approved; for a Council, of its question and plan. */
      confirmedInputSha256?: string;
      /** Live Council only (015A). */
      councilApproval?: CouncilApprovalMode;
    }
  | { kind: 'approve-turn'; actor: 'human'; runId: string; approvalId: string; turn: number; provider: ProviderId; confirmedInputSha256: string }
  | { kind: 'stop-run'; actor: 'human'; runId: string }
  | { kind: 'pause-run'; actor: 'human'; runId: string }
  | { kind: 'resume-run'; actor: 'human'; runId: string }
  | { kind: 'acknowledge-interrupted'; actor: 'human'; runId: string };

export const MAX_TEXT_CHARS = 16_000;
export const MAX_CONTEXT_MESSAGES = 50;
const ID = /^[A-Za-z0-9_-]{8,80}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const CHANNEL_NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,62}$/;

export class CommandError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const SHAPES: Record<string, { required: string[]; optional: string[] }> = {
  'create-channel': { required: ['kind', 'actor', 'name'], optional: [] },
  'rename-channel': { required: ['kind', 'actor', 'channelId', 'name'], optional: [] },
  'delete-channel': { required: ['kind', 'actor', 'channelId', 'confirmName'], optional: [] },
  'post-message': { required: ['kind', 'actor', 'requestId', 'channelId', 'text'], optional: [] },
  'start-run': { required: ['kind', 'actor', 'requestId', 'channelId', 'mode', 'question', 'contextMessageIds'], optional: ['provider', 'execution', 'confirmedInputSha256', 'councilApproval'] },
  'approve-turn': { required: ['kind', 'actor', 'runId', 'approvalId', 'turn', 'provider', 'confirmedInputSha256'], optional: [] },
  'stop-run': { required: ['kind', 'actor', 'runId'], optional: [] },
  'pause-run': { required: ['kind', 'actor', 'runId'], optional: [] },
  'resume-run': { required: ['kind', 'actor', 'runId'], optional: [] },
  'acknowledge-interrupted': { required: ['kind', 'actor', 'runId'], optional: [] },
};

function fail(message: string): never {
  throw new CommandError('invalid_command', message);
}

function id(v: unknown, field: string): string {
  if (typeof v !== 'string' || !ID.test(v)) fail(`${field} must be an ID of 8 to 80 letters, digits, '-' or '_'`);
  return v;
}

function text(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.trim().length === 0) fail(`${field} must be non-empty text`);
  if (v.length > MAX_TEXT_CHARS) fail(`${field} exceeds ${MAX_TEXT_CHARS} characters`);
  if (v.includes('\u0000')) fail(`${field} contains NUL characters`);
  return v;
}

function channelName(v: unknown): string {
  if (typeof v !== 'string' || !CHANNEL_NAME.test(v)) fail('channel name must be 1 to 63 letters, digits, spaces, "-" or "_"');
  return v;
}

export function parseCommand(input: unknown): Command {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) fail('a command must be an object');
  if (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) fail('a command must be a plain object');
  const o = input as Record<string, unknown>;
  const kind = o.kind;
  if (typeof kind !== 'string' || !Object.hasOwn(SHAPES, kind)) fail('unknown command kind');
  const shape = SHAPES[kind]!;
  for (const k of Object.keys(o)) if (!shape.required.includes(k) && !shape.optional.includes(k)) fail(`unexpected field "${k}"`);
  for (const k of shape.required) if (!Object.hasOwn(o, k)) fail(`missing field "${k}"`);
  if (o.actor !== 'human') throw new CommandError('forged_actor', 'only a human can issue commands');

  switch (kind) {
    case 'create-channel':
      return { kind, actor: 'human', name: channelName(o.name) };
    case 'rename-channel':
      return { kind, actor: 'human', channelId: id(o.channelId, 'channelId'), name: channelName(o.name) };
    case 'delete-channel':
      if (typeof o.confirmName !== 'string' || o.confirmName.length > 63) fail('confirmName must be the channel name');
      return { kind, actor: 'human', channelId: id(o.channelId, 'channelId'), confirmName: o.confirmName };
    case 'post-message':
      return { kind, actor: 'human', requestId: id(o.requestId, 'requestId'), channelId: id(o.channelId, 'channelId'), text: text(o.text, 'text') };
    case 'start-run': {
      const mode = o.mode;
      if (mode !== 'ask' && mode !== 'council') fail('mode must be "ask" or "council"');
      if (mode === 'ask' && !isProviderId(o.provider)) fail('Ask needs provider "codex", "claude" or "grok"');
      if (mode === 'council' && Object.hasOwn(o, 'provider')) fail('Council speakers are fixed; provider is not accepted');
      const execution = Object.hasOwn(o, 'execution') ? o.execution : 'simulated';
      if (execution !== 'simulated' && execution !== 'live') fail('execution must be "simulated" or "live"');
      const confirmed = o.confirmedInputSha256;
      if (execution === 'live') {
        if (typeof confirmed !== 'string' || !SHA256.test(confirmed)) throw new CommandError('confirmation_missing', 'a live discussion needs your approval of exactly what the preview shows');
      } else if (Object.hasOwn(o, 'confirmedInputSha256')) fail('confirmedInputSha256 belongs to a live discussion');
      const approval = Object.hasOwn(o, 'councilApproval') ? o.councilApproval : 'manual';
      if (approval !== 'automatic' && approval !== 'manual') fail('councilApproval must be "automatic" or "manual"');
      if (Object.hasOwn(o, 'councilApproval') && (execution !== 'live' || mode !== 'council')) fail('councilApproval belongs to a live Council');
      const ctx = o.contextMessageIds;
      if (!Array.isArray(ctx) || ctx.length > MAX_CONTEXT_MESSAGES) fail(`contextMessageIds must be a list of at most ${MAX_CONTEXT_MESSAGES} IDs`);
      const ids = ctx.map((x, i) => id(x, `contextMessageIds[${i}]`));
      if (new Set(ids).size !== ids.length) fail('contextMessageIds contains duplicates');
      const base = { kind, actor: 'human' as const, requestId: id(o.requestId, 'requestId'), channelId: id(o.channelId, 'channelId'), question: text(o.question, 'question'), contextMessageIds: ids, execution: execution as 'simulated' | 'live', ...(execution === 'live' ? { confirmedInputSha256: confirmed as string } : {}) };
      return mode === 'ask' ? { ...base, mode, provider: o.provider as ProviderId } : { ...base, mode, ...(execution === 'live' ? { councilApproval: approval } : {}) };
    }
    case 'approve-turn':
      if (!Number.isInteger(o.turn) || (o.turn as number) < 1 || (o.turn as number) > 6) fail('turn must be a whole number from 1 to 6');
      if (!isProviderId(o.provider)) fail('provider must be "codex", "claude" or "grok"');
      if (typeof o.confirmedInputSha256 !== 'string' || !SHA256.test(o.confirmedInputSha256)) throw new CommandError('confirmation_missing', 'a live turn needs your approval of the exact text shown');
      return { kind, actor: 'human', runId: id(o.runId, 'runId'), approvalId: id(o.approvalId, 'approvalId'), turn: o.turn as number, provider: o.provider, confirmedInputSha256: o.confirmedInputSha256 };
    default:
      return { kind: kind as 'stop-run' | 'pause-run' | 'resume-run' | 'acknowledge-interrupted', actor: 'human', runId: id(o.runId, 'runId') };
  }
}

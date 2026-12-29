/**
 * What an attempt's output looked like, as fixed codes and counts (Assignment
 * 013C). For the case in which there is no usable answer: it says how far the
 * program got without keeping or showing anything it wrote.
 */

import type { AnswerText } from './types.ts';

/** Line types of the three providers' JSON output. Anything else counts as 'other'. */
const EVENT_TYPES: readonly string[] = [
  'system', 'assistant', 'user', 'result', 'error', 'stream_event', 'rate_limit_event',
  'thread.started', 'turn.started', 'turn.completed', 'turn.failed', 'item.started', 'item.updated', 'item.completed',
];
const TERMINAL: readonly string[] = ['result', 'turn.completed', 'turn.failed'];

export interface OutputShape {
  /** Lines per recognized type; 'other' for unknown types and 'not-json' for anything else. */
  events: Record<string, number>;
  /** A line that ends the program's work was printed. */
  terminalEventSeen: boolean;
  /** Start-up lines, reasoning and other technical lines never count as answer text (A-063-01). */
  answerText: AnswerText;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null ? (v as Rec) : {});
const filled = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';

/** Whether one complete line holds text of the answer: a whole message, a piece of one, or none. */
function answerIn(line: Rec): AnswerText {
  if (line.type === 'assistant') {
    const content = rec(line.message).content;
    return Array.isArray(content) && content.some((b) => rec(b).type === 'text' && filled(rec(b).text)) ? 'printed' : 'none';
  }
  if (line.type === 'stream_event') return filled(rec(rec(line.event).delta).text) ? 'started' : 'none';
  const item = rec(line.item);
  if (item.type !== 'agent_message' || !filled(item.text)) return 'none';
  return line.type === 'item.completed' ? 'printed' : 'started';
}
/** The last line was cut off, but text of the answer had already begun in it. Reasoning before it does not count. */
const CUT_OFF_ANSWER = /^\s*\{"type":"(?:assistant"|item\.(?:started|updated|completed)").*"type":"(?:text|agent_message)","text":"[^"]/;

export function outputShape(stdout: string): OutputShape {
  const events: Record<string, number> = {};
  let answerText: AnswerText = 'none';
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue;
    let type: string;
    try {
      const v: unknown = JSON.parse(line);
      const t = typeof v === 'object' && v !== null ? (v as { type?: unknown }).type : undefined;
      const answer = answerIn(rec(v));
      if (answer === 'printed' || answerText === 'none') answerText = answer;
      type = typeof t === 'string' && EVENT_TYPES.includes(t) ? t : 'other';
    } catch {
      type = 'not-json';
      if (answerText === 'none' && CUT_OFF_ANSWER.test(line)) answerText = 'started';
    }
    events[type] = (events[type] ?? 0) + 1;
  }
  return { events, terminalEventSeen: TERMINAL.some((t) => events[t] !== undefined), answerText };
}

const SIGNS: readonly (readonly [string, RegExp])[] = [
  ['asks-for-input', /press (?:enter|return|any key)|\((?:y\/n|yes\/no)\)|\[y\/n\]|enter (?:the |this |your )?code|open (?:this|the following) (?:url|link)|waiting for (?:input|you|approval)|do you (?:trust|want)/i],
  ['asks-for-sign-in', /not (?:signed|logged) in|(?:sign|log) in again|please (?:sign|log) in|\b401\b|unauthori[sz]ed/i],
  ['plan-or-access', /subscription|\b403\b|forbidden|permission denied/i],
  ['limit', /rate.?limit|too many requests|usage limit|quota|\b429\b/i],
  ['model', /model[^.\n]{0,60}(?:not (?:found|available|supported)|unknown|does not exist)|unknown model/i],
  ['network', /ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|connection (?:reset|refused|closed|error)|dns|certificate|\btls\b|proxy|socket/i],
  ['stream', /http\/?2|GOAWAY|stream (?:closed|reset|error|ended|stalled)|idle timeout/i],
  ['stall', /\bstall/i],
  ['transport-change', /transports rebuilt|protocol kill switch flipped|fallback applied/i],
  ['connectors', /\bmcp\b/i],
  ['time', /timed? ?out|deadline/i],
  ['retry', /retry|retrying|reconnect/i],
  ['service', /\b50[0-4]\b|overloaded|unavailable|internal error/i],
  ['crash', /panicked|unhandled|fatal/i],
];

/** Fixed codes for what standard error is about. The text itself is never returned. */
export function errorSigns(stderr: string): string[] {
  return SIGNS.filter(([, re]) => re.test(stderr)).map(([code]) => code);
}

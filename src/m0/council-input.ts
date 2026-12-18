/**
 * Independent Council first-round input snapshots (test T24).
 *
 * Input level only: full Council orchestration is M1. Given one frozen channel
 * history, each participant receives its own immutable snapshot that:
 *   - contains only messages from the same channel (no cross-channel leakage),
 *   - contains no message produced by the current run (so no peer answer),
 *   - carries only that participant's own channel marker,
 *   - is not affected by later changes to the history or to other snapshots.
 *
 * Added as src/m0/council-input.ts (documented structural addition): the
 * proposal's module list had no home for this pure function.
 */
import { createHash } from 'node:crypto';

export interface HistoryMessage {
  id: string;
  channelId: string;
  /** 'human' or an agent label. */
  author: string;
  /** Run that produced the message, if it was produced by a run. */
  runId?: string;
  text: string;
}

export interface CouncilInputSnapshot {
  participant: string;
  runId: string;
  channelId: string;
  channelMarker: string;
  question: string;
  messages: readonly Readonly<HistoryMessage>[];
  /** SHA-256 of the shared content (messages + question), excluding the marker. */
  contentSha256: string;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

export function buildFirstRoundInputs(params: {
  runId: string;
  channelId: string;
  question: string;
  history: readonly HistoryMessage[];
  participants: readonly string[];
  /** One unique marker per participant. */
  markers: Readonly<Record<string, string>>;
}): readonly CouncilInputSnapshot[] {
  const unique = new Set(params.participants);
  if (unique.size !== params.participants.length) throw new Error('duplicate participant');
  const markerValues = params.participants.map((p) => params.markers[p]);
  if (markerValues.some((m) => m === undefined || m.length === 0)) throw new Error('every participant needs a channel marker');
  if (new Set(markerValues).size !== markerValues.length) throw new Error('channel markers must be unique');

  // Copy once from the frozen history: same channel, nothing from this run.
  const shared = params.history
    .filter((m) => m.channelId === params.channelId && m.runId !== params.runId)
    .map((m) => ({ ...m }));
  const contentSha256 = createHash('sha256')
    .update(JSON.stringify({ messages: shared, question: params.question }))
    .digest('hex');

  return deepFreeze(
    params.participants.map((participant) => ({
      participant,
      runId: params.runId,
      channelId: params.channelId,
      channelMarker: params.markers[participant]!,
      question: params.question,
      // Each participant gets its own deep copy.
      messages: shared.map((m) => ({ ...m })),
      contentSha256,
    })),
  );
}

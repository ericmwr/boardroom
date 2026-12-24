/**
 * Assignment 008F: what the bytes of a fixture journal are, so that a
 * journal nobody wrote to yet is never reported like a damaged one.
 *
 *   absent          no journal file
 *   empty           the file exists with zero bytes (bootstrapped, no record)
 *   whole           every line is complete, readable JSON
 *   torn-tail       complete lines, then bytes without a line feed
 *   malformed-line  a complete line that is not a JSON object
 *
 * Pure. Lines are judged as text only; digests and history are judged by
 * the production journal reader (readiness), never here.
 */
export type JournalTextState = 'absent' | 'empty' | 'whole' | 'torn-tail' | 'malformed-line';

export interface JournalText {
  state: JournalTextState;
  /** Kinds of the readable complete lines, in order. */
  kinds: string[];
}

export function journalText(bytes: Uint8Array | null): JournalText {
  if (bytes === null) return { state: 'absent', kinds: [] };
  if (bytes.length === 0) return { state: 'empty', kinds: [] };
  const lines = Buffer.from(bytes).toString('utf8').split('\n');
  const tail = lines.pop()!;
  const kinds: string[] = [];
  let malformed = false;
  for (const l of lines) {
    let o: unknown = null;
    try {
      o = JSON.parse(l);
    } catch {
      /* judged below */
    }
    if (typeof o !== 'object' || o === null || Array.isArray(o)) {
      malformed = true;
      continue;
    }
    const kind = (o as { kind?: unknown }).kind;
    kinds.push(typeof kind === 'string' ? kind : 'unknown');
  }
  return { state: malformed ? 'malformed-line' : tail !== '' ? 'torn-tail' : 'whole', kinds };
}

const WORDS: Readonly<Record<JournalTextState, string>> = {
  absent: 'no journal file',
  empty: 'journal file empty (no record was ever written)',
  whole: 'lines whole',
  'torn-tail': 'TORN last line',
  'malformed-line': 'MALFORMED line',
};

export function describeJournal(j: JournalText): string {
  return `${j.kinds.length} records, ${j.kinds.filter((k) => k === 'workroot-created').length} workroot-created, ${WORDS[j.state]}`;
}

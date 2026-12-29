/** What the counted output lines of a live attempt show (Assignment 014B). Pure; used when evidence is recorded and when an older record is read. */

const START_LINES: readonly string[] = ['system', 'thread.started', 'turn.started'];
/** A program that only introduced itself has not begun to answer (A-063-01). */
export function startLinesOnly(events: Readonly<Record<string, number>>): boolean {
  const seen = Object.keys(events);
  return seen.length > 0 && seen.every((t) => START_LINES.includes(t));
}

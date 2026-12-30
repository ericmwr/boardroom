/**
 * Does the program's own report match Boardroom's ledger (RDR-8)? Pure.
 *
 * Exact, results included (Architect Review 078, A-078-01): every reported use
 * must have its own ledger row with the same tool, the same parameters and the
 * same result, and every ledger row must be reported. Repetitions count. Only
 * the order is free, because calls made together may be reported in another
 * order; which result belongs to which call is decided by the program's own
 * call numbers before this comparison.
 *
 * A result that is missing, shorter or different is never accepted. A shorter one is
 * named separately, because it may show that the program shortens what it
 * reports. That is a finding about compatibility, not a reason to accept the answer.
 */
import type { ReportedCall } from '../m0/types.ts';
import { screenText, WITHHELD_LINE } from '../projects/screening.ts';
import type { SnapshotStore } from '../projects/snapshot-store.ts';
import type { LedgerCall } from './records.ts';

export interface Comparison {
  problem: 'report-missing' | 'call-not-in-ledger' | 'ledger-call-not-reported' | 'result-differs' | 'result-not-reported' | 'result-shorter' | null;
  reported: number;
  ledger: number;
  /** The same use, but the reported result is not the released one: other text of the same length or longer. */
  differentResults: number;
  /** The same use, but fewer bytes than were released: shortened, or replaced by something shorter. */
  shorterResults: number;
  /** The same use without a readable result. */
  missingResults: number;
}

export function compareCalls(reported: readonly ReportedCall[] | undefined, ledger: readonly LedgerCall[]): Comparison {
  const c: Comparison = { problem: null, reported: reported?.length ?? 0, ledger: ledger.length, differentResults: 0, shorterResults: 0, missingResults: 0 };
  if (reported === undefined) return { ...c, problem: 'report-missing' };
  const key = (x: { tool: string; argumentsSha256: string }): string => `${x.tool} ${x.argumentsSha256}`;
  const left = [...ledger];
  // Exact pairs first, so that one wrong result never takes the ledger row of a right one.
  const unmatched = reported.filter((r) => {
    const i = left.findIndex((l) => key(l) === key(r) && l.contentSha256 === r.resultSha256);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
  let extra = 0;
  for (const r of unmatched) {
    const i = left.findIndex((l) => key(l) === key(r));
    if (i < 0) {
      extra++;
      continue;
    }
    const [l] = left.splice(i, 1);
    if (r.resultSha256 === null || r.resultBytes === null) c.missingResults++;
    else if (r.resultBytes < l!.bytes) c.shorterResults++;
    else c.differentResults++;
  }
  c.problem =
    extra > 0 ? 'call-not-in-ledger' : left.length > 0 ? 'ledger-call-not-reported' : c.differentResults > 0 ? 'result-differs' : c.missingResults > 0 ? 'result-not-reported' : c.shorterResults > 0 ? 'result-shorter' : null;
  return c;
}

/**
 * How many uses really gave text of the project (A-078-02): not refused,
 * confirmed as delivered, and with at least one line of a file that is not
 * empty. Lists of names, the overview, a noted gap, refusals and results
 * without confirmation do not count. Which files were read plays no part.
 */
export function contentDeliveries(store: SnapshotStore, snapshotNumber: number, ledger: readonly LedgerCall[]): number {
  const files = new Map<string, string[]>();
  const linesOf = (path: string): string[] => {
    let l = files.get(path);
    if (l === undefined) files.set(path, (l = screenText(store.file(snapshotNumber, path)?.text ?? '').text.split('\n')));
    return l;
  };
  return ledger.filter((c) => (c.tool === 'read_lines' || c.tool === 'search_text') && c.refusal === null && c.deliveredAt !== null && c.places.some((p) => p.length === 3 && linesOf(p[0]).slice(p[1] - 1, p[2]).some((x) => x.trim() !== '' && x.trim() !== WITHHELD_LINE))).length;
}

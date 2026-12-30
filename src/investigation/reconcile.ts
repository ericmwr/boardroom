/**
 * Does the program's own report match Boardroom's ledger (RDR-8)? Pure. Compared
 * as a set with repetitions, because calls made together may be reported in
 * another order. A call that is missing on either side makes the answer
 * unusable. Different result texts are only counted: a program may shorten what it reports.
 */
import type { ReportedCall } from '../m0/types.ts';
import type { LedgerCall } from './records.ts';

export interface Comparison {
  problem: 'call-not-in-ledger' | 'ledger-call-not-reported' | 'report-missing' | null;
  reported: number;
  ledger: number;
  /** Reported results whose text is not the one that was released. */
  differentResults: number;
}

export function compareCalls(reported: readonly ReportedCall[] | undefined, ledger: readonly LedgerCall[]): Comparison {
  if (reported === undefined) return { problem: 'report-missing', reported: 0, ledger: ledger.length, differentResults: 0 };
  const left = ledger.map((c) => ({ key: `${c.tool} ${c.argumentsSha256}`, hash: c.contentSha256 }));
  let differentResults = 0;
  let extra = 0;
  for (const r of reported) {
    const key = `${r.tool} ${r.argumentsSha256}`;
    let i = left.findIndex((c) => c.key === key && c.hash === r.resultSha256);
    if (i < 0) {
      i = left.findIndex((c) => c.key === key);
      if (i >= 0) differentResults++;
    }
    if (i < 0) extra++;
    else left.splice(i, 1);
  }
  return { problem: extra > 0 ? 'call-not-in-ledger' : left.length > 0 ? 'ledger-call-not-reported' : null, reported: reported.length, ledger: ledger.length, differentResults };
}

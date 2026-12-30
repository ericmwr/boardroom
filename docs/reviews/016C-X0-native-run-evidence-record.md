# X0 on Eric's PC: evidence record (run 1)

**Source:** Architect Reviews 073 and 074, sent by Eric on 2026-12-30. The Architect read the original report directly; the report file itself did not reach Claude. Only what the reviews state is recorded here.

| Item | Value |
|---|---|
| Fingerprint | `d243dd90c3a38fe1` (merge commit `c34fdef`) |
| XP-01 to XP-05 | Passed |
| XP-06 | **Failed** at `test/native-projects/cases.ts:369`: `EBUSY` when `invented.sqlite` was renamed to `invented.sqlite.updated` |
| Inside XP-06, before the failure | Update from form 6 to form 8 succeeded; all 50 messages were equal |
| Way back | **Not verified.** The run ended before the copy was put in place |
| Above-limit case | The oversized snapshot was refused |
| System | Windows 10.0.26300, Node.js 24.20.0, PowerShell 5.1.26100.10248 |
| Not stated in the reviews | Optional claims, exit code, what is left |

The authorization for this run is used. The cause and the correction are in [016C.2](../milestones/016C.2-review-073-corrections.md).

## Measured times

| Case | Result | Duration |
|---|---|---:|
| XP-01 | Passed | 8 s |
| XP-02 | Passed | 8 s |
| XP-03 | Passed | 31 s |
| XP-04 | Passed | 48 s |
| XP-05 | Passed | 374 s |
| XP-06 | Failed (`EBUSY`) | 5 s |

| XP-05, one measurement each | 1,000 files, 1.3 MB | 20,000 files, 26.7 MB |
|---|---:|---:|
| Preview | 4.7 s | 70.6 s |
| Creation | 5.9 s | 80.4 s |
| Refresh preview | 4.7 s | 66.0 s |
| Text search | 0.5 s | 10.3 s |
| Name search | 0.0 s | 0.0 s |
| Open one file | 0.0 s | 0.0 s |
| Deletion | 3.6 s | 3.5 s |

All 20,000 files were stored. Preview and creation take about 3.5 to 4 ms for each file at 20,000 files.

**Architect Review 074:** performance is accepted provisionally for 016C. Snapshot creation and text search are recorded as a future optimization item ([roadmap](../../ROADMAP.md#projects-and-memory-extends-m2-and-m3)).

## What stays valid

XP-01 to XP-05 are evidence for `d243dd90c3a38fe1`. They are **carried over by comparison of the source, not repeated**, for the corrected version:

| Part of X0 | Changed since the run? |
|---|---|
| `src/projects/` (reading, storage, snapshots), `src/workroot/`, `src/readiness/`, native programs | No, byte for byte the same |
| Cases XP-01 to XP-05, their test folder, start condition and session | No |
| `src/app/db.ts`, used by XP-03 to XP-05 only for an invented database in memory | Only what happens after an **error**. An opening or change that succeeds runs the same statements in the same order |
| `src/server/main.ts`, `src/app/cli/demo.ts` | Not used by X0 |

**Decided (Review 074):** XP-01 to XP-05 are retained as valid Windows evidence. Only XP-06 needs another native run.

**Later:** XP-06 passed on 2026-12-30 and X0 was accepted ([record](016D-1-windows-closeout-evidence-record.md)).

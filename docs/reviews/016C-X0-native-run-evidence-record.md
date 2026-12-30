# X0 on Eric's PC: evidence record (run 1)

**Source:** Architect Review 073, sent by Eric on 2026-12-30. The report file itself (`report.md`) had not reached Claude when this was written, so only what the review states is recorded here. Nothing is filled in from
assumption.

| Item | Value |
|---|---|
| Fingerprint | `d243dd90c3a38fe1` (merge commit `c34fdef`) |
| XP-01 to XP-05 | Passed |
| XP-06 | **Failed** at `test/native-projects/cases.ts:369`: `EBUSY` when `invented.sqlite` was renamed to `invented.sqlite.updated` |
| Inside XP-06, before the failure | Update from form 6 to form 8 succeeded; all 50 messages were equal |
| Way back | **Not verified.** The run ended before the copy was put in place |
| Performance (XP-05: 1,000 and 20,000 files) | **Not yet received.** The times are in `report.md`; they were requested from Eric on 2026-12-30 |
| Not stated in the review | Optional claims, exit code, what is left, Windows and Node.js versions |

The authorization for this run is used. The cause and the correction are in [016C.2](../milestones/016C.2-review-073-corrections.md).

## What stays valid

XP-01 to XP-05 are evidence for `d243dd90c3a38fe1`. They are **carried over by comparison of the source, not repeated**, for the corrected version:

| Part of X0 | Changed since the run? |
|---|---|
| `src/projects/` (reading, storage, snapshots), `src/workroot/`, `src/readiness/`, native programs | No, byte for byte the same |
| Cases XP-01 to XP-05, their test folder, start condition and session | No |
| `src/app/db.ts`, used by XP-03 to XP-05 only for an invented database in memory | Only what happens after an **error**. An opening or change that succeeds runs the same statements in the same order |
| `src/server/main.ts`, `src/app/cli/demo.ts` | Not used by X0 |

Recommendation: accept XP-01 to XP-05 on this basis, and repeat only XP-06. The Architect decides.

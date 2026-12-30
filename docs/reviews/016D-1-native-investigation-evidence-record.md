# Offline investigation check on Eric's PC: evidence record

**Source:** Architect Review 081, given with Assignment 016D-1A on 2026-12-30. The Architect read the complete Windows report. The report itself did not reach Claude; only what the assignment states is recorded here.

## 1. The run

| Item | Value |
|---|---|
| Result | **Passed: exit 0, all 25 claims observed**, also the optional one about another network address of the PC |
| Merge commit | `3720d63d1ac506432716665043abd1385c1af33c` (PR #56) |
| Source fingerprint, fixture helper | `9d5cd79e11c78873`, `d3feebed9e15dec8` |
| Computer | Windows 10.0.26300, Node.js 24.20.0, PowerShell 5.1.26100.10248 |
| Invented objects | 61 created, 61 removed, 0 left |
| Blocking fixtures | 0 before, 0 after |

| Case | Subject | Result | Time |
|---|---|---|---:|
| XI-01 | Complete investigation | PASS | 41 s |
| XI-02 | Stop | PASS | 28 s |
| XI-03 | Time limit | PASS | 44 s |
| XI-04 | Refusals and wrong reports | PASS | 74 s |
| XI-05 | Update of the database | PASS | 4 s |

The authorization for this run is used. **The Windows infrastructure of investigations is accepted for this revision.**

## 2. What it does not show

No real provider took part. Whether Claude Code connects to the Reader, how it reports its tools and what it keeps is still unknown. X1 is meant to show that.

## 3. Reviews 079 to 082

| Review | Result |
|---|---|
| 079 (2026-12-30) | 016D-1 accepted for merge at head `7d17700`. Technical and qualitative acceptance of an investigation stay separate in **all** later milestones. The gap with an older restored database and the one marker search is accepted for the invented project only and is **looked at again before any private project**. Claude Code 2.1.358 accepted as a candidate only |
| 080 | The offline check of investigations accepted as the step before the Claude Code upgrade (recorded as stated in Review 082) |
| 081 (2026-12-30) | All 25 native Windows observations of the run above accepted; Assignment 016D-1A given |
| 082 (2026-12-30) | Review of 016D-1A: Review 081 stays accepted; three corrections ([record](../milestones/016D-1A-claude-code-upgrade-record.md#13-corrections-after-architect-review-082)) |

Merge: PR #56 by Claude after Eric's confirmation, `3720d63` (2026-12-30).

## 4. Is the evidence still valid after 016D-1A?

**Yes, nothing needs to be repeated** ([reason and check](../milestones/016D-1A-claude-code-upgrade-record.md#6-does-review-081-stay-valid)). Also after 016D-1B, with [its own reason](../milestones/016D-1B-second-claude-program-record.md#4-does-review-081-still-apply).

# 016D-1B: second approved Claude program

**Date:** 2026-12-30. **Base:** `b10dfed`. **Source fingerprint:** `db90731d2b8a8f7e` (470 files). **State:** for Architect review. No Windows run, no provider start, no launch.

## 1. Summary

- Claude Code **2.1.358** is entered as a second approved program beside 2.1.322, by its exact SHA-256. [Windows evidence](../reviews/016D-1A-windows-staging-evidence-record.md).
- It counts **only when it is named with `--claude-program`**. If the same file ever appeared at the installed place, for example by an update, Boardroom refuses it there.
- `.claude.json` and `backups` were already covered. **No folder rule was changed.**
- Model, budgets, Codex, Grok, containment, sign-in checks and the switched-off investigation are unchanged.
- [Procedures 2B, 2C and 3](016D-1B-windows-procedures.md) are final except for the merge commit.

## 2. Changed production files

| File | Change |
|---|---|
| `src/readiness/identity.ts` | One more entry: Claude, `3aa9da63…5454`, "Anthropic, PBC", 2.1.358.0, 016D-1B, only when named |
| `src/readiness/types.ts` | The optional mark `onlyWhenNamed` (type only) |
| `src/live/gate.ts` | Refuses a marked program that was not named; the sentence about the candidate is gone; "is not an approved version" where several are approved |
| `src/live/claude-program.ts` | The candidate constant removed |
| `src/server/main.ts` | Version text `0.10.1-016D-1B` |

Also changed: version and assignment numbers of two diagnostic reports (`tools/diagnostics/report.ts`, `tools/readiness/report.ts`, 0.7.7).

**Beyond the wording of the assignment:** the mark `onlyWhenNamed`. An approved hash alone would have let Boardroom switch silently to the new program after an ordinary update to exactly this version. That would be neither explicit selection nor "no substitution".

**For the Architect:** the approval of the file is not limited to one question. With the option, single questions and both Councils could use the new program, each with its usual approvals. Only the procedures say that nothing but procedure 3 runs before its result is judged.

## 3. `.claude.json` and `backups`

| Question | Answer |
|---|---|
| Already handled? | **Yes, both, by exact name**, since 011A (owner decision E-9): list of Claude's own files in `src/live/home-config.ts` |
| Purpose | `.claude.json`: Claude Code's own state. `backups`: its copies of that file. Boardroom's list follows the documentation of Claude Code |
| Where allowed | Only directly in Boardroom's dedicated Claude folder |
| What Boardroom looks at | The name only. It does not check type, size or content, on purpose: `.claude.json` can hold account data |
| Limit | `.claude.json` could also hold connections to other servers. Boardroom's command line and settings switch these off, for both programs alike. This limit is as old as the rule |
| New rule needed? | **No.** Nothing was widened. Similar names (`backup`, `.claude.json.old`, `.storage-write.lock`, `.credentials.json.sealed`) stay refused |
| More evidence needed? | Not separately. Procedure 2B reports whether both names are present in the real folder and checks that they are a plain file and a plain folder. Every other new name stops it |

One correction followed: the earlier text of 2B stopped at **every** new name. It would have stopped at `backups` without need if that folder did not exist yet. Now exactly these two names pass, with their type.

## 4. Does Review 081 still apply?

**Yes. No repetition is needed**, but the reason differs from 016D-1A: this time two of the 114 files that the Windows check loads did change.

| File | Used by that check | Effect |
|---|---|---|
| `src/readiness/identity.ts` | Only the function `verifyIdentityBeforeExecution`, through `src/m0/spawn-attempt.ts` | The function is unchanged. The changed list is not read by any file the check uses |
| `src/readiness/types.ts` | The new mark is only a type description | Removed before the program runs; no behaviour |

Reader, attempt folders, launcher, helper, answer rules and database are unchanged. The evidence stays tied to its own fingerprint `9d5cd79e11c78873`; it is not evidence for the new program. The same holds for X0 and the attempt-isolation run.

## 5. Tests

Linux, Node.js 24, simulated Windows parts and programs. **Not Windows evidence.**

| Suite | Tests | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Type check | – | clean | – | – |
| Live | 231 | 231 | 0 | 0 |
| Investigation | 90 | 90 | 0 | 0 |
| Application, web, browser | 38, 32, 32 | all | 0 | 0 |
| Projects, attempts, CI rules | 55, 132, 14 | all | 0 | 0 |
| Harness (M0A) | 196 | 195 | 0 | 1 |
| Readiness | 438 | 432 | 0 | 6 |
| S3 | 1,058 | 1,055 | 0 | 3 |
| **All** | **2,316** | **2,306** | **0** | **10** (Windows only) |

In the full run one live test (LV-66) failed, because it took Grok's entry by its position in the list. The test was corrected, and its file passed when run again. The other files were not repeated: nothing else changed.

| Asked by the assignment | Test |
|---|---|
| Both programs approved individually; one changed digit, or the other's approval, is not enough; not valid for Codex or Grok | R18 |
| Exactly two entries; model, budget and switched-off investigation unchanged | LV-01, LV-123 |
| Other programs blocked | LV-42, LV-125, R18 |
| New program at the installed place refused; nothing substituted | **LV-133 (new)** |
| Old program refused for `claude-sonnet-5-6`, with the committed versions; no launch | LV-123, LV-131, IN-77 |
| Folder protection shared: the two known names pass, others and changed settings block both programs | LV-128, **LV-134 (new)** |
| One budget, one record, both directions | LV-124, LV-127 |
| Procedures contain no question outside Boardroom | LV-132 (now also the final procedures) |

The tests use invented programs with their own hashes; the real files are not run or stored in the cloud.

**Rehearsal of 2B (outside the suites):** the final block ran with PowerShell 7.4 for Linux and an invented program: one right run and 60 altered ones. 56 stopped at the right start. In the other 4, `.claude.json` and `backups` appeared or were rewritten, and the block went on as intended. No account text was shown. The changed parts of the block have not run in Windows PowerShell 5.1; the shared parts passed there in 2A. The blocks of 2C and 3 were not run.

## 6. Limits and risks

| Point | State |
|---|---|
| Files that appear only while answering | Open until procedure 3; accepted in Review 083. A new name blocks both programs |
| The new program may renew the sign-in in a form the old one cannot read | 2B, step 5; way back is a new sign-in |
| Removing the approval later | A small reviewed change; the way back itself needs only a start without the option |

**Dependencies:** none. **Database:** unchanged. **Deviation:** the mark `onlyWhenNamed` (section 2).

## 7. Next, each with its own authorization

Review and merge; 2B; 2C; one question (Claude 7 → 6); decision to keep the program; reviewed value for X1; X1 (6 → 5).

# 016D-1C: preparation of X1, the first autonomous investigation

**Date:** 2026-12-30. **Base:** `d1600fc`. **Branch:** `claude/016d1c-prepare-x1`. **Source fingerprint:** `08499e784f4e2c1d` (470 files). **State:** the values approved by Eric are entered; accepted (Review 093) and merged (PR #59, `67b1542`). At that time no Windows run, no provider start, no search, no launch.

## 1. Summary

- The [evidence of procedures 2B, 2C and 3](../reviews/016D-1B-windows-verification-evidence-record.md) is recorded. The Claude Code upgrade is accepted, and the restriction on ordinary Councils with 2.1.358 is lifted.
- X1 needs **one changed production file**, `src/live/investigation-policy.ts`, with one value. Everything else that X1 uses was reviewed in 016D-1, 016D-1A and 016D-1B and is unchanged.
- New documents: [Windows procedure](016D-1C-X1-windows-procedure.md), [marker search](016D-1C-marker-search-procedure.md), [evaluation rubric](016D-1C-X1-evaluation-rubric.md).

## 2. Approved values

A value changes only under an assignment in which Eric authorizes exactly that (rule in `investigation-policy.ts`; RDR-9, BUD-6). The assignment named a proposal, so Eric was asked first. **He chose "Approve launch and marker search"** (his local date 2026-12-30). Only then were the values entered.

| Value | Entered | Meaning |
|---|---|---|
| Provider | `claude` only | Codex and Grok stay off |
| `decidedOn` | `2026-12-30` | Day of Eric's decision |
| `model` | `claude-sonnet-5-6` | Only for X1. Ordinary questions and Councils stay on `claude-sonnet-4-6` |
| `experiment` | `X1` | Only the invented project; there is no other experiment in the code |
| `launches` | 1 | Over all time, counted in the attempt record, also with a new database. Counts against the 13 as well |
| `markerSearches` | 1 | Over all time, used up before it begins (A-078-03) |

With these values the approval number is **`fbf9502c43ecae1b`**. It stands for the whole approval text: question, fixed instructions, snapshot, tools, limits and model.

**Exact wording behind that choice:**

> I approve entering these values for X1 in the reviewed code: provider Claude Code, model `claude-sonnet-5-6`, one investigation launch over all time and one marker search over all time. Text of the invented project Crumbline may be sent to Anthropic for it. This does not yet permit starting X1 or the search.

**Why the search is part of the same value:** entered later, it would change the source version between the run and the search. It stays separately authorized: its own procedure, its own written authorization, its own confirmation number that names the investigation.

## 3. Four separate decisions of Eric

| # | Decision | Permits |
|---|---|---|
| 1 | The values above. **Given** | Entering them in the code |
| 2 | Merge of the reviewed head | The merge |
| 3 | X1, with fingerprint and approval number | One launch, 6 → 5 |
| 4 | Marker search, with the number of the investigation | One search |

## 4. Boundaries, and what enforces them

| Boundary | Enforced by | Test |
|---|---|---|
| Claude Code 2.1.358, explicitly selected | It is the only approved program that is new enough for the model, and it counts only when named. Without `--claude-program` the run ends before a launch | LV-123, LV-133, IN-77 |
| No other model | Checked at the program's start report and at the end | IN-41, IN-42, IN-77 |
| Subscription only | Provider variables blocked, no API key, extra use ends the run | Live and investigation suites |
| One launch over all time | Attempt record, not the database; checked again directly before the start | IN-57, IN-77 (new database) |
| Invented project only | Fixed list of 40 files with their hashes; anything else refuses | IN-70 |
| Exact results, project text, one search | A-078-01 to A-078-03, **unchanged** | IN-40 to IN-46, IN-73 to IN-76 |
| 40 uses, 409,600 bytes, 16,384 per result, 600 s | Reader and database | Investigation suite |
| No repetition, no replacement | No such code; the procedure refuses a second start | IN-79 |
| Own database; no real project; real database not touched | `data\investigation-x1.sqlite` in the new folder | IN-72, IN-73 |
| Rubric not given to the provider | It is not in the project, question or instructions, and the approved Reader tools cannot reach it. No operating-system isolation (Review 093) | **IN-78 (new)** |
| Procedure and code agree | Approval number and values in the documents are compared with the code | **IN-79 (new)** |

**Review 081 still applies:** none of the 114 files that the offline Windows check loads is changed.

## 5. Evaluation

Technical (T-1 to T-10) and qualitative (Q-1 to Q-3) stay separate; the [rubric](016D-1C-X1-evaluation-rubric.md) is fixed before the run. Compared with the earlier key it adds: exact places, five contradictions (two central, three optional), right and wrong statements about uncertainty, serious errors, and a form. The three parts and the rule for "passed" are unchanged.

## 6. Remaining uncertainties

None of them can be answered without the launch. **None was a reason to loosen a check.**

| # | Not known | If it goes wrong |
|---|---|---|
| U-1 | Whether 2.1.358 connects to the Reader at `127.0.0.1` and passes on the secret from its variable | `reader-not-connected` |
| U-2 | Whether its report repeats every result exactly. Most likely places of a difference: a **refused** use, for example a wrong path, whose text the program may put into words of its own; and results replaced in long conversations | `result-differs` or `result-shorter`: withheld, although the answer may be good |
| U-3 | Whether the program adds lines that Boardroom does not know | `event-unknown` or `input-added`: withheld |
| U-4 | Whether a second model is used for small tasks. In procedure 3 only one was reported | Withheld |
| U-5 | How long Sonnet 5.6 thinks. Up to 40 uses in 600 s | `time-limit` |
| U-6 | New entries in Claude's folder with this command line. The option against saving sessions may still leave some files | A known name passes; an unknown one blocks Claude for both programs |
| U-7 | What the program keeps | Marker search |
| U-8 | Use of the plan by one investigation | Usage page before and after |

**Assessment (Claude):** a withheld answer is a realistic result of the first launch, mainly because of U-2 and U-3. It would use the launch and still show the connection. A decision about any adaptation would come after a review of that evidence, not before.

## 7. Failure handling

[Windows procedure](016D-1C-X1-windows-procedure.md#if-it-goes-differently) and [X1 procedure, section 6](016D-1-X1-procedure.md#6-failure-conditions). In every case: no second start, nothing removed, report sent, STOP.

## 8. Files, dependencies, deviations

- **Production code:** only `src/live/investigation-policy.ts` (the value and its comment). In the tool `tools/investigation-x1/run.ts` one comment line.
- **Tests:** the five that named the switched-off value now check the exact decided one (IN-46, IN-57, IN-72, IN-81, LV-123); IN-77 runs with the committed value and shows that a second launch is refused, also with a new database; IN-78, IN-79 new. No test starts the committed command with a matching confirmation.
- **Documents:** the evidence record, this record, procedure, marker search, rubric; X1 procedure (sections 1, 3, 5) and status documents.
- **Dependencies, database, budgets, limits, home rules, command lines:** unchanged.
- **Deviation:** none.

## 9. Tests

Linux, Node.js 24, simulated Windows parts and programs. **Not Windows evidence.** Complete run with the entered values:

| Suite | Tests | Passed | Failed | Skipped (Windows only) |
|---|---:|---:|---:|---:|
| Type check | – | clean | – | – |
| Investigation | 92 | 92 | 0 | 0 |
| Live | 231 | 231 | 0 | 0 |
| Application, web, browser | 38, 32, 32 | all | 0 | 0 |
| Projects, attempts, CI rules | 55, 132, 14 | all | 0 | 0 |
| Harness (M0A) | 196 | 195 | 0 | 1 |
| Readiness | 438 | 432 | 0 | 6 |
| S3 | 1,058 | 1,055 | 0 | 3 |
| **All** | **2,318** | **2,308** | **0** | **10** |

**Rehearsal of the PowerShell blocks (outside the suites):** PowerShell 7.4 for Linux with a stand-in for `node`: 20 cases (right runs, wrong or missing files, other values, second starts, search already made), all as intended. Windows PowerShell 5.1 has not run these blocks; their parts for download, version check and window settings passed there in procedure 2C.

## 10. Next

Architect review → merge confirmation → X1 → review → marker search → review.

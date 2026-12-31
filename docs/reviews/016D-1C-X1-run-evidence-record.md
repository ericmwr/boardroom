# X1: Windows outcomes and Reviews 095 to 100 (2026-12-31, UTC)

Source: the messages of the Architect and Eric. Claude did not see the PC, the database or the saved report. Reviews 096, 098 and 099 are recorded as they were passed on; the content of Review 097 comes from the summary in Review 100. Reviews 098 and 099 came together as Assignment 016D-1D.

| Review | Content |
|---|---|
| 095 | First start of X1 refused before any launch (`attempt-journal-in-use`): a Boardroom was open. [Record](016D-1C-X1-refused-start-record.md) |
| 096 | Recovery procedure accepted (PR #60, merged as `0bf4345`). The unused database: SHA-256 `f077cfdf560f5ba1304d1cc95850078eec0e1a5c04daa01776726ab72c51fc3e` |
| 097 | Windows recovery checks accepted: matching SHA-256 of the database, empty tables, free attempt record, identical backup preserved |
| 098, 099 | The recovery succeeded; X1 ended with exit code 3. Investigation of `extension-loaded` ordered: [016D-1D](../milestones/016D-1D-extension-loaded-record.md) |
| 100 | PR #61, changes requested on `5c27793`: A-100-01, Claude's explanation of the refused requests contradicts X1's own counters. Extra charges: none (Eric) |

## X1, the one permitted launch

| Fact | Value |
|---|---|
| Version, approval | `08499e784f4e2c1d` (merge `67b1542`), `fbf9502c43ecae1b` |
| Investigation | `65ab3e10` |
| Outcome | **withheld (`extension-loaded`)**, exit code 3, no answer |
| Model | requested `claude-sonnet-5-6`, reported none (not evaluated) |
| Time | 4.5 s |
| Reader | 5 requests, 2 refused, **0 late, 0 wrong secrets**, 0 answered and 0 refused uses of a tool, 0 bytes of the project (read by the Architect in the original report). Cause of the second refusal: [not established](../milestones/016D-1D-extension-loaded-record.md#5-five-reader-requests-two-refused-task-5-corrected-after-a-100-01) |
| Output | 1 system event, 2,688 bytes; 0 error bytes |
| After it | Processes settled, work folder removed; readiness 14 of 14 with the installed 2.1.322 |
| Launches left | **Claude 5**, Codex 8, Grok 5 |
| Extra use of the subscription | none, confirmed by Eric (Review 100) |

## What it shows

- **Passed:** the launch, the connection of the real 2.1.358 to the Reader on Windows, the check of the first report, the immediate end, and the clean-up.
- **Not shown:** an investigation. X1 is neither technically nor qualitatively accepted, and the rubric was not applied.
- The permitted launch is used. The marker search was not used, and the command would refuse it: no project text and so no mark was given.
- The database and the saved report are evidence: never changed, replaced or deleted.

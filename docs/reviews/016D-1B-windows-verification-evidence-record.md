# Claude Code 2.1.358 on Eric's PC: evidence of procedures 2B, 2C and 3

**Source:** Architect Reviews 088 to 092, given with Assignment 016D-1C on 2026-12-30. The outputs themselves did not reach Claude; only what the assignment states is recorded. The texts of the single reviews were not given to Claude.

**Result: all three passed. The Claude Code upgrade and the ordinary live verification are accepted.** Merged revision `d1600fc` (PR #58, Review 087), source fingerprint `db90731d2b8a8f7e`. [Procedures](../milestones/016D-1B-windows-procedures.md).

## Procedure 2B: existing sign-in, no question

| Check | Observed |
|---|---|
| 2.1.322 and 2.1.358 | Both recognized the existing subscription sign-in |
| Method | `claude.ai`, no API key reported |
| Folder | The intended one |
| Old program after the new one | Still signed in |
| Folder entries, Boardroom's own settings | No unexpected entry, no detected change |

## Procedure 2C: Boardroom's checks, no question

| Check | Observed |
|---|---|
| Readiness | All 14 checks passed with each program |
| Choice | 2.1.358.0 confirmed as explicitly selected |
| Launches | 7 left with both, before procedure 3 |

## Procedure 3: one ordinary question

| Check | Observed |
|---|---|
| Launch | One genuine start of Claude Code 2.1.358 |
| Reported model | `claude-sonnet-4-6` |
| Time | 32.839 s |
| Answer | Successful and eligible |
| Containment | Windows Job Object confirmed, process tree ended, nothing unresolved |
| Output | No protocol violation, not shortened |
| Working folder | Removed and verified |
| Afterwards | Both programs passed readiness, **6** Claude launches left |
| Extra use | None, confirmed by Eric |

## What follows

- **The restriction on Councils is lifted** (Eric, 2026-12-30): 2.1.358 may be used for ordinary questions and Councils when it is named. Every approval and launch rule stays.
- The risk accepted in Review 083 did not occur: after a first answer the new program left nothing unknown in the folder.
- Launches left: **Claude 6, Codex 8, Grok 5.** No increase.

## What it does not show

- `claude-sonnet-5-6` has not answered yet.
- An investigation uses another command line than an ordinary question: `--restricted` in place of `--safe-mode`, streamed output, and the connection to the Reader. None of this has run with the real program.
- What the program keeps of results from the Reader. That is the marker search (G-6).

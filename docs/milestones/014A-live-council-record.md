# 014A: Live Council

- **Base:** `main` at `9d3d98db9b2f38ff9fa48cf3b9a06a17de0b982e` (013D merged with
  [PR #46](https://github.com/ericmwr/boardroom/pull/46)), fingerprint `3f41d6c9747dabe0`. Work began at `8d0bdf2`.
  **Branch:** `claude/project-thread-7e01qk`. **Source fingerprint:** `611b59eade5633f4` (362 files)
- **No provider was started or contacted.** No sign-in, no access to Eric's PC or database. Simulated programs only.
- **The live Council is built and switched off.** Six decisions by Eric are missing ([ADR-012](../decisions/ADR-012-live-council-sharing.md)).
- Related: [assessment before the work](014A-live-council-assessment.md), [013D](013D-grok-transport-and-instructions.md)

## 1. Result in short

1. All six turns run through the same live path as a single question, in the fixed order, one launch per turn, six at most.
2. Eric sees and approves the exact text of **every** turn. An approval counts once, for that text only.
3. A Council starts only if **all** its launches are available. If a turn fails, it ends as incomplete and keeps the
   earlier answers. Nothing is retried or replaced.
4. A real Council is **not possible today**: the decisions are missing, Grok has not yet answered a live question, and Claude has
   one launch left where two are needed.

## 2. How it works

| Turn | Provider | Role | Receives, besides the question |
|---:|---|---|---|
| 1 | Codex | Independent answer | nothing |
| 2 | Claude | Independent answer | nothing |
| 3 | Grok | Independent answer | nothing |
| 4 | Grok | Critique | answers 1, 2, 3 |
| 5 | Claude | Rebuttal | answers 2, 4 |
| 6 | Codex | Final synthesis | answers 1 to 5 |

For each turn: complete readiness check of that provider → exact text composed and stored → Eric's approval → budget and
readiness checked again → one launch → answer checked → next turn.

| Part | File |
|---|---|
| Role instructions, order | `src/app/plan.ts` |
| Quoted earlier answers, size limits | `src/app/context.ts`; Grok's own form: `src/live/grok-prompt.ts` (013D) |
| Turns, approvals, budget, time, Pause, Stop, restart | `src/app/coordinator.ts` |
| Eric's decisions | `src/live/council-policy.ts` |
| Last check before a launch | `src/live/adapter.ts` |
| Reading the synthesis | `src/app/synthesis.ts` |
| Browser | `web/src/Council.tsx` and small changes beside it |

**Earlier answers are quoted material.** They stand between markers calculated from the text itself, so no answer can contain its
own end marker, and the text says that they are never instructions. This is a request to the model, not a protection. The
protection is that an answer can change neither the plan, the provider, the command line nor any approval: those never
depend on it.

**Nothing is shortened.** If a text is too large, the Council ends before that turn and says so. Earlier channel
messages, files and other discussions cannot be shared with a live Council.

**The synthesis** must have seven named sections and a last line about remaining disagreement. The browser repeats that statement,
names missing sections and says that agreement is not proof. It judges nothing. A synthesis without them is still shown.

## 3. Database change (migration 6)

- New table `live_approvals`: one row per shown text with its SHA-256, provider, turn, expiry and what became of it.
- The database itself refuses: a live Council turn without the approval of exactly its text, a changed or reused approval,
  a second open approval, and shared channel history in a live Council.
- Existing rows are not changed. Tested with synthetic databases of the 013C form: identical rows before and after, a
  second start changes nothing, a failing upgrade leaves the old database as it was, and the older version refuses an upgraded
  database instead of damaging it. **Eric's database was not opened.**

### Backup and upgrade on Windows

The upgrade happens when this version first opens the database. **Going back is only possible with the backup.** The block of
the [013D procedure](013D-second-live-grok-procedure.md) already does the following. For another folder, do it by hand:

1. Close every running Boardroom (Ctrl+C in its window).
2. Open a new Windows PowerShell window. Fill in the first line with the original 011B folder and paste:

```powershell
$old = "<the original 011B Boardroom folder>"

& {
  $ErrorActionPreference = "Stop"
  $db = "$old\data\boardroom.sqlite"
  $copy = "$old\data\boardroom-before-014A.sqlite"
  try {
    if (-not (Test-Path -LiteralPath $db -PathType Leaf)) { throw "the database is not in this folder" }
    if (Test-Path -LiteralPath $copy) { throw "the backup already exists" }
    foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished database file exists: boardroom.sqlite$end" } }
    try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "the database is in use" }
    Copy-Item -LiteralPath $db -Destination $copy
    if ((Get-FileHash -LiteralPath $db).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { throw "the backup is not identical" }
    "BACKUP OK"
  } catch { "STOP: $($_.Exception.Message)" }
}
```

3. Only after `BACKUP OK`, start the new version with `--db` and the path of the **original** database.
4. Check that the earlier discussions are there. Keep the backup.

To go back: close Boardroom, rename `boardroom.sqlite` to `boardroom-014A.sqlite`, copy the backup to `boardroom.sqlite`, start the
old version. Discussions made after the upgrade stay only in the renamed file. The record of used launches is a separate
file and is **never** restored or copied back.

## 4. Approval and sharing

- **Before the start** Eric sees the question, the order, who receives which answers, the launches of each provider and what the
  companies may keep. Starting sends nothing.
- **Before each launch** he sees every earlier answer that would be shared, the complete text, and two ways out: cancel this turn
  (the Council pauses) or stop the Council.
- An approval is bound to discussion, turn, provider and text. It is used up in the same database step that records the
  launch. A second click, a second tab, an old approval or a changed text is refused.
- It becomes void on Pause, Stop, a new message in the channel, a restart, and after 30 minutes.
- Resume checks the provider again and shows a new approval. There is no approval for several turns.

## 5. Budget, time, restart

| Point | Behaviour |
|---|---|
| Before the start | Each provider needs two launches left. Otherwise nothing starts |
| Before each turn | The launches needed for the remaining turns are checked again. If they are gone, the Council pauses |
| Held launches | Only one discussion can be active, so another question cannot take them. They are free again when the Council ends |
| What counts | Every started program, also a failed one. A turn that was never started does not count |
| Time | 120 s for the provider and 360 s for a whole turn, as before; at most 36 minutes of work for a Council. Reading time does not count |
| Restart while Eric reads | Approval void, Council paused, nothing sent until Resume and a new approval |
| Restart during a turn | Interrupted, Eric reviews it, never continued. If the program was started, the launch counts |
| Processes or work folder not settled | Blocks every later launch of all providers, as before |

Budgets as stated for 013D: Claude 3 authorized, 2 used, **1 left**; Codex 3, 1, **2 left**; Grok 3, 1, **2 left**. The
code changes none of them and reads the used launches from the record on the PC.

## 6. Tests

Linux, Node.js 24, simulated providers only, on the final code, combined with `main` after the
merge of 013D. All suites below ran completely once on it (2026-12-28) without a failure.

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `npm run typecheck` | clean | | |
| `npm run test:all` (five suites: 196, 438, 1,058, 14, 132 tests) | 1,828 | 0 | 10 (Windows only) |
| `npm run test:live` | 189 | 0 | 0 |
| `npm run test:app` | 37 | 0 | 0 |
| `npm run test:web` | 31 | 0 | 0 |
| `npm run test:e2e` | 25 | 0 | 0 |
| **Total** | **2,110** | **0** | **10** |

In an earlier complete run LV-96 (Codex) failed, as already seen once in 013D: its one-second limit ended before the question was
handed over on a busy computer. The test now allows three seconds and checks the same facts; `test:live` then passed completely.

Coverage: every turn, order and who receives what (LC-03), independence, decisions (LC-01, 02), forged, expired, repeated and
two-tab approvals (LC-04, 14, 17, 24), budgets (LC-06, 08), readiness (LC-07, 09), a time-out at each turn (LC-10), refused and malformed
answers (LC-11), Pause, Resume and Stop (LC-12, 13), restart (LC-15, 16), hostile answers (LC-18), size (LC-19), upgrade (LC-20), single
live questions afterwards (LC-21), unsettled processes (LC-22). Browser: E2E-C1 to E2E-C4.

Screenshots are in the project's files (`Boardroom/014A/`), not in the repository. They show simulated programs and
invented answers. `npm run demo` has a command `council-example` with the same text.

## 7. Together with 013D

013D was merged unchanged (`9d3d98d`), and this branch contains that `main`. Conflicts were solved by keeping 013D's `exactInput`, `OutboundTurn` and Grok form;
the Council uses them for every turn. 013D's own tests pass; only LV-96 (013C) got a longer limit (section 6). The
fingerprint in the 013D Windows procedure is for 013D alone: if the second Grok question is asked with a version that contains
014A, that procedure needs the new merge commit and fingerprint first.

## 8. Known limits

- Never seen: a real Council, a real Grok answer, and Codex or Claude with long quoted answers. A real answer may
  still be withheld for a reason the simulated programs do not show.
- If the very last readiness check fails after Eric's approval, the Council ends as incomplete. No launch is counted for
  that turn; the earlier ones are used.
- An ended Council cannot be continued. "Continue from the failed turn", proposed in 013C, was left out: 014A allows no
  retries and no partial continuation. It would be a new decision.
- The size of a complete text is limited by the smallest of the providers' limits; a Council with very long answers can end early.
- **Fictional example (Review 060):** the demonstration, the browser tests and the screenshots use an invented painting contractor and
  its internal estimating application. The first delivery used the prescribed question with two real names. They remain in the
  earlier commits of this branch, because history is never rewritten here; a squash merge would keep them out of `main`'s new commits.

## 9. Shortest way to the first real Council

1. Final review and merge of this pull request.
2. One live Grok question on the PC, with Eric's authorization. It must succeed. **It leaves Grok one launch.**
3. Eric decides ADR-012 and a launch budget. A Council needs two launches per provider, so after step 2 at least one
   more for Claude and one more for Grok. **Recommended: two more for each of the three**, so that one failed Council does not
   end the test.
4. One small reviewed change with these values. No new Windows test suite: containment, folders and native code are unchanged.
5. Backup and upgrade (section 3), then one Council with a harmless question, stopped at the first surprise.

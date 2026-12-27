# 011B: enabling the first live Claude Ask

- **Base:** `main` at `61554d31a9ffa81e01de5a32c59afa063477ab86`, fingerprint `952a6ceaf5473b97`, both as
  named in the assignment; no drift. **Branch:** `claude/project-thread-u579me`
- **Source fingerprint:** `f540c5c6fcad6903` (333 files)
- **Zero provider calls were made.** Cloud only, simulated Claude Code.
- **Assignment text:** the message ended in section 6 at "Do not change native binaries,". It was read as:
  change nothing beyond the authorization values and what records or tests them. Eric should confirm that
  nothing else followed.

## 1. What changed in the program

| Value | Before | Now |
|---|---|---|
| `LIVE_AUTHORIZATION.callBudget` | 0 | 3 |
| `LIVE_AUTHORIZATION.nativeIsolationRecord` | none | the [accepted run](../reviews/M0B-prep/011B-windows-evidence-record.md) `20261227T004030-649Z` |
| `LIVE_AUTHORIZATION.signInConfirmed` | no | yes (confirmed by Eric) |
| `LIVE_AUTHORIZATION.model` | none | `claude-sonnet-4-6` |
| `APPROVED_EXECUTABLE_IDENTITIES` | empty | one entry: Claude Code 2.1.322.0 with the approved SHA-256 |

Only these constants, their comments and the version labels of the two diagnostic tools changed. No logic,
native binary, dependency, database or browser code changed.

The other approved settings already had the approved value and stay as they were: 120 s for Claude, 360 s
overall, no shared history, no project files, no automatic retry by Boardroom, no tools, no MCP, no model
fallback, Council, Codex and Grok simulated only.

**The budget** is counted from the private attempt journal and from the database, whichever is higher. A
restart or a new database does not reset it (LV-18, LV-41). A launch counts even if its answer is withheld.
"Check readiness" costs nothing. Known limit L-10 remains: deleting both files by hand would reset the count.

## 2. Findings

| # | Finding | Effect |
|---|---|---|
| F-011B-1 | **`claude-sonnet-4-6` is an older model.** Anthropic removed it from the Claude Code model list of Pro, Max and Ultra plans on 2026-12-17, but documents that `claude --model claude-sonnet-4-6` still starts it. Boardroom uses exactly that form. The model is listed as active, with retirement not before 2027-02-17 | Expected to work, not observed. If it does not, the attempt fails or the answer is withheld, and one of the three launches may be used up. Changing the model is a new reviewed change |
| F-011B-2 | The two file sizes and hash prefixes from Eric's offline check equal the ones computed from the reviewed templates in this revision | Independent confirmation that Boardroom's two files in Claude's home are the reviewed ones |
| F-011B-3 | The [remaining Windows procedure](011A-remaining-windows-procedure.md) says that the 010D suite uses neither changed file. More precisely: the harness it runs imports the comparison function in `src/readiness/identity.ts`. That function is unchanged; the suite does not read the list | Recommendation stays: no further 010D run. **Decision for the Architect** |
| F-011B-4 | An update of Claude Code on the PC changes its SHA-256 and blocks live mode, as intended | Do not update Claude Code before the first question |

Sources, read on 2026-12-27: [Claude Code model configuration](https://code.claude.com/docs/en/model-config),
[Sonnet 4.6 and the model list](https://support.claude.com/en/articles/18537562-claude-sonnet-4-6-was-removed-from-the-model-selector-and-model-list),
[model status](https://platform.claude.com/docs/en/about-claude/model-deprecations).

## 3. The first live question on Eric's PC

After the merge. Use **Windows PowerShell**, opened normally (**not** "Run as administrator").
At anything unexpected: **STOP**, change nothing, and send the message shown.

1. Confirm again in the Claude account that extra usage is off.
2. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`, extract it to a new, empty
   folder and go to the folder that contains `package.json`:

   ```
   Set-Location -LiteralPath "<that folder>"
   npm.cmd ci
   npm.cmd run boardroom:install
   npm.cmd run boardroom -- --work-root C:\BoardroomRuntime
   ```

3. Open the printed link and press **Check readiness**. This does not start Claude. All fourteen lines must
   be fine and the calls line must say `3 of 3 left`. Otherwise **STOP** and send the text of the failing line.
4. Choose **Live** and write a neutral question, for example: "Name two advantages and one disadvantage of
   writing meeting notes by hand."
5. Compare the exact text in the dialog, tick the approval and press **Send to Claude**. This uses one launch.
6. Send the answer, or the complete message shown in its place, including the word in brackets. Do not send
   a second question before the result was reviewed.
7. Look at the usage page of the Claude account and report only: did the plan's usage move, and is any extra
   charge shown? This is the first evidence about subscription routing and billing.

## 4. Tests

Linux, Node.js 24, final code.

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| `npm run test:live` | 51 / 0 / 0 |
| `npm test` | 195 / 0 / 1 |
| `npm run test:readiness` | 430 / 0 / 6 |
| `npm run test:s3` | 1055 / 0 / 3 |
| `npm run test:ci`, `npm run test:attempts` | 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web`, `npm run test:e2e` | 35 / 0 / 0, 25 / 0 / 0, 12 / 0 / 0 |

The five suites of `test:all` were run one by one, not as the single command. The first readiness run had
two failures, both in tests that expected the old values (a fixture that saw the repository's list and a
version label); after the correction the whole readiness suite was run again. The skipped tests need Windows
or are skipped as before.

Changed on purpose: LV-01 now pins the approved values exactly and checks that the named record contains the
named run; LV-10 and E2E-L1 state "nothing authorized" explicitly instead of borrowing the repository's
values; readiness fixtures (two helpers) no longer see the repository's list, because their programs are synthetic; the
readiness tool version in two suites. New: LV-41 (three launches over all time, across restarts and new
databases, then refused), LV-42 (any other program is blocked with the repository's own approvals) and one
R18 case (one Claude program approved, nothing for Codex or Grok).

**Not covered:** real Windows, the real program, the real sign-in, real output, billing.

## 5. Remaining risks

Unchanged from the [011A record, section 4](011A-live-claude-ask-record.md), above all L-1, L-2, L-4 and L-12
(a good answer may be withheld if the real output differs from the published format). Subscription routing
and billing are **unverified** until the first question.

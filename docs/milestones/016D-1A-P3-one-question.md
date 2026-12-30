# Procedure 3: One ordinary Claude question with the new program

**Status: proposed, not authorized. Uses exactly one Claude launch (7 → 6).** Part of [016D-1A](016D-1A-claude-code-upgrade-record.md). Needs a passed [procedure 2](016D-1A-P2-verification.md) with all parts, on the same revision. Never run yet.

**Rules for all four procedures:** a normal **Windows PowerShell** window, not "as administrator". Boardroom and every Claude window are closed. Never open, copy or send a file from the Claude folder. At `STOP` or anything unexpected: change nothing, delete nothing, send the text shown. Reports show no user name if you leave out paths.

Model, text rules and limits are the ordinary ones: `claude-sonnet-4-6`, 120 seconds, no tools. The only new thing is the program.

1. Note the usage page of the Claude account (plan use, extra usage **off**).
2. Start as in procedure 2, part C, step 2, with the separate database:

   ```powershell
   Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
   npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite --claude-program "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
   ```
3. Create a channel, choose **Live**, **Ask**, **Claude**, press **Check readiness**. It must show version **2.1.358.0**, model `claude-sonnet-4-6` and **7 of 13 left**. Otherwise STOP.
4. Paste:

   ```
   Name two advantages and one disadvantage of writing meeting notes by hand. Use general knowledge only, at most 80 words.
   ```
5. Compare the exact text in the dialog, approve, send **once**. Never repeat, whatever happens.
6. Afterwards press **Check readiness** once more (starts nothing). It shows whether the program left something new in the folder.
7. Close with Ctrl+C. Start **without** `--claude-program` and press **Check readiness**: 2.1.322.0 must still be accepted, **6 of 13 left**. Close.
8. Look at the usage page again.

## Passed means

| # | Condition |
|---|---|
| 1 | One answer, accepted by Boardroom, with the reported model `claude-sonnet-4-6` |
| 2 | The details of the attempt: processes ended, inside the job, no finding |
| 3 | Exactly one launch used |
| 4 | Both readiness checks afterwards are fine |
| 5 | No extra charge visible |

Send the answer or the message in its place, the technical details, the lines of steps 6 and 7, and one sentence about the usage page. **STOP.** Continuing with X1 is a separate decision.

A withheld answer is a result too: the word in brackets says why. The launch is used. Go back with [procedure 4](016D-1A-P4-recovery.md).

## Authorization text (proposal)

> I authorize one ordinary live question to Claude by procedure 3 of 016D-1A, with Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), model `claude-sonnet-4-6`, Boardroom fingerprint `<of 016D-1B>`. It uses one of the seven launches left, whatever the result.

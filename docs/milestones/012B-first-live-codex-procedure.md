# First live Codex question on Eric's PC

For after the merge of 012B. It replaces session 2 of the [012A procedure](012A-windows-codex-procedure.md).
Exactly **one** question is planned; the other two launches are reserved.

**Rules**

- Use a **new Windows PowerShell** window, opened normally (**not** "Run as administrator"), and always `npm.cmd`.
- At anything unexpected: **STOP**, change nothing, and send the message shown.
- Do not update Codex or Claude Code. Never open, copy, send or delete a file in the Codex folder.
- Not repeated: S3, the work root, both provider folders, both sign-ins, the attempt suite.

## 1. The account, before

On the ChatGPT usage page: no credits, no automatic top-up. Note the Codex usage and the time. Use Codex nowhere
else until step 6, so that the usage can be attributed.

## 2. A clean window and a backup

Close every running Boardroom (Ctrl+C in its window). Download
`https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`, extract it to a **new, empty** folder. Then,
with your two folders in the first two lines:

```
$new = "<new folder that contains package.json>"
$old = "<the Boardroom folder used for the first Claude question>"

Get-ChildItem Env: | Where-Object Name -match '^(OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
Get-ChildItem Env: | Where-Object Name -match '^(OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | Select-Object -ExpandProperty Name

$db = "$old\data\boardroom.sqlite"
$copy = "$old\data\boardroom-before-012B.sqlite"
Test-Path -LiteralPath "$db-journal"
if (Test-Path -LiteralPath $copy) { "STOP: a copy already exists" } else { Copy-Item -LiteralPath $db -Destination $copy -ErrorAction Stop }
(Get-FileHash -LiteralPath $db).Hash -eq (Get-FileHash -LiteralPath $copy).Hash
```

Expected: **no names**, then `False`, then `True`. Otherwise **STOP**.

The names are removed in this window only; your permanent settings and other windows keep them. Boardroom updates
the original once if needed, and older versions cannot open it afterwards. The copy stays as it is.

## 3. Install and start

```
Test-Path "HKLM:\SOFTWARE\Policies\OpenAI\Codex"
Test-Path "HKCU:\SOFTWARE\Policies\OpenAI\Codex"
Set-Location -LiteralPath $new
npm.cmd ci
npm.cmd run boardroom:install
npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "$db"
```

Expected: twice `False`, no error, and a launch link. Two `False` lines matter because Boardroom cannot see those
settings itself.

## 4. Both readiness checks

Open the link. Your earlier discussions must be there. On the right, choose each provider and press
**Check readiness**. This starts neither program.

| Provider | Expected |
|---|---|
| Claude | Ready for one question, all 14 checks passed, **2 of 3 left** (if no other Claude question was sent) |
| Codex | Ready for one question, all 14 checks passed, **3 of 3 left**, "Requests gpt-6.2-sol, low reasoning effort" |

Anything else: **STOP** and send the text of each open line.

## 5. The question

A check is good for ten minutes. Choose **Live**, **Ask**, **Codex** and paste:

```
Reply with exactly two lines. On the first line write BOARDROOM CODEX TEST. On the second line, write the number that results from multiplying 19 by 27. Do not include any other text.
```

Compare the text in the dialog, tick the approval, press **Send to Codex**. This uses one launch. Expected:

```
BOARDROOM CODEX TEST
513
```

Send the answer, or the complete message shown in its place with the word in brackets. **Whatever the result, do
not send a second question.** The count afterwards must be **2 of 3 left** in both places on the right.

## 6. The account, after

On the usage page, report only: did the Codex usage move, and is any charge or credit use shown? Look again
after some hours, because the page can be late.

If the message says that the Codex program or its settings changed, also list the **names** in its folder:

```
Get-ChildItem -Force -Name -LiteralPath "$env:LOCALAPPDATA\Boardroom\providers\codex"
```

# X1 on Eric's PC: final Windows procedure

**Used on 2026-12-31 (UTC); not to be run again.** Outcome: [evidence record](../reviews/016D-1C-X1-run-evidence-record.md). The text below is unchanged.

**Status: the first start (2026-12-31) was refused before any launch. Do not use steps 2 and 3 again: the [recovery procedure](016D-1C-X1-recovery-procedure.md) takes their place** (in review, not authorized). This document replaces section 3 of the [X1 procedure](016D-1-X1-procedure.md). [Marker search](016D-1C-marker-search-procedure.md): separate, afterwards. [Rubric](016D-1C-X1-evaluation-rubric.md): for the judgement, never for Claude.

| Fact | Value |
|---|---|
| Merge commit | `<merge commit>` (filled in after the merge) |
| Source fingerprint | `08499e784f4e2c1d` |
| Approval number | `fbf9502c43ecae1b` |
| Program, model | Claude Code 2.1.358, named; `claude-sonnet-5-6` |
| Uses | **Exactly one Claude launch, whatever the result (6 → 5)** |
| Database | Its own: `data\investigation-x1.sqlite` in the new folder. Your discussions are not opened |

**Rules.** Normal **Windows PowerShell 5.1**, not "as administrator". Boardroom and every Claude window are closed. Never repeat step 3. At `STOP`, `REFUSED` or anything unexpected: change nothing, delete nothing, send the text. Leave out paths with your user name.

## 1. Look at the account

Usage page of the Claude account: note the plan use; extra usage must be **off**. Otherwise STOP.

## 2. Prepare. Starts no provider

Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` in the browser and leave the ZIP in Downloads. Paste the whole block:

```powershell
& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $commit = "<merge commit>"
  $zip = "$env:USERPROFILE\Downloads\boardroom-$commit.zip"
  $folder = "$env:USERPROFILE\Boardroom-X1"
  $claude = "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
  try {
    if ($commit -cnotmatch '^[0-9a-f]{40}$') { throw "the merge commit is not filled in" }
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf)) { throw "the ZIP file is not in the Downloads folder" }
    if (Test-Path -LiteralPath $folder) { throw "the folder Boardroom-X1 already exists" }
    if (-not (Test-Path -LiteralPath $claude -PathType Leaf)) { throw "the staged Claude Code is missing" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $claude).Hash -ne "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454") { throw "the staged Claude Code is not 2.1.358" }
    Expand-Archive -LiteralPath $zip -DestinationPath $folder
    Set-Location -LiteralPath "$folder\boardroom-$commit"
    $source = node -e "import('./tools/diagnostics/source-info.ts').then(m => console.log(m.sourceFingerprint(process.cwd()).fingerprint))"
    if ($LASTEXITCODE -ne 0 -or "$source".Trim() -cne "08499e784f4e2c1d") { throw "this is not the reviewed source version" }
    $text = @(node tools\investigation-x1\run.ts --preview)
    if ($LASTEXITCODE -ne 0) { throw "the preview did not work" }
    if ($text -cnotcontains "Approval: fbf9502c43ecae1b") { throw "the approval number is another one" }
    if ($text -cnotcontains "Authorized: yes, 1 launch(es) over all time, 1 marker search(es) over all time") { throw "the authorized values are other ones" }
    $text
    ""
    "PREPARED. Version, approval number and values are right. Nothing was started."
  } catch { "STOP: $($_.Exception.Message). Nothing was started." }
}
```

Read the text that is shown: it is exactly what you approve. Continue **only** after `PREPARED`, and only with Eric's written authorization for X1.

## 3. The one investigation. **Live**

Same window. The block removes provider settings from this window only, refuses a second start, and then starts once:

```powershell
& {
  if (-not (Test-Path -LiteralPath "tools\investigation-x1\run.ts")) { "STOP: this is not the window of step 2. Nothing was started."; return }
  if (Test-Path -LiteralPath "data\investigation-x1.sqlite") { "STOP: X1 was already begun. Nothing was started."; return }
  Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
  node tools\investigation-x1\run.ts --run --work-root C:\BoardroomRuntime --claude-program "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe" "--confirm=08499e784f4e2c1d:fbf9502c43ecae1b"
  "Exit code: $LASTEXITCODE"
}
```

- It takes up to 10 minutes and shows nothing in between. Leave the window alone; the PC must not go to sleep.
- **To stop it:** press Ctrl+C **once** and wait until the window is ready again. The launch counts all the same.
- Exit code 0: an answer passed every check. 2: refused, nothing started. 3: ended without a usable answer.

## 4. Keep the report

```powershell
node tools\investigation-x1\run.ts --report
```

It only reads. The same text is in `data\investigation-x1-<number>.txt`. It holds invented material, codes, counts and times.

## 5. Look at Claude's folder. No question

This uses the version that is already prepared from procedure 2C, because the new folder has no browser part:

```powershell
Set-Location -LiteralPath "$env:USERPROFILE\Boardroom-016D1B\boardroom-d1600fc2aa61280d493a0b83f5a8b44c936fb610"
npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite
```

Open the link and press **Check readiness** for Claude. Expected: everything fine and **5 of 13 left**. Ask nothing. Ctrl+C. If that folder no longer exists, leave this step out and say so.

## 6. Send, then STOP

1. The whole report of step 4 and the exit code.
2. The Claude line and the number of launches from step 5.
3. One sentence about the usage page: plan use before and after, any extra charge.

**Until the review is finished, use Claude neither in Boardroom nor with this folder.** A further question could change what the marker search would find. Codex and Grok are not affected. Keep the folder `Boardroom-X1` as it is.

## Expected result

`Outcome: answered`, `Technical connection: every check of Boardroom passed`, a ledger of several uses and an answer with places. **An answer that is withheld is a realistic result too** ([open points](016D-1C-X1-preparation-record.md#6-remaining-uncertainties)): it uses the launch and still answers a question of X1.

## If it goes differently

| Seen | Meaning | Next |
|---|---|---|
| `STOP` in step 2 or 3 | Nothing started, no launch used | Send the line |
| `REFUSED: …`, exit code 2 | A check before the start failed; no launch used | Send the lines. No second try, also not later in the same window: step 3 will then say that X1 was already begun |
| `failed`, `Time: no launch` | Ended before the program started; no launch used | The same |
| `failed (reader-not-connected)` or no use in the ledger | The program did not connect to the Reader | Launch used. The helper process is a separate decision |
| `withheld (…)` | A check failed; no answer is accepted | Launch used. Send the report. **No check is loosened** |
| `timed_out`, `stopped` | No answer | Launch used |
| `refused (declined)` | The model declined | Launch used |
| New entry in Claude's folder; Claude blocked in step 5 | All Claude questions stay blocked until the review | Remove nothing |
| Window closed, power cut | The launch may be used; no result | Step 4 in the same folder shows what was stored. Never step 3 again |

The codes one by one: [X1 procedure, section 6](016D-1-X1-procedure.md#6-failure-conditions). **In no case a repetition:** a second launch needs its own reason, review and authorization.

## Authorization text (proposal)

> **X1:** I authorize one live investigation by the X1 procedure of 016D-1C, with Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), model `claude-sonnet-5-6`, source fingerprint `08499e784f4e2c1d` and approval number `fbf9502c43ecae1b`. Text of the invented project Crumbline may be sent to Anthropic. It uses one of the six Claude launches left, whatever the result. The marker search is not included.

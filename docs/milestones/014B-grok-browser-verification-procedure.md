# One Grok question in the browser on Eric's PC (014B)

**Done by Eric on 2026-12-29, successful ([evidence](../reviews/M0B-prep/014C-grok-browser-evidence-record.md)).** Kept as history; do not repeat it.

Replaces the [013D procedure](013D-second-live-grok-procedure.md). Eric runs it after the merge. It asks **one** question through the normal browser path.

Not repeated: folders of the providers, unpacking, sign-ins, work root, native Windows tests. Do not start or update Grok before.
At anything unexpected: **stop**, delete nothing, send the message shown.

## 1. Close the previous Boardroom

Go to the PowerShell window that shows `http://127.0.0.1:4800/` and press **Ctrl+C** once. Wait for the prompt. If you cannot find
the window, continue: the block below finds a running Boardroom, names it and stops without touching it.

## 2. Install and start

1. In the browser, open `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` and leave the ZIP in Downloads.
2. Open a **new Windows PowerShell** window, normally (not as administrator). Fill in the first two lines and paste the whole block at once.
   `$old` is the **original 011B folder**: your discussions are there.

```powershell
$commit = "<merge commit, 40 characters>"
$old = "<the original 011B Boardroom folder>"

& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $fingerprint = "b3132bc14f727990"
  $zip = "$env:USERPROFILE\Downloads\boardroom-$commit.zip"
  $folder = "$env:USERPROFILE\Boardroom-014B"
  $db = "$old\data\boardroom.sqlite"
  $copy = "$old\data\boardroom-before-014B.sqlite"
  $names = '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_'
  try {
    # A Boardroom that is still running: name it, change nothing
    $running = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -match 'src[\\/]server[\\/]main\.ts' })
    foreach ($r in $running) {
      $ports = @(Get-NetTCPConnection -State Listen -OwningProcess $r.ProcessId -ErrorAction SilentlyContinue | ForEach-Object { $_.LocalPort } | Sort-Object -Unique)
      "Boardroom is running: port $($ports -join ', '), process number $($r.ProcessId), since $($r.CreationDate)"
      "  Close it with Ctrl+C in its window. Only if you cannot find the window:  Stop-Process -Id $($r.ProcessId)"
    }
    if ($running.Count -gt 0) { throw "close the running Boardroom first, then paste the block again" }

    if ($commit -cnotmatch '^[0-9a-f]{40}$') { throw "the merge commit is not filled in correctly" }
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf)) { throw "the ZIP file is not in the Downloads folder" }
    if (-not (Test-Path -LiteralPath $db -PathType Leaf)) { throw "the database is not in the old folder" }
    if (-not (Test-Path -LiteralPath "$env:LOCALAPPDATA\Boardroom\state\attempts.jsonl" -PathType Leaf)) { throw "the record of used launches is missing" }
    if (-not (Test-Path -LiteralPath "C:\BoardroomRuntime" -PathType Container)) { throw "the work root is missing" }
    foreach ($p in $copy, $folder) { if (Test-Path -LiteralPath $p) { throw "it already exists: $(Split-Path -Leaf $p)" } }
    foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished database file exists: boardroom.sqlite$end" } }
    try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "another program has the database open, but no Boardroom was found" }
    if (Get-NetTCPConnection -State Listen -LocalPort 4800 -ErrorAction SilentlyContinue) { throw "another program uses port 4800" }

    # Provider settings, removed in this window only
    Get-ChildItem Env: | Where-Object Name -match $names | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }

    Expand-Archive -LiteralPath $zip -DestinationPath $folder
    Set-Location -LiteralPath "$folder\boardroom-$commit"
    $seen = npm.cmd run --silent readiness -- --init --provider grok | Out-String
    if ($LASTEXITCODE -ne 0 -or $seen -notmatch "RESULT: ALREADY INITIALIZED") { $seen; throw "the Grok folder check did not end as expected" }
    if ($seen -notmatch "Source fingerprint: $fingerprint\b") { $seen; throw "this is not the reviewed source version" }
    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
    npm.cmd run boardroom:install
    if ($LASTEXITCODE -ne 0) { throw "the installation of the browser part failed" }

    Copy-Item -LiteralPath $db -Destination $copy
    if ((Get-FileHash -LiteralPath $db).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { throw "the backup is not identical to the database" }
    "SOURCE OK $fingerprint, BACKUP OK"
  } catch { "STOP: $($_.Exception.Message). Boardroom was not started."; return }
  npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "$db"
}
```

Expected: `SOURCE OK b3132bc14f727990, BACKUP OK`, then a launch link. The block starts no provider. It only reads the Grok folder and
the record of used launches.

**After `STOP`:** send the line. Paste the block again only if the line says so (a running Boardroom). Everything before
`Expand-Archive` changes nothing on the PC.

**If Boardroom itself says that it is already running:** it now shows the address, start time and process number of the other one, and
how to close exactly that one. Do not close other `node` programs.

This version may add one table to the database (014A), without changing your discussions. Older versions then refuse it. The way
back is the copy `boardroom-before-014B.sqlite` ([steps](014A-live-council-record.md#backup-and-upgrade-on-windows)). Never copy back the record of used launches.

## 3. Check before the question

1. Open the launch link. Your earlier discussions must be there.
2. Choose each provider on the right and press **Check readiness**.

| Provider | Used so far | Must show |
|---|---:|---|
| Claude | 2 | **11** live calls left of 13 |
| Codex | 1 | **12** live calls left of 13 |
| Grok | 3 | **10** live calls left of 13, ready |

**Any other number: stop.** Grok's third launch was the diagnostic. It appears in no discussion, and that is correct.

3. Under Council, **Live** must stay unavailable.

## 4. The question

1. Choose **Live**, **Ask**, **Grok** and paste:

```
Reply with exactly two lines. On the first line write BOARDROOM GROK TEST. On the second line write the number that results from multiplying 23 by 31. Do not include any other text.
```

2. The dialog must show: the complete text, beginning with "You are Grok, taking part in Boardroom" and holding your question under
   QUESTION; the requested model `grok-4.7`; "up to **300 seconds**"; at most 9 minutes for the whole step.
3. Read it, tick the approval, press **Send to Grok** once.
4. The page shows the current step and the time passed "of at most 5:00". **Three minutes or more are normal.** Do not reload or stop it.

Expected answer: `BOARDROOM GROK TEST` and `713`. Then Grok shows **9** left; Claude stays at 11, Codex at 12. A failed question
also uses its launch. **Send no further question.**

## 5. Send back

1. The answer, or the message, each with its **Technical details** opened, and the three numbers of launches left.
2. The output of this read-only report. It starts nothing and shows where the time went:

```powershell
$commit = "<merge commit, 40 characters>"
Set-Location -LiteralPath "$env:USERPROFILE\Boardroom-014B\boardroom-$commit"
npm.cmd run --silent grok:evidence
```

3. On the [usage page](https://grok.com/dashboard/usage): did the weekly pool, prepaid credit or any charge change?

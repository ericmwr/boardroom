# Second live Grok question on Eric's PC

**Superseded by the [014B procedure](014B-grok-browser-verification-procedure.md).** Kept as history; do not use it.

**Not authorized by 013D.** Use this only after the merge and Eric's separate authorization of one question.

Not repeated: Grok folder, unpacking, sign-ins, work root, native tests. Do not start or update Grok before. At anything
unexpected: **stop**, delete nothing, send the message shown.

## 1. Before

On [the usage page](https://grok.com/dashboard/usage), note the time, the use of the weekly pool and any prepaid credit.
Then use Grok nowhere else until step 4.

## 2. Start

1. In the browser, open `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` and leave the ZIP in Downloads.
2. Close every running Boardroom (Ctrl+C in its window).
3. Open a **new Windows PowerShell** window, normally. Fill in the first two lines and paste the whole block at once.
   `$old` is the **original 011B folder**: only there is your database.
   If another change (such as 014A) was merged before this version, `$fingerprint` needs a new value from the Architect.

```powershell
$commit = "<merge commit, 40 characters>"
$old = "<the original 011B Boardroom folder>"

& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $fingerprint = "3f41d6c9747dabe0"
  $zip = "$env:USERPROFILE\Downloads\boardroom-$commit.zip"
  $folder = "$env:USERPROFILE\Boardroom-013D"
  $db = "$old\data\boardroom.sqlite"
  $copy = "$old\data\boardroom-before-013D.sqlite"
  $names = '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_'
  try {
    if ($commit -cnotmatch '^[0-9a-f]{40}$') { throw "the merge commit is not filled in correctly" }
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf)) { throw "the ZIP file is not in the Downloads folder" }
    if (-not (Test-Path -LiteralPath $db -PathType Leaf)) { throw "the database is not in the old folder" }
    if (-not (Test-Path -LiteralPath "$env:LOCALAPPDATA\Boardroom\state\attempts.jsonl" -PathType Leaf)) { throw "the record of used launches is missing" }
    foreach ($p in $copy, $folder) { if (Test-Path -LiteralPath $p) { throw "it already exists: $(Split-Path -Leaf $p)" } }
    foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished database file exists: boardroom.sqlite$end" } }
    try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "the database is in use" }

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

Expected: `SOURCE OK 3f41d6c9747dabe0, BACKUP OK`, then a launch link. After `STOP`, do not paste the block again; send the
line. The block starts no provider and leaves the Grok folder and the record of used launches as they are.

## 3. The question

1. Open the link. Your earlier discussions must be there.
2. On the right choose **Grok** and press **Check readiness**. Expected: ready, all 14 checks passed, **2 of 3 left**.
   For information also look at Claude and Codex: after a check, **Claude 1 of 3** and **Codex 2 of 3** left. Any other number: stop.
3. Choose **Live**, **Ask**, **Grok** and paste:

```
Reply with exactly two lines. On the first line write BOARDROOM GROK TEST. On the second line write the number that results from multiplying 23 by 31. Do not include any other text.
```

4. The dialog shows the exact text. **New:** it begins with "You are Grok, taking part in Boardroom" and holds your question
   in a part called QUESTION. Read it, tick the approval, press **Send to Grok** once.

This uses one launch, also if it fails. Expected answer: `BOARDROOM GROK TEST` and `713`. **Send no further question.**

## 4. After, whatever the result

1. Send the answer, or the message with its **Technical details** opened.
2. Open a second PowerShell window, fill in the commit and paste. It only reads and starts nothing. Send the whole output:

```powershell
$commit = "<merge commit, 40 characters>"
Set-Location -LiteralPath "$env:USERPROFILE\Boardroom-013D\boardroom-$commit"
npm.cmd run --silent grok:evidence
```

3. On the usage page: has the use of the weekly pool, prepaid credit or any charge changed? Look again after some hours.

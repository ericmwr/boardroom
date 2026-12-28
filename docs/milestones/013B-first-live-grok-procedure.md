# First live Grok question on Eric's PC

For after the merge of 013B. It replaces "Session 2" of the [013A procedure](013A-windows-grok-procedure.md).
Exactly **one** question is planned; the other two launches are reserved.

**Rules**

- Use a **new Windows PowerShell** window, opened normally (**not** "Run as administrator").
- At anything unexpected: **STOP**, change and delete nothing, and send the message shown.
- Not repeated: the Grok folder, the unpacking and every sign-in. Do not update Grok, Codex or Claude Code.
- Never open, copy, send or delete a file in the Grok folder.

## 1. The account, before

1. On [grok.com/dashboard](https://grok.com/dashboard): Auto Top-up is off. Change nothing.
2. On [grok.com/dashboard/usage](https://grok.com/dashboard/usage): note the time, the use of the weekly pool and any
   prepaid credit. Then use Grok nowhere else until step 5, so that the usage can be attributed.

## 2. One block: check, install, back up, start

Close every running Boardroom (Ctrl+C in its window). Fill in the first two lines and paste the **whole block at once**:

- `$commit`: the 40 characters of the merge commit, as named in the authorization.
- `$old`: the **original 011B folder**, used for the first Claude question. Only there is your database. The 012B
  folder has none.

```powershell
$commit = "<merge commit, 40 characters>"
$old = "<the original 011B Boardroom folder>"

& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $fingerprint = "08e4a29f7e3d91e7"
  $folder = "$env:USERPROFILE\Boardroom-013B"
  $db = "$old\data\boardroom.sqlite"
  $copy = "$old\data\boardroom-before-013B.sqlite"
  $names = '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_'
  function Test-Unused {
    foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished SQLite file exists: boardroom.sqlite$end" } }
    try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "the database is in use or cannot be read" }
  }
  try {
    # Before anything is downloaded: the inputs, the original database and the record of used launches
    if ($commit -cnotmatch '^[0-9a-f]{40}$') { throw "the merge commit is not filled in correctly" }
    if (-not (Test-Path -LiteralPath $db -PathType Leaf)) { throw "the database is not in the old folder" }
    if (-not (Test-Path -LiteralPath "$env:LOCALAPPDATA\Boardroom\state\attempts.jsonl" -PathType Leaf)) { throw "the record of used launches is missing" }
    if (Test-Path -LiteralPath $copy) { throw "a backup with this name already exists" }
    if (Test-Path -LiteralPath $folder) { throw "the folder Boardroom-013B already exists" }
    Test-Unused

    # Names that could change sign-in or billing, in this window only; settings outside the Grok folder
    Get-ChildItem Env: | Where-Object Name -match $names | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
    if (Get-ChildItem Env: | Where-Object Name -match $names) { throw "a provider setting could not be removed from this window" }
    foreach ($place in "$env:ProgramData\Cursor", "$env:USERPROFILE\.cursor\hooks.json") { if (Test-Path -LiteralPath $place) { throw "a Cursor setting exists outside the Grok folder" } }

    # The merged version in a fresh folder, and its identity
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    New-Item -ItemType Directory -Path $folder | Out-Null
    Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/ericmwr/boardroom/archive/$commit.zip" -OutFile "$folder\source.zip"
    Expand-Archive -LiteralPath "$folder\source.zip" -DestinationPath $folder
    Set-Location -LiteralPath "$folder\boardroom-$commit"
    $seen = npm.cmd run --silent readiness -- --init --provider grok | Out-String
    if ($LASTEXITCODE -ne 0 -or $seen -notmatch "RESULT: ALREADY INITIALIZED") { $seen; throw "the Grok folder check did not end as expected" }
    if ($seen -notmatch "Source fingerprint: $fingerprint\b") { $seen; throw "this is not the reviewed source version" }
    "SOURCE OK $fingerprint"

    # Every unpacked Grok program, then the installation
    npm.cmd run --silent grok:parts
    if ($LASTEXITCODE -ne 0) { throw "the Grok programs are not as reviewed" }
    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
    npm.cmd run boardroom:install
    if ($LASTEXITCODE -ne 0) { throw "the installation of the browser part failed" }

    # The backup, directly before the start
    Test-Unused
    $before = (Get-FileHash -Algorithm SHA256 -LiteralPath $db).Hash
    Copy-Item -LiteralPath $db -Destination $copy
    $saved = (Get-FileHash -Algorithm SHA256 -LiteralPath $copy).Hash
    $after = (Get-FileHash -Algorithm SHA256 -LiteralPath $db).Hash
    if (-not $before -or $before -ne $saved -or $before -ne $after) { throw "the backup is not identical to the database" }
    Test-Unused
    "BACKUP OK $saved"
  } catch { "STOP: $($_.Exception.Message). Boardroom was not started."; return }
  npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "$db"
}
```

Expected: `SOURCE OK 08e4a29f7e3d91e7`, `RESULT: ALL UNPACKED PROGRAMS MATCH …`, the installation, `BACKUP OK` with a hash, then a
launch link. After a line that begins with `STOP`, do not start Boardroom in another way and do not paste the block
again: send the line. The block starts no provider. It changes nothing in the Grok folder, copies the database without
changing it, and leaves the record of used launches where it is. The start itself may update the original database
once; older versions cannot open it afterwards, the copy they can.

## 3. Check readiness

Open the link. Your earlier Claude and Codex answers must be there; if not, **STOP**. On the right, choose each provider
and press **Check readiness**. This starts none of them.

| Provider | Expected |
|---|---|
| Claude | Ready for one question, **2 of 3 left** |
| Codex | Ready for one question, **2 of 3 left** |
| Grok | Ready for one question, all 14 checks passed, **3 of 3 left**, "Requests grok-4.7, low reasoning effort" |

Anything else: **STOP** and send the text of each open line. Ask nothing.

## 4. The question

A check is good for ten minutes. Choose **Live**, **Ask**, **Grok** and paste:

```
Reply with exactly two lines. On the first line write BOARDROOM GROK TEST. On the second line write the number that results from multiplying 23 by 31. Do not include any other text.
```

Compare the text in the dialog, tick the approval, press **Send to Grok**. This uses one launch, also if it fails.
Expected:

```
BOARDROOM GROK TEST
713
```

Send the answer, or the complete message shown in its place with the word in brackets. **Whatever the result, do not
send a second question** before the Architect has reviewed it. The count afterwards must be Grok **2 of 3 left**, and
still Claude 2 of 3 and Codex 2 of 3.

If the message says that the Grok program or its settings changed, also list the **names** in its folder, never the
content:

```powershell
Get-ChildItem -Force -Name -LiteralPath "$env:LOCALAPPDATA\Boardroom\providers\grok"
```

The programs are in `runtime`; do not list that folder, because one name in it contains an identifier of your PC.

## 5. The account, after

On [the usage page](https://grok.com/dashboard/usage), report only: did the use of the weekly pool move, did prepaid
credit or an on-demand amount change, and is any new charge shown? Look again after some hours, because the page can
be late. At any unexpected charge: ask nothing more and report it.

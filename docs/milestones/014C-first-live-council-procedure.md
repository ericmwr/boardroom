# First live Council on Eric's PC (014C)

Eric runs this only after the merge of 014C and the Architect's go-ahead. It is **one** Council with a harmless question: six turns, each
sent only after Eric's own approval. It uses two launches of each provider.

Not repeated: folders of the providers, unpacking, sign-ins, work root, native Windows tests. Do not start or update any provider program before.
At anything unexpected: **stop**, delete nothing, send the message shown.

**Time:** plan about 45 to 60 minutes without interruption. Codex and Claude have up to 2 minutes for each answer, Grok up to 5. Reading time does not
count, but each text shown can be approved for 30 minutes only.

## 1. Close the previous Boardroom

Go to the PowerShell window that shows `http://127.0.0.1:4800/` and press **Ctrl+C** once. Wait for the prompt. If you cannot find
the window, continue: the block below finds a running Boardroom, names it and stops without touching it.

## 2. Install and start

1. In the browser, open `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` and leave the ZIP in Downloads.
2. Open a **new Windows PowerShell** window, normally (not as administrator). Fill in the first two lines and paste the whole block at once.
   `$old` is the **original 011B folder**, the same as last time: your discussions are there.

```powershell
$commit = "<merge commit, 40 characters>"
$old = "<the original 011B Boardroom folder>"

& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $fingerprint = "deca36ab6c345a69"
  $zip = "$env:USERPROFILE\Downloads\boardroom-$commit.zip"
  $folder = "$env:USERPROFILE\Boardroom-014C"
  $db = "$old\data\boardroom.sqlite"
  $copy = "$old\data\boardroom-before-014C.sqlite"
  $record = "$env:LOCALAPPDATA\Boardroom\state\attempts.jsonl"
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
    if (-not (Test-Path -LiteralPath $record -PathType Leaf)) { throw "the record of used launches is missing" }
    if (-not (Test-Path -LiteralPath "C:\BoardroomRuntime" -PathType Container)) { throw "the work root is missing" }
    foreach ($p in $copy, $folder) { if (Test-Path -LiteralPath $p) { throw "it already exists: $(Split-Path -Leaf $p)" } }
    foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished database file exists: boardroom.sqlite$end" } }
    try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "another program has the database open, but no Boardroom was found" }
    if (Get-NetTCPConnection -State Listen -LocalPort 4800 -ErrorAction SilentlyContinue) { throw "another program uses port 4800" }

    $recordBefore = (Get-FileHash -LiteralPath $record).Hash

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
    if ((Get-FileHash -LiteralPath $record).Hash -ne $recordBefore) { throw "the record of used launches changed" }
    "SOURCE OK $fingerprint, BACKUP OK, LAUNCH RECORD UNCHANGED"
  } catch { "STOP: $($_.Exception.Message). Boardroom was not started."; return }
  npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "$db"
}
```

Expected: `SOURCE OK deca36ab6c345a69, BACKUP OK, LAUNCH RECORD UNCHANGED`, then a launch link. The block starts no provider. It only reads the Grok
folder and the record of used launches, and it works on the original database after a checked copy.

**After `STOP`:** send the line. Paste the block again only if the line says so (a running Boardroom). Everything before
`Expand-Archive` changes nothing on the PC.

**If Boardroom itself says that it is already running:** follow its text and close exactly that one. Do not close other `node` programs.

014C does not change the layout of the database. The way back is to close Boardroom and start the 014B folder again with the same `--db`.
The copy `boardroom-before-014C.sqlite` is for a damaged database only. Never copy back the record of used launches.

## 3. Check before the question

1. Open the launch link. Your earlier discussions must be there.
2. In a channel, find **Live Council** on the right. It must show **6 of 6 decisions recorded**.
3. Press **Check all three**. This runs local checks only. It must end with **Ready for one Council** and these numbers:

| Provider | Used | Must show as left | Needed |
|---|---:|---:|---:|
| Codex | 1 of 13 | **12** | 2 |
| Claude | 2 of 13 | **11** | 2 |
| Grok | 4 of 13 | **9** | 2 |

**Any other number, or not ready: stop.**

## 4. Start the Council

1. Create a new channel, for example `first-council`. Choose **Live** and **Council**, and paste:

```
Should a small office hold its weekly planning meeting on Monday morning or on Friday afternoon? Give one recommendation with its main reason and its main weakness. Use general knowledge only and keep every answer under 200 words.
```

2. The dialog must show your question, six turns in the order of the table below, two launches for each provider, and which company receives
   whose answers. Tick the box and press **Start live Council**. **This sends nothing yet.**

## 5. Six approvals

For each turn a card shows the **exact text**. Read it, tick the box and press **Send turn …** once. Then wait for the next card.

| Turn | Provider | Task | Must contain |
|---:|---|---|---|
| 1 | Codex | Independent answer | your question, **no** earlier answer |
| 2 | Claude | Independent answer | your question, **no** earlier answer |
| 3 | Grok | Independent answer | your question, **no** earlier answer |
| 4 | Grok | Critique | answers 1, 2 and 3 |
| 5 | Claude | Rebuttal | answers 2 and 4 |
| 6 | Codex | Final synthesis | answers 1 to 5 |

- **Three minutes or more are normal for Grok.** Do not reload the page during a turn.
- Do not write in the channel until the Council has ended: a message pauses it.
- If a text holds anything other than the table says, or anything private: press **Stop the Council**, not Send.
- If the Council pauses, ends as incomplete or shows an error: **stop there.** Do not press Resume and do not start another one.
  Earlier answers stay readable. Every started program counts as a launch, also a failed one. Nothing is repeated by itself.

Expected end: **Discussion complete**, with a synthesis. After a complete Council **10** launches are left for Codex, **9** for Claude, **7** for Grok.

**Send no further question.**

## 6. Send back

1. The final state (complete, paused, incomplete) and the turn at which it ended.
2. The text of the six answers. Use **Copy synthesis** for the last one, and include the sentence above it about remaining disagreement.
3. For each turn: did the shown text match the table in section 5? Was anything ever sent before you pressed Send?
4. The launches left of all three providers.
5. Only if a turn failed: its message with **Technical details** opened.
6. The output of this block, pasted in a second PowerShell window. It only reads. The first part prints fixed words of the record of
   launches for the last discussion (provider, result, checks, cleanup); the second shows Grok's last turn:

```powershell
$commit = "<merge commit, 40 characters>"

& {
  $lines = @(Get-Content -LiteralPath "$env:LOCALAPPDATA\Boardroom\state\attempts.jsonl" | ForEach-Object { $_ | ConvertFrom-Json })
  $runs = @($lines | Where-Object { $_.e -eq "run" -and $_.runId -match '-t\d+$' })
  if ($runs.Count -eq 0) { "no discussion in the record"; return }
  $last = $runs[-1].runId -replace '-t\d+$', ''
  foreach ($run in $runs | Where-Object { ($_.runId -replace '-t\d+$', '') -eq $last }) {
    $id = ($lines | Where-Object { $_.e -eq "reserve" -and $_.runId -eq $run.runId } | Select-Object -Last 1).attemptId
    $own = @($lines | Where-Object { $_.attemptId -and $_.attemptId -eq $id })
    $turn = $run.runId -replace '^.*-t', ''
    $result = ($own | Where-Object { $_.e -eq "close" } | Select-Object -Last 1).outcome
    $check = ($own | Where-Object { $_.e -eq "workdir-final" } | Select-Object -Last 1).verdict
    $used = ($own | Where-Object { $_.e -eq "eligibility" } | Select-Object -Last 1).eligible
    $removed = @($own | Where-Object { $_.e -eq "workdir-removed" }).Count -gt 0
    "turn $turn  $($run.provider)  result=$result  folder-check=$check  removed=$removed  eligible=$used"
  }
}
Set-Location -LiteralPath "$env:USERPROFILE\Boardroom-014C\boardroom-$commit"
npm.cmd run --silent grok:evidence
```

   After a complete Council the first part shows six lines, each `result=success  folder-check=verified  removed=True  eligible=True`.
7. On the usage pages of ChatGPT (Codex) and Claude, and on the [Grok usage page](https://grok.com/dashboard/usage): did any extra credit or
   charge appear? Send no account names.
8. Any message from a provider about its terms or your account, at any later time too. Then no further Council is started, and the decision is taken
   back in a reviewed change ([ADR-012](../decisions/ADR-012-live-council-sharing.md)).

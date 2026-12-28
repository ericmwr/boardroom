# Grok on Eric's PC: folder, unpacking, sign-in and first question

**Finished: session 1 was completed by Eric, including the sign-in (recorded in 013B). Repeat nothing of it.** Session 2
is replaced by the [013B procedure](013B-first-live-grok-procedure.md).

**Rules**

- Use **Windows PowerShell**, opened normally (**not** "Run as administrator"), and always `npm.cmd`.
- At anything unexpected: **STOP**, change nothing, and send the message shown.
- Only Eric signs in. **Never** choose Unify, Upgrade, Buy, Top up or an API key. Close such a page.
- Never open, copy or send a file from the Grok folder, and send no picture of the sign-in.
- Do not update Grok, Codex or Claude Code: a new version needs a new review.
- Not repeated: S3, the work root, the Claude and Codex folders and sign-ins, the attempt suite.

**Status (013A.2):** Parts 2 to 4 are **done**: the Grok folder exists and its programs are unpacked. **Never repeat
steps 8 and 9.** Next is the short check directly below, then Part 5. The fingerprint in steps 6 and 8 belongs to those
finished steps.

# Short check after the merge of 013A.2 (reads only)

It starts no Grok, changes nothing, and needs no installation, sign-in or authorization. In Windows PowerShell:

1. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`, extract it to a new, empty folder, and
   go to the folder that contains `package.json`: `Set-Location -LiteralPath "<that folder>"`
2. ```
   npm.cmd run --silent grok:parts
   ```

   Expected: one line that begins with `RESULT: ALL UNPACKED PROGRAMS MATCH the reviewed Grok version.`
3. Send that line. Any other line: **STOP**, change and delete nothing, and send it with the word in brackets. It
   contains no path, computer name or machine id.

# Session 1

## Part 1. The account (free, can be done today)

1. On your Grok or X account page, look for the plan name. Report only: **"X Subscription"** (Plus, Premium, Super
   or Ultra), **older SuperGrok**, or "not clear". Also check that Auto Top-up and on-demand usage are **off**.
   Change nothing.

## Part 2. Checks that only read (after the merge of 013A)

2. Close Boardroom. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`, extract it to a new,
   empty folder, and go to the folder that contains `package.json`:

   ```
   Set-Location -LiteralPath "<that folder>"
   ```

3. Remove names that could change sign-in or billing, **in this window only**. Names are shown, never values:

   ```
   Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR)_' | Select-Object -ExpandProperty Name
   Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
   Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR)_' | Select-Object -ExpandProperty Name
   ```

   The last command must show nothing. Your permanent settings are untouched. Use this window for all of session 1.
4. Look for settings outside the dedicated folder. Expected: twice `False`.

   ```
   Test-Path "$env:ProgramData\Cursor"
   Test-Path "$env:USERPROFILE\.cursor\hooks.json"
   ```

5. Check the program. Nothing is started:

   ```
   $grok = "$env:USERPROFILE\.grok\bin\grok.exe"
   (Get-FileHash -Algorithm SHA256 -LiteralPath $grok).Hash
   (Get-AuthenticodeSignature -LiteralPath $grok).Status
   (Get-AuthenticodeSignature -LiteralPath $grok).SignerCertificate.Subject
   ```

   Expected: `A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3`, `Valid`, a line with `X Corp.`
   Another value means that Grok updated itself: **STOP**.
6. Let Boardroom look at it, and preview the folder:

   ```
   npm.cmd run --silent readiness -- --work-root C:\BoardroomRuntime
   npm.cmd run --silent readiness -- --init --provider grok
   ```

   Expected from the second command: `Source fingerprint: ff4487b7356075ca`, only `grok` as provider, three lines
   that begin with `create`, and `RESULT: CAN BE INITIALIZED.`
7. Send the output of steps 4 to 6 and the newest `boardroom-readiness-….md` from `diagnostics-output`.
   **STOP** here unless the next parts are already authorized and everything was exactly as expected.

## Part 3. Create the Grok folder (DONE, never repeat)

8. Run once, then confirm all three folders:

   ```
   npm.cmd run --silent readiness -- --init --provider grok --apply --confirm=ff4487b7356075ca --work-root C:\BoardroomRuntime
   npm.cmd run --silent readiness -- --init --provider grok
   npm.cmd run --silent readiness -- --init --provider claude
   npm.cmd run --silent readiness -- --init --provider codex
   ```

   Expected: `RESULT: grok HOME CREATED AND CONFIRMED. No sign-in was made and no provider is authorized.`, then three
   times `RESULT: ALREADY INITIALIZED.` Otherwise **STOP**; do not repeat the first command and delete nothing.

## Part 4. Unpack Grok's programs there (DONE, never repeat)

This starts Grok for the first time, without a question and without a sign-in. It writes about 412 MB.

9. In the **same window**:

   ```
   $boardroom = (Get-Location).Path
   $env:GROK_HOME = "$env:LOCALAPPDATA\Boardroom\providers\grok"
   $env:GROK_AGENT_HOST_RUNTIME_DIR = "$env:GROK_HOME\runtime"
   Set-Location -LiteralPath $env:SystemRoot
   & $grok agent-host unpack
   ```

   It prints a folder. It must be inside `…\Boardroom\providers\grok\runtime`. Any other place: **STOP**.
10. Let Boardroom compare **every unpacked file** with the reviewed list, before any sign-in. This only reads; it
    starts nothing and changes nothing. It reads about 700 MB, so give it a minute:

    ```
    Set-Location -LiteralPath $boardroom
    npm.cmd run --silent grok:parts
    Set-Location -LiteralPath $env:SystemRoot
    ```

    Expected: one line that begins with `RESULT: ALL UNPACKED PROGRAMS MATCH the reviewed Grok version.` Send it.
    Any other line, or no line: **STOP, do not sign in**, change and delete nothing.

    What this check cannot show: it looks at one moment only; the unpacking in step 9 already ran `grok.exe` itself
    (its hash and signature were checked in step 5); Grok's compile cache is not compared (013A record, G-3).
    Boardroom repeats the same check before and after every question.

## Part 5. Sign in (only with authorization and the D8 decision)

11. Do step 3 in this window. Then, in the folder of the newest Boardroom version, paste the whole block. Without these
    names Grok would sign in to your personal Grok folder instead:

    ```
    $boardroom = (Get-Location).Path
    $grok = "$env:USERPROFILE\.grok\bin\grok.exe"
    npm.cmd run --silent grok:parts
    if ($LASTEXITCODE -ne 0) { "STOP: do not sign in" } else {
      $env:GROK_HOME = "$env:LOCALAPPDATA\Boardroom\providers\grok"
      $env:GROK_AGENT_HOST_RUNTIME_DIR = "$env:GROK_HOME\runtime"
      Set-Location -LiteralPath $env:SystemRoot
      "READY"
    }
    ```

    Only after `RESULT: ALL UNPACKED PROGRAMS MATCH` and `READY`:

    ```
    & $grok login
    ```

    A browser page opens. Sign in with **the account that holds your Grok plan**. The program's texts describe more
    than one sign-in page (SpaceXSI/xAI and Cursor); choose Grok/xAI if you are asked.
    A page that asks for a purchase, a plan change or an API key: close it and **STOP**.
12. **Only if your plan is the older SuperGrok:** the choice "Use your SuperGrok" appears only in Grok's own window.

    ```
    & $grok
    ```

    If a card offers **Use your SuperGrok**, choose it. If the card offers only unifying or paying, choose nothing.
    **Type no question.** Leave with `/quit`. Report which choices the card showed, without personal details.
13. List the names Grok created (names only), then leave its settings:

    ```
    Get-ChildItem -Force -Name -LiteralPath $env:GROK_HOME
    Remove-Item Env:GROK_HOME
    Remove-Item Env:GROK_AGENT_HOST_RUNTIME_DIR
    Set-Location -LiteralPath $boardroom
    npm.cmd run --silent readiness -- --init --provider grok
    npm.cmd run --silent grok:parts
    ```

    Send the list. Expected at the end: `RESULT: ALREADY INITIALIZED.`, then again `RESULT: ALL UNPACKED PROGRAMS
    MATCH …`. Anything else means that Grok changed Boardroom's file or its own programs: **STOP**.

## Part 6. Look at Boardroom

14. **Your database is in the original folder of assignment 011B**, the one used for the first Claude question. The
    Codex question used the same file: the 012B start named it with `--db`. The 012B folder has no database, so never
    use its path. Close every running Boardroom (Ctrl+C in its window). Install first:

    ```
    npm.cmd ci
    npm.cmd run boardroom:install
    ```

    Then put the path of the 011B folder in the first line and paste the **whole block at once**. It makes the backup,
    compares it, and starts Boardroom only if every check passed:

    ```
    $old = "<the original 011B Boardroom folder>"
    $name = "boardroom-before-013A.sqlite"
    $db = "$old\data\boardroom.sqlite"
    $copy = "$old\data\$name"
    $ready = $false
    try {
      if (-not (Test-Path -LiteralPath $db -PathType Leaf)) { throw "the database is not in this folder" }
      foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished SQLite file exists: boardroom.sqlite$end" } }
      if (Test-Path -LiteralPath $copy) { throw "a backup with this name already exists" }
      try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "the database is in use or cannot be read" }
      $before = (Get-FileHash -Algorithm SHA256 -LiteralPath $db -ErrorAction Stop).Hash
      try { Copy-Item -LiteralPath $db -Destination $copy -ErrorAction Stop } catch { throw "the copy could not be made" }
      $saved = (Get-FileHash -Algorithm SHA256 -LiteralPath $copy -ErrorAction Stop).Hash
      $after = (Get-FileHash -Algorithm SHA256 -LiteralPath $db -ErrorAction Stop).Hash
      if (-not $before -or $before -ne $saved -or $before -ne $after) { throw "the backup is not identical to the database" }
      foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "the database was used during the backup" } }
      $ready = $true
    } catch { "STOP: $($_.Exception.Message). Boardroom was not started." }
    if ($ready) { "BACKUP OK $saved"; npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "$db" }
    ```

    Expected: `BACKUP OK` with a hash, then a launch link. After a line that begins with `STOP`, do not start Boardroom
    in another way and delete nothing: send the line. (A start with a wrong path would create a new, empty database.)
    The new version updates the original once; older versions cannot open it afterwards, the copy they can.
15. Open the link and press **Check readiness** for each provider. This starts none of them. Expected: Claude and
    Codex ready with **2 of 3 left** each (Codex also needs a window without `OPENAI_*` names) and your earlier
    answers still there. Grok: **Off**, six lines open: sign-in, model, approved executable, authorized calls, and
    "Attempt record" and "Earlier attempts" not checked. Send the text of any other open line. Ask nothing.

# Between the sessions

One small pull request enters the values Eric approves: the SHA-256 of `grok.exe`, the confirmed sign-in, the model
and the budget, plus any reviewed name from step 13. Nothing else.

# Session 2. The first live question (REPLACED by the 013B procedure, do not use)

1. Account page: Auto Top-up and on-demand off. Note the usage shown. Use Grok nowhere else until the end.
2. New window, steps 2 and 3 with the newly merged version, then step 14 again: the same 011B folder, with
   `$name = "boardroom-before-grok-question.sqlite"` in the second line. The same STOP rules apply.
3. Choose **Live**, **Ask**, **Grok**, press **Check readiness**. All lines must be fine. Otherwise **STOP**.
4. Paste this question, compare the text in the dialog, tick the approval, press **Send to Grok**:

   ```
   Reply with exactly two lines. On the first line write BOARDROOM GROK TEST. On the second line, write the number that results from multiplying 23 by 31. Do not include any other text.
   ```

   Expected answer:

   ```
   BOARDROOM GROK TEST
   713
   ```

5. Send the answer, or the complete message shown in its place with the word in brackets. **Do not send a second
   question** before the result was reviewed. Report from the account page only: did the usage move, is any charge shown?

# Authorization texts (proposals)

> **Folder (used).** I authorize creating Grok's dedicated Boardroom folder on my PC once, with fingerprint
> `ff4487b7356075ca`, if the preview is exactly as described. It is used up by one run, whatever the result.

> **Unpacking (used).** I authorize one run of `grok agent-host unpack` into that folder with the validly signed program
> whose SHA-256 is `A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3`. No sign-in and no question.

> **Sign-in.** I accept D8 for Grok as described in ADR-011, and Grok may keep its sign-in and its own files in its
> dedicated folder. I authorize one sign-in there with the same program, and, for an older SuperGrok plan, opening
> Grok once to choose "Use your SuperGrok". No question, API key, purchase, top-up or plan change.

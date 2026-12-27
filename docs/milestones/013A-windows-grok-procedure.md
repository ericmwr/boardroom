# Grok on Eric's PC: folder, unpacking, sign-in and first question

**Proposed procedure for review. Nothing here is authorized.** Session 1 has a part that only reads, then three
parts that each need Eric's authorization. Session 2 needs a later, small pull request.

**Rules**

- Use **Windows PowerShell**, opened normally (**not** "Run as administrator"), and always `npm.cmd`.
- At anything unexpected: **STOP**, change nothing, and send the message shown.
- Only Eric signs in. **Never** choose Unify, Upgrade, Buy, Top up or an API key. Close such a page.
- Never open, copy or send a file from the Grok folder, and send no picture of the sign-in.
- Do not update Grok, Codex or Claude Code: a new version needs a new review.
- Not repeated: S3, the work root, the Claude and Codex folders and sign-ins, the attempt suite.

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

   Expected from the second command: `Source fingerprint: 3f0b07b1725c0ffa`, only `grok` as provider, three lines
   that begin with `create`, and `RESULT: CAN BE INITIALIZED.`
7. Send the output of steps 4 to 6 and the newest `boardroom-readiness-….md` from `diagnostics-output`.
   **STOP** here unless the next parts are already authorized and everything was exactly as expected.

## Part 3. Create the Grok folder (only with authorization)

8. Run once, then confirm all three folders:

   ```
   npm.cmd run --silent readiness -- --init --provider grok --apply --confirm=3f0b07b1725c0ffa --work-root C:\BoardroomRuntime
   npm.cmd run --silent readiness -- --init --provider grok
   npm.cmd run --silent readiness -- --init --provider claude
   npm.cmd run --silent readiness -- --init --provider codex
   ```

   Expected: `RESULT: grok HOME CREATED AND CONFIRMED. No sign-in was made and no provider is authorized.`, then three
   times `RESULT: ALREADY INITIALIZED.` Otherwise **STOP**; do not repeat the first command and delete nothing.

## Part 4. Unpack Grok's programs there (only with authorization)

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
10. Compare the checksum list and count the files:

    ```
    $sums = @(Get-ChildItem -LiteralPath $env:GROK_AGENT_HOST_RUNTIME_DIR -Recurse -File -Filter SHA256SUMS)
    $sums.Count
    (Get-FileHash -Algorithm SHA256 -LiteralPath $sums[0].FullName).Hash
    (Get-ChildItem -LiteralPath $sums[0].DirectoryName -Recurse -File | Where-Object FullName -notlike "*\node-compile-cache\*").Count
    Get-ChildItem -Force -Name -LiteralPath $env:GROK_AGENT_HOST_RUNTIME_DIR
    ```

    Expected: `1`, then `0BBBB6B6693FCDAA8CFDC160B9EDC2B9BBEEA97AF08C6B06DA482DE00541C117`, then `671`, then one folder
    name. Send this. If something differs, **STOP**: the check in Boardroom must be adjusted before the sign-in.

## Part 5. Sign in (only with authorization and the D8 decision)

11. In the same window:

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
    ```

    Send the list. Expected at the end: `RESULT: ALREADY INITIALIZED.` Anything else means Grok changed
    Boardroom's file: **STOP**.

## Part 6. Look at Boardroom

14. With the path of the Boardroom folder used for the Codex question:

    ```
    $db = "<earlier folder>\data\boardroom.sqlite"
    $copy = "<earlier folder>\data\boardroom-before-013A.sqlite"
    if (Test-Path -LiteralPath $copy) { "STOP: a copy already exists" } else { Copy-Item -LiteralPath $db -Destination $copy -ErrorAction Stop }
    npm.cmd ci
    npm.cmd run boardroom:install
    npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "$db"
    ```

    The new version updates the original once; older versions cannot open it afterwards, the copy they can.
15. Open the link and press **Check readiness** for each provider. This starts none of them. Expected: Claude and
    Codex ready with **2 of 3 left** each (Codex also needs a window without `OPENAI_*` names) and your earlier
    answers still there. Grok: **Off**, six lines open: sign-in, model, approved executable, authorized calls, and
    "Attempt record" and "Earlier attempts" not checked. Send the text of any other open line. Ask nothing.

# Between the sessions

One small pull request enters the values Eric approves: the SHA-256 of `grok.exe`, the confirmed sign-in, the model
and the budget, plus any reviewed name from step 13. Nothing else.

# Session 2. The first live question

1. Account page: Auto Top-up and on-demand off. Note the usage shown. Use Grok nowhere else until the end.
2. New window, steps 2 and 3 with the newly merged version, a new copy of the database, start as in step 14.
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

> **Folder.** I authorize creating Grok's dedicated Boardroom folder on my PC once, with fingerprint
> `3f0b07b1725c0ffa`, if the preview is exactly as described. It is used up by one run, whatever the result.

> **Unpacking.** I authorize one run of `grok agent-host unpack` into that folder with the validly signed program
> whose SHA-256 is `A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3`. No sign-in and no question.

> **Sign-in.** I accept D8 for Grok as described in ADR-011, and Grok may keep its sign-in and its own files in its
> dedicated folder. I authorize one sign-in there with the same program, and, for an older SuperGrok plan, opening
> Grok once to choose "Use your SuperGrok". No question, API key, purchase, top-up or plan change.

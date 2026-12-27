# Codex on Eric's PC: folder, sign-in and first question

**Session 1 is done** ([evidence](../reviews/M0B-prep/012B-windows-codex-evidence-record.md)); session 2 is replaced by the
[012B procedure](012B-first-live-codex-procedure.md). Do not run this page again. Original text:

**Proposed procedure for review. Nothing here is authorized.** Session 1 has a part that only reads, then two
parts that each need Eric's authorization. Session 2 needs a later, small pull request.

**Rules**

- Use **Windows PowerShell**, opened normally (**not** "Run as administrator"), and always `npm.cmd`.
- At anything unexpected: **STOP**, change nothing, and send the message shown.
- Only Eric signs in. Never open, copy or send a file from the Codex folder, and send no picture of the sign-in.
- Do not update Codex or Claude Code before the first question: a new version needs a new review.
- Not repeated: S3, the work root, Claude's folder and sign-in, the attempt suite.

# Session 1

After the merge of 012A. Close Boardroom first.

## Part 1. A clean window

1. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`, extract it to a new, empty folder
   and go to the folder that contains `package.json`:

   ```
   Set-Location -LiteralPath "<that folder>"
   ```

2. See which names could change how Codex signs in or pays. This shows names only, never values:

   ```
   Get-ChildItem Env: | Where-Object Name -match '^(OPENAI|CODEX)' | Select-Object -ExpandProperty Name
   ```

   Expected: `OPENAI_API_KEY`, or nothing.
3. Remove each name shown, **in this window only**. For example:

   ```
   Remove-Item Env:OPENAI_API_KEY
   ```

   This does not touch your permanent settings. Other windows and projects keep the key, and closing this window
   undoes it. **Never** use `setx` or the Windows settings for this. Repeat step 2: it must now show nothing.

Keep using this window for all of session 1. Boardroom also has to be started from a window prepared like this.

## Part 2. Checks that only read

4. Look for settings outside the dedicated folder:

   ```
   Test-Path "HKLM:\SOFTWARE\Policies\OpenAI\Codex"
   Test-Path "HKCU:\SOFTWARE\Policies\OpenAI\Codex"
   Test-Path "$env:ProgramData\OpenAI\Codex"
   ```

   Expected: three times `False`.
5. Check the program. Nothing is started:

   ```
   $codex = "$env:APPDATA\npm\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe"
   (Get-FileHash -Algorithm SHA256 -LiteralPath $codex).Hash
   (Get-AuthenticodeSignature -LiteralPath $codex).Status
   (Get-AuthenticodeSignature -LiteralPath $codex).SignerCertificate.Subject
   ```

   Expected: `1CED3037C27AB68BD7E53E7EF5801293FEA743EC7474B6318D2788C8D0BBF9A2`, then `Valid`, then a line with
   `OpenAI OpCo, LLC`. If the file is not found, **STOP**.
6. Let Boardroom look at it, and preview the folder:

   ```
   npm.cmd run --silent readiness -- --work-root C:\BoardroomRuntime
   npm.cmd run --silent readiness -- --init --provider codex
   ```

   Expected from the second command: `Source fingerprint: e17f7037656b3ca0`, only `codex` as provider, three lines that begin
   with `create` (the folder and its two files), and `RESULT: CAN BE INITIALIZED.`
7. Send the output of steps 4 to 6 and the newest `boardroom-readiness-….md` from `diagnostics-output`.
   **STOP** here unless parts 3 and 4 are already authorized and everything was exactly as expected.

## Part 3. Create the Codex folder (only with authorization)

8. Run once:

   ```
   npm.cmd run --silent readiness -- --init --provider codex --apply --confirm=e17f7037656b3ca0 --work-root C:\BoardroomRuntime
   ```

   Expected last line: `RESULT: codex HOME CREATED AND CONFIRMED. No sign-in was made and no provider is authorized.`
9. Confirm both folders:

   ```
   npm.cmd run --silent readiness -- --init --provider codex
   npm.cmd run --silent readiness -- --init --provider claude
   ```

   Expected twice: `RESULT: ALREADY INITIALIZED.` Otherwise **STOP**; do not repeat step 8 and do not delete anything.

## Part 4. Sign in (only with authorization and the D8 decision)

First look at your ChatGPT account: no extra credits, and no automatic top-up.

10. In the **same window**:

    ```
    $boardroom = (Get-Location).Path
    $env:CODEX_HOME = "$env:LOCALAPPDATA\Boardroom\providers\codex"
    Set-Location -LiteralPath $env:SystemRoot
    & $codex login
    ```

    A browser page opens. Choose **your ChatGPT account**, never an API key or organization billing.
    `$env:SystemRoot` is a folder in which a normal user cannot create files, so nothing is left in a work folder.
11. Ask Codex for the result:

    ```
    & $codex login status
    ```

    Expected: it says you are logged in **using ChatGPT**. Report only "correct" or "not correct".
12. List the names Codex created. This shows names only:

    ```
    Get-ChildItem -Force -Name -LiteralPath $env:CODEX_HOME
    if (Test-Path "$env:CODEX_HOME\skills") { Get-ChildItem -Force -Name -LiteralPath "$env:CODEX_HOME\skills" }
    ```

    Send this list.
13. Leave the Codex settings and go back:

    ```
    Remove-Item Env:CODEX_HOME
    Set-Location -LiteralPath $boardroom
    npm.cmd run --silent readiness -- --init --provider codex
    ```

    Expected: `RESULT: ALREADY INITIALIZED.` Anything else means Codex changed Boardroom's file: **STOP**.

## Part 5. Look at Boardroom

14. Your earlier discussions are in the Boardroom folder you used before, in `data\boardroom.sqlite`. Copy that file
    somewhere safe first. Then, with the path of the original:

    ```
    npm.cmd ci
    npm.cmd run boardroom:install
    npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db "<earlier folder>\data\boardroom.sqlite"
    ```

    The new version updates this file once. An older Boardroom version cannot open it afterwards; the copy can.
15. Open the printed link and press **Check readiness** for Claude, then for Codex. This starts neither.
    Expected for Claude: ready, `2 of 3 left`, and your earlier answer is still there. Expected for Codex: **Off**, with
    exactly six lines open: sign-in, model, approved executable and authorized calls are blocked, and "Attempt
    record" and "Earlier attempts" are not checked yet. Send the text of any other open line. Do not ask a live question.

**To undo the sign-in:** `& $codex logout` in a window prepared as in steps 3 and 10. It starts Codex again and needs
the same care. Delete nothing in the folder.

# Between the sessions

One small pull request enters the values Eric approves: the program's SHA-256, the confirmed sign-in, the model and
the budget, plus any reviewed name from step 12. Nothing else.

# Session 2. The first live question

1. Look at the ChatGPT account again: no credits, no automatic top-up. Note the Codex usage shown. Use Codex nowhere else
   until the end of this session, so that the usage can be attributed.
2. Prepare a window as in part 1 with the newly merged version, then start Boardroom as in step 14.
3. Choose **Live**, **Ask**, **Codex**, and press **Check readiness**. All lines must be fine. Otherwise **STOP**.
4. Paste this question:

   ```
   Reply with exactly two lines. On the first line write BOARDROOM CODEX TEST. On the second line, write the number that results from multiplying 19 by 27. Do not include any other text.
   ```

5. Compare the text in the dialog, tick the approval and press **Send to Codex**. This uses one launch.
6. Expected answer:

   ```
   BOARDROOM CODEX TEST
   513
   ```

   Send the answer, or the complete message shown in its place with the word in brackets. **Do not send a second
   question** before the result was reviewed.
7. Report from the usage page only: did the Codex usage move, and is any charge or credit use shown?

# Authorization texts (proposals)

> **Folder.** I authorize creating Codex's dedicated Boardroom folder on my PC once, with fingerprint
> `e17f7037656b3ca0`, if the preview is exactly as described. It is used up by one run, whatever the result.

> **Sign-in.** I accept D8 for Codex as described in ADR-010, and Codex may keep its own sign-in in its dedicated
> folder. I authorize one sign-in of Codex there with the validly signed program whose SHA-256 is
> `1CED3037C27AB68BD7E53E7EF5801293FEA743EC7474B6318D2788C8D0BBF9A2`, using only `login` and `login status`. No
> question is sent and no API key is used. It is used up by one session, whatever the result.

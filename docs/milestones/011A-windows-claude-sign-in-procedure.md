# Sign in to Claude Code in Boardroom's dedicated folder

**Proposed procedure for review. Nothing here is authorized.** Steps 4 and 5 start the real Claude
Code program. They need Eric's authorization for one exact program identity. Where this fits:
[remaining Windows procedure](011A-remaining-windows-procedure.md).

**Rules**

- Only Eric signs in, in Claude Code's own window and in the browser page it opens.
- Never copy, open or send a file from the Claude folder, and never send a screenshot of the sign-in.
- Use **Windows PowerShell**, opened normally (**not** "Run as administrator"). Close Boardroom first.
- At anything unexpected: **STOP**, close the window, change nothing, and describe what happened.

## Part 1. Preparation (only reads)

1. In the Boardroom folder named by the assignment, run:

   ```
   npm.cmd run --silent readiness -- --init --provider claude
   ```

   Expected: `RESULT: ALREADY INITIALIZED.`
2. Look for settings that could override the dedicated folder:

   ```
   Test-Path "HKLM:\SOFTWARE\Policies\ClaudeCode"
   Test-Path "HKCU:\SOFTWARE\Policies\ClaudeCode"
   Test-Path "$env:ProgramFiles\ClaudeCode"
   Test-Path "$env:APPDATA\Anthropic"
   Get-ChildItem Env: | Where-Object Name -match '^(ANTHROPIC|CLAUDE)' | Select-Object -ExpandProperty Name
   ```

   Expected: four times `False`, then nothing. The last command shows names only, never values.
3. Check the program. Nothing is started:

   ```
   $claude = "$env:APPDATA\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"
   (Get-FileHash -Algorithm SHA256 -LiteralPath $claude).Hash
   (Get-AuthenticodeSignature -LiteralPath $claude).Status
   ```

   Expected: exactly the SHA-256 named in the authorization, and `Valid`. **STOP** if it differs:
   Claude Code was probably updated, and the new version needs its own review.

## Part 2. Sign-in (only with authorization)

4. In the **same window**:

   ```
   $env:CLAUDE_CONFIG_DIR = "$env:LOCALAPPDATA\Boardroom\providers\claude"
   $env:DISABLE_AUTOUPDATER = "1"
   Set-Location -LiteralPath $env:SystemRoot
   & $claude auth login
   ```

   The two variables exist only in this window. `Set-Location` picks a folder in which a normal user
   cannot create files, so nothing can be left in a work folder. A browser page opens: choose the
   **Claude subscription** account, never "Console" or an API key.
5. Ask Claude Code itself for the result:

   ```
   & $claude auth status
   ```

   Read it on screen and **do not send it** (it can contain your e-mail address). Check three things:
   it says you are logged in, `authMethod` is `claude.ai`, and, if shown, `configDirectory` is the
   folder from step 4. Report only "all three correct" or which one is not.
6. Close the window. This also removes both variables.

## Part 3. Afterwards (only reads)

7. Repeat step 1. Expected again: `ALREADY INITIALIZED`. If it says that something changed, **STOP**:
   Claude Code altered Boardroom's settings, and this needs a decision.
8. Start Boardroom with `npm.cmd run boardroom -- --work-root C:\BoardroomRuntime`, press
   **Check readiness** and send the text of the lines "Private Claude folder" and
   "Claude settings unchanged". Boardroom does not start Claude for this.

## Answers for the review

| Question | Answer | Basis |
|---|---|---|
| How is Claude started in the dedicated environment? | Full path of the verified program, with `CLAUDE_CONFIG_DIR` set in one window | Documented |
| How does it sign in? | `claude auth login`: Claude Code's own browser sign-in | Documented |
| How does Boardroom know the sign-in state? | It does not look. Eric confirms it; later Claude Code's own error "sign-in needed" is shown. Boardroom running `claude auth status` itself would be another provider start and is not built | Design |
| Which files may Claude create? | In the dedicated folder: `.claude.json`, `.credentials.json`, `history.jsonl`, `projects`, `sessions`, `plugins`, `cache`, `backups`, `todos` and similar state entries (exact list: `src/live/home-config.ts`) | Documented; the real set is **not yet observed** |
| How are they told apart from unauthorized changes? | By name only. Known Claude files are accepted and never opened. `CLAUDE.md`, `agents`, `hooks`, `commands`, `settings.local.json` and other configuration block. Unknown names block. Boardroom's two files must be unchanged byte for byte | Tested in the cloud |
| Does a question with the subscription keep the isolation? | Expected from the documentation: `CLAUDE_CONFIG_DIR` moves settings, history and plugins, and `--safe-mode` leaves the sign-in alone. **Not verified** until the first authorized call | Documented, not observed |

**Limitation:** a known Claude file could itself contain configuration (for example a connector inside
`.claude.json`). Boardroom does not open it, so it cannot see that. The launch switches connectors off
separately.

**If a name is unknown after the sign-in**, live mode stays off. That is intended: send only the message,
and the name list is extended in a reviewed change.

**To undo:** the sign-in can be ended with `& $claude auth logout` in a window prepared as in step 4. This
starts the program again and needs the same care. Do not delete files in the folder.

## Authorization text (proposal)

> I authorize one sign-in of Claude Code in Boardroom's dedicated folder on my PC, with the validly signed
> program whose SHA-256 is `<full value, or: the value step 3 shows, beginning with 345996b4bdbae21d>`, using only `auth login` and `auth status`. No question is sent and no API key is
> used. It is used up by one session, whatever the result.

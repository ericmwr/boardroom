# 016D-1B: Windows procedures 2B, 2C and 3, final

**Status: proposed, none is authorized.** They replace parts B and C of [procedure 2](016D-1A-P2-verification.md) and [procedure 3](016D-1A-P3-one-question.md) of 016D-1A. Way back: [procedure 4](016D-1A-P4-recovery.md). Record: [016D-1B](016D-1B-second-claude-program-record.md).

Before use, `<merge commit>` is filled in after the merge. Source fingerprint: `db90731d2b8a8f7e`.

| Procedure | Starts Claude Code | Question | Launch | Needs |
|---|---|---|---:|---|
| 2B Sign-in works with both programs | 5 times, only version and sign-in state | no | 0 | Merge, Eric's authorization |
| 2C Boardroom accepts both programs | no | no | 0 | 2B passed, reviewed, Eric's authorization |
| 3 One ordinary question | once, through Boardroom | **one** | **1** (7 → 6) | 2C passed, reviewed, own authorization |

**Rules:** a new, normal **Windows PowerShell** window for each procedure, not "as administrator", closed afterwards. Boardroom and every Claude window are closed. Never open, copy or send a file from the Claude folder. At `STOP` or anything unexpected: do not repeat, change nothing, delete nothing, send the text shown. Leave out paths with your user name.

# Procedure 2B. Existing sign-in, both programs

It asks each program for its version and its sign-in state in Boardroom's real Claude folder, first the old, then the new, then the old again. It signs nobody in or out. A program may renew the sign-in by itself; that cannot be excluded, and step 5 shows whether the old program still works afterwards.

After every start it checks exit code, version or sign-in state, and the folder. The first difference ends it.

| Folder | Allowed | `STOP` |
|---|---|---|
| New names | only `.claude.json` as a plain file and `backups` as a plain folder: both appeared in the rehearsal, and Boardroom's rules knew them before | every other new name, a missing name, a link in their place |
| Boardroom's `settings.json` and `boardroom-home.json` | unchanged | any change |
| Sign-in file, `.claude.json` | may be written again; only size and time are read | – |

```powershell
& {
  $ErrorActionPreference = "Stop"
  $new = "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
  $old = "$env:APPDATA\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"
  $real = "$env:LOCALAPPDATA\Boardroom\providers\claude"
  function Fail($text) { throw "CHECK: $text" }
  # Starts one of two fixed commands. Settings below reach only this one process, never this window.
  function Ask-Program($program, $command, $folder, $expectedExit) {
    if (@("--version", "auth status") -cnotcontains $command) { Fail "this command is not allowed here" }
    $i = New-Object System.Diagnostics.ProcessStartInfo
    $i.FileName = $program; $i.Arguments = $command; $i.WorkingDirectory = $env:SystemRoot
    $i.UseShellExecute = $false; $i.CreateNoWindow = $true
    $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
    foreach ($n in @($i.EnvironmentVariables.Keys)) { if ($n -match '^(ANTHROPIC|CLAUDE)') { $i.EnvironmentVariables.Remove($n) } }
    $i.EnvironmentVariables["CLAUDE_CONFIG_DIR"] = $folder
    $i.EnvironmentVariables["DISABLE_AUTOUPDATER"] = "1"
    $i.EnvironmentVariables["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1"
    $p = [System.Diagnostics.Process]::Start($i)
    $p.StandardInput.Close()
    $answer = $p.StandardOutput.ReadToEndAsync(); $messages = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit(60000)) { $p.Kill(); Fail "'$command' did not end within 60 seconds" }
    if (-not $answer.Wait(5000) -or -not $messages.Wait(5000)) { Fail "'$command' left its output open" }
    if ($p.ExitCode -ne $expectedExit) { Fail "'$command' ended with code $($p.ExitCode), expected $expectedExit" }
    if ($messages.Result.Trim() -ne "") { Fail "'$command' wrote an extra message of $($messages.Result.Length) characters (not shown)" }
    $answer.Result.Trim()
  }
  function Check-Version($program, $version, $folder) {
    if ((Ask-Program $program "--version" $folder 0) -cnotmatch ('^' + [regex]::Escape($version) + '( \(Claude Code\))?$')) { Fail "the program does not report version $version" }
    "   version $version confirmed"
  }
  function Check-SignIn($program, $folder, $signedIn) {
    if ($signedIn) { $exit = 0; $method = "claude.ai" } else { $exit = 1; $method = "none" }
    $text = Ask-Program $program "auth status" $folder $exit
    $j = $null
    try { $j = $text | ConvertFrom-Json } catch { }
    if (-not $text.StartsWith("{") -or $j -isnot [System.Management.Automation.PSCustomObject]) { Fail "the sign-in state is not valid JSON ($(@($text -split '\n').Count) lines, not shown)" }
    foreach ($n in "loggedIn", "authMethod", "apiProvider", "configDirectory") { if ($null -eq $j.PSObject.Properties[$n]) { Fail "the sign-in state has no field $n" } }
    if ($j.loggedIn -isnot [bool] -or $j.loggedIn -ne $signedIn) { Fail "signed in is not $signedIn" }
    if ($j.authMethod -cne $method) { Fail "the sign-in method is not '$method'" }
    if ($j.apiProvider -cne "firstParty") { Fail "the connection does not go to Anthropic directly" }
    if ($null -ne $j.PSObject.Properties["apiKeySource"]) { Fail "an API key is reported" }
    if ($j.configDirectory -isnot [string] -or $j.configDirectory.Replace("/", "\").TrimEnd("\") -ine $folder) { Fail "the program uses another folder than intended" }
    "   signed in: $signedIn, method: $method, no API key, intended folder"
  }
  function Names($folder) { @(Get-ChildItem -LiteralPath $folder -Force | ForEach-Object { $_.Name } | Sort-Object) }
  function Own-Files { (Get-FileHash -LiteralPath "$real\settings.json", "$real\boardroom-home.json").Hash -join "|" }
  # The two names seen in the rehearsal. Boardroom's rules already know them; here their type is checked too.
  $known = @{ ".claude.json" = "file"; "backups" = "folder" }
  function Kind($name) {
    $e = Get-Item -LiteralPath "$real\$name" -Force
    if ($e.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { return "link" }
    if ($e.PSIsContainer) { "folder" } else { "file" }
  }
  function Written($name) {
    if (@(Names $real) -cnotcontains $name) { return "absent" }
    $e = Get-Item -LiteralPath "$real\$name" -Force; "$($e.Length) $($e.LastWriteTimeUtc.Ticks)"
  }
  function After {
    $now = Names $real
    $gone = @($names | Where-Object { $now -cnotcontains $_ })
    if ($gone.Count -gt 0) { Fail "missing names in the folder: $($gone -join ', ')" }
    $extra = @($now | Where-Object { $names -cnotcontains $_ })
    $strange = @($extra | Where-Object { @($known.Keys) -cnotcontains $_ })
    if ($strange.Count -gt 0) { Fail "new names in the folder: $($strange -join ', ')" }
    foreach ($n in $known.Keys) { if ($now -ccontains $n -and (Kind $n) -ne $known[$n]) { Fail "$n is not a plain $($known[$n])" } }
    if ((Own-Files) -cne $before) { Fail "Boardroom's own files changed" }
    "   Boardroom's files unchanged; new known names: " + $(if ($extra.Count -gt 0) { $extra -join ", " } else { "none" })
    "   written since the start: sign-in file " + ((Written ".credentials.json") -cne $signIn) + ", .claude.json " + ((Written ".claude.json") -cne $state)
  }
  try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $old).Hash -ne "345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298") { Fail "the installed program is not 2.1.322" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $new).Hash -ne "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454") { Fail "the staged program is not 2.1.358" }
    if (Test-Path -LiteralPath "$env:APPDATA\Anthropic") { Fail "an outside Anthropic profile exists" }
    $names = Names $real; $before = Own-Files; $signIn = Written ".credentials.json"; $state = Written ".claude.json"
    if ($signIn -eq "absent") { Fail "the sign-in file is not in the folder" }
    "0. before; known names present: " + (@($known.Keys | Where-Object { $names -ccontains $_ } | Sort-Object) -join ", "); After
    "1. old program, version"; Check-Version $old "2.1.322" $real; After
    "2. old program, sign-in"; Check-SignIn $old $real $true; After
    "3. new program, version"; Check-Version $new "2.1.358" $real; After
    "4. new program, sign-in"; Check-SignIn $new $real $true; After
    "5. old program again, sign-in"; Check-SignIn $old $real $true; After
    "BOTH PROGRAMS PASSED. No question was sent."
  } catch {
    if ("$($_.Exception.Message)".StartsWith("CHECK: ")) { "STOP: " + $_.Exception.Message.Substring(7) }
    else { "STOP: unexpected error in line $($_.InvocationInfo.ScriptLineNumber), type $($_.Exception.GetType().Name) (text not shown)" }
  }
}
```

**Right result:** steps 0 to 5 and `BOTH PROGRAMS PASSED. No question was sent.` "True" after "written since the start" is no error. The answers of the programs are never shown, because they contain the e-mail address.

Send the output. **STOP.**

# Procedure 2C. Boardroom accepts both programs

Uses a **separate, empty database**. Your real discussions are not opened and your real database is not updated. Claude Code is not started: Boardroom only reads the files. Launches used are read from the attempt record.

**1. Prepare.** Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` in the browser and leave the ZIP in Downloads. Paste the whole block:

```powershell
& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $commit = "<merge commit>"
  $zip = "$env:USERPROFILE\Downloads\boardroom-$commit.zip"
  $folder = "$env:USERPROFILE\Boardroom-016D1B"
  try {
    if ($commit -notmatch '^[0-9a-f]{40}$') { throw "the merge commit is not filled in" }
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf)) { throw "the ZIP file is not in the Downloads folder" }
    if (Test-Path -LiteralPath $folder) { throw "the folder Boardroom-016D1B already exists" }
    Expand-Archive -LiteralPath $zip -DestinationPath $folder
    Set-Location -LiteralPath "$folder\boardroom-$commit"
    $source = node -e "import('./tools/diagnostics/source-info.ts').then(m => console.log(m.sourceFingerprint(process.cwd()).fingerprint))"
    if ($LASTEXITCODE -ne 0 -or "$source".Trim() -ne "db90731d2b8a8f7e") { throw "this is not the reviewed source version" }
    npm.cmd run boardroom:install
    if ($LASTEXITCODE -ne 0) { throw "the browser part could not be prepared" }
    "PREPARED. Fingerprint db90731d2b8a8f7e. Boardroom has not been started."
  } catch { "STOP: $($_.Exception.Message). Boardroom was not started." }
}
```

**2. Old program.** In the same window, both lines. The first one removes settings in this window only:

```powershell
Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite
```

Open the link and press **Check readiness** for Claude. Close with Ctrl+C.

**3. New program:**

```powershell
npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite --claude-program "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
```

Again **Check readiness** for Claude, then Ctrl+C.

| Expected | Step 2 | Step 3 |
|---|---|---|
| Line "Claude Code program" | `... identical to the approved version 2.1.322.0.` | `... identical to the approved version 2.1.358.0, named with --claude-program.` |
| All other lines for Claude | fine | fine |
| Launches | 7 of 13 left | 7 of 13 left |

Send both lines and both numbers. **Ask no question. STOP.** Keep the folder `Boardroom-016D1B` for procedure 3.

# Procedure 3. One ordinary question with the new program

**Uses exactly one Claude launch, whatever the result (7 → 6).** Everything except the program is as before: `claude-sonnet-4-6`, 120 seconds, no tools.

**Known and accepted risk (Review 083):** the new program answers for the first time here. If it leaves a name that Boardroom does not know, the answer may be withheld, the launch is used, and Claude is blocked for **both** programs until the name was reviewed. Codex and Grok are not affected.

1. Note the usage page of the Claude account: plan use, and extra usage **off**. Otherwise STOP.
2. New window. Go to the prepared folder and start:

   ```powershell
   Set-Location -LiteralPath "$env:USERPROFILE\Boardroom-016D1B\boardroom-<merge commit>"
   Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
   npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite --claude-program "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
   ```
3. Create a channel, choose **Live**, **Ask**, **Claude**, press **Check readiness**. It must show version **2.1.358.0**, model `claude-sonnet-4-6` and **7 of 13 left**. Otherwise STOP.
4. Paste:

   ```
   Name two advantages and one disadvantage of writing meeting notes by hand. Use general knowledge only, at most 80 words.
   ```
5. Compare the exact text in the dialog, approve, send **once**. Never repeat, whatever happens.
6. Press **Check readiness** once more. It starts nothing and shows whether the folder is still accepted: **6 of 13 left**.
7. Ctrl+C. Start **without** `--claude-program` (procedure 2C, step 2, last line), press **Check readiness**: 2.1.322.0 must still be accepted, **6 of 13 left**. Do this also if step 6 found a problem. Ctrl+C, close the window.
8. Look at the usage page again.

| # | Passed means |
|---|---|
| 1 | One answer, accepted by Boardroom, with the reported model `claude-sonnet-4-6` |
| 2 | Technical details: processes ended, inside the job, no finding |
| 3 | Exactly one launch used |
| 4 | Both readiness checks afterwards are fine |
| 5 | No extra charge visible |

Send the answer or the message in its place, the technical details, the lines of steps 6 and 7, and one sentence about the usage page. **STOP.** Afterwards start Boardroom as usual, without the option. X1 is a separate decision.

# If it fails

| Seen | Next |
|---|---|
| 2B: `STOP` in steps 0 to 2 | Nothing of the new program was started. Send the text |
| 2B: `STOP` in step 3 or 4 | The old program was not asked again. Send the text; the review decides |
| 2B: `STOP` in step 5, sign-in | [Procedure 4, R-4](016D-1A-P4-recovery.md) |
| New or missing names, changed settings | [Procedure 4, R-3](016D-1A-P4-recovery.md). Boardroom may refuse both programs |
| 2C: old accepted, new refused | Nothing is lost: start without the option |
| 3: answer withheld | A result too: the word in brackets says why. No second try. Way back R-1 |

# Authorization texts (proposals)

> **2B:** I authorize `--version` and `auth status` with the installed Claude Code 2.1.322 and the staged 2.1.358 (SHA-256 `3aa9da63…5454`) in Boardroom's Claude folder, five starts by procedure 2B of 016D-1B. No sign-in, no question, no launch.

> **2C:** I authorize two readiness checks in Boardroom by procedure 2C of 016D-1B with fingerprint `db90731d2b8a8f7e` and a separate database. No question, no launch.

> **3:** I authorize one ordinary live question to Claude by procedure 3 of 016D-1B, with Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), model `claude-sonnet-4-6`, fingerprint `db90731d2b8a8f7e`. It uses one of the seven launches left, whatever the result.

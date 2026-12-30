# Procedure 2: Verify the new program beside the old one

**Status: part A passed on Eric's PC on 2026-12-30 ([evidence](../reviews/016D-1A-windows-staging-evidence-record.md)) and is used. Parts B and C are replaced, see below.** The rest is the text as reviewed. **Starts Claude Code only for its version and its sign-in state. Sends no question, uses no launch.** Part of [016D-1A](016D-1A-claude-code-upgrade-record.md), corrected after Architect Review 082. Needs a passed [procedure 1](016D-1A-P1-staging.md).

**Rules for all four procedures:** a normal **Windows PowerShell** window, not "as administrator". Boardroom and every Claude window are closed. Never open, copy or send a file from the Claude folder. At `STOP` or anything unexpected: change nothing, delete nothing, send the text shown. Reports show no user name if you leave out paths.

The upgrade itself is only a choice: Boardroom is told to use the new file. The installed 2.1.322 stays.

| Part | When | What it answers | Risk for the real folder |
|---|---|---|---|
| A | Before the approval (016D-1B) | Does the new program start? Does it keep to the folder it is given? Does it leave Boardroom's settings alone? | None expected: own empty folder, no sign-in; the real folder is compared after every start |
| B | After 016D-1B is merged | Does it see the existing sign-in? Can the old one still use the folder afterwards? | Small, see "If it fails" |
| C | Right after B | Does Boardroom accept both programs? | None |

## What parts A and B check

Both blocks can start only two commands: `--version` and `auth status`. No question is part of this procedure. A question belongs only to Boardroom's own approved launch, with its counting and containment ([procedure 3](016D-1A-P3-one-question.md)).

After **each** start the block checks the exit code, the exact version or the sign-in state, and the folder. The first difference ends it with `STOP`; nothing further is started.

| Checked | Part A | Part B |
|---|---|---|
| Exit code of `auth status` | 1 (nobody signed in) | 0 (signed in) |
| Sign-in, method | not signed in, `none` | signed in, `claude.ai` (the subscription) |
| Connection, API key | Anthropic directly, no key reported | the same |
| Folder the program reports | the rehearsal folder | Boardroom's Claude folder |
| Folder afterwards | settings copy unchanged, **real folder unchanged** | no new name, no missing name, Boardroom's two files unchanged |

The answer of the program itself is never shown, because it contains the e-mail address and account numbers. Settings for the program reach only the started program, not your window.

**What this cannot show:** files that Claude Code creates only while it answers a question (sessions, lock files, changes of its settings). They can appear for the first time in procedure 3. Section 7 of the [record](016D-1A-claude-code-upgrade-record.md#7-remaining-uncertainties) says what that would mean.

## Part A. Rehearsal in an empty folder without sign-in

It copies only Boardroom's own `settings.json` (it holds no sign-in) into a new test folder. Open a new window, paste the whole block, and close the window afterwards.

```powershell
& {
  $ErrorActionPreference = "Stop"
  $new = "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
  $test = "$env:LOCALAPPDATA\BoardroomPrograms\rehearsal"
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
  function Real-State { (@(Names $real) + (Get-FileHash -LiteralPath "$real\settings.json", "$real\boardroom-home.json").Hash) -join "|" }
  function After {
    if ((Get-FileHash -LiteralPath "$test\settings.json").Hash -ne $settings) { Fail "the program changed the copy of the settings" }
    if ((Real-State) -cne $before) { Fail "something changed in Boardroom's real Claude folder" }
    "   settings unchanged, real folder unchanged; names now: " + ((Names $test) -join ", ")
  }
  try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $new).Hash -ne "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454") { Fail "this is not the reviewed program" }
    if (Test-Path -LiteralPath $test) { Fail "the rehearsal folder already exists" }
    if (Test-Path -LiteralPath "$env:APPDATA\Anthropic") { Fail "an outside Anthropic profile exists" }
    $before = Real-State
    New-Item -ItemType Directory -Path $test | Out-Null
    Copy-Item -LiteralPath "$real\settings.json" -Destination "$test\settings.json"
    $settings = (Get-FileHash -LiteralPath "$real\settings.json").Hash
    "0. before"; After
    "1. version"; Check-Version $new "2.1.358" $test; After
    "2. sign-in state"; Check-SignIn $new $test $false; After
    "REHEARSAL PASSED. No question was sent."
  } catch {
    if ("$($_.Exception.Message)".StartsWith("CHECK: ")) { "STOP: " + $_.Exception.Message.Substring(7) }
    else { "STOP: unexpected error in line $($_.InvocationInfo.ScriptLineNumber), type $($_.Exception.GetType().Name) (text not shown)" }
  }
}
```

**Right result:** steps 0 to 2 and `REHEARSAL PASSED. No question was sent.` Names besides `settings.json` are allowed here; they decide whether 016D-1B must add one.

Send the output. The block runs only once, because it refuses an existing rehearsal folder: a repetition is decided first. **Stop here** until 016D-1B is reviewed and merged.

## Parts B and C

Replaced by the final procedures [2B and 2C of 016D-1B](016D-1B-windows-procedures.md).

## If it fails

| Seen | Meaning | Next |
|---|---|---|
| Part A: any `STOP` | The new program behaves differently from what was read | Do not run B. The review decides |
| `not valid JSON` | Possibly only long lines that the program breaks when it writes to a file; this could not be excluded by reading | Same. The check is not loosened on the spot |
| Part B: new names | Boardroom may now block both programs | Send the names. A reviewed change adds them, or not |
| Part B, step 5: old program no longer signed in | The new one renewed the sign-in in a form the old one cannot read | [Procedure 4, R-4](016D-1A-P4-recovery.md) |
| Part B: `STOP` in step 3 or 4 | The old program was not asked again | Start Boardroom without the option and press **Check readiness**; send the result |
| Part C: old accepted, new refused | Nothing is lost | Start without the option |

## Authorization texts (proposals)

> Part A: I authorize two starts of the staged Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`) by part A of procedure 2: `--version` and `auth status`, in an empty test folder without sign-in. No question, no launch.

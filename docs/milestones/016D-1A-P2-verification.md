# Procedure 2: Verify the new program beside the old one

**Status: proposed, not authorized. Starts Claude Code, sends no question, uses no launch.** Part of [016D-1A](016D-1A-claude-code-upgrade-record.md). Needs a passed [procedure 1](016D-1A-P1-staging.md). Never run on Windows yet.

**Rules for all four procedures:** a normal **Windows PowerShell** window, not "as administrator". Boardroom and every Claude window are closed. Never open, copy or send a file from the Claude folder. At `STOP` or anything unexpected: change nothing, delete nothing, send the text shown. Reports show no user name if you leave out paths.

The upgrade itself is only a choice: Boardroom is told to use the new file. The installed 2.1.322 stays.

| Part | When | What it answers | Risk for the real folder |
|---|---|---|---|
| A | Before the approval (016D-1B) | Does the new program start? Which files does it create? Does it leave Boardroom's settings alone? | None: own empty folder, no sign-in |
| B | After 016D-1B is merged | Does it see the existing sign-in? Can the old one still use the folder afterwards? | Small, see "If it fails" |
| C | Right after B | Does Boardroom accept both programs? | None |

## Part A. Rehearsal in an empty folder without sign-in

It copies only Boardroom's own `settings.json` (it holds no sign-in) into a new test folder.

```powershell
& {
  $ErrorActionPreference = "Stop"
  $root = "$env:LOCALAPPDATA\BoardroomPrograms"
  $new = "$root\claude-2.1.358\claude.exe"
  $test = "$root\rehearsal"
  $home1 = "$env:LOCALAPPDATA\Boardroom\providers\claude"
  try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $new).Hash -ne "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454") { throw "this is not the reviewed program" }
    if (Test-Path -LiteralPath $test) { throw "the rehearsal folder already exists" }
    if (Test-Path -LiteralPath "$env:APPDATA\Anthropic") { throw "an outside Anthropic profile exists" }
    Get-ChildItem Env: | Where-Object Name -match '^(ANTHROPIC|CLAUDE)' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
    New-Item -ItemType Directory -Path $test | Out-Null
    Copy-Item -LiteralPath "$home1\settings.json" -Destination "$test\settings.json"
    $before = (Get-FileHash -LiteralPath "$test\settings.json").Hash
    $env:CLAUDE_CONFIG_DIR = $test
    $env:DISABLE_AUTOUPDATER = "1"
    Set-Location -LiteralPath $env:SystemRoot

    "--- version"
    & $new --version
    "--- sign-in state (expected: not logged in)"
    $state = & $new auth status | Out-String
    $state
    if ($state -notmatch '"loggedIn":\s*false') { throw "it does not say clearly that nobody is signed in" }
    "--- start without sign-in (expected: a message that you are not logged in)"
    "Reply with OK." | & $new --print --output-format json --model claude-sonnet-4-6 --max-turns 1 --no-session-persistence
    "--- names in the rehearsal folder"
    Get-ChildItem -LiteralPath $test -Force | ForEach-Object { $_.Name }
    if ((Get-FileHash -LiteralPath "$test\settings.json").Hash -ne $before) { throw "the program changed the settings file" }
    "REHEARSAL ENDED. SETTINGS UNCHANGED."
  } catch { "STOP: $($_.Exception.Message)" }
  finally { Remove-Item Env:CLAUDE_CONFIG_DIR, Env:DISABLE_AUTOUPDATER -ErrorAction SilentlyContinue }
}
```

**Right result:** version `2.1.358`, `"loggedIn": false`, a message about signing in, a list of names, and the last line. Without a sign-in no question can reach Anthropic. **If an answer to the question appears, STOP and report it.**

Send the output. The names decide whether 016D-1B must add one. Leave out a line if it shows your user name. **Stop here** until 016D-1B is reviewed and merged.

## Part B. The real folder, both programs

Only after the merge of 016D-1B. This reads the sign-in state with each program's own command; it does not sign in and sends no question.

```powershell
& {
  $ErrorActionPreference = "Stop"
  $new = "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
  $old = "$env:APPDATA\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"
  $real = "$env:LOCALAPPDATA\Boardroom\providers\claude"
  function Names { @(Get-ChildItem -LiteralPath $real -Force | ForEach-Object { $_.Name } | Sort-Object) }
  function Own { (Get-FileHash -LiteralPath "$real\settings.json", "$real\boardroom-home.json").Hash -join " " }
  function State($program) {
    $s = & $program auth status | Out-String
    "  signed in: " + ($s -match '"loggedIn":\s*true') + ", subscription sign-in: " + ($s -match '"authMethod":\s*"claude\.ai"')
  }
  try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $old).Hash -ne "345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298") { throw "the installed program is not 2.1.322" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $new).Hash -ne "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454") { throw "the staged program is not 2.1.358" }
    Get-ChildItem Env: | Where-Object Name -match '^(ANTHROPIC|CLAUDE)' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
    $names = Names; $own = Own
    $env:CLAUDE_CONFIG_DIR = $real
    $env:DISABLE_AUTOUPDATER = "1"
    Set-Location -LiteralPath $env:SystemRoot
    "1. old program"; State $old
    "2. new program"; State $new
    if ((Own) -ne $own) { throw "Boardroom's own files in the folder changed" }
    "3. old program again"; State $old
    if ((Own) -ne $own) { throw "Boardroom's own files in the folder changed" }
    "New names: " + ((Names | Where-Object { $names -notcontains $_ }) -join ", ")
    "BOTH PROGRAMS READ THE FOLDER. BOARDROOM'S FILES UNCHANGED."
  } catch { "STOP: $($_.Exception.Message)" }
  finally { Remove-Item Env:CLAUDE_CONFIG_DIR, Env:DISABLE_AUTOUPDATER -ErrorAction SilentlyContinue }
}
```

**Right result:** three times `signed in: True, subscription sign-in: True`, nothing after `New names:`, and the last line. The block prints no e-mail address.

## Part C. Boardroom accepts both

Uses a **separate, empty database**, so your real discussions are not opened and not updated. The launches already used are read from the attempt record.

1. In the folder of the merged 016D-1B revision (prepared with `npm.cmd ci` and `npm.cmd run boardroom:install`), first the **old** program:

   ```powershell
   Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
   npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite
   ```

   Open the link, press **Check readiness** for Claude, and read the line "Claude Code program". Expected: `... approved version 2.1.322.0.`, all lines fine, **7 of 13 left**. Close with Ctrl+C.
2. Then the **new** one:

   ```powershell
   npm.cmd run boardroom -- --work-root C:\BoardroomRuntime --db .\data\upgrade-check.sqlite --claude-program "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
   ```

   **Check readiness** again. Expected: `... approved version 2.1.358.0, named with --claude-program.`, all lines fine, **7 of 13 left**. Close with Ctrl+C.

Send both lines. **Ask no question.** STOP.

## If it fails

| Seen | Meaning | Next |
|---|---|---|
| Part A: settings changed, or a new name | The same would happen in the real folder | Do not run B. The review decides |
| Part B: a new name | Boardroom may now block both programs | Send the name. A reviewed change adds it, or not |
| Part B: old program no longer signed in | The new one renewed the sign-in in a form the old one cannot read | [Procedure 4, R-4](016D-1A-P4-recovery.md) |
| Part C: old accepted, new refused | Nothing is lost | Start without the option |

## Authorization texts (proposals)

> Part A: I authorize starts of the staged Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`) by part A of procedure 2: version, sign-in state and one start without sign-in, in an empty test folder. No question can be answered and no launch is used.

> Parts B and C: I authorize `auth status` with the installed 2.1.322 and the staged 2.1.358 in Boardroom's Claude folder, and two readiness checks in Boardroom with fingerprint `<of 016D-1B>`. No sign-in, no question, no launch.

# Procedure 4: Back to Claude Code 2.1.322

**Status: proposed.** R-1 and R-2 need no authorization: they only leave the new program unused. R-3 to R-5 do. Applies to the [final procedures of 016D-1B](016D-1B-windows-procedures.md). Part of [016D-1A](016D-1A-claude-code-upgrade-record.md).

**Rules for all four procedures:** a normal **Windows PowerShell** window, not "as administrator". Boardroom and every Claude window are closed. Never open, copy or send a file from the Claude folder. At `STOP` or anything unexpected: change nothing, delete nothing, send the text shown. Reports show no user name if you leave out paths.

**The installed 2.1.322 is never touched by procedures 1 to 3.** So the way back is normally the first row.

| # | Situation | What to do |
|---|---|---|
| R-1 | Anything is wrong with the new program | Close Boardroom. Start it **without** `--claude-program`. Press **Check readiness**: it must name 2.1.322.0. Done |
| R-2 | The new revision of Boardroom itself is the problem | Start the earlier Boardroom folder as before. Your real database was not used by procedures 2 and 3, so it still fits |
| R-3 | Boardroom says that the Claude folder has an unknown entry or changed settings | **Both programs are blocked on purpose.** Delete nothing. Send the message and the names from the block below. A reviewed change decides |
| R-4 | The old program is no longer signed in | Sign in again with the **old** program, only with the subscription: [sign-in procedure, part 2](011A-windows-claude-sign-in-procedure.md#part-2-sign-in-only-with-authorization). Then R-1 |
| R-5 | The installed 2.1.322 was changed after all, for example by another Claude window | See below |

## Check of the installed program (reads only)

```powershell
$old = "$env:APPDATA\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"
(Get-FileHash -Algorithm SHA256 -LiteralPath $old).Hash -eq "345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298"
(Get-AuthenticodeSignature -LiteralPath $old).Status
```

Expected: `True`, `Valid`.

## R-3: names in the Claude folder (reads names only)

```powershell
Get-ChildItem -LiteralPath "$env:LOCALAPPDATA\Boardroom\providers\claude" -Force | ForEach-Object { $_.Name }
```

It opens no file. Send the list.

## R-5: get the exact old version again

2.1.322 can also be placed in a folder of its own, without changing the installation:

```powershell
& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $root = "$env:LOCALAPPDATA\BoardroomPrograms"; $folder = "$root\claude-2.1.322"
  $package = "$root\anthropic-ai-claude-code-win32-x64-2.1.322.tgz"
  try {
    if (Test-Path -LiteralPath $folder) { throw "the folder already exists" }
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    npm.cmd pack "@anthropic-ai/claude-code-win32-x64@2.1.322" --ignore-scripts --registry=https://registry.npmjs.org/ --pack-destination "$root"
    if ($LASTEXITCODE -ne 0) { throw "the download failed" }
    if ((Get-FileHash -Algorithm SHA512 -LiteralPath $package).Hash -ne "3027f5dfbadb5bc37a3e3985d381c798a7dcfb2287bbcc3752ad32aa4223e6c9ebdca1c02f87adf87e5b31ed390e01668dd9d1a1721571a5e0e105e01cd530e0") { throw "the package is not the approved one" }
    & "$env:SystemRoot\System32\tar.exe" -xf "$package" -C "$folder" --strip-components 1
    if ($LASTEXITCODE -ne 0) { throw "unpacking failed" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath "$folder\claude.exe").Hash -ne "345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298") { throw "the program is not the approved one" }
    if ((Get-AuthenticodeSignature -LiteralPath "$folder\claude.exe").Status -ne "Valid") { throw "the signature is not valid" }
    "2.1.322 IS READY. Nothing was started."
  } catch { "STOP: $($_.Exception.Message)" }
}
```

Then start Boardroom with `--claude-program "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.322\claude.exe"`. The package was still available on 2026-12-30 with exactly these values.

## What the way back does not undo

- A launch that was used stays used.
- What the new program wrote into the Claude folder stays there. Never copy an older state of this folder or of the attempt record back.
- Codex, Grok, discussions and projects are not affected at any point.

The folder `BoardroomPrograms` can stay: without the option nothing reads it. Remove it by hand in Explorer only after the decision that the new program is not wanted.

## Evidence

Tested with simulated programs: LV-124 (back and forth), LV-125 (after a refused file), LV-127 (after a failed question), LV-128 (R-3 blocks both). R-4 and R-5 were not tried on Windows; the old package and its file were compared in the cloud.

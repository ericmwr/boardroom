# Procedure 1: Download and inspect Claude Code 2.1.358

**Status: passed on Eric's PC on 2026-12-30 ([evidence](../reviews/016D-1A-windows-staging-evidence-record.md)) and used.** The rest is the text as reviewed. ** Starts no provider, installs nothing, uses no launch.** Part of [016D-1A](016D-1A-claude-code-upgrade-record.md). Time: about 10 minutes, 170 MB download, 500 MB of space.

**Rules for all four procedures:** a normal **Windows PowerShell** window, not "as administrator". Boardroom and every Claude window are closed. Never open, copy or send a file from the Claude folder. At `STOP` or anything unexpected: change nothing, delete nothing, send the text shown. Reports show no user name if you leave out paths.

## 1. Download, unpack, compare

Paste the whole block. It creates one new folder, `BoardroomPrograms`, and does not touch the installed Claude Code.

```powershell
& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $root = "$env:LOCALAPPDATA\BoardroomPrograms"
  $folder = "$root\claude-2.1.358"
  $package = "$root\anthropic-ai-claude-code-win32-x64-2.1.358.tgz"
  $old = "$env:APPDATA\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"
  $oldHash = "345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298"
  $newHash = "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454"
  $packageHash = "6fdc92e6012741319b36cbb714885baa5810f60ed8a6573d542656b8e1d1d98e1673df7a899feef3edc113c5b62243c69f4fa2aa7697ffb810f8d65b2f738718"
  try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $old).Hash -ne $oldHash) { throw "the installed Claude Code is not the approved 2.1.322" }
    if (Test-Path -LiteralPath $root) { throw "the folder BoardroomPrograms already exists" }
    New-Item -ItemType Directory -Path $folder | Out-Null

    npm.cmd pack "@anthropic-ai/claude-code-win32-x64@2.1.358" --ignore-scripts --registry=https://registry.npmjs.org/ --pack-destination "$root"
    if ($LASTEXITCODE -ne 0) { throw "the download failed" }
    if ((Get-FileHash -Algorithm SHA512 -LiteralPath $package).Hash -ne $packageHash) { throw "the package is not the reviewed one" }

    & "$env:SystemRoot\System32\tar.exe" -xf "$package" -C "$folder" --strip-components 1
    if ($LASTEXITCODE -ne 0) { throw "unpacking failed" }

    $new = "$folder\claude.exe"
    $sign = Get-AuthenticodeSignature -LiteralPath $new
    "SHA-256:   " + (Get-FileHash -Algorithm SHA256 -LiteralPath $new).Hash
    "Size:      " + (Get-Item -LiteralPath $new).Length
    "Version:   " + (Get-Item -LiteralPath $new).VersionInfo.ProductVersion
    "Signature: " + $sign.Status
    "Publisher: " + $sign.SignerCertificate.Subject
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $new).Hash -ne $newHash) { throw "the program is not the reviewed one" }
    if ($sign.Status -ne "Valid" -or $sign.SignerCertificate.Subject -notmatch 'O="Anthropic, PBC"') { throw "the signature is not as expected" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $old).Hash -ne $oldHash) { throw "the installed Claude Code changed" }
    "STAGED AND VERIFIED: 2.1.358. INSTALLED PROGRAM UNCHANGED: 2.1.322. Nothing was started."
  } catch { "STOP: $($_.Exception.Message). Nothing was started." }
}
```

Expected before the last line: size `328540832`, version `2.1.358.0`, signature `Valid`, publisher with `O="Anthropic, PBC"`.

## 2. Ask Boardroom's own offline check

In the folder of the merged revision that contains `package.json`:

```powershell
npm.cmd run --silent readiness -- --exe "claude=$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
```

This reads the file and starts nothing. Expected in the line "Anthropic Claude Code": **`BLOCKED`**, `identity sha256 3aa9da6362ba934b`. Blocked is right: the file is not approved yet.

## 3. Send and stop

Send the lines of step 1 and the one line of step 2. Do **not** double-click the new file. Keep the folder.

**Undo:** the installed program was not changed. The folder `BoardroomPrograms` can simply stay; see [procedure 4](016D-1A-P4-recovery.md).

## Authorization text (proposal)

> I authorize one download and inspection of the official package `@anthropic-ai/claude-code-win32-x64@2.1.358` on my PC by procedure 1 of 016D-1A, into the folder `%LOCALAPPDATA%\BoardroomPrograms`. Nothing is installed or started.

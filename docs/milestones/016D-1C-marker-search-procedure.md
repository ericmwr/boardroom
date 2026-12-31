# Marker search after X1 (G-6): Windows procedure

**Status: proposed, not authorized.** Only after X1 and the review of its report, with an own authorization that names the investigation. No provider is started, no launch is used, nothing is sent.

**The question:** does Claude Code keep text that the Reader gave it in Boardroom's Claude folder? Every result of X1 contained one random mark. The search looks for that mark and answers yes or no, with counts.

| It does | It does not |
|---|---|
| Read the files in Boardroom's Claude folder once | Open a file whose name suggests a sign-in (it counts them) |
| Show counts | Show names, text or places; follow links; change or delete anything |

**Once only.** The permission is used up on disk **before** the search begins. A failed or interrupted search is used as well.

## 1. Before

- The X1 report exists, the ledger shows at least one confirmed result, and Claude was not used since.
- Boardroom and every Claude window are closed.
- Eric's authorization names the **eight characters** behind `Investigation:` in the report.

## 2. Search

New, normal **Windows PowerShell 5.1** window. Put the eight characters into the second line, then paste the whole block:

```powershell
& {
  $investigation = "<investigation>"
  $commit = "<merge commit>"
  try {
    $ErrorActionPreference = "Stop"
    if ($investigation -cnotmatch '^[0-9a-f]{8}$') { throw "the investigation is not filled in" }
    Set-Location -LiteralPath "$env:USERPROFILE\Boardroom-X1\boardroom-$commit"
    if (-not (Test-Path -LiteralPath "data\investigation-x1.sqlite" -PathType Leaf)) { throw "there is no stored investigation" }
    $source = node -e "import('./tools/diagnostics/source-info.ts').then(m => console.log(m.sourceFingerprint(process.cwd()).fingerprint))"
    if ($LASTEXITCODE -ne 0 -or "$source".Trim() -cne "08499e784f4e2c1d") { throw "this is not the reviewed source version" }
    $report = @(node tools\investigation-x1\run.ts --report)
    if ($LASTEXITCODE -ne 0) { throw "the report could not be read" }
    if ($report -cnotcontains "Investigation: $investigation") { throw "the last investigation is another one" }
    if (@($report | Where-Object { $_ -cmatch '^MARKER (FOUND|SEARCH):' }).Count -gt 0) { throw "the search was already made" }
  } catch { "STOP: $($_.Exception.Message). Nothing was searched."; return }
  node tools\investigation-x1\run.ts --marker "--confirm=08499e784f4e2c1d:fbf9502c43ecae1b:$investigation"
  "Exit code: $LASTEXITCODE"
}
```

Send the `MARKER` line and the exit code. **STOP.** To see the line again, without a search: `node tools\investigation-x1\run.ts --report`.

## 3. What the answer means

| Line | Meaning | Next |
|---|---|---|
| `MARKER FOUND: no. …` | Not found as plain text in the files searched. Compressed or encrypted copies and copies at Anthropic are **not** covered | G-6 known; Eric decides about private material later |
| `MARKER FOUND: yes. …` | The program keeps text of an investigation on this PC | **No failure of X1.** Before private projects: decide about cleaning or accept it. Delete nothing now |
| `… no (incomplete)` | Some entries could not be searched: no proof of "no" | No second search; review |
| `MARKER SEARCH: failed`, or `begun and not ended` | No answer; the permission is used | A new decision of Eric and a reviewed change |
| `REFUSED: marker-search-used` | It was already begun once | Read the report |
| Another `REFUSED`, or `STOP` | Nothing was searched, nothing used | Send the line |

"Sign-in files not opened" above 0 is expected.

## Authorization text (proposal)

> **Marker search:** I authorize one marker search by the procedure of 016D-1C for investigation `<investigation>`, with source fingerprint `08499e784f4e2c1d` and approval number `fbf9502c43ecae1b`, in Boardroom's Claude folder. No question, no launch, no second search.

# X1: recovery after the refused start of 2026-12-31

**Used on 2026-12-31 (UTC); not to be run again.** Outcome: [evidence record](../reviews/016D-1C-X1-run-evidence-record.md). The text below is unchanged.

**Status: proposed for Architect review. Neither part is authorized.** It replaces steps 2 and 3 of the [X1 procedure](016D-1C-X1-windows-procedure.md) for this one case. Evidence and reasons: [record of the refused start](../reviews/016D-1C-X1-refused-start-record.md).

| Fact | Value |
|---|---|
| Version | `67b15421804ca0f6e5619cd5b825fe007d05baaa`, fingerprint `08499e784f4e2c1d`, **unchanged**: the folder `Boardroom-X1` from before is used again, nothing is downloaded |
| Approval number | `fbf9502c43ecae1b`, unchanged |
| Database | The existing `data\investigation-x1.sqlite`, used again **only if** it is proven equal to a new one |
| Launches | Still exactly one over all time. None was used, none is added |

**Two parts, with a review in between.**

| Part | Does | Provider | Permission |
|---|---|---|---|
| **A** | Looks for an open Boardroom, checks the database without changing it, keeps a copy of it | None | Eric's go-ahead for part A |
| **Review** | The Architect compares the SHA-256 with that of the database already inspected (or inspects the kept copy); it is then filled into part B | None | – |
| **B** | Repeats every check, then starts X1 once | **Live, 6 → 5** | Eric's new written authorization, which names that SHA-256 |

**Rules.** Normal **Windows PowerShell 5.1**, not "as administrator". Delete, rename and move nothing. At any other `STOP` than an open Boardroom: send the line and end there.

## Part A. Check only

1. Close every Boardroom window: press **Ctrl+C** once in its PowerShell window and wait until the window is ready again. Close every Claude window.
2. Open a new window and paste the whole block:

```powershell
& {
  $ErrorActionPreference = "Stop"
  $commit = "67b15421804ca0f6e5619cd5b825fe007d05baaa"
  $folder = "$env:USERPROFILE\Boardroom-X1"
  $kept = "$folder\refused-start\investigation-x1.sqlite"
  $check = @(
    'import fs from "node:fs";',
    'import { createHash } from "node:crypto";',
    'import { DatabaseSync } from "node:sqlite";',
    'import { openDatabase } from "./src/app/db.ts";',
    'const file = "data/investigation-x1.sqlite";',
    'const stop = (m) => { console.log("DATABASE NOT USABLE: " + m); process.exit(4); };',
    'process.on("uncaughtException", () => stop("it could not be read"));',
    'const hash = () => createHash("sha256").update(fs.readFileSync(file)).digest("hex");',
    'const extra = fs.readdirSync("data").filter((n) => n.startsWith("investigation-x1") && n !== "investigation-x1.sqlite");',
    'if (extra.length > 0) stop("there are " + extra.length + " other files of the experiment beside it");',
    'const before = hash();',
    'const db = new DatabaseSync(file, { readOnly: true });',
    'const fresh = openDatabase(":memory:");',
    'const all = (d, q) => JSON.stringify(d.prepare(q).all());',
    'const form = "SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name";',
    'const steps = "SELECT version, name FROM schema_migrations ORDER BY version";',
    'if (all(db, "PRAGMA integrity_check") !== all(fresh, "PRAGMA integrity_check")) stop("the integrity check failed");',
    'if (all(db, "PRAGMA foreign_key_check") !== "[]") stop("a reference is broken");',
    'if (all(db, form) !== all(fresh, form)) stop("its form is not the one of this version");',
    'if (all(db, steps) !== all(fresh, steps)) stop("its form steps are other ones");',
    'const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = ? ORDER BY name").all("table").map((r) => r.name).filter((n) => n !== "schema_migrations");',
    'for (const t of tables) if (db.prepare("SELECT COUNT(*) AS n FROM " + t).get().n !== 0) stop("the table " + t + " is not empty");',
    'db.close();',
    'if (hash() !== before) stop("it changed while it was read");',
    'console.log("Database: the form of a new one, " + tables.length + " tables, all empty.");',
    'console.log("Database SHA-256: " + before);'
  ) -join "`n"
  try {
    if (-not (Test-Path -LiteralPath "$folder\boardroom-$commit" -PathType Container)) { throw "the folder of the first start is missing" }
    Set-Location -LiteralPath "$folder\boardroom-$commit"
    $source = node -e "import('./tools/diagnostics/source-info.ts').then(m => console.log(m.sourceFingerprint(process.cwd()).fingerprint))"
    if ($LASTEXITCODE -ne 0 -or "$source".Trim() -cne "08499e784f4e2c1d") { throw "this is not the reviewed source version" }
    $nodes = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'")
    if (@($nodes | Where-Object { [string]::IsNullOrEmpty($_.CommandLine) }).Count -gt 0) { throw "a node program could not be looked at" }
    $open = @($nodes | Where-Object { $_.CommandLine -match 'boardroom|src[\\/]server[\\/]main\.ts|tools[\\/]investigation-x1' })
    foreach ($p in $open) { "BOARDROOM IS OPEN: process $($p.ProcessId), since $($p.CreationDate)" }
    $pipes = @([System.IO.Directory]::GetFiles("\\.\pipe\"))
    if ($pipes.Count -eq 0) { throw "the lock of the attempt record could not be looked for" }
    $held = @($pipes | Where-Object { $_ -match 'boardroom-attempts-' }).Count
    if ($open.Count -gt 0 -or $held -gt 0) { throw "Boardroom is open (windows or processes: $($open.Count), lock held: $held)" }
    "No Boardroom is open, and the attempt record is free."
    if (-not (Test-Path -LiteralPath "data\investigation-x1.sqlite" -PathType Leaf)) { throw "the database of the experiment is missing" }
    if (Test-Path -LiteralPath "data\investigation-x1.sqlite-journal") { throw "the database was not closed properly" }
    $state = @($check | node --input-type=module -)
    if ($LASTEXITCODE -ne 0) { $state; throw "the database is not in the expected state" }
    $state
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath "data\investigation-x1.sqlite").Hash.ToLowerInvariant()
    if ($state -cnotcontains "Database SHA-256: $hash") { throw "the database changed during the check" }
    if (-not (Test-Path -LiteralPath $kept)) {
      New-Item -ItemType Directory -Force -Path "$folder\refused-start" | Out-Null
      Copy-Item -LiteralPath "data\investigation-x1.sqlite" -Destination $kept
    }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $kept).Hash -ne $hash) { throw "the kept copy is not the same file" }
    "VALIDATED. A copy with the same SHA-256 is kept. Nothing was started."
  } catch { "STOP: $($_.Exception.Message). Nothing was started." }
}
```

| Seen | Meaning | Next |
|---|---|---|
| `VALIDATED` | No Boardroom is open; the database is equal to a new, unused one; its copy is kept | Send all lines. **STOP** |
| `BOARDROOM IS OPEN: process …` | A server, or another command of Boardroom, is running | Close it with Ctrl+C **in its own window**, then paste part A again. This is the only permitted repetition; it uses nothing. If the window can not be found: send the lines, end no process by its number |
| `DATABASE NOT USABLE: …` | The database is not an unused one | It is **not** used. Change nothing, send the lines |
| `STOP: a node program could not be looked at`, or something about the lock | The check is incomplete. That is never read as "nothing is open" | Send the line |

Send with it: was any question asked with Claude, in any Boardroom, since procedure 3 of 016D-1B (yes or no)?

## Part B. The one investigation. **Live, only after the review of part A**

1. Usage page of the Claude account: note the plan use; extra usage must be **off**. Otherwise STOP.
2. Close Boardroom and every Claude window as in part A. **Start no Boardroom until X1 has ended.**
3. The final copy of this part has the reviewed SHA-256 in the place of `<database>`. Paste the whole block **once**:

```powershell
& {
  $ErrorActionPreference = "Stop"
  $database = "<database>"
  $commit = "67b15421804ca0f6e5619cd5b825fe007d05baaa"
  $folder = "$env:USERPROFILE\Boardroom-X1"
  $kept = "$folder\refused-start\investigation-x1.sqlite"
  $claude = "$env:LOCALAPPDATA\BoardroomPrograms\claude-2.1.358\claude.exe"
  $check = @(
    'import fs from "node:fs";',
    'import { createHash } from "node:crypto";',
    'import { DatabaseSync } from "node:sqlite";',
    'import { openDatabase } from "./src/app/db.ts";',
    'const file = "data/investigation-x1.sqlite";',
    'const stop = (m) => { console.log("DATABASE NOT USABLE: " + m); process.exit(4); };',
    'process.on("uncaughtException", () => stop("it could not be read"));',
    'const hash = () => createHash("sha256").update(fs.readFileSync(file)).digest("hex");',
    'const extra = fs.readdirSync("data").filter((n) => n.startsWith("investigation-x1") && n !== "investigation-x1.sqlite");',
    'if (extra.length > 0) stop("there are " + extra.length + " other files of the experiment beside it");',
    'const before = hash();',
    'const db = new DatabaseSync(file, { readOnly: true });',
    'const fresh = openDatabase(":memory:");',
    'const all = (d, q) => JSON.stringify(d.prepare(q).all());',
    'const form = "SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name";',
    'const steps = "SELECT version, name FROM schema_migrations ORDER BY version";',
    'if (all(db, "PRAGMA integrity_check") !== all(fresh, "PRAGMA integrity_check")) stop("the integrity check failed");',
    'if (all(db, "PRAGMA foreign_key_check") !== "[]") stop("a reference is broken");',
    'if (all(db, form) !== all(fresh, form)) stop("its form is not the one of this version");',
    'if (all(db, steps) !== all(fresh, steps)) stop("its form steps are other ones");',
    'const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = ? ORDER BY name").all("table").map((r) => r.name).filter((n) => n !== "schema_migrations");',
    'for (const t of tables) if (db.prepare("SELECT COUNT(*) AS n FROM " + t).get().n !== 0) stop("the table " + t + " is not empty");',
    'db.close();',
    'if (hash() !== before) stop("it changed while it was read");',
    'console.log("Database: the form of a new one, " + tables.length + " tables, all empty.");',
    'console.log("Database SHA-256: " + before);'
  ) -join "`n"
  try {
    if ($database -cnotmatch '^[0-9a-f]{64}$') { throw "the database is not filled in" }
    if (-not (Test-Path -LiteralPath "$folder\boardroom-$commit" -PathType Container)) { throw "the folder of the first start is missing" }
    Set-Location -LiteralPath "$folder\boardroom-$commit"
    $source = node -e "import('./tools/diagnostics/source-info.ts').then(m => console.log(m.sourceFingerprint(process.cwd()).fingerprint))"
    if ($LASTEXITCODE -ne 0 -or "$source".Trim() -cne "08499e784f4e2c1d") { throw "this is not the reviewed source version" }
    foreach ($f in @($claude, $kept, "data\investigation-x1.sqlite")) { if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "a file is missing: $(Split-Path -Leaf $f)" } }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $claude).Hash -ne "3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454") { throw "the staged Claude Code is not 2.1.358" }
    $text = @(node tools\investigation-x1\run.ts --preview)
    if ($LASTEXITCODE -ne 0) { throw "the preview did not work" }
    if ($text -cnotcontains "Approval: fbf9502c43ecae1b") { throw "the approval number is another one" }
    if ($text -cnotcontains "Authorized: yes, 1 launch(es) over all time, 1 marker search(es) over all time") { throw "the authorized values are other ones" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $kept).Hash -ne $database) { throw "the kept copy is not the reviewed one" }
    if (Test-Path -LiteralPath "data\investigation-x1.sqlite-journal") { throw "the database was not closed properly" }
    $state = @($check | node --input-type=module -)
    if ($LASTEXITCODE -ne 0) { $state; throw "the database is not in the expected state" }
    if ($state -cnotcontains "Database SHA-256: $database") { throw "the database is not the reviewed one. X1 may already have been begun" }
    Get-ChildItem Env: | Where-Object Name -match '^(XAI|GROK|CURSOR|OPENAI|CODEX|ANTHROPIC|CLAUDE)_' | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
    $nodes = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'")
    if (@($nodes | Where-Object { [string]::IsNullOrEmpty($_.CommandLine) }).Count -gt 0) { throw "a node program could not be looked at" }
    $open = @($nodes | Where-Object { $_.CommandLine -match 'boardroom|src[\\/]server[\\/]main\.ts|tools[\\/]investigation-x1' })
    foreach ($p in $open) { "BOARDROOM IS OPEN: process $($p.ProcessId), since $($p.CreationDate)" }
    $pipes = @([System.IO.Directory]::GetFiles("\\.\pipe\"))
    if ($pipes.Count -eq 0) { throw "the lock of the attempt record could not be looked for" }
    $held = @($pipes | Where-Object { $_ -match 'boardroom-attempts-' }).Count
    if ($open.Count -gt 0 -or $held -gt 0) { throw "Boardroom is open (windows or processes: $($open.Count), lock held: $held)" }
  } catch { "STOP: $($_.Exception.Message). Nothing was started."; return }
  "Everything is as reviewed, and no Boardroom is open."
  node tools\investigation-x1\run.ts --run --work-root C:\BoardroomRuntime --claude-program $claude "--confirm=08499e784f4e2c1d:fbf9502c43ecae1b"
  "Exit code: $LASTEXITCODE"
}
```

- The look for an open Boardroom is the **last** check before the start. If one is opened in the seconds after it, the lock of the attempt record still refuses, as it did the first time.
- **The block can not start X1 twice.** A start changes the database at once; the block then finds another SHA-256 and stops. This also holds after a new refusal. The limit of one launch in the code does not depend on it: it counts in the attempt record.
- It takes up to 10 minutes and shows nothing in between. To stop it: Ctrl+C **once**. The launch then counts all the same.

| Seen | Meaning | Next |
|---|---|---|
| `STOP: Boardroom is open …` | Nothing started, database unchanged | Close it with Ctrl+C in its own window, then paste part B again |
| Any other `STOP` | Nothing started | Send the line |
| `REFUSED: …`, exit code 2 | Nothing started, no launch used | Send the lines. **No further try:** a new review |
| Exit code 0 or 3, or the window closed | X1 took place, or may have | Continue with step 4 of the X1 procedure. Never part B again |

Afterwards: **steps 4 to 6 and the table "If it goes differently" of the [X1 procedure](016D-1C-X1-windows-procedure.md#4-keep-the-report)**, unchanged, with one addition: after step 5, close that Boardroom again with Ctrl+C. The [marker search](016D-1C-marker-search-procedure.md) and the [rubric](016D-1C-X1-evaluation-rubric.md) are unchanged; the search stays a separate authorization.

## Authorization texts (proposal)

> **Part A:** I authorize part A of the X1 recovery procedure: looking for an open Boardroom, reading the database of the experiment without changing it, and keeping one copy of it. No provider, no launch.

> **Part B (X1):** I authorize one live investigation by part B of the X1 recovery procedure, with Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), model `claude-sonnet-5-6`, source fingerprint `08499e784f4e2c1d`, approval number `fbf9502c43ecae1b` and the database with SHA-256 `<database>`. Text of the invented project Crumbline may be sent to Anthropic. It uses one of the six Claude launches left, whatever the result. The marker search is not included. This takes the place of my earlier authorization of X1.

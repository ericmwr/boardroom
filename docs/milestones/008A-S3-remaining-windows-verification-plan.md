# S3: remaining Windows verification — operator plan

| Item | Value |
|---|---|
| For | Eric, on the Windows PC, only after a run assignment names the revision |
| Status | **Prepared in 008A (2026-12-22). Not executed. Approves nothing** |
| Replaces | The [005B.3E guide](005B.3E-S3.4-windows-verification-guide.md) as the operational procedure (the guide stays as reference: exit codes, the 20 historical `%TEMP%` names, interruption handling) |
| Size | One session, one window, two blocks to paste |

## 1. Authorizations needed first

| What | Who | State |
|---|---|---|
| Run assignment naming the exact revision and C1 (`test:all`) | Architect / Eric | Not given |
| D-7: one stage C run for fingerprint `57e8049434192135` | Eric | **Not given** ([text](005B.3A-S3-owner-decision-package.md#008a-d-7-and-d-8-for-fingerprint-57e8049434192135--copy-ready-not-approved)) |
| D-8 / E-2 (ii): one stage D run for the same fingerprint | Eric | **Not given** (same section) |
| Later: removal of the folder W24 keeps (section 5) | Eric, after Architect review of the run | Not requested yet |

**Recommendation:** give D-7 and D-8 together. Stage D itself refuses to
start unless the latest stage C run in the same folder was a complete
pass for the same code and programs, so a review stop between them adds
manual work but no protection. If the Architect prefers a stop there, paste
only the first two lines of block 2, send the evidence, and paste the
rest in the same window later.

## 2. Workspace and identities

- Windows PowerShell 5.1, opened normally (**not** as administrator).
  Node.js 24.
- A **new, empty** folder, for example `Documents\boardroom-008A`. Never
  reuse an earlier run folder.
- The ZIP of the revision the assignment names:
  `https://github.com/ericmwr/boardroom/archive/<full revision>.zip`

| Identity | Value |
|---|---|
| Source fingerprint | `57e8049434192135` (272 files) |
| Production helper | `9cf14beee3a2f4ba24f0b167bccf2a484c3b447371ab30df1fce701f07ffdc76` (17,408 bytes, unchanged) |
| Test-variant helper | `7c2778fb97b23969b454d6a88fcfeb58ad70d6262b34327fc87a2ee767f9f4a3` (19,968 bytes, unchanged) |
| Containment launcher | `85abf9ff63c85e26a24000ca05d5da261ecced9e2742c8a7dfa5d09fe4e30c09` (13,312 bytes, unchanged) |
| Native suite | 0.6.0, report schema 5, label `008A` |

You do not need to compare these by hand. Stage A checks the three
programs against their pinned values, and stages C and D refuse if the
fingerprint in the command is not the code in the folder. Any later
change to a covered file changes the fingerprint and lapses this plan's
commands and both authorization texts.

## 3. The run

Extract the ZIP, then go to the folder that contains `package.json`:

```
Set-Location -LiteralPath "$env:USERPROFILE\Documents\boardroom-008A\boardroom-<full revision>"
```

**Block 1: install, stage A, stage B, C1** (about 5 to 15 minutes; creates
no native fixture):

```
$c = '.\diagnostics-output\console'
$ok = (Test-Path .\package.json) -and (Test-Path .\tools\native-s3\run.ts) -and -not (Test-Path .\diagnostics-output)
if ($ok) { New-Item -ItemType Directory -Path $c | Out-Null } else { 'WRONG OR USED FOLDER - STOP' }
if ($ok) { npm.cmd ci --ignore-scripts --no-audit --no-fund *>&1 | Out-File -Encoding utf8 "$c\1-install.txt"; $x = $LASTEXITCODE; "install: exit $x"; $ok = $x -eq 0 }
if ($ok) { npm.cmd run native:s3 -- --stage A *>&1 | Out-File -Encoding utf8 "$c\2-stage-a.txt"; $x = $LASTEXITCODE; "stage A: exit $x"; $ok = $x -eq 0 }
if ($ok) { npm.cmd run native:s3 -- --stage B --confirm-read-only *>&1 | Out-File -Encoding utf8 "$c\3-stage-b.txt"; $x = $LASTEXITCODE; "stage B: exit $x"; $ok = $x -eq 0 }
if ($ok) { npm.cmd run test:all *>&1 | Out-File -Encoding utf8 "$c\4-test-all.txt"; $x = $LASTEXITCODE; "test:all: exit $x"; $ok = $x -eq 0 }
if ($ok) { 'BLOCK 1 PASSED' } else { 'STOP' }
```

Expected: four lines ending `exit 0`, then `BLOCK 1 PASSED`.

**Block 2: stages C and D** (same window, only after block 1 passed and
**only with D-7 and D-8 given in writing**):

```
if ($ok) { npm.cmd run native:s3 -- --stage C --confirm-native-run=57e8049434192135 --stage-c-private-creation-approved=57e8049434192135:7c2778fb97b23969 *>&1 | Out-File -Encoding utf8 "$c\5-stage-c.txt"; $x = $LASTEXITCODE; "stage C: exit $x"; $ok = $x -eq 0 }
if (-not $ok) { 'STOP' }
if ($ok) { npm.cmd run native:s3 -- --stage D --confirm-native-run=57e8049434192135 --e2ii-approved=57e8049434192135 *>&1 | Out-File -Encoding utf8 "$c\6-stage-d.txt"; $x = $LASTEXITCODE; "stage D: exit $x" }
$ok = $false
'STOP - send the evidence'
```

If the window closed in between, block 2 does nothing; report it instead
of repeating a stage.

| Stage | Native rows | Expected |
|---|---|---|
| A | W01 | exit 0 |
| B | W21 | exit 0, design R preflight PASS |
| C1 (`test:all`) | W20 | exit 0, `Overall: PASS`, 0 failed. Skips may differ from the cloud; report them |
| C | W22, W23, W27, W30 | exit 0 `PASS`, nothing left |
| D | W02, W03, W04, W06, W07, W09, W11, W16, W17 (optional), W05, W12, W13, W25, W26, W28, W29, then W24 last | **exit 6**: every row `PASS`; only W24's `w24b`, its case folder and the run folder are kept, all marked declared |
| E | W18, W19 | Only after section 5 |

Exit 6 is expected and is **not** a clean pass: it means Architect
review. Exit 0 is also possible; then the folder W24 waits for never
appeared, assertion `after-go E` reads `not-observed`, and the Architect
decides whether W24 needs another run. W24's assertions A to E count one
by one, only where the report says `observed`. The excluded assertions
(W11 no-user-entry, W12 exit-after-create) and rows W08, W10 and W14 are
simulation only and never native evidence.

**Send:** `report.md` and `report.json` of each folder in
`diagnostics-output\native-s3`, and the six console files. Read the
console files first: they can contain your user name in a path. Keep the
downloaded folder; section 5 needs it.

## 4. Stop conditions

Stop at any `STOP`, and in every case after stage D.

| Exit | Meaning | Do |
|---|---|---|
| 1 | A case failed or the suite could not do its part | Send the reports |
| 2 | Refused, nothing ran | Send the console file |
| 3 | Something undeclared was left, or a process end was not confirmed | Remove nothing. Send the reports |
| 4 | Blocked, for example Windows stopped a helper | Send the reports. Never turn off a protection |
| 5 | A blocking `br-s3-*` entry already exists | Remove nothing. Send the reports |
| 6 | Stage D only: declared preservation | Remove nothing. Send the reports |

Also stop if the PC restarts or the window closes during a stage. After
an interruption or an exit 1, 3 or 5, stage E may be run once to list what
is there; it only reads:
`npm.cmd run native:s3 -- --stage E *>&1 | Out-File -Encoding utf8 .\diagnostics-output\console\x-stage-e.txt`.

Never repeat a stage without a new instruction, never remove a folder to
make a stage start, and never use `icacls`, `takeown`, `rmdir /s`, File
Explorer or an administrator window on these folders.

## 5. The folder W24 keeps, and the final check

W24 ends the writer on purpose while its helper may still create `w24b`.
Nobody can then prove which process made the folder, so the suite keeps
it. Its descriptor is the private one (your account has full control), so
an ordinary removal is expected to work; that is a prediction.

1. The Architect reviews the stage D report.
2. Eric authorizes the removal in writing, naming the three folders from
   that report. The instruction then supplies the exact commands.
3. A read-only look first: the three names are the only `br-s3-*` run
   content, the identities still match the report, `w24b` is empty.
4. Three plain, non-recursive removals: `w24b`, its case folder, the run
   folder. If one is refused: stop. No permission or ownership change.
5. In the same downloaded folder, the final stage E:

```
npm.cmd run native:s3 -- --stage E *>&1 | Out-File -Encoding utf8 .\diagnostics-output\console\7-stage-e.txt
"exit $LASTEXITCODE"
```

Expected: W18 `PASS` (0 blocking, 20 acknowledged), W19 `PASS`, exit 0.
Do not run stage E before the removal after an exit 6: W18 would fail as
designed and W19 would be skipped. If stage D ended with exit 0, there is
nothing to remove; run the final stage E directly once the Architect has
reviewed the reports.

## 6. Report coverage accounting

| Runs in this folder before the final stage E | Shareable reports |
|---|---|
| A, B, C, D (one each) | 4 × 2 = **8** |
| Each extra run, for example a stage E after a stop | + 2 |

W19 must say it checked exactly the expected number (8 in the planned
sequence). It skips a missing or unreadable report without failing, so a
smaller number is a gap for the Architect even if W19 says `PASS`. The
final stage E's own two reports are written after W19 and are covered
only by their own generation-time check.

## 7. What was removed from the earlier procedure, and why

| Removed | Accepted evidence that makes it redundant |
|---|---|
| Manual hash comparison of the programs | Stage A compares all three with their pins |
| Stage E baseline before stage C | Recovery closeout `E-20261222T030420Z`: 0 blocking, W18 and W19 PASS. Stage C repeats the inventory itself and refuses (exit 5) |
| Name counts around C1 | The same inventory at the start of stage C |
| Stage E after stage C | Stage C reconciles its own folders; stage D refuses if anything is left |
| Stage E directly after stage D | Stage D's report already accounts for what it kept |
| Review stop between C and D | The stage D gate checks the stage C result (section 1) |
| Windows CI run first | C1 runs the same suites on the real PC. Optional; needs its own authorization |

Not removed: the six rows accepted from Stage D Run 2 (W02, W03, W04,
W06, W07, W09) run again with stage D. Stage D has no row selection, and
the new fingerprint needs them as regression cases.

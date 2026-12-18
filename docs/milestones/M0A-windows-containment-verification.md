# M0A Windows containment verification: Windows run 4 (Assignment 004A.3, for Eric)

> **Result (2026-12-18):** run 4 met every row of the acceptance matrix:
> overall PASS, containment verdict ACCEPTED (21 of 21), 148 of 161 tests
> passed with the 13 expected skips, 0 violations, 0 unresolved processes.
> See [M0A-windows-run-4-evidence.md](../reviews/M0/M0A-windows-run-4-evidence.md).
> Row 1 was met by the source fingerprint; the copy was a ZIP download, so
> no Git revision was recorded. Eric formally accepted M0A in Assignment
> 004A.5 (pending the merge of PR #4).

This run checks the corrected Windows Job Object launcher on your PC. It
uses the same one-command tool as before
([M0A-windows-verification-guide.md](M0A-windows-verification-guide.md)).
New in 004A.3: the summary now ends with a **Containment verdict**, and
the run is only overall **PASS** when that verdict is **ACCEPTED**.

What it does **not** do: it starts no AI provider, reads no credential,
installs nothing on your PC except the two pinned npm development
packages (`npm ci`, as before), needs no administrator rights and
changes no Windows security setting.

## Before you start (once)

- Node.js 24 LTS and Git, as for runs 1 to 3. To check, open
  PowerShell and type `node --version` (it must start with `v24.`) and
  `git --version`.
- About 15 minutes. The run itself takes about 5 to 10 minutes; please
  leave the computer alone while it runs (other programs starting can
  disturb the process counts in W16).

## Steps (PowerShell)

1. **Open PowerShell normally.** Press the Windows key, type
   `PowerShell`, and click **Windows PowerShell**. Do **not** choose
   "Run as administrator": W18 checks that the run is not elevated.
2. **Go to a working folder.** Type, then press Enter:
   ```powershell
   cd $HOME\Documents
   ```
3. **Get a fresh copy of the pull request branch.** If a `boardroom-run4`
   folder already exists from an earlier attempt, delete it first in
   File Explorer. Then type (one line), then Enter:
   ```powershell
   git clone --branch claude/project-thread-5u694y https://github.com/ericmwr/boardroom.git boardroom-run4
   ```
   If Git asks you to sign in, sign in with your GitHub account as
   usual (the repository is private).
4. **Enter the folder:**
   ```powershell
   cd boardroom-run4
   ```
5. **Confirm you have the reviewed commit.** Type:
   ```powershell
   git log -1 --format=%H
   ```
   The long code it prints must equal the commit named in the 004A.3
   review packet. If it does not, stop and tell me.
6. **Install the two pinned development packages:**
   ```powershell
   npm ci
   ```
   Warnings about funding or audits are normal. Errors are not: if you
   see `ERR!`, stop and send me the last lines.
7. **Run the verification:**
   ```powershell
   npm run verify:windows
   ```
   Wait until it prints `Verification summary`, the line
   `Containment verdict: ...` and a list of files.
8. **Send back the files** listed at the end of the run (all in the
   `diagnostics-output` folder inside `boardroom-run4`). Open the `.md`
   files in Notepad and look them over before sharing, as before.
9. **Optional, separately:** the W17 limitation demonstration:
   ```powershell
   npm run verify:windows -- --include-wmi-limitation
   ```
   It deliberately shows the documented limitation (a process created
   through WMI is outside containment) and leaves one harmless fake
   `node.exe` running for about 15 seconds. It does not change the
   containment verdict.

## Windows run 4 acceptance matrix

All rows must hold. The verdict computes rows 2 and 4 to 12
automatically; rows 1, 3, 13 and 14 are read from the summary and test
output. Meeting the matrix is evidence for review, not acceptance: M0A
acceptance stays your decision.

| # | Item | Required on Windows |
|---|---|---|
| 1 | Source | `Source revision` equals the reviewed PR head; `Source fingerprint` equals the packet's value; `CONTAIN-PREREQUISITES` shows `launcherAvailable: true` (hash matches the new pin) |
| 2 | **Containment verdict** | **ACCEPTED**: every one of the 21 required checks present once and PASS. Overall: PASS |
| 3 | Evidence path | No `control channel violation` and no `protocol-violation` basis anywhere in the diagnostics or test output |
| 4 | W1, W2 (`SIM-ECHO`, `SIM-ARGS`) | PASS through the launcher |
| 5 | W3 (`SIM-BREAKAWAY-UNOBSERVED`) | PASS: leaf not observed by the tracker, alive before Stop, listed as a member of Boardroom's job, `containmentBasis: job-empty`, confirmed gone by identity well before its lifetime |
| 6 | W4, W11, W14 (`SIM-TREE-CONTAINMENT`, `SIM-BREAKAWAY-OBSERVED`, `SIM-CONTAIN-NESTED-JOBS`, `SIM-CONTAIN-DECOY`) | PASS: basis `job-empty`, `jobMembersComplete: true`, every fake process alive before Stop listed as a job member (`missingMembers: 0`); W14 decoy alive and never a member |
| 7 | W5 (`SIM-PARENT-CRASH`) | PASS |
| 8 | W6, W7 (`SIM-CONTAIN-LAUNCHER-KILLED`, `SIM-CONTAIN-LAUNCHER-HANG`) | PASS: basis `kill-on-close` (intended here), 0 survivors, no unresolved work |
| 9 | W8 (`SIM-CONTAIN-SETUP-FAILURE`) | PASS for all 7 injected failures |
| 10 | W9a (`SIM-CONTAIN-BREAKAWAY-DIRECT`) | PASS: breakaway refused with error 5; control child created; probe and control child listed as job members; all gone after Stop |
| 11 | W9b (`SIM-CONTAIN-BREAKAWAY-NESTED`) | PASS: breakaway child created, alive before Stop, **listed as a member of Boardroom's job**, confirmed gone by identity after Stop. If the child is still running after Stop, that is a real containment defect (FAIL) |
| 12 | W10, W12, W13, W15, W16, W18, W19 | PASS; W10 and W12 show independent identities captured before the attempt ended (`claimsCapturedBeforeAttemptEnd: true`; `fakeProcessesAliveBeforeStop: 3`) |
| 13 | Test step | 0 failed; skips limited to the known platform skips (cloud-only tests T34 to T39 and T41, the rebuild part of T40, and the POSIX-only tests) |
| 14 | Safety | No secret-scan findings; report self-check PASS; 0 unresolved fake processes |
| — | W17 (`SIM-CONTAIN-WMI-LIMITATION`) | Optional; reported separately, never part of the verdict |

Provider-readiness and billing findings (for example the `claude`
launcher being a `.cmd` shim, or credential variable names being set)
are listed separately in the summary and do not affect the containment
verdict.

## If something goes wrong

- **Windows blocks the launcher** (Smart App Control or Defender): the
  attempts fail closed as `unsupported` with
  `containment-setup-failed:launcher-start`, and a notification may
  appear. **Do not turn any protection off.** Send the reports; the
  remedy is code signing (see `native/win-job-launcher/README.md`), which
  needs your decision.
- **The test step says BLOCKED**: the diagnostics left fake processes
  that were not confirmed gone. Wait 2 minutes (every fake process ends
  by itself) or restart the PC, then run step 7 again, and send both
  sets of files.
- **Containment verdict NOT ACCEPTED**: that is a finding, not an error
  on your side. Send the files; the summary lists why.

## Undo

Delete the `boardroom-run4` folder. Nothing else was changed on the PC.

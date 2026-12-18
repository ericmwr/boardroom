# M0A Windows containment verification (Assignment 004A, for Eric)

This run checks the new Windows Job Object launcher on your PC. It is
the same one-command procedure as before
([M0A-windows-verification-guide.md](M0A-windows-verification-guide.md));
only the differences are listed here.

What it does **not** do: it starts no AI provider, reads no credential,
installs nothing on your PC except the two pinned npm development
packages (`npm ci`, as before), needs no administrator rights and
changes no Windows security setting.

## Steps

1. **Get the pull request branch.** Use the branch name shown on the
   004A pull request. Either method from the earlier guide works:
   - Git (preferred if Git is installed):
     `git clone --branch <branch> https://github.com/ericmwr/boardroom.git`
   - ZIP download (as before). Files from a browser download carry the
     "Mark of the Web". That is fine: the diagnostics report it (W19).
     Do **not** use "Unblock" or change any security setting.
2. **Open a normal Command Prompt** (not "Run as administrator") in the
   project folder. The W18 check needs a non-elevated run.
3. Run `npm ci` (once).
4. Run `npm run verify:windows`. Expect roughly 4 to 8 minutes; the new
   containment checks add about 2 minutes.
5. Optional, separately: `npm run verify:windows -- --include-wmi-limitation`
   also runs W17, which deliberately demonstrates the documented
   limitation (a process created through WMI is outside containment). It
   leaves one harmless fake `node.exe` running for about 15 seconds.
6. Send back the files listed at the end of the run (all in
   `diagnostics-output/`), as before. Review them before sharing.

## What to look for

| Check | W | Expected on Windows |
|---|---|---|
| `CONTAIN-PREREQUISITES` | W19 | PASS: build, launcher hash, Smart App Control state and Mark of the Web reported |
| `CONTAIN-NON-ELEVATED` | W18 | PASS (UNKNOWN if the terminal was elevated) |
| `SIM-ECHO`, `SIM-ARGS` | W1, W2 | PASS through the launcher; evidence shows `containmentBasis` |
| `SIM-BREAKAWAY-UNOBSERVED` | W3 | **PASS** (was FAIL before 004A). Same success criterion: the escaped grandchild must be gone after Stop |
| `SIM-TREE-CONTAINMENT`, `SIM-BREAKAWAY-OBSERVED` | W4 | PASS, method `windows-job-object`, basis `job-empty` |
| `SIM-PARENT-CRASH` | W5 | PASS |
| `SIM-CONTAIN-LAUNCHER-KILLED` | W6 | PASS, basis `kill-on-close` |
| `SIM-CONTAIN-LAUNCHER-HANG` | W7 | PASS |
| `SIM-CONTAIN-SETUP-FAILURE` | W8 | PASS for all 7 injected failures |
| `SIM-CONTAIN-BREAKAWAY-EXPLICIT` | W9 | PASS (access denied, error 5) |
| `SIM-CONTAIN-EXIT-LEAVE-DETACHED` | W10 | PASS |
| `SIM-CONTAIN-NESTED-JOBS` | W11 | PASS |
| `SIM-CONTAIN-OUTER-JOB` | W12 | PASS |
| `SIM-CONTAIN-HANDLES` | W13 | PASS |
| `SIM-CONTAIN-DECOY` | W14 | PASS |
| `SIM-TIMEOUT`, `SIM-CANCEL` | W15 | PASS |
| `SIM-CONTAIN-REPEAT` | W16 | PASS (UNKNOWN if other programs opened console windows meanwhile) |
| `SIM-CONTAIN-WMI-LIMITATION` | W17 | NOT_APPLICABLE "Not run" by default; with the opt-in flag, NOT_APPLICABLE with `resultCategory: LIMITATION-CONFIRMED` |

The test step also runs the Windows-only test variants (T15b/T15c now
assert job containment) and T40 (binary hash and PE checks; the rebuild
part is skipped on Windows because no compiler is installed there).

## If Windows blocks the launcher

If Smart App Control or Defender blocks `boardroom-job-launcher.exe`,
the attempts fail closed as `unsupported` with
`containment-setup-failed:launcher-start`, and a notification may
appear. **Do not turn any protection off.** Send the reports; the
remedy is code signing (see `native/win-job-launcher/README.md`), which
needs your decision.

## Undo

Delete the project folder. Nothing else was changed on the PC.

# M0A Windows verification guide (for Eric)

This guide runs the M0A **offline** checks on your Windows PC. It takes
about 15 to 25 minutes in total, most of it downloading and waiting;
the verification command itself usually takes 4 to 6 minutes.

What this does **not** do:

- It does not start Codex, Claude Code or Grok Build, not even to ask
  for a version number.
- It does not sign in to anything, read your provider settings files or
  look at any password, key or token. Credential variables are checked
  by **name only**.
- It does not need administrator rights.
- It does not send anything anywhere. You decide what to share.

You do **not** need Claude Code on the PC.

---

## 1. What you need

| Software | Version | Where to get it |
|---|---|---|
| Windows | Windows 10 (1809 or later) or Windows 11 | Already installed |
| Node.js | **24 LTS** (any 24.x), 64-bit Windows Installer (.msi) | https://nodejs.org (choose the "LTS" download for version 24) |
| A web browser signed in to GitHub | Any | You use it already for the repository |

Git is **not** required. If you already use Git, you can clone instead
of downloading (step 2, option B).

**Install Node.js 24 LTS** (skip if `node --version` already prints
`v24.`):

1. Download the Windows Installer (.msi) for the 24 LTS version from
   nodejs.org.
2. Run it and accept the defaults. You do not need the optional
   "Tools for Native Modules" (leave that box unticked).
3. Open a **new** Command Prompt (step 3) and type `node --version`.
   It must start with `v24.`.

## 2. Get the exact pull request branch

The branch for this assignment is named in the pull request
("[002] M0A Offline Execution Harness and Diagnostics"). It starts with
`claude/`.

**Option A: download a ZIP (recommended)**

1. Open the pull request on GitHub.
2. Near the top, click the branch name on the right of "wants to merge
   ... from". This opens the branch.
3. Check the commit shown at the top of the file list. Its short code
   (7 characters) must match the **latest commit** listed on the pull
   request's "Commits" tab. If it does not match, refresh the pages;
   if it still does not match, stop and report it.
4. Click the green **Code** button, then **Download ZIP**.
5. Create a new, empty folder that is **not** inside any other project
   and **not** in a OneDrive-synced folder, for example
   `C:\BoardroomVerify`.
6. Right-click the ZIP, choose **Extract All...**, and extract into
   `C:\BoardroomVerify`. You get a folder such as
   `C:\BoardroomVerify\boardroom-claude-...`. That is the **project
   folder**.

**Option B: Git**

```
cd C:\BoardroomVerify
git clone --branch <branch name from the PR> https://github.com/ericmwr/boardroom.git
```

The project folder is then `C:\BoardroomVerify\boardroom`. Confirm the
commit with `git log -1 --format=%h` and compare it with the pull
request's latest commit.

## 3. Open the project folder in Command Prompt

Use **Command Prompt**, not PowerShell (PowerShell's script policy can
block `npm` on some PCs).

1. Open the project folder in File Explorer. You should see
   `package.json`, `src`, `test`, `tools` and `docs`.
2. Click the address bar, type `cmd`, press **Enter**. A Command Prompt
   opens in that folder.
3. Check you are in the right place:

```
node --version
dir package.json
```

`node --version` must print `v24.something`; `dir` must list
`package.json`.

## 4. Install the development tools (once)

```
npm ci
```

`npm ci` downloads exactly the two development packages pinned in
`package-lock.json` (TypeScript and Node type definitions) into a
`node_modules` folder inside the project folder. It needs internet
access to the npm registry and takes under a minute. It does not change
anything outside the project folder.

## 5. Run the verification (one command)

```
npm run verify:windows
```

This single command (added in Assignment 002.3) runs, in order:

1. a check of the prerequisites (Node.js 24, the tools from step 4, the
   project files);
2. the strict typecheck;
3. the offline diagnostic utility;
4. the offline test suite, with a sanitized copy of its output.

It then prints a short summary and writes a consolidated summary file.

**How long it takes:** usually about 4 to 6 minutes on Windows (about
2 minutes in the cloud). Allow up to 12 minutes before assuming
something is wrong. Long pauses are normal: several checks wait for a
deliberately escaped test process to end on its own (for example
`SIM-BREAKAWAY-UNOBSERVED` waits about 20 seconds) instead of
force-stopping a process they cannot prove are their own. The test
suite prints a dot for each line of progress.

**Safety stop:** if the diagnostic step reports fake processes that
could not be confirmed gone, the test suite is **not** run (it would
start more processes). The summary then shows the test step as
`BLOCKED` with the reason. This is deliberate, not a crash.

At the end it lists the files to return, all in `diagnostics-output\`:

```
boardroom-verify-<date-time>.md          consolidated summary (read this first)
boardroom-verify-<date-time>.json        the same summary, machine-readable
boardroom-diagnostics-<date-time>.md     diagnostic report
boardroom-diagnostics-<date-time>.json   diagnostic report, machine-readable
boardroom-test-output-<date-time>.txt    sanitized test output
```

The summary's **Overall** line is `PASS` only when the prerequisites,
typecheck, diagnostics (with no unresolved fake processes) and every
test passed. Individual failing tests are each listed by name and file.
Diagnostic checks marked FAIL are findings to read (see step 6); they
do not by themselves make the overall result FAIL.

**Which code ran:** the summary, the diagnostic report and the test
output all show a **Source fingerprint** (16 characters). It is
computed from the project files themselves, so it also works for a ZIP
download. Compare it with the fingerprint given in the review packet
for the pull request's latest commit. The **Source revision** is shown
only when the folder is a Git clone; for a ZIP download it says
"unavailable", which is expected.

If Windows shows a firewall or SmartScreen prompt for Node.js, choose
**Cancel / Don't allow**: nothing here needs the network.

The individual commands still work on their own if you are asked to run
one again: `npm run diagnostics` (no install needed), `npm run
typecheck`, `npm run test:report` (sanitized test output) and `npm test`
(the same tests, screen only).

## 6. Read the results

Every check has one of four statuses:

| Status | Meaning |
|---|---|
| PASS | Checked and behaved as required |
| FAIL | Checked and did not behave as required, or a risk was found. The report gives a reason and a recommended action |
| UNKNOWN | Could not be established (for example account-side billing settings, which software cannot see) |
| NOT_APPLICABLE | Does not apply on this platform |

Results you should **expect**, which are not problems with your PC:

| Check | Expected | Why |
|---|---|---|
| `PROV-*-EXECUTABLE` | PASS or UNKNOWN | UNKNOWN only means the CLI was not found on PATH. It is not evidence of incompatibility. FAIL means only a `.cmd`/`.ps1` shim was found (see the recommended action) |
| `PROV-*-VERSION` | UNKNOWN | Version commands are not authorized yet |
| `BILL-CODEX`, `BILL-CLAUDE`, `BILL-GROK` | UNKNOWN | Account billing settings can only be confirmed by you, in M0B. FAIL means a key or routing variable name is set for that provider |
| `SIM-BREAKAWAY-UNOBSERVED` | Probably FAIL | A deliberately "escaping" fake process that the harness never saw. This is the known gap that a Windows Job Object would close. The result is evidence for that recommendation. It stays FAIL even when the clean-up afterwards worked; the clean-up result is listed separately under `sessionCleanup` |

Results that **matter most** for M0A acceptance on Windows:

- `SIM-TREE-CONTAINMENT` (T14), `SIM-BREAKAWAY-OBSERVED` (T15) and
  `SIM-PARENT-CRASH` (T22): each lists every fake process, what
  happened to it, and how many milliseconds after Stop it was gone.
- `SIM-ARGS` (T3): proves special characters reach a program unchanged
  on Windows.
- `ENV-CREDENTIAL-NAMES`: FAIL means one or more API-key or routing
  variable **names** are set in your Windows environment. Only names
  are listed. Do not send the values to anyone.

**Execution safety (tool version 0.2.0 and later).** Near the top of the
Markdown report there is a row "Unresolved fake processes" and a section
"Execution safety".

- `none` means every fake test process was confirmed gone, checked by
  its start time and not just its process number.
- `YES` means at least one fake process could not be confirmed gone.
  The utility then **skips** the remaining checks that would start
  processes. Each skipped check shows `UNKNOWN` with a reason that
  starts "Skipped:". Read-only checks still run. This is a safety stop,
  not a crash. Report it as it is, and follow step 8 to look for
  leftover `node.exe` processes before running anything again.
- In each simulation check, `sessionCleanup` shows what the clean-up
  did:
  - `cleanupAttempted` lists processes it force-stopped. It only does
    that when it can show, from the Windows process list, that the
    process descends from the diagnostic itself (`identityParentChain`).
  - `ownershipUncertain` lists processes it could **not** prove were its
    own (`identityClaimTime`). They are never force-stopped; the
    diagnostic waits for them to end on their own (every test process
    has a built-in time limit).
  - `cleanupForcedGone` lists those confirmed gone after a force-stop.
    `cleanupCascadeGone` (new in 0.3.0) lists processes that ended
    together with a force-stopped parent and needed no force-stop of
    their own; on Windows this is normal, because Node.js ends a
    program's direct child processes when that program is stopped.
    `cleanupNaturalGone` lists those confirmed gone after ending on
    their own. `naturalObservationMs` shows how long it waited.
  - `cleanupRefused` lists processes that were still there, or could
    not be checked, at the end. Any entry here stops the remaining
    process-starting checks (see "Execution safety").

In the test output file, the last lines show `pass`, `fail` and
`skipped` counts. Lines starting with `✖` are failing tests; lines
starting with `﹣` show tests that do not apply on Windows and why. The
verification summary repeats each failing and skipped test by name.

`SIM-ENV-ISOLATION` (tool 0.3.0) lists `runtimeAddedNames`: on
Windows, Node.js itself adds a fixed set of system names (such as
`HOMEDRIVE`, `USERNAME` and `SYSTEMDRIVE`) to every program it starts.
These are expected and are not credentials. Only the names are listed,
never their values. `unexpectedNames` must be empty.

## 7. Return the reports for review

1. Open each file in `diagnostics-output` with Notepad
   (right-click, **Open with**, **Notepad**).
2. Read through them. They should contain no passwords, keys, tokens,
   e-mail addresses, your Windows user name or your PC name. User
   folders appear as `~` or `<user>`. If you see anything you are not
   comfortable sharing, do not send that file; report what kind of
   content it was instead.
3. Attach these files to the project conversation (drag and drop):
   - `boardroom-verify-<date-time>.md` and `.json`
   - `boardroom-diagnostics-<date-time>.md` and `.json`
   - `boardroom-test-output-<date-time>.txt`
   - if the command stopped before writing a summary, a copy of the
     last lines it printed.

Nothing is sent automatically.

## 8. Remove the temporary checkout

1. Close the Command Prompt window.
2. Optional check: open Task Manager, **Details** tab, and look for
   `node.exe`. The fake test processes end on their own within two
   minutes; if any `node.exe` is still there after that and you are not
   using Node.js for anything else, select it and click **End task**.
3. Delete the folder `C:\BoardroomVerify` (this removes the project
   folder, `node_modules` and `diagnostics-output`). Move the reports
   somewhere else first if you want to keep them.
4. Node.js can stay installed. To remove it: **Settings**, **Apps**,
   **Installed apps**, **Node.js**, **Uninstall**.

## Troubleshooting

| Symptom | What to do |
|---|---|
| `'node' is not recognized` | Node.js is not installed or the Command Prompt was opened before installing. Install Node.js 24 LTS, then open a new Command Prompt |
| `node --version` shows v22 or older | Install Node.js 24 LTS; the diagnostic reports `ENV-NODE` as FAIL on older versions |
| `npm ci` fails with a network error | Check internet access. `npm run diagnostics` still works without it |
| `npm run verify:windows` says "Dependencies are not installed" | Run `npm ci` first (step 4), then run it again |
| The summary shows the test suite as `BLOCKED` | Expected safety behaviour. Send the files listed. Wait two minutes, check Task Manager as in step 8, and only run again if asked to |
| `npm ci` says the lockfile is out of sync | You may have a different branch or an edited folder. Download the ZIP again from the pull request branch |
| Diagnostics print "Self-check found possibly sensitive content ... Reports were NOT written" | Copy that message (it contains no sensitive values) and send it instead of the reports |
| Diagnostics print "WARNING: some fake processes could not be confirmed gone" | Expected safety behaviour, not a crash. Keep the reports and send them. Then wait two minutes (the fake processes end on their own), check Task Manager as in step 8, and only then run the diagnostics again if asked to |

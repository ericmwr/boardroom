# M0A Windows verification guide (for Eric)

This guide runs the M0A **offline** checks on your Windows PC. It takes
about 15 to 30 minutes, most of it waiting.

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

## 4. Run the diagnostic utility (no install needed)

```
npm run diagnostics
```

It usually takes about 2 to 4 minutes, and never more than about
8 minutes. The check `SIM-BREAKAWAY-UNOBSERVED` normally pauses for
about 20 seconds: it waits for a deliberately escaped test process to
end on its own instead of force-stopping a process it cannot prove is
its own. Each such wait is capped, so a check can pause for at most
about 1.5 minutes. If the window seems frozen, wait up to 8 minutes
before closing it. It prints each check as it runs, then a
summary, then the two report paths:

```
diagnostics-output\boardroom-diagnostics-<date-time>.md
diagnostics-output\boardroom-diagnostics-<date-time>.json
```

If Windows shows a firewall or SmartScreen prompt for Node.js, choose
**Cancel / Don't allow**: nothing here needs the network.

## 5. Install development tools and run the test suite

These steps produce the Windows results for tests T1 to T32, including
the Windows-specific T14, T15 and T22, and the process-identity and
recovery tests T25 to T27, T30 and T32.

```
npm ci
npm run typecheck
npm run test:report
```

- `npm ci` downloads exactly the two development packages pinned in
  `package-lock.json` (TypeScript and Node type definitions) into a
  `node_modules` folder inside the project folder. It needs internet
  access to the npm registry. It does not change anything outside the
  project folder.
- `npm run typecheck` should finish with no output. Any lines starting
  with `error TS` are failures: copy them into your report.
- `npm run test:report` runs the full offline suite and saves a **sanitized** copy of the
  output as `diagnostics-output\boardroom-test-output-<date-time>.txt`.
  (`npm test` runs the same tests but only prints to the screen.) It
  takes about 2 minutes in the cloud; allow up to 10 minutes on Windows.
  Several tests deliberately wait for test processes to end on their
  own, so long pauses are normal.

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

**Execution safety (new in tool version 0.2.0).** Near the top of the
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
    `cleanupNaturalGone` lists those confirmed gone after ending on
    their own. `naturalObservationMs` shows how long it waited.
  - `cleanupRefused` lists processes that were still there, or could
    not be checked, at the end. Any entry here stops the remaining
    process-starting checks (see "Execution safety").

In the test output file, the last lines show `pass`, `fail` and
`skipped` counts. Lines starting with `✖` are failing tests; lines
with `# SKIP` show tests that do not apply on Windows and why.

## 7. Return the reports for review

1. Open each file in `diagnostics-output` with Notepad
   (right-click, **Open with**, **Notepad**).
2. Read through them. They should contain no passwords, keys, tokens,
   e-mail addresses, your Windows user name or your PC name. User
   folders appear as `~` or `<user>`. If you see anything you are not
   comfortable sharing, do not send that file; report what kind of
   content it was instead.
3. Attach these files to the project conversation (drag and drop):
   - `boardroom-diagnostics-<date-time>.md`
   - `boardroom-diagnostics-<date-time>.json`
   - `boardroom-test-output-<date-time>.txt`
   - and, if it failed, a copy of the `npm run typecheck` error lines.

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
| `npm ci` says the lockfile is out of sync | You may have a different branch or an edited folder. Download the ZIP again from the pull request branch |
| Diagnostics print "Self-check found possibly sensitive content ... Reports were NOT written" | Copy that message (it contains no sensitive values) and send it instead of the reports |
| Diagnostics print "WARNING: some fake processes could not be confirmed gone" | Expected safety behaviour, not a crash. Keep the reports and send them. Then wait two minutes (the fake processes end on their own), check Task Manager as in step 8, and only then run the diagnostics again if asked to |

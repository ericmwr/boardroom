# 016D-1F: Windows procedure, XI-06 alone and the extension check again

**Draft. Not authorized, not run.** Two parts, **two separate authorizations**, one download. No question, no launch. Background: [record](016D-1F-start-protocol-record.md). The authorizations of [016D-1E](016D-1E-windows-procedure.md) are used up.

| Part | Starts | Network |
|---|---|---|
| A. Offline check, XI-06 only | Only programs of this repository | may stay connected |
| B. Extension check | Claude Code 2.1.358 up to three times, not signed in, no question | **disconnected once**, after everything else is ready |

Fingerprint: `41177cf7ef045d6f`. Fixture helper: `d3feebed9e15dec8`. Program: `3aa9da6362ba934b`. Merged revision: `<merge commit>`.

Rules: a normal Windows PowerShell window, **not** "as administrator". Boardroom and every Claude window (also the Claude app) are closed. At `STOP` or anything unexpected: change nothing, delete nothing, send the text.

## 0. Prepare

1. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` and extract it to a **new** folder. The folders of X1 and of 016D-1E stay as they are. `npm ci` is not needed.
2. Open PowerShell in the new folder that contains `package.json`.

## A. Offline check, XI-06 only

1. Look:

   ```
   npm.cmd run --silent native:investigation -- --preview --case=XI-06
   ```

   Expected: the fingerprint and helper above, `Earlier fixtures: 0 blocking`, `Ready.` and a command that ends with `:XI-06`. **STOP** if anything differs.
2. Only with the authorization for part A, once:

   ```
   npm.cmd run --silent native:investigation -- --run --case=XI-06 --confirm=41177cf7ef045d6f:d3feebed9e15dec8:XI-06
   ```

   If Windows Firewall asks about Node.js, choose **Cancel** and mention it.
3. Passed means exit 0 and all seven claims of XI-06 observed. Send only `report.md` from the named folder below `diagnostics-output\native-investigation`. **STOP. Part B waits for the review.**

## B. Extension check

1. **Still connected**, look:

   ```
   npm.cmd run --silent extension:check -- --preview
   ```

   Expected now: `ok` in four lines and `NO` only for `no network adapter in use`. Any other `NO`: **STOP**. Do not disconnect before the authorization for part B is there.
2. Disconnect as last time: aeroplane mode on, network cable out, phone unplugged, VPN off. If you wrote down adapters last time, disable the same ones in `ncpa.cpl` (Windows + R, type `ncpa.cpl`, Enter; right-click, **Disable**) and write them down again.
3. Look again with the same command, directly before step 4: the adapter of WSL was seen in use after the last session, so it can come back by itself. Expected: five lines with `ok`, then `READY`. If the network line still says `NO`:

   | Word | What to do |
   |---|---|
   | `network-connected`, `virtual-switch-in-use` | In `ncpa.cpl`, **write down** every entry that is not already "Disabled", "Not connected" or "Network cable unplugged", disable it, look again. If it stays or cannot be disabled: enable them again and **STOP** |
   | `network-unknown` | **STOP** |
4. Only with the authorization for part B, once:

   ```
   npm.cmd run --silent extension:check -- --run --confirm=41177cf7ef045d6f:3aa9da6362ba934b
   ```

   It prints up to three lines `start: …` and then the report. Each start may take up to about two and a half minutes. Do not close the window.
5. Enable the written-down adapters and connect again.
6. Send the printed report, or `diagnostics-output\extension-check\report.md`. It contains no name of yours, no path and no address. **STOP in every case. No second run.**

| Result | Meaning |
|---|---|
| `SWITCHED_OFF`, `STILL_LISTED`, `NOT_REPRODUCED` | As in 016D-1E, and nothing unusual was said |
| `REVIEW` | Something unusual came. **This is expected if the program behaves as last time.** The lines "Lines that need a look" and "Extensions listed" of each start are what the review needs |
| Fewer than three starts | A danger, or output that could not be read, ended the whole check; the words under "To look at" say what |
| `REFUSED` | Nothing was started. Send the line |

**If a test folder stays** (`folder-…` or `process-end-not-proven`): it is `%LOCALAPPDATA%\BoardroomPrograms\extension-check-<random>`. Leave it. It holds no sign-in.

**If the window closes or the PC stops:** the run is used up, the job ends with the launcher, one test folder may stay. Do not start again; report it.

## Authorization texts (proposals)

> Part A: I authorize one run of the offline investigation check, case XI-06 only, for fingerprint `41177cf7ef045d6f` and helper `d3feebed9e15dec8`, on invented material only.

> Part B: I authorize one run of the extension check for fingerprint `41177cf7ef045d6f`: up to three starts of Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), not signed in, with the PC disconnected and without a question. No launch of a budget, no X1, no marker search.

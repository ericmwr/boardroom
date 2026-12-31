# 016D-1E: Windows procedure, offline check and extension check

**Not authorized, not run.** Two parts with **two separate authorizations**, one download. Neither contains a question; no launch is used. Background: [record](016D-1E-extension-check-record.md).

| Part | Starts | Network |
|---|---|---|
| A. Offline check | Only programs of this repository | not needed |
| B. Extension check | Claude Code 2.1.358 three times, not signed in, no question | **disconnected** |

Fingerprint: `243809cc17ca1fd4`. Fixture helper: `d3feebed9e15dec8`. Program: `3aa9da6362ba934b`. Merged revision: `<merge commit>`.

Rules: a normal Windows PowerShell window, **not** "as administrator". Boardroom and every Claude window (also the Claude app) are closed. At `STOP` or anything unexpected: change nothing, delete nothing, send the text.

## 0. Prepare

1. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip` and extract it to a **new** folder. The folder of X1 stays as it is. `npm ci` is not needed.
2. Open PowerShell in the new folder that contains `package.json`.

## A. Offline check

1. Look:

   ```
   npm.cmd run --silent native:investigation -- --preview
   ```

   Expected: the fingerprint and helper above, `Earlier fixtures: 0 blocking`, `Ready.` **STOP** if anything differs.
2. Only with the authorization for part A, once:

   ```
   npm.cmd run --silent native:investigation -- --run --confirm=243809cc17ca1fd4:d3feebed9e15dec8
   ```

   If Windows Firewall asks about Node.js, choose **Cancel** and mention it.
3. Send only `report.md` from the named folder below `diagnostics-output\native-investigation`. **STOP. Part B waits for the review.**

New since the accepted run: case XI-06 runs the code of part B with a simulated program. Passed means exit 0 and all claims of XI-01 to XI-06 observed; `other-address` is optional.

## B. Extension check

1. Disconnect: aeroplane mode on, network cable out, VPN off.
2. Look:

   ```
   npm.cmd run --silent extension:check -- --preview
   ```

   Expected: five lines with `ok`, then `READY` and the command of step 3 with the values above. If only `no network connection` says `NO`, check step 1 and look again. Any other `NO`: **STOP**.
3. Only with the authorization for part B, once:

   ```
   npm.cmd run --silent extension:check -- --run --confirm=243809cc17ca1fd4:3aa9da6362ba934b
   ```

   It prints `start: default`, `start: proposed`, `start: ordinary` and then the report. Each start may take up to about two and a half minutes; normally much less (not measured). Do not close the window.
4. Connect again.
5. Send the printed report, or `diagnostics-output\extension-check\report.md`. It contains no name, path or address. **STOP in every case. No second run.**

| Result | Meaning | Next |
|---|---|---|
| `SWITCHED_OFF` | The setting works, not signed in | Review, then the value for X1 |
| `STILL_LISTED` | The setting is not enough | Review; no X1 |
| `NOT_REPRODUCED` | No extension was listed | Review; X1's cause stays open |
| `REVIEW` | Something was unexpected, and the check ended there | Review of the words under "To look at" |
| `REFUSED` | Nothing was started | Send the line |

**If a test folder stays:** the report says `folder-…` or `process-end-not-proven`. It is `%LOCALAPPDATA%\BoardroomPrograms\extension-check-<random>`. Leave it. It holds no sign-in.

**If the window closes or the PC stops:** the run is used up, the job ends with the launcher, and one test folder may stay. Do not start again; report it.

## Authorization texts (proposals)

> Part A: I authorize one run of the offline investigation check for fingerprint `243809cc17ca1fd4` and helper `d3feebed9e15dec8`, on invented material only.

> Part B: I authorize one run of the extension check for fingerprint `243809cc17ca1fd4`: three starts of Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), not signed in, without a network and without a question. No launch of a budget, no X1, no marker search.

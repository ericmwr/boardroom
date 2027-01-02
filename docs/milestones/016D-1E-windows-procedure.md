# 016D-1E: Windows procedure, offline check and extension check

**Used up, not to be repeated.** Both parts ran once with merged revision `8444b7d`: part A accepted, part B `REVIEW` ([evidence](../reviews/016D-1E-windows-runs-evidence-record.md)). The next session follows the [procedure of 016D-1F](016D-1F-windows-procedure.md). The text below is unchanged. Two parts with **two separate authorizations**, one download. Neither contains a question; no launch is used. Background: [record](016D-1E-extension-check-record.md).

| Part | Starts | Network |
|---|---|---|
| A. Offline check | Only programs of this repository | not needed |
| B. Extension check | Claude Code 2.1.358 three times, not signed in, no question | **disconnected**, no adapter in use |

Fingerprint: `a3caa48143fe6cb3`. Fixture helper: `d3feebed9e15dec8`. Program: `3aa9da6362ba934b`. Merged revision: `<merge commit>`.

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
   npm.cmd run --silent native:investigation -- --run --confirm=a3caa48143fe6cb3:d3feebed9e15dec8
   ```

   If Windows Firewall asks about Node.js, choose **Cancel** and mention it.
3. Send only `report.md` from the named folder below `diagnostics-output\native-investigation`. **STOP. Part B waits for the review.**

New since the accepted run: case XI-06 runs the code of part B with a simulated program. Passed means exit 0 and all claims of XI-01 to XI-06 observed; `other-address` is optional.

## B. Extension check

1. Disconnect: aeroplane mode on, network cable out, phone unplugged, VPN off. Close Docker and virtual machines if you use them.
2. Look:

   ```
   npm.cmd run --silent extension:check -- --preview
   ```

   Expected: five lines with `ok`, then `READY` and the command of step 3 with the values above. If only `no network adapter in use` says `NO`, read the word after `Network:` and look at the table. Any other `NO`: **STOP**.

   | Word | What to do |
   |---|---|
   | `network-connected` | Check step 1 again. If it stays: next paragraph |
   | `virtual-switch-in-use` | A virtual adapter of Windows is in use. The check cannot tell whether it leads outside: next paragraph |
   | `network-unknown` | **STOP** |

   *Switch the remaining adapters off for the check:* press Windows + R, type `ncpa.cpl`, Enter. **Write down** which entries are not already "Disabled", "Not connected" or "Network cable unplugged". For each of these: right-click, **Disable** (Windows asks for permission). Do not delete or change anything else. Then look again (step 2). If the line still says `NO`, or an entry cannot be disabled: enable the written-down ones again and **STOP**.

   You may do steps 1 and 2 at any time, also before an authorization: `--preview` starts and writes nothing.
3. Only with the authorization for part B, once:

   ```
   npm.cmd run --silent extension:check -- --run --confirm=a3caa48143fe6cb3:3aa9da6362ba934b
   ```

   It prints `start: default`, `start: proposed`, `start: ordinary` and then the report. Each start may take up to about two and a half minutes; normally much less (not measured). Do not close the window.
4. In `ncpa.cpl` right-click the written-down adapters and choose **Enable**. Then connect again as before.
5. Send the printed report, or `diagnostics-output\extension-check\report.md`. It contains no name, path or address. **STOP in every case. No second run.**

| Result | Meaning | Next |
|---|---|---|
| `SWITCHED_OFF` | The setting works, not signed in; no loading errors | Review, then the value for X1 |
| `STILL_LISTED` | The setting is not enough | Review; no X1 |
| `NOT_REPRODUCED` | No extension was listed | Review; X1's cause stays open |
| `REVIEW` | Something was unexpected and the check ended there, or a start reported loading errors (`load-errors`; then all three starts were made) | **STOP.** No conclusion, also if the lists look right. Review of the words under "To look at" |
| `afterwards-…` under "To look at" | An adapter came into use during a start | **STOP.** Tell what was connected |
| `REFUSED` | Nothing was started | Send the line |

**If a test folder stays:** the report says `folder-…` or `process-end-not-proven`. It is `%LOCALAPPDATA%\BoardroomPrograms\extension-check-<random>`. Leave it. It holds no sign-in.

**If the window closes or the PC stops:** the run is used up, the job ends with the launcher, and one test folder may stay. Do not start again; report it.

## Authorization texts (proposals)

> Part A: I authorize one run of the offline investigation check for fingerprint `a3caa48143fe6cb3` and helper `d3feebed9e15dec8`, on invented material only.

> Part B: I authorize one run of the extension check for fingerprint `a3caa48143fe6cb3`: three starts of Claude Code 2.1.358 (SHA-256 `3aa9da63…5454`), not signed in, with the PC disconnected and without a question. No launch of a budget, no X1, no marker search.

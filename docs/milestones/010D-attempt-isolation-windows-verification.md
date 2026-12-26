# 010D: Windows verification of attempt isolation

Status: **run on Eric's PC on `ce74396` (fingerprint `728f5f39703f83af`): 9 of 9 cases, 48 of 48
claims, nothing left, exit 0; accepted by the Architect**
([evidence](../reviews/M0B-prep/010D-native-run-evidence-record.md)). The authorization in section 6 is
used up. One regression run follows the merge of 011A
([procedure](011A-remaining-windows-procedure.md)). The sections below describe the state before the run. Base `b4bcb88` (PR #35 and PR #36 merged).

## 1. What it is

One offline command, `npm run native:attempts`, that runs the production attempt
code (`src/attempts/`, `src/m0/`), the production work-root creation, the pinned
helper and the real Job Object launcher against a **fake provider**, in its own
throw-away folders. It covers the seven open points of the
[010B record, section 5](010B-attempt-isolation-implementation-record.md#5-remaining-windows-verification)
in one session. No production file changed; `package.json` gained one script.

| Case | Area | What it decides |
|---|---|---|
| NA-01 | 1, 6 | Contract C on the attempt folder and `tmp`, inherited permissions of provider-made files, private `TEMP`, launch order, cleanup before release of the reply |
| NA-02 | 6 | Cancellation, timeout, failure, a second process left behind |
| NA-03 | 2 | Junctions and symbolic links removed as names; targets unchanged |
| NA-04 | 3 | Locked file (A1), still open file, deletion pending at removal and at inventory |
| NA-05 | 3 | Read-only file (A2), attribute never changed by Boardroom |
| NA-06 | 4 | Hard links outside and inside (B4), blocking, restart, acknowledgement |
| NA-07 | 5 | Folder, subfolder or file replaced, and an entry added, before inventory and before removal (B1) |
| NA-08 | 7 | Ten ordinary attempts, timed by phase |
| NA-09 | 6 | Real crashes during removal, before the launch and during execution (C4); entries nobody accounts for |

`npm run native:attempts -- --list` prints every claim.

- **Synchronization.** A change happens only at a fixed step of the production
  code (processes proven ended, or directly before the first removal). A crash
  is placed by the code itself reaching the point. No result rests on a delay.
- **Independent check.** Permissions are judged by a separate read, not only by
  the production check that is being tested.
- **Continuation (008F.1).** A failed independent claim is recorded with a trace
  (state, reason codes, file calls), and the next case runs after its processes
  ended, its fixtures were removed and the run folder was confirmed empty. A
  failed safety claim, an unexpected error, an unproven process or anything left
  over stops the session at once.
- **Foundational claims (A-049-01).** Privacy, confinement, process containment,
  hard-link handling and every mandatory refusal to launch are marked `safety` in
  `inventory.ts` (18 claims, shown by `--list`). Any failure of one stops the
  session, also when it was never decided. The permission check of the attempt
  folder comes before the start of the provider: if it fails, nothing is started.
- **Evidence kinds.** Every report and case says `native` or `simulated`. The
  cloud rehearsal can never produce a report marked native.
- **Not observed is not a pass.** Four claims depend on Windows itself: two on
  the right to create symbolic links, two on a deletion staying pending (newer
  Windows versions may remove the name at once). They are then reported as "not
  observed" and do not fail the session.

## 2. Fixture and cleanup boundaries

| Topic | Rule |
|---|---|
| Place | One private run folder `%LOCALAPPDATA%\br-s3-<random>`, made by the pinned S3 fixture helper with the private descriptor only. One private folder per case inside it. The name prefix is the S3 one because the pinned helper accepts no other |
| Inside a case | Its own work root, made by the production creation, with its own fixture profile, journal and lock name |
| Never touched | `C:\BoardroomRuntime`, the real `Boardroom\` folder, provider homes, the production journal, personal folders. `Local` itself is only verified |
| Removal | Accepted S3 cleanup: only objects this run created and recorded, identity checked right before each single removal, never recursive, never through a link |
| Before removal | Every registered process is proven ended; otherwise nothing is removed and the session stops |
| Every change and every retry (A-049-02) | Directly before each single try the whole way from the drive root to the object is checked again: registered identity, type, proven origin and every folder in between. On any doubt the object is left as it is, never touched again in that run and reported; the session stops |
| Permissions | No permission, owner or restrictive descriptor is ever set. The W10 situation (a folder its owner cannot open) cannot arise |
| Attributes | One: the read-only flag on one fixture file (NA-05), cleared again by the case itself. It is changed only through the open handle of the file, after that handle proved to be the registered file without a second name |
| Handles | Locks and open files belong to the suite's own process and end with it |
| Earlier fixtures | If any `br-s3-*` folder is present, nothing runs (exit 5) |

**What could still need a hand.** If the PC loses power or the window is closed
in the middle, the run folder stays. It is an ordinary private folder that the
same user can open; at worst it holds one read-only file or a link into the same
folder. Nothing is removed before the Architect has seen the report.

## 3. Cloud results

**Simulated evidence only.** The rehearsal runs the real runner, case bodies,
production attempt code, S3 fixture and cleanup rules, with real Node.js child
processes; drive, permissions probe, helper and launcher are simulated.

| Check | Result |
|---|---|
| Full rehearsal (AT-44) | 9 of 9 cases, every claim observed, nothing left |
| Foundational failures (AT-47, AT-56) | Each of ten injected defects stops the session with exactly its claim; a failed folder permission check starts no provider |
| Replacement before an attribute change, between removal tries and between move tries (AT-57 to AT-59) | The replacement is never changed or removed; it is reported and the session stops. With the check moved out of the retry loop, AT-58 and AT-59 fail as they should |
| Failures injected on purpose (AT-45, AT-46, AT-48 to AT-50) | The right claim fails; independent failures are all collected; safety failures and exceptions stop at once; fixtures stay while a process is not proven ended |
| Gate, separation, timing arithmetic (AT-51 to AT-55, AT-60) | Pass |
| `npm run typecheck` | Pass |
| `npm run test:all` | All 5 suites pass: M0A 195 of 196 (1 skip), readiness 429 of 435 (6), S3 1,055 of 1,058 (3), CI policy 14, attempts 132; 0 failures, the 10 skips need Windows, a non-root account or the cross compiler, which this host does not have |
| `npm run test:app`, `npm run test:web` | 35 of 35, 25 of 25 (run in 010D; nothing they cover changed in 010D.1) |

Not exercised anywhere yet: the suite's Windows-only parts (`native-platform.ts`,
the exclusive lock, delete on close, the real probe, helper and launcher).

**Source fingerprint:** `728f5f39703f83af` (319 files; replaces `3245710375a345a8`, for which nothing was authorized). Pinned binaries unchanged:
production helper `b3c3bc096e9c416b`, fixture helper `d3feebed9e15dec8`, launcher
`85abf9ff63c85e26`.

## 4. Time

The report gives typical (median), worst and best figures for each phase
(checks, admission, preparation, execution, settlement, inventory, cleanup,
release), the overhead without execution, the time of one probe run and the
number of probe runs per attempt. **No limit is applied.**

Confirmed in the rehearsal: an ordinary attempt needs 6 probe runs, the whole
session about 250. Assumption, to be replaced by the measurement: each run starts
Windows PowerShell and takes one to a few seconds, so probes dominate the overhead
and the session takes roughly **10 to 30 minutes**.

Possible optimizations, for a decision after the figures exist. None removes a check:

1. **Keep one PowerShell process open per session** and send it each request.
   Removes most of the start-up cost. The process becomes something to supervise,
   and a wrong answer must still count as "not verified".
2. **Merge neighbouring runs.** The last check of admission and the first of
   preparation read the same chain, as do the last of the inventory and the first
   of cleanup. Only where nothing is changed or started in between.
3. **Read permissions with a small native program** instead of PowerShell. Fastest,
   but a new binary needing its own review.

Recommendation: 1 first if the overhead proves annoying; otherwise leave it.

## 5. Proposed Windows session (one sitting)

**Not authorized yet.** It needs this pull request merged and the authorization
in section 6. No provider, sign-in, network access or `npm ci` is involved, and it does
not depend on 010C. Do not run 010C or any other Boardroom command at the same time.

Use **Windows PowerShell** opened normally (**not** "Run as administrator") and
always `npm.cmd`.

1. Download the ZIP of the exact revision the authorization names
   (`https://github.com/ericmwr/boardroom/archive/<full revision>.zip`) and extract
   it to a new, empty folder.
2. Go to the extracted folder that contains `package.json` and run the preview. It only reads:

   ```
   Set-Location -LiteralPath "<that folder>"
   npm.cmd run --silent native:attempts -- --preview
   ```

   Expected: the fingerprint and helper named in the authorization,
   `Earlier fixtures: 0 blocking`, `Local folder: verified` and `Ready.`, followed by
   the command for step 3. **STOP** if anything differs, and send these lines.
3. Run exactly the command the preview printed:

   ```
   npm.cmd run native:attempts -- --run --confirm=<fingerprint>:<helper>
   ```

   Leave the window open and the PC awake until it ends by itself. Do not press
   Ctrl+C. One line per case appears; a case can be quiet for a few minutes.
4. The last lines name the result and a folder below `diagnostics-output\native-attempts`.
   Send **only `report.md`** from that folder. The other files stay on the PC.
5. **STOP in every case.** Run it only once, and remove or rename nothing.

| Exit | Meaning | What to do |
|---|---|---|
| 0 | Every required claim observed, nothing left | Send the report |
| 1 | One or more claims failed, or the suite itself had a fault. After a foundational failure the remaining cases say "not run"; that is intended | Send the report. Do not run it again |
| 2 | Refused, nothing was run | Send the line that starts with `Refused` |
| 3 | Something was left, or a process was not proven ended | Send the report, touch nothing |
| 4 | Windows blocked the preparation | Send the report |
| 5 | Folders of an earlier run are present, nothing was run | Send the report, touch nothing |

## 6. Authorization needed from Eric

After the merge, and only if the preview shows the same values:

> I authorize one run of `npm run native:attempts` on my PC at revision
> `<merge commit>`, fingerprint `728f5f39703f83af`, fixture helper `d3feebed9e15dec8`.
> It may create and remove its own private folders in
> `%LOCALAPPDATA%\br-s3-*`, start and end its own fake-provider processes, and
> set the read-only flag on one of its own files. No provider, sign-in, production
> work root, provider home or existing permission is involved.

One run uses it up, whatever the result. The fingerprint holds only if `main`
gets no other code change before this merge.

## 7. Limitations and risks

- **The Windows parts run for the first time on the PC.** The rehearsal tests
  everything around them. A defect there would most likely appear as an early stop
  or a failed claim with its trace, not as a false pass.
- **The read-only flag is changed through an open file handle.** Node.js offers this
  on Windows, but the cloud cannot exercise it. If Windows refused it, NA-05 would
  stop the session with that reason.
- **A replacement in the instant between the last check and the removal call** cannot
  be excluded, as in the accepted S3 cleanup; the folders are private to the user.
- **Antivirus software** may hold a new file for a moment. The suite repeats its own
  preparation and clearing steps for up to four seconds; the production code never
  retries. A `locked-entry` there would be a genuine finding.
- **Permission reads are not simultaneous with the action they protect.** Unchanged
  from the 010B record.
- **NA-04 pending deletion** is produced by the suite opening the file as "delete on
  close" in place of the production `unlink`; the classification that follows is
  production code.
- Results hold for one PC and one Windows version.

## 8. Choices worth a look in review

| Choice | Reason |
|---|---|
| Separate suite, not new S3 rows | The accepted S3 suite and its files stay unchanged; `s07` and `s32` only list the new runner beside the old one |
| Folder prefix `br-s3-` | The pinned fixture helper accepts no other; a rebuild would need separate review |
| The session continues past independent failures only | One sitting; no option to remember. Foundational failures end it early on purpose, so a run can end before the timing case |
| Timing before the crash case | A crash finding would otherwise cost the measurements |

## 9. What still blocks the first genuine Claude Code Ask

1. This Windows session, accepted.
2. **010C**: Claude Code's home on the PC (handled separately).
3. **011A**: the Claude adapter with attempt isolation, the place of the attempt
   journal, and deadlines that leave room for the checks measured here.
4. The approved identity of the Claude executable.
5. **D8** (terms) and **E-9** (stored sessions).
6. A sign-in assignment for the dedicated home, with the billing check.
7. M0B authorization with a call budget, then 011B on the PC.

# 016C: Offline Windows check of project snapshots (X0)

**Status: run once on 2026-12-30** for `d243dd90c3a38fe1`: XP-01 to XP-05 passed, XP-06 failed ([evidence](../reviews/016C-X0-native-run-evidence-record.md), [correction](016C.2-review-073-corrections.md)). That
authorization is used. **XP-06 alone then passed on `2b76eb8330d8a1f8`, and X0 is accepted** ([record](../reviews/016D-1-windows-closeout-evidence-record.md)); no further run is needed. Since 016D-1 the case updates to the current form (9). Rehearsed in the cloud with simulated Windows parts (PJ-45 to PJ-49, PJ-54, PJ-55). A rehearsal is never Windows evidence.

X0 answers one question: do the read-only capture and the private storage of [016C](016C-local-snapshots-record.md) behave on Eric's PC as the simulated tests assume? It uses
invented files only. It needs no provider, sign-in, network, installation or `npm ci`, and it uses no launch.

## 1. Where it works

| Item | Rule |
|---|---|
| Place | One new private folder `%LOCALAPPDATA%\br-s3-<random>` for the run, one folder in it for each case. It is made by the same pinned test helper as in the accepted S3 and 010D runs |
| Before anything is made | `%LOCALAPPDATA%` is verified from two sources, the window must not be an administrator window, and no folder of an earlier run may be present |
| Real Boardroom data | Never opened: not the real `Boardroom` folder, the real database, the work root, a provider folder or any project |
| Invented source files | Each one is created exclusively and noted with its identity. Only a noted object with an unchanged identity is removed, one at a time |
| What Boardroom creates in it | Noted from Boardroom's own record and checked the same way |
| Never done | Recursive deletion, removal by name, permission or ownership change, elevation. The only attribute changed is the mark "not on this PC" on one invented file |
| In doubt | Nothing is removed. The run ends with exit 3 and names what stays |

This avoids the two causes of the historical S3 cleanup problem: no folder is made that withholds access from Eric, and nothing is left whose origin cannot be shown.

## 2. What it checks

| Case | Subject | Claims |
|---|---|---:|
| XP-01 | An ordinary invented project: names, accents, paths over 260 characters, a locked file, a planted secret, one-by-one answers and bounded listing of the helper, the same number twice, source unchanged | 10 |
| XP-02 | Junction, second name, symbolic link, file marked as online-only, protected folder as the source | 6 |
| XP-03 | A file that changes or disappears, a folder exchanged for a junction, a change between preview and creation, a file or folder that becomes special after the listing | 6 |
| XP-04 | Private storage and its permissions, snapshot, restart, refresh, two projects, a foreign entry, deletion | 8 |
| XP-05 | **1,000 and 20,000 files**: complete, searchable, deleted; one file above the limit is refused; times for each step | 3 |
| XP-06 | An invented database in the form of version 014C (6): checked copy, update to form 8, exact refusal by the older form, file free at once, way back | 4 |

`npm.cmd run --silent native:projects -- --list` prints every claim. Three claims are optional: Windows usually allows symbolic links only with a special setting, and the online-only
mark (two claims) may be refused. They then say "not observed", never "passed".

**Safety claims stop the run at once:** a secret in taken text, something behind a junction or in a protected folder, a changed source file, storage that is not private, mixed projects or a removed foreign entry.

## 3. The session

**Only after** the pull request of 016C is reviewed and merged, and after Eric has authorized this run for one fingerprint and one helper (section 5).

Use **Windows PowerShell** opened normally (**not** "Run as administrator") and always `npm.cmd`. Close Boardroom first and run no other Boardroom command at the same time.

1. Download the ZIP of the exact revision named in the authorization (`https://github.com/ericmwr/boardroom/archive/<full revision>.zip`) and extract it to a new, empty folder.
2. Go to the extracted folder that contains `package.json` and run the preview. It only reads:

   ```
   Set-Location -LiteralPath "<that folder>"
   npm.cmd run --silent native:projects -- --preview
   ```

   Expected: the fingerprint and helper of the authorization, `Earlier fixtures: 0 blocking`, `Local folder: verified` and `Ready.`, then the command for step 3.
   **STOP** if anything differs, and send these lines.
3. Run exactly the command that the preview printed:

   ```
   npm.cmd run native:projects -- --run --confirm=<fingerprint>:<helper>
   ```

   Leave the window open and the PC awake until it ends by itself. Do not press Ctrl+C. XP-05 can be quiet for a long time. Run 1 took about 8 minutes for all cases,
   of which XP-05 took 374 seconds.
4. The last lines name the result and a folder below `diagnostics-output\native-projects`. Send **only `report.md`** from it. It holds claims, counts, times and fixed codes, no
   path, user name or file text.
5. **STOP in every case.** Run it once, and remove or rename nothing.

| Exit | Meaning | What to do |
|---|---|---|
| 0 | Every required claim observed, nothing left | Send the report |
| 1 | A claim failed, or the check itself had a fault. After a safety claim the rest says "not run" | Send the report. Do not run it again |
| 2 | Refused, nothing was run | Send the line that starts with `Refused` |
| 3 | Something was left, or a process was not proven ended | Send the report, touch nothing |
| 4 | Windows blocked the preparation | Send the report |
| 5 | Folders of an earlier run are present, nothing was run | Send the report, touch nothing |

The two invented database files of XP-06 (`invented.sqlite` and `invented.sqlite.updated`) stay on purpose in the output folder of the session. They hold only invented sentences.

## 4. What it cannot show

- A real file in OneDrive or another cloud service. X0 sets the Windows mark on a local file; that shows that Boardroom respects the mark, not that a service sets it.
- Another drive type, file system, virus scanner or a PC with other settings.
- That deleted text cannot be recovered from the drive with special tools.
- Anything about a provider, a real project or the real private folder.
- That no download can start in the short gap between the last question and the opening ([016C.1](016C.1-review-071-corrections.md)).

## 5. Authorization needed from Eric

After review and merge, one sentence for one run, with the values from the merged revision, for example: "I authorize one run of X0 for fingerprint `<16 characters>` and helper
`<prefix>`, on invented files only." A merge confirmation is not this authorization. Any code change makes the values invalid.

## 6. Rerun of XP-06 alone

After run 1 only XP-06 is open. It works on two invented database files in the output folder and never touches the real database. The rules of section 1 and the exit codes of section 3 apply unchanged.

**Authorization**, one sentence by Eric after the merge, with the values of the merged revision: "I authorize one run of XP-06 of X0 for fingerprint `<16 characters>` and helper `<prefix>`, on invented files only."

1. Close Boardroom. Download the ZIP of the merged revision and extract it to a **new** folder. Leave the folder of run 1 as it is.
2. In a normal PowerShell window (not as administrator), in the folder that contains `package.json`:

   ```
   npm.cmd run --silent native:projects -- --preview --case=XP-06
   ```

   Expected: the fingerprint and helper of the authorization, `Earlier fixtures: 0 blocking`, `Ready.` and the command of step 3. **STOP** if anything differs, and send these lines.
3. Run the printed command once:

   ```
   npm.cmd run native:projects -- --run --case=XP-06 --confirm=<fingerprint>:<helper>:XP-06
   ```

4. Send only `report.md`. Its title must say `ONLY XP-06`. **STOP in every case**: no second run, nothing removed or renamed.

Passed means: exit 0 and the claims `update`, `older-refuses`, `file-released` and `way-back` observed. The confirmation does not open the whole check, and the confirmation for the whole check does not open this one.

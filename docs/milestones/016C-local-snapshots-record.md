# 016C: Local project snapshots, implementation record

**Date:** 2026-12-29. **Base:** `e477f3c` (no drift from the revision named in the assignment). **Source fingerprint:** `d243dd90c3a38fe1` (397 files; first delivery `9bea0f36c01c13c5`). **Specification:**
[0.4](../../Boardroom-v0.4.md). **State:** built and tested in the cloud with invented files and simulated Windows parts. **Nothing was run on Windows, no real project was
opened, and no provider was called.** Corrected after Review 071 ([016C.1](016C.1-review-071-corrections.md)); approved in Review 072 and merged as `c34fdef`. X0 ran
once on 2026-12-30: XP-01 to XP-05 passed, XP-06 failed on an unclosed database, corrected in [016C.2](016C.2-review-073-corrections.md). The text below describes the state at delivery.

## 1. Summary

Eric can create a project, connect a folder by its path, see what a snapshot would contain and what is left out, confirm it, browse and search the stored text, refresh it, compare it
with the one before, and delete it. The connected folder is only read. Everything stays on the PC, and no AI takes part: investigation and memory are shown as "not available yet".

Existing channels and discussions stay as they were. A discussion in a connected channel receives **nothing** from the project (PJ-44).

**Built in one pull request, in three code commits that can be reviewed one after the other:** (1) rules, capture, storage, database and server, (2) browser screens, (3) the Windows check X0.
They were not divided further because the first part has no visible use without the second.

## 2. How it works

```
folder (only read) → places and links checked → names and Windows marks listed → text read and screened
   → preview with digest → Eric confirms → read again: same digest? → snapshot in the project's own private file
```

| Part | File | Role |
|---|---|---|
| Rules | `src/projects/rules.ts`, `screening.ts` | What is never taken, limits, patterns, text coding, suspicious lines. Pure |
| Reading | `source.ts`, `windows-lister.ts`, `inspect.ts` | The only access to a connected folder. No operation that writes |
| Storage | `storage.ts`, `storage-record.ts`, `snapshot-store.ts` | `%LOCALAPPDATA%\Boardroom\projects\<project>\snapshots.sqlite`, one for each project |
| Service | `registry.ts`, `service.ts`, `host.ts` | Commands, one piece of work at a time, notices |
| Server and browser | `src/server/`, `web/src/Projects.tsx`, `SnapshotBrowser.tsx` | Same protections as all other addresses |

**Identity.** A snapshot's number (`S-1`, `S-2`, ...) is for people. Its identity is a SHA-256 over the rules version, settings, every taken file with the hash of its text, and every left-out
entry with its reason. The same content gives the same identity. Finished snapshots cannot be changed in the database, and each stored text is checked against its hash whenever it is read.

**Limits (provisional, Eric).** 20,000 files, 300 MB of text, 1 MB for each file. Technical limits added: 200,000 entries, folders included, and 64 folder levels. Above a limit the preview says so and
no snapshot can be made. Nothing is cut.

**Left out, always with a reason:**

| Class | Examples | Can Eric include it? |
|---|---|---|
| Protected | `.git`, passwords and keys, databases, Boardroom's own data | No |
| Excluded | Installed packages, build output, lock files, names in `.gitignore`, Eric's own patterns | Yes, by group |
| Unsupported | Binary, not UTF-8, over 1 MB, special names, links, second names, online-only | No |
| Unreadable | No access, changed while being read, two checks disagree | No |

A line that looks like a secret is replaced as a whole by `[line withheld: possible secret]`. The browser shows its file, line number and kind, never its text. The screening runs again when stored
text is shown or searched. **No screening finds every secret**, and the browser says so.

## 3. Decisions made in this assignment

| Question | Answer |
|---|---|
| C-Q1 How the folder is named | Typed or pasted path |
| C-Q2 Limits | As above, provisional until X0 has measured them |
| C-Q3 Links in the Windows check | Only inside X0's own new test folder |
| C-Q4 Conversation database | Not moved. It holds the project's name, folder path, settings and permissions, never project text. The preview says so |
| C-Q5 First real folder | None in 016C |
| Private storage missing | Projects stay unavailable with a reason; everything else works. The folder is the one from work-root creation (009C) |

Governance, as ordered by Eric: [ADR-019](../decisions/ADR-019-merge-on-confirmation.md) (Claude merges after Eric's confirmation); D-2 in ADR-003 and ADR-016; D-3 (ADR-009 accepted with its wording
reconciled, ADR-018 with M-1 to M-4 accepted); D-4 (order of phases); D-6 (ADR-015). Launch budgets are unchanged, and a Council with project content stays a separate decision.

## 4. Database change and the way back

**Migration 8** adds `projects`, `project_sources`, `project_channels` and `project_permissions`. No existing table or row changes. The snapshots are in separate files with their own form number.

Eric's installation may still have the form of 014C (6). The first start then applies 7 and 8 in one step (from 015A only 8):

1. Boardroom refuses if another Boardroom window still uses the database.
2. SQLite writes a complete copy beside it: `boardroom.sqlite.before-update-6-to-8-<time>.copy`. An existing file is never replaced.
3. The copy is opened again, checked and compared with the original, table by table and row by row. Without a good copy **nothing is updated**.
4. All steps are one transaction. A failure leaves the old form complete, and the next start tries again.

Tested from both forms with discussions, messages, approvals and launch records (PJ-37 to PJ-41), also with the real program.

**Backup by hand before a real upgrade.** The automatic copy does not replace it. Close Boardroom (Ctrl+C in its window) and use normal PowerShell. This block has **not** been run on Windows; the
hash comparison at its end is the check. It belongs into the renewed Windows procedure, as in the [014C procedure](014C-first-live-council-procedure.md).

```powershell
$db = "<full path of boardroom.sqlite>"
& {
  $ErrorActionPreference = "Stop"
  try {
    foreach ($end in "-journal", "-wal", "-shm") { if (Test-Path -LiteralPath "$db$end") { throw "an unfinished database file exists: $end" } }
    try { [IO.File]::Open($db, "Open", "Read", "None").Close() } catch { throw "the database is missing or still open in another program" }
    $copy = "$db.manual-backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Copy-Item -LiteralPath $db -Destination $copy
    if ((Get-FileHash -LiteralPath $db).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { throw "the backup is not identical" }
    "BACKUP OK: $(Split-Path -Leaf $copy)"
  } catch { "STOP: $($_.Exception.Message)" }
}
```

**Going back.** An older version refuses the updated database instead of damaging it. Close Boardroom, rename the updated file (keep it), give the copy the name `boardroom.sqlite`, start the
older version. Discussions held after the update are then only in the renamed file. Launch counts stay right, because the separate attempt record also counts and the larger number decides.

**Important limit of going back (fact, from the older code).** Until the first project is created, the way back is complete. Creating one adds `projects\` and `projects.jsonl` to
Boardroom's private folder. Older versions do not know these names, so they **switch live questions and the live Council off** until the two are gone. Simulated use continues. Deleting all projects in 016C
does not remove the two empty remains, and no code removes them. Architect (Review 071): the limit is accepted, and the automatic Council is verified first, before the first project is created.

## 5. Requirements

"Cloud" means passed with invented files and simulated Windows parts. A requirement with a Windows column in the [matrix](016B-requirements-and-acceptance-matrix.md) is accepted only after X0.

| Requirement | Cloud evidence | Open |
|---|---|---|
| PRJ-1, PRJ-2, PRJ-7 | PJ-24, PJ-35, PJ-44, E2E-P1 | One folder for each project in this version |
| PRJ-3, PRJ-6 | PJ-07, PJ-12, PJ-16, PJ-50 | X0; GitHub in 016F |
| PRJ-5 | PJ-41, PJ-45, PJ-48 (no path in log or report) | X0 report |
| SNP-1, SNP-12 | PJ-09, PJ-31 | X0 |
| SNP-2, SEC-5 | PJ-08, PJ-16; source identical in every test | X0; see section 7 on the helper |
| SNP-3 | PJ-11, PJ-12, PJ-14, PJ-51, PJ-52 | **X0 decides** |
| SNP-4, SEC-1 | PJ-01, PJ-02, PJ-06, PJ-08, PJ-10, PJ-25 | X0; the second screening is the viewer, the Reader follows in 016D |
| SNP-5, SNP-6 | PJ-08, PJ-15, PJ-24, PJ-27 | X0 |
| SNP-7, SEC-10 | PJ-18 to PJ-20, PJ-32 | X0 (permissions). Conversation database: 016D-2 |
| SNP-8, SNP-10 | PJ-26, PJ-36 | – |
| SNP-9, SEC-11 | PJ-19 to PJ-23, PJ-30, PJ-31, PJ-34 | X0 has no forced end; see section 7 |
| SNP-11 | PJ-33, PJ-34 | X0 |
| SNP-13 | PJ-13, PJ-27 | X0 |
| SEC-4 | PJ-04, PJ-15, PJ-36, PJ-53 | X0 (speed) |
| SEC-8 | PJ-41, PJ-45 | X0 report |
| HIS-7 | PJ-01, PJ-08 | X0 |
| PRM-1, PRM-6 | PJ-24, PJ-28 | – |
| UI-1, UI-2, UI-3 (small forms), UI-11 | E2E-P1 to E2E-P3 | Questions, conflicts, memory: later phases |

## 6. Tests

Linux, Node.js 24, simulated programs only.

The results on the present code are in [016C.1, section 7](016C.1-review-071-corrections.md#7-tests).

The first complete run of 016C failed in four places, all settled before its delivery:

| Test | Cause | Correction |
|---|---|---|
| R28 and s07 | They expected the old version number of the readiness tool, raised here because its list of known names changed | Expected values |
| LV-84 | It rebuilds an old database by hand and did not know the new tables | The test also removes the four tables of migration 8 |
| LV-07 | It checks the exact form in which the application start builds the live service; 016C had renamed a variable | The start module, not the test |

## 7. Limitations and uncertainties

**Not proven until X0 has run:** the listing helper, long paths, Windows marks, inherited permissions, link checks, file times (a changed time without changed text could report a file as "changed"), deletion
and speed on Windows.

| # | Point |
|---|---|
| 1 | **A helper process.** Node cannot read the Windows mark "exists only online". One fixed PowerShell process lists names and marks. Its script never changes, no path is put into it, and it cannot open a file. Specification SNP-2 says that capture starts no program of the project: that holds. But "no process at all" is not true on Windows |
| 2 | Reading may update a file's "last opened" time, if Windows is set to record it |
| 3 | A folder can be captured while someone edits it. Each file is consistent; the folder as a whole may be mixed. The browser says so |
| 4 | Only UTF-8 is read. UTF-16 files are left out as unsupported |
| 5 | A change that only concerns a withheld line is not shown as a change, so that nothing about a secret is revealed |
| 6 | Deleting removes the text from Boardroom's file, and SQLite overwrites its place there (`secure_delete`). The drive itself, backups and restore points may still hold old copies |
| 7 | If Boardroom is ended exactly between creating the shared `projects` folder and noting it, projects stay unavailable and the folder needs a look by hand. It is never adopted |
| 8 | A forced end can leave SQLite's own journal beside a snapshot file. SQLite completes it at the next opening, and deleting the project removes it. Tested only with simulated ends (PJ-30, PJ-34); X0 forces none |
| 9 | The conversation database is still outside the private folder and holds the folder path (C-Q4) |
| 10 | **A short gap stays between the last question to Windows and the opening of a file.** Text from an exchanged file is not taken; a download from a cloud service in exactly that moment is not prevented ([016C.1, section 2](016C.1-review-071-corrections.md#what-remains-open-a-short-gap)) |
| 11 | X0 cannot show a real cloud file ([procedure, section 4](016C-X0-windows-snapshot-check.md)) |

**Risk:** if X0 finds that a protection does not work on Windows, projects must not be used there until it is corrected. Everything else in Boardroom is independent of it.

## 8. Deviations

- `tools/native-attempts/run.ts` and two of its support files got parameters, so that X0 uses the same reviewed session instead of a copy. The attempt suite's behavior is unchanged (132 tests of `test:attempts` pass).
- X0 is in `tools/native-projects/`, not in `tools/project-check/` as the roadmap proposed, to match the existing suites.
- `src/readiness/home-init.ts` knows two more names in the private folder (planned in the roadmap). Its other rules are unchanged.

**Dependencies:** none added, at the root or in `web/`. **Native programs, provider arguments, budgets, provider homes:** unchanged.

## 9. Screenshots

Taken in the cloud with the invented project "Bakery planner" and simulated permissions; the path shown is a cloud path.

| | |
|---|---|
| ![New project](016C-screenshots/01-new-project.png) | ![Choose the folder](016C-screenshots/02-choose-folder.png) |
| ![Connected](016C-screenshots/03-connected.png) | ![Scope review](016C-screenshots/04-scope-review.png) |
| ![Snapshots](016C-screenshots/05-snapshots.png) | ![Withheld line](016C-screenshots/06-withheld-line.png) |
| ![Text search](016C-screenshots/07-text-search.png) | ![Refresh](016C-screenshots/08-refresh.png) |
| ![Overview](016C-screenshots/09-overview.png) | ![Permissions](016C-screenshots/10-permissions.png) |
| ![Not available yet](016C-screenshots/11-not-available.png) | ![Delete a snapshot](016C-screenshots/12-delete-snapshot.png) |
| ![Narrow window](016C-screenshots/13-narrow.png) | |

## 10. Next steps (recommendation)

1. Architect review of the pull request, then Eric's confirmation to merge.
2. Eric's separate authorization for one run of [X0](016C-X0-windows-snapshot-check.md), then review of its report.
3. A renewed Windows upgrade procedure with the backup of section 4. No real project before X0 is accepted.
4. **Next assignment: 016D-1**, the connection test between Claude and the read-only Reader. It is offline first; a real test launch needs Eric's own authorization. Before it: decision D-5 (Claude's model) and the real
   numbers of launches left on the PC (D-1).

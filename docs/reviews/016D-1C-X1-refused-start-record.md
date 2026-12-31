# X1: record of the refused start (2026-12-31, UTC)

**State: X1 has not taken place. No launch was used.** Basis: Architect Review 095, the code of `67b1542`, and a repetition with simulated parts in the cloud. Claude did not see the PC or the database itself.

## 1. What is known

| Fact | Source |
|---|---|
| X1 ended with exit code 2 and `attempt-journal-in-use` | Review 095 |
| A Boardroom server was open and has been stopped since | Review 095. Which version, and since when, was not reported |
| The database passed its integrity check; no attempt, investigation, permission, tool use, delivery or marker search in it | Architect, read-only inspection (Review 095) |
| No launch used: Claude 6, Codex 8, Grok 5 | Review 095; agrees with the code (section 2) |

## 2. What the code did

Only one Boardroom at a time may hold the attempt record. A server takes that lock at its first readiness check and keeps it until it is closed. The refusal is therefore the protection working as designed, **not a defect**.

| Step of `--run` | Done? | Trace |
|---|---|---|
| Version, approval number, permitted values checked | Yes, right | None |
| Database created with all its (empty) tables | Yes | `data\investigation-x1.sqlite` |
| Mark "this window uses the database" | Set, and removed at the end | None if it ended normally |
| Checks of program, folder, billing, work folder | Yes. The record is opened only after all of them passed | None |
| Attempt record opened | **No: refused here** | The record was neither read nor written |
| Invented project and permission to send entered | Not reached | – |
| Investigation begun, Reader opened, program started | Not reached | – |

## 3. Can the database be used again?

**Yes, on one condition: it is proven equal to a new one directly before the use.** Reasons:

1. The code enters the first row only after the point of the refusal. A database from this refusal therefore holds nothing but its form.
2. It gives no advantage: the limit of one launch counts in the attempt record, not in this database (test IN-77, also with a new database).
3. The alternative, a new database, would need the existing one to be moved or deleted. That would touch evidence.
4. The repetition with simulated parts: refused with the same code, exit code 2 and no start; the database then passed the check below; the same database was used and X1 ended with `answered` after one simulated start; a further start was refused with `investigation-launches-used`.

The check in the [recovery procedure](../milestones/016D-1C-X1-recovery-procedure.md) opens the file read-only and compares it with a database that the same version creates in memory: integrity, references, form, form steps, and **zero rows in every other table**, not only in the six that were inspected. Its SHA-256 must be the same before and after. A copy is kept before the use, because X1 will write into the original.

## 4. What the X1 procedure lacked

It said "Boardroom is closed", and nothing checked it. The recovery procedure looks in two ways, in part A and again as the last step before the start:

| Way | Finds | Does not find |
|---|---|---|
| Command lines of all `node.exe` | Every open Boardroom server, also one that has not taken the lock yet | A server started under another program name |
| Name of the lock among the named pipes of Windows (listed, not connected to) | Whoever holds the lock, whatever its name | A server that has not taken it yet |

An answer that is missing or incomplete stops. The lock itself stays the last protection.

## 5. Unchanged

Source code, version and fingerprint `08499e784f4e2c1d`, approval number, limits, budgets, the one launch, the marker search, A-078-01 to A-078-03, the evaluation criteria. X1 was authorized once; because the procedure excludes a second try, part B needs a new written authorization.

## 6. Checked, and not checked

- Rehearsal of both blocks with PowerShell 7.4 on Linux, the real check of the database, and a stand-in for the start and for the two Windows questions: 36 cases (open servers in four forms, incomplete answers, eight wrong states of the database, wrong version, second start), all as intended after one correction to a rehearsal case and clearer messages. The committed X1 command was not started.
- **Not run on Windows PowerShell 5.1:** the listing of the pipes and the command lines. If one of them does not work there, part A stops without using anything.
- **Not looked at by part A:** the attempt record. X1 reads it itself before the start and refuses if an earlier attempt is unresolved, for example because the server was ended by force during a question.

## 7. Suggestion for later (not built)

The X1 command could say in plain words that a Boardroom is open. That would change the source version and the confirmation, so it does not belong to this recovery.

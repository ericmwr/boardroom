# Assignment 010A: provider-home initialization

Cloud implementation and simulated tests only. Base `455b60f`. **No home was
created on Eric's PC, nobody signed in, no provider was started, and no Windows
permission was changed.** Source fingerprint: `6944d8b9c7077490` (299 files) since
010A.1, with 010B merged in; it was `8f4a515ad3c63ab5` for 010A alone.
Sections 1 to 6 describe 010A; section 7 is the correction 010A.1.

## 1. Owner decisions recorded (Eric, 2026-12-25)

| Decision | Meaning | Recorded in |
|---|---|---|
| **ADR-005, E-11** | Dedicated provider homes | [ADR-005](../decisions/ADR-005-dedicated-provider-homes.md), now Accepted |
| **10A-1** | Claude Code's home first | ADR-005 note |
| **E-5** | Remove a completed attempt folder after its result is decided, subject to quarantine | [ADR-007](../decisions/ADR-007-runtime-work-root-and-attempt-isolation.md) note |
| **E-6** | Quarantine rules of ADR-007, section 12 | ADR-007 note |
| **AM-5** | A temporary folder of its own for every attempt | ADR-007 note |
| **ADR-007** | Accepted with ADR-008 | ADR-007, ADR-008, [index](../decisions/README.md) |

E-5, E-6 and AM-5 are only recorded here; 010B implements them. Still open:
E-9, D8, AM-6, the Claude executable identity and the call budget.

## 2. What was built

| Requirement | Behaviour |
|---|---|
| A-020-01, both detections before every write | The whole check is repeated before each of the writes, record lines included (010A.1): one new Windows probe answer, then Node's own check from the drive root down. A test records the order for every object: probe, check, write, probe, check, record line |
| Private Boardroom folder first | Must exist with exactly the private, inheritable permissions. Never created, adopted or repaired |
| Exclusive creation, verified one by one | Folder or file is created only if absent; a complete check verifies it, then its identity goes into the creation record |
| Stop on doubt | 30 fixed refusal codes, each with a plain sentence and the object concerned. No path, account name or found file name is printed |
| One provider | `--provider` is required; the other homes stay absent |
| Preview and authorization | `--init --provider claude` prints to the console and writes nothing. Creating needs `--apply --confirm=<fingerprint>`, and the source is checked again right before the first write |
| Interruption | Continued only when every existing object is in the record and unchanged |
| No personal configuration | Content comes only from the reviewed templates. Personal files are never opened |
| Confirmation | After creation a complete, separate readiness assessment must say home `INITIALIZED` and `PRIVATE`; otherwise "not confirmed", exit 1 |

Code: `src/readiness/home-init.ts` (all writes), `home-record.ts` (the
creation record, pure), `inherited-file.ts` (permission rule for files, pure).
`homes.ts` and `assess.ts` are now read-only; the old plan, its preflight and
its results are removed. Report schema 7, tool 0.7.0.

**Choices made here, for review**

1. **A creation record** (`Boardroom\provider-homes.jsonl`) is new. The marker
   alone cannot prove who made a folder: anyone could write one. Without a
   record, "proven Boardroom-created" could not be decided after an
   interruption.
2. **A crash in the moment between a creation and its record line** leaves an
   object that is not proven. It is refused, not adopted. The manual way back is
   in [rollback.md, section 3](../readiness/rollback.md).
3. **`--init` only works in the default location on Windows.** `--root` stays for
   discovery.
4. **Missing or edited files are no longer written again.** The old code
   recreated a missing template; that contradicts "unchanged objects only".
5. Initialization and work-root creation share the existing writer lock.
6. Any unknown entry in the Boardroom folder stops the run, also a
   `state-set-aside` left by a manual recovery.

## 3. Manual recovery corrected (Architect Review 045)

The table said "use the first row that matches", but the row for a damaged
journal came last. A damaged journal with a folder present matched case B, and
without a folder case C, before the stop. Now the evidence is judged first, in
its own table; anything but an intact or absent journal ends the recovery, and
each case repeats the condition. S4-C11 checks the document and the real output
for both situations.

## 4. Tests

| Suite | Result (cloud, Node.js 24.24.0) |
|---|---|
| Typecheck | Clean |
| Readiness | 416: 410 passed, 0 failed, 6 skipped |
| S3 | 1,058: 1,055 passed, 0 failed, 3 skipped |
| M0A | 196: 195 passed, 0 failed, 1 skipped |
| CI policy | 14 passed |
| Application (`test:app`) | 35 passed |
| Server (`test:web`) | 25 passed |

The skipped tests need Windows, another user or the cross compiler, as
before. The browser suite (`test:e2e`) was not run: nothing in the application
changed. New: R38 (all branches above, 96 checks with subtests) and s48. R17
(old revalidation) is replaced by R38; R06 to R12, R16, R19, R22, R23, R25,
R28, R31, R33, s07 and s47 were adapted.

**Dependencies, native binaries, workflow:** unchanged. The attempt lifecycle,
launcher and all files of 010B: untouched.

## 5. Limitations and risks

- **Simulated evidence only.** Real inherited permissions on `providers\` and
  its files, the named-pipe lock in this command and the real profile chain are
  first seen in 010C. The file rule equals the one the accepted S3 suite uses.
- Windows gives Node.js no way to hold a folder during a creation. A
  replacement in that moment is found by the next check, not prevented. Only
  Eric's own programs, SYSTEM and Administrators could do it.
- The creation record protects against mistakes, not against a program that
  runs as Eric.
- If Claude Code later changes `settings.json` itself, the home is reported as
  `MODIFIED`. To be checked in the sign-in assignment.
- A later template change needs a migration plan for existing homes.

## 6. Next

1. Architect review, then Eric's merge.
2. 009C must be finished on the PC.
3. [010C](010C-windows-claude-home-procedure.md): preview, stop, one creation.
   The same document lists what the sign-in and the first real Ask still need.

## 7. Assignment 010A.1 (Architect Review 046)

Review 046 accepted the creation record, the interruption policy, the refusal to
rewrite changed files and Claude-only initialization. It kept one finding.

**A-046-01, confirmed and corrected.** After creating an object, the code added
its record line and only then repeated the complete check. The line is a write
too, so A-020-01 was not complete. The order for every object is now:

1. complete check;
2. exclusive creation;
3. **complete check again**: new Windows probe answer, Node's own check from the
   drive root down, unchanged identities, permissions, and the record exactly as
   this run left it;
4. record line, with the existing identity check on the opened record file before
   the first byte;
5. complete check, before the next object or before success is reported.

**The object without a line.** In step 3 the check is told which one object this
run has just created. That object must be there with the identity and content
from its own creation and pass every rule for recorded objects. Any other object
without a line is refused, also inside the new folder. If step 3 refuses,
nothing more is written, so the new object stays unrecorded and the next run
refuses it (choice 2 in section 2, unchanged).

**The record file's own first line** is part of its creation: the same exclusive
call writes it. Its check follows directly.

**Regression tests (R38):** 15 new cases between creation and record line:
changed or redirected folders above (each detection alone), changed
permissions on Local, the Boardroom folder, the record and the new object;
record replaced or extended; the new object replaced; other objects appearing.
Each asserts that nothing was written after the change. The case "record
replaced after the check" proves that the opened-file check still works.

**Tests on the merged code** (cloud, Node.js 24.24.0; typecheck clean):

| Suite | Result |
|---|---|
| Readiness | 435: 429 passed, 0 failed, 6 skipped (R38: 115 passed) |
| S3 | 1,058: 1,055 passed, 0 failed, 3 skipped |
| M0A | 196: 195 passed, 0 failed, 1 skipped |
| CI policy | 14 passed |
| Attempt folders (010B) | 92 passed |
| Application (`test:app`) | 35 passed |
| Server (`test:web`) | 25 passed |

The browser suite was not run: the application did not change.

The checks add four Windows probe runs to the creation of Claude
Code's home. A
replacement between a check and its write remains possible in principle, as in
section 5; the next check finds it.

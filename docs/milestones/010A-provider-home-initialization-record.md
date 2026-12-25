# Assignment 010A: provider-home initialization

Cloud implementation and simulated tests only. Base `455b60f`. **No home was
created on Eric's PC, nobody signed in, no provider was started, and no Windows
permission was changed.** Source fingerprint: `8f4a515ad3c63ab5` (291 files).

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
| A-020-01, both detections before every write | The whole check is repeated before each of the writes: one new Windows probe answer, then Node's own check from the drive root down. A test records the order probe, check, write, record line, probe, check for every object |
| Private Boardroom folder first | Must exist with exactly the private, inheritable permissions. Never created, adopted or repaired |
| Exclusive creation, verified one by one | Folder or file is created only if absent; its identity goes into the creation record at once; the next check verifies it before anything else is written |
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

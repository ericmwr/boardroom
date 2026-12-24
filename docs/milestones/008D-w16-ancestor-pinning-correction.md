# 008D — W16 ancestor pinning: root cause, correction and remaining Windows verification

> **Update (008F).** Merged with PR #31 (`57f2756`). S3-W16 **passed on
> Windows** in 008E (2026-12-23), so F-008D-1 is closed. Sections 6 and 7 are
> superseded by the
> [008F record](008F-w05-correction-and-stage-d-consolidation.md); its D-7 and
> D-8 texts are consumed. Text below unchanged.

| Item | Value |
|---|---|
| Assignment | 008D — Correct W16 Windows ancestor pinning |
| Base | `main` `d405a1725e5cca48a278f273c09b047cdba74470`, fingerprint `6df3502a9bb1598a` (both verified before work) |
| Branch | `claude/project-thread-3n5n3t` |
| Not done | No Windows execution, no CI dispatch, no provider call, no application or UI change, no recovery work |
| Status | Stopped for Architect review. Not merged. **Windows rename protection is not yet verified** |

## 1. Windows evidence (supplied by Eric; reports not inspected by Claude)

| Run | Result |
|---|---|
| 008B, `6df3502a9bb1598a` | A, B, C1, baseline E PASS; stage C PASS (four cases) |
| 008C stage D `D-20261222T160336Z` | Exit 1. W02, W03, W04, W06, W07, W09, W11 PASS; **W16 FAIL**; nine cases not run |
| 008C stage E `E-20261222T160359Z` | W18, W19 PASS; no leftovers, no unresolved process; ten reports, zero findings; run container removed |

W16 reported: rename of the pinned parent **succeeded**; helper `created
(verify ok, linkCount 1)`, exit 0, streams clean. D-7 and D-8 for
`6df3502a9bb1598a` are consumed.

## 2. Root cause

### F-008D-1: the pins took no part in sharing checks (product defect)

| Class | Statement |
|---|---|
| **Confirmed** (source) | Every ancestor was opened with `FILE_READ_ATTRIBUTES \| READ_CONTROL \| SYNCHRONIZE`, sharing read and write but not delete |
| **Confirmed** (Microsoft specification) | [MS-FSA 2.1.5.1.2.2](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fsa/8c0e3f4f-0729-49f4-a14d-7f7add593819): an existing open counts in the sharing check **only** if it was granted at least one of `FILE_READ_DATA`, `FILE_EXECUTE`, `FILE_WRITE_DATA`, `FILE_APPEND_DATA`, `DELETE`. The section covers streams **and directories**. None of the three rights above is in that list |
| **Follows** | Leaving out `FILE_SHARE_DELETE` had no effect: a rename, which opens the folder for `DELETE`, was not refused |
| **Confirmed** (native) | The rename succeeded in 008C, as this rule predicts for any timing |

`FILE_LIST_DIRECTORY` is the directory name of `FILE_READ_DATA` (0x1).
With it, the same rule returns `STATUS_SHARING_VIOLATION` to an opener
that wants `DELETE`.

Why only the immediate parent was exposed (documented, not observed
natively): [MS-FSA 2.1.5.15.11](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fsa/87f86c9b-6c2a-4803-84b7-131a74a434fa)
refuses to rename a directory that contains open files. Each higher
ancestor had its pinned child open beneath it; the immediate parent had
nothing open until the new folder existed. W16 tests that parent.

### F-008D-2: W16 did not prove its timing (test defect)

| Class | Statement |
|---|---|
| **Confirmed** (source) | The case slept 700 ms after sending `go`. The helper gave no sign that it had pinned, so a slow start could have put the rename before the pins |
| **Confirmed** (source) | It accepted any refusal code, so a refusal unrelated to the pins would have passed |
| **Not determinable** | Whether the pins were held at the moment of the 008C rename. It does not change the conclusion: F-008D-1 alone explains the result, and correcting only the timing would leave the defect |

Consequence for earlier claims: N7 was never true for the immediate
parent between pinning and creation. A parent swapped in that window
would have been caught only afterwards, by the writer's comparison of
the chain with C0. No real work root was ever created (S4 is not
authorized).

## 3. Correction

| Part | Change |
|---|---|
| `helper.c`, both variants | Ancestors are opened with `PIN_ACCESS` = `FILE_LIST_DIRECTORY` plus the three previous rights. A compile-time assertion requires a right that takes part in sharing checks. No fallback: if an ancestor cannot be opened this way, the helper refuses before creating |
| Test variant only | New fault `signal-after-pin`: after the chain is pinned and equals the authorized chain, the helper writes `{"protocol":2,"phase":"pinned"}`, holds the pins 2 s and continues. `pause-after-pin` is unchanged (S3-W24 uses it) |
| `helper-native.ts` | Three output lines are allowed for that one test fault; production stays at two |
| S3-W16 | Renames only after the `pinned` line and passes only on the evidence below |

**Why this right.** `FILE_LIST_DIRECTORY` and `FILE_TRAVERSE` are the only
two that take part without allowing a change. Both are in the ordinary
"read and execute" permission. The list right is the one the helper
already used, with the same sharing mode, on the folder it creates.

**W16 evidence rule** (`support/pin-evidence.ts`), an order of events
and not a delay:

1. the `pinned` line arrived before the attempt;
2. the rename was refused with a sharing violation (`EBUSY`);
3. the target was still absent after the attempt (the helper releases its
   pins only after creating it);
4. the same helper then created and verified the target, exit 0, clean
   streams.

Anything else fails the case. The 2 s hold only makes room for the
attempt: if it were too short, condition 3 fails, never passes.

**Unchanged:** descriptor and privacy, confinement, chain identity
comparison (N14), the single exclusive `CreateDirectoryW`, provenance and
cleanup, protocol 2 and helper version `2.0.0` for production.

**Dependent cases inspected.** W17 and W07 open their chains with the new
right; expected outcomes unchanged. W24 relies on the pause to keep the
helper alive, not on the pins. Two helpers (W05, W26) could pin the same
folders at once: their sharing is compatible. Cleanup starts only after every helper
has ended, so a pin cannot block it. The containment launcher does not
pin folders.

## 4. Cloud tests

| Suite | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run test:all` | PASS: M0A 196/196; readiness 314 passed, 6 skipped (Windows only); S3 954/954; CI 14/14 |
| `test:app` / `test:web` / `test:e2e` | 35/35, 25/25, 7/7 |
| Both `build.sh --check` | Byte-identical (also from a clean copy at another path) |

New s43 checks the pin access read from `helper.c` against a model of the
Microsoft rule (the old access reproduces the 008C result, the new one
gives a violation), the order signal, attempt, result, that nothing runs
without the signal, the two-line production limit and every failing
branch of the evidence rule. Compiling `helper.c` with the old access
fails at the assertion. **The model is not Windows evidence.**

## 5. Binaries, pins and fingerprint

| Identity | Before | Now |
|---|---|---|
| Production helper | `9cf14beee3a2f4ba…`, 17,408 bytes | `b3c3bc096e9c416b3ba1a7f62e850f5181f9e4c2d0e221f2b2d58f51f8ee4768`, 17,408 bytes |
| Test-variant helper | `7c2778fb97b23969…`, 19,968 bytes | `d3feebed9e15dec8c4ae027ad4550c00e23e76148f817609ed713af45a425e34`, 20,480 bytes |
| Containment launcher | `85abf9ff63c85e26…` | Unchanged |
| Native suite | 0.6.0, `008A` | 0.7.0, `008D`, report schema 5 |
| Source fingerprint | `6df3502a9bb1598a` (271 files) | **`42fd2ce00f39f997`** (273 files) |

## 6. Which earlier Windows evidence needs revalidation

| Evidence | Needed again? |
|---|---|
| Stage A (W01) | Yes: new identities |
| Stage B (W21, 008B) | No: read-only, same PC, its code did not change |
| C1 (W20) | Yes: covered code and tests changed |
| Stage C (W22, W23, W27, W30) | Yes: every folder is made by the rebuilt test variant, and stage D requires it |
| Stage D passes of 008C (W02, W03, W04, W06, W07, W09, W11) | Yes: they ran the replaced binaries. They remain history |
| W16 and the nine cases not run (W05, W12, W13, W17, W24, W25, W26, W28, W29) | Yes: no passing native evidence |
| Stage E (W18, W19) | Yes, once after stage D: it describes a run |

## 7. Shortest defensible Windows verification

Proposed; the Architect decides, and nothing here is authorized. Commands
are in the [guide](005B.3E-S3.4-windows-verification-guide.md), already
updated to the new identities. One new folder, one window:

| # | Guide step | Expected |
|---|---|---|
| 1 | 0 to 3: download, check, install, stage A | Three hashes and fingerprint as in section 5; exit 0 |
| 2 | 5: C1 | `Overall: PASS`, exit 0 |
| 3 | 7: stage C | Four PASS, exit 0 |
| 4 | 8: stage D | 17 cases; W16 reads `chain reported pinned: yes; … refused (EBUSY); … absent; helper created (verify ok…`; **exit 6** (only W24 `w24b` kept) |
| 5 | 9: stage E | W19 PASS with 6 reports checked; W18 lists only the declared `w24b` folders |

Stop at the first result that differs, run stage E, remove nothing and
send the reports. Afterwards, as before: Architect review, a separate
written removal of the declared folders, and one final stage E.

Left out compared with the guide, for the Architect to accept: stage B
(section 6), the baseline stage E and the one after stage C (stages C and
D themselves refuse to start on any leftover), and the two intermediate
review stops (stage D itself refuses without a complete stage C pass of
the same code). This needs D-7 and D-8 given together with the run
assignment. If the Architect prefers the stops, the guide applies as
written.

**What it will and will not show.** Stage C is the first use of the new
right on the real drive root, `Users`, profile and Local folders. W16
shows that the immediate parent cannot be renamed. Higher ancestors use
the same open call and are not renamed by any test, on purpose.

### Authorization texts (copy-ready, **not approved**)

Valid only for the merged revision with exactly this fingerprint; any
later covered change voids them.

> D-7 (008D): I authorize one S3.5 stage C run of Boardroom source fingerprint 42fd2ce00f39f997 on my PC, from a normal (not elevated) Windows PowerShell 5.1 window, in the newly downloaded folder in which stage A and C1 passed, using exactly the command `npm.cmd run native:s3 -- --stage C --confirm-native-run=42fd2ce00f39f997 --stage-c-private-creation-approved=42fd2ce00f39f997:d3feebed9e15dec8`. Only the pinned test-variant helper with SHA-256 d3feebed9e15dec8c4ae027ad4550c00e23e76148f817609ed713af45a425e34 may create, only one new run folder %LOCALAPPDATA%\br-s3-<24 random characters> and one case folder b-<24 random characters> per stage C case inside it, each with the private descriptor only. Inside them the cases may use a temporary named pipe, fixture journals and test-owned Node processes. Only objects this run proves it created may be removed, one at a time and non-recursively. Nothing that existed before may be changed or removed; the 20 acknowledged %TEMP% names may be read by name only. This does not authorize a second stage C run, a weakened or null descriptor, a real work root or any provider command.

> D-8 / E-2 (ii) (008D): I approve one S3.5 stage D run of Boardroom source fingerprint 42fd2ce00f39f997 only, from the same window type and the same folder, using exactly the command `npm.cmd run native:s3 -- --stage D --confirm-native-run=42fd2ce00f39f997 --e2ii-approved=42fd2ce00f39f997`, and only after the latest stage C run in that folder passed completely with the same fingerprint and executables (test variant d3feebed9e15dec8, production helper b3c3bc096e9c416b, launcher 85abf9ff63c85e26). It may create its own new run folder and case folders under %LOCALAPPDATA% with the private descriptor, and inside those case folders only, folders with the private descriptor or one of the four fixed test descriptors extra-users-read, not-protected, deny-user-ea and owner-rights. A null DACL, an empty DACL and no-user-entry may never be created. It may use fixture journals, a temporary named pipe, junctions between its own test folders and its own test processes, may attempt to rename only its own test folders, and may remove only what it proves it created, non-recursively. The declared S3-W24 folder w24b, its case folder and its run folder are kept until a separate written instruction names them. Nothing that existed before may be changed. This does not authorize a second stage D run, elevation, a real work root, recovery operations or any provider command.

## 8. Open points

| ID | Point |
|---|---|
| F-008D-1 | Open until native S3-W16 passes on the new fingerprint |
| F-008D-3 | The helper now refuses in two new situations, both before creating anything: another process already holds an ancestor open for deletion or without read sharing (`os-error`, `win32` 32), or an ancestor grants attribute reading but not listing (`access-denied`). There is no retry. Neither is expected on a standard profile; stage C will show it |
| F-008D-4 | A handle opened by an unrelated program without delete sharing could also cause `EBUSY`. The 008C run, where the same rename of the same kind of folder succeeded, is the control; no extra deliberate rename was added |
| F-008A-1 | `test:app` M1-43 on Windows: unchanged, outside this assignment |

Deviations from the assignment: none. Dependencies added: none.

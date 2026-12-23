# 008F — W05 correction and consolidated remaining Windows verification

| Item | Value |
|---|---|
| Assignment | 008F — Correct W05 and consolidate remaining Windows verification |
| Base | `main` `57f2756ad9ee610c449c4a8cb1c31f3f5936f0e4`, fingerprint `42fd2ce00f39f997` (both verified before work) |
| Branch | `claude/project-thread-w4fu75` |
| Not done | No Windows execution, no CI dispatch, no provider command, no recovery operation, no binary change, no merge |
| Status | Stopped for Architect review. **The corrections have no Windows evidence yet** |

## 1. Windows evidence of 008E (supplied by Eric; reports not inspected by Claude)

| Run on `42fd2ce00f39f997` | Result |
|---|---|
| A, C1, stage C | PASS |
| Stage D `D-20261223T101606Z` | W02, W03, W04, W06, W07, W09, W11, **W16**, W17 PASS; **W05 FAIL**; W12, W13, W25, W26, W28, W29, W24 not run |
| Stage E | W18, W19 PASS; no leftovers, no unresolved process; six reports, zero findings |

**W16 is verified on Windows** (F-008D-1 and N7 for the immediate parent):
`chain reported pinned: yes`; `rename of the pinned parent: refused
(EBUSY)`; `target right after the attempt: absent`; `helper created
(verify ok, linkCount 1)`; `exit 0; streams clean`. The helper binaries
are unchanged since, so this observation stays valid for them.

W05, exactly:

```
A: refused not-continuable (T6 UNCERTAIN)
B: refused not-continuable (T6 UNCERTAIN)
journal: 0 records, 0 workroot-created, lines NOT WHOLE
FAIL: not exactly one creation reached ready
```

D-7 and D-8 for `42fd2ce00f39f997` are consumed.

## 2. W05 root cause

**The test harness. Production refused correctly.** It has two causes in
sequence; the first produced the 008E result, the second would have
failed W05 again after correcting only the first.

### F-008F-1: the instruction-name rule looked at the real profile

Fixture work roots live in the real profile on purpose (design R). The
validator refuses any work root below a folder holding a provider
instruction or configuration name (rule V8: `CLAUDE.md`, `.claude`,
`.codex`, …). For the separation rule (V5) the suite already uses fixture
anchors; for V8 it did not. So V8 found the provider files of the real
profile, failed, and the disk state became `uncertain`. T6 then refused,
as it must.

| Class | Statement |
|---|---|
| **Confirmed** (source) | A V8 failure is the path to `T6 UNCERTAIN`; the reason was then discarded |
| **Confirmed** (earlier native evidence) | The profile holds `CLAUDE.md` and other listed names ([readiness run 1](../reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md)) |
| **Confirmed** (simulation) | One listed name above the fixture reproduces the four W05 lines exactly; removing it removes them (s44; section 5) |
| **Inferred** | That V8, and no other rule, refused in 008E: the report did not record the rule. Elimination: the probe, links, owners, rights and the missing-folder path worked on the same chain in the same run (W16, W27, journal bootstrap); a V5 failure refuses earlier, at the session check |

**Confidence: very high.** Not certain, because the native
report did not name the rule. The next one does.

### F-008F-2: the created folder was registered before its proof existed

The suite registers the new folder so that the marker may be written in
it. It did so at two points: after the helper's result, when the journal
does not yet name the folder, and after the `workroot-created` record. The
first registration was final and said "not proven", so the marker write
was refused (`marker-failed`) and the folder could not be removed: every
case that completes a creation would have failed, several with exit 3.
**Confidence: confirmed** in simulation and source.

### The questions of the assignment

| Question | Finding |
|---|---|
| T6 observation and classification | Correct. The lost reason was a reporting gap, now closed |
| Missing-directory handling | Correct: an absent work root is `absent`, both detections agreeing |
| Fixture world, child environment | F-008F-1. The children receive the same fixture anchors; no environment fault |
| Journal initialization and trust | Correct. The journal was created and trusted, and **empty**. "NOT WHOLE" was a wrong label for an empty file |
| Probe and native inspection | Correct |
| Synchronization | Not involved: each writer refused alone, one after the other |
| Simulated versus real | The simulated drive has no provider files above the work root, and simulations did not run the case bodies |

## 3. Remaining cases

All seven share the routine, so all would have failed on F-008F-1.

| Case | Further finding | Now |
|---|---|---|
| W12 b, c, e | F-008F-2 | Corrected |
| W12 d | **F-008F-3:** a writer that dies while writing the marker sent its proof of creation only afterwards. The half-written marker would have been left without proof: undeclared leftover, exit 3, another manual recovery like W10 | Corrected: the proof is registered before the content is written |
| W13 | F-008F-2 | Corrected |
| W25 | None (it would have reported `INVALID` because of V8). The writer is ended by the test and its helper ends with it | Unchanged |
| W26 | F-008F-2. The second writer may report `writer-busy` after about 5 s and is then retried once, as designed | Corrected |
| W28 | F-008F-2 | Corrected |
| W29 | F-008F-2 (it would have stopped in the wrong state, D5 instead of D6) | Corrected |
| W24 | F-008F-2 for `w24a`; and **F-008F-4** below | Corrected; one disposition open |

**F-008F-4 (W24, Architect disposition).** On Windows, Node keeps its
child processes in a job that ends them with it (Node 24 source, libuv
`process.c`). Ending the writer therefore normally ends its helper too.
Then no folder appears, nothing is preserved, and **stage D ends with exit
0, not 6**. That is safe and the case accepts it. But two claims will
probably stay `not credited` natively: "a fresh writer refuses while the
helper is alive" and "an orphaned helper's folder is not adopted". Both
hold in simulation. Recommendation: accept them as simulation evidence,
because Windows itself prevents the state. If the helper does survive, the
case works as before: `w24b` is kept and stage D ends with exit 6.

## 4. Corrections

| Part | Change |
|---|---|
| `test/native-s3/support/fixture-io.ts` (new) | V8 is not evaluated in the folders **above the run container**: only the listed names, only directly in those folders, answer "absent". Links, owners, rights and real path there stay real, and inside the container V8 is real. Production code cannot select it (s44) |
| Registration | Only once the `workroot-created` record exists (cases and writer child) |
| `createFile` (fixture boundary) | Proof first, content second; withdrawn if the object is not the same afterwards |
| **Production, reporting only** | An `uncertain` disk state names its rule, and the T6 refusal carries it, for example `UNCERTAIN: … (the path failed the S2 rules (V8: …))`. Fixed texts and listed names, never a path. **What is refused did not change** |
| Case reports | Refusal and stop details of both writers; journal shown as absent, empty, whole, torn or malformed (`journal-state.ts`) |

Limits: the native rows still never prove V5 or V8 for a real location.
That remains S4.

## 5. Safe continuation

`--keep-going` already existed for stages C and D and already stopped on
unresolved processes, failed cleanup and undeclared leftovers. It is
**reused and tightened**, not replaced; without it a stage still stops at
the first failure.

| Rule | How |
|---|---|
| Continues only past an ordinary failure | Only a failed `expect` of the case. Any other exception, harness error, refused child or `BLOCKED` stops (new: `BLOCKED` and harness errors used to continue) |
| Cleanup and accounting confirmed; no unresolved process; nothing retained | Existing rules, plus: a process the case did not see end, a vanished object, a base without an account |
| Isolation intact | New: the Local chain and the run container are re-verified and the container must be **empty** before the next case |
| Prerequisites | Every case has its own base and journal. The shared ones (container, Local, helper) are verified again for each base |
| W24 last; a failed case stays failed | Unchanged; exit 1 whatever follows. An object kept by W24 is now also named in a failed run |

## 6. Regression results

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run test:all` | PASS: M0A 196/196; readiness 314 passed, 6 skipped (Windows only); S3 965/965; CI 14/14 |
| `test:app` / `test:web` / `test:e2e` | 35/35, 25/25, 7/7 |
| Both `build.sh --check` | Byte-identical |

New suite s44 (11 tests): the W05 reproduction and correction, the exact
scope of the V8 exception, unchanged refusal, the order of proof and
registration, proof before content, journal states, continuation.

**Rehearsal (simulation, not Windows evidence, not in the repository).**
In a throwaway copy, the eight routine case bodies ran on Linux with
translated paths, a simulated PowerShell probe and a simulated helper. No
Windows binary, native gate or real stage was used; the copy's stage check
was switched off, which the repository does not allow. The old code gave
the exact 008E lines. The corrected code passes all eight with provider
files present, with slow probes (0.6 s each), and with the helper either ending with its writer or
surviving it. Everything was removed except the declared `w24b` when the
helper survived. This is how F-008F-2 and F-008F-3 were found.

## 7. Identities

| Identity | Before | Now |
|---|---|---|
| Source fingerprint | `42fd2ce00f39f997` (273 files) | **`74aa843e49f1eee5`** (276 files) |
| Production helper | `b3c3bc096e9c416b` | **Unchanged** |
| Test-variant helper | `d3feebed9e15dec8` | **Unchanged** |
| Containment launcher | `85abf9ff63c85e26` | **Unchanged** |
| Native suite | 0.7.0, `008D` | 0.8.0, `008F`, report schema 5 |

## 8. Minimum remaining Windows verification

Proposed; nothing here is authorized. Commands are in the
[guide](005B.3E-S3.4-windows-verification-guide.md). One new folder, one
session:

| # | Guide step | Expected |
|---|---|---|
| 1 | 0 to 3: download, check, install, stage A | Identities of section 7; exit 0 |
| 2 | 5: C1 | `Overall: PASS`, exit 0 |
| 3 | 7: stage C | Four PASS, exit 0 |
| 4 | 8: stage D **with `--keep-going`** | 17 cases PASS; exit **0**, or **6** if W24 kept `w24b` |
| 5 | 9: stage E, once | W18 and W19 PASS, 6 reports (after exit 6, W18 lists only the declared folders) |

- **Stage C is needed:** stage D demands a stage C pass of the same
  fingerprint and folder (A-025-05).
- **Stage D runs whole:** there is no case selector. The nine passed cases
  need no new evidence for the helpers, but take only a few minutes.
- **Stage B, the baseline stage E, the stage E after stage C and the
  intermediate review stops** are left out, as in 008E.
- If a case fails, the other cases still run where that is safe, and one
  report shows every result. Send it; do not rerun.

If stage D exits 0 with every case `PASS`, no further native S3 run is
expected; S3 acceptance is then the Architect's and Eric's decision,
including F-008F-4.

### Authorization texts (copy-ready, **not approved**)

Valid only for the merged revision with exactly this fingerprint; any
later covered change voids them.

> D-7 (008F): I authorize one S3.5 stage C run of Boardroom source fingerprint 74aa843e49f1eee5 on my PC, from a normal (not elevated) Windows PowerShell 5.1 window, in the newly downloaded folder in which stage A and C1 passed, using exactly the command `npm.cmd run native:s3 -- --stage C --confirm-native-run=74aa843e49f1eee5 --stage-c-private-creation-approved=74aa843e49f1eee5:d3feebed9e15dec8`. Only the pinned test-variant helper with SHA-256 d3feebed9e15dec8c4ae027ad4550c00e23e76148f817609ed713af45a425e34 may create, only one new run folder %LOCALAPPDATA%\br-s3-<24 random characters> and one case folder b-<24 random characters> per stage C case inside it, each with the private descriptor only. Inside them the cases may use a temporary named pipe, fixture journals and test-owned Node processes. Only objects this run proves it created may be removed, one at a time and non-recursively. Nothing that existed before may be changed or removed; the 20 acknowledged %TEMP% names may be read by name only. This does not authorize a second stage C run, a weakened or null descriptor, a real work root or any provider command.

> D-8 / E-2 (ii) (008F): I approve one S3.5 stage D run of Boardroom source fingerprint 74aa843e49f1eee5 only, from the same window type and the same folder, using exactly the command `npm.cmd run native:s3 -- --stage D --confirm-native-run=74aa843e49f1eee5 --e2ii-approved=74aa843e49f1eee5 --keep-going`, and only after the latest stage C run in that folder passed completely with the same fingerprint and executables (test variant d3feebed9e15dec8, production helper b3c3bc096e9c416b, launcher 85abf9ff63c85e26). After an ordinary failed check it may continue with the remaining cases only under the conditions of the 008F record, section 5. It may create its own new run folder and case folders under %LOCALAPPDATA% with the private descriptor, and inside those case folders only, folders with the private descriptor or one of the four fixed test descriptors extra-users-read, not-protected, deny-user-ea and owner-rights. A null DACL, an empty DACL and no-user-entry may never be created. It may use fixture journals, a temporary named pipe, junctions between its own test folders and its own test processes, may attempt to rename only its own test folders, and may remove only what it proves it created, non-recursively. If the declared S3-W24 folder w24b is kept, it, its case folder and its run folder stay until a separate written instruction names them. Nothing that existed before may be changed. This does not authorize a second stage D run, elevation, a real work root, recovery operations or any provider command.

## 9. Open points

| ID | Point |
|---|---|
| F-008F-1 to F-008F-3 | Open until W05, W12, W13, W25, W26, W28 and W29 pass natively |
| F-008F-4 | Architect disposition of the two W24 claims |
| Test gap | Until 008F the native case bodies had never run before reaching Windows; that is why three harness defects waited behind each other. A permanent simulated rehearsal of the stage D cases would prevent this. Not added: it needs its own review, because today's rule is that these cases run on Windows only |
| F-008A-1 | `test:app` M1-43 on Windows: unchanged, outside this assignment |

Deviations: none from the restrictions. Dependencies added: none.

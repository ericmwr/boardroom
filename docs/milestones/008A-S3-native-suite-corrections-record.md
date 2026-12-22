# 008A — S3 native suite corrections: implementation record

| Item | Value |
|---|---|
| Assignment | 008A, S3 native suite corrections: recovery closeout and remaining verification preparation |
| Date, author | 2026-12-22, Claude (Lead Implementation Engineer) |
| Base | `main` `2b831a861f269152a552dadb71ae1b6d5e0cf56d`, fingerprint `aaaeb501a3a5c344` (269 files), verified |
| Branch | `claude/project-thread-v4xh3p` |
| New fingerprint | **`57e8049434192135`** (272 files) |
| Status | Cloud implementation complete. **Nothing native was run. Stopped for Architect review; not merged** |
| Companions | [Recovery closeout](../reviews/M0B-prep/008A-recovery-closeout-record.md); [remaining Windows plan](008A-S3-remaining-windows-verification-plan.md); [D-7/D-8 texts, not approved](005B.3A-S3-owner-decision-package.md#008a-d-7-and-d-8-for-fingerprint-57e8049434192135--copy-ready-not-approved) |

## 1. Summary

The two folder types that Windows would not let the suite verify or
remove are no longer created natively, and a cloud test stops a new one
from being added unnoticed. Two fault cases whose folder can never be
proven created moved to simulation. W24 runs last and is the only case
that may leave something behind. No production code, helper, launcher,
protocol, pin, cleanup rule or readiness rule changed.

## 2. Decisions implemented

| Decision | Implementation |
|---|---|
| 4C-1 | `empty-dacl` is excluded from `NATIVE_DESCRIPTORS`; the runtime guards refuse it. S3-W10 has no native case; its inventory row keeps the one Stage D Run 2 read-back as `nativeObservation`. Evaluator coverage stays (S3-L25, s24) |
| 4C-2 | `no-user-entry` excluded the same way. S3-W11 runs `deny-user-ea` and `owner-rights` and reports the third assertion as excluded. W10's observation is not transferred to it |
| 4C-3 | `test/s3/support/cleanability.ts` and s42 (section 4) |
| 4C-4 (P-b) | W12 part a and W14 are simulation only (s43); W12b to e unchanged; W24 last. A writer child may start the test variant only with `pause-after-pin`. Exit 6 logic unchanged; only `w24b` is declared |
| A-037-02 | New W24 assertion E (after-go): the orphaned folder was present after the helper's proven end, and the next writer classified it R2, refused it and recorded nothing. An absent folder still satisfies B but leaves E `not-observed`. Verdict logic unchanged |
| 4C-5 (E1) | Section 5 |
| 4C-7 | Deferred, untouched |

## 3. Coverage after 008A

| Count | Before | Now |
|---|---|---|
| Native rows | 30 | 30 |
| Required | 27 | **25** |
| Required, fully native | 26 | **23** |
| Required, partly native | 1 (W10) | **2** (W11, W12) |
| Simulation only | 1 (W08) | **3** (W08, W10, W14) |
| Optional / not testable | W17 / W15 | unchanged |
| Excluded assertions | 1 | 2 (W11 no-user-entry, W12 exit-after-create) |
| Stage D cases | 19 | 17 |
| Cases that may preserve something | W12, W14, W24 | **W24 only** |

Obligation N11, formerly also listed on W12 and W14, is carried by W16
and W24, which still run the test variant.

## 4. The cleanability screen

For every descriptor the suite may create, s42 computes the current
user's rights and requires what the helper's reopen, the probe and
`rmdir` ask for. It is stricter than the approved design where there is
doubt: allows count only for the user's own SID or OWNER RIGHTS; denies
count for every principal except SYSTEM; an OWNER RIGHTS entry replaces
the owner's implicit rights; the parent may supply only `DELETE` and
`READ_ATTRIBUTES`, never against a deny and never `SYNCHRONIZE`. No
included descriptor relies on a parent-supplied right.

It fails `empty-dacl` and `no-user-entry` for missing `SYNCHRONIZE`,
matching what Windows did. It also pins the closed list of native
descriptors, the agreement of `helper.c` with `descriptors.ts`, and the
absence of permission repair in cleanup.

**It is a screen of descriptor text, not removal evidence.** Only a
native run shows that Windows removes a folder.

## 5. Evidence carry-forward (E1)

Compared with `fc4cd60`, the revision of Stage D Run 2:

| Dependency of W02, W03, W04, W06, W07, W09 | Result |
|---|---|
| Six case bodies and their shared case helpers | Byte-identical |
| Descriptors they use (`private`, `extra-users-read`, `not-protected`) | Byte-identical |
| `native-env.ts`, `boundary.ts`, `container.ts`, `cleanup.ts`, `processes.ts`, `completion.ts`, `probe-entry.ts`, `file-inheritance.ts`, `exclusive-file.ts` | Unchanged |
| `src/workroot`, `src/readiness`, `src/m0`, `native/`, both helpers, launcher | Unchanged |
| `descriptors.ts` (two flags, comments), `descriptor-guard.ts` and `case.ts` (comments), `evidence.ts` (version, label), `inventory.ts` (W09 text), `run.ts` (texts), later stage D order | Changed; no effect on what these rows do or assert |

**Conclusion:** the Run 2 results of these six rows carry forward as
supporting history. They are never gate evidence for the new fingerprint,
and the rows run again as regression cases.

## 6. Findings

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| **F-008A-1** | Material, resolved by 4C-4 | The retired native bodies of W12a and W14 expected `R2` from readiness. Readiness never queries processes, so while a recorded helper has no outcome it answers `HELPER_UNRESOLVED` (status `EXISTS_NOT_OWNED`). Shown in simulation: both rows would very probably have **failed** natively | s43 asserts the real behaviour: readiness unresolved and never OK; `R2` only for a writer that proves the helper ended; refused both ways. The other native cases that read readiness were checked: none has a helper record without an outcome at that point. W24 uses the writer's classification with a process query and is not affected |
| F-008A-2 | Low | The 4C record (section 15.3) named S3-L07 as W12a's simulated coverage; S3-L07 covers an absent folder | s43 adds the case with a real folder |
| F-008A-3 | Low, open | The refusal text in `native-env.ts` cites only A-025-03 for all three excluded descriptors | Left unchanged so the file stays identical for E1 |

## 7. Tests (cloud, Node.js 24.24.0)

| Suite | Result |
|---|---|
| Typecheck | Clean |
| `test:all`: M0A | 196 passed |
| `test:all`: readiness | 320: 314 passed, 6 Windows-only skips |
| `test:all`: S3 | **935 passed** (921 before; s29, s42, s43) |
| `test:all`: CI policy | 14 passed |
| `test:app` / `test:web` / `test:e2e` | 35 / 25 / 7 passed |
| `build.sh --check`, helper and launcher | Byte-identical |

No test failed. `src/`, `web/` and `native/` have no change, so
application behaviour is unaffected.

| Requested focus | Where |
|---|---|
| Excluded descriptors; simulated evaluator coverage | s24, s26, s42 |
| Cleanability enforcement | s42 |
| W11 variants; W12 and W14 changes; W24 order; exit 6 | s43 |
| W24 evidence classification | s29 |
| Inventory | s24 |

## 8. Files

- **Created:** `test/s3/support/cleanability.ts`,
  `test/s3/s42-native-descriptor-cleanability.test.ts`,
  `test/s3/s43-stage-d-coverage-008a.test.ts`, this record, the closeout
  record, the Windows plan.
- **Modified (code):** in `test/native-s3/`: `cases/stage-d-helper.ts`,
  `cases/stage-d-routine.ts`, `children/writer-child.ts`, `inventory.ts`,
  `support/{case,descriptor-guard,descriptors,evidence,w24-evidence}.ts`;
  `tools/native-s3/run.ts`; `test/s3/` s24, s26, s29,
  `support/fake-mkdir-helper.ts`, `support/integration-world.ts`.
- **Modified (documents):** `CLAUDE.md`, `PROJECT_STATUS.md`,
  `CHANGELOG.md`, `ROADMAP.md`, the S3 matrix, the owner decision
  package, and status pointers in earlier records.
- **Dependencies introduced:** none.

## 9. Limitations, risks, deviations

- Eleven stage D rows (W05, W11, W12, W13, W16, W17, W24, W25, W26, W28,
  W29) have never run natively. A further test-side defect is possible.
- `deny-user-ea` and `owner-rights` pass the screen, but their native
  removal has not been observed.
- The removal of `w24b` is predicted to be ordinary, not proven.
- Deviations: the screen is stricter than designed (section 4), and the
  plan proposes no review stop between stages C and D.

## 10. Next steps

Architect review; merge by Eric; then a run assignment with D-7 and D-8,
and the [plan](008A-S3-remaining-windows-verification-plan.md).

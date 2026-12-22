# 008A — S3 native suite corrections: implementation record

| Item | Value |
|---|---|
| Assignment | 008A — S3 Native Suite Corrections, recovery closeout and remaining verification preparation |
| Base | `main` `2b831a861f269152a552dadb71ae1b6d5e0cf56d` (verified before work) |
| Branch | `claude/008a-s3-native-suite-corrections` |
| Changes | Native suite sources (`test/native-s3/`, `tools/native-s3/run.ts`), cloud tests (`test/s3/`), documents. **No change** to `src/`, `native/`, `web/`, the application, any binary or pin, `package.json` or the CI workflow |
| Restrictions kept | No provider invocation, installation or sign-in; no CI dispatch; no native stage, helper or recovery tool executed; no native fixture or work root created; no historical evidence modified; no application feature |
| Status | Stopped for Architect review. Not merged. Approves nothing |

Related: [recovery closeout](008A-w10-recovery-closeout.md),
[remaining Windows verification plan](008A-remaining-windows-verification-plan.md),
[investigation record](005B.3F.4C-stage-d-run-2-w10-investigation.md)
(sections 12 to 21 hold the approved designs).

## 1. Corrections implemented

| Decision | Implementation |
|---|---|
| **4C-1** retire native `empty-dacl` | `descriptors.ts`: `native: 'simulation-only'` (new value beside `included` and `excluded`), with the Stage D Run 2 read-back kept as `nativeHistory`. The S3-W10 native case is removed; inventory row S3-W10 is `simulation-only` with `historicalNative` (printed by `--list`). Removal is never credited |
| **4C-2** retire native `no-user-entry` | Same marking. S3-W11 creates `deny-user-ea` (`w11d`) and `owner-rights` (`w11o`) only and reports the retired variant under "Excluded from native execution" |
| **4C-3** structural cleanability screen | New pure module `support/cleanability.ts` (section 2) |
| **4C-4 (P-b)** | S3-W12 part a and S3-W14 removed from native execution (simulation: S3-L07, S3-L14); S3-W12 parts b to e kept; S3-W24 is the last stage D case and the only one with `mayPreserve` (`w24b`). The writer child's request type no longer admits the `exit-after-create` and `bad-output` faults |
| S3-W24 evidence | `w24-evidence.ts`: the scenario now records what it observed (`observed`); `creditW24Claims` turns the assertions A to D into named claims with a status `credited`, `unobserved` or `different-observation`; the case records each as its own report line beside the unchanged A to D assertions; the runner withdraws credit when the case's process settlement is not complete (`withdrawUnsettledClaims`). An `after-go` outcome with the target absent and classified R1 is a **different observation**, never the intended one; assertion A counts only when observed; no provenance is inferred from presence |
| Exit 6 | `completion.ts` is byte-identical. Exit 6 still needs a passed case, settled processes, a reconciled inventory and only declared direct children left for unproven creation; it is now reachable only through S3-W24 `w24b` |
| **4C-5** E1 | Section 5 |
| 4C-7 | Deferred; nothing done |
| F-3F4C-8 | S3-W09 expected text no longer anticipates `created-unverifiable` |
| Identity | Suite version `0.5.2` to `0.6.0`, assignment label `008A`; report schema 5 unchanged |

## 2. Cleanability screen and recurrence prevention

`screenCleanability(descriptor, parent, user)` computes, from synthetic
SDDL only, whether the current user would hold the four rights the
suite's own removal needs: `READ_CONTROL`, `SYNCHRONIZE`,
`FILE_READ_ATTRIBUTES`, `DELETE`.

| Aspect | Rule |
|---|---|
| Effective rights | Only allow entries for the user's own SID count, and OWNER RIGHTS entries when the user is the owner. Groups (Users, Everyone, Authenticated Users, Administrators, SYSTEM) never count. Inherit-only entries apply to children only. Generic bits are mapped to file rights |
| Explicit denies | **Every** deny entry removes its rights, whatever its principal and position |
| Owner rights | Without an OWNER RIGHTS entry the owner keeps `READ_CONTROL` implicitly (never `SYNCHRONIZE`); with one, only what it grants |
| Parent rights | The parent must be the private base (protected, owned by the user; otherwise refused). It may supply only `FILE_READ_ATTRIBUTES` (list right) and `DELETE` (delete-child right), and not against an explicit deny on the object. An unprotected descriptor inherits the parent's inheritable entries |
| Unknown | A null DACL, object or callback entries, unknown bits, `MAXIMUM_ALLOWED` or unparseable text fail the screen |

Result: `private`, `extra-users-read`, `not-protected`, `deny-user-ea`
and `owner-rights` pass; `empty-dacl` and `no-user-entry` fail (missing
`SYNCHRONIZE`), matching the investigation record, section 14.5.

Enforcement, in two independent places:

1. **Cloud (every `test:s3` run):** s42 screens every descriptor marked
   native. A new or changed native descriptor that fails, or has no
   synthetic form, fails the suite.
2. **Runtime (before any helper starts):** `guardDescriptor` and the
   test-variant launcher call `nativeCreationProblem`; a retired or
   failing descriptor is refused with "nothing was started", whatever
   the stage policy says. No gate option enables one.

**Evidence class.** The screen is labelled `structural screen of
synthetic descriptors (cloud); never Windows removal evidence`. Actual
removal is established only by a native run observing it.

Deliberate deviations from the design text (both stricter, both noted
for review): (a) every deny counts, where section 14.4 applied denies
"to the user or to a group certainly in the token"; (b) an explicit
object deny also blocks the parent-supplied right. Neither changes the
verdict for any of the eight descriptors.

Not introduced: permission repair, ownership change, elevation,
recursive removal, fixture adoption, a new binary or protocol. Cleanup
provenance rules (`cleanup.ts`, `boundary.ts`, `container.ts`) are
byte-identical. The one-time recovery method is not part of the suite
(s42 checks the suite sources for these operations).

## 3. Coverage after this assignment

Inventory: 30 rows = 25 required (23 fully native, 2 partly native) + 1
optional (S3-W17) + 3 simulation only + 1 not testable (S3-W15). Native
cases: 25 (A 1, B 1, C 4 and the C1 command, D 17, E 2). Before: 27
required, 1 simulation only, 27 native cases, stage D 19.

| Row | Before | Now | Simulated coverage |
|---|---|---|---|
| S3-W10 | Required, native (`empty-dacl`) | Simulation only; one historical native read-back kept; removal never credited | S3-L25 and s42 (evaluator verdict NOT_MET / PRIVATE / NOT_USABLE on the synthetic form) |
| S3-W11 | Three native variants | `deny-user-ea`, `owner-rights` native; `no-user-entry` excluded | S3-L25 and s42 |
| S3-W12 | Parts a to e native | Parts b to e native; part a excluded | S3-L07 |
| S3-W14 | Required, native | Simulation only | S3-L14 |
| S3-W24 | Between W14 and W25 | Last case of stage D; per-claim credit | s29, s42 |
| Others | — | Unchanged | — |

Stage D order: W02, W03, W04, W06, W07, W09, W11, W16, W17, W05, W12,
W13, W25, W26, W28, W29, W24. The helper cases keep their order.

## 4. Tests

New: `test/s3/s42-008a-native-suite-corrections.test.ts` (25 tests):
excluded native descriptors (guard, launcher, gate options, source
scan); preserved simulated evaluator coverage; historical W10
observation; structural screen (effective rights, denies, owner rights,
parent rights, unknown effects, purity and evidence label); recurrence
(a retired descriptor marked native again is still refused); no repair,
ownership, adoption or new binary; remaining S3-W11 variants; S3-W12 and
S3-W14 changes; S3-W24 ordering and plan refusal; S3-W24 claim
classification and settlement withdrawal; exit 6 semantics (declared
`w24b` only; a leftover from W11, W12 or W13 is undeclared: stage stops,
exit 3); inventory counts and listing.

Updated expectations: s24 (case and row counts, listing), s26
(`empty-dacl` no longer native), s29 (S3-W24 is the last case).

Results. **Evidence class: local Windows run in the development clone on
Eric's PC (non-elevated, Node 24.20.0), 2026-12-22, run with Eric's
approval in the session. Not cloud evidence, not Windows CI, not C1 of
the native procedure.** The assignment expected a cloud run; this
session had no cloud environment (section 8).

| Command | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run test:all` | **Overall PASS**: M0A 161 tests (148 passed, 13 skipped); readiness 318 (313, 5 skipped); S3 **927** (920, 7 skipped); CI static 14; **0 failed** |
| `npm run test:app` | 35 tests: 34 passed, **1 failed (M1-43), identical on unmodified `main`** (section 8, F-008A-1) |
| `npm run test:web` | 25 / 25 passed |
| `npm run test:e2e` | Not run (browser client not installed here; the suite skips without it) |

Around the `test:all` run: `%TEMP%\br-s3-*` names 20 before and after;
`%LOCALAPPDATA%\br-s3-*` 0 before and after; no native report folder
created. No native stage, helper or recovery tool ran.

Application behaviour: no application, server or web file changed;
`test:app` and `test:web` give the same results as on unmodified `main`.

## 5. E1 evidence carry-forward (4C-5)

Comparison of the dependency classes of the investigation record,
section 16.2, between `fc4cd60` (Stage D Run 2) and this branch
(`git diff fc4cd60`):

| Dependency class | Result | Effect on carried rows (W02, W03, W04, W06, W07, W09) |
|---|---|---|
| Production source (`src/readiness`, `src/workroot`, `src/m0`) | Identical | None |
| Native binaries, `SHA256SUMS`, pins (`native/`) | Identical (the rebuild check is cloud-only and was not run; no source changed) | None |
| Fixture creation: `container.ts`, `boundary.ts` | Identical | None |
| `descriptors.ts` | Changed: metadata only (`native` marking, `nativeHistory`, row labels of the two retired entries). Names, `syntheticSddl` and expectations of `private`, `extra-users-read`, `not-protected` unchanged | None |
| Shared adapters: `probe-entry.ts`, `file-inheritance.ts`, `exclusive-file.ts` | Identical | None |
| `native-env.ts` | Changed: only the refusal text of `testVariantLauncher` for a non-native descriptor. `runHelperDirect`, `chainIdentities`, `runProbe`, `currentToken` unchanged | None |
| `descriptor-guard.ts` | Changed: one additional refusal (retired or uncleanable descriptor). Additive; the three carried descriptors pass it (s42) | None; **reassess**: a new check now runs before each test-variant start |
| Evaluation and cleanup: `cleanup.ts`, `processes.ts`, `completion.ts`, `gate.ts` | Identical | None |
| Runner (`tools/native-s3/run.ts`) | Changed: stage D order (only S3-W24 moved), plan check before the first case, claim withdrawal after a case, `--list` text. `stopReason` and the case loop unchanged | None expected; each case has its own base |
| Case bodies of W02, W03, W04, W06, W07, W09 and helpers `createVariant`, `evaluateVariant`, `sddlOf`, `describe` | Unchanged (the changes in `stage-d-helper.ts` are the removed S3-W10 case and the S3-W11 loop) | None |
| `evidence.ts` | Changed: version and assignment label only | None |
| `package.json` | Changed since `fc4cd60` by 005B.3F.4D, 006A and 007A (scripts for the recovery diagnostic and the application). The `native:s3` command line is unchanged; `package-lock.json` identical | None |
| Environment assumptions | Not comparable here; confirmed by stage B on the new fingerprint | Condition of carrying |

Conclusion: no material change affects the six carried rows; the one
item put forward for the Architect's reassessment is the additional
guard check. The carry-forward stays **conditional**: the next stage D
runs all six again, and a contradicting result supersedes the carried
evidence. S3-W10's read-back stays a historical observation only.

## 6. Files

Created: `test/native-s3/support/cleanability.ts`;
`test/s3/s42-008a-native-suite-corrections.test.ts`; this record; the
recovery closeout; the verification plan.

Modified: `test/native-s3/support/descriptors.ts`, `descriptor-guard.ts`,
`native-env.ts`, `w24-evidence.ts`, `evidence.ts`;
`test/native-s3/cases/stage-d-helper.ts`, `stage-d-routine.ts`;
`test/native-s3/children/writer-child.ts`; `test/native-s3/inventory.ts`;
`tools/native-s3/run.ts`; `test/s3/s24-native-gate.test.ts`,
`s26-fixture-ownership.test.ts`, `s29-w24-evidence.test.ts`; the
[guide](005B.3E-S3.4-windows-verification-guide.md); `CLAUDE.md`,
`PROJECT_STATUS.md`, `CHANGELOG.md`, `ROADMAP.md`.

Dependencies introduced: none.

## 7. Identities after this assignment

| Identity | Value |
|---|---|
| Source fingerprint | **`6df3502a9bb1598a`** over 271 files (`sourceFingerprint`, CRLF read as LF). Self-check: the same method gives `aaaeb501a3a5c344` on unmodified `main` `2b831a8`, the recovery diagnostic fingerprint |
| Production helper, test-variant helper, launcher | Unchanged: `9cf14beee3a2f4ba…`, `7c2778fb97b23969…`, `85abf9ff63c85e26…` (full values in the guide, section 1) |
| Native suite | 0.6.0, schema 5, label `008A` |
| Diagnostics, readiness, recovery tools | Unchanged (not touched) |

Documents and `.github/` are outside the fingerprint. A merge that
changes no covered file keeps the value; stage A is the check.

## 8. Limitations, risks, findings

| ID | Item |
|---|---|
| F-008A-1 | `test:app` M1-43 fails on this Windows PC with `EBUSY` when the test removes its own temporary database file, on unmodified `main` as well. Test-side cleanup, Windows only (the cloud and hosted CI do not run `test:app`). Not caused and not corrected here (application scope). **Recommendation:** a small separate correction |
| F-008A-2 | The session ran on Eric's PC, not in the cloud. Consequences: test results are a local Windows run (labelled); the pinned rebuild checks (`build.sh --check`) and `test:e2e` were not run. No binary source changed |
| F-008A-3 | The structural screen models the access rules; it cannot observe Windows. `deny-user-ea` and `owner-rights` have never been removed natively; S3-W11 will be the first observation. A refusal there would be an undeclared leftover (exit 3) and a new recovery question |
| F-008A-4 | With P-b a complete stage D is expected to end with exit 6 and needs one reviewed manual removal before S3 can be accepted. Exit 0 means the `w24b` observation was not made |
| F-008A-5 | Nothing forces S3-W24's `after-go` helper to create the folder before it is stopped; an absent outcome is reported as a different observation and left for the Architect's disposition (unchanged design, section 15.4) |
| F-008A-6 | The unused `test` branch of `transaction()` in `stage-d-routine.ts` was left in place to keep the diff small |
| F-008A-7 | The recurrence guard is a test and a runtime refusal, not access control: someone who edits both the table and the screen can defeat it. Review remains the control |

Material blockers: none for review. The remaining native verification
needs the owner authorizations listed in the plan.
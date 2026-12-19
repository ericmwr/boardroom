# Boardroom — Project Status

Last updated: 2026-12-19 (Assignment 005B.3A.2)

This is the single authoritative project status. Update it at the end
of every assignment.

## Project identity

| Item | Value |
|---|---|
| Project | Boardroom |
| Purpose | Local multi-provider AI collaboration platform (Codex, Claude Code, Grok Build) using individual subscriptions through official CLIs |
| Repository | `ericmwr/boardroom` (private, default branch `main`) |
| Product Owner | Eric |
| Architect / PM | ChatGPT |
| Lead Implementation Engineer | Claude |
| Independent Technical Critic | Grok |

## Current state

| Item | Value |
|---|---|
| Development phase | M0 technical feasibility |
| Current milestone | **M0A — accepted and closed.** Eric formally accepted M0A (Assignment 004A.5) and merged PR #4 on 2026-12-18 (merge commit `1f3a892`). Current activity: **M0B preparation**. M0B itself is not authorized |
| Current assignment | **005B.3A.2 — Final S3 architecture simplification and correction** (documentation only, on PR #9; **stopped for Architect review**). Grok Review 021 approved and recommended deferring journal sealing (its matrix and decision-package review rested on references and summaries); the Architect accepted the S3 direction subject to A-021-01 to A-021-04. S3 is reduced to the smallest safe scope (proposal section 21): journal sealing withdrawn (damaged tails block, preserved byte for byte, operator review); orphaned helper settled only by positive termination (go-handshake plus the writer's exit event or the probe's process query), never by elapsed time; three verification states, with re-verify, marker attestation, attempts recovery and abandonment deferred; readiness consistency by a journal generation check. Matrix: 67 active cloud rows (1 withdrawn, 4 deferred) and 30 native rows (27 required). Proposed next assignment 005B.3B scoped in proposal section 27. **E-12 and E-2 (ii) not approved; S3 implementation not authorized.** Previous: **005B.3A.1 — Consolidated architecture corrections following Grok Review 020** (documentation only, on PR #9; **stopped for Architect review**). Grok Review 020 approved the proposal as documentation; the Architect accepted the architecture in principle and decided I-4 (journal location accepted, subject to contract J and safe recovery), A-3A-1 (ancestor owner check; TrustedInstaller verified, not assumed; readiness equivalent to be scheduled), A-3A-2, A-3A-3 (subject to recovery clarifications), A-3A-4 and A-3A-5 (subject to native evidence); no keyed journal signature. Corrections: A-020-03 one exclusive writer transaction with an OS-managed named-pipe lock (Node built-in, no dependency, E-12 unchanged), bounded contention, helper self-deadline and settle window; A-020-04 torn-tail rules with an evidence-preserving, separately authorized seal and no truncation; A-020-05 durable `workroot-verified` before C5 (R3a/R3b, re-verify); A-020-06 file-system versus journal table D1 to D17; A-020-07 path-level replay with precedence P1 to P7 and no deletion advice for folders of unknown provenance. Matrix now S3-L01 to S3-L70 and S3-W01 to S3-W29. Record: [005B.3A-S3-review-record.md](docs/reviews/M0B-prep/005B.3A-S3-review-record.md). **E-12 and E-2 (ii) not approved; S3 implementation not authorized.** Previous: **005B.3A — S3 secure runtime work-root creation: architecture and implementation plan** (documentation only; new PR from `main` at `5bf58d0`; **stopped for Architect and independent Grok review**). Deliverables: [S3 architecture proposal](docs/milestones/005B.3A-S3-architecture-proposal.md) (native creation helper for E-12, ownership journal for I-4 at `%LOCALAPPDATA%\Boardroom\state\work-root.jsonl` with contract J, creation C0 to C6, recovery R1 to R8, permission model with the RW-W01 capability principal, EC-3b fixture safety with the W29 lessons, S2 integration, sub-steps S3.1 to S3.5), [S3 implementation and acceptance matrix](docs/milestones/005B.3A-S3-implementation-and-acceptance-matrix.md) (S3-L01 to S3-L41, S3-W01 to S3-W21), [S3 owner decision package](docs/milestones/005B.3A-S3-owner-decision-package.md) (E-12, E-2 (ii); Architect items I-4, A-3A-1 to A-3A-5). **S3 implementation is not authorized.** No source, test, binary or permission change. Previous: **PR #8 (005B.2B to 005B.2H) merged by Eric** on 2026-12-19 (merge commit `5bf58d0`): **step S2 is complete and accepted.** The RW-W29 fixture left on Eric's PC by S2 run 1 was **recovered**: Eric authorized the recovery and the Architect completed it on 2026-12-19 (junction target verified against the system volume, junction removed non-recursively, its empty temporary parent removed, system volume confirmed unchanged); no further recovery action is required. **005B.2H — S2 Windows verification closeout** (documentation only, on PR #8). Native run 3 of `eed153f` (fingerprint `9421aed0a523fcec`, 114 files; Node 24.20.0, Windows PowerShell 5.1.26100.10248, Windows 10.0.26300) was **accepted by the Architect** (Architect-supplied evidence; Claude ran nothing natively): typecheck exit 0; readiness 282/277/0/5, exit 0; M0A 161/148/0/13 retained from run 2; R24 1, 1b, 1c, R30 RW-W08/RW-W10 and R32 pass; RW-W01 to RW-W03 and RW-W16 pass, RW-W07 skipped (optional). A-020-02 resolved. **Step S2 was technically verified (PR #8 since merged).** Record: [005B.2-windows-s2-verification-evidence.md](docs/reviews/M0B-prep/005B.2-windows-s2-verification-evidence.md). Still open: A-020-01 (before any `--init --apply` authorization); RW-W29 withdrawn (simulated coverage only); no work-root location approved; S3 not authorized. Previous: **005B.2F — Windows run 2 R24 correction** (on PR #8). Native run 2 of `e9b226f` (Architect-supplied evidence): M0A 161/148/0/13; readiness 280/273/2 failed/5 skipped (one failure, R24 subtest 1, reported twice); R30 W08/W10 and R32 passed. Root cause (A-020-02): the test validated without probe evidence, which on Windows correctly inspects nothing. Test-only correction: verified (emulated) probe evidence for the positive case on the real file system, plus negative coverage (R24 1b every host, 1c native Windows). No production change. Windows expected 282/277/0/5. Fingerprint `9421aed0a523fcec`. A-020-01 (`--init --apply` revalidation) tracked separately, unauthorized. Record: [005B.2F-windows-run-2-r24-correction.md](docs/milestones/005B.2F-windows-run-2-r24-correction.md). Previous: **005B.2E — Native Windows S2 run 1 failure investigation and targeted corrections** (on PR #8; native run 2 done). Run 1 of `5022389` (fingerprint `fa54cd9bfdc70d86`): M0A 161/148/0/13; readiness 260/203/53 failed/4 skipped. Root causes: the test-only emulated probe routed native Windows physical fixture paths (which carry drive letters) to the simulated drive (fixed with an explicit registry of physical fixture roots; 50 of the failures reproduced in the cloud), one host-dependent R26 assertion, and the RW-W29 cleanup, which Node's `lstat` cannot do safely for a junction to a volume GUID path (RW-W29 withdrawn; fixture removal never enters a junction). No production change. 262 versus 260: a skipped test's subtests are not counted (R31 H). New R32. Fingerprint `b1ddd42843c3f7a9`. The run-1 W29 fixture on Eric's PC is left in place; recovery is a separate recommendation: [005B.2E-w29-fixture-recovery.md](docs/milestones/005B.2E-w29-fixture-recovery.md). Record: [005B.2E-windows-run-1-investigation.md](docs/milestones/005B.2E-windows-run-1-investigation.md). Previous: **005B.2C — S2 file-system inspection ordering corrections** (on PR #8; native run 1 done by Eric). Grok Review 019 approved native verification of 005B.2B; the Architect's independent findings A-019-01 to A-019-03 are corrected first: the single probe now walks a tree root to leaf and skips everything below a folder it cannot confirm as a plain folder, and every Node check runs after it, component by component (`src/readiness/fs-guard.ts`); without ownership evidence the work-root marker is reported by presence only (`present-not-read`); provider homes and the providers root are inspected only after the probe (new missing-prerequisite status `UNVERIFIED`). Regression R31 records the file-system operation order. Readiness tool 0.3.1, schema 3, fingerprint `fa54cd9bfdc70d86`; native run **not done**. Record: [005B.2C-inspection-ordering-corrections.md](docs/milestones/005B.2C-inspection-ordering-corrections.md). F-S2-3 accepted as implemented; F-S2-2 and F-S2-10 await native evidence. Previous: **005B.2B — Runtime work-root configuration and read-only validation (step S2)** (limited implementation and cloud testing; PR #8). The readiness tool gains `--work-root` (no default, no environment variable; E-10), read-only validation V1 to V12, permission contracts A to D and G9 through the same single PowerShell 5.1 probe (E-7; principals per E-3, confidentiality mandatory per E-4), the Architect's I-1 to I-3 readiness rules, and report schema 3 (tool 0.3.0). The working directory is no longer derived from the providers root, and `--init` no longer plans one. Nothing is created and no permission is changed; an existing folder is never adopted. Record: [005B.2B-S2-implementation-record.md](docs/milestones/005B.2B-S2-implementation-record.md); native steps prepared, **not run**: [005B.2B-windows-verification-guide.md](docs/milestones/005B.2B-windows-verification-guide.md). Previous: **PR #7 (005B.2A) merged by Eric** on 2026-12-19 (merge commit `988f462`); Grok Review 018 approved it; Eric decided E-10, E-7, E-3 and E-4 (option a, S2 design only; E-8 settled by the merge) and the Architect resolved I-1 to I-3. **005B.2A — ADR-007, runtime work root and attempt isolation** (documentation and decision formalization only). Proposed [ADR-007](docs/decisions/ADR-007-runtime-work-root-and-attempt-isolation.md) formalizes the accepted 005A planning baseline; [ADR-005](docs/decisions/ADR-005-dedicated-provider-homes.md) carries the labelled alignment revisions of proposal section 12 (both stay **Proposed**); owner decision package E-1 to E-12 grouped by the step that needs each: [005B.2A-owner-decision-package.md](docs/milestones/005B.2A-owner-decision-package.md); S2 implementation readiness for 005B.2B: [005B.2A-S2-implementation-readiness.md](docs/milestones/005B.2A-S2-implementation-readiness.md). No source, test, dependency, permission or provider change; S2 to S6 **not implemented**. Previous: **PR #6 (005B.1) accepted and merged by Eric** on 2026-12-19 (merge commit `075abe3`); Grok Review 017 approved it; TA-1 / step S1 complete. **005B.1 — TA-1 diagnostic wording correction** (step S1 of the 005A proposal). The `UNCERTAIN` next action and missing-prerequisite item of the readiness diagnostic no longer suggest moving the providers root (`--root`); they name a separate runtime work root (Option B), provided by a separate, authorized assignment, and warn against moving `--root`. Regression R23 subtest 8 (RW-L26). No readiness classification, isolation detection, blocking, home, report-schema or `--root` behaviour changed; readiness tool 0.2.3, `READINESS_ASSIGNMENT_ID` 005B.1. S2 (`--work-root` configuration and validation) remains **unimplemented**. Previous: **PR #5 (005A to 005A.2) accepted and merged by Eric** on 2026-12-19 (merge commit `efdb120`): the runtime working-directory proposal is accepted as a **planning baseline**; decisions E-1 to E-12 remain Eric's. 005A.2 — Final architectural consistency corrections (documentation only). Grok Review 016: approve for documentation merge; the Architect accepted the architecture and asked for two consistency corrections: A-016-01 (reply eligibility is now final only after post-attempt checks, complete inventory and cleanup or its definitive classification, journaled before any release; a crash before that withholds the reply) and A-016-02 (an incomplete inventory is a new class U, integrity not established: reply withheld). Previous: **005A.1 — Consolidated architecture review corrections** (documentation only, on PR #5). The Architect (revisions required before merge) and Grok Review 015 (approve with conditions) approved the Option B architecture; 005A.1 answers A-015-01 to A-015-06 and F-005A-1 to F-005A-3: permission contracts for the work root, `attempts\`, attempt folders and homes; cleanup that never changes attributes or removes hard-linked files; exclusive creation with a private descriptor (the .NET call proposed in 005A is not exclusive; `CreateDirectoryW` in a small separate helper is recommended, E-12); complete access-list rules with separate confidentiality and usability verdicts; a severity-based quarantine policy (revised E-6); evidence classes EC-1 to EC-5; acceptance matrix extended to RW-L40 and RW-W29; implementation steps S1 to S6; traceability in section 15. Previous: **005A — Runtime working-directory isolation** (architecture proposal and documentation only; PR #5). Implementation-ready proposal for Option B: [docs/milestones/005A-runtime-working-directory-proposal.md](docs/milestones/005A-runtime-working-directory-proposal.md) (configuration contract, location decision matrix, isolation and validation, attempt lifecycle, confidentiality, acceptance matrix RW-L01 to RW-L28 and RW-W01 to RW-W17, implementation sequence, proposed ADR-005 revisions, decisions E-1 to E-11). Nothing implemented; no location approved. Previous: **PR #3 (004B to 004B.8) accepted and merged by Eric** on 2026-12-19 (merge commit `72de17b`): the offline provider-readiness diagnostic is accepted, technically verified by Windows readiness run 2 (W-R1 to W-R15, [evidence](docs/reviews/M0B-prep/004B-windows-readiness-run-2-evidence.md)). Its history: 004B.8 (evidence record), 004B.7 (Windows run 2), 004B.6 (fixture confinement, R24, O-1), 004B.5 (investigation), 004B.3 (F-011, F-012), 004B.2 (integration and isolation hardening), 004B.1 (assessment), 004B (diagnostic) |
| Approved master specification | [Boardroom-v0.3.md](Boardroom-v0.3.md) — approved baseline since PR #1 was merged (2026-12-18, merge commit `46bf591`) |
| Historical specification | [Boardroom-v0.2.md](Boardroom-v0.2.md) (unchanged) |
| Milestone plan | [docs/milestones/M0-plan.md](docs/milestones/M0-plan.md) (Assignment 001 proposal with Assignment 002 decisions and review dispositions) |
| Code in the repository | On `main`: M0A offline harness (`src/m0/`), fake-provider tests (`test/m0a/`), diagnostic utility and one-command verification (`tools/diagnostics/`) — PR #2; Windows Job Object containment launcher (`native/win-job-launcher/`, ADR-006), tests T33 to T41 and the containment verdict — PR #4; offline provider-readiness diagnostic (`src/readiness/`, `tools/readiness/`, `test/readiness/`, `tools/test-all/`) — PR #3 (merge `72de17b`). **The Boardroom application itself is not implemented** |
| M0B live provider verification | **NOT AUTHORIZED** |

Note on Boardroom-v0.3.md: its header still reads "Pending baseline
review. This revision becomes the approved baseline when Eric accepts
and merges it." The condition has been met; the text is left unchanged
on purpose (decision D10), and this file records the approval.

## Completed assignments

| Assignment | Title | Outcome |
|---|---|---|
| 000 | Project initialization and environment audit | Read-only report delivered. Cloud environment confirmed; no Windows access from the cloud |
| 000.2 | Cloud development environment and GitHub verification | Read-only report delivered. Repository verified; three conflicts raised, resolved by Decisions 001–004 |
| 000.3 | Repository baseline and development governance | PR #1 merged by Eric on 2026-12-18 (`46bf591`). Boardroom-v0.3.md became the approved baseline |
| 001 | M0 technical feasibility proposal (C1) | Complete. Proposal reviewed by ChatGPT (architecture) and Grok (independent review); both approved M0A development. Preserved in [docs/milestones/M0-plan.md](docs/milestones/M0-plan.md) |

| 002 to 002.4 | M0A offline harness, diagnostics, Windows runs 1 and 2 | Merged by Eric with PR #2 on 2026-12-18 |
| 003A, 003B | Windows containment proposal; provider readiness proposal | Delivered; reviewed by the Architect and Grok |
| 004A to 004A.5 | Windows Job Object containment launcher (ADR-006), runs 3 and 4, M0A acceptance | Merged by Eric with PR #4 on 2026-12-18 (`1f3a892`). **M0A accepted and closed** |
| 004B | Offline provider readiness diagnostic | Delivered on PR #3 (`7c7b14d`); Eric ran discovery on Windows (fingerprint `8a6e66d006f32dd9`, results as expected: [evidence](docs/reviews/M0B-prep/004B-windows-discovery-evidence.md)) |
| 004B.1 | Provider readiness resumption and integration assessment | Assessment delivered (no repository change); approved by the Architect and Grok Review 010 with conditions |
| 004B.2 | Provider readiness integration and isolation hardening | Implemented on PR #3 (`76b3d48`); Architect review and Grok Review 011 accepted it except F-011 (required) and F-012 (documentation) ([dispositions](docs/reviews/M0B-prep/PR-003-review-dispositions.md)) |
| 004B.3 | Readiness classification corrections and Windows verification preparation | F-011 and F-012 corrected on PR #3 (`7152375`). Windows readiness run 1: M0A 148/0/13; readiness 119 passed, 6 failed (test-fixture defect), 3 skipped; real working directory `CONTAMINATED` by a profile `CLAUDE.md` ([evidence](docs/reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md)) |
| 004B.5 | Windows readiness run 1 root cause and runtime isolation assessment | Investigation only (no repository change); approved by the Architect and Grok Review 013 |
| 004B.6 | Readiness test corrections and Windows run 2 preparation | Implemented on PR #3 (`b222080`); accepted in Grok Review 014 |
| 004B.7 | Windows readiness run 2 | Run by Eric: M0A 148/0/13; readiness 132 passed, 0 failed, 3 skipped; W-R1 to W-R15 all pass (Architect-checked summary) |
| 004B.8 | Record native evidence and prepare PR #3 for merge | Documentation only on PR #3. **Eric accepted the offline readiness diagnostic and merged PR #3 on 2026-12-19 (merge commit `72de17b`)** |
| 005A | Runtime working-directory isolation (proposal) | PR #5 (`1d27b5d`). Architect: revisions required; Grok Review 015: approve with conditions; Option B approved by both |
| 005A.1 | Consolidated architecture review corrections | Documentation only on PR #5 (`3c63941`); Grok Review 016: approve for documentation merge; Architect: two consistency issues |
| 005A.2 | Final architectural consistency corrections | Documentation only on PR #5. **Eric accepted the proposal as a planning baseline and merged PR #5 on 2026-12-19 (merge commit `efdb120`)**. E-1 to E-12 remain owner decisions |
| 005B.1 | TA-1 diagnostic wording correction (step S1) | Wording only; regression R23 subtest 8 (RW-L26). Grok Review 017: approved. **Eric merged PR #6 on 2026-12-19 (merge commit `075abe3`)**; TA-1 / S1 complete. Native Windows verification not required; the regression joins the next authorized native run |
| 005B.2A | ADR-007 — runtime work root and attempt isolation (documentation only) | Proposed ADR-007, ADR-005 alignment revisions, owner decision package E-1 to E-12, S2 implementation readiness. Grok Review 018: approved. **Eric merged PR #7 on 2026-12-19 (merge commit `988f462`)**; group A decisions taken (E-10, E-7, E-3, E-4 option a); I-1 to I-3 resolved by the Architect |
| 005B.2B | Runtime work-root configuration and read-only validation (step S2) | Implemented and cloud-tested (typecheck clean; M0A 196/195/0/1; readiness 233/227/0/6 on Linux). Grok Review 019 approved native verification; the Architect required corrections A-019-01 to A-019-03 (005B.2C) |
| 005B.2C | S2 file-system inspection ordering corrections (on PR #8) | A-019-01 to A-019-03 accepted and corrected; R31 ordering tests. Cloud: typecheck clean; M0A 196/195/0/1; readiness 262/256/0/6. Native run 1 (Eric): readiness 53 failures, see 005B.2E |
| 005B.2E | Native S2 run 1 failure investigation and targeted corrections (on PR #8) | Test fixtures and docs only. Cloud: readiness 282/277/0/5. Native run 2: 280/273/2 failed/5 (R24 subtest 1 only) |
| 005B.2F | Windows run 2 R24 correction (on PR #8) | Test and docs only. Cloud: typecheck clean; M0A 196/195/0/1; readiness 284/278/0/6 |
| 005B.2H | S2 Windows verification closeout (documentation only, on PR #8) | Native run 3 accepted by the Architect: readiness 282/277/0/5; RW-W01 to W03, W08, W10, W16 pass. **Eric merged PR #8 on 2026-12-19 (merge commit `5bf58d0`); S2 complete and accepted** |
| 005B.3A | S3 secure work-root creation: architecture and implementation plan (documentation only) | Proposal, matrix and owner decision package delivered (PR #9, `5b44cbc`). Grok Review 020: approved as documentation, with F-3A-1 and F-3A-2. Architect: accepted in principle, corrections A-020-03 to A-020-07 |
| 005B.3A.1 | Consolidated architecture corrections after Grok Review 020 (documentation only, PR #9, `defec53`) | A-020-03 to A-020-07 corrected; Architect decisions recorded. Grok Review 021 approved; Architect: accepted subject to A-021-01 to A-021-04 |
| 005B.3A.2 | Final S3 simplification after Grok Review 021 (documentation only, PR #9) | A-021-01 to A-021-04 corrected; recovery deferred; stopped for Architect review. S3 implementation not authorized |

M0A is closed: technically verified by Windows run 4 of the 004A.3 code,
formally accepted by Eric in Assignment 004A.5, and merged with PR #4.

Review status of PR #2: ChatGPT (architecture) and Grok (independent
review) both accepted the architecture and direction at `559233f`.
They disagreed on whether five execution-safety findings (F-001 to
F-005) had to be fixed before the Windows run. Assignment 002.1
addressed them: four accepted, one partially accepted. The 002.1 reviews
accepted F-002 to F-005. Assignment 002.2 closed the remaining F-001
concern: a process whose ownership rests only on its own PID-file claim
is never force-terminated. Assignment 002.3 corrected the failures of
the first native Windows run (test fixtures and platform assumptions,
plus one reporting defect; no safety defect). The record is in
[docs/reviews/M0/PR-002-review-dispositions.md](docs/reviews/M0/PR-002-review-dispositions.md).

## Environment readiness

| Area | Status | Basis |
|---|---|---|
| Cloud environment (git, Node.js 24, GitHub access) | Ready | Observed in Assignment 002 (Node.js 24.22.3 available in the cloud) |
| GitHub branch / commit / pull request workflow | Ready | ADR-001; exercised in 000.3 and 002 |
| M0A offline harness, cloud results | Delivered for review | 140 of 140 tests pass in the cloud after 002.3 (002.2: 136; 002.1: 130; 002: 93). Evidence in [docs/reviews/M0/M0A-cloud-evidence.md](docs/reviews/M0/M0A-cloud-evidence.md) |
| Local Windows environment | **Verified for the offline harness** | Run 2 on 2026-12-18 (Windows 11, Node.js 24.20.0, 002.3 code, fingerprint `712a7f121f9d9069` matching `67b4174`): `npm run verify:windows` Overall PASS; 140 tests, 135 passed, 0 failed, 5 platform skips; diagnostics 18 PASS, 4 FAIL, 7 UNKNOWN, 1 N/A, no unresolved processes. Supplied and reviewed by Eric and ChatGPT ([evidence](docs/reviews/M0/M0A-windows-verification-evidence.md)). Run 1 (002.2 code) failures are all resolved |
| Windows process-tree control and isolation (T14, T15, T22) | **Job Object launcher: verified (run 4), accepted by Eric (004A.5) and merged (PR #4, `1f3a892`)** | Run 4 (2026-12-18, 004A.3 code, fingerprint `83525dff63162dc2`, matching `90e6fbc` and `ff7303b`; Windows 11 build 26300, Node.js 24.20.0): `npm run verify:windows` Overall PASS, Containment verdict ACCEPTED (21 of 21 required checks), 161 tests: 148 passed, 0 failed, 13 documented skips; 0 control-channel violations, 0 unresolved processes; the unobserved grandchild was listed as a member of Boardroom's job and confirmed gone 374 ms after Stop. Reviewed by the Architect, Claude and Grok (Review 009A: no blocking findings) ([evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)). Run 3 findings are all resolved ([analysis](docs/reviews/M0/M0A-windows-run-3-analysis.md)) |
| Installed provider CLIs (Codex, Claude Code, Grok Build) | **Discovered offline only; never run** | Readiness discovery on Windows (004B code, fingerprint `8a6e66d006f32dd9`): Claude Code native `claude.exe` behind the npm shim, Authenticode Valid, "Anthropic, PBC", 2.1.322 (`NATIVE_VERIFIED`); Codex and Grok not found. For executable selection the readiness diagnostic supersedes the M0A `PROV-*` checks (C9; M0A run 4 saw only the `.cmd` shim). No execution identity is approved; executing any provider is not authorized |
| Dedicated provider homes and working directory | Not created on Eric's PC (initialization not authorized) | ADR-005 (Proposed); `npm run readiness -- --init` previews 11 changes since 005B.2B (no working directory). The runtime work root is validated read-only with `--work-root` (005B.2B, S2); without it the readiness report shows `NOT_CONFIGURED`. Location undecided; the 005A proposal, formalized as proposed ADR-007, recommends an Eric-chosen folder outside the profile created with a private security descriptor at creation (E-1 and E-2 are needed only before S4) |
| Individual subscription authentication and billing behaviour | Not verified (UNKNOWN) | Software cannot verify account-side settings; requires M0B and Eric's evidence. Run 4 observation, separate from M0A containment: one API-key variable name is set in the environment (`OPENAI_API_KEY`, name only; value never read), so BILL-CODEX is FAIL until it is removed or excluded for provider runs |

## Outstanding blockers

1. The runtime work root does not exist yet. Its read-only validation
   (`--work-root`, S2) is implemented in 005B.2B, its inspection order
   corrected in 005B.2C, its tests corrected in 005B.2E and 005B.2F, and is technically verified on native Windows (run 3, 005B.2H) and merged (PR #8, `5bf58d0`); S3 is planned in 005B.3A (not authorized); the location (E-1), creation (S3 helper, S4 real
   creation, E-2, E-12) and the attempt lifecycle (S5) are open. Until
   a work root is created by Boardroom and verified, every provider stays
   below the top readiness level, and initialization and provider
   execution stay unauthorized.
2. Provider eligibility for personal scripted use and billing
   precedence are unverified for all three providers (blocks M0B live
   tests and M2). Run 4 also showed an API-key variable name set on
   Eric's PC (billing risk for Codex) and only one of three provider
   CLIs present. Remaining provider-readiness gaps: no approved
   execution identity; homes and working directory not initialized;
   parent-folder isolation can only be checked by presence offline;
   authentication, subscription eligibility and account-side billing
   unverified; Codex and Grok not installed (D2, D3); terms decision D8
   pending.
3. Residual containment limitations, by design and documented in
   ADR-006 and the run 4 evidence: a process created through another
   service (for example WMI) is not a descendant and is outside the job
   (W17, not run); the immediate-job hierarchy is inferred, not
   enumerated (Grok 009A F-001, accepted as a documented limitation); the
   launcher and probes are unsigned.

## Pending decisions

| # | Decision | Owner |
|---|---|---|
| 1 | ~~Accept the offline readiness diagnostic and merge PR #3~~ **Done**: accepted and merged by Eric on 2026-12-19 (`72de17b`) | Eric |
| 2 | Code signing for the launcher (Azure Artifact Signing or an OV/EV certificate) if Smart App Control is ever enabled | Eric |
| 3 | Accept ADR-005 (dedicated provider homes and working-directory isolation), Proposed; the Architect approved the design subject to F-011 and Windows evidence; Grok Review 011 found it suitable after F-011; Grok Review 013 approved the preferred runtime-directory direction (Option B). Formal acceptance is Eric's | Eric |
| 3c | Accept ADR-007 (runtime work root and attempt isolation), Proposed (PR #7 merged, `988f462`). Group A decided on 2026-12-19 (E-10, E-7, E-3, E-4 option a, for S2 design only; E-8 by the merge) and I-1 to I-3 resolved by the Architect; groups B to E remain ([005B.2A-owner-decision-package.md](docs/milestones/005B.2A-owner-decision-package.md)); group B (E-12, E-2 (ii)) is prepared copy-ready in [005B.3A-S3-owner-decision-package.md](docs/milestones/005B.3A-S3-owner-decision-package.md), with Architect items I-4 and A-3A-1 to A-3A-5. Open for review from 005B.2B: findings F-S2-1 to F-S2-11, in particular F-S2-3 (contract D `NOT_USABLE` home treated as unresolved, not blocked) | Eric / Architect |
| 3b | Runtime working-directory location and its implementation assignments (Option B preferred; location undecided). Decisions E-1 to E-12 in the [005A proposal](docs/milestones/005A-runtime-working-directory-proposal.md#13-decisions-required-from-eric) (location, permission setting at creation, allowed principals, confidentiality, retention, quarantine, probe mechanism, ADR form, provider session data, behaviour without a work root, creation primitive E-12). Architect currently favours the recommended options; no location approved | Eric / Architect |
| 3a | D8 terms and permitted-use decision (D1 to D7 and D9 recorded as directions in [M0B-provider-directions.md](docs/milestones/M0B-provider-directions.md); none authorizes action) | Eric |
| 4 | Update the Project Operating Instructions (section 14 named v0.2 and M0) — the instructions now in use are version-independent; confirm whether this is resolved (proposal D12) | Eric |
| 5 | Provider version checks (deferred until separately authorized) | Eric |
| 6 | M0B account evidence (D7), terms interpretation (D9) and call budget (D11: 3 echo + 3 cancel launches) | Eric |
| 7 | Grok production prompt transmission (argument vs ACP stdio) | ChatGPT / Eric, before M2 |

Accepted requirement carried into M1 (not implemented): a provider
response must not become eligible for shared discussion or downstream
agent context unless the attempt satisfies the required execution and
containment integrity conditions; attempt accounting is preserved
([ROADMAP](ROADMAP.md), [run 4 evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)).

## Next planned assignment

**Next activity (not an assignment):** Architect review of the
Assignment 005B.3A.2 simplification on PR #9 (A-021-01 to A-021-04),
then Eric's merge decision. I-4 and A-3A-1 to A-3A-5 are decided by the
Architect. **Proposed next assignment:** 005B.3B, S3.1 pure journal
logic, writer-transaction and creation simulation (cloud only; needs no
owner decision; eligible for a separate implementation assignment after
architecture acceptance). E-12 is needed before 005B.3C (helper source and
build); E-2 (ii) before 005B.3F (Eric's native fixture run). S3
implementation is **not authorized**. A-020-01 stays open and must be
resolved before any `--init --apply` authorization. No work-root
location is approved (E-1, E-2 (i) for S4). ADR-005 and ADR-007 remain
**Proposed**; M0A remains **closed**; M0B remains **NOT AUTHORIZED**.
Initializing the dedicated homes, installing providers, provider
commands and sign-in each need their own authorization.

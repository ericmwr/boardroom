# M0B preparation: provider readiness reviews and evidence

M0B (live provider verification) is **NOT AUTHORIZED**. These documents
cover the offline preparation work only (Assignments 004B to 004B.8,
pull request #3).

| Document | Content |
|---|---|
| [004B-windows-discovery-evidence.md](004B-windows-discovery-evidence.md) | Eric's native Windows discovery run of the 004B code (fingerprint `8a6e66d006f32dd9`), reconciled against the expected classifications, and what 004B.2 changes in the expected results |
| [004B-windows-readiness-run-1-evidence.md](004B-windows-readiness-run-1-evidence.md) | Windows readiness run 1 of the 004B.3 code (fingerprint `f332db8adfb755d0`): test results, the fixture root cause (004B.5) and the real `CONTAMINATED` finding |
| [004B-windows-readiness-run-2-evidence.md](004B-windows-readiness-run-2-evidence.md) | Windows readiness run 2 of the 004B.6 code (fingerprint `5b5c2188005a4eef`), from the Architect's reviewer summary: W-R1 to W-R15 all pass, run 1 findings resolved; diagnostic technically verified |
| [005B.3A-S3-review-record.md](005B.3A-S3-review-record.md) | Grok Review 020 (as summarized by the Architect), the Architect's decisions on I-4 and A-3A-1 to A-3A-5, and dispositions of A-020-03 to A-020-07 (005B.3A.1) and Grok Review 021 with A-021-01 to A-021-04 (005B.3A.2), PR #9 |
| [005B.3F-review-026-record.md](005B.3F-review-026-record.md) | Architect Review 026 (A-026-01 to A-026-04) and Grok Review 026 (summary; F-3F-1, F-3F-2) of the 005B.3F.1 investigation, dispositions, disagreements and correction traceability (Assignment 005B.3F.1A, PR #14) |
| [005B.3F-S3.5-native-evidence-record.md](005B.3F-S3.5-native-evidence-record.md) | S3.5 native stages A (`A-20261220T041122Z`) and B (`B-20261220T041451Z`) of `79c62a1` (fingerprint `140ee8464f622fcb`), Architect-supplied, and the Architect's separate read-only access-list observations (`CodexSandboxUsers`, two unresolved identities, a capability principal); stages C and D paused (Assignment 005B.3F.1) |
| [005B.3F.3A-review-028-record.md](005B.3F.3A-review-028-record.md) | Grok Review 028 (summary; approved the 005B.3F.3A implementation, cleanup design and phase 1 recovery proposal) and the Architect's separate findings A-028-06 to A-028-08, with Claude's verification and 005B.3F.3B dispositions (PR #16) |
| [005B.3F.3C legacy classification](../../milestones/005B.3F.3C-legacy-fixture-classification-proposal.md) and [Windows CI feasibility](../../milestones/005B.3F.3C-windows-regression-ci-feasibility.md) | Assignment 005B.3F.3C proposals (documentation only), awaiting Architect review and Grok Review 029; a review record will be added here when the reviews are supplied |
| [005B.3F.3E implementation record](../../milestones/005B.3F.3E-windows-ci-implementation.md) and [run guide](../../milestones/005B.3F.3E-windows-ci-run-guide.md) | Assignment 005B.3F.3E manual Windows offline regression CI (A-029-02, A-029-03 implemented as workflow safeguards and an owner checklist); findings F-3F3E-1 to F-3F3E-9 |
| [005B.3F.3E-review-031-record.md](005B.3F.3E-review-031-record.md) | Grok Review 031 (summary; approved, no material findings; its numbered table did not match the F-3F3E subjects), Eric's public-development decision A-031-01, Architect findings A-031-02 to A-031-04 and dispositions of F-3F3E-1 to F-3F3E-9, corrections in 005B.3F.3E.1 |
| [005B.3F.3G investigation](../../milestones/005B.3F.3G-windows-ci-run-1-investigation.md) and [005B.3F.3H-windows-ci-evidence-record.md](005B.3F.3H-windows-ci-evidence-record.md) | Windows CI (GitHub-hosted, elevated) runs 1 (`50680241630`, `6fc51e2`) and 2 (`50692216350`, `9d5b95f`): results, A-032-01 to A-032-04 dispositions, A-032-02 cause confirmed (`LA`); A-033-01 correction in [005B.3F.3H](../../milestones/005B.3F.3H-windows-ci-run-2-correction.md), awaiting Architect review and Grok Review 033 |
| [005B.2-windows-s2-verification-evidence.md](005B.2-windows-s2-verification-evidence.md) | Native Windows run 3 of step S2 (PR #8 at `eed153f`, fingerprint `9421aed0a523fcec`), Architect-supplied and accepted: readiness 282/277/0/5, RW-W01 to RW-W03, RW-W08, RW-W10, RW-W16; S2 technically verified; PR #8 merged by Eric (`5bf58d0`); run 1 and 2 history |
| [005A proposal, section 15](../../milestones/005A-runtime-working-directory-proposal.md#15-review-record-and-correction-traceability-005a1) | Architect review and Grok Review 015 of the 005A runtime working-directory proposal (PR #5), dispositions and correction traceability (Assignment 005A.1) |
| [PR-003-review-dispositions.md](PR-003-review-dispositions.md) | Assignment 004B.1 findings F-1 to F-9, the Architect and Grok Review 010 conditions C1 to C9 and F-008 to F-010, and their dispositions in Assignment 004B.2; Grok Reviews 011, 013 and 014 and F-011, F-012, F-B5-1; tracked action TA-1 |

Reports are added only after Eric has reviewed them; they must never
contain credentials, e-mail addresses, user names or full home paths.

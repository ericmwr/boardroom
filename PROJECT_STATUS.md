# Boardroom — Project Status

Last updated: 2026-12-23 (Assignment 008F)

This is the single authoritative project status. Update it at the end
of every assignment.

## Project identity

| Item | Value |
|---|---|
| Project | Boardroom |
| Purpose | Local multi-provider AI collaboration platform (Codex, Claude Code, Grok Build) using individual subscriptions through official CLIs |
| Repository | `ericmwr/boardroom` (default branch `main`). **Public during development by Eric's decision** (A-031-01, confirmed 2026-12-20) so the Architect, Claude and Grok can access it; Eric intends to make it private on completion (reassess Actions billing then). Public development never authorizes publishing credentials, personal paths, local evidence reports, provider session material or private configuration |
| Product Owner | Eric |
| Architect / PM | ChatGPT |
| Lead Implementation Engineer | Claude |
| Independent Technical Critic | Grok |

## Current state

| Item | Value |
|---|---|
| Development phase | **M3 browser application** (Assignment 007A, on the accepted M1 engine; simulated providers only; M0A closed; M0B and the Windows recovery and live-provider verification work deferred by the Architect's priority reset) |
| Current milestone | **M0A — accepted and closed.** Eric formally accepted M0A (Assignment 004A.5) and merged PR #4 on 2026-12-18 (merge commit `1f3a892`). **M1 — conversation orchestration engine: implemented (006A, 006A.1), architecture accepted in Review 039, merged by Eric with PR #27 on 2026-12-21 13:33 UTC (`2e30fe7`).** **M3 — browser application: implemented in the cloud (007A), stopped for Architect review.** M0B itself is not authorized; M0B preparation (S3.5 native work, W10 recovery) is deferred, and the retained Stage D Run 2 container stays untouched |
| Current assignment | **008F.1 — Final continuation safety correction** (PR #32; Architect Review 042 accepted 008F and the W24 disposition; A-042-01 corrected: unclassified failures stop, only a writer refused before starting may be continued past). **008F — Correct W05 and consolidate remaining Windows verification** (PR #32, branch `claude/project-thread-w4fu75`, base `main` `57f2756`). 008E verified S3-W16 on Windows and failed S3-W05: a test-harness fault (F-008F-1), production refused correctly. Three harness defects corrected (F-008F-1 to F-008F-3), refusal reasons reported, `--keep-going` tightened for stage D; no binary change; fingerprint `9886459f6387c6f2` ([record](docs/milestones/008F-w05-correction-and-stage-d-consolidation.md)); cloud suites pass; **no Windows evidence for the corrections yet; stopped for final Architect verification; not merged**. Previous: **008D — Correct W16 Windows ancestor pinning** (PR #31, merged by Eric 2026-12-23, `57f2756`). Native stage D (008C) failed S3-W16; the helper's ancestor pins took no part in Windows sharing checks (F-008D-1) and the case did not prove its timing (F-008D-2); both corrected, both helpers rebuilt, fingerprint `42fd2ce00f39f997` ([record](docs/milestones/008D-w16-ancestor-pinning-correction.md)); cloud suites pass; Windows rename protection verified in 008E. Previous: **008A** (PR #29, merged by Eric 2026-12-22, `d405a17`) **— S3 native suite corrections, recovery closeout and remaining verification preparation** (new PR, branch `claude/008a-s3-native-suite-corrections`, base `main` `2b831a8`). W10 recovery incident recorded as **closed** ([closeout](docs/milestones/008A-w10-recovery-closeout.md); not S3 acceptance); approved decisions 4C-1 to 4C-5 implemented in the native suite and the cloud tests ([record](docs/milestones/008A-s3-native-suite-corrections-record.md)); [remaining Windows verification plan](docs/milestones/008A-remaining-windows-verification-plan.md) prepared, not executed; fingerprint `6df3502a9bb1598a`; `test:all` PASS (local Windows run in the development clone, labelled as such); merged. Previous: **007A.1 — Review 040 closeout** (same PR #28, from `650f00e`; Review 040 accepted the architecture and the six section 7 decisions; A-040-01 failure wording and A-040-02 interrupted-discussion deletion guard corrected; `test:web` 25/25; **stopped for final Architect verification; not merged**). **007A — M3 browser application** (new PR, branch `claude/project-thread-r8ncuy`, base `main` `2e30fe7`; cloud only). Local loopback server (`src/server/`), React/Vite client (`web/`), `npm run boardroom`, instance lease resolving A-039-02, channel rename/delete, start preview; `test:app` 35/35, `test:web` 23/23, `test:e2e` 7/7, `test:all` PASS. Record: [007A](docs/milestones/007A-M3-browser-application-record.md). Previous: 006A.1 (PR #27) merged by Eric 2026-12-21 13:33 UTC (`2e30fe7`) |
| Approved master specification | [Boardroom-v0.3.md](Boardroom-v0.3.md) — approved baseline since PR #1 was merged (2026-12-18, merge commit `46bf591`) |
| Historical specification | [Boardroom-v0.2.md](Boardroom-v0.2.md) (unchanged) |
| Milestone plan | [docs/milestones/M0-plan.md](docs/milestones/M0-plan.md) (Assignment 001 proposal with Assignment 002 decisions and review dispositions) |
| Code in the repository | On `main`: M0A offline harness (`src/m0/`), fake-provider tests (`test/m0a/`), diagnostic utility and one-command verification (`tools/diagnostics/`) — PR #2; Windows Job Object containment launcher (`native/win-job-launcher/`, ADR-006), tests T33 to T41 and the containment verdict — PR #4; offline provider-readiness diagnostic (`src/readiness/`, `tools/readiness/`, `test/readiness/`, `tools/test-all/`) — PR #3 (merge `72de17b`). S3.1 work-root journal, replay, writer lock and simulated creation (`src/workroot/`, `test/s3/`, `npm run test:s3`) — PR #10 (merge `f75a4c7`). S3.2 native work-root creation helper (`native/win-workroot-helper/`, never executed) and its Node wrapper (`src/workroot/helper-native.ts`, tests only) — PR #11 (merge `4d520d8`). S3.3 journal file store, named-pipe writer lock, creation integration (tests only) and readiness schema 4 journal evidence — PR #12 (merge `63c2ac0`). On the 005B.3E branch (PR #13, not merged; corrected in 005B.3E.1 and 005B.3E.2): the S3 native suite (`test/native-s3/`, `tools/native-s3/`, `npm run native:s3`; prepared, never run). Since 006A (not merged): the M1 conversation engine (`src/app/`, `test/app/`, `npm run demo`) with simulated providers only; on branch `claude/project-thread-r8ncuy` (007A, not merged): local server `src/server/`, browser client `web/`, instance lease `src/app/instance-lease.ts`, tests `test/web/` and `test/e2e/` |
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
| 005B.3A.2 | Final S3 simplification after Grok Review 021 (documentation only, PR #9) | A-021-01 to A-021-04 corrected; recovery deferred. **Eric merged PR #9 on 2026-12-19 (merge commit `cae5fc0`); S3 planning accepted** |
| 005B.3B | S3.1 ownership journal and simulated runtime creation (cloud implementation and tests) | Implemented on a new PR: `src/workroot/`, suite `test/s3/` (213/213), A-022-01 and A-022-02 dispositioned, findings F-3B-1 to F-3B-5. Grok Review 022 approved; Architect retained A-022-03 to A-022-05 ([record](docs/milestones/005B.3B-S3.1-implementation-record.md)) |
| 005B.3B.1 | S3.1 corrections after Review 022 (cloud only, PR #10) | A-022-03 (authorization before every mutation), A-022-04 (journal capacity), A-022-05 (cross-record consistency) corrected; F-3B-1 to F-3B-5 dispositioned; S3 suite 311/311. Accepted by the Architect ([review record](docs/reviews/M0B-prep/005B.3B-S3.1-review-record.md)) |
| 005B.3B.2 | Final writer/read consistency (cloud only, PR #10) | A-022-06 confirmed and corrected: candidate records checked with the reader's rules before append; regressions s12 (22); S3 suite 333/333. **Eric merged PR #10 on 2026-12-19 (merge commit `f75a4c7`); S3.1 accepted** |
| 005B.3C | S3.2 native work-root creation helper (E-12 option A approved; cloud build and tests only) | Helper, test variant, pins, protocol 1, wrapper; S3 434/434; neither binary executed. Grok Review 023 approved; Architect retained A-023-01 to A-023-03 |
| 005B.3C.1 | Native helper corrections after Review 023 (PR #11) | Protocol 2: pre-creation ancestor binding, single authorization frame, complete output validation; binaries rebuilt. **Eric merged PR #11 on 2026-12-20 (merge commit `4d520d8`); S3.2 accepted as a cloud implementation** |
| 005B.3D | S3.3 work-root integration and readiness schema 4 (cloud only, PR #12) | Journal store, named-pipe lock, integrated creation (tests only), read-only readiness journal evidence, schema 4; S3 525/525, readiness 300/294/0/6, M0A 196/196. Grok Review 024 approved; Architect retained A-024-01 to A-024-03 |
| 005B.3D.1 | S3.3 corrections after Review 024 (PR #12) | A-024-01 post-creation inspection order, A-024-02 marker identity continuity, A-024-03 opened journal file validation; S3 563/563. **Eric merged PR #12 on 2026-12-20 (merge commit `63c2ac0`); S3.3 accepted as a cloud implementation** |
| 005B.3E to 005B.3E.2 | S3.4 native suite preparation, Review 025 corrections, completion semantics (PR #13) | Native suite `npm run native:s3` (stages A to E), fixture boundary and cleanup, completion and inventory reconciliation; S3 729/729. **Eric merged PR #13 on 2026-12-20 (merge commit `79c62a1`); S3.4 accepted.** S3.5 stages A and B then ran on Eric's PC and passed |
| 005B.3F.1, 005B.3F.1A | Windows environment and trust-boundary investigation; Review 026 corrections (documentation only, PR #14) | Option E and design R recommended; AM-1 to AM-6 proposed, none approved. **Eric merged PR #14 on 2026-12-20 (merge commit `05f637c`)** |
| 005B.3F.2 | S3 native fixture relocation, design R implementation (cloud only; D-2 approved) | Delivered on PR #15 (branch `claude/project-thread-wptvd3`); S3 760/760; fingerprint `876e91db2bf5de39`. Grok Review 027 approved; Architect raised A-027-01 to A-027-04; merged with PR #15 (`a5e745c`) |
| 005B.3F.2A | Review 027 corrections (PR #15) | Parent-first inspection, guarded inventory and container listing, helper result validation, process settlement before the container removal; S3 813/813; fingerprint `067ee1787ab90270`. **Eric merged PR #15 on 2026-12-20 (merge commit `a5e745c`)** |
| 005B.3F.3A | Native Windows Regression Run 1: investigation and corrections (new PR, cloud only) | Run 1 C1 failures and the unexpected stage E traced to A-028-01 to A-028-05 (test side) and corrected; simulated `/br-sim` namespace, proven-ownership teardown, gate needs npm `native:s3` evidence for every stage; S3 828/828; fingerprint `57af5defb533cd5f`. Grok Review 028 approved; the Architect raised A-028-06 to A-028-08 |
| 005B.3F.3B | Review 028 corrections (same PR #16) | Ancestors-first proven-ownership teardown, creation evidence only, non-throwing teardown; integration-world listing removal withdrawn; legacy recovery script withdrawn (requirements, alternatives, historical-classification proposal); S3 845/845; fingerprint `350ec0929c2e61c0`; **merged by Eric with PR #16 on 2026-12-20 (`93de957`)**: accepted cloud regression correction baseline |
| 005B.3F.3C | Legacy fixture classification and Windows regression CI feasibility (documentation only, new PR) | Two proposals: exact name-only classification of the 20 legacy `%TEMP%` entries (grammar `^br-s3-s2[01]-[A-Za-z0-9]{6}$`, never opened; nothing else relaxed) and a manual-only, read-only Windows offline regression workflow (example YAML in documentation only); temporary-fixture maintenance item recorded. Grok Review 029 approved; Architect refinements A-029-01 to A-029-03; Eric approved Groups A and B; **merged by Eric as PR #17 (`907f213`)** |
| 005B.3F.3D | Legacy regression fixture classification (cloud implementation, PR #18, merged `1864187`) | Exact, case-sensitive, name-only acknowledgement of the 20 recorded legacy `%TEMP%` names (frozen list AND regression grammar), case-insensitive candidate selection, A-029-01 location separation, O-L3 before/after reconciliation, report schema 5; s36 (17 tests); S3 862/862; no production, helper, launcher or readiness change. Grok Review 030 approved; Architect A-030-01, A-030-02 |
| 005B.3F.3D.1 | Review 030 corrections (same PR #18) | Location separation before any listing (A-030-01), exact acknowledged-record validation (A-030-02); s37 (10 tests). **Merged by Eric with PR #18 on 2026-12-20 (`1864187`); accepted** |
| 005B.3F.3E | Manual Windows offline regression CI (cloud implementation, PR #19) | Manual `workflow_dispatch` workflow for a reviewed `main` revision and Eric's account only, `contents: read`, pinned official actions, Node.js 24.24.0, three commands, sanitized preflight and postconditions; static suite `test:ci` (13 tests) in `test:all`; owner billing checklist and run guide. Grok Review 031 approved (no material findings) |
| 005B.3F.3G | Windows CI Run 1 investigation and corrections (PR #20) | A-032-01 report real-path leak, A-032-03/04 CRLF source checks corrected; A-032-02 instrumented. **Merged by Eric with PR #20 on 2026-12-20 (`9d5b95f`)** |
| 005B.3F.3H, 005B.3F.3H.1 | Windows CI Run 2 evidence, A-033-01 numeric descriptor view; Review 033 corrections A-033-02/03 (PR #21) | Fingerprint `49b827fffc38c161`. **Merged by Eric with PR #21 on 2026-12-20 (`5e54089`)**; confirmed on Windows CI Run 3 (005B.3F.3I) |
| 005B.3F.3I | Windows CI acceptance and native verification preparation (documentation only, PR #22) | Run 3 accepted; consolidated native guide; D-7/D-8 bound to `49b827fffc38c161`. **Merged by Eric with PR #22 on 2026-12-21 (`f30ba91`)**; D-7 and D-8 later given and consumed by the native run recorded in 005B.3F.4A |
| 005B.3F.4A | Native Stage D Run 1 investigation and correction (PR #23) | A-034-01 probe file expectations, F-3F4A-1 file rule, W30 answer read; s39; fingerprint `05a3474058616d5a`. **Merged by Eric with PR #23 on 2026-12-21 (`39345a3`)**; Native Run 3 on it stopped at C1 (A-035-01) |
| 005B.3F.4B.1 | Native Run 3 C1 portability correction (PR #24, tests and documents only) | A-035-01 s39 path separators corrected with `toRepoPath`; win32/posix regression; audit; CLAUDE.md rule; fingerprint `eb87528b14a1811e`. **Merged by Eric with PR #24 on 2026-12-21 (`fc4cd60`)**; Windows CI Run 4 and native C1 passed; Native Stage D Run 2 on it recorded in 005B.3F.4C |
| 005B.3F.4C | Native Stage D Run 2: W10 investigation, stage D audit, recovery planning (new PR, documentation only) | F-3F4C-1 to F-3F4C-8; options and decisions 4C-1 to 4C-7; recovery decision package (read-only design only). Reviewed in Review 036 |
| 005B.3F.4C.1 | Review 036 documentation corrections (same PR #25) | F-4C-1 / A-036-06 recovery package revision 2 (RC-1 to RC-6); W10/W11 coverage; cleanability precondition design; A-036-07 W24 and P-b; E1; evidence matrix; F-3F4C-9, F-3F4C-10. Approved by Grok Review 037 |
| 005B.3F.4C.2 | Review 037 clarifications (same PR #25) | A-037-01 sanitization accuracy and W19 coverage reconciliation; A-037-02 W24 per-claim credit. **Merged by Eric with PR #25 on 2026-12-21 (`87d2883`)** |
| 005B.3F.4D | Read-only recovery diagnostic preparation (new PR) | Owner decisions 4C-1 to 4C-5, RC-1, RC-2 recorded; `npm run recovery:w10` (read-only, sanitized, console only); s40, s41; fingerprint `fc9d52154231e3ce`; operator procedure proposed, not executed. Reviewed in Grok Review 038; architecture accepted subject to corrections |
| 005B.3F.4D.1 | Review 038 limited corrections (same PR #26) | A-038-01 mandatory historical confinement, A-038-02 run-start and settlement consistency, A-038-03/04 operator procedure; s40 26 tests; fingerprint `d96c5ff59273bdfa`. **Merged by Eric with PR #26 on 2026-12-21 (`5b8ebfc`)** |
| 006A | M1 conversation orchestration engine (new PR, cloud only) | `src/app/` engine, simulated adapters, SQLite persistence, Ask and Council, `npm run demo`, `npm run test:app` 32/32. Architect Review 039: architecture and design choices accepted |
| 006A.1 | Review 039 closeout (same PR #27) | A-039-01 absolute deadline enforcement corrected (M1-33 to M1-35); A-039-02 recorded for M3. **Merged by Eric with PR #27 on 2026-12-21 (`2e30fe7`)** |
| 007A | M3 browser application (new PR, cloud only) | Loopback server, React/Vite client, instance lease (A-039-02), channel rename/delete, start preview; `test:web` 23/23, `test:e2e` 7/7. Architect Review 040: architecture and section 7 decisions accepted |
| 007A.1 | Review 040 closeout (same PR #28) | A-040-01 failure wording; A-040-02 deletion refused while an interrupted discussion is unreviewed (M3-24, M3-25). Stopped for final Architect verification |
| 008A | S3 native suite corrections, recovery closeout, remaining verification plan (new PR) | Recovery closed (RC-3 to RC-6 complete; final stage E `E-20261222T030420Z` PASS). 4C-1/4C-2: `empty-dacl` and `no-user-entry` simulation-only; 4C-3: structural cleanability screen and runtime guard; 4C-4 P-b: W12 part a and W14 to simulation, W24 last with per-claim credit; 4C-5: E1 comparison recorded; s42 (25 tests); suite 0.6.0; fingerprint `6df3502a9bb1598a`. Stopped for Architect review |
| 008B, 008C | Native Windows runs on `d405a17` (`6df3502a9bb1598a`; Eric-supplied results) | 008B: A, B, C1, E, stage C PASS. 008C: stage D `D-20261222T160336Z` exit 1, S3-W16 FAIL (N7), 7 cases passed, 9 not run; stage E `E-20261222T160359Z` PASS, nothing left. D-7 and D-8 consumed |
| 008D | W16 ancestor pinning correction (PR #31, merged, `57f2756`) | F-008D-1 pin access, F-008D-2 synchronization; helpers rebuilt; s43; suite 0.7.0; fingerprint `42fd2ce00f39f997` |
| 008E | Native Windows run on `57f2756` (`42fd2ce00f39f997`; Eric-supplied results) | A, C1, stage C PASS; stage D `D-20261223T101606Z` exit 1: 9 cases PASS including **S3-W16**, S3-W05 FAIL, 7 not run; stage E PASS, nothing left. D-7 and D-8 consumed |
| 008F, 008F.1 | W05 correction and stage D consolidation (PR #32) | F-008F-1 (V8 saw the real profile), F-008F-2 (registration before proof), F-008F-3 (half-written marker without proof); F-008F-4 accepted (Review 042: simulation evidence for two W24 claims); A-042-01 continuation classification corrected in 008F.1; s44; suite 0.8.1; fingerprint `9886459f6387c6f2`; binaries unchanged. Stopped for final Architect verification |
| 005B.3F.3E.1 | Review 031 corrections (same PR #19) | Public development recorded (A-031-01); run name from `github.sha` only and expression placement enforced (A-031-02, CI-11s); workflow identity and Git blob SHA-256 convention (A-031-03); Review 031 record. Stopped for final Architect review; no workflow run |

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
| S3 native verification (S3.5) | **Run on `49b827fffc38c161` (2026-12-21, Architect-supplied): stages A, B, C1, E and C PASS; stage D exit 1 (S3-W02 FAIL on test-side defects A-034-01 and F-3F4A-1, 18 rows not run); corrected in 005B.3F.4A (fingerprint `05a3474058616d5a`, merged). Native Run 3 on `05a3474058616d5a` (Architect-supplied): A, B PASS; C1 FAIL (s39 path separators, A-035-01, test-side), corrected in 005B.3F.4B.1 (fingerprint `eb87528b14a1811e`). Stage D Run 2 on `eb87528b14a1811e` (Architect-supplied): A, B, C1, E, C PASS; stage D exit 3 (W02, W03, W04, W06, W07, W09, W10 passed; 12 not run; W10's empty-DACL fixture left without identity, F-3F4C-1); stage E exit 1 (one blocking run container). **Recovery closed (008A): the retained objects were removed by the owner-executed recovery (RC-1 to RC-6); final stage E `E-20261222T030420Z` PASS, 0 blocking, 20 acknowledged. Suite corrected in 008A (fingerprint `6df3502a9bb1598a`, in review): stage D has 17 cases, S3-W10 and S3-W14 simulation only. 008B on that fingerprint: A, B, C1, E, C PASS; 008C: stage D exit 1 at S3-W16 (a pinned ancestor was renamed), corrected in 008D (fingerprint `42fd2ce00f39f997`, merged). 008E on it: A, C1, C PASS; stage D exit 1 at S3-W05 (test harness), W16 PASS; corrected in 008F (fingerprint `9886459f6387c6f2`, in review; stages C and D must run once more). S3 not natively accepted; no D-7 or D-8 valid; nothing authorized** | [008A closeout](docs/milestones/008A-w10-recovery-closeout.md), [008A record](docs/milestones/008A-s3-native-suite-corrections-record.md), [remaining verification plan](docs/milestones/008A-remaining-windows-verification-plan.md); [Stage D Run 2 evidence](docs/reviews/M0B-prep/005B.3F.4C-native-stage-d-run-2-evidence-record.md), [W10 investigation](docs/milestones/005B.3F.4C-stage-d-run-2-w10-investigation.md), [recovery package](docs/milestones/005B.3F.4C-fixture-recovery-decision-package.md); [Run 1 evidence](docs/reviews/M0B-prep/005B.3F.4A-native-run-evidence-record.md), [investigation](docs/milestones/005B.3F.4A-stage-d-run-1-investigation.md); retest sequence in its section 13 and the [guide](docs/milestones/005B.3E-S3.4-windows-verification-guide.md) |
| Windows CI (GitHub-hosted, elevated) | **Run 4 on `fc4cd60`: PASS (1,343 passed, 0 failed, 25 skipped), accepted by the Architect (005B.3F.4C); Run 3 on `5e54089`: PASS (1,327/0/25); offline regression baseline technically accepted by the Architect (005B.3F.3I)** | Run 4 `50713208814` (2026-12-21): M0A 161/148/0/13, readiness 318/313/0/5, S3 875/868/0/7 (s39 on Windows for the first time), CI 14/14, postconditions held. Run 3 `50698194444` (2026-12-21): M0A 161/148/0/13, readiness 318/313/0/5, S3 859/852/0/7, CI 14/14, postconditions held; R30 resolved one relative alias (`LA`) with a consistent numeric view; A-032-02, A-033-01 to A-033-03 resolved within scope. Run 1 `50680241630` on `6fc51e2`: 7 failures (A-032-01 to A-032-04). Run 2 `50692216350` on `9d5b95f`: one failure (R30, alias `LA`) ([evidence record](docs/reviews/M0B-prep/005B.3F.3H-windows-ci-evidence-record.md)). Elevated hosted runner only: never native evidence from Eric's PC. F-3F3G-2 open |
| Individual subscription authentication and billing behaviour | Not verified (UNKNOWN) | Software cannot verify account-side settings; requires M0B and Eric's evidence. Run 4 observation, separate from M0A containment: one API-key variable name is set in the environment (`OPENAI_API_KEY`, name only; value never read), so BILL-CODEX is FAIL until it is removed or excluded for provider runs |

## Outstanding blockers

1. The runtime work root does not exist yet. Its read-only validation
   (`--work-root`, S2) is implemented in 005B.2B, its inspection order
   corrected in 005B.2C, its tests corrected in 005B.2E and 005B.2F, and is technically verified on native Windows (run 3, 005B.2H) and merged (PR #8, `5bf58d0`); S3 is planned in 005B.3A (merged, `cae5fc0`) its pure logic S3.1 is implemented in 005B.3B (merged, `f75a4c7`); the native helper S3.2 is implemented and cross-built in 005B.3C (E-12 option A approved; never executed; merged, `4d520d8`); S3.3 integration in 005B.3D (merged, `63c2ac0`); the S3.4 native suite is prepared in 005B.3E (merged, `79c62a1`; S3.5 stages A and B passed, C and D paused, 005B.3F.1); journal integration and readiness schema 4 (S3.3) are implemented in 005B.3D and corrected in 005B.3D.1 (cloud only, merged); native stages C and D are not authorized; the location (E-1), creation (S3 helper, S4 real
   creation, E-2, E-12) and the attempt lifecycle (S5) are open. Until
   a work root is created by Boardroom and verified, every provider stays
   below the top readiness level, and initialization and provider
   execution stay unauthorized.
2. **Windows trust-boundary findings (005B.3F.1, merged with PR #14; fixtures relocated in 005B.3F.2 and corrected in 005B.3F.2A, merged with PR #15; test-side regression corrections in 005B.3F.3A and 3F.3B, merged with PR #16; legacy `%TEMP%` names classified in 005B.3F.3D, in review).** On
   Eric's PC, `%TEMP%` grants delete rights to principals outside the
   trusted set (`CodexSandboxUsers` and two unresolved identities), so
   S3.5 stages C and D cannot complete with fixtures in `%TEMP%`;
   contract J fails on the real profile chain (SYSTEM owner; Codex read
   grants), which blocks the S4 journal; provider homes created by
   inheritance would fail contract D. Proposed corrections AM-1 to AM-6
   were reviewed (Review 026; Option E preferred in principle) and
   revised in 005B.3F.1A; Eric approved D-2 (design R), implemented in
   the cloud in 005B.3F.2 (fixtures move to private
   `%LOCALAPPDATA%\br-s3-*` run containers); D-3, D-7 and D-8 are
   pending, and contract J on the real profile chain is unchanged.
3. Provider eligibility for personal scripted use and billing
   precedence are unverified for all three providers (blocks M0B live
   tests and M2). Run 4 also showed an API-key variable name set on
   Eric's PC (billing risk for Codex) and only one of three provider
   CLIs present. Remaining provider-readiness gaps: no approved
   execution identity; homes and working directory not initialized;
   parent-folder isolation can only be checked by presence offline;
   authentication, subscription eligibility and account-side billing
   unverified; Codex and Grok not installed (D2, D3); terms decision D8
   pending.
4. Residual containment limitations, by design and documented in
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
| 3c | Accept ADR-007 (runtime work root and attempt isolation), Proposed (PR #7 merged, `988f462`). Group A decided on 2026-12-19 (E-10, E-7, E-3, E-4 option a, for S2 design only; E-8 by the merge) and I-1 to I-3 resolved by the Architect; groups B to E remain ([005B.2A-owner-decision-package.md](docs/milestones/005B.2A-owner-decision-package.md)); group B (E-12, E-2 (ii); **E-12 option A approved by Eric on 2026-12-19**, E-2 (ii) not approved) is prepared copy-ready in [005B.3A-S3-owner-decision-package.md](docs/milestones/005B.3A-S3-owner-decision-package.md), with Architect items I-4 and A-3A-1 to A-3A-5. Open for review from 005B.2B: findings F-S2-1 to F-S2-11, in particular F-S2-3 (contract D `NOT_USABLE` home treated as unresolved, not blocked) | Eric / Architect |
| 3d | 005B.3F.1/1A decisions: D-1 root-cause analysis; D-2 fixture location (Option C, design R: per-run private `%LOCALAPPDATA%\br-s3-<random>`) **approved by Eric (005B.3F.2, cloud implementation only)**; D-3 production contract J amendment AM-1 with AM-4/G10 (separate later assignment); D-4 settled (stage C paused, no exploratory run); D-5 diagnostic not needed now; D-6 Codex attempt-folder contract (S5); D-7 new stage C fixture-creation authorization; D-8 E-2 (ii) re-issued for design R ([investigation section 12](docs/milestones/005B.3F.1-windows-environment-investigation.md#12-decisions-requested)) | Architect / Eric |
| 3f | 005B.3F.3E: authorize (or not) each manual Windows CI run after the Architect review, Grok Review 031 and the A-029-03 checklist (plan, remaining compute, payment method, budget with stop usage); before each run, confirm the workflow identity at the commit to be run (A-031-03); reassess billing if visibility changes (A-031-01); consider repository settings that make the owner control real (collaborators, rules for `main` and `.github/workflows`, Actions settings; F-3F3E-2); O-C5 (short temporary path) after the first run | Eric |
| 3g | 005B.3F.3G: ~~one more manual CI run~~ **done** (run 2, `50692216350`, by Eric); A-032-02 cause confirmed and addressed by A-033-01 (option b' in 005B.3F.3H); F-3F3G-2 (preflight short-name check) still open | Architect / Eric |
| 3h | ~~005B.3F.3H: merge and one manual CI run~~ **Done**: PR #21 merged (`5e54089`), Run 3 passed and accepted (005B.3F.3I). Original text: after Architect review and Grok Review 033, merge (or not) and authorize (or not) one manual CI run of the merged revision for the hosted evidence of section 9 of the [correction record](docs/milestones/005B.3F.3H-windows-ci-run-2-correction.md) (A-032-02 and A-033-01 stay open until then); F-3F3H-2 (native helper SDDL aliases) and F-3F3H-3 (unlisted built-in aliases) for a later decision | Architect / Eric |
| 3i | ~~005B.3F.3I: merge, native steps 0 to 6, D-7, D-8~~ **Done**: PR #22 merged (`f30ba91`); the native run on `49b827fffc38c161` used and consumed D-7 and D-8 (recorded in 005B.3F.4A) | Eric |
| 3j | 005B.3F.4A: ~~merge~~ **merged** (PR #23, `39345a3`); the F-3F4A-1 decision (file rule (a) recommended) is not recorded in the repository yet | Architect / Eric |
| 3k | ~~005B.3F.4B.1: merge, CI run, native sequence, D-7, D-8~~ **Done**: PR #24 merged (`fc4cd60`); Windows CI Run 4 passed and accepted; Stage D Run 2 used and consumed D-7 and D-8 for `eb87528b14a1811e` (recorded in 005B.3F.4C) | Eric |
| 3l | ~~005B.3F.4C / 4C.1 / 4C.2: merge; decisions 4C-1 to 4C-5, RC-1, RC-2~~ **Done**: PR #25 merged (`87d2883`); Eric approved 4C-1 to 4C-5, RC-1 and RC-2 (recorded in 005B.3F.4D); 4C-7 deferred. ~~Open: the implementation assignment; RC-3 to RC-6~~ **Done in 008A** (implementation in review; recovery closed). Original text: the separate implementation assignment for the approved test-side corrections; **RC-3** (execution of the 005B.3F.4D diagnostic, after the final Architect verification of 005B.3F.4D.1), then RC-4 to RC-6 ([recovery package, section 6](docs/milestones/005B.3F.4C-fixture-recovery-decision-package.md#6-authorization-boundaries-and-decisions)); the retained run container blocks every native stage C and D until recovered | Architect / Eric |
| 3m | ~~008A: Architect review; merge~~ **merged** (`d405a17`), native runs 008B and 008C done, superseded by 3n. Original text: then, each separately: a run assignment naming the read-only stages and C1, a new D-7 and a new D-8 / E-2 (ii) for the merged fingerprint, the Architect's review of the expected exit 6 stage D run, and a written removal instruction for the declared S3-W24 folder ([plan, section 8](docs/milestones/008A-remaining-windows-verification-plan.md#8-remaining-owner-authorizations)). Optional reductions R-1 and R-2 need the Architect's decision. F-008A-1 (`test:app` M1-43 fails on Windows on a test-side file removal) needs a small separate correction | Architect / Eric |
| 3n | ~~008D: Architect review; merge; run~~ **Done**: merged (`57f2756`), run in 008E | Architect / Eric |
| 3o | 008F.1: final Architect verification of PR #32; merge (or not); then a run assignment, a new D-7 and a new D-8 for the merged fingerprint ([record, section 8](docs/milestones/008F-w05-correction-and-stage-d-consolidation.md#8-minimum-remaining-windows-verification)) | Architect / Eric |
| 3e | 005B.3F.3C decisions: legacy `%TEMP%` classification O-L1 to O-L6 **approved by Eric (Group A), implemented in 005B.3F.3D**; Windows offline regression CI **approved by Eric (Group B) for a separate future assignment** (A-029-02 manual runs of a reviewed revision only, A-029-03 spending controls first; no workflow run or spending authorized; billing settings remain Eric's) ([Review 029 record](docs/reviews/M0B-prep/005B.3F.3C-review-029-record.md)) | Eric |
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

**Next activity (not an assignment):** Architect review of Assignment
005B.3F.4C.2 (final verification; Grok Review 037 approved 4C.1); Eric's decisions 4C-1 to 4C-6 ([record,
section 19](docs/milestones/005B.3F.4C-stage-d-run-2-w10-investigation.md#19-decisions-positions-and-new-findings))
and recovery steps RC-1 to RC-6 ([recovery
package](docs/milestones/005B.3F.4C-fixture-recovery-decision-package.md)).
The remaining native evidence is listed in the [matrix, section
17](docs/milestones/005B.3F.4C-stage-d-run-2-w10-investigation.md#17-minimum-remaining-evidence-matrix).
Then, each only when separately assigned or authorized: the recovery of
the run container retained by Stage D Run 2 (read-only investigation R1
first; no executable procedure exists yet); a small test-side correction
for W10 and W11 (and the declared-preservation choice) under the
decisions taken; one Windows CI run of the merged correction; and the
retest of the [record, section
8.5](docs/milestones/005B.3F.4C-stage-d-run-2-w10-investigation.md#85-minimum-defensible-retest-scope),
refined by the section 17 matrix,
in a new downloaded folder (stages A, B, C1 if named, stage E baseline,
stage C under a new D-7, stage D under a new D-8 / E-2 (ii), stage E).
Until the container is recovered, stage E fails W18 and stages C and D
refuse to start. Stage D Run 2's passed rows (W02, W03, W04, W06, W07,
W09 and the W10 read-back) are proposed to be carried forward for
unchanged behaviour (option E1); they are history, never gate evidence
for a new fingerprint. Windows CI results are "Windows CI
(GitHub-hosted, elevated)" evidence and never replace native evidence;
further CI runs each need Eric's authorization. The 20 `%TEMP%` entries
stay untouched (O-L6); retiring the legacy inventory waits for an
accepted design R stage C (O-L5). Separate maintenance item: M0A,
readiness and integration-world temporary fixtures (F-3F3A-3,
F-3F3B-1). Relabelling of the stage C tier and the legacy `%TEMP%`
wording (F-3F3I-2, F-3F3I-3) and an optional W30 pass condition for the
not-authorized answer (F-3F4A-2) wait until after native acceptance.
Separately later: the production contract J assignment (D-3: AM-1,
AM-4/G10); AM-2, A-020-01 and any `--init --apply` stay separate; AM-5
and AM-6 are deferred; F-3F3G-2, F-3F3H-2 and F-3F3H-3 open. No
work-root location is approved (E-1, E-2 (i) for S4). ADR-005 and
ADR-007 remain **Proposed**; M0A remains **closed**; S2 and S3.4 remain
accepted; S3 remains **pending native acceptance**; M0B remains **NOT
AUTHORIZED**. Initializing the dedicated homes, installing providers,
provider commands and sign-in each need their own authorization. The 20 `%TEMP%` entries
stay untouched (O-L6); retiring the legacy inventory waits for an
accepted design R stage C (O-L5). Separate maintenance item: M0A,
readiness and integration-world temporary fixtures (F-3F3A-3,
F-3F3B-1). Later relabelling of the stage C tier and the legacy `%TEMP%`
wording (F-3F3I-2, F-3F3I-3) waits until after native acceptance, since
any code change lapses D-7. Separately later: the production contract J
assignment (D-3: AM-1, AM-4/G10); AM-2, A-020-01 and any `--init
--apply` stay separate; AM-5 and AM-6 are deferred; F-3F3G-2, F-3F3H-2
and F-3F3H-3 open. No work-root location is approved (E-1, E-2 (i) for
S4). ADR-005 and ADR-007 remain **Proposed**; M0A remains **closed**; S2
and S3.4 remain accepted; S3 remains **pending native acceptance**; M0B
remains **NOT AUTHORIZED**. Initializing the dedicated homes, installing
providers, provider commands and sign-in each need their own
authorization.

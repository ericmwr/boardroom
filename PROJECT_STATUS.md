# Boardroom — Project Status

Last updated: 2026-12-27 (Assignment 013A.2)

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
| Development phase | **First live Claude Ask succeeded on Eric's PC (2026-12-27)** ([evidence](docs/reviews/M0B-prep/012A-first-live-claude-ask-evidence-record.md)): one attempt, expected answer, no extra charge seen; attribution of the individual usage inconclusive. **First live Codex Ask succeeded the same day** ([evidence](docs/reviews/M0B-prep/013A-first-live-codex-ask-evidence-record.md)): exact expected answer, one attempt; which model answered is unverified, billing verification pending. **Live Grok Ask is built in 013A, disabled, in review** |
| Current milestone | **M0A: accepted and closed** (PR #4, `1f3a892`). **M1: accepted and merged** (PR #27, `2e30fe7`). **M3: merged** (PR #28, `2b831a8`). **M0B preparation: S1, S2 and S3 accepted; S4-1 to S4-4 approved by Eric (2026-12-24) and implemented in 009B (PR #34, `455b60f`); the real work root was created and verified on Eric's PC in 009C and the Architect accepted S4 ([record](docs/reviews/M0B-prep/009C-work-root-creation-evidence-record.md)).** M2: first adapter merged (PR #38, `61554d3`), enabled by 011B (PR #39, `579ed36`) for at most three launches, first one successful; second adapter (Codex) merged (PR #40, `755428b`), enabled by 012B (PR #41, `524e7f6`), first question successful; third adapter (Grok) in review (013A), disabled |
| Current assignment | **013A.2: Grok runtime compatibility correction** (branch `claude/project-thread-8zfy6g`, base `376133a`): the check of Grok's unpacked programs now knows the real layout on Eric's PC ([record, section 13](docs/milestones/013A-live-grok-ask-record.md#13-013a2-the-real-layout-of-the-unpacked-programs)). Grok stays **disabled**; zero provider calls. **Awaiting Architect review; not merged.** Previous: 013A and 013A.1 (PR #42, merged `376133a`) |
| Approved master specification | [Boardroom-v0.3.md](Boardroom-v0.3.md) — approved baseline since PR #1 was merged (2026-12-18, merge commit `46bf591`) |
| Historical specification | [Boardroom-v0.2.md](Boardroom-v0.2.md) (unchanged) |
| Milestone plan | [docs/milestones/M0-plan.md](docs/milestones/M0-plan.md) (Assignment 001 proposal with Assignment 002 decisions and review dispositions) |
| Code in the repository | On `main`: M0A harness (`src/m0/`, `test/m0a/`), diagnostics (`tools/diagnostics/`), containment launcher (`native/win-job-launcher/`), readiness diagnostic (`src/readiness/`, `tools/readiness/`, `test/readiness/`), S3 journal, writer and helper (`src/workroot/`, `native/win-workroot-helper/`, `test/s3/`; creation only through `npm run workroot`), S3 native suite (`test/native-s3/`, `tools/native-s3/`), read-only W10 diagnostic (`tools/recovery-w10/`, finished), Windows CI policy tests (`test/ci/`), M1 engine (`src/app/`, `test/app/`), M3 server and browser client (`src/server/`, `web/`, `test/web/`, `test/e2e/`). attempt folders (`src/attempts/`, `test/attempts/`; used by the live path). Provider-home initialization (`src/readiness/home-init.ts`, `home-record.ts`; used in 010C). Windows attempt suite (`test/native-attempts/`, `tools/native-attempts/`, rehearsal in `test/attempts/native-sim/`). Live Ask for Claude and Codex (`src/live/`, `test/live/`) |
| Live provider calls | **At most three Claude Code launches over all time, approved by Eric in 011B**, each with its own confirmation; **one used, two left**. **At most three Codex launches over all time, approved by Eric in 012B**, **one used, two left**. Grok (budget 0) and the M0B echo and cancel launches: **NOT AUTHORIZED** |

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
| 007A.1 | Review 040 closeout (same PR #28) | A-040-01 failure wording; A-040-02 deletion refused while an interrupted discussion is unreviewed (M3-24, M3-25). **Merged by Eric with PR #28 on 2026-12-21 (`2b831a8`)** |
| 008A | S3 native suite corrections, recovery closeout, remaining verification plan (new PR) | Recovery closed (RC-3 to RC-6 complete; final stage E `E-20261222T030420Z` PASS). 4C-1/4C-2: `empty-dacl` and `no-user-entry` simulation-only; 4C-3: structural cleanability screen and runtime guard; 4C-4 P-b: W12 part a and W14 to simulation, W24 last with per-claim credit; 4C-5: E1 comparison recorded; s42 (25 tests); suite 0.6.0; fingerprint `6df3502a9bb1598a`. **Merged by Eric with PR #29 (`d405a17`)** |
| 008B, 008C | Native Windows runs on `d405a17` (`6df3502a9bb1598a`; Eric-supplied results) | 008B: A, B, C1, E, stage C PASS. 008C: stage D `D-20261222T160336Z` exit 1, S3-W16 FAIL (N7), 7 cases passed, 9 not run; stage E `E-20261222T160359Z` PASS, nothing left. D-7 and D-8 consumed |
| 008D | W16 ancestor pinning correction (PR #31, merged, `57f2756`) | F-008D-1 pin access, F-008D-2 synchronization; helpers rebuilt; s43; suite 0.7.0; fingerprint `42fd2ce00f39f997` |
| 008E | Native Windows run on `57f2756` (`42fd2ce00f39f997`; Eric-supplied results) | A, C1, stage C PASS; stage D `D-20261223T101606Z` exit 1: 9 cases PASS including **S3-W16**, S3-W05 FAIL, 7 not run; stage E PASS, nothing left. D-7 and D-8 consumed |
| 008F, 008F.1 | W05 correction and stage D consolidation (PR #32) | F-008F-1 (V8 saw the real profile), F-008F-2 (registration before proof), F-008F-3 (half-written marker without proof); F-008F-4 accepted (Review 042: simulation evidence for two W24 claims); A-042-01 continuation classification corrected in 008F.1; s44; suite 0.8.1; fingerprint `9886459f6387c6f2`; binaries unchanged. **Merged by Eric with PR #32 on 2026-12-24 (`6acb6f4`)** |
| 008G | Final native Windows run on `6acb6f4` (`9886459f6387c6f2`; reports inspected by the Architect) | A, C1, stage C (4 cases), stage D `D-20261224T102124Z` (17 cases, exit 0) and stage E PASS; stage B carried forward from 008B; nothing left. D-7 and D-8 consumed. **Eric accepted S3** ([record](docs/reviews/M0B-prep/008G-native-run-evidence-record.md)) |
| 009A | S3 acceptance closeout and S4 readiness preparation (PR #33, merged `99fd5d6`) | S3 accepted in all status documents; advisory S4 preview; decisions S4-1 to S4-5; forward plan ([record](docs/milestones/009A-s3-closeout-and-s4-readiness.md)). Accepted by merge; S4-1 to S4-4 approved |
| 009B | Production work-root creation, S4 (new PR, cloud only) | Contract J amended (S4-1), private `Boardroom\` folder (S4-2), `npm run workroot`, manual recovery (S4-4), [009C procedure](docs/milestones/009C-windows-creation-procedure.md), [010A and 010B scopes](docs/milestones/010A-010B-implementation-scopes.md) ([record](docs/milestones/009B-s4-activation-record.md)). **Merged by Eric with PR #34 on 2026-12-25 (`455b60f`)** |
| 010A | Production provider-home initialization (new PR, cloud only) | One provider per run below the existing private `Boardroom\` folder; full re-check with both detections before every write; creation record; 30 refusal codes; Architect Review 045 recovery correction; decisions E-11, 10A-1, E-5, E-6, AM-5 and ADR-007 recorded; delivered on fingerprint `8f4a515ad3c63ab5` ([record](docs/milestones/010A-provider-home-initialization-record.md), [010C procedure](docs/milestones/010C-windows-claude-home-procedure.md)). Architect Review 046: accepted except A-046-01 |
| 010A.1 | Final correction to PR #35 (cloud only) | A-046-01: complete check with both detections also between an object's creation and its record line; 15 new regression cases; merged with `main` after 010B; fingerprint `6944d8b9c7077490`. **Merged by Eric with PR #35 on 2026-12-25 (`b4bcb88`)** |
| 009C | Creation of the production work root on Eric's PC (Eric-supplied result) | `C:\BoardroomRuntime` created; readiness `OK`, R6; journal trusted (six records), marker complete, no unexpected entry, identity matches. **S4 accepted by the Architect** ([record](docs/reviews/M0B-prep/009C-work-root-creation-evidence-record.md)) |
| 010B | Attempt isolation and process containment (cloud only) | Private folder and `TEMP` per attempt, complete inventory before removal, quarantine and restart rules, simulated Windows parts only; Windows verification open, 011A not started ([record](docs/milestones/010B-attempt-isolation-implementation-record.md)). **Merged by Eric with PR #36 on 2026-12-25 (`d818555`)** |
| 010D | Windows verification suite for attempt isolation (cloud only) | `npm run native:attempts`: nine cases, 010B section 5 plus general behaviour; AT-44 to AT-55; delivered on fingerprint `3245710375a345a8`; no production or native change. Architect Review 049: accepted except A-049-01 and A-049-02 |
| 010D.1 | Final verification safeguards (same PR #37, cloud only) | A-049-01: foundational claims stop the session; A-049-02: identity, type and confinement checked before every fixture change and retry; AT-56 to AT-60; fingerprint `728f5f39703f83af`. **Merged by Eric with PR #37 on 2026-12-26 (`ce74396`)**. **Run on Eric's PC and accepted by the Architect:** 9 of 9 cases, 48 claims, 300 objects created and removed, exit 0 ([record](docs/reviews/M0B-prep/010D-native-run-evidence-record.md)) |
| 010C | Claude Code's dedicated home on Eric's PC (Eric-supplied result) | Home INITIALIZED and PRIVATE, five objects verified, billing names CLEAR, work root OK, isolation `NO_CONTAMINATION_FOUND`, Claude executable `NATIVE_VERIFIED` (prefix `345996b4bdbae21d`, history only, not an approval); second check ALREADY INITIALIZED, exit 0 |
| 011A | First real Claude Code Ask integration (cloud only, zero calls) | Complete path from the browser to the harness, disabled by default; D8 and E-9 approved by Eric; [sign-in procedure](docs/milestones/011A-windows-claude-sign-in-procedure.md) proposed; [ADR-009](docs/decisions/ADR-009-live-provider-gate.md) proposed; fingerprint `fd1e2c0ba21dd8c3`. Architect Review 050: conditionally approved, A-050-01 and A-050-02 |
| 011A.1 | Review 050 corrections (same PR #38, cloud only, zero calls) | A-050-01: complete evidence of exactly the approved model, otherwise withheld; A-050-02: exactly one completed turn; strict rule only for live launches; LV-36 to LV-40, E2E-L5; [remaining Windows procedure](docs/milestones/011A-remaining-windows-procedure.md); fingerprint `952a6ceaf5473b97`. **Merged by Eric with PR #38 (`61554d3`)**; regression run of the 010D suite on it passed and accepted ([record](docs/reviews/M0B-prep/011B-windows-evidence-record.md)) |
| 011B | Enable the first live Claude Ask (cloud only, zero calls) | Approved executable 2.1.322.0, `claude-sonnet-4-6`, lifetime budget 3, sign-in and run record entered; LV-41, LV-42; fingerprint `f540c5c6fcad6903` ([record](docs/milestones/011B-first-live-ask-enablement.md)). **Merged by Eric with PR #39 on 2026-12-27 (`579ed36`)**; first live Claude Ask successful ([evidence](docs/reviews/M0B-prep/012A-first-live-claude-ask-evidence-record.md)) |
| 012A | Live Codex Ask integration (cloud only, zero calls) | Second provider on the same live path, disabled; own budget, authorization and folder rules; migration 4; LV-43 to LV-61, E2E-L6 to L8; [ADR-010](docs/decisions/ADR-010-codex-subscription-use.md) (D8 for Codex) proposed; fingerprint `e17f7037656b3ca0` ([record](docs/milestones/012A-live-codex-ask-record.md)). **Merged by Eric with PR #40 on 2026-12-27 (`755428b`)** |
| 012B | Enable the first live Codex Ask (cloud only, zero calls) | Codex 0.180.0 by its SHA-256, `gpt-6.2-sol`, low effort, own lifetime budget 3; A-052-03 (two exact lock names) and A-052-02 (budget line) corrected; LV-62 to LV-65; fingerprint `30c7eda788f5d1f1` ([record](docs/milestones/012B-enable-live-codex-ask.md), [Windows evidence](docs/reviews/M0B-prep/012B-windows-codex-evidence-record.md), [procedure](docs/milestones/012B-first-live-codex-procedure.md)). **Merged by Eric with PR #41 on 2026-12-27 (`524e7f6`)**; first live Codex Ask successful ([evidence](docs/reviews/M0B-prep/013A-first-live-codex-ask-evidence-record.md)) |
| 013A | Live Grok Ask integration (cloud only, zero calls) | Third provider on the same live path, disabled; check of the programs Grok unpacks, own budget, folder rules and answer rules; migration 5; LV-66 to LV-86, E2E-L9 to L11; [ADR-011](docs/decisions/ADR-011-grok-subscription-use.md) (D8 for Grok) proposed; fingerprint `ff4487b7356075ca` ([record](docs/milestones/013A-live-grok-ask-record.md), [procedure](docs/milestones/013A-windows-grok-procedure.md)). 013A.1: A-054-01 to A-054-03 corrected. Merged (PR #42, `376133a`) |
| 013A.2 | Real layout of Grok's unpacked programs (cloud only, zero calls) | Archive hash pinned, two empty marker files and Grok's own file list validated, all 670 files still compared one by one; LV-87, LV-88; fingerprint `7f5a09d507331db8`. Awaiting review |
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
| Installed provider CLIs (Codex, Claude Code, Grok Build) | **Claude Code: one version approved (011B), signed in, first live Ask successful. Codex CLI 0.180.0: installed, signed in, approved in 012B, first live Ask successful. Grok Build 2.0.25: installed by Eric, not approved, not signed in, never run by Boardroom** | Readiness discovery on Windows (004B code, fingerprint `8a6e66d006f32dd9`): Claude Code native `claude.exe` behind the npm shim, Authenticode Valid, "Anthropic, PBC", 2.1.322 (`NATIVE_VERIFIED`); Codex and Grok not found then (Codex installed since). For executable selection the readiness diagnostic supersedes the M0A `PROV-*` checks (C9; M0A run 4 saw only the `.cmd` shim). Only Claude Code 2.1.322.0 with the SHA-256 approved in 011B and Codex 0.180.0 with the SHA-256 approved in 012B may be started |
| Dedicated provider homes and working directory | Claude home: **created and verified (010C)**; Codex home: **created and confirmed** ([evidence](docs/reviews/M0B-prep/012B-windows-codex-evidence-record.md)); Grok home: **created, programs unpacked** (Eric, 013A.2), not signed in. Work root: **created and verified (009C), S4 accepted** | ADR-005 and ADR-007 (Accepted 2026-12-25). Approved work-root location `C:\BoardroomRuntime` (S4-3). The homes need the private `Boardroom\` folder first, enforced in code since 010A; A-020-01 is closed in code, not yet seen on Windows |
| S3 native verification (S3.5) | **Accepted by Eric on 2026-12-24** after run 008G on fingerprint `9886459f6387c6f2` | [008G record](docs/reviews/M0B-prep/008G-native-run-evidence-record.md): all executed stages PASS, nothing left. Accepted under the agreed coverage decisions: W10, W14 and W12 part a by simulation, and two W24 claims by simulation only (not observed natively). The earlier runs and their corrected findings are in the completed-assignments table above and in [docs/reviews/M0B-prep](docs/reviews/M0B-prep/README.md) |
| Windows CI (GitHub-hosted, elevated) | **Run 4 on `fc4cd60`: PASS (1,343 passed, 0 failed, 25 skipped), accepted by the Architect (005B.3F.4C); Run 3 on `5e54089`: PASS (1,327/0/25); offline regression baseline technically accepted by the Architect (005B.3F.3I)** | Run 4 `50713208814` (2026-12-21): M0A 161/148/0/13, readiness 318/313/0/5, S3 875/868/0/7 (s39 on Windows for the first time), CI 14/14, postconditions held. Run 3 `50698194444` (2026-12-21): M0A 161/148/0/13, readiness 318/313/0/5, S3 859/852/0/7, CI 14/14, postconditions held; R30 resolved one relative alias (`LA`) with a consistent numeric view; A-032-02, A-033-01 to A-033-03 resolved within scope. Run 1 `50680241630` on `6fc51e2`: 7 failures (A-032-01 to A-032-04). Run 2 `50692216350` on `9d5b95f`: one failure (R30, alias `LA`) ([evidence record](docs/reviews/M0B-prep/005B.3F.3H-windows-ci-evidence-record.md)). Elevated hosted runner only: never native evidence from Eric's PC. F-3F3G-2 open |
| Individual subscription authentication and billing behaviour | Sign-in confirmed by Eric (011B); Claude: plan activity seen and no extra charge at the first Ask, attribution inconclusive; Codex: ChatGPT sign-in confirmed by Eric (012B), first Ask successful, subscription routing and billing **not verified**; Grok: plan eligibility **open** (013A record, section 4) | Software cannot verify account-side settings; requires M0B and Eric's evidence. Run 4 observation, separate from M0A containment: one API-key variable name is set in the environment (`OPENAI_API_KEY`, name only; value never read), so BILL-CODEX is FAIL until it is removed or excluded for provider runs |

## Outstanding blockers

1. **Grok plan eligibility:** Grok Build 2.0.25 says that it needs a unified X Subscription; an
   older SuperGrok plan may be refused. Only Eric's account can show which plan it is
   ([013A record, section 4](docs/milestones/013A-live-grok-ask-record.md#4-subscription-and-terms)).
   No upgrade, purchase or plan change is authorized. Claude and Codex are not affected.
2. **Billing of the first Codex answer** is not verified yet; the answering model cannot be verified.
3. Provider eligibility for personal scripted use and billing
   precedence are unverified for all three providers (blocks M0B live
   tests and M2). Run 4 also showed an API-key variable name set on
   Eric's PC (billing risk for Codex) and, then, only one of three provider
   CLIs present. Remaining provider-readiness gaps: no approved
   execution identity and no sign-in for Grok;
   parent-folder isolation can only be checked by presence offline;
   authentication, subscription eligibility and account-side billing
   unverified; D8 for Grok open (ADR-011). D8 for Claude was approved by
   Eric for private, personal use, with the remaining uncertainty acknowledged.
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
| 3 | ~~Accept ADR-005~~ **Done**: accepted by Eric (E-11) on 2026-12-25, with 10A-1 (Claude Code first) | Eric |
| 3c | ~~Accept ADR-007~~ **Done**: accepted by Eric with ADR-008 on 2026-12-25; E-5, E-6 and AM-5 approved. Settled before: E-3, E-4, E-7, E-8, E-10, E-12, E-1 (S4-3), E-2 (ii). E-2 (i) was S4-5 (used). E-9 **approved** by Eric (011A, 2026-12-26): Claude Code may maintain its own sign-in session in the dedicated folder | Eric / Architect |
| **S4** | ~~S4-1 to S4-4~~ **approved by Eric on 2026-12-24** ([ADR-008](docs/decisions/ADR-008-journal-trust-anchor-and-private-application-folder.md)). S4-5 **used** by 009C; S4 accepted by the Architect | Eric / Architect |
| 10 | ~~Before 010A and 010B: E-11, 10A-1, E-5, E-6, AM-5, ADR-007~~ **Done**: all approved by Eric on 2026-12-25 | Eric |
| 11 | ~~010C~~ **Done** (Eric's PC, result in 011A). Original text: create Claude Code's home on the PC, for one fingerprint, after 009C, the merge of 010A and the reviewed preview ([procedure](docs/milestones/010C-windows-claude-home-procedure.md)) | Eric / Architect |
| 12 | ~~Before the first real Ask: D8, E-9, regression run, executable, sign-in, model, call budget~~ **Done**: all given by Eric, the last ones in 011B. 011B merged, first question successful | Eric / Architect |
| 13 | ~~010D run and the regression run after 011A~~ **Done**, both accepted (`728f5f39703f83af`, `952a6ceaf5473b97`). Open: confirm that the constants of 011B need no further run (recommended: none, F-011B-3) | Architect |
| 14 | ~~012A: D8 for Codex, publisher, folder, sign-in, sign-in storage, model and effort, budget~~ **Done** (approved by Eric, recorded in 012B; the Architect accepted that no further isolation run is needed). Open, Architect: AM-6 needs no exception (recommended) | Architect |
| 15 | 013A: plan type, D8 for Grok (ADR-011), ~~publisher `X Corp.`~~ (accepted by the Architect), ~~Grok folder, unpacking~~ (done), sign-in, Grok's own copy of conversations, model and effort, budget ([record, section 2](docs/milestones/013A-live-grok-ask-record.md#2-decisions-for-eric)); ~~no further isolation run~~ (accepted by the Architect where dependencies are unchanged) | Eric / Architect |
| 3d | 005B.3F.1/1A decisions: D-2 (design R) approved and implemented; D-1, D-4, D-5 settled; ~~D-7, D-8~~ consumed, none valid. **D-3 (S4-1) approved.** D-6 (Codex attempt-folder contract, AM-6) before Codex runs | Architect / Eric |
| 3f | 005B.3F.3E: authorize (or not) each manual Windows CI run after the Architect review, Grok Review 031 and the A-029-03 checklist (plan, remaining compute, payment method, budget with stop usage); before each run, confirm the workflow identity at the commit to be run (A-031-03); reassess billing if visibility changes (A-031-01); consider repository settings that make the owner control real (collaborators, rules for `main` and `.github/workflows`, Actions settings; F-3F3E-2); O-C5 (short temporary path) after the first run | Eric |
| 3g | 005B.3F.3G: ~~one more manual CI run~~ **done** (run 2, `50692216350`, by Eric); A-032-02 cause confirmed and addressed by A-033-01 (option b' in 005B.3F.3H); F-3F3G-2 (preflight short-name check) still open | Architect / Eric |
| 3h | ~~005B.3F.3H: merge and one manual CI run~~ **Done**: PR #21 merged (`5e54089`), Run 3 passed and accepted (005B.3F.3I). Original text: after Architect review and Grok Review 033, merge (or not) and authorize (or not) one manual CI run of the merged revision for the hosted evidence of section 9 of the [correction record](docs/milestones/005B.3F.3H-windows-ci-run-2-correction.md) (A-032-02 and A-033-01 stay open until then); F-3F3H-2 (native helper SDDL aliases) and F-3F3H-3 (unlisted built-in aliases) for a later decision | Architect / Eric |
| 3i | ~~005B.3F.3I: merge, native steps 0 to 6, D-7, D-8~~ **Done**: PR #22 merged (`f30ba91`); the native run on `49b827fffc38c161` used and consumed D-7 and D-8 (recorded in 005B.3F.4A) | Eric |
| 3j | ~~005B.3F.4A: merge; F-3F4A-1 file rule~~ **Done**: merged (PR #23, `39345a3`); the file rule is part of the accepted S3 suite | Architect / Eric |
| 3k | ~~005B.3F.4B.1: merge, CI run, native sequence, D-7, D-8~~ **Done**: PR #24 merged (`fc4cd60`); Windows CI Run 4 passed and accepted; Stage D Run 2 used and consumed D-7 and D-8 for `eb87528b14a1811e` (recorded in 005B.3F.4C) | Eric |
| 3l | ~~005B.3F.4C / 4C.1 / 4C.2: merge; decisions 4C-1 to 4C-5, RC-1, RC-2~~ **Done**: PR #25 merged (`87d2883`); Eric approved 4C-1 to 4C-5, RC-1 and RC-2 (recorded in 005B.3F.4D); 4C-7 deferred. ~~Open: the implementation assignment; RC-3 to RC-6~~ **Done in 008A** (implementation in review; recovery closed). Original text: the separate implementation assignment for the approved test-side corrections; **RC-3** (execution of the 005B.3F.4D diagnostic, after the final Architect verification of 005B.3F.4D.1), then RC-4 to RC-6 ([recovery package, section 6](docs/milestones/005B.3F.4C-fixture-recovery-decision-package.md#6-authorization-boundaries-and-decisions)); the retained run container blocks every native stage C and D until recovered | Architect / Eric |
| 3m | ~~008A: review, merge, runs~~ **Done** (`d405a17`; 008B, 008C). Still open: F-008A-1 (`test:app` M1-43 fails on Windows on a test-side file removal) needs a small separate correction | Architect / Eric |
| 3n | ~~008D: Architect review; merge; run~~ **Done**: merged (`57f2756`), run in 008E | Architect / Eric |
| 3o | ~~008F.1: verification, merge, run, D-7, D-8~~ **Done**: merged (`6acb6f4`), run in 008G, S3 accepted | Architect / Eric |
| 3e | 005B.3F.3C decisions: legacy `%TEMP%` classification O-L1 to O-L6 **approved by Eric (Group A), implemented in 005B.3F.3D**; Windows offline regression CI **approved by Eric (Group B) for a separate future assignment** (A-029-02 manual runs of a reviewed revision only, A-029-03 spending controls first; no workflow run or spending authorized; billing settings remain Eric's) ([Review 029 record](docs/reviews/M0B-prep/005B.3F.3C-review-029-record.md)) | Eric |
| 3b | ~~Runtime working-directory location and implementation assignments~~ **Superseded** by S4-3 (location) and row 3c | Eric / Architect |
| 3a | ~~D8~~ **approved conditionally by Eric** (private, personal use; 011A) (D1 to D7 and D9 recorded as directions in [M0B-provider-directions.md](docs/milestones/M0B-provider-directions.md); none authorizes action) | Eric |
| 4 | Update the Project Operating Instructions (section 14 named v0.2 and M0) — the instructions now in use are version-independent; confirm whether this is resolved (proposal D12) | Eric |
| 5 | Provider version checks (deferred until separately authorized) | Eric |
| 6 | M0B account evidence (D7), terms interpretation (D9) and call budget (D11: 3 echo + 3 cancel launches) | Eric |
| 7 | ~~Grok production prompt transmission~~ **Proposed in 013A**: standard input, never the command line; ACP not needed | Architect, with 013A |

Accepted requirement carried into M1 (not implemented): a provider
response must not become eligible for shared discussion or downstream
agent context unless the attempt satisfies the required execution and
containment integrity conditions; attempt accounting is preserved
([ROADMAP](ROADMAP.md), [run 4 evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)).

## Next planned assignment

**Next activity:** Architect review of 013A.2, then the short read-only check on Eric's PC.

**Recommended next step:** Eric looks at which plan his Grok account has (free, needs no merge). After
the merge, session 1 of the [Grok procedure](docs/milestones/013A-windows-grok-procedure.md), each part
with its own authorization. The full
sequence to a real Council is in
[section 5 of the 009A record](docs/milestones/009A-s3-closeout-and-s4-readiness.md#5-shortest-path-to-a-real-council).

Unchanged limits: only the three Claude Code launches of 011B and the three Codex launches of 012B are approved. Further
Windows runs, initializing homes, installing providers, any other provider command and
another sign-in each need their own authorization. ADR-005 and ADR-007 are
**Accepted**; acceptance authorizes no action by itself. Each Windows CI run needs Eric's authorization. The 20
acknowledged `%TEMP%` entries stay untouched (O-L6). Open maintenance
items that block nothing are listed in the
[008G record, section 3](docs/reviews/M0B-prep/008G-native-run-evidence-record.md#3-findings-closed-by-this-run).

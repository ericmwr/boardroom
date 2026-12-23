# Boardroom — Roadmap

Status: Approved baseline, with [Boardroom-v0.3.md](Boardroom-v0.3.md)
(PR #1 merged 2026-12-18)

Milestones follow the lifecycle in [CLAUDE.md](CLAUDE.md). No
milestone advances without Eric's approval. Detailed milestone plans
are kept in `docs/milestones/`.

| Milestone | Current state |
|---|---|
| M0A | **Accepted and closed** (Eric's acceptance in 004A.5; PR #4 merged 2026-12-18, `1f3a892`). Offline harness verified on native Windows (002.4); Windows Job Object containment implemented (004A, 004A.3) and verified in Windows run 4: containment verdict ACCEPTED, 21 of 21 ([evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)) |
| M0B | **Not authorized.** Offline preparation in progress: provider readiness diagnostic (004B to 004B.8) **accepted and merged** with PR #3 (2026-12-19, `72de17b`), technically verified on native Windows in run 2; ADR-005 Proposed; runtime working-directory isolation ([Option B](docs/milestones/runtime-working-directory-direction.md)) proposed in Assignment 005A ([proposal](docs/milestones/005A-runtime-working-directory-proposal.md), accepted as a planning baseline and merged with PR #5, 2026-12-19, `efdb120`); step S1 (TA-1 wording) implemented in 005B.1 and merged with PR #6 (`075abe3`); formalized as proposed [ADR-007](docs/decisions/ADR-007-runtime-work-root-and-attempt-isolation.md) in 005B.2A (PR #7 merged, `988f462`), with an [owner decision package](docs/milestones/005B.2A-owner-decision-package.md) (group A decided: E-10, E-7, E-3, E-4 option (a)); S2 (`--work-root` read-only validation) implemented in 005B.2B to 005B.2F and technically verified on native Windows (run 3, Architect-accepted), merged with PR #8 (`5bf58d0`); S3 planned in 005B.3A and accepted as the planning baseline (PR #9 merged, `cae5fc0`); S3.1 (pure journal logic, replay, writer lock, simulated creation) implemented and cloud-tested in 005B.3B, corrected after Grok Review 022 in 005B.3B.1 and 005B.3B.2, merged with PR #10 (`f75a4c7`); S3.2 (native creation helper, E-12 option A approved) implemented, cross-built and cloud-tested in 005B.3C (never executed; PR #11 merged, `4d520d8`); S3.3 (journal file store, writer synchronization, readiness integration, report schema 4) implemented in 005B.3D and corrected in 005B.3D.1 after Review 024 (cloud only; PR #12 merged, `63c2ac0`); S3.4 native fixture preparation and Windows guide prepared in 005B.3E, corrected in 005B.3E.1 after Review 025 and 005B.3E.2 (PR #13 merged, `79c62a1`; S3.4 accepted); S3.5 (native run) partially underway: stages A and B passed on Eric's PC, stages C and D paused after the Windows trust-boundary findings investigated in 005B.3F.1 ([investigation](docs/milestones/005B.3F.1-windows-environment-investigation.md), Review 026 corrections in 005B.3F.1A; PR #14 merged, `05f637c`); design R (D-2 approved) implemented in the cloud in 005B.3F.2 and corrected after Review 027 in 005B.3F.2A ([record](docs/milestones/005B.3F.2-fixture-relocation-implementation-record.md), PR #15 merged 2026-12-20, `a5e745c`: per-run private `%LOCALAPPDATA%\br-s3-*` containers, native helper boundary, stage C private-creation gate); Native Windows Regression Run 1 (stages A and B PASS, C1 `test:all` failed on test-side defects, C2 not run) investigated and corrected in 005B.3F.3A and, after Review 028, 005B.3F.3B ([record](docs/milestones/005B.3F.3A-regression-run-1-investigation.md), PR #16 merged 2026-12-20, `93de957`: accepted cloud regression correction baseline); the 20 legacy `%TEMP%` entries that blocked stage C are classified by exact name in 005B.3F.3D (005B.3F.3C proposals merged with PR #17, `907f213`; Eric approved O-L1 to O-L6; [implementation record](docs/milestones/005B.3F.3D-legacy-fixture-classification-implementation.md), with A-029-01 location separation; PR #18 merged 2026-12-20, `1864187`), and they stay untouched; a manual Windows offline regression CI ([feasibility](docs/milestones/005B.3F.3C-windows-regression-ci-feasibility.md); Group B approved) is implemented in 005B.3F.3E ([record](docs/milestones/005B.3F.3E-windows-ci-implementation.md), [run guide](docs/milestones/005B.3F.3E-windows-ci-run-guide.md); manual reviewed-revision runs for Eric's account only, A-029-02; billing checklist first, A-029-03; Grok Review 031 approved; 005B.3F.3E.1 merged with PR #19 (`6fc51e2`), workflow accepted; Windows CI Run 1 failed on six assertions (plus one parent), investigated and corrected in 005B.3F.3G ([record](docs/milestones/005B.3F.3G-windows-ci-run-1-investigation.md); report real-path leak A-032-01, CRLF source checks A-032-03/04 corrected; R30 hosted SDDL refusal A-032-02 instrumented; merged with PR #20, `9d5b95f`); Windows CI Run 2 resolved A-032-01/03/04 and confirmed A-032-02 (alias `LA`), corrected at the probe boundary in 005B.3F.3H (A-033-01: numeric descriptor view, strict parser unchanged; [record](docs/milestones/005B.3F.3H-windows-ci-run-2-correction.md); merged with PR #21, `5e54089`; Windows CI Run 3 passed with 1,327 passed, 0 failed, 25 skipped, A-032-02 and A-033-01 to A-033-03 resolved within scope, and the offline CI regression baseline technically accepted by the Architect in 005B.3F.3I ([record](docs/milestones/005B.3F.3I-ci-acceptance-and-native-preparation.md))); never a substitute for native evidence; each run needs Eric's authorization); native run on fingerprint `49b827fffc38c161` (2026-12-21, Architect-supplied): stages A, B, C1, E and C PASS, stage D failed at S3-W02 on test-side defects (A-034-01 adapter, F-3F4A-1 folder rule applied to a file), corrected in 005B.3F.4A ([record](docs/milestones/005B.3F.4A-stage-d-run-1-investigation.md); merged, `39345a3`); Native Run 3 on `05a3474058616d5a` stopped at C1 on a test-side path separator defect, corrected in 005B.3F.4B.1 ([record](docs/milestones/005B.3F.4B.1-native-run-3-c1-portability-correction.md); fingerprint `eb87528b14a1811e`, in review); Stage D Run 2 on that fingerprint left one fixture (005B.3F.4C); the recovery is closed and the approved suite corrections are implemented in 008A ([record](docs/milestones/008A-s3-native-suite-corrections-record.md), in review; fingerprint `6df3502a9bb1598a`); native stages C and D need a new D-7 and D-8 (E-2 (ii)) for the merged 008A fingerprint after fresh stages A, B, C1 and E ([plan](docs/milestones/008A-remaining-windows-verification-plan.md)); separately later: contract J roles and protected creation of Boardroom folders; S4 to S6 not implemented; directions D1 to D9 recorded ([M0B-provider-directions.md](docs/milestones/M0B-provider-directions.md)) |
| M1 | **Implemented in the cloud in Assignment 006A** (simulated adapters, SQLite, coordinator, terminal demo, offline tests; [record](docs/milestones/006A-M1-implementation-record.md)); stopped for Architect review, not merged. Response integrity (004A.4) implemented for simulated evidence |
| M2 to M5 | Not started |

"Cloud" and "Windows" refer to the environments defined in
[ADR-002](docs/decisions/ADR-002-cloud-development-and-windows-verification.md).

| Milestone | Name | Scope | Environment |
|---|---|---|---|
| M0A | Offline feasibility and safety testing | MVP | Cloud, plus a Windows diagnostic run |
| M0B | Live Windows provider verification | MVP | Windows |
| M1 | Conversation orchestration engine | MVP | Cloud |
| M2 | Live provider integration | MVP | Cloud build, Windows verification |
| M3 | User interface | MVP | Cloud |
| M4 | Testing, hardening and release | MVP | Cloud build, Windows verification |
| M5 | Open discussion and autonomous turn selection | **Post-MVP** | To be decided |

M0A and M0B together form the specification's M0 ("Prove the three
connections").

---

## M0A — Offline feasibility and safety testing

**Objective.** Prove, with fake provider clients only, that the
launch path enforces billing safety, secret hygiene, isolation inputs
and cancellation before any real client is involved.

**Dependencies.** Approved Boardroom-v0.3 baseline; approved M0 plan
(C1) after Grok review (G1) and Eric's approval. Both met: see
[docs/milestones/M0-plan.md](docs/milestones/M0-plan.md). Windows steps:
[docs/milestones/M0A-windows-verification-guide.md](docs/milestones/M0A-windows-verification-guide.md).

**Deliverables.**
- M0 plan with the per-provider verification matrix (C1 output).
- Offline fake-client test harness and test cases.
- Single-command Windows diagnostic utility for the Windows-specific
  checks, producing a sanitized report.
- Evidence report separating cloud results from Windows results.

**Acceptance criteria.**
- Child environment allowlist verified on every launch; synthetic
  sentinel "API key" and "paid endpoint" variables never reach
  children or logs.
- Ambiguous billing configuration blocks launch before dispatch.
- Success, refusal, invalid output, timeout, manual Stop, parent
  crash, lingering grandchild and late output all tested.
- Process-tree containment demonstrated **on Windows** with
  timestamps and exit evidence (cloud results do not satisfy this).
- No resume flags, shared conversation IDs or inherited agent memory;
  unique channel markers and independent Council inputs tested.
- Zero real provider launches.

## M0B — Live Windows provider verification

**Objective.** Confirm on Eric's Windows PC that each eligible
official CLI can take a prompt, return a reply and be cancelled under
Eric's individual plan without chargeable fallback.

**Dependencies.** M0A accepted. Per-provider evidence of plan
coverage, permitted use, billing controls and safe isolation. Eric's
explicit approval of the call budget.

**Preparation (offline, not M0B itself).** Provider readiness
diagnostic (`npm run readiness`, PR #3, merged): executable discovery,
publisher and content identity, dedicated homes (ADR-005),
working-directory isolation, six-stage reporting. Runtime working
directories (Option B): proposal 005A, revised in 005A.1 and 005A.2,
accepted as a planning baseline (PR #5 merged), with implementation
steps S1 to S6 (TA-1, implemented in 005B.1 and merged; read-only work-root validation, implemented in 005B.2B, verified on native Windows and merged (PR #8, `5bf58d0`); creation helper tested on
disposable fixtures, planned in 005B.3A as sub-steps S3.1 to S3.5 ([proposal](docs/milestones/005B.3A-S3-architecture-proposal.md), PR #9 merged); S3.1 implemented in 005B.3B to 005B.3B.2 ([record](docs/milestones/005B.3B-S3.1-implementation-record.md); merged, `f75a4c7`); S3.2 (native helper, E-12 option A approved) implemented in 005B.3C ([record](docs/milestones/005B.3C-S3.2-implementation-record.md); cloud build and tests only; merged, `4d520d8`); S3.3 implemented in 005B.3D ([record](docs/milestones/005B.3D-S3.3-implementation-record.md); cloud only; Review 024 corrections 005B.3D.1; merged, `63c2ac0`); S3.4 prepared in 005B.3E (native suite `npm run native:s3`, fixture boundary and cleanup, [Windows guide](docs/milestones/005B.3E-S3.4-windows-verification-guide.md); [record](docs/milestones/005B.3E-S3.4-implementation-record.md); Review 025 corrections 005B.3E.1, completion semantics 005B.3E.2; merged, `79c62a1`); S3.5 stages A and B passed ([evidence](docs/reviews/M0B-prep/005B.3F-S3.5-native-evidence-record.md)); stages C and D paused: fixtures relocated to design R in 005B.3F.2 (cloud only, in review); native stage C needs D-7 and stage D D-8 (E-2 (ii)), each with fresh stages A and B on the new fingerprint (005B.3F.3I: one consolidated native procedure, D-7 and D-8 re-issued bound to fingerprint `49b827fffc38c161`, both later given and consumed by the native run of 2026-12-21; stage D failed at S3-W02 on test-side defects corrected in 005B.3F.4A merged, A-035-01 corrected in 005B.3F.4B.1 (merged, `fc4cd60`; Windows CI Run 4 passed), fingerprint `eb87528b14a1811e`; Native Stage D Run 2 on it consumed D-7 and D-8: stage D stopped after W10 (empty-DACL fixture left without identity, F-3F4C-1), run container retained; 005B.3F.4C investigation and recovery package, with the 005B.3F.4C.1 Review 036 corrections (approved by Grok Review 037) and the 005B.3F.4C.2 clarifications, awaiting final Architect verification; S3 pending native acceptance; suite corrected in 008A; stage D of 008C failed at S3-W16, helper pinning corrected in 008D and verified in 008E, which failed at S3-W05 (test harness); corrected in 008F, one more native run needed); production contract J amendment (D-3) separately later; per-attempt working directories in the harness;
real work-root creation; integration evidence), each separately
authorized, and recorded as proposed ADR-007 (005B.2A, PR #7 merged, `988f462`). Later preparation steps (the steps above,
initializing the homes, installing Codex and Grok, non-model provider
commands, sign-in into the dedicated homes) each need their own
authorization.

**Deliverables.**
- Single-command diagnostic utility run by Eric that produces a
  sanitized report (versions, runtime, date, observed result, gaps).
- Feasibility report separating documented facts, observed results
  and owner confirmations.
- List of adapters cleared, and adapters left disabled with reasons.

**Acceptance criteria.**
- Echo batch: at most three launches, one unique harmless phrase per
  eligible provider, no retries; phrase present, clean exit, redacted
  evidence.
- Cancel batch (separately approved): at most three launches; all
  descendants exit, no late response accepted, no local retry.
- No chargeable fallback observed; unresolved providers stay
  disabled; any failure reported with the exact blocker.

## M1 — Conversation orchestration engine

**Objective.** Prove one conversation end to end without a UI, using
fake adapters.

**Dependencies.** M0A accepted (M0B not required for fake adapters).

**Deliverables.** Storage schema and migrations, fake adapters,
coordinator, terminal demo, offline test suite.

**Accepted requirement carried into M1 (Architect, Assignment 004A.4;
implemented in 006A for simulated evidence, [record, section 6](docs/milestones/006A-M1-implementation-record.md#6-response-eligibility-and-context-rules)): response integrity.** A provider response must not
become eligible for shared discussion or downstream agent context unless
the attempt meets the required execution and containment integrity
conditions. Attempt accounting is preserved: the attempt still counts
against the budget and is never retried. The M1 plan defines the exact
conditions (background in
[docs/reviews/M0/M0A-windows-run-4-evidence.md](docs/reviews/M0/M0A-windows-run-4-evidence.md),
section 9).

**Acceptance criteria.**
- Ask and Council proven with fixture replies.
- First-round Council inputs exclude peer answers; critique and
  rebuttal receive the required prior messages.
- Duplicate submissions, speaker-order tampering, forged commands,
  failures, retry caps, deadlines, stop races and restart tested.
- The offline test command launches zero real clients.

## M2 — Live provider integration

**Objective.** Connect only the adapters cleared in M0B.

**Dependencies.** M0B and M1 accepted.

**Deliverables.** Real adapters, sanitized parser fixtures, separately
enabled live smoke test with a visible call budget, Windows
verification report.

**Acceptance criteria.**
- Parsers tested for noisy output, malformed responses, missing
  executable, missing login and quota errors.
- Windows process cleanup verified on Windows.
- A three-turn exchange where each later agent refers to a unique
  detail from the prior reply, stopping after the third turn.
- Actual outcomes and unverified behaviour recorded.

## M3 — User interface

**Objective.** Build the local workspace (channel list, transcript,
composer, run details).

**Dependencies.** M1 accepted. Real providers not required (browser
tests use fakes).

**Deliverables.** Local web UI served from the same origin, browser
tests with fake providers.

**Acceptance criteria.**
- Readable long replies, keyboard controls, clear speakers, visible
  Stop, persistent remaining-attempt count, disabled providers with
  reasons.
- Two tabs, refresh mid-run, reopen after restart, context preview,
  isolated channels, safe text rendering, deletion and narrow screens
  tested.
- Backlog from M1 (A-039-02, Review 039): a second application instance
  must not mistake another live instance's discussion for a crashed one
  (instance lease or lock before restart recovery marks a run
  interrupted).

**Status.** Implemented in the cloud by Assignment 007A (simulated
providers only; A-039-02 resolved by an instance lease); awaiting
Architect review. See
[the 007A record](docs/milestones/007A-M3-browser-application-record.md).

## M4 — Testing, hardening and release

**Objective.** Prepare Eric's first release.

**Dependencies.** M2 and M3 accepted.

**Deliverables.** One-command Windows start procedure, prerequisite
checks, troubleshooting guide, backup and restore instructions,
sanitized example transcript, known-limits document.

**Acceptance criteria.**
- Clean setup on Windows, full offline suite and a user-authorized
  Council run verified.
- Stop, loss of a provider and restart exercised.
- No startup services, remote access or automatic billing enabled.

## M5 — Open discussion and autonomous turn selection (post-MVP)

**Objective.** Allow open discussion where agents select the next
speaker, within enforced budgets and human control.

**Dependencies.** M4 released and Eric's evaluation of Council. Scope
must be re-approved before planning starts.

**Deliverables (provisional).** Proposal, turn-selection rules with
hard budgets, tests proving no uncontrolled loops.

**Acceptance criteria (provisional).** Every run is human-started and
bounded; Stop and Pause behave as in Council; no unbounded agent
conversation is possible. To be finalized when M5 is approved.

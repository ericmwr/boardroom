# Boardroom — Roadmap

Status: Approved baseline, with [Boardroom-v0.4.md](Boardroom-v0.4.md)
(PR #53 merged 2026-12-29; before that version 0.3, PR #1)

Milestones follow the lifecycle in [CLAUDE.md](CLAUDE.md). No
milestone advances without Eric's approval. Detailed milestone plans
are kept in `docs/milestones/`.

| Milestone | Current state |
|---|---|
| M0A | **Accepted and closed** (Eric's acceptance in 004A.5; PR #4 merged 2026-12-18, `1f3a892`). Offline harness verified on native Windows (002.4); Windows Job Object containment implemented (004A, 004A.3) and verified in Windows run 4: containment verdict ACCEPTED, 21 of 21 ([evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)) |
| M0B | **Echo and cancel launches not authorized.** Offline preparation: S1 (`075abe3`), S2 read-only work-root validation (`5bf58d0`) and **S3 work-root creation on fixtures accepted**, S3 by Eric on 2026-12-24 after native run 008G ([record](docs/reviews/M0B-prep/008G-native-run-evidence-record.md)). **S4, the real work root:** S4-1 to S4-4 approved, created on the PC in 009C and **accepted by the Architect** ([record](docs/reviews/M0B-prep/009C-work-root-creation-evidence-record.md)). **Provider homes:** initialization merged with 010A (`b4bcb88`) ([record](docs/milestones/010A-provider-home-initialization-record.md)). ADR-005, ADR-007 and ADR-008 Accepted. History by assignment: [PROJECT_STATUS.md](PROJECT_STATUS.md) |
| M1 | **Accepted and merged** (006A, 006A.1; PR #27, `2e30fe7`; [record](docs/milestones/006A-M1-implementation-record.md)). Simulated adapters only |
| M2 | Claude Code Ask: merged (011A, 011B) and **first live Ask successful on the PC** ([evidence](docs/reviews/M0B-prep/012A-first-live-claude-ask-evidence-record.md)). Codex Ask: merged (012A), enabled in 012B ([record](docs/milestones/012B-enable-live-codex-ask.md)) and **first live Ask successful** ([evidence](docs/reviews/M0B-prep/013A-first-live-codex-ask-evidence-record.md)). Grok Ask: merged (013A, 013A.1, 013A.2); enabled in 013B for three launches ([record](docs/milestones/013B-enable-live-grok-ask.md)); first live question timed out, investigated in 013C ([record](docs/milestones/013C-grok-first-launch-record.md)), connection and instructions corrected in 013D ([record](docs/milestones/013D-grok-transport-and-instructions.md)). Live Council: built in 014A with simulated programs, enabled in 014C with Eric's six decisions, **first one successful** ([evidence](docs/reviews/M0B-prep/015A-first-live-council-evidence-record.md)); one approval for a whole Council built in 015A and enabled in 015A.1 with Eric's decision, not yet used with real providers ([record](docs/milestones/015A-single-approval-council-record.md)); parallel first answers assessed only ([015B](docs/milestones/015B-parallel-answers-assessment.md)) ([record](docs/milestones/014A-live-council-record.md), [014C](docs/milestones/014C-enable-live-council-record.md)). First Grok answer in a diagnostic, then through the browser; 300 s for Grok and 13 launches per provider since 014B ([record](docs/milestones/014B-grok-closeout-and-council-preparation-record.md)) |
| M3 | **Implemented and merged** (007A, 007A.1; PR #28, `2b831a8`; [record](docs/milestones/007A-M3-browser-application-record.md)). Project Context (007B) is replaced by projects: local snapshots built in 016C and merged (PR #54, `c34fdef`), accepted on Windows; investigation by Claude built in 016D-1 and switched off; GitHub and memory specified only ([Boardroom-v0.4.md](Boardroom-v0.4.md)). See "Projects and memory" below |
| M4, M5 | Not started |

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
diagnostic (`npm run readiness`, merged). Runtime work root and attempt
isolation ([ADR-007](docs/decisions/ADR-007-runtime-work-root-and-attempt-isolation.md),
Accepted) in steps, each separately authorized:

| Step | Content | State |
|---|---|---|
| S1 | Diagnostic wording | Accepted (005B.1) |
| S2 | Read-only validation, `--work-root` | Accepted, verified on Windows (005B.2B to 005B.2H) |
| S3 | Creation helper, journal and native fixture tests | **Accepted 2026-12-24** (005B.3A to 008G) |
| S4 | The real work root on Eric's PC | **Accepted** (009B; created and verified in 009C) |
| S5 | Attempt folders and containment | Implemented in the cloud and merged (010B, `d818555`, [record](docs/milestones/010B-attempt-isolation-implementation-record.md)); Windows verification suite in 010D ([record](docs/milestones/010D-attempt-isolation-windows-verification.md), merged `ce74396`, run on Windows and accepted; regression run after 011A passed and accepted); used by the live path of 011A |
| Homes | Dedicated provider homes, Claude Code first | Implemented and merged (010A, `b4bcb88`); Claude Code's home created on the PC in 010C |
| S6 | Integration evidence | Not started |

The sequence from here to the first real Ask and Council is in the
[009A record, section 5](docs/milestones/009A-s3-closeout-and-s4-readiness.md#5-shortest-path-to-a-real-council).
Initializing the homes, installing Codex and Grok, provider commands and
sign-in each need their own authorization.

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
providers only; A-039-02 resolved by an instance lease); accepted in
Review 040 and merged (PR #28, `2b831a8`). See
[the 007A record](docs/milestones/007A-M3-browser-application-record.md).

## Projects and memory (extends M2 and M3)

**Status:** specification 0.4 is the baseline, and Eric accepted this order (D-4, 2026-12-29): his own memory entries come after 016D, suggestions by an AI after 016F. **016C is merged
and its Windows check X0 accepted (2026-12-30). 016D-1 is merged, and its offline Windows check is accepted (2026-12-30). The newer Claude Code for X1 is approved beside the old one and answered its first question ([evidence](docs/reviews/016D-1B-windows-verification-evidence-record.md)). X1 ran once and was withheld before any project text was given ([evidence](docs/reviews/016D-1C-X1-run-evidence-record.md)); cause: [016D-1D](docs/milestones/016D-1D-extension-loaded-record.md); the question-free check of extensions ran once and needs another session: [016D-1F](docs/milestones/016D-1F-start-protocol-record.md).** Separate and closed: [016G-0](docs/milestones/016G-0-model-strategy-record.md), research on Grok 5; a registry of approved models for all providers is recommended as its own milestone after the Claude investigation work, not assigned. Nothing after it is built. Full plan with tests, dependencies, migrations and rollback: [016B roadmap](docs/milestones/016B-implementation-roadmap.md).

| Order | Phase | Result | Real launches for tests |
|---|---|---|---|
| 1 | 016C | Local snapshots, offline ([record](docs/milestones/016C-local-snapshots-record.md)); accepted on Windows ([evidence](docs/reviews/016D-1-windows-closeout-evidence-record.md)) | 0 |
| 2 | 016D-1, 016D-2 | Claude: connection test ([built, off](docs/milestones/016D-1-claude-investigation-record.md)), then the first useful version | 1 for the newer program (used), 1 for X1 (used, withheld; a second needs its own decision), then 3 |
| 3 | Memory 1 | Eric's own approved entries | 0 |
| 4 | 016E | Codex | 2 |
| 5 | 016F-1, 016F-2 | GitHub: public files; private repositories and history | 0; at most 2 |
| 6 | Memory 2 | Suggestions and conflicts | 0 |
| 7 | 016G | Grok, controlled test | 3 |
| 8 | 016H | Council with investigation | 6 |

The existing launch budget covers the tests but leaves almost nothing for use. Left on 2026-12-30: Codex 8, Claude 7, Grok 5.

**Product priority (Eric, 2026-12-30):** each provider investigates independently, and meaningful disagreement stays visible. **Deferred:** parallel processing ([015B](docs/milestones/015B-parallel-answers-assessment.md)).

**Future optimization, not scheduled (Review 074):** faster snapshot creation and text search. Measured on Eric's PC with 20,000 files: creation 80.4 s, search 10.3 s ([times](docs/reviews/016C-X0-native-run-evidence-record.md#measured-times)). The checks directly
before each opening stay.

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

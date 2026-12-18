# Boardroom — Project Status

Last updated: 2026-12-18 (Assignment 004A)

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
| Current milestone | **M0A — Offline feasibility and safety testing (open)**. The offline harness is verified in the cloud and on native Windows. M0A stays open pending native Windows acceptance of the 004A containment launcher (unobserved-breakaway requirement) |
| Current assignment | **004A — Native Windows Job Object containment** (implementation, in review): per-attempt Job Object launcher (`native/win-job-launcher/`, [ADR-006](docs/decisions/ADR-006-windows-job-object-containment.md)) integrated into the harness, tests T33 to T40, Windows checks W1 to W19. Cloud evidence only; native Windows run pending ([guide](docs/milestones/M0A-windows-containment-verification.md)). Assignment 004B (provider readiness) runs in parallel on its own branch. Previous: 002.4 Windows verification evidence (PR #2, merged) |
| Approved master specification | [Boardroom-v0.3.md](Boardroom-v0.3.md) — approved baseline since PR #1 was merged (2026-12-18, merge commit `46bf591`) |
| Historical specification | [Boardroom-v0.2.md](Boardroom-v0.2.md) (unchanged) |
| Milestone plan | [docs/milestones/M0-plan.md](docs/milestones/M0-plan.md) (Assignment 001 proposal with Assignment 002 decisions and review dispositions) |
| Code in the repository | M0A offline harness (`src/m0/`), fake-provider tests T1 to T32 (`test/`), diagnostic utility and one-command verification (`tools/diagnostics/`) — submitted in PR #2 (Assignments 002, 002.1, 002.2 and 002.3). **The Boardroom application itself is not implemented** |
| M0B live provider verification | **Not authorized** |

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

Assignment 002 (with the 002.1 corrections) is in review and is not
complete until Eric accepts and merges PR #2. M0A is not complete until
the Windows verification is also accepted.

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
| Windows process-tree control and isolation (T14, T15, T22) | **Observed processes: verified. Unobserved breakaway: not contained** | T14, T15 observed cases and T22 pass natively (runs 1 and 2). A detached grandchild that is never observed escapes (`SIM-BREAKAWAY-UNOBSERVED` FAIL); in the test it ended only because of the fake's time limit. This is an unresolved **production** containment requirement, not a harness defect |
| Installed provider CLIs (Codex, Claude Code, Grok Build) | Not verified | The diagnostic locates them without running them; real verification is M0B (not authorized) |
| Individual subscription authentication and billing behaviour | Not verified (UNKNOWN) | Software cannot verify account-side settings; requires M0B and Eric's evidence |

## Outstanding blockers

1. Containment of unobserved breakaway processes on Windows keeps M0A
   open. The offline harness verification itself is complete (cloud and
   native Windows).
2. Provider eligibility for personal scripted use and billing
   precedence are unverified for all three providers (blocks M0B live
   tests and M2).
3. Containment of a process that escapes before it can be observed is
   not guaranteed without an OS-level mechanism (Windows Job Object).
   Confirmed on Windows (`SIM-BREAKAWAY-UNOBSERVED` FAIL). The
   recommendation is in
   [docs/research/windows-job-objects.md](docs/research/windows-job-objects.md).
   Since 002.1, the diagnostic cleans up such a process only when its
   identity is confirmed, and any process it cannot account for stops
   the remaining process-starting checks.

## Pending decisions

| # | Decision | Owner |
|---|---|---|
| 1 | Merge PR #2 (Assignments 002 to 002.4) | Eric |
| 2 | Close M0A once the containment requirement is resolved | Eric (with ChatGPT and Grok review) |
| 3 | Authorize the proposed Windows Job Object evaluation assignment (recommendation in [docs/research/windows-job-objects.md](docs/research/windows-job-objects.md)) | ChatGPT / Eric |
| 4 | Record dedicated provider home directories (approved as an integration strategy) as ADR-005 | ChatGPT / Eric |
| 5 | Update the Project Operating Instructions (section 14 named v0.2 and M0) — the instructions now in use are version-independent; confirm whether this is resolved (proposal D12) | Eric |
| 6 | Provider version checks (deferred until separately authorized) | Eric |
| 7 | M0B account evidence (D7), terms interpretation (D9) and call budget (D11: 3 echo + 3 cancel launches) | Eric |
| 8 | Grok production prompt transmission (argument vs ACP stdio) | ChatGPT / Eric, before M2 |

## Next planned assignment

**Proposed (not authorized):** a Windows Job Object containment
evaluation, following the milestone lifecycle (proposal, independent
review, approval, then implementation), starting from
[docs/research/windows-job-objects.md](docs/research/windows-job-objects.md).
M0A stays open until containment is resolved. M0B remains
unauthorized and must not start until separately authorized.

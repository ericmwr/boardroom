# Boardroom — Project Status

Last updated: 2026-12-18 (Assignment 004A.5)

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
| Current milestone | **M0A — Offline feasibility and safety testing: technically verified and formally accepted by Eric (Assignment 004A.5), pending the merge of PR #4**. The offline harness is verified in the cloud and on native Windows (run 2), and the 004A.3 containment launcher reached Containment verdict ACCEPTED on native Windows run 4 ([evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)) |
| Current assignment | **004A.5 — Final review disposition and M0A acceptance** (documentation only, on PR #4): records Grok Review 009A and its dispositions and Eric's formal acceptance of M0A. No code, test, binary or dependency change. Previous: 004A (launcher), 004A.1 (verification only), 004A.2 (run 3 investigation), 004A.3 (corrections C-1 to C-9, code `90e6fbc`, head `ff7303b`), 004A.4 (run 4 evidence, documentation only). Assignment 004B (provider readiness) is on its own branch (PR #3) |
| Approved master specification | [Boardroom-v0.3.md](Boardroom-v0.3.md) — approved baseline since PR #1 was merged (2026-12-18, merge commit `46bf591`) |
| Historical specification | [Boardroom-v0.2.md](Boardroom-v0.2.md) (unchanged) |
| Milestone plan | [docs/milestones/M0-plan.md](docs/milestones/M0-plan.md) (Assignment 001 proposal with Assignment 002 decisions and review dispositions) |
| Code in the repository | M0A offline harness (`src/m0/`), fake-provider tests T1 to T32 (`test/`), diagnostic utility and one-command verification (`tools/diagnostics/`) — merged with PR #2 (Assignments 002 to 002.4); Windows Job Object containment launcher (`native/win-job-launcher/`, ADR-006), tests T33 to T41 and the containment verdict — on PR #4 (Assignments 004A to 004A.4), not yet merged. **The Boardroom application itself is not implemented** |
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

Assignments 002 to 002.4 were merged by Eric with PR #2 on 2026-12-18.
M0A is technically verified by Windows run 4 of PR #4 (004A.3 code) and
was formally accepted by Eric in Assignment 004A.5; it closes when PR #4
is merged.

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
| Windows process-tree control and isolation (T14, T15, T22) | **Job Object launcher: verified (run 4) and accepted by Eric (004A.5), pending the merge of PR #4** | Run 4 (2026-12-18, 004A.3 code, fingerprint `83525dff63162dc2`, matching `90e6fbc` and `ff7303b`; Windows 11 build 26300, Node.js 24.20.0): `npm run verify:windows` Overall PASS, Containment verdict ACCEPTED (21 of 21 required checks), 161 tests: 148 passed, 0 failed, 13 documented skips; 0 control-channel violations, 0 unresolved processes; the unobserved grandchild was listed as a member of Boardroom's job and confirmed gone 374 ms after Stop. Reviewed by the Architect, Claude and Grok (Review 009A: no blocking findings) ([evidence](docs/reviews/M0/M0A-windows-run-4-evidence.md)). Run 3 findings are all resolved ([analysis](docs/reviews/M0/M0A-windows-run-3-analysis.md)) |
| Installed provider CLIs (Codex, Claude Code, Grok Build) | Not verified | The diagnostic locates them without running them; real verification is M0B (not authorized). Run 4 observation, separate from M0A containment: `claude` is an npm `.cmd` shim (diagnostic FAIL on the executable form); `codex` and `grok` were not found on PATH (UNKNOWN) |
| Individual subscription authentication and billing behaviour | Not verified (UNKNOWN) | Software cannot verify account-side settings; requires M0B and Eric's evidence. Run 4 observation, separate from M0A containment: one API-key variable name is set in the environment (`OPENAI_API_KEY`, name only; value never read), so BILL-CODEX is FAIL until it is removed or excluded for provider runs |

## Outstanding blockers

1. M0A closure needs only the merge of PR #4 (Eric accepted M0A in
   Assignment 004A.5). No technical blocker remains for M0A.
2. Provider eligibility for personal scripted use and billing
   precedence are unverified for all three providers (blocks M0B live
   tests and M2). Run 4 also showed an API-key variable name set on
   Eric's PC (billing risk for Codex) and only one of three provider
   CLIs present.
3. Residual containment limitations, by design and documented in
   ADR-006 and the run 4 evidence: a process created through another
   service (for example WMI) is not a descendant and is outside the job
   (W17, not run); the immediate-job hierarchy is inferred, not
   enumerated (Grok 009A F-001, accepted as a documented limitation); the
   launcher and probes are unsigned.

## Pending decisions

| # | Decision | Owner |
|---|---|---|
| 1 | Merge PR #4 (Assignments 004A to 004A.5); M0A formally accepted in 004A.5 | Eric |
| 2 | Code signing for the launcher (Azure Artifact Signing or an OV/EV certificate) if Smart App Control is ever enabled | Eric |
| 3 | Record dedicated provider home directories (approved as an integration strategy) as ADR-005 | ChatGPT / Eric |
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

**Next activity (not an assignment):** Eric merges PR #4, which closes
M0A. The next development activity is **provider readiness** (004B,
PR #3: offline readiness diagnostic, dedicated provider homes, and the
readiness and billing findings from run 4), to be defined by a new
assignment. M0B remains unauthorized and must not start until separately
authorized.

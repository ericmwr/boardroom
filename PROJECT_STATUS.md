# Boardroom — Project Status

Last updated: 2026-12-18 (Assignment 000.3)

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
| Development phase | Project initialization (planning and documentation only) |
| Current milestone | Project Initialization (precedes M0A) |
| Current assignment | 000.3 — Repository baseline and development governance (pull request open, awaiting review) |
| Approved master specification | [Boardroom-v0.2.md](Boardroom-v0.2.md) (historical; labelled "Proposed revision 0.2") |
| Pending master specification | [Boardroom-v0.3.md](Boardroom-v0.3.md) — Status: Pending baseline review |
| Application code | **None. The application is not implemented.** |

When the 000.3 pull request is merged, Boardroom-v0.3.md becomes the
approved baseline and this table should be updated (ADR-004).

## Completed assignments

| Assignment | Title | Outcome |
|---|---|---|
| 000 | Project initialization and environment audit | Read-only report delivered. Cloud environment confirmed; no Windows access from the cloud. |
| 000.2 | Cloud development environment and GitHub verification | Read-only report delivered. Repository verified; three conflicts raised, resolved by Decisions 001–004. |

Assignment 000.3 is in review and is not complete until Eric accepts
and merges its pull request.

## Environment readiness

| Area | Status | Basis |
|---|---|---|
| Cloud environment (git, Node.js, GitHub access) | Ready | Observed in Assignments 000 and 000.2 |
| GitHub branch / commit / pull request workflow | Ready | Defined by ADR-001; exercised in 000.3 |
| Local Windows environment | **Partial** | Assessed only from the cloud. Windows machine is known to exist; no command has been run on it. |
| Installed provider CLIs (Codex, Claude Code, Grok Build) | Not verified | Requires native Windows verification (M0B) |
| Individual subscription authentication and billing behaviour | Not verified | Requires native Windows verification and Eric's evidence (M0B) |
| Windows process-tree control and isolation | Not verified | Requires native Windows verification (M0A Windows portion) |

Full Windows verification remains outstanding.

## Outstanding blockers

None for the documentation baseline. For later milestones:

1. Provider eligibility for personal scripted use and billing
   precedence are unverified for all three providers (blocks M0B live
   tests and M2).
2. No Windows diagnostic utility exists yet to gather sanitized
   evidence (blocks M0A Windows portion and M0B). Its design belongs
   to a future approved assignment.

## Pending decisions

| # | Decision | Owner |
|---|---|---|
| 1 | Accept and merge Boardroom-v0.3.md as the approved baseline | Eric |
| 2 | Update the Project Operating Instructions (section 14 names v0.2 as master specification and M0 as current milestone) after merge | Eric |
| 3 | Define Assignment 001 scope (expected: M0 plan, step C1, see ROADMAP.md) | ChatGPT, approved by Eric |
| 4 | Council attempt budget: six attempts for six required turns means a single failure prevents completion. Carried unchanged into v0.3; flagged for M0/M1 planning | ChatGPT / Eric |
| 5 | M0B live call budget (spec maximum: 3 echo launches + 3 cancel launches) requires Eric's explicit approval before any live call | Eric |

## Next planned assignment

Assignment 001 — not yet defined. Expected to begin M0 planning (C1
proposal covering M0A and M0B). Do not start until it is issued.

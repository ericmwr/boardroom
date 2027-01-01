# Assignment 016G-0: Grok 5 compatibility and model strategy (record)

| | |
|---|---|
| **Milestone** | Planning for M2 and for projects; parallel research requested by Eric on 2027-01-01 |
| **Base** | `8444b7d`, branch `claude/project-thread-lyox57` |
| **Result** | [Research and plan](../research/016G-0-grok-5-and-model-strategy.md), for Architect review |
| **State** | Documents only. Nothing approved, built or started |

## 1. Summary

Grok 5 Beta (`grok-5-beta`) is a closed beta. It would use the allowance of the subscription, but only for accounts with beta access, and Eric's Super plan does not include that
automatically. No minimum program version is published. The approved Grok Build 2.0.25 may be able to use it; this is not proven. Boardroom refuses the name today, as it should.

Recommended: keep `grok-4.7`; later one reviewed registry of models, separate from the approved programs, with one decision by Eric for each use; then Grok 5 for single questions first. Configurable
Council tasks are feasible in a small form with the same six turns and launches.

## 2. The eight points of the assignment

| # | Point | Section of the research |
|---|---|---|
| 1 | Availability through Grok Build and the subscription | 2 |
| 2 | Versions, effort, context, identifiers, billing | 2, 3 |
| 3 | Approved executable without an update | 3 |
| 4 | Changes needed beside Grok 4.7 | 4, 5 |
| 5 | Ask, Council, investigations separately | 6 |
| 6 | Registry of approved models for all three providers | 7 |
| 7 | Exact reporting, program check, explicit choice, budgets, no fallback | 5, 7 |
| 8 | Configurable Council roles | 8 |

## 3. Findings about the present application

Found by reading, not changed here:

- The confirmation of a live single question and of a Manual Council covers the text, not the model (M-1). Harmless while each provider has one fixed model; must change before any choice exists.
- The requested model has no column of its own in the database (M-2).
- xAI calls the faster and more expensive form of Grok 4.7 the default on larger plans. Whether Boardroom's questions use it is unknown (research, section 4).

## 4. Files

| | |
|---|---|
| Created | This record; [`docs/research/016G-0-grok-5-and-model-strategy.md`](../research/016G-0-grok-5-and-model-strategy.md) |
| Modified | None |
| Dependencies | None |

**Deliberately not updated:** `PROJECT_STATUS.md`, `ROADMAP.md`, `CHANGELOG.md` and `CLAUDE.md`. Pull request 63 changes all four, and Eric asked to keep the subjects separate. They should get one line
each for 016G-0 in the next assignment after both are merged.

## 5. Checks

| Check | Result |
|---|---|
| Provider launches, sign-ins, account or billing changes, updates | None |
| Program files | Grok Build 2.0.25 and 2.0.31 for Windows downloaded to the temporary cloud machine, hashed, unpacked and searched as text. Never started, not stored in the repository |
| Source fingerprint | `a3caa48143fe6cb3` (480 files). It covers only `src`, `tools`, `test`, `native` and the package files, so these documents do not change it, nor any Windows approval bound to it |
| `npm run typecheck`, and the five suites of `npm run test:all`, run side by side | Passed on the unchanged source: 1,838 tests, 1,828 passed, 0 failed, 10 skipped |
| Other suites (application, live, browser, projects, investigation) | Not run: no source changed |

## 6. Limitations and risks

- Everything about Grok 5 comes from pages published one or two days earlier and can change at any time. Read them again before any step that depends on them.
- A text search shows what a program contains, not what xAI's service allows. Only a real run on the PC can show that, and it needs its own authorization.
- Two sources could not be read in full: xAI's beta page and one public report about Grok's model list.
- The launches left for Grok are already planned for other tests (research, section 6).

## 7. Deviations

None from the scope. The number 016G-0 stands beside 016G (Grok investigations) in the roadmap, although most of the plan concerns all providers; another number is suggested for the later steps.

## 8. Next steps

1. Architect review. 2. Eric's decisions D-1 to D-4 when he wishes; none is urgent. 3. No implementation before the Claude investigation work is finished and a separate assignment exists.

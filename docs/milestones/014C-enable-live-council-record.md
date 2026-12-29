# 014C: live Council enabled

- **Base:** `main` at `9bf51fb09eee332925411bd1452ef41f1a531a60`, fingerprint `b3132bc14f727990` (both verified before the work).
  **Branch:** `claude/project-thread-3tqlur`. **Source fingerprint:** `deca36ab6c345a69` (364 files)
- **No provider was started or contacted.** Simulated programs only. No access to Eric's PC.
- Related: [ADR-012](../decisions/ADR-012-live-council-sharing.md), [Windows procedure](014C-first-live-council-procedure.md),
  [evidence of the Grok question](../reviews/M0B-prep/014C-grok-browser-evidence-record.md)

## 1. Result in short

1. Eric's six decisions are recorded in `src/live/council-policy.ts`. ADR-012 is **Accepted**.
2. This is the only production file that changed: six values and their comment.
3. A live Council is now possible when the decisions, all readiness checks and two launches of each provider are there. Each of the six turns still
   needs Eric's own approval of its exact text.
4. None has run. The first one waits for the review, the merge and the Architect's go-ahead.

Accepting a risk is not a permission by a provider. If a provider's terms or a message from it say otherwise, the value goes back to `null`.

## 2. What still refuses a live Council

| Missing | Result | Shown by |
|---|---|---|
| Any one of the six decisions (`null` or empty) | Refused, nothing recorded or started | LC-01, LC-02, LC-23, LC-27, E2E-C1 |
| Readiness of any one provider | Refused before the start; pauses before a later turn | LC-07, LC-09, LC-23, LC-27 |
| Two launches of any one provider | Refused before the start; pauses before a later turn | LC-06, LC-08, LC-27 |
| Eric's approval of a turn's exact text | Nothing is sent | LC-01, LC-03, LC-04, LC-14, LC-17 |

LC-01, LC-23 and LC-27 use the repository's real decisions; the programs and the other approvals in these tests are simulated.

## 3. Unchanged

Six approvals, no retry, isolation, eligibility, recovery, program identities, models, limits (Claude and Codex 120 s, Grok 300 s, Council 42 minutes
of work), 13 launches over all time for each provider, launch counting, database layout, native programs, dependencies, simulated mode.

| Provider | Used | Left | After one complete Council |
|---|---:|---:|---:|
| Codex | 1 | 12 | 10 |
| Claude | 2 | 11 | 9 |
| Grok | 4 | 9 | 7 |

These numbers are from the assignment. The code holds no balance; the record on the PC decides.

## 4. Changed tests beyond LC-01 and LC-27

The assignment names LC-01 and LC-27. Further tests had relied on the switched-off delivered state and failed after the activation:

- **LC-23, LV-30, LV-92, E2E-C1** test the refusal without decisions. They now pass six missing decisions themselves, so the refusal stays covered.
  LC-23 and E2E-C1 also check the delivered state: six decisions recorded, still refused until the checks pass.
- **E2E-L2 to E2E-L15** test single live questions. They now choose Ask, and expect that Council can be chosen.

**What Eric will notice (F-014C-1):** Boardroom opens with **Council** selected, and pressing **Live** used to change it to Ask. Now that the live
Council is enabled, the selection stays on Council. This was built in 014A and is not a risk: the start dialog and six approvals still
stand between it and a launch. For a single live question, choose **Ask**.

## 5. Tests

Linux, Node.js 24.24.0, simulated programs only, on the final code. The suites ran with the same files and options as the npm commands, but
several at the same time to save waiting.

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `npm run typecheck` | clean | | |
| The five suites of `npm run test:all` (196, 438, 1,058, 14, 132 tests) | 1,828 | 0 | 10 (Windows only) |
| `npm run test:live` | 204 | 0 | 0 |
| `npm run test:app` | 37 | 0 | 0 |
| `npm run test:web` | 32 | 0 | 0 |
| `npm run test:e2e` | 26 | 0 | 0 |
| **Total** | **2,127** | **0** | **10** |

The PowerShell blocks of the procedure were parsed and run in a simulation with PowerShell 7.4 on Linux (good, second paste, wrong
source, running server, changed or missing launch record, evidence report for six simulated turns). **They were not run on Windows PowerShell 5.1.**
The first block is the 014B block, which Eric has used, with new names, the new fingerprint and one added check of the launch record.

## 6. Files

- **Changed, application:** `src/live/council-policy.ts`.
- **Changed, tests:** `test/live/` (`council-support`, `l4`, `l8`, `l11`, `l12`, `l13`), `test/e2e/` (`council-ui`, `live-ui`).
- **New documents:** this record, the procedure, the evidence record.
- **Changed documents:** ADR-012, the lists of decisions and reviews, the 014B procedure (marked as done), `CLAUDE.md`, `PROJECT_STATUS.md`, `ROADMAP.md`, `CHANGELOG.md`.
- **Dependencies:** none.

## 7. Known limits and risks

- No real Council has ever run. Codex and Claude have never answered with long quoted answers. A real answer can still be withheld or a turn can
  fail; then the Council ends as incomplete and its used launches stay used.
- The cause of Grok's slowness is open (195 s and about 200 s measured, limit 300 s). A Council needs two Grok turns, and the second has a longer text.
- The provider terms were last read on 2026-12-28 and not again here. The account risk is accepted, not removed.
- The version shown in the application stays `0.7.0-014B`, because the assignment allows no other production change. The fingerprint identifies 014C.
- The fingerprint does not cover `web/`, as before. The full commit number in the ZIP does.

## 8. Windows evidence

Carried forward, as the assignment allows: containment, folders, identities, arguments, limits and native code are unchanged. **Recommended: no new native run.**

## 9. Deviations and next steps

Deviation: the additional tests of section 4. No other production code was changed.

1. Architect review, then Eric's merge.
2. Fill in the merge commit in the [procedure](014C-first-live-council-procedure.md). If the code changes before the merge, renew the fingerprint.
3. One harmless Council, then the evidence of its section 6. No second one before the Architect's review.

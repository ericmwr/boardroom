# 015A: one approval for a live Council

- **Base:** `main` at `30fb70f8e53e0fcc4a87eadba5669e424d72e48f` (014C merged), fingerprint `deca36ab6c345a69`.
  **Branch:** `claude/project-thread-5jvthz`. **Source fingerprint:** `92cb22cff8745d0a` (365 files; it does not cover `web/`)
- **No provider was started or contacted.** Simulated programs only. No access to Eric's PC. No budget changed.
- **As delivered by 015A the automatic mode was built and switched off.** Eric gave the missing decision afterwards; it is recorded in
  [015A.1](015A.1-enable-automatic-council-record.md). The text below describes the state of 015A.
- Related: [first live Council](../reviews/M0B-prep/015A-first-live-council-evidence-record.md), [015B assessment](015B-parallel-answers-assessment.md)

## 1. Result in short

1. A live Council has two modes. **Automatic**: one approval before the start, then all six turns run. **Manual**: every turn, as before.
2. Automatic is the default as soon as Eric's decision is recorded. Until then the browser shows it as not available and Manual stays usable.
3. The approval counts for one discussion and exactly for what it shows. Any difference stops the Council before the next text is sent.
4. The first live Council is recorded as a functional success. Its technical verification is still outstanding and is not claimed.
5. Parallel first answers are assessed only. They save at most 4 minutes and need a new Windows test.

## 2. How the automatic mode works

**Confirmation.** One dialog shows the question, the selected history (none), the three companies with requested models, the six turns with task and
received answers, the statement that later answers go on before Eric has read them, at most six launches, at most 42 minutes of work, the
launches left before and after, and how to pause or stop. **Start Council** needs the ticked box.

**What is stored.** Table `council_approvals` holds that scope as text with its SHA-256. The start is refused if the browser confirmed
something else than what applies now.

**Before every turn,** in this order: scope unchanged and not expired → complete readiness check of the provider → the same comparison again, launches,
time, Stop and Pause → the exact text is stored as released, used and tied to the attempt in one step → the adapter's own complete check →
one launch. Only an eligible, complete answer reaches the next turn.

**Answers are untrusted.** They are quoted. Order, recipients, command line, launches and approval never depend on them (LC-38).

| Event | Automatic Council |
|---|---|
| Pause, Eric writes a message | The current turn finishes, nothing more is sent. Resume goes on under the same approval |
| Provider not ready, too few launches | Pauses before the turn |
| Model, limit, instruction or plan differs, or 72 minutes are over | The approval ends. Resume shows every remaining text |
| Failed, withheld, incomplete or late answer | Ends as incomplete. No retry |
| Stop | Ends the running program and the Council |
| Boardroom closes | The current turn may end, no further one is sent |
| Restart | Nothing continues by itself. The approval is over |

**While it runs** the browser shows the current turn, elapsed time, completed answers, remaining turns and a progress bar, with Pause and Stop always
in view. A new answer no longer moves the page, so earlier ones can be read.

## 3. Database change (migration 7)

New table `council_approvals`, new column `live_approvals.automatic` and rules in the database: an approval only at the start, never changed, final when
ended; an automatic turn only while it is valid. Existing rows stay the same (LC-41).

The upgrade happens when this version first opens the database. As since 014A, an older version refuses an upgraded database, so **going back needs the
backup**. Close Boardroom and copy `boardroom.sqlite` before the first start, as the block of the
[014C procedure](014C-first-live-council-procedure.md) does. That block names 014C values and must be renewed for 015A before use.

## 4. Screenshots

In the project files under `Boardroom/015A/` (simulated answers, fictional company):

| Files | Show |
|---|---|
| 1, 2 | Automatic: the confirmation, top and checkbox |
| 3, 4, 5, 6 | Automatic: running, reading meanwhile, complete, paused |
| 7, 8 | Manual: start and approval of a turn |
| 9 | As delivered: Automatic not available |
| 10 | Narrow screen |

## 5. Tests

Linux, Node.js 24.24.0, simulated programs only, on the final code.

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `npm run typecheck` | clean | | |
| `npm run test:all` (196, 438, 1,058, 14, 132 tests) | 1,828 | 0 | 10 (Windows only) |
| `npm run test:live` | 219 | 0 | 0 |
| `npm run test:app` | 37 | 0 | 0 |
| `npm run test:web` | 32 | 0 | 0 |
| `npm run test:e2e` | 29 | 0 | 0 |
| **Total** | **2,145** | **0** | **10** |

| New | Covers |
|---|---|
| LC-28 | As delivered: refused at preview, start and adapter; Manual works |
| LC-29, LC-42 | One approval, six turns, right recipients, all texts on record; browser interface |
| LC-30, LC-31 | Altered inputs before and during the Council |
| LC-32 | Expired approval |
| LC-33, LC-34 | Pause, Resume, Stop at each stage |
| LC-35, LC-39 | Provider failures, missing launches |
| LC-36, LC-37 | Restart, closing |
| LC-38 | Answers that give orders |
| LC-40, LC-41 | Rules in the database, upgrade |
| E2E-C5 to E2E-C7 | Automatic in a real browser: run, Pause, reload, Stop, narrow screen |

Changed tests: LC-01, LC-02, LC-20, LC-27 (new value and version 7), LV-84 (its hand-made old database also removes migration 7), E2E-C1 to E2E-C4
(choose Manual).

## 6. Files

- **Created, code:** `test/live/l14-automatic-council.test.ts`.
- **Modified, engine:** `src/app/` (`commands`, `coordinator`, `schema`, `store`, `providers/contract`).
- **Modified, live path:** `src/live/` (`adapter`, `council-policy`, `service`).
- **Modified, server and browser:** `src/server/` (`api-types`, `main`, `server`, `views`), `web/src/` (`App`, `Composer`, `Council`, `Inspector`, `Message`,
  `Transcript`, `api`, `styles.css`).
- **Modified, tests:** `test/live/` (`council-support`, `l8`, `l11`, `l13`), `test/e2e/council-ui.test.ts`.
- **Documents created:** this record, 015B assessment, evidence record, ADR-013. **Modified:** ADR-012 (one pointer), both lists, `CLAUDE.md`,
  `PROJECT_STATUS.md`, `ROADMAP.md`, `CHANGELOG.md`.
- **Dependencies:** none. **Native code, attempt folders, harness, budgets, time limits, models:** unchanged.

## 7. Known limitations and risks

- The automatic mode has never run with real providers, and nothing of 015A has run on Windows.
- Eric does not read answers before they go on. The account risk is higher than with single approvals (ADR-013, section 5).
- Elapsed time in the browser includes pauses. The 42 minutes count work only.
- A live Council still shares no earlier messages of the channel. The dialog says "none".
- While paused, the side panel still says "A discussion is running" (as before 015A).

## 8. Deviations

- Automatic is the intended default but not usable as delivered, because the recorded 014C decision requires approval of every turn. Claude did not treat the
  endorsement in the assignment as that decision, since the same assignment asks to name what must be confirmed first.
- Closing Boardroom now also stops a live Council between turns. This was needed so that an automatic Council cannot start one more turn meanwhile.

## 9. Next steps

1. Architect review, then Eric's merge.
2. Eric's decision in ADR-013, section 6. Recording it is one value and the tests that check it; the fingerprint is then renewed.
3. The outstanding results of the first Council.
4. A renewed Windows procedure, then one harmless automatic Council after the Architect's go-ahead.

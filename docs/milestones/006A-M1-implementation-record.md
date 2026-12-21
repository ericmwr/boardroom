# Assignment 006A — M1 conversation orchestration engine: implementation record

Status: **implemented in the cloud; Architect Review 039 accepted the architecture and the section 7 choices; A-039-01 corrected in 006A.1 (section 13); stopped for final Architect verification; not merged.**
Branch `claude/project-thread-p30kjb`, from `main` at `5b8ebfc` (PR #26
merged). Milestone M1 ([ROADMAP.md](../../ROADMAP.md)); depends on M0A
(accepted and closed), not on M0B.

Reading of the assignment: 006A authorizes the implementation itself in one
functional PR. This record is the concise implementation proposal the
assignment asks for, written alongside the code. No proposal decision was
found that blocks implementation (section 8).

## 1. What was built

A working, offline, persistent Boardroom conversation engine:

- SQLite persistence with migrations, through Node.js's built-in
  `node:sqlite` (no new dependency).
- An application-facing provider contract and three **simulated** adapters
  (Codex, Claude Code, Grok Build) with deterministic fixtures and injectable
  behaviours (success, refusal, failure, timeout, cancellation, late result,
  integrity failure, quota, login required, invalid response, ID mismatch,
  adapter crash).
- Ask (one provider, one attempt) and Council (six fixed turns, six attempts
  maximum) on the same coordinator.
- A terminal demonstration, `npm run demo`, that drives the real coordinator
  and database.
- 32 offline tests, `npm run test:app`.

Not built (scope boundaries): real providers, authentication, discovery,
native or containment changes, work-root creation, UI, open discussion.

## 2. Module structure

Application code lives in `src/app/`, separate from the M0A harness
(`src/m0/`), readiness (`src/readiness/`) and work-root code
(`src/workroot/`). It imports none of them (test M1-44).

| File | Responsibility |
|---|---|
| `schema.ts` | Append-only migrations; database-level invariants (triggers, unique index) |
| `db.ts` | Open, migrate, refuse a newer schema, immediate transactions |
| `store.ts` | Typed reads and writes |
| `commands.ts` | The seven human commands and their strict validation |
| `plan.ts` | Ask and Council turn plans and what each turn may see |
| `context.ts` | Bounded turn input from the frozen context and eligible earlier turns |
| `integrity.ts` | Response eligibility and the integrity policy |
| `coordinator.ts` | Turn order, budget, deadlines, Stop/Pause/Resume, late results, restart recovery |
| `transcript.ts` | Read-only text views of channels and runs |
| `providers/contract.ts` | Provider contract (probe, invoke with AbortSignal) |
| `providers/simulated.ts`, `providers/fixtures.ts` | Simulated adapters and fixture replies |
| `cli/demo.ts` | Terminal demonstration |

## 3. Database schema (migration 1)

| Table | Content |
|---|---|
| `channels` | id, unique name |
| `messages` | Channel transcript: human messages (unique request ID) and **eligible** agent replies only (each names its run and attempt, flagged `simulated`). Immutable |
| `runs` | Request ID (unique), channel, mode, Ask provider, frozen question, status and reason, pause flag, attempt limit (1 or 6) and attempts used, next turn, turn deadline, run deadline, timestamps, review time |
| `run_context` | Copies of the selected messages taken at run start. Immutable; only insertable before the first attempt |
| `attempts` | Every dispatched attempt: turn, speaker, role, input hash and sources, outcome, reply (withheld when ineligible), eligibility and reason, integrity evidence, late-result time |
| `run_events` | Ordered, append-only event log per run |
| `schema_migrations` | Applied versions |

Database-enforced invariants: one active run (`running`, `paused`,
`stopping`) across the application; unique request IDs; immutable run
identity, question, mode, budget and deadlines; attempts never beyond the
budget; Council speaker, turn and role must match the fixed plan; Ask only to
the selected provider; a settled attempt's outcome is final. No table holds
credentials, tokens or provider configuration.

## 4. Conversation state transitions

```
start-run ──> running ──(all turns eligible)──────────────> completed
               │  │ └──(failed turn; budget cannot cover
               │  │     the remaining turns; quota; deadline) > incomplete
               │  └──(Stop)──> stopping ──> cancelled
               └──(Pause, or new human message; at a turn boundary)──> paused
paused ──(Resume)──> running        paused ──(Stop)──> cancelled
running | stopping ──(found at application start)──> interrupted (needs review)
```

Attempt: `dispatched` (committed with the budget charge before the adapter
is called) → `settled` with one outcome: success, refusal, failed,
timed_out, cancelled, quota_reached, login_required, invalid_response,
integrity_failed, unknown_failure or interrupted.

## 5. Provider interface

`ProviderAdapter { id; simulated; probe(); invoke(request) }`. The request
carries the server-assigned attempt and run IDs, the turn, role, rendered
bounded prompt, its structured items (for audit and tests), the deadline and
an `AbortSignal` (Stop and deadline). The result echoes both IDs and returns
an outcome, reply text, reported model if any, and `IntegrityEvidence`
(source, process tree, containment, unresolved work, protocol violation,
truncation). A production adapter (M2) would wrap the M0A execution path and
fill the evidence from real execution and Job Object containment; M1 accepts
only simulated adapters and refuses any other at construction.

## 6. Response eligibility and context rules

A reply becomes a channel message, and can reach later turns, only if all of
these hold: the result echoes the dispatched run and attempt IDs; outcome
`success`; non-empty text within the output bound and without NUL
characters; no unresolved work, protocol violation or truncation; and, under
the simulated policy, evidence that is explicitly simulated (containment
`simulated`, process tree `not-applicable`). It is also accepted only while
the run is still `running` and the attempt still `dispatched`; anything
settled after Stop, a deadline or a restart is recorded and rejected. An
ineligible reply stays on its attempt, counts against the budget and is
never retried.

| Turn | Speaker | Receives (besides frozen context and question) |
|---|---|---|
| 1, 2, 3 | Codex, Claude, Grok | nothing: identical shared content, no peer answer |
| 4 critique | Grok | eligible turns 1, 2 and 3 |
| 5 rebuttal | Claude | eligible turns 2 (its own answer) and 4 (the critique) |
| 6 summary | Codex | eligible turns 1 to 5 |

Input is bounded (64,000 characters by default): the oldest selected history
goes first, with a visible omission note; the question and required turns
are always kept; if they alone do not fit, nothing is dispatched.

## 7. Material design decisions (for Architect review)

1. **Failure in Council ends the run as incomplete.** Six required turns and
   a six-attempt budget leave no room for a retry, so after any failed turn
   the remaining budget cannot cover the remaining turns. The coordinator
   then stops at once (status `incomplete`, reason recorded) instead of
   pausing and spending attempts that cannot reach completion. The generic
   rule (pause and allow an explicit retry when the budget can still cover
   the remaining turns) is implemented and used by Pause and by a new human
   message. Spec v0.3 is unchanged; the consequence is worth the Architect's
   and Eric's attention.
2. **Paused runs stay active** (they block a new run) until Eric resumes or
   stops them; they survive a restart as paused.
3. **Interrupted runs need acknowledgement.** A run found `running` or
   `stopping` at start is marked `interrupted`, its dispatched attempt
   `interrupted`; nothing is resumed and no new run starts until Eric
   acknowledges it (`acknowledge-interrupted`). An interrupted run is never
   resumed.
4. **Unsettled adapter work blocks launches.** After Stop or a deadline the
   coordinator decides the attempt at once; if the adapter has not settled,
   new runs are refused (`blocked_unresolved_work`) until it does, and the
   late result is rejected.
5. **Critique context includes Grok's own first answer** (turn 3), and the
   rebuttal context is Claude's own answer plus the critique. Narrower or
   wider choices are a one-line change in `plan.ts`.
6. **Run deadline is wall-clock from the start** (10 minutes by default),
   paused time included.
7. **Commands are validated strictly** (exact field sets, `actor: 'human'`).
   This is input validation, not authentication; the local session and CSRF
   protection are M3.
8. `npm run test:app` is **not** added to `npm run test:all`, because the S3
   suite pins `test:all` to its four suites (s24) and the assignment
   excludes native-suite changes. Adding it is a one-line change plus that
   assertion, for a later assignment.

## 8. Blocking decisions

None found. Items in section 7 are reported for review, not blockers.

## 9. Tests (cloud, Node.js 24.22.3)

`npm run test:app`: 32 tests, 32 passed (repeated three times).

| Acceptance requirement | Tests |
|---|---|
| Successful Ask; persistence of request, attempt, reply, outcome | M1-01 |
| Successful six-turn Council in the fixed order | M1-02 |
| Independent first-round context | M1-03 |
| Critique, rebuttal and summary context | M1-04 |
| Frozen context, no cross-channel leakage, immutability | M1-05 |
| New human message pauses; Pause, Resume, Stop while paused | M1-06, M1-32 |
| Attempt accounting before execution; budget limits | M1-10, M1-11 |
| No automatic retry, no skipped turn | M1-12, M1-20 |
| Invalid speaker order | M1-13 |
| Duplicate submissions | M1-14 |
| Forged commands | M1-15 |
| Concurrent run rejection | M1-16 |
| Refusal, failure, quota, login, invalid response, adapter crash | M1-20 to M1-22 |
| Turn and run deadlines | M1-23, M1-24 |
| Integrity failures withheld from transcript and later context | M1-25, M1-26 |
| Stop and cancellation races | M1-27 to M1-29 |
| Late results after deadline and after Stop | M1-30, M1-31 |
| Interrupted restart; paused run across restart | M1-40, M1-42 |
| Persistent history; reading never starts work | M1-41 |
| Migrations | M1-43 |
| No real provider launches (simulated-only, no process or network imports) | M1-44 |
| Bounded input | M1-45 |

Existing suites unchanged and passing: typecheck clean; `npm run test:all`
exit 0 (M0A 196/195/0/1, readiness 320/314/0/6, S3 921/918/0/3, CI 14/14).

## 10. Demonstration

```
npm.cmd ci
npm.cmd run demo
```

Then type `example` to watch the painting-business Council, `runs` and
`show 1` to read the stored transcript, `quit`, and start the demo again to
see the history is still there. Other commands: `new`, `use`, `say`, `ask
codex|claude|grok`, `council`, `stop`, `pause`, `resume`, `wait`, `fault
<turn> <behaviour>` (for example `fault 2 failure`, `fault 3 hang`, `fault 1
late`), `ack`, `help`. The database is `data/boardroom-demo.sqlite` (git
ignored) unless `--db <path>` is given. The demo uses a 15-second turn
deadline (`--turn-deadline-ms`); the application default stays 120 seconds.
Everything is offline; every reply is labelled SIMULATED.

## 11. Limitations and deferred items

- Simulated integrity proves nothing about real process or Windows
  containment; the production policy (`process` evidence, Job Object
  containment, terminated tree) is defined but never selected in M1.
- Commands are not authenticated (M3: local session, CSRF, Host/Origin).
- Channel deletion, retention notes and the event stream (SSE) are M3.
- The demo is a line-based terminal; it has not been run on Eric's Windows
  PC (cloud only). `node:sqlite` is built into Node.js 24 and needs no
  native build.
- Multiple application instances (A-039-02, M3 backlog): only the database constraints guard them; a second instance would mark a live run interrupted (section 13). Previously noted: guarded by the
  database constraints, not by a process lock.

## 12. Example transcript (generated by `npm run demo`, command `example`, then `show 1`)

Run and message IDs vary per run.

```text
Council | status: completed (all 6 required turn(s) produced eligible replies) | attempts 6 of 6
All provider replies in this run are SIMULATED fixtures. Simulated integrity checks establish no real process or Windows containment.

Frozen context (2 selected message(s)):
  - Eric: Context: we are a 3-painter residential company. Revenue last year was about $420k, roughly 60% exterior work.
  - Eric: We are booked about 9 weeks out and turned away roughly 1 in 5 exterior leads between May and August.

Question: Should we hire a fourth painter this year, or invest about $12k in production equipment (an airless sprayer setup, masking tools and a second ladder rack) instead?

Turn 1 of 6 | Codex [SIMULATED] | independent | attempt 1
Recommendation: hire the fourth painter. You are labour-bound, not tool-bound: a 9-week backlog and 1 in 5 exterior leads turned away mean demand already exceeds crew hours. A fourth painter adds roughly 25 to 30 percent capacity. At about $55k to $60k loaded cost, the added jobs should cover it if you keep the backlog above 4 weeks. Equipment speeds some tasks, but it does not add a pair of hands for prep, cutting in or customer walk-throughs.

Turn 2 of 6 | Claude Code [SIMULATED] | independent | attempt 2
Recommendation: buy the equipment first. An airless sprayer setup lets the same crew finish exterior body work 30 to 40 percent faster on suitable jobs, for a one-time $12k instead of a permanent payroll commitment. Hiring is slow and risky in a tight labour market, and a bad hire costs you reputation. Spend the $12k, measure the gain over one season, and hire only if the backlog persists.

Turn 3 of 6 | Grok Build [SIMULATED] | independent | attempt 3
Recommendation: do both in stages. The sprayer is cheap relative to a salary, so buy it now. Cover the May to August peak with a seasonal painter or a trusted subcontractor rather than a permanent hire, because the turned-away leads are concentrated in summer. Decide on a permanent fourth painter in the autumn using actual numbers.

Turn 4 of 6 | Grok Build [SIMULATED] | critique | attempt 4
Critique of Codex (turn 1): the claim that you are "labour-bound, not tool-bound" treats the whole backlog as a year-round labour shortfall. The lost leads are exterior leads in May to August, so a permanent hire carries winter payroll with little work. Codex also gives no cash-flow check for $55k to $60k.
Critique of Claude (turn 2): "30 to 40 percent faster" is optimistic. Spraying speeds application, but prep, masking and cleanup are still manual, and interiors gain little. Claude also assumes the crew can absorb a new workflow with no learning curve.
Neither answer checks whether $12k or a new salary fits the current cash position.

Turn 5 of 6 | Claude Code [SIMULATED] | rebuttal | attempt 5
On the 30 to 40 percent figure: I concede it is an upper bound for open exterior walls. Across a typical job mix with masking and prep, 15 to 25 percent on exterior work is more realistic, and interiors gain little.
On the learning curve: fair. Budget two or three jobs for the crew to adapt.
I still hold that equipment comes first: it is reversible (resale value) and a permanent hire is not. Proposed test: rent a sprayer for two exterior jobs this spring and measure hours per square foot before buying.

Turn 6 of 6 | Codex [SIMULATED] | summary | attempt 6
Agreements: summer exterior demand exceeds current capacity; spraying gains are real but limited by manual prep, now estimated at 15 to 25 percent on exterior work; a cash-flow check is needed before either commitment.
Disagreements: Codex still sees a permanent fourth painter as the long-term fix for the backlog; Claude and Grok prefer equipment plus seasonal help first. This disagreement is unresolved; the discussion did not reach a unanimous view.
Decision for Eric: (1) check cash flow for both options; (2) rent a sprayer for two exterior jobs this spring and measure hours per square foot; (3) cover May to August with a seasonal painter or subcontractor; (4) revisit a permanent hire in the autumn if the backlog stays above 6 weeks.
```

## 13. Assignment 006A.1 — Review 039 closeout

**A-039-01 (corrected): absolute deadline enforcement.** `settleAttempt`
previously relied on the timeout callback having won the race against the
adapter's result. It now checks, by the coordinator's clock, the attempt's
recorded `deadline_at` and the run's `run_deadline_at` before it accepts any
result. A result settling at or after either deadline is `timed_out`
(reason names which deadline), its output is discarded (`reply_text` null,
`late_result_at` set, event `late_result_rejected`), it stays counted
against the budget, never becomes a message and never reaches later
context. Stop keeps precedence: a run no longer `running` still settles the
attempt as `cancelled`. Regressions M1-33 (turn deadline) and M1-34 (run
deadline) use the injected clock and an adapter that moves it past the
deadline before answering, so the real timer cannot fire first; both fail
on `25fef06` and pass after the fix. M1-35 shows Stop's semantics are kept.

**A-039-02 (M3 backlog, not implemented): multiple application instances.**
A second application instance must not mistake another live instance's
discussion for a crashed one. Today, restart recovery marks any `running`
or `stopping` run `interrupted` when a coordinator opens the database, so a
second instance would interrupt the first instance's live run (test M1-40
uses exactly this to simulate a crash). M3 needs an instance lease or lock
(for example a single-instance lock on the data folder, or an owner and
heartbeat on the run) before recovery may treat a run as crashed.

# 014B: Grok closeout and preparation of the live Council

- **Base:** `main` at `ea5fae01dec5a97e7410cf20d40c537c3aaadb39` (014A merged, PR #47), fingerprint `611b59eade5633f4`.
  **Branch:** `claude/project-thread-272jw0`. **Source fingerprint:** `b3132bc14f727990` (364 files)
- **No provider was started or contacted**, no access to Eric's PC or database. Simulated programs only.
- Related: [evidence](../reviews/M0B-prep/014B-grok-diagnostic-evidence-record.md), [Windows procedure](014B-grok-browser-verification-procedure.md),
  [ADR-012](../decisions/ADR-012-live-council-sharing.md)

## 1. Result in short

1. Grok gets 300 s. Claude and Codex keep 120 s.
2. Start-up lines are never called an answer again (A-063-01).
3. Each provider has 13 launches over all time. Used ones stay used: 11, 12 and 10 are left.
4. The next step on the PC is one Grok question in the browser. It has **not** been verified yet.
5. The live Council is prepared and stays switched off. Switching it on is a change of six sentences.

## 2. Time limits

| | Claude | Codex | Grok |
|---|---:|---:|---:|
| The program itself, before | 120 s | 120 s | 120 s |
| **The program itself, now** | **120 s** | **120 s** | **300 s** |
| Whole turn with isolation and cleanup (+ 240 s, unchanged) | 6 min | 6 min | 9 min |
| Two Council turns at the maximum | 12 min | 12 min | 18 min |

| Place | Behaviour now |
|---|---|
| Source of the values | One table, `PROVIDER_TIMEOUT_MS` in `src/live/policy.ts`. The shared 120 s constant is gone |
| Gate | Refuses to be built with a limit longer than the approved one |
| Service, adapter, harness, coordinator | Each uses the limit of its own provider |
| Browser | Dialog, progress ("of at most 5:00"), Council approval and time-out message show the real limit |
| `--live-timeout-ms` | Only shortens: 5 to 300 s; a provider with a shorter limit keeps its own |
| Council working time | The sum of its six turns: **42 minutes** (was 36), fixed at the start. Reading time does not count |
| Council started before 014B | Keeps its old bound |
| Containment launcher, attempt folders, database | Checked: none contains a limit of 120 s. No native change, no migration |

Not changed: Grok's settings file holds `headless_retry_deadline_secs = 100`. The diagnostic ran 195 s with that same file, so it did
not end an answer that was on its way. Changing the file would make Boardroom refuse the existing Grok folder.

## 3. The diagnostic and the normal path

The diagnostic was compared as Review 063 describes it; its script was not supplied.

| Point | Diagnostic | Normal question | Decision |
|---|---|---|---|
| Browser and coordinator | Bypassed | Used: preview, approval, database | **This is what the next question must prove** |
| Text | Short arithmetic question | Fixed instructions, TASK, QUESTION, codes around them | Kept. The instructions are part of what Eric approves |
| Time limit | 300 s | 120 s | **Now 300 s** |
| `todo_write`, `TodoWrite` | Also switched off | Were left on | **Now switched off** |
| Other arguments, model, effort `low`, one turn, structured output | Same code | Same code | Unchanged |
| Standard input | Same code: whole text, then closed | Same | Unchanged |
| Environment, HTTP/1.1, sign-in route | Same code | Same | Unchanged |
| Containment, private folder, cleanup | Same code | Same | Unchanged |
| Check of the answer | Accepted by the strict check | Same check | Unchanged |
| Where it is recorded | Attempt record only | Attempt record and database | Both are counted (section 5) |

**Tools.** `--tools todo_write` stays beside the new exclusion. This is the verified combination, and removing it could make the program
fall back to a wider default list. The check of the answer is unchanged, because the list of offered tools in the real run was not reported.

## 4. A-063-01: what counts as an answer

**Cause:** any output at the time limit was called "the beginning of an answer". The program prints one start line first.

| Stage at the time limit | Code | The browser says |
|---|---|---|
| No output | `timeout-without-any-output` | It received the question but printed nothing at all |
| Start lines only | `timeout-after-start-lines-only` | It started and reported that it was ready, but no part of an answer arrived |
| Other lines, for example only reasoning | `timeout-before-any-answer-text` | It printed technical lines, but no part of an answer arrived |
| Text of the answer begun | `timeout-during-the-answer` | It had begun to print its answer but did not finish |
| Answer text, no final line | `timeout-after-the-answer-text` | It had printed answer text, but never reported that the answer was complete |
| Final line, program did not end | `timeout-after-the-final-line` | It printed its final line but did not end |
| Complete and accepted | `answered` | The answer |

- Only text inside an answer line counts. Reasoning, tool lines and unknown lines do not. The record and the technical details show the same
  value ("Answer text").
- The time-out stays first; a changed folder or an unsettled process is shown beside it.
- **The stored record of the second question is not rewritten.** It is shown correctly, because its own counts prove that only a start line came.

## 5. Launches

| Provider | Authorized | Used | Left now | Left after one more Grok answer |
|---|---:|---:|---:|---:|
| Claude | 13 | 2 | **11** | 11 |
| Codex | 13 | 1 | **12** | 12 |
| Grok | 13 | 3 | **10** | **9** |

- These numbers come from Eric's assignment and are **not** in the code. Boardroom counts for each provider the larger of two numbers: launches in the
  attempt record, and launches in the database. So the diagnostic counts without an invented discussion.
- Unzipping, installing, a restart, a new or restored database give nothing back (LV-120).
- **One limit:** the attempt record lies in Boardroom's private folder. If someone deleted it, only the launches in the database would still count. No Boardroom command
  deletes it, and the procedure stops if it is missing.
- No purchase, prepaid use, top-up, API key or other model is authorized. Every launch keeps its own confirmation.

## 6. Message about an open database

A second start now shows the address, start time and process number of the running Boardroom, how to close it (Ctrl+C), and only as a second
way the exact `Stop-Process` line after a check that the number is a `node` process. The Windows block finds older versions too, names them and stops.

## 7. Why did a multiplication take 195 seconds?

**Measured (one run):**

| Part | Time | Share |
|---|---:|---:|
| Handing over the question | 0.07 s | 0 % |
| Until Grok's first line (a start line) | 70.0 s | 36 % |
| From there to Grok's last line | 123.4 s | 63 % |
| Until the program had ended | 1.8 s | 1 % |
| Boardroom's own work inside these 195 s | below 0.1 s | |

So the time passed **between Grok and its service**, not in Boardroom. Boardroom's checks run before and after. They are not in this number,
and no measurement of them was supplied.

**Read in the approved program (same SHA-256, never started):**

- The background service expects a sign of life every 10 s. After **30 s of silence it cuts the connection and tries again**, up to 10 times, for connection failures.
- `http1.1` still means one long open answer stream. Only `http1.0` means repeated short requests.
- The change from a stream to short requests was found only for one named security product, **not** after a silent stream.
- The first turn may wait up to 30 s for surrounding information.

xAI's staff describe `http1.1` as the remedy for networks that inspect encrypted traffic
([forum, December 2026](https://forum.cursor.com/t/grok-cli-http1-1-fallback-is-unsupported-unlike-prior-cursor-cli/180009)).
A user report with stalls of 60 to 90 s in the desktop program exists ([forum](https://forum.cursor.com/t/agent-chat-ttft-connection-failure-is-actually-agent-host-daemon-session-restore-timeout-daemonstatenotrestorederror/180584));
it is a different program and proves nothing here.

| Possible source | Status | Why |
|---|---|---|
| A stream held back on the way (security software, network), then 30 s cuts and repeats | **Hypothesis, most likely** | Fits the sign of a stall in the first attempt and waits far beyond 30 s |
| Slow start of Grok's background service | Hypothesis for the first 70 s | First line only after 70 s; in the first attempt the conversation existed after about 9 s |
| Slow or busy model service | Hypothesis | Cannot be told apart from outside |
| Listing of connectors | Unlikely | Switched off in 013D |
| Background maintenance | Unlikely | Runs beside the turn |
| Unpacking | Excluded | Done once, checked before the launch |
| The length of the answer or thinking | Unlikely | 4,737 bytes in total |
| Repeated safety checks by Boardroom | Not part of the 195 s | Separate, before and after |

**Recommendations, in this order. Nothing was changed.**

1. After the next question run `grok:evidence` (already in the procedure, uses no launch). It shows when stall, repeat and connection lines were written.
2. If it shows stalls: test `GROK_HTTP_COMPATIBILITY=http1.0` in a separate reviewed change with one launch that Eric approves.
3. Ask whether security software on the PC inspects encrypted traffic. Do not switch it off.
4. If it shows no stalls: compare with one launch of a newer Grok version. That needs a new review of the program.
5. Leave Boardroom's safety checks as they are. They are not the cause.

## 8. The Council against the new limits

| Required | Result | Shown by |
|---|---|---|
| Two launches for each provider, checked before the start and before each turn | Yes. One Council leaves 9, 10 and 7 after the Grok question | LC-06, LC-08 |
| Every turn is confirmed by Eric | Yes, six times, none in advance | LC-03, LC-04, LC-17 |
| He sees exactly what each provider receives | Yes, the same bytes | LC-03, E2E-C1 |
| Earlier answers are marked as quoted | Yes | LC-03, LC-18 |
| Unrelated history is excluded | Yes, by the database too | LC-05, LC-17 |
| Failed or unverified answers never become context | Yes. The Council ends | LC-10, LC-11, LC-22 |
| Stop, Pause, Resume, cancel, restart | Work | LC-12, LC-13, LC-15, LC-16 |
| An expired approval uses no launch | Yes | LC-14 |
| Reading time does not use up working time | Yes, tested with 25 minutes before every turn | LC-25 |
| Two Grok turns at their maximum fit | Yes, 42 minutes in all | LC-25 |
| Earlier answers of an ended Council stay readable | Yes | LC-10, LC-11 |
| Nothing starts by itself after an interruption | Yes | LC-15, LC-16 |
| Switched off in the delivered version | Yes, also with 13 launches | LC-01, LC-27 |

## 9. What Eric still has to decide (ADR-012)

| # | Value | Question for Eric | Recommendation |
|---:|---|---|---|
| 1 | `terms` | No provider clearly allows or forbids giving its answers to another one for private use. Do you accept that open point? A warning, a limit or the loss of an account cannot be excluded | Yes, or ask the providers' support first if an account would be hard to lose |
| 2 | `shareWithGrok` | May xAI receive the answers of Codex and Claude (turn 4)? | Together with 1 |
| 3 | `shareWithClaude` | May Anthropic receive Grok's critique, which can quote Codex (turn 5)? | Together with 1 |
| 4 | `shareWithCodex` | May OpenAI receive all answers of Claude and Grok (turn 6)? | Together with 1 |
| 5 | `integration` | Is the live path accepted? Needs the Grok answer in the browser and the Architect's acceptance | After that question |
| 6 | `execution` | May live Councils run? | Last |

**Already decided:** approval of every turn (014A; accepted by the Architect in 014B) and the launches (014B). Neither counts as one of the six.

## 10. Shortest way to the first live Council

1. Review and merge of this version.
2. One Grok question in the browser ([procedure](014B-grok-browser-verification-procedure.md)); the Architect accepts it.
3. Eric answers the six questions in one message.
4. **Activation change:** six sentences in `src/live/council-policy.ts`, the expectation in LC-01 and LC-27, the status of ADR-012, a new fingerprint. No other code.
5. One Council with a harmless question. It needs two launches of each provider and up to 42 minutes of work, plus reading time.

## 11. Files

- **New:** `src/app/evidence.ts`, `test/live/l13-limits-and-budgets.test.ts`, the evidence record, the procedure, this record.
- **Changed, application:** `src/live/` (`policy`, `gate`, `grok-arguments`, `attempt-evidence`), `src/m0/` (`output-signs`, `types`, `spawn-attempt`: one
  observed value), `src/app/` (`coordinator`, `instance-lease`, provider contract), `src/server/` (`main`, `views`, `api-types`), `web/src/` (`Live`, `Council`), version numbers.
- **Changed, tests and documents:** the live, web and browser suites, the simulated Grok, status documents.
- **Dependencies:** none. **Native programs, database layout, Grok's settings file:** unchanged.

## 12. Tests

Linux, Node.js 24.24.0, simulated programs only. Every suite ran completely once on the final code.

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `npm run typecheck` | clean | | |
| `npm run test:all` (five suites: 196, 438, 1,058, 14, 132 tests) | 1,828 | 0 | 10 (Windows only) |
| `npm run test:live` | 204 | 0 | 0 |
| `npm run test:app` | 37 | 0 | 0 |
| `npm run test:web` | 32 | 0 | 0 |
| `npm run test:e2e` | 26 | 0 | 0 |
| **Total** | **2,127** | **0** | **10** |

A first run of `test:all` used the container's Node.js 22 by mistake and failed in T23 (a `claude` program lies in that Node folder) and s27. With the
project's Node.js 24 both pass; no code was changed for it.

New cases: LV-115 to LV-122, LC-25 to LC-27, M3-32, E2E-L15; new stages in LV-98. The 195 and 300 seconds run through the real path
with shortened timers, so nothing waits for minutes. The PowerShell block was parsed and run in a simulation with PowerShell 7.4 on Linux
(running server, wrong source, good, second paste). **It was not run on Windows PowerShell 5.1.**

## 13. Known limits and deviations

- The Grok question through the browser is unverified. A real answer can still be withheld for a reason the simulated programs do not show.
- 300 s is based on one successful run of 195 s. A slower one can still time out and uses a launch.
- The real cause of the slowness is open.
- The fingerprint does not cover `web/`, as before. The full commit number in the ZIP does.
- Deviations from the assignment: none known.

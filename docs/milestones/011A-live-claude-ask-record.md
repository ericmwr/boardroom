# 011A: first real Claude Code Ask, implementation record

- **Base:** `main` at `ce74396` (contains PR #37). **Branch:** `claude/project-thread-s2p5ab`
- **Source fingerprint:** `952a6ceaf5473b97` (333 files), after the corrections of 011A.1 (section 11). `fd1e2c0ba21dd8c3` was the reviewed first delivery
- **Evidence:** cloud only, with simulated Windows parts and a simulated Claude Code.
  **Zero provider calls were made. No provider program was started and nobody signed in.**
- **Assignment text:** the message ended at "Refusal when live" (section 8). It was read as
  "refusal when live authorization or readiness prerequisites are missing"; Eric confirmed this in 011A.1.

## 1. Summary

The complete path exists: type a question in the browser, choose **Live**, read the exact text,
approve it, get one Claude Code answer, keep the discussion. It is **off**. Five reviewed values
are missing on purpose, and no option, environment variable or button can supply them:

| Missing value | Where | Needs |
|---|---|---|
| Accepted Windows run of this code | `LIVE_AUTHORIZATION.nativeIsolationRecord` | The 010D regression run after the merge. The [accepted 010D run](../reviews/M0B-prep/010D-native-run-evidence-record.md) covers the code before 011A |
| Sign-in confirmed by Eric | `LIVE_AUTHORIZATION.signInConfirmed` | The [sign-in procedure](011A-windows-claude-sign-in-procedure.md) |
| Model name | `LIVE_AUTHORIZATION.model` | Eric's choice |
| Call budget | `LIVE_AUTHORIZATION.callBudget` (0) | Eric's authorization |
| Approved executable | `APPROVED_EXECUTABLE_IDENTITIES` (empty) | A fresh full SHA-256; `345996b4bdbae21d` is history only |

Filling them in is a separate reviewed change (`src/live/policy.ts`, `src/readiness/identity.ts`).

## 2. How one live question runs

1. Boardroom is started with `--work-root C:\BoardroomRuntime`. Nothing is checked or started.
2. Eric presses **Check readiness**. Fourteen local checks run. While an authorization is missing,
   no attempt journal is created and no attempt folder is touched.
3. Eric writes the question. The dialog shows the exact text, the fixed instructions and the notice
   that the text leaves the computer. **Send to Claude** needs a ticked approval; the browser sends
   the SHA-256 of the approved text and the coordinator refuses any other text.
4. The question, the run and the charge are stored. The adapter runs **all checks again**.
5. The harness creates the private attempt folder, checks the program's SHA-256, the attempt journal
   and Claude's settings directly before the launch, and starts it in the Job Object launcher.
6. The answer is used only after the processes are proven ended, the folder is verified and removed,
   `result.accepted` is true, the program and settings are unchanged, the output reports exactly one
   completed turn, and it names the approved model and no other (section 11). Anything else is withheld and never becomes context.
7. Readiness is used up. Another question needs another check. Nothing is retried.

| Limit | Value |
|---|---|
| Claude Code's own time | 120 s (`--live-timeout-ms` can only shorten it) |
| Whole operation | 360 s: 120 s plus 240 s for the Windows checks. **The 240 s are a proposal**; the times 010D measured were not part of the received evidence |
| Shared history | Refused |
| Input / output | 256 KiB / 1 MiB |
| Budget | Launches over all time, counted from the attempt journal and the database, whichever is higher |

## 3. Command line and its sources

Read on code.claude.com on 2026-12-26 (headless, CLI reference, settings, managed settings,
environment variables, authentication, errors). **Documented is not observed:** nothing in this
table has been seen on Eric's PC with version 2.1.322.

| Argument | Purpose |
|---|---|
| `--print`, `--input-format text`, `--output-format json` | One non-interactive answer; the question goes to standard input only |
| `--model <approved>` | Exact model, never an alias |
| `--max-turns 1`, `--tools ""` | One turn, no built-in tools |
| `--disallowedTools "mcp__*"`, `--strict-mcp-config`, `enableArtifact: false` | No connector tools. The strict flag alone can still load a built-in one |
| `--safe-mode`, `--disable-slash-commands`, `--no-chrome`, `disableAllHooks` | No customizations, skills, browser or hooks |
| `--permission-mode dontAsk`, `--permission-prompts none` | Nothing can ask for, or get, a permission. The second needs 2.1.259 or later |
| `--no-session-persistence` | No saved conversation |
| `--setting-sources user`, `--settings {…}` | Only the dedicated home's settings, plus: `forceLoginMethod: claudeai`, no model switching, no memory, no synced skills or plugins, and an `env` block for no retries, no fallback, no title request, no non-essential traffic, no updater |
| `--system-prompt` | The fixed instructions shown to Eric |

**Subscription sign-in.** The documentation says that `claude -p` with a Claude plan signed in uses the plan's
limits, and that API credits need an API key. `--bare` skips the subscription sign-in and is therefore
**never** used. `--safe-mode` is documented to leave authentication unchanged. Credentials that would outrank
the subscription (API key, token, cloud provider, Anthropic profile, managed settings) block the launch.

## 4. Precise limitations

| # | Limitation | Handling |
|---|---|---|
| L-1 | The documentation says variables may be set in a settings `env` block and that this block follows the normal order. It does not say that every switch used here takes effect when passed through `--settings` | Check on Windows |
| L-2 | `CLAUDE_CODE_MAX_RETRIES=0`: the default is 10; whether 0 is accepted is not stated. **"No automatic retry" is guaranteed for Boardroom, and only requested from Claude Code for its own network requests** | Check on Windows; one launch, bounded time and exactly one reported turn in any case |
| L-3 | Managed settings in the Windows registry (`HKLM` or `HKCU\SOFTWARE\Policies\ClaudeCode`) and organization settings from Anthropic's servers are not visible to the gate. It checks the folder `%ProgramFiles%\ClaudeCode` | The sign-in procedure looks at the registry; a personal plan has no organization |
| L-4 | `CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK` needs 2.1.285 or later. The reported models are the proof: without complete evidence the answer is withheld (section 11, with its limits L-11 to L-13) | Look at the first real output |
| L-5 | Claude Code may add technical details of its own to a request (for example its version). Boardroom cannot see or list them | Said in the dialog |
| L-6 | A later Claude Code version may make `--bare` the default for `-p` | An update changes the SHA-256 and blocks until reviewed |
| L-7 | "No tools" is a Claude Code setting. The Job Object contains processes; it does not block the network or limit file reading by the user's account | Any reported tool request, second turn or second result withholds the answer |
| L-8 | D8: the consulted pages say nothing definite about scripted personal use | Accepted by Eric under conditions |
| L-9 | Additional usage is switched off in the account. Boardroom cannot see that | Eric confirms it again before the first call |
| L-10 | Deleting the attempt journal **and** the channel history would reset the count | Both are Eric's own files |
| L-11 | The model evidence is Claude Code's own report. Anthropic documents that a few internal helper calls (for example counting tokens) are not listed in it | It proves what Claude Code states, not what Anthropic's servers did |
| L-12 | **A good answer can be withheld.** If Claude Code lets a second model do a helper task, or reports a field differently from the published format, the answer is refused and the call is used up. Published format and command line suggest one model only; not observed | The message names the reason. Boardroom does not retry. Eric may want a budget above one, each call still started by hand |
| L-13 | Claude Code can run some older model names on a newer model (documented for Opus 4 and 4.1), and safety filters can move a question to another model | Both are detected and withheld. Choose a current full model name |

## 5. Questions of section 7 (authentication)

Answered in the [sign-in procedure](011A-windows-claude-sign-in-procedure.md). In short: Boardroom learns the
sign-in state only from Eric's confirmation and from Claude Code's own answer to a question; it never opens
Claude's files. Names in the home are sorted into Boardroom's own two files (compared byte for byte), known
Claude files (accepted by name, never opened), configuration files (block) and unknown names (block).

## 6. Choices worth a look in review

| Choice | Reason |
|---|---|
| Harness gets a second launch policy, `approved-provider` | It reuses the accepted lifecycle. It refuses without isolation, outside Windows, or for any other program or argument. The fake-only policy is unchanged |
| Attempt journal `state\attempts.jsonl` with its own lock | Work-root journal untouched; a replaced or damaged journal blocks and is never repaired |
| `messages.simulated` and `runs.execution` fixed by database rules (migration 3) | A live answer cannot be stored as simulated or the other way round |
| Any configuration change in the home during an attempt withhold the answer | E-9 allows Claude's own files, nothing else |
| `test:live` is not part of `test:all` | Same treatment as `test:app` and `test:web`; the suite list is pinned by three accepted suites |

## 7. Tests

Results of the final code, Linux, Node.js 24.

| Suite | Passed / failed |
|---|---|
| `npm run typecheck` | clean |
| `npm run test:live` (new, LV-01 to LV-40) | 49 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0, 25 / 0 |
| `npm run test:e2e` (5 new, 7 existing) | 12 / 0 |
| `npm test`, `test:readiness`, `test:s3` | 195 / 0, 429 / 0, 1055 / 0 |
| `test:ci`, `test:attempts` | 14 / 0, 132 / 0 |

`npm run test:all` was run as one command. Existing tests changed: M3-09 now states the
new boundary (only the application's start module may use `src/live/`), and the fake launcher can start a
simulated Claude in place of the fixture's `claude.exe`, which is only hashed.

Covered: success and persistence; malformed, truncated and oversized output; sign-in needed; usage limit;
billing names; wrong, unsigned and replaced program; changed settings; Stop, both time limits, late answers;
unproven process end and quarantine; double submission, two tabs, refresh, restart, crash; no activity at
start-up, idle, display and preview; simulated mode unchanged; refusal for every single missing prerequisite.

**Not covered:** anything about real Windows, NTFS, the real launcher with Claude Code, or real Claude output.

## 8. Files, dependencies, deviations

- **New:** `src/live/` (7 files), `test/live/`, `test/e2e/live-ui.test.ts`, `test/fixtures/simulated-claude.mjs`,
  `web/src/Live.tsx`, this record, the sign-in procedure, ADR-009.
- **Changed:** `src/app/`, `src/server/`, `src/m0/` (types, output rules, launch policy), `src/workroot/writer-lock.ts`
  (one more named lock), `web/src/`, diagnostics version 0.6.0, status documents.
- **Dependencies:** none. **Native binaries:** unchanged. **Readiness and home templates:** unchanged.
- **Deviation:** none known from the received text.

## 9. Effect on 010D

**Updated in 011A.1:** 010D ran on `ce74396` before this merge and was accepted
([evidence](../reviews/M0B-prep/010D-native-run-evidence-record.md)).
Because 011A changes the harness that suite runs, **one** regression run follows on the merged
revision, against fingerprint `952a6ceaf5473b97` if nothing else is merged first. S3, the work root
and Claude's home are not repeated.

## 10. Next steps, each needing its own authorization

The shortest sequence is in the [remaining Windows procedure](011A-remaining-windows-procedure.md):

1. Architect verification; Eric merges.
2. Sitting 1: the 010D regression run and, only if it passes, the sign-in.
3. A small change with the approved program, model, run record, sign-in and call budget.
4. Sitting 2: the first live question, then a check of L-1, L-2, L-4 and L-12 against its real output.

## 11. Corrections after Architect Review 050 (011A.1)

Both findings were correct. Before, an answer without any model report was accepted, unusual model names
were dropped, at most eight were looked at, one approved name among several was enough, and a missing turn
count or stop reason did not matter.

**A-050-01, model evidence** (`parseClaudeLive` in `src/m0/output-parse.ts`, `modelProblem` in
`src/live/arguments.ts`)

| Reported by Claude Code | Result |
|---|---|
| Exactly one model with valid token counts, and it is the approved one | Accepted |
| No model list, or an empty one | Withheld, `model-not-reported` |
| Wrong form, an unusable name, missing or impossible token counts, in **any** entry | `model-evidence-malformed` |
| An entry whose two names disagree, or a provider other than Anthropic itself | `model-evidence-contradictory`, `model-provider-unexpected` |
| Another model; the approved one plus another; the approved one twice under two names | `model-not-approved`, `model-mixed`, `model-ambiguous` |
| The same field twice in the output (ordinary JSON reading would keep the last one silently) | `duplicate-field` |

One difference between names is accepted: a release date added to an undated approved name
(`claude-x-1` and `claude-x-1-20260115`), because the dated name is the exact release of the same model.
A dated approval accepts only itself. The earlier allowance for endings such as `[1m]` was removed:
Boardroom never requests that variant.

**A-050-02, one completed turn.** `num_turns` must be the number 1, `stop_reason` must be `end_turn`,
`terminal_reason` must be `completed` when present, and there must be an empty list of refused tool requests,
no postponed tool request, no further result and no error status. A cut-off answer (`answer-cut-off`), a
tool request (`tool-requested`), other stop reasons and missing or malformed values each have their own code.
Refusal, sign-in, usage limit and provider errors keep their classification.

**What happens to a withheld answer.** The attempt stays on record with outcome, reason and, where they are
well formed, the reported model names. The text itself is not stored anywhere, not shown and never context (LV-40).

**Scope.** The strict rule is its own output format, `claude-live`. The harness refuses to start an approved
provider with any other, so a live launch cannot fall back to the historical rule, which M0A tests and
diagnostics keep using unchanged.

**Refusal boundaries.** The gate now also treats an authorization of the wrong kind as missing (for example a
budget that is not a whole number, an empty run record). LV-11 covers it; LV-10 and LV-12 to LV-18 cover the
other prerequisites, E2E-L5 the safe display of a hostile live answer, LV-32 and E2E-L1 the simulated mode.

**Compatibility with Claude Code 2.1.322.** Checked against the type declarations Anthropic publishes for
exactly this version (`@anthropic-ai/claude-agent-sdk` 0.3.322, declared for Claude Code 2.1.322; text files only,
nothing was run) and the pages "agent loop" and "cost tracking" on code.claude.com, read on 2026-12-26.
`num_turns`, `stop_reason`, `modelUsage` and `permission_denials` are always present there; `terminal_reason`,
`canonicalModel` and `provider` are optional, so their absence is accepted. **Documented, not observed.**

**Files.** `src/live/arguments.ts`, `claude-adapter.ts`, `gate.ts`; `src/m0/output-parse.ts`, `spawn-attempt.ts`,
`types.ts`; diagnostics version 0.6.1; `test/live/`, `test/e2e/live-ui.test.ts`, the simulated Claude; the 010D
evidence record, the remaining Windows procedure and the status documents. No dependency, database, browser
code or native change.

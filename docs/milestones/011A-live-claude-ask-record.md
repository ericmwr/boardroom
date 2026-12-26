# 011A: first real Claude Code Ask, implementation record

- **Base:** `main` at `ce74396` (contains PR #37). **Branch:** `claude/project-thread-s2p5ab`
- **Source fingerprint:** `fd1e2c0ba21dd8c3` (333 files)
- **Evidence:** cloud only, with simulated Windows parts and a simulated Claude Code.
  **Zero provider calls were made. No provider program was started and nobody signed in.**
- **Assignment text:** the message ended at "Refusal when live" (section 8). It was read as
  "refusal when live authorization or readiness prerequisites are missing". Later sections, if
  there were any, were not received.

## 1. Summary

The complete path exists: type a question in the browser, choose **Live**, read the exact text,
approve it, get one Claude Code answer, keep the discussion. It is **off**. Five reviewed values
are missing on purpose, and no option, environment variable or button can supply them:

| Missing value | Where | Needs |
|---|---|---|
| Accepted 010D Windows run | `LIVE_AUTHORIZATION.nativeIsolationRecord` | The run and its acceptance |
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
   `result.accepted` is true, the program and settings are unchanged, and the reported model is the
   approved one. Anything else is withheld and never becomes context.
7. Readiness is used up. Another question needs another check. Nothing is retried.

| Limit | Value |
|---|---|
| Claude Code's own time | 120 s (`--live-timeout-ms` can only shorten it) |
| Whole operation | 360 s: 120 s plus 240 s for the Windows checks. **The 240 s are a proposal**; 010D measures the real cost |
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
| L-2 | `CLAUDE_CODE_MAX_RETRIES=0`: the default is 10; whether 0 is accepted is not stated. **"No automatic retry" is guaranteed for Boardroom, and only requested from Claude Code for its own network requests** | Check on Windows; one launch, bounded time and `num_turns` in any case |
| L-3 | Managed settings in the Windows registry (`HKLM` or `HKCU\SOFTWARE\Policies\ClaudeCode`) and organization settings from Anthropic's servers are not visible to the gate. It checks the folder `%ProgramFiles%\ClaudeCode` | The sign-in procedure looks at the registry; a personal plan has no organization |
| L-4 | `CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK` needs 2.1.285 or later. A fallback is also detected from the reported model. If Claude Code reports **no** model, the answer is accepted without that proof | Look at the first real output |
| L-5 | Claude Code may add technical details of its own to a request (for example its version). Boardroom cannot see or list them | Said in the dialog |
| L-6 | A later Claude Code version may make `--bare` the default for `-p` | An update changes the SHA-256 and blocks until reviewed |
| L-7 | "No tools" is a Claude Code setting. The Job Object contains processes; it does not block the network or limit file reading by the user's account | Any reported tool request, second turn or second result withholds the answer |
| L-8 | D8: the consulted pages say nothing definite about scripted personal use | Accepted by Eric under conditions |
| L-9 | Additional usage is switched off in the account. Boardroom cannot see that | Eric confirms it again before the first call |
| L-10 | Deleting the attempt journal **and** the channel history would reset the count | Both are Eric's own files |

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
| `npm run test:live` (new, LV-01 to LV-35) | 44 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0, 25 / 0 |
| `npm run test:e2e` (4 new, 7 existing) | 11 / 0 |
| `npm test`, `test:readiness`, `test:s3` | 195 / 0, 429 / 0, 1055 / 0 |
| `test:ci`, `test:attempts` | 14 / 0, 132 / 0 |

The first five parts of `test:all` were run as separate commands. Existing tests changed: M3-09 now states the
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

010D was prepared for fingerprint `728f5f39703f83af`. Merging this pull request changes the code and the
fingerprint, so that text no longer fits. **Recommendation: merge 011A first and run 010D on the merged
revision**, because 011A changes the harness that 010D exercises. The authorization then names the fingerprint
that `npm run native:attempts -- --preview` prints (expected `fd1e2c0ba21dd8c3` if nothing else is merged).

## 10. Next steps, each needing its own authorization

1. Architect and Grok review; Eric merges.
2. 010D on Windows, on the merged revision.
3. Sign-in procedure, reviewed and carried out by Eric.
4. A small change with the approved program identity, model, 010D record, sign-in and call budget.
5. The first live question, then a check of L-1, L-2 and L-4 against its real output.

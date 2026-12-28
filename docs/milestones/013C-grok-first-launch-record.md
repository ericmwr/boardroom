# 013C: the first live Grok question timed out

- **Base:** `main` at `fde83f42ae74e08cdc633e0a404dfe02aeadd84f`, fingerprint `08e4a29f7e3d91e7`.
  **Branch:** `claude/project-thread-k5knhw`. **Source fingerprint:** `ae58642d02c8b11a` (351 files)
- **No provider was started or contacted.** No sign-in, no access to Eric's PC. Cloud only, simulated providers.
- Related: [Windows evidence](../reviews/M0B-prep/013C-first-live-grok-timeout-evidence-record.md),
  [what Eric does next](013C-windows-grok-evidence-procedure.md), [014A assessment](014A-live-council-assessment.md)

## 1. Result in short

1. **The stage is localized, the final cause is not proven.** Grok was signed in, reached its service, and had a
   conversation open, but did not finish within 120 seconds. It was not a missing sign-in, an open input, or a slow
   first start. Why the turn did not finish can only be read in Grok's own log files on the PC.
2. **The five new entries are Grok's normal first-use files.** They are now accepted, each only in an exact form.
3. **Three Boardroom defects are corrected:** the timeout was hidden behind the folder message; the browser could miss
   the end; and a failure left too little evidence to explain it.
4. **The 120 seconds are unchanged.** Nothing found so far shows that more time would have helped.

## 2. A-056-01: the timeout

Sources: the approved Windows program (same SHA-256), read as bytes and never started; the readable JavaScript of its
background service, one of the 670 checked files; its built-in guide; xAI's older public source as supporting evidence.

### What can be concluded

| Observation on the PC | What Grok's code says | Conclusion | Confidence |
|---|---|---|---|
| `managed-skills` exists with 3 entries | Created only after a signed-in call to Grok's service returned the texts | Sign-in accepted, network reachable, background service running | High |
| `ai-tracking` exists | Its database is created by a check that first runs 60 s after a conversation's resources were made, or by a file edit, which was impossible here | A conversation was open for at least 60 s | High |
| `timed_out`, all processes accounted for | Boardroom ends the attempt as soon as `grok.exe` ends by itself | `grok.exe` was still running after 120 s | Confirmed |
| Boardroom writes the question and closes the input | Grok reads the question to the end of the input before it starts | It was not waiting for more input there | High |

So these are **ruled out or very unlikely**: missing sign-in, no network at all, a missing or changed program, an open
standard input, a sign-in or folder-trust question at the start, and start-up work that takes most of the time.

### Ranked causes

| # | Cause | Status | For | Against or open |
|---|---|---|---|---|
| 1 | Grok's service gave no answer to the turn, or it was held back: a stalled HTTP/2 connection (security software can do this), or silent repeats by the service client | **Probable** | The client repeats service calls up to 15 times with pauses of 2 to 30 s and can wait 150 s for a rate limit. It prints nothing meanwhile. Its own limit for a run without a window does not cover these calls. The guide offers settings for networks that hold back HTTP/2 | No log seen |
| 2 | The service did not accept the combination of the chosen model and Boardroom's fixed instructions, and the refusal did not end the run | **Hypothesis** | A text in the program says that replaced instructions do not apply to a model on this route, where the service's own come first | That text should appear as a message, not as a wait. If it applies, Boardroom's fixed instructions may be weaker than intended on this route: to be checked in the first answer |
| 3 | A local wait inside the turn, for example for a permission or for the privacy mode of the account | **Hypothesis** | A repeated wait for the privacy mode exists in the service's code | All acting tools are off; no window exists that could ask |
| 4 | An answer was complete but the program did not end | **Hypothesis** | A background service stays alive by design | Boardroom did not keep whether anything was printed. Corrected, section 5 |
| 5 | A setting missing from the reduced environment, such as a proxy | **Hypothesis** | Boardroom passes no proxy setting to a provider | Section 6 of the report shows whether one exists. The successful service call speaks against it |

**Confirmed Boardroom defect:** none that caused the timeout. The arguments, the output format and the closing of the
input are correct for this version as far as its code shows.

**Why no change to the invocation now:** cause 1 has a documented remedy (`GROK_HTTP_COMPATIBILITY`, a slower but more
compatible connection). Setting it without evidence would spend a launch on a guess and would hide the cause. It is
the prepared next step if the report shows stream or connection trouble.

## 3. A-056-02: the five entries

| Entry | What it is | Can it act or instruct? | Accepted only as |
|---|---|---|---|
| `agent_id` | Identifier for usage statistics, derived from the PC. Its value must never be shared | No | One plain file with exactly one lower-case identifier |
| `worktrees.db` | Register of additional working copies of code projects. Boardroom uses none | No | A plain database file (empty or with the database mark, up to 64 MB) and its three standard companion files |
| `ai-tracking` | Local statistics about code written by an agent | No | A plain folder with only this one database and its companions |
| `installed-plugins` | Place for extensions. Grok creates its register at every start | **An extension could.** One entry fits the empty lock or an empty register, but **which one is not proven** | A plain folder with only an empty `registry.lock` and a register without any extension |
| `managed-skills` | Instruction texts for Grok's commands `/goal` and `/loop`, sent by its service, and a list of them | **They are instructions**, used only when the command is called. Boardroom switches the tool for them off and sends the question word for word, so they are not run. Their two names might still be listed to the model | Only the folders `goal` and `loop`, only `.md` texts within limits, and the list naming only these two |

- **Expected at the first question:** yes, all five. None is a sign of tampering.
- **Do they carry anything between questions?** No question or answer was found to be written into them. `sessions`,
  known since 013B, does hold Grok's own copies.
- **Can the texts be switched off?** A setting exists, but it would change the approved Grok configuration (Boardroom
  would then refuse the existing folder), and it does not stop the download. Not done.
- **Still blocked:** every other skill, script, extension, hook, setting, link, second name, spelling or size, and
  `managed_config.toml`, `managed_config.sig.json`, `requirements.toml`. The check runs at readiness, directly before
  the launch and after the answer.
- **Accepted risk to know:** the content of the two skill texts is not compared with a fixed value, because the service
  updates it. Their place, type, number and size are.

## 4. A-056-03 and A-056-04

**Outcome.** How the attempt ended always comes first; what was found besides follows. For the failed question it would
now read: "Grok Build did not finish within 120 seconds and was stopped. Its provider folder also changed during the
attempt: ... No answer was accepted." The same rule holds for Claude and Codex. A good answer with a changed folder is
still withheld, now as `integrity_failed`. Stop stays Stop; a folder change found later is shown beside it. What the
launcher proved about the processes is kept also without an answer.

**Confirmed browser defects, corrected:**

| Defect | Now |
|---|---|
| The panel said "Checking" for the whole run, because nothing announced the later steps | Five real steps with the time passed. None says that the model is working |
| One failed read at the end was never repeated | Repeated until it succeeds |
| The server's sign of life could not be seen by the browser, and a connection that had ended was never opened again | Both corrected. While something runs, the state is also read every 5 s |
| Stop was disabled while another command was under way | Always available |

A refresh was therefore probably needed on the PC. That exact moment cannot be reproduced.

## 5. Diagnosis of the next failure

Every live attempt now records fixed codes, times and counts, never text of the question, the answer, the error output
or a sign-in. The page shows them under "Technical details".

| Kind of failure | Shown as |
|---|---|
| Not started, or not started safely | `not-launched`, `launch-failed` |
| Sign-in, limit, plan, model refused | `sign-in-refused`, `usage-limit`, `plan-refused`, `model-refused` |
| Waits for an input | `timeout-asking-for-input` |
| Time over at the start, without any output, during the answer, after the last line | `timeout-at-start`, `timeout-without-any-output`, `timeout-during-the-answer`, `timeout-after-the-final-line` |
| Answer in a wrong form | `answer-not-valid` |
| Folder or program changed; processes left; work folder left | separate findings beside the outcome |

A request for input is recognized only if Grok prints it in a known wording.

**`npm run grok:evidence`** (new, read-only) covers everything open in one run: attempt, launch rules, the five
entries, whether a conversation was saved and when, and Grok's log lines reduced to a fixed list of general words. It
never opens sign-ins, conversations, settings or databases, and writes nothing.

**A-057-01 (Review 057, corrected in 013C.1).** The first version let unknown names through: anything after `[rpc]`, and
every name that looked like a module, a service or an error. `[rpc] PrivateClientName failed` was shown in full. Now a
word is shown only if the whole word is on a fixed, reviewed list: general technical words, HTTP status numbers, error
names of the system, and 31 names from the reviewed program. Everything else is `…`. Text in quotes and everything from
a path on is dropped; of structured lines only the message, level, code and error fields are looked at. Each line also
gets fixed categories such as `{network, retry}`, so that the kind of trouble stays visible. The outcome and steps of
Boardroom's own record are checked against fixed lists too. The cost: an unlisted but harmless technical name is hidden.

## 6. Files

- **New:** `src/live/grok-home-entries.ts`, `src/live/attempt-evidence.ts`, `src/m0/output-signs.ts`,
  `web/src/sync.ts`, `tools/grok-evidence/` (2), `test/live/l9-first-launch.test.ts`,
  `test/web/m3-06-live-updates.test.ts`, three documents.
- **Changed:** `src/live/` (adapter, gate, home rules), `src/m0/` (`spawn-attempt.ts`, `types.ts`: times and steps only),
  `src/app/` (`coordinator.ts`, provider contract), `src/server/` (3), `web/src/` (7), `package.json` (one command),
  tests, the simulated Grok, documents.
- **Unchanged:** approved programs, models, effort, limits, budgets, arguments, Grok's configuration, isolation code,
  native programs, database layout (the new records use the existing event table), dependencies.

## 7. Tests

Linux, Node.js 24.24.0, simulated providers only. All on the fingerprint above.

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| the five parts of `npm run test:all`, run separately at the same time, each exit 0 | |
| `npm test` | 195 / 0 / 1 |
| `test:readiness` | 432 / 0 / 6 |
| `test:s3` | 1055 / 0 / 3 |
| `test:ci`, `test:attempts` | 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0 / 0, 31 / 0 / 0 |
| `npm run test:live` | 158 / 0 / 0 |
| `npm run test:e2e` | 20 / 0 / 0 |

Total: 2,072 passed, 0 failed, 10 skipped. The skipped tests need Windows, the cross compiler or another
user account, as before. The native programs were not changed.

New: LV-93 to LV-107, M3-26 to M3-31, E2E-L12 and E2E-L13. LV-21, LV-51, LV-68, LV-74 and LV-86 were changed on purpose:
they expected the old message, refused every `installed-plugins` folder, or allowed one read-only command only.

## 8. What stays uncertain

- The final cause of the timeout (section 2).
- Whether `installed-plugins` on the PC holds the harmless entry. If not, Boardroom refuses Grok before any launch.
- Whether the real answer has the expected form, and whether the question uses the subscription. No answer was seen yet.
- Whether Boardroom's fixed instructions have full effect on Grok's service (cause 2).
- Windows behaviour of the new steps and records: tested with simulated Windows parts only.

## 9. Shortest path to a successful Grok question

1. Review and merge of this pull request.
2. Eric runs the [one read-only block](013C-windows-grok-evidence-procedure.md) and sends the report.
3. If the report names the cause: one small correction, probably one connection setting. If it shows only silence, the
   recommendation is the compatible connection for the next launch, with the new records to judge it.
4. Eric authorizes the second of three Grok launches separately; one question; review.

**Earlier Windows evidence:** S3, work root, folders, unpacking and sign-ins carry forward; nothing they rest on
changed. The start code gained observations only (times, steps, counts); start, containment, limits and cleanup did not
change. **Recommendation:** no repeat of the isolation suite. The Architect decides.

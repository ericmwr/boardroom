# 016D-1D: why X1 was refused (`extension-loaded`), and the way to a successful investigation

**State: corrected after Review 100, accepted in Review 101, merged (PR #61, `de40ad1`). The list check of section 9 is built in [016D-1E](016D-1E-extension-check-record.md). No provider was started, no Windows run, nothing on the PC touched.** Base `0bf4345`. Outcome of X1: [evidence record](../reviews/016D-1C-X1-run-evidence-record.md).

Marks: **[D]** public documentation or type declarations of Anthropic, read 2026-12-31. **[P]** text read in an official package file as data, never started. **[C]** Boardroom's code or a simulated test. **[H]** hypothesis, not observed.

## 1. Answer

1. **Certain:** the first report of Claude Code 2.1.358 had a `plugins` field that was not an empty list. Everything Boardroom checks before that was right: exactly the five Reader tools, exactly one server, connected, no server error [C].
2. **Most probable cause [H], strongly supported:** Claude Code's **own built-in extensions**. Several are on by default, `disableAllHooks` does not stop them [D], and the releases that can be read put them into exactly this field. X1 stored no value, so the names are **not established**.
3. **The refusal was right and stays.** Nothing here says that these extensions are harmless. One of them reads instruction files (`AGENTS.md`) into the conversation [D].
4. **The Reader's two refused requests:** the first explanation was wrong (A-100-01). One is most probably the ordinary refused event stream; the other stays open (section 5). The reasons are counted from now on.
5. **A mistake of preparation (Claude's):** every simulated start report said `plugins: []`. The documentation of built-in extensions existed and was not compared with the check. This cost one launch.

## 2. What happened before the refusal (task 1)

`initProblem` in `src/m0/claude-investigation.ts` stops at the first difference:

| Order | Condition | X1 |
|---|---|---|
| 1 | List of tools and list of servers present | passed |
| 2 | No tool except the five of the Reader | passed |
| 3 | Exactly one server, named `boardroom` | passed |
| 4 | Its state is `connected`, no server errors | passed |
| 5 | All five tools, each once | passed |
| 6 | **`plugins` absent or an empty list** | **refused** |
| 7 | Sign-in without an API key | not reached |
| 8 | Model reported; then exactly the approved model | not reached |

So X1 shows that the Reader connection works on Windows. It says nothing about the model, the sign-in report or `plugin_errors`; "reported model: none" means "not evaluated". The refusal closed the Reader and ended the program at once. Whether the program had already sent a request to Anthropic cannot be told from this; no answer line had arrived.

## 3. What `plugins` can contain (task 2)

| Statement | Basis |
|---|---|
| `plugins` lists the extensions that loaded, each with name and path; `plugin_errors` is left out when there are none | [D] |
| The declared type is always a list. `null`, an object or text are not documented | [D] |
| Some features of Claude Code are themselves extensions, named `cc-plugin-…@builtin`. The published table is incomplete by its own words | [D] |
| "`disableAllHooks`, `--bare`, and `--safe-mode`, don't stop built-in mods"; each has its own switch | [D] |
| `cc-plugin-agents-md`: every session. `cc-plugin-verbs`: since 2.1.333 also with `-p`, which Boardroom uses | [D] |
| In 2.1.322 and 2.1.335 the enabled built-in ones go into the same list, with the path `builtin` and the source `<name>@builtin` | [P] |
| In 2.1.335 four of them can be on in a run like X1 by their stored defaults: `agents-md`, `verbs`, `plugin-authoring`, `privacy`. Some depend on switches that Anthropic sets remotely | [P] |
| 2.1.358 contains the same names, among them eight that are documented, and the same words for the mechanism | [P] |
| 2.1.358 behaves like 2.1.335 | **[H]**: its code is stored in compiled form and cannot be read |
| Other sources: installed or synchronized extensions, a folder given on the command line, managed settings | [D]; not excluded by X1, but Boardroom gives none, the folder passed its check before and after, synchronizing is off |

**Because of the remote switches, no reading of the package can say what a run will report. Only the program can.**

## 4. Can existing evidence show the value? (task 3)

**No.** Stored are the code, counts, times and 2,688 bytes as a length. Boardroom does not keep the output. The length fits several possibilities. Claude's own files or logs might hold it; opening them is not permitted and was not done.

The Architect read the remaining counters in the report that X1 saved itself (section 5). They do not name the extension.

## 5. Five Reader requests, two refused (task 5, corrected after A-100-01)

**The first version of this section was wrong.** It explained the second refusal by a request after the Reader was closed. Such a request is counted as `late`. The Architect read the counters in X1's own report: 5 requests, 2 refused, `wrongSecrets` 0, **`late` 0**, 0 answered, 0 refused uses. That rules the explanation out.

**Every place that raises the refused counter [C]:**

| Reason word (new) | When | Also raises |
|---|---|---|
| `after-end` | any request after the end, 403 | requests, **late** |
| `other-address`, `origin` | sender or `Host` is not this Reader; sent by a web page, 403 | requests |
| `other-path` | 404 | requests |
| `wrong-secret` | 403; the fifth ends the investigation | requests, **wrongSecrets** |
| `event-stream`, `session-end`, `other-method` | `GET`, `DELETE`, others, 405 | requests |
| `content-type` | 415 | requests |
| `too-large`, `broken-off` | 413 | requests; `broken-off` also breaks the connection and so counts twice |
| `not-json`, `message-form` | 400 | requests |
| `connection-reset`, `connection-reset-after-end`, `connection-malformed`, `connection-timeout`, `connection-other` | the connection itself broke | **nothing else: not requests, not late, even after the end** |

The last row was overlooked before: the refused counter can rise without any request.

**What is certain for X1:** neither refusal was a wrong secret or a request after the end; none was a refused use of a tool. The start that the check saw was complete: connected, all five tools.

**First refusal [H], strong:** the `GET` for the optional event stream. Both official client libraries (1.32.3, 2.6.0) ask for it at every start, get 405 by design and go on.

**Second refusal: open.** Orders that give exactly X1's numbers, each repeated against the real Reader with a simulated client (IN-66):

| Order | Second refusal | Support |
|---|---|---|
| Question about versions (`server/discover`), start with `GET`, `tools/list`; then the ended program's connection is cut | `connection-reset-after-end` | The five requests are what library 2.6.0 sends with automatic choice of the version. A cut connection is plausible because Boardroom ends the program at that moment. On Linux a killed client did **not** cause it; a connection cut hard did. Windows was not observed |
| Start, then `GET` once more | `event-stream` twice | A second try of the stream; not seen with the libraries |
| Start, then `DELETE` | `session-end` | The libraries do this only with a session number, and the Reader gives none |
| Start, then another address such as `/.well-known/…` | `other-path` | The libraries do this only when asked to sign in; the Reader never asks |
| Start, then an answer instead of a request | `message-form` | The Reader asks nothing, so no reason for it is known |

The first needs no unusual behaviour and is Claude's preferred one, but **the stored numbers can not decide, and no cause is claimed.** The list is not complete: other reasons with one request each would give the same numbers.

**Can the pattern prevent a later investigation?**

- **Not by the count.** No number of refusals ends or withholds anything, except five wrong secrets; X1 had none [C].
- **Not at the start.** With this very pattern X1 reported a connected server with all five tools.
- **Not with the libraries.** After the refused `GET`, all three variants used a tool three times with success.
- **Not excluded for the tool phase of 2.1.358.** X1 never got there. If the unknown refusal was of a kind that also meets uses of tools (`content-type`, `message-form`, `other-path`), uses would fail, and the run would be withheld, never wrongly accepted. A sign against it: `initialize` and `tools/list` are sent in the same way and were accepted. Claude Code's change list also names corrected faults with servers that offer no event stream [D]; whether 2.1.358 has another one is unknown.
- Conclusion: **no reason to change the Reader was found, and a small risk remains** that only a run with uses of tools can remove. The offline Windows check uses a simulated client and can not show it.

**New: `refusals` in the evidence.** The words of the first table with their number; their sum is always the refused counter. Nothing else is kept: no address, secret, header, text or path. They decide nothing. Answers, limits, end rules and acceptance are unchanged.

## 6. Switching the extensions off (task 4)

| Way | Judgement |
|---|---|
| `enabledPlugins: {"cc-plugin-…@builtin": false}` in `--settings` | **Built, for investigations only.** The setting is documented for any settings source [D]; in 2.1.335 the built-in ones follow it, `--settings` included [P]; for 2.1.358 it is an inference [H] |
| `--safe-mode` | No: stops the Reader and not the built-in ones [D] |
| `--bare` | No: does not stop them [D] and is forbidden here |
| `disableAllHooks`, `--restricted` | Already set. The first does not reach them [D]; the documentation of the second does not mention them |
| `/plugin disable`, or a changed settings file in Claude's folder | No: changes a folder that ordinary questions share |
| Accepting known names in the check | **Rejected.** It would weaken the check, and a name proves nothing |

Limits: the list has the 23 names found in 2.1.358. A new name stays on and is refused. Two (`sec-default`, `hipaa-default`) follow only an organization's managed settings [P]; if one appears, the run is refused as well. One of the 23, `privacy`, is a guard for shell commands [P]; investigations offer no shell. The Reader is unaffected: it comes from `--mcp-config`, not from an extension.

## 7. What is now recorded (task 6)

Three fields beside the outcome; **they decide nothing**. `refusals` is described in section 5; the other two come from `src/m0/claude-start-report.ts`:

- `startReport`: form of the field; number of entries; names **only** if they stand word for word on Boardroom's own list, separated by "says it is part of the program" and "names another place"; everything else as a count; number of load errors.
- `unknownEvent`: if an unknown event ends a run, its public name from a fixed list, otherwise `undocumented`. Reason: the program documents 27 further events that Boardroom refuses. Without this a second launch could be lost as blindly as the first.

Never recorded: raw output, other names, paths, versions, messages, session numbers, account details, project text.

## 8. Changes and tests (task 7)

- Changed: `claude-investigation.ts` (keeps the facts; **every rule and its order as before**), `output-watch.ts`, `investigation-adapter.ts`, `investigation-arguments.ts`; new `claude-start-report.ts`. After Review 100: `reader.ts` and `runner.ts` (reasons of refusals; every answer, limit and rule as before). Ordinary questions, Councils, model, permitted values, limits, the Reader's rules, question, instructions and rubric are unchanged. No dependency, no migration.
- Tests: IN-33 (ordinary start), IN-66 (five orders with X1's numbers), IN-67 (broken connections), IN-21, IN-23 and IN-60 extended (reasons), IN-49 (every form and origin is refused, private text never kept), IN-46 extended (settings), IN-63 (new, not switchable, ineffective switch, installed: always withheld, nothing given), IN-64 (switched off: Reader works), IN-65 (unknown events). The simulated program now has built-in extensions and follows the setting **as read in 2.1.335**; that proves Boardroom's side only.
- Results: type check clean; 2,328 tests, 2,318 passed, 10 skipped (Windows only), 0 failed, in one run after the last change of code.
- **E2E-P3, the browser test that failed once, explained:** it presses keys directly after opening a snapshot and does not wait for the page. With the server's answers slowed by 50 ms it failed 1 of 3 times, by 200 and 600 ms 3 of 3, **on the unchanged `0bf4345`**. So it is an old fault of the test, not of this change or the application. The test now waits for the file list; with the same delays it passed 12 of 12.
- Source fingerprint `f8b0b4129bc34694` (471 files); reviewed first version `d17a7e3ecc557eb7`. The approval text and its number do not change.
- The offline Windows check accepted in Review 081 loads several of these files, the Reader among them, so it does not cover this version. It is repeated once the implementation is stable (Review 100).

## 9. Way to a successful investigation (task 8)

| Way | Launches | Judgement |
|---|---|---|
| A: start X1 again with the switch-off | 1, a second if the switch does not work or another name appears | A guess decides |
| **B: ask the program for its list first, without a question; then X1** | **0 + 1** | **Preferred, once the three questions below are settled** |
| C: a launch only for the diagnosis | 2 | Wasteful |

**The list check of way B (designed, not built).** Claude Code has a documented request between programs, `reload_plugins`, that answers with the loaded extensions [D]. The check would start 2.1.358 in a new empty folder, **not signed in**, with the settings of section 6, no Reader and no project; send only `initialize` and this request; reduce the answer with the function of section 7; end the program. Once without the switch-off, to name the cause, and once with it, to see an empty list. No question means no answer from the model (A-082-01).

**Supported by the Architect as the next assignment (Review 100), not recommended for execution yet.** It must first be settled, from documentation and without a start:

1. **Network:** whether the program connects to Anthropic or elsewhere by itself at the start (updates, remote switches, messages), also when not signed in, and which documented settings prevent it.
2. **Starting extensions:** whether listing them also loads and runs them. The words of the request ("reload") suggest that it does [H].
3. **Lasting changes:** what the program writes into its folder or elsewhere. An earlier sign-in rehearsal already created files there.

Also unknown [H]: whether the answer includes built-in extensions in 2.1.358, and whether "not signed in" lists the same ones as "signed in". If the first run lists none, the check says nothing and way A remains. If the three questions can not be settled, that is the result, and it goes to the Architect.

| Step | Decision | Claude launches |
|---|---|---|
| 1. ~~Read the counters; confirm extra use~~ **done** (Review 100: no extra charges) | – | 5 |
| 2. Review and merge of this change | Architect, Eric | 5 |
| 3. Settle the three questions above, then build the list check | Next assignment | 5 |
| 4. Repeat the offline Windows check on the final version | Eric, bound to its fingerprint | 5 |
| 5. Run the list check | Eric | 5 |
| 6. Value for one more X1 launch (`launches` 1 → 2) | Eric, reviewed change | 5 |
| 7. X1, second launch | Eric, bound to fingerprint and approval | **5 → 4** |
| 8. Marker search | Eric, only if project text was given | 4 |

Step 6 changes the permission of this experiment, not the lifetime limit of 13. Today the code refuses another X1 (`investigation-launches-used`), and this change leaves that so. Steps 3 and 6 can share one pull request, so that step 4 is needed once. The first run's folder, database and report stay as evidence; the new version runs in its own folder with its own database, and the attempt record still counts both launches.

## 10. Decisions of Review 100 and open points

| Point | State |
|---|---|
| Switching the extensions off for investigations | Accepted in principle; every reported loaded extension is still refused |
| Reading parts of 2.1.322 and 2.1.335 from public npm | Accepted for this review. Everything said about 2.1.358 from it is an inference and marked [H] |
| List check without a question | Next assignment, with the three questions of section 9 first |
| Ordinary questions and Councils | To be assessed separately; **nothing changed here**. They use `--safe-mode`, which does not stop built-in extensions [D], and have no start report, so these were probably active in accepted answers too [H]. No tool was offered there |
| Offline Windows check | Repeat once the implementation is stable |
| `plugin_errors` | Counted, does not refuse; suggested to decide after the list check |
| Model as reported, events in a long answer, uses of tools by the real program | Only a launch shows them |

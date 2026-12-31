# 016D-1D: why X1 was refused (`extension-loaded`), and the way to a successful investigation

**State: implemented in the cloud, for Architect review. No provider was started, no Windows run, nothing on the PC touched.** Base `0bf4345`. Outcome of X1: [evidence record](../reviews/016D-1C-X1-run-evidence-record.md).

Marks: **[D]** public documentation or type declarations of Anthropic, read 2026-12-31. **[P]** text read in an official package file as data, never started. **[C]** Boardroom's code or a simulated test. **[H]** hypothesis, not observed.

## 1. Answer

1. **Certain:** the first report of Claude Code 2.1.358 had a `plugins` field that was not an empty list. Everything Boardroom checks before that was right: exactly the five Reader tools, exactly one server, connected, no server error [C].
2. **Most probable cause [H], strongly supported:** Claude Code's **own built-in extensions**. Several are on by default, `disableAllHooks` does not stop them [D], and the releases that can be read put them into exactly this field. X1 stored no value, so the names are **not established**.
3. **The refusal was right and stays.** Nothing here says that these extensions are harmless. One of them reads instruction files (`AGENTS.md`) into the conversation [D].
4. **A mistake of preparation (Claude's):** every simulated start report said `plugins: []`. The documentation of built-in extensions existed and was not compared with the check. This cost one launch.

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

One thing does help without any start: the report that X1 saved itself (`data\investigation-x1-65ab3e10.txt`, line `EVIDENCE`) holds two more counters for section 5, `late` and `wrongSecrets`. They are numbers only.

## 5. Five Reader requests, two refused (task 5)

Repeated with the two official client libraries (1.32.3 and 2.6.0) against the real Reader:

| Request | Answer | Counted as refused |
|---|---|---|
| `initialize` | 200 | no |
| "initialized" notice | 202 | no |
| `GET`: asks for an optional event stream | 405, by design | **yes** |
| `tools/list` | 200 | no |
| Any further request after the Reader was closed | 403 | **yes** |

- The first four, with one refusal, are the normal start. The connection standard allows a server to refuse the event stream.
- **5 and 2 are consistent** with this start plus one late request after `extension-loaded` closed the Reader. IN-33 fixes exactly these numbers.
- **[H]** until the counters are read: expected are `late: 1` and `wrongSecrets: 0`. If `wrongSecrets` is not 0, or `late` is 0, this explanation is wrong and the Reader needs a look before any further launch.
- No refusal concerned a tool: 0 uses, 0 bytes of the project.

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

Two fields beside the outcome (`src/m0/claude-start-report.ts`); **they decide nothing**:

- `startReport`: form of the field; number of entries; names **only** if they stand word for word on Boardroom's own list, separated by "says it is part of the program" and "names another place"; everything else as a count; number of load errors.
- `unknownEvent`: if an unknown event ends a run, its public name from a fixed list, otherwise `undocumented`. Reason: the program documents 27 further events that Boardroom refuses. Without this a second launch could be lost as blindly as the first.

Never recorded: raw output, other names, paths, versions, messages, session numbers, account details, project text.

## 8. Changes and tests (task 7)

- Changed: `claude-investigation.ts` (keeps the facts; **every rule and its order as before**), `output-watch.ts`, `investigation-adapter.ts`, `investigation-arguments.ts`; new `claude-start-report.ts`. Ordinary questions, Councils, model, permitted values, limits, Reader, question, instructions and rubric are unchanged. No dependency, no migration.
- Tests: IN-33 (requests), IN-49 (every form and origin is refused, private text never kept), IN-46 extended (settings), IN-63 (new, not switchable, ineffective switch, installed: always withheld, nothing given), IN-64 (switched off: Reader works), IN-65 (unknown events). The simulated program now has built-in extensions and follows the setting **as read in 2.1.335**; that proves Boardroom's side only.
- Results: type check clean; 2,326 tests, 2,315 passed, 10 skipped (Windows only), **1 failed in the full run: E2E-P3** (browser, keyboard use of projects). Rerun alone it passed six of six times. It looks for a file name directly after opening a snapshot without waiting for the page; this change touches neither the browser nor that test. Not corrected here
- Source fingerprint `d17a7e3ecc557eb7` (471 files). The approval text and its number do not change.
- The offline Windows check accepted in Review 081 loads four of these files, so it does not cover this version.

## 9. Way to a successful investigation (task 8)

| Way | Launches | Judgement |
|---|---|---|
| A: start X1 again with the switch-off | 1, a second if the switch does not work or another name appears | A guess decides |
| **B: ask the program for its list first, without a question; then X1** | **0 + 1** | **Recommended** |
| C: a launch only for the diagnosis | 2 | Wasteful |

**The list check of way B (designed, not built).** Claude Code has a documented request between programs, `reload_plugins`, that answers with the loaded extensions [D]. The check would start 2.1.358 in a new empty folder, **not signed in**, with the settings of section 6, no Reader and no project; send only `initialize` and this request; reduce the answer with the function of section 7; end the program. Once without the switch-off, to name the cause, and once with it, to see an empty list. No question means no answer from the model (A-082-01).

What is not known [H]: whether the answer includes built-in extensions in 2.1.358, and whether "not signed in" lists the same ones as "signed in". If the first run does not list any, the check says nothing and way A remains. It is a start of a provider program, so building it needs an assignment and running it needs Eric's authorization.

| Step | Decision | Claude launches |
|---|---|---|
| 1. Read `late` and `wrongSecrets` in the saved report; confirm extra use | Eric, no start | 5 stay 5 |
| 2. Review and merge of this change | Architect, Eric | 5 |
| 3. Build the list check | Assignment | 5 |
| 4. Repeat the offline Windows check on the final version | Eric, bound to its fingerprint | 5 |
| 5. Run the list check | Eric | 5 |
| 6. Value for one more X1 launch (`launches` 1 → 2) | Eric, reviewed change | 5 |
| 7. X1, second launch | Eric, bound to fingerprint and approval | **5 → 4** |
| 8. Marker search | Eric, only if project text was given | 4 |

Step 6 changes the permission of this experiment, not the lifetime limit of 13. Today the code refuses another X1 (`investigation-launches-used`), and this change leaves that so. Steps 3 and 6 can share one pull request, so that step 4 is needed once. The first run's folder, database and report stay as evidence; the new version runs in its own folder with its own database, and the attempt record still counts both launches.

## 10. For the Architect

1. **Also for ordinary questions:** they use `--safe-mode`, which does not stop built-in extensions [D], and their one-object output has no start report. So built-in extensions were probably active in accepted answers and Councils too [H]. No tool was offered there. Not changed here; a separate decision.
2. **Reading official package files:** earlier assignments looked for names. This one also read parts of the program text of 2.1.322 and 2.1.335 (public npm, never started, not copied into the repository). Please confirm that this is acceptable; without it, sections 3 and 6 rest on [D] alone.
3. **`plugin_errors`** is counted but does not refuse. Refusing on it would be stricter; Claude suggests deciding after the list check.
4. **Further unknowns of a full run:** the model as reported, and events during a long answer. Only a launch shows them. Quality is not judged by any of this.

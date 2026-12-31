# 016D-1E: a check of Claude Code's extensions without a question

**State: built and tested with a simulated program, for Architect review. Claude Code was not started, no Windows run, no launch used, nothing on the PC touched.** Assignment and Review 101 from Eric, 2026-12-31. Base `de40ad1`. Follows [016D-1D](016D-1D-extension-loaded-record.md). Windows: [procedure](016D-1E-windows-procedure.md).

Marks: **[D]** Anthropic's public documentation or type declarations (Agent SDK 0.3.358). **[P]** text read in the official public package 2.1.335 as data, never started. **[C]** Boardroom's code or a simulated test. **[H]** inference about 2.1.358, not observed.

## 1. Answer in short

| Objective | Answer today |
|---|---|
| 1. Which extensions does 2.1.358 report? | Not knowable without starting it. The check measures it: once as in X1, once with the proposed setting |
| 2. Does the setting suppress them? | Expected [H], measured by the difference between these two starts |
| 3. What do the two messages do? | Section 2. **They are not read-only:** the program and its extensions do start. No question means no model |
| 4. Smallest check | Section 3: three starts, two messages each, a new empty folder each, nobody signed in, PC without a network |
| 5. Little output | Section 4: words of Boardroom's own lists and counts only |
| 6. Tests, cleanup, procedure | Section 5 and the [procedure](016D-1E-windows-procedure.md) |
| 7. What it says about other uses | Section 6 |
| 8. `plugin_errors` | Section 7: **recommended as a reason to refuse, but only after the check shows 0 errors with the proposed setting** |
| 9. Offline Windows check | One case added (XI-06); one download and one sitting for both |

**Recommendation:** run the check once, after the offline check passed. Extension code does start, but with no account, no way out of the PC and a folder that is thrown away.

## 2. What the start and the two messages do

| Subject | Finding | Basis |
|---|---|---|
| `initialize` | Documented first message of every program that controls Claude Code. Answers with commands, agents, models, account and version. It has no list of extensions. It may be sent and the program closed again without any question | [D] |
| `reload_plugins` | Answers with the loaded extensions (name, path, source) and a number of errors | [D] |
| Is this the list that refused X1? | The `plugins` field in the start report is sent only with a turn. In 2.1.335 one function makes both lists from the same set | [P]; same for 2.1.358 [H] |
| **Extension code** | Loaded and started at the start of the program, and again by `reload_plugins`. The option `hold_on_cache_impact` does not make it a mere look | [D], [P] |
| **Network** | At the start one connection to `api.anthropic.com` is opened early. Not done if the switch `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` is a real variable, or a proxy is set. The switch also stops updates, telemetry, error reports and remote switches. Organization settings and extensions of an account need a sign-in | [P], [D] |
| **Account** | None in an empty folder. The answer to `initialize` would name one | [D] |
| **Files** | The program makes `.claude.json` and `backups` in its folder (seen on Eric's PC, 2026-12-30, procedure 2A). Extensions could make more | observed; [H] |
| **Subscription** | Used only by requests to a model. There is no turn, no account and no network | [D], [C] |

**Not settled by reading:** whether 2.1.358 does something at its start that the documentation does not name. Therefore the check does not rely on it; see the network and folder rules below.

Reading 2.1.335: Review 100 accepted it for that review. It was continued here for objective 3, on the same package, as data. Please confirm.

## 3. The check

`npm run extension:check` (`tools/extension-check/`). Three starts of the approved 2.1.358, one after the other:

| Start | Command line | Question it answers |
|---|---|---|
| `default` | An investigation as in X1 | What refused X1? |
| `proposed` | The same with the 23 names switched off (016D-1D). **The only difference** | Does the switch work? |
| `ordinary` | An ordinary question as Boardroom sends it today | Are extensions active in Ask and Council? |

Against the real command lines only this differs: messages instead of text on standard input, streamed output, and for investigations no Reader (IN-94).

Order in each start: new folder; launcher; `initialize`; judge the answer; `reload_plugins`; judge; close the input; wait at most 15 seconds; end the whole job; look through the folder; remove it.

**Two starts would answer objectives 1 and 2.** The third costs no launch and replaces a guess about ordinary questions by an observation. If the Architect does not want it, it is one word less in `SETUPS`.

**Protections**

| Risk | Rule |
|---|---|
| A question or a turn | No such message exists in the code. Any sign of a turn ends everything |
| Account, credentials | Empty folder. No inherited variable except the Windows folder and drive; invented user name and user folders. A named account ends everything |
| Network | **The PC must be disconnected**; asked again directly before each start. In addition the program is told a proxy: a listener of Boardroom on `127.0.0.1` that refuses everything and counts tries in four groups |
| Unknown program | SHA-256 of the approved identity directly before each start |
| Processes left behind | Pinned Job Object launcher; without proof that all ended, nothing is looked at or removed and no further start follows |
| Files outside | Names, sizes and times in five usual places of Claude Code are compared before and after; nothing there is opened. An extension could write elsewhere: **not visible to this check** |
| Repetition | Used up on disk before the first start |
| Budgets, attempt record, sign-in folder, databases, X1 | Not reached by the code (IN-103) |

The first unexpected thing is the last: no second try, no third start.

This is **not** isolation by the operating system. The program runs as Eric's Windows user and could read his files. Without a network and account it has nowhere to send them, and what it keeps is removed. The same program already runs with network and sign-in for ordinary questions.

## 4. What is kept

Per start: how far it came; one of 15 stop words; account named yes or no; the reviewed version yes or not named; extensions through `startReportFacts` (known names, everything else as a count); number of load errors; public names of documented messages with counts; bytes of error text; tries to connect by group; number of further processes; files made as counts by area and names from a list of 16 public ones; folder removed or why not; which of the five places changed.

Never kept or shown: raw lines, other names, paths, addresses, account values, error text (IN-96 to IN-98 look for planted private words).

| Result | Meaning |
|---|---|
| `SWITCHED_OFF` | Listed without the switch, none with it |
| `STILL_LISTED` | Something is listed in spite of the switch. X1 would be refused again |
| `NOT_REPRODUCED` | Nothing is listed at all. The cause of X1 stays open |
| `REVIEW` | Something was not as planned; no conclusion |

## 5. Changes and tests

- New: `tools/extension-check/` (seven files), `test/fixtures/simulated-extension-host.mjs`, `test/investigation/i9-extension-check.test.ts`. Changed: `package.json` (one command), offline check (case XI-06), LV-86 (list of files that may read `src/live/`). **Nothing in `src/` or `web/` changed:** Ask, Council, investigations, X1, values and budgets are as merged. No dependency, no migration.
- IN-94 to IN-103: command lines, invented user, a whole check, the conclusions, 15 kinds of unexpected behaviour, six launcher faults, refusals before the start, cleanup (link, second name, exchanged folder, too many files, late file, changed place outside), proxy, command and its limits.
- XI-06 runs this very code on Windows with the real launcher and a simulated program, before Claude Code is ever started by it.
- Results: type check clean; 2,338 tests, 2,328 passed, 10 skipped (Windows only), 0 failed, in one run after the last change of code. Fingerprint `243809cc17ca1fd4` (480 files).
- The simulated program follows the setting as read in 2.1.335. It proves Boardroom's side only.

**Cleanup** differs from the attempt folders: the program chooses its file names, so they are known only from looking afterwards. Therefore: root made exclusively under a random name; look only after all processes ended; remove one by one exactly what was seen, with identity and way checked again; keep everything when in doubt; look again at the end. No recursive deletion, no change of permissions.

## 6. What the result says about other uses

| Use | Can it be transferred? |
|---|---|
| **Investigation, signed in** | **Partly.** Same program, command line and setting. Different: account, network, and values that Anthropic sets remotely can switch an extension on or off [P]. If a name is listed here, it is a proven possibility, not proof that X1 had the same. An empty `proposed` list is good support that the setting reaches these names, because it is applied by name, not by account [P]. A further extension can still appear when signed in. **So the refusal stays, and X1 can be withheld again** |
| **Ordinary question** | From the third start, with the same limits. Nothing switches the extensions off there today; `--safe-mode` does not stop them [D] |
| **Council** | Each Claude turn is an ordinary question with the same command line. The same answer holds |

If `ordinary` lists extensions, they were probably active in accepted answers too. No tool was offered there, and the exact text sent by Boardroom was approved, but an extension such as `agents-md` can add text of its own [D]; the working folder was empty. Whether to change ordinary questions is a separate decision; **nothing is changed here**.

## 7. Should `plugin_errors` refuse on its own?

An entry means: an extension did not load, or loaded without one of its parts [D]. Boardroom configures none, so an entry says that something unplanned was found. With an empty `plugins` list this passes unnoticed today; it is only counted.

**Recommendation: yes, for investigations, as an own reason, after the check.** Not before: the setting names 23 extensions. If 2.1.358 reports a switched-off or missing one as an error, the rule would refuse every investigation and use up a launch.

| Errors in `proposed` | Then |
|---|---|
| 0 | Add the rule with the value for the next X1 launch |
| more than 0 | No rule yet; first find out which of the names cause it |

The number of errors in the `reload_plugins` answer and the list in the start report are assumed to come from the same source [H].

## 8. Limits and open points

- A program that ignores the proxy is not counted. The disconnected network is the protection, the proxy only the evidence.
- The two switches (traffic, updates) are real variables here; in X1 they came with the settings. The start can therefore differ slightly from X1, in the direction of less traffic.
- Windows' virtual switches (`vEthernet (…)`) do not count as a connection, because they lead outside only through another one. A VPN adapter does count and must be off.
- A virus scanner can hold a file for a moment. Then the folder is kept and reported; nothing is tried again.
- The check has never run on Windows.

## 9. Way on, each step its own decision

| Step | Claude launches |
|---|---|
| 1. Review and merge of this change | 5 |
| 2. Offline Windows check with XI-06 | 5 |
| 3. Extension check | 5 |
| 4. Reviewed change: value for one more X1 launch, `plugin_errors` rule if supported, perhaps names | 5 |
| 5. X1, second launch | 5 → 4 |
| 6. Marker search, only if project text was given | 4 |

Step 4 changes files that the offline check loads only if it goes beyond values. Which files count is decided there, so that the check is not repeated without need.

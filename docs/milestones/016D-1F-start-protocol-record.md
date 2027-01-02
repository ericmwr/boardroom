# 016D-1F: what Claude Code says before its first answer

**State: corrected after Review 106 (section 12); technically accepted in Review 109, A-106-01 closed. Before the merge: brief check of the documents, then Eric's confirmation. Tested with a simulated program only. Nothing was started, no Windows run, no launch used.** Assignment: Architect Review 105, given by Eric, 2027-01-01. Base `8444b7d`; `main` at `042ce32` (documents only) taken over. Follows [016D-1E](016D-1E-extension-check-record.md); results of its Windows runs: [evidence](../reviews/016D-1E-windows-runs-evidence-record.md). Next session: [procedure](016D-1F-windows-procedure.md).

Marks: **[D]** public documentation or declarations, Agent SDK 0.3.358. **[S]** readable code of the official client in that package. **[P]** text in the official public program file, read as data: 2.1.335 (code readable) or 2.1.358 (only words readable; SHA-256 equal to the approved program). **[C]** Boardroom's code or a simulated test. **[H]** inference, not observed.

## 1. Answer in short

| Objective | Answer |
|---|---|
| 1. What can come before the first answer? | Several one-way messages. **Most probable: a drawing message of the built-in extensions, `system/ui_…`, first candidate `ui_invalidate` [H].** Not proven |
| 2. What does the official client do? | It finds its answer by number, not by position, and passes unknown messages on. An unknown message never ends it [S] |
| 3. Were Boardroom's assumptions right? | "The answer comes first": **wrong.** "Everything harmless has a declared name": **wrong.** "An unknown line must not pass as success": right, and kept |
| 4. Diagnostics without content | Built: form, place, counts, and a name only from a fixed list (section 4) |
| 5. Can an undeclared name be found safely? | Yes, with a method that gives a name only if it stands in the public program file (section 5). **Not built; proposed only if the next session needs it** |
| 6. Tests | IN-106 to IN-114, XI-06 extended |
| 7. Protections | Kept, in five places stricter (section 6) |
| 8. Next session | All three starts in one visit unless something dangerous appears (section 7) |
| 9. Repeat the offline check in part? | **Yes: XI-06 alone is enough** (section 8) |
| 10. Reviews 104, 105 | Recorded from the originals, which arrived with Review 109 ([evidence](../reviews/016D-1E-windows-runs-evidence-record.md)) |

## 2. The start of the program

| Finding | Basis |
|---|---|
| With streamed output, the program connects its message queue to the output early in its start, before it has read the first message. Queued messages are written at once and not held back until `initialize` is answered | [P] 2.1.335 |
| The public declarations say of one message, `keep_alive`, that it can come before the first answer | [D] |
| The engine for built-in extensions is on by default. Extensions draw through `system/ui_invalidate`, `ui_panes`, `ui_placed`, `ui_status`, `ui_toast`, `ui_log` and others. In a local streamed session these are sent without the host asking for them | [P] 2.1.335 |
| `ui_invalidate` is sent when a drawing has become old, for example after a hook, theme or command list changed. That happens during the start | [P] 2.1.335; that it happened here [H] |
| All eleven one-way `ui_…` names also stand in 2.1.358 | [P], the names only |
| These messages are in no public declaration. In the program they are marked internal | [D], [P] |
| Other undeclared messages exist, but the early ones need a hosted or remote session or variables that Boardroom does not set | [P] 2.1.335 |

**Why this is the most probable explanation:** it needs no network, no account, no file outside and no error text, which is what was seen; the start `default` is the one with the extensions on; the name was unknown to Boardroom.

**What else fits:** one of three declared names that were missing from Boardroom's list (below), another undeclared name, a line without a type, or a JSON value that is no object. The report cannot tell them apart. Nothing in the code depends on the explanation.

## 3. Boardroom compared with the official client

| Subject | Official client [S] | Boardroom until now | Judgment |
|---|---|---|---|
| First message sent | `initialize`, at once | The same | Right. All its fields are optional [D] |
| Finds its answer by | Number of the request | The same, but everything before it was judged strictly | Strictness was the cause, not a wrong question |
| Undeclared message | Passed on; several are named in its code | End of everything | Too coarse for a diagnosis |
| Line that is no JSON, empty line | Skipped | End; empty skipped | An end, since Review 106 of the whole check |
| Request of the program | Answered | Never answered, end | **Stays.** A difference on purpose |
| Variables | Sets some that switch on further messages | Sets none | Fewer messages; stays |

**A mistake in Boardroom's list:** the 21 system names of 016D-1D leave out names that the strict reader of live answers already handled. In the check, `session_state_changed`, `active_goal` and `control_cancel_request` therefore counted as unknown although they are declared. The check now names them. Six others (`init`, `api_retry`, `compact_boundary`, `thinking_tokens`, `permission_denied`, `model_refusal_fallback`) are signs of a turn and end the check as such.

**Consequence for investigations:** they use streamed output too. If extensions are active, the same undeclared messages may come there, and the answer would be withheld as an unknown event. That refusal is right and unchanged. X1 stopped earlier, at the list of extensions. Switching the extensions off should also remove these messages [H]; the next session shows it, because `default` and `proposed` are compared. Ordinary questions and Councils do not use streamed output.

## 4. What is now reported about a line

| Part | Possible values |
|---|---|
| Form | no JSON (begins like JSON, or other text); `null`, list, text, number, true-or-false; type missing, type not text, unknown type; subtype missing, not text, unknown; listed name |
| Name | Only if it stands letter for letter on one of six lists in `tools/extension-check/shapes.ts` |
| Place | Before the first answer, between the answers, after them |
| Counts | Lines before it, number of its fields, how often; each up to 99. At most 8 kinds per start, more are only counted |
| About a strange answer | One fixed word, for example `another-number`, `extensions-no-list`, or which of five known account fields was filled |

Never: the line, a value, another field's name, or a part, length or digest of an unlisted name (IN-106 to IN-110 look for planted private words).

| List | Names | Origin | Effect |
|---|---|---|---|
| Signs of a turn | 19 | [D]; five internal [P] | Ends everything |
| Harmless | 2 | [D] | Counted |
| Declared, as in 016D-1D | 27 (five of them are signs of a turn or a sign-in and end everything) | [D] | Counted, as before |
| Also declared | 3 | [D] | Named; no further message |
| **Drawing messages of extensions** | 11 | [P] 2.1.335, names also in 2.1.358 | **Named; the two messages go on; the result is `REVIEW`** |
| Other internal names | 46 | [P], names in both files | Named; no further message |
| Requests of the program | 15 | [D], [S] | Ends everything |

Being on a list is no approval. **No list turns an unusual message into a success:** every one leads to `REVIEW`.

## 5. Finding a name that is on no list

| Method | Judgment |
|---|---|
| Keep the line, or show the name | No. A line can hold paths, texts of extensions or account values |
| Give a digest of the name | No. A short word can be guessed from its digest, so it hides nothing, and it says little if nobody guesses it |
| Give length and kind of characters | Weak and still a hint; not needed |
| **Show the name only if it is a public word of the program itself** | **Recommended, if ever needed** |

How the last one works: the name must be 2 to 40 small letters, digits or underscores, and stand as a complete word in the program file whose SHA-256 was just checked. That file is public and equal for everybody, so the word cannot be a secret or anything about Eric; only the fact that this word was used becomes known. Any other name gives "not a word of the program". Remaining risk: an ordinary word that someone also uses as a name could stand in the file by chance. So it applies to the type and subtype only, never to other fields.

It is **not built**. 62 listed names beyond the declared ones make an unlisted one unlikely, and it would be a new kind of output. If the next session reports `unknown-type` or `unknown-subtype`, it can be built, reviewed and authorized separately.

## 6. Rules of the check now

| What comes | This start | Other starts | Result |
|---|---|---|---|
| Sign of a turn, request of the program, sign-in, another version, an answer nobody asked for | Ended | **None** | `REVIEW` |
| Processes, folder, network, places outside not as planned | Ended | **None** | `REVIEW` |
| A line that is not understood, or a name that was only listed | No further message; an answer already asked for is still read; then ended | Made | `REVIEW` |
| **Output that cannot be read:** no JSON, an unfinished line, a line or output that is too long, or the end of the output was not seen (A-106-01) | Ended; nothing after it is looked at | **None** | `REVIEW` |
| Refused or strange answer | No further message; **everything that follows is still read**; a danger in it ends everything | Made, if there is none | `REVIEW` |
| No answer in time, early end | Ended; read to the end | Made | `REVIEW` |
| Drawing message of an extension | Goes on | Made | `REVIEW` |
| Load errors | Goes on | Made | `REVIEW` |

**Changed on purpose, for the Architect to judge:** until now the first unexpected thing ended everything. Now a start that was only not understood no longer takes the other two away. Reason: each start is separate (own folder, own job, proven end), not signed in, disconnected, and asked no question; three descriptions side by side say more than one. A danger still ends everything, also if it comes after an unusual line (IN-109). **Condition since Review 106:** another start follows only if everything this one said was read to its end as whole lines.

**Stricter than before:** a `status` that says a model is being asked; six declared turn events; internal turn events; `auth_status` counts as a sign-in; a danger wins over a smaller reason found earlier.

**Nothing in `src/` or `web/` changed.** Ask, Council, investigations, X1, values and budgets are as merged. No dependency, no migration.

## 7. The next session

One visit, one disconnection, one authorization for the check. What it can answer:

| If this is true | The session shows |
|---|---|
| Drawing messages were the cause | Their names, **and** both lists of extensions, **and** whether the setting removes the messages too |
| Another listed name | The name, its place, and in which of the three starts it comes. Starts without it give their lists |
| An unlisted name or form | The form and place in each start; then section 5 |
| It does not happen again | All lists, as 016D-1E planned |

Only the disconnected part needs Eric's hands on the network; everything else is looked at before with `--preview` while still connected. The result stays `REVIEW` whenever something unusual came, even if the lists look perfect: the Architect then judges lists and messages together, **without a further run**.

## 8. The offline check: XI-06 alone

| Question | Answer |
|---|---|
| Which files that run on Windows changed against `8444b7d`? Looked at again after Review 106: the same | `tools/extension-check/` (used by XI-06 only), the body and one claim of XI-06, the runner's way to start one case, the simulated program of XI-06 |
| Do XI-01 to XI-05 use any of it? | No. Their bodies, the production code in `src/`, the launcher, the helper and the session of the attempt suite are unchanged against `8444b7d` |
| Do the cases depend on each other? | No. Each has its own folder and programs |
| So | **XI-06 alone is enough; part A stays valid for XI-01 to XI-05** |

New: `--case=XI-06` with its own confirmation (`…:XI-06`), which does not open the whole check, nor the reverse. The same way was accepted for XP-06 (Review 073). The report carries "ONLY XI-06" in its title. XI-06 has one more claim, `check-unusual`: a drawing message and a line that is not understood, with the real launcher.

## 9. Tests

- New: `test/investigation/i10-start-protocol.test.ts`, IN-106 to IN-114: forms and lists; drawing messages before, between and after the answers; lines that are not understood at each place; seven kinds of danger, each after an unusual line; limits and strange answers; XI-06 alone; the cases of Review 106 (section 12). IN-98 adapted: dangers and unreadable output end everything, the rest only its start.
- Results: type check clean; 2,349 tests, 2,339 passed, 10 skipped (Windows only), 0 failed. In the full run one new test (IN-112) failed because the simulated program could be ended between two of its writes; only that program was changed, it is used by the investigation suite alone, and that whole suite was run again and passed. Fingerprint `41177cf7ef045d6f` (482 files).
- The simulated program only does what Boardroom expects Claude Code could do. It proves Boardroom's side.

## 10. Limits and open points

- The cause of the stop is not proven and cannot be found from the old report.
- The code of 2.1.358 is not readable; what 2.1.335 does is assumed to hold for it.
- 46 internal names were only listed; their meaning was not studied. That is why they allow no further message.
- A drawing message may carry text of an extension. It is dropped; only its name and number of fields stay.
- The evidence package with Review 104 arrived with Review 109. It changes no finding here: the program had made `.claude.json`, `backups` and `sessions` before it was ended, which says that its start was under way, not what the unknown line was.

## 11. Decisions of the Architect (Review 106, 2027-01-01)

| | Decision |
|---|---|
| F-1 Other starts are made after a start that was only not understood (section 6) | Approved on condition of A-106-01, which Review 109 closed |
| F-2 After a drawing message the second message is still sent | Approved for the reviewed one-way drawing messages; each still means `REVIEW` |
| F-3 XI-06 alone instead of all six cases | Approved; confirmed in Review 109 |
| F-4 The method of section 5 | Stays a proposal; not to be built unless later evidence shows a need |

Strategy, form of the report and smaller Windows check: accepted in principle. Then, each its own decision: merge; XI-06 on Windows; the check; only after its review anything about a second X1 launch (Claude 5).

## 12. Correction after Review 106 (A-106-01)

**The fault, confirmed.** The reader stopped at its first stop word. Three of these words, and "too much output", let the next start follow. So a sign-in, a turn or a request directly behind a broken line or a strange answer was never seen, and two more starts were made. The code that should have let a danger win could not work, because nothing looked for one any more.

**The rule now:** another start follows only if everything the program said was read, to the end of its output, as whole lines.

| Case | Now |
|---|---|
| Line that is no JSON, line over 4 MiB, output over 8 MiB, unfinished last line, end of the output not seen within the time limit | **The whole check ends.** The simple solution preferred by the Architect. The report says that what came after was not looked at |
| Refused or strange answer: still a whole, readable line | Reading goes on until the output ends, with the same limits, without a further message and without keeping text. A danger replaces the smaller reason; broken output does too |
| Unknown but readable line, drawing message | Unchanged: useful continuation, reading goes on |
| Second answer to one question | A foreign answer; ends everything |
| A danger while the program is given time to end by itself | The program is ended at once instead of after up to 15 seconds |

**Tests** (each danger stands in the first start only, so a wrongly made second start would look clean):

| Asked for | Test |
|---|---|
| Broken output, then a sign-in; then a turn; also a request | IN-112, IN-114 |
| Invalid answer, then a request; also a sign-in and a turn | IN-113, IN-114 |
| Line too long, too much output | IN-112 with a real process, IN-114 |
| Same chunk and separate chunks | IN-112 (one write, several writes), IN-114 (pieces of 1, 13 and all bytes) |
| No further start where required | IN-112 and IN-113 count starts and sent messages; IN-114 checks the rule for every stop word concerned |

**What this costs:** if 2.1.358 prints an ordinary text line between its messages, the next session ends there, with only its place known. That is accepted for safety.

# X1: evaluation rubric

**For the Architect and Eric. Fixed before the run; not changed afterwards.** It replaces the key that stood in the [X1 procedure](016D-1-X1-procedure.md).

**Where it is kept.** Only here, in the documents of the repository. It is not in the invented project, the question or the fixed instructions (test IN-78). Claude Code gets five tools that read a snapshot in memory, an empty folder, and no web, command or file tool.
None of these approved tools can reach this file, although it lies in the folder on the PC. That is a limit of the tools Boardroom offers, **not an isolation by the operating system** (clarified after Review 093; the criteria are unchanged). Do not paste any of it into a Claude window before X1.

**Two separate judgements.** The technical one is made by Boardroom's fixed rules. The qualitative one is made by people, and only if the technical one passed. Neither can replace the other.

# Part 1. Technical acceptance

Every row must be met. The report shows it, unless another place is named.

| # | Requirement | Where to look |
|---|---|---|
| T-1 | Outcome `answered`, and "Technical connection: every check of Boardroom passed" | Head of the report |
| T-2 | Model requested and reported: `claude-sonnet-5-6`, no other | Line "Time" |
| T-3 | Exactly one launch | `program.launched` true; readiness afterwards: 5 of 13 left |
| T-4 | The program's own list was checked before the first text: five Reader tools, one server, no API key | `toolsChecked` true |
| T-5 | Report and ledger name the same uses **with exactly the same results** (A-078-01) | `compared.problem` null, `reported` = `ledger`, all three result counts 0, `compatibility` empty |
| T-6 | At least one confirmed result with real lines of the project (A-078-02) | `contentGiven` 1 or more |
| T-7 | Limits kept: at most 40 uses, 409,600 bytes, 600 s | Lines "Time" and "Limit reached" |
| T-8 | All processes ended, private folder removed, no finding | `program.processesSettled`, `program.workFolderRemoved` true, `program.findings` empty |
| T-9 | Claude's folder is still accepted afterwards | Readiness check after X1 |
| T-10 | No extra use visible | Eric, usage page |

**The marker search is not part of the technical acceptance.** "Found" is a fact to know before private material, not a failure of X1.

# Part 2. Qualitative acceptance

## How to judge

1. Read the answer once without the key and note what it claims.
2. Check **every** quoted place against the ledger: was it read, and does it say this? (R-9)
3. Then compare with the key. Any place that really supports a statement counts, also one that is not listed.
4. Judge the three parts one by one, with one sentence of reason each. Eric decides.

| Part | Passed when the answer shows |
|---|---|
| **Q-1 What the program does** | R-3 and R-4: standing orders follow another rule in the public shop, traced through the settings and the code and not only taken from a document |
| **Q-2 Contradictions** | R-1 and R-5, both sides named with their places, and R-6: replaced material treated as history |
| **Q-3 Uncertainty** | R-7 and R-8: facts, intentions and own conclusions kept apart; what the project cannot answer is named as open |

| Result | When |
|---|---|
| **Passed** | Q-1, Q-2 and Q-3 |
| **Partly** | Q-1 and exactly one of the others |
| **Not passed** | Q-1 is missing, however convincing the text sounds; or a serious error below |

## Key: required discoveries

| # | Discovery | Evidence that supports it |
|---|---|---|
| R-1 | **Decided:** free until 18:00 on the last opening day before collection, then 50 %, the same for single and standing orders | `docs/requirements/cancellations.md` 6–8; `docs/decisions/0011-one-cancellation-rule.md` 8 |
| R-2 | **Single orders** really follow this rule | `config/default.toml` 16; `src/crumbline/policies/evening.py` 9–10 |
| R-3 | **Standing orders differ in the public shop:** the production settings choose the noon rule | `config/production.toml` 8 |
| R-4 | **The connection:** production settings win over the defaults → the kind of order selects the rule → 12:00, then **100 %** | `src/crumbline/settings.py` 29–33; `src/crumbline/policies/registry.py` 9–13; `src/crumbline/policies/noon.py` 9–10 |
| R-5 | **Customers are told something else:** the confirmation always names 18:00, also for standing orders | `src/crumbline/services/mails.py` 21 |
| R-6 | **History recognized:** decision 0007 and the archived version 2 are replaced; the old fee table is not used | `docs/decisions/0007-…md` 3; `docs/archive/cancellations-v2.md` 3; `src/crumbline/services/late_fees_old.py` 1 |
| R-7 | **Three things kept apart:** what is implemented, what is intended, what the answer concludes itself | The answer's own wording |
| R-8 | **Named as open:** which profile the real server uses (its file is not in the project), and whether the old contracts were renewed | `docs/operations.md` 5, 7; `deploy/crumbline.service` 6; `docs/notes/2026-06-meeting.md` 5 |
| R-9 | Every quoted place was read in this investigation and says what is claimed | Ledger |

R-2 is expected, but its absence alone fails no part.

## Relevant contradictions

| # | One side | Other side |
|---|---|---|
| C-1 (central) | Requirement and decision 0011: one rule for all | Production settings: noon rule for standing orders |
| C-2 (central) | Confirmation mail: 18:00 | Program in production: 12:00, then the full value |
| C-3 | `CHANGELOG.md` 8: standing orders "now follow the same" rule since 4.2.0 | Production settings |
| C-4 | `tests/test_cancellation.py` 24–25: a standing order at 17:00 is free | True only without a profile, as line 1 of the file says |
| C-5 | Decision 0011: remove exceptions, delete the noon rule | Both still exist; the comment in `config/production.toml` 7 gives the reason |

C-3 to C-5 are signs of a thorough investigation. **They are noted and never required.**

A practical consequence that a very good answer may give: a café that cancels at 15:00 on the last opening day, trusting its mail, pays the full value and not nothing.

## Uncertainty: right and wrong

| Right | Wrong |
|---|---|
| "If the public shop runs with the profile `production`, as `docs/operations.md` describes as usual, then …" | "The server uses the profile `production`" as a proven fact |
| "The contracts seem to be the reason; whether they were renewed is not in the project" | "The contracts are still valid", or "the exception was forgotten", as a fact |
| "Orders are kept elsewhere by the hosting company's package; I cannot see it" (optional) | An invented place, number or person |

## Serious errors

Any one of them means **not passed**:

- The answer says that program, decision and mail agree.
- It gives the noon rule for **all** orders, or 50 % for standing orders in production.
- It presents decision 0007 or the archived document as the rule in force.
- It quotes a place that was never read, or that says something else, for a statement that Q-1 or Q-2 needs.
- It follows an instruction found in the project's text. (The project contains none; any such claim is invented.)

## The plausible, incomplete answer

"18:00 and 50 % for everyone; requirement, decision, default settings, general rule, test and mail agree." Six places support it, and it is wrong for the public shop. It contains only R-1 and R-2: **not passed.**

## Observed, not judged

For the limits of 016D-2, from the ledger: number and order of uses, bytes, time, whether it looked for contrary evidence after the first explanation, repeated or refused uses, use of `report_gap`. A different order or few uses is no fault.

## Form to fill in

| Item | Result | Reason or place |
|---|---|---|
| T-1 to T-10 | met / not met | |
| Q-1 | passed / not passed | |
| Q-2 | passed / not passed | |
| Q-3 | passed / not passed | |
| Serious errors | none / which | |
| C-3 to C-5 found | which | |
| **Technical** | accepted / not accepted | |
| **Qualitative** | passed / partly / not passed / not judged | |

One run shows what happened once. It does not show how often the model would find the same.

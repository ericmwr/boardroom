# 016D-1: Claude investigates a frozen project, implementation record

**Date:** 2026-12-30. **Base:** `142e221`. **Source fingerprint:** `9d5cd79e11c78873` (468 files). **Test helper:** `d3feebed9e15dec8` (native programs unchanged). **Specification:** [0.4](../../Boardroom-v0.4.md).
**Later:** accepted in Review 079, merged as `3720d63` (PR #56); offline Windows check passed, Review 081 ([evidence](../reviews/016D-1-native-investigation-evidence-record.md)).
**State when delivered:** built and tested in the cloud with invented material and simulated programs. **Switched off. No provider was started, nothing was run on Windows, no real project was opened.**

## 1. Summary

Boardroom can now let Claude Code look into a frozen copy of a project by itself, through five read-only tools and nothing else, and records every piece of text before it is given. The way from
question to checked answer is complete, but **the application has no button for it and the reviewed value is "off"**. Only the prepared experiment [X1](016D-1-X1-procedure.md) can reach it, after Eric's
separate authorization.

Whether the real Claude Code accepts this connection is still unknown. X1 answers that with one launch.

## 2. How it works

```
approval text (question, snapshot, model, tools, limits)            frozen in the database
      │
Reader on 127.0.0.1, random port, secret for this attempt only
      │                                  ▲ each use: secret, time, permission, limits → ledger → text
      ▼                                  │
Claude Code: empty folder, Job Object, own tools off, Reader as the only server
      │
report of the program  ⇄  ledger: same tools, same uses, same parameters, same results → answer is stored
```

| Part | File |
|---|---|
| Limits, records, tools, Reader, comparison, instructions, approval, order of steps | `src/investigation/` (starts nothing, opens no file, no connection to elsewhere) |
| Rules for the program's report | `src/m0/claude-investigation.ts` (separate from the rules for ordinary questions) |
| Reviewed value, command line, watch of the output, start through the existing gate | `src/live/investigation-*.ts`, `output-watch.ts` |
| Experiment X1 with its invented project | `tools/investigation-x1/` |
| Offline Windows check | `test/native-investigation/`, `tools/native-investigation/` |

**Limits (P-9):** 40 uses, 400 KB of text, 16 KB for one result, 600 seconds, one launch, no repetition. The Reader enforces them, and the database refuses a ledger row above them. Added: a program that
goes on calling after a refusal is ended at 80 calls; at most 16 calls wait.

**No text before the check of the tools.** A use that arrives before the program has reported its tools waits. If the report names anything but the Reader, nothing is given and the program is ended.

**The secret** is random, valid for one attempt, given in one environment variable, and only its SHA-256 is stored. It ends with the final answer, Stop, time limit, any foreign sign, or the end of the program.

## 3. Requirements

| Requirement | Tests |
|---|---|
| RDR-1 free choice of steps | IN-50, IN-71 |
| RDR-2, RDR-7 only the Reader's tools | IN-41, IN-42, IN-44, IN-52, IN-53 |
| RDR-3, RDR-4, SEC-2, SEC-3 reading only, one snapshot, hostile names | IN-10 to IN-13, IN-32, IN-80 |
| RDR-5 secret: missing, wrong, old, foreign origin | IN-21 to IN-24, IN-51, IN-60, IN-82 |
| RDR-6 ledger before text, crash between | IN-04, IN-07, IN-20, IN-30, IN-59 |
| RDR-8 own rules, exact results, ordinary rules unchanged | IN-40, IN-43, IN-45, IN-46, IN-48, IN-61 |
| Proof that project text was given (Review 078) | IN-47, IN-62 |
| RDR-9, PRM-8, BUD-6 off without a reviewed value | IN-57, IN-72, IN-81 |
| BUD-1 one launch, one common budget | IN-05, IN-57, IN-58 |
| BUD-2 at, below and above each limit | IN-26 to IN-28, IN-54, IN-55 |
| Uses at the same time | IN-25, IN-54 |
| Early end, crash, use after the end | IN-05, IN-52, IN-60 |
| PRM-3 permission withdrawn between two uses | IN-29, IN-56 |
| SEC-1 second screening at release | IN-16 |
| SEC-4, IN-14, IN-15 sizes and long lines | IN-14, IN-15, IN-23 |
| PRJ-5 no local path | IN-50, IN-70 |
| Migration 9, frozen facts, way back | IN-01 to IN-06, PJ-37, PJ-38 |
| G-6 marker search, once only | IN-08, IN-73 to IN-76 |

## 4. Tests

Cloud, Linux, Node.js 24, on the fingerprint above; type check clean.

| Suite | Tests | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| S3 work root | 1058 | 1055 | 0 | 3 |
| Readiness | 438 | 432 | 0 | 6 |
| M0A harness | 196 | 195 | 0 | 1 |
| Attempt folders | 132 | 132 | 0 | 0 |
| CI policy | 14 | 14 | 0 | 0 |
| Conversation engine | 38 | 38 | 0 | 0 |
| Live path and Council | 219 | 219 | 0 | 0 |
| Projects | 55 | 55 | 0 | 0 |
| Web server | 32 | 32 | 0 | 0 |
| Browser | 32 | 32 | 0 | 0 |
| **Investigation (new)** | 89 | 89 | 0 | 0 |
| **All** | **2303** | **2293** | **0** | **10** |

The skipped tests need Windows, as before.

Changed existing tests, all because of the new database form or the new command: PJ-37, PJ-38, PJ-41 and XP-06 (form 9), LV-84 (its hand-made old database also removes migration 9), LV-86 (X1 is the third
command that reaches `src/live/`). The attempt suite's `Bench` can now start another simulated program of the repository; without that option it behaves as before. No test was skipped or relaxed.

**Independent check of the Reader:** two versions of the official MCP client connected to it ([research](../research/016D-1-claude-model-and-connection.md#4-the-connection)).

## 5. Database: migration 9 and the way back

Five new tables: permission to send (history), investigations, ledger, confirmed deliveries, marker searches. Existing tables and rows are not changed. Triggers keep approved facts, ended investigations and ledger rows unchangeable.

**The first start of this version updates Eric's database from form 8 to 9, although the function is off.** Boardroom saves a checked copy first and names it in the window. Older versions then refuse the file.

**Way back** (cloud: IN-06, PJ-37, PJ-38; the same step from 6 to 8 passed on Eric's PC in XP-06; for 8 to 9 prepared as XI-05):

1. Close Boardroom and look in `data\` for `boardroom.sqlite.before-update-8-to-9-<time>.copy`.
2. Rename `boardroom.sqlite` to `boardroom.sqlite.updated`. Keep it.
3. Rename the copy to `boardroom.sqlite`.
4. Start the older version. Discussions written after the update are only in the `.updated` file.

## 6. Points where the documents differ

Reported before going further; the narrower reading was built.

| # | Difference | Built |
|---|---|---|
| S-1 | The roadmap puts the frozen approval facts in 016D-1, but the approval itself (WFL-1), Stop (BUD-4) and the immediate effect of a withdrawn permission (PRM-4) in 016D-2 | Storage and enforcement now, because without them the limits would not hold. Screens, the permission table row by row and migration 10 stay in 016D-2 |
| S-2 | The roadmap offers a second launch "with the helper process". This assignment wants a separate reason first | The helper is **not built** |
| S-3 | The architecture names five tools, the specification only their kind | The five of the architecture |
| S-4 | An investigation cannot be deleted yet; its text stays when its project is deleted | Open for 016D-2. Only invented material can be in it until then |

## 7. What Windows can and cannot guarantee

| Boardroom can guarantee | Because |
|---|---|
| Through the Reader only text of the one snapshot leaves, and only after it was recorded | Boardroom's own code, enforced again by the database |
| The secret opens nothing after the end | Checked at each request; the Reader is closed |
| Nobody outside the PC reaches the Reader | It listens on `127.0.0.1` only |
| The program and all it starts end together | Job Object (evidence of 004A, 010D) |
| An answer with a foreign tool, model or unexplained use is not accepted | Report and ledger are compared |

| Boardroom cannot guarantee | Why |
|---|---|
| **That Claude Code reads nothing else on the PC** | It runs as Eric's Windows user. A Job Object controls processes, not files or network. Its own tools are switched off by its settings and checked in its report, but this is the program's word. A real barrier would be a separate Windows user or a virtual machine |
| That another program of the same user cannot see the secret during the run | Same user, same rights. It is short-lived and opens one snapshot only |
| What Anthropic keeps, or that a sent text can be recalled | Outside the PC |
| That "delivered" means the program used the text | It means Windows took the complete answer |
| That a correct reference proves a conclusion | Eric's judgement stays necessary |
| That hidden instructions in a project have no effect on the answer | They can give no further rights, but can mislead |
| That a marker search with "no" means nothing was kept | Compressed or encrypted copies are not seen |

## 8. Risks and limits

- **The connection is unproven** with the real program. Exact comparison can withhold a good answer, for example if the program corrects or rejects a parameter by itself, adds a word to an
  error text, or shortens a result in its report. That is wanted (A-078-01); X1 would then end with a finding and without an accepted answer.
- If Claude Code leaves a **new entry** in its folder, all Claude questions stay blocked until review. The search in the program text gave no sign of one.
- The model approved for ordinary questions may be retired from 2027-02-17 on.
- **The chosen model needs a new program version.** The argument list and answer rules here were checked against 2.1.322 and must be checked again. Updating the PC early blocks all live Claude work.
- If the database fails at the moment of the start, the program is ended at once and gets nothing; the launch counts.
- One investigation at a time. The status of a document is read from its own status line and can be wrong.
- The offline Windows check does not include the live gate; that part has its evidence from the live questions.
- Launches: Claude has 7. One check of the new program, X1 and X2 use 5; 2 stay, before any ordinary use. See the [roadmap](016B-implementation-roadmap.md#2-launches-the-existing-budget-is-not-enough-for-normal-use).

- **The marker search is protected against repetition, not against Eric's own Windows user:** whoever replaces the experiment's database by an older copy also removes the record of the search.
- "Project text was given" is a low bar on purpose: one line is enough. Whether the investigation was good is decided by people ([X1 procedure, section 5](016D-1-X1-procedure.md#5-qualitative-investigation-acceptance)).

## 9. Owner decisions

| # | Decision | Recommendation |
|---|---|---|
| O-1 | ~~Merge after review~~ **Done** (updates the database at the next start) | – |
| O-2 | ~~One run of the offline Windows check~~ **Passed, accepted** (Review 081) | – |
| O-3 | ~~Model for X1~~ **Decided by Eric (2026-12-30): Sonnet 5.6 with a newer Claude Code** ([meaning and order](../research/016D-1-claude-model-and-connection.md#what-the-decision-means)). Claude had recommended staying on 4.6 for X1. Prepared in [016D-1A](016D-1A-claude-code-upgrade-record.md) | Before O-4 |
| O-4 | X1: one launch, sending the invented project, marker search | After O-2 and O-3 |
| O-5 | Model for ordinary questions and the Council after the update ~~`claude-sonnet-5-6` in the same change~~ 4.6 stays for now (016D-1A); it may end from 2027-02-17 on |
| O-6 | More Claude launches | Decide after X1, when the use of one investigation is known |

## 9a. Corrections after Architect Review 078

Reviewed head `b46f6a5`, fingerprint `29d5f464c3a3d6e2`. All three findings were right.

| Finding | Cause | Now |
|---|---|---|
| A-078-01 | Different results were counted but not refused, with the thought that a program may shorten its report. That contradicted E-3 of the X1 procedure | Results must be equal (SHA-256 of the whole text). Codes `result-differs`, `result-not-reported`, `result-shorter`. Right pairs are found first, so one wrong result cannot hide behind a right one. A result with a part that is not text counts as missing. A shorter result is also named as compatibility finding `reported-results-shorter`; the answer stays withheld |
| A-078-02 | An empty report and an empty ledger agree with each other | `answered` also needs one confirmed, not refused `read_lines` or `search_text` result with a line that is neither empty nor withheld; otherwise `no-project-text-given`. No file or path is prescribed. The rule holds for every investigation, not only X1. Technical and qualitative acceptance are separate in the procedure and in the report |
| A-078-03 | The command could be repeated with the same confirmation | The permission is a number (0 or 1). The confirmation names the investigation. A row is written before the search and uses the permission up, enforced by the database. Repetition, restart, failure and interruption: `marker-search-used`. The stored result can be read again with `--report` |

**No conflict in the documents about repeated searches:** G-6 says "One authorized search", and section 4.9 of [authority and security](../architecture/project-authority-and-security.md) says that it "is authorized by Eric for that
experiment". Nothing permits repetition.

**Order:** uses may be reported in another order than in the ledger, because uses made together have no fixed order. Which result belongs to which use is checked by the program's own numbers.

**Changed production files:** `src/investigation/reconcile.ts`, `runner.ts`, `records.ts`; `src/m0/claude-investigation.ts`, `types.ts`; `src/live/investigation-policy.ts` (form of the value; still off); `src/app/schema.ts` (migration 9,
not yet released: one table more). Commands: `tools/investigation-x1/run.ts`, `marker.ts` (comment only).

**Model and program:** Eric's decision is unchanged. Minimum version, exact file, arguments, ordinary questions and way back: [research, section 3](../research/016D-1-claude-model-and-connection.md#preparation-of-the-program-after-review-078).

## 10. Files, dependencies, deviations

- **Created:** `src/investigation/` (8), `src/live/` (4), `src/m0/claude-investigation.ts`, `tools/investigation-x1/` (4 and the 40 invented files), `tools/native-investigation/`,
  `test/investigation/`, `test/native-investigation/`, `test/fixtures/simulated-investigator.mjs`, this record, two procedures, one research and one evidence record.
- **Modified:** `src/app/schema.ts`, `src/m0/` (`types`, `output-parse`, `child-env`, `spawn-attempt`: one more output form, one more permitted variable, output passed on while it arrives),
  `src/live/service.ts` (budget counts investigations), version names, the tests of section 4, status documents.
- **Dependencies:** none. **Budgets, models, approved programs, existing command lines, native programs, migrations 1 to 8:** unchanged.
- **Deviations:** none from the assignment. Additions: S-1, the limits of 80 calls and 16 waiting.

## 11. Next steps

Architect re-check of the corrections → Eric's merge confirmation → assignment for the program update (O-3, O-5) → O-2 → O-4 with a small reviewed change → X1 → review → 016D-2.

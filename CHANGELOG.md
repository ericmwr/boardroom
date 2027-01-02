# Changelog

All notable changes to this repository are recorded here. Entries
describe documents and decisions; planned application features are
listed only as plans until they are implemented.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Assignment 016D-1F: what Claude Code says before its first answer (from `8444b7d`, nothing started)

- Recorded: the offline Windows check of 016D-1E is accepted; the extension check ran once and ended with `REVIEW` (`unknown-line`); Reviews 103 to 105, from the original reports and authorizations.
- The check described an unusual line with one word. It now reports its form, place, counts and, only from fixed lists, its name; never its content.
- A start that was only not understood no longer ends the other two; turns, requests, sign-ins and anything about processes, folders or the network still end everything. Every unusual line leads to `REVIEW`.
- Corrected after Review 106 (A-106-01): another start follows only if all output was read to its end as whole lines. Output that cannot be read ends the whole check; after a refused or strange answer reading goes on, and a danger there ends everything. IN-112 to IN-114. Accepted in Review 109.
- Stricter: further signs of a turn, `auth_status`, a status that says a model is asked.
- `native:investigation` can run XI-06 alone with its own confirmation. IN-106 to IN-111; IN-98 adapted. Nothing in the application changed.

### Assignment 016G-0: Grok 5 and model strategy (PR #64, PR #65, documents only)

- Research and plan accepted (Review 107), its record accepted without findings (Review 108), closed. Grok 4.7 is unchanged; nothing approved, built or started. Recommended for later: one registry of approved models for all providers.

### Assignment 016D-1E: extension check without a question (from `de40ad1`, nothing started)

- New command `extension:check`: starts the approved Claude Code 2.1.358 three times, not signed in, without a network and without a question, and reports its extensions in fixed words and counts. Built and tested with a simulated program; not authorized to run.
- IN-94 to IN-105; the offline Windows check has one more case (XI-06). Nothing in the application changed.
- Corrected after Review 102: no exception for virtual network adapters, only loopback addresses are allowed, asked before and after each start (A-102-01); a load error in any start prevents every conclusion (A-102-02).
- Recommended, not built: load errors of extensions as an own reason to refuse an investigation, after the check.
- Recorded: Review 101 accepted 016D-1D (A-100-01 closed; the cause of X1's second refused request stays open).

### Assignment 016D-1D: why X1 was refused (from `0bf4345`, nothing started)

- Recorded: X1 ran once and was withheld (`extension-loaded`) before any project text was given; Reviews 095 to 099; 5 Claude launches left.
- Most probable cause: extensions that are part of Claude Code itself. The rejection is unchanged.
- Investigations switch 23 known built-in extensions off by name. Ordinary questions are unchanged.
- The evidence now says in fixed words and counts what the start report listed, and the public name of an unknown event. IN-33, IN-49, IN-63 to IN-65; IN-46 extended.
- Review 100 (A-100-01): the first explanation of X1's second refused request was wrong and is withdrawn; the cause is open. The Reader now also counts why it refused, in fixed words (`refusals` in the evidence); its answers, limits and rules are unchanged. IN-66, IN-67; IN-21, IN-23, IN-33, IN-60 extended.
- E2E-P3 waits for the page after opening a snapshot; the fault of the test was the same on `0bf4345`.

### X1 recovery after the refused start (Review 095, from `67b1542`, documents only)

- Recorded: X1 was refused with `attempt-journal-in-use` before any launch, because a Boardroom server was open. Nothing was used.
- Recovery procedure: look for open Boardroom servers, prove that the existing database is equal to a new one, keep a copy, review, then one start under a new authorization. No source change.
- Clarified (Review 093): the rubric is out of reach of the approved Reader tools; this is no operating-system isolation. Criteria unchanged.

### Assignment 016D-1C: preparation of X1 (from `d1600fc`, nothing started)

- Values for the first real investigation, approved by Eric: Claude, `claude-sonnet-5-6`, one launch, one marker search. Running either still needs his own go-ahead.
- Final Windows procedure for X1, separate procedure for the marker search, evaluation rubric fixed before the run. IN-77 extended, IN-78, IN-79.
- Recorded: procedures 2B, 2C and 3 passed (Reviews 088 to 092), merge of 016D-1B, 6 Claude launches left; 2.1.358 may be used for ordinary Councils when named.

### Assignment 016D-1B: second approved Claude program (from `b10dfed`)

- Claude Code 2.1.358 approved by its exact SHA-256 beside 2.1.322, and only when named with `--claude-program`; at the installed place it is refused.
- `.claude.json` and `backups` were already covered by the rules of the Claude folder; no rule was changed.
- Final Windows procedures 2B, 2C and 3; 2B accepts exactly these two new names and checks their type. LV-133, LV-134.
- Recorded: procedures 1 and 2A passed on Eric's PC (Reviews 085, 086), Review 083, merge of 016D-1A. Model, budgets and the investigation switch are unchanged.

### Assignment 016D-1A: Claude Code upgrade preparation (from `3720d63`, nothing approved or installed)

- Claude Code 2.1.358 identified as the exact candidate for Sonnet 5.6: official package, SHA-256, publisher signature, differences from 2.1.322. Not approved.
- `--claude-program <path>` for `boardroom` and `investigation:x1 --run`: the new program can lie beside the installed one. The option chooses a file and approves nothing; the way back is a start without it.
- The live check names the approved version it found. A program that is too old for its model is refused before a launch.
- Four Windows procedures: staging, verification, one question, recovery. LV-123 to LV-132, IN-77.
- Recorded: offline Windows check of investigations passed (25 of 25), Reviews 079 to 081, merge of 016D-1. Ordinary model, budgets, answer rules and the investigation switch are unchanged.

### Assignment 016D-1A: corrections after Review 082 (same pull request)

- A-082-01: the rehearsal of the new program contains no question any more, only its version and sign-in state.
- A-082-02: procedure 2 checks exit codes, exact version, sign-in, method, connection and folder after every start, stops at the first difference and shows no account data.
- A-082-03: `--claude-program` needs a path with its drive, for Boardroom and X1 alike.

### Assignment 016D-1: Claude investigates a frozen project (from `142e221`, switched off)

- Read-only Reader with five tools inside Boardroom, one secret for each attempt, ledger entry before each release, limits for uses, text, size and time.
- Own command line and own answer rules for investigations; the program's report must match the ledger. Ordinary questions and Councils are unchanged.
- Migration 9: permission to send, investigations with frozen approval facts, ledger. The first start updates the database after a checked copy.
- Invented project "Crumbline" with a contradiction between decision and behaviour; `investigation:x1` prepared and refused without a reviewed value.
- `native:investigation`: offline Windows check with a simulated program, prepared, not run. `test:investigation`: IN-01 to IN-93.
- Research: Claude's approved model is still usable by name. Eric chose Sonnet 5.6 for X1; this needs a newer, separately approved Claude Code. No value was changed.
- Recorded: XP-06 passed, X0 accepted, real upgrade, manual and automatic Council, launches left (Codex 8, Claude 7, Grok 5), Reviews 075 to 077, parallel processing deferred.

### Assignment 016D-1: corrections after Review 078 (same pull request)

- An investigation is answered only when every reported result is exactly the one Boardroom gave (A-078-01), and only when project text was given and confirmed (A-078-02). A shortened report is a named finding, never accepted.
- X1: the marker search happens once; the permission is used up on disk before it begins, for the named investigation only (A-078-03). Migration 9, not yet released, has one table more.
- X1 procedure: technical connection acceptance and qualitative investigation acceptance are separate. Research: minimum version and exact file of Claude Code for Sonnet 5.6, arguments, way back. IN-08, IN-47, IN-48, IN-61, IN-62, IN-76.

### Assignment 016C.2: corrections after Review 073 (from `c34fdef`)

- A database that cannot be opened completely, for example because a newer Boardroom wrote it, is closed at once, and the original error is kept (A-073-01). Found by the first Windows run of X0.
- An error inside a database change is no longer replaced by a message about the failed way back of that change.
- X0: XP-06 accepts only the exact refusal, checks that the file is free, and can run alone (`--case=XP-06`, own confirmation). M1-48, PJ-54, PJ-55.
- Recorded: first X0 run (XP-01 to XP-05 passed and retained, XP-06 failed) with its measured times, Review 074, Review 072 with option A, merge of 016C as `c34fdef`.

### Assignment 016C.1: corrections after Review 071 (same pull request)

- A protected folder such as `.git` or `.ssh`, or a folder inside one, can no longer be chosen as a project folder.
- Windows is asked again directly before every file is opened and every folder is entered, so an entry that became a link or online-only after the listing is not used. A short remaining gap is documented.
- Folders count towards the limit of entries, and listings are bounded. PJ-50 to PJ-53, five more X0 claims.

### Assignment 016C: local project snapshots (from `e477f3c`)

- New in the browser: projects. Connect a local folder by its path, review what a snapshot would contain, confirm, browse and search it, refresh, compare and delete. The folder is only read, nothing leaves
  the PC, and no AI takes part. Investigation and memory are shown as not available yet.
- `src/projects/`: fixed exclusions, secret screening, link and change checks, private storage for each project. Limits: 20,000 files, 300 MB of text, 1 MB for each file.
- Database migration 8 (project names, folder paths, permissions). Before every update of the database a complete copy is saved and checked; without it nothing is updated.
- `npm run native:projects`: offline Windows check X0, prepared and **not run**. `npm run test:projects`: 49 new tests (53 after 016C.1); three new browser tests.
- Governance: Claude merges after Architect review and Eric's confirmation (ADR-019, amends ADR-001). ADR-009 and ADR-018 Accepted. Specification 0.4 recorded as the approved baseline.
- Readiness tool 0.7.6 (knows the two new names in the private folder). No new dependency, no change of budgets, provider programs or native binaries. Zero provider calls.

### Assignment 016B: specification 0.4 (from `3d44803`)

- Documents only. [Boardroom-v0.4.md](Boardroom-v0.4.md), pending baseline review: project-connected channels, snapshots, investigation, evidence, six
  separate permissions and project memory, with a list of every amended requirement of 0.3. 0.3 is unchanged.
- Eric's decisions P-1 to P-9 recorded. ADR-014 to ADR-017 accepted as design direction with their open proofs; ADR-018 (project memory) Proposed.
- Authority and security model, acceptance matrix, roadmap with the recommended scope of 016C, eight concept screens.
- Status documents corrected: 016A was merged with PR #52. No code, budget, setting or dependency changed. Zero provider calls.

### Assignment 016A: autonomous project context, architecture and feasibility (from `afe0a5d`)

- Documents only: assessment, provider capabilities, architecture with threat model, six concept screens, ADR-014 to ADR-017 (all Proposed).
- Recommends that providers investigate through a read-only Reader of Boardroom on unchangeable project snapshots, not in the project folder.
- Status documents corrected: 015A.1 was merged with PR #51. No code, budget, setting or dependency changed. Zero provider calls.

### Assignment 015A.1: automatic live Council enabled (from `2d0bcea`)

- Eric's decision on one approval for a whole live Council is recorded in `src/live/council-policy.ts`; ADR-013 is Accepted. Automatic is now the
  default for a live Council, Manual stays available. No other production code, budget, limit, dependency or database change.
- LC-01, LC-28 and E2E-C1 check the recorded decision and that Automatic stays refused without it. Zero provider calls.

### Assignment 015A: one approval for a live Council (from `30fb70f`)

- Two modes: Automatic (default once decided; one approval for all six turns) and Manual (every turn, as before). `start-run` takes
  `councilApproval`; without it a live Council is Manual. Simulated discussions and single questions are unchanged.
- The approval is stored with everything it covers and compared before every turn. A difference, 72 minutes or a restart ends it for good; Resume
  then asks for every text. Migration 7 adds `council_approvals` and `live_approvals.automatic` with rules in the database.
- **Switched off as delivered:** the seventh decision `automatic` in `council-policy.ts` is empty (ADR-013, Proposed). Manual works.
- Browser: mode selection, one confirmation with everything that is covered, progress bar with elapsed time, Stop always in view; a new answer
  no longer moves the page while Eric reads.
- When Boardroom closes, a live Council sends no further turn.
- First live Council recorded as functionally successful; its technical verification is outstanding. 015B (parallel answers) assessed only.
- LC-28 to LC-42, E2E-C5 to E2E-C7. Zero provider calls; budgets, time limits, models, dependencies and native code unchanged.

### Assignment 014C: live Council enabled (from `9bf51fb`)

- Eric's six decisions are recorded in `src/live/council-policy.ts`; ADR-012 is Accepted. No other production code, budget, time limit, model,
  native program, dependency or database change. Every turn still needs Eric's own approval of its exact text.
- LC-01 and LC-27 check the recorded decisions and that a missing decision, check or launch still refuses a Council. LC-23, LV-30, LV-92 and
  E2E-C1 now name their missing decisions themselves instead of relying on the delivered state; E2E-L2 to E2E-L15 choose Ask themselves.
- Evidence of the first Grok answer through the browser; Windows procedure for the first live Council. Zero provider calls.

### Assignment 014B: Grok closeout and Council preparation (from `ea5fae0`)

- Grok may run for 300 s; Claude and Codex keep 120 s. `livePolicies()` replaces the shared limit; `--live-timeout-ms` only shortens.
  A Council's working time is the sum of its turns (42 minutes).
- Corrected (A-063-01): start-up lines and reasoning are no longer called the beginning of an answer. New stages and "Answer text" in the
  technical details; the stored record of the second Grok question is shown correctly and not rewritten.
- 13 launches over all time for each provider (was 3). Used launches stay used.
- Grok: `todo_write` and `TodoWrite` are switched off, as in the successful diagnostic.
- A second start names the running Boardroom (address, start time, process number) and says how to close it.
- Evidence of the first Grok answer, Windows procedure for one browser question, findings about the 195 s. The live Council stays switched off.
- LV-115 to LV-122, LC-25 to LC-27, M3-32, E2E-L15.

### Assignment 014A: live Council, built and switched off (from `9d3d98d`)

- The six turns of a Council run through the live path: fixed order and context, one launch per turn, no retry, no
  replacement. A failed turn ends the Council as incomplete and keeps the earlier answers.
- Eric approves the exact text of every turn; an approval counts once and becomes void on Pause, Stop, restart, a new message or
  after 30 minutes. New command `approve-turn`; migration 6 adds `live_approvals` and rules in the database.
- All launches must be available before the start and again before every turn. No budget changed.
- Six owner decisions in `src/live/council-policy.ts` are empty, so no real Council can start (ADR-012, Proposed).
- Browser: reasons and launches, review before the start, approval of each turn, synthesis with its statement on disagreement, copy
  buttons. New role instructions and quoted earlier answers also apply to the simulated Council.
- LC-01 to LC-24, M1-46, M1-47, E2E-C1 to E2E-C4. Zero provider calls; dependencies and native code unchanged.

### Assignment 013D: Grok connection and instructions (from `8d0bdf2`)

- Grok's process gets three fixed settings: HTTP/1.1 requested, no shared background service, no account connectors. No
  other provider gets them; an inherited or different value refuses the launch.
- `--system-prompt-override` removed: it has no effect on a subscription. The fixed instructions, the task, the question and
  quoted material are now marked parts of the text Eric approves. Size limits count the complete text.
- New fixed kinds `stall`, `transport-change`, `connectors`; requested connection in the attempt record; `grok:evidence`
  shows the connection only if Grok's own log reports it.
- Correction: Claude has one launch left, not two. LV-108 to LV-114, E2E-L14. Zero provider calls; time limit, budgets, Grok's
  settings file, dependencies, native code and database unchanged.

### Assignment 013C: Grok's first live question timed out (from `fde83f4`)

- **A-056-01:** stage of the timeout localized from Grok's own code (signed in, service reached, turn open, no end within
  120 s). Final cause open. Time limit, arguments, budgets and Grok's configuration unchanged.
- **A-056-02:** `agent_id`, `worktrees.db`, `ai-tracking`, `installed-plugins` and `managed-skills` are accepted only in an
  exact form. Extensions, other skills, scripts, settings and links still block.
- **A-056-03:** a timeout, Stop or failure is no longer hidden by a folder change; both are recorded. A good answer with
  a changed folder is withheld as `integrity_failed`. Same for Claude and Codex.
- **A-056-04:** real steps and elapsed time for live questions; the browser reaches the final state without a refresh,
  also after missed events, failed reads or a silent connection. Stop is always available.
- **A-057-01 (013C.1):** `grok:evidence` shows only complete words from fixed lists and fixed categories; unknown methods,
  modules, services, error names, path parts and credentials are hidden (LV-105 to LV-107).
- New read-only command `npm run grok:evidence`; fixed-code records for every live attempt. LV-93 to LV-107, M3-26 to
  M3-31, E2E-L12, E2E-L13. Zero provider calls; no new dependency, native change or database migration.

### Assignment 013B: first live Grok Ask enabled (from `0f73962`)

- Grok Build 2.0.25 by its exact SHA-256, `grok-4.7` with low effort, sign-in confirmed, own lifetime budget of three
  launches (approved by Eric). Claude's and Codex's approvals, records and budgets are unchanged.
- **A-055-01:** `memtrace`, `managed_config.lock` and `sign-in-page.json` are accepted by exact name and only in the
  reviewed form (plain folder, empty file, exact content). Everything else still blocks. New reason `home-entry-unexpected`.
- The confirmation dialog also names Cursor's service and data settings.
- LV-89 to LV-92. ADR-011 Accepted. First-question procedure as one PowerShell block. Planning note for 014A (live
  Council). Zero provider calls; no new dependency or native change.

### Assignment 013A.2: real layout of Grok's unpacked programs (from `376133a`)

- `grok:parts`, readiness and the launch checks accept the layout seen on Eric's PC: the folder named after the pinned archive hash, one empty lock
  file, one empty host marker, and Grok's own list `.unpacked`, each validated. All 670 files are still compared by SHA-256.
- New reasons `parts-layout` and `parts-record`. Everything unexpected is still refused. LV-87, LV-88.
- Windows procedure: a short read-only check; folder and unpacking marked as done; the sign-in step sets Grok's folder in every new window.
- Zero provider calls; Grok stays disabled; no new dependency or native change.

### Assignment 013A.1: corrections from Architect Review 054 (PR #42)

- **A-054-01:** a Grok answer counts only when the answer line **and** the result both say `end_turn`. A refusal, a
  cut-off, an unexpected or missing value in either place, or a contradiction, withholds it (LV-85).
- **A-054-02:** the Windows procedure uses the database in the original 011B folder, and starts Boardroom only after
  a backup with a verified hash. It stops by itself on every problem. Database code unchanged.
- **A-054-03:** new read-only command `npm run grok:parts` compares every unpacked Grok program before the first
  sign-in, with the existing launch check (LV-86). Zero provider calls; Grok stays disabled.

### Assignment 013A: live Grok Ask integration (from `524e7f6`)

- Live mode can address Claude, Codex or Grok. **Grok is disabled:** no program approval, sign-in, model or
  call. Zero provider calls made. Approved values, arguments and answer rules of Claude and Codex are unchanged.
- New: fixed Grok arguments (question through standard input only), strict Grok answer rules, rules for Grok's own
  files, and a file-by-file check of the programs that Grok Build unpacks. Database migration 5.
- `X Corp.` is the expected signer of Grok Build; the merge confirms it. This approves no program. The Grok
  configuration template is now `grok-config-v2`; no Grok folder existed.
- Billing guard: credential names of the unified program (`CURSOR_API_KEY` and similar) block Grok.
- Recorded the first live Codex Ask (successful). ADR-011 (D8 for Grok) and the Windows procedure proposed.
- **Open:** whether Grok Build 2.x accepts Eric's existing plan. No new dependency; native binaries unchanged.

### Assignment 012B: first live Codex Ask enabled (from `755428b`)

- Entered the values Eric approved: Codex 0.180.0 by its full SHA-256, `gpt-6.2-sol` with low effort, a lifetime
  budget of three launches of its own, the confirmed ChatGPT sign-in. Claude's values are unchanged. Zero provider
  calls made.
- **A-052-03:** `auth.json.lock` and `auth.lock` are recognized as Codex's own files, by exact name only.
- **A-052-02:** the checklist shows the current number of calls left right after an attempt.
- Recorded the accepted Windows evidence, the procedure for the first question and the acceptance of ADR-010.

### Assignment 012A: live Codex Ask integration (from `579ed36`)

- Live mode can address Claude or Codex. **Codex is disabled:** no program approval, sign-in, model or call.
  Zero provider calls made. Claude's approved values, arguments and answer rules are unchanged.
- `src/live/` serves two providers through one path. New: fixed Codex arguments, strict Codex answer rules,
  rules for Codex's own files, one budget per provider in one attempt journal. Database migration 4.
- `OpenAI OpCo, LLC` is the expected signer of Codex; the merge confirms it. This approves no program.
- Recorded the first live Claude Ask (successful). ADR-010 (D8 for Codex) and the Windows procedure proposed.
- No new dependency; native binaries and the provider-home creation code unchanged.

### Assignment 011B: first live Claude Ask enabled (from `61554d3`)

- Entered the values Eric approved: Claude Code 2.1.322.0 by its full SHA-256, model `claude-sonnet-4-6`,
  a lifetime budget of three launches, the confirmed sign-in and the accepted Windows run. No other
  program change. Zero provider calls made.
- Recorded the accepted Windows evidence and the procedure for the first live question.
- Tests pin the approved values, the lifetime budget across restarts and the refusal of any other program.

### Assignment 011A.1: Architect Review 050 corrections (PR #38)

- **A-050-01:** a live answer is used only with complete evidence that exactly the approved model answered.
  Missing, empty, malformed, contradictory, mixed or ambiguous evidence withholds it.
- **A-050-02:** a live answer must be exactly one completed turn. Cut-off, tool-requesting or otherwise
  unfinished results and missing or malformed counts withhold it.
- The strict rule is a separate output format that an approved provider launch must use; the historical
  harness rule is unchanged. Authorizations of the wrong kind count as missing.
- Recorded the accepted Windows run of 010D and the shortest remaining Windows procedure. Live mode stays off.

### Assignment 011A: first real Claude Code Ask integration (from `ce74396`)

- Live mode in the browser: one question to Claude Code, with exact text, notice and explicit
  approval. **Disabled:** no executable, sign-in, model or call is authorized. Zero provider calls made.
- New `src/live/`: adapter for the unmodified Claude Code program, live gate with fourteen checks,
  fixed arguments, private attempt journal. The harness has a second launch policy that refuses
  without attempt isolation and the Windows launcher.
- Runs are simulated or live for good (database migration 3). Simulated mode is unchanged.
- New options `--work-root` and `--live-timeout-ms` for `npm run boardroom`; new suite `npm run test:live`.
- Proposed Windows sign-in procedure and ADR-009. D8, E-9 and the 010C result recorded.
- No new dependency; native binaries unchanged.

### Assignment 010D.1: final verification safeguards (Architect Review 049, PR #37)

- **A-049-01:** foundational claims (privacy, confinement, process containment, hard
  links, mandatory launch refusal) stop the Windows session at once, also when they
  are never decided. A failed folder check starts no provider.
- **A-049-02:** before every fixture change and every retry, the object and the whole
  way to it are checked again. The read-only flag is changed only through the open
  handle of the verified file. On doubt the object is preserved and reported.
- AT-46 and AT-47 reworked, AT-56 to AT-60 new. No production, native or dependency change.

### Assignment 010D: Windows verification suite for attempt isolation (from `b4bcb88`)

- New command `npm run native:attempts` (`--list`, `--preview`, `--run --confirm=…`):
  one offline Windows session with a fake provider for the seven open points of the
  010B record. **Never run on Windows yet; needs Eric's authorization.**
- Independent failures are collected in one session; safety failures stop it.
  Reports carry traces and phase timings, and never mix simulated and Windows evidence.
- Cloud rehearsal and regression tests AT-44 to AT-55 in `npm run test:attempts`.
- No change to production code, native binaries, dependencies or the S3 suite.
- 009C recorded: the production work root exists and the Architect accepted S4.

### Assignment 010A.1: final correction to PR #35 (Architect Review 046)

- **A-046-01:** adding a line to the creation record is now preceded by its own
  complete check: both link detections, identities, permissions and the exact
  record contents. Only the object this run has just created may be without a
  line. The identity check on the opened record file stays.
- 15 new regression cases in R38. No new refusal code, dependency or native change.
- `main` merged after 010B; its text added to the shared documents.

### Assignment 010B: attempt isolation and process containment (PR #36, merged `d818555`)

- Each attempt can run in its own private folder with its own `TEMP`/`TMP`;
  complete inventory before an object-by-object removal; quarantine and restart
  rules of ADR-007 ([record](docs/milestones/010B-attempt-isolation-implementation-record.md)).
- New suite `npm run test:attempts`, the fifth part of `test:all`. Simulated
  Windows parts only; the application does not use it yet.

### Assignment 010A: production provider-home initialization (PR #35, from `455b60f`)

- **Owner decisions approved by Eric** (2026-12-25): E-11 (ADR-005 Accepted),
  10A-1, E-5, E-6, AM-5, and ADR-007 (Accepted with ADR-008).
- **A-020-01 closed in code** (completed in 010A.1). Before every single write, the whole chain and
  every object made so far are checked again with both link detections.
- Initialization needs the existing private `Boardroom\` folder and never
  creates, adopts or repairs it.
- **Changed commands:** `--init` needs `--provider <codex|claude|grok>`; `--apply`
  needs `--confirm=<fingerprint>`; `--root` is refused with `--init`. The preview
  prints to the console only.
- New creation record `Boardroom\provider-homes.jsonl`: an interrupted run
  continues only from recorded, unchanged objects. Missing or edited files are
  no longer recreated.
- 30 fixed refusal codes with plain sentences. Readiness report schema 7, tool
  0.7.0; the old plan and its results are removed.
- **Manual recovery corrected** (Architect Review 045): a damaged or untrusted
  journal stops before every recovery case.
- New 010C Windows procedure. New tests R38 and s48; the old R17 is replaced.
  Helper, launcher, native suite, workflow and dependencies unchanged.

### Assignment 009B: production work-root creation, S4 (PR #34, merged `455b60f`)

- **Owner decisions S4-1 to S4-4 approved by Eric** (2026-12-24), recorded in
  ADR-008. S4-5, the real creation, stays unauthorized.
- **Contract J amended:** the folders down to `Local` need integrity (no
  link, G9, accepted owner) and `Local` also G10; `Boardroom\`, `state\` and
  the journal stay strictly private.
- `%LOCALAPPDATA%\Boardroom` is created by the existing pinned helper, private
  from its first moment; an existing one is verified, never repaired.
- New command **`npm run workroot`**: read-only preview by default; creation
  only with `--create --confirm=<fingerprint>`, confirmed by readiness (R6).
- Written manual recovery procedure, 009C procedure, 010A and 010B scopes.
  `rollback.md` no longer suggests removing the whole Boardroom folder.
- Removed: the advisory S4 preview of 009A. Readiness report schema 6, tool
  0.6.0.
- Tests: R37 rewritten; new s46 and s47; s07, s20, s30, s38 and s45 updated.
  Native suite, helper, launcher and dependencies unchanged.

### Assignment 009A: S3 acceptance closeout and S4 readiness (new PR, from `6acb6f4`)

- **S3 accepted by Eric** (2026-12-24) after native run 008G on
  `9886459f6387c6f2`: all executed stages passed, 17 stage D cases with exit
  0, nothing left. Two S3-W24 claims stay simulation evidence only. D-7 and
  D-8 consumed. New
  [008G record](docs/reviews/M0B-prep/008G-native-run-evidence-record.md).
- New advisory, read-only **S4 preview** in the readiness report
  (`src/readiness/s4-preview.ts`; schema 5, tool 0.5.0): whether the real work
  root could be created under the proposed contract J (D-3). It authorizes
  nothing and changes no status; the accepted rules stay in force, byte for
  byte.
- One table for the S4 owner decisions (S4-1 to S4-5) and the sequence to the
  first real Ask and Council
  ([record](docs/milestones/009A-s3-closeout-and-s4-readiness.md)).
- PROJECT_STATUS, ROADMAP and CLAUDE.md no longer present resolved S3 findings
  as blockers; the merges of PR #28, #29 and #32 are recorded.
- Tests: new R37 and s45; T-12 has one named exception for the preview; s07 and the
  schema assertions updated. Native suite and helper binaries unchanged.

### Assignment 008F — W05 correction, stage D consolidation (new PR, from `57f2756`)

- 008E (`D-20261223T101606Z`): S3-W16 passed on Windows; S3-W05 failed.
- F-008F-1 (test harness): rule V8 found the real profile's provider files
  above the fixture work root, so every writer was refused, correctly. New
  fixture-only read access (`test/native-s3/support/fixture-io.ts`).
- F-008F-2 (test harness): the created folder was registered before the
  journal proved it; F-008F-3: a half-written marker stayed without proof.
- Reporting: an uncertain work root names its rule in the T6 refusal; writer
  children report refusal and stop details; an empty journal is no longer
  shown like a torn one. The refusal policy is unchanged.
- 008F.1 (Review 042, A-042-01): `--keep-going` continues only past a failure
  explicitly named continuable (a writer refused before it did anything:
  `writer-busy`, or rule V8 alone), after the run container is confirmed
  intact and empty. Every other or unclassified failure stops the stage.
- F-008F-4: S3-W24 normally keeps nothing on Windows; stage D then ends with
  exit 0 instead of 6. Simulation evidence accepted for its two unobservable
  claims (Review 042); native credit stays separate.
- Tests: new s44; s27 and s42 updated. Native suite 0.8.1; source fingerprint
  `9886459f6387c6f2` (277 files); no binary changed. D-7 and D-8 for
  `42fd2ce00f39f997` are consumed.
- Record: `docs/milestones/008F-w05-correction-and-stage-d-consolidation.md`.

### Assignment 008D — W16 ancestor pinning correction (new PR, from `d405a17`)

- Native Stage D `D-20261222T160336Z` (008C) failed S3-W16: an ancestor the
  helper "pinned" could be renamed (N7).
- F-008D-1 (product defect): the pins held only attribute rights, which
  Windows leaves out of sharing checks. `helper.c` now pins with
  `FILE_LIST_DIRECTORY` (`PIN_ACCESS`, compile-time guard, no fallback).
- F-008D-2 (test defect): S3-W16 waited 700 ms instead of observing the
  pins. New test-variant fault `signal-after-pin` with a `pinned` line, and
  an evidence rule (`test/native-s3/support/pin-evidence.ts`).
- Both helpers rebuilt: production `b3c3bc09…f8ee4768` (17,408 bytes), test
  variant `d3feebed…5a425e34` (20,480 bytes); pins updated. Native suite
  0.7.0; source fingerprint `42fd2ce00f39f997` (273 files).
- Tests: new s43; s15 and s16 extended. Native S3-W16 still has to pass on
  Windows; D-7 and D-8 for `6df3502a9bb1598a` are consumed.
- Record: `docs/milestones/008D-w16-ancestor-pinning-correction.md`.

### Assignment 008A — S3 native suite corrections, recovery closeout (new PR, from `2b831a8`)

- W10 recovery incident recorded as closed from the Architect's sanitized
  evidence (`docs/milestones/008A-w10-recovery-closeout.md`). Closure is
  not S3 acceptance; the one-time recovery method is not part of the suite.
- 4C-1, 4C-2: `empty-dacl` and `no-user-entry` are simulation-only; the
  native S3-W10 case is removed (its one read-back kept as history) and
  S3-W11 runs `deny-user-ea` and `owner-rights` only.
- 4C-3: structural cleanability screen (`test/native-s3/support/cleanability.ts`)
  for every native descriptor, enforced in the cloud (s42) and by the
  descriptor guard before any helper start. Never removal evidence.
- 4C-4 (P-b): S3-W12 part a and S3-W14 moved to simulation; S3-W24 runs
  last, is the only declared preservation, and its claims are credited
  one by one only when observed. Exit 6 semantics unchanged.
- 4C-5: E1 dependency comparison recorded; carried rows still re-run.
- Inventory: 25 required rows, 3 simulation only, 25 native cases (stage D
  17). Native suite 0.6.0; source fingerprint `6df3502a9bb1598a`.
- Tests: new s42 (25 tests); s24, s26, s29 expectations updated.
- Guide updated; consolidated remaining Windows verification plan
  (`docs/milestones/008A-remaining-windows-verification-plan.md`),
  prepared and not executed.
- Record: `docs/milestones/008A-s3-native-suite-corrections-record.md`.

### Assignment 007A.1 — Review 040 closeout (same PR #28, from `650f00e`)

- A-040-01: start preview and budget text say a failed required turn ends
  the discussion as incomplete (no automatic retries); no engine change.
- A-040-02: `delete-channel` refused (`review_required`) while the channel
  holds an unreviewed interrupted discussion; delete dialog explains and
  links to the review. Regressions M3-24, M3-25 and E2E-04 steps.

### Assignment 007A — M3 browser application (new PR, from `2e30fe7`)

- Local browser application: loopback-only `node:http` server
  (`src/server/`) with Host, Origin, CSRF, launch-link session cookie, CSP
  and SSE; React/Vite client in its own `web/` package (root dependencies
  unchanged). `npm run boardroom:install`, `npm run boardroom`.
- A-039-02 resolved: instance lease (`src/app/instance-lease.ts`, table
  `app_instance`) taken before the coordinator starts; every coordinator
  transaction checks it.
- Engine additions: `rename-channel`, `delete-channel` (typed-name
  confirmation, guarded hard delete via migration 2), `previewStart`,
  `onBackgroundError`.
- Tests: `npm run test:web` (M3-01 to M3-23) and `npm run test:e2e`
  (E2E-01 to E2E-07, cloud Chromium); not part of `test:all`.
- Record: `docs/milestones/007A-M3-browser-application-record.md`.

### Assignment 006A.1 — M1 closeout after Review 039 (same PR #27, from `25fef06`)

- A-039-01: `settleAttempt` enforces the absolute attempt and run deadlines
  by the coordinator's clock before accepting a result; expired results are
  timed out, discarded, counted and never eligible. Regressions M1-33 to
  M1-35 (35 tests in `npm run test:app`).
- A-039-02 recorded as an M3 backlog item (multiple application instances).

### Assignment 006A — M1 conversation orchestration engine (new PR, from `5b8ebfc`)

First application code ([record](docs/milestones/006A-M1-implementation-record.md)).

- `src/app/`: SQLite persistence with migrations (built-in `node:sqlite`,
  no new dependency); channels, messages, runs, attempts, frozen context,
  ordered events; database-enforced one active run, unique request IDs,
  immutable frozen inputs, attempt budget and Council speaker order.
- Provider contract (probe, invoke with deadline and cancellation signal,
  integrity evidence) and three simulated adapters with deterministic
  fixtures and injectable behaviours.
- Coordinator: Ask (one attempt) and Council (six fixed turns, six attempts
  maximum), attempt accounting before dispatch, turn and run deadlines,
  Stop, Pause, Resume, late-result rejection, response eligibility,
  interrupted-run handling on restart, strict human commands.
- `npm run demo`: terminal demonstration on the real engine, with a
  painting-business example discussion; all replies labelled SIMULATED.
- `npm run test:app`: 32 offline tests. `data/` git-ignored.

### Assignment 005B.3F.4D.1 — Review 038 corrections (same PR #26, from `80a9a19`)

Grok Review 038 and the Architect reconciliation recorded
([record](docs/reviews/M0B-prep/005B.3F.4D-review-038-record.md));
F-3F4D-1, F-3F4D-3, F-3F4D-4 accepted.

- A-038-01: historical confinement mandatory (text separation before any
  access, whole evidence chain verified and re-checked).
- A-038-02: `gate.at` equal to `report.startedAt`; settlement schema.
- A-038-03, A-038-04: operator procedure in two sessions, `npm.cmd run
  --silent`, shareable output defined, `WITHHELD` stops.
- s40: six new tests (26). Tool 0.1.1. Fingerprint `d96c5ff59273bdfa`.

### Assignment 005B.3F.4D — Read-only recovery diagnostic preparation (new PR from `87d2883`)

Recorded first: PR #25 merged by Eric (2026-12-21 11:34 UTC, `87d2883`).
Owner decisions recorded: 4C-1 and 4C-2 Option 3, 4C-3, 4C-4 P-b, 4C-5 E1,
RC-1 and RC-2 approved; RC-3 to RC-6 unauthorized; 4C-7 deferred.

- Added `tools/recovery-w10/` and `npm run recovery:w10`: read-only,
  console-only, sanitized diagnostic of the container retained by Stage D
  Run 2 (R1-1 to R1-10 of the recovery package revision 2); no mutating
  operation, no file write, no removal option; the one-time base listing
  only with an explicit gate capability; `w10e` never listed.
- Added s40 (20 tests) and s41 (1 test), synthetic only.
- Added the [implementation record](docs/milestones/005B.3F.4D-read-only-recovery-diagnostic.md)
  and the proposed, not executed,
  [operator procedure](docs/milestones/005B.3F.4D-recovery-diagnostic-operator-procedure.md).
- Updated the recovery package (status, section 6), the investigation
  record (section 21), `CLAUDE.md`, `PROJECT_STATUS.md`.
- Source fingerprint `fc9d52154231e3ce` (238 files). No native binary,
  dependency, production, native-suite case or workflow change.

### Assignment 005B.3F.4C.2 — Review 037 clarifications (same PR #25, from `ba15d43`)

Grok Review 037 approves the 4C.1 documentation and recovery design; the
Architect accepts the direction with two clarifications. Base `fc4cd60`
and head `ba15d43` verified (no drift). Documentation only; fingerprint
unchanged `eb87528b14a1811e`.

Added:
- `docs/reviews/M0B-prep/005B.3F.4C-review-037-record.md`.
- Investigation record section 15.4 (A-037-02: W24 credited per claim;
  the `after-go` creation observation only with target present, R2,
  refusal, no created record and settlement; absent / R1 is a different
  observation; A only when observed; unobserved claims to Architect
  disposition) and section 20 (A-037-01: report-generation sanitization
  versus W19's independent scan versus coverage completeness; expected
  reports reconciled against W19 coverage before complete sanitization
  evidence is credited).

Changed:
- F-3F4C-10 corrected (history kept): Run 2's reports passed
  generation-time sanitization; only W19's scan was skipped.
- Sections 15.3 and 17 (stage E and W24 rows), Review 036 record note,
  PROJECT_STATUS.md, ROADMAP.md, review index.

### Assignment 005B.3F.4C.1 — Review 036 documentation corrections (same PR #25, from `f1e54a3`)

Grok Review 036 received and reconciled by the Architect (full Grok text
not supplied to Claude). Base `main` `fc4cd60` and reviewed head
`f1e54a3` verified unchanged (no drift). Documentation only; source
fingerprint unchanged `eb87528b14a1811e` (227 files).

Added:
- `docs/reviews/M0B-prep/005B.3F.4C-review-036-record.md`: the
  Architect's reconciliation and its dispositions.
- Investigation record sections 12 to 19: Review 036 reconciliation;
  W10/W11 coverage with observed error 5, inferred `SYNCHRONIZE` cause
  and hypothetical removal kept apart (W10 Run 2 read-back preserved, no
  removal credited, nothing transferred to W11); cloud-only structural
  cleanability precondition design (4C-3; not implemented, not Windows
  verification); A-036-07 W24 assessment (no proportionate alternative
  without a new binary, protocol or infrastructure) and P-b in full;
  E1 case list and dependency comparison classes; minimum remaining
  evidence matrix with inventory discrepancies; 4C-7 deferred; new
  findings F-3F4C-9 (no helper process ID or creation time persisted)
  and F-3F4C-10 (W19 skipped after a W18 failure).

Changed:
- Recovery decision package, revision 2 (F-4C-1 / A-036-06): evidence
  availability table by source class; R1-1 requires only recorded
  evidence; old R1-10 timing comparison and R1-11 historical process
  query removed (no process-name search substituted); continuity since
  registration distinguished from creation provenance; empty DACL
  distinguished from empty directory; removal methods conceptual only, no
  command examples, no assumed outcome, no automatic escalation; six
  authorization steps RC-1 to RC-6, all open.
- Investigation record section 4.4: the `cmd /c rmdir` example replaced
  by conceptual wording.
- PROJECT_STATUS.md, ROADMAP.md, CLAUDE.md, review index: 4C.1 status,
  RC-1 to RC-6, Architect positions recorded as recommendations, not
  approvals.

### Assignment 005B.3F.4C — Native Stage D Run 2: W10 investigation, recovery planning and test architecture options (new PR from `fc4cd60`)

Recorded: PR #24 merged by Eric (2026-12-21 02:15 UTC, `fc4cd60`;
fingerprint `eb87528b14a1811e`); A-035-01 resolved. Windows CI Run 4
(`50713208814`, `fc4cd60`): 1,368 tests, 1,343 passed, 0 failed, 25
skipped; accepted by the Architect. Native Stage D Run 2 on
`eb87528b14a1811e` (Architect-supplied; local logs not inspected by
Claude): A, B, C1 (1,343/0/25), stage E baseline, stage C and post-C
stage E PASS; stage D `D-20261221T025838Z` exit 3 (W02, W03, W04, W06,
W07, W09, W10 passed; 12 not run); W10's empty-DACL helper result
`created-unverifiable` (win32 5), cleanup refused `w10e`, base and run
container left; stage E `E-20261221T025904Z` exit 1 (W18: one blocking
run container). D-7 and D-8 for `eb87528b14a1811e` consumed.

Added (documents only):
- `docs/milestones/005B.3F.4C-stage-d-run-2-w10-investigation.md`:
  A-036-01 trace of the helper's creation and reopen (the empty DACL
  leaves the owner only `READ_CONTROL` and `WRITE_DAC`; the reopen asks
  for `SYNCHRONIZE`, which MS-FSA's access algorithm never supplies from
  the parent; observed versus inferred kept apart); the cleanup conflict
  (Node's `rmdir` most probably needs `SYNCHRONIZE` too); A-036-02 options
  (creation handle through `NtCreateFile`, alternative fixtures,
  simulation-only, cleanability precondition); A-036-03 audit of the 12
  unexecuted cases (S3-W11 `no-user-entry` has the same conflict; W12,
  W14 and W24 preserve folders by design, so every complete stage D
  needs a recovery); A-036-05 evidence carry-forward and minimum retest
  scope; findings F-3F4C-1 to F-3F4C-8; decisions 4C-1 to 4C-7.
- `docs/milestones/005B.3F.4C-fixture-recovery-decision-package.md`
  (A-036-04): evidence assessment for the retained container, base and
  `w10e`; read-only investigation design R1; removal options RM-0 to
  RM-3 for decision only; decisions RC-1 to RC-4. No executable
  procedure.
- `docs/reviews/M0B-prep/005B.3F.4C-native-stage-d-run-2-evidence-record.md`.

Changed: PROJECT_STATUS.md, ROADMAP.md, CLAUDE.md (D-7/D-8 consumed;
restrictive descriptor caution), the S3 owner decision package (the
`eb87528b14a1811e` texts marked consumed), the M0B-prep review index.
No source, test, binary, pin, workflow, permission or fixture change;
fingerprint unchanged. No Windows execution, dispatch or provider
command.

### Assignment 005B.3F.4B.1 — Native Run 3 C1 portability correction (new PR from `39345a3`)

Recorded: PR #23 merged by Eric (2026-12-21, `39345a3`; fingerprint
`05a3474058616d5a`). Native Run 3 on that fingerprint (Eric's
non-elevated PC; Architect-supplied, local logs not inspected by Claude):
stages A and B and the design R preflight PASS; C1 FAIL, exit 1 (S3 874
total, 866 passed, 1 failed, 7 skipped; other suites passed); inventory
unchanged; stages C and D not run. Records:
`docs/milestones/005B.3F.4B.1-native-run-3-c1-portability-correction.md`,
`docs/reviews/M0B-prep/005B.3F.4B-native-run-3-evidence-record.md`.

Fixed (tests only):
- A-035-01: s39 recorded probe-parse call sites with `path.relative`
  (host separators) and compared them with '/' literals, so both positive
  membership checks failed on Windows and the negative check could not
  fail there. Sites, the native-suite filter and the `probe-entry.ts`
  selection now use the existing `toRepoPath` ('/' form); recorded sites
  must contain no backslash and the native filter must find
  `probe-entry.ts`. Every existing assertion kept.

Added: s39 regression under `path.win32` and `path.posix` semantics that
also asserts the pre-fix expression's failure under Windows semantics
(s39 16 tests). CLAUDE.md rule: repository-relative paths in
source-inspection tests go through `toRepoPath` before comparison with
'/' literals (recurrence of A-028-04).

Changed: native guide identities, commands, C1 expectation (S3 875) and
history for fingerprint `eb87528b14a1811e`; D-7 and D-8 texts for
`05a3474058616d5a` marked lapsed (never given) and re-issued for the new
fingerprint (not approved); PROJECT_STATUS (also records PR #23 merged),
ROADMAP, CLAUDE.md, review index.

Tests (Node 24.24.0): typecheck clean; M0A 196/196; readiness
320/314/0/6; S3 894/894; CI 14/14; `test:all` exit 0; both
`build.sh --check` byte-identical. Source fingerprint `eb87528b14a1811e`
(227 files). No production, helper, launcher, pin, workflow or permission
change; no Windows execution.

### Assignment 005B.3F.4A — Native Windows Stage D Run 1 investigation and correction (new PR from `f30ba91`)

Recorded: PR #22 merged by Eric (2026-12-21 00:38 UTC, `f30ba91`;
fingerprint unchanged `49b827fffc38c161`). Native run on that
fingerprint (Eric's non-elevated PC; Architect-supplied, local logs not
inspected by Claude): stages A, B, C1 (1,327 passed, 0 failed, 25
skipped), stage E baseline and stage C (`C-20261221T011230Z`) PASS;
stage D (`D-20261221T011855Z`) exit 1 with S3-W02 FAIL and 18 rows not
run; stage E PASS. D-7 and D-8 consumed. Records:
`docs/milestones/005B.3F.4A-stage-d-run-1-investigation.md`,
`docs/reviews/M0B-prep/005B.3F.4A-native-run-evidence-record.md`.

Fixed (test side only; `src/`, helpers, launcher and pins unchanged):
- A-034-01: the native suite's probe adapter (`runProbe`) parsed probe
  output without the file access-list expectations, so a requested file
  list (S3-W02, S3-W09) was refused and contract C read UNCERTAIN. New
  `test/native-s3/support/probe-entry.ts` (`probeExpectations`,
  `parseNativeProbeSection`, `readProbeEntry`); `runProbe` passes both
  arrays (runner injectable for cloud tests). R30's probe helper passes
  both arrays too (latent).
- F-3F4A-1: W02 and W09 judged a file with the contract C folder rule
  (OICI required), which a file's inherited entries can never meet. New
  exact test-only file rule `test/native-s3/support/file-inheritance.ts`
  (three inherited `FA` entries with flags exactly `ID`, current user,
  SYSTEM, Administrators; owner current user; not protected; no explicit
  entry). Architect decision requested.
- W02/W09 diagnostics: the probe status of each list is noted first
  (`acl-read`, `entry-malformed`, `entry-error (<code>)`, …) and a missing
  list fails as a probe result problem, not as an inheritance finding;
  findings and entry shapes by principal class only.
- F-3F4A-2 (W30): the helper's documented `not-authorized` answer to
  input closed without go is read and classified (`parseNotAuthorizedLine`)
  instead of being left unread and reported as `unexpected-output`; no new
  pass condition.

Added: `test/s3/s39-review-034.test.ts` (15 tests; 3 fail on the pre-fix
logic). Native suite 0.5.2 (schema 5, label `005B.3F.4A`).

Changed: native guide identities and commands for fingerprint
`05a3474058616d5a`, retest sequence, Run 1 history; D-7 and D-8 re-issued
for the new fingerprint (not approved); PROJECT_STATUS, ROADMAP,
CLAUDE.md.

Tests (Node 24.24.0): typecheck clean; M0A 196/196; readiness
320/314/0/6; S3 893/893; CI 14/14; `test:all` exit 0; both
`build.sh --check` byte-identical. Source fingerprint `05a3474058616d5a`
(227 files).

### Assignment 005B.3F.3I — Windows CI acceptance and native verification preparation (documentation only, new PR from `5e54089`)

Recorded: PR #21 merged by Eric (2026-12-20 23:59 UTC, `5e54089`) and
accepted. Windows CI Run 3 (`50698194444`, job `156440765519`, revision
`5e54089`; GitHub-hosted, elevated) inspected directly: M0A 161/148/0/13,
readiness 318/313/0/5, S3 859/852/0/7, CI 14/14 (1,327 passed, 0
failed, 25 skipped), postconditions held; R30 resolved the `LA` alias
with a consistent numeric view. A-032-02 and A-033-01 to A-033-03
resolved within their scope; the Windows offline CI regression baseline
technically accepted by the Architect. Record:
`docs/milestones/005B.3F.3I-ci-acceptance-and-native-preparation.md`.

Changed:
- `docs/milestones/005B.3E-S3.4-windows-verification-guide.md` rewritten
  as the one authoritative native procedure (Windows PowerShell 5.1,
  `npm.cmd`, working-directory check, output folder, evidence locations,
  expected results, exit codes, STOP points; steps 0 to 9 from download
  to stage E); history kept in its Appendix B. Corrected: stage C sets
  the private descriptor at creation under design R (it was described
  as "no permission setting").
- Owner decision package: D-7 and D-8 / E-2 (ii) re-issued copy-ready,
  bound to fingerprint `49b827fffc38c161` (224 files), test-variant
  helper `7c2778fb…`, production helper `9cf14bee…` and launcher
  `85abf9ff…`, accounting for the 20 acknowledged `%TEMP%` names;
  **not approved**. Earlier drafts marked superseded.
- Correction notes (F-3F3I-1) in the 005B.3E implementation record and
  the 005B.3A acceptance matrix; Run 3 added to the Windows CI evidence
  record; PROJECT_STATUS, ROADMAP and CLAUDE.md updated.

Findings: F-3F3I-1 to F-3F3I-12 (stage C evidence class, legacy tier and
`%TEMP%` wording in the native suite, C1 authorization, first native run
of the test-variant helper and of the A-033-01 read path on Eric's PC).

No source, test, dependency or workflow change; fingerprint unchanged.
No suite run, workflow dispatch, Windows execution, provider command,
permission change or fixture action.

### Assignment 005B.3F.3H.1 — Review 033 corrections (PR #21, from `5f405c8`)

Recorded: Grok Review 033 approved (no material findings; R30 kept
unresolved pending Windows evidence); it did not review these
corrections. Record: `docs/reviews/M0B-prep/005B.3F.3H-review-033-record.md`.

Fixed:
- A-033-02: the descriptor cross-check compares the whole ACE flag byte
  exactly, by entry type (SA 0x40 and FA 0x80 only on audit and alarm
  types; TP, CR, SA/FA on access types and repeated tokens make the
  descriptor inconsistent). Previously only inheritance flags were exact.
- A-033-03: numeric SIDs of the probe's view (owner, group, entries) are
  validated at the view reader and in the resolver: revision 1, decimal
  authority, 1 to 15 sub-authorities, canonical decimal, each value at
  most 4294967295 (defensive; no trust decision was reachable).
- Readiness tool 0.4.4, assignment 005B.3F.3H.1. Probe script and
  `sddl.ts` unchanged.

Tests: new R36 (5; 4 fail on `5f405c8`); R35 synthetic machine SID made
valid (it was out of range). Cloud: M0A 196/196, readiness 320/314/0/6,
S3 878/878, CI 14/14, `test:all` exit 0, both rebuild checks identical;
fingerprint `49b827fffc38c161` (224 files).

### Assignment 005B.3F.3H — Windows CI Run 2: evidence and the R30 numeric SID correction (new PR from `9d5b95f`)

Recorded: PR #20 merged by Eric (2026-12-20, `9d5b95f`); 005B.3F.3G
accepted. Windows CI Run 2 (run `50692216350`, GitHub-hosted, elevated,
revision `9d5b95f`): M0A 161/148/0/13, readiness 304/298/1/5, S3
859/852/0/7, CI 14/14, postconditions passed. A-032-01, A-032-03 and
A-032-04 resolved; A-032-02 cause confirmed (R30: alias `LA` in allow
entry 3 of 3; elevated RID-500 token user) and still open pending hosted
evidence of the correction. Records:
`docs/milestones/005B.3F.3H-windows-ci-run-2-correction.md`,
`docs/reviews/M0B-prep/005B.3F.3H-windows-ci-evidence-record.md`.

Fixed (A-033-01):
- The readiness probe's access-list read now reports, from the same
  `Get-Acl` object, the SDDL text and the descriptor's numeric view
  (`RawSecurityDescriptor` of its binary form: control flags, owner,
  group, every DACL entry with type, flags, mask and numeric SID; no
  translation, lookup or dropped entry); failure leaves neither part
  (`acl-unavailable`). JSON depth 10.
- New `src/readiness/sddl-resolution.ts`: relative aliases (LA, LG, DA,
  DU, DG, DC, DD, CA, SA, EA, PA, RO, CN, AP, KA, EK; RIDs from
  `winnt.h`) are replaced only by the numeric SID at the same position
  with that RID; the whole parsed descriptor is cross-checked against
  the view; any disagreement or incomplete view makes the probe entry
  malformed (UNCERTAIN); text the strict parser refuses is kept
  unchanged. `src/readiness/sddl.ts` byte-identical.
- Readiness tool 0.4.3, assignment 005B.3F.3H, schema 4 unchanged.

Tests: new R35 (9 tests) and `test/readiness/descriptor-view.ts`; R29
wire fixtures carry the view; R30 prints one more sanitized line, its
assertions unchanged; R28 and s07 version pins. Cloud (Node 24.24.0):
M0A 196/196, readiness 315/309/0/6, S3 878/878, CI 14/14, `test:all`
exit 0, both `build.sh --check` byte-identical; source fingerprint
`96ca91d79ff9c4fd` (223 files).

Not changed: the workflow, the native helper, the launcher, binaries,
permissions. No workflow dispatch or re-run, no Windows execution, no
provider command.

### Assignment 005B.3F.3G — Windows CI Run 1: investigation and corrections (new PR from `6fc51e2`)

Recorded: PR #19 merged by Eric (2026-12-20, `6fc51e2`); the manual
Windows offline regression workflow is accepted. Windows CI Run 1 (run
`50680241630`, GitHub-hosted, elevated): infrastructure, preflight,
install, typecheck and postconditions passed; readiness 5 and S3 2
failures (six assertions plus the R12 parent). Record:
`docs/milestones/005B.3F.3G-windows-ci-run-1-investigation.md`.

Fixed:
- A-032-01: the readiness JSON report no longer writes a candidate's
  real-path de-duplication key (`canonical`), which escaped root
  tokenization when the real path differs from its environment form
  (8.3 short name or link); readiness tool 0.4.2, assignment 005B.3F.3G,
  schema 4. Regressions R34 (injected hosted-runner observation and an
  end-to-end link alias; both fail before the fix).
- A-032-03: S3-L40 (s23) and the `s15` path-budget check inspect source
  text with LF line endings (`test/s3/support/source-text.ts`), so a
  CRLF checkout reads the same; every prohibited-operation assertion
  unchanged.
- A-032-04: T-12 (s30) hashes the pinned production modules with CRLF
  normalized to LF (the source fingerprint's convention); pins
  unchanged; binary files are refused by the helper. Regressions s38.

Added (diagnostic instrumentation, awaiting a hosted run):
- A-032-02: `test/readiness/sddl-diagnostic.ts`; R30 RW-W10 prints the
  sanitized rejection category, principal tokens, elevation and a
  RID-500 yes/no; the assertion is unchanged and still fails on a
  rejection. R34 prints whether the temporary folder has an 8.3
  component and whether its real path differs (yes/no only).

Unchanged: the workflow, the strict SDDL parser and every permission
contract, all binaries (both `build.sh --check` byte-identical). Source
fingerprint `2db040ce22eabdef` (220 files).

### Assignment 005B.3F.3E.1 — Windows CI, Architect Review 031 corrections (same PR #19)

Recorded: Grok Review 031 (approved; no material findings; its numbered
disposition table did not match the F-3F3E subjects; did not review these
corrections), Eric's decision A-031-01 (repository public during
development, private on completion) and the Architect's dispositions of
F-3F3E-1 to F-3F3E-9 (`docs/reviews/M0B-prep/005B.3F.3E-review-031-record.md`).

Changed:
- A-031-02: `run-name` is `Windows offline regression ${{ github.sha }}`;
  the manual input no longer appears in run metadata. The policy enforces
  the exact workflow, job and run names, refuses input references and
  other expressions in the run name, and accepts `${{ }}` only at the job
  and postcondition conditions, step `env` values and checkout `ref`. New
  test CI-11s; the previous policy accepted every refused variant.
- A-031-03: run guide part F: six identities (reviewed head, merge
  commit, fingerprint, workflow SHA-256, dispatched and checked-out
  revisions), Git blob SHA-256 convention, comparison before a run is
  authorized. Fingerprint algorithm unchanged. Final workflow SHA-256
  `758a425cbdcce1e6da87cb88459d896c0c8af1df3039d95cbe73231876db0d74`.
- PROJECT_STATUS.md, CLAUDE.md, ROADMAP.md, the implementation record and
  the run guide record A-031-01.

Validation (cloud, Node.js 24.24.0): typecheck clean; CI 14/14; M0A
196/196/0/0; readiness 300/294/0/6; S3 872/872; `test:all` exit 0; both
`build.sh --check` byte-identical; source fingerprint `a821d09f1f6eb038`
(216 files). No workflow run.

### Assignment 005B.3F.3E — Manual Windows offline regression CI (new PR)

Recorded first: PR #18 (005B.3F.3D and 3F.3D.1) merged by Eric on
2026-12-20 (`1864187`); accepted.

Added:
- `.github/workflows/windows-offline-regression.yml`: `workflow_dispatch`
  only, required `reviewed_sha` that must equal the dispatched tip of
  `main`, job condition for Eric's account (initial actor ID and login,
  re-run login), this repository and `main`; `contents: read`; one
  `windows-2025` job, 30-minute timeout, constant repository-wide
  concurrency without cancelling a running job; `actions/checkout` v7.0.1
  and `actions/setup-node` v7.2.0 pinned by verified full SHA,
  `persist-credentials: false`, Node.js 24.24.0, no cache; sanitized
  preflight (versions, file systems, refusal if a provider program is on
  `PATH`); `npm.cmd ci --ignore-scripts --no-audit --no-fund`, `npm.cmd
  run typecheck`, `npm.cmd run test:all`; postconditions after every
  outcome that remove nothing. Not run.
- `test/ci/` and `npm run test:ci`: strict dependency-free YAML subset
  reader and static workflow policy (CI-00 to CI-10s, 13 tests, over 120
  refused mutations).
- `docs/milestones/005B.3F.3E-windows-ci-implementation.md` (record,
  findings F-3F3E-1 to F-3F3E-9) and
  `docs/milestones/005B.3F.3E-windows-ci-run-guide.md` (A-029-03 owner
  pre-execution checklist and manual run guide; prepared for future use,
  not an authorization).

Changed:
- `test:all` runs the CI static suite as a fourth suite; R21 and s24 pin
  the exact four-suite list (not relaxed); s24 also checks that `test/ci`
  never imports the native suite.
- CLAUDE.md, PROJECT_STATUS.md, ROADMAP.md, the Review 029 record and the
  review index updated; status records no longer say 005B.3F.3D.1 is in
  review; repository visibility observed public (F-3F3E-1).

Validation (cloud, Node.js 24.24.0): typecheck clean; M0A 196/196/0/0;
readiness 300/294/0/6; S3 872/872/0/0; CI 13/13/0/0; `test:all` exit 0;
both `build.sh --check` byte-identical; source fingerprint
`25c039ca2d14130c` (216 files; `.github/` not covered). No workflow run,
no billing or setting change, no provider, native suite, production or
binary change.

### Assignment 005B.3F.3D.1 — Legacy classification, Architect Review 030 corrections (same PR #18)

Recorded: Grok Review 030 (approved; no material findings; did not
review these corrections) and the Architect findings A-030-01 and
A-030-02, both confirmed on `ec4d8b1`
(`docs/reviews/M0B-prep/005B.3F.3D-review-030-record.md`).

Changed:
- A-030-01: `guardedInventory` decides eligibility and separation before
  any listing: `lexicallyProhibited` before any operation (`%TEMP%` equal
  to Local or inside a `br-s3-` entry of Local), chain-identity
  separation before any `realpath`, then canonicalization, then the two
  listings; a refused separation is an unavailable inventory, never
  listed.
- A-030-02: `acknowledgedListProblem` / `validateAcknowledgedRecord`
  validate both acknowledged lists exactly (strings, frozen names, no
  duplicates or case-fold duplicates, equal membership); used by stage C
  evidence and the run reconciliation.
- Native suite tool 0.5.1 (schema 5 unchanged).

Added: `test/s3/s37-review-030.test.ts` (10 tests; before/after evidence
in the implementation record, section 14). s36 adjusted to the
unavailable-on-refusal behaviour.

### Assignment 005B.3F.3D — Legacy regression fixture classification (cloud implementation, new PR)

Recorded: PR #17 (005B.3F.3C proposals) merged by Eric on 2026-12-20
(merge commit `907f213`); Grok Review 029 (approved: documentation
merge, classification implementation, manual CI implementation; direct
inspection of the two planning documents only); Architect refinements
A-029-01 to A-029-03; Eric's approval of Group A (O-L1 to O-L6) and
Group B (manual Windows CI, separate assignment, not implemented).

Added:
- `test/native-s3/support/legacy-names.ts`: pure name classification;
  the frozen list of the 20 names from `E-20261220T113732Z`; regression
  grammar `^br-s3-s2[01]-[A-Za-z0-9]{6}$`; classes
  `ACKNOWLEDGED_HISTORICAL_REGRESSION` (legacy `%TEMP%` only, exact,
  case-sensitive, name only, never touched), `LOCATION_NOT_SEPARATED`,
  `AMBIGUOUS_CASE_VARIANT`, `UNEXPECTED_REGRESSION_FORMAT`,
  `POSSIBLE_NATIVE_OR_UNKNOWN`, `FIXTURE_CONTAINER_OR_UNKNOWN`;
  A-029-01 location separation from already-established facts; O-L3
  before/after reconciliation.
- `test/s3/s36-legacy-classification.test.ts` (17 tests: L-01 to L-14
  and the assignment's additional checks).
- `docs/milestones/005B.3F.3D-legacy-fixture-classification-implementation.md`,
  `docs/reviews/M0B-prep/005B.3F.3C-review-029-record.md`.

Changed:
- Native suite inventory: case-insensitive candidate selection
  (F-3F3C-1); `names` keeps only blocking names; acknowledged names
  reported separately; stage C/D precondition and stage E S3-W18 count
  blocking names only and name their classes; an acknowledged name
  appearing or disappearing during a run is a reconciliation problem
  (exit 3). Report schema 5, tool 0.5.0; stage C evidence accepts
  acknowledged names only as an unchanged subset of the frozen set.
- Guide, status, roadmap, the 005B.3F.3C proposals and the legacy
  recovery design updated (the 20 entries stay untouched, O-L6).
- s27, s28, s31, s33 adjusted in shape only.

Unchanged: `src/`, both native binaries (`build.sh --check`
byte-identical), readiness, contract J, gates G9/G10, design R creation
checks. No native or Windows execution, no workflow, no billing change.

### Assignment 005B.3F.3C — Legacy fixture classification and Windows regression readiness (documentation only, new PR)

Recorded: PR #16 (005B.3F.3A and 005B.3F.3B) merged by Eric on
2026-12-20 (merge commit `93de957`, head `7e3e0e0`, fingerprint
`350ec0929c2e61c0`) as the accepted cloud regression correction baseline.

Added (proposals only; nothing implemented, installed, run or authorized):
- `docs/milestones/005B.3F.3C-legacy-fixture-classification-proposal.md`:
  every historical creator of a top-level `br-s3-*` name on `main`
  (native 005B.3E bases and design R containers: 30 characters; s20/s21
  `mkdtemp`: 16 characters, libuv's 62-character alphabet); options A to
  E compared; ownership shown to be irrelevant while Boardroom never acts
  on the entries; recommended exact, case-sensitive, name-only
  acknowledgement of the 20 recorded names, each also matching
  `^br-s3-s2[01]-[A-Za-z0-9]{6}$`, for the legacy `%TEMP%` listing only;
  everything else, including new regression-format names, case variants
  and all of `%LOCALAPPDATA%`, still blocks; decision table, failure
  cases, invariants, implementation outline, acceptance matrix L-01 to
  L-15, findings F-3F3C-1 to F-3F3C-3, owner decisions O-L1 to O-L6.
- `docs/milestones/005B.3F.3C-windows-regression-ci-feasibility.md`:
  verified GitHub facts with sources (standard `windows-2025` runner,
  administrator with UAC disabled, USD 0.010 per Windows minute,
  included compute, budgets, `workflow_dispatch` on the default branch),
  audit of `test:all` and every npm script for a hosted runner, runner
  differences, a manual-only, `contents: read`, SHA-pinned example
  workflow inside the document, evidence boundary, billing estimate
  (about 10 to 15 minutes, USD 0.10 to 0.15 per run), acceptance checks
  CI-01 to CI-10, owner decisions O-C1 to O-C6, and the separate
  temporary-fixture maintenance item.

Changed: `PROJECT_STATUS.md`, `ROADMAP.md`, `CLAUDE.md` (one line),
`docs/milestones/005B.3F.3A-legacy-temp-fixture-recovery.md` (pointer to
the new proposal), `docs/reviews/M0B-prep/README.md`,
`docs/reviews/M0B-prep/005B.3F.3A-review-028-record.md` (merge recorded).
No source, test, workflow, dependency, binary, setting or permission
change; the source fingerprint is unchanged.

### Assignment 005B.3F.3B — Regression fixture ownership, cleanup and recovery corrections (PR #16, cloud only)

#### Recorded
- [Review 028 record](docs/reviews/M0B-prep/005B.3F.3A-review-028-record.md):
  Grok approved the 005B.3F.3A implementation, cleanup design and phase 1
  recovery proposal (summary; directly inspected `owned-tree.ts`,
  `sim-namespace.ts`, `gate.ts`, the investigation record and the recovery
  proposal). The Architect's separate findings A-028-06 to A-028-08 were
  each confirmed by Claude and demonstrated against `c63971a`.

#### Fixed (cloud test support and tests only)
- A-028-06: `OwnedTree` establishes the chain from the file-system root to
  every object's parent (lstat kind and identity, then realpath) before any
  inspection, mutation or removal; the simulated namespace establishes the
  world's root before every host access; unknown types and redirecting
  folders are never entered or removed.
- A-028-07: only exclusive creation (bound to the created object by its
  descriptor or an immediate lstat) or a creator's own reported identity
  registers an object; writes and appends need a registered object whose
  identity is checked on the descriptor before any change; renames keep
  identity continuity; identity reuse drops stale registrations; simulated
  link targets stay inside their own world.
- Teardown in `finally` no longer throws (`settle()`, `removeTemp`); problems
  fail the file afterwards, never replacing the original failure.
- Integration-world listing-based teardown withdrawn (F-3F3B-1).

#### Changed
- A-028-08: the legacy `%TEMP%` recovery document's executable script is
  withdrawn and replaced with phase 1 requirements, an assessment that
  PowerShell 5.1 cannot meet them dependably, alternatives P1-A to P1-C,
  a conceptual phase 2, explicit permission to leave the folders untouched,
  and an exact historical-inventory classification proposal (not
  implemented).
- Windows guide: stage C is expected to refuse (exit 5) while the 20 legacy
  entries exist (F-3F3B-3).

#### Added
- `test/s3/s35-fixture-ownership-provenance.test.ts` (17 tests, operation
  traces). S3 845/845; fingerprint `350ec0929c2e61c0` (210 files).

### Assignment 005B.3F.3A — Native Windows Regression Run 1: investigation and corrections (new PR, cloud only)

#### Recorded
- PR #15 (005B.3F.2, 005B.3F.2A) merged by Eric on 2026-12-20 (`a5e745c`).
- Native Windows Regression Run 1 on fingerprint `067ee1787ab90270`
  (Architect-supplied evidence; Claude did not inspect raw Windows logs):
  stage A `A-20261220T113217Z` PASS, stage B `B-20261220T113258Z` PASS,
  C1 `test:all` FAILED (S3 794/645/142 failed/7 skipped; M0A and
  readiness passed), C2 (native stage C) not executed, and an unexpected
  stage E report `E-20261220T113732Z` produced by the s24 test (S3-W18
  FAIL, 20 legacy `%TEMP%` test fixtures). D-7 for that fingerprint does
  not transfer.
- [Investigation and correction record](docs/milestones/005B.3F.3A-regression-run-1-investigation.md):
  every per-file failure count reproduced exactly in the cloud; 142 vs 128
  explained (Node counts parents that fail only through subtests);
  findings F-3F3A-1 to F-3F3A-6.
- [Legacy `%TEMP%` fixture recovery proposal](docs/milestones/005B.3F.3A-legacy-temp-fixture-recovery.md)
  (review only; phase 1 read-only inventory; nothing authorized).

#### Fixed (test side only; no production code, binary or helper change)
- A-028-01: simulation tests use a host-independent POSIX namespace
  (`test/s3/support/sim-namespace.ts`, `/br-sim`, with virtual `/` and
  `/br-sim` and leak refusal) backed by a proven-ownership tree; every
  security assertion kept.
- A-028-02: s13 termination test is platform-aware (Windows `kill()`
  terminates; POSIX keeps the ignored-SIGTERM case) and gains a
  deterministic injected-observation test; elapsed time still never
  establishes termination.
- A-028-03: the native gate refuses every stage (A to E) unless npm's
  `native:s3` lifecycle event and its exact script line are present;
  missing evidence never authorizes; `--list` stays available. Native
  suite version 0.4.2.
- A-028-04: s32 normalizes repository paths from recursive listings
  (both separator styles tested).
- A-028-05: s20 and s21 fixtures (now `br-s3t-` prefix) and the
  integration worlds are removed after the tests through proven-ownership
  teardown (recorded identity, deepest first, non-recursive, never
  listing, never following links).

#### Added
- `test/s3/s34-host-independence.test.ts` (12 tests), `test/s3/support/owned-tree.ts`,
  `sim-namespace.ts`, `repo-paths.ts`; Windows guide section "Second
  native run" with stop gates. S3 828/828; fingerprint `57af5defb533cd5f`.

### Assignment 005B.3F.2A — Design R, Architect Review 027 corrections (PR #15, cloud only)

#### Recorded
- Grok Review 027 (summary): implementation merge APPROVE; fresh read-only
  stages A and B APPROVE; stage C conditional on D-7; stage D conditional
  on D-8 and a clean stage C; no material findings. Direct inspection of
  the design R plan, `container.ts`, the `helper.c` design R restrictions,
  `cleanup.ts` and the implementation record; the rest by reference. Not a
  merge or native-run authorization.
- Architect findings A-027-01 to A-027-04, each verified against
  `42d8437` before correction; Architect dispositions of F-3F2-1 to
  F-3F2-9 ([Review 027 record](docs/reviews/M0B-prep/005B.3F.2-review-027-record.md)).

#### Fixed
- A-027-01: parent-first inspection (`establishChains`: one probe run,
  then lstat root to leaf; `realpath` and listings only after the
  component passed) in `verifyLocalParent`, creation (`observeTarget`:
  the target is inspected only beneath a re-established parent),
  `cleanupContainer` and the `cleanupBase` boundary.
- A-027-02: guarded, read-only inventory (`guardedInventory`,
  `localFixtureInventory(ports, priorLocal)`; the unguarded
  `fixtureInventory` removed) and container listing
  (`listOwnContainer(c, ports, cleanup)`: never after a boundary failure);
  counting needs no G9; unavailable stays unavailable.
- A-027-03: `validatePrivateCreation` (shared `readyContradiction`,
  `createdContradiction`, `ancestorsEqual`, clean exchange, exit 0)
  before a container or case base counts as created; `PrivateCreation`
  is now the raw exchange.
- A-027-04: `settleLedger`, `processesUnsettled`, `finishContainer`:
  every case ledger is unsettled until positively settled; the container
  removal waits for every run-level and case-level process.

#### Added
- `test/s3/s33-review-027.test.ts` (53 tests); simulation ports emulate
  the probe tree and record results; `parentFirstViolations` trace check;
  `fakeWinInventory`. S3 suite 760 → 813. Native suite tool 0.4.1
  (schema 4 unchanged). Source fingerprint `067ee1787ab90270` (205 files).
  No binary changed (both `build.sh --check` byte-identical).

### Assignment 005B.3F.2 — S3 native fixture relocation, design R implementation (new PR, cloud only)

#### Recorded
- PR #14 (005B.3F.1, 005B.3F.1A) merged by Eric on 2026-12-20
  (`05f637c`). Eric approved **D-2 (design R)** for cloud implementation
  only; D-3, D-7, D-8 (E-2 (ii)), E-1 and E-2 (i) stay undecided.

#### Added
- `test/native-s3/support/container.ts`: design R run container
  `%LOCALAPPDATA%\br-s3-<24>` and private case bases `b-<24>`; Local from
  two agreeing sources; real-chain verification (both detections, owner
  set, G9, G10, token); intent-first, helper-result registration;
  identity re-observation; container removed last and only when empty;
  layout budget (`layoutLengths`, Local up to 33 units).
- `support/g10.ts` (fixture-only G10: no foreign creation right on
  Local), `support/descriptor-guard.ts` (stage C private only; D the
  E-2 (ii) variants; A, B, E nothing).
- Gate option `--stage-c-private-creation-approved=<fp>:<helper prefix>`
  (stage C only), test-variant pin check for C and D, recorded in
  `gate.json`; stage D's stage C evidence must carry it.
- Two-level inventory reconciliation (container and case base), run-level
  left items and run problems; report schema 4 / tool 0.4.0.
- Stage B read-only design R preflight; stage E inventory of
  `%LOCALAPPDATA%\br-s3-*` plus legacy `%TEMP%\br-s3-*`.
- Tests: `test/s3/s30` (7), `s31` (11), `s32` (4); s15 path budget; s27
  stale stage C evidence (T-11). S3 suite 729 → 760.
- [Implementation record](docs/milestones/005B.3F.2-fixture-relocation-implementation-record.md),
  D-7 and D-8 drafts in the S3 owner decision package.

#### Changed
- Test-variant helper (test-only code): exactly three design R target
  shapes, Local from `SHGetFolderPathW` agreeing with `LOCALAPPDATA`,
  private-only container and base, null DACL refused in every shape and
  removed from the descriptor builder; links shell32. Rebuilt: 19,968
  bytes, `7c2778fb…f9f4a3`; pin updated. **Production helper and
  launcher byte-identical.**
- `src/workroot/helper-native.ts` (test-only paths): `TestVariantOptions`
  has no root field; `fixtureTargetOk` replaced by
  `fixtureTargetShape`/`fixtureDescriptorOk`; the child gets
  `LOCALAPPDATA` instead of `TMP`/`TEMP`.
- Native runner and cases: no `%TEMP%` fixtures (`verifyTemp` and
  `createFixtureBase` refuse on Windows); fixed leaf names shortened
  (`w06m`, `w07j`, …) for the 100-unit limit.
- Guide (fresh stages A and B required on the new fingerprint, stage C
  command, `%LOCALAPPDATA%` manual removal), matrix section 3.3, Review
  026 record, CLAUDE.md, PROJECT_STATUS.md, ROADMAP.md.

#### Not changed
- Production contract J, G9, journal location, readiness, the production
  helper, the launcher, `MAX_WORK_ROOT_LENGTH` and `HP_MAX_PATH` (100).
  No Windows program executed. Fingerprint `876e91db2bf5de39` (204 files).

### Assignment 005B.3F.1A — Windows compatibility: Architect Review 026 corrections (PR #14, documentation only)

#### Recorded
- Architect disposition (planning only): Option E preferred; accepted in
  principle the integrity/confidentiality separation, strict privacy for
  Boardroom-owned state, journals and homes, the existing trusted-owner
  set, G10 beside G9, fixture relocation out of `%TEMP%`, and deferring
  per-attempt `TEMP`/`TMP` to S5. Eric approved none of D-2, D-3,
  E-2 (ii), E-2 (i), a work-root location or any native execution.
- Architect's direct inspection of stage B report `B-20261220T041451Z`:
  `C:\Users` owner SYSTEM, G9 PASS; profile foreign `0x1200a9` and
  capability `0x100020`; `AppData` foreign `0x1200a9` `[OICI]`; `Local`
  foreign `0x1200a9` `[OICIID]`, no foreign creation or replacement
  rights; `%TEMP%` three foreign `0x1301ff` `[OICI]` and one `0x1200a9`
  `[OICIID]`. F-2, F-3, F-3b answered; G10 appears satisfied by the
  snapshot (no G10 implementation run).
- Grok Review 026 (summary; direct inspection of investigation,
  amendments and options only): documentation merge, Option E, fixture
  relocation (subject to authorization) and production contract J
  amendment APPROVE; no further diagnostics; native execution
  conditional. F-3F-1 and F-3F-2 dispositioned.

#### Added
- `docs/milestones/005B.3F.1A-fixture-relocation-and-authorization-plan.md`:
  container provenance terms and rules, designs P/R/B compared (design R,
  per-run private `%LOCALAPPDATA%\br-s3-<random>`, recommended); stage C
  and stage D authorization scopes, future gate changes and draft owner
  wording (A-026-01); contract J on relocated fixtures without any
  production change (A-026-03); revised sequence (005B.3F.2 fixtures only;
  later production contract J assignment); regressions T-01 to T-14.
- `docs/reviews/M0B-prep/005B.3F-review-026-record.md`: both reviews,
  dispositions, disagreements, correction traceability.

#### Changed
- Investigation: unconditional "stage C is safe" statements and the
  exploratory-run option withdrawn (A-026-04); stage B entry detail
  E13 to E18; sequence and decisions revised (D-4 settled, D-5 not
  needed, new D-7 and D-8).
- Amendments: AM-3 fixed container withdrawn in favour of design R;
  AM-1 scoped to production only; G10 evidence noted.
- Options: Option C revised; the claim that fixtures need AM-1 corrected.
- Evidence plan: deferred and conditional. Evidence record: section 1b.
- `PROJECT_STATUS.md`, `ROADMAP.md`, `docs/reviews/M0B-prep/README.md`.

#### Not changed
- No source, test, dependency, binary or permission change; source
  fingerprint `140ee8464f622fcb`; nothing run natively. ADR-005 and
  ADR-007 remain Proposed; `Boardroom-v0.2.md` untouched.

### Assignment 005B.3F.1 — Windows environment compatibility and trust-boundary investigation (documentation only)

#### Recorded
- PR #13 (005B.3E to 005B.3E.2) merged by Eric on 2026-12-20 (merge
  commit `79c62a1`): S3.4 accepted.
- S3.5 partially underway: stage A (`A-20261220T041122Z`) and stage B
  (`B-20261220T041451Z`) of `79c62a1` (fingerprint `140ee8464f622fcb`)
  passed on Eric's PC; stages C and D paused. Drive-root owner
  TrustedInstaller confirmed (A-3A-1). `%TEMP%` fails G9; the profile is
  owned by SYSTEM; profile, `AppData`, `Local` and `%TEMP%` are not
  private. The Architect's separate read-only access-list observations
  (`CodexSandboxUsers`, two unresolved identities, a capability
  principal) are recorded as a distinct source.

#### Added
- `docs/milestones/005B.3F.1-windows-environment-investigation.md`:
  root cause per area (fixture bases, stages C and D, contract J,
  contract D, G9, S4, S5, Codex compatibility), the SYSTEM-owned profile
  question, the confidentiality versus integrity split, Codex Windows
  sandbox compatibility from official OpenAI and Microsoft documentation
  and the published Codex source (labelled separately), the stage C
  decision, the recommended path and implementation sequence with
  gates, and decisions D-1 to D-6.
- `docs/milestones/005B.3F.1-options-and-decision-matrix.md`: options A
  to E with security properties, permission changes, Codex and home
  compatibility, bootstrap trust, ancestor protection, complexity,
  evidence, rollback, decisions and ADR impact; decision matrix.
- `docs/milestones/005B.3F.1-proposed-architecture-amendments.md`:
  AM-1 (contract J integrity role for the profile chain), AM-2
  (Boardroom-owned folders private at creation), AM-3 (S3 fixtures leave
  `%TEMP%`), AM-4 (creation-rights rule "G10"), AM-5 (per-attempt
  `TEMP`), AM-6 (Codex attempt folders, open). None approved; no ADR
  edited.
- `docs/milestones/005B.3F.1-read-only-evidence-plan.md`: facts F-1 to
  F-7, first from the existing stage B report, then a review-only,
  read-only PowerShell 5.1 diagnostic (block 1; optional block 2).
  **Not executed.**
- `docs/reviews/M0B-prep/005B.3F-S3.5-native-evidence-record.md`.

#### Changed
- `PROJECT_STATUS.md`, `ROADMAP.md`, `CLAUDE.md` (S3 native suite note),
  `docs/reviews/M0B-prep/README.md`: current state, S3.5 status, new
  blocker and decisions.

#### Not changed
- No source, test, dependency, binary, permission or configuration
  change; nothing run natively; no requirement of the approved
  specification changed. E-12 approved; E-2 (ii), E-2 (i), E-1
  undecided; stages C and D, S4, S5 and M0B not authorized.

### Assignment 005B.3E.2 — Final native fixture evidence and completion semantics (PR #13)

#### Recorded
- Architect accepted A-025-01 to A-025-06; native null-DACL execution stays
  excluded. Architect decision: exit code 6 is
  `CONDITIONAL_COMPLETION_REVIEW_REQUIRED` (not a clean pass, not native
  acceptance). New findings A-025-07 (final inventory reconciliation) and
  A-025-08 (W24 assertion strength). Record: Review 025 record section 5.

#### Added
- `test/native-s3/support/completion.ts`: result classes PASS, FAIL,
  BLOCKED, SKIP, HARNESS_ERROR, CONDITIONAL_COMPLETION_REVIEW_REQUIRED;
  `reconcileInventory` (registered accounting against the physical
  `%TEMP%\br-s3-*` listing before and after the run) and
  `decideCompletion` (exit codes 0 to 6; exit 6 only under every condition
  the Architect listed; any unexpected leftover, unresolved process,
  cleanup failure, mismatch or unavailable inventory overrides it).
- `test/native-s3/support/w24-evidence.ts`: S3-W24 scenario driver with
  assertions A (alive + HELPER_UNRESOLVED refusal), B (positive end, then
  a fresh disk observation and a fresh writer), C (unresolved: no cleanup,
  stage stops, no credit) and D (no `go`, no folder); termination never
  inferred from elapsed time.
- Cloud regressions: `test/s3/s28-completion-reconciliation.test.ts` (12)
  and `test/s3/s29-w24-evidence.test.ts` (13); four new stage C evidence
  refusals in s27; s24 checks the not-required rows in the listing.

#### Changed
- `tools/native-s3/run.ts`: inventory collected separately before and
  after; per-base accounting (`removed`, `left`, `unaccounted`); left items
  carry the case and exact local path (sanitized when shared); a listing
  that fails is "unavailable", never "none" (stages C and D refuse to
  start, exit 1); exit and completion from `decideCompletion`;
  `markDeclared` never declares a proven-created object.
- `support/evidence.ts`: tool 0.3.0, schema 3, assignment 005B.3E.2;
  report fields `completion`, `completionReasons`, `inventory`,
  `reconciliation`, case `assertions`; Markdown labels the conditional
  class, shows assertions and never presents an excluded assertion as
  observed.
- `support/stage-c-evidence.ts`: stage D also needs completion `PASS`, both
  inventories collected and a reconciled inventory (exit 6 never counts).
- `cases/stage-e.ts`: `fixtureInventory`; S3-W18 classifies each present
  base by the earlier run that recorded it (declared, left, unrecorded),
  never claiming it for the current run.
- `cases/stage-d-routine.ts` S3-W24 uses the driver; `support/processes.ts`
  `markUnresolved`; `support/case.ts` `ctx.assertion`; `support/native-env.ts`
  `journalHelperRecords`, `queryRecordedHelper`.
- Docs: guide (exit-code table; no removal before Architect review),
  owner decision package (E-2 (ii) text revised, **not approved**), matrix
  (counts table, W24), implementation record section 16, review record
  section 5, PROJECT_STATUS, ROADMAP, CLAUDE.md.

#### Results (Node 24.24.0, cloud)
- typecheck exit 0; M0A 196/196/0/0; readiness 300/294/0/6; S3 729/729;
  `test:all` exit 0; helper and launcher `build.sh --check` byte-identical;
  source fingerprint `140ee8464f622fcb` (198 files). No Windows program executed.

### Assignment 005B.3E.1 — Native fixture safety corrections following Architect and Grok Review 025 (PR #13)

#### Recorded
- Grok Review 025 (as relayed by Eric; full text not supplied): approves
  the general S3.4 preparation; recommends excluding null-DACL creation
  by default (F-3E-N1); no native binary executed. Architect: six
  required corrections A-025-01 to A-025-06; dispositions of F-3E-1 to
  F-3E-9. Record: `docs/reviews/M0B-prep/005B.3E-S3.4-review-record.md`.

#### Changed
- A-025-01 `test/native-s3/support/cleanup.ts`: boundary (temp chain and
  base) re-verified before any descendant; inspection root to leaf only
  beneath parents verified in the same cleanup; per-level probe requests;
  object and parent re-checked immediately before each single removal.
- A-025-02 `support/boundary.ts`: provenance (`created`, `observed`,
  `unknown`) and creation evidence for every object; only proven-created
  objects are removed; `registerHelperResult` takes the helper result;
  `adopt` takes evidence; exclusive files report the creating
  descriptor's identity first (`support/exclusive-file.ts`); journal and
  child evidence (`journalEvidenceFor`, child evidence lines); cases may
  declare helper output without evidence (`mayPreserve`; S3-W12, W14,
  W24), reported for manual removal with the new exit code 6.
- A-025-03: native null-DACL creation removed: `--without-null-dacl`
  withdrawn (now an unknown option), `testVariantLauncher` refuses
  descriptors outside `NATIVE_DESCRIPTORS`, S3-W10 creates only
  `empty-dacl` and reports the excluded assertion; inventory counts 26
  fully native and 1 partly native required rows.
- A-025-04: junction removal needs lstat, probe and link type
  (`RemovePorts.linkFacts`) to agree, with the registered target and
  identity.
- A-025-05: `support/stage-c-evidence.ts`; stage D accepts only the latest
  stage C run as a complete clean pass for the same fingerprint and
  binaries (no fallback).
- A-025-06: `support/processes.ts` process ledger; every process
  registered at its start; settled before cleanup (also after a thrown
  body); unresolved processes preserve the fixture and stop the stage
  regardless of `--keep-going` (`run.ts` `stopReason`).
- Native suite report tool 0.2.0, schema 2, assignment 005B.3E.1.
- Guide, owner decision package (E-2 (ii) text: six test descriptors,
  never a null DACL; **not approved**), matrix, implementation record
  section 15, PROJECT_STATUS, CLAUDE.md.

#### Tests
- New `test/s3/s25` (29), `s26` (16), `s27` (38); s22 to s24 updated.
  S3 700/700; M0A 196/196; readiness 300/294/0/6; `test:all` exit 0;
  both `build.sh --check` byte-identical; fingerprint `09cc0fbd40f88c0b`
  (194 files). The new tests fail on `8c23bdd` as the findings state.

#### Not changed
- No native helper, launcher or production source change; no Windows
  program executed. E-2 (ii), E-2 (i), E-1 not approved; S3.5, S4, S5 and
  M0B not authorized.

### Assignment 005B.3E — S3.4 native Windows fixture preparation and verification guide (new PR)

#### Recorded
- PR #12 (005B.3D, 005B.3D.1) merged by Eric on 2026-12-20 (merge
  `63c2ac0`): S3.3 accepted as a cloud implementation (status documents
  no longer say "stopped for Architect review").
- Authorization (Eric, 2026-12-20): S3.4 test preparation, cloud
  simulation and documentation only. E-12 stays approved; E-2 (ii) and
  E-2 (i) not approved; E-1 undecided; no Windows execution and no
  permission-setting fixture execution.

#### Added
- `test/native-s3/`: the S3 native suite for S3-W01 to S3-W30, prepared
  and **not run**: fixture boundary S3-L39 (`support/boundary.ts`),
  registry cleanup S3-L40 (`support/cleanup.ts`), authorization gate
  (`support/gate.ts`), descriptor table, evidence and sanitization,
  Windows ports, test-owned writer child, inventory with N1 to N15 and
  J1 to J5, cases per guide stage A to E.
- `tools/native-s3/run.ts` and the npm script `native:s3` (the only entry
  point; refused under the test runner and every other npm script; stages
  C and D bound to the running source fingerprint; D also needs
  `--e2ii-approved` and a passed stage C; `--without-null-dacl` honours an
  E-2 (ii) exclusion).
- Cloud simulations `test/s3/s22` (fixture boundary), `s23` (cleanup:
  EACCES, EPERM, EBUSY, ENOTEMPTY, identity change, unexpected reparse
  point, interrupted run), `s24` (authorization separation, inventory
  counts, descriptor verdicts), with `test/s3/support/native-fixture-ports.ts`.
- `docs/milestones/005B.3E-S3.4-implementation-record.md` (design,
  descriptors, cleanup guarantees, coverage, findings F-3E-1 to F-3E-9,
  requirements outside the E-2 (ii) text) and
  `docs/milestones/005B.3E-S3.4-windows-verification-guide.md` (Windows
  PowerShell 5.1, stages A to E with STOP conditions).

#### Changed
- S3 matrix: S3-L39 and S3-L40 implemented; native rows reconciled
  (section 3.2): 30 rows, 27 required, W17 optional, W08 simulation only,
  W15 not testable within the fixture boundary; W01 read-only; W06, W07,
  W16, W17 run under EC-3b.
- S3 owner decision package: proposed updated E-2 (ii) text (fixture
  boundary, seven descriptors, binaries, named pipe, test-owned process
  termination and query, sibling junction, own renames, cleanup limits,
  possible leftovers, `null-dacl` exclusion option). **Not approved.**
- CLAUDE.md (native suite commands and rules), PROJECT_STATUS.md,
  ROADMAP.md.

#### Unchanged
- No production source, native helper, launcher, readiness or
  diagnostics tool change; no dependency. Nothing executed on Windows;
  no Wine.

### Assignment 005B.3D.1 — S3.3 corrections after Review 024 (PR #12)

#### Recorded
- Grok Review 024 (as relayed by Eric; full text not supplied): approves
  the implementation, S3.4 preparation and future native verification
  subject to the authorization gates; direct inspection of
  `journal-evidence.ts`, `journal-file.ts`, `writer-lock.ts`,
  `report.ts` and the record; no test execution reported. Architect
  retained A-024-01 to A-024-03 and accepted F-3D-1 to F-3D-7.
  `docs/reviews/M0B-prep/005B.3D-S3.3-review-record.md`.

#### Changed
- A-024-01: C4 verification and `attempts\` take every fact from the
  guarded observation (`walkFailure`, disk facts); an unverified
  observation stops with `verification-unknown` and no C4 record.
- A-024-02: the marker's journaled identity is the creating descriptor's;
  read-back and readiness take bytes and identity from one opened file.
- A-024-03: new shared `src/workroot/opened-file.ts`: the opened journal
  (writer store and readiness) and marker must be regular, single-link,
  within the bound, the same object, read completely and unchanged after
  the read; the writer's contract J refuses an oversize journal.
- Readiness tool 0.4.1 (`READINESS_ASSIGNMENT_ID` 005B.3D.1); schema 4
  unchanged.
- Tests: `test/s3/s21` (38); S3 563/563, readiness 300/294/0/6, M0A
  196/196; both `build.sh --check` byte-identical.

### Assignment 005B.3D — S3.3 work-root integration and readiness schema 4 (new PR)

#### Recorded
- PR #11 (005B.3C, 005B.3C.1) merged by Eric on 2026-12-20 (`4d520d8`):
  S3.2 accepted as a cloud implementation. Status documents corrected.

#### Added
- `src/workroot/journal-location.ts`, `journal-file.ts`,
  `file-identity.ts`: journal location from an injected anchor
  (production `%LOCALAPPDATA%\Boardroom\state\work-root.jsonl`); a
  file store gated by contract J with exclusive non-recursive bootstrap,
  bounded pinned reads, ordered append and flush, identity checks and
  typed failures; no adoption, repair, truncation, rotation, sealing or
  deletion.
- `src/workroot/writer-lock.ts`: Windows named-pipe writer lock, an
  explicit unavailable lock and production selection without fallback;
  the Linux abstract-socket lock is kept.
- `src/workroot/integration.ts`: S3.1 orchestrator ports from S2
  observations, the file store and the S3.2 wrapper (tests only; no
  command uses it).
- `src/readiness/journal-evidence.ts`: the only producer of production
  ownership evidence (`journal`): contract J, G1 to G6 with real
  observations, verified journal read, recovery merge.
- Readiness report **schema 4** (tool 0.4.0, assignment 005B.3D):
  sanitized "Work-root journal" section; stronger self-checks (UUID,
  long hex, journal content).
- Tests `test/s3/s18` to `s20` and `test/readiness/r33`: S3 525/525,
  readiness 300/294/0/6, M0A 196/196.

#### Changed
- The probe walks the journal chain and can read a file's access list;
  `fs-guard.ts` `readVerifiedBytes`; `sddl.ts` ancestor owner class
  (TrustedInstaller verified, an unknown owner is not trusted).
- `work-root.ts`: journal merge (`applyJournalVerdict`); the S2 verdict
  is kept when the journal has nothing for the path.
- `s07` boundaries rewritten for S3.3; r19-r22, r24 and r28 expectations
  updated for schema 4.

#### Not changed
- Native helper and launcher sources and binaries (both `--check`
  byte-identical); no dependency; no user-facing creation command;
  `--init` unchanged; no Windows program executed.

### Assignment 005B.3C.1 — Native helper corrections after Review 023 (PR #11)

#### Recorded
- Grok Review 023 (as relayed by Eric; full text not supplied): approved
  the implementation, S3.3 readiness and future fixture testing subject
  to authorization gates; inspected `helper.c`, `helper-protocol.ts`,
  `helper-native.ts` and the record; no rebuild or execution. Architect
  retained A-023-01 to A-023-03 and accepted F-3C-1 to F-3C-9 (F-3C-8 as
  a native assumption). `docs/reviews/M0B-prep/005B.3C-S3.2-review-record.md`.

#### Changed
- **Protocol 2** (helper `2.0.0`): one authorization frame
  `go <n> <volumeSerial>:<fileId> ...\n` naming the C0 ancestor chain,
  then end of input (A-023-03); the helper reads to end of input and
  accepts exactly one frame; it refuses `ancestor-identity-mismatch`
  unless the pinned chain equals the frame, before `CreateDirectoryW`
  (A-023-01).
- Wrapper: frame delivery confirmed by stream finish (bounded); output
  accepted only after the observed exit and clean end and close of both
  streams, no standard-error byte, no stream error (A-023-02).
- Binaries rebuilt: production 17,408 bytes `9cf14bee…f07ffdc76`; test
  variant 19,456 bytes `e5b0e7ff…6c38e0d76`; pins and `SHA256SUMS`.
- `REFUSAL_REASONS` gains `ancestor-identity-mismatch` (additive).
- `PROTOCOL.md` file-ID range statement corrected; README replacement
  windows rewritten.

#### Added
- `test/s3/s17-helper-corrections.test.ts`; frame and chain cases in
  `s15`; source rules in `s16`; output-completion cases in `s14`.

### Assignment 005B.3C — S3.2 native work-root creation helper (cloud build and tests only, new PR)

#### Recorded
- PR #10 (005B.3B to 005B.3B.2) merged by Eric on 2026-12-19
  (`f75a4c7`): S3.1 accepted. Eric explicitly approved **E-12 option A**
  on 2026-12-19. E-2 (i) and E-2 (ii) not approved; E-1 undecided.

#### Added
- `native/win-workroot-helper/`: CRT-free helper source (`helper.c`,
  `helper-pure.h`), independent reproducible `build.sh` (`--check`),
  production binary `bin/boardroom-workroot.exe` (16,896 bytes,
  SHA-256 `4c3384007e039b95…513abc0b`), `README.md`, `PROTOCOL.md`
  (protocol 1), `BUILD-INFO.md`.
- Test-only variant `test/fixtures/win-workroot-helper/boardroom-workroot-testvariant.exe`
  (18,944 bytes, `50c0aad8e2facd58…fdece20af7`), separately pinned.
- `src/workroot/helper-native.ts`: pinned hashes, binary verification,
  spawn spec (no `PATH`, no shell, non-detached, piped), real-pipe
  session, production and test-variant launchers. Imported by tests only.
- Tests `test/s3/s13` to `s16` (S3-L35 to S3-L38, S3-L41, protocol
  cases), host-compiled pure C driver `test/native/workroot-helper-pure-driver.c`,
  fake native helper over real pipes. S3 suite 434.

#### Changed
- `src/workroot/helper-protocol.ts`: provisional line format replaced
  by protocol 1 (F-3B-5 closed): strict parsers, PID and creation-time
  checks against the started process, contradiction checks.
- `src/workroot/creation.ts` (C2): PID must match the started process;
  nothing may follow the result; contradictory evidence and
  `created-unverifiable` are never journaled as created.
- `src/workroot/journal-schema.ts`: refusal reasons and verify codes
  extended (additive; schema 1).
- `test/s3/s12`: A-022-06 reuse stimulus uses a fresh creation time;
  new test shows the old stimulus is now stopped earlier in C2.
- `test/s3/s07`: S3.2 boundary rules.

#### Not changed
- Containment launcher (source, build, binaries, pins), readiness
  tool, diagnostics, harness, CLI. Neither helper binary was executed.

### Assignment 005B.3B.2 — Final writer/read consistency (cloud only, PR #10)

#### Recorded
- Architect accepted A-022-03 to A-022-05, including whole-journal
  `CORRUPT` for contradictory cross-record histories; raised A-022-06.
  Grok Review 022 remains recorded as Architect-supplied summary only.

#### Fixed
- A-022-06 (confirmed by test at `1d7c868`): `appendRecord` checks each
  candidate record against the replayed history plus the transaction's
  own records with the reader's `parseLine`, `sequenceViolation` and
  `crossRecordViolation` before appending; a contradiction stops with
  `record-inconsistent`, appends nothing and never reports `OK`.
- `docs/reviews/M0B-prep/005B.3B-S3.1-review-record.md` was committed
  empty at `1d7c868` (editing error); restored with its 005B.3B.1
  content and a 005B.3B.2 section.

#### Added
- `test/s3/s12-writer-consistency.test.ts` (22 tests); S3 suite 333.

### Assignment 005B.3B.1 — S3.1 corrections after Review 022 (cloud only, PR #10)

#### Recorded
- Grok Review 022 (as summarized by the Architect; full text not given
  to Claude): approved the S3.1 implementation, no material safety
  findings; it did not independently run the aggregate tests or show
  complete inspection of every source and test file. The Architect
  retained A-022-03 to A-022-05 and decided F-3B-1 to F-3B-5.
  `docs/reviews/M0B-prep/005B.3B-S3.1-review-record.md`.

#### Fixed
- A-022-03: `evaluateSession` (known, non-elevated token of the
  configured user) runs under the lock before any journal bootstrap
  mutation; `evaluateMutationCommon` (token, user, chain, ancestor
  owners, parent replacement rights, separation, volume, ancestors) is
  shared by `evaluateC0` and the new `evaluateResume`; both resumes
  re-check the target, ancestor chain, user binding and a fresh
  classification before the marker write or mkdir. New ports
  `observeSession`, `observeResume`.
- A-022-04: `reservationBytes` / `withinCapacity`; refusal
  `journal-capacity` before the first mutation; defensive check before
  every append; `record-unencodable` stop instead of a throw.
- A-022-05: `crossRecordViolation` (X1 to X5); a violation makes the
  journal `CORRUPT` (`cross-record-inconsistent`).

#### Changed
- S3-L02 "token elevation unknown" now expects the more specific
  `c0-token-unknown` (still refused before C1).
- Implementation record: section 5 and the `readiness-view.ts` header no
  longer overstate the readiness argument (F-3B-1); section 4 no longer
  reads a later observation as durability (F-3B-3); new section 13.

#### Added
- `test/s3/s08-authorization.test.ts` (48), `s09-capacity.test.ts` (17),
  `s10-cross-record.test.ts` (22), `s11-failed-flush.test.ts` (11):
  S3 suite 311 tests, all passing.

#### Unchanged
- Native code, launcher, provider execution, readiness CLI and schema,
  permissions, real journal or work root, recovery; E-12 and E-2 (ii)
  not approved; ADR-005 and ADR-007 Proposed; A-020-01 open; M0B not
  authorized.

### Assignment 005B.3B — S3.1 ownership journal and simulated runtime creation (cloud only)

#### Recorded
- PR #9 (005B.3A to 005B.3A.2) merged by Eric on 2026-12-19
  (`cae5fc0`): S3 planning accepted. E-12 and E-2 (ii) remain unapproved.

#### Added
- `src/workroot/`: journal record schema (section 21.3 kinds), canonical
  serialization, per-record SHA-256 digests, strict validation and bounds;
  journal analysis (TC0 to TC3, `CORRUPT`, trust states, sequence
  validation, clock check); path-level replay P1 to P7 with R1 to R8 and
  D1 to D17 classification and the three permitted continuations; helper
  termination from an injected process oracle; writer-lock interface with
  bounded acquisition, an in-process fake and a Linux abstract-socket lock;
  transaction T1 to T8 and C0 to C6 with the H1 to H7 go-handshake against
  injected ports; G1 to G6 readiness consistency as a pure function.
- `test/s3/` and `npm run test:s3` (213 tests): the 47 active S3.1 matrix
  rows, S3-L41, the pure part of S3-L45, A-022-01 and A-022-02; simulated
  helper and journal store with injected faults; Linux multi-process writer
  tests in disposable `br-s3-*` fixtures removed with `removeFixtureSafely`.
- `docs/milestones/005B.3B-S3.1-implementation-record.md`: architecture,
  interpretations, A-022-01 and A-022-02 dispositions, traceability,
  results, native evidence still required, findings F-3B-1 to F-3B-5.

#### Changed
- `npm run test:all` runs a third suite (S3); summary wording "all N
  suites". R21 extended for the third suite (no assertion removed).

#### Unchanged
- Native launcher and pin, provider execution, readiness classifications,
  readiness CLI and report schema (tool 0.3.1), homes, authentication,
  billing, permissions; no dependency added; no real journal or work root;
  A-020-01 open; ADR-005 and ADR-007 Proposed; M0A and S2 accepted; M0B
  not authorized; `Boardroom-v0.2.md` unchanged.

### Assignment 005B.3A.2 — Final S3 architecture simplification (documentation only)

#### Recorded
- Grok Review 021 (full text later supplied by Eric and recorded):
  approves documentation merge, cloud simulation, native helper (subject
  to E-12) and native fixtures (subject to E-2 (ii)); F-3A.1-1 (Low):
  defer journal sealing; its matrix and decision-package review rested on
  the commit summary and cross-references. The Architect disagreed with
  Grok on the settle window and on the line feed as a durability marker;
  both disagreements are recorded. Architect:
  S3 direction accepted subject to A-021-01 to A-021-04.

#### Changed (S3 proposal sections 21 to 27, matrix, decision package, review record)
- A-021-01: journal sealing withdrawn; damaged tails preserved byte for
  byte, `TAIL_UNRESOLVED`, all writes and creation refused, operator
  review; line feed is framing only; failed-flush records read as
  truthful with regression as the only effect; durability limits stated.
- A-021-02: settle window withdrawn as proof; go-handshake with a
  flushed `workroot-helper` record before `go`; termination established
  by the writer's exit event or the probe's process query; otherwise
  `creation-unresolved`, path blocked.
- A-021-03: verification states passed, recorded failure, unknown;
  re-verify, marker attestation, attempts recovery and abandonment
  deferred; disagreement table kept as a diagnostic reference.
- A-021-04: readiness journal generation check (G1 to G6), never `OK`
  on errors or inconsistent views; pure function only in 005B.3B.
- S3 scope reduced to S-1 to S-11 with three continuations; deferred
  capabilities to reconsider before S4 listed; 005B.3B scope drafted.
- Matrix: S3-L71, S3-L72, S3-W30 added; 20 rows updated; 1 withdrawn,
  4 deferred; active 67 cloud, 30 native (27 required).
- Unchanged: E-12 and E-2 (ii) not approved; S3 not authorized;
  ADR-005 and ADR-007 Proposed; A-020-01 open; M0A accepted; S2
  complete; M0B not authorized. No source, test, dependency, binary or
  build change.

### Assignment 005B.3A.1 — Consolidated architecture corrections after Grok Review 020 (documentation only)

#### Recorded
- Grok Review 020 (as summarized by the Architect; full text not
  supplied): approves the S3 proposal as documentation; F-3A-1
  (exclusive journal writer), F-3A-2 (torn-record continuation);
  inspection limitations noted.
- Architect decisions: I-4 accepted (subject to contract J and safe
  recovery); A-3A-1 accepted (TrustedInstaller verified, not assumed;
  readiness equivalent to be scheduled); A-3A-2 accepted; A-3A-3
  accepted subject to recovery clarifications; A-3A-4 and A-3A-5
  accepted subject to native evidence; keyed journal signature not
  required. Record: `docs/reviews/M0B-prep/005B.3A-S3-review-record.md`.

#### Changed (S3 proposal, matrix, decision package)
- A-020-03: one exclusive writer transaction (T1 to T8) with a
  named-pipe lock (Node built-in, released by the OS at process end, no
  stale lock, no dependency, E-12 unchanged); bounded acquisition;
  helper kill-on-close, 5-second helper self-deadline and 60-second
  settle window; readiness reports `UNCERTAIN` while a writer is active.
  The original "no lock" design is withdrawn.
- A-020-04: tail classes TC0 to TC3; no write onto an unresolved tail;
  evidence-preserving, separately authorized seal; no truncation.
- A-020-05: C5 only after a durable `workroot-verified`; R3a and R3b;
  re-verify recovery operation.
- A-020-06: file-system versus journal table D1 to D17 (attest marker,
  verify attempts).
- A-020-07: path-level replay, precedence P1 to P7; R2 no longer
  suggests removing a folder of unknown provenance.
- Matrix: S3-L42 to S3-L70 and S3-W22 to S3-W29 added; ten outcomes
  updated; traceability table. Decision package: Architect answers
  recorded; E-12 text gains the helper self-deadline; E-2 (ii) names the
  transient writer-lock pipe; recovery operations on a real work root
  identified for authorization before S4.
- Unchanged: E-12 and E-2 (ii) not approved; S3 not authorized;
  ADR-005 and ADR-007 Proposed; A-020-01 open; M0A accepted; M0B not
  authorized. No source, test, dependency, binary or build change.

### Assignment 005B.3A — S3 secure work-root creation: architecture and implementation plan (documentation only)

#### Added
- `docs/milestones/005B.3A-S3-architecture-proposal.md`: S3 design for
  review. Native creation helper (E-12 option (a) refined: one
  `CreateDirectoryW` with a protected private descriptor built without
  SDDL parsing, token checks, ancestor chain pinned with handles that
  exclude delete sharing, verification through the new handle,
  structured ASCII output, separate reproducible build with the
  launcher's toolchain, launcher untouched); ownership journal (I-4:
  `%LOCALAPPDATA%\Boardroom\state\work-root.jsonl`, trust through the
  verified privacy of the profile chain, contract J, record schema with
  path digests and per-record digests, no lock file, no keyed MAC);
  creation C0 to C6 refined; recovery R1 to R6 plus proposed R7
  (journaled root missing) and R8 (corrupt or contradictory journal);
  permission model with the RW-W01 capability principal; EC-3b fixture
  safety applying the W29 lessons; S2 integration (journal evidence
  kind, schema 4, read-only boundary kept); sub-steps S3.1 to S3.5;
  findings A-3A-1 to A-3A-5.
- `docs/milestones/005B.3A-S3-implementation-and-acceptance-matrix.md`:
  S3-L01 to S3-L41 (cloud) and S3-W01 to S3-W21 (native), with evidence
  classes and traceability to RW-L37, RW-L38, RW-W19 to RW-W22, RW-W25,
  RW-W26.
- `docs/milestones/005B.3A-S3-owner-decision-package.md`: copy-ready
  E-12 and E-2 (ii), with what each does not authorize; Architect items
  I-4 and A-3A-1 to A-3A-5.

#### Recorded
- PR #8 merged by Eric on 2026-12-19 (`5bf58d0`): step S2 complete and
  accepted.
- RW-W29 fixture recovery completed by the Architect on 2026-12-19 with
  Eric's authorization (junction target verified against the system
  volume, junction removed non-recursively, empty parent removed,
  system volume unchanged); no further action. Recovery document,
  verification guide and S2 evidence record updated.
- Unchanged: S3 not authorized; ADR-005 and ADR-007 Proposed (ADR-007
  gains a 005B.3A note only); A-020-01 open; no location approved; M0B
  not authorized. No source, test, dependency, binary or build change.

### Assignment 005B.2H — S2 Windows verification closeout (documentation only)

#### Recorded
- Native Windows run 3 of PR #8 at `eed153f` (fingerprint
  `9421aed0a523fcec`, 114 files; Node 24.20.0; Windows PowerShell
  5.1.26100.10248; Windows 10.0.26300; readiness tool 0.3.1, schema 3),
  **accepted by the Architect** from the logs and both reports
  (Architect-supplied evidence; Claude ran nothing natively). Typecheck
  exit 0; readiness 282/277/0/5, exit 0; M0A 161/148/0/13 retained from
  run 2 (only R24 and documentation changed since). R24 1, 1b, 1c, R30
  RW-W08/RW-W10 and R32 pass; RW-W01, RW-W02, RW-W03 and RW-W16 pass;
  RW-W07 skipped (optional). Evidence ids
  `boardroom-readiness-2026-12-19T20-32-26-266Z` and
  `boardroom-readiness-2026-12-19T20-32-28-882Z`. Record:
  `docs/reviews/M0B-prep/005B.2-windows-s2-verification-evidence.md`.
- A-020-02 resolved. Step S2 is technically verified, pending Eric's
  final merge of PR #8.
- Unchanged: ADR-005 and ADR-007 Proposed; M0A closed; M0B not
  authorized; A-020-01 open before any `--init --apply` authorization;
  RW-W29 withdrawn (simulated coverage only); no work-root location
  approved; S3 not authorized. No code, test or dependency change;
  source fingerprint unchanged.

### Assignment 005B.2F — Windows run 2 R24 correction

#### Recorded
- Native run 2 of `e9b226f` (Architect-supplied evidence): readiness
  280/273/2 failed/5 skipped; the only failure is R24 subtest 1 (and its
  parent). R30 RW-W08/RW-W10 and R32 passed.
- Root cause (A-020-02): R24 subtest 1 validated the work root without
  probe evidence; on Windows that correctly inspects nothing (005B.2C
  contract). Test defect, not a production defect. 005B.2E's attribution
  of this subtest to fixture routing is corrected.

#### Changed (tests and documentation only)
- R24 subtest 1 supplies verified (emulated) probe evidence on the real
  file system where the platform requires it; assertions unchanged and
  extended to the assessment's own finding.
- New R24 1b (every host) and 1c (native Windows): without probe
  evidence nothing is listed or entered and the result is `UNCERTAIN`.
- Windows guide: readiness 282/277/0/5 expected. Fingerprint
  `9421aed0a523fcec`. A-020-01 tracked separately, unauthorized.

### Assignment 005B.2E — Native Windows S2 run 1 failure investigation

#### Recorded
- Native run 1 of `5022389` (Eric; logs read by the Architect): M0A
  161/148/0/13; readiness 260/203/53 failed/4 skipped. Record:
  `docs/milestones/005B.2E-windows-run-1-investigation.md`.
- Root cause 1 (confirmed): the test-only emulated probe decided between
  the simulated drive and the host by path form; on Windows physical
  fixture paths also have drive letters, so homes were looked up on the
  simulated drive and became `UNVERIFIED`. Reproduced in the cloud (50
  failures in the same groups). No production defect.
- RW-W29: Node's `lstat` does not report a junction to a volume GUID
  path as a link (libuv), and threw `EISDIR` in cleanup, which may have
  hidden the test's own result. Recovery of the fixture left on Eric's
  PC is a separate recommendation for review
  (`docs/milestones/005B.2E-w29-fixture-recovery.md`), not carried out.
- 262 versus 260 tests: a skipped test's subtests are not counted (R31 H).
- Finding F-2E-1 for the Architect: `--init --apply` revalidation relies
  on `lstat` only (not changed; initialization not authorized).

#### Changed (tests and documentation only)
- Explicit registry of physical fixture roots (`tempDir()`) and
  `classifyFixturePath`; ambiguous fixture paths are refused; R26 RW-L09
  no longer filters nodes by `C:`.
- `removeFixtureSafely` / `withDisposableFixture`: fixture removal never
  enters a link or reparse point (listing type or `lstat`), never removes
  recursively, and never hides a test failure. RW-W29 (junction to a
  real volume) is withdrawn from R30.
- New R32 (fixture path classification with Windows-form physical paths,
  safe removal, RW-W29 equivalent without a real volume).
- Windows guide: readiness 280/275/0/5 expected; RW-W29 withdrawn;
  cleanup warnings. Source fingerprint `b1ddd42843c3f7a9`; readiness
  tool unchanged (0.3.1, `005B.2C`).

### Assignment 005B.2C — S2 file-system inspection ordering corrections

#### Recorded
- Grok Review 019 approved native Windows verification of 005B.2B. The
  Architect's independent findings A-019-01 (work-root inspection
  order), A-019-02 (marker content without ownership evidence) and
  A-019-03 (provider-home inspection order) are accepted and corrected
  before any native run. F-S2-3 accepted as implemented; F-S2-2 (no
  location approved) and F-S2-10 (PowerShell 5.1) await native evidence.

#### Changed
- The single readiness probe walks a tree root to leaf: each node names
  its parent node and is inspected only when the parent is a plain
  directory (`skipped-unverified-parent` otherwise; `not-found` for a
  missing node); access lists only for plain directories that need one
  (work-root chain, `attempts\`, homes). Request validation and output
  parsing are strict for the new shape.
- New `src/readiness/fs-guard.ts`: every Node check of the work root, the
  providers root and the homes runs after the probe, component by
  component, and nothing beneath an unverified component is touched.
  Without a probe answer on Windows, components are unverified.
- Work-root marker: presence only without trusted ownership evidence
  (`present-not-read`); with synthetic test evidence a verified read
  (same device and file ID before and after opening).
- Providers root and homes: new `UNVERIFIED` status (missing
  prerequisite; initialization skips it). Home markers and templates are
  verified reads. `--init --apply` refreshes the report with a second
  read-only probe run.
- Isolation is `UNCERTAIN` when the walk stopped before every parent
  folder was scanned.
- Readiness tool 0.3.1, `READINESS_ASSIGNMENT_ID` 005B.2C, schema 3
  (additive values). Source fingerprint `fa54cd9bfdc70d86`.

#### Added
- R31 inspection-order regression tests A to H with a file-system
  operation recorder; R30 (Windows only) runs the real probe script on
  fixture-rooted trees.
- docs/milestones/005B.2C-inspection-ordering-corrections.md.

### Assignment 005B.2B — Runtime work-root configuration and read-only validation (step S2)

#### Recorded
- PR #7 (Assignment 005B.2A, ADR-007 Proposed) merged by Eric on
  2026-12-19 (merge commit `988f462`); Grok Review 018 approved it.
- Eric's decisions, option (a), for S2 design only: E-10 (no default,
  `NOT_CONFIGURED`), E-7 (extend the existing PowerShell 5.1 probe),
  E-3 (current user, SYSTEM, Administrators), E-4 (mandatory
  confidentiality). E-8 (a) settled by the PR #7 merge. All other
  E-items pending. They authorize no permission change, folder creation
  or provider execution.
- Architect decisions I-1 (readiness mapping per work-root status), I-2
  (elevated read-only runs: owner and access `UNCERTAIN`, never `OK`) and
  I-3 (contract D `NOT_PRIVATE` home blocks that provider).

#### Added
- `--work-root <absolute path>` for the readiness tool: the only source
  of the runtime work root (no default, no environment variable, no
  configuration file). Read-only validation V1 to V12
  (`src/readiness/work-root.ts`); strict SDDL parser, contracts A to D
  and G9 (`src/readiness/sddl.ts`); a security section in the same
  single PowerShell 5.1 probe process (attributes before access lists,
  nothing read through a reparse point, strict input and output
  validation). Existing folders are `EXISTS_NOT_OWNED` or `FOREIGN` and
  never adopted (no work-root journal before S3).
- Read-only contract D permission check of existing provider homes.
- Report schema 3 (tool 0.3.0, `READINESS_ASSIGNMENT_ID` 005B.2B):
  runtime work-root section, home permissions, `<work-root>` token, SIDs
  reduced to principal classes, self-check refuses raw SIDs.
- Tests R25 to R30 (RW-L01 to RW-L12, RW-L29 to RW-L34, probe parsing;
  R30 native EC-3a fixtures RW-W08, RW-W10, RW-W29 on Windows only).
- `docs/milestones/005B.2B-S2-implementation-record.md` and
  `docs/milestones/005B.2B-windows-verification-guide.md` (prepared, not
  run).

#### Changed
- The working directory is the configured work root; `workDirFor`,
  `WORK_DIR_NAME`, the `<parent of root>\work` derivation and its
  initialization step are removed (`--init` proposes 11 changes on a
  fresh PC). Without `--work-root`, isolation is `UNAVAILABLE` and
  providers are `PREREQUISITES_MISSING` (stage 3 `INCOMPLETE`), not
  `BLOCKED`; the profile `CLAUDE.md` no longer drives the verdict.
- Next actions name `--work-root` and keep the warning not to move
  `--root`; R23 subtest 8 inverted for `--work-root` (RW-L26).
- Tests R01, R06 to R09, R19 to R24 updated; fixture confinement now
  uses a simulated drive inside each fixture (`workRootIo`).
- Status notes in ADR-005 and ADR-007 (both stay **Proposed**), the 005A
  proposal, the 005B.2A decision package and readiness note, the
  readiness README and rollback guide, `PROJECT_STATUS.md`, `ROADMAP.md`,
  `CLAUDE.md`.

#### Not changed
- `src/m0/`, `native/`, `tools/diagnostics/` (`ASSIGNMENT_ID` 004A.3),
  `tools/test-all/`, `package.json`, dependencies. No folder is created,
  no permission changed, no provider started. M0A remains closed; M0B
  remains **not authorized**.

### Assignment 005B.2A — ADR-007, runtime work root and attempt isolation (documentation only)

#### Recorded
- PR #6 (Assignment 005B.1, TA-1 / step S1) accepted and merged by Eric
  on 2026-12-19 (merge commit `075abe3`, parents `efdb120` and
  `86ebd5a`). Grok Review 017 approved it. TA-1 / S1 is complete. M0A
  remains closed; M0B remains **not authorized**.

#### Added
- `docs/decisions/ADR-007-runtime-work-root-and-attempt-isolation.md`
  (**Proposed**): formalizes the accepted 005A planning baseline:
  independent work root (no default, no environment variable,
  `NOT_CONFIGURED`), separation from the provider homes, precedence,
  V1 to V12, G1 to G9, contracts A to D, confidentiality and usability,
  ancestor and reparse-point detection, identity binding, exclusive
  creation (C0 to C6, R1 to R6), per-attempt lifecycle, journals and
  crash recovery, durable final-integrity and eligibility ordering,
  cleanup and quarantine classes A, U, B and C, provider session
  limits, evidence classes and step boundaries S1 to S6, consequences
  and rejected alternatives. Every requirement is labelled implemented,
  accepted direction, proposed, or awaiting Eric. Open items I-1 to I-4
  for Architect review (readiness mapping of work-root statuses, elevated
  readiness runs, non-private homes, journal location).
- `docs/milestones/005B.2A-owner-decision-package.md`: E-1 to E-12 with
  recommendation, consequence, alternative, earliest step, filesystem
  effect and deferability, grouped A (before S2) to E (before live
  verification).
- `docs/milestones/005B.2A-S2-implementation-readiness.md`: files expected
  to change in S2, implementation checklist, tests, native steps and
  unresolved dependencies for Assignment 005B.2B.

#### Changed
- `docs/decisions/ADR-005-dedicated-provider-homes.md`: alignment with
  ADR-007 (005A proposal section 12), each passage labelled "Current
  (implemented)" or "Proposed (ADR-007)"; proposed title noted, current
  title kept; historical text and review record preserved; status stays
  **Proposed**.
- `docs/decisions/README.md`, `docs/milestones/runtime-working-directory-direction.md`,
  the 005A proposal status line, `PROJECT_STATUS.md`, `ROADMAP.md`,
  `CLAUDE.md` (work-root rules summary).
- No source, test, dependency, script, launcher, permission or provider
  change. `Boardroom-v0.2.md` unchanged.

### Assignment 005B.1 — TA-1 diagnostic wording correction (step S1)

#### Recorded
- PR #5 (Assignments 005A to 005A.2) accepted and merged by Eric on
  2026-12-19 (merge commit `efdb120`). The runtime working-directory
  proposal is the accepted planning baseline; decisions E-1 to E-12
  remain Eric's. ADR-005 remains **Proposed**; M0A remains closed; M0B
  live verification remains **not authorized**.

#### Changed
- `src/readiness/assess.ts` (wording only, from the 005A proposal,
  section 3.6):
  - `nextActionsFor`, `UNCERTAIN` branch: the suggestion "or by choosing
    a root whose parent folders hold no personal provider folders
    (--root)" is replaced by "or by a separately configured runtime work
    root outside the user profile (Option B, ADR-005 section 1a), which a
    separate, authorized assignment provides. Do not move the providers
    root (--root) for this: it holds the dedicated provider homes, which
    stay under %LOCALAPPDATA%."
  - `classifyProvider`, `UNCERTAIN` isolation item: "or another root"
    becomes "or a separate runtime work root, Option B".
  - No change to classifications, isolation detection, blocking,
    provider-home behaviour, prerequisite order, report schema or
    `--root` semantics. `--work-root` is not implemented (step S2).
- `tools/readiness/report.ts`: `READINESS_TOOL_VERSION` 0.2.3,
  `READINESS_ASSIGNMENT_ID` 005B.1 (report schema unchanged, 2).
- `test/readiness/r23-isolation-readiness.test.ts`: subtest 1 item text
  updated; new subtest 8 (RW-L26): an `UNCERTAIN` fixture stays
  `PREREQUISITES_MISSING` with unchanged prerequisite order, no next
  action recommends `--root` (only the explicit warning may name it), no
  next action mentions `--work-root`, and the text names the separate
  runtime work root. Fails against the previous wording.
- Documentation: `PROJECT_STATUS.md`, `ROADMAP.md`,
  `docs/readiness/README.md`, the 005A proposal status, ADR-005 and the
  PR #3 dispositions (TA-1 status notes).
- No dependency, launcher, harness or configuration change.

### Assignment 005A.2 — Final architectural consistency corrections (documentation only, PR #5)

#### Changed
- `docs/milestones/005A-runtime-working-directory-proposal.md`:
  - A-016-01: the post-attempt verdict is provisional; final
    working-directory integrity (`workdir-final`) and reply eligibility
    (`eligibility`) are journaled, in that order, only after phase 2
    cleanup or its definitive classification. Replies stay pending until
    `eligibility: true` is durable; a crash before it withholds the reply
    without re-running checks; later housekeeping never changes the
    decision.
  - A-016-02: new class U (integrity not established) for an incomplete
    inventory (entry or depth bound exceeded, unreadable or
    unclassifiable entry): reply withheld, launches not blocked. Former
    class A4 removed. Fully verified read-only or locked files stay
    class A (reply eligible).
  - Acceptance cases RW-L23, RW-L24, RW-L36, RW-L39, RW-L40, RW-W18,
    RW-W24, RW-W27 amended; RW-L41 to RW-L48 and RW-W30 added.
  - Section 15.5: Grok Review 016 (approve for documentation merge),
    the Architect's disposition, and a note that the review's description
    of a retained `Directory.CreateDirectory` approach does not match the
    proposal (withdrawn in 005A.1; E-12 helper retained).
- `PROJECT_STATUS.md`, ADR-005 review record (status still **Proposed**).
- No code, test, dependency or configuration change.

### Assignment 005A.1 — Consolidated architecture review corrections (documentation only, PR #5)

#### Changed
- `docs/milestones/005A-runtime-working-directory-proposal.md`, answering
  the Architect's review (A-015-01 to A-015-06) and Grok Review 015
  (F-005A-1 to F-005A-3, RW-L29, RW-W18):
  - Permission contracts A (work root), B (`attempts\`), C (attempt
    folders), D (provider homes) and rules G1 to G9: null, empty and
    missing DACLs, unexpected principals and entry types, deny entries,
    owner rights, ancestor delete and rename rights; separate
    confidentiality and usability verdicts; stated limits of an
    access-list check.
  - Cleanup never changes attributes or permissions; hard-linked files,
    read-only files and unknown reparse points are never removed; links
    are removed as names only; replacement during cleanup stops it.
  - Work-root creation contract: exclusive creation with a private
    descriptor; the .NET `Directory.CreateDirectory` overload proposed in
    005A is withdrawn (not exclusive); `CreateDirectoryW` in a small
    separate pinned helper recommended (new decision E-12); recovery
    states R1 to R6; `ADOPTABLE` withdrawn.
  - Severity-based quarantine policy (classes A, B, C); revised E-6.
  - Evidence classes EC-1 to EC-5; actual launch ordering and residual
    windows; acceptance matrix extended (RW-L29 to RW-L40, RW-W09b,
    RW-W18 to RW-W29; RW-W15 merged into RW-W18), each row with
    preconditions, class, authorization, evidence and step.
  - Implementation steps S1 to S6; review record and correction
    traceability (section 15).
- `PROJECT_STATUS.md`, ADR-005 review record (status still **Proposed**),
  `docs/reviews/M0B-prep/README.md`.
- No code, test, dependency or configuration change.

### Assignment 005A — Runtime working-directory isolation proposal (documentation only)

#### Added
- `docs/milestones/005A-runtime-working-directory-proposal.md`:
  implementation-ready proposal for Option B (a runtime work root
  configured separately from the providers root). Configuration contract
  (`--work-root`, no default, precedence, validation rules V1 to V12,
  backward compatibility), Windows location decision matrix (L1 to L11)
  and recommended strategy (an Eric-chosen folder outside the profile,
  created with a private security descriptor), isolation and validation
  (canonical paths, ancestors, reparse points, Git, owner and access
  checks, replacement between validation and launch), per-attempt
  lifecycle with journal entries and proven-ownership cleanup,
  confidentiality analysis (including persistent provider homes),
  acceptance matrix RW-L01 to RW-L28 (Linux) and RW-W01 to RW-W17
  (native Windows), read-only PowerShell 5.1 steps (not run), affected
  files, implementation sequence, proposed ADR-005 revisions and
  decisions E-1 to E-11. Tracked action TA-1 wording and regression
  proposed, not implemented.

#### Changed
- `PROJECT_STATUS.md`, `ROADMAP.md`: PR #3 accepted and merged by Eric
  on 2026-12-19 (merge commit `72de17b`); the offline provider-readiness
  diagnostic is accepted; current assignment 005A; pending decisions.
- ADR-005 (still **Proposed**) and
  `docs/milestones/runtime-working-directory-direction.md`: pointer to
  the 005A proposal. No requirement text changed.
- No code, test, dependency or configuration change.

### Assignment 004B.8 — Native evidence recorded; PR #3 prepared for merge (documentation only)

#### Added
- `docs/reviews/M0B-prep/004B-windows-readiness-run-2-evidence.md`:
  Windows readiness run 2 (004B.7) of `b222080`, fingerprint
  `5b5c2188005a4eef`, from the Architect-checked reviewer summary.
  W-R1 to W-R15 all pass; M0A 148/0/13; readiness 132 passed, 0 failed,
  3 skipped. Run 1 findings are resolved. The offline diagnostic is
  technically verified, pending Eric's acceptance and merge.
- Grok Review 014 dispositions and tracked action TA-1 (remove the
  `--root` suggestion from the `UNCERTAIN` next action; non-blocking;
  deferred to 005A).

#### Changed
- ADR-005 (still Proposed): run 2 and Grok Review 014 in the review
  record; open items listed. Run 1 evidence, readiness README section 8
  and section 10, review index, `PROJECT_STATUS.md`, `ROADMAP.md`. No
  code change.

### Assignment 004B.6 — Readiness test corrections and Windows run 2 preparation (on PR #3)

#### Fixed
- Readiness tests no longer depend on the machine running them. Windows
  readiness run 1 failed R01, R18 and R20 because fixtures under
  `%TEMP%` (inside the real user profile) saw the real profile's
  `CLAUDE.md`, `.claude`, `.codex` and `.cursor` (004B.5 root cause).
  `fixtureOnlyLstat` moved to `test/readiness/helpers.ts` and is the
  default of `fakeOpts`; R01 and R19 use it; host-adaptive branches in
  R19 and R20 removed. The production scan is unchanged.

#### Added
- R24: production-default scanning finds an instruction file above a
  fixture; confinement hides it; the readiness command and report never
  supply the test hook; contamination inside a fixture is still found.
- R23 subtests 6 and 7 (O-1).
- `docs/reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md`;
  `docs/milestones/runtime-working-directory-direction.md` (planning
  only).

#### Changed
- O-1: a provider `BLOCKED` by `CONTAMINATED` isolation still lists the
  other outstanding offline prerequisites; its next action calls it a
  protective refusal, does not ask for personal files to change, does
  not suggest `--root`, and defers `--init --apply`. Classification,
  stage 3 and `executionAuthorized: false` unchanged. Readiness tool
  0.2.2, assignment ID `004B.6` (report schema unchanged).
- `docs/readiness/README.md` section 8: Windows readiness run 2 steps
  with PowerShell 5.1 evidence capture, raw-log sanitization, required
  versus optional evidence, preview versus initialization; acceptance
  matrix W-R1 to W-R15 (W-R7 conditional on isolation).
- ADR-005 (still Proposed): working-directory location provisional;
  Option B preferred direction; Grok Review 013 record. Dispositions,
  `PROJECT_STATUS.md`, `CLAUDE.md`, `ROADMAP.md`.

### Assignment 004B.3 — Readiness classification corrections and Windows verification preparation (on PR #3)

#### Changed
- F-011: `UNCERTAIN` working-directory isolation is a missing
  prerequisite and prevents `READY_FOR_PROVIDER_COMMAND_CHECKS`;
  `CONTAMINATED` isolation makes the provider `BLOCKED` (consistent with
  stage 3). Next actions describe a future, separately authorized
  isolation diagnostic (not implemented). Readiness tool 0.2.1,
  assignment ID `004B.3` (report schema unchanged).
- F-012: `docs/readiness/README.md` section 8 rewritten for a fresh ZIP
  extraction with `npm.cmd`, corrected file-system effects and an
  updated acceptance matrix (W-R1 to W-R14).
- ADR-005 (still Proposed): F-011 classification decision and review
  record (Architect approval subject to Windows evidence; Grok Review
  011 summary).
- `docs/reviews/M0B-prep/PR-003-review-dispositions.md`: Grok Review 011
  summary and F-011 / F-012 dispositions; `PROJECT_STATUS.md`,
  `CLAUDE.md`.

#### Added
- Test R23 (F-011) and an `isolationLstat` test hook in the readiness
  options.

### Assignment 004B.2 — Provider readiness integration and isolation hardening (on PR #3)

Main (`1f3a892`, M0A accepted) merged into the PR #3 branch without
conflict. M0A harness, diagnostics, native launcher and binaries
unchanged. No new dependency. No provider executed, installed or signed
in; M0B not authorized.

#### Added
- `npm run readiness`, `npm run test:readiness`, `npm run test:all`
  (`tools/test-all/run.ts`: runs the M0A and readiness suites, always
  both, fails if either fails).
- Executable content identity: full SHA-256 in memory, 16-hex prefix in
  reports; separate from publisher verification; execution never
  authorized; empty approved-identity list; full-hash pre-execution
  check for future use (`src/readiness/identity.ts`).
- Empty Boardroom working directory (`%LOCALAPPDATA%\Boardroom\work`)
  and a presence-only parent-folder scan for instruction and
  configuration names (`src/readiness/isolation.ts`).
- Six-stage verification table per provider (`src/readiness/stages.ts`).
- Tests R16 to R22 (markers, revalidation, identity, isolation, stages,
  combined command, links and Windows junctions).
- ADR-005 (Proposed), `docs/readiness/rollback.md`,
  `docs/milestones/M0B-provider-directions.md` (D1 to D9),
  `docs/reviews/M0B-prep/` (004B Windows discovery evidence; PR #3
  review dispositions).

#### Changed
- Ownership marker schema 2 with strict validation (F-008).
- Initialization revalidates every recorded condition before the first
  write and before each write; the first failure stops everything
  (F-009). A path that appears after the preview now stops the run
  instead of being reported as "already-exists".
- Providers root refused when any existing ancestor is a link or
  junction.
- Readiness report schema 2, tool 0.2.0, assignment 004B.2.
- `PROJECT_STATUS.md`, `ROADMAP.md`, `CLAUDE.md`, `docs/readiness/README.md`,
  `docs/decisions/README.md`.

### Assignment 004B — Offline provider readiness diagnostic (on PR #3)

#### Added
- `src/readiness/`, `tools/readiness/`, `test/readiness/` (R01 to R15),
  `docs/readiness/README.md`: offline discovery of Codex, Claude Code
  and Grok Build executables, Authenticode and version metadata on
  Windows without running them, dedicated provider homes with an
  explicit, separate initialization mode, environment-name checks,
  sanitized reports.

### Assignment 004A.5 — Final review disposition and M0A acceptance (documentation only, on PR #4)

#### Changed
- `docs/reviews/M0/M0A-windows-run-4-evidence.md`: Grok Review 009A
  recorded (no blocking findings; its F-001, the inferred W9a
  immediate-job hierarchy, accepted as a documented limitation) and
  Eric's formal acceptance of M0A.
- `PROJECT_STATUS.md`, `ROADMAP.md`, `docs/milestones/M0-plan.md`,
  `docs/milestones/M0A-windows-containment-verification.md`,
  `docs/reviews/M0/README.md` and
  `docs/reviews/M0/M0A-windows-run-3-analysis.md`: M0A technically
  verified and formally accepted, pending the merge of PR #4; provider
  readiness named as the next development activity. Limitations and the
  M1 response-integrity requirement unchanged. No code, test, binary or
  dependency change.

### Assignment 004A.4 — Windows run 4 evidence and M0A closure preparation (documentation only, on PR #4)

Native Windows run 4 of the 004A.3 code (fingerprint `83525dff63162dc2`):
Overall PASS, Containment verdict ACCEPTED (21 of 21), 148 of 161 tests
passed, 0 failed, 13 documented skips. M0A is technically verified,
pending Eric's formal acceptance and the merge of PR #4. No code, test,
binary or dependency change; fingerprint and executable hashes unchanged.

#### Added
- `docs/reviews/M0/M0A-windows-run-4-evidence.md`: sanitized run 4
  evidence, every containment check, the 13 skips and their reasons, the
  resolution of run 3 findings F-001 to F-006, Claude's independent
  assessment, provider readiness and billing findings (kept separate from
  containment), remaining limitations, review record (Architect; Grok
  009A dispositions added in 004A.5) and the accepted M1 response-integrity
  requirement.

#### Changed
- `PROJECT_STATUS.md`, `ROADMAP.md`, `docs/milestones/M0-plan.md`,
  `docs/milestones/M0A-windows-containment-verification.md`,
  `docs/reviews/M0/README.md` and
  `docs/reviews/M0/M0A-windows-run-3-analysis.md`: M0A marked technically
  verified, pending formal acceptance and merge; run 4 results linked;
  response-integrity requirement recorded for M1 (not implemented).

### Assignment 004A.3 — Windows containment corrections and verification hardening (on PR #4)

Corrections C-1 to C-9 from the approved 004A.2 investigation of Windows
run 3 ([analysis](docs/reviews/M0/M0A-windows-run-3-analysis.md)). Cloud
evidence only; Windows run 4 pending.

#### Added
- `native/win-job-launcher/launcher-msg.h`: control-message formatting
  with a bounds-checked, `memcpy`-based job PID list (fixes RC-1, the
  undefined `ProcessIdList[1]` indexing) and `pidsComplete`.
- T41 (`test/m0a/t41-launcher-messages.test.ts`,
  `test/native/launcher-msg-driver.c`): the real message code compiled for
  the host at -O0, -O2 and with sanitizers, 0 to 65 members and invalid
  cases, checked against Boardroom's parser.
- `tools/diagnostics/containment-verdict.ts`: containment acceptance
  verdict (21 enumerated required checks; W17 optional).
- W9a `SIM-CONTAIN-BREAKAWAY-DIRECT` and W9b
  `SIM-CONTAIN-BREAKAWAY-NESTED` (replace `SIM-CONTAIN-BREAKAWAY-EXPLICIT`).
- `docs/reviews/M0/M0A-windows-run-3-analysis.md`.

#### Changed
- Launcher 1.1.0: `terminating` and `job-not-empty` carry
  `pids`/`pidsTotal`/`pidsComplete`. All three executables rebuilt
  (production `85abf9ff…e30c09`); byte-identical rebuild confirmed.
- Protocol violations give basis `protocol-violation`, status `unknown`
  and unresolved work `containment-evidence-invalid` (C-3);
  `job-not-empty` members are reported as survivors (C-2).
- Results record `launcherHashVerified` and `launcherSha256Prefix`
  instead of the full hash (C-5); scanner unchanged.
- Windows checks W3, W4, W10, W11, W12, W14 and W15 require the
  job-empty evidence path, a complete member list and membership of every
  process alive before Stop; W10 and W12 capture identities before the
  attempt ends (C-6).
- `verify:windows`: overall PASS requires containment verdict ACCEPTED;
  obsolete "known breakaway containment gap" wording removed (C-7).
- Breakaway probe rewritten (`--direct`, `--nested`, bounded child hold);
  fake provider `probe` scenario extended; outer-job host waits for the
  diagnostic before Stop.
- Diagnostics tool 0.5.0, assignment id `004A.3`. T15, T34, T36, T37 and
  T40 extended. Documentation: `PROTOCOL.md`, `BUILD-INFO.md`,
  `README.md`, Windows run 4 guide and acceptance matrix,
  `PROJECT_STATUS.md`, `CLAUDE.md`.

### Assignment 004A — Native Windows Job Object containment (in review)

#### Added
- `native/win-job-launcher/`: C launcher (kernel32 only, no C runtime)
  creating one kill-on-close Job Object per attempt, provider created
  suspended inside it and verified before it runs; reproducible
  mingw-w64 build (`build.sh`, `--check`), committed production binary
  (SHA-256 `da0743d4…40ba7e`), `PROTOCOL.md`, `BUILD-INFO.md`, `README.md`.
- Test-only fault-injection launcher build and breakaway probe in
  `test/fixtures/win-job-launcher/`; cloud fake launcher
  `test/fixtures/fake-launcher.mjs`; `test/fixtures/outer-job-host.ts`.
- `src/m0/windows-cmdline.ts` (libuv-compatible quoting) and
  `src/m0/windows-containment.ts` (availability check, invocation,
  strict control-channel parser, evidence types).
- Tests T33 to T40; diagnostic checks for W6 to W19
  (`tools/diagnostics/containment-checks.ts`).
- ADR-006; preserved 003A proposal; Windows containment verification
  guide.

#### Changed
- `runAttempt` on Windows starts providers only through the pinned
  launcher; fails closed as `unsupported` with reason codes; termination
  by job (`windows-job-object`, coverage `job-object`); journal records
  the contained provider's identity.
- `SIM-BREAKAWAY-UNOBSERVED` keeps its success criterion and gains two
  guards (leaf must not have been observed; must end well before its
  lifetime). Diagnostics tool 0.4.0, assignment id `004A`; source
  fingerprint now covers `native/`.
- T15b/T15c Windows assertions now expect job containment; T23 records
  the launcher in the launch log.

### Assignment 002.4 — Native Windows verification evidence (documentation only, on PR #2)

#### Added
- `docs/reviews/M0/M0A-windows-verification-evidence.md`: second native
  Windows run of the 002.3 code (supplied and reviewed by Eric and
  ChatGPT): `npm run verify:windows` Overall PASS, 135 of 140 passed,
  0 failed, 5 platform skips; source fingerprint matches `67b4174`;
  all seven run-1 failures resolved; offline harness verification
  separated from the unresolved production containment requirement.

#### Changed
- `PROJECT_STATUS.md`, `ROADMAP.md`, `docs/milestones/M0-plan.md` and
  the M0 review documents: Windows harness verification recorded; M0A
  stays open pending containment of unobserved breakaway processes;
  Windows Job Object evaluation recorded as the next proposed
  assignment; M0B stays unauthorized. No code changed.

### Assignment 002.3 — Native Windows compatibility analysis and targeted corrections (on PR #2, in review)

Analysis of the first native Windows run (002.2 code):
`docs/reviews/M0/M0A-windows-run-1-analysis.md`.

#### Fixed
- T1: the Windows emulation fixture forced POSIX path rules on native
  Windows folders. `resolveExecutable` no longer accepts a separate path
  module; directories are always checked with the host's path rules.
- T8: Windows (libuv) adds fixed system names to every child
  environment. Documented as `WINDOWS_RUNTIME_ADDED_NAMES` with
  `classifyChildEnvName()` in `src/m0/child-env.ts`; the allowlist is
  unchanged. T8 and `SIM-ENV-ISOLATION` accept them on Windows only and
  reject any other name.
- T26: waits (bounded, event-driven) for the asynchronous exit event of
  an owned child on Windows before checking its handle.
- T27: journal assertions separated from process observation; the
  crash host writes sanitized stage instrumentation; Windows may end the
  orphaned child with its crashed parent (libuv kill-on-close job).
- T31, T32: assert verified outcomes instead of kill counts.
  `safeCleanup` reports a new `cascadeGone` list (owned processes ended
  with a terminated ancestor) instead of counting them as natural exits;
  diagnostic evidence adds `cleanupCascadeGone`.
- Diagnostic report metadata: tool 0.3.0, schema 3, assignment `002.3`
  from one constant, `source` block (Git revision only when read from
  `.git`; platform-independent source fingerprint), `osVersion`.

#### Added
- `npm run verify:windows` (`tools/diagnostics/verify-windows.ts`):
  prerequisites, typecheck, diagnostics, test suite, consolidated
  sanitized summary; the test suite is not run while diagnostic fake
  processes are unresolved.
- `tools/diagnostics/source-info.ts`.
- Regression tests: T1 native-path subtest, T32 emulated Windows
  cascade, diagnostics source identification, verification-summary
  parsing (140 tests in total).
- `docs/research/windows-job-objects.md` (recommendation only; no Job
  Object implementation).

### Assignment 002.2 — Final diagnostic ownership safeguard (on PR #2, in review)

#### Changed
- `src/m0/owned-processes.ts`: a process whose ownership rests only on
  its own PID-file claim (`claim-time`), or whose identity was never
  captured, is never force-terminated. It is observed until its bounded
  lifetime ends (deadline plus grace, capped) and its natural exit is
  verified. The cleanup report separates forced, natural and
  already-gone processes and lists ownership-uncertain PIDs.
- `test/fixtures/fake-provider.mjs`: `--lifetime <ms>` (1 to 120 s),
  passed to every descendant including detached ones, plus a hard-cap
  exit timer for every scenario. `crash-host.ts` passes a lifetime to its
  fakes.
- `tools/diagnostics/`: fake trees get explicit lifetimes (tree 60 s,
  breakaway 20 s, parent crash 90 s). `sessionCleanup` evidence adds
  `cleanupForcedGone`, `cleanupNaturalGone`, `ownershipUncertain` and
  `naturalObservationMs`.
- Tests T15b, T25, T27 and T31 were adapted to the rule (none weakened).

#### Added
- Test T32 (claim-time ownership restriction, 5 cases).

### Assignment 002.1 — Execution safety and recovery corrections (on PR #2, in review)

Corrections for review findings F-001 to F-005 at `559233f`; record in
`docs/reviews/M0/PR-002-review-dispositions.md`.

#### Added
- `src/m0/owned-processes.ts`: identity-safe bookkeeping and cleanup
  of fake-provider processes (identity captured at claim time,
  ownership graded, kill only on a matching start token, results split
  into attempted / confirmed gone / still alive / refused) (F-001).
- `tools/diagnostics/session.ts`: diagnostic-session execution safety.
  Unresolved processes block later process-starting checks, which are
  reported as skipped (F-005).
- Tests T25 to T31 (37 new test cases): `t25-t26-process-identity`,
  `t27-interrupted-launch`, `t28-t29-journal-integrity`,
  `t30-t31-diagnostic-session`.
- `docs/reviews/M0/PR-002-review-dispositions.md`.

#### Changed
- `src/m0/process-tree.ts`, `src/m0/types.ts`: process states are now
  `alive | dead | reused | unverified | inspection-failed`. Unverified
  or uninspectable processes are never signalled. The root may be
  signalled through its owned, unreaped child handle. Evidence adds
  `uncertain` and `rootAuthority` (F-002).
- `src/m0/attempt-registry.ts`: `dispatch`, `spawn` (PID) and
  `identity` journal entries; recovery classifies interrupted attempts
  (never-dispatched, launch-unaccounted, identity-unrecorded, running)
  and blocks on the uncertain ones. Operator acknowledgement requires a
  note. Journal integrity checking distinguishes an incomplete final
  write from corruption; both block and the evidence is preserved
  (F-003, F-004).
- `src/m0/spawn-attempt.ts`: dispatch journaled before `spawn()`, PID
  journaled synchronously after it, owned-handle authority passed to
  termination, uncertain targets recorded as unresolved. Test-only
  fault hooks (F-002, F-003).
- `tools/diagnostics/checks.ts`, `report.ts`, `run.ts`: identity-based
  survivor checks and cleanup, a per-check `sessionCleanup` evidence
  field, and an "Execution safety" report section. Report schema 2,
  tool version 0.2.0 (F-001, F-005).
- T14, T15, T22, T16 to T18 and the diagnostics report test were
  updated to the new APIs and identity-based checks (no assertion
  removed or weakened).
- `PROJECT_STATUS.md`, `CLAUDE.md`, `README.md`, the cloud evidence and
  the Windows verification guide were updated for 002.1. M0A remains
  pending.

### Assignment 002 — M0A offline execution harness and diagnostics (pull request in review)

#### Added
- `package.json`, `package-lock.json`, `tsconfig.json`: Node.js 24 LTS
  target, strict TypeScript, native `node:test`; zero runtime
  dependencies; development dependencies `typescript` 6.0.3 and
  `@types/node` 24.19.5 (lockfile committed).
- `src/m0/`: offline execution harness — executable resolution,
  child-environment allowlist, billing guard, single launch path
  (`shell: false`), process-tree observation and termination (POSIX
  process groups; Windows `taskkill /T /F` with identity checks),
  attempt registry with journal, output parsers, redaction, and
  independent Council input snapshots.
- `test/fixtures/fake-provider.mjs`, `test/fixtures/crash-host.ts` and
  hand-written provider output fixtures (documented shapes; Grok
  provisional).
- `test/m0a/`: tests T1 to T24 plus diagnostic report tests.
- `tools/diagnostics/`: `npm run diagnostics` (offline checks;
  sanitized Markdown and JSON reports in `diagnostics-output/`) and
  `npm run test:report` (sanitized copy of the test output).
- `docs/milestones/M0-plan.md`: approved M0 plan (Assignment 001
  proposal preserved, with Assignment 002 decisions and review
  dispositions).
- `docs/milestones/M0A-windows-verification-guide.md`: step-by-step
  Windows verification guide.
- `docs/reviews/M0/`: review outcomes and cloud evidence.

#### Changed
- `PROJECT_STATUS.md`: PR #1 merged; Boardroom-v0.3.md approved
  baseline; v0.2 historical; Assignment 001 complete; Assignment 002
  active; M0A pending until cloud and Windows verification are
  accepted.
- `CLAUDE.md`: approved-baseline wording; M0A commands.
- `ROADMAP.md`: approved status; milestone state table; links to the
  M0 plan and Windows guide.
- `README.md`: status corrected (approved baseline; M0A tools exist;
  application still not implemented).
- `.gitignore`: `diagnostics-output/` (`node_modules/` was already
  ignored).

#### Unchanged
- `Boardroom-v0.2.md` and `Boardroom-v0.3.md` (historical
  specification texts are not edited).

#### Not implemented
- The Boardroom application (no server, database, UI, conversation
  engine or provider adapters), M0B live provider verification,
  provider version checks, ACP, and any Windows Job Object helper.

### Assignment 000.3 — repository baseline (merged in PR #1, 2026-12-18)

#### Added
- `CLAUDE.md`: repository operating instructions for Claude, based on
  the Boardroom Project Operating Instructions v1.0 and ADR-001 to
  ADR-004 (Assignment 000.3).
- `PROJECT_STATUS.md`: single authoritative project status; records
  the local Windows environment assessment as partial.
- `ROADMAP.md`: milestones M0A, M0B, M1–M4 (MVP) and M5 (post-MVP)
  with objectives, dependencies, deliverables and acceptance criteria.
- `docs/decisions/`: ADR-001 GitHub workflow and merge authority,
  ADR-002 cloud development and Windows verification, ADR-003 project
  independence, ADR-004 specification version management, plus an
  index.
- `Boardroom-v0.3.md`: master specification revision 0.3, status
  "Pending baseline review", incorporating ADR-001 to ADR-004 and a
  neutral acceptance scenario.
- This changelog.

#### Changed
- `README.md`: expanded with overview, objectives, status, proposed
  architecture, documentation index, workflow and limitations. States
  that the application is not implemented.

#### Unchanged
- `Boardroom-v0.2.md` is preserved as a historical document.

#### Not implemented
- No application code, diagnostic utilities, dependencies, frameworks
  or CI workflows exist.

## 2026-12-18 — Initial repository

### Added
- Initial commit with `README.md`.
- `Boardroom-v0.2.md`: master specification revision 0.2 ("Proposed
  revision 0.2").

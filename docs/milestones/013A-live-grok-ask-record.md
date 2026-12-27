# 013A: live Grok Ask

- **Base:** `main` at `524e7f6f102cbc63c7fefda47c8a3aa38b5ea89d`, fingerprint `30c7eda788f5d1f1` (338 files), both
  recomputed and as named in the assignment. **Branch:** `claude/project-thread-8zfy6g`
- **Source fingerprint:** `ff4487b7356075ca` (344 files) as merged in PR #42 (`376133a`); `7f5a09d507331db8` (344 files) after 013A.2 (section 13)
- **Zero provider calls. No provider program was started.** Cloud only, simulated Grok, Codex and Claude.
- **Grok is off.** Execution approval: none. Sign-in: not confirmed. Model: unset. Budget: 0.
- Related: [ADR-011](../decisions/ADR-011-grok-subscription-use.md) (D8 for Grok, Proposed),
  [Windows procedure](013A-windows-grok-procedure.md),
  [first live Codex Ask](../reviews/M0B-prep/013A-first-live-codex-ask-evidence-record.md)

**The one thing that may stop Grok:** the installed Grok Build 2.0.25 says that it needs a "unified X
Subscription". An older SuperGrok plan may be refused (section 4). Everything else in this assignment is done.

## 1. What was built

Grok is the third provider on the existing live path. Gate, adapter, attempt folders, launcher, journal and
cleanup are the same code as for Claude and Codex. No native binary and no home-creation code changed.

| Topic | Result |
|---|---|
| Authorization | `GROK_LIVE_AUTHORIZATION` is separate. Claude's and Codex's values and arguments are unchanged |
| Budget | Counted per provider over all time in the one attempt journal. Existing use is preserved |
| Unpacked programs | New check (`src/live/program-parts.ts`): Grok is more than one program (section 3) |
| Answer rules | `parseGrokLive`, fixed reasons, the program's own messages are never shown |
| Database | Migration 5: a live run is one Ask to Claude, Codex or Grok. No existing row changes |
| Browser | Live + Ask offers all three; Council stays simulated. Simulated start-up stays the default |
| Limits | 120 s for Grok, 360 s overall, no shared history, no project files, one active discussion |

## 2. Decisions for Eric

| # | Decision | Recommendation |
|---|---|---|
| 13A-1 | **Which plan does your Grok account have?** An "X Subscription" (Plus, Premium, Super, Ultra) or the older SuperGrok? | Look at the account page. This costs nothing and decides the rest |
| 13A-2 | If it is the older SuperGrok: try the program's own "Use your SuperGrok" choice, or wait | Try it once at the sign-in. If it is not offered, **keep Grok off**. Do not unify for Boardroom alone: it replaces your plan permanently and needs a checkout |
| 13A-3 | **D8 for Grok** ([ADR-011](../decisions/ADR-011-grok-subscription-use.md)): is this personal use acceptable, with an open question about xAI's rules? | Accept under the same conditions as for Claude and Codex, or ask xAI first. Needed before the sign-in |
| 13A-4 | ~~Publisher `X Corp.` as expected signer (section 3)~~ | **Accepted by the Architect** (Review 054). It is not permission to run Grok |
| 13A-5 | Create the Grok folder; unpack; sign in ([procedure](013A-windows-grok-procedure.md)) | One sitting, each part with its own authorization |
| 13A-6 | Model and effort (section 8) | `grok-4.7`, effort `low` |
| 13A-7 | Grok budget | 3 launches over all time. The first real answer may be withheld (G-1) |
| 13A-8 | May Grok keep its sign-in, and its own copy of each conversation, in its dedicated folder? | Yes; Grok Build has no option to switch the copies off |

## 3. The program

The published Windows file was downloaded from xAI's official release storage, hashed and searched as bytes.
While looking through the unpacked parts, a version query of the bundled Windows `node.exe` was tried on
Linux; its result was not used, and a Windows file is not expected to start there. No Grok program was started.

| Item | Finding | Kind |
|---|---|---|
| `grok.exe` 2.0.25 | SHA-256 `A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3`: the published value, the downloaded file and Eric's file are the same | Fact |
| Signer | `X Corp.`: the signer that xAI's own Windows installer accepts, and what the Architect saw. xAI documents no publisher name | Fact |
| **More than one program** | `grok.exe` contains an archive of 670 files (about 412 MB): Node.js, Deno, a background service, search and sandbox helpers. It unpacks them once and starts them for a question | Fact |
| Default place | The personal folder `%USERPROFILE%\.grok\runtime`, shared with every other use of Grok | Inferred from the program |
| Other downloads | Updates, Git for Windows and further helpers can be fetched | Fact |
| Approval | **None.** `APPROVED_EXECUTABLE_IDENTITIES` has no Grok entry | |

**A reliable approval therefore needs two identities:** `grok.exe`, and the exact set of unpacked files.
Boardroom points Grok at a folder inside the dedicated home (`GROK_AGENT_HOST_RUNTIME_DIR`) and compares every
file with the checksum list inside the approved `grok.exe` (list SHA-256
`0bbbb6b6693fcdaa8cfdc160b9edc2b9bbeea97af08c6b06da482de00541c117`). A missing, extra, changed or linked file
blocks. This is checked at readiness, right before the launch and after the attempt. The variable is named in
the program's messages but **not in its guide**; whether it works as expected is seen in the Windows procedure.

## 4. Subscription and terms

| Finding | Kind |
|---|---|
| The program contains: "This new version of Grok Build requires you to be on a unified X Subscription plan. … or keep using the old Grok Build TUI through December 31, 2026. After that, moving to a unified plan will be required" | Fact (text in 2.0.25) |
| It also contains "Your SuperGrok subscription doesn't cover this account" | Fact (text in 2.0.25) |
| A user reports that an active SuperGrok plan with usage left was refused by 2.0.15 ([issue](https://github.com/xai-org/plugin-marketplace/issues/2565)); no official answer seen | Report by a third party |
| [The pricing page](https://docs.grok.com/x-subscription/pricing) says older plans continue unless changed. It does not mention the December 31 date | Fact |
| The guide describes "Use your SuperGrok": the existing plan, without unifying. It is off by default, can be switched off by xAI, and is offered only in Grok's own window | Fact (guide). Whether Eric sees it: **unknown** |
| Unifying is permanent, ends the old plan and goes through a checkout ($8, $30, $100 or $200 a month) | Fact. **Not authorized** |
| The old program 1.0.116 still accepts older plans, by the program's text until December 31 only | Fact (text). Not built: it would last days |
| Browser sign-in is the documented method; `-p` (one question from a script) is documented and uses it | Fact |
| On an X Subscription, one weekly allowance is shared by Grok and Grok Build for xAI's own models. Extra credits and Auto Top-up are used only beyond it. Other companies' models cost credits from the first use | Fact |
| Whether xAI's rule against "unauthorized automated … means" concerns this use | **Unresolved**, see [ADR-011](../decisions/ADR-011-grok-subscription-use.md) |

Boardroom never uses an API key, buys usage, tops up or changes a plan. A refused plan is shown as "your plan or
workspace may not use this", not as a used-up limit. xAI's legal pages now belong to "SpaceXSI"; Boardroom
says xAI, as the product pages do.

## 5. The command line

`src/live/grok-arguments.ts`. The question goes in through **standard input only**. This is documented ("-p"
without a text reads it), so ACP, the more complex alternative, is not needed.

| Argument | Purpose |
|---|---|
| `-p` (last), `--verbatim` | One question from standard input, unchanged |
| `--output-format streaming-messages-json` | Structured events that name sign-in kind, tools, model and end |
| `--model`, `--effort low`, `--max-turns 1` | One approved model, one turn; there is no fallback |
| `--tools todo_write`, `--disallowed-tools …`, `--deny …` | One harmless tool allowed, all known others removed, every kind of action denied |
| `--permission-mode dontAsk` | Whatever would need approval is refused. It approves nothing |
| `--disable-web-search --no-subagents --no-plan --no-memory --no-wait-for-background` | None of these functions |
| `--no-auto-update` | No update during the attempt |
| `--system-prompt-override` | The fixed text shown to Eric. **An instruction, not a security boundary** |

Never used: `--allow`, `--always-approve`, `--yolo`, `--trust`, `--add-dir`, `--resume`, `--continue`, an API
key. Sources: [overview](https://docs.grok.com/build/overview), [reference](https://docs.grok.com/build/cli/reference),
[headless](https://docs.grok.com/build/cli/headless-scripting) and the guide inside 2.0.25.
**The effect of the arguments was not observed.**

## 6. The dedicated folder

`%LOCALAPPDATA%\Boardroom\providers\grok`, created by the unchanged 010A initializer beside the two others.
Boardroom writes its marker and `config.toml` (template `grok-config-v2`; no Grok folder exists yet, so nothing
has to be migrated). `%USERPROFILE%\.grok` is never read or copied.

| Settings in `config.toml` | Reason |
|---|---|
| `auto_update=false`, `preferred_method="oidc"`, `max_retries=0` | No update; browser sign-in only, never a key; no repeated call |
| Web search and fetch, memory, workflows, goals, subagents, connectors, image and video, titles, recaps, shared service: off | No action, no second model call, nothing left running |
| Claude, Cursor and Codex compatibility: off | No foreign instructions |
| `xai_subscription_route=true` | Lets an existing SuperGrok be chosen, if offered |

| Names in the folder | Effect |
|---|---|
| `auth.json`, its exactly named locks and sign-in companions, version, model list, logs, sessions, `runtime` | Grok's own; accepted by exact name, never opened (except `runtime`, compared file by file) |
| `AGENTS.md`, `skills`, `plugins`, `hooks`, `memory`, `mcp.json`, `managed_config.toml`, `requirements.toml` and similar | Configuration: blocks |
| Everything else, also `bin`, `downloads`, `vendor` | Blocks until reviewed |

**The real names are not observed yet**; the procedure lists them once. Outside the folder, `%ProgramData%\Cursor`
and `%USERPROFILE%\.cursor\hooks.json` block Grok, because the unified program reads them too. Any `XAI_*`,
`GROK_*` or credential-like `CURSOR_*` name in the starting window blocks Grok only.

## 7. Limitations

| # | Limitation | Practical consequence | Answer |
|---|---|---|---|
| G-1 | Everything about 2.0.25 comes from its text, not from a run | **The first good answer may be withheld** (file names, tool list, model name, output form) | Fixed reason shown; a budget above 1 |
| G-2 | The program may still offer its model tools in spite of the switches | An answer is withheld if any tool that could act is offered or used | The switches are not a sandbox; Boardroom's folder and process containment stay the boundary |
| G-3 | Node's compile cache lies beside the unpacked programs and is not compared | Someone who can already write in Eric's private folder could change it | Private folder only |
| G-4 | Hosted connectors are not listed in Grok's output | They are switched off, but Boardroom could not see one | Off in the settings; any use is withheld |
| G-5 | Grok names a model itself; nobody else confirms it | "The program says it was this model" | Must be exactly the approved one in all places |
| G-6 | xAI's service may repeat a request by itself | "No automatic retry" is true for Boardroom and the settings, not for the service | One launch, 120 s, one turn |
| G-7 | The output shows "not an API key", but not which plan paid | Plan and charges are visible only on the account page | Procedure: look before and after |
| G-8 | xAI can change some settings from its side | A switch could stop working | Checks before, after and in the answer |
| G-9 | Grok saves its own copy of every conversation; there is no switch | A second copy lies in the dedicated folder | Said in the confirmation. Deleting a channel does not delete it |
| G-10 | About 412 MB are read three times per question | A few extra seconds; Boardroom's page can pause briefly | None needed |
| G-11 | A Grok process that cannot be accounted for blocks **all three** providers | Claude and Codex pause too | Intended: shared evidence |

## 8. Model recommendation (not authorized)

| Model | For |
|---|---|
| **`grok-4.7`, effort `low`** | **Recommended.** Grok Build's own recommendation, part of the included allowance, suited to a later Council. `low` is the lowest of four levels (default `high`) and gives the quickest answer with the least use |
| `grok-4.6`, `grok-4.5` | Older; `grok-4.6` has the same list price |
| Any `-fast` variant | Refused by Boardroom: twice the list price |
| Other companies' models | Refused by Boardroom: cost credits from the first use |

Source: Grok Build model pages, updated 2026-12-17. Whether Eric's plan lists the model is seen only after the sign-in.

## 9. What needs Windows, and what does not

| Accepted evidence | Changed files it uses | Repeat? |
|---|---|---|
| S3 (008G), work root (009C) | None that run; version labels and wording | No |
| Claude and Codex folders and sign-ins | None in the creation code; their templates and file rules are unchanged | No |
| Attempt isolation (010D and regression) | Harness: one more provider name and output form; child environment: one variable for Grok only. Folder, launcher, process and cleanup code **unchanged** | **No.** Accepted by the Architect where dependencies are unchanged (Review 054) |
| First live Claude and Codex Asks | Arguments, approved values and answer rules unchanged | No new question. One "Check readiness" each, free |

**New, needs Windows:** Grok found and recognized; its folder; whether it unpacks into that folder and all 670
files match; the sign-in and plan; the real file names; later, one real answer. Also new: Grok starts several
programs. The accepted containment covers child processes, but this set was not seen on Windows.

## 10. Tests

Linux, Node.js 24, final code of 013A.1, each suite run once.

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | 195 / 0 / 1 |
| `npm run test:readiness` | 432 / 0 / 6 |
| `npm run test:s3` | 1055 / 0 / 3 |
| `npm run test:ci`, `npm run test:attempts` | 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0 / 0, 25 / 0 / 0 |
| `npm run test:live` | 131 / 0 / 0 |
| `npm run test:e2e` | 18 / 0 / 0 |

The five suites of `test:all` were run one by one. New: LV-66 to LV-86, E2E-L9 to E2E-L11, one R38 case (Grok
beside two signed-in folders). Changed on purpose: the Grok publisher case in R05, the exact template line
excluded in R10, LV-30, LV-61 and E2E-L2/L6, which expected Grok to be unavailable. **Not covered:** real Windows, the real Grok,
real output, sign-in, plan, billing.

A folder that is only in use when the attempt ends is recorded and removed at a later start; the accepted
answer stays (the rule of 010B). A folder that may not be cleaned withholds the answer. LV-81 covers both.

## 11. Remaining blockers

1. The plan question (13A-1, 13A-2). Only Eric's account can answer it.
2. D8 for Grok (13A-3).
3. The Windows session, then a small pull request with the approved values.

## 12. 013A.1: corrections after Architect Review 054

Reviewed head: `944875f75e861244c090a5743831f3acbad078da` (fingerprint `3f0b07b1725c0ffa`, 343 files), conditionally approved.

**Architect decisions:** `X Corp.` accepted; Windows isolation evidence carries forward where dependencies are
unchanged; separate authorization per provider accepted; Grok stays disabled. Plan eligibility and D8 stay
unresolved. No plan unification or purchase. Grok's own copy of each conversation stays Eric's decision (13A-8).

### A-054-01: how the answer ended

The finding was right: only the result was asked, so an answer whose own line said "refused" or "cut off" passed.
Now `grokAnswer` hands over its stop reason and `parseGrokLive` compares both. A tool is still named first.

| Answer line and result | Outcome |
|---|---|
| Both `end_turn` | May be a reply; all other rules still apply |
| Both `refusal` | "Grok declined"; never an answer |
| Both `max_tokens` or both `model_context_window_exceeded` | Withheld: cut off |
| `tool_use` in either | Withheld: tool requested |
| Missing or null in either | Withheld: `stop-reason-missing` |
| Different values | Withheld: `completion-contradictory` |
| The same other value | Withheld: `stop-reason-unexpected` |

**Why a missing value is refused.** The guide inside Grok Build 2.0.25 says that this output matches the Messages
format "exactly" and names `stop_reason` as part of it, shows the field on the answer line and on the result, and
allows null only for the neighbouring field `stop_sequence`. No case with a missing value on an answer line is
described. The guide also says that a response without content has no answer line. In that one case the result
alone decides, and it can only end as refused, cut off or `answer-missing`.
**Consequence:** if the real program leaves the field out in spite of its guide, a good first answer is withheld
(G-1) with the fixed code, and the rule is reviewed with that evidence. Withheld text is not kept or shown.

LV-85 checks 169 combinations of both places; two LV-74 cases run the contradiction through the whole path. Two
older expectations that had called a contradictory pair a refusal were corrected.

### A-054-02: the database

The procedure named the wrong folder. The database is in the **original 011B folder**; 012B used it through `--db`.
Step 14 is now one block that starts Boardroom only if every check passed. It stops when the database is missing or in
use, a `-journal`, `-wal` or `-shm` file exists, a backup with that name exists, the copy fails, or a hash differs.
Session 2 uses the same block. No production code changed. The block was run with PowerShell 7.4 on Linux with
synthetic files, the start replaced by a printed word: one good case and nine stop cases behaved as written.
**Not run in Windows PowerShell 5.1.**

### A-054-03: every unpacked file, before the sign-in

`npm run grok:parts` (`tools/grok-parts/run.ts`) hashes the installed `grok.exe` and calls the existing
`programPartsProblem`. It has no options, starts and writes nothing, and prints one line without a path. The
procedure uses it in step 10, before the sign-in, and again in step 13, after it. LV-86 covers it with synthetic files.

| What it cannot show | Answer |
|---|---|
| The unpacking itself runs `grok.exe` before the files can be compared | Hash and signature of `grok.exe` are checked first (step 5) |
| It looks at one moment | Boardroom repeats the check at readiness, before the launch and after the attempt |
| Node's compile cache is not compared (G-3) | Private folder only |
| It does not check the folder's permissions or the signature | Readiness does |

### Files and versions

New: `tools/grok-parts/run.ts`. Changed: `src/m0/output-parse.ts`, `package.json` (one command), three test files,
documents. No new dependency, no database, home, launcher or approval change. Version labels stay at 013A.

## 13. 013A.2: the real layout of the unpacked programs

Base: `main` at `376133aa74e50bc09d10af19919a580397f5d641`. Fingerprint: `7f5a09d507331db8` (344 files). **Zero provider calls; no
Grok program was started.** The Architect inspected the real folder: all 670 files match, but `grok:parts` said
`parts-changed`, because the check expected the simulated layout: no marker files, any folder name.

### What the additional files are

The published `grok.exe` (same SHA-256) was downloaded again, its archive extracted, and its machine code read.
Nothing was executed.

| Object | Purpose | Kind |
|---|---|---|
| Folder `a559578b…b5401` | Its name is the SHA-256 of the archive inside `grok.exe`. Recomputed: identical | Fact |
| `.lock-<folder>` | Empty. Grok holds it while a copy is unpacked, used or removed | Fact (program code) |
| `.host-<folder>@windows@<computer name>@@<machine id>` | Empty. Its time records when this computer last used the copy; needed to remove old copies. The last part is Windows' own `MachineGuid`: **a personal identifier** | Fact (program code) |
| `.unpacked` | One line per file: size, time in nanoseconds, name. Written after Grok checked all files. While it fits, Grok does not check or unpack them again | Fact (program code) |

**Is `.unpacked` stable?** No. It holds the times of that unpacking, so its hash differs on every computer and after every
unpacking; it was **not** pinned. Its size is predictable: a list built here for the 670 real files has exactly
58,886 bytes, as on Eric's PC. **Does it influence execution?** It is never run and names no program. It only decides
whether Grok trusts the files that are there, so Boardroom never relies on it: it hashes every file itself.

### The corrected check

| Rule | Result if broken |
|---|---|
| Exactly three entries: the folder named after the reviewed archive, its lock, one host marker | `parts-layout` |
| Lock and host marker: plain, empty, one name, the same folder name inside; computer name and machine id only in their exact form | `parts-layout` |
| Checksum list hash, all 670 files by SHA-256, no other file, no link, `.unpacked` plain and at most 1 MB (unchanged rules) | `parts-changed` |
| `.unpacked` names exactly the 670 files, each once, with its present size and time | `parts-record` |

The archive hash is now pinned beside the checksum list. This is stricter than before: any folder name was accepted.
The three codes show what failed; no message contains a path, computer name or machine id. Only the times of
the two marker files are ignored, because every use changes them.

**Tests:** LV-87 (layout, 37 refusals), LV-88 (Grok's list, 20 refusals), LV-69, LV-75, LV-77 and LV-86 extended, all
with synthetic names. In addition, not part of the suite: the 670 real files, extracted here with synthetic marker files, pass.
**Not seen:** the corrected check on Eric's PC.

### Further incompatibilities to expect

| # | What | Effect | Answer |
|---|---|---|---|
| G-12 | The sign-in step assumed the window of the unpacking. In a new window Grok would use the **personal** folder | Sign-in in the wrong place | Corrected: step 11 sets both names and checks first |
| G-13 | Grok's own window (step 12, older SuperGrok only) may save a setting, or create `worktrees`, `trace-exports` or another unreviewed name | Readiness blocks Grok | Step 13 lists the names; a reviewed name is added in the next pull request |
| G-14 | Renaming the PC or a new Windows installation adds a second host marker | `parts-layout` | Needs a review; delete nothing |
| G-15 | Copying or restoring the folder changes the file times | `parts-record`; Grok would unpack again | Do not copy or restore it |
| G-16 | Some unpacked paths are likely longer than 260 characters | Explorer or PowerShell may not show them | Boardroom's check reads them through Node.js, which supports them |

### What needs Windows

Only the [short check](013A-windows-grok-procedure.md#short-check-after-the-merge-of-013a2-reads-only): one read-only command.
No new folder, unpacking, S3 or 010D run: folder creation, attempt folders, launcher and process code are unchanged.

### Tests

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| `npm test`, `npm run test:readiness` | 195 / 0 / 1, 432 / 0 / 6 |
| `npm run test:s3`, `npm run test:ci`, `npm run test:attempts` | 1055 / 0 / 3, 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0 / 0, 25 / 0 / 0 |
| `npm run test:live`, `npm run test:e2e` | 133 / 0 / 0, 18 / 0 / 0 |

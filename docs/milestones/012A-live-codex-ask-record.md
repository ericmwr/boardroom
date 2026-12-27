# 012A: live Codex Ask

- **Base:** `main` at `579ed36459acd25df3de71f6ff86d8fd47d83dc9`, fingerprint `f540c5c6fcad6903`, both as named in
  the assignment. **Branch:** `claude/project-thread-ry1cge`
- **Source fingerprint:** `e17f7037656b3ca0` (338 files)
- **Zero provider calls. No provider program was started.** Cloud only, simulated Codex and Claude.
- **Codex is off.** Execution approval: none. Sign-in: not confirmed. Model: unset. Budget: 0.
- **Assignment text:** the message ended in section 15 after "1. Base revision, head revision and fingerprint."
  The rest of the list follows the reporting rules in `CLAUDE.md`.
- Related: [ADR-010](../decisions/ADR-010-codex-subscription-use.md) (D8 for Codex, Proposed),
  [Windows procedure](012A-windows-codex-procedure.md),
  [first live Claude Ask](../reviews/M0B-prep/012A-first-live-claude-ask-evidence-record.md)

## 1. What was built

One live path for two providers. `src/live/profile.ts` holds everything that differs (program, arguments,
answer rules, authorization, outside settings); gate, adapter, attempt isolation, launcher and journal are the
same code as for Claude. Claude's arguments, approved values and answer rules are unchanged.

| Topic | Result |
|---|---|
| Authorization | `CODEX_LIVE_AUTHORIZATION` is separate from Claude's. A missing Codex step blocks Codex only |
| Budget | Counted per provider: the higher of attempt journal and database, over all time. Journal entries now name the provider; older entries without a name count as Claude, the only program that could be started then |
| Confirmation | The approved text names its recipient, so an approval for one provider cannot be used for the other |
| Database | Migration 4: a live run is one Ask to Claude or Codex. No existing row changes |
| Browser | Live + Ask offers Claude or Codex; Grok and Council stay simulated |
| Limits | 120 s for Codex, 360 s overall, no shared history, no project files, one active discussion |

## 2. Decisions for Eric

| # | Decision | Recommendation |
|---|---|---|
| 12A-1 | **D8 for Codex** ([ADR-010](../decisions/ADR-010-codex-subscription-use.md)): is this personal use acceptable, with the open question about the terms? | Accept under the same conditions as for Claude. Needed before the sign-in, because that already runs Codex |
| 12A-2 | Publisher `OpenAI OpCo, LLC` as the expected signer of Codex (section 3) | Confirm. **Merging this pull request confirms it.** It is not permission to run Codex |
| 12A-3 | Create the Codex folder, then sign in ([procedure](012A-windows-codex-procedure.md)) | One sitting, each part with its own authorization |
| 12A-4 | Model and effort (section 8) | `gpt-6.2-sol`, effort `low` |
| 12A-5 | Codex budget | 3 launches over all time. The first real answer may be withheld (section 7, X-4), so 1 is tight |
| 12A-6 | May Codex keep its own sign-in session in its dedicated folder (E-9 was decided for Claude)? | Yes; without it, no subscription use |
| 12A-7 | **Architect:** AM-6 (Codex's sandbox may change permissions of its work folder) | No exception. Codex gets no command tool, so its sandbox setup has no reason to run. If it does change the folder, the check after the attempt withholds the answer and keeps the folder for review |

## 3. The program

| Item | Finding |
|---|---|
| Package | `@openai/codex` 0.180.0; the Windows part is `0.180.0-win32-x64`, published 2026-12-23. The downloaded package matches the registry's integrity value |
| `codex.exe` | SHA-256 `1CED3037C27AB68BD7E53E7EF5801293FEA743EC7474B6318D2788C8D0BBF9A2`: **the same as on Eric's PC** |
| Signer | `OpenAI OpCo, LLC`, issued by a Microsoft ID Verified authority. Read from the file's certificate; the signature's validity was checked by the Architect on Windows, not here |
| Approval | **None.** `APPROVED_EXECUTABLE_IDENTITIES` has no Codex entry |

The file was downloaded, hashed and searched as bytes. It was never started. Boardroom starts this native file
directly, never the npm script, and checks the identity again right before each launch.

## 4. The command line

`src/live/codex-arguments.ts`. The question goes in through standard input only.

| Argument | Purpose |
|---|---|
| `exec`, `--json`, `-` | One question, structured events, question from standard input |
| `--strict-config` | Codex refuses to start if it does not know one of the settings |
| `--ephemeral`, `history.persistence="none"` | No saved conversation; nothing is resumed |
| `--ignore-user-config`, `--ignore-rules` | No settings or rules from the folder; Boardroom's settings are passed directly |
| `--skip-git-repo-check`, `project_doc_max_bytes=0`, `project_root_markers=[]` | Runs in the empty attempt folder, no repository and no `AGENTS.md` |
| `--sandbox read-only`, `approval_policy="never"` | Strictest sandbox; nothing can ask for more |
| `--model`, `model_reasoning_effort="low"` | The one approved model; there is no fallback option |
| `forced_login_method="chatgpt"`, `cli_auth_credentials_store="file"` | ChatGPT sign-in only, kept in the dedicated folder |
| `web_search="disabled"` and 16 features off | No command tool, image reader, code mode, apps, plugins, hooks, memories, goals, browser, computer use, image creation or skill installs |
| `agents.enabled=false`, `skills.*` off | No further agents and no skills |
| `developer_instructions` | The fixed text shown to Eric. **An instruction, not a security boundary** |

Never used: `--full-auto`, any `--dangerously-*` flag, a wider sandbox, `resume`, `--search`, `--add-dir`,
another model provider, an API key.

Sources (read 2026-12-27): OpenAI's Codex documentation on
[non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode),
[configuration](https://learn.chatgpt.com/codex/config-file/config-reference),
[commands](https://learn.chatgpt.com/codex/developer-commands?surface=cli) and
[authentication](https://learn.chatgpt.com/docs/auth). All 16 feature names exist in the 0.180.0 program.
**The effect of the settings was not observed.**

## 5. The dedicated folder

`%LOCALAPPDATA%\Boardroom\providers\codex`, created by the unchanged 010A initializer beside Claude's folder.
Boardroom writes two files there: its marker and `config.toml`. It never opens anything else.

| Kind | Names | Effect |
|---|---|---|
| Boardroom's own | Marker, `config.toml` | Must be unchanged byte for byte |
| Codex's own | `auth.json`, `installation_id`, `models_cache.json`, `version.json`, `cloud-config-bundle-cache.json`, `cap_sid`, `history.jsonl`, `session_index.jsonl`, `rollout-maintenance.lock`, `log`, `sessions`, `archived_sessions`, `shell_snapshots`, `tmp`, `.tmp`, `.sandbox*`, numbered databases such as `state_5.sqlite`, and `skills` if it holds only `.system` | Accepted by name, never opened |
| Configuration | `AGENTS.md`, `rules`, `hooks`, `prompts`, `agents`, `plugins`, `memories`, `*.config.toml`, `managed_config.toml`, `requirements.toml` and similar | Blocks |
| Anything else | | Blocks until reviewed |

The list comes from documentation and from names in the program. **The real set is not observed**, so the
procedure lists the names once after the sign-in. `%USERPROFILE%\.codex` is never read, copied or used.

**The conflicting name.** The name reported earlier is `OPENAI_API_KEY`. OpenAI does not document whether such a
key or the saved ChatGPT sign-in wins, so Boardroom refuses to guess: any `OPENAI_*` or `CODEX_*` name in the
starting window blocks Codex, not Claude. An existing `CODEX_HOME` is replaced for the launch and only noted.
The solution is to remove the name **in the one window that starts Boardroom**; Eric's permanent settings and
other projects are untouched ([procedure, part 1](012A-windows-codex-procedure.md#part-1-a-clean-window)).

## 6. Which answers are accepted

Exactly one thread, one turn, one finished answer, valid counters, exit code 0, in the published order. Any tool
trace, second answer, unknown event, unexpected warning, contradiction, cut-off or malformed line withholds the
answer with a fixed reason. Reasoning is discarded and never stored. Raw output is never shown.

| Evidence | Claude | Codex |
|---|---|---|
| Which model answered | Claude Code names it; it must be exactly the approved one | **Codex does not say.** Stored as "requested". A reported switch to another model withholds the answer |
| Completion | Turn count, stop reason, no pending tool | One `turn.completed` as the last event, with counters |
| Missing sign-in | In the structured result | Only in the error text, which is matched and never shown |
| Refusal | Successful result with a refusal mark | A failed turn with an error exit |

## 7. What cannot be enforced

| # | Limitation | Practical consequence | Smallest defensible answer |
|---|---|---|---|
| X-1 | Codex reports no model name | A silent switch on OpenAI's side would not be seen | Name the model exactly, refuse a reported switch, say "requested" everywhere |
| X-2 | Codex still offers the model a tool or two (file patch, code mode) although they are switched off or cannot run | The model could try one | Read-only sandbox, no host program, and any trace withholds the answer |
| X-3 | Codex repeats its own network requests (default 4 requests, 5 streams); not adjustable for ChatGPT sign-in | "No automatic retry" is true for Boardroom, not inside Codex | One launch, 120 s, one accepted turn. A reported interruption withholds the answer |
| X-4 | Warning text, strict settings and answer format come from documentation and the program file, not from a run | **The first good answer may be withheld** | Fixed reason shown; a budget above 1 |
| X-5 | Registry policies and settings sent by OpenAI to managed workspaces are not visible to Boardroom | They could change Codex | The procedure looks at the registry; a personal Plus plan has no workspace administrator |
| X-6 | The sandbox does not hide files from reading | A command tool could read personal files | No command tool is available; any use withholds the answer |
| X-7 | `%USERPROFILE%\.agents\skills` is a shared skills location | Personal skills could be listed to the model | Skill instructions are switched off |
| X-8 | Codex can use account credits when plan limits are reached | A charge against credits | Eric confirms: no credits, no automatic top-up |
| X-9 | Codex keeps its own logs and state in the dedicated folder | Technical traces may stay there | The folder is private to Eric; Boardroom never reads them |
| X-10 | A Codex process that cannot be accounted for blocks **both** providers | Claude pauses too | Intended: the attempt folders are shared evidence |

The known limits of the live path (011A record, section 4) also apply.

## 8. Model recommendation (not authorized)

| Model | For | Plus, messages per 5 hours |
|---|---|---|
| **`gpt-6.2-sol`, effort `low`** | **Recommended.** OpenAI's general choice, `low` is its own default, included in Plus, works from client 0.166.0 | 17 to 180 |
| `gpt-6.3-astra` | Most capable; more than a first test needs | 18 to 150 |
| `gpt-6.1-terra` | Lighter and cheaper on limits | 35 to 285 |

Never effort `ultra`: it starts further agents. Sources:
[models](https://learn.chatgpt.com/docs/models), [plans](https://learn.chatgpt.com/docs/pricing), read 2026-12-27.

## 9. What needs Windows, and what does not

Compared with `579ed36` by following the imports of each accepted suite.

| Accepted evidence | Changed files it uses | Repeat? |
|---|---|---|
| S3 (008G) | One type name in `src/m0/types.ts`; nothing that runs | No |
| Work root (009C) | Version labels, readiness wording and the publisher name | No |
| Claude's folder (010C) and sign-in | None in the creation code; Claude's files and rules unchanged | No |
| Attempt isolation (010D and its regression) | Harness: one condition for approved programs, which this suite does not use; journal: one optional field, absent there; answer reader: additions for Codex. Folder, launcher, process and cleanup code: **unchanged** | **Recommended: no.** Decision for the Architect |
| First live Claude Ask | Arguments, approved values and answer rules unchanged; gate and adapter now serve two providers | No new question. One "Check readiness" for Claude, which costs nothing |

**New, needs Windows:** Codex found and recognized; the Codex folder created beside Claude's; the sign-in; the real
names Codex writes; later, one real answer. Both short sessions are in the
[procedure](012A-windows-codex-procedure.md).

## 10. Tests

Linux, Node.js 24, final code, each suite run once.

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | 195 / 0 / 1 |
| `npm run test:readiness` | 431 / 0 / 6 |
| `npm run test:s3` | 1055 / 0 / 3 |
| `npm run test:ci`, `npm run test:attempts` | 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0 / 0, 25 / 0 / 0 |
| `npm run test:live` | 86 / 0 / 0 |
| `npm run test:e2e` | 15 / 0 / 0 |

The five suites of `test:all` were run one by one. An earlier full run used Node.js 22 by mistake and does not
count. It also showed two tests that still expected the old readiness version label; they were corrected before
the run above. The skipped tests need Windows or are skipped as before.

New: LV-43 to LV-61, E2E-L6 to E2E-L8, one R38 case (Codex beside a signed-in Claude folder) and Codex cases in
R01 to R05. **Not covered:** real Windows, the real Codex, real output, the sign-in, billing.

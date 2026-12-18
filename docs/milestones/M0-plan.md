# M0 Plan: Technical Feasibility (approved for M0A)

| Item | Value |
|---|---|
| Project | Boardroom |
| Milestone | M0 (M0A offline feasibility and safety testing; M0B live Windows provider verification) |
| Plan source | Assignment 001 proposal "M0 Technical Feasibility Proposal" (Claude, 2026-12-18), preserved below |
| Reviews | Architectural review by ChatGPT (P1) and independent technical review by Grok (G1). Both approved M0A development. Outcomes: [docs/reviews/M0/](../reviews/M0/README.md) |
| Authorization | Assignment 002 (Eric, 2026-12-18): **M0A implementation approved**. **M0B live provider verification is not authorized.** |
| M0A status | **Technically verified and formally accepted by Eric (Assignment 004A.5), pending the merge of PR #4.** Offline harness verified on native Windows (Assignment 002.4, [evidence](../reviews/M0/M0A-windows-verification-evidence.md)). Unobserved-breakaway containment resolved by the Job Object launcher (004A, 004A.3) and verified in Windows run 4 ([evidence](../reviews/M0/M0A-windows-run-4-evidence.md)) |
| Specification baseline | [Boardroom-v0.3.md](../../Boardroom-v0.3.md) (approved by merge of PR #1) |

This document has two parts:

1. **Approved decisions and review dispositions** (from Assignment 002).
   Where they differ from the proposal text, these take precedence.
2. **The complete Assignment 001 proposal**, preserved unchanged except
   that its headings are demoted by one level so they nest under this
   document. Its section 0 describes documentation conflicts as they
   stood before Assignment 002; those conflicts are corrected in
   Assignment 002.

Evidence labels in the proposal ([DOC], [OBS], [ASSUMP], [VERIFY-WIN],
[OWNER]) still apply. Provider capabilities marked [DOC] are
documentation claims, not verified behaviour; nothing in M0A verifies
a real provider.

---

## Part 1. Approved decisions and review dispositions (Assignment 002)

### 1.1 Approved technical decisions

| Decision | Detail |
|---|---|
| Runtime | Node.js 24 LTS is the target runtime (`engines: >=24.0.0 <25`) |
| Language | TypeScript with strict type checking (`tsc --noEmit`) |
| Tests | Native `node:test` and `node:assert` |
| Dependencies | Zero runtime dependencies. Development dependencies: `typescript` and `@types/node` only. A deterministic `package-lock.json` is committed |
| Execution | Native TypeScript execution (Node.js type stripping); no build step, no alternative runtime or framework |

### 1.2 Additional review conditions (combined ChatGPT and Grok review)

| ID | Condition | How M0A applies it |
|---|---|---|
| A | Dedicated provider configuration directories are approved as an integration strategy for later verification | Simulated only: launches labelled `codex`, `claude` or `grok` must carry a dedicated home (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `GROK_HOME`) pointing to a temporary empty directory, or the billing guard refuses them. No real provider directory is created and no sign-in is started |
| B | Provider version checks are deferred until separately authorized | The diagnostic never runs a provider, including `--version`. Version is reported only when it can be read from the install path, otherwise UNKNOWN |
| C | Software cannot verify all account-side billing settings | Per-provider billing checks are never PASS: FAIL when a routing variable is visible, otherwise UNKNOWN until M0B |
| D | Grok Build: prompt-by-argument is acceptable only for future harmless, short verification phrases; production prompt transmission is unresolved; ACP stdio is to be evaluated before production integration | ACP is not implemented. The billing guard skips only the value of `-p`/`--single` when scanning Grok arguments |
| E | Council execution budget: keep the approved six-attempt limit; no recovery functionality | `COUNCIL_ATTEMPT_LIMIT = 6`; the registry enforces per-run budgets, failures consume budget, nothing is retried |
| F | Cross-session isolation is verified for inputs and processes with fake providers only | T19 and T24 test fake processes and input snapshots. They do not prove real provider session isolation |

### 1.3 Disposition of proposal decisions D1 to D12

| # | Proposal decision | Disposition |
|---|---|---|
| D1 | Approve M0A scope, tests T1 to T24, file list | **Approved** (Assignment 002) |
| D2 | Node.js 24 LTS, zero runtime dependencies, `typescript` and `@types/node`, `node:test` | **Approved** (section 1.1) |
| D3 | Dedicated per-provider home directories (candidate ADR-005) | **Approved as an integration strategy**; simulated in M0A (condition A). No ADR has been written yet |
| D4 | Opt-in `--versions` diagnostic flag | **Deferred** until separately authorized (condition B). Not implemented |
| D5 | Diagnostic never reads provider configuration contents | **Approved** (existence checks only) |
| D6 | `taskkill /T /F` on Windows; Job Object helper only if evidence requires it | **Approved**. No native helper may be introduced; if containment needs Job Objects, document the evidence and recommend a focused follow-up |
| D7 | Account evidence before M0B | Open; required before M0B |
| D8 | Grok prompt mode | Argument mode acceptable for harmless short verification phrases only; production transmission unresolved; ACP to be evaluated (condition D) |
| D9 | Terms interpretation per provider | Open (Eric) |
| D10 | Documentation corrections; v0.3 text unchanged | **Approved and done** in Assignment 002 |
| D11 | M0B call budget (3 echo + 3 cancel) | Not yet authorized. M0B remains unauthorized |
| D12 | PROJECT_STATUS pending decision 2 (operating instructions section 14) | Not addressed in Assignment 002; still listed as open |

### 1.4 Implementation corrections and deviations

Recorded in full in the PR-002 review packet and in
[docs/reviews/M0/M0A-cloud-evidence.md](../reviews/M0/M0A-cloud-evidence.md).
Summary:

1. Diagnostic reports are Markdown and JSON (Assignment 002), not
   `.txt` and JSON (proposal 8.3).
2. Extra pre-dispatch outcomes were added: `rejected_duplicate`,
   `blocked_unresolved_work`, `budget_exhausted`, `run_paused`,
   `rejected_input`.
3. `src/m0/council-input.ts` was added for T24 (the module list had no
   home for it), and `test/fixtures/crash-host.ts` for T22.
4. Billing guard refinement: a credential variable in the parent
   environment blocks launches for the provider it routes to; names
   that route to a different provider are stripped and reported as
   warnings. This keeps T9 (sentinels never leak) and T10 (ambiguity
   blocks) consistent.
5. Descendant tracking: the harness polls the process table while an
   attempt runs, so a grandchild whose parent exits early can still be
   terminated. Coverage is explicitly "observed processes only".
6. Windows process identity (PID-reuse protection) is read with
   `Get-CimInstance Win32_Process` through the absolute Windows
   PowerShell path, selecting only process id, parent id and creation
   time.
7. TypeScript 6.0.3 (the last JavaScript-based release) was chosen over
   7.x, whose native compiler adds about 20 platform-specific binary
   packages to the lockfile.
8. The `--versions` flag (D4) is not implemented.

---

## Part 2. Assignment 001 proposal (preserved)

## M0 Technical Feasibility Proposal

| Item | Value |
|---|---|
| Project | Boardroom |
| Assignment | 001 |
| Milestone | M0 (M0A offline feasibility, M0B live Windows verification) |
| Lifecycle step | Implementation proposal (C1), for Grok review (G1) and ChatGPT review (P1) |
| Mode | Research and planning only. No repository changes, no code, no installs, no live provider calls, no credential inspection |
| Author | Claude (Lead Implementation Engineer) |
| Date | 2026-12-18 |
| Baseline | Boardroom-v0.3.md (approved by merge of PR #1, see section 0) |

Evidence labels used throughout:

- **[DOC]** Confirmed fact from current official documentation (source ID in brackets, links in section 3.4).
- **[OBS]** Observed by Claude in the cloud environment during this assignment.
- **[ASSUMP]** Assumption or inference not stated by an official source.
- **[VERIFY-WIN]** Needs native Windows verification (diagnostic utility, M0A Windows portion or M0B).
- **[OWNER]** Needs Eric's confirmation from his own accounts. Claude cannot and must not collect this.

All provider pages were read on 2026-12-18 through a fetch tool that serves stored copies. The copies were retrieved between 2026-12-13 and 2026-12-18. Provider documentation changes often; every [DOC] claim must be rechecked at M0B time against the installed version.

---

### 0. Baseline verification

| Check | Result | Basis |
|---|---|---|
| PR #1 state | Merged by `ericmwr` at 2026-12-18 14:20:48 UTC, merge commit `46bf591` | [OBS] GitHub API |
| `main` tip | `46bf591` ("docs: establish repository baseline and development governance (000.3) (#1)") | [OBS] |
| Open pull requests | None | [OBS] |
| Files present | CLAUDE.md, PROJECT_STATUS.md, ROADMAP.md, CHANGELOG.md, README.md, Boardroom-v0.2.md, Boardroom-v0.3.md, docs/decisions/ADR-001 to ADR-004 | [OBS] |
| Application code | None | [OBS] |

**Approval status.** Under ADR-004, v0.3 "becomes the approved baseline when Eric accepts and merges it." The merge is confirmed, so **Boardroom-v0.3.md is the approved baseline** and v0.2 is historical.

**Documentation conflicts found (report only, nothing edited).**

1. PROJECT_STATUS.md still says: current assignment 000.3 "awaiting review"; approved specification v0.2; v0.3 "Pending baseline review"; pending decision 1 "Accept and merge v0.3"; next assignment "not yet defined".
2. CLAUDE.md, "Sources of truth" item 4: "Boardroom-v0.3.md is pending baseline review".
3. ROADMAP.md header: "Status: Pending baseline review".
4. Boardroom-v0.3.md header: "Status: Pending baseline review. This revision becomes the approved baseline when Eric accepts and merges it." This text describes a condition that is now met, so it is not wrong, but it reads as pending.
5. PROJECT_STATUS.md pending decision 2 says the Project Operating Instructions section 14 still names v0.2. The project instructions now in force for this thread are version-independent ("Identify the latest approved master specification"). This decision appears to be resolved already. [OWNER] Eric to confirm.
6. Several official links in v0.3 ("Provider checks" and "Starting references") now redirect: `developers.openai.com/codex/...` goes to `learn.chatgpt.com/docs/...`, `x.ai/legal/terms-of-service` goes to `spacexsi.com/legal/terms-of-service`, `x.ai/news/...` goes to `grok.com/news/...`, and `docs.x.ai/build/...` goes to `docs.grok.com/build/...`. The xAI terms now name "SpaceX Super Intelligence LLC ("SpaceXSI")" as the provider. [DOC G13]

**Correction proposed for the next authorized assignment** (documentation-only, within ADR-004):

- PROJECT_STATUS.md: record v0.3 as approved (merged 2026-12-18, `46bf591`), 000.3 as complete, Assignment 001 as delivered and in review, close pending decision 1, close or confirm decision 2, and record the current assignment.
- CLAUDE.md: change the "pending baseline review" note to "approved baseline (merged 2026-12-18)".
- ROADMAP.md: change the header status to approved with v0.3.
- CHANGELOG.md: add an entry for the baseline approval.
- Boardroom-v0.3.md: **recommend leaving it unchanged.** ADR-004 says the approved version is recorded in PROJECT_STATUS.md, and leaving the specification text untouched avoids any question of editing an approved specification. Eric decides (D10).
- Optionally, a v0.4 later can refresh the redirected provider links. This does not justify a new version on its own.

---

### 1. Executive assessment

Boardroom's core idea, coordinating three official coding CLIs as one-shot subprocesses under Eric's own subscriptions, is **supported by current official documentation for all three providers, with conditions.** I found no confirmed incompatibility (no RED). I found several conditions that, if Eric's accounts or the CLIs behave differently from the documents, would block an individual provider.

The strongest provider is **Claude Code**. It documents print mode, stdin, JSON output with an explicit error flag, a way to remove every tool (`--tools ""`), no session persistence, and an exact credential precedence list. It also states that `claude -p` signed in with a Claude plan draws from subscription limits. Its main risks are that any `ANTHROPIC_API_KEY` in the environment is always used in `-p` mode, that native Windows has no sandbox, and that the Consumer Terms prohibit scripted access "except ... where we otherwise explicitly permit it".

**Codex CLI** is well documented for non-interactive use (`codex exec`, stdin, JSONL events, output schema, ephemeral sessions, native Windows sandbox). Its main risk is billing: after plan limits, "available credits can be used automatically", and auto-reload can buy credits without a new confirmation. That is controllable only through Eric's account settings, which Boardroom cannot see.

**Grok Build** has the thinnest documentation. Headless mode (`grok -p`) and JSON output exist, and a PowerShell installer exists. But stdin input, exit codes, the JSON fields, native Windows platform support, the Windows sandbox and whether headless use draws from the subscription pool are not documented. Grok also scans Claude Code's configuration directories by default, which is a cross-provider inheritance risk.

**M0A can proceed with no dependency on any provider.** It uses fake clients only. M0B must stay gated on Eric-supplied evidence about each account's billing settings.

### 2. Overall feasibility verdict

**CONDITIONALLY FEASIBLE (overall YELLOW).**

| Provider | Verdict | One-line reason |
|---|---|---|
| Claude Code | YELLOW, closest to GREEN | Fully documented headless path; needs environment stripping, isolation without `--bare`, and Eric's terms comfort |
| Codex CLI | YELLOW | Documented headless path; automatic credit use after limits must be neutralized in Eric's account |
| Grok Build | YELLOW, with the most UNKNOWNs | Headless mode exists; stdin, exit codes, Windows support and subscription coverage of headless use are unverified |

Recommendation: approve M0A as planned. Decide M0B per provider after M0A and after Eric's account evidence. Leave any provider that cannot meet the billing and isolation conditions disabled (v0.3 rule 2).

---

### 3. Provider research and official references

#### 3.1 OpenAI Codex CLI

| # | Topic | Finding | Label |
|---|---|---|---|
| 1 | Installation | Windows: `powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 \| iex"`. macOS/Linux: `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`. Also `npm install -g @openai/codex` and `brew install --cask codex` | [DOC C2] |
| 2 | Native Windows | "Codex runs natively on Windows ... using PowerShell with a Windows sandbox instead of WSL or a VM." Windows 11 recommended, Windows 10 1809+ "best effort" | [DOC C4] |
| 3 | WSL | Optional. Native sandbox is the default; WSL is for Linux-native tooling or existing WSL2 workflows | [DOC C4] |
| 4 | Subscription eligibility | "Codex is included across ChatGPT plans, including Free and Go." Limits vary by plan, in 5-hour and weekly windows | [DOC C7]; Eric's plan [OWNER] |
| 5 | Authentication | ChatGPT sign-in (subscription) or API key (usage-based). `codex login`, `codex login --device-auth`, `codex login --with-api-key` (stdin), `codex login status`, `codex logout`. `forced_login_method` = `"chatgpt"` or `"api"`. Credential store `cli_auth_credentials_store` = `file` (auth.json under `CODEX_HOME`, default `~/.codex`), `keyring`, `auto` or `ephemeral` | [DOC C3] |
| 6 | Non-interactive | `codex exec "<task>"`. Default sandbox read-only | [DOC C1] |
| 7 | Stdin | `codex exec -` reads the whole prompt from stdin | [DOC C1] |
| 8 | Structured output | `--json` (JSONL events: `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.*`, `error`), `-o/--output-last-message <path>`, `--output-schema <file>` | [DOC C1] |
| 9 | Session isolation | `--ephemeral` (no session rollout files), `--ignore-user-config` (skips `$CODEX_HOME/config.toml`), `--ignore-rules` (skips execpolicy `.rules`), `--skip-git-repo-check`. Resume exists (`codex exec resume`) and must never be used | [DOC C1] |
| 10 | File access | `--sandbox read-only` (default), `workspace-write`, `danger-full-access`. Windows sandbox implementations: `mxc` (Windows 11 24H2/25H2 builds with MXC), `elevated` (admin setup), `unelevated` ("restricted Windows token", "weaker network isolation and no denied read paths") | [DOC C1, C4] |
| 11 | Tool execution | No documented switch that removes the shell tool entirely. Read-only sandbox limits what commands can change. Project-defined MCP servers load only for trusted projects and "can run commands outside the sandbox" | [DOC C1]; [ASSUMP] model can still run read-only commands |
| 12 | Network tools | `web_search` = `"cached"` (default), `"indexed"`, `"live"`, `"disabled"`. Override with `-c` / `--config` | [DOC C5]; exact `-c web_search="disabled"` syntax [VERIFY-WIN] |
| 13 | Config inheritance | Precedence: CLI flags and `--config` overrides; project `.codex/config.toml` files; `--profile`; user `~/.codex/config.toml`; cloud-managed defaults for the signed-in workspace; system config; built-in defaults | [DOC C5] |
| 14 | Cancellation | Not documented for `codex exec`. Windows sandbox note: "Child processes stop when the foreground command exits" | [DOC C4]; behaviour on kill [VERIFY-WIN] |
| 15 | Usage visibility | `/status` in an interactive session. No documented usage field in `codex exec` output | [DOC C7]; [ASSUMP] `turn.completed` may carry token usage, unverified |
| 16 | Billing precedence and fallback | `CODEX_API_KEY` is the documented key variable for `codex exec`. Precedence between a saved ChatGPT login and an environment key is **not documented**. After plan limits, usage "draws from your credit balance" and "available credits can be used automatically"; a saved instruction to ask first "does not add an approval step". Auto-reload, once enabled, buys credits "without a new confirmation" | [DOC C1, C3, C8] |
| 17 | Rate limits and quota | 5-hour and weekly windows; values on the pricing page; on limit: add credits, use a reset, upgrade or wait | [DOC C7]; error shape [VERIFY-WIN] |
| 18 | Terms | OpenAI Terms of Use (effective 2026-01-01) prohibit: "Automatically or programmatically extract data or Output" and circumventing rate limits. `codex exec` is an officially documented scripting path. Whether personal cross-provider routing is "programmatic extraction" is not addressed | [DOC C9]; interpretation [OWNER] |
| 19 | Error reporting | `turn.failed` and `error` events. Exit codes not documented, except that a required MCP server failing to start makes `codex exec` "exit with an error". `codex login status` exits 0 when credentials are present | [DOC C1, C6] |
| 20 | Known limitations | Billing guard depends on account settings; exit codes undocumented; no "no tools" switch; unelevated Windows sandbox is weak; cloud-managed config can be injected for some workspaces |  |

#### 3.2 Anthropic Claude Code

| # | Topic | Finding | Label |
|---|---|---|---|
| 1 | Installation | Windows PowerShell: `irm https://claude.ai/install.ps1 \| iex`. CMD: `curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd`. Also `winget install Anthropic.ClaudeCode`, and `npm install -g @anthropic-ai/claude-code@latest` (same native binary; `win32-x64` and `win32-arm64` supported) | [DOC A4] |
| 2 | Native Windows | Windows 10 1809+ or Server 2019+. Git for Windows optional; without it the shell tool is PowerShell. **Sandboxing: "Not supported" on native Windows** | [DOC A4] |
| 3 | WSL | WSL 2 supports sandboxing; WSL 1 does not. Install and run inside WSL, not from PowerShell | [DOC A4] |
| 4 | Subscription eligibility | Pro, Max, Ultra, Team, Enterprise or Console. Free plan excluded. "When signed in with a Claude plan, the Agent SDK and `claude -p` still draw from your subscription limits." Limits are shared between Claude and Claude Code | [DOC A4, A6, A7]; Eric's plan [OWNER] |
| 5 | Authentication | Browser OAuth (`claude`, `claude auth login`), `claude auth status` (JSON; exit 0 if logged in, 1 if not), `claude auth logout`, `claude setup-token` (one-year OAuth token for `CLAUDE_CODE_OAUTH_TOKEN`). Windows credentials: `%USERPROFILE%\.claude\.credentials.json`, or under `CLAUDE_CONFIG_DIR` when set | [DOC A2, A3] |
| 6 | Non-interactive | `claude -p "<prompt>"`. Exit 0 on success, non-zero on failure; "Some failures inside the run, such as missing authentication, print as the result on stdout" | [DOC A1] |
| 7 | Stdin | Reads piped stdin; capped at 10 MB (non-zero exit when exceeded) | [DOC A1] |
| 8 | Structured output | `--output-format text\|json\|stream-json`, `--json-schema` (result in `structured_output`), JSON fields include `result`, `session_id`, `is_error`, `subtype`, `total_cost_usd`. "check the `is_error` field before you use the `result` field"; on an API error `is_error` is true while `subtype` is still `"success"` | [DOC A1, A2] |
| 9 | Session isolation | `--no-session-persistence` (not saved, cannot be resumed), `--session-id <uuid>`. `--bare` skips CLAUDE.md, auto memory, hooks, skills, MCP, but **does not use the claude.ai login or `CLAUDE_CODE_OAUTH_TOKEN`**, so it cannot be used with a subscription | [DOC A1, A2] |
| 10 | File access | No native Windows sandbox. `--tools ""` disables all built-in tools, which removes file and shell access at the tool level | [DOC A2, A4] |
| 11 | Tool execution | `--tools ""`; `--disallowedTools "*"` removes every tool; `--permission-mode dontAsk` denies anything that would prompt; `--permission-prompts none`; `--max-turns` | [DOC A1, A2] |
| 12 | Network tools | WebFetch/WebSearch are tools, removed by `--tools ""`. `--strict-mcp-config` skips MCP servers from `.mcp.json`, `~/.claude.json` or plugins | [DOC A2] |
| 13 | Config inheritance | Without `--bare`, `-p` loads hooks, skills, MCP, auto memory and CLAUDE.md "as an interactive session would", and runs a project's `.claude/settings.json` hooks "even in a folder you've never trusted". Controls: `--setting-sources`, `--settings`, `--strict-mcp-config`, `--disable-slash-commands`, `CLAUDE_CONFIG_DIR` (separate settings, history and login per directory) | [DOC A1, A2, A3] |
| 14 | Cancellation | SIGTERM gives exit 143 and terminates the process tree of any running Bash command; SIGINT ends the turn. These are POSIX signals; Node on Windows has no SIGTERM delivery (see 7.4) | [DOC A1]; Windows behaviour [VERIFY-WIN] |
| 15 | Usage visibility | `/status` (interactive). `total_cost_usd` in JSON is a "client-side estimate" and is not the subscription meter | [DOC A1, A6] |
| 16 | Billing precedence and fallback | Exact order: cloud-provider flags, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY` ("In non-interactive mode (`-p`), the key is always used when present"), `apiKeyHelper`, `CLAUDE_CODE_OAUTH_TOKEN`, Anthropic profiles, subscription OAuth. After a login expires, requests "can use that credential instead, billed to its organization" if another credential is saved. Extra usage after limits is opt-in ("Enable usage credits"; billed at API rates); Console auto-reload can add credits | [DOC A3, A6] |
| 17 | Rate limits and quota | 5-hour and weekly limits shared with Claude. Stream emits `system/api_retry` with `error` categories including `rate_limit`, `billing_error`, `authentication_failed`. Claude Code retries some API errors internally | [DOC A1, A6] |
| 18 | Terms | Consumer Terms (effective 2025-10-08), section 3: may not "access the Services through automated or non-human means, whether through a bot, script, or otherwise", "Except when you are accessing our Services via an Anthropic API Key or where we otherwise explicitly permit it". Legal page: OAuth is "designed to support ordinary use of Claude Code"; "Advertised usage limits ... assume ordinary, individual usage of Claude Code and the Agent SDK"; developers may not "route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users". The plan article explicitly describes `claude -p` drawing from subscription limits | [DOC A5, A7, A8]; interpretation [OWNER] |
| 19 | Error reporting | Exit codes 0 / non-zero / 143; `is_error`; `api_retry` categories; `permission_denials`; stderr warnings | [DOC A1] |
| 20 | Known limitations | No `--bare` with subscription; user CLAUDE.md and auto memory load unless isolated another way; no native Windows sandbox; auth failures can arrive as normal stdout text in text mode |  |

#### 3.3 xAI Grok Build CLI

| # | Topic | Finding | Label |
|---|---|---|---|
| 1 | Installation | Windows PowerShell: `irm https://x.ai/cli/unified/install.ps1 \| iex`. macOS/Linux/WSL: `curl -fsSL https://x.ai/cli/unified/install.sh \| bash` | [DOC G1] |
| 2 | Native Windows | A PowerShell installer is documented, but the stated requirements list only macOS and Linux (glibc 2.28+). No Windows platform statement found | [DOC G1]; [VERIFY-WIN] |
| 3 | WSL | The Linux installer is documented for WSL | [DOC G1] |
| 4 | Subscription eligibility | Launch post: "early beta for all SuperGrok and X Premium Plus subscribers". Current help pages describe "The X Subscription" (Free, Plus, Premium, Super, Ultra) with one weekly pool shared across Grok Build, Grok Bot and Grok apps, plus legacy Grok Build plans. Plan names differ between official pages. No page states that headless `-p` runs draw from the subscription pool | [DOC G10, G11, G14]; [OWNER] plan name; headless coverage [VERIFY-WIN] |
| 5 | Authentication | `grok` (browser), `grok login --device-auth`, `grok logout`, `--oauth` flag, `XAI_API_KEY` | [DOC G1, G3] |
| 6 | Non-interactive | `grok -p "<prompt>"` (alias `--single`); `--no-auto-update`; `--cwd`; `--max-turns` | [DOC G2, G3] |
| 7 | Stdin | **Not documented** for `-p`. Stdin is documented only for ACP (`grok agent stdio`, JSON-RPC) | [DOC G2]; UNKNOWN |
| 8 | Structured output | `--output-format plain\|json\|streaming-json`; JSON is "one object at the end". Field names not documented | [DOC G2] |
| 9 | Session isolation | `-s/--session-id <UUID>` starts a new session; `-r`, `-c` resume and must never be used. "Grok saves every conversation to disk automatically", including headless. No documented flag to disable persistence. `--no-memory`; `[memory] enabled` default on; `GROK_MEMORY` override; `GROK_HOME` (default `~/.grok`) holds config, auth, sessions, skills, plugins, logs | [DOC G2, G3, G7, G9] |
| 10 | File access | Sandbox profiles `off` (default), `workspace`, `devbox`, `read-only`, `strict`, via `--sandbox` or `GROK_SANDBOX`. Implemented with Landlock (Linux) and Seatbelt (macOS); **Windows not mentioned**. Child-network blocking enforced on Linux only | [DOC G5] |
| 11 | Tool execution | `--tools <LIST>`, `--disallowed-tools <LIST>`, `--allow`, `--deny`; deny always wins. In headless mode tool calls are not auto-approved unless `--always-approve`. `dontAsk` mode "silently denies anything that lacks an explicit allow rule" | [DOC G2, G3, G4, G8] |
| 12 | Network tools | `--disable-web-search`; deny rules for `WebFetch` and `WebSearch` | [DOC G3, G4] |
| 13 | Config inheritance | Layers: `/etc/grok/managed_config.toml`, `~/.grok/managed_config.toml`, `~/.grok/config.toml`, `~/.grok/requirements.toml`, `/etc/grok/requirements.toml`; project `.grok/config.toml` limited to MCP, plugins and permission rules. **Grok scans `.cursor/` and Claude directories for compatibility by default** (`GROK_CURSOR_*_ENABLED`, `GROK_CLAUDE_*_ENABLED`, `[compat.claude]`) and reads some flags from Claude Code's `managed-settings.json` | [DOC G6, G7, G8] |
| 14 | Cancellation | Not documented | UNKNOWN [VERIFY-WIN] |
| 15 | Usage visibility | `/usage` in a session; `grok.com/dashboard/usage` | [DOC G1, G11] |
| 16 | Billing precedence and fallback | Per-model order: `model.api_key`, `model.env_key`, active session token, `XAI_API_KEY`. So a login token beats the `XAI_API_KEY` variable, but an API key in config beats the login. Overages: X Subscription Auto Top-up "off until you turn it on"; a monthly additional usage limit can pause paid usage; legacy individual plans need on-demand explicitly enabled. Enforcement "isn't instant" | [DOC G8, G12] |
| 17 | Rate limits and quota | Weekly pool; notification on limit; prepaid credit, reset or upgrade. CLI error shape not documented | [DOC G11]; UNKNOWN |
| 18 | Terms | SpaceXSI consumer Terms (last updated 2026-10-27) contain no clause on bots or scripts; they say "You may not share your account credentials or make your account available to anyone else". Developer and API use fall under separate Enterprise Terms | [DOC G13]; interpretation [OWNER] |
| 19 | Error reporting | Exit codes and error fields not documented | UNKNOWN |
| 20 | Known limitations | Prompt passed as a command-line argument (Windows command-line limit is about 32,767 characters [ASSUMP from Windows platform knowledge]); persistent sessions on disk; cross-provider config scanning; no Windows sandbox statement |  |

#### 3.4 Official sources

Codex (OpenAI)
- C1 Non-interactive mode: https://learn.chatgpt.com/docs/non-interactive-mode (redirect from https://developers.openai.com/codex/noninteractive/)
- C2 Codex CLI install: https://learn.chatgpt.com/docs/codex/cli.md
- C3 Authentication: https://learn.chatgpt.com/docs/auth.md
- C4 Windows sandbox: https://learn.chatgpt.com/docs/windows/windows-sandbox (redirect from https://developers.openai.com/codex/windows)
- C5 Config basics: https://learn.chatgpt.com/docs/config-file/config-basic
- C6 Command reference: https://learn.chatgpt.com/docs/developer-commands.md?surface=cli
- C7 Using Codex with your ChatGPT plan: https://help.openai.com/articles/11369540
- C8 Credits for flexible usage: https://help.openai.com/articles/12642688
- C9 Terms of Use: https://openai.com/policies/terms-of-use/

Claude Code (Anthropic)
- A1 Run Claude Code programmatically: https://code.claude.com/docs/en/headless.md
- A2 CLI reference: https://code.claude.com/docs/en/cli-reference.md
- A3 Authentication: https://code.claude.com/docs/en/authentication.md
- A4 Advanced setup: https://code.claude.com/docs/en/setup.md
- A5 Legal and compliance: https://code.claude.com/docs/en/legal-and-compliance
- A6 Using Claude Code with Pro or Max: https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan
- A7 Agent SDK with your Claude plan: https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- A8 Consumer Terms: https://www.anthropic.com/legal/consumer-terms

Grok Build (xAI / SpaceXSI)
- G1 Overview and install: https://docs.grok.com/build/overview
- G2 Headless scripting: https://docs.grok.com/build/cli/headless-scripting
- G3 CLI reference: https://docs.grok.com/build/cli/reference
- G4 Permissions: https://docs.grok.com/build/features/permissions
- G5 Sandbox: https://docs.grok.com/build/features/sandbox
- G6 Settings: https://docs.grok.com/build/settings
- G7 Settings reference: https://docs.grok.com/build/settings/reference
- G8 Enterprise deployments: https://docs.grok.com/build/enterprise
- G9 Sessions: https://docs.grok.com/build/features/sessions
- G10 Launch post: https://grok.com/news/grok-build-cli
- G11 Usage and limits: https://docs.grok.com/build/agents-window/help/models-and-usage/usage-limits
- G12 Usage-based charges: https://grok.com/help/account-and-billing/overages
- G13 Terms of Service: https://spacexsi.com/legal/terms-of-service
- G14 Grok FAQ: https://docs.grok.com/grok/faq

---

### 4. Provider capability matrix

GREEN = documented, no blocking issue. YELLOW = plausible, needs verification. RED = confirmed incompatibility. UNKNOWN = insufficient evidence.

| # | Capability | Codex CLI | Claude Code | Grok Build |
|---|---|---|---|---|
| 1 | Official installation | GREEN | GREEN | GREEN |
| 2 | Native Windows | GREEN | GREEN | YELLOW (installer only, no platform statement) |
| 3 | WSL | GREEN | GREEN | GREEN |
| 4 | Individual subscription eligibility | GREEN (doc) / [OWNER] plan | GREEN (doc) / [OWNER] plan | YELLOW (plan names inconsistent; headless coverage not stated) |
| 5 | Supported authentication | GREEN | GREEN | GREEN |
| 6 | Non-interactive execution | GREEN | GREEN | GREEN |
| 7 | Stdin input | GREEN | GREEN | UNKNOWN (argument only; ACP stdio as alternative) |
| 8 | Structured output | GREEN | GREEN | YELLOW (fields undocumented) |
| 9 | Session isolation | YELLOW | YELLOW (no `--bare` with subscription) | YELLOW (always persists sessions) |
| 10 | File access restriction | YELLOW (Windows sandbox mode varies) | YELLOW (no Windows sandbox; tools removable) | YELLOW (no Windows sandbox stated) |
| 11 | Tool execution restriction | YELLOW (no "no tools" switch) | GREEN (`--tools ""`) | YELLOW (`--tools`, deny rules; headless default unverified) |
| 12 | Network tool restriction | YELLOW (`web_search="disabled"` via `-c`) | GREEN (tools removed; strict MCP) | YELLOW (`--disable-web-search`) |
| 13 | Configuration inheritance control | YELLOW | YELLOW | YELLOW (Claude-directory compat scan on by default) |
| 14 | Process cancellation | UNKNOWN | YELLOW (POSIX documented; Windows unverified) | UNKNOWN |
| 15 | Subscription usage visibility | YELLOW (interactive `/status` only) | YELLOW (interactive `/status`; JSON cost is an estimate) | YELLOW (`/usage`, dashboard) |
| 16 | Billing precedence and fallback | YELLOW (env key precedence undocumented; credits auto-used) | YELLOW (env key always wins in `-p`; extra usage opt-in) | YELLOW (config key beats login; top-up opt-in) |
| 17 | Rate-limit and quota behaviour | YELLOW | GREEN (typed retry events) | UNKNOWN (CLI shape) |
| 18 | Terms for personal scripted automation | YELLOW | YELLOW | YELLOW |
| 19 | Error reporting | YELLOW (exit codes undocumented) | GREEN | UNKNOWN |
| 20 | Known limitations | see 3.1 | see 3.2 | see 3.3 |

**Conditions that could invalidate the subscription-only architecture** (any one of these makes that provider RED):

1. A provider bills scripted or headless use differently from interactive use, or excludes it from the plan. (Claude: documented as included. Codex: included generally, not stated for `exec` specifically. Grok: not stated.)
2. A provider's terms, or a provider's direct answer to Eric, rule out personal scripted use of the consumer login.
3. The CLI uses an API key or paid credits when one is present and the plan is exhausted, and Eric cannot turn that off in his account. (Codex credits after limits are the closest case.)
4. A CLI cannot be stopped on Windows without leaving descendant processes that keep consuming allowance.
5. A CLI cannot run without loading Eric's personal instructions, memory or tools (isolation cannot be demonstrated, v0.3 rule 3).
6. A CLI requires an interactive confirmation in headless mode that cannot be answered or denied safely.

---

### 5. Confirmed blockers

**None confirmed.** No RED item was found in official documentation.

Items that are blockers **for M0B on a given provider until resolved** (not blockers for M0A):

| ID | Provider | Gate |
|---|---|---|
| B1 | Codex | Eric confirms credit balance is zero (or accepts the risk) and auto-reload is off |
| B2 | Claude | Eric confirms extra usage ("usage credits") is off and no Console credential is saved |
| B3 | Grok | Eric confirms Auto Top-up is off and, where offered, the monthly additional usage limit is zero; Eric names his plan |
| B4 | Grok | Native Windows execution and argument-based prompt input verified by the diagnostic (or WSL chosen) |
| B5 | All | Eric's decision on terms interpretation for his personal use (D9) |

---

### 6. Unverified assumptions

| ID | Assumption | How it will be settled |
|---|---|---|
| U1 | Codex: a saved ChatGPT login is used when no `CODEX_API_KEY` / `OPENAI_API_KEY` reaches the child | Environment allowlist (M0A) plus `codex login status` in M0B preflight |
| U2 | Codex: `-c web_search="disabled"` and `--ignore-user-config` together stop web search and user config | M0B echo run with JSONL inspection for `web_search` items |
| U3 | Codex: killing the `codex` process tree stops model work locally | M0B cancel run |
| U4 | Claude: `--setting-sources` plus a dedicated `CLAUDE_CONFIG_DIR` prevent user CLAUDE.md, memory, hooks and MCP from loading while keeping the subscription login | M0B echo run, `system/init` event lists tools and MCP servers |
| U5 | Claude: on Windows, terminating `claude.exe` with `taskkill /T /F` leaves no descendants | M0A Windows diagnostic (fake tree), then M0B cancel run |
| U6 | Grok: `grok.exe` runs natively on Windows from a non-shell spawn | Diagnostic locates launcher type; M0B echo |
| U7 | Grok: `grok -p` with a browser login draws from the subscription pool, not API billing | Eric's usage dashboard before/after the echo launch |
| U8 | Grok: headless mode without `--always-approve` denies tools rather than waiting forever | M0B echo with turn deadline; `--tools` set to empty or denied |
| U9 | Grok: `GROK_CLAUDE_*_ENABLED=0` (exact variable names to be read from the reference) stops Claude-directory scanning | Settings reference recheck at implementation, then M0B |
| U10 | Each CLI's prompt-as-argument path is safe from shell interpretation when spawned with `shell: false` against a real `.exe` | M0A tests on Windows with hostile characters in fake-client arguments |
| U11 | Usage before/after can be observed by Eric from each provider's dashboard with enough resolution to see one launch | M0B; if not, record "not observable" |
| U12 | Dedicated per-provider home directories accept a normal official login (one browser sign-in each) | Eric performs the login in M0B preflight |

---

### 7. M0A implementation proposal (offline test harness)

#### 7.1 Objective

Prove, with fake provider clients only, that one launch path enforces billing safety, secret hygiene, isolation inputs, deadlines and cancellation before any real client is involved (ROADMAP M0A). Zero real provider launches.

#### 7.2 Design summary

One small library, `src/m0/`, exposes a single function used by every test and later by M2:

```ts
// Interface sketch only. Not implementation code.
interface LaunchSpec {
  attemptId: string;            // server-assigned, unique
  runId: string;
  provider: 'codex' | 'claude' | 'grok' | 'fake';
  executable: ResolvedExecutable; // absolute path + launcher kind, resolved once
  args: readonly string[];      // argument array, never a command string
  stdinText?: string;           // bounded
  cwd: string;                  // empty per-attempt directory
  env: ChildEnvPlan;            // allowlist result, not process.env
  deadlineMs: number;           // default 120_000 per v0.3
  maxStdoutBytes: number;
  maxStderrBytes: number;
  signal: AbortSignal;          // manual Stop
}

type Outcome =
  | 'success' | 'refusal' | 'invalid_output' | 'timed_out' | 'cancelled'
  | 'login_required' | 'quota_reached' | 'unavailable' | 'unsupported'
  | 'blocked_billing' | 'interrupted' | 'unknown_failure';

interface AttemptResult {
  attemptId: string; outcome: Outcome; exitCode: number | null;
  startedAt: string; endedAt: string; treeTerminated: boolean | 'unknown';
  replyText?: string; diagnostics: RedactedDiagnostics;
}
```

Modules:

| Module | Responsibility |
|---|---|
| `resolve-executable.ts` | Find a provider executable from an explicit configured path or PATH + PATHEXT. Return absolute path and launcher kind (`exe`, `cmd`, `bat`, `ps1`, `script`, `missing`). Refuse non-`exe` launchers on Windows (see 7.4) |
| `child-env.ts` | Build the child environment from an allowlist (for example `SystemRoot`, `PATH`, `TEMP`, `TMP`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `HOME`, `LANG`, plus the provider's dedicated home variable). Everything else is dropped. Never mutates `process.env` |
| `billing-guard.ts` | Before dispatch, check a denylist of credential and routing variable names (section 8.4) in the parent and in the planned child env; check provider launch flags against forbidden flags (`resume`, `--continue`, `-c` for Grok/Claude, `--always-approve`, `--dangerously-*`, `--yolo`, `danger-full-access`). Any ambiguity returns `blocked_billing` without spawning |
| `spawn-attempt.ts` | `child_process.spawn(file, args, { shell: false, windowsHide: true, cwd, env, stdio: ['pipe','pipe','pipe'] })`; write stdin and close it; cap output; enforce deadline; register attempt; reject late output |
| `process-tree.ts` | Terminate a tree. POSIX: process group (`detached: true`, `process.kill(-pid)`). Windows: `taskkill /PID <pid> /T /F` launched with an absolute `%SystemRoot%\System32\taskkill.exe` path, followed by a liveness check of every recorded descendant PID |
| `attempt-registry.ts` | In-memory reservation table: one active attempt per run turn; a second start with the same key is refused; results accepted only if `(runId, attemptId)` matches the live reservation |
| `output-parse.ts` | Per-provider fixture-driven parsers for the documented shapes (Claude JSON with `is_error`; Codex JSONL events; Grok JSON object, fields provisional). Unknown shape returns `invalid_output` |
| `redact.ts` | Redact sentinel patterns, home paths, user names and any value of a denylisted variable from diagnostics; logs never contain raw prompts |

The fake client is one Node script, `test/fixtures/fake-provider.mjs`, driven by a scenario name passed as an argument. It never touches the network.

| Scenario | Behaviour |
|---|---|
| `echo` | Read stdin, print a JSON reply containing it, exit 0 |
| `refusal` | Print a well-formed refusal, exit 0 |
| `invalid-json` | Print truncated JSON, exit 0 |
| `auth-fail` | Print a "not logged in" result shaped like the documented Claude case (stdout, `is_error: true`), exit 1 |
| `rate-limit` | Print a quota error, exit non-zero |
| `slow` | Sleep past the deadline |
| `stream-forever` | Emit output every 100 ms until killed |
| `spawn-grandchild` | Start a child and grandchild that each write their PID to a file, then idle |
| `detached-grandchild` | As above, but the grandchild is started detached (documents the breakaway gap) |
| `late-output` | Ignore termination briefly (POSIX: trap SIGTERM) and write output after the parent declares cancel |
| `env-dump-names` | Print only the **names** of environment variables it received, so tests can assert the allowlist |
| `args-echo` | Print its `argv` as JSON, for safe-argument tests |
| `crash` | Exit abruptly with a non-zero code mid-output |

#### 7.3 Test cases, and where each runs

"Cloud" means Linux in the Claude cloud project. "Windows" means Eric's PC through the diagnostic utility. A cloud pass never satisfies a Windows row (ADR-002).

| # | Test | What it proves | Cloud | Windows |
|---|---|---|---|---|
| T1 | Executable resolution | Explicit path wins; PATH + PATHEXT search; missing returns `unavailable`; relative paths rejected | Yes | Yes (PATHEXT, `.cmd` shims) |
| T2 | Subprocess creation | `shell: false`, `windowsHide`, cwd is an empty per-attempt directory | Yes | Yes |
| T3 | Safe argument handling | Arguments with quotes, `&`, `\|`, `%VAR%`, `^`, newlines, Unicode and leading `-` arrive unchanged via `args-echo`; `.cmd`/`.bat` launchers are refused | Yes (partial) | Yes (Windows quoting is the real risk) |
| T4 | Standard input | Prompt delivered via stdin, stdin closed, size cap enforced | Yes | Yes |
| T5 | Standard output | Output captured, capped, omission marked | Yes | Yes |
| T6 | Standard error | Captured separately, redacted, never treated as reply | Yes | Yes |
| T7 | Structured output parsing | Fixtures for each documented provider shape; `is_error` honoured; malformed JSON returns `invalid_output` | Yes | No |
| T8 | Environment allowlist | `env-dump-names` shows only allowlisted names on every launch | Yes | Yes |
| T9 | Synthetic credential leakage | Test sets sentinel variables in the **test process** (`OPENAI_API_KEY=SENTINEL-...`, `ANTHROPIC_API_KEY`, `XAI_API_KEY`, `CODEX_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`); asserts no sentinel value appears in child env, stdout, stderr, logs or report files | Yes | Yes |
| T10 | Billing fallback prevention | Presence of any denylisted variable, or a forbidden flag, returns `blocked_billing` **before** spawn (spawn counter stays 0) | Yes | Yes |
| T11 | Exit codes | 0, non-zero and signal exits mapped to outcomes | Yes | Yes |
| T12 | Timeout | `slow` exceeds deadline, tree terminated, `timed_out` with timestamps | Yes | Yes |
| T13 | Manual cancellation | AbortSignal during `stream-forever` gives `cancelled`, tree terminated, timestamps recorded | Yes | Yes |
| T14 | Process-tree containment | `spawn-grandchild`: all recorded PIDs gone within N seconds of Stop | Yes (POSIX groups) | **Required** (taskkill /T) |
| T15 | Orphaned children | `detached-grandchild`: documents whether the breakaway grandchild survives; if it survives, Stop reports "unresolved work" and blocks the next launch (v0.3 rule 6) | Yes | **Required** |
| T16 | Interrupted execution | `crash` mid-output gives `interrupted`; no automatic retry; budget consumed | Yes | Yes |
| T17 | Late output rejection | Output arriving after cancel or deadline is discarded by attempt ID; reply not stored | Yes | Yes |
| T18 | Duplicate execution prevention | Second start of the same run turn is refused; budget unchanged by the refusal; parallel starts race-tested | Yes | No |
| T19 | Cross-session isolation | Two runs get different empty directories and unique channel markers; neither child sees the other's directory, marker, env or args; launch args contain no resume or session-reuse flags | Yes | Yes (directories) |
| T20 | Rate-limit simulation | `rate-limit` maps to `quota_reached`, pauses, no retry, no provider switch | Yes | No |
| T21 | Authentication failure | `auth-fail` maps to `login_required` even with exit 0 text-mode-style output | Yes | No |
| T22 | Parent crash | Test kills the harness process mid-attempt; on restart the attempt is marked `interrupted` and its children are found dead (POSIX) or reported | Yes | Yes |
| T23 | Zero real launches | A guard fails the suite if any resolved executable is not the fake client, and PATH used by tests contains no real provider directory | Yes | Yes |
| T24 | Independent Council inputs (input-level only) | Three first-round input snapshots built from the same frozen history contain no peer answers (pure function test; full Council is M1) | Yes | No |

#### 7.4 Windows compatibility considerations

1. **No `.cmd` or `.bat` launchers.** npm global installs create `.cmd` shims. Node refuses to spawn `.bat`/`.cmd` with `shell: false` (security change after CVE-2024-27980) [ASSUMP from Node release notes; confirm at implementation]. Using `shell: true` would route prompts through `cmd.exe` parsing, which v0.3 rule 4 forbids. Resolve the real `.exe`: the official standalone installers for Codex and Claude, and Grok's installer, are the preferred installs. The diagnostic reports the launcher kind so Eric can see this before M0B.
2. **No POSIX signals.** On Windows, `child.kill()` is an immediate TerminateProcess of the direct child only. There is no graceful SIGTERM/SIGINT path from Node to a console process without extra tooling. Cancellation therefore equals hard tree termination; Claude's documented SIGTERM cleanup does not apply.
3. **Tree termination.** `taskkill /T /F` walks the parent-PID tree at the moment it runs. A descendant whose parent has already exited, or one started with breakaway flags, can be missed. That is why T15 exists. A Windows Job Object (kill-on-close) is the robust fix but needs a native helper; this proposal defers it until T15 produces evidence (D6), consistent with "recovery deferred until empirical failure data".
4. **Command-line length.** About 32,767 characters on Windows. Codex and Claude take prompts on stdin; Grok's documented `-p` takes the prompt as an argument, so long Council inputs may not fit. Grok's ACP stdio mode is the documented alternative.
5. **Paths.** Sanitize `C:\Users\<name>` to `%USERPROFILE%` in reports; handle spaces in paths without quoting tricks (argument arrays handle it).
6. **Console windows.** `windowsHide: true` prevents flashing windows; verify it does not change child behaviour.
7. **Antivirus and SmartScreen** can delay first launch of a new `.exe`; the diagnostic records launch latency.

#### 7.5 Expected evidence

- `node --test` output (TAP) for the full suite, from the cloud, attached to the PR.
- The Windows diagnostic JSON and text reports from Eric's run, attached to `docs/reviews/M0/`.
- A results table mapping T1 to T24 to Cloud PASS/FAIL and Windows PASS/FAIL/UNKNOWN, with the cloud and Windows columns never merged.

---

### 8. Windows diagnostic utility design

#### 8.1 Experience

Prerequisites, documented in a short Windows walkthrough:

1. Install Node.js LTS (version pinned in `package.json` `engines`) from nodejs.org.
2. Download the repository (GitHub "Download ZIP" of the approved branch, or `git clone`) into a new empty folder that is not inside any other project.
3. Open PowerShell in that folder.

Then:

```
npm run diagnostics
```

Optional, only if Eric approves D4:

```
npm run diagnostics -- --versions
```

Because the utility has **zero runtime dependencies**, no `npm install` is needed to run it. (`npm run` only reads `package.json`.)

#### 8.2 What it does

| Check | Method | Result values |
|---|---|---|
| OS and architecture | `os.platform()`, `os.release()`, `os.arch()`, Windows build number | INFO |
| Runtime versions | `process.version`; compare to `engines` | PASS / FAIL |
| Provider executables | Search PATH + PATHEXT for `codex`, `claude`, `grok`; report found/missing, launcher kind, sanitized directory, file size and modified date. **Does not execute them** by default | PASS (exe found) / FAIL (only `.cmd`/`.ps1` found) / UNKNOWN (missing) |
| Provider versions (opt-in, D4) | `<exe> --version` with a 10-second deadline, empty env allowlist, empty cwd. Non-billable by design, but still a provider process launch, so off by default | INFO / UNKNOWN |
| Simulated subprocess | Spawn the fake client `echo` and `args-echo` scenarios through the real M0A launcher | PASS / FAIL |
| Process-tree termination | Fake `spawn-grandchild` and `detached-grandchild`; terminate; poll each PID for up to 10 s; record timestamps | PASS / FAIL / UNKNOWN |
| Late output | Fake `late-output`; confirm rejection | PASS / FAIL |
| Credential variables | Presence-only check of the names in 8.4. Reads only whether a name is set and non-empty; never reads, hashes, measures or prints the value | PASS (none set) / FAIL (risk: name listed) |
| Provider home variables | Presence of `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `GROK_HOME` | INFO |
| Provider config files | **Existence only** of `%USERPROFILE%\.codex\config.toml`, `%USERPROFILE%\.claude\settings.json`, `%USERPROFILE%\.grok\config.toml`, `%USERPROFILE%\.grok\requirements.toml`. Contents not read (D5) | INFO; billing setting inside = UNKNOWN, owner confirmation |
| Billing risk summary | Combines the above into per-provider risk lines | PASS / FAIL / UNKNOWN |
| Report self-check | Scans the generated reports for sentinel and key-like patterns (`sk-`, `sk-ant-`, `xai-`, long base64 runs) before writing; aborts writing if found | PASS / FAIL |

#### 8.3 Outputs

Written to `diagnostics-output/` inside the repository folder (git-ignored):

- `boardroom-diagnostics-<UTC timestamp>.txt`: human-readable, one line per check with PASS, FAIL or UNKNOWN and a one-sentence reason.
- `boardroom-diagnostics-<UTC timestamp>.json`: structured, schema-versioned (`schemaVersion`, `tool`, `startedAt`, `endedAt`, `environment`, `checks[] {id, status, summary, evidence}`), no free-text environment values.

Eric reviews both files, then attaches them to the review thread. Nothing is sent anywhere by the tool.

#### 8.4 Variable names checked (names only)

`OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`, `OPENAI_BASE_URL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_PROFILE`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`, `XAI_API_KEY`, plus any variable whose name starts with `GROK_`, `CODEX_`, `ANTHROPIC_` or `CLAUDE_CODE_` (names listed, values never read). Proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`) are reported as INFO because they affect routing.

#### 8.5 Must-not guarantees, and how they are enforced

| Rule | Enforcement |
|---|---|
| No credential extraction, no secret values printed | Presence checks use `name in process.env`; report writer accepts only enumerated fields; self-check scan |
| No provider settings modified | No write path outside `diagnostics-output/` and the per-run temp directory; code review gate |
| No automatic installs | No `npm install`, `winget` or downloads in code; zero runtime dependencies |
| No real AI requests | Provider executables are never launched by default; `--versions` runs only `--version`; T23 guard |
| No unrelated project files | Reads only PATH directory listings, the four named config paths (existence), and its own folder |
| No external transmission | No network modules imported; an optional test asserts `http`, `https`, `net`, `dgram`, `fetch` are not used by the diagnostics module |

---

### 9. M0B live verification plan (design only, not executed)

#### 9.1 Call budget (unchanged from v0.3)

| Batch | Max launches | Per provider | Retries | Approval |
|---|---|---|---|---|
| Echo | 3 | 1 per eligible provider | 0 | Eric, explicit |
| Cancel | 3 | 1 per eligible provider | 0 | Eric, separate explicit approval after echo results |
| **Total** | **6** | 2 | 0 | |

Optional non-model commands (`--version`, `codex login status`, `claude auth status`) are listed separately and count as zero model launches, but each still needs Eric's approval because they run provider code. Grok has no documented status command; `grok inspect --json` exists but its content is undocumented, so it is excluded unless Eric approves.

Deadlines: 120 seconds per launch, 10 minutes per batch (v0.3 rule 6).

#### 9.2 Account prerequisites (Eric, before any launch)

| Provider | Evidence Eric supplies (yes/no answers or a redacted screenshot, no credentials) |
|---|---|
| All | Plan name and tier; date checked; current terms accepted (D9) |
| Codex | ChatGPT plan includes Codex; credit balance is zero or Eric accepts the risk; auto-reload off; no API key login (`codex login status` shows ChatGPT) |
| Claude | Pro/Max/Ultra plan; extra usage / usage credits off; no Console API key saved; `claude auth status --text` shows a claude.ai login (email redacted) |
| Grok | Plan name as shown in Grok settings; Auto Top-up off; monthly additional usage limit set to zero if offered; legacy on-demand off |

#### 9.3 Authentication verification

Use a **dedicated home directory per provider** created for Boardroom (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `GROK_HOME`, all documented variables), and have Eric sign in once in each through the provider's own browser flow. The Boardroom child env then contains only that home variable and no key variables. This avoids reading, copying or moving any credential, and avoids Eric's personal settings, memory and MCP servers (D3).

#### 9.4 Billing safeguards per launch

1. Billing guard (M0A) runs and must pass; any denylisted variable blocks the launch.
2. Fixed argument arrays per provider (below), reviewed in the PR; no resume, continue or approval-bypass flags.
3. Eric records usage percentage before the batch and after it (dashboard or `/status` in a separate interactive session he runs himself).
4. Any sign of API billing, credit purchase or overage stops the batch immediately.

Proposed argument arrays (to be confirmed against installed `--help` output in the diagnostic `--versions` run, and in the C2 review):

- Codex: `exec --json --ephemeral --skip-git-repo-check --ignore-user-config --ignore-rules --sandbox read-only -c web_search="disabled" -` (prompt on stdin)
- Claude: `-p --output-format json --no-session-persistence --tools "" --strict-mcp-config --disable-slash-commands --permission-mode dontAsk --max-turns 1 --setting-sources ""` (prompt on stdin; the exact `--setting-sources` value that loads nothing is [VERIFY])
- Grok: `-p <prompt> --output-format json --no-auto-update --no-memory --disable-web-search --no-subagents --no-plan --max-turns 1 -s <new UUID> --cwd <empty dir>` plus a tool restriction (`--tools` empty or `--deny` rules; exact form [VERIFY]) and the Claude-compat variables set to disabled

#### 9.5 Unique phrase response test (echo batch)

Prompt (harmless, same template for all): "Reply with exactly the following text and nothing else: BRM-ECHO-<8 random characters>". Pass when the phrase appears in the parsed reply, the process exits cleanly within the deadline, the parser reports success, and the evidence is redacted. A correct echo proves transport only (v0.3).

#### 9.6 Structured output verification

Verified within the same echo launch (no extra calls): Claude JSON `is_error=false` and `result`; Codex JSONL `turn.completed` and an agent message item; Grok JSON object (record its top-level field names for the parser fixture).

#### 9.7 Cancellation verification (cancel batch)

Prompt: "Count from 1 to 3000, one number per line." Cancel 3 seconds after the first stdout byte (or at 10 seconds if no output). Pass when all recorded descendant PIDs are gone, no output is accepted after the cancel timestamp, no local retry occurs, and the attempt is recorded as cancelled. A process that exits before cancel is **inconclusive** and is not retried. Local cancellation does not prove provider-side cancellation or a quota refund.

#### 9.8 Usage observation

Record provider-reported figures only (Eric's before/after dashboard percentages or `/status` output, typed by Eric). Never infer balance or model from labels. "Not observable" is an acceptable recorded result.

#### 9.9 Session isolation verification

Within the echo launch: before/after listing of the dedicated home and the empty cwd (file names only) to confirm no session file was written where persistence was disabled (Codex `--ephemeral`, Claude `--no-session-persistence`). For Grok, record that a session file **is** written (documented) and delete it with `grok sessions delete <id>` only if Eric approves. Claude `system/init`-equivalent data is not available in `json` mode; if tool lists must be verified, use `stream-json` for the Claude echo launch (still one launch).

#### 9.10 Stop conditions

Stop the whole batch, with no further launch, on any of: billing guard failure; any sign of API or credit billing; an unexpected login prompt or interactive wait; a deadline exceeded; descendant processes surviving termination; any secret-like pattern in output; any provider reading personal configuration (for example an unexpected MCP server or tool in the init data); Eric's instruction.

#### 9.11 Sanitized evidence

Per launch: provider, CLI version, Windows build, Node version, UTC start and end, argument array with the prompt replaced by `<prompt:sha256-prefix>`, exit code, outcome, reply length, phrase found yes/no, descendant PIDs and their end times, usage before/after as typed by Eric. Never: environment values, tokens, emails, raw prompts beyond the echo phrase, or full home paths.

---

### 10. Proposed repository structure (M0A only)

Files to create (Assignment C2, after approval):

```
package.json                  # name, private, engines.node, scripts: test, typecheck, diagnostics
tsconfig.json                 # strict, noEmit (typecheck only)
src/m0/types.ts
src/m0/resolve-executable.ts
src/m0/child-env.ts
src/m0/billing-guard.ts
src/m0/spawn-attempt.ts
src/m0/process-tree.ts
src/m0/attempt-registry.ts
src/m0/output-parse.ts
src/m0/redact.ts
test/fixtures/fake-provider.mjs
test/fixtures/provider-output/   # sanitized, hand-written fixtures from documented shapes
test/m0a/*.test.ts               # T1-T24
tools/diagnostics/run.ts
tools/diagnostics/checks.ts
tools/diagnostics/report.ts
docs/milestones/M0-plan.md       # approved version of this proposal
docs/reviews/M0/                 # G1, P1 dispositions, evidence
```

Files to modify: `.gitignore` (add `diagnostics-output/`, `node_modules/`), `PROJECT_STATUS.md`, `CHANGELOG.md`, `ROADMAP.md` (link to M0 plan), and `CLAUDE.md` (baseline wording, section 0).

Not created: any UI, database, server, coordinator, conversation engine, or production provider adapter.

### 11. Dependency recommendations

| Dependency | Kind | Purpose | Recommendation |
|---|---|---|---|
| Node.js LTS (24 or newer, pinned in `engines`) | Runtime prerequisite | Runs tests and diagnostics; built-in TypeScript type stripping lets `.ts` run without a build step [ASSUMP: confirm on the pinned version at implementation] | Required |
| `typescript` | devDependency | `tsc --noEmit` type checking only | Required |
| `@types/node` | devDependency | Node type definitions | Required |
| Test framework | Built-in `node:test` and `node:assert` | No extra dependency; TAP output | Recommended over Vitest/Jest |
| `tsx` | devDependency, fallback only | Only if type stripping on the pinned Node proves insufficient | Not added unless needed |

No runtime dependencies. No native modules. No process-management libraries (for example `tree-kill`): `taskkill` and process groups are enough for M0A and keep the evidence honest.

### 12. Acceptance criteria (M0A)

1. `npm test` runs T1 to T24 in the cloud with zero real provider launches (T23 enforced), and all cloud-applicable tests pass with TAP evidence.
2. `npm run typecheck` passes.
3. Sentinel values never appear in child env, outputs, logs or reports (T9).
4. Ambiguous billing configuration blocks launch before dispatch, proven by a zero spawn count (T10).
5. Success, refusal, invalid output, timeout, manual Stop, parent crash, lingering grandchild and late output all tested (T7, T12 to T17, T22).
6. `npm run diagnostics` on Eric's Windows PC produces both reports with every check marked PASS, FAIL or UNKNOWN, and the Windows rows of T14/T15 show timestamps and exit evidence.
7. No resume flags, shared conversation IDs or inherited memory in any launch spec; unique channel markers and independent Council inputs tested (T19, T24).
8. Evidence report separates cloud results from Windows results.

### 13. Implementation sequence and rollback

Sequence (each step a separate commit on one assignment branch):

1. `package.json`, `tsconfig.json`, `.gitignore`, fake provider script.
2. `types.ts`, `child-env.ts`, `billing-guard.ts`, `redact.ts` with T8 to T10.
3. `resolve-executable.ts` with T1, T3.
4. `spawn-attempt.ts`, `attempt-registry.ts` with T2, T4 to T6, T11 to T13, T16 to T18.
5. `process-tree.ts` with T14, T15, T22.
6. `output-parse.ts` with fixtures, T7, T20, T21, T24, T19.
7. Diagnostics tool and its self-tests.
8. Documentation updates and review packet; open the pull request.
9. Eric runs diagnostics on Windows; results added to the PR as evidence.

Rollback: every change is additive and isolated in a pull request. Before merge, close the PR and delete the branch. After merge, a single revert of the merge commit removes M0A entirely; nothing else depends on it. The diagnostic leaves only its own `diagnostics-output/` folder on Eric's PC, which he can delete.

### 14. Risk assessment

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Codex consumes paid credits after plan limits | Medium | High (unexpected billing, release blocker) | Zero credit balance and auto-reload off (Eric); usage before/after; stop on any sign |
| R2 | API key variable in Eric's environment overrides the subscription (all three) | Medium | High | Env allowlist; billing guard blocks; diagnostic flags names |
| R3 | API key inside a provider config file (Grok `model.api_key` beats login; Claude `apiKeyHelper`) | Low | High | Dedicated provider homes (D3); Eric confirmation |
| R4 | Orphaned processes on Windows after Stop | Medium | Medium | T14/T15 on Windows; block next launch if unresolved; Job Object later if needed |
| R5 | Personal instructions, memory or MCP leak into Boardroom agents (Claude without `--bare`; Grok compat scan) | Medium | Medium | Dedicated homes; flags; init-data check in M0B |
| R6 | Terms interpreted against personal scripted use | Low to Medium | High (account action) | Eric's explicit decision; keep use personal and low volume; leave provider disabled if unsure |
| R7 | Grok cannot accept long prompts by argument on Windows | Medium | Medium (Council inputs) | Measure in M0B; ACP stdio as documented alternative; v0.3 input bounds |
| R8 | Undocumented exit codes or JSON fields change across versions | High | Low to Medium | Fixture parsers, `invalid_output` default, version recorded, recheck after updates (auto-update off: Grok `--no-auto-update`, Claude `DISABLE_AUTOUPDATER` in Boardroom's own home) |
| R9 | Provider-side work continues after local cancel | Medium | Low (quota) | Documented as unenforceable; count launches not refunds |
| R10 | Provider-internal automatic retries consume allowance despite "no automatic retries" | Medium | Low | Boardroom counts launches; internal retries recorded as a known limit |
| R11 | Documentation drift (several redirects found today) | High | Low | Recheck at M0B; record versions and dates |
| R12 | Windows evidence loop is slow (Eric must run tools) | High | Schedule | Single command, both reports, clear PASS/FAIL/UNKNOWN |

---

### 15. Architectural challenge and recommended changes

#### 15.1 Is official CLI subprocess execution still the best approach?

**Yes, for all three providers.** Alternatives considered:

| Alternative | Assessment |
|---|---|
| Provider HTTP APIs with API keys | Simplest technically, but violates the subscription-only requirement. Rejected |
| Claude Agent SDK (TypeScript) | Official, same subscription semantics as `claude -p` [DOC A7], richer interrupt control. But it is Claude-only, adds a dependency, and the legal page steers "developers building products" to API keys. Keep the CLI for uniformity; revisit if Windows cancellation of `claude.exe` fails |
| Long-lived agent servers (Grok ACP `grok agent stdio`; Codex app-server/MCP modes) | Better streaming and stdin, but persistent processes conflict with fresh sessions per turn and complicate cancellation. Keep as a documented fallback for Grok's stdin gap only |
| Third-party bridges or wrappers | Not official. Rejected (v0.3 rule 2) |
| Consumer website automation | Prohibited. Rejected |

#### 15.2 Recommended architectural changes

1. **Adopt dedicated per-provider home directories** (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `GROK_HOME`) with one official sign-in each. This is the single strongest isolation and billing control available, it uses only documented variables, and it removes the need for `--bare` (which cannot use a subscription). Candidate ADR-005.
2. **Require JSON output for every provider.** Claude prints some failures, including missing authentication, as ordinary stdout text; text mode could store an error as an agent's reply.
3. **Make Windows launcher kind a gate.** Only real `.exe` launchers are allowed; `.cmd`/`.ps1` shims make the provider ineligible until reinstalled with the official standalone installer.
4. **Treat Stop on Windows as hard termination plus verification**, not a graceful signal, and keep "unresolved work blocks the next launch".
5. **Record provider-internal retries** as a known limit of "no automatic retries": Boardroom controls launches, not the CLI's own retry loop.

#### 15.3 Simpler approaches that keep the requirements

- Drop the separate structured-schema feature (`--json-schema`, `--output-schema`) from M0/M2. Plain JSON envelopes with a text reply are enough for Ask and Council and avoid three different schema mechanisms.
- Start M0B with Claude only if Grok and Codex evidence lags. The milestone is not complete until all three are cleared or reported blocked, but the cleared adapter can unblock M2 planning (Eric decides; v0.3 forbids calling the three-agent goal complete without all three).
- One feature that could be removed from the MVP: in-run streaming of partial replies. Final-reply-only keeps parsers simple and cancellation unambiguous.

#### 15.4 Requirements that cannot be reliably enforced

| Requirement | Why | Best available control |
|---|---|---|
| No billing fallback | Account settings (Codex credits, auto-reload, Grok top-up, Claude extra usage) live in Eric's accounts | Eric's confirmations, env stripping, usage before/after, stop on first sign |
| Provider-side cancellation and quota refund | Local termination cannot reach provider servers | Count every launch; document |
| Exactly-once execution | Crash between launch and record | Commit attempt before launch; mark interrupted (v0.3 rule 5) |
| Network isolation of the model's tools on native Windows | Claude has no Windows sandbox; Grok's sandbox is Linux/macOS; Codex unelevated sandbox has weaker network isolation | Remove tools (Claude `--tools ""`), deny web tools (Grok), read-only sandbox plus `web_search` disabled (Codex) |
| No provider retention | Provider policies apply | Document per provider; Grok persists sessions locally too |
| Terms compliance | Interpretation is Eric's and the providers' | Explicit owner decision; personal, low-volume, human-started use only |
| Stable parsing | Codex and Grok exit codes and Grok JSON fields are undocumented | Fixture parsers and version pinning per verification |

#### 15.5 Council budget (six attempts for six required turns)

Preserved unchanged as instructed. For the record: if each turn fails independently with probability p, a Council completes with probability (1 - p)^6. At p = 5% that is about 74%; at p = 10% about 53%. M0B and M2 should record per-provider failure rates so Eric can decide about recovery with data, as planned.

---

### 16. Decisions required from Eric

| # | Decision | Recommendation |
|---|---|---|
| D1 | Approve the M0A scope, test list (T1 to T24) and file list in sections 7 and 10 | Approve |
| D2 | Approve Node.js LTS (24+), zero runtime dependencies, `typescript` and `@types/node` as the only devDependencies, `node:test` as the framework | Approve |
| D3 | Adopt dedicated per-provider home directories with one official sign-in each, as a candidate ADR-005, for M0B and later | Approve |
| D4 | Allow the diagnostic's opt-in `--versions` flag to run `<cli> --version` (no model call) | Approve as opt-in |
| D5 | Keep the diagnostic from reading provider config file contents (existence only) | Approve (no reading) |
| D6 | Use `taskkill /T /F` for Windows tree termination in M0A; defer a Job Object helper unless T15 shows survivors | Approve |
| D7 | Before M0B, provide the account evidence in 9.2 for each provider (no credentials) | Required for M0B |
| D8 | Grok: confirm plan name; accept prompt-by-argument for M0B, or prefer ACP stdio if long inputs are needed later | Accept argument mode for M0B |
| D9 | Decide, per provider, whether personal, human-started, low-volume scripted use through the official CLI fits the terms you accepted; leave any provider disabled where you are not comfortable | Eric's call; Claude flags it as a genuine open question for Codex and Claude wording |
| D10 | Next assignment: documentation correction in section 0; leave the Boardroom-v0.3.md header text unchanged | Approve |
| D11 | M0B call budget: echo batch 3 launches, cancel batch 3 launches, each separately approved, zero retries | Approve when M0A is accepted |
| D12 | Confirm PROJECT_STATUS pending decision 2 (operating instructions section 14) is resolved | Confirm |

This proposal stops here for Grok's review (G1) and ChatGPT's review (P1). No files in the repository were changed, no branch, commit or pull request was created, nothing was installed, and no provider was invoked.

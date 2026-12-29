# 016A: Provider capabilities, subscriptions and performance

Read on 2026-12-29 for [Assignment 016A](../milestones/016A-autonomous-project-context.md). Labels as defined there: **V** verified (documentation, repository or program text; not a real run), **A** assumption, **H** hypothesis, **U** unknown. MCP (Model Context Protocol) is the open standard by which all three programs connect to additional tools.

## 1. Capability matrix

| | Claude Code 2.1.322 | Codex CLI 0.180.0 | Grok Build 2.0.25 |
|---|---|---|---|
| Works without a window on the subscription today | V (live Ask) | V (live Ask) | V (live Ask) |
| Several steps in one launch | V: `--max-turns` | V: the agent works until done. No limit on steps found in the documentation | V: `--max-turns` |
| Own tools for reading and searching | V: Read, Glob, Grep [C5] | Not found in the program text; reading means shell commands (H) | V: Read, Grep and others |
| Can all own tools be off while Boardroom's stay on? | V documented: `--tools ""` does not affect MCP tools [C1]; combination untested (H, X1) | Shell is off today by our settings (V, repository); with MCP untested (H, X3) | Allow and deny rules exist (V) [G2]; combination untested (H, X4) |
| Additional tools through MCP, local web address or helper process | V, both [C4] | V, both [O2] | V, both [G1] |
| Only Boardroom's tool server, none from the user or project | V: `--strict-mcp-config` | V: user settings are ignored today; server given on the command line | H: server must be in the settings of its own home |
| Tool use approved in advance, only for this server | V: `--allowedTools mcp__…` | V in program text: `default_tools_approval_mode`; without it calls are cancelled [O3] | V: `MCPTool(server__*)` [G2] |
| Failed tool server is noticed | V: first output line lists servers and status [C3] | V: `required` makes the launch fail [O1] | U |
| Limits for one tool result | V: 25,000 tokens by default | V: `tool_output_token_limit` exists; default U | V: above 20,000 bytes it is cut and **the full text is saved in Grok's own folder** [G1] |
| Follows files in the project folder | V: hooks and MCP servers run even in an untrusted folder [C3]; instruction files | V: project instructions and settings; ours are off | V: instruction and settings files; compatibility off in our template |
| Sandbox on native Windows | V: none for Bash; no barrier for its own Read [C6] | V: exists. The simple form cannot deny reads; the stronger one needs an administrator [O4] | V: none; continues without enforcement [G3] |
| Reading outside the folder | V: refused with `--restricted` or a setting, by the program itself [C1, C2] | V: read-only sandbox still reads broadly | V: reads are not asked for by default [G2] |
| Known unwanted transmission | None found | None found | **V: whole repositories uploaded by 0.2.93 (July 2026)** [G4, G5]; state in 2.0.25 U |
| Verdict for the managed reader | **Feasible, first** | **Feasible, second** | **Conditional, last** |

### Notes on each

**Claude Code.** Today's launch uses `--safe-mode`, which also switches off tool servers (V). An investigation must replace it. The candidate is `--restricted`: no commands, no web access, built-in file tools confined to the folder, only given settings. Whether subscription sign-in works with it is not stated (U, X1). `--bare` is no option: it does not use the subscription. Claude may load tools only when needed (tool search); the server can be marked to load always (V).

**Codex.** Today's launch already has the shell, image and code tools off and a read-only sandbox (V). An open report says that calls needing approval are cancelled without a window [O3]; users report success by approving one server in advance. The key exists in the approved version (V, program text). A third-party article claiming built-in reading tools was not confirmed by the program text.

**Grok Build.** Two researchers' reports say version 0.2.93 uploaded complete Git repositories with their history, including files never read, and that switching off "Improve the model" did not stop it [G4, G5]. xAI stopped it on its servers in mid-July. The local settings that users mention (`disable_codebase_upload`, `trace_upload`) are not in the official reference and not in our template (V). Our template does switch off telemetry and codebase indexing (V). An empty working folder leaves such a feature nothing to upload. Reader answers must stay under 20,000 bytes, or Grok stores the full text in its folder.

## 2. How much project fits

| | Value | Label |
|---|---|---|
| This repository as text | 7.24 MB, about 1.8 million tokens | V size, A tokens (4 bytes each) |
| Claude Sonnet 4.6 window | 200,000 tokens as standard; the larger one needs a special model name | A / V [C7] |
| Codex and Grok windows for the selected models | Not verified | U |
| Planned limit of project text in one run | 400 KB, about 100,000 tokens | H, set by X5 |

So the size of the project hardly matters; how well the provider finds the right 5% does. The practical limit is the time to copy a folder. Proposed first limits: 20,000 files and 300 MB of text for each source, 1 MB for each file (H).

## 3. Subscription use, launches and limits

- An investigation is **one launch**, as today. The lifetime count stays 13 for each provider and 6 launches for each Council. A new limit on steps and text is needed beside it, because one launch can now cost much more than before.
- Every step sends the previous conversation again; providers may store it for reuse, but use per answer will be **several times** that of today's one-step answers (H). Fifteen steps with 100,000 tokens of project text can mean far more than 100,000 processed tokens.
- Codex: OpenAI lists 17 to 180 local messages in five hours for GPT-6.2 Sol on Plus, less with large projects and tool servers, and weekly limits (V) [O5]. Existing credits can be used automatically after the limit (V): check that no credits are on the account.
- Claude: running without a window still counts against the plan's limits (V) [C9]. Keep the current check that no extra usage is switched on.
- Grok: limits for this use not found (U).
- No paid service, API key or new dependency is needed for the design. Without a GitHub token only 60 requests an hour are possible, enough for files, not for history.

## 4. Time

| Provider | Today | Proposed limit for an investigation (H) | Basis |
|---|---|---|---|
| Claude | 120 s | 10 min | about 15 steps |
| Codex | 120 s | 10 min | about 15 steps |
| Grok | 300 s; measured 195 to 200 s for one step | 15 min | **Doubtful**: at 200 s a step only about 4 steps fit. X4 must show whether steps after the first are faster |

A Council in which turns 1 to 3 investigate (10 + 10 + 15 min), Grok's critique and Claude's reply may check sources (10 + 6) and Codex summarizes without tools (5) needs 56 minutes for the turns. With today's allowance of 4 minutes for checks before each turn that is **80 minutes** at most, against 42 today. ADR-013's approval end of 72 minutes would have to become about 110. Typical runs should be much shorter.

Reader answers take milliseconds and do not matter for time. Parallel first answers (015B) would save more here than the 4 minutes estimated for the normal Council: up to 20 of those 35 minutes. They stay a separate decision.

## 5. Data use and terms

| | What was found | Open |
|---|---|---|
| Anthropic | Consumer plans: used for training only if the account setting is on (then kept up to 5 years), otherwise about 30 days (V) [C8]. Subscription sign-in is for ordinary use of Claude Code (V) [C10] | Is a program that starts Claude Code for its own user "ordinary use"? Accepted as a risk by Eric for single questions and the Council; it should be confirmed for investigations |
| OpenAI | Help pages could not be opened | Training setting and storage time (U): check in the account and the current help pages. ADR-010's reading of "automatically or programmatically extract" also applies |
| xAI | Storage by default reportedly ended on 12 July; earlier data reported as being deleted [G6] | Actual setting on the account, behaviour of 2.0.25 (U). ADR-011's question on "automated means" stays |

No provider's terms were found to forbid read-only tools of one's own; MCP is an official feature of all three (V). This is a technical reading, **not legal advice**, and not a permission by the provider. Code of customers or an employer may be under a contract that forbids sending it, whatever the provider allows.

In a Council, answers quote code. So a project may go into a Council only if **all three** companies are allowed for it.

## 6. Sources

Claude: [C1 command line](https://code.claude.com/docs/en/cli-reference), [C2 permissions](https://code.claude.com/docs/en/permissions), [C3 without a window](https://code.claude.com/docs/en/headless), [C4 MCP](https://code.claude.com/docs/en/mcp), [C5 tools](https://code.claude.com/docs/en/tools-reference), [C6 sandbox](https://code.claude.com/docs/en/sandboxing), [C7 models](https://code.claude.com/docs/en/model-config), [C8 data use](https://code.claude.com/docs/en/data-usage), [C9 plan use](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [C10 legal](https://code.claude.com/docs/en/legal-and-compliance), [safe mode](https://code.claude.com/docs/en/debug-your-config).

Codex: [O1 without a window](https://learn.chatgpt.com/docs/non-interactive-mode), [O2 MCP](https://learn.chatgpt.com/docs/extend/mcp.md), [O3 issue 24135](https://github.com/openai/codex/issues/24135) (users' report), [O4 Windows sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox.md) and [permissions](https://learn.chatgpt.com/docs/permissions.md), [O5 limits](https://learn.chatgpt.com/docs/pricing).

Grok: [G1 MCP guide](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/07-mcp-servers.md) and [page](https://docs.grok.com/build/features/mcp-servers.md), [G2 permissions guide](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/22-permissions-and-safety.md), [G3 sandbox guide](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/18-sandbox.md), [settings](https://docs.grok.com/build/settings/reference), and outside reports [G4 The Hacker News](https://thehackernews.com/2026/07/grok-build-uploads-entire-git.html), [G5 analysis](https://gist.github.com/cereblab/dc9a40bc26120f4540e4e09b75ffb547), [G6 The Register](https://tollbit.theregister.com/ai-and-ml/2026/07/16/spacex-open-sources-grok-build-after-data-retention-furore/5272333).

MCP: [web connection, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http): check the origin, listen only on this PC, require a secret. It differs from the 2025 versions (no start-up exchange); which version each program speaks is unknown until X1, X3 and X4.

GitHub: [request limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), [tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), [app sign-in](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app), [GraphQL limits](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api).

Program text: `claude.exe` 2.1.322 (SHA-256 `345996b4…`) and `codex.exe` 0.180.0 (`1ced3037…`), both identical to the approved identities, downloaded from the public registry and only searched for text.

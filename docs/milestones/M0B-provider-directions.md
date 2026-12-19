# M0B provider directions D1 to D9 (recorded in Assignment 004B.2)

| Item | Value |
|---|---|
| Source | 003B Provider Readiness Proposal, section 10 (decisions D1 to D9); approved as directions by the Architect and Grok Review 010 and relayed by Eric in Assignment 004B.2 |
| Status | **Directions for future implementation.** They authorize nothing: no installation, initialization of Eric's provider homes, authentication, provider command or live test |
| M0B | **NOT AUTHORIZED** |

| # | Direction | What it means for later work | Not authorized by it |
|---|---|---|---|
| D1 | Reuse the verified, signed native Claude executable | Claude Code is used through the native `claude.exe` behind Eric's npm install (Windows run of 004B: `NATIVE_VERIFIED`, "Anthropic, PBC", 2.1.322), selected by absolute path, never through the `.cmd` shim. Its content identity must be approved separately (F-010) | Running it |
| D2 | Prefer the official Codex installation channel | Codex is installed by Eric with OpenAI's official installer; readiness then discovers it | Installing it |
| D3 | Official Grok installer, subject to an assessment of its Git and installation side effects | Before installing, assess the bundled Git and PATH changes (003B U6) | Installing it |
| D4 | Preserve the global API-key configuration and isolate Boardroom's launch environment | `OPENAI_API_KEY` (and any other key) stays set globally and is never read or changed. Boardroom's children get an allowlisted environment without it. The M0A billing guard stays strict; any change to it is a reviewed decision | Changing the guard or the global environment |
| D5 | Dedicated provider configuration homes | [ADR-005](../decisions/ADR-005-dedicated-provider-homes.md) (Proposed): `%LOCALAPPDATA%\Boardroom\providers\{codex,claude,grok}` with reviewed templates, plus the empty working directory | Initializing Eric's real homes |
| D6 | Grok: headless transport first, ACP as fallback | Grok's first integration uses headless `-p` with stdin (003B U2 pending); the Agent Client Protocol is the fallback if headless proves unsuitable | Implementing either |
| D7 | Offline readiness permitted; actual provider commands need separate authorization | This diagnostic is the permitted part. `--version`, `--help`, `login`, `status`, `whoami`, `models`, `inspect` need their own authorization and budget | Any provider command |
| D8 | Terms and permitted-use decision | **Pending Eric's approval.** No live use until Eric records his decision on each provider's terms for scripted personal use | Live use |
| D9 | Subscription-only operation with no automatic paid fallback | Subscription sign-in only (Codex `forced_login_method = "chatgpt"`, Claude `authMethod` claude.ai, Grok without API key and with a first-party model); any API-key or credit route is a blocking error, never a fallback | Any paid route |

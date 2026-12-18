# Provider readiness diagnostic (Assignment 004B)

| Item | Value |
|---|---|
| Assignment | 004B — Offline Provider Readiness Diagnostic |
| Milestone | M0B Preparation (M0B itself is **not** authorized) |
| Source proposal | 003B Provider Readiness Proposal, step 1 (reviewed by ChatGPT and Grok) |
| Authorization | Offline implementation only |
| Code | `src/readiness/`, `tools/readiness/`, `test/readiness/` |

This utility answers one question for each of OpenAI Codex, Anthropic
Claude Code and xAI Grok Build: **how close is this PC to the next,
separately authorized step** (non-model provider commands such as
`--version`)? It does so without starting any provider, without signing
in and without any model or API request.

It never establishes that a provider is signed in, that a subscription
covers headless use, or that billing is safe. Every report states
authentication, subscription eligibility and billing behaviour as
**NOT VERIFIED**.

## 1. Commands

Until the npm script is added (section 11), run the tool directly with
Node.js 24 from the repository folder:

| Command | What it does | Writes |
|---|---|---|
| `node tools/readiness/run.ts` | Read-only discovery. Sanitized Markdown and JSON reports | `diagnostics-output/boardroom-readiness-<time>.md/.json` (git-ignored) |
| `node tools/readiness/run.ts --init` | **Preview** of every proposed file-system change | Nothing |
| `node tools/readiness/run.ts --init --apply` | Creates absent Boardroom-owned provider homes and isolation files. **Do not run until separately authorized** | Only the items listed by `--init` |
| `node --test --test-concurrency=1 "test/readiness/*.test.ts"` | Readiness tests R01 to R15 (synthetic fixtures only) | Temporary folders only |

Options: `--exe <codex|claude|grok>=<absolute path>` (choose a native
executable explicitly), `--root <absolute path>` (providers root other
than the default), `--out <absolute path>` (report folder), `--help`.
Unknown or malformed options stop the tool with exit code 1.

Exit codes: 0 done; 1 usage error or failure; 2 reports withheld because
the self-check found possibly sensitive content.

## 2. What it does and never does

Does (passively):

- Lists PATH matches for `codex`, `claude`, `grok` and reads at most 8 KB
  of each `.cmd`/`.ps1` launcher to find the file it points at.
- Checks the supported installation locations (section 3).
- Reads the `version` field of an npm package's own `package.json`.
- On Windows only: starts **one** Windows PowerShell 5.1 process from
  `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` with
  `-NoProfile -NonInteractive`. It reads, without executing them, the
  Authenticode signature (`Get-AuthenticodeSignature`) and version
  resource (`VersionInfo`) of each native candidate and of `git.exe`,
  plus three registry values (Smart App Control state, Windows build
  values) and the current token's elevation. Candidate paths are passed
  as JSON data in one environment variable, never placed in the script
  text. The child gets a minimal environment with no credential or
  provider-specific variable. Cmdlets are module-qualified.
- Lists environment-variable **names** and classifies them with the M0A
  billing guard's own rules.
- Checks presence (not contents) of personal provider configuration
  (`~/.claude`, `~/.claude.json`, `~/.codex`, `~/.grok`), of
  `%APPDATA%\Anthropic` and of `%ProgramFiles%\ClaudeCode\managed-settings.json`.

Never does:

- Start `codex`, `claude`, `grok`, `npm`, `winget` or `git`; run
  `--version`, `--help`, `whoami`, `login`, `auth status` or any provider
  command.
- Install, update or remove anything, even when a provider is missing.
- Read a credential value (a guard throws if code tries to read the
  value of any variable outside a fixed non-secret list: `PATH`,
  `PATHEXT`, `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, `ProgramFiles*`,
  `SystemRoot`, `PROCESSOR_ARCHITECTURE*`, `HOME`, `XDG_DATA_HOME`).
- Change, remove or read `OPENAI_API_KEY` (it stays exactly as it is).
- Read, copy or import personal provider configuration or credentials.
- Change Windows security settings or request elevation.
- Use the network.

## 3. Executable discovery strategy

For each provider, candidates come from four sources and are
de-duplicated by real path (case-insensitive on Windows):

| Source | Detail |
|---|---|
| Explicit | `--exe provider=<absolute path>` |
| PATH | Every PATH entry, in order, with `PATHEXT` extensions plus `.ps1` |
| Launcher target | The file a `.cmd`/`.ps1` launcher points at (`"%dp0%\..."`, `$basedir/...`); a node-script launcher's `node.exe` is ignored |
| Supported locations | Below, built from `%APPDATA%`, `%LOCALAPPDATA%`, `%USERPROFILE%` (no user name is ever hard-coded) |

Supported locations (Windows):

| Provider | Location | Basis |
|---|---|---|
| Claude | `%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe` (and the same layout next to any npm launcher on PATH) | npm package `bin` field `bin/claude.exe` (registry, 2.1.352); location observed by ChatGPT on Eric's PC |
| Claude | `%USERPROFILE%\.local\bin\claude.exe` | Documented native installer location [003B A4] |
| Claude | `%LOCALAPPDATA%\Microsoft\WinGet\Links\claude.exe` | Inferred WinGet link folder |
| Codex | `%APPDATA%\npm\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe`, the hoisted `node_modules\@openai\codex-win32-x64\...` form, and the `-arm64` / `aarch64-pc-windows-msvc` forms | Published package layout of `@openai/codex` 0.179.0 (`bin/codex.js` is a Node launcher that runs this file) |
| Codex | Official PowerShell installer | **Undocumented location** [003B U7]: found only through PATH |
| Grok | `%USERPROFILE%\.grok\bin\grok.exe` | Grok Build user guide: "The PowerShell installer automatically adds `%USERPROFILE%\.grok\bin` to your User PATH" |

Classification (from the file name and its first 4 bytes, never by
running it): `native-exe` (PE header), `cmd-launcher`, `ps1-launcher`,
`bat-launcher`, `node-script`, `redirect-shim` (Scoop-style `.shim`
sidecar), `unknown`. Only `native-exe` is usable on Windows.

Selection:

1. An explicit path wins if it is an existing native executable;
   otherwise the result is `EXPLICIT_INVALID` and nothing else is chosen.
2. No candidates: `NOT_FOUND`.
3. Only launchers: `LAUNCHER_ONLY`. Other files only: `UNSUPPORTED`.
4. More than one distinct native executable: `AMBIGUOUS` (never resolved
   by guessing; choose with `--exe`).
5. Exactly one: selected, then judged by its signature:

| Signature | Claude (documented publisher "Anthropic, PBC") | Codex, Grok (no documented publisher) |
|---|---|---|
| Valid, expected publisher | `NATIVE_VERIFIED` | n/a |
| Valid, other publisher | `NATIVE_REJECTED` | `NATIVE_UNVERIFIED` (publisher reported for Eric to confirm) |
| NotSigned | `NATIVE_REJECTED` | `NATIVE_UNVERIFIED` |
| HashMismatch, NotTrusted, Incompatible | `NATIVE_REJECTED` | `NATIVE_REJECTED` |
| Unreadable / not Windows | `NATIVE_UNVERIFIED` | `NATIVE_UNVERIFIED` |

Conflicts reported: several native installations, several install
methods, and "your terminal finds a launcher first on PATH" (Boardroom
never uses PATH or launchers, so Eric's own command keeps working).

Version metadata, in order: the npm package manifest (confirmed), the
file version resource (confirmed), the install path (inferred).

## 4. Readiness classifications

| Level | Values |
|---|---|
| Executable | `NOT_FOUND`, `LAUNCHER_ONLY`, `UNSUPPORTED`, `AMBIGUOUS`, `EXPLICIT_INVALID`, `NATIVE_REJECTED`, `NATIVE_UNVERIFIED`, `NATIVE_VERIFIED` |
| Dedicated home | `ABSENT`, `EMPTY`, `INITIALIZED` (marker + templates match), `MODIFIED` (marker, template missing or edited), `FOREIGN` (content not created by Boardroom), `INVALID` (link, file, bad root), `UNAVAILABLE` |
| Billing environment | `CLEAR`, `CONFLICT` (names the M0A guard treats as blocking for this provider) |
| **Provider** | `UNAVAILABLE` (no executable) · `BLOCKED` (launcher only, ambiguous, rejected, invalid explicit path, foreign or invalid home) · `PREREQUISITES_MISSING` (unverified signature, home not initialized, blocking variable names) · `READY_FOR_PROVIDER_COMMAND_CHECKS` (ready for the next, separately authorized step only) |

Every fact carries a basis: `confirmed`, `inferred` or `unavailable`.

## 5. Dedicated provider homes

Default root: `%LOCALAPPDATA%\Boardroom\providers`, with one folder per
provider:

| Provider | Folder | Variable a future launch sets |
|---|---|---|
| Codex | `%LOCALAPPDATA%\Boardroom\providers\codex` | `CODEX_HOME` |
| Claude | `%LOCALAPPDATA%\Boardroom\providers\claude` | `CLAUDE_CONFIG_DIR` |
| Grok | `%LOCALAPPDATA%\Boardroom\providers\grok` | `GROK_HOME` |

The root is refused (`INVALID`) if it is inside the Boardroom repository,
inside any Git work tree, inside `~/.claude`, `~/.codex`, `~/.grok` or
`~/.claude.json`, is relative, is or passes through a symbolic link or
junction, or needs more than two missing parent folders.

Rules for initialization (`--init --apply`):

- Creates only absent directories (one level at a time) and absent files
  (exclusive create: an existing file is never replaced, even if it
  appears between the preview and the run).
- Writes the ownership marker `boardroom-home.json` first, then the
  isolation template.
- Never writes into a folder that has content but no Boardroom marker
  (`FOREIGN`); never follows links; never deletes anything.
- In a Boardroom home, recreates a missing template file but leaves an
  edited one alone (`MODIFIED`, reported for review).
- Other entries in a home (for example a sign-in store created later by
  the provider) are counted only; their names and contents are never
  read.

### Exact proposed file-system changes (fresh PC, default root)

| # | Action | Path | Bytes | Hash (SHA-256, first 16 hex) |
|---|---|---|---|---|
| 1 | create directory | `%LOCALAPPDATA%\Boardroom` | | |
| 2 | create directory | `%LOCALAPPDATA%\Boardroom\providers` | | |
| 3 | create directory | `...\providers\codex` | | |
| 4 | create file | `...\providers\codex\boardroom-home.json` | 271 | `14873610dfa45546` |
| 5 | create file | `...\providers\codex\config.toml` | 411 | `eb07124aea9b0417` |
| 6 | create directory | `...\providers\claude` | | |
| 7 | create file | `...\providers\claude\boardroom-home.json` | 272 | `e328f5072df2cc5e` |
| 8 | create file | `...\providers\claude\settings.json` | 423 | `a5851e6acfc9cb3f` |
| 9 | create directory | `...\providers\grok` | | |
| 10 | create file | `...\providers\grok\boardroom-home.json` | 270 | `37703f7af67eec3e` |
| 11 | create file | `...\providers\grok\config.toml` | 838 | `748c95cb3095f732` |

Nothing else is created anywhere. `--init` prints this list for the
actual PC (steps for items that already exist become "keep" or "skip").

## 6. Isolation configuration templates

The templates are fixed text in `src/readiness/templates.ts`. They are
never built from or merged with personal configuration and contain no
credential, API-key or routing setting (test R10). They follow 003B
option 6.4 A: isolation settings live in each dedicated home's own file,
so the M0A billing guard needs no change.

### Claude: `settings.json` (in `CLAUDE_CONFIG_DIR`)

```json
{
  "env": {
    "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
    "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
    "DISABLE_AUTOUPDATER": "1",
    "ENABLE_CLAUDEAI_MCP_SERVERS": "false"
  },
  "autoMemoryEnabled": false,
  "disableAllHooks": true,
  "disableBundledSkills": true,
  "disableClaudeAiConnectors": true,
  "enableAllProjectMcpServers": false,
  "enabledPlugins": {}
}
```

| Setting | Purpose | Reference | Version-dependent |
|---|---|---|---|
| `env.CLAUDE_CODE_DISABLE_AUTO_MEMORY` | No auto memory | code.claude.com/docs/en/env-vars [003B A10] | Yes |
| `env.CLAUDE_CODE_DISABLE_CLAUDE_MDS` | No CLAUDE.md (user, project, auto memory) | env-vars [A10] | Yes |
| `env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | No non-essential traffic | env-vars [A10] | No |
| `env.DISABLE_AUTOUPDATER` | Verified binary is not auto-updated | /docs/en/setup [A4] | No |
| `env.ENABLE_CLAUDEAI_MCP_SERVERS` = false | No claude.ai connectors | env-vars, /mcp [A10] | Yes |
| `autoMemoryEnabled` = false | No auto memory (settings form) | /docs/en/memory | Yes |
| `disableAllHooks` | No hooks, status line or file-suggestion commands | /docs/en/settings-reference | No |
| `disableBundledSkills` | No bundled skills or workflows | settings-reference | Yes |
| `disableClaudeAiConnectors` | No claude.ai connectors (settings form) | settings-reference, /mcp [A9, A10] | Yes |
| `enableAllProjectMcpServers` = false | Project `.mcp.json` servers never auto-approved | settings-reference | No |
| `enabledPlugins` = {} | No plugins ("a marketplace plugin with no entry at any scope stays off") | settings-reference | No |

Version notes: the settings marked "Yes" were checked against the
documentation retrieved on 2026-12-18; the installed executable observed
on Eric's PC is 2.1.322 and the current npm release is 2.1.352. They
must be rechecked against the installed version's own help in the later,
separately authorized provider-command step. Synced claude.ai skills have
no documented settings switch; the candidate `--safe-mode` launch flag
and the `system/init` event in M0B settle this [003B U10].

Claude's own development environment is preserved: Boardroom's folder is
separate from `%USERPROFILE%\.claude` and `%USERPROFILE%\.claude.json`,
which are checked for presence only.

### Grok: `config.toml` (in `GROK_HOME`)

```toml
# Boardroom-owned Grok Build configuration (template 1, Assignment 004B).
# Used only when GROK_HOME points to this directory. Do not add personal settings here.
# No model.api_key or model.env_key: a subscription sign-in is the only intended credential.
# Model selection is NOT set here: every future Boardroom launch must pass an explicit
# first-party Grok model with -m (third-party models in Grok Build bill credits from first use).

[cli]
auto_update = false

[memory]
enabled = false

[features]
telemetry = false
feedback = false
codebase_indexing = false

[session]
load_envrc = false

[compat.claude]
skills = false
rules = false
agents = false
mcps = false
hooks = false
sessions = false

[compat.cursor]
skills = false
rules = false
agents = false
mcps = false
hooks = false
sessions = false

[compat.codex]
sessions = false
```

References: Grok Build user guide "Configuration" (harness compatibility:
every `[compat.*]` cell defaults to true; `skills` scans
`~/.claude/skills`, `rules` scans `.claude/rules`, `agents` scans
`CLAUDE*.md`, `mcps` scans `~/.claude.json`, `hooks` scans
`~/.claude/settings.json`; Codex cells other than `sessions` are
documented as reserved and inert) [003B G7]; memory ("an explicit
`[memory] enabled = false` turns it off even when a managed remote
setting enables it"); `[cli] auto_update` [G2, G7]. Grok also honours
`GROK_CLAUDE_*_ENABLED` / `GROK_CURSOR_*_ENABLED` / `GROK_MEMORY`
environment overrides; the diagnostic reports them by name
(`grok-compat-override`), and Boardroom children never receive them.

Pending native verification (unchanged from 003B): bare `-p` reading the
prompt from stdin [U2], tool-denial syntax [U3], the `--api-key` /
`--auth-token` variable names [U5]. The first-party model identifier is
chosen later from `grok models`.

### Codex: `config.toml` (in `CODEX_HOME`)

```toml
# Boardroom-owned Codex configuration (template 1, Assignment 004B).
# Used only when CODEX_HOME points to this directory (for example at sign-in).
# Boardroom launches pass --ignore-user-config, so launch-time settings are repeated with -c.
# Credentials stay in this directory's own file store; ChatGPT sign-in is the only permitted method.
cli_auth_credentials_store = "file"
forced_login_method = "chatgpt"
```

References: learn.chatgpt.com/docs/auth.md [003B C3]. In the Codex source,
`file` stores credentials in `CODEX_HOME/auth.json`, and with
`forced_login_method = "chatgpt"` an API-key credential causes "ChatGPT
login is required, but an API key is currently being used. Logging out."

`CODEX_HOME` requirements: a dedicated folder used only by Boardroom;
sign-in into it once with ChatGPT (later, separately authorized); every
launch passes `--ignore-user-config --ignore-rules --ephemeral --sandbox
read-only --skip-git-repo-check -c forced_login_method="chatgpt" -c
web_search="disabled"` (003B 6.1). The global `OPENAI_API_KEY` is
preserved; the readiness report names it as a Codex billing-environment
`CONFLICT` because the unchanged M0A guard blocks Codex launches while
it is present. 003B D4 describes the per-window removal for M0B.

## 7. Environment readiness checks

| Check | Method | Basis |
|---|---|---|
| Windows build, version, edition | Registry `CurrentBuild`, `UBR`, `DisplayVersion`, `EditionID` via the probe; `os.release()` fallback | confirmed |
| Architecture | `PROCESSOR_ARCHITEW6432` / `PROCESSOR_ARCHITECTURE`; Node `process.arch` | confirmed |
| Smart App Control | Registry `HKLM\SYSTEM\CurrentControlSet\Control\CI\Policy\VerifiedAndReputablePolicyState` (0 off, 1 on, 2 evaluation) | **inferred** (not a documented Microsoft interface); confirm in Windows Security > App & browser control |
| Elevation | `WindowsPrincipal.IsInRole(Administrator)` for the current token; never requests elevation | confirmed |
| Git for Windows | PATH, `%ProgramFiles%\Git\cmd\git.exe`, `%LOCALAPPDATA%\Programs\Git\cmd\git.exe`; version resource; never runs Git | confirmed / unavailable |
| Installation conflicts | Discovery (section 3) | confirmed |
| Dedicated-home readiness | Section 5 | confirmed |
| Environment-variable conflicts | Names only, M0A guard rules | confirmed |
| Claude managed settings | Presence of `%ProgramFiles%\ClaudeCode\managed-settings.json` | inferred location |
| Anthropic profiles | Presence of `%APPDATA%\Anthropic` (profiles can outrank a claude.ai sign-in [003B A3]) | confirmed presence |

## 8. Native Windows verification (Eric)

Read-only. Nothing is installed, created or changed outside the
git-ignored `diagnostics-output` folder.

1. Open PowerShell (not as Administrator) in your Boardroom folder.
2. Get the branch: `git fetch origin` then
   `git checkout claude/project-thread-uxz3ij` and `git pull`.
3. Check Node.js: `node --version` should print `v24.x`.
4. Run the readiness tests: `node --test --test-concurrency=1 "test/readiness/*.test.ts"`.
   Expect all to pass (R15 runs only on Windows and reads Node.js's own
   signature).
5. Run the existing suite to confirm nothing changed: `npm test`.
6. Run the diagnostic: `node tools/readiness/run.ts`. It takes a few
   seconds and prints a summary and two report paths.
7. Optional preview: `node tools/readiness/run.ts --init`. It only
   prints the proposed changes. **Do not run `--init --apply`** until it
   is authorized.
8. Open the `.md` report, check it, and share it (and the `.json` if
   asked). It contains no user name, no credential value and no
   user-specific path; the self-check withholds it otherwise.

Expected on Eric's PC (from the 004B assignment facts, to be confirmed):
Claude `NATIVE_VERIFIED` through the npm package (publisher "Anthropic,
PBC", version 2.1.322), Codex and Grok `UNAVAILABLE`, Codex billing
environment `CONFLICT` (OPENAI_API_KEY), every home `ABSENT`.

## 9. Rollback

- Discovery and `--init` change nothing; delete any
  `diagnostics-output\boardroom-readiness-*` files to remove reports.
- After an authorized `--init --apply`: delete
  `%LOCALAPPDATA%\Boardroom\providers` (and `%LOCALAPPDATA%\Boardroom` if
  it is then empty). Nothing outside that folder was created or changed.
  Do this only before any provider sign-in has been made into those
  folders, or accept that it also removes those Boardroom-only sign-ins.
- Code: revert the 004B commit(s) or close the pull request; no existing
  file was changed except as listed in the pull request.

## 10. Remaining unknowns

- Real Authenticode results on Eric's PC (the probe has only run against
  mocks in the cloud; R15 checks it natively on Node.js itself).
- Exact Windows behaviour of `Get-AuthenticodeSignature` on the
  npm-installed `claude.exe` (expected Valid, "Anthropic, PBC").
- Codex official-installer location and Grok/Codex publishers.
- Whether Constrained Language Mode or AppLocker policies block the
  probe (it then reports signature "unavailable" and nothing fails).
- Version-dependent Claude settings (section 6) against the installed
  version.
- All 003B unknowns U1 to U13 that need provider commands or M0B.

## 11. Integration with Assignment 004A (shared files)

004B adds only new files. It changes no existing file, so it does not
touch `package.json`, `PROJECT_STATUS.md`, `CHANGELOG.md`, `CLAUDE.md`,
native launcher, process-termination or containment code. To be applied
when both assignments are integrated (one small change, owned by 004A or
the integration step):

```json
"readiness": "node tools/readiness/run.ts",
"test:readiness": "node --test --test-concurrency=1 \"test/readiness/*.test.ts\""
```

After that, `npm run readiness` replaces `node tools/readiness/run.ts`,
and `npm run readiness -- --init` passes options. Optionally extend
`npm test` to include `test/readiness/*.test.ts`. The shared status
documents should then record 004B (not edited here to avoid concurrent
edits with 004A).

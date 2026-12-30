# Provider readiness diagnostic (Assignments 004B and 004B.2)

| Item | Value |
|---|---|
| Assignments | 004B — Offline Provider Readiness Diagnostic; 004B.2 — Provider Readiness Integration and Isolation Hardening |
| Milestone | M0B Preparation (M0B itself is **NOT AUTHORIZED**) |
| Source proposal | 003B Provider Readiness Proposal, step 1; 004B.1 assessment; Architect and Grok Review 010 conditions |
| Authorization | Offline implementation only. No provider installation, initialization of Eric's real homes, sign-in or execution |
| Code | `src/readiness/`, `tools/readiness/`, `tools/test-all/`, `test/readiness/` |
| Decision record | [ADR-005](../decisions/ADR-005-dedicated-provider-homes.md) (Accepted, 2026-12-25) |
| Rollback | [rollback.md](rollback.md) |
| Provider directions | [M0B provider directions D1 to D9](../milestones/M0B-provider-directions.md) |

This utility answers one question for each of OpenAI Codex, Anthropic
Claude Code and xAI Grok Build: **how close is this PC to the next,
separately authorized step** (non-model provider commands such as
`--version`)? It does so without starting any provider, without signing
in and without any model or API request.

It never establishes that a provider is signed in, that a subscription
covers headless use, that billing is safe, or that a provider may be
run. Every report states authentication, subscription eligibility and
billing behaviour as **NOT VERIFIED**, execution as **not authorized**
and M0B as **NOT AUTHORIZED**.

## 1. Commands

| Command | What it does | Writes |
|---|---|---|
| `npm run readiness` | Read-only discovery. Sanitized Markdown and JSON reports | `diagnostics-output/boardroom-readiness-<time>.md/.json` (git-ignored) |
| `npm run readiness -- --init --provider <codex\|claude\|grok>` | **Preview** for one provider home (010A): checks everything and lists what would be created. Prints the source fingerprint | Nothing |
| `npm run readiness -- --init --provider <p> --apply --confirm=<fingerprint>` | Creates that one home below the existing private Boardroom folder, or continues an interrupted one, then confirms it with a full report. **Do not run until separately authorized** ([010C procedure](../milestones/010C-windows-claude-home-procedure.md)) | Only the items the preview lists, and the two reports |
| `npm run test:readiness` | Readiness regression suite R01 to R38 (synthetic fixtures only; work-root reads confined to a simulated drive inside each fixture, 004B.6 and 005B.2B; R30 runs native junction fixtures on Windows only; R31 checks the inspection order, 005B.2C; R32 fixture path classification and safe fixture removal, 005B.2E) | Temporary folders only |
| `npm run test:all` | M0A suite (`npm test`) **and** readiness suite; both always run; fails if either fails | Temporary folders only |

`node tools/readiness/run.ts` still works directly. Options:
`--exe <codex|claude|grok>=<absolute path>` (choose a native executable
explicitly), `--root <absolute path>` (providers root other than the
default; it holds the dedicated homes only and never decides where
providers run), `--work-root <absolute path>` (the runtime work root to
validate, read-only; 005B.2B, step S2), `--out <absolute path>` (report
folder), `--help`. Unknown or malformed options stop the tool with exit
code 1; `--work-root` needs a value and may be given once. A value that
breaks the work-root rules (for example a relative path) is reported as
`INVALID` and blocks every provider; it is never replaced by a default.

**Creating the work root (009B, S4).** `npm run workroot -- --work-root
<path>` is a separate command. By default it only previews. Creation needs
`--create --confirm=<fingerprint>` and, on Eric's PC, decision **S4-5, which is
not given**. After an interruption use the
[manual recovery procedure](work-root-manual-recovery.md). Since report
schema 6 the journal's parent folders are judged by the amended contract J
([ADR-008](../decisions/ADR-008-journal-trust-anchor-and-private-application-folder.md));
the advisory S4 preview of schema 5 is gone.

**Runtime work root (005B.2B, ADR-007 Proposed).** Configured only with
`--work-root`: there is no default, no environment variable and no
configuration file. Without it the work root is `NOT_CONFIGURED`, the
working-directory isolation is `UNAVAILABLE`, and no provider reaches the
top readiness level (E-10). The tool only reads (rules V1 to V12,
permission contracts A to D, G9 for parent folders, through the same
single PowerShell 5.1 probe, E-7); it never creates, changes, adopts or
repairs a folder. An existing folder without Boardroom's own trusted
journal record is reported `EXISTS_NOT_OWNED` or `FOREIGN` and blocks. Statuses
and their readiness effect: [005B.2B implementation record](../milestones/005B.2B-S2-implementation-record.md);
native steps: [005B.2B Windows verification guide](../milestones/005B.2B-windows-verification-guide.md).

Exit codes: 0 done; 1 usage error or failure; 2 reports withheld because
the self-check found possibly sensitive content.

## 2. What it does and never does

Does (passively):

- Lists PATH matches for `codex`, `claude`, `grok` and reads at most 8 KB
  of each `.cmd`/`.ps1` launcher to find the file it points at.
- Checks the supported installation locations (section 3).
- Reads the `version` field of an npm package's own `package.json`.
- Reads the bytes of each native candidate to compute its SHA-256
  content identity (004B.2, section 12). Reading is not executing.
- Checks, by presence only, the working directory's parent folders for
  instruction and configuration names (section 13).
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
| Executable (publisher check) | `NOT_FOUND`, `LAUNCHER_ONLY`, `UNSUPPORTED`, `AMBIGUOUS`, `EXPLICIT_INVALID`, `NATIVE_REJECTED`, `NATIVE_UNVERIFIED`, `NATIVE_VERIFIED` |
| Content identity | `COMPUTED` (SHA-256), `MISSING`, `NOT_A_REGULAR_FILE`, `UNREADABLE`, `CHANGED_DURING_READ` |
| Execution authorization | always `executionAuthorized: false`; approval `NO_APPROVED_IDENTITY`, `MATCHES_APPROVED_IDENTITY`, `DIFFERS_FROM_APPROVED_IDENTITY`, `NOT_APPLICABLE` |
| Dedicated home | `ABSENT`, `EMPTY`, `INITIALIZED` (valid marker + templates match), `MODIFIED` (configuration drift: template missing, edited, not a regular file, or another template set), `FOREIGN` (content without a Boardroom marker), `INVALID` (link, file, malformed or conflicting marker, bad root), `UNAVAILABLE` |
| Ownership marker | `absent`, `valid`, `malformed`, `conflicting`, `unsupported-version`, `template-set-mismatch` |
| Working directory | `ABSENT`, `EMPTY`, `NOT_EMPTY`, `INVALID`, `UNAVAILABLE` |
| Isolation (parent folders) | `NO_CONTAMINATION_FOUND` (never "isolated"), `UNCERTAIN`, `CONTAMINATED`, `UNAVAILABLE` |
| Billing environment (variable **names**) | `CLEAR`, `CONFLICT` — a local name check, not account-side billing verification |
| **Provider** | `UNAVAILABLE` (no executable) · `BLOCKED` (launcher only, ambiguous, rejected, invalid explicit path, content differs from an approved identity, foreign or invalid home, invalid working directory, `CONTAMINATED` isolation; a contamination block still lists every other outstanding offline prerequisite, 004B.6 O-1) · `PREREQUISITES_MISSING` (any offline prerequisite open, including an approved execution identity, which no assignment has granted, and resolved isolation when it is `UNCERTAIN`) · `READY_FOR_PROVIDER_COMMAND_CHECKS` (offline prerequisites met, isolation `NO_CONTAMINATION_FOUND`, stages 1 to 3 `COMPLETE_OFFLINE`; **grants no authority** to run anything) |

Every fact carries a basis: `confirmed`, `inferred` or `unavailable`.

### Six verification stages (C5)

Every report has a per-provider stage table. Only stages 1 to 3 can be
completed offline, and `COMPLETE_OFFLINE` never means authorized to run.

| # | Stage | Possible statuses here | Never inferred from |
|---|---|---|---|
| 1 | Executable discovery | `COMPLETE_OFFLINE`, `INCOMPLETE`, `BLOCKED` | |
| 2 | Executable identity verification (publisher **and** content, kept separate) | `COMPLETE_OFFLINE`, `INCOMPLETE`, `BLOCKED` | discovery |
| 3 | Dedicated configuration and isolation | `COMPLETE_OFFLINE`, `INCOMPLETE`, `BLOCKED` | discovery or identity |
| 4 | Authentication | always `NOT_VERIFIED` | anything offline |
| 5 | Billing and subscription eligibility | always `NOT_VERIFIED`; shows the variable-name check separately, labelled "not account-side billing verification" | variable names |
| 6 | Live M0B verification | always `NOT_AUTHORIZED` | anything |

## 5. Dedicated provider homes

Decision record: [ADR-005](../decisions/ADR-005-dedicated-provider-homes.md) (Accepted).

Default root: `%LOCALAPPDATA%\Boardroom\providers`, with one folder per
provider:

| Provider | Folder | Variable a future launch sets |
|---|---|---|
| Codex | `%LOCALAPPDATA%\Boardroom\providers\codex` | `CODEX_HOME` |
| Claude | `%LOCALAPPDATA%\Boardroom\providers\claude` | `CLAUDE_CONFIG_DIR` |
| Grok | `%LOCALAPPDATA%\Boardroom\providers\grok` | `GROK_HOME` |

The root is refused (`INVALID`) if it is inside the Boardroom repository,
inside any Git work tree, inside `~/.claude`, `~/.codex`, `~/.grok` or
`~/.claude.json`, is relative, needs more than two missing parent
folders, or if it or **any existing ancestor up to the drive root** is a
symbolic link or junction (004B.2).

### Ownership marker (F-008)

`boardroom-home.json`, schema `boardroom.provider-home-marker` version 2,
with fields `schema`, `schemaVersion`, `boardroom`, `provider`,
`homeVariable`, `templateSet` (for example `claude-templates-v1`),
`templateSetHash` (16 hex over the provider's templates), `createdBy`,
`note`. Validation is strict (exact types, no unknown fields). A
malformed, conflicting or unsupported marker makes the home `INVALID`; a
marker for another template set is configuration drift (`MODIFIED`).
Either way nothing is written into that home. The marker is an
organizational safeguard, **not a security boundary**: anyone who can
write the folder can write a valid marker.

### Initialization (`--init`, rewritten in 010A)

One provider per run, always chosen with `--provider`; Claude Code is first
(owner decision 10A-1). Windows only, default location only (`--root` is
refused with `--init`). Code: `src/readiness/home-init.ts`,
`home-record.ts`, `inherited-file.ts`.

**Before anything:** the private `%LOCALAPPDATA%\Boardroom` folder must exist.
Only the work-root creation makes it (009B). Initialization never creates,
adopts or repairs it.

**What is created, in this order** (Claude Code):

| Object | Bytes | SHA-256, first 16 hex |
|---|---|---|
| `Boardroom\provider-homes.jsonl` (the creation record) | grows | |
| `Boardroom\providers\` | | |
| `Boardroom\providers\claude\` | | |
| `…\claude\boardroom-home.json` | 507 | `d0ca10a337ac37b8` |
| `…\claude\settings.json` | 423 | `a5851e6acfc9cb3f` |

Codex: marker 498 `ef7196e0b7a937ab`, `config.toml` 411 `eb07124aea9b0417`.
Grok Build: marker 495 `068fe0f2d10c7a4e`, `config.toml` 838
`748c95cb3095f732`. Content comes from the reviewed templates only; no personal
file is opened or copied.

**Before every single write**, lines of the creation record included (010A.1),
everything is read again: session, attributes
and permissions by the Windows probe, then Node's own check from the drive root
to the last object; the permission rules of ADR-008 for the folders above and
the exact private form for the Boardroom folder; and for each object already
created its type, identity, inherited permissions, entries and content. So
every object is verified before it is recorded and before the next one is made;
only the object this run has just created may be without a line then. This closes A-020-01.

**The creation record** gets one line with the new object's identity
after each creation and that check. Only recorded objects are ever continued from:

| Situation | Result |
|---|---|
| Interrupted, and everything that exists is recorded and unchanged | `CAN BE CONTINUED` |
| Something exists that the record does not name (also an object whose record line was not written before a crash) | Refused, `not-recorded` |
| Something recorded is missing, replaced, edited, linked or has other permissions | Refused; the output names the object and the reason |
| The record itself is damaged | Refused, `record-damaged` |
| The home is complete | `ALREADY INITIALIZED`; never initialized twice |

The first doubt stops the run. Nothing is overwritten, repaired, renamed or
removed. A complete home may later hold the provider's own files, such as its
sign-in; they are never named or read. The full list of refusals with their
sentences is `HOME_INIT_REFUSALS` in `home-init.ts`.

One writer at a time: initialization and work-root creation share one lock.
Exit codes: 0 possible, complete, or created and confirmed; 1 usage error, or
started and not finished or not confirmed; 2 output withheld; 3 refused,
nothing created.

**Limit (fact).** Windows gives Node.js no way to hold a folder while something
is created in it. A replacement in the short moment between a check and the
write is therefore found by the next check, not prevented. The private
permissions leave that moment only to Eric's own programs, SYSTEM and
Administrators.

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

## 8. Native Windows verification (Eric): discovery only

> **005B.2B note.** This section records readiness runs 1 and 2
> (schema 2, historical). For the step S2 code use the
> [005B.2B Windows verification guide](../milestones/005B.2B-windows-verification-guide.md).
> Its expectations replace W-R4 (233 readiness tests), W-R7 (Claude
> `PREREQUISITES_MISSING` / stage 3 `INCOMPLETE` without `--work-root`;
> the profile `CLAUDE.md` no longer drives the verdict), W-R11 (work root
> `NOT_CONFIGURED`, isolation `UNAVAILABLE`) and W-R12 (11 proposed
> changes; no working directory).

Corrected in 004B.3 (F-012) for a fresh ZIP extraction and extended in
004B.6 for Windows readiness run 2: every command below also saves its
console output as evidence. The commands are written for the built-in
**Windows PowerShell 5.1** (they also work in PowerShell 7). Type one
command per line (PowerShell 5.1 does not support `&&`). Use `npm.cmd`
rather than `npm`: on many PCs the PowerShell execution policy blocks the
`npm.ps1` wrapper that plain `npm` would start, and `npm.cmd` avoids that
without changing any security setting.

### What discovery-only verification changes on your PC

| Created | Where | Notes |
|---|---|---|
| Development dependencies (TypeScript and Node.js type definitions, pinned) | `node_modules\` inside the extracted folder | Created by `npm.cmd ci`; downloaded from the npm registry |
| Temporary test fixtures | Your temporary folder (`%TEMP%`), folders named `br-ready-*` and `boardroom-*` | Synthetic files only (fake executables, fake homes). Some are left behind; they are safe to delete |
| Sanitized report files | `diagnostics-output\` inside the extracted folder | Written by the M0A diagnostics test and by `npm.cmd run readiness`; contain no user name, credential value or user-specific path |
| Evidence text files | `diagnostics-output\run2\` inside the extracted folder | Console output saved by the commands below. **Raw test output is not sanitized**: see "Handling the raw test log" |

**Unchanged:** the real Boardroom provider homes (`%LOCALAPPDATA%\Boardroom`
is not created), your personal provider configuration and instruction
files (`~\.claude`, `~\.claude.json`, `~\.codex`, `~\.grok`, `~\CLAUDE.md`,
`%APPDATA%\Anthropic`), every sign-in and authentication state, installed
provider software (including your `claude` installation), environment
variables (including `OPENAI_API_KEY`) and Windows security settings and
permissions. No provider is started.

### Preview versus initialization

> History of run 2 (004B.6). The commands changed in 010A: see section 1 and
> "Initialization" in section 5.

| Command | Status | Effect |
|---|---|---|
| `npm.cmd run readiness` | Required (step 9) | Read-only discovery; writes the two sanitized reports |
| `npm.cmd run readiness -- --init` | Optional (step 10) | **Preview only**: prints the proposed changes; creates nothing |
| `npm.cmd run readiness -- --init --apply` | **Not authorized** | Would create the real provider homes and the working directory. Do not run it: the working-directory location is still to be decided (004B.5, Option B) |

### Steps (Windows readiness run 2)

1. **Get the code.** On GitHub open PR #3's branch
   `claude/project-thread-uxz3ij`, choose **Code → Download ZIP**, and
   extract it to a new, empty folder that is not inside another
   repository (for example `Documents\boardroom-004B6`).
2. **Open PowerShell normally.** Start menu → "Windows PowerShell".
   Do **not** choose "Run as administrator".
3. **Go to the right folder** (the one that contains `package.json`; the
   ZIP usually creates one extra folder level):
   ```
   cd "$env:USERPROFILE\Documents\boardroom-004B6\boardroom-claude-project-thread-uxz3ij"
   Test-Path .\package.json
   ```
   The second line must print `True`. Adjust the path if you extracted
   elsewhere.
4. **Create the evidence folder.**
   ```
   New-Item -ItemType Directory -Force .\diagnostics-output\run2 | Out-Null
   ```
5. **Check Node.js** (must print `v24.` followed by numbers).
   ```
   node --version | Out-File -Encoding utf8 .\diagnostics-output\run2\00-node.txt
   Get-Content .\diagnostics-output\run2\00-node.txt
   ```
6. **Install the pinned development dependencies.**
   ```
   npm.cmd ci
   ```
7. **Typecheck** (expect no error lines and `exit code: 0`).
   ```
   npm.cmd run typecheck *>&1 | Out-File -Encoding utf8 .\diagnostics-output\run2\01-typecheck.txt
   "exit code: $LASTEXITCODE" | Out-File -Append -Encoding utf8 .\diagnostics-output\run2\01-typecheck.txt
   Get-Content .\diagnostics-output\run2\01-typecheck.txt
   ```
8. **Run both regression suites** (a few minutes; expect
   `Overall: PASS (both suites passed)` and `exit code: 0`).
   ```
   npm.cmd run test:all *>&1 | Out-File -Encoding utf8 .\diagnostics-output\run2\02-test-all.txt
   "exit code: $LASTEXITCODE" | Out-File -Append -Encoding utf8 .\diagnostics-output\run2\02-test-all.txt
   Get-Content .\diagnostics-output\run2\02-test-all.txt -Tail 25
   ```
9. **Run the readiness diagnostic** (read-only).
   ```
   npm.cmd run readiness *>&1 | Out-File -Encoding utf8 .\diagnostics-output\run2\03-readiness.txt
   Get-Content .\diagnostics-output\run2\03-readiness.txt
   ```
   It prints a summary and the paths of two report files in
   `diagnostics-output\`.
10. **Optional: initialization preview** (prints only; creates nothing).
    ```
    npm.cmd run readiness -- --init *>&1 | Out-File -Encoding utf8 .\diagnostics-output\run2\04-init-preview.txt
    Get-Content .\diagnostics-output\run2\04-init-preview.txt
    ```
11. **Confirm nothing was created** (must print `False`).
    ```
    Test-Path "$env:LOCALAPPDATA\Boardroom" | Out-File -Encoding utf8 .\diagnostics-output\run2\05-no-homes.txt
    Get-Content .\diagnostics-output\run2\05-no-homes.txt
    ```
12. **Sanitize the raw test log** and check it (see below), then share
    the files.

### Handling the raw test log

`test:all` output is **not sanitized**. Node.js stack traces of a failing
test show the real folder path, which contains your Windows user name
(observed in run 1). It never contains credential values. Before sharing,
replace your profile path and user name in the saved text files, then
check that neither remains (the last command must print nothing):
```
Get-ChildItem .\diagnostics-output\run2\*.txt | ForEach-Object { $t = Get-Content -Raw $_.FullName; $t = $t.Replace($env:USERPROFILE, '%USERPROFILE%').Replace($env:USERNAME, '<user>'); Set-Content -Encoding utf8 -Path $_.FullName -Value $t }
Select-String -Path .\diagnostics-output\run2\*.txt -SimpleMatch $env:USERNAME
```
The readiness reports (`boardroom-readiness-*.md` / `.json`) are already
sanitized and pass their own self-check; do not edit them.

### Evidence to share

| Evidence | Required or optional | Matrix rows |
|---|---|---|
| `boardroom-readiness-<time>.json` and `.md` from `diagnostics-output\` | **Required** | W-R1, W-R7 to W-R11, W-R13 |
| `run2\02-test-all.txt` (sanitized) | **Required** | W-R3 to W-R6 |
| `run2\01-typecheck.txt` | **Required** | W-R2 |
| `run2\05-no-homes.txt` | **Required** | W-R14 |
| `run2\00-node.txt`, `run2\03-readiness.txt` | Optional | Context |
| `run2\04-init-preview.txt` | Optional (only if step 10 was run) | W-R12 |

### Expected Windows acceptance matrix (004B.6, run 2)

Run 1 results (004B.3 code) are recorded in
[docs/reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md](../reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md).
**Run 2 (004B.6 code, `b222080`): every row W-R1 to W-R15 passed**
([run 2 evidence](../reviews/M0B-prep/004B-windows-readiness-run-2-evidence.md)).
The offline diagnostic is technically verified on native Windows; formal
acceptance and the merge are Eric's.

| # | Check | Expected | Notes |
|---|---|---|---|
| W-R1 | Source fingerprint in the readiness report | `5b5c2188005a4eef` (004B.6 code; later documentation-only commits keep it) | A ZIP download shows Git revision "unavailable"; the fingerprint identifies the code |
| W-R2 | `01-typecheck.txt` | No error lines; `exit code: 0` | Not evidenced in run 1 |
| W-R3 | `test:all`, M0A suite | 161 tests, 148 passed, 0 failed, 13 skipped | Confirmed in run 1; M0A unchanged |
| W-R4 | `test:all`, readiness suite | 135 tests, 132 passed, **0 failed**, 3 skipped (R11 POSIX stand-ins, R18 unreadable file, R22 file link) | R15, the R22 junction tests and R24 run on Windows; fixtures are confined, so personal files above `%TEMP%` no longer matter |
| W-R5 | `test:all` summary | `Overall: PASS (both suites passed)`; `exit code: 0` | |
| W-R6 | R22 native junction tests | Pass (junctions reported as links and refused for root, home, ancestors, working directory and after planning) | First native evidence in run 1 |
| W-R7 | Claude Code | Executable `NATIVE_VERIFIED` ("Anthropic, PBC", 2.1.322 or newer); identity `sha256 <16 hex>`; stages 1 and 2 `COMPLETE_OFFLINE`; readiness and stage 3 **follow W-R11**: `BLOCKED` / `BLOCKED` if isolation is `CONTAMINATED` (expected on Eric's PC because of `%USERPROFILE%\CLAUDE.md`), otherwise `PREREQUISITES_MISSING` / `INCOMPLETE` | `NATIVE_VERIFIED` and overall `BLOCKED` are compatible: one is the executable check, the other the provider readiness. Missing prerequisites list the isolation item first, then the initialized home, the empty working directory and an approved execution identity (O-1) |
| W-R8 | Codex | `NOT_FOUND`, `UNAVAILABLE`; stage 5 shows `CONFLICT (OPENAI_API_KEY)` and stays `NOT_VERIFIED` | Variable left untouched |
| W-R9 | Grok Build | `NOT_FOUND`, `UNAVAILABLE` | |
| W-R10 | Every provider | Stages 4 and 5 `NOT_VERIFIED`, stage 6 `NOT_AUTHORIZED`; execution authorized "no"; no provider reaches `READY_FOR_PROVIDER_COMMAND_CHECKS` | Authentication, subscription, billing and M0B remain unverified and unauthorized |
| W-R11 | Working directory and isolation | `ABSENT`; `CONTAMINATED` if an instruction file or `.git` exists in a parent folder (run 1: `%USERPROFILE%\CLAUDE.md`), else `UNCERTAIN` if a personal provider folder is in the profile | A protective refusal, recorded as evidence; no personal file needs to change |
| W-R12 | `--init` preview (optional) | 12 proposed changes when nothing exists yet; "Nothing has been created or changed" | Preview only |
| W-R13 | Report self-check | `PASS`; no full 64-character hash and no user name in either report | |
| W-R14 | `05-no-homes.txt` | `False` | Discovery only |
| W-R15 | Raw test log | Sanitized before sharing; the `Select-String` check prints nothing | Run 1 log showed the user name in stack traces |

## 9. Rollback

See [rollback.md](rollback.md) (application files, Boardroom-created
configuration, dedicated homes, provider sign-out, software installed
for Boardroom, and personal installations that must stay untouched).

## 10. Remaining unknowns

- (Resolved) Native Windows results: run 2 of the 004B.6 code passed
  W-R1 to W-R15 (Assignment 004B.7, recorded in 004B.8). Run 1 had
  already confirmed the junction protection (R22) and the probe (R15).
- The runtime working-directory location (004B.5 Option B preferred;
  location undecided; separate assignment).
- Codex official-installer location and Grok/Codex publishers.
- Whether Constrained Language Mode or AppLocker policies block the
  probe (it then reports signature "unavailable" and nothing fails).
- Version-dependent Claude settings (section 6) against the installed
  version.
- Whether providers honour their home variables completely and ignore
  parent-folder and cloud-synchronized material (needs authorized
  provider commands; ADR-005 section 12).
- All 003B unknowns U1 to U13 that need provider commands or M0B.

## 11. Integration with Assignment 004A (done in 004B.2)

004B.2 merged `main` (`1f3a892`, M0A accepted) into this branch and
added `readiness`, `test:readiness` and `test:all` to `package.json`.
`npm test`, `test:report` and `verify:windows` are unchanged and still
cover M0A only. The shared status documents record 004B and 004B.2.

## 12. Executable content identity (C7, F-010)

Four questions stay separate, and no answer implies the next:

| Question | Answered by | Result field |
|---|---|---|
| Is there exactly one native executable? | Discovery | `executable.status`, `selected` |
| Is it signed by the documented publisher? | Authenticode (Windows probe) | `executable.status` (`NATIVE_VERIFIED` etc.) |
| Which exact bytes are they? | SHA-256 of the file content | `executable.identity` |
| May Boardroom run them? | **Never this tool.** A reviewed change under a future authorized assignment | `executable.authorization` (`executionAuthorized: false`) |

- The full SHA-256 is computed in memory for every native candidate
  (size and modification time are checked before and after reading).
  Reports show the first 16 hex characters only; the full value is
  never written (a 64-hex run would also trip the secret scanner).
- `APPROVED_EXECUTABLE_IDENTITIES` in `src/readiness/identity.ts` holds
  Claude Code 2.1.322.0 (011B) and 2.1.358.0 (016D-1B, only when named with
  `--claude-program`), Codex 0.180.0 (012B) and Grok Build 2.0.25 (013B). A newly discovered hash never approves itself.
- `verifyIdentityBeforeExecution(path, fullSha256)` is the comparison a
  future launch path must call immediately before starting a provider.
  It accepts only a full 64-character hash and fails closed on every
  other outcome. It is not called by this tool.
- Publisher checks are unchanged: ambiguous, unsigned and unexpected
  executables stay `AMBIGUOUS`, `NATIVE_REJECTED` or
  `NATIVE_UNVERIFIED`, even though they get a content identity.

| Situation | Readiness result | Pre-execution check |
|---|---|---|
| Executable updated (new bytes) | New hash; if an approved identity exists: `DIFFERS_FROM_APPROVED_IDENTITY`, provider `BLOCKED` | `HASH_MISMATCH` |
| Executable disappears | `NOT_FOUND` (or identity `MISSING` if it vanished during the run) | `EXECUTABLE_MISSING` |
| Executable unreadable | identity `UNREADABLE`; prerequisite missing | `EXECUTABLE_UNREADABLE` |
| Changes while being read | identity `CHANGED_DURING_READ` | `CHANGED_DURING_READ` |
| Replaced by a folder or other non-file | identity `NOT_A_REGULAR_FILE` | `NOT_A_REGULAR_FILE` |

Remaining gap: the file could still be replaced between the check and
process creation (time of check to time of use). A future launch path
should keep the window minimal and re-check after the process exits.

## 13. Working-directory isolation (C8)

> **005B.2B (step S2).** The working directory is now the runtime work
> root given with `--work-root` (ADR-007, Proposed). `workDirFor`, the
> `<parent of the providers root>\work` derivation and its initialization
> step are removed. The parent-folder scan below is the scan of the
> work root's parent folders, read through a test-confinable reader;
> outside the profile every listed name is `contamination`. Without
> `--work-root` the status is `NOT_CONFIGURED` and isolation
> `UNAVAILABLE` (a missing prerequisite, not a block). The bullets below
> describe the 004B design and stay as history where they mention the
> derived folder.

- Designated working directory (004B to 005B.1): `%LOCALAPPDATA%\Boardroom\work` (in
  general `<parent of the providers root>\work`). It must be empty and
  outside every repository and personal provider folder. Initialization
  creates it empty (no marker inside, so it stays empty). Boardroom never
  empties a non-empty one.
- Every existing parent folder up to the drive root is checked **by
  presence only** (`lstat`) for: `CLAUDE.md`, `AGENTS.md`, `GROK.md`,
  `.claude`, `.codex`, `.grok`, `.cursor`, `.agents`, `.mcp.json`,
  `.git` (named by 004B.2) and `CLAUDE.local.md`, `AGENTS.override.md`,
  `.cursorrules`, `.envrc` (further provider-documented locations). No
  instruction or configuration file is opened.
- Findings: `contamination` (an entry a provider may load), 
  `personal-home` (`.claude`, `.codex`, `.grok`, `.cursor` or `.agents`
  in the user profile itself, expected but unproven), `inaccessible`.
- Result: `CONTAMINATED`, `UNCERTAIN`, `NO_CONTAMINATION_FOUND`.
  Because `%LOCALAPPDATA%` lies inside the user profile, a PC where Eric
  uses any provider CLI will normally show `UNCERTAIN`, and an
  instruction file in the profile shows `CONTAMINATED` (Windows
  readiness run 1: `%USERPROFILE%\CLAUDE.md`). `--root` moves the
  credential-bearing homes too and is **not** the remedy: the preferred
  direction (004B.5 Option B, ADR-005) keeps the homes under
  `%LOCALAPPDATA%` and gives the working directory its own location
  outside unrelated profiles and repositories, in a separate assignment.
- Readiness effect (004B.3, F-011; 004B.6, O-1): `CONTAMINATED` makes the provider
  `BLOCKED` (as stage 3) and still lists the other outstanding offline
  prerequisites; its next action calls it a protective refusal and never
  asks for personal files to be changed; `UNCERTAIN` is a missing prerequisite
  ("resolved working-directory isolation"), so it prevents
  `READY_FOR_PROVIDER_COMMAND_CHECKS` while staying distinct from
  contamination. Personal provider folders in the profile are still
  classified `personal-home`.
- Resolving `UNCERTAIN`: a future, **separately authorized, narrowly
  scoped** isolation diagnostic may show empirically that a provider
  ignores those folders (for example Claude's `system/init` event or
  Grok `inspect --json` in the empty working directory, with the
  dedicated home set). It is not implemented, and there is no automatic
  exception. To avoid a circular prerequisite, that diagnostic's
  authorization must not depend on `READY_FOR_PROVIDER_COMMAND_CHECKS`:
  it would need its own authorization, stages 1 and 2 complete, an
  approved execution identity and an initialized home, with isolation
  allowed to be `UNCERTAIN` (never `CONTAMINATED`).
- The other route out of `UNCERTAIN` is a separately configured runtime
  work root outside the user profile (Option B, ADR-005 section 1a),
  configured with `--work-root` (read-only validation implemented in
  005B.2B, step S2; creation is S3 and S4). Moving the providers root (`--root`) is
  not a remedy: it holds the dedicated provider homes, which stay under
  `%LOCALAPPDATA%`. The next action says so (005B.1, TA-1; regression
  R23 subtest 8, RW-L26).
- Offline inspection does **not** prove that cloud-synchronized skills,
  connectors, hooks, managed settings or provider-specific loaders are
  disabled; every report says so.
- **Test isolation is not runtime isolation (004B.6).** The regression
  tests confine the parent-folder scan to each synthetic fixture
  (since 005B.2B: `workRootIo: simulatedDrive(...)` in
  `test/readiness/helpers.ts`, the default of `fakeOpts`; before that
  `fixtureOnlyLstat`), because on Windows `%TEMP%` lies inside the real user
  profile. The production scan and the readiness command always inspect
  every real parent folder; R24 proves both and checks that no production
  path supplies the test hook. A `.git` folder or a junction above
  `%TEMP%` would still affect the providers-root checks in tests (known,
  not present on Eric's PC).

## 14. Discovery precedence over the M0A diagnostic (C9)

For **provider executable selection**, this readiness diagnostic
supersedes the M0A diagnostic's `PROV-*` executable checks. The M0A
checks look only at what PATH finds first (for Claude on Eric's PC, the
npm `.cmd` shim, reported as FAIL in M0A run 4); readiness follows the
launcher to the native, signed `claude.exe` behind it. Both are correct
for their scope. The M0A tool and its historical evidence
(`docs/reviews/M0/`) are unchanged and remain the record for M0A.

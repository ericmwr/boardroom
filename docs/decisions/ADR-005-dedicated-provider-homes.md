# ADR-005 — Dedicated provider homes and working-directory isolation

- **Status:** Proposed. The Architect approved the design in its 004B.2 implementation review, subject to the F-011 correction (004B.3) and successful native Windows evidence. Grok Review 011 found it suitable for acceptance after the F-011 clarification. **Formal acceptance is Eric's.**
- **Date:** 2026-12-19 (drafted 004B.2; updated 004B.3)
- **Source:** Proposal 003B (section 6, option 6.4 A; decision D5), Assignment 004B (readiness diagnostic), Assignment 004B.1 assessment (findings F-1 to F-9), Assignment 004B.2 with Architect and Grok Review 010 conditions (C1 to C9, F-008 to F-010)
- **Related:** ADR-003 (project independence), ADR-006 (Windows containment)

## Context

Boardroom will run three provider CLIs (Codex, Claude Code, Grok Build)
under Eric's personal subscriptions on the same Windows PC where Eric
also uses those CLIs himself, and where unrelated projects (including
PaintFactor) keep their own instructions, skills and configuration.
Each CLI reads configuration, instructions, memory and sign-in material
from a home folder (`~/.codex`, `~/.claude` and `~/.claude.json`,
`~/.grok`) and from the working directory and its parent folders. If
Boardroom used those defaults it would inherit Eric's personal
configuration and other projects' instructions (ADR-003) and could
change his personal setup.

All three CLIs support a home-folder variable: `CODEX_HOME`,
`CLAUDE_CONFIG_DIR`, `GROK_HOME` [003B C3, A3, G7]. 003B option 6.4 A
puts Boardroom's isolation settings in configuration files inside those
dedicated homes, so the M0A billing guard stays unchanged (it blocks
`CLAUDE_CODE_*` and `GROK_*` variables in the parent environment).

## Decision (proposed)

### 1. Locations

| Item | Windows default | Elsewhere (cloud tests only) |
|---|---|---|
| Providers root | `%LOCALAPPDATA%\Boardroom\providers` | `$XDG_DATA_HOME/Boardroom/providers` or `~/.local/share/...` |
| Codex home (`CODEX_HOME`) | `<root>\codex` | same pattern |
| Claude home (`CLAUDE_CONFIG_DIR`) | `<root>\claude` | same pattern |
| Grok home (`GROK_HOME`) | `<root>\grok` | same pattern |
| Working directory | `%LOCALAPPDATA%\Boardroom\work` (always `<parent of root>\work`) | same pattern |

A reviewed alternative root can be given with `--root <absolute path>`.
The root is refused (INVALID) when it is relative, inside the Boardroom
repository or any Git work tree, inside a personal provider folder
(`~/.claude`, `~/.codex`, `~/.grok`, `~/.claude.json`), more than two
levels away from an existing folder, or when it or **any existing
ancestor up to the drive root** is a symbolic link or junction.
`%LOCALAPPDATA%` is per-user, not roamed, and protected by the user's
own ACL; Boardroom does not change any ACL or Windows security setting.

### 2. Separation from personal provider homes

Boardroom only ever points a provider at its own dedicated home. It
never reads, copies, moves, changes or deletes `~/.claude`,
`~/.claude.json`, `~/.codex`, `~/.grok` or `%APPDATA%\Anthropic`; it
reports only whether they exist. Templates are fixed text in the
repository and are never built from personal configuration. Global
environment variables (including `OPENAI_API_KEY`) are never changed
(D4). Eric's own `claude`, `codex` and `grok` commands keep using his
personal homes.

### 3. Separation from PaintFactor and other projects

- The homes and the working directory lie outside every repository.
- Templates switch off the loaders that read other projects' material:
  Grok `[compat.claude]` and `[compat.cursor]` off; Claude
  `CLAUDE_CODE_DISABLE_CLAUDE_MDS`, connectors, hooks, bundled skills
  and plugins off; Codex launches add `--ignore-user-config` and
  `--ignore-rules` (documented launch requirements).
- The working directory must be empty, and a **presence-only** scan of
  every parent folder up to the drive root looks for instruction and
  configuration names (`CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`,
  `AGENTS.override.md`, `GROK.md`, `.claude`, `.codex`, `.grok`,
  `.cursor`, `.agents`, `.mcp.json`, `.git`, `.cursorrules`, `.envrc`).
  Nothing found is opened. Results: `CONTAMINATED` (an entry a provider
  may load, or a non-empty working directory), `UNCERTAIN` (only
  personal provider folders in the user profile, or a location that
  could not be inspected), `NO_CONTAMINATION_FOUND`.
- Readiness classification (004B.3, F-011): `CONTAMINATED` blocks the
  provider (readiness `BLOCKED`, stage 3 `BLOCKED`). `UNCERTAIN` stays a
  distinct state but is **not** resolved isolation: it is a missing
  prerequisite, so it prevents `READY_FOR_PROVIDER_COMMAND_CHECKS` (stage
  3 `INCOMPLETE`). Only `NO_CONTAMINATION_FOUND` satisfies the isolation
  prerequisite. Personal provider folders in the user profile keep their
  `personal-home` classification (they cause `UNCERTAIN`, not
  `CONTAMINATED`). There is no automatic exception.
- Resolving `UNCERTAIN` is left to a future, **separately authorized,
  narrowly scoped** empirical isolation diagnostic (not implemented).
  Its authorization must not depend on the top readiness level (that
  would be circular); it would require its own authorization, verified
  publisher, an approved execution identity and an initialized home,
  and may run with isolation `UNCERTAIN` but never `CONTAMINATED`.
  Alternatively a root outside the user profile (`--root`) can avoid
  `UNCERTAIN`.
- Offline inspection **cannot prove** that cloud-synchronized skills,
  claude.ai connectors, hooks, managed settings or unknown loaders are
  disabled. That needs empirical verification in a later, separately
  authorized step (for example Claude's `system/init` event, Grok
  `inspect --json`). Reports say so every time.

### 4. Ownership marker

Each home holds `boardroom-home.json`, written first, before any
template:

| Field | Value |
|---|---|
| `schema` | `boardroom.provider-home-marker` |
| `schemaVersion` | `2` |
| `boardroom` | `provider-home` |
| `provider` | `codex`, `claude` or `grok` |
| `homeVariable` | `CODEX_HOME`, `CLAUDE_CONFIG_DIR` or `GROK_HOME` |
| `templateSet` | for example `claude-templates-v1` |
| `templateSetHash` | 16 hex characters over the provider's template identifiers, file names and contents |
| `createdBy`, `note` | fixed text |

Validation is strict: valid JSON object, every field present with the
exact type, no unknown field, known schema and version. Outcomes:
`valid`, `malformed`, `conflicting` (another provider or home variable),
`unsupported-version` (including the 004B schema-1 marker, which was
never deployed), `template-set-mismatch`. Anything but `valid` blocks
writes into that home.

### 5. Never overwrite, never delete, never adopt

- A missing home or root is created one level at a time.
- Files are created with the exclusive flag (`wx`); an existing path is
  never replaced.
- An **unmarked, non-empty** directory (`FOREIGN`) is never adopted.
  An empty one may be adopted (the marker is written first).
- Nothing is ever deleted, including after a failure.
- Template files are written only beside a valid marker.

### 6. Revalidation before writes

`--init` shows the plan; `--init --apply` carries it out only after
re-checking, immediately before the first write and again before each
write, every condition the plan relied on: directory identity (device
and file ID) and type, no link or junction anywhere on the ancestor
chain, unchanged entries in Boardroom-owned directories (accounting for
items created by earlier steps of the same plan), unchanged marker
content, and absence of every path to be created. The first failure
stops the whole initialization (fail closed). No lock files or locking
infrastructure are used.

### 7. Configuration templates and drift

Templates (exact text and references in `docs/readiness/README.md`):
Codex `config.toml`, Claude `settings.json`, Grok `config.toml`, none
containing a credential, API-key or routing setting. A home whose
isolation file is missing, differs, or is not a regular file, or whose
marker names another template set, is reported as `MODIFIED`
(configuration drift). Drift is never repaired automatically: missing
files are created only when the marker is valid for the current set;
differing files are left for Eric to review.

### 8. Credential storage trade-off

Each provider stores its own sign-in inside its dedicated home (Codex
`cli_auth_credentials_store = "file"` gives `auth.json` there; Claude
and Grok keep their own stores). These are plain files protected only
by the user's ACL on `%LOCALAPPDATA%`, the same protection as the
personal homes. The alternative, a shared OS keyring, would mix
Boardroom's sign-in with Eric's personal one. Boardroom never opens
these files; readiness counts other entries in a home without naming or
reading them.

### 9. Limits of marker-based ownership

The marker is an **organizational safeguard, not a security boundary**.
Anyone who can write `%LOCALAPPDATA%` can write a valid marker, and the
check cannot detect a malicious local actor. Its purpose is to stop
Boardroom from writing into folders it did not create, and to make
drift visible. No ACL hardening is added (that would change Windows
security settings).

### 10. Links and junctions

Boardroom never follows a link. A root, home, working directory, file
or ancestor that is a symbolic link or NTFS junction is INVALID or
`not-a-regular-file`. Junctions can be created without administrator
rights, so they are tested natively on Windows (R22). Node.js reports
junctions as symbolic links through `lstat`; R22 checks that assumption
on Windows.

### 11. Recovery and rollback

See `docs/readiness/rollback.md`. In short: the dedicated homes and the
working directory are self-contained; removing `%LOCALAPPDATA%\Boardroom`
by hand removes everything Boardroom created, after signing out of each
provider with its home set. No automated cleanup exists.

### 12. Remaining empirical verification

- Junction refusal and marker handling on native Windows (R22, R16 to
  R17 in `npm run test:readiness` on Eric's PC).
- Whether each CLI honours its home variable completely (no reads of
  the personal home), including Claude with `CLAUDE_CONFIG_DIR` and
  `~/.claude.json` (003B U11).
- Whether parent-folder instruction loading is fully suppressed
  (Codex `AGENTS.md` outside Git, 003B U9; Claude claude.ai-synced
  skills, U10).
- Whether templates' version-dependent settings are honoured by the
  installed versions.

All of these need separately authorized provider commands; none is
authorized by this ADR.

## Consequences

- Boardroom's provider state is isolated from Eric's personal state and
  from other projects, and can be removed as one folder.
- Eric signs in to each provider a second time (into the dedicated
  homes), in a later, separately authorized step.
- A provider update that changes configuration keys shows up as drift
  or needs a new template set (a reviewed change).
- Isolation claims stay limited to what can be checked offline until
  empirical verification is authorized.

## Alternatives considered

- **Personal homes** (no isolation): rejected (ADR-003, billing and
  configuration risk).
- **Environment variables only** (003B option 6.4 B): rejected for now;
  it would require relaxing the M0A billing guard.
- **ACL-protected homes**: rejected; changes Windows security settings.
- **Working directory outside the user profile** (for example
  `C:\BoardroomWork`): would avoid `UNCERTAIN` caused by personal
  provider folders in the profile, but creates a folder at the drive
  root. Available through `--root`; not the default. Keeping the default
  inside the profile was accepted as judgement call 1 in Grok Review 011.
- **Treating `UNCERTAIN` as satisfied** (004B.2 behaviour): rejected in
  004B.3 (F-011), because it allowed the top readiness level while
  stage 3 was incomplete.

## Review record

| Review | Outcome |
|---|---|
| Architect, 004B.2 implementation review | Design approved, subject to F-011 and successful Windows evidence |
| Grok Review 011 (Architect-supplied summary) | Directory protections appropriate for a single-user local application; executable identity design acceptable (full SHA-256 verification remains mandatory); suitable for acceptance after the F-011 clarification |
| Eric | Formal acceptance pending |

# ADR-005 — Dedicated provider homes

- **Status:** **Accepted** (owner decision E-11, Eric, 2026-12-25, Assignment 010A). See the 010A note below. Before that: Proposed. The Architect approved the design in its 004B.2 implementation review, subject to the F-011 correction (004B.3) and successful native Windows evidence. Grok Review 011 found it suitable for acceptance after the F-011 clarification; Grok Review 013 approved the 004B.5 investigation and the preferred runtime-directory direction (section 1a). Windows readiness run 2 (004B.6 code, `b222080`) passed W-R1 to W-R15, and Grok Review 014 supports the merge after that native evidence. **Formal acceptance is Eric's** (E-11). Assignment 005B.2A added the alignment with proposed ADR-007 (revision notes below); the status is unchanged.
- **Date:** 2026-12-19 (drafted 004B.2; updated 004B.3, 004B.6, 004B.8 and 005B.2A)
- **Title:** "Dedicated provider homes" since the acceptance of ADR-007 (E-8 (a)); before: "Dedicated provider homes and working-directory isolation".
- **Source:** Proposal 003B (section 6, option 6.4 A; decision D5), Assignment 004B (readiness diagnostic), Assignment 004B.1 assessment (findings F-1 to F-9), Assignment 004B.2 with Architect and Grok Review 010 conditions (C1 to C9, F-008 to F-010)
- **Related:** ADR-003 (project independence), ADR-006 (Windows containment)

## Acceptance note (010A, 2026-12-25)

Eric accepted this ADR (**E-11**) and decided **10A-1**: Claude Code's home is
initialized first, each home on its own. What the acceptance covers:

- **In force:** the dedicated homes (section 1), their templates and marker,
  and the read-only checks. The working-directory parts (section 1, row
  "Working directory", and section 1a) are superseded by ADR-007.
- **Replaced by 010A:** the initialization described below (`--init --apply`
  with one plan for all providers, a preflight and `lstat` re-checks). The
  current rules are in the [readiness README, section 5](../readiness/README.md):
  one provider per run, an existing private Boardroom folder as a
  precondition ([ADR-008](ADR-008-journal-trust-anchor-and-private-application-folder.md)),
  both link detections before every write, and a creation record. A-020-01 is
  closed in code.
- **Not decided by it:** creating a home on Eric's PC (010C), any sign-in and
  any provider start. Each needs its own authorization.

The text below is unchanged history where it says "Proposed" or "waits for
Eric".

## Revision notes (005B.2A): alignment with proposed ADR-007

Assignment 005B.2A prepared the ADR-005 revisions listed in section 12
of the accepted [005A proposal](../milestones/005A-runtime-working-directory-proposal.md#12-proposed-adr-005-revisions-status-stays-proposed)
and created [ADR-007](ADR-007-runtime-work-root-and-attempt-isolation.md)
(Proposed) for the runtime work root. Each affected passage below is
labelled:

- **Current (implemented):** what the readiness tool does today
  (`main` at `075abe3`, readiness tool 0.2.3). It stays true until step S2
  is implemented.
- **Proposed (ADR-007):** the revision that applies once Eric accepts
  ADR-007 and the matching step is implemented. Nothing labelled this way
  is implemented, and S2 and later steps are not described as done.

Historical text, evidence and the review record are kept unchanged.

## Revision note (005B.2B): step S2 implemented, status unchanged

Assignment 005B.2B implemented step S2 (pending review). In the readiness
tool the "**Current (implemented)**" working-directory rows of this ADR
(section 1, "Working directory"; section 1a; the `--init` working-directory
step) **no longer describe the code**: the working directory is no longer
derived from the providers root, `workDirFor` is removed, and
initialization no longer plans or creates `<parent of root>\work`. The
runtime work root is configured only with `--work-root` and validated
read-only (ADR-007, Proposed). The dedicated homes (section 1) are
unchanged, and existing homes now also get a read-only permission check
(contract D, ADR-007 section 5.3; a `NOT_PRIVATE` home blocks that
provider, Architect decision I-3). The texts below are kept as the
record of the 004B design. This ADR stays **Proposed**; its proposed
title change (E-8 (a)) still waits for Eric's acceptance of ADR-007.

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
| Working directory | **Current (implemented):** `%LOCALAPPDATA%\Boardroom\work` (always `<parent of root>\work`), provisional (section 1a). **Proposed (ADR-007, S2):** not derived from the providers root; configured separately as the runtime work root; no default | same pattern |

A reviewed alternative root can be given with `--root <absolute path>`.
The root is refused (INVALID) when it is relative, inside the Boardroom
repository or any Git work tree, inside a personal provider folder
(`~/.claude`, `~/.codex`, `~/.grok`, `~/.claude.json`), more than two
levels away from an existing folder, or when it or **any existing
ancestor up to the drive root** is a symbolic link or junction.
`%LOCALAPPDATA%` is per-user, not roamed, and protected by the user's
own ACL; Boardroom does not change any ACL or Windows security setting.

**Proposed (ADR-007):** `--root` moves only the providers root. It is
**not recommended** outside the user profile, because the homes hold
sign-in material (004B.5 Option C). It no longer decides where providers
run. The homes receive a read-only access check (ADR-007 contract D:
owner = user; access limited to the user, SYSTEM and Administrators;
inheritance from the profile allowed); Boardroom never changes their
permissions.

### 1a. Working-directory location: provisional (004B.5, 004B.6)

> **Proposed (ADR-007):** this section is superseded by
> [ADR-007](ADR-007-runtime-work-root-and-attempt-isolation.md) for the
> working directory once Eric accepts ADR-007. The homes stay under
> `%LOCALAPPDATA%\Boardroom\providers`, subject to the read-only access
> check (contract D). **Current (implemented):** the text below still
> describes the readiness tool until S2 is implemented.

Windows readiness run 1 (004B.3 code) found the default working
directory `%LOCALAPPDATA%\Boardroom\work` **CONTAMINATED** on the target
PC: an instruction file `%USERPROFILE%\CLAUDE.md` is a parent-folder
entry, and personal provider folders (`.claude`, `.codex`, `.cursor`)
in the profile are ancestors too. The refusal is correct (F-B5-1):
Claude Code documents that it loads `CLAUDE.md` from the working
directory and the folders above it. The Claude template already sets
`CLAUDE_CODE_DISABLE_CLAUDE_MDS`, but whether the installed version
honours it is unverified offline, so the scan stays conservative.
Moving or editing Eric's own files is not the remedy.

Therefore:

- The rule "working directory = `<parent of root>\work`" is
  **provisional**. It stays the readiness tool's default until a
  separate, authorized assignment implements the runtime directory.
- **Preferred direction (Option B, approved by the Architect and Grok
  Review 013):** runtime working directories are configured
  **separately** from the providers root, in a location outside
  unrelated user profiles and repositories. The dedicated provider
  homes **remain under `%LOCALAPPDATA%`**, subject to appropriate
  access verification, because they will hold sign-in material and
  `%LOCALAPPDATA%` is private to the user by default.
- **The actual runtime location is undecided.** `C:\BoardroomRuntime\work`
  is an example only; it must not be assumed writable or private (a
  folder a standard user creates under `C:\` inherits broad access by
  default).
- The future implementation must address: an independent work-root
  setting; directory ownership and permissions; non-administrator
  operation; junction and ancestor verification; per-attempt empty
  working directories; confidentiality and cleanup; recovery after
  interrupted execution. Any change of permissions on a Boardroom folder
  needs Eric's explicit authorization (see "ACL-protected homes" below).
  Planning notes: [docs/milestones/runtime-working-directory-direction.md](../milestones/runtime-working-directory-direction.md).
- Until then, initialization (`--init --apply`) and any provider
  execution stay unauthorized.
- **Open after Windows readiness run 2 (004B.8):** run 2 verified the
  offline diagnostic, and the profile `CLAUDE.md` was again correctly
  reported `CONTAMINATED`. The following remain open and unauthorized:
  working-directory isolation in practice (location undecided; actual
  loading untested), provider installation, authentication, billing
  and subscription verification, and provider execution. Tracked action
  TA-1 (drop the `--root` suggestion from the `UNCERTAIN` next action)
  is deferred to Assignment 005A. *Update (005B.1):* TA-1 is implemented
  (005A step S1; wording from the 005A proposal, section 3.6), pending
  independent review. This ADR's status is unchanged (**Proposed**).
  *Update (005B.2A):* Grok Review 017 approved TA-1, and Eric merged PR #6
  on 2026-12-19 (merge commit `075abe3`).
- **Proposed revisions (005A, not applied):** Assignment 005A proposes
  how the working directory leaves this ADR (a separately configured
  runtime work root, likely in a new ADR-007) and the matching changes
  to sections 1, 1a, 3, 5, 10, 11 and 12. See
  [005A proposal, section 12](../milestones/005A-runtime-working-directory-proposal.md#12-proposed-adr-005-revisions-status-stays-proposed).
  The status of this ADR stays **Proposed**; nothing above changes until
  the proposal is reviewed and Eric decides. *Update (005B.2A):* the
  revisions are now prepared in this file, each labelled "Proposed
  (ADR-007)", and ADR-007 exists as a Proposed record.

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
  provider (readiness `BLOCKED`, stage 3 `BLOCKED`); the block still
  lists every other outstanding offline prerequisite, and its next
  action never asks for personal files to be changed (004B.6, O-1). `UNCERTAIN` stays a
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
  *Historical (004B.2 text, withdrawn by TA-1):* "Alternatively a root
  outside the user profile (`--root`) can avoid `UNCERTAIN`." **Current
  (implemented, 005B.1):** the tool names a separately configured runtime
  work root outside the user profile (Option B) and warns against moving
  `--root`. **Proposed (ADR-007):** a runtime work root outside the user
  profile avoids `UNCERTAIN` caused by personal provider folders; moving
  the providers root is not a remedy.
- **Proposed (ADR-007):** the scan rules above are unchanged, but are
  applied to each attempt folder under the runtime work root and to every
  folder above it; outside the user profile every listed name is
  `CONTAMINATED` (no `personal-home` classification).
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
- Nothing is ever deleted, including after a failure. **Proposed
  (ADR-007):** this applies to the providers root and the homes. Per-attempt
  working directories under the runtime work root follow ADR-007's
  proven-ownership cleanup (not implemented).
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
on Windows. **Proposed (ADR-007, S2):** any reparse point is refused,
detected through the `ReparsePoint` file attribute as well as `lstat`
(two independent detections; a disagreement fails closed).

### 11. Recovery and rollback

See `docs/readiness/rollback.md`. In short: the dedicated homes and the
working directory are self-contained; removing `%LOCALAPPDATA%\Boardroom`
by hand removes everything Boardroom created, after signing out of each
provider with its home set. No automated cleanup exists. **Proposed
(ADR-007):** removing `%LOCALAPPDATA%\Boardroom` removes the homes; the
runtime work root is removed separately, by hand (ADR-007 section 12).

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

- **Proposed (ADR-007 section 13):** per-provider session persistence,
  history and memory behaviour in the dedicated homes (no automatic
  resume, no injected history, switches for non-persistent scripted
  sessions honoured by the installed versions; E-9).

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
- **ACL-protected homes**: rejected for 004B; changes Windows security
  settings. The runtime-directory assignment must revisit permissions for
  Boardroom's own new folders (verification at least; any change only
  with Eric's explicit authorization).
- **Working directory outside the user profile** (for example
  `C:\BoardroomWork`): would avoid `UNCERTAIN` caused by personal
  provider folders in the profile, but creates a folder at the drive
  root. Keeping the default inside the profile was accepted as judgement
  call 1 in Grok Review 011; Windows readiness run 1 then showed the
  default `CONTAMINATED` on the target PC, and this is now the
  **preferred future direction** (Option B, section 1a), separately
  configured and verified, not via `--root`.
- **Homes and working directory both outside the profile** (004B.5
  Option C, which `--root` produces today): not preferred; the
  credential-bearing homes would leave the private `%LOCALAPPDATA%`.
- **Changing Eric's personal instruction files** to clear the finding:
  rejected as a default remedy (004B.5, Section 2).
- **Treating `UNCERTAIN` as satisfied** (004B.2 behaviour): rejected in
  004B.3 (F-011), because it allowed the top readiness level while
  stage 3 was incomplete.

## Review record

| Review | Outcome |
|---|---|
| Architect, 004B.2 implementation review | Design approved, subject to F-011 and successful Windows evidence |
| Grok Review 011 (Architect-supplied summary) | Directory protections appropriate for a single-user local application; executable identity design acceptable (full SHA-256 verification remains mandatory); suitable for acceptance after the F-011 clarification |
| Assignment 004B.5 (investigation) | Windows run 1 failures were test-fixture defects; real `CONTAMINATED` finding legitimate (F-B5-1); Option B recommended |
| Architect and Grok Review 013 (Architect-supplied summary) | 004B.5 approved; default fixture confinement, R24 and O-1 approved; revised acceptance matrix approved; Option B preferred; per-attempt working directories and a separate runtime-directory assignment approved; no blocking findings; merge of PR #3 appropriate after successful corrected Windows verification |
| Windows readiness run 2, Assignment 004B.7 (Architect-checked reviewer summary) | W-R1 to W-R15 pass at `b222080` (fingerprint `5b5c2188005a4eef`); offline diagnostic technically verified; `CONTAMINATED` working directory confirmed as protective behaviour |
| Grok Review 014 (Architect-supplied summary) | Fixture confinement, R24 mutation evidence, O-1 reporting and Windows discovery accepted; merge supported after satisfactory native evidence; `UNCERTAIN` `--root` wording to be removed (TA-1, non-blocking, deferred to 005A) |
| Assignment 005A (proposal, documentation only) | Runtime work-root design and proposed revisions of this ADR (005A proposal section 12) |
| Architect review and Grok Review 015 of 005A (Architect-supplied summary) | Option B architecture approved by both; Architect: revisions required before merge; Grok: approve with conditions. Corrections in Assignment 005A.1 (proposal section 15). This ADR's text and status unchanged |
| Grok Review 016 and Architect review of 005A.1 (Architect-supplied summary) | Grok: approve for documentation merge; Architect: architecture accepted, two consistency corrections made in Assignment 005A.2 (proposal section 15.5). This ADR's text and status unchanged |
| Eric | Accepted the offline readiness diagnostic and merged PR #3 (2026-12-19, `72de17b`). Formal acceptance of this ADR pending |
| Eric | Accepted the 005A proposal as a planning baseline and merged PR #5 (2026-12-19, `efdb120`) |
| Grok Review 017 (as relayed by Eric in 005B.2A); Eric | 005B.1 (TA-1, step S1) approved; PR #6 merged by Eric (2026-12-19, `075abe3`) |
| Assignment 005B.2A (documentation only) | Revisions from 005A proposal section 12 prepared and labelled; ADR-007 created (Proposed). Status of this ADR unchanged (**Proposed**) |
| Grok Review 018; Eric | 005B.2A approved; PR #7 merged by Eric (2026-12-19, `988f462`). E-10, E-7, E-3, E-4 decided (option a) for S2 design only |
| Assignment 005B.2B (step S2) | Working-directory derivation and its initialization step removed; read-only contract D check of existing homes. Status of this ADR unchanged (**Proposed**); awaiting review |

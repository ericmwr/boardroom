# ADR-007 — Runtime work root and per-attempt working-directory isolation

- **Status:** **Accepted** together with [ADR-008](ADR-008-journal-trust-anchor-and-private-application-folder.md) (Eric, 2026-12-25, Assignment 010A). See the 010A note below. Before that: Proposed (Assignment 005B.2A; PR #7 merged by Eric 2026-12-19, `988f462`; Grok Review 018 approved it). Formal acceptance is Eric's. Implemented so far: the TA-1 wording (step S1, Assignment 005B.1, PR #6) and the read-only work-root configuration and validation (step S2, Assignment 005B.2B, with the 005B.2C inspection-ordering corrections; technically verified on native Windows in run 3; PR #8 merged by Eric 2026-12-19, `5bf58d0`; see the notes below). S3 planning (PR #9, `cae5fc0`) and S3.1 (pure journal logic, PR #10, `f75a4c7`) are merged; Eric approved E-12 option A on 2026-12-19 and S3.2 (native creation helper, built and cloud-tested only, never executed) is implemented in Assignment 005B.3C. This record authorizes no folder creation, permission change, initialization or provider command.
- **Date:** 2026-12-19
- **Source:** Accepted planning baseline [005A proposal](../milestones/005A-runtime-working-directory-proposal.md) (Assignments 005A, 005A.1, 005A.2; PR #5, merge `efdb120`), its reviews (Architect; Grok Reviews 015 and 016), [runtime-working-directory-direction.md](../milestones/runtime-working-directory-direction.md) (Option B, Grok Review 013), Windows readiness runs 1 and 2
- **Related:** [ADR-005](ADR-005-dedicated-provider-homes.md) (dedicated provider homes, Proposed), [ADR-006](ADR-006-windows-job-object-containment.md) (containment launcher, Accepted), ADR-003 (project independence), [Boardroom-v0.3.md](../../Boardroom-v0.3.md) rule 3
- **Supersedes, on acceptance:** ADR-005 section 1a (provisional working-directory rule) and the "Working directory" row of ADR-005 section 1. Until then both stay in force as the description of the current readiness tool.
- **Owner decisions:** E-1 to E-12, grouped by when they are needed, in [005B.2A-owner-decision-package.md](../milestones/005B.2A-owner-decision-package.md). Decided for S2 design only (2026-12-19): E-10 (a), E-7 (a), E-3 (a), E-4 (a); E-8 (a) settled by the PR #7 merge. All other E-items pending

> **009A note (2026-12-24, added without rewriting the text below).** S2 and
> S3 are implemented, verified on Windows and accepted (S3 by Eric on
> 2026-12-24, [008G record](../reviews/M0B-prep/008G-native-run-evidence-record.md)),
> so the "Not implemented" entries for S2 and S3 in section 14 are history.
> For S4 the [009A record](../milestones/009A-s3-closeout-and-s4-readiness.md#3-owner-decisions-for-s4)
> proposes S4-1 to S4-5, including an amended contract J. This ADR remains
> **Proposed**.
>
> **009B note (2026-12-24).** Eric approved S4-1 to S4-4; they are recorded in
> [ADR-008](ADR-008-journal-trust-anchor-and-private-application-folder.md),
> which amends contract J, and implemented in Assignment 009B. S4-5 (the real
> creation) is not authorized. This ADR remains **Proposed**.
>
> **010A note (2026-12-25): accepted.** Eric accepted this ADR with ADR-008
> and decided the open items of the attempt lifecycle:
>
> | Decision | Approved |
> |---|---|
> | **E-5** | (a) A completed attempt folder is removed after its result is decided, subject to quarantine |
> | **E-6** | (a) The quarantine classes of section 12, as written |
> | **AM-5** | Every attempt gets its own temporary folder; the user's `TEMP` and `TMP` are not passed on ([amendment](../milestones/005B.3F.1-proposed-architecture-amendments.md)) |
>
> It supersedes the working-directory parts of ADR-005 (its section 1a and the
> "Working directory" row). Labels "[Proposed]", "[Eric: E-5]" and
> "[Eric: E-6, …]" below are history: the recommended text applies. **Still
> open:** E-9 (stored sessions), AM-6 (Codex attempt folders). Acceptance
> authorizes no folder creation, removal or provider start by itself; 010B
> implements the lifecycle in the cloud.

## How to read this record

Every requirement carries one of four labels:

| Label | Meaning |
|---|---|
| **[Implemented]** | In `main` today (`075abe3`) |
| **[Accepted direction]** | Part of the accepted planning baseline (005A proposal, PR #5) or the approved Option B direction; not implemented |
| **[Proposed]** | A future requirement this ADR proposes; becomes binding only when Eric accepts the ADR, and is implemented only by a separately authorized step |
| **[Eric: E-n]** | Open owner decision; the text states the recommended option, which is not yet approved |

**005B.2B note (step S2, added without rewriting the text below).**
The read-only parts of sections 3, 4, 5 and 6 are now in the readiness
tool (`src/readiness/work-root.ts`, `src/readiness/sddl.ts`, the probe's
security section): `--work-root` with no default (E-10), V1 to V12,
G1 to G7 and G9, contracts A to D as read-only checks, the I-1 to I-3
answers below, report schema 3. Where a requirement below is labelled
[Accepted direction] or [Proposed] and concerns read-only validation, it
is implemented by S2 but becomes binding only when Eric accepts this
ADR. Creation (section 8), the journal (section 10), the attempt
lifecycle (sections 9, 11, 12) and real work-root creation remain
unimplemented. Details, deviations and findings F-S2-1 to F-S2-11:
[005B.2B-S2-implementation-record.md](../milestones/005B.2B-S2-implementation-record.md).

**005B.2C note (step S2 corrections, added without rewriting the text
below).** The Architect's findings A-019-01 to A-019-03 are corrected:
the single probe walks each path root to leaf and skips everything
below a node it cannot establish as a plain directory; every Node check
of the work root, the providers root and the homes runs after the probe
and only below components that passed both reparse-point detections
(section 4 ordering, V7 before V6, V8 inside a component only after that
component passed); the work-root marker's content is read only with
trusted ownership evidence (presence only before S3). The ADR stays
**Proposed**. Record:
[005B.2C-inspection-ordering-corrections.md](../milestones/005B.2C-inspection-ordering-corrections.md).

**005B.2H note (S2 native verification, added without rewriting the text
below).** After test-only corrections (005B.2E, 005B.2F), native Windows
run 3 of S2 was accepted by the Architect (Architect-supplied evidence:
[005B.2-windows-s2-verification-evidence.md](../reviews/M0B-prep/005B.2-windows-s2-verification-evidence.md)).
S2 is technically verified, pending Eric's merge of PR #8. This ADR stays
**Proposed**; no work-root location is approved and S3 is not authorized.

**005B.3A note (S3 plan, added without rewriting the text below).**
PR #8 was merged by Eric on 2026-12-19 (`5bf58d0`); S2 is complete. The
S3 architecture and implementation plan is proposed in
[005B.3A-S3-architecture-proposal.md](../milestones/005B.3A-S3-architecture-proposal.md):
helper design for E-12, journal location and trust model for I-4
(contract J), refinements proposed for review (journal kinds
`workroot-refused` and `workroot-verified`, recovery states R7 and R8,
an ancestor-owner rule in the creation preflight, ancestor pinning,
creation time in the identity; items A-3A-1 to A-3A-5). None is
binding until reviewed and accepted. This ADR stays **Proposed**; S3 is
not authorized. **005B.3A.1:** the Architect accepted the S3
architecture in principle and decided I-4 and A-3A-1 to A-3A-5; the
proposal adds an exclusive writer transaction, torn-tail rules, durable
verification before the marker, a disagreement table and path-level
replay (A-020-03 to A-020-07). **005B.3A.2:** S3 reduced to the
smallest safe scope (no journal sealing, positive helper termination,
recovery operations deferred; A-021-01 to A-021-04). Still Proposed.

The detailed acceptance matrices (RW-L01 to RW-L48, RW-W01 to RW-W30),
the creation-primitive evaluation, the location matrix and the read-only
PowerShell steps are **not repeated here**; this record references the
005A proposal section for each.

## 1. Context and problem statement

**[Implemented]** The readiness tool derives a single working directory
from the providers root: `<parent of root>\work`, by default
`%LOCALAPPDATA%\Boardroom\work` (`src/readiness/isolation.ts`
`workDirFor`), and `--init` plans its creation as one of its proposed
changes. The M0A harness creates a per-attempt folder with
`fs.mkdtempSync(path.join(ctx.workRoot, 'attempt-'))`
(`src/m0/spawn-attempt.ts`); that folder has a random name, is not
journaled, not verified and never removed. On Windows the launcher starts
the provider with a null current directory, so the provider inherits the
attempt folder (ADR-006).

**[Implemented, native evidence]** On Eric's PC the default working
directory is `CONTAMINATED` by `%USERPROFILE%\CLAUDE.md`, and the profile
holds personal provider folders (Windows readiness runs 1 and 2). The
refusal is correct (F-B5-1): Claude Code documents loading `CLAUDE.md`
from the working directory and the folders above it. Changing Eric's own
files is not the remedy.

The specification requires "an isolated empty working directory … If
isolation cannot be demonstrated, block live use. Never run from a
checkout of any other project" (Boardroom-v0.3, rule 3). Any working
directory inside the user profile inherits the profile's ancestors, so
it cannot meet this on the target PC. A folder outside the profile is not
private by default (section 5), so moving it is not enough either.

The problem this ADR settles: where providers run, how that location is
configured, proven private and Boardroom-owned, how each attempt gets a
fresh folder that nothing can redirect, and how attempt folders are
recorded, checked, cleaned up and recovered without ever touching
anything Boardroom cannot prove it owns.

## 2. Decision summary

**[Accepted direction]** (Option B; 005A proposal section 1)

1. A **runtime work root** is a setting of its own, independent of the
   providers root. It has **no default** and **no environment
   variable**. Without it, providers cannot reach the top readiness
   level.
2. The dedicated provider homes stay under
   `%LOCALAPPDATA%\Boardroom\providers` (ADR-005). The work root lies
   outside the user profile and every repository, in a folder Eric names.
3. Boardroom treats a work root as its own only if its own exclusive
   creation call created it, with a private, protected security
   descriptor applied **in that same call**. No existing folder is ever
   adopted silently, and no permission is ever repaired.
4. Every attempt runs in a fresh, empty folder `attempts\a-<attemptId>`,
   created exclusively, revalidated in full immediately before launch,
   rechecked after the attempt, journaled, and removed only after every
   ownership proof holds.
5. A reply is eligible for shared history or agent context only after a
   durable `eligibility` entry that follows the final working-directory
   verdict, which follows the post-attempt checks, the complete inventory
   and cleanup (or its definitive classification).
6. Working-directory isolation does **not** isolate provider sessions;
   that is verified per provider in M0B.

## 3. Configuration

### 3.1 Independent work root, separate from the provider homes

| Property | Value | Label |
|---|---|---|
| Name | work root | [Accepted direction] |
| Readiness tool | `--work-root <absolute path>`; `--root` keeps its meaning (providers root) and no longer decides where providers run | [Accepted direction]; S2 |
| Application (M1+) | `runtime.workRoot` in Boardroom's own configuration file under `%LOCALAPPDATA%\Boardroom` (file location decided in M1) | [Accepted direction] |
| Environment variable | **None** (a variable invites a global environment change and is visible to every child) | [Accepted direction] |
| Default | **None.** Absent means `NOT_CONFIGURED` (E-10 recommended option (a)) | [Accepted direction]; [Eric: E-10] |
| Contents | `boardroom-work-root.json` (marker) and `attempts\`. Nothing else | [Accepted direction] |
| Separation | Work root and providers root never contain each other, are never the same folder, and the work root never lies inside a home; the launch environment points each home variable at its dedicated home, never into the work root; compared on every launch (proposal 5.9) | [Accepted direction] |

The readiness tool and the application use **one** validation module, so
a work root the readiness tool accepts is exactly one the harness
accepts. [Accepted direction]

### 3.2 Precedence

[Accepted direction] (proposal 3.2)

1. `--work-root` on the command line (readiness tool, diagnostics).
2. `runtime.workRoot` in Boardroom's configuration file (application).
3. Nothing: `NOT_CONFIGURED`.

A configured but invalid value is `INVALID` and the tool stops there.
There is no fallback from an invalid value to another source, and the
sources are never merged.

### 3.3 Statuses and `NOT_CONFIGURED` behaviour

**Work-root statuses** [Accepted direction] (proposal 3.4):
`NOT_CONFIGURED`, `ABSENT`, `OK`, `INCOMPLETE`, `EXISTS_NOT_OWNED`,
`FOREIGN`, `INVALID`, `UNCERTAIN`.

**`NOT_CONFIGURED`** [Accepted direction]: the isolation item reads
"Runtime work root not configured (Option B); providers will not reach
the top readiness level"; isolation status `UNAVAILABLE`; stage 3
`INCOMPLETE`; the work root is listed as a missing prerequisite. This
replaces the legacy derived directory; there is no automatic location
outside the profile.

**Readiness mapping of each status** [Proposed; needs Architect
confirmation, open item I-1]. The accepted baseline fixes
`NOT_CONFIGURED` only. For consistency with F-011 (uncertain is a
missing prerequisite, contamination blocks), this ADR proposes:

| Work-root status | Provider readiness | Stage 3 |
|---|---|---|
| `NOT_CONFIGURED`, `ABSENT` | `PREREQUISITES_MISSING` (work root listed) | `INCOMPLETE` |
| `UNCERTAIN` | `PREREQUISITES_MISSING` | `INCOMPLETE` |
| `INCOMPLETE`, `EXISTS_NOT_OWNED`, `FOREIGN`, `INVALID` | `BLOCKED` | `BLOCKED` |
| `OK` | Work-root prerequisite met; isolation then follows the ancestor scan (section 6) | Per the other items |

This differs from today's code, where a working directory `UNAVAILABLE`
maps to `BLOCKED` (`src/readiness/assess.ts` `classifyProvider`,
`src/readiness/stages.ts`). S2 must not carry that mapping over to
`NOT_CONFIGURED`.

### 3.4 Effect on `--init`

[Accepted direction] (proposal 3.4): the `--init` preview stops planning
`<parent of root>\work`. Creating the work root is its own, separately
authorized action (steps S3 and S4), never a side effect of initializing
the homes. In the cloud fixture (`test/readiness/r06-r09-homes-init.test.ts`)
the legacy work directory is exactly one planned step, so the preview
falls by one (proposal R-14); the count on Eric's PC is re-confirmed in S2.

## 4. Validation rules V1 to V12

[Accepted direction] (proposal 3.3; full table and rationale there). All
read-only. Any failing rule makes the work root `INVALID`; a rule that
cannot be evaluated makes it `UNCERTAIN`; only `OK` is usable.

| # | Rule (summary) |
|---|---|
| V1 | Absolute drive-letter path `X:\...`; no `\\?\`, `\\.\`, UNC or volume GUID form |
| V2 | No empty, `.` or `..` segment; no segment ending in dot or space; no `:` beyond the drive, no wildcard, no reserved device name |
| V3 | At most 100 characters [Recommendation in the baseline], leaving room below 260 for provider files |
| V4 | Local **fixed** drive formatted **NTFS** (network, removable, RAM, FAT/exFAT and ReFS refused) |
| V5 | Not inside and not containing: the profile, `C:\Users` (all profiles and `Public`), `%LOCALAPPDATA%`, `%APPDATA%`, `%TEMP%`, the Boardroom repository, the providers root, any personal provider folder, `%windir%`, `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%ProgramData%` |
| V6 | Canonical: the nearest existing ancestor's real path (`fs.realpathSync.native`) equals its lexical path, case-insensitively (catches 8.3 names, `subst`, links) |
| V7 | Every existing ancestor up to the drive root, and `W` if it exists: a directory, not a link, junction or any other reparse point (section 7) |
| V8 | No ancestor holds one of the 14 instruction or configuration names (including `.git` as folder or file); not inside a Git work tree |
| V9 | At most one level missing: `W` may be absent, its parent must exist |
| V10 | If `W` exists: the work-root journal proves Boardroom created it (state R6), identities match, contract A holds for `W` and contract B for `attempts\`, `W` holds only the marker and `attempts\`, and the marker is valid |
| V11 | If `W` exists but the journal does not prove creation: `EXISTS_NOT_OWNED`, whatever its content or permissions. Never adopted (005A's `ADOPTABLE` is withdrawn) |
| V12 | An unmarked, non-empty `W` is also `FOREIGN`; nothing inside is named or read |

**Consequence for S2** [Accepted direction, stated explicitly here]: the
work-root journal does not exist until S3/S4, so in S2 every existing
folder is `EXISTS_NOT_OWNED` or `FOREIGN`, and `OK` is unreachable on a
real PC. S2 can still evaluate and report contract A on an existing
folder for evidence (RW-W07).

## 5. Ownership, confidentiality and usability

[Accepted direction] (proposal 5.5, full tables there).

### 5.1 What is read

Through the existing read-only Windows PowerShell 5.1 probe pattern
[Eric: E-7, recommended (a)]: per path, first the attributes; if
`ReparsePoint` is set, stop (`INVALID`) and do **not** read the access
list, because `Get-Acl` follows links. Otherwise the full security
descriptor as SDDL text, parsed strictly on the TypeScript side
(structured .NET rules cannot show a null DACL distinctly). Once per
batch: current user SID, token group SIDs and elevation. Only SIDs,
flags and rights cross to Node; reports reduce SIDs to "current user",
"SYSTEM", "Administrators" or "other (n)".

### 5.2 General requirements G1 to G9

| # | Rule | Result on failure |
|---|---|---|
| G1 | Security descriptor readable and parsed completely | `UNCERTAIN` |
| G2 | DACL present | `UNCERTAIN` |
| G3 | DACL not null (`D:NO_ACCESS_CONTROL`) | `INVALID`, not private |
| G4 | DACL not empty | `INVALID`, not usable |
| G5 | Every entry a plain allow entry (`A`); deny, object, callback, conditional, resource-attribute or unknown types | `UNCERTAIN` (never evaluated or worked around) |
| G6 | Every entry's SID is the current user, SYSTEM (`S-1-5-18`) or Administrators (`S-1-5-32-544`) [Eric: E-3, recommended (a)] | `INVALID`, not private |
| G7 | Owner is the current user (an Administrators owner, as an elevated token sets, fails) | `INVALID` |
| G8 | Token not elevated | Refused before any check; work-root commands never run elevated |
| G9 | On the work root's parent and every ancestor to the drive root, no principal other than the current user, SYSTEM or Administrators holds `DELETE`, `WRITE_DAC`, `WRITE_OWNER` or Full control, nor `FILE_DELETE_CHILD` on the parent of the next folder down; inherit-only entries on an ancestor are ignored for that ancestor itself | `INVALID` (the chain could be replaced) |

**Clarification for the read-only readiness tool** [Proposed; open item
I-2]: the readiness tool already runs, and reports, when elevated. For
G8 this ADR proposes that, when the token is elevated, the readiness
tool still reports everything else but gives the owner and access
verdicts `UNCERTAIN` (not evaluated), so the work root cannot be `OK`
from an elevated run. Creation commands (S3, S4) refuse to start.

### 5.3 Permission contracts A to D

| Contract | Applies to | Required | Label |
|---|---|---|---|
| **A** | Work root | Owner current user; DACL protected (`D:P`; `AI`/`AR` tolerated); exactly three **explicit** entries (current user, SYSTEM, Administrators), each `A`, `FA`, `OICI`, no `IO`, no `NP`; no inherited entry | [Accepted direction]; principals [Eric: E-3] |
| **B** | `attempts\` | Owner current user; inheritance enabled (not protected); no explicit entries; exactly the three entries of contract A, inherited (`ID`), `FA`, `OICI` | [Accepted direction] |
| **C** | Each `a-<attemptId>` | As B, plus the identity checks of section 7 | [Accepted direction] |
| **D** | Dedicated provider homes | Read-only check, never a change: owner current user; inheritance from the profile enabled (protection tolerated); allow entries for the current user, SYSTEM and Administrators only, explicit or inherited; current user Full control. Other principal → `NOT_PRIVATE` finding; unreadable → `UNCERTAIN` | [Accepted direction]; readiness effect of `NOT_PRIVATE` open (item I-3) |

A deviation in principals is "not private"; a missing `FA` or wrong
flags for the current user is "not usable"; anything unparseable is
`UNCERTAIN`.

### 5.4 Confidentiality versus usability

[Accepted direction] Both verdicts are computed separately and **both**
must pass. Confidentiality: nobody except Eric's account, SYSTEM and
Administrators can read, plant, change, rename or delete (G3, G6, G7,
contract principals, G9). Usability: Eric's non-elevated account can do
what Boardroom needs and nothing denies it (G4, G5, `FA` with `OICI`,
owner, not elevated); the controlled operations themselves (exclusive
marker and `attempts\` creation, exclusive attempt `mkdir`) are the
behavioural proof, and a failure is never retried with other
permissions. Confidentiality is mandatory [Eric: E-4, recommended (a)].

### 5.5 What the check is not

[Accepted direction] A strict reading of access lists, **not** a complete
effective-access test. It does not evaluate privileges (backup, restore,
take ownership), membership of Administrators, integrity labels or
central access policies (SACL not read), share permissions, or grants
outside the DACL.

**Threat model** [Accepted direction] (proposal 4.3): protects against
other standard local accounts reading or planting files, a squatter
pre-creating the folder, and accidental contamination by instruction
files. It does not protect against processes running as Eric or as an
administrator (the same boundary as `%LOCALAPPDATA%` today).

## 6. Ancestor and contamination detection

[Accepted direction] (proposal 5.2, 5.4, 5.6)

- **[Implemented]** `scanDirectory` checks, by presence only (`lstat`),
  the 14 names of ADR-005 section 3 and never opens what it finds.
- **[Accepted direction]** It is reused unchanged for every existing
  ancestor of the attempt folder: `attempts\`, the work root and every
  folder above it to the drive root. Boardroom's own entries
  (`boardroom-work-root.json`, `attempts`) are not listed names.
- Personal-home classification applies only inside the profile; above a
  work root outside the profile, every listed name is `CONTAMINATED`.
  An ancestor that cannot be inspected is `UNCERTAIN`.
- `.git` as a folder or a file is `CONTAMINATED`; the work root must not
  lie in a Git work tree. **[Implemented]** The M0A child environment is
  an allowlist, so `GIT_DIR` and `GIT_WORK_TREE` do not reach a provider;
  a regression test is added in S5 (RW-L27).
- Presence checks cannot prove that a provider loads nothing else
  (cloud-synced skills, managed settings, unknown loaders); reported
  every time, unchanged from ADR-005.

## 7. Reparse points and filesystem identity

[Accepted direction] (proposal 5.1, 5.3, 5.8)

- **Two independent detections**, both kept (Grok Review 015, F-005A-2):
  Node `lstat().isSymbolicLink()` **[Implemented]** (symbolic links and
  junctions, verified natively by R22) **and** the `ReparsePoint` file
  attribute read by the probe **[Accepted direction]**, which also
  catches tags Node reports as plain folders (cloud placeholders,
  deduplication, WCI). A disagreement between them, or any unknown
  reparse type, fails closed.
- **Canonical path** (V6): lexical checks before any file-system call;
  then `realpathSync.native` equality; every comparison uses the
  canonical, case-folded form.
- **Identity binding**: the volume serial and 64-bit file ID
  (`fs.lstatSync(p, { bigint: true })` `dev`/`ino`) of the work root,
  `attempts\` and each attempt folder are recorded at creation and
  compared before launch, after the attempt and before every removal.
  Any change is an integrity failure (class B1). [Assumption, native
  evidence RW-W05] Node's `ino` on NTFS is the 64-bit file ID; ReFS is
  refused (V4).
- **Order around the launch** (proposal 5.8): full revalidation (step
  5c) → `dispatch` journaled → spawn of the launcher with the attempt
  folder as current directory → launcher creates the provider suspended,
  verifies job membership, writes `ready` and resumes immediately
  (ADR-006, unchanged) → attempt → post-attempt identity and contract
  check. There is no Boardroom check between `ready` and resumption, and
  none is added; the launcher protocol, binary and pinned hash do not
  change. Residual windows W1 to W4 are controlled by permissions (G9,
  contracts A to C) and detected by the post-attempt and pre-removal
  identity checks; their size is measured (RW-W12). A "verify, then
  resume" launcher step is a future hardening option only.

## 8. Exclusive creation

[Accepted direction] (proposal 6.9)

**Work root.** Boardroom owns a work root only if it can prove that its
own creation call created the folder with the private descriptor already
in place. Required primitive: Win32 `CreateDirectoryW` with security
attributes, which fails with `ERROR_ALREADY_EXISTS` if the path exists
and does not create parents. .NET `Directory.CreateDirectory(path,
DirectorySecurity)` is **rejected** (not exclusive; creates public
parents); `New-Item` and Node `mkdir` cannot set a descriptor at
creation. Recommended carrier: a small, separate, pinned native helper
(`boardroom-workroot.exe`, reproducible mingw-w64 build, SHA-256 pin,
independent rebuild check), **not** part of the launcher and with no
effect on ADR-006; its only write is one `CreateDirectoryW` with
`O:<user>D:PAI(A;OICI;FA;;;<user>)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`; it
reads identity, attributes and descriptor back through the new handle
and refuses to run elevated [Eric: E-12, recommended (a)].

**Creation sequence C0 to C6** (only by an explicitly authorized
command, [Eric: E-2]): C0 read-only validation and target absent; C1
journal `workroot-intent`; C2 exclusive creation (an existing folder is
refused as `EXISTS_NOT_OWNED`, nothing written into it); C3 journal
`workroot-created` with the identity; C4 verify identity and contract A
through the helper handle and the probe; C5 marker created exclusively
(`wx`), fsynced, read back, journaled; C6 `attempts\` created
exclusively, contract B verified, `workroot-ready` journaled.

**Partial creation R1 to R6** (proposal 6.9 table): `workroot-intent`
only with no folder → nothing happened; with a folder → `EXISTS_NOT_OWNED`
(never adopted, never deleted); created but marker incomplete →
`INCOMPLETE` (resume only with the same authorization; a partial marker
is never overwritten); marker valid, `attempts\` missing → `INCOMPLETE`;
identity or contract mismatch → class B; `workroot-ready` and all
checks → `OK`. `INCOMPLETE` and `EXISTS_NOT_OWNED` block every launch.

**Adoption** of a folder Boardroom did not provably create is not
offered. It would be a separate operation with its own authorization.

**Attempt folders and `attempts\`** are created with Node's
non-recursive, exclusive `mkdir` (`EEXIST` fails), inheriting contract A
from the protected root. A collision is never retried.

## 9. Per-attempt directory lifecycle

[Accepted direction] (proposal 6.1, 6.3, 6.4)

```
<work root>\
  boardroom-work-root.json        marker: schema, version, rootId (UUID), createdBy, note
  attempts\
    a-<attemptId>\                one per attempt; attemptId = the registry's UUID
```

| Step | Action | On failure |
|---|---|---|
| 4c | Validate the work root (configuration, V1 to V12, contracts A and B, G9, no blocking class) | New outcome `blocked_isolation`; nothing reserved; budget not consumed |
| 5 | Reserve (existing) | Existing outcomes; budget consumed from here |
| 5a | Journal `workdir-intent`; exclusive `mkdir attempts\a-<id>` | `unsupported`, `workdir-create-failed`; never retried |
| 5b | `lstat` (bigint), journal `workdir`; parent identity equals `attempts\`; zero entries | `unsupported`, `workdir-not-empty` / `workdir-identity` |
| 5c | Final full revalidation (no cached result), contract C, journal `workdir-verified`; synchronous, no `await` before step 6 | `unsupported`, `workdir-isolation-failed` |
| 6 | `dispatch` journaled; spawn with `cwd` = attempt folder (ADR-006 path unchanged) | Existing |
| 7 | Attempt runs; containment as today | Existing |
| 8 | Post-attempt identity and contract C check; complete read-only inventory (phase 1); journal provisional `workdir-integrity` | Class B or U (section 12) |
| 9 | Phase 2 cleanup, only if no unresolved process, provisional `verified`, inventory complete and all entries removable | Class A, B, U or C |
| 10 | Final verdict, journal `workdir-final` | — |
| 11 | Final eligibility, journal `eligibility` | Withheld unless every condition holds |

Steps 5a to 5c precede `dispatch`, so a failure there is provably "never
dispatched" in recovery (existing F-003 logic). A folder name is never
reused. Timeout and Stop keep the existing job termination; cleanup runs
only after containment shows the job empty; while containment is
unresolved, no cleanup runs and the folder stays.

## 10. Journal and crash recovery

[Accepted direction] (proposal 6.2, 6.7)

- **Attempt journal** (existing, append-only, fsync) gains
  `workdir-intent`, `workdir`, `workdir-verified`, `workdir-integrity`,
  `workdir-removed`, `workdir-cleanup-deferred`, `workdir-quarantined`,
  `workdir-ack`, `workdir-final` and `eligibility`.
- **Work-root journal**, a separate append-only file (proposed location
  `%LOCALAPPDATA%\Boardroom\state\work-root.jsonl`, fixed with the S3
  implementation), gains `workroot-intent`, `workroot-created`,
  `workroot-marker`, `workroot-ready` and `workroot-abandoned`, because
  the work root outlives any run.
- Entries hold ids, identities, counts, hash prefixes and reason codes.
  Never a file name from inside an attempt folder, a prompt or a full
  path. Older journals without these entries stay valid (F-004 replay).
- **Start-up pass** (one foreground pass after replay; no timer, no
  background activity, no loop) classifies every entry under
  `attempts\` and the work root (proposal 6.7 table): stale folders of
  closed attempts are cleaned once with every proof; class A residue is
  retried once; class A2 and U are left for Eric; unresolved attempts are
  C4; `workdir-intent` without `workdir` is C1; anything not in the
  journal or not named `a-<UUID>` is C3.
- Cleanup is attempted again only in that pass or by an explicit
  operator command.

## 11. Final integrity and durable eligibility ordering

[Accepted direction] (proposal 6.5; A-016-01). Extends the accepted M1
response-integrity requirement (ROADMAP, M1).

**Durable order per attempt:** `close` → `workdir-integrity`
(provisional) → cleanup entries → `workdir-final` → `eligibility`.

- A reply becomes eligible for shared discussion or downstream agent
  context only when **all** hold: containment integrity confirmed,
  `workdir-final = verified`, the attempt is the live reservation, and
  the output passed the existing checks.
- Until a durable `eligibility: true` exists, the reply is **pending**:
  not in shared history, not given to any agent, not used for critique
  or summary. A released reply therefore never needs withdrawing. (M1
  defines where pending replies are stored.)
- **Crash before `eligibility`:** at the next start-up the attempt gets
  `eligibility: false`, reason `final-evidence-missing`. The mandatory
  checks are not re-run to rescue it. The attempt stays counted; nothing
  is retried.
- **Housekeeping never changes the decision.** Later passes repeat every
  ownership proof, but their results never change `workdir-final` or
  `eligibility`; an integrity condition they find affects only future
  launches.
- Every reserved attempt counts against the budget exactly once, in
  every outcome. No class ever causes a provider retry.

## 12. Cleanup and quarantine classes

[Accepted direction] (proposal 6.6, 6.10; class policy [Eric: E-6,
recommended (a)])

**Absolute cleanup rules.** Cleanup never changes an attribute
(including read-only), permission, owner or timestamp; never follows a
link; never removes what it cannot classify; never uses recursive
`fs.rm`; never removes a file with more than one hard link or an unknown
reparse point. It stops at the first condition it cannot prove safe.
**Ownership proofs** (all, before phase 2 and before each removal): the
folder is a direct child of the validated `attempts\` of the validated,
marked work root; its name is exactly `a-<UUID>`; the journal has
`workdir` and no `workdir-removed` for it; its `dev`/`ino` and those of
`attempts\` and the work root are unchanged and contracts A and B hold;
it is not a link or reparse point (both detections); the attempt is
closed or resolved with no unresolved process (job empty on Windows).
Inventory bounds: 10,000 entries, depth 32 [Recommendation in the
baseline].

| Class | Meaning | Conditions | Reply | New launches |
|---|---|---|---|---|
| **A** | Ordinary cleanup failure of fully inspected, verified objects; final verdict `verified` | A1 locked file; A2 read-only file (`nlink = 1`); A3 transient deletion error with identities unchanged | **Eligible** if all else holds | Not blocked (more than 20 class A or U folders at once block) |
| **U** | Integrity not established (incomplete inventory); final `unknown` | U1 entry or depth bound exceeded; U2 unreadable or unclassifiable entry | **Withheld** | Not blocked (counts toward the threshold) |
| **B** | Integrity failure; final `failed` | B1 identity change (before launch, after the attempt, or during phase 2); B2 owner or permission change; B3 unexpected or unknown reparse behaviour; B4 hard-linked file; B5 unverifiable ownership or containment | **Withheld** | **Blocked** until acknowledged and revalidated |
| **C** | Recovery condition | C1 interrupted attempt-folder creation; C2 interrupted work-root creation; C3 foreign entry; C4 unresolved processes; C5 crash after `close` before `eligibility` | Not applicable (C1 to C3) or **withheld** (C4, C5) | C2, C3, C4 block; C1, C5 do not |

Recovery per row (journal entry, operator action, when recovered) is in
proposal section 6.10. Class A2, U, B and C folders are never cleaned by
Boardroom; Eric removes them by hand and acknowledges (`workdir-ack`).
Boardroom never deletes the work root, `attempts\` or the marker;
removing the work root is a manual rollback step followed by
`workroot-abandoned` (proposal 6.8).

## 13. Provider session isolation limitations

[Accepted direction] (proposal 7.5) **This is the main limit of the
design.**

- The working directory changes every attempt; the home does not. Every
  attempt of every channel shares one dedicated home per provider, where
  providers may keep transcripts, history, settings and memory.
- Fresh working directories reduce reuse for features keyed by
  working-directory path, but **do not provide session isolation** and
  do not by themselves meet "no cross-channel context leakage".
- M0B must verify, per provider and with authorized commands, that no
  earlier session is resumed, no memory or history is injected, and
  which switches disable session persistence for scripted runs and are
  honoured by the installed versions [Eric: E-9, recommended (a)]. Until
  then isolation stays "offline presence checks only".
- Boardroom never deletes inside a home (ADR-005 rule 5). A purge
  mechanism would be a separate decision with its own design.
- Residual copies outside Boardroom's control (shadow copies, backups,
  antivirus quarantine, search index) are listed in proposal 7.4 for
  Eric to decide; Boardroom changes none of those settings.

## 14. Evidence requirements and implementation boundaries

### 14.1 Evidence classes

[Accepted direction] (proposal 8.1)

| Class | What | Authorization |
|---|---|---|
| EC-1 | Read-only inspection on Eric's PC (proposal section 9 commands; readiness runs) | A reviewed assignment asking Eric to run them |
| EC-2 | Offline simulated tests in the cloud (Linux, injected SDDL and attributes) | The implementing step |
| EC-3a | Native fixture tests without permission changes | The step's Windows run |
| EC-3b | Native fixture tests that set permissions | **Separate explicit authorization** (E-2 (ii)) |
| EC-4 | Real work root on Eric's PC | E-1 decided, E-2 (i) authorized, EC-1 evidence (RW-W01) reviewed first |
| EC-5 | Real provider behaviour | M0B, **not authorized** |

A claim is accepted only with the evidence class the proposal's claim
table assigns (proposal 8.1): for example exclusive creation needs
EC-3b (RW-W25), junction removal semantics EC-3a (RW-W14), session
isolation EC-5. A cloud result never satisfies a Windows-only check
(ADR-002).

### 14.2 Implementation boundaries

[Accepted direction] (proposal 11). Each step is a separate assignment.
Read-only validation, real work-root creation and the harness lifecycle
are **never combined in one authorization**.

| Step | Content | Real work root | Permission change | Status |
|---|---|---|---|---|
| S1 | TA-1 wording and RW-L26 | No | No | **[Implemented]** 005B.1, PR #6 (`075abe3`), Grok Review 017 approved |
| S2 | `--work-root`, V1 to V12, contracts A to D and G1 to G9 (read-only), probe extensions, report section, `NOT_CONFIGURED`, legacy derivation removed | No | No | Not implemented; readiness in [005B.2A-S2-implementation-readiness.md](../milestones/005B.2A-S2-implementation-readiness.md) |
| S3 | Creation helper and fixture tests; C0 to C6, R1 to R6 on fixtures | No | Fixtures only (EC-3b) | Not implemented; needs E-12 and E-2 (ii) |
| S5 | Harness lifecycle (sections 9 to 12) | No | EC-3b rows only, reusing S3's authorization | Not implemented; cloud part needs only S2 |
| S4 | Real work-root creation on Eric's PC | **Yes** | **Yes** (descriptor at creation) | Not implemented; needs S2 native evidence, S3 accepted, E-1, E-2 (i), explicit authorization |
| S6 | Integration evidence (RW-W11, RW-W12, RW-W17); ADR-007 acceptance request | Uses S4's root | No | Not implemented |

Recommended order: S1 → S2 → S3 → S5 → S4 → S6. Unchanged by every
step: the containment launcher and its pinned hash, the billing guard,
the containment verdict logic. M0B stays unauthorized throughout.

## 15. Consequences

- Providers no longer inherit the user profile's ancestors; the
  `CONTAMINATED` finding on Eric's PC is addressed without touching his
  files.
- Until S4 creates a real work root, **no provider can reach the top
  readiness level** (`NOT_CONFIGURED` or `EXISTS_NOT_OWNED`). That is
  intended.
- One more pinned native binary (the creation helper) enters the
  repository, with the launcher's build, hash and review cost (E-12).
- Every launch pays a full revalidation (estimated 0.5 to 2 seconds of
  PowerShell per launch [Assumption; RW-W12]).
- Strict, fail-closed rules (deny entries `UNCERTAIN`, all class B
  blocking) may refuse more than strictly necessary; relaxations are
  explicit options (E-6 (b)), never silent.
- Residue (class A, U) can accumulate in a private folder; a threshold
  blocks launches, and removal is manual.
- A new outcome `blocked_isolation` and new journal entries affect
  result consumers and replay (S5).
- ADR-005 is narrowed to the provider homes (its revision notes from
  005B.2A); its own status and acceptance stay separate (E-11).

## 16. Rejected alternatives

| Alternative | Why rejected | Source |
|---|---|---|
| Keep the working directory under `%LOCALAPPDATA%` (Option A, L1) | `CONTAMINATED` on Eric's PC; fixing it would mean changing personal files | 004B.5, run 1 and 2 evidence |
| Derive the work root from `--root`, or move homes and work root out of the profile together (Option C) | Credential-bearing homes would leave the private `%LOCALAPPDATA%` | 004B.5; TA-1 |
| A default location outside the profile | Boardroom would pick a public location by itself; no default without Eric's choice | Proposal 3.1, E-10 |
| An environment variable | Global environment changes are restricted; visible to every child | Proposal 3.1 |
| A top-level folder with default permissions (L2) | Not private: other signed-in accounts can read, modify, rename and delete | Proposal 4.1 [Documented; EC-1 to confirm] |
| Create public, then replace permissions (L4, `New-Item` + `icacls`) | Exposure window; cannot prove Boardroom created it | F-005A-1, A-015-03 |
| .NET `Directory.CreateDirectory(path, DirectorySecurity)` | Not exclusive: returns an existing folder and creates public parents | A-015-03 |
| `CreateDirectoryW` through PowerShell `Add-Type` | Compiles C# at run time; fails under Constrained Language Mode or application control | Proposal 6.9 (E-12 (b)) |
| Adopting an existing folder (005A `ADOPTABLE`) | Cannot be proven Boardroom-created or private | A-015-03 |
| `%ProgramData%`, `C:\Users\Public`, `%TEMP%`, network, removable, RAM, `subst`, Dev Drive (ReFS) | Shared, inside the profile, or not verifiable | Proposal 4.2 |
| Dedicated Windows account (L10) | Strongest isolation, but needs administrator rights; future hardening option | Proposal 4.2 |
| Clearing read-only attributes or recursive deletion in cleanup | A hard link would carry the change to a file outside the folder | A-015-02 |
| Blanket "quarantine never blocks" rule (005A) | Integrity failures must withhold and block | A-015-05, E-6 (c) |
| Deciding eligibility before cleanup | A class B found during cleanup could follow a released reply | A-016-01 |
| Treating an incomplete inventory as ordinary residue (005A.1 A4) | Integrity not established | A-016-02 |
| A complete effective-access computation (`AuthzAccessCheck`) | Needs a native helper; the strict entry-list rule already refuses every foreign grant | Proposal 5.5 |
| A "verify, then resume" launcher step | Changes ADR-006's launcher, pinned hash and accepted evidence; future option only | Proposal 5.8 |

## 17. Open items for review

| # | Item | Proposed handling |
|---|---|---|
| I-1 | Readiness mapping of each work-root status (section 3.3) is not fixed by the baseline beyond `NOT_CONFIGURED` | Architect confirms the proposed table before S2. **Resolved (Architect, 2026-12-19):** confirmed as proposed: `NOT_CONFIGURED`, `ABSENT`, `UNCERTAIN` → `PREREQUISITES_MISSING` / stage 3 `INCOMPLETE`; `INCOMPLETE`, `EXISTS_NOT_OWNED`, `FOREIGN`, `INVALID` → `BLOCKED` / stage 3 `BLOCKED`; `OK` satisfies the work-root prerequisite only; independent blocker precedence preserved. Implemented in 005B.2B |
| I-2 | G8 ("refused before any check") versus the read-only readiness tool, which runs and reports when elevated | Architect confirms section 5.2's clarification before S2. **Resolved (Architect, 2026-12-19):** the read-only tool may run and report elevated; owner and access are `UNCERTAIN`, identified as not evaluated; an elevated run never produces `OK`; future creation refuses elevation (S3/S4, not implemented). Implemented in 005B.2B |
| I-3 | Readiness effect of a contract D `NOT_PRIVATE` home finding (block or missing prerequisite) | Recommended: `BLOCKED` for that provider (a home holding sign-in material readable by others); Architect confirms before S2. **Resolved (Architect, 2026-12-19):** `NOT_PRIVATE` blocks that provider; unverifiable permissions stay an unresolved prerequisite; providers are evaluated independently. Implemented in 005B.2B (contract D `NOT_USABLE` is treated as unresolved, finding F-S2-3, for review) |
| I-4 | Work-root journal location (`%LOCALAPPDATA%\Boardroom\state\`) | Fixed in S3. **Proposed in 005B.3A** (section 6 of the S3 proposal): `%LOCALAPPDATA%\Boardroom\state\work-root.jsonl`, trusted through the verified privacy of the profile chain (contract J). **Accepted by the Architect (2026-12-19), subject to contract J and safe recovery** (005B.3A.1) |

## 18. Review record

| Review | Outcome |
|---|---|
| 004B.5 investigation; Architect and Grok Review 013 | Option B preferred; separate runtime-directory assignment and proposed ADR approved |
| 005A proposal; Architect review and Grok Review 015 | Option B architecture approved; revisions required / approve with conditions; corrections in 005A.1 |
| 005A.1; Grok Review 016 and Architect review | Approve for documentation merge; two consistency corrections made in 005A.2 |
| Eric | Proposal accepted as planning baseline; PR #5 merged 2026-12-19 (`efdb120`) |
| 005B.1 (S1, TA-1); Grok Review 017 | Approved; PR #6 merged by Eric 2026-12-19 (`075abe3`) |
| 005B.2A (this record) | Drafted; Grok Review 018 approved; PR #7 merged by Eric 2026-12-19 (`988f462`); status stays Proposed |
| Eric, 2026-12-19 | E-10, E-7, E-3, E-4: option (a), for S2 design only; E-8 (a) settled by the merge. 005B.2B (S2) authorized |
| Architect, 2026-12-19 | I-1, I-2, I-3 resolved (section 17) |
| 005B.2B (S2) | Read-only validation implemented; awaiting Architect and Grok review |
| 005B.2C to 005B.2H (S2) | Corrections and native run 3 accepted by the Architect; PR #8 merged by Eric 2026-12-19 (`5bf58d0`) |
| 005B.3A (S3 plan) | Proposal, matrix and decision package drafted; Grok Review 020 approved as documentation; Architect accepted in principle with corrections A-020-03 to A-020-07 (005B.3A.1); Grok Review 021 approved; Architect accepted the direction with A-021-01 to A-021-04 (005B.3A.2); status stays Proposed |

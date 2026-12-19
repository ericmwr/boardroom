# 005A — Runtime working-directory isolation: implementation proposal

| Item | Value |
|---|---|
| Assignment | 005A, Runtime Working Directory Isolation |
| Milestone | M0B preparation (M0B itself is **NOT AUTHORIZED**) |
| Authorization | Architecture proposal and documentation only. Nothing in this document is implemented, and nothing here authorizes implementation, initialization, permission changes or provider commands |
| Starting revision | `main` at `72de17b005d2a45b0af5ceea7b04c986c4632dc4` (merge of PR #3, 2026-12-19 11:40:57 UTC; parents `1f3a892` and `fa9d9b3`) |
| Builds on | ADR-005 section 1a (Option B), [runtime-working-directory-direction.md](runtime-working-directory-direction.md), Assignment 004B.5 investigation, Windows readiness runs 1 and 2, PR #3 dispositions (F-B5-1, TA-1), ADR-006 (containment), Boardroom-v0.3 rule 3 |
| Status | **Proposed**, for independent architectural review |

## How to read this document

Every statement is labelled:

- **[Observed]**: seen in this repository at `72de17b`, or in Eric's native evidence as recorded in `docs/reviews/`.
- **[Documented]**: Microsoft, Node.js or provider documentation, as understood by Claude. Items marked "re-verify" must be checked against current documentation in the implementing assignment.
- **[Assumption]**: believed true, not verified.
- **[Recommendation]**: Claude's proposal.
- **[Evidence needed]**: must be observed, usually on Eric's PC, before the design relies on it.

Claude ran nothing on Windows for this assignment and did not inspect
Eric's machine. No provider command was run.

## Contents

1. Executive summary
2. Current state (observed)
3. Configuration contract (A)
4. Windows location analysis and decision matrix (B)
5. Isolation and validation (C)
6. Attempt lifecycle and failure handling (D)
7. Confidentiality, security and privacy (E)
8. Acceptance matrix (F)
9. Read-only PowerShell 5.1 verification steps (for later review; not run)
10. Affected source files (no change in 005A)
11. Proposed implementation sequence
12. Proposed ADR-005 revisions (status stays Proposed)
13. Decisions required from Eric
14. Risks, assumptions and outstanding evidence

---

## 1. Executive summary

**[Recommendation]**

1. **One new setting, the work root**, independent of the providers
   root. Command-line `--work-root <absolute path>`; later the same
   value in Boardroom's own configuration file. No environment
   variable, and **no default**: when it is not configured, the work
   root is `NOT_CONFIGURED` and every provider stays below the top
   readiness level. `--root` keeps its meaning (providers root) but no
   longer decides where providers run.
2. **Location strategy:** a folder that Eric names, on a local fixed
   NTFS volume, outside `C:\Users` and outside every repository. The
   expected choice is a top-level folder on the system drive (for
   example `C:\BoardroomRuntime`, an example only). A folder created
   there with default permissions is **not private** (documented
   defaults: other users can read and modify it), so it is accepted
   only if it is **private**: owned by Eric's account, inheritance
   removed, and access limited to Eric's account, SYSTEM and
   Administrators. The recommended way to get there is for Boardroom to
   create the folder **with that private security descriptor in the
   same operation** (no window with default permissions), once Eric
   authorizes that permission setting. A folder Eric hardens by hand is
   also accepted if it passes the same checks.
3. **Layout:** `<work root>\boardroom-work-root.json` (ownership marker)
   and `<work root>\attempts\a-<attemptId>\` (one fresh, empty folder per
   attempt, named after the attempt's server-assigned UUID, created
   exclusively, never reused).
4. **Validation is read-only and fails closed:** canonical path, local
   fixed NTFS volume, every ancestor up to the drive root free of links,
   junctions and any other reparse point, free of the 14 instruction and
   configuration names, and outside any Git work tree; owner and access
   list checked; file identity (volume serial and 64-bit file ID)
   recorded and re-checked. The checks run when the work root is
   configured, again for every attempt immediately before launch, and
   the attempt folder's identity is checked again after the attempt.
5. **Lifecycle in the existing journal:** new append-only entries record
   the attempt folder's intent, creation and identity, verification,
   cleanup and quarantine. Cleanup removes only a folder whose name,
   location, journal entry and file identity all prove it belongs to
   that attempt, walks it without following any link, and stops at the
   first anomaly (the folder is then quarantined and reported, never
   forced).
6. **M1 rule preserved:** a reply is eligible for shared history only if
   containment integrity **and** working-directory integrity are
   confirmed for its attempt.
7. **Honest limits:** directory isolation controls what a provider
   finds in its working directory and the folders above it. It does
   **not** isolate provider sessions: the dedicated provider homes
   persist transcripts, settings and possibly memory across attempts
   and channels. That needs provider-side settings verified in M0B, not
   directory design.
8. **TA-1** is a wording change plus one regression assertion (section
   3.6), proposed for the first implementation step.

---

## 2. Current state (observed)

| # | Fact | Source |
|---|---|---|
| S1 | **[Observed]** PR #3 merged by Eric on 2026-12-19 11:40:57 UTC, merge commit `72de17b005d2a45b0af5ceea7b04c986c4632dc4`, parents `1f3a892` (main) and `fa9d9b3` (004B.8 head) | `git show` on `origin/main` |
| S2 | **[Observed]** The readiness tool derives one working directory from the providers root: `workDirFor(root) = <parent of root>\work`, default `%LOCALAPPDATA%\Boardroom\work` | `src/readiness/isolation.ts` `workDirFor` |
| S3 | **[Observed]** The parent-folder scan is presence-only (`lstat`), 14 names, up to the file-system root; personal provider folders in the profile give `UNCERTAIN`; anything else found gives `CONTAMINATED` | `src/readiness/isolation.ts` `scanDirectory`, `inspectWorkingDirectory` |
| S4 | **[Observed]** Links are detected through Node's `lstat().isSymbolicLink()`. On Windows Node reports symbolic links and junctions this way (confirmed natively by R22 in run 2). Other reparse-point types are **not** detected by this check | `src/readiness/homes.ts` `linkInAncestors`; run 2 evidence W-R6 |
| S5 | **[Observed]** `--init` plans the work directory as one of its 12 proposed changes; `--init --apply` is not authorized | `src/readiness/homes.ts` `planInitialization`; run 2 W-R12 |
| S6 | **[Observed]** The harness creates a per-attempt directory with `fs.mkdtempSync(path.join(ctx.workRoot, 'attempt-'))` after the reservation and before the `dispatch` journal entry. The name is random and unrelated to the attempt id; the directory is not journaled, not scanned, not verified empty and never removed | `src/m0/spawn-attempt.ts` lines 504–505 |
| S7 | **[Observed]** On Windows the launcher calls `CreateProcessW` with a null current directory, so the provider inherits the launcher's working directory, which Node sets to the attempt directory | `native/win-job-launcher/launcher.c` line 562 |
| S8 | **[Observed]** The launcher resumes the provider immediately after writing `ready`; Boardroom has no step between "provider exists, suspended" and "provider runs" | `native/win-job-launcher/PROTOCOL.md` |
| S9 | **[Observed]** The journal is append-only JSON lines with fsync; events `run`, `reserve`, `dispatch`, `spawn`, `identity`, `containment`, `desc`, `close`, `accept`, `pause`, `unresolved`, `resolved`, `acknowledged`, `interrupted`, `torn`, `integrity-ack`. It holds no prompts, arguments or replies | `src/m0/attempt-registry.ts` |
| S10 | **[Observed]** The readiness tool already runs one Windows PowerShell 5.1 process from its absolute system path, `-NoProfile`, module-qualified cmdlets, inputs passed as JSON in one variable, for signature, version and system metadata | `src/readiness/metadata-probe.ts` |
| S11 | **[Observed, native]** On Eric's PC the default working directory is `CONTAMINATED` by `%USERPROFILE%\CLAUDE.md` and the profile holds `.claude`, `.codex`, `.cursor` (runs 1 and 2). Accepted as protective behaviour (F-B5-1) | Run 1 and run 2 evidence |
| S12 | **[Observed]** The `UNCERTAIN` next action still suggests `--root`; R23 line 75 asserts the "or another root" text of the missing-prerequisite item | `src/readiness/assess.ts` lines 142, 164; `test/readiness/r23-isolation-readiness.test.ts` line 75 |
| S13 | **[Observed]** Spec rule 3: "Use an isolated empty working directory … If isolation cannot be demonstrated, block live use. Never run from a checkout of any other project." | `Boardroom-v0.3.md` line 48 |

---

## 3. Configuration contract (A)

### 3.1 The setting

| Property | Value |
|---|---|
| Name | **work root** |
| Readiness tool | `--work-root <absolute path>` (new); `--root` unchanged |
| Application (M1 and later) | `runtime.workRoot` in Boardroom's own configuration file, which lives with Boardroom state under `%LOCALAPPDATA%\Boardroom` (location of that file decided in M1; not part of 005A) |
| Environment variable | **None.** A variable would invite a global environment change (restricted) and would be visible to every child process |
| Default | **None.** Absent means `NOT_CONFIGURED` |
| Contents | `boardroom-work-root.json` (marker), `attempts\` (attempt folders). Nothing else |

**[Recommendation]** The readiness tool and the application use the
same validation module, so a work root that the readiness tool accepts is
exactly one the harness accepts.

### 3.2 Precedence

1. `--work-root` on the command line (readiness tool, diagnostics).
2. `runtime.workRoot` in Boardroom's configuration file (application).
3. Nothing: `NOT_CONFIGURED`.

There is no fallback from a configured but invalid value to another
source: an invalid configured value is `INVALID`, and the tool stops
there (fail closed). The two sources are never merged.

### 3.3 Validation rules (all read-only)

The work root `W` is refused (`INVALID`) when any rule fails, and is
`UNCERTAIN` when a rule cannot be evaluated. Only `OK` is usable.

| # | Rule | Why |
|---|---|---|
| V1 | Absolute path; no `\\?\`, `\\.\` or UNC prefix; drive-letter form `X:\...` | Device and network paths bypass normal checks |
| V2 | No path segment that is empty, `.` or `..`, ends with a dot or space, contains `:` (other than the drive), wildcard characters, or a reserved device name (`CON`, `NUL`, `COM1`, ...) | Win32 normalization and alternate data streams |
| V3 | Length of `W` at most 100 characters **[Recommendation]**, so `W\attempts\a-<36-character UUID>\` stays under 150 characters and leaves room below the 260-character limit for files a provider writes | Many tools still fail above 260 characters; long-path support is a per-machine setting |
| V4 | The volume is a local **fixed** drive formatted **NTFS** (`DriveType = Fixed`, `DriveFormat = NTFS`) | Network, removable and RAM drives, FAT/exFAT (no permissions) and ReFS (128-bit file IDs, see C6) are refused |
| V5 | `W` is not inside, and does not contain: the user's profile, the `C:\Users` folder (all profiles and `Public`), `%LOCALAPPDATA%`, `%APPDATA%`, `%TEMP%`, the Boardroom repository, the providers root, any personal provider folder, `%windir%`, `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%ProgramData%` | Option B requirement; keeps the runtime apart from credentials and shared system folders |
| V6 | Canonical form: the nearest existing ancestor's real path (`fs.realpathSync.native`) equals its lexical path, compared case-insensitively | Catches 8.3 short names, `subst` drives and links that resolve elsewhere |
| V7 | Every existing ancestor up to the drive root, and `W` itself if it exists: directory, not a link, junction or any other reparse point (section 5.3) | Redirection |
| V8 | No ancestor contains a listed instruction or configuration name (the existing 14), including `.git`, and `W` is not inside a Git work tree | Contamination and repository rules (ADR-005 section 3) |
| V9 | At most one level is missing: `W` may be absent, but its parent must exist | A missing parent would be created with inherited permissions |
| V10 | If `W` exists: owner is the current user's SID; the access list is **private** (section 5.5); it contains only Boardroom's marker and `attempts\`; the marker is valid | Squatting, confidentiality, ownership |
| V11 | If `W` exists and is empty and unmarked: reported as `ADOPTABLE` only when V10's owner and access checks pass; adoption writes the marker and needs the same authorization as creation | Never adopt a folder Boardroom cannot prove is private |
| V12 | An unmarked, non-empty `W` is `FOREIGN` and never adopted; nothing inside is named or read | Existing ADR-005 rule 5, carried over |

### 3.4 Readiness tool reporting

**[Recommendation]**

- The report gains a **work root** section (path tokenized, status
  `NOT_CONFIGURED | ABSENT | ADOPTABLE | OK | INVALID | FOREIGN |
  UNCERTAIN`, owner verdict, access verdict, volume type, ancestor
  findings). Isolation is computed from the work root, not from the
  providers root.
- Without `--work-root`, the isolation item reads "Runtime work root
  not configured (Option B); providers will not reach the top readiness
  level". Isolation status `UNAVAILABLE`, stage 3 `INCOMPLETE`, missing
  prerequisite listed. This replaces the current legacy derivation.
- The `--init` preview stops planning `<parent of root>\work`. Creating
  the work root becomes its own, separately authorized action (section
  11, step 3), never a side effect of initializing the homes. The
  preview count on Eric's PC is expected to fall from 12 to 11 changes
  **[Assumption: the work directory is exactly one of the 12 steps;
  confirm from the plan output in the implementing assignment]**.

### 3.5 Backward compatibility

| Item | Effect |
|---|---|
| `--root` | **Unchanged meaning** (providers root) and validation. Only its side effect of deciding the working directory is removed |
| Existing reports and evidence (runs 1, 2) | Historical; unaffected. A new report schema version is needed because the work-root section is added and the working-directory section changes source |
| `READINESS_TOOL_VERSION`, `READINESS_ASSIGNMENT_ID` | Bumped by the implementing assignment (CLAUDE.md rule) |
| Eric's PC | Nothing exists to migrate: `--init --apply` was never run, so no `%LOCALAPPDATA%\Boardroom\work` exists (run 2, W-R14). No migration code is needed |
| Harness (`HarnessContext.workRoot`) | Keeps its name. Tests and diagnostics pass a temporary directory today; they keep doing so through a test-only hook that skips the Windows owner/access checks off-Windows (section 5.8) |
| W-R7, W-R11 expectations | Change from `CONTAMINATED` to `NOT_CONFIGURED` when `--work-root` is absent. Documented in the new acceptance matrix; the old rows stay as history |

### 3.6 TA-1 wording correction (proposed, not implemented)

**Where:** `src/readiness/assess.ts`, `nextActionsFor`, `UNCERTAIN`
branch (line 142) and `classifyProvider`, isolation item (line 164).

**Current next action (line 142):**
> … It can be resolved by a future, separately authorized, narrowly scoped isolation diagnostic (not part of this tool), or by choosing a root whose parent folders hold no personal provider folders (--root). Boardroom never moves or changes personal provider folders.

**Proposed:**
> … It can be resolved by a future, separately authorized, narrowly scoped isolation diagnostic (not part of this tool), or by a separately configured runtime work root outside the user profile (Option B, ADR-005 section 1a), which a separate, authorized assignment provides. Do not move the providers root (--root) for this: it holds the dedicated provider homes, which stay under %LOCALAPPDATA%. Boardroom never moves or changes personal provider folders.

**Current missing-prerequisite item (line 164):**
> Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or another root)

**Proposed:**
> Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a separate runtime work root, Option B)

**Regression coverage (TA-1):** update R23 line 75 to the new item text;
add an R23 subtest in the style of subtest 6 that builds an `UNCERTAIN`
fixture and asserts that no next action **recommends** `--root` as a
remedy (the only allowed occurrence is the explicit "Do not move the
providers root (--root)" warning), and that the text names the runtime
work root. Once `--work-root` exists (section 11, step 2) the text
changes again to "configure --work-root"; the regression assertion
stays.

**[Recommendation]** Ship TA-1 alone, first, because it is tiny and
already agreed (Grok Review 014).

---

## 4. Windows location analysis and decision matrix (B)

### 4.1 Documented default permissions

| Location | Documented default access list **[Documented, re-verify read-only on Eric's PC]** | Consequence for a folder a standard user creates there |
|---|---|---|
| `C:\` | Administrators: Full (this folder, subfolders, files); SYSTEM: Full (same); Users: Read and execute (same); Authenticated Users: Modify, **subfolders and files only** (inherit-only); Authenticated Users: Create folders / append data, **this folder only** | Standard users **can** create a top-level folder without elevation. The new folder's owner is its creator. It **inherits** Users: Read and execute and Authenticated Users: Modify, so **every other signed-in local account can read, create, change, rename and delete** inside it, and can rename or delete the folder itself (Modify includes Delete) |
| `%ProgramData%` (`C:\ProgramData`) | SYSTEM and Administrators: Full; CREATOR OWNER: Full (subfolders and files, inherit-only); Users: Read and execute; Users: Write data / Append data / Write extended attributes (this folder and subfolders) | Creator gets Full through CREATOR OWNER, but **all users can read**, and Users keep the right to **create files and folders in subfolders**. Shared by design |
| `%LOCALAPPDATA%` | Inherits the profile: the user, SYSTEM and Administrators, Full | Private, but **inside the profile** (rejected for working directories by Option B) |
| A secondary NTFS volume (`D:\`) | Depends on how the volume was formatted and by which tool; commonly similar to `C:\` (Authenticated Users Modify) but not guaranteed. FAT and exFAT have no permissions at all | Unknown until observed |

**[Documented]** The creator of a folder is its owner, and an owner can
always read and change the folder's permissions (implicit `READ_CONTROL`
and `WRITE_DAC`) without elevation, unless an `OWNER RIGHTS` entry says
otherwise. This is why a standard user can make their own new folder
private without administrator rights. **[Evidence needed]** on Eric's
PC: that this holds there (no `OWNER RIGHTS` entry, no policy that
removes "create folders" on `C:\`).

**[Documented]** .NET Framework 4.x (which Windows PowerShell 5.1 uses)
provides `[System.IO.Directory]::CreateDirectory(path, DirectorySecurity)`,
which creates the folder with the given security descriptor in one call
(`CreateDirectoryW` with security attributes). There is then no moment
when the folder exists with inherited permissions. Node.js `fs.mkdir`
cannot set a security descriptor.

### 4.2 Candidate matrix

Legend: ✔ meets, ✖ fails, ◐ only with conditions, ? unknown until observed.

| # | Candidate | Outside profile and repositories | Standard-user creation, no elevation | Owner | Inherited permissions | Other local users: read / write / delete | Ancestor contamination exposure | Verdict |
|---|---|---|---|---|---|---|---|---|
| L1 | `%LOCALAPPDATA%\Boardroom\work` (today's default) | ✖ inside profile | ✔ | User | Private | ✖ / ✖ / ✖ (none) | **Observed `CONTAMINATED`** on Eric's PC (S11) | **Rejected** (Option A) |
| L2 | `C:\<Name>` with default inherited permissions | ✔ | ✔ [Documented] | User | Users RX, Authenticated Users M | ✔ / ✔ / ✔ (all allowed) [Inference from documented defaults] | Only `C:\` itself | **Refused by validation** (not private) |
| L3 | `C:\<Name>` **created by Boardroom with a private security descriptor at creation** | ✔ | ✔ [Documented; evidence needed] | User | None (protected) | ✖ / ✖ / ✖ for non-administrators | Only `C:\` itself | **Recommended** |
| L4 | `C:\<Name>` created by Eric, made private by Eric by hand (`icacls`) | ✔ | ✔ | User | None after hardening | ✖ for non-administrators **after** hardening; exposed between creation and hardening | Only `C:\` itself | **Acceptable fallback**; manual and error-prone |
| L5 | `%ProgramData%\Boardroom\work` | ✔ (but shared system folder) | ✔ | User | Users RX; Users can create in subfolders | ✔ / ◐ / ◐ | `C:\ProgramData`, `C:\` | **Rejected**: shared by design; needs the same hardening as L3 with no benefit (004B.5 D4) |
| L6 | `C:\Users\Public\...` | ✖ inside `C:\Users`; shared | ✔ | User | Broad | ✔ / ✔ / ✔ | `C:\Users\Public`, `C:\Users` | **Rejected** |
| L7 | `D:\<Name>` (second fixed NTFS volume, if present) | ✔ | ? | User | ? | ? | `D:\` only | **Alternative** if it exists and Eric prefers it; same rules as L3 |
| L8 | Network share, removable drive, RAM disk, mounted VHD, `subst` drive | ✔ | varies | varies | varies | varies | varies | **Rejected** by V1, V4, V6 |
| L9 | Dev Drive (ReFS) | ✔ | ✖ creating one needs administrator rights | — | — | — | — | **Rejected for now** (V4: ReFS) |
| L10 | Dedicated Windows account for Boardroom (004B.5 D2) | ✔ separate profile | ✖ creating the account needs administrator rights | Separate account | Private | ✖ | Separate profile has no personal files | **Future hardening option**; strongest isolation, heaviest change |
| L11 | `%TEMP%` | ✖ inside profile | ✔ | User | Private | ✖ | Profile ancestors (S11) | **Rejected** |

### 4.3 Recommended location strategy

**[Recommendation]**

1. **Eric chooses the folder**; Boardroom never picks a location outside
   the profile by itself. The expected choice is L3: a new top-level
   folder on the system drive. Its name is Eric's decision (E-1).
2. Boardroom creates it **only when Eric runs an explicitly authorized
   creation command**, in one operation with a **protected security
   descriptor**: owner = Eric's account; inheritance disabled; Full
   control for Eric's account, SYSTEM and Administrators; no other
   entries. Its children (`attempts\` and every attempt folder) inherit
   exactly that. Setting this descriptor is a Windows permission
   setting on Boardroom's own new folder and **needs Eric's explicit
   authorization** (E-2). No existing folder's permissions are ever
   changed.
3. If Eric prefers to create and harden the folder himself (L4),
   Boardroom treats it the same: it must pass every validation rule
   before use. Boardroom never repairs permissions.
4. A second fixed NTFS volume (L7) is equally acceptable if Eric has one
   and prefers it.
5. Justification: L3 is the only candidate that is outside the profile
   **and** private **and** needs no elevation **and** has no window of
   exposure. L1 and L11 are inside the profile; L2, L5 and L6 are shared;
   L4 has an exposure window and relies on manual steps; L9 and L10 need
   administrator rights.

**Why include Administrators:** on a standard Windows install, an
administrator can take ownership of any folder anyway, so excluding
Administrators gives no real protection and would stop Eric from
removing the folder with elevated tools if Boardroom's state were ever
lost. Excluding them is offered as an option (E-3).

**Threat model (stated so reviewers can challenge it):** protects
against (a) other standard local accounts reading or planting files,
(b) a squatter pre-creating the folder, (c) accidental contamination by
instruction files. It does **not** protect against processes running as
Eric's own account or as an administrator: they can do anything Eric
can. That is the same boundary as `%LOCALAPPDATA%` today.

---

## 5. Isolation and validation (C)

### 5.1 Canonical path validation

**[Recommendation]**

- Lexical checks V1 to V3 on the configured text before any file-system
  call.
- Resolve the nearest existing ancestor with `fs.realpathSync.native`
  and require equality with the lexical path (case-insensitive on
  Windows). A difference means a short name, a `subst` drive, a link or a
  junction, and is refused.
- Every later comparison (inside or outside of the profile, repository,
  providers root) uses the canonical, case-folded form.
- **[Documented, re-verify]** `realpathSync.native` uses
  `GetFinalPathNameByHandleW` on Windows, which also normalizes the
  drive letter's volume; a `subst` or mapped drive resolves to another
  root and therefore fails the equality.

### 5.2 Ancestor inspection through the filesystem root

- Reuse `scanDirectory` unchanged for names (presence only), for every
  existing ancestor of the attempt folder: `a-<id>`'s parent
  `attempts\`, the work root, and every folder above it to the drive
  root. Boardroom's own two entries (`boardroom-work-root.json`,
  `attempts`) are not in the list, so they never count as contamination.
- Personal-home classification does not apply outside the profile:
  any listed name found above the work root is `CONTAMINATED`.
- An ancestor that cannot be inspected is `UNCERTAIN` (never clean).

### 5.3 Junctions, symbolic links and other reparse points

- **[Observed]** `lstat().isSymbolicLink()` detects symbolic links and
  junctions on Windows (R22, native).
- **[Documented, re-verify]** Node on Windows reports a reparse point as
  a link only for some tags (symbolic links, mount points/junctions and
  app execution aliases). Other reparse points, for example cloud-file
  placeholders (OneDrive), deduplication or WCI, look like ordinary
  folders or files to `lstat`.
- **[Recommendation]** Add the `ReparsePoint` attribute of every existing
  ancestor and of the work root to the read-only PowerShell probe
  (`(Get-Item -LiteralPath $p -Force).Attributes`), and refuse any
  folder with that attribute, whatever its tag. Node's link check stays
  as a second, independent check. Inside an attempt folder, reparse
  points created by a provider are handled by cleanup (section 6.6),
  never followed.

### 5.4 Git repositories and worktrees

- `.git` as a folder **or a file** (worktrees and submodules use a
  `.git` file) in any ancestor is `CONTAMINATED`. The existing scan
  already matches both, because it is presence-only.
- The repository-containment checks (`isWithin` both ways) also apply to
  the providers root and the Boardroom repository.
- **[Observed]** The M0A child environment is an allowlist
  (`src/m0/child-env.ts`), so `GIT_DIR` and `GIT_WORK_TREE` do not reach
  a provider. The implementing assignment adds a test that confirms both
  names are excluded.

### 5.5 Owner and access checks ("private")

**[Recommendation]** Read with the existing PowerShell probe pattern
(S10), one process per check batch:
`Get-Acl -LiteralPath`, owner as a SID
(`GetOwner([System.Security.Principal.SecurityIdentifier])`), access
rules as SIDs (`GetAccessRules($true, $true, [SecurityIdentifier])`),
`AreAccessRulesProtected`, and the current user's SID
(`[System.Security.Principal.WindowsIdentity]::GetCurrent().User`).
Only SIDs and numeric rights cross back to Node; no account names, so
reports need no further sanitizing of names (SIDs are still tokenized
in reports).

A folder is **private** when all of these hold:

| # | Condition |
|---|---|
| P1 | Owner SID equals the current user's SID |
| P2 | Inheritance is disabled (`AreAccessRulesProtected = true`) |
| P3 | Every *Allow* entry names the current user, `S-1-5-18` (SYSTEM) or `S-1-5-32-544` (Administrators), and nothing else |
| P4 | `CREATOR OWNER`, `OWNER RIGHTS`, `Everyone`, `Users`, `Authenticated Users`, `INTERACTIVE` and any SID that cannot be classified fail P3 |
| P5 | *Deny* entries are ignored for the verdict (they can only reduce access) |

This is deliberately conservative: it judges the access list, not the
computed effective access of each account, and fails if **any** other
principal is granted **any** right. It needs no Windows authorization
API and no new native binary. **[Assumption]** Ignoring group
membership is safe because no group except Administrators and SYSTEM is
allowed at all.

The same check is applied, read-only, to `%LOCALAPPDATA%\Boardroom\providers`
and each home ("subject to access verification"); those inherit the
profile and are expected to show the user, SYSTEM and Administrators
with inheritance **enabled**, so for homes P2 is not required **[Recommendation]**.

### 5.6 Provider instruction and configuration files

- The 14 names (ADR-005 section 3) in every ancestor; the attempt
  folder itself must be empty.
- The dedicated homes keep switching off loaders (templates,
  `--ignore-user-config`, `--ignore-rules`). Directory design does not
  change templates.
- **[Documented limit]** Presence checks cannot prove a provider loads
  nothing else (cloud-synced skills, managed settings, unknown loaders).
  Unchanged from ADR-005; reported every time.

### 5.7 Missing, inaccessible and uncertain paths

| Situation | Result |
|---|---|
| Work root not configured | `NOT_CONFIGURED` (missing prerequisite) |
| Work root absent, parent valid | `ABSENT` (creatable, if authorized) |
| Parent missing | `INVALID` (V9) |
| Any `lstat`, `Get-Acl` or attribute read fails | `UNCERTAIN`; launch refused |
| Probe unavailable (not Windows, PowerShell missing, timeout) | Owner and access `UNCERTAIN`; launch refused on Windows |
| Unknown SID or unparseable probe output | `UNCERTAIN` |

`UNCERTAIN` never becomes clean, and never permits a launch.

### 5.8 Directory replacement between validation and execution

- **[Observed]** Node has no way to keep a folder open so that it cannot
  be renamed while Boardroom checks it and then starts the launcher.
- **[Recommendation]** Three layers, in order of strength:
  1. **Prevention by permissions.** With a private work root, no other
     standard account can rename, delete or create anything in the
     chain below the drive root, so the only actors who could swap a
     folder are Eric's own processes and administrators, which are
     outside the threat model (section 4.3).
  2. **Identity binding.** Record the attempt folder's volume serial and
     64-bit file ID (`fs.lstatSync(p, { bigint: true })`, `dev` and
     `ino`) at creation, re-check them in the pre-launch check, and
     again after the attempt ends, together with the work root's and
     `attempts\`'s identities. Any change makes working-directory
     integrity `failed`.
  3. **Minimal gap.** The final revalidation runs synchronously
     immediately before the `dispatch` journal entry and the spawn call,
     with no `await` between them.
- **[Documented, re-verify]** Windows keeps a handle to each process's
  current directory, and that handle does not allow the folder to be
  deleted or renamed while the process lives. So once the launcher has
  started, the attempt folder itself cannot be swapped. **[Evidence
  needed]** native test RW-W09.
- **Not proposed now:** a launcher protocol step "verify, then resume"
  (S8) would let Boardroom check the folder while the provider is
  suspended. That changes ADR-006's launcher, its pinned hash and its
  evidence; the permission layer makes it unnecessary. Listed as a
  future hardening option.

### 5.9 Separation between work roots and providers root

Neither may contain the other (V5), they must not be the same folder,
and the work root must not lie inside any home. The launch environment
sets each home variable to its dedicated home, never to a path inside
the work root. A check in the pre-launch validation compares the
canonical providers root with the canonical work root on every launch.

### 5.10 Revalidation immediately before every launch

Every attempt runs the **full** check list, not a cached result:
lexical and canonical path, volume, ancestors (names, links, reparse
attribute), owner and access of the work root, `attempts\` and the
attempt folder, marker, identities, emptiness. **[Assumption]** The
PowerShell probe adds roughly 0.5 to 2 seconds per launch; acceptable at
six attempts per Council run. **[Evidence needed]** timing on Eric's PC
(RW-W12).

### 5.11 What working-directory isolation can and cannot guarantee

| Can guarantee (within the threat model) | Cannot guarantee |
|---|---|
| The provider starts in an empty folder that Boardroom created for this attempt only | That the provider does not read files elsewhere through its own tools (file-system access policy is a provider setting, verified in M0B) |
| No listed instruction or configuration name exists in that folder or any folder above it at launch | That the provider has no other loader (cloud-synced skills, managed settings, unknown names) |
| The folder is not a link or reparse point, not in a repository, not in the profile | That the provider does not reuse context stored in its home (transcripts, memory, resume) |
| Other standard accounts cannot read, plant or swap files there | Protection from Eric's own processes or administrators |
| The folder is never reused, and its removal cannot touch anything else | That content written by the provider during the attempt is unrecoverable after deletion (see 7.4) |

---

## 6. Attempt lifecycle and failure handling (D)

### 6.1 Layout and naming

```
<work root>\
  boardroom-work-root.json        marker: schema, version, rootId (UUID), createdBy, note
  attempts\
    a-<attemptId>\                one per attempt; attemptId = the registry's UUID
```

The marker sits two levels above every attempt folder. It is not an
instruction name and holds no prompt or path.

### 6.2 Journal additions (append-only, existing file)

| Entry | Written when | Fields |
|---|---|---|
| `workdir-intent` | After `reserve`, before `mkdir` | `attemptId`, `name` |
| `workdir` | Right after a successful exclusive `mkdir` and `lstat` | `attemptId`, `dev`, `ino` (decimal strings), `rootDev`, `rootIno` |
| `workdir-verified` | After the pre-launch validation passes | `attemptId`, `checks` (count), `sha256Prefix` of the check summary |
| `workdir-integrity` | After the attempt closes | `attemptId`, `verdict` (`verified` / `failed` / `unknown`), `reason` code |
| `workdir-removed` | After cleanup finished | `attemptId`, `entriesRemoved` (count) |
| `workdir-quarantined` | Cleanup stopped on an anomaly | `attemptId`, `reason` code |

No file names from inside an attempt folder, no prompt, no path beyond
the attempt's own name. The replay validator (F-004) learns these
shapes; a journal without them (older journals) is still valid.

### 6.3 Sequence (inside `runAttempt`)

Steps 1 to 4b are unchanged. New or changed steps are in bold.

| # | Step | Failure → result | Budget |
|---|---|---|---|
| 4c | **Validate the work root** (configuration, V1 to V12, private) | `blocked_isolation` (new outcome), nothing reserved | Not consumed (nothing reserved; same as other pre-reservation refusals) |
| 5 | Reserve (journaled) | Existing outcomes | Consumed from here on |
| 5a | **Journal `workdir-intent`; `mkdir attempts\a-<id>` non-recursive (fails if it exists)** | `EEXIST` or any error → close as `unsupported`, reason `workdir-create-failed`; never retried | Consumed |
| 5b | **`lstat` (bigint), journal `workdir`; verify parent identity equals `attempts\`; verify 0 entries** | Close `unsupported`, `workdir-not-empty` / `workdir-identity` | Consumed |
| 5c | **Full revalidation (5.10)**, journal `workdir-verified` | Close `unsupported`, `workdir-isolation-failed` | Consumed |
| 6 | `dispatch` journaled, spawn with `cwd` = attempt folder (unchanged launch path, ADR-006) | Existing | Consumed |
| 7 | Attempt runs; containment as today | Existing | — |
| 8 | **After close: identity re-check of the attempt folder, `attempts\` and the work root**; journal `workdir-integrity` | Mismatch → `failed`; read error → `unknown` | — |
| 9 | **Cleanup (6.6)** only when the attempt has no unresolved processes | Quarantine on anomaly | — |

Steps 5a to 5c run before `dispatch`, so a failure there is provably
"never dispatched" in recovery (existing F-003 logic).

**[Recommendation]** `blocked_isolation` is a new `Outcome`, alongside
`blocked_billing`, because it is a pre-launch policy refusal. Adding an
outcome touches `src/m0/types.ts`, `output-parse.ts` consumers and
tests; the implementing assignment lists the exact changes.

### 6.4 Outcomes by situation

| Situation | What happens | Reply eligible (M1) |
|---|---|---|
| Success | Exit observed, containment verified, `workdir-integrity verified`; cleanup | Yes, if every other integrity condition holds |
| Timeout / Stop | Existing job termination; integrity check; cleanup after containment confirms the job is empty | No (cancelled / timed out) |
| Unexpected provider exit | As today; integrity check; cleanup | Per outcome; only if integrity `verified` |
| Containment unresolved (survivors, unknown) | Registry blocks launches (existing). **No cleanup** while a process may still use the folder; folder stays, journal marks it pending | No |
| Integrity `failed` or `unknown` | Reply withheld from shared history and downstream context; attempt counted; nothing retried | **No** |
| Boardroom crash before `workdir` | Recovery: `never-dispatched`; folder may or may not exist. If it exists **and** its identity cannot be bound to the journal, it is not deleted automatically (6.7) | — |
| Boardroom crash after spawn | Existing interruption handling (`launch-unaccounted`, `identity-unrecorded`, `running`) blocks launches; folder kept until the operator resolves the attempt; then cleanup | No |

### 6.5 M1 eligibility rule (preserved and extended)

A provider reply becomes eligible for shared discussion or downstream
agent context only when **all** hold: containment integrity confirmed
(existing accepted requirement), `workdir-integrity = verified`, the
attempt is the live reservation, and the output passed the existing
checks. The attempt is counted against the budget whatever happens.

### 6.6 Cleanup: proving ownership before removing anything

A folder `F` is removed only if **every** proof holds, checked in this
order, read-only, immediately before removal:

1. `F` is a **direct child** of the validated `attempts\` folder of the
   validated, marked work root (canonical comparison).
2. Its name matches `a-<UUID>` exactly.
3. The journal has a `workdir` entry for that UUID and no
   `workdir-removed` entry.
4. `F`'s current `dev`/`ino` equal the journaled values, and `attempts\`
   and the work root still have their recorded identities.
5. `F` is not a link or reparse point.
6. The attempt is closed or resolved in the registry, with no
   unresolved process.

Then the walk:

- Depth-first, `lstat` every entry before acting on it.
- A link, junction or any reparse point inside `F` is **removed as an
  entry** (the link itself), never followed. On Windows a directory
  junction is removed with `rmdir`, a file link with `unlink`.
  **[Evidence needed]** RW-W14 shows neither touches the target.
- Before each removal, re-check that the entry's parent identity is the
  one the walk descended into.
- Bounds: at most 10,000 entries and depth 32 **[Recommendation]**;
  beyond that, stop and quarantine.
- A read-only file attribute is cleared only on an entry inside `F`
  (Boardroom's own folder) before deleting it.
- First anomaly (identity change, access denied, file in use, bound
  exceeded) **stops the walk**; journal `workdir-quarantined` with a
  reason code; nothing is forced. `fs.rm` with `recursive` is not used.

### 6.7 Stale directories, crash and restart

At start-up, after journal replay (one foreground pass, no background
activity):

| Found under `attempts\` | Action |
|---|---|
| `a-<id>` with `workdir`, no `workdir-removed`, attempt closed or resolved | Stale: run cleanup (6.6) once |
| `a-<id>` with an unresolved attempt | Keep; already blocks launches through the registry |
| `a-<id>` with `workdir-intent` but no `workdir` (crash between) | Identity not bound: **quarantine**, report, do not delete; operator decides |
| Any entry not in the journal, or not matching `a-<UUID>` | `FOREIGN` entry: never touched, reported; **blocks new launches** until the operator acknowledges it, because the work root is supposed to be private and Boardroom-only |
| Quarantined folders | Reported with count and reasons; do not block launches by themselves (E-6) |

Cleanup is retried only when the operator asks (explicit command) or at
the next start-up pass. There is no timer and no retry loop. A folder
name is never reused: names come from fresh UUIDs and `mkdir` is
exclusive.

### 6.8 Rollback

- Removing the whole work root is a manual step for Eric, after
  Boardroom is closed and no attempt is unresolved; documented in
  `docs/readiness/rollback.md` by the implementing assignment.
- Boardroom never deletes the work root itself or the marker.
- Abandoning Option B later needs no change in the homes.

---

## 7. Confidentiality, security and privacy (E)

### 7.1 Runtime artifacts

| Where | What may exist | Retention [Recommendation] |
|---|---|---|
| Attempt folder | Whatever the provider writes into its working directory (tool output, scratch files, possibly copies of prompt material) | Removed right after the attempt closes and its integrity is decided (E-5). Quarantined folders stay until resolved |
| Journal | Ids, states, PIDs, start tokens, file IDs, counts, reason codes | Kept (audit trail), as today |
| Work-root marker | Schema, version, random root id, fixed text | Kept |
| Readiness and diagnostic reports | Tokenized paths, statuses, SID-free verdicts, 16-hex prefixes | Written to `diagnostics-output/`, reviewed by Eric before sharing |
| Provider homes (`%LOCALAPPDATA%\Boardroom\providers\*`) | Sign-in material, settings, and **provider-managed session data**: for example transcripts and history files **[Documented, re-verify per provider version: Claude Code keeps per-project session transcripts under its config folder; Codex keeps session rollouts and history under `CODEX_HOME`; Grok to be established]** | Not controlled by Boardroom; Boardroom never deletes inside homes (ADR-005 rule 5) |

### 7.2 Redaction

Reports and logs never contain prompt text, reply text, file names from
inside an attempt folder, account names or full paths (tokenized). SIDs
are reduced to "current user", "SYSTEM", "Administrators" or "other
(n)". Existing scanner rules apply (no 64-hex values, no runs of 40+
base64 characters).

### 7.3 Cleanup failures and recovery

A cleanup failure leaves provider-written content on disk. Mitigations:
the folder is private (only Eric, SYSTEM, Administrators can read it);
the failure is journaled and shown; the operator can retry or remove it
by hand. It is a residue risk, not an isolation risk to later attempts,
which use new sibling folders.

### 7.4 Residual copies outside Boardroom's control

**[Documented, re-verify]** Deleted files may persist in Volume Shadow
Copies or System Restore points, in backup software, in antivirus
quarantine or sample submission (Microsoft Defender automatic sample
submission concerns executables and similar files, and is a Windows
setting), and in the Windows Search index only if the folder is in the
index scope (by default it is not). Boardroom does not change these
settings; they are listed so Eric can decide.

### 7.5 Persistent provider homes and cross-attempt context

**This is the main limit of the design.**

- The working directory changes every attempt; the **home does not**.
  Every attempt of every channel shares one home per provider.
- A provider that stores session data in its home can, in principle,
  make earlier conversations available later (resume, history search,
  memory features). Fresh working directories reduce this for features
  keyed by working-directory path (each attempt is a new "project"), but
  do not remove it.
- Therefore **working-directory isolation alone does not provide session
  isolation**, and it does not by itself meet the requirement "no
  cross-channel context leakage".
- **[Recommendation]** M0B must verify, per provider, with authorized
  commands: no automatic resume of earlier sessions; no memory or
  history injected into a new invocation; available switches that
  disable session persistence for scripted runs **[Documented, re-verify:
  Claude Code and Codex document options for non-persistent scripted
  sessions]** and whether the installed versions honour them. Until
  then, isolation status stays "offline presence checks only".
- **[Recommendation]** Keep "Boardroom never deletes inside a home". If
  provider session data must be purged, that is a separate decision
  (E-9) with its own design.

---

## 8. Acceptance matrix (F)

"Linux" rows run in the cloud with synthetic fixtures and injected
probe results. "Windows" rows need **Eric's native Windows PC** and are
marked **[Eric]**. "Read-only" rows can run before any authorization to
create anything; "Authorized" rows need the creation authorization (E-2).

### 8.1 Offline simulated tests (Linux)

| # | Area | Check | Pass condition |
|---|---|---|---|
| RW-L01 | Configuration | `--work-root` absent | Work root `NOT_CONFIGURED`; isolation `UNAVAILABLE`; missing prerequisite listed; no provider reaches the top level |
| RW-L02 | Configuration | `--work-root` relative, UNC, `\\?\`, ADS, reserved name, `..`, trailing dot or space, too long | `INVALID`, specific reason each |
| RW-L03 | Configuration | `--root` and `--work-root` together; `--root` alone | `--root` sets only the providers root; the work root comes only from `--work-root`; existing `--root` tests unchanged |
| RW-L04 | Configuration | Work root inside or containing profile, `C:\Users`, `%LOCALAPPDATA%`, repository, providers root, home, personal provider folder (Windows paths simulated) | `INVALID` each |
| RW-L05 | Canonical path | Real path differs from lexical path (simulated short name, link) | `INVALID` |
| RW-L06 | Ancestor contamination | Each of the 14 names placed in an ancestor of the fixture work root (confined fixture, R24 pattern) | `CONTAMINATED`; outside-profile names never classified `personal-home` |
| RW-L07 | Git | `.git` folder and `.git` file in an ancestor | `CONTAMINATED` |
| RW-L08 | Links | Symbolic link as work root, as `attempts\`, as an ancestor | `INVALID` |
| RW-L09 | Reparse points | Injected probe result with `ReparsePoint` on an ancestor that `lstat` reports as a plain folder | `INVALID` |
| RW-L10 | Ownership and access | Injected probe results: owner other; inheritance on; extra Allow for Users, Authenticated Users, Everyone, CREATOR OWNER, unknown SID; only Deny extras; exact private list | Only the exact private list (and the Deny-only variant) is private; every other case not private; malformed output `UNCERTAIN` |
| RW-L11 | Missing / inaccessible | Parent missing; `lstat` error; probe timeout | `INVALID`, `UNCERTAIN`, `UNCERTAIN` |
| RW-L12 | Marker | Missing, malformed, other schema, unknown field; `FOREIGN` non-empty unmarked root | Strict, as homes marker; `FOREIGN` never adopted |
| RW-L13 | Lifecycle | Successful fake attempt | Journal has `workdir-intent`, `workdir`, `workdir-verified`, `workdir-integrity verified`, `workdir-removed`, in order before/after `dispatch` as specified; folder gone |
| RW-L14 | Uniqueness | Pre-created `a-<id>` (forced id collision through a test hook) | `EEXIST` → `unsupported`, budget consumed, no retry, existing folder untouched |
| RW-L15 | Concurrency | Two attempts started concurrently in the same run and in two runs | Distinct folders; exclusive creation; no shared folder |
| RW-L16 | Replacement | Test hook swaps the attempt folder between creation and pre-launch check; and after launch | Launch refused (`workdir-identity`); post-attempt swap gives integrity `failed`, reply withheld |
| RW-L17 | Empty check | File placed in the attempt folder before pre-launch check | `workdir-not-empty`, no launch |
| RW-L18 | Timeout / Stop / unexpected exit | Fake provider scenarios | Integrity checked, cleanup after containment, correct outcomes |
| RW-L19 | Crash points | Crash host faults before `workdir-intent`, between intent and `workdir`, after `workdir`, after `dispatch`, after spawn | Recovery classifies each per 6.7; no automatic deletion when identity is unbound |
| RW-L20 | Stale directories | Leftover `a-<id>` folders of closed attempts at start-up | Removed once; journal entries; no reuse |
| RW-L21 | Cleanup safety | Attempt folder containing a symbolic link to a sentinel folder outside the work root | Link removed; sentinel and its content intact |
| RW-L22 | Cleanup safety | Identity mismatch, foreign name, missing journal entry, unresolved attempt | No deletion; quarantine or `FOREIGN` as specified |
| RW-L23 | Cleanup bounds | More than the entry or depth bound | Stops, quarantined |
| RW-L24 | M1 rule | Integrity `failed` or `unknown` | Result marked ineligible; attempt counted |
| RW-L25 | Journal compatibility | Replay of a pre-005 journal; journal with torn final `workdir*` entry | Valid; existing F-004 behaviour |
| RW-L26 | TA-1 | `UNCERTAIN` fixture | Next action does not recommend `--root`; names the runtime work root; R23 item text updated |
| RW-L27 | Environment | `GIT_DIR`, `GIT_WORK_TREE` in parent environment | Absent from the child environment |
| RW-L28 | Regression | `npm run test:all`, `npm run typecheck` | Existing M0A and readiness suites pass unchanged except the documented expectation changes |

### 8.2 Native Windows verification [Eric]

| # | Area | Check | Mode | Pass condition |
|---|---|---|---|---|
| RW-W01 | Baseline | Section 9 read-only steps | Read-only | Output supplied; documented defaults confirmed or differences recorded |
| RW-W02 | Configuration | Readiness with no `--work-root` | Read-only | `NOT_CONFIGURED`; profile `CLAUDE.md` no longer drives the verdict |
| RW-W03 | Configuration | Readiness with `--work-root` set to an absent folder under `C:\` | Read-only | `ABSENT`; ancestors scanned; `C:\` access shown as evidence |
| RW-W04 | Ownership / access | Creation of the work root with the private descriptor | **Authorized** | Created; owner = Eric's SID; protected; exactly user, SYSTEM, Administrators; verified by the tool and by `Get-Acl` |
| RW-W05 | Inheritance | `attempts\` and a test attempt folder | Authorized | Inherit the private list exactly |
| RW-W06 | Other users | Effective access for another local standard account (only if one exists; otherwise recorded as not testable) | Read-only (`Get-Acl` review) | No entry grants that account anything |
| RW-W07 | Not private | Readiness against a folder with default inherited permissions (one Eric already has, or skipped) | Read-only | Refused as not private |
| RW-W08 | Junction refusal | Junction as work root and as ancestor (native, R22 pattern) | Test suite | `INVALID` |
| RW-W09 | Replacement | Rename or delete of the attempt folder while a fake provider runs in it | Test suite | Refused by Windows (sharing violation); integrity unaffected |
| RW-W10 | Reparse attribute | Probe reports `ReparsePoint` for a junction and is clean for a plain folder | Test suite | As stated |
| RW-W11 | Fake attempts | Fake-provider attempts through the containment launcher with the new working directory | Test suite | Containment verdict still ACCEPTED 21/21; attempt folders created, verified, removed |
| RW-W12 | Timing | Pre-launch revalidation duration | Test suite | Recorded; under 3 seconds **[Recommendation]** |
| RW-W13 | Stale / interrupted | Crash host on Windows: stale folders after a crash; recovery pass | Test suite | As RW-L19, RW-L20 |
| RW-W14 | Cleanup safety | Junction and file symbolic link (where permitted) inside an attempt folder pointing to a sentinel | Test suite | Link removed; sentinel intact |
| RW-W15 | Locked file | File held open by a still-running fake process at cleanup time | Test suite | Not possible after containment confirms an empty job; if forced through a hook: quarantined, no force |
| RW-W16 | Sanitization | Reports and logs | Review | No user name, no SID of Eric, no full path, no 64-hex value |
| RW-W17 | Compatibility | `npm run test:all`, `npm run verify:windows` | Test suite | Same results as run 2 and run 4 apart from documented changes |

### 8.3 Existing evidence that is **not** repeated, and why some is

| Existing evidence | Re-run? | Reason |
|---|---|---|
| M0A containment run 4 (21/21) | **Yes, as RW-W11/W17** | The launch path's working directory and pre-launch steps change in `spawn-attempt.ts`; the launcher binary does not change |
| Readiness run 2 W-R1 to W-R15 | **Partly** | W-R7 and W-R11 expectations change (work root); the rest is re-run only as part of `test:all` because the tool version changes |
| R22 native junction tests | Not separately | Still part of the readiness suite; RW-W08 adds the work-root cases |
| Discovery, signatures, identity | No | Unchanged code |

---

## 9. Read-only PowerShell 5.1 verification steps (proposed, not run)

For later review. **Do not run these until a reviewed assignment asks
for them.** Every command only reads. None creates, changes, renames or
deletes anything, and none runs a provider. Open "Windows PowerShell"
normally (not as administrator). Before sharing the output, replace your
user name and your own SID (the `S-1-5-21-...` value) with
`<user>` / `<user-sid>`.

```powershell
# 1. PowerShell and Windows version (read-only)
$PSVersionTable.PSVersion.ToString()
[System.Environment]::OSVersion.Version.ToString()

# 2. Drives: type and file system (read-only; no CIM needed)
[System.IO.DriveInfo]::GetDrives() | Select-Object Name, DriveType, DriveFormat, IsReady | Format-Table -AutoSize

# 3. Permissions of C:\ as SIDs (read-only)
$acl = Get-Acl -LiteralPath 'C:\'
$acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
$acl.AreAccessRulesProtected
$acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) |
  Select-Object IdentityReference, FileSystemRights, AccessControlType, IsInherited, InheritanceFlags, PropagationFlags |
  Format-Table -AutoSize

# 4. The same for ProgramData (read-only; for the decision matrix)
(Get-Acl -LiteralPath $env:ProgramData).GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) |
  Select-Object IdentityReference, FileSystemRights, AccessControlType, IsInherited, InheritanceFlags, PropagationFlags |
  Format-Table -AutoSize

# 5. Attributes of C:\ (ReparsePoint must not appear) (read-only)
(Get-Item -LiteralPath 'C:\' -Force).Attributes

# 6. Does the example folder already exist? (read-only; replace the name with Eric's choice)
Test-Path -LiteralPath 'C:\BoardroomRuntime'

# 7. Instruction and configuration names directly under C:\ (presence only; nothing is opened)
'CLAUDE.md','CLAUDE.local.md','AGENTS.md','AGENTS.override.md','GROK.md','.claude','.codex','.grok','.cursor','.agents','.mcp.json','.git','.cursorrules','.envrc' |
  ForEach-Object { '{0,-20} {1}' -f $_, (Test-Path -LiteralPath (Join-Path 'C:\' $_)) }

# 8. Is this account a member of Administrators (filtered by UAC or not)? (read-only)
whoami /groups /fo csv | ConvertFrom-Csv | Where-Object { $_.SID -eq 'S-1-5-32-544' } | Select-Object Attributes

# 9. How many enabled local accounts exist (count only, no names) (read-only)
(Get-LocalUser | Where-Object Enabled).Count

# 10. Long-path setting (read-only; missing value means disabled)
Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled -ErrorAction SilentlyContinue |
  Select-Object LongPathsEnabled
```

What each step informs: 1 (environment), 2 (V4), 3 and 5 (section 4.1
defaults, standard-user creation right, reparse), 4 (L5), 6 (squatting,
V10 to V12), 7 (ancestor contamination at the drive root), 8 and 9
(threat model: is Eric an administrator; are there other accounts), 10
(V3).

Not included on purpose: creating a test folder (not read-only),
`icacls` changes, `fsutil` (some queries need administrator rights),
`vssadmin` (administrator), Defender settings (not needed for the
decision).

---

## 10. Affected source files (no change in 005A)

| File | Anticipated change (implementing assignments) |
|---|---|
| `src/readiness/assess.ts` | TA-1 wording; isolation item and next actions from the work root; `NOT_CONFIGURED` handling |
| `test/readiness/r23-isolation-readiness.test.ts` | TA-1 assertion (line 75 text, new subtest) |
| `src/readiness/isolation.ts` | Work-root resolution and validation module (V1 to V12); `workDirFor` retired from isolation; outside-profile classification |
| `src/readiness/homes.ts` | `planInitialization` stops planning the legacy work directory; `linkInAncestors` messages generalized; read-only access check of homes |
| `src/readiness/metadata-probe.ts` | Read-only access-list, owner, current-user SID, attribute and drive queries in the same single PowerShell process |
| `src/readiness/types.ts` | `WorkRootReport`, statuses, access verdict types |
| `tools/readiness/run.ts` | `--work-root` option and usage text |
| `tools/readiness/report.ts` | Work-root section; schema version; `READINESS_TOOL_VERSION`, `READINESS_ASSIGNMENT_ID` |
| New: work-root creation (script or module) | Authorized creation with a private descriptor (`[System.IO.Directory]::CreateDirectory(path, DirectorySecurity)`), marker, verify after |
| `src/m0/spawn-attempt.ts` | Steps 4c, 5a to 5c, 8, 9 of section 6.3; `mkdtempSync` replaced by exclusive `mkdir` of `a-<attemptId>` |
| `src/m0/attempt-registry.ts` | `workdir*` journal entries, replay validation, recovery classification (6.7) |
| `src/m0/types.ts` | `blocked_isolation` outcome; `workdirIntegrity` in `AttemptResult` |
| New: `src/m0/attempt-workdir.ts` | Creation, identity binding, revalidation, cleanup walker |
| `tools/diagnostics/*`, `test/fixtures/crash-host.ts`, `test/m0a/helpers.ts` | Pass a validated fixture work root; new crash points |
| New tests | Readiness R25+ (RW-L01 to RW-L12, RW-L26), M0A T42+ (RW-L13 to RW-L25, RW-L27) |
| `tools/diagnostics/report.ts` | `ASSIGNMENT_ID`, tool version |
| Unchanged | `native/win-job-launcher/*` (no launcher change), billing guard, containment verdict logic |

---

## 11. Proposed implementation sequence

Each step is a separate assignment number for the Architect to assign;
none is authorized by this proposal.

| Step | Content | Needs | Native Windows |
|---|---|---|---|
| 1 | **TA-1** wording and regression (3.6) | Authorization | No (cloud tests suffice; picked up by the next native run) |
| 2 | **Work-root configuration and read-only validation** in the readiness tool: `--work-root`, V1 to V12, probe extensions, report section, `NOT_CONFIGURED`, `--init` no longer plans the legacy work directory; tests RW-L01 to RW-L12; new ADR text | Authorization; E-1, E-3, E-7 | Yes: RW-W01 to RW-W03, RW-W07, RW-W08, RW-W10 (read-only) |
| 3 | **Authorized work-root creation** with the private descriptor, marker, verify after; preview and apply separated as with `--init` | Authorization **including the permission setting (E-2)** | Yes: RW-W04 to RW-W06 |
| 4 | **Harness attempt lifecycle**: section 6 in `src/m0`; tests RW-L13 to RW-L25, RW-L27; diagnostics | Authorization; E-5, E-6 | Yes: RW-W09, RW-W11 to RW-W17 |
| 5 | Documentation, evidence, ADR acceptance request | Eric | — |

Steps 1 and 2 can be one assignment if the Architect prefers. Step 4
does not depend on step 3 for cloud work (fixtures), but its native run
needs a real work root from step 3. M0B stays unauthorized throughout.

---

## 12. Proposed ADR-005 revisions (status stays **Proposed**)

**[Recommendation]** Keep ADR-005 for the provider homes and move the
runtime work-root rules into a new **ADR-007 "Runtime work root and
per-attempt working directories" (Proposed)**, created by the step 2
assignment (E-8). ADR-005 then changes as follows. **None of these edits
is applied in 005A**; the ADR file only gains a pointer to this section.

| Section | Current | Proposed revision |
|---|---|---|
| Title | "Dedicated provider homes and working-directory isolation" | "Dedicated provider homes" (working-directory isolation moves to ADR-007) |
| Status | Proposed | **Proposed** (unchanged; acceptance is Eric's) |
| §1 table, "Working directory" row | `%LOCALAPPDATA%\Boardroom\work` (always `<parent of root>\work`) | "Not derived from the providers root. Configured separately as the runtime work root (ADR-007); no default" |
| §1 paragraph on `--root` | `--root` gives a reviewed alternative root | Add: "`--root` moves only the providers root. It is **not recommended** outside the user profile, because the homes hold sign-in material (004B.5 Option C)" |
| §1a | Provisional rule; Option B preferred; location undecided | Replace with: "Superseded by ADR-007 for the working directory. The homes stay under `%LOCALAPPDATA%\Boardroom\providers`, subject to the read-only access check (owner = user; access limited to the user, SYSTEM and Administrators; inheritance from the profile allowed)" |
| §3, `UNCERTAIN` paragraph | "Alternatively a root outside the user profile (`--root`) can avoid `UNCERTAIN`." | "Alternatively a runtime work root outside the user profile (ADR-007) avoids `UNCERTAIN` caused by personal provider folders. Moving the providers root is not a remedy" (TA-1) |
| §3, scan | Scan of the working directory's ancestors | Unchanged rules, but applied to each attempt folder under the work root (ADR-007); outside the profile, every listed name is `CONTAMINATED` |
| §5 "Nothing is ever deleted" | Absolute | "Nothing is ever deleted **in the providers root or homes**. Per-attempt working directories follow ADR-007's proven-ownership cleanup" |
| §10 Links | Links and junctions | Add: "any reparse point, detected through the file attribute as well as `lstat`" |
| §11 Recovery | Removing `%LOCALAPPDATA%\Boardroom` removes everything | "… removes the homes; the runtime work root is removed separately (ADR-007)" |
| §12 Remaining verification | — | Add: per-provider session persistence and memory behaviour in the dedicated homes (section 7.5) |
| Review record | — | Add 005A (proposal) and its reviews |

If Eric prefers a single ADR (E-8, alternative), the same content goes
into ADR-005 as a new section 1b and the title stays.

---

## 13. Decisions required from Eric

| # | Decision | Options | Recommendation |
|---|---|---|---|
| E-1 | Runtime work-root location | (a) a new top-level folder on the system drive, name chosen by Eric; (b) a folder on another fixed NTFS drive; (c) defer | **(a)**, name of Eric's choosing (for example `C:\BoardroomRuntime`) |
| E-2 | May Boardroom, in a later assignment, create that folder with a private security descriptor (a Windows permission setting on its own new folder, no elevation)? | (a) yes, at creation only; (b) no, Eric creates and hardens it by hand (L4) | **(a)**: no exposure window, no manual `icacls` steps |
| E-3 | Who may access the work root | (a) Eric's account, SYSTEM, Administrators; (b) Eric's account and SYSTEM only | **(a)**: excluding administrators gives no real protection and complicates manual recovery |
| E-4 | Is confidentiality against other local accounts mandatory (refuse non-private folders)? | (a) mandatory; (b) warning only | **(a)**: fail closed, matches spec rule 3 |
| E-5 | Retention of attempt folders | (a) remove after each attempt; (b) keep the last N for diagnostics | **(a)** |
| E-6 | Do quarantined (uncleanable) folders block new launches? | (a) no, reported only; (b) yes | **(a)**; foreign entries in the work root and unresolved processes still block |
| E-7 | How owner, access and reparse attributes are read | (a) extend the existing read-only PowerShell probe; (b) a new pinned native helper | **(a)**: reuses a reviewed mechanism, no new binary |
| E-8 | ADR form | (a) new ADR-007 for the runtime work root, ADR-005 narrowed; (b) everything in ADR-005 | **(a)** |
| E-9 | Provider session data in the homes | (a) verify in M0B and rely on provider switches; (b) design a separate purge mechanism later | **(a)** first; revisit if M0B shows persistence cannot be switched off |
| E-10 | Readiness without `--work-root` | (a) `NOT_CONFIGURED`; (b) keep reporting the legacy derived directory | **(a)** |
| E-11 | Accept ADR-005 (still pending, unchanged by 005A) | — | Unchanged; Eric's decision |

---

## 14. Risks, assumptions and outstanding evidence

| # | Item | Type | Handling |
|---|---|---|---|
| R-1 | Documented default permissions of `C:\` and `%ProgramData%` may differ on Eric's PC (policy, OEM image, earlier changes) | Evidence needed | Section 9 steps 3, 4 |
| R-2 | Standard users may be denied folder creation under `C:\` by policy | Evidence needed | Step 3 shows the `AD` entry; else E-1 (b) |
| R-3 | Node's Windows file ID for NTFS is stable and unique per volume; `bigint` needed | Documented, re-verify | RW-W05, RW-W09 |
| R-4 | A process's current directory cannot be renamed or deleted while the process lives | Documented, re-verify | RW-W09 |
| R-5 | Junction removal with `rmdir` never touches the target | Documented, re-verify | RW-W14 |
| R-6 | PowerShell probe time per launch | Assumption | RW-W12 |
| R-7 | Providers may persist session data in homes and reuse it | Documented in part; unverified for installed versions | Section 7.5; M0B; E-9 |
| R-8 | Providers may load instructions from locations not in the 14 names | Documented limit | Unchanged ADR-005 limitation |
| R-9 | Administrators and Eric's own processes are outside the threat model | Design choice | Section 4.3; E-3 |
| R-10 | A new outcome `blocked_isolation` affects result consumers and tests | Design | Listed in step 4 |
| R-11 | Antivirus or Controlled Folder Access could block writes in the new folder | Assumption | Observed in RW-W11; not changed by Boardroom |
| R-12 | Long paths written by providers inside attempt folders | Assumption | V3 limit; step 10 of section 9 |
| R-13 | `DriveInfo` reports NTFS for some volumes with unusual setups (for example mounted folders) | Assumption | V6 canonical check and reparse attribute catch mount points |
| R-14 | Removing the legacy work-directory step changes the `--init` preview count | Assumption | Confirmed in step 2 tests |

---

*Prepared in Assignment 005A. Documentation only; no code, dependency,
permission or provider action. For independent architectural review.*

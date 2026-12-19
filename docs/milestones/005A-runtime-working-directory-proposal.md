# 005A — Runtime working-directory isolation: implementation proposal

| Item | Value |
|---|---|
| Assignment | 005A, Runtime Working Directory Isolation |
| Milestone | M0B preparation (M0B itself is **NOT AUTHORIZED**) |
| Authorization | Architecture proposal and documentation only. Nothing in this document is implemented, and nothing here authorizes implementation, initialization, permission changes or provider commands |
| Starting revision | `main` at `72de17b005d2a45b0af5ceea7b04c986c4632dc4` (merge of PR #3, 2026-12-19 11:40:57 UTC; parents `1f3a892` and `fa9d9b3`) |
| Builds on | ADR-005 section 1a (Option B), [runtime-working-directory-direction.md](runtime-working-directory-direction.md), Assignment 004B.5 investigation, Windows readiness runs 1 and 2, PR #3 dispositions (F-B5-1, TA-1), ADR-006 (containment), Boardroom-v0.3 rule 3 |
| Status | **Proposed.** Revised in Assignment 005A.1 (consolidated Architect review and Grok Review 015, reviewed head `1d27b5d`); for Architect review. Changes: section 15. Final consistency corrections in Assignment 005A.2 (Grok Review 016 and the Architect's review of `3c63941`): sections 6.2 to 6.10, 8 and 15.5. **Accepted as a planning baseline; PR #5 merged by Eric on 2026-12-19 (merge commit `efdb120`).** Decisions E-1 to E-12 remain Eric's. Step S1 (TA-1, section 3.6) implemented in Assignment 005B.1, approved in Grok Review 017 and merged with PR #6 (`075abe3`). Formalized as proposed [ADR-007](../decisions/ADR-007-runtime-work-root-and-attempt-isolation.md) in Assignment 005B.2A (section 12's ADR-005 revisions prepared there; decision package in [005B.2A-owner-decision-package.md](005B.2A-owner-decision-package.md)); PR #7 merged by Eric (`988f462`). Step S2 (read-only `--work-root` validation) implemented in Assignment 005B.2B, pending review ([implementation record](005B.2B-S2-implementation-record.md)); E-10, E-7, E-3, E-4 decided (option a) for S2 design only. Steps S3 to S6 not implemented |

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
15. Review record and correction traceability (005A.1)

---

## 1. Executive summary

**[Recommendation]** (revised in 005A.1 after the Architect's review
and Grok Review 015; changes are listed in section 15)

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
   example `C:\BoardroomRuntime`, an example only), **conditional on
   Eric's read-only permission evidence** (section 9) being reviewed
   first. A folder created there with default permissions is **not
   private** (documented defaults: other users can read and modify it).
   The design therefore creates the folder **with a private, protected
   security descriptor in the same operation that creates it**, and
   only if the folder did not exist before (exclusive creation, section
   6.9). It never creates a default-permission folder and then replaces
   its permissions. An existing folder never silently becomes
   Boardroom's; adopting one would be a separate, explicitly authorized
   operation, and is not proposed for the first implementation.
3. **Layout:** `<work root>\boardroom-work-root.json` (ownership marker)
   and `<work root>\attempts\a-<attemptId>\` (one fresh, empty folder per
   attempt, named after the attempt's server-assigned UUID, created
   exclusively, never reused).
4. **Separate permission contracts** (section 5.5) for the work root
   (protected, exactly three explicit entries), `attempts\` and each
   attempt folder (no explicit entries; exactly the root's entries,
   inherited), and the provider homes (inherited from the profile).
   **Confidentiality** (nobody else is granted access) and
   **operational usability** (Eric's account can do what Boardroom
   needs, nothing denies it) are checked separately, and both must
   pass. Unknown conditions fail closed. The check reads access lists;
   it is not a complete effective-access test, and the document says
   what it cannot see.
5. **Validation is read-only and fails closed:** canonical path, local
   fixed NTFS volume, every ancestor up to the drive root free of links,
   junctions and any other reparse point (two independent detections),
   free of the 14 instruction and configuration names, outside any Git
   work tree, and no other principal able to rename or delete an
   ancestor; file identity (volume serial and 64-bit file ID) recorded
   and re-checked. The checks run when the work root is configured,
   again for every attempt immediately before the launch call, and the
   attempt folder's identity is checked again after the attempt.
6. **Lifecycle in the existing journal:** append-only entries record
   the attempt folder's intent, creation and identity, verification,
   inventory, cleanup and quarantine. Cleanup removes only a folder
   whose name, location, journal entry and file identity all prove it
   belongs to that attempt. It **never changes attributes or
   permissions**, never follows a link, never removes a file that has
   other hard links or an unknown reparse point, and stops at the first
   condition it cannot prove safe. What happens next depends on a
   **severity class** (ordinary cleanup failure, integrity not
   established, integrity failure, recovery condition; section 6.10).
7. **M1 rule preserved:** a reply is eligible for shared history only if
   containment integrity **and** final working-directory integrity are
   confirmed for its attempt. Final integrity is decided only after the
   post-attempt checks, the complete inventory **and** cleanup (or its
   definitive classification), and the eligibility decision is journaled
   before the reply can reach any shared history or agent context, so a
   published reply never has to be withdrawn (005A.2). Every attempt is
   counted, whatever happens.
8. **Honest limits:** directory isolation controls what a provider
   finds in its working directory and the folders above it. It does
   **not** isolate provider sessions: the dedicated provider homes
   persist transcripts, settings and possibly memory across attempts
   and channels. That needs provider-side settings verified in M0B, not
   directory design.
9. **TA-1** is a wording change plus one regression assertion (section
   3.6), proposed as the first implementation step. Read-only
   validation, real work-root creation and the harness lifecycle are
   proposed as separate authorizations (section 11).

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
| V10 | If `W` exists: the work-root journal proves Boardroom created it (section 6.9, state R6), its identity matches, contract A holds (section 5.5), `attempts\` meets contract B, it contains only Boardroom's marker and `attempts\`, and the marker is valid | Squatting, confidentiality, ownership |
| V11 | If `W` exists but the journal does not prove Boardroom created it (empty or not, marked or not, whatever its permissions): `EXISTS_NOT_OWNED`. It never silently becomes Boardroom's. *(005A's `ADOPTABLE` status is withdrawn, A-015-03; adoption would be a separate, explicitly authorized operation, not proposed now)* | An existing folder cannot be proven private or Boardroom-created |
| V12 | An unmarked, non-empty `W` is also reported `FOREIGN`; nothing inside is named or read | Existing ADR-005 rule 5, carried over |

### 3.4 Readiness tool reporting

**[Recommendation]**

- The report gains a **work root** section (path tokenized, status
  `NOT_CONFIGURED | ABSENT | OK | INCOMPLETE | EXISTS_NOT_OWNED |
  FOREIGN | INVALID | UNCERTAIN`, owner verdict, access verdict, volume type, ancestor
  findings). Isolation is computed from the work root, not from the
  providers root.
- Without `--work-root`, the isolation item reads "Runtime work root
  not configured (Option B); providers will not reach the top readiness
  level". Isolation status `UNAVAILABLE`, stage 3 `INCOMPLETE`, missing
  prerequisite listed. This replaces the current legacy derivation.
- The `--init` preview stops planning `<parent of root>\work`. Creating
  the work root becomes its own, separately authorized action (section
  11, steps S3 and S4), never a side effect of initializing the homes. The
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

> *Update (005B.1):* implemented as proposed below (step S1), with the
> regression as R23 subtest 8. The text of this section is kept as
> proposed; line numbers refer to `72de17b`.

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
work root. Once `--work-root` exists (section 11, step S2) the text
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

**[Documented]** Win32 `CreateDirectoryW` with security attributes
creates a folder with the given security descriptor in one call, and
fails if the folder already exists. There is then no moment when the
folder exists with inherited permissions. Node.js `fs.mkdir` cannot set
a security descriptor. *(005A proposed .NET
`[System.IO.Directory]::CreateDirectory(path, DirectorySecurity)`; that
call is **not exclusive**: it returns an existing folder successfully
without applying the descriptor, and creates missing parents with
inherited permissions. Withdrawn in 005A.1; see section 6.9.)*

### 4.2 Candidate matrix

Legend: ✔ meets, ✖ fails, ◐ only with conditions, ? unknown until observed.

| # | Candidate | Outside profile and repositories | Standard-user creation, no elevation | Owner | Inherited permissions | Other local users: read / write / delete | Ancestor contamination exposure | Verdict |
|---|---|---|---|---|---|---|---|---|
| L1 | `%LOCALAPPDATA%\Boardroom\work` (today's default) | ✖ inside profile | ✔ | User | Private | ✖ / ✖ / ✖ (none) | **Observed `CONTAMINATED`** on Eric's PC (S11) | **Rejected** (Option A) |
| L2 | `C:\<Name>` with default inherited permissions | ✔ | ✔ [Documented] | User | Users RX, Authenticated Users M | ✔ / ✔ / ✔ (all allowed) [Inference from documented defaults] | Only `C:\` itself | **Refused by validation** (not private) |
| L3 | `C:\<Name>` **created by Boardroom with a private security descriptor at creation** | ✔ | ✔ [Documented; evidence needed] | User | None (protected) | ✖ / ✖ / ✖ for non-administrators | Only `C:\` itself | **Recommended** |
| L4 | `C:\<Name>` created by Eric, made private by Eric by hand (`icacls`) | ✔ | ✔ | User | None after hardening | ✖ for non-administrators **after** hardening; exposed between creation and hardening | Only `C:\` itself | **Not proposed now** (005A.1): cannot be proven Boardroom-created; would need explicit adoption |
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
   creation command**, only if it does **not** already exist (exclusive
   creation, section 6.9), and in one operation with a **protected
   security descriptor**, never as a public folder whose permissions are
   replaced afterwards: owner = Eric's account; inheritance disabled; Full
   control for Eric's account, SYSTEM and Administrators; no other
   entries. Its children (`attempts\` and every attempt folder) inherit
   exactly that. Setting this descriptor is a Windows permission
   setting on Boardroom's own new folder and **needs Eric's explicit
   authorization** (E-2). No existing folder's permissions are ever
   changed.
3. A folder Eric creates and hardens himself (L4) cannot be proven to
   be Boardroom-created, so it is `EXISTS_NOT_OWNED`. Using it would need
   a separate, explicitly authorized adoption operation, which is not
   proposed for the first implementation (A-015-03). Boardroom never
   repairs permissions.
4. A second fixed NTFS volume (L7) is equally acceptable if Eric has one
   and prefers it.
5. **Before** E-1 and E-2 are decided, Eric's read-only permission
   evidence (section 9, RW-W01) is reviewed (F-005A-1).
6. Justification: L3 is the only candidate that is outside the profile
   **and** private **and** needs no elevation **and** has no window of
   exposure. L1 and L11 are inside the profile; L2, L5 and L6 are shared;
   L4 has an exposure window, relies on manual steps and cannot be
   proven Boardroom-created; L9 and L10 need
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
  as a second, independent check. Both detections are kept (Grok Review
  015, F-005A-2); a disagreement between them, or any reparse type
  Boardroom does not know, fails closed. Inside an attempt folder, reparse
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

### 5.5 Owner and access validation contracts (A-015-01, A-015-04)

**What is read, and how.** **[Recommendation]** The existing read-only
PowerShell probe pattern (S10) is extended, one process per batch of
paths. For each path, in this order:

1. `(Get-Item -LiteralPath $p -Force).Attributes`: if `ReparsePoint` is
   set, stop for that path (`INVALID`) and do **not** read its access
   list, because `Get-Acl` opens the path normally and would follow a
   link to its target. **[Documented, re-verify]**
2. `(Get-Acl -LiteralPath $p).Sddl`: the full security descriptor as
   text (owner, DACL flags and every entry, with SIDs, not names). The
   TypeScript side parses this text strictly. Structured
   `GetAccessRules` output is **not** used for the verdict, because it
   cannot show a null DACL distinctly. **[Documented, re-verify: .NET
   reports a null DACL as an "Everyone: Full control" rule]**
3. Once per batch: the current user's SID and the SIDs of the current
   token's groups, with their attributes
   (`[System.Security.Principal.WindowsIdentity]::GetCurrent()`), and
   whether the token is elevated (already read by the probe today).

Only SIDs, flags and numeric rights cross back to Node. Reports reduce
SIDs to "current user", "SYSTEM", "Administrators" or "other (n)".

**Common rules for every path below** (any failure → the stated result):

| # | Rule | Result if it fails |
|---|---|---|
| G1 | The security descriptor can be read and parsed completely | `UNCERTAIN` (unreadable, access denied, malformed, truncated) |
| G2 | A DACL is present (`D:` part exists) | `UNCERTAIN` (missing security descriptor or DACL) |
| G3 | The DACL is not null (`D:NO_ACCESS_CONTROL`): a null DACL grants everyone full access | `INVALID`, not private |
| G4 | The DACL is not empty: an empty DACL grants nobody access (the owner keeps only the implicit right to read and change permissions) | `INVALID`, not usable |
| G5 | Every entry is a plain allow entry (`A`). Deny (`D`), object (`OA`, `OD`), callback (`XA`, `XD`, `ZA`), conditional, resource-attribute or any other type | `UNCERTAIN`; Boardroom never evaluates or works around unexpected entries |
| G6 | Every entry's SID is the current user, `S-1-5-18` (SYSTEM) or `S-1-5-32-544` (Administrators) | `INVALID`, not private (for example Users, Authenticated Users, Everyone, INTERACTIVE, CREATOR OWNER, OWNER RIGHTS, another account, an unresolvable SID) |
| G7 | Owner SID is the current user. An owner of Administrators (what an **elevated** administrator token sets by default) or anything else fails | `INVALID`; Boardroom's work-root commands also refuse to run elevated |
| G8 | Token not elevated | Refused before any check |

**Contract A: work root** (the folder Boardroom created):

| Item | Required |
|---|---|
| Owner | Current user (G7) |
| DACL control flags | Protected (`D:P`), so nothing is inherited from the parent; auto-inherited flags (`AI`, `AR`) tolerated |
| Entries | Exactly three explicit (not inherited) entries: current user, SYSTEM, Administrators; each `A`, rights Full control (`FA`), inheritance flags container-inherit and object-inherit (`OICI`), no inherit-only (`IO`), no no-propagate (`NP`) |
| Inherited entries | None (`ID` on any entry fails) |
| Failure | Any deviation in principals → `INVALID` not private; current user lacks `FA` or flags differ → `INVALID` not usable; anything unparseable → `UNCERTAIN` |

**Contract B: `attempts\`** (created by Boardroom inside the work root
with Node's exclusive `mkdir`, no explicit security):

| Item | Required |
|---|---|
| Owner | Current user |
| DACL control flags | **Not** protected (inheritance enabled) |
| Entries | No explicit entries. Exactly three inherited entries (`ID`), the same principals, `FA`, `OICI`, as the work root's. The resulting set equals contract A's set |
| Failure | An explicit entry, a missing or extra inherited entry, or protection enabled → `INVALID` (unexpected inherited access or tampering) |

**Contract C: each attempt folder `a-<id>`**: as contract B (inherits
from `attempts\`), plus the identity checks of section 5.8. Files a
provider creates inside inherit `A;ID;FA` for the same three
principals **[Documented]**; they are not validated one by one before
the launch (the folder is empty then). Cleanup does not rely on their
permissions (section 6.6).

**Contract D: dedicated provider homes** (read-only check only; no
change, ever):

| Item | Required |
|---|---|
| Owner | Current user |
| DACL control flags | Inheritance **enabled** (inherited from the profile through `%LOCALAPPDATA%`); protection tolerated |
| Entries | Allow entries for the current user, SYSTEM and Administrators only, explicit or inherited; current user Full control |
| Failure | Any other principal → reported `NOT_PRIVATE` (a readiness finding; Boardroom never repairs it); unreadable → `UNCERTAIN` |

**Ancestor permissions affecting replacement or deletion.** A folder can
be renamed or deleted by anyone who has *Delete* on it **or** *Delete
subfolders and files* (`FILE_DELETE_CHILD`) on its parent, regardless of
the folder's own access list **[Documented]**. Rule G9, applied to the
work root's parent and every ancestor above it up to the drive root:
no principal other than the current user, SYSTEM and Administrators may
hold `DELETE`, `WRITE_DAC`, `WRITE_OWNER` or Full control on an
ancestor, nor `FILE_DELETE_CHILD` on the parent of the next folder down.
Failure → `INVALID` (the chain could be replaced). For a top-level
folder the only ancestor is `C:\`; its documented default gives
Authenticated Users only "create folders / append data" on `C:\` itself,
which passes **[Documented; evidence needed, section 9 step 3]**.
Inherit-only entries on an ancestor (for example `C:\`'s
Authenticated Users Modify) are ignored for that ancestor itself,
because they apply only to children, and the protected work root
blocks them.

**Confidentiality versus operational usability.** Both must pass before
the work root, `attempts\` or an attempt folder is classified usable.

| | Confidentiality | Operational usability |
|---|---|---|
| Question | Could anyone except Eric's account, SYSTEM or Administrators read, plant, change, rename or delete anything? | Can Eric's (non-elevated) account create, write, list and delete what Boardroom needs, with nothing in the way? |
| Checks | G3, G6, G7, contract principals, G9 on ancestors | G4, G5 (no deny entries at all), current user `FA` with `OICI`, owner = current user, token not elevated |
| Behavioural proof | — | The controlled operations themselves: exclusive marker creation and `attempts\` creation at work-root creation; exclusive `mkdir` per attempt. A failure of any of them fails closed; it is never retried with other permissions |

**What this check is not.** It is a strict reading of access lists. It
is **not** a complete effective-access test, and the document does not
claim one. It does not evaluate: privileges such as backup, restore
and take-ownership (held by Administrators and Backup Operators by
default); who is a member of Administrators (every member has access
by design); mandatory integrity labels and central access policies
(stored in the SACL, which is not read); share permissions (network
paths are refused anyway); or Windows features that grant access
outside the DACL. A complete effective-access computation would need
the Windows authorization API (`AuthzAccessCheck`) through a native
helper; it is not proposed, because the strict entry-list rule already
refuses every grant to another principal. **[Assumption]** Refusing all
deny entries costs nothing in practice: Boardroom's own descriptors
contain none.

**Inheritance and propagation.** Contract A's `OICI` without `NP`
propagates to every level below; `IO` and `NP` are refused at the work
root so that `attempts\` and attempt folders always receive exactly the
same three entries. A provider (running as Eric) could change
permissions on files it creates, or on the attempt folder; that is
caught by the post-attempt identity and contract check (section 6.4)
and handled as an integrity failure (section 6.10).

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

### 5.8 Directory replacement between validation and execution (F-005A-3)

**Actual ordering in this proposal** (Grok Review 015 read the final
revalidation as happening after the launcher reports `ready`; it does
not). Steps refer to section 6.3:

| Order | Step | Who | Unchanged? |
|---|---|---|---|
| 1 | 5c: final full revalidation of the attempt folder, `attempts\`, work root and ancestors (synchronous) | Node | New |
| 2 | 6: `dispatch` journal entry (fsync) | Node | Existing |
| 3 | 6: `spawn` of the launcher with `cwd` = attempt folder (Windows `CreateProcessW` for the launcher; the launcher's current directory is opened at this point) | Node / Windows | Existing |
| 4 | Launcher creates the job and the provider **suspended**, with a null current directory, so the provider inherits the launcher's current directory | Launcher | Existing (ADR-006) |
| 5 | Launcher verifies job membership, writes `ready`, **resumes the provider immediately** | Launcher | Existing (ADR-006) |
| 6 | Attempt runs; containment as today | — | Existing |
| 7 | 8: post-attempt identity and contract check of the attempt folder, `attempts\` and the work root | Node | New |

There is **no** Boardroom check between step 5's `ready` and the
provider's resumption, and this proposal adds none: the accepted
launcher protocol and containment implementation stay unchanged.

**Residual windows and how each is handled:**

| Window | Length (expected) | Risk | Handling |
|---|---|---|---|
| W1: end of step 1 to step 3 | Short: one fsync and the spawn call, no `await` in between **[Assumption; measured in RW-W12]** | Folder or an ancestor swapped after its check | Prevention by permissions (only Eric's processes and administrators can rename anything in the chain, G9 and contracts A to C); detection by the post-attempt identity check (step 7) |
| W2: step 3 to step 4 | Launcher start-up **[Assumption: tens of milliseconds; measured in RW-W12]** | Same | From step 3 the launcher holds its current directory open. **[Documented, re-verify]** Windows does not allow a directory to be deleted or renamed while it is a process's current directory. Native evidence: RW-W09 |
| W3: step 4 to end | Attempt duration | Same, plus renaming an **ancestor** while the attempt folder is in use | **[Evidence needed]** Whether NTFS refuses renaming an ancestor of an open directory is not established; RW-W09b tests it. Permissions remain the primary control |
| W4: step 7 to cleanup | Short | Swap before cleanup | Cleanup repeats every ownership proof immediately before each removal (section 6.6) |

**Identity binding.** The attempt folder's volume serial and 64-bit file
ID (`fs.lstatSync(p, { bigint: true })`, `dev` and `ino`) are recorded at
creation and compared at step 1 and step 7, together with the work
root's and `attempts\`'s. Any change makes working-directory integrity
`failed` (section 6.10, class B). **[Assumption]** Node's `ino` on
Windows is the NTFS file ID (64-bit on NTFS; ReFS is refused, V4);
native evidence RW-W05.

**Timing evidence retained (RW-W12):** duration of step 1; time from the
end of step 1 to the spawn call returning; time from spawn to `ready`
(already measured by the containment evidence). These show the size of
W1 and W2 on Eric's PC; no acceptance threshold is proposed for W2,
because the launcher is unchanged.

**Not proposed:** a "verify, then resume" step in the launcher protocol
would close W2 and part of W3, but changes ADR-006's launcher, its
pinned hash and its accepted evidence. Listed as a future hardening
option only.

### 5.9 Separation between work roots and providers root

Neither may contain the other (V5), they must not be the same folder,
and the work root must not lie inside any home. The launch environment
sets each home variable to its dedicated home, never to a path inside
the work root. A check in the pre-launch validation compares the
canonical providers root with the canonical work root on every launch.

### 5.10 Revalidation immediately before every launch

Every attempt runs the **full** check list, not a cached result:
lexical and canonical path, volume, ancestors (names, links, reparse
attribute, G9 ancestor rights), contract A for the work root, contract B
for `attempts\`, contract C for the attempt folder (section 5.5),
work-root journal state R6, marker, identities, emptiness. **[Assumption]** The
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

### 6.2 Journal additions (append-only)

Attempt entries go into the existing attempt journal. Work-root
creation entries go into a separate append-only file,
`%LOCALAPPDATA%\Boardroom\state\work-root.jsonl` (same format and
integrity rules as the attempt journal; location decided with the
implementation), because the work root outlives any run.

| Entry | Journal | Written when | Fields |
|---|---|---|---|
| `workroot-intent` | work-root | Before the exclusive creation (6.9) | `rootId` (new UUID), `pathHash` (16 hex of the canonical path) |
| `workroot-created` | work-root | Right after the creation primitive reports that **it** created the folder | `rootId`, `dev`, `ino` |
| `workroot-marker` | work-root | After the marker file was created exclusively and verified | `rootId`, `sha256Prefix` of the marker |
| `workroot-ready` | work-root | After `attempts\` was created and contracts A and B verified | `rootId`, `attemptsDev`, `attemptsIno` |
| `workroot-abandoned` | work-root | Operator command, after Eric removed an unusable root by hand | `rootId`, `note` |
| `workdir-intent` | attempt | After `reserve`, before `mkdir` | `attemptId`, `name` |
| `workdir` | attempt | Right after a successful exclusive `mkdir` and `lstat` | `attemptId`, `dev`, `ino` (decimal strings), `rootId` |
| `workdir-verified` | attempt | After the pre-launch validation passes | `attemptId`, `checks` (count), `sha256Prefix` of the check summary |
| `workdir-integrity` | attempt | After the attempt closes and the post-attempt checks and inventory ran: the **provisional** verdict | `attemptId`, `verdict` (`verified` / `failed` / `unknown`), `class`, `reason` code, inventory counts per classification |
| `workdir-removed` | attempt | Cleanup finished | `attemptId`, `entriesRemoved` (count) |
| `workdir-cleanup-deferred` | attempt | Ordinary cleanup failure (class A) | `attemptId`, `reason` code, `remaining` (count) |
| `workdir-quarantined` | attempt | Integrity or recovery condition (class B or C) | `attemptId`, `class`, `reason` code |
| `workdir-ack` | attempt | Operator acknowledged a class B, U or C condition | `attemptId`, `note` |
| `workdir-final` | attempt | After phase 2 cleanup finished or received its definitive classification (or was not run because the provisional verdict was not `verified`): the **final** working-directory verdict, never changed afterwards | `attemptId`, `verdict` (`verified` / `failed` / `unknown`), `class` (`none`, `A1` ... `C4`), `reason` code |
| `eligibility` | attempt | Immediately after `workdir-final`, combining it with the containment verdict and the existing result checks; fsynced **before** the reply is made visible to anything | `attemptId`, `eligible` (true / false), `reason` code |

**Durable ordering per attempt** (005A.2): `close` → `workdir-integrity`
(provisional) → cleanup entries (`workdir-removed`,
`workdir-cleanup-deferred` or `workdir-quarantined`) → `workdir-final`
→ `eligibility`. Entries written later by the start-up pass or an
operator command (`workdir-removed`, `workdir-cleanup-deferred`,
`workdir-ack`) are **housekeeping**: they never change `workdir-final`
or `eligibility`.

No file names from inside an attempt folder, no prompt, no full path.
The replay validator (F-004) learns these shapes; a journal without them
(older journals) is still valid.

### 6.3 Sequence (inside `runAttempt`)

Steps 1 to 4b are unchanged. New or changed steps are in bold.

| # | Step | Failure → result | Budget |
|---|---|---|---|
| 4c | **Validate the work root** (configuration, V1 to V12, contracts A and B, G9, no blocking condition from section 6.10) | `blocked_isolation` (new outcome), nothing reserved | Not consumed (nothing reserved; same as other pre-reservation refusals) |
| 5 | Reserve (journaled) | Existing outcomes | Consumed from here on |
| 5a | **Journal `workdir-intent`; `mkdir attempts\a-<id>` non-recursive (fails if it exists)** | `EEXIST` or any error → close as `unsupported`, reason `workdir-create-failed`; never retried | Consumed |
| 5b | **`lstat` (bigint), journal `workdir`; verify parent identity equals `attempts\`; verify 0 entries** | Close `unsupported`, `workdir-not-empty` / `workdir-identity` | Consumed |
| 5c | **Final full revalidation (5.10), contract C, journal `workdir-verified`**, synchronously, with no `await` before step 6 | Close `unsupported`, `workdir-isolation-failed` | Consumed |
| 6 | `dispatch` journaled, spawn with `cwd` = attempt folder (unchanged launch path, ADR-006; order in section 5.8) | Existing | Consumed |
| 7 | Attempt runs; containment as today | Existing | — |
| 8 | **After close: identity and contract C re-check of the attempt folder, identity of `attempts\` and the work root, and a complete read-only inventory of the attempt folder (6.6, phase 1)**; journal `workdir-integrity` (**provisional** verdict) | Mismatch or unsafe entry → `failed` (class B); incomplete inventory → `unknown` (class U); section 6.10 | — |
| 9 | **Cleanup (6.6, phase 2)**, only when the attempt has no unresolved processes and the provisional verdict is `verified` and phase 1 found only removable entries. Otherwise phase 2 is not run, and the provisional verdict becomes final | Class A, B, U or C (6.10) | — |
| 10 | **Final working-directory verdict**, journal `workdir-final`: `verified` (no residue, or class A residue of fully verified objects only), `failed` (any class B, including one found during phase 2) or `unknown` (class U, C, or any missing evidence) | — | — |
| 11 | **Final eligibility** (6.5), journal `eligibility`; only after this entry is durable can the reply be released | Withheld unless every condition holds | — |

Steps 5a to 5c run before `dispatch`, so a failure there is provably
"never dispatched" in recovery (existing F-003 logic).

**[Recommendation]** `blocked_isolation` is a new `Outcome`, alongside
`blocked_billing`, because it is a pre-launch policy refusal. Adding an
outcome touches `src/m0/types.ts`, `output-parse.ts` consumers and
tests; the implementing assignment lists the exact changes.

### 6.4 Outcomes by situation

| Situation | What happens | Reply eligible (M1) |
|---|---|---|
| Success | Exit observed, containment verified, provisional verdict `verified`, cleanup complete, `workdir-final verified`, `eligibility` journaled | Yes, if every other integrity condition holds |
| Success, but a verified file is read-only or locked | Phase 2 skipped (read-only) or stopped (locked); class A2 or A1; `workdir-final verified` with residue | Yes (A-016-02); the residue is housekeeping |
| Integrity failure found during phase 2 (for example a folder swapped between inventory and removal) | Phase 2 stops; class B1; `workdir-final failed` | **No** |
| Inventory incomplete (entry or depth bound exceeded, unreadable or unclassifiable entry) | Phase 2 not run; class U; `workdir-final unknown` | **No** |
| Crash after `close` but before `eligibility` | Section 6.5 recovery: `eligibility` recorded as false at the next start-up; folder handled by housekeeping | **No** |
| Timeout / Stop | Existing job termination; integrity check; cleanup after containment confirms the job is empty | No (cancelled / timed out) |
| Unexpected provider exit | As today; integrity check; cleanup | Per outcome; only if integrity `verified` |
| Containment unresolved (survivors, unknown) | Registry blocks launches (existing). **No cleanup** while a process may still use the folder; folder stays, journal marks it pending | No |
| Integrity `failed` or `unknown` | Reply withheld from shared history and downstream context; attempt counted; nothing retried; handled by severity class (6.10) | **No** |
| Boardroom crash before `workdir` | Recovery: `never-dispatched`; folder may or may not exist. If it exists **and** its identity cannot be bound to the journal, it is not deleted automatically (6.7) | — |
| Boardroom crash after spawn | Existing interruption handling (`launch-unaccounted`, `identity-unrecorded`, `running`) blocks launches; folder kept until the operator resolves the attempt; then cleanup | No |

### 6.5 M1 eligibility rule (preserved and extended)

A provider reply becomes eligible for shared discussion or downstream
agent context only when **all** hold: containment integrity confirmed
(existing accepted requirement), `workdir-final = verified`, the
attempt is the live reservation, and the output passed the existing
checks. The attempt is counted against the budget whatever happens.

**Provisional versus final (A-016-01).** The verdict journaled at step 8
is provisional only. Final working-directory integrity, and therefore
eligibility, is decided at steps 10 and 11, after every
integrity-relevant check of the original attempt: the post-attempt
identity and contract checks, the complete inventory, and phase 2
cleanup (or its definitive classification). Integrity failures always
withhold the reply; ordinary cleanup failures of fully verified objects
(class A) do not; missing or incomplete evidence withholds it.

**Gate.** Until the `eligibility` entry with `eligible: true` is durable,
the reply is held as *pending*: it is not part of shared discussion
history, not given to any agent as context, not used for peer critique,
and not used as summary input. Because nothing is released before the
final decision, a released reply never needs to be withdrawn later. M1
defines the storage of pending replies; the rule here is only that the
release follows the durable `eligibility` entry.

**Crash before final eligibility.** At the next start-up, an attempt
with `close` but no `eligibility` entry gets `eligibility` with
`eligible: false`, reason `final-evidence-missing`. The mandatory checks
are **not** re-run to rescue eligibility: the folder's state after a
crash no longer reliably reflects the end of that attempt. The attempt
stays counted; nothing is retried. Its folder then goes through
housekeeping (section 6.7).

**Mandatory checks versus housekeeping.** Steps 8 to 11 belong to the
original attempt and run once. Later cleanup passes (start-up pass,
operator command) only remove residue; they repeat every ownership
proof, but their results never change `workdir-final` or `eligibility`.
If a later pass finds an integrity condition (for example a changed
identity), it is journaled and handled by its class for **future**
launches (blocking, operator action); the earlier decision for the
original attempt stands, because it was made on complete evidence.

### 6.6 Cleanup: proving ownership and safety before removing anything (A-015-02)

**Absolute rules.** Cleanup **never** changes a file attribute (including
read-only), a permission, an owner or a timestamp to make a removal
succeed. It never follows a link. It never removes something it cannot
classify. When safe removal cannot be established, it stops, records
the condition and leaves everything in place (section 6.10). `fs.rm`
with `recursive` is not used.

**Why attributes are never touched.** **[Documented]** On NTFS, hard
links are several names for one file record; attributes, permissions
and content belong to the record, not the name. A provider (running as
Eric) can create, inside its attempt folder, a hard link to a file
elsewhere that Eric can access. Clearing "read-only" through that name
would clear it on the outside file. The 005A text proposed clearing the
read-only attribute; that is withdrawn. **[Documented]** Removing one
name of a hard-linked file does not change the content, but it does
change the shared record (its link count and change time), so files
with more than one link are not removed either (below).

**Ownership proofs** (all must hold, checked read-only, immediately
before phase 2 and again before each removal):

1. The folder `F` is a **direct child** of the validated `attempts\`
   folder of the validated, marked work root (canonical comparison).
2. Its name matches `a-<UUID>` exactly.
3. The journal has a `workdir` entry for that UUID and no
   `workdir-removed` entry.
4. `F`'s current `dev`/`ino` equal the journaled values, and `attempts\`
   and the work root still have their recorded identities and pass
   contracts A and B.
5. `F` is not a link or reparse point (both detections, section 5.3).
6. The attempt is closed or resolved in the registry, with no
   unresolved process. On Windows the containment evidence shows the
   job empty.

**Phase 1: inventory (read-only; part of step 8).** Walk `F`
depth-first with `lstat` (bigint), never descending into a link. Read
the attributes of every entry through the probe (one batch). Classify
each entry:

| Entry found | Classification | Phase 2 action |
|---|---|---|
| Regular file, one link (`nlink = 1`), not read-only, no reparse attribute | Removable | `unlink` |
| Regular directory, no reparse attribute | Removable once empty | `rmdir` (non-recursive) after its contents |
| File with `nlink > 1` (hard link) | **Unsafe**: shares a record with a name Boardroom cannot see | Not removed; class B |
| File with the read-only attribute | **Not removable without an attribute change** | Not removed; class A (read-only) |
| Symbolic link (file or directory) or junction (`lstat().isSymbolicLink()` **and** reparse attribute) | Link: the name is removed, the target is never opened | `unlink` for a file link; `rmdir` for a directory link or junction **[Documented, re-verify: removes only the link; RW-W14]** |
| Reparse attribute set but `lstat` reports a plain file or folder (cloud placeholder, deduplication, WCI or any other tag) | **Unknown reparse behaviour**: removing it can have effects outside the folder (for example a cloud placeholder deletion can propagate) | Not removed; class B |
| `lstat` or attribute read fails (any error, transient or not), unknown type (not file, directory or link), name not representable | **Not fully inspected** | Inventory incomplete; nothing removed; class U2 |
| More than 10,000 entries **[Recommendation]** | Entry bound exceeded: inventory incomplete | Stop the walk; nothing removed; class U1 |
| Depth over 32 **[Recommendation]** | Depth bound exceeded: inventory incomplete | Stop the walk; nothing removed; class U1 |

**Complete versus incomplete inventory (A-016-02).** An inventory is
*complete* only when every entry was reached within the bounds, read
and classified. Only a complete inventory can support a `verified`
verdict. The inventory result (counts per classification, no names) is
journaled with `workdir-integrity`:

| Inventory result | Provisional verdict | Class (6.10) | Reply | Launches |
|---|---|---|---|---|
| Complete; only removable entries | `verified` | — (phase 2 runs) | Decided after phase 2 | — |
| Complete; fully verified read-only file(s), nothing worse | `verified` | A2 | **Eligible** (if all else holds) | Not blocked |
| Complete; any hard link, unknown reparse point or identity change | `failed` | B1, B3, B4 | **Withheld** | **Blocked** |
| Incomplete: entry or depth bound exceeded | `unknown` | U1 | **Withheld** | Not blocked |
| Incomplete: unreadable or unclassifiable entry | `unknown` | U2 | **Withheld** | Not blocked |

A distinction runs through the whole policy: an object that was **fully
inspected and verified** but cannot be deleted afterwards (read-only,
locked) is an ordinary cleanup failure (class A). An object or folder
that **could not be fully inspected or classified** means integrity is
not established (class U, or class B where the finding itself is an
integrity failure).

**Phase 2: removal** runs only if phase 1 found nothing that is not
removable. It repeats proof 4 for `F`, and before each removal re-checks
that the entry's parent directory still has the identity the walk
recorded and that the entry's own identity and `nlink` are unchanged.
The first difference, error or new entry stops phase 2:

- **Directory replacement during cleanup** (a parent's or `F`'s identity
  changed, an entry appeared or changed type) → stop, class B1; the final
  verdict is `failed` and the reply is withheld (A-016-01).
- `EBUSY` / sharing violation / `EPERM` on an entry whose identity is
  unchanged (a fully verified object that cannot be deleted now) → stop,
  class A1 or A3; the final verdict stays `verified`.

**[Documented]** Alternate data streams of a removed file or of `F` go
with it; they are not read.

### 6.7 Stale directories, crash and restart

At start-up, after journal replay (one foreground pass, no timer, no
background activity), every entry under `attempts\` and the work root
is classified with the matrix in section 6.10:

| Found | Class (6.10) |
|---|---|
| `a-<id>` with `close` but no `eligibility` (crash after inventory, or during cleanup, before the final decision) | First `eligibility` `false` (`final-evidence-missing`, section 6.5); then housekeeping: cleanup runs once in this pass with every proof, as for a stale folder. Its results do not change the attempt's eligibility |
| `a-<id>` with `workdir`, no `workdir-removed`, attempt closed or resolved, `workdir-final` written | Stale; housekeeping cleanup (6.6) runs once in this pass |
| `a-<id>` with `workdir-cleanup-deferred` (A1, A3) | A: housekeeping cleanup runs once in this pass, with every proof repeated |
| `a-<id>` in class A2 or U | Not cleaned by Boardroom; stays until Eric removes it and acknowledges |
| `a-<id>` of an unresolved attempt | C4 (unresolved processes) |
| `a-<id>` with `workdir-intent` but no `workdir` (crash in between) | C1 (interrupted creation, identity unbound) |
| An entry not in the journal, or not matching `a-<UUID>`, in `attempts\` or the work root | C3 (foreign entry) |
| `a-<id>` with `workdir-quarantined` and no `workdir-ack` | Stays in its class until acknowledged |

A folder name is never reused: names come from fresh UUIDs and `mkdir`
is exclusive. Cleanup is attempted again only in this start-up pass or
by an explicit operator command, never by a timer or loop.

### 6.8 Rollback

- Boardroom never deletes the work root itself, `attempts\` or the
  marker.
- Removing the whole work root is a manual step for Eric, after
  Boardroom is closed and no attempt is unresolved. Then Eric records it
  with an operator command (`workroot-abandoned`). Steps go into
  `docs/readiness/rollback.md` with the implementing assignment.
- Abandoning Option B later needs no change in the homes.

### 6.9 Work-root creation contract (A-015-03)

**Requirement.** Boardroom treats a work root as its own only if it can
prove that **its own creation call** created the folder, with the
private descriptor already in place. An existing folder never silently
becomes Boardroom's.

**Evaluation of creation primitives:**

| Primitive | Exclusive (fails if the folder exists) | Private descriptor at creation | Creates missing parents | Verdict |
|---|---|---|---|---|
| `[System.IO.Directory]::CreateDirectory(path, DirectorySecurity)` (.NET Framework 4.x, the 005A proposal) | **No.** **[Documented]** If the folder exists it returns it successfully, and the descriptor is not applied to it | Only when it creates the folder | Yes, each with inherited (public) permissions | **Rejected.** Its success cannot prove Boardroom created the folder (A-015-03 confirmed) |
| `DirectoryInfo.Create(DirectorySecurity)` | No (same behaviour) | As above | Yes | Rejected |
| PowerShell `New-Item -ItemType Directory` (without `-Force`) | Yes (error if it exists) | **No**: default inherited permissions, to be replaced afterwards | No | Rejected: public-then-replace window (F-005A-1) |
| Node.js `fs.mkdirSync` (non-recursive) | Yes (`EEXIST`) | **No** | No | Rejected for the work root; **used** for `attempts\` and attempt folders, which inherit the protected root's entries |
| Win32 `CreateDirectoryW(path, &securityAttributes)` | **Yes.** **[Documented]** Fails with `ERROR_ALREADY_EXISTS` if the path exists; success means this call created it | **Yes**, in the same call | No (fails with `ERROR_PATH_NOT_FOUND`) | **Meets the requirement** |
| `CreateDirectoryW` called from PowerShell through `Add-Type` (P/Invoke) | Yes | Yes | No | Possible, but compiles C# at run time (writes temporary files, needs the compiler, fails under Constrained Language Mode or application control). Not recommended |

**[Recommendation]** A small, separate, read-mostly native helper
(`boardroom-workroot.exe`), built and pinned like the launcher
(reproducible mingw-w64 build in the cloud, SHA-256 pin, independent
rebuild check), but **not** part of the launcher and with no effect on
ADR-006. Its only write is one `CreateDirectoryW` call with a protected
descriptor built from a fixed SDDL template plus the current user's
SID: `O:<user>D:PAI(A;OICI;FA;;;<user>)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`.
It then opens the new folder with `FILE_FLAG_BACKUP_SEMANTICS |
FILE_FLAG_OPEN_REPARSE_POINT`, reads its file ID, attributes and
security descriptor **through that handle**, and returns them as JSON.
It refuses to run elevated. The decision between this helper and the
`Add-Type` route is E-12.

**Creation sequence** (only by an explicitly authorized command, E-2):

| # | Step | On failure |
|---|---|---|
| C0 | Read-only validation: V1 to V9, G9 on the parent chain, target absent (`lstat` → `ENOENT`), token not elevated | Stop; nothing created |
| C1 | Journal `workroot-intent` (new `rootId`) | Stop; nothing created |
| C2 | Helper: exclusive `CreateDirectoryW` with the private descriptor | `ERROR_ALREADY_EXISTS` (a folder appeared between C0 and C2, or a concurrent creation won) → **refuse**; the folder is not Boardroom's, nothing is written into it, report `EXISTS_NOT_OWNED`. Any other error → stop |
| C3 | Journal `workroot-created` with the helper's `dev`/`ino` | If this write fails the folder exists unbound → recovery R2 |
| C4 | Verify: Node `lstat` identity equals the helper's; contract A from the helper's handle-based read **and** from the probe | Mismatch → class B; stop |
| C5 | Create the marker with `wx` (exclusive), fsync, read back, verify; journal `workroot-marker` | Stop; recovery R3 |
| C6 | `mkdir attempts` (non-recursive, exclusive); verify contract B; journal `workroot-ready` | Stop; recovery R4 |

**Partial and interrupted creation** (classified at every start-up and
by the readiness tool):

| # | Journal state | Disk state | Result |
|---|---|---|---|
| R1 | `workroot-intent` only | Path absent | Nothing happened. A new authorized creation may start with a new `rootId` |
| R2 | `workroot-intent` only | Folder exists | Identity cannot be bound (crash between C2 and C3, or someone else's folder): `EXISTS_NOT_OWNED`. Never adopted, never deleted. Operator removes it by hand and records `workroot-abandoned`, or decides on explicit adoption (below) |
| R3 | `workroot-created` | Folder with the journaled identity, contract A passes, empty or holding only a partial marker | `INCOMPLETE`. Resuming C5 is allowed (only with the same authorization), because creation is proven by the journal and the file ID; a partial marker is **not** overwritten: the root stays `INCOMPLETE` and needs the operator |
| R4 | `workroot-marker` | Marker valid, `attempts\` absent | `INCOMPLETE`; resume C6 with the same authorization |
| R5 | Any state | Identity differs from the journal, or contract A fails | Class B; operator |
| R6 | `workroot-ready` | All checks pass | `OK` |

`INCOMPLETE` and `EXISTS_NOT_OWNED` block every launch. Rollback is
manual (6.8); Boardroom never deletes the folder it created.

**Adoption.** Taking over a folder that Boardroom did not provably
create (L4, or R2) would be a separate operation with its own explicit
authorization, its own checks (contract A, empty, owner = Eric) and a
journal entry naming it as adopted. **[Recommendation]** Not offered in
the first implementation; the `ADOPTABLE` status of 005A is withdrawn.

### 6.10 Severity-based quarantine policy (A-015-05, revised E-6)

Replaces the 005A blanket rule ("quarantined folders do not block").
Every row keeps attempt accounting: the attempt stays counted whatever
its class. "Reply eligible?" refers to the **final** decision of the
original attempt (section 6.5). Conditions found later by housekeeping
change only the blocking and operator columns, never that decision.

**Class A: ordinary cleanup failures.** The object was fully inspected
and verified (complete inventory, provisional verdict `verified`); only
its removal failed or would need a forbidden attribute change. The final
verdict is `verified`.

| Condition | New launches blocked? | Reply eligible? | Cleanup again? | Operator action | Journal | Recovered when |
|---|---|---|---|---|---|---|
| A1 Locked file (sharing violation, for example antivirus or indexer holding a handle after the job reported empty) | No | **Yes**, if all else holds (final verdict `verified`) | Yes: once at the next start-up pass, or on operator command, with every proof repeated | None unless it persists over 3 passes; then reported for manual removal | `workdir-cleanup-deferred` `locked` | `workdir-removed` |
| A2 Read-only file (fully verified, `nlink = 1`) | No | **Yes**, if all else holds | **No** (would need an attribute change, which is forbidden) | Eric removes the folder by hand, then acknowledges | `workdir-cleanup-deferred` `read-only` | `workdir-ack` after manual removal (the next pass confirms the folder is gone) |
| A3 Transient deletion error (`EPERM`, `EBUSY`, I/O error) during phase 2, identities unchanged | No | **Yes**, if all else holds | Yes, as A1 | As A1 | `workdir-cleanup-deferred` `transient` | `workdir-removed` |

A class A folder holds provider-written content in a private folder;
it is a residue (confidentiality housekeeping), not an isolation risk to
later attempts, which use new sibling folders. **[Recommendation]** More
than 20 class A folders at once block new launches until reduced, so
residue cannot grow without notice.

*(005A.1's A4, "inventory bound exceeded", is moved to class U1: an
incomplete inventory cannot establish integrity, A-016-02.)*

**Class U: integrity not established (incomplete inventory, 005A.2).**
Nothing is known to be wrong, but the attempt folder could not be fully
inspected, so `verified` cannot be reached. The final verdict is
`unknown`.

| Condition | New launches blocked? | Reply eligible? | Cleanup again? | Operator action | Journal | Recovered when |
|---|---|---|---|---|---|---|
| U1 Inventory entry bound or depth bound exceeded | No | **No** (withheld) | No (Boardroom cannot inspect it fully, so it never removes anything in it) | Eric removes the folder by hand, then acknowledges | `workdir-integrity` `unknown`, `workdir-quarantined` `U` `bounded-entries` or `bounded-depth`, `workdir-final unknown` | `workdir-ack`; the next pass finds the folder gone |
| U2 Unreadable or unclassifiable entry (read error of any kind, unknown object type, name not representable) | No | **No** (withheld) | No | As U1 | As U1, reason `unreadable` or `unclassifiable` | As U1 |

Class U folders count toward the residue threshold of class A (more than
20 block new launches). Where an incomplete inventory also reveals an
integrity finding (for example an unknown reparse point before the bound
was reached), class B applies.

**Class B: integrity failures.**

| Condition | New launches blocked? | Reply eligible? | Cleanup again? | Operator action | Journal | Recovered when |
|---|---|---|---|---|---|---|
| B1 Identity change of the attempt folder, `attempts\` or the work root (before launch, after the attempt, or during phase 2 cleanup of the original attempt) | **Yes** | **No** (withheld; for a pre-launch change the attempt never launched). Found only by later housekeeping: the earlier final decision stands | No | Inspect, remove by hand, acknowledge; if the work root itself changed, the root is unusable until re-validated | `workdir-quarantined` `B` `identity` | `workdir-ack`, and the work root passes contracts A and B again |
| B2 Owner or permission change (contract A, B or C fails after it passed) | **Yes** | **No** | No | As B1 | `workdir-quarantined` `B` `permissions` | As B1 |
| B3 Unexpected reparse behaviour: unknown reparse type, a reparse point where none may be, or a link whose removal cannot be confirmed | **Yes** | **No** (withheld and blocked, A-016-02) | No | As B1 | `workdir-quarantined` `B` `reparse` | As B1 |
| B4 Hard-linked file (`nlink > 1`) inside the attempt folder | **Yes** | **No** | No | As B1 | `workdir-quarantined` `B` `hard-link` | As B1 |
| B5 Unverifiable directory ownership (proofs 1 to 5 of 6.6 cannot be established) or unverifiable containment (existing `unknown` containment status) | **Yes** (containment: already blocks through the registry) | **No** | No | As B1; containment via the existing resolution path | `workdir-quarantined` `B` `unverifiable` | As B1, plus the existing `resolved` entry for containment |

**[Recommendation]** All class B conditions block, because each means
the private structure or the provider's behaviour no longer matches
what was proven. An alternative (block only for B1, B2 and B5; withhold
the reply but do not block for B3 and B4, which concern content the
provider created) is offered in E-6.

**Class C: recovery conditions.**

| Condition | New launches blocked? | Reply eligible? | Cleanup again? | Operator action | Journal | Recovered when |
|---|---|---|---|---|---|---|
| C1 Interrupted attempt-folder creation (`workdir-intent`, no `workdir`) | No (never dispatched; F-003) | Not applicable (no launch) | No (identity unbound) | Inspect, remove by hand, acknowledge | `workdir-quarantined` `C` `unbound` | `workdir-ack`; next pass finds it gone |
| C2 Interrupted work-root creation (R2 to R4 in 6.9) | **Yes** (no usable root) | Not applicable | No | R3/R4: resume with authorization; R2: manual removal | work-root journal state | `workroot-ready` or `workroot-abandoned` |
| C3 Foreign entry in the work root or `attempts\`, or a folder with missing journal evidence | **Yes** (the root is supposed to be Boardroom-only and private) | Not applicable | No (never touched) | Inspect; remove by hand; acknowledge | `workdir-quarantined` `C` `foreign` (by entry count, no names) | `workdir-ack` and next pass finds no foreign entry |
| C4 Unresolved processes of an attempt | **Yes** (existing registry rule) | **No** | No until resolved | Existing resolution and acknowledgement | Existing `unresolved` | Existing `resolved`; then the folder goes through normal cleanup |
| C5 Crash after `close` and before `eligibility` (after inventory, or during cleanup) | No (the attempt's processes are accounted for by the existing registry rules) | **No**: `eligibility` `false`, `final-evidence-missing` | Housekeeping only (section 6.7) | None, unless housekeeping finds a class B, U or C condition | `eligibility` written at start-up | Immediately; housekeeping proceeds by its own class |

No class ever leads to an automatic retry of a provider attempt.

---

## 7. Confidentiality, security and privacy (E)

### 7.1 Runtime artifacts

| Where | What may exist | Retention [Recommendation] |
|---|---|---|
| Attempt folder | Whatever the provider writes into its working directory (tool output, scratch files, possibly copies of prompt material) | Removed by the attempt's own cleanup, before its final eligibility is decided (E-5). Class A, U and B folders stay until resolved (section 6.10) |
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
the failure is journaled and shown, with the handling of its severity
class (section 6.10); the operator can remove it by hand. Boardroom never
changes attributes or permissions to force a removal. A class A residue
is not an isolation risk to later attempts, which use new sibling
folders.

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

Revised in 005A.1 (A-015-06 and the matrix additions). Identifiers from
005A are kept; RW-W15 is merged into RW-W18 (section 8.5).

### 8.1 Evidence classes

| Class | What it is | Where | Can establish | Cannot establish | Authorization |
|---|---|---|---|---|---|
| **EC-1** Read-only environmental inspection | Section 9 commands: read permissions, attributes, drive types, settings | Eric's PC, PowerShell 5.1 | Documented defaults hold or differ on Eric's PC; inputs for the location decision (E-1) | Any **behaviour**: whether creation is exclusive, whether a folder can be renamed while in use, how a junction is removed, how anything interacts with containment | A reviewed assignment asking Eric to run them |
| **EC-2** Offline simulated tests | Synthetic fixtures; injected probe output (SDDL strings, attributes); Linux file system | Cloud (Linux) | Parsing, classification, journal logic, state machines, decision rules, Linux-equivalent file operations | Anything specific to Windows or NTFS | The implementing assignment |
| **EC-3a** Native controlled mutation tests, **no permission change** | Boardroom test suite creates disposable synthetic fixtures (folders, files, junctions, file links where allowed, hard links, read-only attribute on fixture files, handles held open) under its own temporary fixture folder, and removes only them | Eric's PC (`npm.cmd run test:readiness` / `test:all`) | NTFS and Windows behaviour of the operations Boardroom performs | Behaviour of a real work root in Eric's chosen location | The implementing assignment's Windows run |
| **EC-3b** Native fixture tests **that set permissions** | As EC-3a, but some fixtures get explicit security descriptors (protected private DACL, extra entries, null or empty DACL, deny entries) through the creation helper | Eric's PC | Contract A to C behaviour, exclusive creation, collision and interruption handling on NTFS | The real location's inherited parent permissions | **Separate explicit authorization** (a permission setting, even on disposable fixtures) |
| **EC-4** Native integration with the real work root | Creation of the work root in Eric's chosen location; fake-provider attempts through the containment launcher | Eric's PC | End-to-end behaviour in the real location, containment interaction, timing | Provider behaviour | E-1 decided, E-2 authorized, and EC-1 evidence reviewed first (F-005A-1) |
| **EC-5** Provider behaviour verification | Real provider commands | Eric's PC, M0B | Session persistence, memory, loaders (section 7.5) | — | **Not authorized** (M0B) |

**Claims and the test that establishes each** (A-015-06):

| Claim | Not established by | Established by |
|---|---|---|
| `C:\` and `%ProgramData%` default permissions on Eric's PC | — | EC-1 (RW-W01) |
| A standard user may create a top-level folder | EC-1 shows the permission entry only | EC-4 (RW-W04) |
| Exclusive creation refuses an existing folder | EC-1 | EC-3b (RW-W25) |
| The private descriptor is in place at creation, children inherit it | EC-1 | EC-3b (RW-W19), then EC-4 (RW-W04, RW-W05) |
| A folder in use as a current directory cannot be renamed or deleted | EC-1 | EC-3a (RW-W09, RW-W09b) |
| Junction and link removal does not touch the target | EC-1 | EC-3a (RW-W14) |
| Hard links and read-only files are left untouched | EC-1 | EC-3a (RW-W23, RW-W24) |
| Working-directory changes do not weaken containment | EC-1, EC-3a | EC-4 (RW-W11, RW-W17) |
| Provider sessions are isolated | Any directory test | EC-5 (M0B) |

### 8.2 Steps referred to

S1 to S6 are the implementation steps of section 11.

### 8.3 Offline simulated tests (EC-2, cloud, Linux)

All rows: environment cloud (Linux); authorization = the step's
assignment; evidence = test output in the step's review packet. "Pre"
lists preconditions.

| # | Check (pre) | Expected result | Step |
|---|---|---|---|
| RW-L01 | `--work-root` absent | `NOT_CONFIGURED`; isolation `UNAVAILABLE`; missing prerequisite listed; no provider at the top level | S2 |
| RW-L02 | `--work-root` relative, UNC, `\\?\`, ADS, reserved name, `..`, trailing dot or space, too long | `INVALID`, specific reason each | S2 |
| RW-L03 | `--root` with and without `--work-root` | `--root` sets only the providers root; existing `--root` tests unchanged | S2 |
| RW-L04 | Work root inside or containing profile, `C:\Users`, `%LOCALAPPDATA%`, repository, providers root, home, personal provider folder (Windows paths simulated) | `INVALID` each | S2 |
| RW-L05 | Real path differs from lexical path (simulated short name, link) | `INVALID` | S2 |
| RW-L06 | Each of the 14 names in an ancestor (confined fixture, R24 pattern) | `CONTAMINATED`; never `personal-home` outside the profile | S2 |
| RW-L07 | `.git` folder and `.git` file in an ancestor | `CONTAMINATED` | S2 |
| RW-L08 | Symbolic link as work root, as `attempts\`, as an ancestor | `INVALID` | S2 |
| RW-L09 | Injected `ReparsePoint` attribute on an ancestor that `lstat` reports as a plain folder | `INVALID`; access list not read for that path | S2 |
| RW-L10 | Injected SDDL for contract A: exact private set; extra Users / Authenticated Users / Everyone / INTERACTIVE / CREATOR OWNER / OWNER RIGHTS / unknown SID; inheritance not protected; inherited entry on the root; `IO` or `NP` flags; owner Administrators or other | Only the exact set passes; each other case `INVALID` (not private or not usable, as specified in 5.5) | S2 |
| RW-L11 | Parent missing; `lstat` error; probe timeout; probe unavailable | `INVALID`, `UNCERTAIN`, `UNCERTAIN`, `UNCERTAIN` | S2 |
| RW-L12 | Marker missing, malformed, other schema, unknown field; non-empty unmarked root; empty unmarked root | Strict, as the homes marker; non-empty → `FOREIGN`; empty unmarked → `EXISTS_NOT_OWNED` (no `ADOPTABLE`) | S2 |
| RW-L13 | Successful fake attempt with a fixture work root | Journal entries in the order of 6.2 and 6.3; folder removed | S5 |
| RW-L14 | Pre-created `a-<id>` (forced id collision via test hook) | `EEXIST` → `unsupported`, budget consumed, no retry, existing folder untouched | S5 |
| RW-L15 | Two attempts concurrently, same run and two runs | Distinct folders; exclusive creation | S5 |
| RW-L16 | Test hook swaps the attempt folder between 5b and 5c; and after launch | Launch refused (`workdir-identity`); post-attempt swap → integrity `failed`, class B1, reply withheld | S5 |
| RW-L17 | File placed in the attempt folder before 5c | `workdir-not-empty`, no launch | S5 |
| RW-L18 | Timeout, Stop, unexpected exit scenarios | Integrity checked; cleanup only after containment; correct outcomes | S5 |
| RW-L19 | Crash host faults before `workdir-intent`, between intent and `workdir`, after `workdir`, after `dispatch`, after spawn | Classified per 6.7; no automatic deletion when identity is unbound (C1) | S5 |
| RW-L20 | Leftover folders of closed, verified attempts at start-up | Removed once in the start-up pass; no reuse | S5 |
| RW-L21 | Attempt folder holding a symbolic link to an external sentinel folder | Link removed; sentinel content, mode and timestamps unchanged | S5 |
| RW-L22 | Identity mismatch, foreign name, missing journal entry, unresolved attempt | No deletion; classes B1, C3, C3, C4 | S5 |
| RW-L23 | Inventory **entry** bound exceeded (fixture with more than the entry limit) | Walk stops; nothing removed; class U1; provisional and final verdict `unknown`; reply withheld; launches not blocked; attempt counted | S5 |
| RW-L24 | Final verdict `failed` or `unknown` | `eligibility` `false`; reply ineligible; attempt counted | S5 |
| RW-L25 | Replay of a pre-005 journal; torn final `workdir*` entry | Valid; existing F-004 behaviour | S5 |
| RW-L26 | TA-1: `UNCERTAIN` fixture | No next action recommends `--root`; text names the runtime work root; R23 item text updated | **S1** |
| RW-L27 | `GIT_DIR`, `GIT_WORK_TREE` in the parent environment | Absent from the child environment | S5 |
| RW-L28 | `npm run test:all`, `npm run typecheck` | Pass, apart from documented expectation changes | Every step |
| **RW-L29** | Grok: mount points and volume GUID paths. Work root given as `\\?\Volume{GUID}\...`; a junction (mount point) to a volume as work root or ancestor (lstat simulated); `DriveInfo` simulated for a folder-mounted volume | Volume GUID path `INVALID` (V1); mount point `INVALID` (V7, both detections); no access list read through it | S2 |
| **RW-L30** | Protected root with correctly inherited children: injected SDDL for contract A on the root and contract B/C on `attempts\` and `a-<id>` | All pass; usable | S2 (parser), S5 (lifecycle) |
| **RW-L31** | Unexpected inherited access: an extra inherited entry on `attempts\` or `a-<id>`; protection enabled on a child; an explicit entry on a child | `INVALID` (contract B or C); in the lifecycle, class B2 | S2, S5 |
| **RW-L32** | Null DACL (`D:NO_ACCESS_CONTROL`); empty DACL (`D:P` with no entries); DACL absent; truncated SDDL | `INVALID` not private; `INVALID` not usable; `UNCERTAIN`; `UNCERTAIN` | S2 |
| **RW-L33** | Insufficient owner rights and denies: current user lacks `FA`; a deny entry for the user, for a group of the user, for another principal; an object or callback entry | Not usable → `INVALID`; any deny or unknown entry type → `UNCERTAIN` | S2 |
| **RW-L34** | Ancestor permissions (G9): another principal with `DELETE`, `WRITE_DAC`, `WRITE_OWNER` on an ancestor, or `FILE_DELETE_CHILD` on the parent of the next folder; inherit-only entries on the ancestor | First group `INVALID`; inherit-only entries ignored for the ancestor itself | S2 |
| **RW-L35** | Hard-linked external sentinel: a file in the attempt folder hard-linked to a sentinel outside the work root (Linux hard link) | Inventory reports `nlink > 1`; nothing removed; class B4; reply withheld; sentinel content, mode, link count and timestamps unchanged | S5 |
| **RW-L36** | Read-only cleanup refusal: injected read-only attribute on a fully verified fixture file (`nlink = 1`) | File not removed; no attribute change attempted (spy on every file-system call); class A2; final verdict `verified`; reply **eligible** if all else holds | S5 |
| **RW-L37** | Concurrent work-root creation collision: simulated helper returns `ERROR_ALREADY_EXISTS`; two creation commands racing on a fixture path | Refused, `EXISTS_NOT_OWNED`; nothing written into the folder; exactly one `workroot-created` at most | S3 |
| **RW-L38** | Interrupted creation before marker completion: faults after C1, C2, C3, during C5 (partial marker), after C5 | R1 to R5 of 6.9 exactly; no overwrite of a partial marker; launches blocked while `INCOMPLETE` | S3 |
| **RW-L39** | Quarantine severity and recovery: one fixture per row of 6.10 (classes A, U, B, C) | Blocking, final eligibility, retry and acknowledgement exactly as the matrix; no provider retry | S5 |
| **RW-L40** | Integrity failure discovered during phase 2 cleanup: test hook swaps a subfolder or `F` between inventory and removal, and between two removals | Stop; class B1; nothing removed after the swap; provisional `verified` becomes final `failed`; reply withheld; launches blocked | S5 |
| **RW-L41** | Crash after inventory but before final eligibility: crash host fault after `workdir-integrity`, before phase 2 | At start-up `eligibility` `false` (`final-evidence-missing`); mandatory checks not re-run; housekeeping cleanup in the same pass; reply never released; attempt counted | S5 |
| **RW-L42** | Crash during cleanup: fault after some removals in phase 2, before `workdir-final` | As RW-L41; housekeeping repeats every proof and removes only proven entries; its result does not change eligibility | S5 |
| **RW-L43** | Inventory **depth** bound exceeded (fixture nested deeper than the limit) | As RW-L23, reason `bounded-depth` | S5 |
| **RW-L44** | Unreadable inventory entry (injected `lstat` or attribute-read error, transient and permanent) and unclassifiable entry (unknown type) | Class U2; final `unknown`; nothing removed; reply withheld; launches not blocked | S5 |
| **RW-L45** | Verified object with an ordinary deletion failure: injected sharing violation on one fully verified file in phase 2 | Phase 2 stops; class A1; final verdict `verified`; reply eligible if all else holds; housekeeping removes it at the next pass; eligibility unchanged by that pass | S5 |
| **RW-L46** | Reply withheld from downstream context until final eligibility is durable: fault injection between `workdir-final` and `eligibility`, and an append failure of `eligibility` | The reply is never visible to history assembly, agent context, peer critique or summary input before a durable `eligibility: true`; after the fault it is never released | S5 (lifecycle); the M1 consumer side is re-tested in M1 |
| **RW-L47** | Attempt accounting in every outcome: parametrized over success, each class A, U, B and C condition, crashes (RW-L41, RW-L42), timeout and Stop | Exactly one budget unit per reserved attempt; no provider retry in any case | S5 |
| **RW-L48** | Housekeeping after final eligibility finds an integrity condition (test hook changes identity before the start-up pass) | Class B1 journaled; launches blocked; the attempt's earlier `eligibility` entry unchanged | S5 |

### 8.4 Native Windows tests [Eric's PC]

"Evidence" means what Eric keeps and supplies, after the sanitization
check (RW-W16). The Boardroom test runs remove only their own
fixtures.

| # | Check (pre) | Expected result | Class | Authorization | Evidence | Step |
|---|---|---|---|---|---|---|
| RW-W01 | Section 9 commands (none) | Output supplied; documented defaults confirmed or differences recorded | EC-1 | Read-only run requested by an assignment | Sanitized console output | S2 (before S4; F-005A-1) |
| RW-W02 | Readiness without `--work-root` (S2 code) | `NOT_CONFIGURED`; the profile `CLAUDE.md` no longer drives the verdict | EC-1 | As above | Sanitized readiness report | S2 |
| RW-W03 | Readiness with `--work-root` set to an absent folder under `C:\` | `ABSENT`; ancestors and `C:\` checked (G9) | EC-1 | As above | Report | S2 |
| RW-W04 | Real work-root creation in Eric's chosen location (EC-1 reviewed; E-1, E-2 decided) | Created by the exclusive helper call; owner Eric; contract A; marker; `attempts\` contract B; journal R6 | EC-4 | **E-2 authorization** | Report, journal excerpt (ids only) | S4 |
| RW-W05 | `attempts\` and a test attempt folder in the real root | Contract B and C: no explicit entries, exactly the three inherited; file IDs stable across two reads | EC-4 | As RW-W04 | Report | S4 |
| RW-W06 | Other local accounts (only if one exists; else recorded as not testable) | No entry grants that account anything (read-only review of the real root) | EC-1 after S4 | Read-only | Report | S4 |
| RW-W07 | Readiness against a folder with default inherited permissions that already exists (skipped if none) | Refused as not private | EC-1 | Read-only | Report | S2 |
| RW-W08 | Junction as work root and as ancestor (fixture) | `INVALID` | EC-3a | Step authorization | Test output | S2 |
| RW-W09 | Rename and delete of an attempt folder while a fake process uses it as current directory (fixture) | Refused by Windows | EC-3a | Step authorization | Test output | S5 |
| RW-W09b | Rename of the **parent** of a folder in use as a current directory (fixture) | Result recorded (refused or allowed); the design relies on permissions either way | EC-3a | Step authorization | Test output | S5 |
| RW-W10 | Probe reports `ReparsePoint` for a junction and is clean for a plain folder; access list not read for the junction | As stated | EC-3a | Step authorization | Test output | S2 |
| RW-W11 | Fake attempts through the launcher with attempt folders in the real root | Containment verdict ACCEPTED 21/21; folders created, verified, removed | EC-4 | Step authorization (after S4) | `verify:windows` summary | S6 |
| RW-W12 | Timing: revalidation duration; revalidation end to spawn return; spawn to `ready` | Recorded and reviewed (section 5.8); revalidation under 3 seconds **[Recommendation]** | EC-3a, repeated in EC-4 | Step authorization | Timing table | S5, S6 |
| RW-W13 | Crash host on Windows: stale folders after a crash; start-up pass | As RW-L19, RW-L20 | EC-3b (needs a private fixture root) | EC-3b authorization | Test output | S5 |
| RW-W14 | Junction and file symbolic link (where creatable without elevation) inside an attempt folder, pointing to a sentinel | Link removed; sentinel content, attributes and access list unchanged (compared before and after) | EC-3a | Step authorization | Test output with before/after digests | S5 |
| RW-W15 | **Merged into RW-W18** (section 8.5) | — | — | — | — | — |
| RW-W16 | Sanitization of all reports and logs | No user name, no SID of Eric, no full path, no 64-hex value | Review | — | Scan result | Every step |
| RW-W17 | `npm.cmd run test:all`, `npm.cmd run verify:windows` | Same results as run 2 and run 4 apart from documented changes | EC-3a / EC-4 | Step authorization | Summaries | S5, S6 |
| **RW-W18** | Grok: locked file after the job reports empty. A separate fixture process **outside** the job (standing in for antivirus or the indexer) holds a file in the attempt folder open without delete sharing; also the impossible in-job case forced through a hook (former RW-W15) | Class A1: folder kept, `workdir-cleanup-deferred`; final verdict `verified`, reply eligible if all else holds; removed at the next housekeeping pass after the handle closes; no force, no attribute change | EC-3a | Step authorization | Test output | S5 |
| **RW-W19** | Protected root with correctly inherited children, on a fixture created by the helper | Contract A on the fixture root; B and C on children, read through both the helper handle and the probe | EC-3b | **EC-3b authorization** | Test output | S3 |
| **RW-W20** | Unexpected inherited access: fixture root created with an extra inheritable entry (for example Users read) | Children fail contract B/C; root fails A | EC-3b | EC-3b authorization | Test output | S3 |
| **RW-W21** | Null DACL and empty DACL fixtures | Not private; not usable (as RW-L32), confirming the probe's SDDL on real NTFS | EC-3b | EC-3b authorization | Test output | S3 |
| **RW-W22** | Insufficient owner rights and deny entries: fixtures with the user's entry missing, a deny entry, an `OWNER RIGHTS` entry | Not usable or `UNCERTAIN` as RW-L33 | EC-3b | EC-3b authorization | Test output | S3 |
| **RW-W23** | Hard-linked external sentinel: a fixture file in an attempt folder hard-linked to a sentinel outside the fixture work root | Not removed; class B4; sentinel content, attributes, access list and link count unchanged | EC-3a | Step authorization | Before/after digests | S5 |
| **RW-W24** | Read-only cleanup refusal: a fixture file with the read-only attribute (set by the test on its own fixture file); also hard-linked to an external read-only sentinel | Fully verified read-only file: not removed, class A2, reply eligible; hard-linked case: class B4, reply withheld, launches blocked; no attribute changed on either | EC-3a | Step authorization | Before/after attributes | S5 |
| **RW-W25** | Concurrent work-root creation collision: two helper calls on one fixture path; and a folder pre-created by the test | Exactly one creation succeeds; the other, and the pre-created case, `EXISTS_NOT_OWNED`; nothing written into the pre-created folder | EC-3b | EC-3b authorization | Test output | S3 |
| **RW-W26** | Interrupted creation before marker completion (fault points C2 to C5 on a fixture) | R1 to R5 classification as RW-L38, on NTFS | EC-3b | EC-3b authorization | Test output | S3 |
| **RW-W27** | Quarantine severity and recovery on NTFS: one fixture per class (A1, A2, U1, U2, B1, B3, B4, C1, C3, C5) | As the 6.10 matrix, including final eligibility | EC-3b (private fixture root) | EC-3b authorization | Test output | S5 |
| **RW-W28** | Directory identity replacement during cleanup on NTFS (rename-swap of a subfolder between inventory and removal) | Stop; class B1; nothing removed after the swap | EC-3a | Step authorization | Test output | S5 |
| **RW-W29** | Grok: a junction to a volume GUID path as ancestor (only if creatable without elevation; otherwise recorded as not testable and covered by RW-L29) | `INVALID` | EC-3a | Step authorization | Test output | S2 |
| **RW-W30** | Crash during cleanup on NTFS (crash host on a private fixture root, fault in phase 2) | As RW-L42 on NTFS | EC-3b | EC-3b authorization | Test output | S5 |

### 8.5 Overlap review

| New item | Overlaps | Resolution |
|---|---|---|
| Grok RW-W18 (locked files after job empty) | 005A RW-W15 (locked file, hook) | Merged into RW-W18; RW-W15 kept as a retired number so earlier references stay traceable |
| Grok RW-L29 (mount points, volume GUID paths) | RW-L02 (UNC, `\\?\`), RW-L08 (links) | Kept separate: L29 covers the volume-specific forms; L02 and L08 unchanged |
| Protected root with inherited children | RW-W05 (real root) | RW-L30 (parser), RW-W19 (fixture, S3) added; RW-W05 now expects contract B/C explicitly |
| Unexpected inherited access | RW-L10 (root entries) | RW-L10 limited to the root; RW-L31 and RW-W20 cover children |
| Null and empty DACLs | — | RW-L32, RW-W21 |
| Insufficient owner rights | RW-L10 (partly) | RW-L33, RW-W22 |
| Hard-linked sentinels | RW-L21, RW-W14 (symbolic links only) | RW-L35, RW-W23 |
| Read-only cleanup refusal | — | RW-L36, RW-W24 |
| Concurrent creation collision | RW-L14, RW-L15 (attempt folders) | RW-L37, RW-W25 (work root) |
| Interrupted creation before marker | RW-L19 (attempt folders) | RW-L38, RW-W26 (work root) |
| Quarantine severity and recovery | RW-L22 | RW-L39, RW-W27 |
| Identity replacement during cleanup | RW-L16 (before and after launch) | RW-L40, RW-W28 (005A.2: RW-L40 now also asserts final `failed` and withheld reply) |
| 005A.2: crash before final eligibility, crash during cleanup | RW-L19 (crashes up to spawn) | RW-L41, RW-L42, RW-W30 |
| 005A.2: entry and depth bounds | RW-L23 (both bounds, former A4) | RW-L23 limited to the entry bound; RW-L43 depth bound |
| 005A.2: unreadable inventory entry | — | RW-L44 |
| 005A.2: verified object, ordinary deletion failure | RW-L36 (read-only), RW-W18 (locked) | RW-L45 (phase 2 sharing violation); RW-L36 and RW-W18 now assert eligibility |
| 005A.2: release gate and accounting | RW-L24 | RW-L46 (gate), RW-L47 (accounting), RW-L48 (housekeeping never changes eligibility) |
| Ancestor rename while in use | RW-W09 (folder itself) | RW-W09b |
| Ancestor delete rights (G9) | — | RW-L34 |

### 8.6 Existing evidence that is **not** repeated, and why some is

| Existing evidence | Re-run? | Reason |
|---|---|---|
| M0A containment run 4 (21/21) | **Yes, as RW-W11 / RW-W17** | The launch path's working directory and pre-launch steps change in `spawn-attempt.ts`; the launcher binary does not change |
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

**What these steps can and cannot establish** (A-015-06): they are
evidence class EC-1 (section 8.1). They show the permissions, attributes
and settings that exist on Eric's PC, and so confirm or contradict the
documented defaults behind section 4. They **cannot** establish actual
folder creation behaviour, exclusive creation, rename locking, junction
removal, hard-link handling or any interaction with containment; those
need the EC-3a, EC-3b and EC-4 tests named in section 8.1.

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
| New: `native/win-workroot/` (separate from the launcher) | Small pinned helper: exclusive `CreateDirectoryW` with the private descriptor, handle-based readback (file ID, attributes, descriptor), refuses elevation; reproducible build and SHA-256 pin like the launcher (E-12) |
| New: work-root creation module and command | Creation contract C0 to C6, work-root journal, recovery R1 to R6 (section 6.9) |
| New: SDDL parser and contract evaluator | Contracts A to D, rules G1 to G9 (section 5.5) |
| `src/m0/spawn-attempt.ts` | Steps 4c, 5a to 5c, 8, 9 of section 6.3; `mkdtempSync` replaced by exclusive `mkdir` of `a-<attemptId>` |
| `src/m0/attempt-registry.ts` | `workdir*` journal entries, replay validation, recovery classification (6.7) |
| `src/m0/types.ts` | `blocked_isolation` outcome; `workdirIntegrity` in `AttemptResult` |
| New: `src/m0/attempt-workdir.ts` | Creation, identity binding, revalidation, cleanup walker |
| `tools/diagnostics/*`, `test/fixtures/crash-host.ts`, `test/m0a/helpers.ts` | Pass a validated fixture work root; new crash points |
| New tests | Readiness R25+ (RW-L01 to RW-L12, RW-L26, RW-L29 to RW-L34, RW-L37, RW-L38), M0A T42+ (RW-L13 to RW-L25, RW-L27, RW-L35, RW-L36, RW-L39 to RW-L48), native fixture tests (section 8.4) |
| `tools/diagnostics/report.ts` | `ASSIGNMENT_ID`, tool version |
| Unchanged | `native/win-job-launcher/*` (no launcher change), billing guard, containment verdict logic |

---

## 11. Proposed implementation sequence

Each step is a separate assignment for the Architect to number. None is
authorized by this proposal. Read-only validation, real work-root
creation and the harness lifecycle are **never combined in one
authorization**.

| Step | Content | Creates a real work root? | Changes permissions? | Native Windows evidence | Depends on |
|---|---|---|---|---|---|
| **S1** | **TA-1** wording and regression (3.6, RW-L26) | No | No | None required (picked up by the next native run) | — |
| **S2** | Work-root configuration and **read-only** validation in the readiness tool: `--work-root`, V1 to V12, contracts A to D and G1 to G9 (SDDL parser), probe extensions (attributes, SDDL, token SIDs), report section, `NOT_CONFIGURED`, `--init` stops planning the legacy work directory | No | No | EC-1: RW-W01 to RW-W03, RW-W07; EC-3a: RW-W08, RW-W10, RW-W29 | S1 (or merged with S1) |
| **S3** | Creation helper (source, reproducible build, pin) and its **fixture** tests; creation contract C0 to C6, recovery R1 to R6 on fixtures | No | **Yes, on disposable fixtures only** (EC-3b) | EC-3b: RW-W19 to RW-W22, RW-W25, RW-W26 | S2; E-12 decided; EC-3b authorization |
| **S4** | **Real work-root creation** on Eric's PC in the chosen location | **Yes** | **Yes** (private descriptor at creation) | EC-4: RW-W04 to RW-W06 | S2 native evidence reviewed (F-005A-1); S3 accepted; E-1, E-2 decided; explicit authorization |
| **S5** | Harness attempt lifecycle in `src/m0` (sections 6.2 to 6.10): cloud tests RW-L13 to RW-L25, RW-L27, RW-L30, RW-L31, RW-L35, RW-L36, RW-L39 to RW-L48; native fixture tests | No | Only for the EC-3b rows (RW-W13, RW-W27, RW-W30), which reuse S3's fixture authorization | EC-3a: RW-W09, RW-W09b, RW-W12, RW-W14, RW-W18, RW-W23, RW-W24, RW-W28; EC-3b: RW-W13, RW-W27, RW-W30 | Cloud part: S2 (shared validation module) only; native EC-3b part: S3 |
| **S6** | Integration evidence with the real root; documentation; ADR-007 acceptance request | Uses S4's root | No | EC-4: RW-W11, RW-W12, RW-W17 | S4, S5 |

**Which steps need no real work root and no permission change:** S1, S2
and the cloud and EC-3a parts of S5. S3 needs a permission-setting
authorization limited to disposable fixtures. Only S4 creates the real
work root, and only S4 and S6 use it.

**Dependency notes.** S5's cloud work can proceed in parallel with S3
and S4, but per the project rules parallel development needs explicit
authorization and must not touch the same files; the recommended order
is S1 → S2 → S3 → S5 → S4 → S6 (S4 placed late, so the real folder is
created only once the lifecycle that uses it is ready). M0B stays
unauthorized throughout.

---

## 12. Proposed ADR-005 revisions (status stays **Proposed**)

**[Recommendation]** Keep ADR-005 for the provider homes and move the
runtime work-root rules into a new **ADR-007 "Runtime work root and
per-attempt working directories" (Proposed)**, created by the step S2
assignment (E-8). ADR-005 then changes as follows. **None of these edits
is applied in 005A or 005A.1**; the ADR file only gains a pointer to this section.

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

Revised in 005A.1. The Architect's current preferences are shown; they
are recommendations, not approvals. No filesystem location is approved.

| # | Decision | Options | Claude's recommendation | Architect (current) |
|---|---|---|---|---|
| E-1 | Runtime work-root location | (a) a new top-level folder on the system drive, name chosen by Eric; (b) a folder on another fixed NTFS drive; (c) defer | **(a)**, **conditional on** the EC-1 read-only evidence (RW-W01) confirming the documented `C:\` defaults on Eric's PC | Top-level system-drive folder, conditional on evidence |
| E-2 | May Boardroom, in a later assignment (S4), create that folder with a private descriptor **at creation** (exclusive; never public-then-replaced; no elevation)? Separately: may S3 set permissions on disposable test fixtures? | (a) yes, each by its own authorization; (b) no | **(a)**, as two separate authorizations | Private descriptor at creation, separately authorized |
| E-3 | Who may access the work root | (a) Eric's account, SYSTEM, Administrators; (b) Eric's account and SYSTEM only | **(a)** | (a) |
| E-4 | Confidentiality against other local accounts | (a) mandatory (refuse non-private folders); (b) warning only | **(a)** | Mandatory |
| E-5 | Retention of attempt folders | (a) remove after each attempt once integrity is decided; (b) keep the last N | **(a)** | Remove after completion |
| E-6 | Quarantine policy (**revised**; 005A.2 adds class U and final eligibility) | (a) severity-based matrix of section 6.10: class A eligible, class U withheld without blocking, all class B conditions withheld and blocking; (b) the same, but B3 and B4 (reparse points or hard links the provider created inside its own folder) withhold the reply without blocking; (c) the 005A blanket rule (withdrawn) | **(a)**; (b) is acceptable if blocking proves impractical | Severity-based policy |
| E-7 | How attributes, owner and permissions are **read** | (a) extend the existing read-only PowerShell probe (SDDL text, attributes, token SIDs); (b) the native helper for reads as well | **(a)** where sufficient (all read-only checks); the helper's handle-based read is used only right after creation (C4) | Existing read-only probe where sufficient |
| E-8 | ADR form | (a) new ADR-007 for the runtime work root, ADR-005 narrowed; (b) everything in ADR-005 | **(a)** | Separate ADR-007 |
| E-9 | Provider session data in the homes | (a) verify in M0B and rely on provider switches; (b) design a purge mechanism later | **(a)** first | Verify provider session isolation during M0B |
| E-10 | Readiness without `--work-root` | (a) `NOT_CONFIGURED`; (b) keep the legacy derived directory | **(a)** | `NOT_CONFIGURED` |
| E-11 | Accept ADR-005 (still Proposed, unchanged by 005A and 005A.1) | — | Eric's decision | Deferred to Eric |
| **E-12** (new) | Creation primitive for the work root (A-015-03) | (a) small separate native helper calling `CreateDirectoryW` with the descriptor, pinned like the launcher; (b) `CreateDirectoryW` through PowerShell `Add-Type`; (c) .NET `Directory.CreateDirectory` (rejected: not exclusive) | **(a)** | Not yet stated |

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
| R-10 | A new outcome `blocked_isolation` affects result consumers and tests | Design | Listed in step S5 |
| R-11 | Antivirus or Controlled Folder Access could block writes in the new folder | Assumption | Observed in RW-W11; not changed by Boardroom |
| R-12 | Long paths written by providers inside attempt folders | Assumption | V3 limit; step 10 of section 9 |
| R-13 | `DriveInfo` reports NTFS for some volumes with unusual setups (for example mounted folders) | Assumption | V6 canonical check and reparse attribute catch mount points |
| R-14 | Removing the legacy work-directory step changes the `--init` preview count | Assumption | Confirmed in step S2 tests |
| R-15 | A new native helper adds a reviewed, pinned binary (build, hash, review cost) | Design (E-12) | Same process as the launcher; launcher untouched |
| R-16 | `Get-Acl` follows a link when reading permissions | Documented, re-verify | Attributes read first; reparse → no access-list read (5.5) |
| R-17 | Renaming an ancestor of a folder in use may be allowed on NTFS | Evidence needed | RW-W09b; permissions (G9) are the primary control |
| R-18 | Strict rules (deny entries, all class B blocking) may refuse more than necessary | Design choice | Fail closed; relaxations are explicit options (E-6) |
| R-19 | Class A residue accumulates (read-only or locked files) | Assumption | Threshold of 20 blocks launches; manual removal |

---

---

## 15. Review record and correction traceability (005A.1, 005A.2)

### 15.1 Verdicts

| Reviewer | Reviewed head | Verdict |
|---|---|---|
| Architect (ChatGPT) | `1d27b5d` | **Revisions required before merge**; Option B architecture approved |
| Grok Review 015 | `1d27b5d` | **Approve with conditions**; Option B architecture approved |

The review texts were relayed by Eric as a consolidated summary in
Assignment 005A.1; the full texts were not supplied to Claude.

### 15.2 Grok Review 015 dispositions

| Finding | Disposition | Where |
|---|---|---|
| **F-005A-1** Native read-only permission inspection before authorizing actual work-root creation | **Accepted.** RW-W01 (EC-1) is a precondition of S4 and of the E-1 decision. Clarified throughout that the design sets the private descriptor **during** exclusive creation and never creates a public folder whose permissions are then replaced | Sections 1, 4.3, 6.9, 8.1, 11, 13 (E-1, E-2) |
| **F-005A-2** Keep dual reparse-point detection; unknown reparse behaviour fails closed | **Accepted and retained.** Node `lstat` plus the `ReparsePoint` attribute for validation; in cleanup, unknown reparse types are never removed (class B3) | Sections 5.3, 5.5 (read order), 6.6, 6.10 |
| **F-005A-3** Retain timing measurement; sequence interpretation | **Accepted with correction.** The review read the final revalidation as happening after the launcher reports `ready`. In section 6.3 it runs **before** `dispatch` and the spawn call. Section 5.8 now documents the exact order, the residual windows W1 to W4, and the timing evidence. Launcher protocol and containment unchanged | Sections 5.8, 6.3; RW-W12, RW-W09b |
| Grok RW-L29 (mount points, volume GUID paths) | Added | RW-L29, RW-W29 |
| Grok RW-W18 (locked files after the job reports empty) | Added; RW-W15 merged into it | RW-W18; section 8.5 |

### 15.3 Correction traceability

| Finding | Disposition | Revised section | Acceptance tests | Remaining evidence or owner decision |
|---|---|---|---|---|
| **A-015-01** Permission inheritance contradiction (P2 vs 5.10 vs RW-W05) | **Accepted.** Replaced the single "private" rule with contracts A (root: protected, three explicit entries), B (`attempts\`) and C (attempt folders): no explicit entries, exactly the root's entries inherited), D (homes: inherited from the profile). Every requirement now names owner, principals, flags, rights and failure | 5.5, 5.10, 6.3 | RW-L10, RW-L30, RW-L31, RW-W05, RW-W19, RW-W20 | Native confirmation (EC-3b, EC-4); E-3 |
| **A-015-02** Hard links and cleanup safety | **Accepted.** Read-only attribute clearing withdrawn; cleanup never changes attributes or permissions; hard-linked files, read-only files, unknown reparse points and unverifiable objects are never removed; links removed as names only; replacement during cleanup stops it | 6.6, 6.10 | RW-L21, RW-L35, RW-L36, RW-L40, RW-W14, RW-W23, RW-W24, RW-W28 | Junction and link removal semantics on NTFS (RW-W14) |
| **A-015-03** Exclusive creation and ownership | **Accepted.** Confirmed: `Directory.CreateDirectory(path, DirectorySecurity)` returns an existing folder successfully and creates missing parents, so its success cannot prove creation. Proposed creation contract C0 to C6, recovery R1 to R6, `EXISTS_NOT_OWNED`, no silent adoption (`ADOPTABLE` withdrawn), adoption only as a separate authorized operation. Recommended primitive: `CreateDirectoryW` with security attributes in a small separate pinned helper | 3.3, 3.4, 4.1, 4.3, 6.9 | RW-L12, RW-L37, RW-L38, RW-W25, RW-W26, RW-W04 | E-12 (primitive), E-2 (authorizations) |
| **A-015-04** Access validation completeness | **Accepted.** Added missing descriptor, null and empty DACL, unreadable or malformed data, unexpected principals and entry types, deny entries (all fail closed), insufficient owner rights, elevated-token ownership, ancestor delete and rename rights (G9), inheritance and propagation flags, and a separate confidentiality and usability verdict. States plainly that this is an access-list check, not a complete effective-access test, and lists what it does not see | 5.5 | RW-L32, RW-L33, RW-L34, RW-W21, RW-W22 | Native SDDL rendering (RW-W21); E-7 |
| **A-015-05** Quarantine policy | **Accepted.** Severity matrix: class A (ordinary), B (integrity), C (recovery), each with blocking, eligibility, retry, operator action, journal and recovery. Uncertain integrity withholds the reply; every attempt stays counted | 6.7, 6.10 | RW-L22, RW-L39, RW-W18, RW-W27 | **E-6** (revised options) |
| **A-015-06** Evidence classification | **Accepted.** Evidence classes EC-1 to EC-5; table mapping each claim to the test that can establish it; fixture tests that set permissions (EC-3b) separated from those that do not (EC-3a). Section 9 now states what it cannot establish | 8.1, 8.4, 9 | All RW-W rows carry a class | EC-3b authorization (E-2) |
| Matrix additions (item 9) | **Accepted.** Every row now names preconditions, expected result, environment or class, authorization, evidence and step; overlap review in 8.5 | 8.3 to 8.5 | RW-L29 to RW-L40, RW-W09b, RW-W18 to RW-W29 | — |
| Decisions (item 10) | E-1 to E-11 retained with revised recommendations; E-12 added; Architect preferences recorded | 13 | — | All E-items are Eric's |
| Sequence (item 11) | TA-1 stays first; S1 to S6 separate read-only validation, fixture permission tests, real creation and harness lifecycle; dependencies stated | 11 | — | Authorization of each step |

### 15.4 Disagreements and remaining uncertainties

- **No finding is disputed.** One point is a correction to the
  review's reading rather than to the design: F-005A-3's sequence (see
  15.2).
- **Hard-link removal.** The review asked that cleanup never modify
  attributes. Claude goes one step further and does not remove
  hard-linked files at all, because removing one name changes the
  shared record's link count and change time, which a strict "sentinel
  unchanged" test would detect. Reviewers may prefer removal of the name
  (content and attributes are unaffected); that would change RW-L35 and
  RW-W23.
- **Deny entries** are now `UNCERTAIN` everywhere (005A ignored them).
  This is stricter than necessary for deny entries naming other
  principals, but it follows "fail closed on unknown conditions".
- **Uncertain on NTFS until tested:** renaming an ancestor of a folder
  in use (RW-W09b); exact SDDL rendering of null DACLs by `Get-Acl`
  (RW-W21); Node's `ino` stability (RW-W05); whether a junction to a
  volume GUID path can be created without elevation (RW-W29).

### 15.5 Final consistency review (005A.2)

| Reviewer | Reviewed head | Verdict |
|---|---|---|
| Grok Review 016 | `3c63941` | **APPROVE FOR DOCUMENTATION MERGE** |
| Architect (ChatGPT) | `3c63941` | Overall architecture and the 005A.1 corrections accepted; two remaining consistency issues (A-016-01, A-016-02) to correct before merge |

Both summaries were relayed by Eric in Assignment 005A.2; the full texts
were not supplied to Claude.

**Note on Grok Review 016.** As relayed, the review describes the
proposal as retaining a PowerShell `Directory.CreateDirectory` creation
approach. That does not match the revised document: 005A.1 withdrew the
.NET `Directory.CreateDirectory(path, DirectorySecurity)` approach
because it is not exclusive (section 6.9, A-015-03). The proposal keeps
the exclusive-creation requirement and recommends the separate pinned
native helper calling `CreateDirectoryW` (E-12), subject to Eric's
decision and a separate implementation authorization. The withdrawn
approach is **not** restored. Grok's approval is recorded as given; this
note records the mismatch only.

| Finding | Disposition | Revised sections | Acceptance tests | Remaining evidence or owner decision |
|---|---|---|---|---|
| **A-016-01** Reply eligibility decided (step 9) before phase 2 cleanup (step 10), while class B failures found during cleanup withhold the reply | **Accepted.** The post-attempt checks and inventory give a **provisional** verdict (`workdir-integrity`); phase 2 then runs or receives a definitive classification; the **final** verdict (`workdir-final`) and the `eligibility` entry follow, in that durable order. The reply stays pending (no history, context, critique or summary use) until `eligibility: true` is durable, so a released reply never needs withdrawing. A crash before `eligibility` withholds the reply at start-up (`final-evidence-missing`) without re-running the checks. Later housekeeping passes never change the attempt's final decision | 1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.10, 7.1 | RW-L24, RW-L40, RW-L41, RW-L42, RW-L45, RW-L46, RW-L47, RW-L48, RW-W30 | M1 storage of pending replies (M1 plan) |
| **A-016-02** Incomplete inventory treated as an ordinary failure (A4) | **Accepted.** An inventory is complete only if every entry was reached, read and classified within the bounds. New class U (integrity not established): entry or depth bound exceeded (U1), unreadable or unclassifiable entry (U2): reply withheld, launches not blocked, no Boardroom cleanup, manual removal and acknowledgement. Unknown reparse behaviour (B3) and identity change (B1): withheld and blocked. Fully verified read-only (A2) or locked (A1) files: final verdict `verified`, reply eligible, deferred housekeeping. A4 removed | 6.6, 6.7, 6.10 | RW-L23, RW-L36, RW-L43, RW-L44, RW-L45, RW-W18, RW-W24, RW-W27 | E-6 |

**Remaining disagreements:** none. Previously accepted components are
unchanged apart from these two sequencing and classification
corrections; the threat model is unchanged.

---

*Prepared in Assignment 005A and revised in Assignments 005A.1 and 005A.2. Documentation only; no code, dependency,
permission or provider action. For Architect review.*

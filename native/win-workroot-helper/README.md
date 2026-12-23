# Boardroom work-root creation helper (`boardroom-workroot.exe`)

Step S3.2 of the S3 plan (`docs/milestones/005B.3A-S3-architecture-proposal.md`),
implemented in Assignment 005B.3C under **E-12 option A**, approved by
Eric on 2026-12-19. A small, separate, CRT-free Windows program whose only
job is to create **one** new folder, exclusively, with a protected private
security descriptor applied in the same call, and to report what it created.

**Status: the 008D binaries are built and cloud-tested only.** Earlier
binaries ran natively in S3.5 fixture runs, where S3-W16 failed
(corrected in 008D). Every further native run needs its own D-7 and D-8. Nothing connects the helper to a user-facing command: the Node
wrapper (`src/workroot/helper-native.ts`) is imported by tests only, and
real work-root creation (S4) is a separate authorization.

| File | Content |
|---|---|
| `helper.c` | Windows part: token checks, ancestor pinning, descriptor construction, `CreateDirectoryW`, handle-based verification |
| `helper-pure.h` | Pure part shared with host tests: command-line parser, lexical rules, fixture boundary, go-state, bounded ASCII JSON line writer, SDDL alphabet, deadline arithmetic |
| `build.sh` | Reproducible cross-build of both variants; `--check` rebuilds and compares |
| `bin/boardroom-workroot.exe`, `bin/SHA256SUMS` | Production binary and its hash |
| `../../test/fixtures/win-workroot-helper/` | Test-only variant and its hash |
| `PROTOCOL.md` | The wire protocol (protocol 1), codes, exit codes, timeouts |
| `BUILD-INFO.md` | Toolchain, flags, sizes, hashes, imports, rebuild procedure |

## What the helper does, in order

1. Requires standard output to be a pipe; parses the command line
   strictly (`create "<target>"`, bounded); prints `usage` otherwise.
2. Reads its own process ID and creation time, requires standard input
   to be a pipe, prints the `ready` line, then reads standard input to
   its end and accepts exactly one authorization frame naming the
   ancestor chain the writer authorized (protocol 2; 5-second
   self-deadline). **No file-system operation before authorization.**
3. Checks the token: not impersonating, not elevated, integrity exactly
   medium, not AppContainer, not SYSTEM or an Administrators member.
4. Re-checks the lexical rules (same as S2) and refuses any path Windows
   would normalize (`GetFullPathNameW` must return it unchanged).
5. Test variant only (design R, 005B.3F.2): establishes the Local
   application data folder itself (`SHGetFolderPathW(CSIDL_LOCAL_APPDATA,
   SHGFP_TYPE_CURRENT)`) and requires it to equal, ASCII case folded, the
   `LOCALAPPDATA` value the wrapper passes; then accepts exactly three
   target shapes: the run container `<Local>\br-s3-<24>`, a case base
   `<Local>\br-s3-<24>\b-<24>`, and a leaf `<base>\<name>` (name 1 to 32
   of `[A-Za-z0-9_-]`). The container and the case base accept only the
   private descriptor; the null-DACL variant is refused in every shape
   (and no longer exists in the descriptor builder). Every refusal is
   `fixture-boundary` (protocol unchanged). The wrapper checks the same
   first, so this is the second, native boundary.
6. Opens every ancestor from the drive root to the parent with
   `FILE_FLAG_OPEN_REPARSE_POINT`, **with** the list-folder right
   (`FILE_LIST_DIRECTORY`) and **without** `FILE_SHARE_DELETE`; both are
   needed, because Windows ignores the sharing mode of a handle that holds
   only attribute rights (008D). Every handle stays open, so that no
   ancestor can be renamed or deleted until the helper finishes. Each must be a plain directory (no reparse
   point) whose final path equals the expected one, on one fixed NTFS
   volume. While the handles are held, the pinned chain must equal the
   authorized chain exactly (count, order, volume serial, file ID), or the
   helper refuses `ancestor-identity-mismatch` without creating
   (A-023-01).
7. Builds the contract A descriptor in memory (owner = token user;
   protected DACL with three inheritable full-control entries: token
   user, SYSTEM, Administrators), checks the deadline once more, and
   calls `CreateDirectoryW` **once** with it. Existing objects are never
   adopted (`exists`).
8. Opens the new folder and verifies, through that handle only: plain
   directory, final path, volume and file ID, creation time, owner and
   DACL (contract A), and emptiness. Reports `created` with the identity,
   the ancestor identities, the SDDL and the first failing check (or
   `ok`).
9. Closes every handle and exits.

It never removes, renames, moves, or changes the attributes or
permissions of anything, including a folder it created whose
verification failed. It starts no process, loads no library at run time
and the production helper reads no environment variable. The test
variant only (005B.3F.2) imports `SHELL32.dll!SHGetFolderPathW` (loaded
by the Windows loader at start) and reads `LOCALAPPDATA`, which the
wrapper sets for it; both are used only after authorization, and only
to establish the fixture root independently of the caller.

## Production and test variant separation

- The test variant is the same source compiled with
  `-DBOARDROOM_WORKROOT_TESTING`; every test-only token, descriptor,
  fault and the fixture boundary exist only inside that `#ifdef`
  (checked by a source rule and by scanning the production binary).
- The binaries report their variant in the `ready` line; the wrapper
  requires it to match.
- Separate paths and separate pins. The production launcher can only
  be created from the frozen production spec; there is no option,
  environment variable or path parameter that selects the test variant.
  The wrapper refuses the test binary under the production pin, the
  production binary as a test variant, any hash mismatch, a missing,
  non-regular or oversize file.

## Replacement windows (005B.3C.1 review)

Threat model (unchanged, ADR-007 and the S3 proposal): other processes
of Eric's own account may act concurrently; administrators, SYSTEM and
anyone able to change the repository checkout are outside it. Each
statement below is source-level reasoning until native evidence (S3.5).

| Window | Prevented | Detected | Outside the threat model or not detected |
|---|---|---|---|
| **R-H2 hash → execute** (wrapper hashes the file, then Node starts it by path) | Nothing in the window itself | A different file that does not speak protocol 2 as the expected variant and version (`ready` line); a change made before the rehash that immediately precedes every start | A replacement by an account that can write the repository folder, made between the rehash and Windows opening the image, by a binary that imitates the helper's protocol. Closing it needs starting from an already-opened, hashed handle, which Node does not offer |
| **Parent validation → exclusive creation** (C0 observes the chain; the helper later pins it and creates) | Changes after pinning: no pinned ancestor can be renamed, moved or deleted while its handle is held (list-folder right, no `FILE_SHARE_DELETE`; 008D, native evidence S3-W16 still needed), and `CreateDirectoryW` fails on any existing object (`exists`), so nothing is adopted. A chain replaced between C0 and pinning: the pinned chain must equal the authorized chain by count, order, volume serial and file ID before creation (A-023-01), so a swapped, re-created or redirected ancestor is refused before the write | A changed descriptor on a pinned ancestor is not prevented by the pin; C0's G9/owner rules and C4's re-observation run outside the helper | Changes to an ancestor's permissions by its owner during the window (owner holds `WRITE_DAC`; A-3A-1 rules assess the owner in C0 only); the per-directory case-sensitivity flag |
| **R-H1 create → open** (between `CreateDirectoryW` and opening the new folder) | The parent cannot be renamed or replaced (pinned) | A different object at the path: final path, volume, file ID different from every ancestor, creation time not before the helper, contract A owner and DACL, emptiness, then C4 independently. Any failure is recorded as a failed verification or a contradiction, never as ownership | A same-user process that renames the new folder away and creates a new folder at the same path with a contract A descriptor of its own, within that gap, would be reported as created by the helper. Not prevented without a native create-and-open call (`NtCreateFile`), outside E-12's scope; no universal replacement detection is claimed |

## Windows security and signing

The binaries are **not signed** and are not installed or distributed.
On Eric's PC, Smart App Control or Defender reputation checks might
block an unsigned new executable, as considered for the launcher in
004A. That is a native-run question (S3.5), and any signing decision is
Eric's.

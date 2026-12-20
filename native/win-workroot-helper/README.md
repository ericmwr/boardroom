# Boardroom work-root creation helper (`boardroom-workroot.exe`)

Step S3.2 of the S3 plan (`docs/milestones/005B.3A-S3-architecture-proposal.md`),
implemented in Assignment 005B.3C under **E-12 option A**, approved by
Eric on 2026-12-19. A small, separate, CRT-free Windows program whose only
job is to create **one** new folder, exclusively, with a protected private
security descriptor applied in the same call, and to report what it created.

**Status: built and cloud-tested only. Neither binary has ever been run.**
Native verification is step S3.5 and needs E-2 (ii), which is not
approved. Nothing connects the helper to a user-facing command: the Node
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
   to be a pipe, prints the `ready` line and waits for exactly `go\n`
   (5-second self-deadline). **No file-system operation before `go`.**
3. Checks the token: not impersonating, not elevated, integrity exactly
   medium, not AppContainer, not SYSTEM or an Administrators member.
4. Re-checks the lexical rules (same as S2) and refuses any path Windows
   would normalize (`GetFullPathNameW` must return it unchanged).
5. Test variant only: refuses any target outside
   `%TEMP%\br-s3-<base>\<name>` (second, native boundary; the wrapper
   checks the same first).
6. Opens every ancestor from the drive root to the parent with
   `FILE_FLAG_OPEN_REPARSE_POINT` and **without** `FILE_SHARE_DELETE`,
   keeping every handle open, so no ancestor can be renamed or deleted
   until the helper finishes. Each must be a plain directory (no reparse
   point) whose final path equals the expected one, on one fixed NTFS
   volume.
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
verification failed. It starts no process, loads no library and reads
no environment variable (the test variant's `GetTempPathW` reads `TMP`
and `TEMP`, which the wrapper sets for it).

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

## Known windows of exposure (documented, not closed)

- **R-H1 create-then-open.** Between `CreateDirectoryW` and opening the
  new folder, another process of the same user could rename the folder
  away and put something else there (the parent's handles block deletion
  and rename of ancestors, not of the new child). The handle-based
  checks (final path, volume, file ID different from every ancestor,
  creation time not before the helper, contract A owner and DACL, empty)
  make a substitution visible as a failed verification or a
  contradiction; it cannot be prevented without a native create-and-open
  call (`NtCreateFile`), which E-12's scope excluded.
- **R-H2 hash-then-execute.** The wrapper hashes the binary, then Node
  starts it by path. A process able to replace the file between the two
  could run other code. The wrapper rehashes immediately before every
  start and the `ready` line must carry the expected variant and version,
  but a determined replacement in that window is not detectable from
  Node. The helper folder is inside the repository checkout, writable
  only by Eric's account and administrators; an attacker with that
  access can already change the Node code. Closing this needs opening
  the file once and starting it from that handle, which Node does not
  offer.

## Windows security and signing

The binaries are **not signed** and are not installed or distributed.
On Eric's PC, Smart App Control or Defender reputation checks might
block an unsigned new executable, as considered for the launcher in
004A. That is a native-run question (S3.5), and any signing decision is
Eric's.

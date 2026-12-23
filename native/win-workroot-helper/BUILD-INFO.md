# Build information and provenance

Assignment 005B.3C (step S3.2, E-12 option A approved by Eric on
2026-12-19); rebuilt in **005B.3C.1** for protocol 2 (Review 023
corrections A-023-01 and A-023-03); test variant rebuilt in **005B.3F.2**
(design R fixture boundary; the production helper is unchanged and
byte-identical); both rebuilt in **008D** (ancestor pins with
`FILE_LIST_DIRECTORY`; test fault `signal-after-pin`). Everything needed to rebuild the work-root creation helper
from the reviewed source and compare it byte for byte. This build is
independent of the containment launcher: `build.sh` here never reads,
runs or changes `native/win-job-launcher/`.

## What is built

| Output | Purpose | Size | SHA-256 |
|---|---|---|---|
| `native/win-workroot-helper/bin/boardroom-workroot.exe` | Production helper (`variant: production`). Pinned in `src/workroot/helper-native.ts` (`PINNED_WORKROOT_HELPER_SHA256`) | 17,408 bytes | `b3c3bc096e9c416b3ba1a7f62e850f5181f9e4c2d0e221f2b2d58f51f8ee4768` |
| `test/fixtures/win-workroot-helper/boardroom-workroot-testvariant.exe` | Test-only variant of the same source with `-DBOARDROOM_WORKROOT_TESTING` (`variant: test`; fixed descriptor variants, five bounded faults, native design R boundary under the known-folder Local, 005B.3F.2; links `-lshell32` in addition). Pinned separately (`PINNED_WORKROOT_TESTVARIANT_SHA256`). Never selectable by production code | 20,480 bytes | `d3feebed9e15dec8c4ae027ad4550c00e23e76148f817609ed713af45a425e34` |

Superseded 008D predecessors, for reference only: production
`9cf14bee…07ffdc76` (17,408 bytes, 005B.3C.1 to 008C), test variant
`7c2778fb…f9f4a3` (19,968 bytes, 005B.3F.2 to 008C).

Superseded 005B.3C.1 test variant (`%TEMP%` boundary), for reference
only: `e5b0e7ff…6c38e0d76` (19,456 bytes).

Superseded 005B.3C (protocol 1) hashes, for reference only (no longer
committed): production `4c338400…3abc0b` (16,896 bytes), test variant
`50c0aad8…e20af7` (18,944 bytes).

The hashes are also in `native/win-workroot-helper/bin/SHA256SUMS` and
`test/fixtures/win-workroot-helper/SHA256SUMS`.

A binary and a hash produced by the same build are not independent proof
that the binary comes from the reviewed source. The proof is an
independent rebuild that produces the same bytes (below).

## Toolchain (cloud container only; nothing is installed on Eric's PC)

Identical to the containment launcher's pinned toolchain (004A):

| Item | Value |
|---|---|
| Build host | Ubuntu 24.04 (x86_64), Claude cloud container |
| Compiler | `x86_64-w64-mingw32-gcc-win32`, reports `x86_64-w64-mingw32-gcc-win32 (GCC) 13-win32` |
| Compiler package | `gcc-mingw-w64-x86-64-win32` 13.2.0-6ubuntu1+26.1 |
| Linker / binutils | `binutils-mingw-w64-x86-64` 2.41.90.20240122-1ubuntu1+11.4 (`GNU ld (GNU Binutils) 2.41.90.20240122`) |
| Windows headers and import libraries | `mingw-w64-x86-64-dev` 11.0.1-3build1 |
| Install command | `apt-get install --no-install-recommends gcc-mingw-w64-x86-64` |

## Fixed build configuration (`build.sh`)

```
CFLAGS  = -std=c11 -O2 -Wall -Wextra -Werror -Wshadow -Wstrict-prototypes
          -ffreestanding -fno-stack-protector -fno-asynchronous-unwind-tables -fno-ident
          -D_WIN32_WINNT=0x0A00 -DUNICODE -D_UNICODE
          (test variant adds -DBOARDROOM_WORKROOT_TESTING)
LDFLAGS = -nostdlib -s -Wl,--subsystem,console -Wl,--no-insert-timestamp
          -Wl,--dynamicbase -Wl,--nxcompat -Wl,--high-entropy-va
          -Wl,--entry=helper_entry
LIBS    = -ladvapi32 -lkernel32 -lgcc
          (test variant, since 005B.3F.2: -lshell32 -ladvapi32 -lkernel32 -lgcc)
env     = LC_ALL=C SOURCE_DATE_EPOCH=0, compiled from the source directory with relative paths
```

The flags are the launcher's, plus `-ladvapi32` (tokens and security
descriptors) and the helper's own entry point. No C runtime: the helper
defines its own `memset` and `memcpy`. PE properties checked by
`test/s3/s16-helper-build.test.ts`: x86-64, link time stamp 0, console
subsystem, DllCharacteristics `0x0160` (ASLR, high-entropy ASLR, DEP).

## Dependency inventory

| Dependency | Kind | Imports |
|---|---|---|
| `ADVAPI32.dll` | Windows system DLL | 26 functions: `AddAccessAllowedAceEx`, `CheckTokenMembership`, `ConvertSecurityDescriptorToStringSecurityDescriptorW`, `CopySid`, `CreateWellKnownSid`, `EqualSid`, `GetAce`, `GetAclInformation`, `GetKernelObjectSecurity`, `GetLengthSid`, `GetSecurityDescriptorControl`, `GetSecurityDescriptorDacl`, `GetSecurityDescriptorOwner`, `GetSidSubAuthority`, `GetSidSubAuthorityCount`, `GetTokenInformation`, `InitializeAcl`, `InitializeSecurityDescriptor`, `IsValidAcl`, `IsValidSecurityDescriptor`, `IsValidSid`, `OpenProcessToken`, `OpenThreadToken`, `SetSecurityDescriptorControl`, `SetSecurityDescriptorDacl`, `SetSecurityDescriptorOwner` |
| `KERNEL32.dll` | Windows system DLL | 26 functions: `CloseHandle`, `CompareStringOrdinal`, `CreateDirectoryW`, `CreateFileW`, `ExitProcess`, `GetCommandLineW`, `GetCurrentProcess`, `GetCurrentProcessId`, `GetCurrentThread`, `GetDriveTypeW`, `GetFileInformationByHandle`, `GetFileInformationByHandleEx`, `GetFileType`, `GetFinalPathNameByHandleW`, `GetFullPathNameW`, `GetLastError`, `GetProcessTimes`, `GetStdHandle`, `GetSystemTimeAsFileTime`, `GetTickCount64`, `GetVolumeInformationByHandleW`, `LocalFree`, `PeekNamedPipe`, `ReadFile`, `Sleep`, `WriteFile` |
| Test variant only | — | additionally `AddAccessDeniedAceEx` (`deny-user-ea`) and, since 005B.3F.2 (design R fixture boundary), `KERNEL32.dll!GetEnvironmentVariableW` and `SHELL32.dll!SHGetFolderPathW`; `GetTempPathW` is no longer imported. The production helper imports none of these (s16) |
| `libgcc.a` | Static, build time only | — |
| Node.js packages | None added | — |

The production import list is asserted exactly by the build test; a
forbidden-import pattern also rejects any delete, move, rename,
attribute or security-setting call, process creation, dynamic loading,
SDDL parsing, privilege adjustment and impersonation.

## Independent rebuild procedure

1. `git clone https://github.com/ericmwr/boardroom.git && cd boardroom && git checkout <head commit>`
2. `sudo apt-get update && sudo apt-get install --no-install-recommends gcc-mingw-w64-x86-64`
3. Confirm the versions in the table above.
4. `sh native/win-workroot-helper/build.sh --check` — builds both
   binaries into a new temporary directory, compares them with the
   committed files and `SHA256SUMS`, checks the two differ, removes the
   temporary files and prints `OK: rebuild is byte-identical ...`
   (exit 1 with each mismatch named otherwise).
5. `sh native/win-job-launcher/build.sh --check` — confirms the launcher
   is unchanged.

Source files that go into the helper: `helper.c` and `helper-pure.h`
(the pure part, also compiled for the host by test S3-L36 through
`test/native/workroot-helper-pure-driver.c`).

## Cloud evidence for 005B.3C and 005B.3C.1 (not Windows evidence)

- `build.sh --check` printed OK for the helper; the launcher's
  `build.sh --check` printed OK with its pinned hashes unchanged
  (`85abf9ff…e30c09`, `2f7bf2e0…a71d`, `ff4256d7…6008`).
- A rebuild from a clean copy of the two source files and `build.sh` at
  another absolute path produced the same bytes (S3-L37 test).
- 005B.3C.1: both commands repeated after the rebuild, both OK; the
  import lists are unchanged (the frame reader uses the same
  `PeekNamedPipe` and `ReadFile`).
- Neither binary was executed. No Wine or emulator was used.

## Signing

The binaries are **not code-signed** and are not installed or
distributed. See `README.md`.

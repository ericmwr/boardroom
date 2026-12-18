# Build information and provenance

Assignment 004A, rebuilt in 004A.3 (correction C-8: launcher 1.1.0 with the
PID-list fix, and the rewritten breakaway probe). Everything needed to
rebuild the launcher from the reviewed source and compare it byte for byte.

## What is built

| Output | Purpose | Size | SHA-256 |
|---|---|---|---|
| `native/win-job-launcher/bin/boardroom-job-launcher.exe` | Production launcher. The only build Boardroom uses; its hash is pinned in `src/m0/windows-containment.ts` (`PINNED_LAUNCHER_SHA256`) | 13,312 bytes | `85abf9ff63c85e26a24000ca05d5da261ecced9e2742c8a7dfa5d09fe4e30c09` |
| `test/fixtures/win-job-launcher/boardroom-job-launcher-faults.exe` | Test-only build of the same source with `-DBOARDROOM_LAUNCHER_FAULTS` (fault injection). Never used by Boardroom itself | 13,824 bytes | `2f7bf2e05a4e9d40a4497995357f30ea0320afeecbc8f90550cb0137a77aa71d` |
| `test/fixtures/win-job-launcher/breakaway-probe.exe` | Test-only probe (W9a direct and W9b nested breakaway, W13 job-handle scan) from `test-fixtures/breakaway-probe.c` | 5,120 bytes | `ff4256d74065e1c8aa91704b46442c1aecb0eb55ca877f16027e5cb2c7596008` |

Superseded 004A hashes (for reference only; these binaries contain the
RC-1 defect and are no longer committed): launcher `da0743d4…40ba7e`,
fault build `10760e30…68a2f11`, probe `8a0bd97b…0602f1`.

The hashes are also in `native/win-job-launcher/bin/SHA256SUMS` and
`test/fixtures/win-job-launcher/SHA256SUMS`.

**Important:** a binary and a hash produced by the same build are not
independent proof that the binary comes from the reviewed source. The
proof is an independent rebuild (below) that produces the same bytes.

## Toolchain (cloud container only; nothing is installed on Eric's PC)

| Item | Value |
|---|---|
| Build host | Ubuntu 24.04.5 LTS (x86_64), Claude cloud container |
| Compiler | `x86_64-w64-mingw32-gcc-win32`, reports `x86_64-w64-mingw32-gcc-win32 (GCC) 13-win32` |
| Compiler package | `gcc-mingw-w64-x86-64-win32` 13.2.0-6ubuntu1+26.1 (with `gcc-mingw-w64-base` 13.2.0-6ubuntu1+26.1) |
| Linker / binutils | `binutils-mingw-w64-x86-64` 2.41.90.20240122-1ubuntu1+11.4 (`GNU ld (GNU Binutils) 2.41.90.20240122`) |
| Windows headers and import libraries | `mingw-w64-x86-64-dev` 11.0.1-3build1 |
| Install command used | `apt-get install --no-install-recommends gcc-mingw-w64-x86-64` (Ubuntu archive) |

## Fixed build configuration (`build.sh`)

```
CFLAGS  = -std=c11 -O2 -Wall -Wextra -Werror -Wshadow -Wstrict-prototypes
          -ffreestanding -fno-stack-protector -fno-asynchronous-unwind-tables -fno-ident
          -D_WIN32_WINNT=0x0A00 -DUNICODE -D_UNICODE
LDFLAGS = -nostdlib -s -Wl,--subsystem,console -Wl,--no-insert-timestamp
          -Wl,--dynamicbase -Wl,--nxcompat -Wl,--high-entropy-va
          -Wl,--entry=launcher_entry   (probe: --entry=probe_entry)
LIBS    = -lkernel32 -lgcc
env     = LC_ALL=C SOURCE_DATE_EPOCH=0, compiled from the source directory with relative paths
```

Why these choices:
- `-nostdlib` and `-ffreestanding`: no C runtime is linked, so the only
  imported DLL is `KERNEL32.dll` (33 functions, listed by
  `x86_64-w64-mingw32-objdump -p`). There is no CRT startup code, no
  dependency on a Visual C++ redistributable and less code to review.
- `-s`, `-fno-ident`, `--no-insert-timestamp`: no symbols, compiler
  banner or link time stamp in the file, so two builds are identical.
- `--dynamicbase --nxcompat --high-entropy-va`: ASLR and DEP enabled
  (PE DllCharacteristics `0x0160`).
- `-lgcc`: the compiler's own static support library (no DLL); part of
  the compiler package above.

## Dependency inventory

| Dependency | Kind | Where |
|---|---|---|
| `KERNEL32.dll` | Windows system DLL, loaded at run time | Every supported Windows |
| `libgcc.a` | Static, from the compiler package | Build time only |
| mingw-w64 headers and `libkernel32.a` import library | Build time only | `mingw-w64-x86-64-dev` |
| Node.js packages | None added | — |

No other library, no network, no installer, no service, no registry or
file access by the launcher.

## Independent rebuild procedure

Anyone can do this on a clean Ubuntu 24.04 machine or container. It does
not use anything produced by the original build.

1. Get the reviewed source at the pull request's head commit:
   `git clone https://github.com/ericmwr/boardroom.git && cd boardroom && git checkout <head commit>`
2. Install the toolchain:
   `sudo apt-get update && sudo apt-get install --no-install-recommends gcc-mingw-w64-x86-64`
3. Confirm the versions match the table above:
   `x86_64-w64-mingw32-gcc-win32 --version` and
   `dpkg -l gcc-mingw-w64-x86-64-win32 binutils-mingw-w64-x86-64 mingw-w64-x86-64-dev`
4. Rebuild and compare: `sh native/win-job-launcher/build.sh --check`
   It builds into a temporary directory and prints `OK: rebuild is
   byte-identical ...` or names each mismatch (exit code 1).
5. Optionally compare by hand: `sha256sum` of the rebuilt files against
   the table above.

A different compiler or binutils version will probably produce different
bytes; that is a version difference, not evidence of tampering. In that
case pin the versions above (Ubuntu snapshot archive) and rebuild.

Source files that go into the launcher: `launcher.c` and `launcher-msg.h`
(message formatting, also compiled for the host by test T41). The probe:
`test-fixtures/breakaway-probe.c`.

Cloud evidence for this assignment (not Windows evidence):
- `build.sh --check` printed OK (byte-identical rebuild).
- A second build from a different directory (`/tmp`) produced the same
  hash for the production launcher.
- Test T40 rebuilds and compares on every cloud test run where the
  compiler is present.

## Signing

The binaries are **not code-signed**. See the "Windows security and
signing" section of `README.md`.

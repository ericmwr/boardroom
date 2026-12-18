#!/bin/sh
# Reproducible cross-build of the Boardroom Windows Job Object launcher
# (Assignment 004A). Runs on Linux with the mingw-w64 cross compiler.
#
#   sh native/win-job-launcher/build.sh            build into native/win-job-launcher/bin
#                                                  and test/fixtures/win-job-launcher
#   sh native/win-job-launcher/build.sh --check    build into a temporary directory and
#                                                  compare with the committed files and
#                                                  SHA256SUMS (exit 1 on any difference)
#
# Outputs:
#   native/win-job-launcher/bin/boardroom-job-launcher.exe        production launcher
#   test/fixtures/win-job-launcher/boardroom-job-launcher-faults.exe   test build (fault injection)
#   test/fixtures/win-job-launcher/breakaway-probe.exe            test-only probe
#
# Requirements (cloud container only, never Eric's PC): the Ubuntu package
# gcc-mingw-w64-x86-64 (provides x86_64-w64-mingw32-gcc-win32) and sha256sum.
# The compiler identity is printed and must match BUILD-INFO.md for a
# byte-identical result.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
CC=${CC:-x86_64-w64-mingw32-gcc-win32}

MODE=build
if [ "${1:-}" = "--check" ]; then MODE=check; fi

if ! command -v "$CC" >/dev/null 2>&1; then
  echo "error: $CC not found (install the gcc-mingw-w64-x86-64 package)" >&2
  exit 2
fi

# Fixed configuration. Do not change without updating BUILD-INFO.md and the pinned hashes.
CFLAGS="-std=c11 -O2 -Wall -Wextra -Werror -Wshadow -Wstrict-prototypes \
  -ffreestanding -fno-stack-protector -fno-asynchronous-unwind-tables -fno-ident \
  -D_WIN32_WINNT=0x0A00 -DUNICODE -D_UNICODE"
LDFLAGS="-nostdlib -s -Wl,--subsystem,console -Wl,--no-insert-timestamp \
  -Wl,--dynamicbase -Wl,--nxcompat -Wl,--high-entropy-va"
LIBS="-lkernel32 -lgcc"

export LC_ALL=C
export SOURCE_DATE_EPOCH=0

if [ "$MODE" = check ]; then
  OUT_BIN=$(mktemp -d)
  OUT_FIX=$OUT_BIN
else
  OUT_BIN="$ROOT/native/win-job-launcher/bin"
  OUT_FIX="$ROOT/test/fixtures/win-job-launcher"
  mkdir -p "$OUT_BIN" "$OUT_FIX"
fi

# Build from a fixed relative path so no absolute directory can enter the output.
cd "$HERE"
echo "compiler: $($CC --version | head -n 1)"
echo "binutils: $(x86_64-w64-mingw32-ld --version | head -n 1)"

$CC $CFLAGS -o "$OUT_BIN/boardroom-job-launcher.exe" launcher.c $LDFLAGS -Wl,--entry=launcher_entry $LIBS
$CC $CFLAGS -DBOARDROOM_LAUNCHER_FAULTS -o "$OUT_FIX/boardroom-job-launcher-faults.exe" launcher.c $LDFLAGS -Wl,--entry=launcher_entry $LIBS
$CC $CFLAGS -o "$OUT_FIX/breakaway-probe.exe" test-fixtures/breakaway-probe.c $LDFLAGS -Wl,--entry=probe_entry $LIBS

if [ "$MODE" = check ]; then
  status=0
  a=$(sha256sum "$OUT_BIN/boardroom-job-launcher.exe" | cut -d' ' -f1)
  b=$(sha256sum "$OUT_FIX/boardroom-job-launcher-faults.exe" | cut -d' ' -f1)
  c=$(sha256sum "$OUT_FIX/breakaway-probe.exe" | cut -d' ' -f1)
  echo "rebuilt boardroom-job-launcher.exe         $a"
  echo "rebuilt boardroom-job-launcher-faults.exe  $b"
  echo "rebuilt breakaway-probe.exe                $c"
  grep -q "^$a  boardroom-job-launcher.exe\$" "$ROOT/native/win-job-launcher/bin/SHA256SUMS" || { echo "MISMATCH: production launcher"; status=1; }
  grep -q "^$b  boardroom-job-launcher-faults.exe\$" "$ROOT/test/fixtures/win-job-launcher/SHA256SUMS" || { echo "MISMATCH: fault-injection launcher"; status=1; }
  grep -q "^$c  breakaway-probe.exe\$" "$ROOT/test/fixtures/win-job-launcher/SHA256SUMS" || { echo "MISMATCH: breakaway probe"; status=1; }
  cmp -s "$OUT_BIN/boardroom-job-launcher.exe" "$ROOT/native/win-job-launcher/bin/boardroom-job-launcher.exe" || { echo "MISMATCH: committed production binary differs from rebuild"; status=1; }
  rm -rf "$OUT_BIN"
  if [ $status -eq 0 ]; then echo "OK: rebuild is byte-identical to the committed binaries and SHA256SUMS"; fi
  exit $status
fi

(cd "$OUT_BIN" && sha256sum boardroom-job-launcher.exe > SHA256SUMS)
(cd "$OUT_FIX" && sha256sum boardroom-job-launcher-faults.exe breakaway-probe.exe > SHA256SUMS)
cat "$OUT_BIN/SHA256SUMS" "$OUT_FIX/SHA256SUMS"

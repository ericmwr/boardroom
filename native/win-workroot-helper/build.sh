#!/bin/sh
# Reproducible cross-build of the Boardroom native work-root creation helper
# (Assignment 005B.3C, step S3.2; E-12 option A). Runs on Linux with the
# mingw-w64 cross compiler. Independent of native/win-job-launcher/build.sh,
# which this script never reads, runs or changes.
#
#   sh native/win-workroot-helper/build.sh            build into native/win-workroot-helper/bin
#                                                     and test/fixtures/win-workroot-helper
#   sh native/win-workroot-helper/build.sh --check    build into a new temporary directory and
#                                                     compare with the committed files and
#                                                     SHA256SUMS (exit 1 on any difference)
#
# Outputs:
#   native/win-workroot-helper/bin/boardroom-workroot.exe                    production helper
#   test/fixtures/win-workroot-helper/boardroom-workroot-testvariant.exe     test-only variant
#                                                                            (-DBOARDROOM_WORKROOT_TESTING)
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
# Same flags as the containment launcher, plus advapi32 (security descriptors and tokens).
CFLAGS="-std=c11 -O2 -Wall -Wextra -Werror -Wshadow -Wstrict-prototypes \
  -ffreestanding -fno-stack-protector -fno-asynchronous-unwind-tables -fno-ident \
  -D_WIN32_WINNT=0x0A00 -DUNICODE -D_UNICODE"
LDFLAGS="-nostdlib -s -Wl,--subsystem,console -Wl,--no-insert-timestamp \
  -Wl,--dynamicbase -Wl,--nxcompat -Wl,--high-entropy-va -Wl,--entry=helper_entry"
LIBS="-ladvapi32 -lkernel32 -lgcc"
# Test variant only (005B.3F.2, design R): shell32 for SHGetFolderPathW (the known Local folder).
# The production helper's command line and libraries are unchanged.
TEST_LIBS="-lshell32 $LIBS"

export LC_ALL=C
export SOURCE_DATE_EPOCH=0

if [ "$MODE" = check ]; then
  OUT_BIN=$(mktemp -d)
  OUT_FIX=$OUT_BIN
else
  OUT_BIN="$ROOT/native/win-workroot-helper/bin"
  OUT_FIX="$ROOT/test/fixtures/win-workroot-helper"
  mkdir -p "$OUT_BIN" "$OUT_FIX"
fi

# Build from a fixed relative path so no absolute directory can enter the output.
cd "$HERE"
echo "compiler: $($CC --version | head -n 1)"
echo "binutils: $(x86_64-w64-mingw32-ld --version | head -n 1)"

$CC $CFLAGS -o "$OUT_BIN/boardroom-workroot.exe" helper.c $LDFLAGS $LIBS
$CC $CFLAGS -DBOARDROOM_WORKROOT_TESTING -o "$OUT_FIX/boardroom-workroot-testvariant.exe" helper.c $LDFLAGS $TEST_LIBS

if [ "$MODE" = check ]; then
  status=0
  a=$(sha256sum "$OUT_BIN/boardroom-workroot.exe" | cut -d' ' -f1)
  b=$(sha256sum "$OUT_FIX/boardroom-workroot-testvariant.exe" | cut -d' ' -f1)
  echo "rebuilt boardroom-workroot.exe              $a"
  echo "rebuilt boardroom-workroot-testvariant.exe  $b"
  grep -q "^$a  boardroom-workroot.exe\$" "$ROOT/native/win-workroot-helper/bin/SHA256SUMS" || { echo "MISMATCH: production helper"; status=1; }
  grep -q "^$b  boardroom-workroot-testvariant.exe\$" "$ROOT/test/fixtures/win-workroot-helper/SHA256SUMS" || { echo "MISMATCH: test variant"; status=1; }
  cmp -s "$OUT_BIN/boardroom-workroot.exe" "$ROOT/native/win-workroot-helper/bin/boardroom-workroot.exe" || { echo "MISMATCH: committed production binary differs from rebuild"; status=1; }
  cmp -s "$OUT_FIX/boardroom-workroot-testvariant.exe" "$ROOT/test/fixtures/win-workroot-helper/boardroom-workroot-testvariant.exe" || { echo "MISMATCH: committed test variant differs from rebuild"; status=1; }
  [ "$a" != "$b" ] || { echo "MISMATCH: production and test variant are identical"; status=1; }
  rm -f "$OUT_BIN/boardroom-workroot.exe" "$OUT_FIX/boardroom-workroot-testvariant.exe"
  rmdir "$OUT_BIN"
  if [ $status -eq 0 ]; then echo "OK: rebuild is byte-identical to the committed binaries and SHA256SUMS"; fi
  exit $status
fi

(cd "$OUT_BIN" && sha256sum boardroom-workroot.exe > SHA256SUMS)
(cd "$OUT_FIX" && sha256sum boardroom-workroot-testvariant.exe > SHA256SUMS)
cat "$OUT_BIN/SHA256SUMS" "$OUT_FIX/SHA256SUMS"

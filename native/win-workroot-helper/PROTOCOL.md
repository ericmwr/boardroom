# Work-root creation helper — protocol 1

Normative description of the exchange between the Node wrapper
(`src/workroot/helper-native.ts`, orchestrated by
`src/workroot/creation.ts` step C2) and the native helper
(`boardroom-workroot.exe`, `helper.c` + `helper-pure.h`). Assignment
005B.3C (step S3.2) finalizes the provisional protocol of the S3
proposal (sections 4, 22 and the go-handshake H1 to H7) and closes
finding F-3B-5. The parsers that enforce it are `parseReady` and
`parseResult` in `src/workroot/helper-protocol.ts`; the writer is
`helper-pure.h`. Both are tested against each other (S3-L36).

Status: **implemented and cloud-tested only.** Nothing here has run on
Windows. Every statement about Windows behaviour is source-level
reasoning until the native run (S3.5, E-2 (ii), not approved).

## 1. Transport

| Item | Rule |
|---|---|
| Process start (H1) | Node `child_process.spawn`, `shell: false`, `detached: false`, `windowsHide: true`, `windowsVerbatimArguments: true`, `stdio: ['pipe', 'pipe', 'pipe']`. No `PATH` lookup: the executable is the absolute pinned path. Environment: `SystemRoot` only (test variant: also `TMP` and `TEMP` set to the fixture temporary folder). Working directory: the helper's own folder |
| Standard input | Must be a pipe (`GetFileType` = `FILE_TYPE_PIPE`), else `not-authorized` / `stdin-not-pipe`, exit 3, no file-system operation |
| Standard output | Must be a pipe, else exit 4 with no output |
| Standard error | Never written by the helper. Any byte the wrapper receives on standard error is a protocol violation |
| Encoding | Printable ASCII only (0x20 to 0x7E) on every line, terminated by one LF (0x0A). No CR, no BOM, no non-ASCII, no escapes. The helper refuses to emit a line containing anything else (its line writer overflows instead, and the line is not sent) |
| Line size | At most 4096 bytes before the LF (`HP_MAX_LINE`, `HELPER_LINE_MAX_BYTES`). Worst case measured in S3-L36: 2,846 bytes (50 ancestors, maximal SDDL) |
| Total output | At most 2 lines and `2 × 4097` bytes (`HELPER_STDOUT_MAX_BYTES`); a third line, an unterminated line or more bytes is a violation |
| JSON | One object per line, keys in the fixed order below; the wrapper parses with `JSON.parse` and then requires the **exact** key set (no missing, no extra key) and the exact value forms |

## 2. Command line

The wrapper builds the whole command line itself (verbatim, no
quoting by libuv):

```
"<absolute helper path>" create "<target>"                      production
"<absolute helper path>" create "<target>" <descriptor> <fault> test variant only
```

The helper reads `GetCommandLineW()` and accepts only:

- the program token: a quoted token without inner quotes, or an
  unquoted token without spaces or quotes (the program path itself is
  not trusted or used);
- exactly one space between tokens, none leading or trailing;
- the literal `create`;
- the target in double quotes, 1 to 100 UTF-16 units, no `"`, no
  control character (below 0x20 or 0x7F);
- test variant only: a descriptor from `private`, `extra-users-read`,
  `not-protected`, `null-dacl`, `empty-dacl`, `deny-user-ea`,
  `owner-rights`, `no-user-entry`, and a fault from `none`,
  `exit-after-create`, `pause-after-pin`, `bad-output`. The production
  build has neither the tokens nor the code; four tokens make it
  print `usage`;
- the whole command line at most 1024 UTF-16 units.

Anything else: `{"protocol":1,"phase":"usage"}`, exit 2, nothing else
done. The wrapper refuses the same targets before it starts the helper
(S2 `lexicalCheck`; test variant also `fixtureTargetOk`).

## 3. Ready (H2)

Sent once, before reading standard input:

```
{"protocol":1,"phase":"ready","helper":"1.0.0","variant":"production","pid":4242,"creationTime":"133800000000000000"}
```

| Field | Type and form |
|---|---|
| `helper` | `"1.0.0"` (wrapper requires exactly `HELPER_VERSION`) |
| `variant` | `"production"` or `"test"`; must equal the variant the wrapper verified and started |
| `pid` | JSON integer, 1 to 4294967295, from `GetCurrentProcessId()` |
| `creationTime` | Decimal string, no leading zeros, at most `INT64_MAX`: the process creation time from `GetProcessTimes`, as a Windows FILETIME (100-nanosecond intervals since 1601-01-01 UTC) |

The wrapper checks, before anything is journaled (`readyContradiction`):
the line parses; the variant and version are the expected ones; the
`pid` equals the ID of the process Node actually started
(`ChildProcess.pid`); the creation time, converted to Unix
milliseconds, lies within `[spawn time − 2 s, ready time + 2 s]`
(`CREATION_TIME_SLACK_MS`). Any failure: stdin is closed (no `go`), the
exit is awaited (H6), and the transaction stops `helper-protocol`.

## 4. Go (H3 to H5)

- H3: the writer appends and flushes `workroot-helper` with the
  reported `pid` and `creationTime`.
- H4: only after that flush succeeds, the wrapper writes exactly the
  three bytes `go\n` once. If the append or flush fails, standard input
  is closed instead.
- H5: the helper polls its standard-input pipe (`PeekNamedPipe` every
  10 ms) and accepts exactly `g`, `o`, LF. End of input, a broken pipe
  or a read error before that: `not-authorized` (`eof` or
  `input-error`), exit 3. Any other byte: `not-authorized`
  (`malformed`), exit 3. The helper does not read past the three bytes.
- Self-deadline: 5 seconds measured from the process creation time
  (system clock) **and** from `GetTickCount64` at entry. If it passes
  while waiting, or before `CreateDirectoryW`, the helper reports
  `refused` / `deadline-exceeded` (exit 0) and creates nothing.
- **No file-system operation happens before `go`.** The token, lexical,
  canonical-path, fixture-boundary and ancestor checks all run after
  it (source review rule in S3.2 build tests).

## 5. Result

Exactly one line after `go`:

```
{"protocol":1,"phase":"result","outcome":"refused","reason":"exists","win32":183}
{"protocol":1,"phase":"result","outcome":"created-unverifiable","win32":5}
{"protocol":1,"phase":"result","outcome":"created","identity":{"volumeSerial":"1a2b3c4d","fileId":"5000000000a1b2","creationTime":"133800000123456789"},"ancestorIdentities":[{"volumeSerial":"1a2b3c4d","fileId":"5000000000005"},...],"linkCount":1,"verify":"ok","sddl":"O:S-1-5-21-...D:PAI(A;OICI;FA;;;S-1-5-21-...)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"}
```

| Field | Type and form |
|---|---|
| `volumeSerial` | Lowercase hexadecimal, no leading zeros (`0` for zero), at most 8 digits: `BY_HANDLE_FILE_INFORMATION.dwVolumeSerialNumber` |
| `fileId` | Lowercase hexadecimal, no leading zeros, at most 16 digits, below 2^63: `nFileIndexHigh << 32 \| nFileIndexLow` |
| `creationTime` | Decimal string FILETIME as in section 3 (`FILE_BASIC_INFO.CreationTime`) |
| `ancestorIdentities` | 1 to 50 entries, drive root first, parent of the target last; each `{volumeSerial, fileId}` |
| `linkCount` | Integer `nNumberOfLinks` (reported; not enforced, see the implementation record) |
| `verify` | `ok` or one code from section 6 |
| `sddl` | Owner and DACL of the new folder read through its handle, characters `[A-Za-z0-9:;()-]` only, at most 512; the empty string when it could not be read (then `verify` is not `ok`) |
| `win32` | Integer `GetLastError()` value, 0 when none applies |
| `reason` | One code from section 6 |

The identity forms are those of the S3.1 journal schema, so they can be
compared with Node `fs.lstat(..., {bigint: true})` (`dev`, `ino`,
`birthtime`); that equality is a native assumption (S3-W03).

The wrapper adds `sddlDigest` (SHA-256 of the `sddl` text) itself; the
helper computes no digest.

Contradictory evidence turns a well-formed `created` line into a
protocol violation (`createdContradiction`): the folder on another
volume than its parent, a file ID equal to an ancestor's, a repeated
ancestor, a creation time older than the helper process, an SDDL that
does not parse, or `verify: ok` with an SDDL that is not contract A.
Then nothing about creation is journaled and replay classifies the
path from the disk (R1 or R2).

## 6. Codes

Refusal reasons (`refused`; additions to `REFUSAL_REASONS` are
additive, journal schema 1 unchanged):

| Reason | When |
|---|---|
| `exists` | `CreateDirectoryW` failed with `ERROR_ALREADY_EXISTS` (also for a file or link at the path). Never adopted |
| `parent-missing` | An ancestor does not exist, or creation failed with path or file not found |
| `ancestor-reparse` | An ancestor carries `FILE_ATTRIBUTE_REPARSE_POINT` (opened with `FILE_FLAG_OPEN_REPARSE_POINT`, never followed) |
| `ancestor-not-directory` | An ancestor is not a directory |
| `path-not-canonical` | Lexical rule failed, `GetFullPathNameW` changed the path, or an ancestor's final path differs (8.3 name, case, other normalization) |
| `unsupported-volume` | Drive root is not `DRIVE_FIXED`, not NTFS, or ancestors report different volume serials |
| `token-elevated`, `token-integrity`, `token-appcontainer`, `token-impersonating`, `token-uncertain` | Token check failed (section 7) |
| `deadline-exceeded` | Self-deadline passed (section 4) |
| `access-denied` | Opening an ancestor or creating the folder was denied |
| `os-error` | Any other failure before creation (with `win32`) |
| `fixture-boundary` | Test variant only: target is not `%TEMP%\br-s3-<base>\<name>` |

Verification codes (`verify` in `created`; additions to
`CREATED_VERIFY` are additive): `identity-mismatch` (final path,
volume, or file ID equal to an ancestor), `not-directory`,
`creation-time`, `wrong-owner`, `null-dacl`, `not-protected`,
`entry-type`, `inherit-flags`, `access-mask`, `extra-entry`,
`missing-entry`, `not-empty`, `unreadable`. A failed verification is
recorded as `workroot-created` with that code and the root becomes
`INVALID`; **the folder is never removed**.

`created-unverifiable`: the folder was created but no handle could be
opened on it (or its basic information could not be read). The wrapper
journals nothing about creation (no identity can be bound) and stops
`created-unverifiable` (`EXISTS_NOT_OWNED`); replay finds an unjournaled
folder (R2). The folder is never removed.

`not-authorized` reasons: `eof`, `malformed`, `input-error`,
`stdin-not-pipe`.

## 7. Token rules

After `go` and before any path is opened: impersonation token present
→ `token-impersonating`; `TokenElevation` true → `token-elevated`;
integrity level not exactly `SECURITY_MANDATORY_MEDIUM_RID` →
`token-integrity`; `TokenIsAppContainer` → `token-appcontainer`; token
user is SYSTEM or Administrators, or `CheckTokenMembership` reports
Administrators enabled → `token-elevated`; any query failing →
`token-uncertain`. The token user becomes the owner and first allowed
entry of the new folder.

## 8. Exit codes

| Code | Meaning | Lines written |
|---|---|---|
| 0 | Result reported (`refused`, `created`, `created-unverifiable`) | ready, result |
| 2 | Usage (command line rejected) | usage |
| 3 | Not authorized (no `go`) | ready (unless `stdin-not-pipe`), not-authorized |
| 4 | Internal (no output pipe, a line could not be written, process times unavailable) | possibly none |
| 70 | Test variant `exit-after-create` fault only | ready |

The wrapper accepts a result only with exit 0, after the exit has been
**observed**; any other code, a signal, or a missing result is a
protocol violation.

## 9. Timeouts and termination (H6, H7)

| Wait | Bound | On expiry |
|---|---|---|
| Ready line | 5 s (`READY_TIMEOUT_MS`) | close stdin, await exit, stop |
| Result line after `go` | 10 s (`RESULT_TIMEOUT_MS`) | await exit, stop |
| Exit | 10 s (`EXIT_WAIT_MS`) | terminate (`ChildProcess.kill`), then wait 5 s more (`EXIT_AFTER_TERMINATE_MS`) |
| Output after the result | 2 s for end of output (`TRAILING_WAIT_MS`) | violation |

If the exit is still not observed after termination, the outcome is
`helper-exit-unobserved`: the helper is **unresolved**, the
`workroot-helper` record stays the last word, and replay reports
`HELPER_UNRESOLVED` until a later run observes the process gone through
the process oracle. **Elapsed time never establishes that a helper has
stopped.**

# Work-root creation helper — protocol 2

Normative description of the exchange between the Node wrapper
(`src/workroot/helper-native.ts`, orchestrated by
`src/workroot/creation.ts` step C2) and the native helper
(`boardroom-workroot.exe`, `helper.c` + `helper-pure.h`). Assignment
005B.3C (step S3.2) finalizes the provisional protocol of the S3
proposal (sections 4, 22 and the go-handshake H1 to H7) and closes
finding F-3B-5. **Protocol 2** (Assignment 005B.3C.1, after the
Architect's Review 023 corrections) replaces protocol 1: the three-byte
`go` became one authorization frame that names the authorized ancestor
chain and is followed by end of input (A-023-01, A-023-03), and the
wrapper requires both output streams to complete cleanly (A-023-02).
Protocol 1 helpers (`helper` `1.0.0`) are refused by the parsers. The
parsers that enforce it are `parseReady`, `parseResult` and
`parseAuthorizationFrame` in `src/workroot/helper-protocol.ts`; the
writer and frame parser are in `helper-pure.h`. Both sides are tested
against each other (S3-L36).

Status: **implemented and cloud-tested only.** Nothing here has run on
Windows. Every statement about Windows behaviour is source-level
reasoning until the native run (S3.5, E-2 (ii), not approved).

## 1. Transport

| Item | Rule |
|---|---|
| Process start (H1) | Node `child_process.spawn`, `shell: false`, `detached: false`, `windowsHide: true`, `windowsVerbatimArguments: true`, `stdio: ['pipe', 'pipe', 'pipe']`. No `PATH` lookup: the executable is the absolute pinned path. Environment: `SystemRoot` only (test variant, since 005B.3F.2: also `LOCALAPPDATA`, the wrapper's own environment value; the helper requires it to equal the known-folder answer). Working directory: the helper's own folder |
| Standard input | Must be a pipe (`GetFileType` = `FILE_TYPE_PIPE`), else `not-authorized` / `stdin-not-pipe`, exit 3, no file-system operation |
| Standard output | Must be a pipe, else exit 4 with no output |
| Standard error | Never written by the helper. Any byte the wrapper receives on standard error, at any time, is a protocol violation |
| Stream completion (A-023-02) | After the exit is observed, standard output and standard error must each end and then close without error within 2 s; a missing stream, a stream error, a close before the end, a line left unread or a stream that does not finish prevents acceptance |
| Encoding | Printable ASCII only (0x20 to 0x7E) on every line, terminated by one LF (0x0A). No CR, no BOM, no non-ASCII, no escapes. The helper refuses to emit a line containing anything else (its line writer overflows instead, and the line is not sent) |
| Line size | At most 4096 bytes before the LF (`HP_MAX_LINE`, `HELPER_LINE_MAX_BYTES`). Worst case measured in S3-L36: 2,846 bytes (50 ancestors, maximal SDDL) |
| Total output | At most 2 lines (3 only for the test variant's `signal-after-pin`, section 5a) and `2 × 4097` bytes (`HELPER_STDOUT_MAX_BYTES`); a third line, an unterminated line or more bytes is a violation |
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
  `exit-after-create`, `pause-after-pin`, `bad-output`,
  `signal-after-pin` (008D). The production
  build has neither the tokens nor the code; four tokens make it
  print `usage`;
- the whole command line at most 1024 UTF-16 units.

Anything else: `{"protocol":2,"phase":"usage"}`, exit 2, nothing else
done. The wrapper refuses the same targets before it starts the helper
(S2 `lexicalCheck`; test variant also `fixtureTargetOk`).

## 3. Ready (H2)

Sent once, before reading standard input:

```
{"protocol":2,"phase":"ready","helper":"2.0.0","variant":"production","pid":4242,"creationTime":"133800000000000000"}
```

| Field | Type and form |
|---|---|
| `helper` | `"2.0.0"` (wrapper requires exactly `HELPER_VERSION`) |
| `variant` | `"production"` or `"test"`; must equal the variant the wrapper verified and started |
| `pid` | JSON integer, 1 to 4294967295, from `GetCurrentProcessId()` |
| `creationTime` | Decimal string, no leading zeros, at most `INT64_MAX`: the process creation time from `GetProcessTimes`, as a Windows FILETIME (100-nanosecond intervals since 1601-01-01 UTC) |

The wrapper checks, before anything is journaled (`readyContradiction`):
the line parses; the variant and version are the expected ones; the
`pid` equals the ID of the process Node actually started
(`ChildProcess.pid`); the creation time, converted to Unix
milliseconds, lies within `[spawn time − 2 s, ready time + 2 s]`
(`CREATION_TIME_SLACK_MS`). Any failure: stdin is closed (no frame), the
exit is awaited (H6), and the transaction stops `helper-protocol`.

## 4. Authorization frame (H3 to H5; A-023-01, A-023-03)

- H3: the writer appends and flushes `workroot-helper` with the
  reported `pid` and `creationTime`.
- H4: only after that flush succeeds, the wrapper writes **one** frame
  and then closes standard input:

  ```
  go <n> <volumeSerial>:<fileId> <volumeSerial>:<fileId> ...\n
  ```

  `<n>` is the number of entries, decimal 1 to 50 without a leading
  zero. The entries are the ancestor chain the current C0 observation
  authorized, drive root first and parent of the target last, in the
  canonical forms of section 5 (lowercase hexadecimal, no leading
  zeros; `volumeSerial` at most 8 digits, `fileId` at most 16). Single
  spaces, one LF, nothing else; at most 1400 bytes (the longest valid
  frame is 1306). If the C0 chain cannot be written in these forms, no
  helper is started and nothing is journaled. The frame counts as
  delivered only when the write completed and standard input finished
  (all bytes handed to the pipe, then closed) without error within 2 s;
  otherwise the transaction stops `helper-protocol` ("authorization not
  delivered") without journaling anything about creation. If the
  append or flush fails, standard input is closed without a frame.
- H5: the helper reads standard input (polling `PeekNamedPipe` every
  10 ms) **until end of input**, then classifies everything it received:

  | Received, then end of input | Outcome (no file-system operation) |
  |---|---|
  | Exactly one valid frame | Authorized; continue |
  | Nothing | `not-authorized` `eof`, exit 3 |
  | Bytes without a line feed | `not-authorized` `incomplete`, exit 3 |
  | A second frame, trailing or extra bytes, a bad token, a count that differs from the entries, more than 50 entries, more than 1400 bytes | `not-authorized` `malformed`, exit 3 |
  | Read error | `not-authorized` `input-error`, exit 3 |
  | Input still open when the self-deadline passes | `refused` `deadline-exceeded`, exit 0 |

- Self-deadline: 5 seconds measured from the process creation time
  (system clock) **and** from `GetTickCount64` at entry; checked while
  reading and again immediately before `CreateDirectoryW`.
- **No file-system operation happens before authorization.** The token,
  lexical, canonical-path, fixture-boundary and ancestor checks all run
  after it (source review rule in the S3.2 build tests).
- **Binding (A-023-01).** Before opening anything, the helper refuses
  with `ancestor-identity-mismatch` if the target path has a different
  number of ancestors than the frame. After pinning every ancestor (each
  opened by its own path prefix, final path verified, no reparse point),
  and while all those handles are still held, it compares the pinned
  chain with the frame entry by entry (same count, same order, equal
  volume serial and file ID) and refuses with
  `ancestor-identity-mismatch` on any difference, before
  `CreateDirectoryW`. The refusal carries no identities. The writer's
  post-creation checks (helper ancestors and C4 observation against C0)
  are unchanged.

## 5. Result

Exactly one line after the authorization frame:

```
{"protocol":2,"phase":"result","outcome":"refused","reason":"exists","win32":183}
{"protocol":2,"phase":"result","outcome":"created-unverifiable","win32":5}
{"protocol":2,"phase":"result","outcome":"created","identity":{"volumeSerial":"1a2b3c4d","fileId":"5000000000a1b2","creationTime":"133800000123456789"},"ancestorIdentities":[{"volumeSerial":"1a2b3c4d","fileId":"5000000000005"},...],"linkCount":1,"verify":"ok","sddl":"O:S-1-5-21-...D:PAI(A;OICI;FA;;;S-1-5-21-...)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"}
```

| Field | Type and form |
|---|---|
| `volumeSerial` | Lowercase hexadecimal, no leading zeros (`0` for zero), at most 8 digits: `BY_HANDLE_FILE_INFORMATION.dwVolumeSerialNumber` |
| `fileId` | Lowercase hexadecimal, no leading zeros, at most 16 digits (full 64-bit range; the 005B.3C text said "below 2^63", which neither parser enforced; corrected in 005B.3C.1): `nFileIndexHigh << 32 \| nFileIndexLow` |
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

## 5a. Pinned (test variant, `signal-after-pin` only; 008D)

```
{"protocol":2,"phase":"pinned"}
```

Written once, between the authorization frame and the result, after
every ancestor is pinned and the pinned chain equals the authorized
chain. The helper then holds the pins for 2 more seconds and continues
normally; it releases them only after the creation. A test that saw this
line, and afterwards still finds the target absent, therefore acted
while the pins were held, provided the same helper then reports
`created` (`test/native-s3/support/pin-evidence.ts`). The production
helper has neither the fault nor the line, and the wrapper allows it only
two lines.

## 6. Codes

Refusal reasons (`refused`; additions to `REFUSAL_REASONS` are
additive, journal schema 1 unchanged):

| Reason | When |
|---|---|
| `exists` | `CreateDirectoryW` failed with `ERROR_ALREADY_EXISTS` (also for a file or link at the path). Never adopted |
| `parent-missing` | An ancestor does not exist, or creation failed with path or file not found |
| `ancestor-reparse` | An ancestor carries `FILE_ATTRIBUTE_REPARSE_POINT` (opened with `FILE_FLAG_OPEN_REPARSE_POINT`, never followed) |
| `ancestor-not-directory` | An ancestor is not a directory |
| `ancestor-identity-mismatch` | The pinned ancestor chain (count, order, volume serial, file ID) differs from the authorized chain in the frame (protocol 2, A-023-01) |
| `path-not-canonical` | Lexical rule failed, `GetFullPathNameW` changed the path, or an ancestor's final path differs (8.3 name, case, other normalization) |
| `unsupported-volume` | Drive root is not `DRIVE_FIXED`, not NTFS, or ancestors report different volume serials |
| `token-elevated`, `token-integrity`, `token-appcontainer`, `token-impersonating`, `token-uncertain` | Token check failed (section 7) |
| `deadline-exceeded` | Self-deadline passed (section 4) |
| `access-denied` | Opening an ancestor (since 008D with the list-folder right) or creating the folder was denied |
| `os-error` | Any other failure before creation (with `win32`); since 008D also a sharing violation (`win32` 32) when another process already holds an ancestor open for deletion or without read sharing |
| `fixture-boundary` | Test variant only (design R, 005B.3F.2): the known-folder Local and `LOCALAPPDATA` are missing, not plain or disagree; or the target is not exactly `<Local>\br-s3-<24>`, `<Local>\br-s3-<24>\b-<24>` or `<Local>\br-s3-<24>\b-<24>\<name>`; or the descriptor is not allowed for that shape (container and base: private only; null DACL: never) |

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

`not-authorized` reasons: `eof`, `incomplete`, `malformed`,
`input-error`, `stdin-not-pipe`.

## 7. Token rules

After authorization and before any path is opened: impersonation token present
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
| 3 | Not authorized (no complete frame followed by end of input) | ready (unless `stdin-not-pipe`), not-authorized |
| 4 | Internal (no output pipe, a line could not be written, process times unavailable) | possibly none |
| 70 | Test variant `exit-after-create` fault only | ready |

The wrapper accepts a result only with exit 0, after the exit has been
**observed** and both output streams completed cleanly (section 1); any
other code, a signal, a missing result or an incomplete or failed
stream is a protocol violation.

## 9. Timeouts and termination (H6, H7)

| Wait | Bound | On expiry |
|---|---|---|
| Ready line | 5 s (`READY_TIMEOUT_MS`) | close stdin, await exit, stop |
| Result line after the frame | 10 s (`RESULT_TIMEOUT_MS`) | await exit, stop |
| Exit | 10 s (`EXIT_WAIT_MS`) | terminate (`ChildProcess.kill`), then wait 5 s more (`EXIT_AFTER_TERMINATE_MS`) |
| Authorization delivery | 2 s (`AUTH_SEND_TIMEOUT_MS`) | not delivered: close stdin, await exit, stop |
| Stream completion after the exit | 2 s (`STREAM_COMPLETION_MS`) | `unresolved`: stop `helper-protocol` (the exit itself was observed) |

Exit and stream completion are separate: an exit that is never observed
gives `helper-exit-unobserved` (unconfirmed termination), while an
observed exit with invalid or incomplete output gives `helper-protocol`
(terminated, protocol failed). Neither ever records a creation as owned.

If the exit is still not observed after termination, the outcome is
`helper-exit-unobserved`: the helper is **unresolved**, the
`workroot-helper` record stays the last word, and replay reports
`HELPER_UNRESOLVED` until a later run observes the process gone through
the process oracle. **Elapsed time never establishes that a helper has
stopped.**

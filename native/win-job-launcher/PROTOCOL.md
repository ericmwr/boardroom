# Launcher control protocol, version 1

The protocol between Boardroom (`src/m0/spawn-attempt.ts`,
`src/m0/windows-containment.ts`) and `boardroom-job-launcher.exe`
(`launcher.c`). Assignment 004A, design 003A option B1.

## Process layout

```
Boardroom (node.exe)
  └─ boardroom-job-launcher.exe     started by Node child_process.spawn, stdio [pipe, pipe, pipe, pipe]
        └─ provider (fake only in M0A)   created suspended INSIDE a new Job Object, then resumed
              └─ any descendants         inside the same job (no breakaway allowed)
```

- fd 0, 1, 2: the provider's stdin, stdout and stderr. The launcher never
  reads or writes them; it hands the three handles to the provider
  through `PROC_THREAD_ATTRIBUTE_HANDLE_LIST`. Boardroom writes the prompt
  to stdin only after `ready`.
- fd 3: the control channel. Node/libuv passes it in
  `STARTUPINFO.lpReserved2` (C runtime layout). The launcher makes it
  non-inheritable before anything else, so the provider never sees it.

## Command line

```
boardroom-job-launcher.exe --protocol 1 --app <B64> --cmdline <B64> --attempt <ID>
```

| Argument | Meaning |
|---|---|
| `--protocol 1` | Required; any other value is a usage error |
| `--app` | Absolute path of the provider executable, UTF-16LE, base64url without padding |
| `--cmdline` | The complete provider command line (argv[0] first), UTF-16LE, base64url. Built by `buildWindowsCommandLine` with the same quoting rules as libuv, so the launcher never re-quotes arguments |
| `--attempt` | Attempt id, `[A-Za-z0-9-]{1,64}`, echoed in `ready` |
| `--fault <name>` | Fault-injection build only (`boardroom-job-launcher-faults.exe`). The production build rejects it as a usage error |

Decoding is strict: canonical base64url, even byte count, no NUL, and an
absolute `--app` path. Any problem is a setup failure at stage
`arguments`.

## Messages from the launcher (fd 3, one JSON object per line, at most 1 KiB)

| `t` | Fields | When |
|---|---|---|
| `setup-failed` | `stage`, `win32` (Windows error code), `simulated` (fault build only true) | Containment could not be established. The provider never ran. The launcher then exits |
| `ready` | `protocol`, `v`, `variant` (`production` or `faults`), `attempt`, `pid`, `created` (provider creation time, FILETIME as a decimal string-safe integer), `limits` (`kill-on-close,die-on-unhandled-exception,no-breakaway`), `inJob` (true), `launcherInJob` | The provider exists, is suspended, and is verified to be in the job. The provider is resumed right after this line is written |
| `exited` | `code`, `active` (processes still in the job) | The provider process ended on its own |
| `terminating` | `reason`, `active`, `pids` (up to 64 job member PIDs), `pidsTotal` | The launcher is about to call `TerminateJobObject` |
| `job-empty` | `activeBefore`, `ms` | The job's active-process count reached zero |
| `job-not-empty` | `active`, `ms` | The count did not reach zero within 5 s |
| `protocol-error` | `detail` | An unexpected inbound line; the job is terminated |

Setup stages, in order: `control-channel`, `arguments`, `create-job`,
`set-limits`, `verify-limits`, `stdio`, `attributes`, `create-process`,
`verify-membership`, `resume`. Boardroom adds its own reasons
`launcher-start`, `ready-timeout`, `launcher-ended`, `protocol` and
`ready-*-mismatch` for failures it detects itself.

## Messages to the launcher

Exactly one line form is accepted:

```
{"t":"terminate","reason":"cancelled|timed_out|attempt-end|shutdown"}
```

Anything else (other text, extra fields, a longer line) is a protocol
error and ends the job. End of file on fd 3 (Boardroom closed it or
ended) also ends the job.

## Exit codes of the launcher

| Code | Meaning |
|---|---|
| provider's own code | The provider ended by itself and the job was empty |
| `0xB0A10001` | Setup failed |
| `0xB0A10002` | The job was terminated (Stop, deadline, attempt end, channel loss) |
| `0xB0A10003` | The job was not empty after termination |
| `0xB0A10004` | Protocol error |
| `0xB0A10005` | Usage error |

Boardroom reports the provider's exit code from the `exited` message,
not from the launcher's exit code.

## Evidence Boardroom derives (`diagnostics.containment`)

| `basis` | Meaning |
|---|---|
| `job-empty` | The launcher reported the job empty after termination |
| `kill-on-close` | The launcher ended after `ready` without a report; Windows closes the job and ends every member |
| `job-not-empty` | Members remained; the attempt is reported with survivors and stays unresolved |
| `none` | No usable evidence; status `unknown` |

Termination evidence uses method `windows-job-object` and coverage
`job-object`. No process is ended by PID on the contained path: the job
is ended by the launcher, and the launcher only through Node's own child
handle. `taskkill` (method `windows-taskkill`) remains only in crash
recovery, where it acts on a journaled process only while its identity
(PID plus creation time) still matches; after a crash, kill-on-close has
normally already ended the whole job.

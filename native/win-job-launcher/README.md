# boardroom-job-launcher (Windows process containment)

Assignment 004A implements design option **B1** of the 003A proposal
([docs/milestones/003A-windows-containment-proposal.md](../../docs/milestones/003A-windows-containment-proposal.md))
and records it in [ADR-006](../../docs/decisions/ADR-006-windows-job-object-containment.md).

On Windows, Boardroom never starts a provider directly. It starts this
small native program, which creates a dedicated Job Object for the one
attempt and creates the provider already inside it. When the attempt
ends, is stopped, times out, or Boardroom or the launcher dies for any
reason, Windows ends every process in the job.

| File | Content |
|---|---|
| `launcher.c` | The launcher (C, no C runtime, kernel32 only) |
| `launcher-msg.h` | Control-message formatting, including the bounds-checked job member list (004A.3). No Windows dependency, so test T41 compiles and checks the same code in the cloud |
| `test-fixtures/breakaway-probe.c` | Test-only probe used by W9a, W9b and W13 |
| `build.sh` | Fixed, reproducible cross-build; `--check` rebuilds and compares |
| `bin/boardroom-job-launcher.exe` | The reviewed production binary (hash pinned in `src/m0/windows-containment.ts`) |
| `PROTOCOL.md` | Command line, control-channel messages, exit codes, evidence |
| `BUILD-INFO.md` | Compiler identity, configuration, hashes, dependency inventory, independent rebuild |

## How one attempt runs

1. **Before anything is reserved** (check 4b), Boardroom confirms the
   Windows build (10240 or later), that the launcher file exists at an
   absolute path and that its SHA-256 equals the pinned value. Otherwise
   the attempt is refused as `unsupported` with reason
   `containment-unavailable: <reason>` and no process is started.
2. Boardroom starts the launcher once (`dispatched: true`), with the
   provider's path and full command line encoded in arguments and a
   private control pipe on fd 3.
3. The launcher creates the job (kill-on-close, die-on-unhandled-exception,
   no breakaway), reads the limits back, creates the provider
   **suspended** inside the job, verifies membership, reports `ready`,
   and only then lets the provider run.
4. Boardroom checks the `ready` message (attempt id, variant, limits,
   membership), journals the provider's PID and creation time, and only
   then writes the prompt.
5. On Stop, deadline or attempt end, Boardroom asks the launcher to
   terminate the job and waits for `job-empty`. If the launcher does not
   answer within the bound, Boardroom ends the launcher through its own
   child handle and kill-on-close ends the job.
6. Any setup problem fails closed: outcome `unsupported`, reason
   `containment-setup-failed:<stage>`, exactly one launcher start, no
   retry, and no uncontained fallback.

## Coverage of the 003A failure cases

| Case | What happens |
|---|---|
| Application ends normally or crashes | Node keeps its non-detached children in its own kill-on-close job, so the launcher dies with Boardroom; the launcher's job handle closes and Windows ends the provider tree. Restart recovery finds the journaled attempt and confirms the processes gone by identity |
| Launcher killed or crashes | Its job handle closes; kill-on-close ends the whole tree. Boardroom reports basis `kill-on-close` |
| Manual Stop / deadline | `terminate` with reason `cancelled` / `timed_out`; `job-empty` evidence |
| Detached or unobserved descendants | Still in the job (created by a job member, breakaway not allowed); ended with the job whether or not Boardroom ever saw them |
| Explicit breakaway (`CREATE_BREAKAWAY_FROM_JOB`) from a process whose immediate job is the attempt job | Refused by Windows with access denied (W9a) |
| Breakaway from a nested job that permits it (Node/libuv puts its children in such a job) | Creation may succeed, but per Microsoft's nested-job rules the child stays in the first job up the chain that forbids breakaway: the attempt job. W9b requires the child to be listed in the attempt job's member list and gone after Stop. Pending Windows run 4 |
| Nested jobs (Node/libuv children create their own) | Nested inside the attempt job (Windows 8 and later); ended with it |
| Handle lifetime | The job handle is unnamed and non-inheritable; only the launcher holds it. The control pipe is made non-inheritable first. Only stdin, stdout and stderr are passed to the provider |
| Process creation / containment setup failure | `setup-failed` with the stage; a created but unverified provider is ended through its own handle while still suspended |
| Lingering processes at attempt end | Terminated with the job; if any remain, status `survivors`, work stays unresolved and further launches are blocked |
| Unrelated processes | Never touched: nothing is ended by PID, only the attempt's own job |

## Residual limitations (honest list)

- **Non-descendant creation (K1).** A provider can ask another, already
  running service to create a process for it (WMI `Win32_Process.Create`,
  Task Scheduler, a COM out-of-process server, `runas`). That process is
  not a descendant and is **outside the job**. Boardroom cannot see or
  end it, and does not claim it as contained. W17 demonstrates this
  (opt-in). Fixing it would need OS-level sandboxing (AppContainer or a
  separate user), which is out of scope.
- **No cloud execution evidence.** The launcher has only been compiled
  and statically checked in the cloud; its message formatting code is also
  compiled for the host and tested (T41). Wine 9.0 aborted in the cloud
  sandbox, so not even an emulated run exists. Windows runs 1 to 3 used
  earlier code; the 004A.3 corrections are pending Windows run 4.
- **Unsigned binary.** See below.
- The `terminating` and `job-not-empty` messages list at most 64 job
  member PIDs; the total is always reported and `pidsComplete` says
  whether the list is complete. An incomplete list is never treated as
  full membership evidence.
- A launcher that breaks the control protocol is ended, but its evidence
  is not trusted: the attempt's containment is `unknown` and the work stays
  unresolved until an operator accounts for it (004A.3).
- Job accounting is polled every 25 ms for up to 5 s after termination;
  a job that stays non-empty longer is reported, not hidden.

## Windows security and signing

- The launcher needs **no administrator rights**: creating and using a
  Job Object for one's own processes is a standard-user operation.
  W18 records the elevation state of the run.
- Boardroom does not require or recommend disabling Smart App Control,
  Microsoft Defender, Windows Firewall, execution policies or
  reputation protections.
- The binaries are **not signed**. Files fetched with `git` do not get
  the Mark of the Web, so SmartScreen does not prompt for them; W19
  reports whether the file carries the mark anyway. A preliminary
  read-only check suggested Smart App Control is off on Eric's PC; if it
  is on, Windows may block an unsigned, unknown executable. If that
  happens, the checks report it and the attempt fails closed as
  `unsupported` (`containment-setup-failed:launcher-start`).
- If signing becomes necessary, the recommended route is Microsoft's
  Azure Artifact Signing service (formerly Trusted Signing; a paid,
  Microsoft-managed certificate with identity validation; pricing at
  https://azure.microsoft.com/pricing/details/artifact-signing/) or a
  commercial OV/EV code-signing certificate, applied to the
  byte-identical reviewed build so the source-to-binary link stays
  verifiable. This is a recommendation for Eric's decision only; nothing
  is configured and no cost is incurred.

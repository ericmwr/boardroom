> **Superseded (Assignment 004A).** The recommendation below was taken up in proposal 003A and implemented as [ADR-006](../decisions/ADR-006-windows-job-object-containment.md). This document is kept unchanged for history.

# Windows Job Objects: recommendation (Assignment 002.3, item 7)

Status: **recommendation only.** Nothing here is implemented; the
assignment forbids a Job Object implementation. A decision belongs to
Eric, with ChatGPT's architectural review.

## The problem

On Windows, Boardroom's process-tree containment covers only processes
it has observed in a process-list snapshot (`coverage:
observed-processes-only`). A descendant that detaches (a new process
group, no console, not waited for) before the first snapshot can
survive Stop. The Windows run of 2026-12-18 confirms it:
`SIM-BREAKAWAY-UNOBSERVED` FAIL; the escaped test process was not
force-stopped (its ownership could not be proven) and ended only
because the fake provider has a built-in time limit. Real provider CLIs
have no such limit.

## What Windows already does for us (Confirmed in libuv source)

Node.js 24 (libuv 1.52.1, `deps/uv/src/win/process.c`) already places
every **non-detached direct child** in a job object owned by the parent,
with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and
`JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK`. So:

- if Boardroom ends or crashes, Windows ends the provider CLI process it
  started directly;
- grandchildren are **not** in that job (silent breakaway). They end
  with it only if the provider CLI is itself a Node.js/libuv program
  (its own job then cascades) or uses its own job;
- detached processes are in no job at all.

This helps crash containment, but it does not close the gap: the job is
private to libuv (Boardroom cannot enumerate it or terminate it on
Stop), and it deliberately lets grandchildren out.

## Options

| Option | What it is | Closes the gap? | New dependencies | Main limitations |
|---|---|---|---|---|
| A. No Job Object (current) | Snapshot-based tree walk, `taskkill /T /F`, identity checks, unresolved-work blocking | No | None | Unobserved breakaways survive; ownership of PID-file claims can only be "claim-time" |
| B. Small reviewed launcher helper (recommended) | A tiny native executable (C or Rust, about 200 lines) that Boardroom starts instead of the provider. It creates a job **without** breakaway permission and with kill-on-close, creates the provider **suspended**, assigns it to the job, then resumes it; it relays stdin/stdout/stderr and the exit code; on a "stop" request or when its own stdin closes it calls `TerminateJobObject`; it can list the job's process IDs | Yes, for every process created inside the job, including detached ones | A build toolchain for one small binary, reproducible build, code review; probably code signing so SmartScreen and antivirus do not block it | Must reproduce Windows argument quoting exactly (the provider's command line), adds one process per attempt, needs its own tests |
| C. Native Node.js addon or FFI (`koffi`, `ffi-napi`, N-API addon) | Call `CreateJobObject`, `AssignProcessToJobObject` from Node | Only partly: Node.js cannot create a child **suspended**, so a child can start a grandchild before it is assigned (race) | A native npm dependency, compiled per Node.js version | Race above; ABI and install fragility; larger review surface |
| D. PowerShell `Add-Type` with P/Invoke at run time | Compile C# into PowerShell for each attempt | Same race as C | None to install, but compiles code at run time | Slow (1 to 2 s per attempt), commonly flagged by antivirus, hard to audit |

Processes that are **not** created as descendants (for example started
through the Task Scheduler, a WMI `Win32_Process.Create` call, a COM
out-of-process server, or handed to an already running program such as
a browser) escape every job. No option can contain those; they remain
the job of observation, unresolved-work blocking and Eric's review.

## Recommendation

1. **Introduce Option B before Boardroom runs provider CLIs routinely**,
   as its own small assignment with its own review, after M0B echo
   launches and before (or together with) the M0B cancellation
   launches. Reasons: cancellation of a real CLI is exactly where an
   escaped process would cost money or leave work running; a job also
   gives Boardroom authoritative ownership evidence on Windows (the
   job's process list), which removes the claim-time ambiguity handled
   in 002.2.
2. **If Eric prefers to run all M0B launches first**, keep Option A for
   M0B but add a before/after process-list comparison to the M0B
   procedure (new processes whose ancestry leads to the provider), so
   that an escape is at least reported. The tiny M0B call budget makes
   a missed escape hard to re-test.
3. Do not choose Options C or D.

This is a recommendation, not a decision. **Assumption:** the provider
CLIs do not require `CREATE_BREAKAWAY_FROM_JOB` to work (for example
for a sign-in flow). That must be checked in M0B before a job without
breakaway permission is made mandatory; a CLI that needs breakaway
would fail to start a child, which is visible and safe, but would break
that CLI.

## Test requirements for Option B (if approved)

- Tree containment: root, child and grandchild all gone after Stop
  (T14 equivalent), on Windows only.
- **Unobserved breakaway**: the existing `SIM-BREAKAWAY-UNOBSERVED`
  scenario must become PASS: the detached leaf is gone after Stop,
  without any snapshot having seen it.
- Crash containment: ending Boardroom (and separately the helper)
  ends every process in the job (T22 equivalent).
- Breakaway attempt: a child that asks for `CREATE_BREAKAWAY_FROM_JOB`
  is refused, and the attempt is recorded.
- Nested jobs: a Node.js-based child (which creates its own libuv job)
  still runs and is still contained.
- Argument fidelity: the hostile-argument set of T3 arrives unchanged
  through the helper.
- stdin, stdout, stderr and exit-code fidelity (T4 to T7, T11
  equivalents through the helper).
- Ownership: the job's process list is used as ownership evidence, and
  a PID outside the job is never signalled (T25 and T32 equivalents).
- The helper never starts anything but the configured executable;
  tests start only the fake provider through it (T23 equivalent).
- Build reproducibility and a signed-binary check, and a Windows run of
  the whole suite through `npm run verify:windows`.

> **Preserved copy (Assignment 004A).** This is the complete 003A proposal as reviewed by ChatGPT (architecture) and Grok (independent review). Eric authorized implementation of option B1 in Assignment 004A, with the decisions recorded in [ADR-006](../decisions/ADR-006-windows-job-object-containment.md). Deviations made during implementation are listed in the 004A review packet and in [M0A-windows-containment-verification.md](M0A-windows-containment-verification.md). The text below is unchanged.

# 003A — Windows Process Containment Proposal

| Item | Value |
|---|---|
| Project | Boardroom |
| Assignment | 003A (architecture and implementation planning) |
| Milestone | M0A (open, pending containment) |
| Author | Claude (Lead Implementation Engineer) |
| Date | 2026-12-18 |
| Status | **Proposal for independent review.** Nothing is implemented. No repository change, branch, PR, dependency install or provider execution was made |
| Code basis | PR #2 head `41d36d4` (branch `claude/project-thread-kx1fb4`) |
| Reviewers | Grok (independent technical review), ChatGPT (architecture), Eric (decision) |

Labels used in this document: **[Fact]** is confirmed from official
documentation, libuv source or recorded Windows evidence. **[Assumption]**
is believed but not yet verified. **[Recommendation]** is Claude's
engineering judgment.

---

## 0. Pre-flight findings (read first)

1. **PR #2 is not merged.** The assignment says PR #2 "has been approved
   for merge by both reviewers" and asks me to verify its merge status.
   Checked through the GitHub API at 17:5x UTC on 2026-12-18: state
   `open`, `merged: false`, head `41d36d4`, mergeable. `main` is still at
   `46bf591` (PR #1). This proposal is based on the PR #2 head, which
   is the code that passed native Windows run 2. Because 003A is
   planning only, the unmerged state does not block it, but
   **implementation (003A's follow-up) should start from `main` only
   after Eric merges PR #2**, otherwise it would stack on an unmerged
   branch.
2. **Revisions to the earlier recommendation**
   (`docs/research/windows-job-objects.md`, 002.3). This proposal
   changes three points of that note, each explained below:
   - the provider is placed in the job **at creation** with
     `PROC_THREAD_ATTRIBUTE_JOB_LIST`, not "create suspended, assign,
     resume" (section 5.3);
   - the helper does **not relay** stdin/stdout/stderr; the provider
     inherits the pipes directly (section 5.4);
   - containment should exist **before the first M0B launch**, not
     between M0B echo and cancellation launches (section 13, D8),
     because the specification requires M0B to "use the same child
     process path intended for production".
3. No documentation conflict blocks this proposal. Pending decision 4 in
   PROJECT_STATUS.md informally earmarks ADR-005 for provider home
   directories, so the ADR proposed here is numbered "next free number"
   (section 14).

---

## 1. Executive recommendation

**[Recommendation]** Add one small, reviewed, Windows-only native
launcher executable (working name `boardroom-job-launcher.exe`, about
350 to 450 lines of C, no third-party libraries, only `kernel32`). For
every provider attempt on Windows, Boardroom starts this launcher
instead of the provider. The launcher:

1. creates an **unnamed, non-inheritable Job Object** with
   `KILL_ON_JOB_CLOSE`, `DIE_ON_UNHANDLED_EXCEPTION` and **no breakaway
   permission**;
2. creates the provider process **already inside that job**
   (`PROC_THREAD_ATTRIBUTE_JOB_LIST`, Windows 10+), so not a single
   provider instruction runs outside containment;
3. hands the provider Boardroom's own stdin/stdout/stderr pipes
   directly, and restricts handle inheritance to exactly those three
   handles (`PROC_THREAD_ATTRIBUTE_HANDLE_LIST`);
4. talks to Boardroom over a fourth pipe (a small JSON-lines control
   channel) to report readiness, the provider exit code and the job's
   live process count, and to receive "terminate";
5. terminates the whole job (`TerminateJobObject`) on Stop, deadline,
   attempt end, control-channel loss, or its own death (kill-on-close).

Every process the provider creates through normal process creation,
**including detached grandchildren that Boardroom never observes**,
stays in the job and ends with it. If any step of containment setup
fails, the provider is never started and the attempt fails closed; there
is no fallback to an uncontained launch.

Why not something simpler: Node.js cannot create a child suspended or
inside a job, so any pure-Node or FFI approach leaves a window in which
the provider runs before it is contained (section 4). The other
complete options (.NET, Rust) are the same design in a heavier
toolchain. C gives the smallest binary, no runtime, and the easiest
review.

What it does **not** solve (no option can): processes that are not
created as descendants, for example through WMI `Win32_Process.Create`,
Task Scheduler, a service or a COM out-of-process server. Those stay
covered by observation, unresolved-work blocking and reporting only
(section 12).

The one material deployment risk is **Smart App Control** on Windows 11,
which blocks unsigned executables when it is On. Its state on Eric's PC
is unknown and must be read before implementation starts (decision D4).

---

## 2. Root cause and existing limitations

### 2.1 How the harness stops a process tree today

**[Fact]** (`src/m0/process-tree.ts`, `src/m0/spawn-attempt.ts` at
`41d36d4`)

- On Windows the provider is spawned by Node.js with `shell: false`,
  `detached: false`, `windowsHide: true`.
- A `DescendantTracker` polls the process list
  (`Get-CimInstance Win32_Process`, PID, parent PID, creation time) and
  records every descendant it sees.
- Stop/deadline runs `taskkill /PID <root> /T /F`, then per-PID
  `taskkill` for observed descendants that `/T` can no longer reach,
  re-checking identity (creation time) before every signal.
- Coverage is declared `observed-processes-only`. A process that was
  never observed is never signalled (by design, F-002 / 002.2: a PID
  alone never authorizes a kill).

### 2.2 What Node.js already does on Windows

**[Fact]** (libuv `src/win/process.c`, `uv__job_create` and
`uv_spawn`; consistent with Windows run 2 results for T27/T32)

- Each non-detached child is created `CREATE_SUSPENDED`, assigned to a
  **job of its own** with `KILL_ON_JOB_CLOSE`, `BREAKAWAY_OK`,
  `SILENT_BREAKAWAY_OK`, `DIE_ON_UNHANDLED_EXCEPTION`, then resumed.
- The job handle is non-inheritable and held only by the Node.js
  process, so when Node.js exits or crashes the child is killed.
- Because of `SILENT_BREAKAWAY_OK`, the child's own children are
  **not** in that job. libuv's comment: "only the processes that we
  explicitly add are affected, and *their* subprocesses are not."
- On normal child exit libuv closes the job handle eagerly.
- libuv cannot be asked to change these flags, and Node.js exposes no
  job handle and no "create suspended" option.

### 2.3 The gap

A provider CLI (root) starts a middle process, which starts a leaf with
`detached: true` (no console, new process group) and exits at once. If
the leaf appears and its parent disappears between two tracker
snapshots, Boardroom has no record of it, `taskkill /T` cannot reach it
(its parent chain is broken), and no rule allows killing an unknown PID.
The leaf survives Stop, timeout and Boardroom exit.

**[Fact]** Windows run 2 (2026-12-18, Windows 11, Node.js 24.20.0):
`SIM-BREAKAWAY-UNOBSERVED` **FAIL**; the escaped leaf ended only after
16.4 s because the fake provider has a built-in lifetime. A real CLI
has none: an escaped process could keep consuming a subscription, keep
files open, or keep writing.

### 2.4 Root cause, in one sentence

Windows has no parent-child containment by default; the only
kernel-enforced containment for a process tree is a Job Object that the
root process joins **before it runs**, and Boardroom's launch path
(Node.js `spawn`) cannot do that.

### 2.5 Other limitations of the current design that a job also removes

- Ownership evidence for processes known only by a PID-file claim is
  weak (002.2 "claim-time-only" identities are never force-killed).
  Job membership is kernel evidence of ownership.
- Each tracker poll launches PowerShell (`Get-CimInstance`), which takes
  noticeable time per snapshot on Windows (**[Assumption]** roughly 0.5
  to 2 s, not measured); containment no longer depends on
  how often it runs.
- `taskkill /T` follows parent PIDs, which Windows does not keep
  consistent after a parent exits; the job does not depend on them.

---

## 3. Official technical references

The Microsoft pages R1 to R8, R10 and R11 were read for this assignment
(December 2026). R1 was served only in a machine-translated Dutch
version; it is marked. R9 was not re-read; the flag meanings used here
are those stated in R1 and in libuv's own comments (R12).

| # | Topic | Source | Key point used |
|---|---|---|---|
| R1 | Job Objects overview | [Job Objects](https://learn.microsoft.com/windows/win32/procthread/job-objects) (read in nl-NL machine translation) | Children created with `CreateProcess` join the parent's job by default; **children created with `Win32_Process.Create` do not**; association cannot be undone; a child process cannot assign itself or others; job is destroyed when the last handle closes, and with `KILL_ON_JOB_CLOSE` closing the last handle terminates all processes, including those of nested child jobs |
| R2 | Nested jobs | [Nested Jobs](https://learn.microsoft.com/windows/win32/procthread/nested-jobs) | Supported since Windows 8 / Server 2012; nesting is automatic unless UI limits are set; **"If the immediate job object does not allow breakaway, the child process does not break away even if jobs in its parent job chain allow it"**; a breakaway walks up the chain until it reaches a job that does not permit it; terminating a job terminates its child jobs |
| R3 | `AssignProcessToJobObject` | [AssignProcessToJobObject](https://learn.microsoft.com/windows/win32/api/jobapi2/nf-jobapi2-assignprocesstojobobject) | Needs `PROCESS_SET_QUOTA` and `PROCESS_TERMINATE`; a process already in a job can be added only to a job in a valid hierarchy without UI limits; fails if a job in the chain is terminating; all processes must be in the same session as the job |
| R4 | `UpdateProcThreadAttribute` | [UpdateProcThreadAttribute](https://learn.microsoft.com/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute) | `PROC_THREAD_ATTRIBUTE_JOB_LIST`: jobs assigned to the child in order; **Windows 10 and newer**. `PROC_THREAD_ATTRIBUTE_HANDLE_LIST`: exact list of handles the child inherits |
| R5 | Creating a process directly in a job | Raymond Chen, *The Old New Thing*, ["A more direct and mistake-free way of creating a process in a job object"](https://devblogs.microsoft.com/oldnewthing/20230209-00/?p=107812), 2023-02-09 (Microsoft blog, not reference documentation) | `JOB_LIST` assigns "before the process's initial thread is allowed to run"; avoids the window of the create-suspended-then-assign pattern, in which a crash of the creator leaves a suspended orphan outside the job |
| R6 | Process creation flags | [Process Creation Flags](https://learn.microsoft.com/windows/win32/procthread/process-creation-flags) | `CREATE_BREAKAWAY_FROM_JOB`: "If the calling process is associated with a job, the job must set the `JOB_OBJECT_LIMIT_BREAKAWAY_OK` limit"; `DETACHED_PROCESS` and `CREATE_NEW_PROCESS_GROUP` concern the console and Ctrl events, not job membership |
| R7 | `TerminateJobObject` | [TerminateJobObject](https://learn.microsoft.com/windows/win32/api/jobapi2/nf-jobapi2-terminatejobobject) | "As if `TerminateProcess` were called for each process"; processes cannot postpone or handle it; terminates nested child jobs; needs `JOB_OBJECT_TERMINATE`. The page does not say the call waits for the processes to end, so completion must be confirmed separately |
| R8 | Job notifications | [JOBOBJECT_ASSOCIATE_COMPLETION_PORT](https://learn.microsoft.com/windows/win32/api/winnt/ns-winnt-jobobject_associate_completion_port) | `JOB_OBJECT_MSG_ACTIVE_PROCESS_ZERO`, `NEW_PROCESS`, `EXIT_PROCESS`; **delivery is not guaranteed** (except notification limits). So the live count must be read with `QueryInformationJobObject`, and messages used only as hints |
| R9 | Job limits (reference only, not re-read) | [JOBOBJECT_BASIC_LIMIT_INFORMATION](https://learn.microsoft.com/windows/win32/api/winnt/ns-winnt-jobobject_basic_limit_information) | Meaning of `KILL_ON_JOB_CLOSE`, `BREAKAWAY_OK`, `SILENT_BREAKAWAY_OK`, `DIE_ON_UNHANDLED_EXCEPTION` |
| R10 | Windows 11 .NET Framework | [.NET Framework on Windows 11](https://learn.microsoft.com/dotnet/framework/install/on-windows-11) | .NET Framework 4.8.1 is included from Windows 11 22H2 (relevant to option C2) |
| R11 | SmartScreen and Smart App Control | [SmartScreen reputation for Windows app developers](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation) | "Smart App Control will block execution of unsigned files unless the file has a positive reputation. Smart App Control signature checks apply to all executable files, not just those downloaded from the Internet." |
| R12 | libuv Windows process code | [libuv `src/win/process.c`](https://github.com/libuv/libuv/blob/v1.x/src/win/process.c), [`process-stdio.c`](https://github.com/libuv/libuv/blob/v1.x/src/win/process-stdio.c) (read from `v1.x`; Node.js 24 bundles libuv 1.5x) | Per-child job flags quoted in 2.2; extra stdio pipes (fd 3 and up) are passed to the child through the C runtime `lpReserved2` protocol |
| R13 | GitHub Actions billing | [How use of GitHub Actions is measured](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | Private repositories on GitHub Free: USD 12 of included compute per month; Windows 2-core USD 0.010 per minute; without a payment method, usage is blocked (not billed) once the allowance is used |
| R14 | Existing libraries | [process-wrap (Rust)](https://docs.rs/process-wrap), [koffi (Node.js FFI)](https://unpkg.com/koffi@3.1.4/README.md) | process-wrap's Windows `JobObject` wrapper creates the process suspended then assigns it; koffi is MIT-licensed FFI for Node.js |

Topics required by the assignment, and where they are answered:

| Topic | Answer | Ref |
|---|---|---|
| Job Objects | Kernel container for processes; limits, accounting, group termination | R1, R9 |
| Kill-on-job-close | Closing the **last** handle terminates every member and nested child job. Boardroom must make sure the launcher holds the **only** handle | R1, R9 |
| Child process inheritance | `CreateProcess` children join the job automatically; `DETACHED_PROCESS` and new process groups do not change that; `Win32_Process.Create` children do not join | R1, R6 |
| Nested jobs | Windows 8+; automatic; a no-breakaway job anywhere in the chain stops a breakaway at that level | R2, R3 |
| Breakaway restrictions | Without `BREAKAWAY_OK`, an explicit `CREATE_BREAKAWAY_FROM_JOB` makes `CreateProcess` fail; without `SILENT_BREAKAWAY_OK`, normal children stay in the job | R2, R6, R9 |
| Creation and assignment ordering | `JOB_LIST` places the process in the job before its first instruction; the older suspended-assign-resume pattern is also safe against grandchildren but can orphan a suspended process if the creator dies mid-sequence | R4, R5 |
| Parent crashes | Handle closes on any process exit (including crash or `TerminateProcess`), so kill-on-close fires | R1 |
| Handle ownership | Unnamed job, non-inheritable handle, `HANDLE_LIST` so no child inherits it; nobody else can open it by name | R1, R4 |
| Lifecycle monitoring | Process handle wait for the root; `QueryInformationJobObject` for the authoritative live count; completion-port messages as hints only | R7, R8 |
| Windows 11 compatibility | All APIs used exist on Windows 10 and 11; `JOB_LIST` is the newest (Windows 10). **[Assumption]** No Windows 11 behaviour change; verified by the native tests in section 10 | R4 |
| Node.js and libuv | Launcher runs inside libuv's per-child job; the provider silently breaks away from libuv's job into the launcher's job (or nests under it); both outcomes are contained (section 5.6) | R2, R12 |
| Administrator rights | None of the APIs used lists a privilege requirement. **[Assumption]** to be confirmed by running all native tests non-elevated | R1, R3, R4 |

---

## 4. Alternative comparison matrix

Criteria scored **Good / Fair / Poor**. "Complete" means it contains
an unobserved detached grandchild created through normal process
creation.

| Option | Complete? | Reliability | Implementation complexity | Deployment complexity | Runtime dependencies | Installation requirements | Maintenance burden | Fit with TypeScript code | Without admin | Cloud development | Native Windows testing | Failure recovery | Licensing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **A. Status quo** (observation + `taskkill`) | **No** | Poor for the gap | None | None | None | None | Low | Existing | Yes | Full | Existing | Unresolved-work blocking only | n/a |
| **B1. Native launcher in C** (recommended) | **Yes** | Good: kernel-enforced, no race (`JOB_LIST`) | Fair: ~400 lines C + ~300 lines TS | Fair: one small exe, hash-pinned; signing only if Smart App Control is On | None (kernel32 only, static) | Nothing for Eric (exe in repo) | Low: Win32 job API is stable since Windows 10 | Good: spawn the launcher instead of the provider; same pipes | Yes [Assumption, tested] | Build and protocol tests in cloud; execution needs Windows | Required (verify:windows) | Fail-closed; kill-on-close on any crash | Own code; mingw-w64 runtime/libgcc exception or MSVC static CRT are redistributable |
| **B2. Native launcher in Rust** (`windows-sys`, or `process-wrap`) | Yes (with `JOB_LIST`); process-wrap uses suspend-then-assign | Good | Fair: same design, larger toolchain | Fair: same as B1 | None | None for Eric | Fair: Rust toolchain and crate updates | Good | Yes | Cross-compile needs the mingw linker anyway | Required | Same as B1 | MIT/Apache crates (confirm at selection) |
| **C1. C#/.NET (NativeAOT or self-contained)** | Yes | Good | Fair | Poor: NativeAOT cannot cross-compile to Windows from Linux; self-contained exe is tens of MB | None if self-contained; .NET runtime if framework-dependent | Possibly .NET runtime | Fair: .NET release cadence | Good | Yes | Cannot build in the cloud Linux container | Required | Same as B1 | MIT (.NET) |
| **C2. C# compiled on Eric's PC by the built-in .NET Framework compiler** | Yes | Good once built | Fair (C# 5 only, manual `lpReserved2` parsing) | Fair: compile step at setup; legacy compiler | .NET Framework 4.8.1 (in Windows 11 22H2+) | Compile step on the PC | Fair: legacy toolchain | Good | Yes | Cannot run the compiler in the cloud | Required | Same as B1 | OS component |
| **D. Node.js FFI (koffi) assigning after `spawn`** | **No**: Node starts the child running; it can create a detached grandchild before assignment | Fair | Low | Fair: native prebuilt module per platform | koffi binary | npm install of a native module | Fair | Good | Yes | Install yes, behaviour no | Required | Partial | MIT |
| **D′. FFI calling `CreateProcessW` itself** | Yes | Fair: re-implements process and pipe handling outside libuv | Poor: own pipes, async waits, stream wrapping in JS | Fair | koffi binary | npm native module | Poor | Poor: bypasses Node's child_process | Yes | Partial | Required | Fair | MIT |
| **E. Custom N-API addon** | Same as D or D′ | Same | Poor: C++ addon, rebuild per Node ABI | Poor: prebuilds or compiler on PC | Addon binary | Build tools or prebuilds | Poor | Good | Yes | Partial | Required | Same | Own code |
| **F. PowerShell `Add-Type` P/Invoke per attempt** | No (same race as D, unless it also re-implements process creation) | Poor | Fair | Poor: 1 to 2 s per attempt, compiles code at run time | Windows PowerShell | None | Poor: hard to audit; often flagged by antivirus; may be blocked under App Control (Constrained Language Mode) [Assumption] | Fair | Yes | No | Required | Poor | OS component |
| **G. Whole-application job** (start Boardroom itself inside a no-breakaway job) | Partly: everything dies when Boardroom ends, but **Stop of one attempt** cannot use it (terminating it would kill Boardroom) | Good for exit/crash | Fair: still native code to create it | Fair | Same as B | Startup wrapper | Low | Good | Yes | Partial | Required | Good at exit, none at Stop | Own code |
| **H. Off-the-shelf tool or npm package** | None found that creates a child **inside** a job and exposes stdio and terminate in a way Node.js can use. `@vscode/windows-process-tree` only enumerates; process-wrap is a Rust library (see B2) | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| **I. Heavier isolation** (WSL, containers, Windows Sandbox, separate user) | Yes for that environment | Good | Poor | Poor: changes how provider CLIs install, authenticate and bill | Large | Large, some need admin or Pro edition | Poor | Poor | Often no | n/a | Required | Fair | Various |

**Conclusions**

- Only B1, B2, C1, C2 and D′ are complete. D′ is complete but replaces
  Node's tested child-process machinery with hand-written FFI code: more
  risk, not less.
- B1 and B2 are the same design; **C is recommended over Rust** for the
  smallest review surface (one source file, no crates, no package
  manager), the smallest binary and the simplest cross-build. Rust's
  memory safety is a real benefit; it is offered to reviewers as an
  equal alternative (D1). The launcher has no parsing of untrusted
  input except a small fixed-format control channel from Boardroom.
- G is a sensible **later** hardening layer (defence in depth at
  application level), not a substitute.
- "Simpler" alternatives that avoid native code (A, D, F) all leave the
  provider running before containment. That fails the assignment's
  first required behaviour.

---

## 5. Recommended architecture

### 5.1 Components

```
Boardroom (Node.js 24, TypeScript)
 └─ spawn-attempt.ts  ──(Windows only)──► windows-containment.ts
                                           │ verifies launcher SHA-256
                                           │ builds provider command line
                                           │ spawns launcher with 4 pipes
                                           ▼
                          boardroom-job-launcher.exe   (in libuv's per-child job)
                             │ CreateJobObject (unnamed, non-inheritable)
                             │ limits: KILL_ON_JOB_CLOSE | DIE_ON_UNHANDLED_EXCEPTION
                             │         (no BREAKAWAY_OK, no SILENT_BREAKAWAY_OK)
                             │ CreateProcessW + JOB_LIST + HANDLE_LIST
                             ▼
                       ┌──────────── Job J (one per attempt) ───────────┐
                       │ provider CLI ─► children ─► detached leaf ...  │
                       └────────────────────────────────────────────────┘
```

POSIX (Linux, macOS) behaviour is **unchanged**: process groups, the
existing tracker and termination code. The launcher is Windows only.

### 5.2 Launcher contract

**Input** (command-line arguments, all ASCII, no quoting ambiguity):

| Argument | Meaning |
|---|---|
| `--protocol 1` | Protocol version; any other value exits with a setup error |
| `--app <base64url UTF-16LE>` | Absolute path of the provider executable (already resolved and policy-checked by Boardroom). Passed as `lpApplicationName`: no search path |
| `--cmdline <base64url UTF-16LE>` | Complete provider command line, built by TypeScript with the same quoting rules libuv uses today (so arguments reach the provider exactly as now) |
| `--attempt <id>` | Attempt ID, echoed in messages only |

Base64 means the launcher never parses or re-quotes provider arguments;
all quoting stays in one TypeScript function that is unit-tested in the
cloud and checked against T3's hostile set on Windows.

**Environment and working directory:** inherited from the launcher, which
Node.js starts with the same allowlisted environment and per-attempt
empty directory as today. The billing guard and environment allowlist
are untouched. (libuv adds the same 11 system variable names to the
launcher that it adds to the provider today; the provider then inherits
them unchanged.)

**Standard handles:** the launcher's stdin, stdout and stderr (the pipes
Boardroom created) are passed straight to the provider. The launcher
never reads or writes them.

**Control channel (fd 3):** a pipe created by Node.js
(`stdio: ['pipe','pipe','pipe','pipe']`), reached in C with
`_get_osfhandle(3)`. JSON lines, each at most 1 KiB:

| Direction | Message | When |
|---|---|---|
| launcher → Boardroom | `{"t":"ready","pid":N,"created":"<FILETIME>","job":"limits-ok","win":"10.0.x"}` | After the provider exists inside J |
| launcher → Boardroom | `{"t":"setup-failed","stage":"<stage>","win32":N}` | Any setup failure (provider never created, or created and immediately terminated with J) |
| launcher → Boardroom | `{"t":"exited","code":N,"active":K}` | Provider root ended; K = processes still in J |
| launcher → Boardroom | `{"t":"job-empty","terminated":bool,"ms":N}` | J has 0 active processes |
| launcher → Boardroom | `{"t":"job-not-empty","active":K,"ms":N}` | Termination did not empty J within the bound |
| Boardroom → launcher | `{"t":"terminate","reason":"cancelled"|"timed_out"|"attempt-end"}` | Stop, deadline, attempt end |
| Boardroom → launcher | EOF on fd 3 | Boardroom closed the channel or died: launcher terminates J and exits |

**Exit code** of the launcher: the provider's exit code when the
provider ended by itself and J ended empty; reserved values
(`0xB0A10001` and up) for setup failure, termination, protocol error.
Boardroom relies on fd 3 messages first and the exit code second.

### 5.3 Containment setup, in order

1. `CreateJobObjectW(NULL /*non-inheritable*/, NULL /*unnamed*/)`.
2. `SetInformationJobObject(JobObjectExtendedLimitInformation)` with
   `KILL_ON_JOB_CLOSE | DIE_ON_UNHANDLED_EXCEPTION`. No other limits.
   (`DIE_ON_UNHANDLED_EXCEPTION` stops a crashed provider from waiting
   on an error-report dialog.)
3. Read the limits back (`QueryInformationJobObject`) and check that no
   breakaway flag is set. Mismatch → `setup-failed`.
4. Mark the fd 3 handle non-inheritable; make the three standard handles
   inheritable.
5. `InitializeProcThreadAttributeList` with two attributes:
   `JOB_LIST = [J]`, `HANDLE_LIST = [stdin, stdout, stderr]`.
6. `CreateProcessW(app, cmdline, …, bInheritHandles=TRUE,
   EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT |
   CREATE_NO_WINDOW, env=NULL, cwd=NULL, STARTUPINFOEXW with
   STARTF_USESTDHANDLES)`.
7. Confirm `IsProcessInJob(hProvider, J)`; on failure terminate J and
   report `setup-failed` (the provider is then killed before or just
   after its first instruction; it cannot have escaped, since it was
   created in J).
8. Read the provider's creation time (`GetProcessTimes`), send `ready`.

Any failure in 1 to 6 happens **before** the provider exists. There is
no code path that starts the provider without `JOB_LIST`. If the
attribute is unsupported (older than Windows 10), step 5 or 6 fails and
the attempt fails closed.

**Why not create suspended + assign + resume:** it is also safe against
grandchildren (a suspended process runs nothing), and it is what libuv
and process-wrap do. But if the launcher dies between create and
assign, a suspended provider is left **outside** any job (R5). With
`JOB_LIST` there is no such state. On a Windows version without
`JOB_LIST`, refusing is safer than falling back.

### 5.4 Why the launcher does not relay output

Passing Boardroom's pipes straight through means stdin, stdout, stderr
and their bounds, encoding, end-of-file and late-output behaviour stay
exactly as tested today (T4 to T7, T16 to T18). A relay would add a
second buffering layer and a new class of bugs. The cost is a separate
control pipe (fd 3), which Node.js and the C runtime already support.

### 5.5 Monitoring and termination inside the launcher

- One thread waits on: the provider process handle, fd 3 input, and a
  50 ms timer.
- When the provider exits: read its exit code, read
  `JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses`, send
  `exited`. **[Recommendation]** Boardroom then always sends
  `terminate(attempt-end)`: an attempt's job lives exactly as long as
  the attempt. This replaces today's "lingering descendants after
  exit" search.
- On `terminate` or fd 3 EOF: `TerminateJobObject(J, 0xB0A1000x)`,
  then poll `ActiveProcesses` every 25 ms until 0 or a bound (default
  5 s), then send `job-empty` or `job-not-empty`, close J and exit.
- Completion-port messages may be used as a wake-up hint only; the
  decision is always taken from `ActiveProcesses` (R8).
- The launcher never terminates anything by PID and never opens any
  process other than the one it created.

### 5.6 Interaction with Node.js / libuv

**[Fact]** The launcher, as a non-detached Node.js child, sits in
libuv's per-child job L (kill-on-close, silent breakaway allowed).

When the launcher creates the provider with `JOB_LIST = [J]`:

- Because L allows silent breakaway, the provider does not stay in L;
  it is placed in J. **[Assumption]** Alternatively Windows may form the
  hierarchy L → J. Both are safe: J forbids breakaway, so every
  descendant of the provider stays in J (R2), and if Boardroom dies,
  L's closure kills the launcher, which closes J (or kills J directly
  as a nested child job). Native test W11 records which case happens.
- Node.js-based provider CLIs (the Claude Code CLI runs on Node.js)
  create their own libuv jobs for their children. These become child
  jobs of J (nesting, R2). Their silent breakaway lets grandchildren
  leave the libuv job, but the walk up the chain stops at J, which
  does not allow breakaway. So they stay contained. Native test W11
  proves this with the Node-based fake provider.
- If Boardroom itself runs inside some outer job (for example one
  created by a terminal or IDE), nesting still works on Windows 8+
  unless that job sets UI limits. Native test W12 covers this.

### 5.7 Changes to Boardroom's attempt flow (Windows)

```
checks 1-4 (input, billing guard, executable, policy)   unchanged
4b. containment available?                               NEW, before reservation
    - platform win32, Windows build >= 10.0.10240
    - launcher file present, SHA-256 equals the pinned value
    - otherwise refuse: outcome 'unsupported', reason 'containment-unavailable'
5. reservation, journal 'dispatch'                       unchanged
6. spawn launcher (shell:false, windowsHide, allowlisted env, empty cwd,
   4 pipes); journal launcher PID                        changed target
7. wait for 'ready' (bound 10 s) → journal provider PID, creation time,
   containment 'job'; 'setup-failed' or timeout → terminate launcher,
   outcome 'unsupported' + reason 'containment-setup-failed:<stage>',
   no retry, no uncontained fallback                     NEW
8. prompt on stdin; output, deadline, Stop                unchanged
9. Stop/deadline → send terminate → wait for job-empty (bound 5 s)
   → if no answer: kill launcher (kill-on-close) and verify observed
     PIDs independently; status 'contained' only with evidence
   → job-not-empty or launcher unkillable: unresolved work, block
     further launches                                     changed
10. normal exit → 'exited' → terminate(attempt-end) → job-empty  changed
11. result, late-output rejection, registry close         unchanged
```

The descendant tracker **keeps running** on Windows, for evidence and
for reporting processes that appear during the attempt but are not in
the job (section 12). It no longer decides containment.

### 5.8 Required behaviours mapped to the design

| Required behaviour | How it is handled |
|---|---|
| Process execution before containment is established | Impossible by construction: `JOB_LIST` puts the provider in J before its first instruction. Setup failure means the provider is never created |
| Application termination (normal exit of Boardroom) | Boardroom sends `terminate` to every live launcher during shutdown; additionally fd 3 EOF and libuv's kill-on-close end the launcher, whose J handle closes → kill-on-close |
| Parent crash (Boardroom) | libuv's job L kills the launcher; the only J handle closes; J's members die. No cooperation from any process needed |
| Launcher crash or kill | Its J handle closes → kill-on-close; Boardroom sees launcher exit without `job-empty` → independent verification of observed PIDs, evidence `kill-on-close` |
| Timeouts | Deadline → `terminate(timed_out)` → `job-empty` |
| Manual cancellation | Stop → `terminate(cancelled)` → `job-empty` |
| Detached descendants | Remain in J (detaching changes console and process group, not job membership: R1, R6) |
| Explicit breakaway attempts | `CreateProcess` with `CREATE_BREAKAWAY_FROM_JOB` fails inside J (R6). Safe; it may break a CLI that requires it (risk K3) |
| Missing process identity | Not needed for termination: `TerminateJobObject` acts on membership. The launcher reports the provider's creation time from `GetProcessTimes` (exact, no PowerShell). If `ready` never arrives, the launcher is terminated and the attempt fails closed |
| Unresolved work | `job-not-empty` after the bound, a launcher that cannot be ended, or a launcher exit without `job-empty` and with observed survivors → `markUnresolved`, launches blocked, as today |
| Accidental termination of unrelated processes | J contains only processes created inside it; it is unnamed and its handle is held by the launcher alone, so nothing else can be added. No PID-based kill remains on the Windows launch path. The launcher itself is ended through Node's own child handle |
| Containment setup failure | Fail closed: outcome `unsupported`, reason `containment-setup-failed:<stage>`, no retry, no fallback, provider never started (or started inside J and killed with it) |
| Billing and isolation safeguards | Unchanged and still run before dispatch: billing guard, environment allowlist, executable policy (M0A: fake only), reservation, unresolved-work blocking, per-attempt cwd, input bounds. The launcher adds no network access, reads no environment values, and logs no prompt or argument content |

---

## 6. Process lifecycle diagrams

### 6.1 Normal attempt

```mermaid
sequenceDiagram
    participant B as Boardroom (Node.js)
    participant L as Launcher
    participant J as Job J
    participant P as Provider tree
    B->>B: checks 1-4b (billing, policy, launcher hash)
    B->>B: reserve + journal dispatch
    B->>L: spawn (stdin/stdout/stderr + fd3)
    L->>J: CreateJobObject + limits (no breakaway)
    L->>P: CreateProcessW with JOB_LIST=[J]
    Note over P,J: P is in J before its first instruction
    L-->>B: ready {pid, created}
    B->>B: journal provider pid + containment=job
    B->>P: prompt on stdin (pipe passes through L untouched)
    P-->>B: stdout / stderr
    P->>J: P creates children, detached leaf (all stay in J)
    P-->>L: root exits (code)
    L-->>B: exited {code, active=K}
    B->>L: terminate(attempt-end)
    L->>J: TerminateJobObject; poll ActiveProcesses → 0
    L-->>B: job-empty
    L->>L: close J, exit(code)
```

### 6.2 Stop or deadline

```mermaid
sequenceDiagram
    participant B as Boardroom
    participant L as Launcher
    participant J as Job J
    B->>B: Stop/deadline: close output, close reservation
    B->>L: terminate(cancelled|timed_out)
    L->>J: TerminateJobObject
    alt job empties within 5 s
        L-->>B: job-empty → evidence contained (method job-object)
    else still active
        L-->>B: job-not-empty {active}
        B->>B: unresolved work, block launches
    else launcher does not answer within bound
        B->>L: kill launcher (Node child handle)
        Note over L,J: last J handle closes → kill-on-close
        B->>B: verify observed PIDs independently → contained (kill-on-close) or unresolved
    end
```

### 6.3 Boardroom crash

```
Boardroom crashes
  └─► Windows closes all Boardroom handles, including libuv's job L
        └─► L is kill-on-close: launcher terminated
              └─► launcher's handles close, including the only handle to J
                    └─► J is kill-on-close: every provider process ends
On restart: journal shows dispatch + launcher PID + containment=job.
Recovery checks: launcher PID gone (identity-checked) and observed PIDs gone
  → attempt 'interrupted', no unresolved work.
Launcher still alive (should be impossible) → unresolved work, Eric decides.
```

### 6.4 Containment setup failure

```
Boardroom ── spawn ──► Launcher
                       CreateJobObject / SetInformation / attribute list /
                       CreateProcessW fails
                       ──► setup-failed {stage, win32 error} ; exit 0xB0A10001
Boardroom: outcome 'unsupported', reason containment-setup-failed:<stage>
           registry closed, no retry, no other launch path
           provider never ran (PID-file absent in tests)
```

### 6.5 Launcher missing, altered or wrong version

```
Boardroom check 4b: file missing, SHA-256 mismatch, Windows < 10
  ──► refuse before reservation: outcome 'unsupported',
      reason containment-unavailable ; zero processes created
```

---

## 7. Proposed repository changes

Nothing below is to be done in 003A. Paths are proposals for the
implementation assignment. If Assignment 003B touches any of the same
files (for example `spawn-attempt.ts` or `checks.ts`), the two
assignments must be sequenced, not run on the same files in parallel.

### 7.1 New files

| Path | Content |
|---|---|
| `native/win-job-launcher/launcher.c` | The launcher (C11, Win32 only, ~400 lines) |
| `native/win-job-launcher/PROTOCOL.md` | Arguments, control messages, exit codes, security notes |
| `native/win-job-launcher/build.sh` | Cloud cross-build (mingw-w64), fixed flags for reproducible output, prints SHA-256 |
| `native/win-job-launcher/build-msvc.cmd` | Optional MSVC build for Windows or CI |
| `native/win-job-launcher/dist/boardroom-job-launcher.exe` | Built binary (if D2 = commit binary) |
| `native/win-job-launcher/dist/SHA256SUMS` | Pinned hash, also embedded as a constant in TypeScript |
| `native/win-job-launcher/test-fixtures/breakaway-probe.c` | Test-only: tries `CREATE_BREAKAWAY_FROM_JOB` and reports the Win32 error |
| `src/m0/windows-containment.ts` | Hash check, launcher spawn, control-channel client, timeouts, evidence |
| `src/m0/windows-cmdline.ts` | Command-line builder with libuv's quoting rules |
| `test/fixtures/fake-launcher.mjs` | Protocol-faithful fake launcher for cloud tests (ready, setup failure, hang, not-empty, crash, malformed messages) |
| `test/m0a/t33-...` to `t40-...` | New tests (section 10) |
| `docs/decisions/ADR-NNN-windows-job-object-containment.md` | Section 14 |
| `docs/milestones/003-windows-containment-plan.md` | This proposal with review dispositions |

### 7.2 Modified files

| Path | Change |
|---|---|
| `src/m0/spawn-attempt.ts` | Windows: check 4b; launch through `windows-containment.ts`; Stop and attempt end through the control channel; no Windows `taskkill` path for provider attempts |
| `src/m0/types.ts` | `TreeTerminationEvidence.method` adds `'windows-job-object'`; `coverage` adds `'job-object'`; containment evidence fields (launcher PID, provider creation time, active count, termination ms) |
| `src/m0/attempt-registry.ts` | Journal `containment: 'job'`, launcher PID, provider PID from `ready`; recovery rules of 6.3 |
| `src/m0/process-tree.ts` | Unchanged for POSIX; Windows `terminateTree` kept only for diagnostics and recovery of pre-existing journals, never for new provider attempts |
| `tools/diagnostics/checks.ts` | `CONTAIN-*` prerequisite checks (Windows build, launcher hash, Smart App Control state, Mark of the Web on the launcher); `SIM-BREAKAWAY-UNOBSERVED` runs through the launcher and must PASS; new `SIM-*` checks of section 10 |
| `tools/diagnostics/report.ts` | `ASSIGNMENT_ID` bump, schema bump for new evidence fields |
| `tools/diagnostics/verify-windows.ts` | Launcher prerequisite step before tests |
| `PROJECT_STATUS.md`, `CHANGELOG.md`, `ROADMAP.md`, `docs/research/windows-job-objects.md` (add a "superseded by" note, keep text), `docs/milestones/M0A-windows-verification-guide.md` | Documentation updates |

---

## 8. Additional dependencies

| Dependency | Where | Needed for | Status |
|---|---|---|---|
| None at run time | Eric's PC | The launcher links only `kernel32` and a static C runtime | — |
| mingw-w64 cross compiler (`gcc-mingw-w64-x86-64` Ubuntu package) | Cloud container only | Building the launcher | **Requires authorization** (D3). GPL toolchain, but the produced binary is not GPL: mingw-w64 runtime is permissively licensed and libgcc carries the GCC Runtime Library Exception |
| Optional: MSVC Build Tools | GitHub Actions Windows runner or Eric's PC | Second, independent build for comparison | Optional (D5) |
| No npm dependency | — | — | No change to `package.json` |

Node.js stays at 24; TypeScript stays at 6.0.3.

---

## 9. Build and distribution strategy

**[Recommendation]**

1. **Build in the cloud** with mingw-w64, deterministic flags
   (`-O2 -static -s -Wl,--no-insert-timestamp`, fixed source path),
   producing a byte-identical exe for the same source. The build script
   prints the SHA-256.
2. **Commit the exe and its SHA-256** to the repository (about 50 to
   150 KB). Reason: Eric gets the file through the same channel as the
   rest of the code, with no compiler on his PC. The reviewer can
   rebuild and compare the hash.
3. **Pin the hash in TypeScript.** Boardroom refuses to launch providers
   on Windows if the file is missing or its hash differs (check 4b).
4. **Signing:** required only if Smart App Control is On (R11).
   - Step 0 of implementation: the verification utility reads the Smart
     App Control state (registry value, no admin) and whether the
     launcher carries a Mark of the Web, and reports both.
   - If SAC is Off (common on PCs that were not freshly installed;
     **[Assumption]** for Eric's PC): unsigned binary + hash pin.
   - If SAC is On: either a code-signing certificate (cost and identity
     verification; Eric's decision) or switch SAC off (Eric's decision;
     check Microsoft's current guidance on turning it back on first).
   - Defender antivirus may still inspect a new unsigned exe; that is
     not a block in itself. The native tests show whether it interferes.
5. **How the file reaches the PC:** a `git clone`/`git pull` does not
   add a Mark of the Web; a ZIP downloaded in a browser and extracted
   with Explorer usually does. The verification guide will say which to
   use, and the prerequisite check reports it.
6. **Optional second build** on a GitHub-hosted Windows runner with
   MSVC, compared against the cloud build only for behaviour (hashes
   differ between compilers), and running the Windows test suite there
   as **supplementary** evidence (D5). Per ADR-002 this never replaces
   Eric's run on his PC.
7. **Releases:** none. No GitHub release is published without
   authorization.

---

## 10. Test strategy

All tests use the fake provider. No genuine provider is executed,
located beyond what the diagnostic already does, or authenticated.

### 10.1 How containment is demonstrated without AI providers

- The existing Node.js fake provider already has the decisive scenario:
  `detached-grandchild` with `--middle-lifetime 0` creates a detached
  leaf whose parent exits at once. With the tracker effectively off
  (`trackerIntervalMs: 120000`) Boardroom never observes it. This is
  exactly `SIM-BREAKAWAY-UNOBSERVED`, which FAILs today.
- The leaf writes its PID to a PID file; the test reads its identity
  independently and checks that it is gone after Stop, **before** its
  fake lifetime could have ended it (lifetime raised to well above the
  check window, so "ended by itself" is impossible during the check).
- New fake scenarios (all with hard lifetimes, as today):
  `breakaway-explicit` (runs `breakaway-probe.exe`), `wmi-escape`
  (starts a leaf through `Win32_Process.Create`, to document the known
  limit), `fd-probe` (tries to write to fd 3 and to open handles it
  should not have), `exit-leave-detached` (root exits normally leaving
  a detached leaf), `nested-node` (Node child that spawns grandchildren
  through its own libuv job).
- Fault injection in the launcher is compiled only into a **test build**
  (`-DBOARDROOM_LAUNCHER_FAULTS`), committed under `test/fixtures/`, with
  a different hash. The production binary has no fault flags. Boardroom
  accepts the test build only when the test harness explicitly pins its
  hash.

### 10.2 Cloud tests (Linux, every change)

| ID | Test | Proves |
|---|---|---|
| T33 | Command-line builder: libuv quoting vectors (spaces, quotes, trailing backslashes, empty strings, Unicode, T3 hostile set) | Arguments will reach the provider exactly as with Node.js today |
| T34 | Protocol client against `fake-launcher.mjs`: ready, exited, job-empty | Normal flow, evidence fields |
| T35 | Setup failure at each stage → outcome `unsupported`, reason, **no second spawn**, launch log shows one launcher, registry closed | Fail-closed, no fallback |
| T36 | Launcher never sends `ready` / sends malformed or oversized messages → launcher killed, fail closed | Protocol robustness |
| T37 | `job-not-empty` and launcher exit without `job-empty` → unresolved work, further launches blocked | Unresolved-work rule |
| T38 | Hash mismatch, missing file, simulated old Windows build → refused before reservation, zero processes | Check 4b |
| T39 | Stop and deadline during each launcher state (before ready, after ready, after exited) → exactly one terminate, one result, late output discarded | Stop/timeout semantics |
| T40 | Cross-build check (if D3): `build.sh` twice → identical SHA-256, equals committed `SHA256SUMS` | Reproducible build |

These use the Windows code path with an injected platform value and a
fake launcher, the same technique the suite already uses for Windows
resolution rules (T1).

### 10.3 Native Windows acceptance tests (`npm run verify:windows`, Eric's PC)

| ID | Scenario | Pass condition |
|---|---|---|
| W1 | Echo through the launcher | Reply, exit code, stdout/stderr bytes identical to the direct-spawn results of T4 to T7 |
| W2 | T3 hostile argument set through the launcher | Every argument arrives unchanged |
| W3 | **Unobserved breakaway** (`SIM-BREAKAWAY-UNOBSERVED`) | **PASS**: leaf gone after Stop, never observed, ended within the termination bound (not by its lifetime) |
| W4 | Observed tree (T14, T15 observed, through launcher) | Root, middle and leaf gone; evidence method `windows-job-object`, `job-empty` |
| W5 | Boardroom crash (T22 equivalent: `crash-host` launches through the launcher, then is killed) | Launcher and whole tree gone within a bound; restart marks attempt interrupted, no unresolved work |
| W6 | Launcher killed directly | Whole tree gone (kill-on-close); Boardroom reports `kill-on-close` evidence |
| W7 | Launcher hangs (test build ignores `terminate`) | Boardroom kills launcher after bound; tree gone; no unresolved work |
| W8 | Setup failure at each stage (test build) | Provider PID file never created; outcome `unsupported`; one launcher launch only |
| W9 | Explicit breakaway (`breakaway-probe.exe` inside the job) | `CreateProcess` fails with access denied; recorded; no escaped process |
| W10 | Normal exit leaving a detached leaf | Leaf ended at attempt end; `exited.active ≥ 1` then `job-empty` |
| W11 | Nested jobs: Node-based fake whose children use libuv jobs | All contained; records whether the provider was also in libuv's job (5.6) |
| W12 | Boardroom started inside an outer job (test wrapper) | Still works, still contained |
| W13 | Handle hygiene (`fd-probe`) | Provider cannot use fd 3 and holds no job handle |
| W14 | Unrelated decoy process (same executable, started outside Boardroom) | Survives every Stop in the run |
| W15 | Timeout and cancel (T12, T13 through launcher) | Outcomes `timed_out` / `cancelled`, late output discarded |
| W16 | 20 sequential attempts | No leftover processes, no growth in launcher or conhost count |
| W17 | WMI escape (`wmi-escape`) — **documented limitation** | Expected: leaf is **not** in the job; Boardroom reports "process appeared during attempt outside containment"; leaf ends by fake lifetime. Result category `LIMITATION-CONFIRMED`, not PASS |
| W18 | Non-elevated run | All of the above run without administrator rights (the report records elevation state) |
| W19 | Prerequisites | Windows build, launcher hash, Smart App Control state, Mark of the Web reported |

Expected duration on Windows: about 3 to 6 minutes added to
`verify:windows` **[Assumption]**, mostly the bounded fake lifetimes.

### 10.4 Existing tests: unchanged vs adapted

| Tests | Treatment | Reason |
|---|---|---|
| T1 to T13, T16 to T21, T24, T28 to T31 on all platforms | **Unchanged** | Logic before dispatch, parsing, billing, isolation, journal integrity |
| All tests on Linux/macOS (cloud) | **Unchanged** | POSIX path is untouched |
| T14, T15, T22 on Windows | **Adapted**: same scenario and same independent PID-file checks, now through the launcher; evidence method changes from `windows-taskkill` to `windows-job-object` | The requirement is the same; the mechanism changes |
| T23 (zero real launches) | **Adapted**: the launch log records the launcher **and** its target; the assertion is that every target is the fake provider and the launcher is the pinned binary | The launcher is a new process but runs only the policy-approved target |
| T25, T26, T32 on Windows | **Adapted with explicit approval (D7)**: for processes inside J, ownership is proven by job membership, so the 002.2 rule "claim-time-only identities are never force-terminated" does not apply to them. The rule is kept unchanged for anything outside J and on POSIX | Policy change; must not be made silently |
| T27 on Windows | **Adapted**: fault points gain "after launcher spawn, before ready" and "after ready, before journal" | New launch states |
| `SIM-BREAKAWAY-UNOBSERVED` | **Expectation changes from FAIL (known gap) to PASS** on Windows | This is the requirement being closed |
| The 5 existing Windows platform skips | **Unchanged** | Still POSIX-only cases |

No test may be skipped, weakened or deleted to obtain a pass. Every
adaptation is listed in the review packet with its reason.

---

## 11. Acceptance criteria

1. On native Windows (Eric's PC, non-elevated), `npm run verify:windows`
   passes, with W1 to W16, W18 and W19 PASS and W17 reported as the
   documented limitation.
2. `SIM-BREAKAWAY-UNOBSERVED` is PASS on Windows, with evidence that
   the leaf was never observed and ended because of job termination.
3. No provider process can run before containment: setup-failure tests
   show the provider PID file is never created; no code path calls
   Node.js `spawn` on a provider directly on Windows (code review and
   T23 adaptation).
4. Boardroom crash, launcher crash and launcher hang each leave zero
   processes from the attempt (W5 to W7).
5. No process outside the job is ever terminated (W14) and the Windows
   provider path contains no PID-based kill.
6. Containment failure always fails closed with a recorded reason and
   no second launch (T35, W8).
7. All existing cloud tests pass unchanged; Windows adaptations are
   exactly those in 10.4.
8. Billing guard, environment allowlist, M0A execution policy and
   unresolved-work blocking behave exactly as before (existing tests).
9. The committed launcher matches its pinned hash and can be rebuilt
   byte-identically in the cloud (T40), or, if D2 chooses local
   builds, the build is documented and verified on the PC.
10. Independent review (Grok) of `launcher.c` and the TypeScript client,
    and Eric's acceptance.

---

## 12. Risks and limitations

| # | Risk or limitation | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| K1 | **Processes not created as descendants** (WMI `Win32_Process.Create`, Task Scheduler, services, COM out-of-process servers, handing a URL or file to an already running app) are not in the job (R1) | Low for CLI agents in print mode; not zero | An escaped process keeps running | Cannot be contained by any option here. Tracker reports processes that appear during an attempt outside J; Eric reviews; W17 documents the limit; provider tool restrictions (spec) reduce exposure |
| K2 | **Smart App Control** blocks the unsigned launcher | Unknown (depends on PC) | Launcher cannot start → Windows provider launches refused (safe, but blocking) | Read SAC state first (Step 0); decision D4 |
| K3 | A provider CLI requires `CREATE_BREAKAWAY_FROM_JOB` (for example to open a browser or an updater) | Unknown | That action fails inside the CLI | Visible failure; checked in M0B per provider; Boardroom never needs interactive login (login_required pauses) |
| K4 | A CLI's own job with **UI limits** cannot nest | Low | CLI's own job setup fails | W11/W12 style test in M0B; report as provider-specific blocker |
| K5 | Self-updating CLIs: an updater child is killed at attempt end | Medium | Update may be interrupted | Acceptable and arguably desired; updates are done by Eric outside Boardroom |
| K6 | conhost.exe for a console provider: **[Assumption]** it is attached to the attempt and ends with it | Unknown | Possible leftover conhost processes | W16 counts them |
| K7 | Launcher bug (memory safety in C) | Low (small, fixed-format input) | Crash → kill-on-close ends the tree (safe), attempt fails | Review, `-Wall -Wextra -Werror`, bounded message parser, fault tests; Rust alternative (D1) |
| K8 | Antivirus quarantines or delays the new exe | Low to medium | Launch refused or slow | Hash pin detects absence; guide explains; signing if needed |
| K9 | Graceful stop: termination is immediate (as today on Windows) | — | Provider gets no chance to save state | Same as today; Boardroom uses fresh sessions; graceful Ctrl+Break is a later option |
| K10 | Cloud cannot execute the launcher; Windows behaviour only proven on Windows | Certain | Longer feedback loop | Protocol fakes in cloud; optional GitHub Windows runner (D5); Eric's run is authoritative |
| K11 | Assumption that `JOB_LIST` and libuv's silent-breakaway job combine as described (5.6) | Low | If wrong, provider placement differs | Both possible placements are safe; W11 records which one occurs |
| K12 | File swapped between hash check and launch (TOCTOU) | Very low (local, single user) | A different exe runs | Launcher reports its version and build ID in `ready`; Boardroom compares |

---

## 13. Implementation sequence

Each step ends with tests; nothing proceeds to live providers.

| Step | Work | Where | Evidence |
|---|---|---|---|
| 0 | Eric merges PR #2; implementation branches from `main` | — | Merge commit |
| 1 | Read-only Windows prerequisite probe added to the diagnostic: Windows build, Smart App Control state, elevation. Eric runs it (one command, ~1 minute) | Cloud build, Eric's PC | Sanitized report; decides D4 path |
| 2 | Protocol spec, `windows-cmdline.ts`, `windows-containment.ts`, `fake-launcher.mjs`, T33 to T39 | Cloud | Cloud test results |
| 3 | `launcher.c`, build script, test build with fault flags, `breakaway-probe`; T40 | Cloud (needs D3) | Reproducible hash |
| 4 | Integrate into `spawn-attempt.ts`, registry, types; adapt Windows tests per 10.4 | Cloud | Full cloud suite |
| 5 | Diagnostics: `CONTAIN-*` checks, W1 to W19, `verify:windows` update, guide | Cloud | Cloud diagnostics self-check |
| 6 | Optional GitHub Windows runner pass (D5) | GitHub Actions | Supplementary report |
| 7 | Review packet; Grok review; corrections | Cloud | Packet in `reviews/` |
| 8 | Eric's native Windows run 3 | Eric's PC | Sanitized report |
| 9 | Acceptance; ADR accepted; M0A closure decision | Eric | PROJECT_STATUS update |

**Estimate [Assumption]:** steps 2 to 5 are one implementation
assignment of similar size to 002.1 (about 1,200 lines including tests),
plus one correction round after the Windows run.

---

## 14. Proposed architectural decision record

```
# ADR-NNN: Windows process containment through a per-attempt Job Object launcher

Status: Proposed (Assignment 003A). Becomes Accepted when Eric approves
and the implementation is merged.
Supersedes: the recommendation in docs/research/windows-job-objects.md
(kept as history).

## Context
On Windows, Boardroom's process-tree control covers only processes it
has observed. Native verification (2026-12-18) confirmed that a
detached grandchild that is never observed survives Stop
(SIM-BREAKAWAY-UNOBSERVED FAIL). Node.js cannot start a child inside a
job or suspended, and libuv's own per-child job lets grandchildren
break away silently.

## Decision
1. On Windows, every provider attempt is started through a single
   reviewed native launcher (C, kernel32 only), never by Node.js spawn
   directly.
2. The launcher creates an unnamed, non-inheritable Job Object per
   attempt with KILL_ON_JOB_CLOSE and DIE_ON_UNHANDLED_EXCEPTION and no
   breakaway permission, and creates the provider inside it with
   PROC_THREAD_ATTRIBUTE_JOB_LIST, inheriting only stdin, stdout and
   stderr.
3. Stop, deadline and attempt end terminate the whole job. Containment
   is confirmed by the job's active process count reaching zero.
4. If containment cannot be established, the attempt fails closed.
   There is no uncontained fallback.
5. Job membership is accepted as ownership evidence for termination on
   Windows. PID-based termination is not used on the Windows provider
   path. Processes outside the job are never terminated.
6. The launcher binary is built reproducibly, committed with its
   SHA-256, and verified before every launch. Signing is required only
   if Smart App Control is On.
7. POSIX behaviour is unchanged.

## Consequences
+ Unobserved and detached descendants are contained on Windows.
+ Crash safety by construction (kill-on-close).
+ Simpler ownership evidence on Windows.
- A native binary must be built, reviewed and pinned.
- Processes created outside the process tree (WMI, Task Scheduler,
  services, COM) remain uncontainable; they are reported only.
- CLIs that need job breakaway will fail inside Boardroom.
- Requires Windows 10 or later.

## Alternatives considered
Status quo; Rust or .NET launcher; Node.js FFI or addon (race before
assignment); PowerShell Add-Type; whole-application job (does not
support per-attempt Stop); heavier isolation (WSL, containers, sandbox).
See 003A proposal, section 4.
```

---

## 15. Decisions required from Eric

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Containment approach | B1 C launcher / B2 Rust launcher / other | **B1 (C launcher)**; B2 acceptable if reviewers prefer memory safety |
| D2 | How the launcher reaches the PC | Commit reproducible binary + hash / build on the PC | **Commit binary + hash** |
| D3 | Authorize installing the mingw-w64 cross compiler in the cloud container (implementation assignment only) | Yes / No (then MSVC on a GitHub Windows runner) | **Yes** |
| D4 | Signing | Unsigned + hash pin if Smart App Control is Off; if On: buy a code-signing certificate, or turn SAC off | Decide **after Step 1 reports SAC state** |
| D5 | Optional GitHub Actions Windows runner as supplementary evidence | Yes / No. Uses the private-repo allowance (USD 12/month included on GitHub Free; ~USD 0.10 per 10-minute Windows run; blocked, not billed, without a payment method) | **Optional**; useful for faster feedback, never replaces Eric's run |
| D6 | Containment mandatory on Windows: no uncontained fallback, ever | Yes / No | **Yes** |
| D7 | Accept job membership as ownership evidence, so in-job processes may be force-terminated without per-PID identity (adapts the 002.2 rule on Windows only) | Yes / No | **Yes** |
| D8 | Sequencing with M0B | Containment before any M0B launch / after echo launches (earlier note) | **Before any M0B launch** (spec: M0B must use the production child-process path) |
| D9 | Outcome for containment failure | Existing `unsupported` + reason code / new outcome | **Existing `unsupported` + reason code** (no change to the outcome list) |
| D10 | Accept K1 (non-descendant escapes) as a documented residual risk with detection-only reporting | Yes / No | **Yes** |
| D11 | M0A closure condition | Close M0A after acceptance of this containment work and Windows run 3 | **Yes** |
| D12 | Authorize the implementation assignment (follows review of this proposal) | — | After Grok and ChatGPT review |

---

## Appendix A. What was checked for this proposal

| Item | Result |
|---|---|
| PR #2 state (GitHub API) | Open, not merged, head `41d36d4` |
| Repository documents read | CLAUDE.md, PROJECT_STATUS.md, Boardroom-v0.3.md, ROADMAP.md, docs/research/windows-job-objects.md, docs/reviews/M0/M0A-windows-verification-evidence.md (at `41d36d4`) |
| Code read | `src/m0/spawn-attempt.ts`, `src/m0/process-tree.ts`, `src/m0/types.ts`, `test/fixtures/fake-provider.mjs`, `tools/diagnostics/checks.ts` (breakaway checks), test list |
| libuv source | `src/win/process.c`, `src/win/process-stdio.c` (`v1.x`) |
| Official documentation | R1 to R13 (section 3) |
| Not done (restricted) | No code, no repository change, no branch or PR, no installation, no build, no Windows execution, no provider execution |

# ADR-006 — Windows process containment with a per-attempt Job Object launcher

- **Status:** Accepted (design and implementation authorized by Eric in Assignment 004A); native Windows acceptance pending
- **Date:** 2026-12-18
- **Source:** Proposal 003A (option B1), architectural review (ChatGPT), independent review (Grok), Assignment 004A
- **Numbering note:** ADR-005 is reserved for the provider-home decision of the parallel provider-readiness work (003B/004B)

## Context

The M0A harness contains a provider's process tree on Windows by
observing it (`coverage: observed-processes-only`). The native Windows
runs confirmed the known gap: a descendant that detaches before the
first process snapshot survives Stop (`SIM-BREAKAWAY-UNOBSERVED`).
Ending processes by PID cannot close that gap safely. Proposal 003A
compared options and recommended a small native launcher using Windows
Job Objects (B1).

## Decision

1. On Windows every provider attempt is started through
   `boardroom-job-launcher.exe` (`native/win-job-launcher/`), which
   creates one unnamed Job Object per attempt with
   `KILL_ON_JOB_CLOSE` and `DIE_ON_UNHANDLED_EXCEPTION` and no breakaway
   permission, verifies the limits, and creates the provider inside the
   job at creation time (`PROC_THREAD_ATTRIBUTE_JOB_LIST`), suspended,
   with handle inheritance limited to stdin, stdout and stderr.
2. Containment is verified (job membership) before the provider runs.
   Failure at any step fails closed with outcome `unsupported` and a
   reason code. There is no uncontained fallback and no retry.
3. Verified job membership is ownership evidence for processes inside
   the dedicated job. Termination is by job (`TerminateJobObject`, or
   kill-on-close when the launcher ends). Nothing on the contained path
   is ended by PID; the launcher is ended only through Node's own child
   handle.
4. The TypeScript harness (`runAttempt`) stays the application-facing
   interface. Standard streams pass straight through to the provider; a
   separate control pipe (fd 3) carries a small line protocol
   (`PROTOCOL.md`).
5. The production binary is built reproducibly in the cloud with a fixed
   mingw-w64 configuration, committed for review, and pinned by SHA-256
   in the harness. Integrity rests on an independent rebuild, not on the
   hash produced by the same build.

## Consequences

- Detached and unobserved descendants are contained on Windows; the
  `SIM-BREAKAWAY-UNOBSERVED` diagnostic keeps its success criterion and
  is now expected to PASS on Windows (still FAIL on POSIX, which has no
  equivalent here).
- Processes created by other services on the provider's behalf (WMI,
  Task Scheduler, COM) are outside the job. This residual limitation is
  documented and demonstrated (W17), not hidden.
- A native, unsigned binary is now part of the repository. Changes to
  `launcher.c` require a rebuild, new pinned hashes and review.
- Windows builds older than 10240 are refused as `unsupported`.
- The earlier recommendation document `docs/research/windows-job-objects.md`
  is superseded by this ADR and kept for history.

# PR #2 review dispositions (Assignment 002.1)

| Item | Value |
|---|---|
| Pull request | [#2](https://github.com/ericmwr/boardroom/pull/2), "[002] M0A Offline Execution Harness and Diagnostics" |
| Reviewed commit | `559233f9f1ac96bf3842d30ce8667e88cb8f825b` |
| Branch | `claude/project-thread-kx1fb4` (unchanged since the reviewed commit when Assignment 002.1 started) |
| Reviews | ChatGPT (architectural review) and Grok (independent technical review) |
| Assignment | 002.1, "Execution Safety and Recovery Corrections" (targeted corrections and regression tests) |

## Source of the review content

Claude did not receive the full text of either review. This record is
based on Eric's Assignment 002.1 summary of them:

- Both reviewers accept the overall architecture, the dependency
  choices, the fake-provider design and the implementation direction.
- ChatGPT identified five findings (F-001 to F-005) to resolve before
  the Windows diagnostic run.
- Grok considers the implementation at the reviewed commit suitable for
  the Windows diagnostic run as it stands.
- Both acknowledge the known limitation: a detached grandchild that is
  never observed can escape (Windows Job Objects would close the gap;
  not introduced).

If the full review texts are added to this folder later, they take
precedence over this summary.

## Where the reviewers disagree, and Claude's assessment

The disagreement is about **timing**, not about whether the code paths
exist. Claude inspected the reviewed commit and confirmed that every
path ChatGPT described is present (evidence below). Grok is right that
none of them changed a single cloud result: all 93 tests passed and no
PID reuse was observed, because PID reuse inside a few seconds is rare.

Claude nevertheless recommends fixing them before the Windows run, for
two reasons:

1. **The cost of being wrong lands on Eric's own PC.** F-001 and F-002
   end in a forced kill of whatever process holds a PID. Windows reuses
   PIDs much faster than Linux, and the diagnostic runs on a personal
   machine with other programs open. An unlikely event with an
   unacceptable outcome (killing an unrelated program) is worth closing
   when the fix is small.
2. **The Windows run is the evidence M0A acceptance depends on.** If a
   diagnostic quietly continued after unresolved cleanup (F-005), or
   recovery accepted an unreadable journal (F-004), the Windows report
   could be wrong in ways nobody would notice afterwards.

Claude does not agree with every part of every finding. F-003 is
partially accepted: two of its five required outcomes were already met
(see below).

## Finding dispositions

| ID | Priority | Disposition | Summary |
|---|---|---|---|
| F-001 | P0 | **ACCEPT** | Diagnostic and test cleanup killed by PID alone. Fixed: identities captured at claim time, cleanup only on a matching start token, results split into attempted / confirmed / refused |
| F-002 | P0 | **ACCEPT** | A missing start token or a failed process list was treated as "alive" and authorized signals. Fixed: new `unverified` and `inspection-failed` states never authorize a signal; the owned child handle is used as ownership evidence for the root |
| F-003 | P1 | **PARTIALLY ACCEPT** | Budget preservation and no-automatic-repeat were already met. The real gap: an attempt reserved without a recorded PID was not treated as unresolved, and the PID was journaled only after the start-time lookup (up to about a second on Windows). Fixed |
| F-004 | P1 | **ACCEPT** | Any unparseable journal line was skipped. Fixed: incomplete final write and intermediate corruption are told apart; both block; evidence preserved. A related defect was also found and fixed (see below) |
| F-005 | P1 | **ACCEPT** | Each diagnostic check had its own registry, so unresolved cleanup did not stop later checks. Fixed: session-level execution safety; later process-starting checks are skipped and reported |

### F-001: Diagnostic process identity (ACCEPT)

**Evidence at `559233f`:**

- `tools/diagnostics/checks.ts:144-145`: `aliveOf()` built identities as
  `{ pid, startToken: null }`.
- `src/m0/process-tree.ts:220-224` (Linux): with a null start token the
  comparison is skipped and any process at that PID is `'alive'`.
- `tools/diagnostics/checks.ts:150-154`: `cleanup()` then called
  `process.kill(pid, 'SIGKILL')` on those PIDs.
- The test helpers did the same: `test/m0a/helpers.ts:160` (null start
  token) and `:168` (`process.kill(pid, 'SIGKILL')`).

The PIDs come from the fake provider's PID file and were acted on
seconds later, so a PID freed and reused in between would have been
killed.

**Correction:**

- New module `src/m0/owned-processes.ts`, shared by the diagnostics and
  the tests:
  - `PidClaimWatcher` captures each claimed process's start token the
    first time the claim is seen. Ownership is graded as
    `parent-chain` (the PID descends from this Node process in the same
    process list) or `claim-time` (identity captured at claim time but
    the parent chain was already broken, for example an orphaned
    grandchild). A process that cannot be identified is recorded as an
    unverified claim, never as owned.
  - `safeCleanup()` signals only processes whose current start token
    matches, re-checks the token immediately before the signal, and
    reports `attempted`, `confirmedGone`, `stillAlive` and `refused`
    separately. `resolved` is true only when every claim is confirmed
    gone.
- `aliveOf()`, `cleanup()`, `readPids()` and `waitPids()` were removed
  from `checks.ts`. `aliveCount()` and `forceKill()` were removed from
  the test helpers, and the tests that used them (T14, T15, T22) now
  use identity-based checks.

**Regression test T25** (PID reuse during diagnostic cleanup): a
simulated reuse (a recorded start token that no longer matches) is
never signalled, and the process holding the PID keeps running. Reuse
between the liveness check and the signal is caught by the re-check,
which uses an injected process list so no unrelated process is
touched. A matching identity is cleaned up and confirmed. A claim
without a captured identity is refused. Ownership grading is checked on
a real fake tree, and a source check confirms the diagnostics, session
and test helpers no longer build null-token identities or call
`process.kill`.

### F-002: Unavailable process identity (ACCEPT)

**Evidence at `559233f`:**

- `src/m0/process-tree.ts:237`: when the process snapshot failed, an
  identity with a null token became `'alive'`.
- `:224` and `:243`: a null token on either side compared as `'alive'`.
- `:360`: in `terminateTree()`, a null root token counted as a match,
  so the root's descendants were added as targets.
- `:409`: the process group was signalled unless the root was
  positively `'reused'`. An unknown root still authorized a group
  signal.
- `:167-171`: `getIdentity()` returned a null token when the snapshot
  failed, and `spawn-attempt.ts:285-286` fell back to a null token on
  any error.

**Correction:**

- `ProcessState` is now `alive | dead | reused | unverified |
  inspection-failed`. Only `alive` means "confirmed original process,
  still running". `dead` requires that no process holds the PID (or
  only a zombie). `reused` means the PID now belongs to another
  process.
- On Linux, an unreadable `/proc/<pid>/stat` (other than "no such
  process") is now `inspection-failed`, not "dead".
- `terminateTree()` signals the root, its tree or its process group
  only when the root is confirmed by start token (`identity-match`) or
  this process still holds the root's unreaped child handle
  (`owned-handle`). On POSIX the PID cannot be reused before the parent
  reaps it. On Windows it cannot be reused while a handle is open.
  `spawn-attempt.ts` passes this as `rootHandleLive`. The process group
  may also be signalled once the root is confirmed gone, because POSIX
  does not reuse a PID while its process group still exists.
- Targets that are `unverified` or `inspection-failed` are never
  signalled. They are listed in the new `uncertain` field, the status
  is `unknown`, and `spawn-attempt.ts` records them as unresolved work
  (reason `identity-uncertain`), which blocks further launches.
- Evidence now includes `rootAuthority` (`identity-match`,
  `owned-handle` or `none`).

**Regression test T26** (unavailable or ambiguous identity): covers the
five states on a real fake process plus injected failures. It checks
that no signal is sent for a root without a start token and without a
handle, and that none is sent when the process list cannot be read. The
owned handle is shown to authorize Stop. At the `runAttempt` level,
with every termination-time process-list read failing, Stop still
works through the owned handle. In that case no target is reported as
contained unless it is confirmed gone, and an uncertain result blocks
the next launch.

**Residual risk (documented, not fixed):** a check-then-signal race of
a few milliseconds remains for descendants, as with any PID-based
signal. Closing it needs OS-level handles or Job Objects, which are out
of scope.

### F-003: Interrupted launch recovery (PARTIALLY ACCEPT)

**What was already met at `559233f`:**

- *Preserve consumed attempt budgets*: `reserve` is journaled before
  dispatch (`attempt-registry.ts`, `reserve()`), and replay recounts
  it, so an interrupted attempt still counts.
- *Do not automatically repeat ambiguous attempts*: the turn map is
  rebuilt on replay, so the same turn is refused as
  `rejected_duplicate`. Nothing in the code retries.

**What was not met:**

- `attempt-registry.ts:272`: recovery marked an interrupted attempt as
  unresolved **only if a root PID had been journaled**. An attempt that
  crashed after `spawn()` but before `recordSpawn` was interrupted but
  not unresolved, so further launches were allowed while a process
  might be running.
- `spawn-attempt.ts:216-295`: the PID was journaled only after
  `await identityReady` (the start-time lookup: one PowerShell CIM
  query on Windows, about one second). That widened the window.

**Correction:**

- New journal entries: `dispatch` (written immediately before
  `spawn()`), `spawn` (the PID, written synchronously right after
  `spawn()` returns, before anything is awaited), then `identity` (the
  start token).
- Recovery classifies each unclosed attempt:

  | Kind | Journal state | Result |
  |---|---|---|
  | `never-dispatched` | reserve only | Interrupted. Budget consumed, turn not repeatable, no block (no process can exist) |
  | `launch-unaccounted` | dispatch, no PID | Interrupted **and unresolved** with no PIDs. Launches blocked |
  | `identity-unrecorded` | PID, no start token | Interrupted and unresolved. Recovery cleanup must not signal on the PID alone (F-002) |
  | `running` | PID and start token | Interrupted and unresolved. Identity can be verified and the work resolved after verified cleanup |

- `unresolved` is journaled before `interrupted`, so a crash during
  recovery cannot lose it.
- **Operator resolution** without silently discarding the uncertainty:
  `acknowledgeUnresolved(attemptId, note)` requires a non-empty note,
  journals it as `acknowledged`, and keeps the attempt record (still
  interrupted, still counted, never retried). `markResolved` remains
  for work verified gone by identity. M0A has no user interface; the
  operator steps are described in the Windows guide's troubleshooting
  section. A full recovery system is not introduced.
- Test-only fault hooks (`HarnessContext.faultHooks`) let a test end
  the parent at each point of the launch sequence. They are inert
  unless set, and only `test/fixtures/crash-host.ts` sets them.

**Regression test T27** (interruption between launch and durable
registration) uses a real parent process ended abruptly at three
injected points (after dispatch, after spawn before the PID is
journaled, after the PID before the start token), plus the
reserve-only case. It shows that the fake processes really do run with
no PID on record (3 of 3 alive in the cloud run), that launches stay
blocked, that the operator acknowledgement requires a note and
persists, and that recovery cleanup never signals an unverifiable PID.

### F-004: Journal integrity (ACCEPT)

**Evidence at `559233f`:** `attempt-registry.ts:226-231`. The
`JSON.parse` catch did `continue; // torn final line after a crash` for
**every** line, wherever it was. A corrupted `close`, `unresolved` or
`spawn` entry in the middle of the journal was silently skipped. Replay
errors (for example an entry for an unknown attempt) threw out of
`recover()` instead of being reported.

**Related defect found during the fix:** after a crash that left a
final line without its newline, the next append would have been glued
onto that fragment. That would have turned a harmless torn tail into an
unparseable intermediate line.

**Correction (append-only, proportionate to M0A):**

- Each line is parsed and **structurally validated** (`validEvent`).
  Replay errors are caught and reported with line numbers.
- An unparseable final line without its newline is an
  `incomplete-final-write`. Recovery appends a newline, so later writes
  stay separate, and a `torn` marker naming the line and a SHA-256
  prefix of its content, so later recoveries recognize the same
  fragment instead of calling it corruption.
- Anything else (malformed, invalid shape, or an inconsistent entry such
  as one naming an unknown attempt) is **corrupt**.
- Both states block new launches. An incomplete final write can be
  acknowledged by the operator (`acknowledgeIncompleteWrite(note)`,
  journaled). A corrupt journal cannot be acknowledged: it must be
  archived for review and replaced by a new journal.
- The journal is never rewritten or truncated, so the original bytes
  remain as evidence. Issues are reported with line number, kind and a
  hash prefix, never the content.
- A complete final entry missing only its newline is replayed normally.

**Regression tests:**

- **T28** (corrupted intermediate entry): covers malformed, invalid
  shape and inconsistent entries. It checks that the evidence bytes are
  preserved and that a corrupt journal cannot be acknowledged. It shows
  an incomplete final write being recognized again after a restart,
  acknowledged, and persisting, and that a complete final entry with
  only its newline missing is replayed.
- **T29** (interrupted recovery across repeated restarts): unresolved
  work, budget and records are identical after three restarts, with no
  duplicate interruption entries. A crash during recovery itself loses
  nothing. Launch-unaccounted work and its acknowledgement persist.
  Corruption is detected on every restart.

### F-005: Diagnostic session safety (ACCEPT)

**Evidence at `559233f`:** `tools/diagnostics/checks.ts:82`. Every
check created its own `new AttemptRegistry()`, and nothing carried
"unresolved" from one check to the next. After a failed cleanup,
`stillAliveAfterCleanup` was reported, but later checks still started
processes.

**Correction:** new `tools/diagnostics/session.ts` (`DiagSession`).

- Checks keep their own registries and temporary folders, so test
  isolation is preserved. The session tracks each process-starting
  check's watchers and registries.
- After each process-starting check, the session settles it:
  identity-checked cleanup of every claimed fake process. The check's
  harness-unresolved work counts as settled only if each of its PIDs
  was independently confirmed gone by identity. Launch-unaccounted work
  never counts as settled. A check that throws blocks the session.
- While the session is blocked, later process-starting checks are
  **skipped** and reported as `UNKNOWN` with `skipped: true` and the
  blocking check. Read-only checks still run.
- Every process-starting check carries `sessionCleanup` evidence:
  claims, ownership grade, `cleanupAttempted`, `cleanupConfirmedGone`,
  `cleanupStillAlive`, `cleanupRefused`, and the session block state.
  The check's own status is never changed by the secondary cleanup, so
  a failed containment stays FAIL.
- The report has a new "Execution safety" section and an
  `executionSafety` field (JSON schema 2, tool version 0.2.0).

**Regression tests:**

- **T30** (unresolved execution across scenarios): processes that ignore
  termination block later launching checks, which never run, while
  read-only checks do run. A check that throws blocks the session. Harness
  unresolved work blocks unless independently confirmed gone, and a
  FAIL stays FAIL when it is.
- **T31** (cleanup failure reporting): a failed cleanup is reported as
  attempted but not confirmed. A successful cleanup is reported as
  confirmed, without changing FAIL. Unverifiable identities are refused
  and appear in the Markdown "Execution safety" section.

## Assignment 002.2: final diagnostic ownership safeguard (F-001 residual)

**Review outcome of 002.1 (from Eric's Assignment 002.2):** the
corrections to F-002 to F-005 and the overall architecture are accepted.
One residual F-001 concern remained. Grok considered the claim-time
ownership window acceptable for offline diagnostics. The Project
Architect preferred to remove it before the run on Eric's everyday
Windows computer.

**Claude's assessment: agree with the Architect, ACCEPT.** The residual
risk was the one Claude listed as limitation 3 in the 002.1 packet. A
`claim-time` identity is read from a PID file that the process writes
itself. If the PID were reused between that write and the capture, the
captured identity would belong to the wrong process, and 002.1 would
still have killed it. The fix costs nothing in safety, because every
fake process already has a bounded lifetime. It costs about 20 seconds
of diagnostic time.

**Invariant implemented:** a matching identity captured from a PID-file
claim, without independently established ownership, never authorizes
forceful termination.

- `safeCleanup()` force-terminates only `parent-chain` processes (the
  process list showed them descending from this Node process) whose
  start token still matches.
- `claim-time` processes and unverified claims are never signalled. They
  are recorded in `ownershipUncertain` and observed until their bounded
  lifetime has passed (`expectedExitBy` + 5 s grace, capped at 130 s).
  Natural exit is then verified.
- The report separates `forcedGone`, `naturalGone` and `alreadyGone`.
  A process still present at the deadline is `refused`, with the reason
  "ownership not independently established". `resolved` is false and the
  diagnostic session blocks further process-starting checks.
- Check statuses are unchanged by cleanup: `SIM-BREAKAWAY-UNOBSERVED`
  still reports FAIL.
- Test helpers use the same `safeCleanup()`, so they cannot bypass the
  rule. Tests whose fakes are claim-time (T15b, T27) give those fakes a
  short lifetime and wait for them.

**Bounded lifetimes (audit):** `test/fixtures/fake-provider.mjs` now
takes `--lifetime <ms>` (1 000 to 120 000, default 120 000). It passes
the value to every descendant, including the detached grandchild, and
arms a hard-cap exit timer for every scenario and exceptional path. The
cap was previously missing for scenarios without an idle loop: `slow`
relied on its 60 s reply and `__detach-middle` on its middle lifetime.
`crash-host.ts` passes a lifetime to its fakes and exits by itself after
60 s.

Diagnostic lifetimes are 60 s for tree checks, 20 s for the breakaway
check and 90 s for the parent-crash check. Each comfortably exceeds the
time its check needs, so a natural exit cannot be mistaken for
containment.

**Regression test T32:**

- A claim-time identity alone never triggers a kill (recording kill
  never called); natural termination of all three processes is
  recognized and verified.
- Parent-chain ownership is still force-cleaned.
- A claim-time process that outlives the deadline is refused and blocks
  later checks, while the check's FAIL is preserved.
- The real `SIM-BREAKAWAY-UNOBSERVED` check keeps FAIL and never lists an
  ownership-uncertain process as forced.
- A `slow` fake with a 1.5 s lifetime ends on its own.

## Known breakaway limitation (unchanged by design)

No Job Object or native helper was added (assignment section 7).
`SIM-BREAKAWAY-UNOBSERVED` is preserved and still reports **FAIL** when
the escaped grandchild survives Stop. Its secondary cleanup now runs
with identity checks, and the evidence shows the outcome. In the 002.1
cloud run the leaf was captured with a `claim-time` identity, killed and
confirmed gone. Since 002.2 such a leaf is no longer killed: it is
observed until it ends on its own (cloud run: about 18.5 s, confirmed in
`cleanupNaturalGone`).
Unsafe or unknown cleanup is reported and blocks later checks. Windows
containment evidence is still required before any architectural
decision.

## Accepted implementation decisions retained

Node.js 24 LTS, TypeScript 6.0.3, zero runtime dependencies, native
`node:test`, the fake-provider architecture, the six-attempt Council
limit, the billing guard and environment-variable prefix restrictions,
the cloud and Windows split, and the provisional provider output
fixtures are all unchanged.

## Assignment 002.3: first native Windows run

The first native Windows run of the 002.2 code produced 7 failing tests
(12 with parent groups). Each is root-caused and corrected in
[M0A-windows-run-1-analysis.md](M0A-windows-run-1-analysis.md). In
short: two test-fixture or platform-assumption defects (T1, T27), one
Windows-specific environment behaviour (T8), one test timing defect
(T26) and one Windows process behaviour (T31, T32) that also exposed a
reporting defect in `safeCleanup` (cascade-ended processes were counted
as natural exits). No assertion was weakened to pass: each corrected
test still proves the safety property it covered, and several now prove
more (outcome accounting, POSIX kill counts, no signal on a PID alone in
every case). The F-001 to F-005 safeguards are unchanged. The Job Object
question is answered by a recommendation only, in
[../../research/windows-job-objects.md](../../research/windows-job-objects.md).

## Assignment 002.4: second native Windows run

The second native Windows run of the 002.3 code (source fingerprint
`712a7f121f9d9069`, matching head `67b4174`) passed: 140 tests, 135
passed, 0 failed, 5 platform skips; diagnostics with no unresolved
processes. All seven run-1 failures are resolved. Supplied and reviewed
by Eric and ChatGPT; recorded in
[M0A-windows-verification-evidence.md](M0A-windows-verification-evidence.md).
The unobserved-breakaway containment gap remains open and keeps M0A open.

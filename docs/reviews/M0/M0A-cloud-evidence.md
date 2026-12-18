# M0A cloud evidence (Assignments 002, 002.1 and 002.2)

| Item | Value |
|---|---|
| Environment | Claude cloud project, Linux x64 container (not Windows) |
| Runtime | Node.js v24.22.3, npm 11.19.1 |
| Date | 2026-12-18 |
| Branch | `claude/project-thread-kx1fb4` |
| Provider CLIs started | **None.** Every launch was the fake provider (`node test/fixtures/fake-provider.mjs`), enforced by the M0A execution policy (T23) |

A cloud result never satisfies a Windows row (ADR-002). Every Windows
column below is **PENDING** until Eric runs the
[Windows verification guide](../../milestones/M0A-windows-verification-guide.md).

## Commands and observed results

| Command | Observed result |
|---|---|
| `npm ci` | `added 3 packages` (typescript 6.0.3, @types/node 24.19.5, undici-types 7.24.6); lockfile unchanged |
| `npm run typecheck` | Exit 0, no diagnostics (`tsc -p tsconfig.json`, strict, `noEmit`) |
| `npm test` | Exit 0. `tests 93, pass 93, fail 0, skipped 0`, about 28 s. Repeated three times with the same result; no fake process left running afterwards (`ps` check) |
| `npm run diagnostics` | Exit 0. Reports written. PASS 18, FAIL 3, UNKNOWN 7, NOT_APPLICABLE 2; report self-check PASS |
| `npm run test:report` | Exit 0; sanitized output file written; no sentinel or identity strings |

No test is skipped in the cloud. On Windows, five sub-tests are
platform-specific and report `# SKIP` with a reason (T11 signal exit,
T17 late-output writers, T23 shell-script stand-in, T1 POSIX file
modes); the Windows-only behaviour they correspond to is covered by the
diagnostic checks.

## Test matrix T1 to T24 (Assignment 002)

| Test | Description | Cloud result | Windows result | Evidence (cloud) | Outstanding verification |
|---|---|---|---|---|---|
| T1 | Executable resolution | PASS (7 sub-tests) | PENDING | Explicit path wins; relative and separator names rejected; missing = `missing`; PATH order; Windows PATHEXT and `.cmd`/`.ps1` shim rules emulated on Linux | Real PATHEXT and shim layout on Windows (`PROV-*-EXECUTABLE`) |
| T2 | Subprocess creation | PASS | PENDING | Child cwd is a new empty per-attempt directory; `shell: false`, `windowsHide: true` asserted in source | `windowsHide` behaviour on Windows |
| T3 | Safe argument handling | PASS (2) | PENDING | 16 hostile arguments (quotes, `&`, `\|`, `%VAR%`, `^`, newline, Unicode, empty, trailing backslash) round-trip unchanged; `.cmd`/`.bat`/`.ps1` refused | Windows command-line quoting (`SIM-ARGS`) — the real risk (U10) |
| T4 | Standard input | PASS (3) | PENDING | Prompt and 200 KB prompt delivered byte-exact (SHA-256); stdin closed; over-cap prompt refused before dispatch, no budget used | — |
| T5 | Standard output | PASS | PENDING | 300,000 bytes counted, capped at 64 KiB, `stdoutTruncated`; truncated output never parsed | — |
| T6 | Standard error | PASS | PENDING | stderr captured separately, home path, sentinel and key pattern redacted; reply from stdout only | — |
| T7 | Structured output parsing | PASS (6) | PENDING (not required) | Claude `is_error` before `result` (incl. `subtype: success` + `is_error: true`); Codex JSONL; Grok provisional; malformed/empty invalid | Fixture shapes vs real output (M0B) |
| T8 | Environment allowlist | PASS | PENDING | Three launches: only allowlisted names plus dedicated home and marker; `NODE_OPTIONS`, proxies, unrelated names dropped | Windows-added variables |
| T9 | Synthetic credential leakage | PASS (2) | PENDING | Sentinels in a synthetic parent env and in `process.env`: absent from child env names and values, stdout, stderr, harness log, report file, registry. One cloud name (`ANTHROPIC_BASE_URL`) pre-existed and was not overwritten | — |
| T10 | Billing fallback prevention | PASS (21) | PENDING | 16 ambiguous configurations return `blocked_billing` with spawn count 0 and budget unchanged; denylisted child env, unknown provider blocked; clean control launches | Account-side billing stays UNKNOWN (condition C) |
| T11 | Exit codes | PASS (4) | PENDING | 0 → success; 3 → unknown_failure; 64 → unknown_failure; external SIGKILL → interrupted | Windows exit-code mapping |
| T12 | Timeout | PASS | PENDING | 700 ms deadline → `timed_out`, termination `contained`, timestamps recorded | Windows taskkill path (`SIM-TIMEOUT`) |
| T13 | Manual cancellation | PASS | PENDING | AbortSignal → `cancelled`, tree contained, termination after Stop, partial output not a reply; abort before dispatch launches nothing | Windows (`SIM-CANCEL`) |
| T14 | Process-tree containment | PASS (POSIX process group) | **PENDING (required)** | Root, child, grandchild all targeted; all gone (independent check) in about 30 ms; actions: SIGTERM group, SIGKILL group | **`taskkill /T /F` on Windows with timings (`SIM-TREE-CONTAINMENT`)** |
| T15 | Orphaned children | PASS (3), with a documented gap | **PENDING (required)** | (a) orphaned grandchild observed before its parent exited is killed individually; (b) a grandchild that escapes before any snapshot **survives** and is not claimed as contained; (c) a survivor becomes unresolved work and blocks the next launch until verified gone | **Windows behaviour (`SIM-BREAKAWAY-OBSERVED`, `SIM-BREAKAWAY-UNOBSERVED`). Job Object follow-up if confirmed** |
| T16 | Interrupted execution | PASS | PENDING | Crash mid-output → `interrupted`; exactly one launch; budget consumed; same turn cannot restart | Windows crash exit path |
| T17 | Late output rejection | PASS (4) | PENDING | 11 late chunks after Stop discarded; late valid result not stored; registry rejects closed, unknown, mismatched and duplicate results | Windows: Stop is immediate hard termination (`SIM-LATE-OUTPUT` is NOT_APPLICABLE there) |
| T18 | Duplicate execution prevention | PASS (3) | PENDING (not required) | Duplicate refused without budget; 8 parallel starts → 1 launch; unique ids; 7th Council attempt refused (limit 6) | — |
| T19 | Cross-session isolation (fake) | PASS (2) | PENDING | Two concurrent runs: separate empty cwds, own marker, own simulated provider home only; resume/continue/fork flags refused for all labels | Real provider session isolation is **not** proven (condition F; M0B) |
| T20 | Rate-limit simulation | PASS | PENDING (not required) | Claude, Codex, Grok shapes → `quota_reached`; one launch; no other provider; run paused | Real quota output shapes (M0B) |
| T21 | Authentication failure | PASS | PENDING (not required) | Claude exit 1 and exit 0, Codex → `login_required`; text never stored as reply; run paused | Real login-failure shapes (M0B) |
| T22 | Parent crash | PASS | **PENDING (required)** | Parent killed with 3 fake processes alive; journal recovery marks attempt `interrupted`, blocks launches, identity-checked cleanup `contained`, launches resume after verification | **Windows behaviour (`SIM-PARENT-CRASH`)** |
| T23 | Zero real launches | PASS (5) | PENDING | Stand-ins named codex/claude/grok refused before spawn and never executed; policy admits only Node + fake script; test PATH has no provider; launch log all `node`; single spawn site | — |
| T24 | Independent Council inputs | PASS (4) | PENDING (not required) | Three frozen snapshots: no peer answers, no other channel, own marker only, immutable, unaffected by later history | Full Council behaviour is M1 |

## Assignment 002.2: commands and observed results

Run on 2026-12-18 in the same cloud container, after the claim-time
ownership safeguard.

| Command | Observed result |
|---|---|
| `npm run typecheck` | Exit 0, no diagnostics |
| `npm test` | Exit 0. `tests 136, pass 136, fail 0, cancelled 0, skipped 0`, about 96 s (002.1: 130 tests, about 33 s). The extra time is deliberate waiting for natural termination: T32 (about 26 s), the end-to-end diagnostics test (about 20 s more) and T15b/T27 (about 6 s each). No fake process left running afterwards (`ps` check) |
| `npm run diagnostics` | Exit 0, about 28 s (002.1: about 10 s). PASS 18, FAIL 3, UNKNOWN 7, NOT_APPLICABLE 2 (unchanged). Self-check PASS; no unresolved processes; no check skipped. `SIM-BREAKAWAY-UNOBSERVED`: FAIL (unchanged); escaped leaf `claim-time`, not force-stopped, ended on its own after about 18.5 s (`cleanupNaturalGone`). Tree, observed-breakaway and parent-crash checks: all 3 processes `parent-chain` |
| `npm run test:report` | Exit 0; 136 pass, 0 fail; sanitized output file written |

### Test T32 (Assignment 002.2)

| Test | Description | Cloud result | Windows result | Evidence (cloud) | Outstanding verification |
|---|---|---|---|---|---|
| T32 | Claim-time ownership restriction | PASS (5) | PENDING | Claim-time identity never killed (recording kill unused); 3 of 3 ended naturally in about 3 s and were verified. Parent-chain ownership force-cleaned (3 of 3, no observation wait). A claim-time process that outlives the deadline is refused, blocks the next launching check, and the FAIL is preserved. The real breakaway diagnostic keeps FAIL with forced and natural cleanup kept separate. A `slow` fake with a 1.5 s lifetime ends on its own | How often identities are graded `claim-time` on Windows (process-list reads take about 1 s) |

Existing tests modified in 002.2 (no assertion removed or weakened):
T15b and T27 give their claim-time fakes a short `--lifetime` and wait
for them to end on their own. T25's owned-process records now include
`expectedExitBy`, and the two force-kill cases use the accurate
`parent-chain` grade (the test process is the fake's parent). T31's
unverifiable-identity case bounds observation to 300 ms.

## Assignment 002.1 corrections: commands and observed results

Run on 2026-12-18 in the same cloud container, after the corrections
for review findings F-001 to F-005 (see
[PR-002-review-dispositions.md](PR-002-review-dispositions.md)).

| Command | Observed result |
|---|---|
| `npm run typecheck` | Exit 0, no diagnostics |
| `npm test` | Exit 0. `tests 130, pass 130, fail 0, cancelled 0, skipped 0`, about 33 s (baseline before 002.1: 93 tests, all passing). No fake process left running afterwards (`ps` check) |
| `npm run diagnostics` | Exit 0. PASS 18, FAIL 3, UNKNOWN 7, NOT_APPLICABLE 2 (same counts and the same three FAILs as the 002 baseline); report self-check PASS; execution safety: no unresolved processes, no check skipped |
| `npm run test:report` | Exit 0; 130 pass, 0 fail; sanitized output file written; no sentinel strings |

During development one run had 1 of 130 failing (the existing report
self-check test built a schema 1 report without the new
`executionSafety` field). The fixture was updated to schema 2, that
file was re-run, then the full suite was run once more (result above).

### Test matrix T25 to T31 (Assignment 002.1)

| Test | Description | Cloud result | Windows result | Evidence (cloud) | Outstanding verification |
|---|---|---|---|---|---|
| T25 | PID reuse during diagnostic cleanup | PASS (6) | PENDING | A recorded start token that no longer matches is never signalled and the process holding the PID keeps running. Reuse between the check and the signal is caught by the re-check (injected process list). Confirmed identities are cleaned up and confirmed. Unverifiable claims are refused. Ownership graded `parent-chain` for a real fake tree. No null-token identity or `process.kill` remains in the diagnostics, session or test helpers | Windows start tokens come from CIM `CreationDate` (about 1 s per snapshot), which widens the claim-time capture window |
| T26 | Unavailable or ambiguous process identity | PASS (5) | PENDING | `alive`, `dead`, `reused`, `unverified` and `inspection-failed` distinguished. No signal for a root without a start token and without a handle, or when the process list is unreadable. The owned child handle authorizes Stop (`rootAuthority=owned-handle`). Uncertain targets are never reported as contained and block the next launch | Windows handle semantics (PID not reused while a handle is open) are documented OS behaviour, not yet observed here |
| T27 | Interruption between launch and durable registration | PASS (4) | PENDING | Real parent ended at three injected points. Journal contents checked exactly. Never-dispatched, launch-unaccounted (3 of 3 fake processes alive with no PID on record) and identity-unrecorded classified correctly. Launches blocked. Acknowledgement requires a note and persists. No signal on an unverifiable PID | Windows: whether children outlive an abruptly ended parent |
| T28 | Corrupted intermediate journal entry | PASS (5) | PENDING (platform-independent) | Malformed, invalid-shape and inconsistent entries make the journal corrupt and block launches. Original bytes preserved. A corrupt journal cannot be acknowledged. An incomplete final write is recognized across restarts, acknowledged and persists. A final entry missing only its newline is replayed | — |
| T29 | Interrupted recovery across repeated restarts | PASS (4) | PENDING (platform-independent) | Identical unresolved work, budget and records after three restarts. A crash during recovery loses nothing. Acknowledgement persists. Corruption is detected on every restart | — |
| T30 | Unresolved execution across diagnostic scenarios | PASS (3) | PENDING | Unkillable fake processes block later launching checks (never run, reported `UNKNOWN`, `skipped`) while read-only checks run. A thrown check blocks. Harness unresolved work blocks unless independently confirmed gone | Real Windows run of `npm run diagnostics` |
| T31 | Diagnostic cleanup failure reporting | PASS (3) | PENDING | Failed cleanup reported as attempted, not confirmed. Successful cleanup reported as confirmed, with FAIL kept. Unverifiable identities refused and shown in the Markdown "Execution safety" section | — |

Existing tests modified in 002.1 (assertions kept or strengthened, none
removed or weakened):

- T14, T15, T22 now use identity-based liveness checks and cleanup
  instead of PID-only helpers. T14 and T22 additionally assert that an
  identity was captured for all three fake processes. T22 additionally
  asserts that the interruption kind is `running`.
- T16 to T18 (registry sub-tests) use the new
  `recordDispatch` and `recordSpawn(attemptId, pid, posixGroup)` calls.
- The diagnostics report test expects schema 2, and its self-check
  fixture includes the new `executionSafety` field. It also asserts
  that every simulation check carries `sessionCleanup` evidence and
  that a surviving breakaway process stays FAIL.

Additional tests (not numbered in the proposal): diagnostic report
sanitization end to end, and the self-check refusing an unsanitized
draft; emulated Windows tree-walk rule for stale parent PIDs.

## Cloud diagnostic results (sample)

The cloud is not the target platform; this run shows the utility
working. Full sanitized sample reports are in the PR-002 review packet.

| Check | Cloud status | Note |
|---|---|---|
| ENV-OS, ENV-NODE, ENV-PROCESS-SNAPSHOT | PASS | Node.js v24.22.3, `linux-proc` snapshots |
| ENV-TASKKILL, ENV-POWERSHELL | NOT_APPLICABLE | Windows only |
| PROV-CODEX/GROK-EXECUTABLE | UNKNOWN | Not installed in the cloud (not evidence of incompatibility) |
| PROV-CLAUDE-EXECUTABLE | PASS | A Claude Code CLI exists in the cloud container (host tooling); located, **not executed** |
| PROV-*-VERSION | UNKNOWN | Version checks deferred |
| ENV-CREDENTIAL-NAMES, BILL-CLAUDE | **FAIL** | The cloud container itself runs inside a Claude Code session and has `ANTHROPIC_BASE_URL` and many `CLAUDE_CODE_*` names set (names only; values not read). Correctly flagged |
| BILL-CODEX, BILL-GROK | UNKNOWN | Account-side billing cannot be verified by software |
| SIM-ECHO, SIM-ARGS, SIM-ENV-ISOLATION, SIM-BILLING-GUARD, SIM-TIMEOUT, SIM-CANCEL, SIM-TREE-CONTAINMENT, SIM-BREAKAWAY-OBSERVED, SIM-LATE-OUTPUT, SIM-PARENT-CRASH | PASS | |
| SIM-BREAKAWAY-UNOBSERVED | **FAIL** | Known gap: escaped grandchild survived Stop; not claimed as contained; cleaned up by the diagnostic afterwards |
| SAFE-NO-NETWORK | PASS | No network module in the harness, diagnostics or fake provider |

## Assignment 002.3: commands and observed results

Run on 2026-12-18 in the cloud container (Linux, Node.js 24.22.3) at
code commit `0873129` (docs commit `2f8d916` on top). These are **not**
Windows results.

| Command | Observed result |
|---|---|
| `npm run verify:windows` | Exit 0, about 2 minutes. Overall PASS, marked "NOT Windows evidence". Prerequisites PASS; typecheck PASS (exit 0, 2 s); diagnostics PASS (exit 0, 28 s; PASS 18, FAIL 3, UNKNOWN 7, NOT_APPLICABLE 2, the same three expected cloud FAILs, no unresolved processes, self-check PASS); test suite PASS (exit 0, 96 s; `tests 140, pass 140, fail 0, skipped 0`) |
| Source identification | Source fingerprint `712a7f121f9d9069` (54 files). The same value was computed from a `git archive` export of the commit (no `.git` folder, as in a ZIP download), where the revision is correctly reported as unavailable |
| Leftover processes | None (`ps` check after the run) |

New and changed test evidence (cloud): T1 native-path subtest PASS;
T8 reports no runtime-added names on Linux; T27 reports
`after crash: tree-running (claims seen 3/3)` in both crash cases (the
POSIX expectation); T32 parent-chain cleanup `attempted=3 forced=3
cascade=0 natural=0` (POSIX: 3 kills required); the emulated Windows
cascade subtest shows 1 kill, 2 cascade, 0 natural.

Windows re-verification is required for T1, T8, T26, T27, T31, T32 and
`SIM-ENV-ISOLATION` (see the analysis document).

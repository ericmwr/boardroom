# M0A cloud evidence (Assignment 002)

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

## Test matrix T1 to T24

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

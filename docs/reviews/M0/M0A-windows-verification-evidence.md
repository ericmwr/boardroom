# M0A native Windows verification evidence (Assignment 002.4)

**Provenance.** This evidence was **supplied and reviewed by Eric and
ChatGPT**. Eric ran the verification on his Windows computer, and
ChatGPT independently retrieved and reviewed the generated reports
there. Claude did not run the Windows verification and did not see the
raw report files for this run; this document records the results as
supplied in Assignment 002.4. No personal environment values are
recorded.

## Run 2 (2026-12-18): verification of the 002.3 corrections

| Item | Value |
|---|---|
| Platform | Windows 11 Home, x64, release 10.0.26300 |
| Node.js | v24.20.0 |
| Command | `npm run verify:windows` |
| Assignment / tool / schema (from the reports) | 002.3 / 0.3.0 / 3 |
| Source fingerprint (from the reports) | `712a7f121f9d9069` |
| Expected fingerprint | `712a7f121f9d9069` for PR #2 head `67b4174b58d30225df7a3d4acd2bef701200cc3f` (code commit `0873129`). **Match** |
| Source revision | Unavailable (expected): the verification folder was reconstructed from the previous build plus the supplied incremental diff and was not a Git checkout. The matching fingerprint shows that the code which ran is the reviewed code |
| Overall verification | **PASS** |

### Steps

| Step | Result |
|---|---|
| Runtime prerequisites | PASS |
| Strict typecheck | PASS |
| Offline diagnostics (execution) | PASS: no unresolved processes, no session blocks, no skipped checks |
| Offline test suite | PASS: 140 total, 135 passed, 0 failed, 0 cancelled, 5 platform-specific skips |

The list of skipped tests was not part of the supplied summary. They
are most likely the same five POSIX-only cases as in run 1 (T1 POSIX
file modes, T11 signal exit, T17 late output after Stop and after the
deadline, T23 shell-script stand-in), since 002.3 changed no skip
condition (inferred, not confirmed).

### Resolution of the seven original Windows failures (run 1, 002.2 code)

Root causes and corrections: [M0A-windows-run-1-analysis.md](M0A-windows-run-1-analysis.md).

| Test | Run 1 failure | Run 2 result | Confirmation |
|---|---|---|---|
| T1 Windows rules (emulated) | `missing` instead of `cmd` | Resolved (0 failures) | Fixture now uses host path rules |
| T8 environment allowlist | 5 unexpected names | Resolved | Runtime-added names accepted on Windows only; allowlist unchanged |
| T26 owned child handle | handle still live after `contained` | Resolved | Bounded wait for the exit event |
| T27 crash after spawn | 0/3 fake processes started | Resolved | Reported `after crash: root-ended (claims seen 0/3)`, as predicted |
| T27 crash before identity | 0/3 fake processes started | Resolved | Reported `after crash: root-ended (claims seen 0/3)`, as predicted |
| T31 successful cleanup | 1 attempt instead of 3 | Resolved | Outcome-based assertions passed |
| T32 parent-chain forced cleanup | 1 attempt instead of 3 | Resolved | Reported `attempted=1 forced=1 cascade=2 natural=0`, as predicted |

The T27 and T32 lines confirm, on this PC, the Windows behaviour
inferred in 002.3 from the libuv source: Node.js ends a program's
non-detached direct children when that program ends (kill-on-close
job), and the children's own Node.js jobs carry it down the tree.

### Diagnostic results

18 PASS, 4 FAIL, 7 UNKNOWN, 1 NOT_APPLICABLE (the same counts as run 1).

| Finding | Status | Classification |
|---|---|---|
| `PROV-CLAUDE-EXECUTABLE`: only an npm `.cmd` launcher, which the no-shell policy cannot start | FAIL | Environment finding to resolve before M0B |
| `ENV-CREDENTIAL-NAMES`: one credential variable **name** (`OPENAI_API_KEY`) is set; its value was not read | FAIL | Environment finding to resolve before M0B |
| `BILL-CODEX`: the billing guard blocks codex because of that name | FAIL | Correct guard behaviour |
| `SIM-BREAKAWAY-UNOBSERVED`: a detached grandchild that was never observed escaped containment | FAIL | **Unresolved production containment requirement** |
| `SIM-LATE-OUTPUT` | NOT_APPLICABLE | Expected on Windows |
| Provider executables and versions, `BILL-CLAUDE`, `BILL-GROK` | UNKNOWN | Expected until M0B |

For the escaped process: it ended on its own after a natural observation
of 16409 ms, and no forced cleanup was attempted on it (its ownership
could not be independently established). The FAIL stays.

## What this run establishes, and what it does not

**Established (offline harness verification, native Windows):**

- The M0A offline harness, its fake-provider test suite and the
  diagnostic utility run correctly on native Windows: every test passes
  or is a documented platform skip.
- All seven run-1 failures are resolved, and the predicted Windows
  behaviours are confirmed.
- Observed process trees are contained on Windows (T14, T15 observed
  cases, T22 and the matching diagnostics), with identity-checked
  cleanup, no unresolved processes and no blocked checks.
- The single-command verification and the source fingerprint work on
  Windows, including for a folder that is not a Git checkout.

**Not established (unresolved production containment requirement):**

- A descendant that detaches before Boardroom observes it is **not
  contained** on Windows. In the test it ended only because the fake
  provider has a built-in time limit; a real provider CLI has none.
- So the M0A exit criterion "process-tree containment demonstrated on
  Windows" is met for observed processes only. It is not met for
  unobserved breakaway processes.

## Status consequences

- **M0A stays formally open**, pending resolution of the containment
  requirement above.
- **Next proposed engineering assignment:** evaluation of Windows Job
  Object containment (proposal first, then independent review and
  approval), starting from
  [../../research/windows-job-objects.md](../../research/windows-job-objects.md).
  This is a proposal; it is not authorized.
- **M0B remains unauthorized.**

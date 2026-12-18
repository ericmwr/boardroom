# M0A Windows run 4: evidence (Assignment 004A.4)

Native Windows verification of the 004A.3 containment corrections. Eric
ran the reports on his PC, the Architect reviewed them independently, and
Claude reviewed them independently in Assignment 004A.4. This document is
a **sanitized summary**. The raw reports are not committed, because they
contain machine-specific process IDs, timestamps and environment details.

**Status: technically verified and formally accepted by Eric
(Assignment 004A.5), pending the merge of PR #4.**

## 1. What ran

| Item | Value | Basis |
|---|---|---|
| Date | 2026-12-18, about 22:41 to 22:45 UTC | Summary report |
| Command | `npm run verify:windows` (W17 opt-in not used) | Summary report |
| Assignment / tools | `004A.3` / diagnostics 0.5.0, report schema 3 | Both reports |
| **Source fingerprint** | **`83525dff63162dc2`** (77 files) | Both reports |
| Git revision | Not recorded by the tool: the copy was not a Git checkout (ZIP download) | Summary report |
| Platform | Windows 11 Home, build 26300, x64 | Summary report |
| Node.js | v24.20.0 | Summary report |
| Elevation | Not elevated (standard user) | W18 |
| Smart App Control | Off | W19 |
| Mark of the Web on the launcher files | Present (expected for a ZIP download); the launcher ran normally | W19 |
| Launcher, fault build and probe hashes | All three match their pins (`launcherAvailable: true`, `faultBuildHashMatches: true`, `probeHashMatches: true`) | W19 |

**The revision was verified by fingerprint, not by Git.** The fingerprint
covers `src/`, `tools/`, `test/`, `native/` (including the committed
binaries), `package.json`, `package-lock.json` and `tsconfig.json`.
`83525dff63162dc2` is the fingerprint of both `90e6fbc` (the 004A.3 code
commit) and `ff7303b` (the same code plus a docs-only commit). The run
therefore tested exactly the 004A.3 code and binaries. Whether the ZIP was
taken at `90e6fbc` or `ff7303b` cannot be told from the reports, and it
does not matter for the code.

## 2. Results

| Step | Result |
|---|---|
| Overall | **PASS** |
| **Containment verdict** | **ACCEPTED: 21 of 21 required checks PASS** |
| Runtime prerequisites | PASS |
| Strict typecheck | PASS |
| Offline diagnostics | PASS: 32 PASS, 3 FAIL, 7 UNKNOWN, 2 NOT_APPLICABLE; no unresolved fake processes; no session blocks; report self-check PASS |
| Offline test suite | PASS: 161 tests, **148 passed, 0 failed, 13 skipped**, 0 cancelled (about 173 s) |
| Control-channel violations | 0 (no `protocolViolation` in any check; the word "violation" does not appear in the test output) |

The 3 FAIL and 7 UNKNOWN results are all provider-readiness or billing
findings (section 6). None is a containment check.

### Containment checks (all PASS)

| Check | W | Key evidence (sanitized) |
|---|---|---|
| `CONTAIN-PREREQUISITES` | W19 | Build 26300 at or above 10240; all three hashes match |
| `CONTAIN-NON-ELEVATED` | W18 | `elevated: false` |
| `SIM-ECHO`, `SIM-ARGS` | W1, W2 | Production launcher, `providerInJob: true`, basis `job-empty`; 13 hostile arguments unchanged |
| `SIM-TIMEOUT`, `SIM-CANCEL` | W15 | Basis `job-empty`, complete member lists, no violation; job emptied in about 370 to 380 ms |
| `SIM-TREE-CONTAINMENT` | W4 | 3 of 3 alive before Stop and listed as members; job-empty; all 3 gone by identity, 484 ms after Stop |
| `SIM-BREAKAWAY-OBSERVED` | W4 | 2 alive before Stop (the middle process had exited on schedule), both listed; job-empty; 3 confirmed gone |
| **`SIM-BREAKAWAY-UNOBSERVED`** | **W3** | **Leaf not observed by the tracker, alive before Stop, listed as a member of Boardroom's job, basis job-empty, gone 374 ms after Stop (lifetime 20,000 ms); confirmed gone by identity** |
| `SIM-PARENT-CRASH` | W5 | 0 fake processes alive right after the simulated parent crash (kill-on-close ended the tree); journal recovery marked the attempt interrupted and blocked new launches |
| `SIM-CONTAIN-SETUP-FAILURE` | W8 | All 7 injected setup failures failed closed |
| `SIM-CONTAIN-LAUNCHER-KILLED` | W6 | Basis `kill-on-close` (intended), 3 confirmed gone |
| `SIM-CONTAIN-LAUNCHER-HANG` | W7 | Basis `kill-on-close` (intended), outcome cancelled, no unresolved work, 3 confirmed gone |
| **`SIM-CONTAIN-BREAKAWAY-DIRECT`** | **W9a** | Breakaway refused with **error 5**; control child created; probe and control child listed as members; job-empty; 3 confirmed gone |
| **`SIM-CONTAIN-BREAKAWAY-NESTED`** | **W9b** | **Breakaway from Node's job succeeded, and the child stayed in Boardroom's job**: it was alive before Stop, listed as a member, and confirmed gone by identity; job-empty; complete list |
| `SIM-CONTAIN-EXIT-LEAVE-DETACHED` | W10 | Identities captured before the attempt ended; 1 process still in the job at provider exit; leaf listed and confirmed gone |
| `SIM-CONTAIN-NESTED-JOBS` | W11 | 3 of 3 Node processes alive before Stop and listed; job-empty |
| `SIM-CONTAIN-OUTER-JOB` | W12 | Inner launcher inside the outer job; 3 of 3 identified independently before Stop and listed as inner members; inner and outer jobs empty; no violation on either |
| `SIM-CONTAIN-HANDLES` | W13 | 0 job handles visible inside the job; the provider has no fd 3 |
| `SIM-CONTAIN-DECOY` | W14 | Decoy alive after Stop and never a member; attempt tree listed and emptied |
| `SIM-CONTAIN-REPEAT` | W16 | 20 of 20 succeeded, all job-empty; no launcher left over; console host count unchanged |
| `SIM-CONTAIN-WMI-LIMITATION` | W17 | Not run (optional, opt-in). The limitation stays documented |

W9b answers the one question left open after run 3. On this Windows build,
a child created with `CREATE_BREAKAWAY_FROM_JOB` from inside Node's
breakaway-permitting job did not escape. The kernel's member list of
Boardroom's job included it, and Stop ended it. This matches Microsoft's
nested-job rule.

## 3. The 13 skipped tests

Each skip is expected on Windows and was listed in advance in the run 4
acceptance matrix.

| # | Test | Reason | Covered instead by |
|---|---|---|---|
| 1 | Resolution: non-executable files skipped; ELF and `#!` classified | POSIX-only file types | The Windows resolution rules (PATHEXT order) in the same test ran on Windows |
| 2 | Signal exit not caused by the harness gives `interrupted` | Windows has no POSIX signal exits | T16 Windows crash path |
| 3 | Output after Stop is discarded | POSIX fake traps SIGTERM to write late output; Windows Stop is immediate hard termination | Registry-level late-result tests; `SIM-LATE-OUTPUT` NOT_APPLICABLE for the same reason |
| 4 | Output after the deadline is discarded | Same POSIX-only late writer | Same |
| 5 | An executable named like a genuine provider is refused before spawn | Uses a POSIX shell-script stand-in | T23 "the policy only admits the Node runtime running the fake provider script" ran on Windows; the cloud run covers this subtest |
| 6 to 11 | T34, T35, T36, T37, T38, T39 | They use the cloud fake launcher, which the harness refuses on Windows by design | Native checks W1 to W19 with the real launcher |
| 12 | T40: rebuild from source is byte-identical | Needs the mingw cross compiler (cloud only) | Cloud `build.sh --check` (byte-identical at `90e6fbc`); the T40 hash and PE checks ran on Windows |
| 13 | T41: launcher message formatting (real C code) | Needs a host C compiler (cloud only) | Cloud T41 at -O0, -O2 and with sanitizers; on Windows the real messages were parsed without a single violation |

The two NOT_APPLICABLE diagnostics are `SIM-LATE-OUTPUT` (the reason in
row 3) and W17 (not run).

## 4. Resolution of the run 3 findings

| Finding | Run 3 | Correction (004A.3) | Run 4 | Status |
|---|---|---|---|---|
| F-001: kill-on-close instead of job-empty with 2 or more members (RC-1) | Protocol violations in every check with 2 or more job members | C-1 bounds-checked PID list; C-3 violations never accepted | Every check with 2 or more members reports job-empty with a complete list; 0 violations | **Resolved** |
| F-002: W9 breakaway created (RC-2) | Probe tested "some job"; no evidence either way | C-4 probe rewrite, W9a and W9b | W9a error 5 with a working control child; W9b child listed in Boardroom's job and gone | **Resolved** |
| F-003: T9 secret-scan hits (RC-3) | Full launcher SHA-256 in results | C-5 prefix and verified flag; scanner unchanged | T9 passed on Windows; self-check PASS; no scan findings | **Resolved** |
| F-004: T15b, T15c | RC-1 | C-1, C-2 | T15b reports the unobserved grandchild ended with the job (basis job-empty); T15c passed (no failed tests) | **Resolved** |
| F-005: W11 UNKNOWN, W12 FAIL; W10/W12 without independent evidence | RC-1 plus test design | C-1, C-6 | W11 3 of 3 listed; W12 3 of 3 identified before Stop and listed; W10 identities captured before the attempt ended | **Resolved** |
| F-006: overall PASS with failing containment checks (RC-4) | `verify:windows` treated check FAILs as findings | C-7 containment verdict | Overall PASS only together with verdict ACCEPTED (21 of 21) | **Resolved** |

## 5. Claude's independent assessment (004A.4)

Claude reviewed the three reports and compared them with the Architect's
summary in the 004A.4 assignment.

**Agreed (confirmed from the reports):** overall PASS; containment
ACCEPTED, 21 of 21; 148 passed, 0 failed, 13 skipped; 0 violations; 0
unresolved processes; self-check PASS; typecheck PASS; fingerprint
`83525dff63162dc2`. The unobserved grandchild was not observed by the
tracker, was listed as a job member, and was gone 374 ms after Stop
through job-empty evidence.

**Points to correct or qualify:**
1. **"Verified revision `ff7303b`"** is not literally recorded. The tool
   reports the Git revision as unavailable because the copy was a ZIP
   download. What the reports verify is the source fingerprint, and that
   is identical for `90e6fbc` and `ff7303b`. The code is verified; the
   exact commit is inferred. For future runs, a `git clone` (as in the run
   4 guide) records the revision too.
2. **"148 regression tests passed"** is correct, but the suite has 161
   tests, 13 of them skipped as expected. The cloud suite has 196, because
   skipped Windows-only parent tests hide their subtests in the count.
   This is not a discrepancy, but it should be quoted as 148 of 161.
3. **W5 (`SIM-PARENT-CRASH`)** reports method `windows-taskkill` with
   coverage `observed-processes-only`, which could look like a
   non-containment path. The evidence shows 0 fake processes alive
   immediately after the crash: kill-on-close had already ended the tree,
   and the taskkill recovery found nothing left. That supports
   containment; it does not weaken it.
4. **W17 was not run** in run 4. The WMI limitation is documented, not
   newly demonstrated. It is optional and does not affect the verdict.
5. The launcher files carried the **Mark of the Web**, and Smart App
   Control was **off**. If Smart App Control were on, the unsigned
   launcher might be blocked (it would fail closed). Signing remains an
   open decision.

Conclusion: the evidence supports the Architect's recommendation of
technical acceptance. Claude found nothing that contradicts it.

## 6. Provider readiness and billing findings (separate from containment)

These do not affect the containment verdict or M0A containment
acceptance. They matter for M0B (not authorized).

| Check | Result | Meaning |
|---|---|---|
| `PROV-CLAUDE-EXECUTABLE` | FAIL | Only a `.cmd` launcher (npm shim) was found; Boardroom never starts providers through a shell. A native executable path is needed before M0B |
| `PROV-CODEX-EXECUTABLE`, `PROV-GROK-EXECUTABLE` | UNKNOWN | Not found on PATH (not installed or not on PATH) |
| `PROV-*-VERSION` | UNKNOWN | No version from safe metadata; version commands are not authorized |
| `ENV-CREDENTIAL-NAMES` | FAIL | One credential variable name is set (name only; no value read) |
| `BILL-CODEX` | FAIL | That name is `OPENAI_API_KEY`, which could route Codex to API billing; Codex launches would be blocked while it is set |
| `BILL-CLAUDE`, `BILL-GROK` | UNKNOWN | No routing variables; account-side billing cannot be verified by software |

## 7. Remaining limitations (unchanged, preserved)

- **External service-created processes (K1).** A process created through
  another service (WMI `Win32_Process.Create`, Task Scheduler, COM
  out-of-process servers, `runas`) is not a descendant and is outside the
  job. Boardroom neither sees nor claims it. W17 demonstrates this
  (opt-in). See ADR-006.
- **Inferred immediate-job hierarchy (W9a).** That the detached probe's
  immediate job is Boardroom's job rests on libuv's documented behaviour
  (detached children are not put in libuv's job). It is supported by the
  probe being listed in Boardroom's job and by error 5, not observed
  directly. Another breakaway-forbidding job in between would also give
  error 5. That would not weaken containment, but it would make W9a less
  specific. Grok Review 009A raised this as its finding F-001 (P3, Low);
  disposition: accepted as a documented limitation, no correction
  (section 8).
- **Unsigned binaries.** Not code-signed; signing is Eric's decision if
  Smart App Control blocks the launcher.
- **Member lists capped at 64 PIDs**; incomplete lists are never full
  evidence.

## 8. Reviews

- **Architect:** independently reviewed the run 4 reports and recommends
  technical acceptance of M0A and approval of PR #4 for merge (as stated
  in Assignment 004A.4).
- **Grok Review 009A** (independent review of the implementation at
  `ff7303b`), recorded in Assignment 004A.5 from the Architect's summary
  of Grok's review (Claude did not see Grok's own text):
  - C-1 to C-9 adequately implemented.
  - The original native serialization defect (RC-1) resolved, by source
    inspection and regression evidence.
  - Native implementation appropriate for Windows run 4; no required
    corrections before run 4.
  - No material findings blocking merge following successful Windows
    verification; no additional architectural changes required.
  - The response-withholding requirement (section 9) is justified, with
    implementation deferred to the coordinator milestone.

  | 009A finding | Severity | Summary | Disposition |
  |---|---|---|---|
  | F-001: W9a immediate-job hierarchy | P3 / Low | Immediate-job status is inferred from detached-process behaviour, demonstrated membership and error 5; an intervening restrictive job remains a residual possibility | **Accept documented limitation.** No correction required. Run 4 then passed all 21 required containment checks. Recorded in section 7 |

  009A's F-001 is a different item from the run 3 findings F-001 to
  F-006 in section 4.
- **Eric:** formally accepted M0A in Assignment 004A.5. M0A closes when
  PR #4 is merged.
- **Grok Review 008A** (of the 004A.2 plan): recorded in
  [M0A-windows-run-3-analysis.md](M0A-windows-run-3-analysis.md).

## 9. Requirement recorded for the coordinator milestone (M1): response integrity

Accepted by the Architect in Assignment 004A.4. **Not implemented now.**

> A provider response must not become eligible for shared discussion or
> downstream agent context unless the attempt satisfies the required
> execution and containment integrity conditions. Attempt accounting is
> preserved.

Context: in the M0A harness an attempt's reply can still be accepted
(`acceptResult`) when containment is `unknown` (for example after a
launcher protocol violation) or when survivors were found. The 004A.3
packet raised this as an open question. The requirement settles it for
the coordinator:
- the attempt still counts against the budget and is never retried;
- its reply is stored, but it is withheld from the shared transcript and
  from other agents' context unless the integrity conditions hold.

Defining those conditions (for example `treeTerminated: true`, no
unresolved work, no protocol violation) belongs to the M1 plan. It is
also listed under M1 in [ROADMAP.md](../../../ROADMAP.md).

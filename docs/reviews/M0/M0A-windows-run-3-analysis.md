# M0A Windows run 3: analysis and corrections (Assignments 004A.2 and 004A.3)

Windows run 3 tested the 004A containment launcher (PR #4 head
`1ebf88f`, source fingerprint `d5c907fae0d5d33f`) on Eric's PC
(Windows 11 build 26300, Node.js 24.20.0). Assignment 004A.2 investigated
it (no code changed). Assignment 004A.3 implemented the approved
corrections C-1 to C-9. Nothing here is a Windows result of the corrected
code: that is Windows run 4.

## Run 3 in one paragraph

140 tests passed with 4 failing subtests; the diagnostics reported FAIL for
W9 and W12 and UNKNOWN for W11; 0 processes were left unresolved, and every
check that stopped a tree confirmed its processes gone by identity. What
failed was the **evidence path** (a launcher serialization defect) and two
**test designs**, not containment itself. No finding showed a process
escaping, and no credential was exposed.

## Findings and root causes (004A.2)

| Finding | Root cause | Classification |
|---|---|---|
| F-001 kill-on-close instead of job-empty in tree checks | **RC-1**: `put_job_pids` read the job's PID list by indexing `ProcessIdList[1]` past element 0 (undefined behaviour). GCC -O2 compiled the loop for one element and emitted malformed JSON (`"pids":[X,,"pids":[],"pidsTotal":null}`) whenever the job held 2 or more processes. Boardroom rejected it (protocol violation) and failed closed | Launcher defect, confirmed from the compiled code |
| F-002 W9 breakaway created | **RC-2**: the probe tested "in some job" (`IsProcessInJob(self, NULL)`), and its breakaway child exited at once. Node puts its children in its own job, which permits breakaway and is nested in Boardroom's job; by Microsoft's nested-job rules a child created with breakaway from there stays in Boardroom's job. Run 3 had no evidence either way | Test design defect |
| F-003 T9 secret scan hits | **RC-3**: the attempt result contained the launcher's full 64-character SHA-256, which the unchanged credential scanner flags (`long-hex`, `long-base64`) | Reporting defect |
| F-004 T15b, T15c | RC-1 (plus a probable T15c timing issue once RC-1 is fixed) | Launcher defect |
| F-005 W11, W12 | RC-1; W10 and W12 also had no independent identity evidence of their own | Launcher defect plus test design defect |
| F-006 overall PASS with failing containment checks | **RC-4**: `verify:windows` treated check FAILs as findings only | Reporting gap |

## Corrections (004A.3) and dispositions

| ID | Correction | Disposition | Where |
|---|---|---|---|
| C-1 | PID list read from a raw buffer with bounds checks and `memcpy`; message formatting moved to `launcher-msg.h` (no Windows dependency); `pidsComplete` added; T41 compiles the real code at -O0, -O2 and with sanitizers and checks 0 to 65 members and invalid cases against Boardroom's parser; T40 forbids `ProcessIdList[` | Implemented | `native/win-job-launcher/launcher-msg.h`, `launcher.c`, `test/native/launcher-msg-driver.c`, `test/m0a/t41-launcher-messages.test.ts` |
| C-2 | `job-not-empty` carries the remaining members; Boardroom reports them as survivors and keeps the work unresolved; incomplete or unreadable lists never count as full evidence; nothing is ended by a reported PID | Implemented | `src/m0/windows-containment.ts`, `src/m0/spawn-attempt.ts` |
| C-3 | Any protocol violation (before or after `ready`) gives basis `protocol-violation`, status `unknown`, unresolved work `containment-evidence-invalid`, and blocks further launches until an operator accounts for it | Implemented (the stricter option recommended in 004A.2 section 7.3) | `src/m0/spawn-attempt.ts`, `src/m0/attempt-registry.ts` |
| C-4 | Probe rewritten: `--direct` (W9a, detached so Boardroom's job is the immediate job; requires error 5 and a successful control child without the breakaway flag) and `--nested` (W9b, child must be alive before Stop, listed in Boardroom's member list and confirmed gone by identity) | Implemented | `test-fixtures/breakaway-probe.c`, `test/fixtures/fake-provider.mjs`, `tools/diagnostics/containment-checks.ts` |
| C-5 | `launcherSha256` replaced by `launcherHashVerified` and a 16-character `launcherSha256Prefix`; full hash still compared before launch; scanner unchanged; T34 runs the T9 scan on the Windows result shape | Implemented | `src/m0/windows-containment.ts`, `src/m0/spawn-attempt.ts`, T34 |
| C-6 | On Windows, W3, W4, W9a/b, W10, W11, W12, W14 (and W15) require `job-empty`, no violation, a complete member list and every process alive just before Stop listed as a member; processes that exited earlier are counted separately; W10 and W12 capture identities before the attempt ends; natural expiry is ruled out by time bounds | Implemented | `tools/diagnostics/checks.ts`, `tools/diagnostics/containment-checks.ts`, `test/fixtures/outer-job-host.ts` |
| C-7 | Containment verdict with an explicit list of 21 required checks; missing, duplicate, FAIL, UNKNOWN, NOT_APPLICABLE or skipped gives NOT ACCEPTED and overall FAIL; W17 and provider-readiness findings reported separately; obsolete wording removed | Implemented | `tools/diagnostics/containment-verdict.ts`, `tools/diagnostics/verify-windows.ts` |
| C-8 | All three executables rebuilt; hashes, pin and build record updated; byte-identical rebuild confirmed | Implemented | `native/win-job-launcher/bin/`, `test/fixtures/win-job-launcher/`, `BUILD-INFO.md` |
| C-9 | Tool 0.5.0, assignment `004A.3`, documentation, run 4 guide and acceptance matrix | Implemented | this file and the documents listed in `CHANGELOG.md` |

## Reviews recorded

- **Grok Independent Review 008A** (of the 004A.2 investigation; text
  supplied by Eric after 004A.3 was implemented). Verdicts: root causes
  adequately established (RC-1 verified from the compiled code and the
  host reproduction); C-1 to C-9 individually acceptable; no material
  changes required before implementation; run 4 criteria adequate; no
  further planning round; implementation authorized; no M0A architecture
  change. Architect conditions A (bounds-checked C buffer handling), B
  (membership expectations distinguish living from previously exited
  processes), C (protocol violations fail closed) and D (full SHA-256
  verification unchanged) all accepted. Two points to honour:
  - *State explicitly that membership checks apply only to processes
    expected to be alive at the snapshot.* Done: `jobEvidenceProblems`
    (`tools/diagnostics/containment-checks.ts`) takes only the PIDs
    confirmed alive by identity just before Stop; earlier exits are
    reported separately (`fakeProcessesExitedBeforeStop`); stated in the
    module header, in C-6 above and in the run 4 matrix.
  - *W9a should record that the probe itself is a member of Boardroom's
    job.* Done: W9a fails unless the probe's PID (and the control
    child's) is in the member list read from Boardroom's job handle. The
    list is taken at Stop, after the breakaway request; a process cannot
    leave a job except by breakaway, and the request was refused (error 5),
    so membership at Stop implies membership at the time of the request.
  - Residual uncertainty named by Grok: the W9b outcome on the target
    Windows build, gated by the acceptance rules (child alive after Stop
    or missing from the member list gives no acceptance).
- **Architect's additional conditions** as stated in the 004A.3
  assignment: bounds-checked `memcpy` serialization with explicit
  handling of empty, single, multiple, boundary, inconsistent, more-data,
  over-64 and overflow cases, tested against the production code at
  optimized and unoptimized levels (C-1); bounded survivor evidence that
  never authorizes termination by PID (C-2); protocol violations never
  accepted as contained, with attempt accounting and late-result rules
  preserved (C-3); W9a with a control child and W9b with job-specific
  membership and identity evidence (C-4); no scanner exception (C-5);
  membership required only for processes alive at the snapshot, and no
  natural expiry as evidence (C-6); an explicit enumerated verdict with
  duplicate and absence detection and W17 optional (C-7); full rebuild
  and reproducibility (C-8); no claim of Windows success before run 4
  (C-9).

## Tests changed because they encoded an assumption the corrections replace

| Test | Original assumption | Evidence | Replacement assertion |
|---|---|---|---|
| T36 (malformed-ready, oversized-message, extra-field) | Ending the launcher through its handle after a protocol violation fully accounts for the attempt (`hasUnresolvedWork() === false`, `treeTerminated: 'not-needed'`) | Approved correction C-3: protocol violations must give unknown containment and unresolved work | `treeTerminated: 'unknown'`, basis `protocol-violation`, unresolved reason `containment-evidence-invalid`, next launch blocked. The first reason is still `containment-setup-failed:protocol`; the other T36 cases keep their exact reason list |
| T34 | The result carries the full launcher hash (`launcherSha256`) | F-003 / C-5 | `launcherHashVerified: true` and `launcherSha256Prefix` equal to the first 16 characters of the file hash; the full hash is absent from the result; secret scan clean |
| T36 unit lines | `terminating` and `job-not-empty` without `pidsComplete` / member list are valid | C-1 / C-2 protocol change | Same rejections, with the new field set; missing `pidsComplete` or a missing member list is now itself rejected |

No assertion was removed. T15b and T15c (Windows) gained assertions
(member list, no violation, remaining members).

## Windows run 4

Run 4 (2026-12-18, fingerprint `83525dff63162dc2`) resolved every run 3
finding: overall PASS, containment verdict ACCEPTED (21 of 21), 148 of 161
tests passed with 13 expected skips, 0 violations. See
[M0A-windows-run-4-evidence.md](M0A-windows-run-4-evidence.md). Grok
Review 009A of `ff7303b` found nothing blocking (its one finding, the
inferred W9a immediate-job hierarchy, is accepted as a documented
limitation), and Eric formally accepted M0A in Assignment 004A.5.

Steps and the acceptance matrix are in
[M0A-windows-containment-verification.md](../../milestones/M0A-windows-containment-verification.md).

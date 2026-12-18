# M0A native Windows run 1: failure analysis (Assignment 002.3)

Evidence analysed: Eric's first native Windows run of the 002.2 code
(head `1e5e107`), received 2026-12-18:

- `boardroom-test-output-2026-12-18T16-43-43-674Z.txt` (`npm run test:report`)
- `boardroom-diagnostics-2026-12-18T16-37-59-609Z.md` and `.json` (`npm run diagnostics`)

Environment (from the reports): Windows 11 Home, win32 10.0.26300, x64,
Node.js v24.20.0. No personal values are recorded here.

Labels: **Confirmed** = shown by the Windows evidence or by source code
that was read; **Inferred** = the most likely explanation, consistent
with all evidence, still to be confirmed by the next Windows run.

## Summary

The test runner reported 136 tests, 119 passed, 12 failed and 5
skipped. The 12 failures are **7 individual tests** plus **5 parent
groups** that fail only because one of their subtests failed (T1, T26,
T27, T31, T32). T8 is a top-level test.

| Test ID | Original failure | Root cause | Classification | Evidence | Correction | Cloud verification (Linux) | Windows re-verification needed |
|---|---|---|---|---|---|---|---|
| T1 (Windows rules, emulated) | expected launcher `cmd`, got `missing` | The emulation fixture forced `path.posix` while the temp folders were native Windows paths (`C:\...`). `path.posix.isAbsolute('C:\\...')` is false, so every PATH entry was skipped as relative. The resolver's default behaviour was correct: the Windows diagnostics found the real `claude.cmd` shim with the host path rules | Test fixture defect (incorrect platform assumption) | Stack trace at `t01-t03...:81`; `PROV-CLAUDE-EXECUTABLE` found `cmd` on the same PC | Removed the `pathModule` option from the resolver (directories are always checked with the host path rules, which match the host file system); the fixture no longer overrides it. New regression subtest: quoted, empty, `.` and relative entries, default `;` delimiter, PATHEXT case, and on Windows the host defaults | PASS | Yes: the emulated subtest and the new native subtest |
| T8 | unexpected child names `HOMEDRIVE, HOMEPATH, LOGONSERVER, USERDOMAIN, USERNAME` | libuv (Node.js's process layer) adds 11 fixed names to every Windows child whose environment block lacks them, copying the values from the Boardroom process itself: `HOMEDRIVE, HOMEPATH, LOGONSERVER, PATH, SYSTEMDRIVE, SYSTEMROOT, TEMP, USERDOMAIN, USERNAME, USERPROFILE, WINDIR` | Windows-specific behaviour (runtime-added, not inherited through Boardroom) | **Confirmed** in source: `deps/uv/src/win/process.c` (`required_vars`, `make_program_env`), libuv 1.52.1 bundled with Node.js 24. The Windows `SIM-ENV-ISOLATION` evidence lists exactly allowlisted names plus a subset of this list | `WINDOWS_RUNTIME_ADDED_NAMES` and `classifyChildEnvName()` in `child-env.ts` (documentation and classification only). The allowlist is **not** expanded. T8 accepts these names on Windows only, rejects any other name on every platform, and checks that none is a credential name and that Boardroom never copies them itself. `SIM-ENV-ISOLATION` now reports `runtimeAddedNames` and `unexpectedNames` and FAILs on any unexpected name | PASS (Linux shows none) | Yes: T8 and `SIM-ENV-ISOLATION` |
| T26 (owned child handle) | `handleLive()` was still true right after `terminateTree` returned `contained` | Containment was **not** declared prematurely: `terminateTree` concludes "gone" from operating-system evidence (`process.kill(pid, 0)` fails with ESRCH; on Windows libuv checks `GetExitCodeProcess`). Node.js learns about a Windows child's exit through an asynchronous wait callback, so the `exitCode` of the handle is set a moment later | Timing/synchronization defect in the test (Windows-specific asynchronous exit delivery) | Windows run: `status=contained rootAuthority=owned-handle`; libuv `uv_kill(pid, 0)` and `RegisterWaitForSingleObject` exit path | The test listens for `exit` before terminating, asserts the root's OS-confirmed final state is `dead`, then waits for the exit event (bounded 5 s, no fixed sleep) before asserting the handle agrees | PASS | Yes |
| T27 (crash after spawn) | `fake processes did not start (0/3)` after 10 s | Child creation completed (exit code 71 means the hook ran with the PID spawn returned). Node.js on Windows puts every non-detached child in a job object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`; the crash host's `process.exit(71)` closes the job and Windows ends the child before it loads and writes its PID file. The test assumed POSIX behaviour (orphans keep running) | Incorrect platform assumption (Windows-specific behaviour) | **Confirmed** in source: `deps/uv/src/win/process.c` (`uv__init_global_job_handle`, `AssignProcessToJobObject`). **Inferred** for this run: consistent with T22 and `SIM-PARENT-CRASH` on the same PC (0 of 3 fake processes alive after the parent crash) | Journal assertions (deterministic) are now separate from the process observation. The crash host writes a sanitized stage line (stage name, child PID) before ending. The observation waits (bounded 10 s) until either all 3 PID claims appear or no process holds the spawned PID, and reports which. POSIX must show the tree running; Windows may show either, and anything else fails with the recorded stages and claims | PASS (`tree-running` on Linux) | Yes: expect `root-ended` on Windows |
| T27 (crash before identity) | same | same as above | same | same | same; the "no signal on a PID alone" assertion is now unconditional (it holds whether or not the root survived) | PASS | Yes |
| T31 (successful cleanup) | expected 3 cleanup attempts, saw 1 | The test's fake tree is a non-detached child on Windows. Killing the root closed the root's kill-on-close job, which ended the middle process and, through the middle's own job, the leaf. At their signal-time re-checks they were already gone, so no kill was sent to them (correct). They were then counted as `naturalGone`, which misdescribed them | Incorrect platform assumption in the test, plus a reporting defect in `safeCleanup` (cascade counted as natural) | Windows run: `1 !== 3` at the attempt count; libuv source as above | New `cascadeGone` list in `CleanupReport` (and `cleanupCascadeGone` in diagnostic evidence): owned processes found gone at their own signal-time re-check after this cleanup terminated another owned process. Assertions now check verified outcomes: all 3 parent-chain, all 3 confirmed gone, every kill went to a claimed process, attempted plus cascade covers every process, nothing reported as natural, nothing refused or still alive, check stays FAIL. POSIX still requires 3 kills | PASS | Yes |
| T32 (parent-chain forced cleanup) | expected 3 cleanup attempts, saw 1 | Same cascade as T31 | Same as T31 | Same as T31 | Same outcome-based assertions; plus a new subtest that emulates the Windows cascade on any OS with real fake processes and the test's own handles | PASS | Yes |

Parent groups T1, T26, T27, T31 and T32 failed only through the
subtests above.

None of the seven failures exposed a production safety defect: no
process outside the test's own fake processes was targeted, no
claim-time process was force-stopped, and every fake process was gone at
the end (the diagnostics reported "Unresolved fake processes: none").
The one production-code defect found is in reporting accuracy
(`naturalGone` included processes ended by a cascade); it is corrected.

## Diagnostic results on Windows

18 PASS, 4 FAIL, 7 UNKNOWN, 1 NOT_APPLICABLE. No check was skipped and
no fake process was left unresolved.

| Check | Status | Explanation | Action |
|---|---|---|---|
| `PROV-CLAUDE-EXECUTABLE` | FAIL | Only an npm `.cmd` shim (plus a `.ps1`) was found on PATH. Boardroom never dispatches through a shell, so this launcher cannot be used as-is | Environment finding for M0B (install a native build or record the real executable path); not a defect |
| `ENV-CREDENTIAL-NAMES` | FAIL | One credential variable **name** is set in the Windows environment (`OPENAI_API_KEY`); the value was never read | Environment finding for Eric before M0B; not a defect |
| `BILL-CODEX` | FAIL | Same variable: launches for codex would be blocked by the billing guard (as designed) | Same as above |
| `SIM-BREAKAWAY-UNOBSERVED` | FAIL | The known containment gap: the deliberately detached leaf escaped (detached processes are not in any job). It was claim-time only, was not force-stopped, and ended on its own after about 16.5 s | Expected; see the Job Object recommendation (`docs/research/windows-job-objects.md`) |
| `SIM-LATE-OUTPUT` | NOT_APPLICABLE | Windows Stop is immediate termination, so no output can arrive after it | Expected on Windows |
| `PROV-CODEX-*`, `PROV-GROK-*`, `PROV-CLAUDE-VERSION`, `BILL-CLAUDE`, `BILL-GROK` | UNKNOWN | CLIs not on PATH, or version and account billing not checkable without live calls | Expected until M0B |

The report said "002.1" in its metadata because `run.ts` hard-coded the
assignment id. Corrected: see "Report metadata" below.

## Windows process behaviour learned from this run

1. **Kill-on-close jobs for direct children (Confirmed in libuv
   source; consistent with this run).** Node.js 24 (libuv 1.52.1)
   assigns every non-detached child to a job object that the parent
   alone holds, with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and
   `JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK`. When the parent ends for any
   reason, Windows ends those direct children. Grandchildren are not in
   the parent's job (silent breakaway); they end only if their own
   parent is also a Node.js/libuv program (cascade) or is ended some
   other way. Detached children are never in a job. Consequences:
   - a Boardroom crash on Windows ends the provider CLI process it
     started directly, but not necessarily what that CLI started;
   - recovery after a crash must still treat survivors as possible
     (journal state is unchanged, and still blocks launches);
   - cleanup counts can differ between Windows and POSIX, so tests
     assert verified outcomes instead.
2. **Runtime-added environment names (Confirmed in libuv source and in
   this run).** See T8 above.
3. **Asynchronous exit notification (Confirmed in libuv source;
   consistent with this run).** See T26 above.

## Report metadata (item 8)

- Tool version 0.3.0, report schema 3, assignment id `002.3`, from one
  constant (`ASSIGNMENT_ID` in `tools/diagnostics/report.ts`).
- New `source` block: `gitRevision` (12 characters) only when the
  folder is a Git checkout, read from `.git` metadata files without
  running Git; otherwise `null` with the reason (for example a GitHub
  ZIP download). It never invents a revision. `sourceFingerprint` is a
  SHA-256 (16 characters shown) over `src/`, `tools/`, `test/` and the
  package files, with line endings normalized, so a ZIP download and a
  clone of the same commit give the same value.
- `environment.osVersion` added. The test output header and the new
  verification summary carry the same metadata.

## Resolution (Assignment 002.4)

The second native Windows run (supplied and reviewed by Eric and
ChatGPT) passed with 0 failures and confirmed the predictions: T27
`after crash: root-ended (claims seen 0/3)` in both cases and T32
`attempted=1 forced=1 cascade=2 natural=0`. All seven failures above are
resolved. Evidence: [M0A-windows-verification-evidence.md](M0A-windows-verification-evidence.md).

## Remaining Windows uncertainties (as written for 002.3)

- The libuv job explanation for T27, T31 and T32 is inferred for this
  PC from source and consistent evidence; the next run should show
  `after crash: root-ended` in T27 and `cascade=2` in T32.
- The runtime-added names on another Windows configuration (for example
  a domain-joined PC) come from the same fixed list; any name outside it
  now fails T8 and `SIM-ENV-ISOLATION`.
- Unobserved breakaway processes remain uncontained (known gap).

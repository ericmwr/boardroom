# 004B readiness: native Windows readiness run 1 evidence

| Item | Value |
|---|---|
| Run by | Eric, on his Windows PC (discovery only; no `--init --apply`) |
| Code | Assignment 004B.3, PR #3 head `71523750b7d1` (ZIP download, so Git revision "unavailable") |
| Source fingerprint | `f332db8adfb755d0` (matches) |
| Readiness report | 2026-12-19T10:05:07Z, tool 0.2.1, mode `discovery`, self-check `PASS` |
| Supplied as | The sanitized readiness reports (`.md`, `.json`) and the `test:all` console log, retrieved by the Architect and passed to Claude in Assignment 004B.5 |
| Analysed in | Assignment 004B.5 (investigation); recorded in Assignment 004B.6 |

Sanitized: the raw `test:all` log contained the Windows user name in
stack-trace paths; it is not reproduced here. Paths below use
`%USERPROFILE%` / `%LOCALAPPDATA%` tokens, as the reports do.

## Environment (from the report)

Windows 26300.10253 (26H2), edition Core (Home), x64; Node.js v24.20.0;
not elevated; Smart App Control off (inferred from the registry); Git
2.46.1 found (not executed); Claude managed settings absent; Anthropic
profiles directory absent. Personal configurations present: `~\.claude`,
`~\.claude.json`, `~\.codex` (presence only; `~\.grok` absent).

## Test results

| Suite | Tests | Passed | Failed | Skipped |
|---|---|---|---|---|
| M0A (`npm test`) | 161 | 148 | 0 | 13 |
| Readiness (`npm run test:readiness`) | 128 | 119 | **6** | 3 |

The 6 readiness failures are **three individual subtests and their three
parent groups**:

| Test | Assertion | Received |
|---|---|---|
| R01 `r01-r05-discovery.test.ts:41` | readiness `PREREQUISITES_MISSING` | `BLOCKED` |
| R18 `r16-r18-marker-revalidation-identity.test.ts:202` | missing prerequisites include "Approved execution identity" | Only the contamination item |
| R20 `r19-r22-isolation-stages-links.test.ts:179` | readiness reason matches `/Missing/` | "Working-directory isolation: CONTAMINATED. 4 instruction or configuration entries were found in parent folders (CLAUDE.md, .claude, .codex, .cursor)." |

**Root cause (004B.5, confirmed): test-fixture defect, not a production
defect.** The synthetic fixtures were created under `%TEMP%`, which lies
inside the real user profile. The production parent-folder scan correctly
reached the real `%USERPROFILE%` entries; inside a fixture the real
profile is not the configured profile, so its `.claude`, `.codex` and
`.cursor` counted as contamination too. 004B.3 (F-011) made
`CONTAMINATED` return `BLOCKED` early, which exposed the leak; the
004B.2 suite passes on the same simulated host. Reproduced in the cloud
by placing those four names above `TMPDIR` (same 6 failures). Corrected
in 004B.6 by confining the scan to each fixture in tests only (R24).

Passed on Windows and worth recording:

- **R15** native metadata probe (Node.js itself as a non-provider file).
- **R22** native junction protection: junctions are reported by `lstat`
  as links and refused for the providers root, an individual home, the
  Boardroom folder, a higher ancestor, after planning, root replacement
  and the working directory. The file-link subtest is skipped
  (needs Developer Mode or privileges). First native evidence for C6.
- **R23** F-011 classification regression (fixture-confined).

## Readiness report

| Provider | Executable | Identity | Home | Billing names | Isolation | Readiness | Stages 1–6 |
|---|---|---|---|---|---|---|---|
| OpenAI Codex | `NOT_FOUND` | — | `ABSENT` | `CONFLICT` (`OPENAI_API_KEY`, name only) | `CONTAMINATED` | `UNAVAILABLE` | INCOMPLETE, INCOMPLETE, BLOCKED, NOT_VERIFIED, NOT_VERIFIED, NOT_AUTHORIZED |
| Anthropic Claude Code | `NATIVE_VERIFIED`: "Anthropic, PBC", 2.1.322 (confirmed from the npm manifest), npm `claude.exe` by absolute path (the `.cmd` launcher is first on PATH) | `sha256 345996b4bdbae21d` | `ABSENT` | `CLEAR` | `CONTAMINATED` | `BLOCKED` | COMPLETE_OFFLINE, COMPLETE_OFFLINE, BLOCKED, NOT_VERIFIED, NOT_VERIFIED, NOT_AUTHORIZED |
| xAI Grok Build | `NOT_FOUND` | — | `ABSENT` | `CLEAR` | `CONTAMINATED` | `UNAVAILABLE` | INCOMPLETE, INCOMPLETE, BLOCKED, NOT_VERIFIED, NOT_VERIFIED, NOT_AUTHORIZED |

`executionAuthorized` is `false` for every provider; no execution
identity is approved.

Working directory `%LOCALAPPDATA%\Boardroom\work`: `ABSENT`; 5 parent
folders inspected (presence only, no file opened). Findings at
`%USERPROFILE%`:

| Entry | Classification |
|---|---|
| `CLAUDE.md` (file) | `contamination` (Claude, Grok) |
| `.claude` (directory) | `personal-home` |
| `.codex` (directory) | `personal-home` |
| `.cursor` (directory) | `personal-home` |

Isolation `CONTAMINATED`: "1 instruction or configuration entry was
found in parent folders (CLAUDE.md)". This is a **legitimate, protective
refusal** (004B.5 F-B5-1): Claude Code's current documentation says it
loads `CLAUDE.md` from the working directory and the folders above it, so
the profile file would enter Boardroom sessions run from a working
directory inside the profile. The file's content was not read.

## Confirmations

- No genuine provider command was run (the only process is the Windows
  PowerShell metadata probe from its system path).
- No Boardroom provider root or home was created: the report shows the
  providers root `%LOCALAPPDATA%\Boardroom\providers` with
  `exists: false`; initialization `applied: false`; the discovery plan
  lists 12 proposed changes.
- No credential value read; `OPENAI_API_KEY` reported by name only and
  left unchanged.
- Report sanitization: self-check `PASS`; no full 64-character hash and
  no user name or profile path in either report (checked in 004B.5).

## Resolution (run 2)

Every run 1 test failure was resolved in 004B.6, and Windows readiness
run 2 (`b222080`) confirmed it: 0 failures, and R01, R18 and R20 did not
recur. See [004B-windows-readiness-run-2-evidence.md](004B-windows-readiness-run-2-evidence.md).
The `CONTAMINATED` finding remains, as an accepted protective refusal.

## Matrix outcome (004B.3 matrix)

W-R1, W-R3, W-R6, W-R8 to W-R11, W-R13 and W-R14 passed. W-R4 and W-R5
failed on the test-fixture defect above. W-R7 expected
`PREREQUISITES_MISSING`; `BLOCKED` is the correct result given the real
contamination (the 004B.3 matrix was internally inconsistent with W-R11)
and W-R7 is now conditional on isolation. W-R2 (typecheck) was not
evidenced and W-R12 (preview) only partly (the plan count). The run 2
matrix is in [docs/readiness/README.md](../../readiness/README.md)
section 8.

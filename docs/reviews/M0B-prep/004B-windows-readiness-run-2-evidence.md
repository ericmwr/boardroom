# 004B readiness: native Windows readiness run 2 evidence

| Item | Value |
|---|---|
| Assignment | 004B.7 (Windows run); recorded in 004B.8 (documentation only) |
| Run by | Eric, in his own Windows PowerShell session, 2026-12-19 (discovery and preview only; no `--init --apply`) |
| Code | PR #3 head `b222080bcf65241f95510f5b74ba781aeb2aad97` (004B.6), ZIP download. Archive revision and executable hashes checked at extraction. The native report records no Git revision, as expected for a ZIP |
| Source fingerprint | `5b5c2188005a4eef` (103 source files), matching W-R1 |
| Native evidence identifiers | `boardroom-readiness-2026-12-19T11-03-15-747Z.json` and `.md`; `diagnostics-output/native-run2/` files `00` to `05` |
| Supplied as | **Reviewer summary** in Assignment 004B.8: ChatGPT (Architect) checked the native logs and discovery reports. The raw reports and logs were **not** supplied to Claude, and none are committed. Claude did not run any Windows test |
| Excluded | A separate restricted Codex session that lacked CIM and junction permissions. Its files are not evidence for this run and must not be confused with the identifiers above |

The `native-run2` folder name differs from the `run2` folder in the README
steps. This is a naming difference only: the same steps 00 to 05 were captured.

## Acceptance matrix (004B.6, W-R1 to W-R15)

| # | Result (reviewer summary) | Outcome |
|---|---|---|
| W-R1 | ZIP of `b222080`; fingerprint `5b5c2188005a4eef` (103 files); no Git revision (ZIP) | Pass |
| W-R2 | Node v24.20.0; typecheck exit 0 | Pass |
| W-R3 | M0A 161 tests: 148 passed, 0 failed, 13 skipped | Pass |
| W-R4 | Readiness 135 tests: 132 passed, 0 failed, 3 skipped (POSIX stand-ins, unreadable-file test, privileged file-symlink test) | Pass |
| W-R5 | Both suites passed; combined exit 0 | Pass |
| W-R6 | Native R22 junction tests passed; R24 fixture confinement passed; the run 1 failures in R01, R18 and R20 did not recur | Pass |
| W-R7 | Claude Code 2.1.322, valid "Anthropic, PBC" signature, `sha256 345996b4bdbae21d`; `NATIVE_VERIFIED` and readiness `BLOCKED`; stages 1 and 2 `COMPLETE_OFFLINE`. Missing prerequisites (O-1): isolation first, then the dedicated home, the empty working directory and an approved executable identity | Pass (conditional row: `CONTAMINATED` branch) |
| W-R8 | Codex `NOT_FOUND` / `UNAVAILABLE`; `OPENAI_API_KEY` name conflict (no value needed or supplied) | Pass |
| W-R9 | Grok Build `NOT_FOUND` / `UNAVAILABLE` | Pass |
| W-R10 | Authentication and billing `NOT_VERIFIED`; live verification `NOT_AUTHORIZED`; execution authorized "no" for all three | Pass |
| W-R11 | Stage 3 `BLOCKED` for all three; proposed working directory absent; parent `%USERPROFILE%\CLAUDE.md` gives `CONTAMINATED` | Pass. This is expected protective behaviour (F-B5-1). The file's contents and whether a provider actually loads it were **not** tested |
| W-R12 | The preview proposed 12 changes and reported that no changes were applied | Pass |
| W-R13 | Report self-check passed; no full 64-hex hash and no Windows user name in the native readiness reports | Pass |
| W-R14 | Boardroom root absent after the preview | Pass |
| W-R15 | Native text logs passed the user-name scan | Pass |

All 15 rows pass.

## Run 1 findings resolved

| Run 1 finding (004B.3 code) | Resolution | Evidence in run 2 |
|---|---|---|
| R01, R18, R20 failed (6 with parents): fixtures under `%TEMP%` saw the real profile (004B.5 root cause) | 004B.6 fixture confinement (`fakeOpts` default) and R24 | 0 failures; R01, R18, R20 did not recur; R24 passed |
| W-R7 matrix expected `PREREQUISITES_MISSING` despite real contamination | 004B.6: W-R7 made conditional on isolation | `NATIVE_VERIFIED` and `BLOCKED`, as expected |
| A contamination block listed only the isolation item | 004B.6 O-1 | Isolation item listed first, followed by the home, working-directory and identity items |
| W-R2 (typecheck) and W-R12 (preview) not evidenced | 004B.6 README steps capture both | Typecheck exit 0; preview reported 12 changes with none applied |
| The raw test log showed the Windows user name | 004B.6 sanitization step (W-R15) | Logs passed the user-name scan |
| `CONTAMINATED` working directory (profile `CLAUDE.md`) | **Not a defect.** Accepted as a protective refusal (F-B5-1). The runtime location is to be decided in a separate assignment (ADR-005 section 1a, Option B preferred) | Still `CONTAMINATED`, as expected |

## What this establishes

- **[Supplied evidence]** The offline provider-readiness diagnostic at
  `b222080` is **technically verified on native Windows**. Its formal
  acceptance and the merge of PR #3 are Eric's decisions.
- No provider was run, no credential value was supplied or read, and no
  Boardroom provider root or home was created.

## Not established

- Working-directory isolation in practice: the runtime location is
  undecided, and whether a provider loads the profile `CLAUDE.md` was not tested.
- Provider installation, authentication, subscription eligibility,
  billing behaviour and provider execution. All remain open and
  unauthorized. M0B is **NOT AUTHORIZED**.

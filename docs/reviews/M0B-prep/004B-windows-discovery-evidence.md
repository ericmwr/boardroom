# 004B readiness diagnostic: native Windows discovery evidence

| Item | Value |
|---|---|
| Run by | Eric, on his Windows PC (read-only discovery; no `--init --apply`) |
| Code | Assignment 004B, PR #3 head `7c7b14d` |
| Source fingerprint | `8a6e66d006f32dd9` (matches `7c7b14d`) |
| Supplied as | Summary in Assignment 004B.1 (Eric). The raw `.md`/`.json` reports were **not** supplied to Claude; values below are limited to that summary |
| Recorded in | Assignment 004B.2 |

## Observed results (Eric's summary)

| Provider | Observation | Classification produced by the 004B code | Expected in the 004B packet | Match |
|---|---|---|---|---|
| OpenAI Codex | Executable not found; `OPENAI_API_KEY` environment conflict (name only) | `NOT_FOUND` → `UNAVAILABLE`; billing environment `CONFLICT` | Same | Yes |
| Anthropic Claude Code | Native signed executable, version 2.1.322, publisher "Anthropic, PBC" | `NATIVE_VERIFIED`; with the home absent, `PREREQUISITES_MISSING` | Same | Yes |
| xAI Grok Build | Executable not found | `NOT_FOUND` → `UNAVAILABLE` | Same | Yes |
| Dedicated homes | All three absent | `ABSENT`; preview of 11 changes | Same | Yes |

## What this confirms

- [Confirmed by Eric's run] The Windows metadata probe works on Eric's
  PC: `Get-AuthenticodeSignature` and `VersionInfo` read the signature
  and version of the npm-installed `claude.exe` without running it.
- [Confirmed] The npm `.cmd` shim → native `claude.exe` resolution works
  on native Windows. The M0A diagnostic (run 4) could not do this; for
  executable selection the readiness diagnostic supersedes the M0A
  `PROV-*` checks (C9). The M0A evidence is unchanged.

## Not established by this run

Smart App Control state, elevation, Git for Windows, Windows build and
any Claude-specific billing-environment names (not in the summary).
Authentication, subscription eligibility, billing behaviour and live
execution are never established by discovery.

## Expected differences with the 004B.2 code

The 004B.2 tool (0.2.0, schema 2) adds, for the same PC: a SHA-256
content identity prefix for `claude.exe`; execution authorized "no"
with no approved identity; the six-stage table (Claude stages 1 and 2
`COMPLETE_OFFLINE`, stage 3 `INCOMPLETE`); the empty working directory
`%LOCALAPPDATA%\Boardroom\work` (absent) and a parent-folder isolation
result (likely `UNCERTAIN` because of `%USERPROFILE%\.claude`); and 12
proposed changes instead of 11. The acceptance matrix is in
`docs/readiness/README.md` section 8. A new Windows run of the 004B.2
code is required; this 004B evidence does not cover it.

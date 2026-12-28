# 013B: enabling the first live Grok Ask

- **Base:** `main` at `0f73962110dc82591677362be0669fbb1535e89d`, fingerprint `7f5a09d507331db8`, both recomputed and as
  named in the assignment. **Branch:** `claude/project-thread-bl1moi`
- **Source fingerprint:** `08e4a29f7e3d91e7` (344 files)
- **Zero provider calls were made. No provider program was started.** Cloud only, simulated providers.
- Related: [Windows evidence](../reviews/M0B-prep/013B-windows-grok-evidence-record.md),
  [first question procedure](013B-first-live-grok-procedure.md), [013A record](013A-live-grok-ask-record.md),
  [014A assessment](014A-live-council-assessment.md)

## 1. Approved values

| Value | Before | Now |
|---|---|---|
| `GROK_LIVE_AUTHORIZATION.callBudget` | 0 | 3, over all time |
| `GROK_LIVE_AUTHORIZATION.signInConfirmed` | no | yes (confirmed by Eric) |
| `GROK_LIVE_AUTHORIZATION.model` | none | `grok-4.7` |
| `APPROVED_EXECUTABLE_IDENTITIES` | Claude Code, Codex | plus Grok Build 2.0.25, X Corp., with the approved SHA-256 |

Already as approved and unchanged: effort `low`, 120 s for Grok, 360 s overall, no shared history, no files, no API
key, no retry by Boardroom, no other model. Claude's and Codex's program, model, budget and past use are unchanged.

## 2. Files changed

- `src/live/policy.ts`, `src/readiness/identity.ts`: the values above. `src/live/home-config.ts`: section 3.
- `web/src/Live.tsx`: the text before sending now also names Cursor (section 3).
- `tools/readiness/report.ts` (0.7.5), `tools/diagnostics/report.ts` (0.6.6): labels.
- Tests and the simulated Grok; documents. No native binary, dependency, database, argument or answer rule changed.

## 3. A-055-01: the three new entries

**Finding confirmed:** all three were unknown, so Grok would have been blocked. Sources: the published Windows program
with the approved SHA-256, downloaded again and only read as bytes and machine code, never started; its built-in guide;
xAI's public source code (commit `2bdd1d6a`, 2026-09-29, an older version, so supporting evidence only).

| Entry | What it is | Can it change routing, billing, permissions or execution? | Accepted form |
|---|---|---|---|
| `memtrace` | Folder with the program's own memory-use numbers. The source says "no user content" | No reader that treats it as settings was found | A plain folder. Its content is not checked |
| `managed_config.lock` | Empty lock, held while organization settings are read or written; created even if there are none | Not itself. The settings have other names (`managed_config.toml`, `managed_config.sig.json`, `requirements.toml`) and **stay blocked** | A plain, empty file |
| `sign-in-page.json` | Remembers which sign-in page was used last. No sign-in data | **Yes, for a later `grok login`:** it decides which page, and so which account, is offered first. No use of it for a question was found | A plain file with exactly `{"page":"cursor"}` |

**Why exactly `cursor`:** the program writes exactly one of three texts. `{"page":"cursor"}` has 17 bytes,
`{"page":"grok"}` 15, the one for organizations 23. Eric saw 17, so he signed in through the page the program calls
"For Cursor and unified accounts", which fits the unified Super plan. This is an inference from the size; Eric's file
was not requested. If it were wrong, Boardroom would block before any launch.

**Rules added:** for Grok only, three exact names, no pattern. A link, a wrong type, content in the lock, or another
sign-in page blocks with the new reason `home-entry-unexpected`. The check runs at the readiness check, directly before
the launch and after the answer, like the existing one. Boardroom now reads this one small file besides its own two;
it never reads a sign-in file.

**Consequence for privacy:** the guide says that sessions may be stored by the service depending on the Cursor privacy
setting. The confirmation dialog now names the Grok **and Cursor** data settings and Cursor's service.

**Not affected:** the rule that the program must report the sign-in type `oauth`. The guide says it reports `user` for
an API key and `oauth` otherwise, so the browser sign-in fits and an API key is still withheld.

## 4. Which Windows evidence carries forward

| Accepted evidence | Changed files it uses | Repeat? |
|---|---|---|
| S3, work root and S4, Claude and Codex folders | None | No |
| Attempt isolation (010D and its regression) | Only the list in `identity.ts` grew; the comparison function is unchanged and the suite does not read the list | No (recommended; as in 012B) |
| Grok folder, unpacking, sign-in | None: template, creation code and parts check unchanged | No, never |
| First live Claude and Codex questions | None of their values, arguments or rules | No question. One "Check readiness" each, which costs nothing |

**New on Windows:** the Grok readiness check with these values, and one real answer.

**Budgets:** the record of used launches is in `%LOCALAPPDATA%\Boardroom\state`, not in the program folder or the
database, so the new version continues with it. No balance is written in the code. Expected at the start: Claude 2 of
3, Codex 2 of 3, Grok 3 of 3.

## 5. Tests

Linux, Node.js 24.24.0. Simulated providers only.

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| `npm run test:all` (one run of the aggregate command) | **PASS, exit 0** |
| in it: `npm test` | 195 / 0 / 1 |
| in it: `test:readiness` | 432 / 0 / 6 |
| in it: `test:s3` | 1055 / 0 / 3 |
| in it: `test:ci`, `test:attempts` | 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0 / 0, 25 / 0 / 0 |
| `npm run test:live` | 138 / 0 / 0 |
| `npm run test:e2e` | 18 / 0 / 0 |

Total: 2,044 passed, 0 failed, 10 skipped. The skipped tests need Windows or are skipped as before.

| Required coverage | Tests |
|---|---|
| The observed folder, each new entry, wrong types, links, similar names, configuration names | **LV-89** (new), LV-66 (updated), LV-74 (new case: another sign-in page appears during an attempt) |
| Approved values pinned; other executables refused | LV-01, LV-43, LV-76, R18 (updated), **LV-91** (new) |
| Three launches over all time, including withheld and failed ones, across restarts and new databases; other budgets unchanged | **LV-90** (new, with the repository's own values) |
| Changed runtime programs; billing prerequisites | LV-69, LV-77, LV-78, LV-82, LV-86 to LV-88 (existing) |
| Valid, contradictory and incomplete answers | LV-70 to LV-75, LV-85, E2E-L10 (existing) |
| Live Council refused | **LV-92** (new, all three providers approved) |

LV-01, LV-43, LV-66, LV-76, R18, r28, s07 and E2E-L9, L10 were updated because the approved values, labels or the dialog
text changed. No check was removed or relaxed.

The PowerShell block of the procedure was run with PowerShell 7.4 on Linux, with a replaced download and a replaced
`npm.cmd`: the good case and 11 stop cases behaved as described. It was **not** run with Windows PowerShell 5.1.

**Not covered:** real Windows, the real Grok, real output, subscription routing, billing.

## 6. Remaining risks

- **No genuine blocker for the first question is known.**
- **G-1** ([013A record, section 7](013A-live-grok-ask-record.md#7-limitations)): a first real answer may create one more name in the Grok folder, or have a form the strict rules do not
  expect. Then the answer is withheld and one launch is used. Such names are not accepted in advance on purpose.
- **G-7:** whether the question uses the plan's weekly pool, and whether `grok-4.7` with low effort is offered to this
  account, is only known after the first question. No other model is tried.
- **G-6:** xAI's service may repeat a request by itself inside one launch; Boardroom never does.

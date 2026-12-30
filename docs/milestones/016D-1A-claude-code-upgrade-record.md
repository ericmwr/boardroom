# 016D-1A: Claude Code 2.1.358, upgrade preparation

**Date:** 2026-12-30. **Base:** `3720d63`. **Source fingerprint:** `bd96953db0cecc20` (470 files; first version of this pull request: `e4d4c786603d67ca`). **Specification:** [0.4](../../Boardroom-v0.4.md).
**Later:** accepted in Review 083, merged as `b10dfed` (PR #57). Procedures 1 and 2A passed on Eric's PC ([evidence](../reviews/016D-1A-windows-staging-evidence-record.md)); the approval of the file is [016D-1B](016D-1B-second-claude-program-record.md). The text below is as reviewed.
**State:** prepared in the cloud. **Nothing was installed, approved or started. No launch was used.** Investigations stay switched off, `claude-sonnet-4-6` stays the model of ordinary questions, all budgets stay.

Marks: **[C]** checked in the cloud, **[D]** official documentation, release notes or type definitions, **[P]** text in the program file (read as data, never executed), **[W]** can only be seen on Windows.

## 1. Summary

- The exact official file of 2.1.358 is identified and its publisher signature is mathematically valid. It is a **candidate**, not approved.
- **Both versions can stay side by side.** The new file lies in a folder of its own. Boardroom looks at it only when started with `--claude-program <path>`. Without this option it uses the installed 2.1.322 as today.
- **The way back is a start without the option.** Nothing has to be installed again. It is tested with simulated programs in both directions.
- No known obstacle for ordinary questions, both Councils or investigations was found. Most of the new program is compiled, so four points remain open until it runs (section 7).
- Corrected after Architect Review 082 (section 13): no question in the rehearsal, strict checks of the sign-in state, program paths only with their drive.
- Review 081 stays valid: none of the 114 source files behind that Windows check changed.

## 2. Exact identity

| | Approved now | Candidate, **not approved** |
|---|---|---|
| Version (file property) | 2.1.322 (2.1.322.0) | **2.1.358** (2.1.358.0) |
| Official package | `@anthropic-ai/claude-code-win32-x64@2.1.322`, 2026-11-10 | `@anthropic-ai/claude-code-win32-x64@2.1.358`, 2026-12-24 |
| `claude.exe`, size | 346,496,160 bytes | 328,540,832 bytes |
| `claude.exe`, SHA-256 | `345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298` | `3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454` |
| Package, SHA-512 | `3027f5dfbadb5bc37a3e3985d381c798a7dcfb2287bbcc3752ad32aa4223e6c9ebdca1c02f87adf87e5b31ed390e01668dd9d1a1721571a5e0e105e01cd530e0` | `6fdc92e6012741319b36cbb714885baa5810f60ed8a6573d542656b8e1d1d98e1673df7a899feef3edc113c5b62243c69f4fa2aa7697ffb810f8d65b2f738718` |
| Platform | Windows, x64 | Windows, x64 |

| Check | Result |
|---|---|
| Package against the npm registry | Equal, both versions [C] |
| Second official source: Anthropic's release list (`manifest.json`, win32-x64) | Same SHA-256 and size, both versions [C] |
| Publisher signature | File digest and signature are valid for both, with the same certificate: "Anthropic, PBC", 2026-10-08 to 2027-10-28, issued by DigiCert [C] |
| Trust and revocation as Windows sees them | Open: `Get-AuthenticodeSignature` on the PC [W] |
| GPG signature of the release list | **Not checked.** The key's host is not reachable from the cloud. It would be a third confirmation; the approval does not depend on it |
| Content of the package | Only `claude.exe`, `package.json`, licence and readme. No script that runs at installation [C] |
| Channel | "latest". "stable" is 2.1.352, too old for Sonnet 5.6 (needs 2.1.354) [D] |

## 3. Side by side

The usual update (`npm install -g`) replaces the approved file and would block every live Claude question at once. So it is **not** used.

| Rule | How |
|---|---|
| Place | `%LOCALAPPDATA%\BoardroomPrograms\claude-2.1.358\claude.exe`. Not on the search path, not a place Boardroom searches, not inside Boardroom's private folder |
| How it gets there | The exact package is downloaded and unpacked; nothing is installed and no package script runs. Anthropic's documentation recommends own folders for several versions [D] |
| Choice | `npm.cmd run boardroom -- --work-root ... --claude-program <full path>`; the same option and the same rule for `investigation:x1 --run`. The path must start with its drive (`C:\...`) |
| The option approves nothing | Signature, exact approved SHA-256, private folder, budget and the check directly before the start are unchanged |
| No silent exchange | A named file that fails is refused. The installed one never takes its place, and the reverse |
| Other providers | Not affected |
| Which one answered | The line "Claude Code program" in the live check names the approved version |
| Too old for the model | `claude-sonnet-5-6` is refused with a program below 2.1.354, before any launch |
| Own updates | Switched off by Boardroom's settings in both places. The extra file belongs to no installation, so an update of another Claude window does not replace it |

**In this pull request only 2.1.322 is approved.** With 2.1.358 the check says: "... is not the approved version (it is the prepared version 2.1.358, not approved yet). It was not run."

**Shared by both versions:** the dedicated Claude folder with the sign-in, the attempt record and the budget. This is on purpose (one sign-in, no launch counted twice), and it is the main risk of the way back (section 7, U-2).

## 4. Compatibility

Sources: the release notes of 2.1.323 to 2.1.358, today's documentation, both program files, and the type definitions that Anthropic publishes for both versions.

### Ways to use Claude

| Way | Finding |
|---|---|
| Ordinary question | Every option and every key of the settings is present [P], meaning unchanged [D]. 2.1.353 corrects invented tool calls with `--tools ""`, the setting Boardroom uses |
| Manual and Automatic Council | Same command line, same answer rules. Nothing in their approval, order or budget depends on the version |
| Investigation | `--restricted`, `--mcp-config`, `--allowedTools`, `stream-json` present. Several corrections for local servers. Results above 50,000 characters can be saved to a file; Boardroom's are at most 16 KB |
| Lists as several values can now stop a start (2.1.333) | Boardroom gives each list as one value |

### Output rules

| Point | Finding |
|---|---|
| Fields that Boardroom needs | **No field was removed or changed its form** in the published definitions of result, start line, answer, use of models and limits [D] |
| New end reasons `five_hour_line_reached`, `conversation_ended` | Not "completed", so an answer with them is withheld, as intended |
| New field `earlier_results`, new details for a damaged settings file | The first counts as "more than one result"; the second appears only with an error |
| Boardroom's answer rules | **Unchanged** |

### Sign-in, subscription, money

| Point | Finding |
|---|---|
| Sign-in | Stored in `.credentials.json` in the folder named by `CLAUDE_CONFIG_DIR`, as before [D]. Both versions also contain a company switch to the Windows Credential Manager [P]. Fetching such switches is off in Boardroom's settings [D] |
| Order of credentials | Unchanged: the subscription comes last, after every key. Boardroom blocks live questions when a key or an outside profile exists |
| API key, extra credits | No new path found. Extra credits are documented only for the model Fable [D]. The check "extra usage" stays. **Real billing is not proven by reading** |
| Change of model | `CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK=1` and `switchModelsOnFlag: false` stay. An answer that names another model is withheld |
| Repetition | Retries stay 0; no second program, no second try |

### New behaviour that could matter

| Area | Finding | Effect |
|---|---|---|
| Files in the folder | New names in the program text: `.storage-write.lock`, `.set-aside-…`, `.credentials.json.sealed` [P]. Where and when they appear is not known. The older `.oauth_refresh.lock` exists in both versions | Boardroom blocks unknown names. **Rules not widened:** a name is added only after it was seen. Part A of procedure 2 sees names that appear at a start for version or sign-in state; names that appear only while answering are first seen in procedure 3 |
| Left-over files | 2.1.323, 2.1.325 and 2.1.354 clean up temporary files better | Good |
| Settings | Seven new keys, for companies, their sign-in and plugins; the key of the program's own artifact server says more clearly that `--settings` can switch it off [D] | None |
| Internal update of settings | The program adapts settings when its number changes, also when going back [P] | If it changed Boardroom's own `settings.json`, Boardroom would block **both** versions. Checked in procedure 2 first with a copy, then in the real folder, both only for starts without a question. A change that happens only while answering is first seen in procedure 3 |
| Permissions | No change for "nothing is asked, nothing is allowed" | None |
| Instructions | Since 2.1.347 `~/.claude` is not read when `CLAUDE_CONFIG_DIR` is set [D] | Better separation |
| Telemetry, error reports, feature switches | Still covered by `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` [D] | None |
| Title of the window | Would use a model request; Boardroom switches it off | None |
| Extensions, hooks, skills | Off by `disableAllHooks`, `--safe-mode` or `--restricted`, no synchronization | None |
| Updates | `DISABLE_AUTOUPDATER` stops the background check. A newer `DISABLE_UPDATES` blocks every path [D] | Not added: it would change Boardroom's settings file and make the existing folder refuse. Not needed for a file outside an installation |
| Job Object, empty folder, environment list | Independent of the version. Whether the new program starts helpers that try to leave the job is seen in the first question [W] | Boardroom refuses an answer from a program not fully contained |

## 5. Models

| Use | Model | State |
|---|---|---|
| Ordinary questions, both Councils | `claude-sonnet-4-6` | **Unchanged.** Documented as still usable by name; retirement not before 2027-02-17 [D] |
| X1 | `claude-sonnet-5-6` (Eric, 2026-12-30) | Not entered; the investigation value stays `null` |

The recommendation of 016D-1 to move ordinary questions to 5.6 in the same step is **withdrawn**: keeping 4.6 makes the program the only new thing in the test question. The move remains due before February 2027.

## 6. Does Review 081 stay valid?

**Yes.** The Windows check of investigations starts from `tools/native-investigation/run.ts`. All files it loads, directly or through others, were listed: 114 files, **none changed**, and both native programs are byte for byte the same.

Changed are only the choice of the program (`gate.ts`, `claude-program.ts`), one refusal in the real investigation launcher (`investigation-adapter.ts`, never loaded by the check) and the start options of the two commands. The new fingerprint
alone is no reason to repeat it. The same holds for X0 and the attempt-isolation run.

New on Windows is only what these runs could not show: the choice of a second file. Procedure 2 shows it without a launch.

## 7. Remaining uncertainties

| # | Open | Seen in | If it goes wrong |
|---|---|---|---|
| U-1 | New file names in the dedicated folder | Procedure 2, A and B, only for version and sign-in state. **Names that appear only during an answer (sessions, lock files): not before procedure 3** | Boardroom blocks **both** versions until the name is reviewed. After a question the answer could be withheld and the launch is used |
| U-2 | The new program changes something in the shared folder that the old one does not accept (settings, sign-in) | Procedure 2, A (copy) and B (old program afterwards), with the same limit as U-1; then procedure 3, step 7 | Sign in again with the subscription, or a reviewed correction. Discussions, budgets, Codex and Grok are not touched |
| U-3 | Real form of the output, real model, use of the subscription | The one question | Answer withheld, launch used, back to 2.1.322 |
| U-4 | Connection to the Reader, form of the report for uses, thinking time of Sonnet 5.6 | X1 | As described in the [X1 procedure](016D-1-X1-procedure.md) |
| U-5 | Form of the sign-in state in 2.1.358 | Procedure 2, A | Fields, values and exit codes were read in the program text of 2.1.322; for 2.1.358 only names of fields could be found. A difference, or long lines broken by the program, ends the procedure with `STOP`. Nothing is lost |

Procedure 2 begins with an empty folder without sign-in and compares the real folder after every start. **It cannot show what happens only during an answer** (Review 082). The first version started the program with a question and trusted that a missing sign-in stops it; that was an expectation, not a guarantee.
The price: the approved question of procedure 3 may be the first time such a file appears, and that launch may then be used without an accepted answer. The way back works as long as the folder keeps to the known names; otherwise [procedure 4, R-3](016D-1A-P4-recovery.md) applies.

## 8. Proposed execution sequence

Each step ends with a stop. No step authorizes the next one.

| # | Step | Launch | Needs |
|---|---|---:|---|
| 1 | Review and merge of this pull request | 0 | Architect, Eric |
| 2 | [Procedure 1](016D-1A-P1-staging.md): download, unpack, inspect. No start | 0 | Eric's authorization |
| 3 | [Procedure 2, part A](016D-1A-P2-verification.md): version and sign-in state in an empty folder without sign-in, no question | 0 | Eric's authorization |
| 4 | **016D-1B**, a small reviewed change: one more approved entry (section 9), and a new file name if part A showed one | 0 | Architect, Eric, merge |
| 5 | Procedure 2, parts B and C: sign-in state, both programs accepted by Boardroom | 0 | Eric's authorization |
| 6 | [Procedure 3](016D-1A-P3-one-question.md): one ordinary question with `claude-sonnet-4-6` | **1** (7 → 6) | Own authorization |
| 7 | Decision: keep the new program, or [procedure 4](016D-1A-P4-recovery.md) | 0 | Architect, Eric |
| 8 | Reviewed value for X1 with `claude-sonnet-5-6` | 0 | Architect, Eric |
| 9 | X1 | **1** (6 → 5) | Own authorization |

The installed 2.1.322 stays until X1 is judged. Codex 8 and Grok 5 are not touched.

## 9. What 016D-1B would change

In `src/readiness/identity.ts` one more line **beside** the existing one, and the candidate in `src/live/claude-program.ts` is removed:

```
{ provider: 'claude', sha256: '3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454', publisher: 'Anthropic, PBC', version: '2.1.358.0', approvedIn: '016D-1B' },
```

Both stay approved, so the way back needs no further change of code. The tests that pin the approved list (LV-123 and others) change with it.

## 10. Tests

Linux, Node.js 24, simulated Windows parts and simulated programs. **Not Windows evidence, and no test of the real program.**

| Check | Tests | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Type check | – | clean | – | – |
| Live | 229 | 229 | 0 | 0 |
| Investigation | 90 | 90 | 0 | 0 |
| Application, web, browser | 38, 32, 32 | all | 0 | 0 |
| Projects, attempts, CI rules | 55, 132, 14 | all | 0 | 0 |
| Harness (M0A) | 196 | 195 | 0 | 1 |
| Readiness | 438 | 432 | 0 | 6 |
| S3 | 1,058 | 1,055 | 0 | 3 |
| **All** | **2,314** | **2,304** | **0** | **10** (Windows only) |

The suites ran one by one in parallel windows, not as the single command `test:all`. No PowerShell block was run on Windows or with the real program.

**Rehearsal of the procedure text (outside the suites):** parts A and B of procedure 2 were run in the cloud with PowerShell 7.4 for Linux and an invented program (path separators and hashes adapted). Both right results appeared. In 69 faulty cases (wrong version, exit code, sign-in, method, connection, API key, folder, broken or missing JSON, extra message, changed settings, new names, change in the real folder, no end) each block stopped at the right start; new names stop only part B, as intended. No case showed the account text or changed the window's settings. Windows PowerShell 5.1 remains untested.

New: LV-123 to LV-132 and IN-77.

| What | Test |
|---|---|
| Only 2.1.322 approved; candidate named, never read by the approval | LV-123 |
| **Recovery:** old, new, old, new again with one budget, one folder, same command line; the installed file untouched | LV-124 |
| Not approved, not signed, missing or half copied: nothing starts, no exchange; the old one works afterwards | LV-125 |
| File changed after the check | LV-126 |
| Failed question with the new one: one launch, no second try; the old one answers next | LV-127 |
| Unknown entry in the folder blocks both | LV-128 |
| Codex unaffected | LV-129 |
| Path rules, minimum version, refusal before anything is opened | LV-130, LV-131 |
| Paths without a drive refused at both starts, with either slash (A-082-03) | LV-130, IN-77 |
| Procedures before the approved question contain no question and only the two fixed commands (A-082-01) | LV-132 |
| X1 with Sonnet 5.6: old program refused without a launch, named one used | IN-77 |

## 11. Files

- **Created:** `src/live/claude-program.ts`, `test/live/l15-two-programs.test.ts`, this record, four procedures, one evidence record.
- **Modified:** `src/live/gate.ts`, `src/live/investigation-adapter.ts`, `src/server/main.ts`, `tools/investigation-x1/run.ts`; tests and one fixture (`test/live/support.ts`, `test/fixtures/fake-launcher.mjs`, `test/investigation/i6-x1.test.ts`); status documents.
- **Dependencies:** none. **Database:** unchanged (form 9).
- **Known limits:** the option is given at every start; the browser has no switch for it. The database does not store which program version answered; the live check shows it, and the procedure notes it.
- **Deviation:** the assignment speaks of an upgrade. This plan does not replace the installed program at all until X1 is judged.

## 12. Sources

Read on 2026-12-30: [release notes](https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md), [installation](https://code.claude.com/docs/en/setup.md), [sign-in](https://code.claude.com/docs/en/authentication.md),
[environment](https://code.claude.com/docs/en/env-vars.md), [models](https://code.claude.com/docs/en/model-config.md), [options](https://code.claude.com/docs/en/cli-reference.md); npm packages of both versions and `@anthropic-ai/claude-agent-sdk` 0.3.322
and 0.3.358 (type definitions). The argument table of [016D-1](../research/016D-1-claude-model-and-connection.md#preparation-of-the-program-after-review-078) stays valid. All downloaded files were deleted.

## 13. Corrections after Architect Review 082

Reviewed head `6ba9d40`. The side-by-side design is accepted in principle; the separate database for the upgrade check is accepted. All three findings were right.

| Finding | Cause | Correction |
|---|---|---|
| A-082-01 | Part A started the program with a question and relied on the missing sign-in | Question removed. Parts A and B can start only `--version` and `auth status`, by a fixed list in the block; LV-132 guards the text. Limits stated in section 7 |
| A-082-02 | Exit codes ignored, text searched instead of read, the raw state with account data shown, version only displayed | Exit code, exact version, JSON, sign-in, method, connection, API key and folder checked; stop at the first difference; nothing of the answer shown; settings and folder compared after every start; the program's settings are given to its own process only; part C and procedure 3 use a window that is closed afterwards |
| A-082-03 | `path.win32.isAbsolute` also accepts `\claude.exe` and `/claude.exe`, which Windows completes with the current drive | The drive is required. Also refused: a second colon, empty parts, parts ending in a dot or a space. One function for Boardroom and X1; the identity check is unchanged |

Unchanged: budgets, ordinary model, answer rules, folder rules, investigation switch, installed program.

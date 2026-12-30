# 016D-1: Claude's model and the connection to the Reader

Checked on 2026-12-30 for Q-8 and D-5. Three kinds of statements are kept apart: **[D]** official documentation or release notes, **[P]** text found in the approved program file (hash equal to the
approved one, never executed, deleted afterwards), **[E]** evidence from Eric's PC. No provider was started or called.

## 1. Is the approved model still available?

**Yes, by name.** `claude-sonnet-4-6` left the model list of Claude Code for subscription plans on 2026-12-17 [D]. It can still be named with `--model` [D]. Both Claude turns of the automatic Council
were completed after that date, and Boardroom accepts an answer only when the program reports exactly this model [E]. Its retirement is announced for not before 2027-02-17 [D].

That is a date that can be reached soon. After it, every Claude question and every Council stops with an error. Boardroom never replaces a model by itself.

## 2. Alternatives

| Model | Works with the approved Claude Code 2.1.322 | Context | Retired not before | Effect |
|---|---|---:|---|---|
| `claude-sonnet-4-6` (approved) | Yes [E] | 200,000 | 2027-02-17 | None |
| `claude-sonnet-5` | Yes [D] | – | 2027-06-30 | No advantage over 5.5 |
| `claude-sonnet-5-5` | Yes [D] | 1,000,000 | 2027-09-28 | One reviewed value and a new check with a real question. Thinking cannot be switched off, so answers may take longer |
| `claude-sonnet-5-6` (**chosen by Eric for X1**), Opus 5.6 | **No**, needs Claude Code 2.1.354 or newer [D] | 1,000,000 | 2027-12-21 (Sonnet) | New program: new identity, review of arguments and home entries, new sign-in check |
| Fable | – | – | – | **Not acceptable:** use can be charged as credits [D] |

**Ordinary questions and the Council** use the same value `LIVE_AUTHORIZATION.model`. The investigation has its **own** value in `src/live/investigation-policy.ts`, so a choice for X1 changes neither.

## 3. Recommendation and Eric's decision

**Recommended (Claude):** X1 with `claude-sonnet-4-6`, because then only the connection is new; later one common change to `claude-sonnet-5-5`, which runs on the approved program.

**Decided by Eric on 2026-12-30: "Update Claude Code for Sonnet 5.6"** for X1. The option named its price: a new program approval and new Windows checks before X1, so X1 comes later. This record follows the decision.
**No value was changed:** the decision names the direction, not yet an exact program file.

### What the decision means

| Point | Fact |
|---|---|
| Model | `claude-sonnet-5-6`; needs Claude Code 2.1.354 or newer; 1,000,000 tokens; not retired before 2027-12-21 [D] |
| Program | Newest version on 2026-12-30: 2.1.358. **The channel "stable" is at 2.1.352 and does not have the model yet**, so the exact version must be named when it is installed |
| Exact file, arguments, way back | [Below](#preparation-of-the-program-after-review-078). A candidate, **not approved** |
| First look at that file | The options used by Boardroom, `alwaysLoad`, the list of server errors and the newer handshake are present [P]. This is not the review |
| Release notes 2.1.323 to 2.1.358 | Several corrections for local HTTP servers and one for invented tool results with `--tools ""` (2.1.353) help X1. No removal of an option in use was found [D] |
| Change of model by the program | For some topics the program may repeat a flagged request on an older model. Boardroom already switches this off (`switchModelsOnFlag: false`) and withholds an answer that names another model |
| Thinking | Cannot be switched off; default effort "medium" [D]. Time of an answer is unknown |
| Use of the subscription | The documentation names extra credits only for Fable [D]. Not proven for Sonnet 5.6; the check for extra usage stays |

**Ordinary questions and the Council use the same program file.** As soon as Claude Code is updated on the PC, Boardroom blocks every live Claude question and every live Council until the new file is approved. So the
PC is updated only as a step of the plan below, not before.

### Preparation of the program (after Review 078)

Checked again on 2026-12-30. The two files were read as data in an empty folder, never executed, and deleted. **No program was updated and no value was changed.**

**Minimum version.** Two official sources agree: the model page says "Use Claude Code v2.1.354 or later with Opus 5.6 and Sonnet 5.6", and the release notes of 2.1.354 say "Added Claude Sonnet 5.6 (`claude-sonnet-5-6`)" [D].

**Exact proposed file.** 2.1.354 is the lowest version, 2.1.358 is proposed because it is the newest today and contains the corrections since then.

| | Approved now | Proposed, **not approved** |
|---|---|---|
| Version | 2.1.322 | **2.1.358** |
| Official package | `@anthropic-ai/claude-code-win32-x64@2.1.322` | `@anthropic-ai/claude-code-win32-x64@2.1.358` |
| `claude.exe`, SHA-256 | `345996b4bdbae21d817f750fae2f34cbf8d81224a5444c78136091d121beb298` | `3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454` |
| Channel today | – | "latest"; "stable" is 2.1.352 and too old |
| Publisher signature | Checked on the PC | To be checked on the PC; not possible in the cloud |

**Arguments.** "Present" means that the option with this spelling is in the program text of 2.1.358 [P]; the meaning is from today's official option list [D]. Real behaviour is seen only in a launch.

| Argument | Investigation | Ask, Council | In 2.1.358 |
|---|:-:|:-:|---|
| `--print`, `--input-format text`, `--model`, `--max-turns`, `--system-prompt` | yes | yes | Present, same meaning |
| `--output-format` | `stream-json` with `--verbose` | `json` | Present. New since 2.1.353: a field `earlier_results` in the `json` form when background work starts another turn. Boardroom accepts exactly one turn, so such an answer stays refused |
| `--tools ""` | yes | yes | Present. 2.1.353 corrected invented tool calls in exactly this setting. Lists as several values can now stop the start; Boardroom gives each list as one value |
| `--allowedTools` (five names) | yes | – | Present, same meaning |
| `--disallowedTools mcp__*` | – | yes | Present, same meaning |
| `--strict-mcp-config` | yes | yes | Present. The documentation names one exception, the program's own artifact server, unless artifacts are off. Boardroom switches them off (`enableArtifact: false`), and a second server in the report ends the run |
| `--mcp-config` with address, header and `alwaysLoad` | yes | – | Present. Several corrections for local HTTP servers |
| `--restricted` | yes | – | Present, same help text |
| `--safe-mode` | – | yes | Present, same meaning |
| `--permission-mode dontAsk`, `--permission-prompts none` | yes | yes | Present, same meaning |
| `--disable-slash-commands`, `--no-chrome` | yes | yes | Present, same meaning |
| `--no-session-persistence` | yes | yes | Present. The documentation adds that some session files are still saved; this is what G-6 looks for |
| `--setting-sources user` | – | yes | Present, same meaning |
| `--settings` (all keys of `LIVE_SETTINGS`) | yes | yes | Every key and every switch in it is still present |

**Output.** Every field name and notice that the two answer rules use is still present in the program text. Two texts matter for the exact comparison: the program can put `[Tool result left out: ...]` or
`[Old tool result content cleared]` in place of an old result when a conversation gets too long. Both exist already in 2.1.322. Whether they ever appear in the report is not known; if they do, the answer is withheld as `result-differs` or `result-shorter`.

**Ordinary Ask and Council.** `claude-sonnet-4-6` is still in the program text, and today's documentation still names `--model claude-sonnet-4-6` as the way to use it on Pro, Max and Ultra [D]. So both could stay on 4.6 with the new
program until its end (not before 2027-02-17). **Expected, not proven:** one ordinary question with the new program must show it.

**Limits of this look.** 2.1.358 stores most of its own code in a compiled form, so its text shows names but much less of the logic than in 2.1.322. Not established: names of new files in the program's folder (Boardroom blocks unknown ones),
whether the secret's variable is still passed on, and the exact form of the reported output. The update assignment must examine these.

> **Replaced by [016D-1A](../milestones/016D-1A-claude-code-upgrade-record.md):** the way back below and the "Proposed order" describe replacing the installed program. The present plan keeps it and puts the new file beside it.

**Way back.** Boardroom accepts a file only by its hash, so a wrong or half update blocks Claude and starts nothing.

1. Before the update, copy the approved `claude.exe` to a folder of its own and write down its hash.
2. The version is named exactly, never a channel: `npm.cmd install -g @anthropic-ai/claude-code@<version>`. The program's own update stays off in Boardroom's folder; other Claude windows of Eric can still update it, so they stay closed.
3. If anything does not match: `npm.cmd install -g @anthropic-ai/claude-code@2.1.322`, then compare the hash with the approved one. The package was still available today with exactly that hash. The saved file is the second way.
4. The approval in the code goes back to the old entry by a reviewed change, or the version of Boardroom before the update is used.
5. If the older program no longer accepts the sign-in that the newer one stored, Eric signs in again with the subscription. Codex and Grok are not affected at any point.

The update, its approval and the first question with it are **a separate assignment**.

### Proposed order (needs its own assignment)

1. Complete review of one exact version in the cloud: options, output fields, names of files in its folder, release notes. No launch.
2. Reviewed change with the new identity, prepared but merged only when step 3 matches.
3. Eric installs exactly this version and reports hash and signature. They must equal step 1.
4. Decision on ordinary questions and Council: keep `claude-sonnet-4-6` for the time being, or move to `claude-sonnet-5-6` in the same change (**recommended**, because 4.6 ends soon and only one model then needs checking).
5. **One ordinary Claude question** with the new program (one launch, own authorization). A later failure of X1 is then due to the connection and not to the update.
6. Offline Windows check, then X1.

## 4. The connection

| Point | Finding | Used in |
|---|---|---|
| Only the Reader | `--strict-mcp-config` with `--mcp-config` loads the named server only; `--tools ""` removes the program's own tools and leaves server tools [D] | Argument list |
| `--safe-mode` | Switches off every server, also the Reader [D]. It cannot be used here | Replaced by `--restricted` |
| `--restricted` | Loads only managed settings and the given `--settings` [D]. The approved version has it (2.1.248 and newer) | Argument list; managed settings are refused by the existing checks |
| Secret | `${NAME}` in a header is replaced from the environment [D, P]. The name `BOARDROOM_READER_TICKET` is not among those the program blanks [P] | Secret not on the command line and not in a file |
| Waiting | With `-p` the program waits up to 30 s for its named servers [D] | – |
| Version of the client | The program contains two versions of the connection client and chooses by a switch of the company [P]. The newer asks `server/discover` first and falls back after "method not found" [P] | Reader answers both |
| Large results | Above 50,000 characters or 25,000 tokens the program saves a result to disk [D] | A result is at most 16 KB |
| Extra usage | Reported in the output | Answer withheld (`extra-usage-enabled`) |

**Check with the real client libraries (cloud, 2026-12-30):** the official packages `@modelcontextprotocol/sdk` 1.32.3 and `@modelcontextprotocol/client` 2.6.0 both connected to Boardroom's Reader, listed the
five tools and read a file. They are the same families of client as in the program. They were used once in a scratch folder and are not a dependency.

The findings marked [P] in this table are from version 2.1.322 and must be repeated for the new version.

**Not known before X1:** whether the program connects under exactly these arguments, how it reports its tools and uses, whether it leaves something new in its folder, and how the subscription counts such a run.

## 5. Sources

Claude Code documentation (command line, settings, MCP, model configuration, environment), Claude Code release notes, Anthropic's page on model retirement; read on 2026-12-30. Model Context Protocol
specification, streamable HTTP. Pages used for the program: [model configuration](https://code.claude.com/docs/en/model-config.md), [options](https://code.claude.com/docs/en/cli-reference.md),
[installation](https://code.claude.com/docs/en/setup.md), [release notes](https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md). Such pages change; check again before the value is set.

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
| File in the official npm package 2.1.358 for Windows | SHA-256 `3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454` (read in the cloud, never executed, deleted). A candidate, **not approved** |
| First look at that file | The options used by Boardroom, `alwaysLoad`, the list of server errors and the newer handshake are present [P]. This is not the review |
| Release notes 2.1.323 to 2.1.358 | Several corrections for local HTTP servers and one for invented tool results with `--tools ""` (2.1.353) help X1. No removal of an option in use was found [D] |
| Change of model by the program | For some topics the program may repeat a flagged request on an older model. Boardroom already switches this off (`switchModelsOnFlag: false`) and withholds an answer that names another model |
| Thinking | Cannot be switched off; default effort "medium" [D]. Time of an answer is unknown |
| Use of the subscription | The documentation names extra credits only for Fable [D]. Not proven for Sonnet 5.6; the check for extra usage stays |

**Ordinary questions and the Council use the same program file.** As soon as Claude Code is updated on the PC, Boardroom blocks every live Claude question and every live Council until the new file is approved. So the
PC is updated only as a step of the plan below, not before.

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
specification, streamable HTTP. Such pages change; check again before the value is set.

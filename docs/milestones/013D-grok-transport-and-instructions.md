# 013D: Grok connection and instructions

- **Base:** `main` at `8d0bdf23cd2da0916eae654d5077898745feb4ba`, fingerprint `ae58642d02c8b11a`.
  **Branch:** `claude/project-thread-dur2st`. **Source fingerprint:** `3f41d6c9747dabe0` (354 files)
- **No provider was started or contacted**, no sign-in, no access to Eric's PC. Cloud only, simulated providers.
- Related: [Windows evidence](../reviews/M0B-prep/013D-grok-evidence-report-record.md),
  [second question on the PC](013D-second-live-grok-procedure.md)

## 1. Result in short

1. **Grok is asked to use HTTP/1.1** through a fixed setting of its own process. Claude, Codex and Windows are unchanged.
2. **Boardroom's instructions are now part of the text Eric approves.** The replaced system prompt had no effect.
3. **The account's connectors are no longer listed**, which removes the discovery warnings at their source.
4. **The cause of the first timeout is still not proven.** The change fits the evidence. Only a second question can show it.

Time limit (120 s), arguments that block tools, model, sign-in, budgets and Grok's settings file are unchanged.

## 2. The connection setting

Source: the approved `grok.exe` 2.0.25 and its unpacked background service, the same bytes by SHA-256, read and never
started.

| Question | Finding | Basis |
|---|---|---|
| Setting | `GROK_HTTP_COMPATIBILITY` = `http1.1`. Values: `http2` (default), `http1.1`, `http1.0` | Built-in guide |
| Meaning | The service streams answers over HTTP/1.1. If that fails, it can fall back to polling, still HTTP/1.1 | Guide; service code |
| Order | It outranks the settings file. Read once at the start | Guide; program code |
| Way to the service | `grok.exe` starts the service with `--http-compatibility http1.1`. This version's service supports it | Program code; its manifest |
| Security | Only the HTTP version changes. Certificate checks, addresses and proxies stay the same | Service code |
| Can xAI override it? | **Yes.** The service configuration can force HTTP/2 | Service code |
| Can an older background service prevent it? | Only a shared one, which this kind of start normally does not use. xAI can switch sharing on remotely, so Boardroom also sets `GROK_SHARED_DAEMON` = `0`, which outranks that. The first attempt left no process behind | Guide; attempt record |

**Requested is not observed.** The setting proves only what Boardroom asked for. The attempt record says so. If Grok's log
holds its own line about the connection, `grok:evidence` now shows it; whether that line reaches the log on Windows is
not known.

**Conflicting values:** nothing inherited reaches Grok. If a `GROK_*` name exists in the window that starts Boardroom, the
launch is refused, as before. The guard also refuses a missing or different value, and these names for another provider.

## 3. Instructions

The program itself says that a replaced system prompt "does not apply" to a model on the subscription route, which "puts
its own system instructions first". So `--system-prompt-override` is removed.

`src/live/grok-prompt.ts` now builds the whole text:

| Part | Content |
|---|---|
| Fixed instructions | First, once, suitable for every role |
| `TASK` | Boardroom's instruction for this turn |
| `CONTEXT` | Earlier messages Eric selected (still none in a live Ask) |
| `QUESTION` | Eric's question |
| `ANSWER` | Quoted answers of other providers, with name, turn and role (for 014A) |

- Every part begins and ends with a code that is calculated from the content and occurs in none of the quoted texts. A
  quoted text can therefore not end its own part or begin another one.
- Preview, approval (SHA-256) and what Grok receives are the same text. It is composed in one place, before the approval.
- The size limits count this complete text. The adapter starts nothing for a text without the fixed instructions.
- **These instructions are a request, not a protection.** Grok can ignore them. Tools, files and web stay blocked by the
  command line, and an answer that used or was offered an acting tool is still withheld.

## 4. The rest of the command line

| Point | Result |
|---|---|
| Discovery warnings | They come from the connectors of the signed-in account. The settings file switches off other kinds of connectors, not these. `GROK_AGENT_HOST_HOSTED_MCP` = `0` stops the listing. **Undocumented:** found in the program code only |
| Were they the cause? | Unlikely: the code limits that wait to seconds. But the listing uses the same service, so its failure supports a connection problem |
| All other arguments | Reviewed, unchanged: one turn, no tools, no subagents, no web, no memory, structured output, approved model, subscription sign-in |
| Repeats | Boardroom never repeats. Grok's own service can repeat a failed connection inside one launch, as before |

## 5. Time limit and diagnostics

120 s stays. No evidence says that more time would have helped.

| Situation | Where it shows |
|---|---|
| Start, first output, end; timeout before or after output | Attempt record (013C) |
| Sign-in, connection failure, repeats | Fixed kinds in the attempt record and in `grok:evidence` |
| **New:** stall, change of the connection, connector listing | Kinds `stall`, `transport-change`, `connectors` |
| **New:** requested connection | Attempt record and technical details in the browser |
| **New:** reported connection; first and last time of each kind | `grok:evidence`, sections 5 and 6 |
| Processes or work folder not settled | Findings beside the outcome (013C) |

Only fixed words, times and counts. No log text, question or answer is kept or shown. The start of the background service
has no kind of its own, because no reliable line for it was found.

## 6. Contract for 014A

- `outbound(turn: OutboundTurn): string` on `LiveOption` and `LiveProfile`. `OutboundTurn` (`src/app/providers/contract.ts`):
  `{ text, instruction, items, omittedHistory }`. Pure. Claude and Codex return `text`; Grok builds from the other fields.
- Applied once, in the coordinator's `exactInput()`, before the text is shown, hashed or sent. A Council turn uses the same
  function. Never compose twice, never skip it.
- `LiveOption.maxInputBytes`; `ApiLive.instructions` is empty for Grok; `AttemptEvidence.requestedTransport`.
- **Possible conflicts:** `coordinator.ts` (`firstInput`, `buildInput`), `adapter.ts` (start of `invoke`), `service.ts` (the
  option), `Dialogs.tsx`, `contract.ts`. No migration here; number 6 is free for 014A.

## 7. Budgets

| Provider | Authorized | Used | Left |
|---|---:|---:|---:|
| Claude | 3 | 2 | **1** |
| Codex | 3 | 1 | 2 |
| Grok | 3 | 1 | 2 |

Older documents that say "Claude: two left" describe the time before the second Claude question. The record of used
launches on the PC decides; no value in the code changed. A Council needs two launches of each provider, so **Claude's
one is not enough** for it.

## 8. Earlier Windows evidence

The changes reach three environment values, the arguments and the question text of Grok only. Containment, attempt
folders, cleanup, program checks and the Grok folder are unchanged. **No Windows run needs to be repeated.** New on
Windows is only what the second question itself shows.

## 9. Tests

Linux, Node.js 24.24.0, simulated providers only. New: LV-108 to LV-114 and E2E-L14.

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `npm run typecheck` | clean | | |
| `npm run test:all` (five suites: 196, 438, 1,058, 14, 132 tests) | 1,828 | 0 | 10 (Windows only) |
| `npm run test:live` | 165 | 0 | 0 |
| `npm run test:app` | 35 | 0 | 0 |
| `npm run test:web` | 31 | 0 | 0 |
| `npm run test:e2e` | 21 | 0 | 0 |
| **Total** | **2,080** | **0** | **10** |

In one earlier run LV-96 (Codex) failed while the browser suite used the same computer: its one-second limit ended before the
question was handed over. It passed in three separate repeats and in the final complete run. The test is unchanged.

## 10. Open

- The cause of the timeout, and whether HTTP/1.1 resolves it.
- Whether xAI's service honours the request, and whether Grok's log says so.
- `GROK_AGENT_HOST_HOSTED_MCP` is undocumented. If it had no effect, the warnings would stay and nothing else would change.

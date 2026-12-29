# ADR-012: Giving answers of one provider to another in a live Council

- **Status:** **Accepted** by Eric on 2026-12-29 (Assignment 014C, all six decisions). Proposed in Assignment 014A
- **Date:** 2026-12-28; accepted 2026-12-29
- **Related:** [ADR-009](ADR-009-live-provider-gate.md), [ADR-010](ADR-010-codex-subscription-use.md),
  [ADR-011](ADR-011-grok-subscription-use.md), [014A record](../milestones/014A-live-council-record.md)
- **Amended by:** [ADR-013](ADR-013-one-approval-for-a-live-council.md) (accepted 2026-12-29), one approval instead of six for the automatic mode only.
  The text below is unchanged. [ADR-016](ADR-016-sending-project-content.md) (016B) adds conditions for a Council with project content

## The use in question

The owner writes one question. Codex, Claude and Grok answer it one after the other, each through its official program and
the owner's own plan. From turn 4 on, a provider also receives earlier answers of this same discussion:

| Turn | Receiver | Receives answers written by |
|---:|---|---|
| 4 | xAI (Grok), possibly through Cursor's service | OpenAI (Codex), Anthropic (Claude), itself |
| 5 | Anthropic (Claude) | itself, xAI (whose critique may quote Codex) |
| 6 | OpenAI (Codex) | all three |

The owner reads and approves the exact text before each launch. Private use, no resale, no training of models.
ADR-009 to ADR-011 cover single questions only. **They do not cover this.**

## What the providers' pages say (read 2026-12-28; this is not legal advice)

| Kind | OpenAI | Anthropic | xAI |
|---|---|---|---|
| **Documented permission** | The user owns the output; [non-interactive use of Codex](https://learn.chatgpt.com/docs/non-interactive-mode) is documented | Outputs are assigned to the user; plan limits assume ordinary individual use of [Claude Code and the Agent SDK](https://code.claude.com/docs/ja/legal-and-compliance) | The user owns the output |
| **Restriction** | No output for models that compete with OpenAI; no automatic or programmatic extraction of output ([terms](https://www.openai.com/policies/terms-of-use/)) | No competing products or training of models; automated access only where permitted ([terms](https://www.anthropic.com/legal/consumer-terms)) | No output for machine-learning models or for "any products or services that compete with SpaceXSI, whether directly or indirectly"; no unauthorized automated access ([policy](https://spacexsi.com/legal/acceptable-use-policy)) |
| **Silent about** | Giving output to another provider | Giving output to another provider | Giving output to another provider |

**Ambiguities:** whether a private tool that lets three assistants discuss could be called a competing product; whether a
local program that starts the official command after a human approval is "automated access"; whether text that contains a
rival's answer counts as anything special.

**Assumptions, not facts:** that owning an answer includes showing it to another service, and that approving every
single launch keeps the use ordinary and personal.

**Result:** no page clearly allows this use and none clearly forbids it. That is a risk only the owner can accept. The
possible consequences are a warning, a limit or the loss of an account. Written answers from the providers' support would
settle it.

**What the companies may keep:** each receives the question and the answers named above and keeps them under its own terms.
Depending on the owner's settings, OpenAI and xAI may use them to improve models.

## The six decisions

Each is a value in `src/live/council-policy.ts`: a sentence that names Eric's decision, or `null`. All six are recorded since 014C. While
one is missing, the browser, the start command, every turn and the adapter refuse. There is no option, variable or button.

| Value | Decision for Eric | Recommendation |
|---|---|---|
| `terms` | Accept the open points above for private use | Accept, or ask support first if an account would be hard to lose |
| `shareWithGrok` | Answers of Codex and Claude go to xAI | Together with `terms` |
| `shareWithClaude` | Grok's critique goes to Anthropic | Together with `terms` |
| `shareWithCodex` | All answers of Claude and Grok go to OpenAI | Together with `terms` |
| `integration` | The live path is accepted: a successful live Grok question on the PC and a reviewed version that contains 013D and 014A | Only after that Grok question |
| `execution` | Live Councils may run | Last, with the launch budget |

The launch budget is decided separately ([record, section 5](../milestones/014A-live-council-record.md)).

## The decisions (Eric, Assignment 014C, 2026-12-29)

| Value | Decision |
|---|---|
| `terms` | Eric accepts the unresolved cross-provider terms and account risk for private use |
| `shareWithGrok` | xAI may receive Codex and Claude answers |
| `shareWithClaude` | Anthropic may receive Grok's critique, including quoted material from Codex |
| `shareWithCodex` | OpenAI may receive all preceding Claude and Grok answers |
| `integration` | The combined live integration is accepted following successful Windows verification ([evidence](../reviews/M0B-prep/014C-grok-browser-evidence-record.md)) |
| `execution` | Live Councils may be enabled, retaining explicit individual approval of every turn |

**This is the owner's acceptance of a risk, not a permission by a provider.** The ambiguities above stay open, and the provider pages were not read again in 014C.

## State after Assignment 014B (2026-12-29, historical)

- Still **Proposed**. All six values are `null`; nothing about terms or sharing has been accepted.
- Decided separately: the Architect accepts the approval of every single turn, and Eric authorized 13 launches over all time for each provider.
  Neither replaces one of the six decisions.
- `integration` waits for a Grok answer through the browser and the Architect's acceptance. The first Grok answer came from a diagnostic
  outside the browser ([evidence](../reviews/M0B-prep/014B-grok-diagnostic-evidence-record.md)).
- The questions in plain words: [014B record, section 9](../milestones/014B-grok-closeout-and-council-preparation-record.md#9-what-eric-still-has-to-decide-adr-012).

## Consequences

- A Council always needs six approvals by the owner. There is no approval for future turns.
- If a provider's terms or a message from it say otherwise, set the value back to `null`. No further Council is started until then.

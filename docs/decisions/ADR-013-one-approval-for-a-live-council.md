# ADR-013: One approval for a whole live Council

- **Status:** **Accepted** by Eric on 2026-12-29 (015A.1). Proposed in Assignment 015A
- **Date:** 2026-12-29
- **Amends:** [ADR-012](ADR-012-live-council-sharing.md), only its rule "a Council always needs six approvals by the owner", and only for the
  automatic mode. Everything else in ADR-012 stays, its six decisions and the way to withdraw them included
- **Amended by:** [ADR-016](ADR-016-sending-project-content.md) (016B), for a Council with project content only; that use needs its own decision
- **Related:** [015A record](../milestones/015A-single-approval-council-record.md), [first live Council](../reviews/M0B-prep/015A-first-live-council-evidence-record.md)

## 1. Why

The first live Council was valuable, but six approvals were annoying. Eric asked for one approval by default and the old way as a choice.

## 2. What changes

| | Automatic (default) | Manual |
|---|---|---|
| Eric approves | the whole discussion once, before the start | the exact text of every turn |
| Eric reads an answer before it goes to another company | **no** | yes |
| Order, recipients, launches, checks, time limits | the same | the same |

## 3. What the one approval covers

The approval is a stored text with its SHA-256. It names the question, the selected history (none: a live Council shares no earlier messages),
the six turns with provider, task and exactly which earlier answers each receives, the requested model and settings of each provider, at most
six launches, the working time of 42 minutes and its own end after 72 minutes. The exact texts of turns 1 to 3 are fixed by their hashes. The
texts of turns 4 to 6 cannot exist yet: the approval fixes the rule that builds them, and each is stored before it is sent.

It covers **this discussion only**. There is no standing permission, setting or option.

## 4. When it ends

| Event | Effect |
|---|---|
| Anything it covers differs, checked again before every turn | It ends for good. Nothing is sent. Resume asks for every remaining text |
| 72 minutes have passed | the same |
| Boardroom is closed or restarted | It ends. Nothing goes on by itself |
| Stop, a failed, withheld or incomplete answer | The discussion ends. No retry |
| Pause, a new message by Eric, a provider that is not ready, too few launches | No further turn. The approval waits; only Eric's Resume goes on |

A change always leads to more approvals, never to fewer. A discussion that began as Manual can never become automatic.

## 5. Risks

- **An answer reaches another company before Eric has read it.** It can hold anything a model writes from the question. Eric controls the
  question, so nothing private belongs in it.
- **An answer can contain instructions for the next model.** It is quoted and marked as material, which is a request to the model and not a
  protection. The protection is that an answer cannot change the plan, recipients, command line, launches or approval.
- **The use is more automated than the one described in ADR-012.** That record assumed that approving every launch keeps the use ordinary
  and personal. This assumption is weaker for the automatic mode. The provider pages were not read again in 015A.
- **Launches go faster.** A Council still costs at most two of each provider, and Stop ends the turn that is running.

## 6. The decision of the owner

**Given by Eric on 2026-12-29**, after 015A was built: yes to the question "Allow one approval to cover a whole live Council, answers shared before
you read them?", recorded in its own change (015A.1). The card named the higher account risk and that this is not a provider's permission. The value in
`src/live/council-policy.ts` holds the wording below. Eric raised no objection to points 3 to 5 and has not confirmed them one by one.

The text of 015A that asked for it follows unchanged (historical):

Eric's decision on `execution` in 014C reads "retaining explicit individual approval of every turn". It therefore does not cover the
automatic mode, and Claude has not replaced it by reading the endorsement as a decision. One value, `automatic` in
`src/live/council-policy.ts`, is `null`. While it is, the automatic mode is refused in the browser, at the start and before every launch, and
Manual works as before. The value records these two points together:

1. One approval may cover a whole live Council, instead of one for every turn.
2. Codex, Claude and Grok answers may go to the other two companies as planned **before Eric has read them**, with the higher account risk
   of section 5.

Eric can also change these built-in rules; without an objection they stay:

3. Resume after a Pause goes on under the same approval while it is valid.
4. The approval ends after 72 minutes (42 minutes of work and 30 for pauses).
5. After a restart, an end by time or a change, the rest needs single approvals.

Not needed: more launches. A Council uses two of each provider, as before.

Suggested wording for the value: "Eric, <assignment>, <date>: one approval may cover a whole live Council; answers of each provider may go to
the others as planned before Eric has read them."

**This would be the owner's acceptance of a risk, not a permission by a provider.** If a provider objects, the value goes back to `null`.

## 7. Alternatives not chosen

- **Reading the 014C decision as sufficient:** it says the opposite for every turn.
- **A countdown that sends unless Eric objects:** silence would count as approval.
- **A standing approval for several Councils:** excluded by the assignment.

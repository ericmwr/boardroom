# ADR-011: Personal use of Grok Build through a subscription (D8 for Grok)

- **Status:** **Proposed** in Assignment 013A. Nothing is authorized by this record
- **Date:** 2026-12-27
- **Related:** [ADR-009](ADR-009-live-provider-gate.md), [ADR-010](ADR-010-codex-subscription-use.md),
  [013A record](../milestones/013A-live-grok-ask-record.md)

## The use in question

One owner, one Windows PC, questions written by the owner, each launch confirmed by the owner, the official
unmodified Grok Build program, the owner's own sign-in. No resale, sharing, unattended use, public service, API
key, purchase or plan change.

## What xAI's pages say (read 2026-12-27; this is not legal advice)

| Kind | Finding |
|---|---|
| **Documented capability** | [Headless mode](https://docs.grok.com/build/cli/headless-scripting) is the documented way to call Grok Build from scripts, and it works with the browser sign-in |
| **Supporting sign** | xAI announced on grok.com (May 21, 2026) that SuperGrok and X Premium may be used in OpenCode, a program of another maker. Boardroom is not named |
| **Contract** | The Acceptable Use Policy (effective 2026-08-14) prohibits "Accessing the Services through unauthorized automated or non-human means, whether through a bot, script, or otherwise", getting around limits, and using output to develop models. The Consumer Terms (2026-10-27) do not address scripts |
| **Unresolved** | Whether a personal local program that calls the official command after a human confirmation is "authorized". The documented command suggests so, but **that is an inference**; no page says it |

No clear prohibition of this use was found. A working sign-in would not prove permission.

## Proposed decision

Allow it only while all of these hold: private and personal use, every question confirmed by the owner, the
official program, the owner's own account and existing plan, no way around usage limits, no training of models
with the answers. Stop if xAI's rules or a message from xAI say otherwise. If certainty is wanted first, ask xAI's support in writing.

**Not covered:** giving Grok's answers to other providers in a live Council, and the change to a unified X
Subscription. Both are separate decisions.

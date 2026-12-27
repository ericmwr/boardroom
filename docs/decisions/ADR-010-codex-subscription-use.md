# ADR-010: Personal use of Codex through a ChatGPT subscription (D8 for Codex)

- **Status:** **Accepted** by Eric (recorded in Assignment 012B, 2026-12-27), including the acknowledged uncertainty about
  the terms. Proposed in Assignment 012A
- **Date:** 2026-12-27
- **Related:** [ADR-009](ADR-009-live-provider-gate.md), [012A record](../milestones/012A-live-codex-ask-record.md)

## The use in question

One owner, one Windows PC, questions written by the owner, each launch confirmed by the owner, the official
unmodified Codex program, the owner's own ChatGPT Plus sign-in. No resale, sharing, unattended use, public
service, API key or automatic purchase.

## What OpenAI's pages say (read 2026-12-27; this is not legal advice)

| Kind | Finding |
|---|---|
| **Documented capability** | `codex exec` is the documented way to run Codex from scripts, and it uses the saved sign-in by default. ChatGPT sign-in is a documented method and Plus includes Codex ([non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [authentication](https://learn.chatgpt.com/docs/auth), [plans](https://learn.chatgpt.com/docs/pricing)) |
| **Recommendation** | An API key is recommended for automation such as build servers. That is advice for unattended jobs, not a ban on the subscription |
| **Contract** | The [Terms of Use](https://openai.com/policies/row-terms-of-use/) forbid, among other things, to "automatically or programmatically extract data or Output", to get around limits, to share the account, and to use output to develop competing models |
| **Unresolved** | Whether a local program that displays and stores one confirmed answer is "programmatically extracting Output". No page answers this. OpenAI's own documented scripting command suggests that ordinary use is intended, but **that is an inference** |

No clear prohibition of this use was found. A working sign-in would not prove permission.

## Decision

Allow it only while all of these hold: private and personal use, every question confirmed by the owner, the
official program, the owner's own account, no way around usage limits, no training of models with the answers.
Stop if OpenAI's terms or a message from OpenAI say otherwise.

**Not covered:** giving Codex's answers to other providers in a live Council. That needs its own look at the
terms before such a feature.

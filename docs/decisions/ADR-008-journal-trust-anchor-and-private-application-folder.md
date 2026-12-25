# ADR-008 — Journal trust anchor and private application folder

- **Status:** **Accepted** (owner decisions S4-1 to S4-4, Eric, 2026-12-24, Assignment 009B)
- **Date:** 2026-12-24
- **Source:** [009A record, sections 1 to 4](../milestones/009A-s3-closeout-and-s4-readiness.md); AM-1, AM-2 and AM-4 of the [005B.3F.1 amendments](../milestones/005B.3F.1-proposed-architecture-amendments.md)
- **Related:** [ADR-007](ADR-007-runtime-work-root-and-attempt-isolation.md) (runtime work root; still **Proposed**), [ADR-005](ADR-005-dedicated-provider-homes.md) (provider homes; still **Proposed**)
- **Amends:** contract J of the [005B.3A proposal](../milestones/005B.3A-S3-architecture-proposal.md), section 6.2

> **010A note (2026-12-25).** Eric accepted ADR-007 together with this record,
> and ADR-005 (E-11). Where the text here calls them Proposed, that is history.
> The provider homes now require the private application folder of S4-2 and
> never create it.

## Context

Boardroom proves that it created the runtime work root with a journal in
`%LOCALAPPDATA%\Boardroom\state`. The first form of contract J demanded that
the Windows profile, `AppData` and `Local` be *private*. On a normal PC with
a sandboxing tool they are not: other accounts may read the names there.
Reading names does not allow anyone to forge, replace or plant a journal.

## Decision

| # | Decision |
|---|---|
| S4-1 | From the drive root down to `Local`, every folder needs **integrity**: no link by either detection, G9 (nobody else can delete or replace it) and an accepted owner (A-3A-1). `Local` additionally needs **G10**: nobody else may create entries in it. `Boardroom\`, `state\` and the journal stay **strictly private**. AM-1 and AM-4 are one decision; neither is applied alone |
| S4-2 | `%LOCALAPPDATA%\Boardroom` is created by the existing verified work-root helper, private from its first moment. An existing one is used only when its permissions are exactly the private form whose entries children inherit. Boardroom never repairs or adopts another one |
| S4-3 | The intended runtime location is `C:\BoardroomRuntime`. `--work-root` stays explicit: no default, no environment variable |
| S4-4 | The first release has a [written manual recovery procedure](../readiness/work-root-manual-recovery.md) and no recovery code |

**Not decided here:** S4-5 (creating the real work root) is **not
authorized**.

## Consequences

- An ordinary `mkdir` of `Boardroom\` is forbidden in production code. It
  would inherit foreign read rights and make the folder permanently
  unusable for the journal and the provider homes.
- Three kinds of data stay apart: application data
  (`%LOCALAPPDATA%\Boardroom\state`), provider homes
  (`%LOCALAPPDATA%\Boardroom\providers`) and the runtime work root.
  Conversation history is a fourth, in the application's own `data\` folder.
- If another program later gives itself creation or replacement rights on
  the profile chain, Boardroom refuses again. That is intended.
- Administrators, SYSTEM and programs running as the same user stay trusted;
  a desktop application cannot defend against them.

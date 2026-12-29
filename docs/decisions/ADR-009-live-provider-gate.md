# ADR-009 — Live provider gate and attempt journal

- **Status:** **Accepted** (Eric D-3, Assignment 016C, 2026-12-29, together with the clarifications at the end). Proposed in 011A
- **Date:** 2026-12-26
- **Amended by:** [ADR-014](ADR-014-managed-read-only-investigation.md) and [ADR-016](ADR-016-sending-project-content.md) (016B), for investigations only. The text
  below is unchanged
- **Source:** [011A record](../milestones/011A-live-claude-ask-record.md)
- **Related:** [ADR-005](ADR-005-dedicated-provider-homes.md), [ADR-006](ADR-006-windows-job-object-containment.md), [ADR-007](ADR-007-runtime-work-root-and-attempt-isolation.md), [ADR-008](ADR-008-journal-trust-anchor-and-private-application-folder.md)

## Decision (as proposed in 011A, unchanged)

1. **One gate.** `src/live/` is the only way from the application to a real provider. Every authorization is
   a reviewed constant in the source. Options can only make limits stricter.
2. **Checks happen on request only:** when the human presses "Check readiness", and again for the approved
   launch. Start-up, display and preview are passive.
3. **The human approves exact text.** A live start names the SHA-256 of the text that was shown.
4. **The real adapter always uses attempt isolation** and the Job Object launcher. The harness refuses an
   approved provider without them.
5. **The attempt journal is `state\attempts.jsonl`** beside the work-root journal, under contract J, with its
   own lock. Neither journal is ever repaired or replaced by code.
6. **Provider-managed files** in the dedicated home are recognized by name and never opened (E-9). Unknown
   names block.

## Consequences

- A Claude Code update blocks live mode until its identity is reviewed.
- Authorizing a call is a code change with a pull request. This is deliberate for the first calls and may be
  revisited once they have been accepted.
- Windows behaviour of all of this is unverified.

## Clarifications accepted with this decision (016C, 2026-12-29)

The text above is from 011A, before the first live launch. Two of its statements have been overtaken by later accepted work. They are read as follows.

**Point 3, "The human approves exact text".** The principle stays: nothing is sent to a provider without Eric's prior approval of what may be sent. Its form depends on the kind of
work:

| Work | What Eric approves | Decided in |
|---|---|---|
| Single question | The exact text, by its hash, for one launch | This record; 011B, 012B, 013B |
| Live Council, Manual | The exact stored text of every single turn | [ADR-012](ADR-012-live-council-sharing.md), 014C |
| Live Council, Automatic | One stored scope for one Council: question, order, recipients, rules, limits and time, compared before every turn. Later texts contain earlier answers and cannot be seen beforehand | [ADR-013](ADR-013-one-approval-for-a-live-council.md), 015A.1 |
| Investigation of a project | One stored scope for each investigation. **Not built and not authorized** | [ADR-014](ADR-014-managed-read-only-investigation.md), [ADR-016](ADR-016-sending-project-content.md) |
| Council with project content | Open. A separate future decision of Eric | – |

No form replaces another one, and none can be widened by an answer, a file or a setting.

**Last consequence, "Windows behaviour of all of this is unverified".** This was true on 2026-12-26. Since then:

| Verified on Eric's PC | Evidence |
|---|---|
| Attempt folders, containment and cleanup, offline with a fake provider | [010D](../milestones/010D-attempt-isolation-windows-verification.md), accepted 2026-12-26 |
| Gate, journal and one answer with Claude Code | [first live Claude question](../reviews/M0B-prep/012A-first-live-claude-ask-evidence-record.md) |
| The same path with Codex | [first live Codex question](../reviews/M0B-prep/013A-first-live-codex-ask-evidence-record.md) |
| The same path with Grok, after two attempts without an answer | [Grok through the browser](../reviews/M0B-prep/014C-grok-browser-evidence-record.md) |
| Six turns of a live Council, functionally | [first live Council](../reviews/M0B-prep/015A-first-live-council-evidence-record.md) |

Still not verified: the technical records after that Council, an automatic Council with real providers, and everything that concerns projects. "Never repaired" (point 5) and "unknown names
block" (point 6) are unchanged.

Acceptance changes no value, budget, program version or permission.

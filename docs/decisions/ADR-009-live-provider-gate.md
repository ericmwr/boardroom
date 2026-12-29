# ADR-009 — Live provider gate and attempt journal

- **Status:** **Proposed** (Assignment 011A)
- **Date:** 2026-12-26
- **Amended by:** [ADR-014](ADR-014-managed-read-only-investigation.md) and [ADR-016](ADR-016-sending-project-content.md) (016B), for investigations only. The text
  below is unchanged
- **Source:** [011A record](../milestones/011A-live-claude-ask-record.md)
- **Related:** [ADR-005](ADR-005-dedicated-provider-homes.md), [ADR-006](ADR-006-windows-job-object-containment.md), [ADR-007](ADR-007-runtime-work-root-and-attempt-isolation.md), [ADR-008](ADR-008-journal-trust-anchor-and-private-application-folder.md)

## Decision (proposed)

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

# ADR-016: Sending project content is a separate permission

- **Status:** **Accepted as design direction** (Eric P-1 to P-5; Architect Review 069; recorded in 016B, takes effect with its merge). Proposed in 016A.
  Permits no sending yet: every real use needs the steps below
- **Date:** 2026-12-29
- **Amends, for investigations only:** [ADR-009](ADR-009-live-provider-gate.md) (approval of the exact text), [ADR-012](ADR-012-live-council-sharing.md) and
  [ADR-013](ADR-013-one-approval-for-a-live-council.md) (content of a Council)
- **Confirmed:** Eric's D-2 (016C, 2026-12-29) confirms the separation between the running product and Boardroom's development
- **Clarifies:** [ADR-003](ADR-003-project-independence.md) (section "Boardroom's development and connected projects")

## Context

A provider that reads a file receives it: the text goes to its company. In an investigation nobody knows beforehand which lines it will ask for, so the exact text cannot be
approved in advance.

## Decision

1. Six permissions stay separate: connect, snapshot, investigate, send, share findings, retain
   ([rules](../architecture/project-authority-and-security.md#1-six-permissions)). None implies another.
2. Sending is off by default, given for each project and each company, and only for material that Eric has the right to send.
3. One explicit approval for each investigation names the question, snapshot, recipients, permitted tools, limits and time. It is stored with its hash and compared
   before the start; the Reader compares the sending permission and the limits at each call.
4. Every released text is recorded. Eric sees it during and after the run and can stop at any time.
5. A Council needs the sending permission for all three companies **and** the permission to share findings, because answers quote content.
6. No project text, provider answer, memory entry or tool result can change any permission, recipient or limit.
7. A difference ends the approval; it never leads to a wider one.
8. Project memory is sent only if the approval lists it. An approved entry is not automatically a shared one.

## Owner decisions

| | Eric's decision (016B) | Effect here |
|---|---|---|
| P-1 | Project sharing is authorized individually per project and provider, disabled by default | Points 1, 2 |
| P-2 | Test first with an invented project, then Boardroom itself, followed by PaintFactor after verification | Order of use. The last one is private: all evidence of the [authority document, section 7](../architecture/project-authority-and-security.md#7-evidence-before-private-projects) first |
| P-3 | One explicit approval per investigation, covering an identified snapshot, recipients, permitted operations and limits | Point 3 |
| P-4 | Account privacy settings must be reviewed before introducing private project material | Condition for private material, for each company |
| P-5 | Experimental launches use existing budgets and require separate authorization | No budget change |

**Still needed later, not decided now:** the authorization values for the first real investigation of each provider, and one recorded decision for a Council with project content.
ADR-013's decision covers "this form only", which is a Council without files. Claude does not read P-3 as that decision.

## Boardroom's development and connected projects

ADR-003 forbids Boardroom's development to use another project. P-2 names one as a later use. Both hold, because they concern different things:

| | Allowed |
|---|---|
| **The running product** on Eric's PC reads a project that Eric connected | Yes, after its permissions and evidence |
| **Development:** Claude, the repository, tests, documents, the cloud environment | **No**, unchanged. No code, terms, structure or content of a connected project |
| Reports from a use with a private project | Counts, codes and times only. Eric judges the content himself |

A connected project's name appears only in governance documents, as ADR-003 already allows.

## Consequences

Eric accepts that he sees what was sent only when it is sent. Withdrawal works for the future only.

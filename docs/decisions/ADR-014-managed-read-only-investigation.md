# ADR-014: Providers investigate projects through Boardroom's read-only Reader

- **Status:** **Accepted as design direction** (Architect Review 069; Eric P-3, P-6; recorded in 016B, takes effect with its merge). Proposed in 016A.
  Authorizes no implementation, no launch and no project access
- **Date:** 2026-12-29
- **Related:** [architecture](../architecture/project-investigation.md), [authority and security](../architecture/project-authority-and-security.md),
  [comparison](../milestones/016A-autonomous-project-context.md#2-three-approaches-compared), ADR-007, ADR-009
- **Amends, for investigations only:** the rule that a provider has no tool at all ([ADR-009](ADR-009-live-provider-gate.md) and specification 0.3, rule 3)

## Context

Eric wants providers to investigate a project themselves. They can do so with their own file tools in the project folder, or with tools supplied by Boardroom. On
Windows the providers' own tools have no dependable confinement, the programs act on files in the folder, and an earlier Grok Build version uploaded whole
repositories.

## Decision

1. A provider investigates only through the Reader: read-only tools of Boardroom that answer from one snapshot, for one attempt, within fixed limits.
2. It still starts in an empty attempt folder and never receives a project path. Its own file, command, web and other tools stay off.
3. The provider chooses its steps. Boardroom neither selects sources nor steers the conclusion.
4. Every result is recorded by Boardroom **before** it is released. References are checked for existence and for having been supplied. This is never described as proof
   of correctness.
5. Investigations get their own argument lists and answer rules. Those for ordinary questions stay unchanged and keep rejecting tool use. Existing
   integrations work without any project.
6. A provider takes part only after its own test and its own authorization. Grok is a later phase (P-6).
7. **Connection:** a local connection inside the Boardroom process is tried first: `127.0.0.1`, random port, separate from the browser interface, random secret for one
   attempt, checks of `Host` and `Origin`. A small helper process that only forwards calls is the alternative if a provider cannot use it.

## Accepted, and still to be proved

| Accepted as design | Needs proof before it may be relied on | By |
|---|---|---|
| Only the Reader is available | Claude: own tools off while the Reader works, on the subscription | X1 |
| Local connection first | Claude, Codex and Grok connect to it from the empty folder | X1, X3, X4 |
| One server approved in advance | Codex does this without a window and with the shell off | X3 |
| Same rules for all | Grok uses tools on the subscription in reasonable time and stores or uploads nothing beyond the results | X4 |
| Better answers than without a project | Quality on an invented project | X2 |
| No reading outside | Only shown for the tools that are offered. **Not** an operating-system barrier and never described as one | – |

If a proof fails, that provider does not investigate. It keeps ordinary questions. No other approach replaces it without a new decision.

## Consequences

Same data and rules for all providers; complete record; little dependence on provider features. Cost: Boardroom must build good search tools, and answers may be weaker
than with native tools.

## Rejected

Native reading for all (confinement, Grok's history). A mixture (loses the complete record). Boardroom choosing files (not autonomous).

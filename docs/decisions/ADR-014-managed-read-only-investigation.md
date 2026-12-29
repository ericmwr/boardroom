# ADR-014: Providers investigate projects through Boardroom's read-only Reader

- **Status:** Proposed (016A). Not approved; authorizes no implementation and no launch
- **Date:** 2026-12-29
- **Related:** [architecture](../architecture/project-investigation.md), [comparison](../milestones/016A-autonomous-project-context.md#2-three-approaches-compared), ADR-007, ADR-009

## Context

Eric wants providers to investigate a project themselves. They can do so with their own file tools in the project folder, or with tools supplied by Boardroom. On Windows the providers' own tools have no dependable confinement, the programs act on files in the folder, and an earlier Grok Build version uploaded whole repositories.

## Proposed decision

1. A provider investigates only through the Reader: read-only tools of Boardroom that answer from one snapshot, for one attempt, within fixed limits.
2. It still starts in an empty attempt folder and never receives a project path. Its own file, command, web and other tools stay off.
3. The provider chooses its steps. Boardroom neither selects sources nor steers the conclusion.
4. Every call is recorded by Boardroom. References are checked for existence and for having been read. This is never described as proof of correctness.
5. Investigations get their own argument lists and answer rules. Those for normal questions stay unchanged and keep rejecting tool use.
6. A provider takes part only after its own test and its own authorization.

## Consequences

Same data and rules for all providers; complete record; little dependence on provider features. Cost: Boardroom must build good search tools, and answers may be weaker than with native tools. Specification v0.4 is needed first.

## Rejected

Native reading for all (confinement, Grok's history). A mixture (loses the complete record). Boardroom choosing files (not autonomous).

# ADR-003 — Project independence

- **Status:** Accepted
- **Date:** 2026-12-18
- **Source:** Decision 003, Assignment 000.3
- **Clarified by:** [ADR-016](ADR-016-sending-project-content.md) (016B): a project that Eric connects to the running product is its data, never part of
  Boardroom's development. **Confirmed by Eric as D-2 (016C, 2026-12-29):** PaintFactor may eventually be connected by Eric to his local Boardroom; Boardroom's
  development, repository content, tests and cloud assignments remain independent of PaintFactor. The text below is unchanged

## Context

Boardroom is an independent project. Specification v0.2's acceptance
exercise used a PaintScope scenario (baseboard linear feet and
production rates), which belongs to another of Eric's projects
(PaintFactor) and conflicts with the project-isolation rule.

## Decision

- Remove the PaintScope acceptance example from the master
  specification.
- Replace it with a neutral reasoning scenario that tests independent
  analysis, mathematical accuracy, identification of missing
  information, peer critique and synthesis, preserving the original
  testing objectives.
- Do not introduce business logic, terminology, architecture,
  schemas, agents, instructions or dependencies from PaintFactor or
  any other project.

## Consequences

- Boardroom-v0.3.md uses a food-bank packing scenario (see "Example
  acceptance exercise"). It keeps the original objectives: a checkable
  calculation, the distinction between consuming a supplied quantity
  and deriving it, a missing-input warning, and critique that
  references real earlier claims.
- v0.2's rule "Never run from a PaintFactor checkout" is generalized
  in v0.3 to "never run from a checkout of any other project". The
  protection is unchanged; the project-specific name is removed.
- The name PaintFactor appears only in governance documents (CLAUDE.md,
  this ADR) as an explicit exclusion, and in the preserved v0.2 file.

## Alternatives considered

- **Keep the PaintScope example.** Rejected: conflicts with project
  isolation.
- **Drop the acceptance example entirely.** Rejected: the example
  gives reviewers a concrete check of reasoning quality.
- **Purely abstract arithmetic prompt.** Rejected: would not test the
  "consume versus derive" judgment or missing-input handling.

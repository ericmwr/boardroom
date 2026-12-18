# ADR-004 — Specification version management

- **Status:** Accepted
- **Date:** 2026-12-18
- **Source:** Decision 004, Assignment 000.3

## Context

Boardroom-v0.2.md is the only specification and is labelled "Proposed
revision 0.2". Decisions 001–003 change parts of it. Reviewers need to
see what changed and why, and historical intent must stay readable.

## Decision

- Boardroom-v0.2.md is preserved unchanged as a historical document.
- Boardroom-v0.3.md incorporates the approved decisions and is marked
  "Status: Pending baseline review".
- v0.3 becomes the approved baseline when Eric accepts and merges it.
- Future revisions follow the same pattern: a new file
  `Boardroom-vX.Y.md` at the repository root, a change summary inside
  it, and no edits to earlier versions.
- Changes to architectural requirements that are not driven by an
  approved decision must be identified and explained, never made
  silently.

## Consequences

- The repository root holds every specification version; the current
  approved version is recorded in PROJECT_STATUS.md.
- Reviewers can diff versions directly.
- The Project Operating Instructions (held outside the repository)
  still name v0.2 as the master specification and must be updated by
  Eric after v0.3 is merged.

## Alternatives considered

- **Edit v0.2 in place and rely on git history.** Rejected: the
  decision requires an unchanged historical file, and git history is
  harder for non-engineers to review.
- **Move specifications into `docs/specs/`.** Deferred: v0.2 already
  lives at the root and moving it would alter the historical
  document's path; can be revisited by a later ADR.

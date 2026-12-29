# ADR-001 — GitHub workflow and merge authority

- **Status:** Accepted
- **Date:** 2026-12-18
- **Source:** Decision 001, Assignment 000.3
- **Amended by:** [ADR-019](ADR-019-merge-on-confirmation.md) (2026-12-29): Claude may carry out a merge after Eric's confirmation of the reviewed revision.
  The text below is unchanged

## Context

Boardroom development happens in Claude cloud project threads whose
containers are temporary. Specification v0.2 assumed a dedicated
Windows project folder and told Claude not to publish, push or merge.
Assignment 000.2 confirmed that the private GitHub repository
`ericmwr/boardroom` is reachable from the cloud environment and
flagged the conflict between v0.2 and a GitHub-based workflow.

## Decision

GitHub is the authoritative source of truth.

Within an explicitly approved assignment, Claude may:
- create feature branches;
- create and modify the files the assignment authorizes;
- commit changes;
- push assignment branches;
- open pull requests;
- update existing assignment pull requests.

Claude may not:
- push directly to `main`;
- merge pull requests;
- force push;
- delete protected branches;
- change repository permissions;
- modify repository security settings;
- publish releases without authorization.

Eric retains final merge authority.

## Consequences

- Work survives container loss once pushed; every change is
  reviewable as a pull request (Grok G2 reviews diffs).
- Nothing reaches `main` without Eric's merge.
- Specification v0.3 replaces v0.2's "do not push" wording with this
  workflow (C2 prompt and review sequence).
- If the execution environment imposes a branch prefix, the
  assignment's preferred branch name may not be usable; the actual
  name is recorded in the pull request.
- Repository settings (e.g. branch protection on `main`) are not
  enforced by this ADR; they remain Eric's to configure.

## Alternatives considered

- **Windows folder as source of truth, no pushes (v0.2).** Rejected:
  cloud threads cannot reach the folder, and work would be lost when
  containers are reclaimed.
- **Claude merges after review approval.** Rejected: Eric keeps final
  authority over what enters `main`.
- **Direct commits to `main`.** Rejected: removes the review step.

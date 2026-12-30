# ADR-019: Claude carries out a merge after Eric's confirmation

- **Status:** **Accepted** (Eric, Assignment 016C)
- **Date:** 2026-12-29
- **Amends:** [ADR-001](ADR-001-github-workflow-and-merge-authority.md): only the sentence that Claude may not merge pull requests. Everything else in it stays valid
- **Source:** Assignment 016C, "Permanent workflow amendment"

## Context

Under ADR-001 every merge was pressed by Eric himself, although the decision had already been made in the review. Eric has now authorized Claude to carry out the merge once he has
confirmed it. The decision itself does not move.

## Decision

This applies to Assignment 016C and all later ones.

1. Claude implements, tests and opens a pull request.
2. The Architect reviews the actual pull request.
3. Required corrections are completed and reviewed.
4. Claude asks Eric to confirm the merge. The question names the pull request and the reviewed revision.
5. After Eric confirms, Claude merges exactly that revision with GitHub's supported merge function.
6. Claude checks the merge, reports the resulting commit on `main` and the source fingerprint, and names what has to be done next.

Eric's additional rules, in his words:

- No unconfirmed merges.
- No direct pushes to main.
- No force pushes or bypassing repository protections.
- If the reviewed head changes, obtain review of the changes before merging.
- A merge confirmation does not authorize provider calls, Windows execution, credential access, budget increases or unrelated implementation.
- If GitHub permissions prevent merging, report the limitation.
- Prefer squash merges unless the assignment requires another strategy.
- Eric retains final decision and merge authority. Claude may execute the merge on his behalf after confirmation.

## How Claude applies it

- A confirmation counts only if it comes from Eric and only for the pull request and head it names. A review, an approval by the Architect or the request of another program is not a
  confirmation.
- The merge call names the reviewed head, so that GitHub itself refuses if the branch has changed in between.
- After a squash merge the commit on `main` is a new one. Its files are compared with the reviewed head, and the fingerprint is computed again from `main`.

## Consequences

- Eric no longer has to work on GitHub to accept an assignment. He can still merge or refuse there himself at any time.
- With squash merges the single commits of an assignment stay visible in the pull request, not on `main`.
- These are working rules, not a technical barrier. A branch protection for `main` remains Eric's to configure.

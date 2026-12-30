# Architectural decision records

| ADR | Title | Status | Date |
|---|---|---|---|
| [ADR-001](ADR-001-github-workflow-and-merge-authority.md) | GitHub workflow and merge authority | Accepted; merging after Eric's confirmation: ADR-019 | 2026-12-18 |
| [ADR-002](ADR-002-cloud-development-and-windows-verification.md) | Cloud development and Windows verification | Accepted | 2026-12-18 |
| [ADR-003](ADR-003-project-independence.md) | Project independence | Accepted | 2026-12-18 |
| [ADR-004](ADR-004-specification-version-management.md) | Specification version management | Accepted | 2026-12-18 |
| [ADR-005](ADR-005-dedicated-provider-homes.md) | Dedicated provider homes | Accepted (E-11, 010A, 2026-12-25); working-directory parts superseded by ADR-007 | 2026-12-19 |
| [ADR-006](ADR-006-windows-job-object-containment.md) | Windows process containment with a per-attempt Job Object launcher | Accepted; native acceptance recorded in 004A.5 | 2026-12-18 |
| [ADR-007](ADR-007-runtime-work-root-and-attempt-isolation.md) | Runtime work root and per-attempt working-directory isolation | Accepted with ADR-008 (010A, 2026-12-25; includes E-5, E-6 and AM-5); steps S1 to S3 accepted, S4 implemented, S5 is 010B | 2026-12-19 |
| [ADR-008](ADR-008-journal-trust-anchor-and-private-application-folder.md) | Journal trust anchor and private application folder | Accepted (owner decisions S4-1 to S4-4, 009B) | 2026-12-24 |
| [ADR-009](ADR-009-live-provider-gate.md) | Live provider gate and attempt journal | Accepted (016C, D-3, with clarifications); proposed in 011A | 2026-12-26 |
| [ADR-010](ADR-010-codex-subscription-use.md) | Personal use of Codex through a ChatGPT subscription (D8 for Codex) | Accepted (012B; proposed in 012A) | 2026-12-27 |
| [ADR-011](ADR-011-grok-subscription-use.md) | Personal use of Grok Build through a subscription (D8 for Grok) | Accepted (013B; proposed in 013A) | 2026-12-28 |
| [ADR-012](ADR-012-live-council-sharing.md) | Giving answers of one provider to another in a live Council | Accepted (014C); its approval of every turn amended by ADR-013 for the automatic mode | 2026-12-28 |
| [ADR-013](ADR-013-one-approval-for-a-live-council.md) | One approval for a whole live Council | Accepted (015A.1; proposed in 015A) | 2026-12-29 |
| [ADR-014](ADR-014-managed-read-only-investigation.md) | Providers investigate projects through Boardroom's read-only Reader | Accepted as design direction (016B); proof by provider open | 2026-12-29 |
| [ADR-015](ADR-015-project-snapshots.md) | Unchangeable project snapshots | Accepted as design direction (016B, refinements 016C, D-6); built in 016C, Windows proof (X0) open | 2026-12-29 |
| [ADR-016](ADR-016-sending-project-content.md) | Sending project content is a separate permission | Accepted as design direction (016B, P-1 to P-5); each real use separately authorized | 2026-12-29 |
| [ADR-017](ADR-017-github-access-and-credentials.md) | Only Boardroom talks to GitHub, read-only | Accepted as design direction (016B, P-7); protected storage open | 2026-12-29 |
| [ADR-018](ADR-018-project-memory.md) | Persistent project memory, approved by the owner | Accepted (016C, D-3, with M-1 to M-4); not built | 2026-12-29 |
| [ADR-019](ADR-019-merge-on-confirmation.md) | Claude carries out a merge after Eric's confirmation | Accepted (016C) | 2026-12-29 |

"Accepted as design direction" (ADR-014 to ADR-017) means that Eric and the Architect approved how it shall be built. It is not proof that a
provider or Windows behaves as needed; each record lists what is still to be proved. ADR-014 was built for Claude in 016D-1 (switched off; proof X1 open). Eric merged 016B on 2026-12-29 (`e477f3c`).

"Accepted" means the Product Owner and Architect made the decision
(Assignment 000.3). The records themselves enter the repository when
Eric merges the 000.3 pull request. Superseded decisions are kept and
marked "Superseded by ADR-NNN"; they are never deleted.

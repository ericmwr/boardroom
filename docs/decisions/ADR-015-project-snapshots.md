# ADR-015: Investigations use unchangeable project snapshots

- **Status:** Proposed (016A). Not approved; authorizes no access to any project
- **Date:** 2026-12-29
- **Related:** [architecture, sections 4 and 5](../architecture/project-investigation.md#4-snapshots)

## Proposed decision

1. An investigation reads one snapshot, identified by the SHA-256 of its content list, capture rules and origin. A discussion never changes its snapshot; all its providers use the same one.
2. Snapshots are stored in their own database below Boardroom's private folder, never as a folder of files.
3. Capture only reads. It starts no program, follows no link of any kind, leaves out hard links and cloud-only files, and checks each opened file.
4. Fixed exclusions for credentials cannot be switched off. Repository content can only make the scope smaller.
5. Everything left out is counted and shown to Eric and to the provider.
6. Eric refreshes and deletes. Deletion removes local content; it cannot recall what was sent.
7. A branch or tag is resolved to a full commit number before anything is fetched.

## Consequences

Answers can be checked later and compared fairly. Cost: disk space, a copy of private code on the PC, and capture must be proven on Windows before use.

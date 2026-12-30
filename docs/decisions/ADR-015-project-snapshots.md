# ADR-015: Investigations use unchangeable project snapshots

- **Status:** **Accepted as design direction** (Architect Review 069; Eric P-7, P-8; recorded in 016B, takes effect with its merge). Proposed in 016A.
  Refinements of 016B accepted by Eric as D-6 (016C). Built in 016C with simulated Windows parts; the Windows proof (X0) is open. Authorizes no access to any project
- **Date:** 2026-12-29
- **Related:** [architecture, sections 4 and 5](../architecture/project-investigation.md#4-snapshots), ADR-005, ADR-008

## Decision

1. An investigation reads one snapshot, identified by the SHA-256 of its content list, capture rules and origin. A discussion never changes its snapshot; all its
   providers use the same one.
2. Snapshots are stored in dedicated private storage below Boardroom's private folder, in databases, never as a folder of files.
3. Capture only reads. It starts no program, follows no link of any kind, leaves out hard links and cloud-only files, and checks each opened file.
4. Fixed exclusions cannot be switched off: credentials, `.git`, databases, Boardroom's own data. Repository content can only make the scope smaller.
5. Everything left out is counted and shown to Eric and to the provider.
6. Eric refreshes and deletes. Snapshots stay until he deletes them; after 30 days without use he is reminded (P-8). Deletion removes local content; it cannot recall
   what was sent.
7. A branch or tag is resolved to a full commit number before anything is fetched.

**Made more precise in 016B; accepted by Eric on 2026-12-29 (D-6: separate project storage folders and mandatory exclusion of source-project databases):**

- **One folder for each project** with two database files: `projects\<project number>\snapshots.sqlite` and `memory.sqlite`. The Reader opens only the files of its own
  project, so another project cannot be reached by a mistake in a query. Deleting a project removes files instead of rows. Memory survives the deletion of
  snapshots.
- **Databases are always left out**, not only by default as in 016A. Boardroom's own folder contains conversations in `data\`, and Boardroom is the second test project.
- `projects` becomes a known entry of the private folder (`APP_ENTRIES`). This must be merged before the folder is created, because the present
  provider-home check refuses unknown entries.

## Accepted, and still to be proved

| Accepted as design | Needs proof | By |
|---|---|---|
| No link is ever followed | Behaviour with links, junctions, hard links, cloud-only, locked and changing files on Windows | X0 |
| Private storage | The new folder inherits the verified permissions; checked on the PC | X0 |
| Fast enough | Time for 1,000 and 20,000 files on the PC | X0 |
| Content is gone after deletion | File removed. Traces on the drive and in backups remain possible and are stated | X0, stated limit |

A program of the same Windows user could exchange a file between check and reading. The check of the opened file reduces this; it is not a complete protection.

## Consequences

Answers can be checked later and compared fairly. Cost: disk space, a copy of private code on the PC, and capture must be proven on Windows before use.

## Notes from the implementation (016C, 2026-12-29)

- "It starts no program" (point 3) means: no program, hook or tool of a project, and no Git. To see links and online-only files before touching them, Boardroom keeps one Windows PowerShell
  process with a fixed script open while a folder is looked at. It lists names and attributes, opens no file and changes nothing.
- `projects\` and `projects.jsonl` are the new entries of the private folder. The second one records what Boardroom created there, like the record of the provider homes.
- `memory.sqlite` does not exist yet. It comes with memory 1.
- 016C.1 (Review 071): the attributes are asked again directly before each use. A short gap before the opening stays, because Node cannot open a file without following or downloading. Closing it needs a
  native reader, which is a separate decision ([016C.1, section 2](../milestones/016C.1-review-071-corrections.md#what-remains-open-a-short-gap)).
- Architect Review 072 (2026-12-30): this gap is accepted for the current phase. Projects are fully local folders outside cloud synchronization services; the native reader is considered again before
  cloud-backed projects are supported.

# Project investigation: proposed architecture

**Status: accepted as design direction** (Architect Review 069, recorded in [016B](../milestones/016B-specification-v0.4-record.md); proposed in
[016A](../milestones/016A-autonomous-project-context.md)); the Claude part is built in [016D-1](../milestones/016D-1-claude-investigation-record.md) and switched off; its proof with the real program (X1) is open. Where this text and [specification 0.4](../../Boardroom-v0.4.md) or
the [authority and security model](project-authority-and-security.md) differ, those two are valid. Changed in 016B: six permissions instead of three, one storage folder
for each project, databases always left out, ledger entry before each release, evidence states, project memory. Decisions: [ADR-014](../decisions/ADR-014-managed-read-only-investigation.md) to [ADR-018](../decisions/ADR-018-project-memory.md). Numbers marked (H) are starting values to be set by experiment.

## 1. Overview

```mermaid
flowchart LR
  subgraph PC[Eric's PC]
    F[Project folder<br/>only read] -->|capture| B
    subgraph B[Boardroom process]
      C[Capture and filters] --> S[(Snapshot database)]
      S --> R[Reader<br/>read-only tools]
      R --> L[(Evidence ledger)]
      T[GitHub fetcher<br/>holds the token]
    end
    P[Provider program<br/>empty folder, own home,<br/>Job Object] <-->|tool calls, one-time secret| R
  end
  G[GitHub] -->|fixed addresses, read requests only| T --> C
  P <-->|question, tool results, answer| X[Provider company]
```

| Part | Does | Never does |
|---|---|---|
| Capture | Copies allowed files from a folder or a GitHub revision into a snapshot | Runs Git, project code, builds or installers; writes to the source |
| Snapshot store | Holds unchangeable snapshots and a search index | Puts project files into a folder on disk |
| Reader | Answers tool calls from exactly one snapshot for exactly one attempt | Touches the file system or the network |
| Evidence ledger | Records each call, what was returned and to whom | Accepts entries from a provider |
| GitHub fetcher | Gets files and history before a run | Runs during an investigation; writes to GitHub |
| Provider program | Decides what to look at and answers | Receives a project path, a token or a copy of the project |

The code would be a new module beside `src/live/`, connected only in `src/server/main.ts`, so that `src/app/` keeps its rule of using neither files nor connections (M1-44).

## 2. One investigation, step by step

1. Eric writes a question in a channel with a project. Boardroom shows the approval: question, snapshot, companies, limits.
2. After approval the usual checks run (program identity, home, budget, isolation). New: snapshot present and unchanged, company allowed for this project.
3. Boardroom opens the Reader for this attempt and creates a random secret, valid for this attempt only. The provider gets it through one named environment variable, never on the command line.
4. The provider starts in its empty folder. Boardroom checks its first output where available: exactly the Reader's tools and nothing else, otherwise it stops.
5. The provider searches and reads. Boardroom records and shows each step.
6. At a limit the Reader answers "Limit reached. Answer now with what you have, and name what is missing." At the time limit the program is stopped as today.
7. The answer is accepted only if the investigation's answer rules hold (section 3.3). References are checked, then it appears.
8. The secret becomes invalid, the attempt is closed and cleaned up as today. No retry.

**Connection.** Preferred (*hypothesis*, X1): a second listener inside Boardroom on `127.0.0.1` with a random port, own secret, checks of `Host` and `Origin`, and no route shared with the browser interface. It needs no additional process and keeps all limits in one place. Alternative: a small Node.js helper started by the provider inside the same Job Object, which only forwards calls. Another program running as the same Windows user could read the secret from the provider's environment; it could also read the project itself, so this adds little exposure. The protocol part is small enough to write without a library, but must match the protocol versions the three programs actually speak.

## 3. Tools, evidence and answer rules

### 3.1 Tools

| Tool | Gives | Phase |
|---|---|---|
| `project_overview` | Sources, snapshot, file counts, main folders, documents found, what is excluded | 2 |
| `find_files` | Paths by name or pattern | 2 |
| `search_text` | Matches with path, line and a little context | 2 |
| `read_lines` | A numbered part of a file and its total length | 2 |
| `report_gap` | Records what is missing or uncertain; returns nothing new | 2 |
| `find_references` | Places that name or import something. A **text match**, not a compiler's analysis, and labelled so | 3 |
| `list_history`, `read_commit` | Commits for a path or word; message and changed lines | 4 |
| `compare` | Difference between two versions held in the snapshot | 4 |
| `find_discussions`, `read_discussion` | Issues, pull requests, reviews, comments | 4 |

All are read-only, have strict parameters and return at most 16 KB (below Grok's 20,000 bytes) with a way to get the next page. Paths are names in the snapshot, not Windows paths: `..`, drive letters and network names simply match nothing. Search accepts plain text; if patterns are added later they need an engine or limits that cannot be blocked by a hostile pattern.

**First limits for one run (H):** 40 calls, 400 KB of project text, 16 KB for each result, 10 or 15 minutes. They are fixed in code, shown in the approval, and no text can raise them.

### 3.2 Status of a source

Every result carries a label that Boardroom sets by fixed rules, never the provider:

| Label | Rule |
|---|---|
| Current | File in the snapshot |
| Proposed | Open pull request; decision record whose status line says Proposed |
| Historical | Commit, merged pull request, closed issue |
| Not adopted | Pull request closed without merge |
| Superseded | Decision record or document whose status line says so |
| Unresolved | Open issue, unresolved review comment |
| Not determined | Everything else, for example a document without a status line |

A document labelled "current" may still be wrong. The instructions therefore ask the provider to say when documents and code disagree and to prefer the code for the question "what does it do now".

### 3.3 References and answer rules

- Form: `[bakery-planner:src/pricing/discount.ts#L40-L58]`, `[commit 3f2a91c]`, `[PR 42]`.
- Boardroom checks: does it exist in this snapshot, and was it given to **this** provider in **this** run? Shown as three separate facts: exists, supplied, quotation exact ([evidence model](project-authority-and-security.md#3-evidence-model)). A source known only from another provider's answer is shown as *taken over from …*.
- An answer with wrong references is shown with a clear warning, not repaired and not repeated automatically.
- The answer is kept only if: it is complete; the approved model rule holds as today; only the Reader's tools were offered and used; the calls that the provider reports match the ledger; containment and cleanup succeeded. These are **new rules for each provider**. The present ones for normal questions stay as they are and keep rejecting any tool use.

### 3.4 What is stored

For each call: attempt, number, time, tool, parameters, source, range, content hash, size and, for refused calls, a fixed reason. Together with the snapshot this shows exactly what project text was released. Quoted lines are kept with the answer. Provider reasoning is not stored. Deleting a snapshot removes the ability to reconstruct uncited text; the ledger then says "content deleted".

## 4. Snapshots

**Identity.** The snapshot number is the SHA-256 of an ordered list (source, path, size, content hash of each file), the version of the capture rules, the exclusion list and the origin. The same content under the same rules gives the same number. Two providers in one discussion always get the same number.

**Origin recorded.** Local: name chosen by Eric, time, "includes uncommitted changes: possibly". GitHub: repository, requested branch or tag, the full commit it pointed to, time. The local path stays on the PC, is never given to a provider and never appears in reports.

**Creation from a folder**

1. Eric chooses the folder. Boardroom refuses drive roots, the user profile itself, Windows folders, network folders, its own folders and provider homes.
2. It checks the path from the drive down, then walks folder by folder. A link, junction or other special entry is never followed, only listed as left out. Files with a second name elsewhere (hard links) are left out, because their content may belong to another place. Cloud-only files (for example OneDrive) are left out instead of being downloaded.
3. Each file is opened, checked to be the same plain file that was listed, read up to its limit and checked again. If it changed meanwhile: one new try, then "changed during capture". Such a file is left out.
4. Filters are applied (section 5). The result is a preview; Eric confirms before it becomes usable.

The files are read one after another, so a folder that is being edited can give a mixed state. Boardroom compares times at the end and warns; only a GitHub commit is certain to be one consistent state.

**Uncommitted changes.** Phase 2 copies the files as they are, so uncommitted work is included. The screen says this plainly and Eric must accept it. The choice "committed state only" needs reading Git's own files. It comes later through a reader of our own or GitHub, because running Git in an unknown repository can start programs named in its settings.

**Changes during a discussion** have no effect. The browser says "the folder has changed since snapshot S-12" when this is checked on request or at the next question. *Refresh* creates a new snapshot; old answers keep their old one. A running discussion never switches.

**Incremental update.** Same path, size and time are only a hint; the content is hashed again unless Eric chooses a quick refresh. Unchanged content is stored once and shared between snapshots.

**Large projects.** Copying is local; the provider still sees only what it asks for. Above the limits Boardroom asks Eric to select subfolders. It never cuts silently: everything left out is counted and named by reason, and the provider is told.

**Several repositories.** A project has one or more sources, each with a short name. A project snapshot is the ordered list of its source snapshots, for example `web` and `api`.

**Storage and deletion.** Own folder for each project with own database files, separate from conversations and other projects, with file contents, lists and index. Nothing runs or opens from it. It is protected by the private Boardroom folder but not separately encrypted. Delete works for a snapshot or a whole project, removes contents no other snapshot uses, and lists answers that keep quoted lines, with the choice to delete those too. A snapshot in use cannot be deleted. The space is really released only after the database is compacted; copies already sent to a company are not affected by deletion.

## 5. What is left out

| Rule | Examples | Can Eric include it? |
|---|---|---|
| Always out | `.git`, key and certificate files, `.env` and variants (`.env.example` allowed), known credential files, databases, Boardroom's own data | No |
| Out by default | `node_modules`, build output, caches, lock files, archives, pictures, other binary files, files above 1 MB, names in `.gitignore` | Yes, with preview |
| Suspicious content | Private keys, known token forms, password-like assignments, long random values | The line is replaced by "[line withheld: possible secret]" and listed. Eric can only leave the whole file out |

The same content check runs again when the Reader releases text, and also on commits, issues and comments. **No filter finds every secret.** The preview, a project without real credentials, and the limits reduce the risk; they do not remove it.

A repository may only make its own scope smaller (its `.gitignore`), never larger. A project-specific instruction text is typed by Eric in Boardroom (later phase); instruction files found in the repository are ordinary, untrusted content.

## 6. GitHub and history

### 6.1 Access

| Way | Use | Assessment |
|---|---|---|
| No sign-in | Public repositories | 60 requests an hour: files yes, history no |
| **Fine-grained token, read-only** | Selected repositories of one owner, with an expiry date | **Recommended first.** Permissions: contents, issues, pull requests, discussions, metadata, all read. One token for each owner |
| GitHub App with device sign-in | Same, with short-lived access | Better in the long run, more to build and register; later |
| Existing sign-in of `git` or `gh`, classic token | – | Rejected: reads other programs' credentials or has far too much access |

The token is entered once in Boardroom, checked for read-only permissions as far as GitHub reports them, and kept in Windows' protected storage (Q-5). It is never in a database, log, report, command line, provider environment or provider home, and is never shown again. This separates it from the provider's *normal* reach. Because provider programs run as the same Windows user, a compromised program could still ask Windows for it; only a separate user account would prevent that. Without file and shell tools the provider has no intended way to do so.

Only the fetcher uses the network, only to `api.github.com` and GitHub's download address, only for connected repositories, only read requests, with no redirect to other hosts and with size and count limits.

### 6.2 Revisions

A branch or tag is resolved to its full commit number once; everything is then fetched by that number. The snapshot stores both. Tags can be moved, so a later refresh that finds another commit says so. Files come as an archive of that commit and are unpacked in memory entry by entry with the rules of section 4 (no links, no `..`). Submodules and large-file pointers are listed as missing. A deleted or rewritten branch does not affect an existing snapshot.

### 6.3 History

Fetched **before** the run and frozen in the snapshot with its time, because issues and comments change:

| | First extent (H) | How |
|---|---|---|
| Commits with changed lines | Last 500 of the branch | One request each |
| Pull requests with reviews and comments | All open, last 200 closed | Several requests each |
| Issues and comments | All open, last 200 closed | One or two each |
| Discussions, resolved review comments, line history | On choice | GitHub's second interface (GraphQL) |

This is roughly 2,000 requests, within 5,000 an hour with a token. Refreshing asks only for changes. The overview always states the covered period, so "no commit found" never means "never happened".

If a provider needs older history it reports a gap. Eric can extend the extent and ask again. Fetching on request during a run would be more convenient and is possible for unchangeable commits of the same repository, but it would let the provider cause network traffic; it is left for a later decision.

**Pending pull request.** Base and proposed commit are both part of the snapshot, so the provider can compare them and look at the surrounding code. **Local history** is not read in the first phases; connecting the GitHub repository beside the folder provides it.

**Why did it change?** Boardroom links commit, pull request, issue and decision record through numbers named in them. A reason is stated as fact only when a source says it; otherwise the answer must call it an inference.

**Previous Boardroom decisions.** Eric may later attach selected answers of the same channel as a source. Never automatically: a live Council shares no history today (ADR-012), and nothing may cross channels.

## 7. Threats and protections

"Boardroom" means enforced by our code; "provider" means the provider's program must obey a setting.

| # | Threat | Protection | Enforced by | What remains |
|---|---|---|---|---|
| T1 | Project files are changed | Source opened only for reading; provider never gets the path; no write tool | Boardroom | A provider program that ignores its settings could act as Eric's user. Reviewed versions, tools off, start-up check |
| T2 | Commands, project code, builds or installs run | No such tool; empty folder, so no project hooks; Boardroom starts neither Git nor project code | Boardroom + provider | As T1 |
| T3 | Secrets reach a provider | Files never copied; content check twice; preview | Boardroom | Unknown forms of secrets |
| T4 | Reading outside the project | Reader has no file access; paths are only names in the snapshot | Boardroom | Provider's own file tools must really be off (checked in its output, X1, X3, X4) |
| T5 | Links, junctions, hard links, `..` | Never followed; checked from the drive down; identity checked on the opened file | Boardroom | Needs Windows proof (X0) |
| T6 | Instructions hidden in files, issues, comments | All project text marked as data; tools can only read; limits, recipients and scope are outside the reach of any text | Boardroom for the limits, provider for behaviour | The **answer** can still be influenced. Shown sources, several providers and Eric's judgment help; prevention is not possible |
| T7 | Hidden text makes a provider send data elsewhere | No web tool, no other server; links in answers are not clickable and pictures are not loaded (as today) | Boardroom + provider | Transfer to the provider's own company is by design |
| T8 | Provider uploads more than it was given | Nothing else is in its folder; test with markers | Boardroom | Grok: section 1 of the [capabilities](../research/016A-provider-capabilities.md) |
| T9 | GitHub token leaks | Separate storage; only the fetcher uses it | Boardroom | Same Windows user |
| T10 | A text widens scope, budget or approval | Approval is stored before the run, compared before the start and by the Reader at each call; the Reader has no tool to change anything | Boardroom | None known |
| T11 | One provider's answer carries hidden instructions or code to another in a Council | Quoted as data (as today); all companies must be allowed; same limits | Boardroom | As T6 |
| T12 | Someone else uses the Reader | This PC only, random port, secret for one attempt, origin check, closed afterwards | Boardroom | Other programs of the same Windows user |
| T13 | Endless searching or high use | Limits on calls, text and time; one launch; no retry | Boardroom | Use inside a run is only known afterwards |
| T14 | Damaged or hostile files (huge, strange coding, archive bombs) | Size limits, text only, no parser of documents, archive limits | Boardroom | – |
| T15 | Provider update adds tools or changes defaults | Program approved by SHA-256; unknown tool stops the run | Boardroom | Server-side changes |

A read-only copy alone is **not** confinement: it stops changes, but neither reading elsewhere nor sending. The design rests on three things together: no tool except the Reader, a Reader that can only answer from one snapshot, and a separate permission for sending.

### Permissions

016A had three. Specification 0.4 has six: connect, snapshot, investigate, send, share findings, retain. None implies another. Rules, checks and what happens
when one changes during a run: [authority and security](project-authority-and-security.md).

## 8. Effect on existing decisions

| Existing | Reused unchanged | Must be changed openly or verified |
|---|---|---|
| Specification v0.3 | Isolation, billing and human control | "MCP server" and "shared files" are excluded for now; default turn time. **New version [v0.4](../../Boardroom-v0.4.md)**, pending |
| ADR-005 homes | Separate homes, exact file names, no credentials read | New folder `projects\` needs an `APP_ENTRIES` change. New files of the programs need review. Grok's server entry changes its template: the existing home refuses, so a migration is needed |
| ADR-006 launcher | Fully | The Job Object controls processes, **not** file or network access; never describe it as such |
| ADR-007 empty attempt folder | Fully. This is the main reason for approach B | – |
| ADR-009 gate, attempt journal | One launch, identity checks, no retry, recovery | "The human approves the exact text": for tool results replaced by an approved scope and a full record. The journal stays; ledger in the database. After a crash the ledger is closed as interrupted and nothing is continued |
| ADR-010, ADR-011 | Models, no payment fallback | Each needs a decision that investigations are covered |
| ADR-012 Council | Order, recipients, quoting | Answers now contain project code: all three companies must be allowed. "No files" changes for investigations |
| ADR-013 one approval | Rules for its end | Approval text must include snapshot, companies, limits and the Reader's version. Times: 42 to about 80 minutes, 72 to about 110. Its owner decision covers only the present form: a new decision is needed |
| Launch budget | 13 for each provider, counted as today | Additional limits for steps and text |
| Adapters | One code path, exact arguments | A second fixed argument list and answer format for each provider. Claude: replace `--safe-mode`. Codex: approval for this server only. Grok: a narrow exception from today's refusal of all tool servers |
| `billing-guard.ts`, `child-env.ts` | All present refusals | Exactly one additional variable (the secret), and exact exceptions for the investigation list only |
| Database | Migrations 1 to 7 untouched | New migration for projects, channel link, permissions, investigations, ledger and references. Snapshots in their own file |
| Browser | Sign-in, content rules, safe text display | New screens; code view as plain text; large lists |
| Parallel answers (015B) | – | Reader and ledger are built for one attempt each, so they could run side by side. Not used until decided |

A channel without a project works exactly as today.

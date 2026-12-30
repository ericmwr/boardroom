# 016B: Implementation roadmap for projects and memory

**Plan.** Order accepted by Eric (D-4, 2026-12-29); 016C is accepted ([record](016C-local-snapshots-record.md)), 016D-1 merged and switched off ([record](016D-1-claude-investigation-record.md)), nothing later. For [specification 0.4](../../Boardroom-v0.4.md). Each phase is its own assignment and needs its own approval, review and merge. Evidence points G-1 to G-11:
[authority and security, section 7](../architecture/project-authority-and-security.md#7-evidence-before-private-projects). Requirement by requirement:
[acceptance matrix](016B-requirements-and-acceptance-matrix.md).

## 1. Recommended order

```mermaid
flowchart LR
  C[016C Snapshots<br/>offline] --> D1[016D-1 Claude<br/>connection test]
  D1 --> D2[016D-2 Claude<br/>first useful version]
  D2 --> M1[Memory 1<br/>Eric's entries]
  M1 --> E[016E Codex]
  E --> F1[016F-1 GitHub<br/>public files]
  F1 --> F2[016F-2 Private<br/>and history]
  F2 --> M2[Memory 2<br/>suggestions, conflicts]
  M2 --> G[016G Grok]
  G --> H[016H Council]
```

The **smallest useful version is the end of 016D-2**: one folder, one snapshot, Claude, one question, checked references.

### Changes to the sequence in the assignment, and why

| # | Recommendation | Reason |
|---|---|---|
| R-1 | Split 016D: first a connection test (one launch, a second only if the first way fails), then the screens and rules | The whole feature depends on an unproven point: Claude's own tools off, the Reader on, with the subscription. Learn this before building screens for it |
| R-2 | Keep 016C small: capture, storage, preview, search by Eric. No tool connection, no provider | It needs no launch and is useful whatever provider test fails. Its search functions are the ones the Reader uses later |
| R-3 | Memory in two parts, the first directly after 016D | Eric's own decisions and instructions make answers better, cost no launch and need no provider change. Suggestions need more: evidence from several sources and a tested answer form |
| R-4 | Split 016F: public files first, private repositories and history second | The first half needs no token. The second depends on an unsolved question (protected storage) that should not hold up the rest |
| R-5 | Keep Codex before GitHub, but allow a swap | Codex needs at most 2 launches and gives a second opinion. If "why was this changed?" matters more to Eric, 016F-1 and 016F-2 can come first; nothing in them needs Codex |
| R-6 | Keep Grok late and the Council last | The Council needs all three. **If Grok fails its test, 016H is blocked.** There is no Council of two unless Eric decides on a different form |

**Alternative considered:** the connection test before 016C, with a tiny built-in example instead of a snapshot. It would answer the riskiest question about one phase earlier but needs a throw-away
Reader. Recommended only if the Architect wants the go or no-go answer before any investment in snapshots.

## 2. Launches: the existing budget is not enough for normal use

Reported from the PC by Eric on 2026-12-30, after both Councils (updated in 016D-1). P-5: experiments use the existing budget.

| | Claude | Codex | Grok |
|---|---:|---:|---:|
| Left of 13 | 7 | 8 | 5 |
| X1 (016D-1): 1. X2 (016D-2): 3 | −4 | | |
| Check of the new Claude Code for Sonnet 5.6 (Eric, 2026-12-30) | −1 | | |
| X3 (016E) | | −2 | |
| X4 (016G) | | | −3 |
| First Council with investigation (016H) | −2 | −2 | −2 |
| **Left for all ordinary use** | **0** | **4** | **0** |

So all experiments fit, but **nothing would be left to actually use the feature with Claude or Grok**, nor to repeat a failed test. No change is made or requested here. Eric should decide on
further launches after 016D-2, when the use of one investigation is known. The exact numbers are known now. A second launch for X1, only with its own reason, is not in the table and would leave Claude one short for 016H.

## 3. Phases

### 016C: Local snapshot foundation

| | |
|---|---|
| **Result** | Eric connects a folder, sees what would be copied, makes a snapshot, searches and reads it in Boardroom, refreshes and deletes it. Nothing leaves the PC |
| **Acceptance** | Source unchanged; no special entry followed; mandatory exclusions hold; everything left out is counted; same content gives the same number; interrupted capture is never usable; one project cannot read another; channels without a project unchanged |
| **Simulated tests** | Invented project with links, hard links, changing files, strange names, secrets, large and binary files; crash at each step; damaged database; deletion repeated after a crash; full existing suites |
| **Windows** | **X0**, offline, one command in its own test folder: links, junctions, hard links, cloud-only, locked, changing files, long names, permissions of the new folder, time for 1,000 and 20,000 files, deletion |
| **Live experiments** | None |
| **Depends on** | 0.4 approved |
| **Owner decisions** | None beyond the assignment and the authorization of the Windows run |
| **Database** | Conversation database: migration 8 (projects, sources, channel connection, permission history). New: `snapshots.sqlite` form 1 |
| **Rollback** | Copy of the conversation database before migration 8; the older version refuses an upgraded database. The project folder can be deleted completely; no source is touched |

### 016D-1: Claude, connection test

| | |
|---|---|
| **Result** | A yes or no: does Claude work with only the Reader, on the subscription, and does its report match the ledger? |
| **Acceptance** | Tool list holds exactly the Reader's tools; every reported call is in the ledger; secret useless afterwards; home and attempt folder checked; ordinary Ask unchanged |
| **Simulated tests** | Simulated Claude that calls tools, adds a foreign tool, calls after the end, sends wrong secrets, races calls, ends early; answer rules for investigations beside unchanged ordinary rules |
| **Windows** | Simulated program with the real launcher and the local connection first; then X1 |
| **Live experiments** | **X1:** 1 launch, 1 more only with the helper process if the first cannot connect. Invented project. Marker test in the home (G-6) |
| **Depends on** | 016C; decision on Claude's model (Q-8: the approved model has left the subscription list) |
| **Owner decisions** | Launches of X1; the reviewed value that permits this one test; marker search |
| **Database** | Migration 9: investigations, ledger, limits, frozen facts of the approval |
| **Rollback** | Reviewed value back to "off". Ordinary questions never depended on it |

### 016D-2: Claude, first useful version

| | |
|---|---|
| **Result** | Question → approval → live steps → answer with checked references |
| **Acceptance** | [Specification, section 13](../../Boardroom-v0.4.md#13-order-of-work): references, 8 of 10 questions, missing fact named, nothing injected, nothing outside, source unchanged. Withdrawal and Stop at every moment |
| **Simulated tests** | Permission table of the authority model, row by row; limits; evidence states; damaged findings list; two tabs, refresh and restart during a run; browser tests |
| **Windows** | Stop and withdrawal with a simulated program (G-7); position and permissions of the conversation database (G-2) |
| **Live experiments** | **X2:** 3 launches on the invented project. The 10 prepared questions do not fit one by one into 3 launches, so each launch carries three or four of them. Single questions are therefore judged only roughly. Then Boardroom's own folder with separately authorized launches |
| **Depends on** | X1 passed |
| **Owner decisions** | Launches; sending Boardroom's project to Anthropic; after acceptance: private project (G-1 to G-10); further launches |
| **Database** | Migration 10: references, findings, project mark on answers, permission to use them as context |
| **Rollback** | Switch off investigations; answers stay readable; copy of the database before the migration |

### Memory 1: Eric's own entries

| | |
|---|---|
| **Result** | Eric writes, approves, replaces, archives, deletes and exports entries. Investigations can use the listed ones |
| **Acceptance** | Only approved wording is sent; frozen version; revisions and replacement chains complete; no access from another project; deletion leaves no text; ordinary questions never receive memory |
| **Simulated tests** | All permitted and forbidden state changes; edited after approval; replacement in a circle; secrets in an entry; restore after damage; export |
| **Windows** | Folder permissions, copy before update, export location |
| **Live experiments** | None required. A comparison with and without memory is useful if launches exist |
| **Depends on** | 016D-2; ADR-018 accepted |
| **Owner decisions** | M-1 to M-4 of ADR-018; memory sending for each company |
| **Database** | `memory.sqlite` form 1; migration 11: memory version named in the approval |
| **Rollback** | Export and copy first. Without the function, entries stay readable |

### 016E: Codex

| | |
|---|---|
| **Result** | Codex can investigate the same snapshot; comparison of two providers |
| **Acceptance** | As 016D-1 and 016D-2 for Codex; shell stays off; only this one server approved in advance; same snapshot number and rules |
| **Simulated tests** | Simulated Codex with tool calls, refused approval, foreign tool, missing server; comparison screen |
| **Windows** | Local connection, stop, home check |
| **Live experiments** | **X3:** 2 launches, marker test |
| **Depends on** | 016D-2 |
| **Owner decisions** | Launches; permission for OpenAI; privacy settings before private material |
| **Database** | Probably one small migration (permitted provider), like migrations 4 and 5 |
| **Rollback** | Codex's value back to "off" |
| **Stop if** | It works only with a wider approval than this one server |

### 016F-1: GitHub, public files

| | |
|---|---|
| **Result** | A public repository at one exact commit as a source; several sources in one project |
| **Acceptance** | Only fixed addresses and read requests; no token; archive limits; no link or path escape; short names in every reference |
| **Simulated tests** | Simulated GitHub: redirects, limits reached, huge or hostile archives, moved tag, deleted branch, submodules |
| **Windows** | One download of Boardroom's own public repository, no provider |
| **Live experiments** | None required |
| **Depends on** | 016C. Independent of 016E |
| **Owner decisions** | Network requests to GitHub |
| **Database** | Snapshot form 2 (commit, origin); migration for repository sources |
| **Rollback** | Remove the source; delete its snapshots |

### 016F-2: Private repositories and history

| | |
|---|---|
| **Result** | Commits, differences, issues, pull requests and reviews; private repositories with a protected token |
| **Acceptance** | Token in no file, log, database, report or provider environment; write access and missing end date refused; covered period always stated; status labels by rule; a reason is a fact only with a source |
| **Simulated tests** | Marker token searched in every output; ended and withdrawn token; edited and deleted comments; closed and open pull requests; injected instructions in comments |
| **Windows** | Protected storage with an invented secret first; then Eric's token |
| **Live experiments** | At most 2 history questions with an already accepted provider |
| **Depends on** | 016F-1; answer to the protected storage question |
| **Owner decisions** | Form of the storage; creation of the token by Eric; repositories |
| **Database** | Snapshot form 3 (history); migration: reference to the token, end date, last check |
| **Rollback** | Token deleted in Boardroom and withdrawn on GitHub; history snapshots deleted |

### Memory 2: suggestions and conflicts

| | |
|---|---|
| **Result** | Providers suggest; Eric decides one at a time; conflicts stay visible; "the sources of this entry have changed" |
| **Acceptance** | Nothing proposed is ever sent; no bulk approval; origin permanently visible; both sides of a conflict kept; injected text cannot approve itself |
| **Simulated tests** | Suggestions that claim to be approved; repeated rejected suggestion; same suggestion by three providers; conflict of each kind |
| **Windows** | Regression only |
| **Live experiments** | None required; observed in ordinary, authorized use |
| **Depends on** | Memory 1, 016D-2; history conflicts need 016F-2 |
| **Owner decisions** | None new |
| **Database** | Memory form 2 (suggestions, conflicts) |
| **Rollback** | Copy first; suggestions can be dropped without loss of approved entries |

### 016G: Grok

| | |
|---|---|
| **Result** | A decision whether Grok can investigate |
| **Acceptance** | As for the others, plus: finishes within 15 minutes, no result stored in full in its home beyond what was accepted, no sign of an upload |
| **Simulated tests** | Simulated Grok with tools, slow steps, foreign tools; settings migration forwards and backwards |
| **Windows** | Change of Grok's settings and home with a tested way back; network volume observed |
| **Live experiments** | **X4:** 3 launches, invented project only |
| **Depends on** | 016D-2; a reviewed way to change Grok's settings (its home refuses a changed template) |
| **Owner decisions** | Launches; acceptance of the remaining upload risk; xAI permission for each project |
| **Database** | One small migration (permitted provider) |
| **Rollback** | Old settings and home restored; ordinary Grok questions and today's Council must work again. **This is the only phase that touches a working integration** |
| **Stop if** | Any sign of an upload, foreign tools, or too slow |

### 016H: Council with investigation

| | |
|---|---|
| **Result** | Section 7.4 of the specification |
| **Acceptance** | Same snapshot and memory for all; independent first turns; withdrawal at each turn; today's Council unchanged; synthesis keeps disagreements; suggestion of a Council conclusion |
| **Simulated tests** | All six turns with tools; every row of the change table in every turn; ended approval; restart |
| **Windows** | Simulated Council with the real launcher; times |
| **Live experiments** | One Council: 2 launches for each provider |
| **Depends on** | 016D-2, 016E, 016G, memory 1 |
| **Owner decisions** | A recorded decision for one approval with project content (ADR-016); permission A5 in all directions; launches |
| **Database** | Migration: facts of the project in the Council approval, smaller limits for each turn |
| **Rollback** | Its value back to "off"; Councils without a project unaffected |

## 4. Rules for every phase

- Migrations 1 to 7 are never edited. The numbers above are expected and are given in the order of merging. Every migration adds, is tested on copies of earlier
  forms, and is preceded by a copy of the database.
- A phase may end in "do not continue". Later phases do not start by themselves.
- Everything new is switched off when delivered. Switching on is a separate, reviewed change after Eric's decision.
- Tests, screenshots and documents use the invented bakery project only.
- Order of real projects: invented → Boardroom → private one (P-2), for each provider again.
- Parallel turns are not part of this plan.

## 5. Recommended scope for Assignment 016C

**Objective.** Make, show, search, refresh and delete a snapshot of one local folder, safely and completely offline.

| In | Out |
|---|---|
| Project with exactly one folder source; one project for each channel | GitHub, several sources (the form already allows them) |
| Folder check, preview, exclusions, secret screening, confirmation | Eric's permission to send (A4), provider approvals |
| Snapshot storage, own folder for each project, number, refresh, 30-day reminder, deletion | Sharing content between projects, encryption |
| Search and reading functions with limits, used by Eric's viewer | Connection for providers, secrets, ledger |
| Screens: dashboard in small form, source, preview, snapshot status, viewer | Memory, evidence states, comparison |
| `projects` as known entry of the private folder, merged before the folder is created | Any change of provider homes, templates, launcher, helper or journal |
| Offline Windows program X0 for one run by Eric, with sanitized report | Any run on a real project |

**Likely places.** New `src/projects/` (capture, screening, store, search); migration 8 in `src/app/schema.ts`; commands and views in `src/server/`; screens in `web/src/`; `APP_ENTRIES` in
`src/readiness/home-init.ts`; tests in `test/projects/`; `tools/project-check/` for X0. `src/app/` still uses no files. No new dependency.

**Order inside.** (1) Rules and store with simulated files, (2) capture with the existing link and opened-file checks, (3) browser, (4) X0. Parts 1 and 2 can be reviewed first if the change gets too large.

**Acceptance.** The 016C row above, all requirements marked 016C in the matrix, all existing suites unchanged, source identical before and after in every test.

**Questions the assignment should settle**

| # | Question | Recommendation |
|---|---|---|
| C-Q1 | How Eric names the folder | Type or paste the path. A browser cannot give a full path, and a Windows dialog would need another program |
| C-Q2 | First limits | 20,000 files, 300 MB of text, 1 MB for each file (H); above them choose a subfolder |
| C-Q3 | X0 makes links and junctions in its own test folder on the PC | Allow it only in a new folder of its own with the safe removal rules learned in S3; Eric authorizes the run for one fingerprint |
| C-Q4 | Move the conversation database to the private folder already in 016C? | No, in 016D-2. 016C stores only project name and folder path there. State this in the preview |
| C-Q5 | First real folder after X0 | None in 016C. The invented project only |

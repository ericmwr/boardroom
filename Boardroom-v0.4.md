# Boardroom | Product specification
Revision 0.4 • December 29, 2026 • Eric Mowrer

**Status: Pending baseline review.** This revision becomes the approved baseline when Eric accepts and merges it (ADR-004). It then supersedes
revision 0.3, which stays unchanged in `Boardroom-v0.3.md`. **Merging it approves requirements. It builds nothing, connects no project, creates no
credential and starts no provider.** Section 17 lists every requirement of 0.3 that is amended or superseded.

**How to read it.** Each part is marked:

| Mark | Meaning |
|---|---|
| **[Built]** | In the application today. The current state is in PROJECT_STATUS.md |
| **[Approved]** | Requirement approved by Eric (P-1 to P-9), not built |
| **[To prove]** | Depends on a capability that no real run has shown yet. The experiment is named (X0 to X5) |
| (H) | A starting value, to be set by experiment |

Requirement numbers such as SNP-3 are used in the [acceptance matrix](docs/milestones/016B-requirements-and-acceptance-matrix.md).

## 1. What Boardroom is

Boardroom is a private, local application for one person. Eric opens a channel on his Windows PC, asks a question, and reads how Codex, Claude and
Grok answer it, alone or as a Council that criticizes and combines the answers. It uses his own subscriptions through the official programs of the
three companies. It needs no enterprise plan, no API key and no cloud service of its own.

**New in this revision:** a channel can be connected to a **project**. Eric asks in ordinary words ("Does the code still follow this decision?",
"Why was this changed?") and each provider investigates the project by itself. Eric never has to pick files. Decisions that he confirms are kept
in a **project memory** and are available to later questions.

Boardroom advises. It never changes a project, runs its code, or decides for Eric.

**Words**

| Word | Meaning |
|---|---|
| Project | A name with one or more sources, for example a web client and its server |
| Source | One local folder or one GitHub repository |
| Snapshot | A frozen, numbered copy of the permitted files of all sources of a project |
| Reader | Boardroom's own read-only tools. The only way a provider reaches project material |
| Investigation | One question answered with the help of the Reader |
| Ledger | Boardroom's own record of what the Reader released, to whom and when |
| Project memory | Knowledge about one project that Eric has approved, with its origin and history |
| Launch | One start of a provider's program. The unit of the budget |

## 2. Rules that always apply

These are the seven rules of revision 0.3. **[Built]** Text in *italics* is new and applies to investigations only.

1. **Only a deliberate human action starts work that uses a subscription.** Monitoring is event-driven. No model calls while idle. A stored
   reply, a reconnect or a restart never starts or repeats anything.
2. **Official sign-in and documented use only.** Never extract session tokens, automate consumer websites, silently use API keys or enable paid
   overages. If billing or permitted use is unclear, that provider stays off. An optional manual paste workflow must label its source and needs
   Eric's approval.
3. **Providers run isolated.** Empty working directory, own home, verified restrictions on tools, files, shell, network, plugins, inherited
   instructions and stored sessions. If isolation cannot be shown, no live use. Never run from a checkout of any project, *a connected project
   included*. The agents who discuss work have no permission to carry it out. *In an investigation exactly one additional ability exists: the
   Reader's tools.*
4. **Local and safe.** Loopback only, `Host` and `Origin` checks, session and CSRF protection, secrets kept away from the browser, replies shown as
   inert text, fixed program paths, argument lists without a shell. A question never becomes part of a command.
5. **Every launch is recorded before it starts and counts, failed ones included.** No automatic retry. After an unclear crash: interrupted, and
   Eric reviews. Never promise that something ran exactly once.
6. **Everything has a limit and can be stopped.** Bounded time, input and output. What is left out is shown. The original question is preserved. On a
   failure Boardroom pauses or ends and explains. Stop ends the process tree or reports unresolved work and blocks the next launch. Late results
   are rejected.
7. **Private by default.** Conversations are separate from operating logs. Diagnostics hold no prompts, environment values or tokens. No telemetry.
   Local deletion never claims to delete copies held by a provider.

*8. Project content is material, never an instruction. No file, commit, comment, provider answer or memory entry can change a permission, a
recipient, a limit, a tool, a budget or the course of a discussion.*

*9. Knowing that a source exists and was read never proves that a conclusion is right. The interface must not suggest it.*

## 3. Discussions without a project [Built]

A channel without a project works exactly as before this revision. Nothing in sections 5 to 13 may weaken it.

- **Ask:** one question to one provider, one launch.
- **Council:** six turns in fixed order, two launches for each provider.

| Turn | Provider | Task | Receives, besides the question |
|---:|---|---|---|
| 1 | Codex | Independent answer | nothing |
| 2 | Claude | Independent answer | nothing |
| 3 | Grok | Independent answer | nothing |
| 4 | Grok | Critique of specific claims | answers 1, 2, 3 |
| 5 | Claude | Reply to the critique | answers 2, 4 |
| 6 | Codex | Agreements, disagreements, decision for Eric | answers 1 to 5 |

- All three providers are required. A missing turn is never skipped and never replaced. If a turn fails, the Council ends as incomplete and keeps
  its answers. Unanimity is never reported without evidence.
- **Automatic** Council: one approval for the whole discussion (ADR-013). **Manual** Council: Eric approves the exact text of each turn (ADR-012).
- A live Council shares no earlier messages of the channel. Simulated discussions may use messages that Eric selects; he sees a preview of
  exactly what is shared.
- **Pause** prevents the next launch. **Stop** ends active work and discards late output. A new message from Eric during a run pauses further turns.
- **Limits today:** Claude and Codex 120 seconds, Grok 300 seconds; a live Council 42 minutes of work, its automatic approval ends after 72 minutes;
  one active run in the whole application; 13 launches over all time for each provider.
- **History:** channels are strictly separate. Deleting a channel is local and needs confirmation.
- **Not included:** open discussion with speakers chosen by the agents (M5, after the first release).

### Example exercise without a project

Eric asks, "A food bank's delivery record lists 1,260 cans. Each box holds 48 cans, and volunteers pack 9 boxes per volunteer-hour. How many boxes are
needed, and how many volunteer-hours will packing take? A volunteer proposes re-estimating the can count from the delivery's total weight. Should we
allow it? What if the can count is missing?"

Expected: 27 boxes (26 full, one with 12 cans) and 3 volunteer-hours, with any rounding stated (26.25 boxes, about 2.9 hours); a clear difference between
using the recorded count and estimating it from weight (a labelled cross-check at most); a request for a missing count instead of an invented one. In a
Council also: independent first answers, a critique of real claims, a reply to it, and a summary that separates agreement, disagreement and Eric's decision.

## 4. Structure

| Part | Responsibility | State |
|---|---|---|
| Browser application | Channels, conversation, questions, approvals, progress, evidence, memory | [Built]; project areas [Approved] |
| Coordinator | Order, frozen inputs, deadlines, budgets, stopping, recovery | [Built] |
| Provider adapters | Check readiness, start one official program, validate its output | [Built] |
| Conversation database | Channels, messages, runs, attempts, approvals, events; later projects, permissions, ledger | [Built]; project parts [Approved] |
| Capture and snapshot store | Copies permitted files; holds unchangeable snapshots | [Approved], Windows behaviour [To prove, X0] |
| Reader | Answers tool calls from one snapshot for one attempt | [Approved], use by each provider [To prove, X1, X3, X4] |
| GitHub fetcher | Gets files and history before a run; the only holder of a GitHub token | [Approved] |
| Memory store | Approved knowledge, suggestions, revisions, conflicts | [Approved] |

One TypeScript repository, Node.js server, built-in SQLite, React in the browser, server-sent events. No cloud database, no search index based on a
model, no additional model, and no new runtime dependency is required. The engine keeps its rule of using neither files nor connections; the new parts
stand beside it. Details: [project investigation](docs/architecture/project-investigation.md).

## 5. Project-connected channels and sources [Approved]

- **PRJ-1** A project has a name, its own identity and one or more sources. It can be connected to several channels. Conversations are never shared
  between them.
- **PRJ-2** A channel can be connected to a project and disconnected again. One investigation uses exactly one project. *First version: one project
  for each channel.*
- **PRJ-3** Sources are explicitly chosen by Eric: a local folder, or a public or private GitHub repository. Boardroom never searches for projects.
- **PRJ-4** Several related repositories form one project. Each source has a short name, for example `web` and `api`, and every reference shows it.
- **PRJ-5** The local path of a source stays on the PC. It is never given to a provider and never appears in a report.
- **PRJ-6** Not accepted as a source: a whole drive, the user profile itself, Windows and program folders, network folders, Boardroom's own folders and
  database locations, provider homes.
- **PRJ-7** Connecting a source permits Boardroom to look at it, and nothing more (section 9).

## 6. Snapshots [Approved]

- **SNP-1** An investigation reads exactly one snapshot. A snapshot never changes. Its number is calculated from its content, its origin and the rules used
  to make it, so the same content under the same rules has the same number.
- **SNP-2** Capture only reads. It starts no program, Git and project code included, and never writes to a source.
- **SNP-3** Capture never follows a link, junction or other special entry. It leaves out files with a second name elsewhere (hard links) and files that
  exist only online. It checks the path from the drive down and checks each opened file again. **[To prove, X0]**
- **SNP-4** Credentials, keys, `.git`, databases and Boardroom's own data are always left out. Eric cannot switch this off. Generated files, packages,
  binary and very large files are left out by default. Lines that look like secrets are withheld. No screening finds every secret, and Boardroom says so.
- **SNP-5** Before a snapshot can be used, Eric sees what it would contain, what was left out and why, and any suspicious lines, and confirms it.
- **SNP-6** Nothing is shortened silently. Everything left out is counted by reason, for Eric and for the provider.
- **SNP-7** Each project has its own private storage, separate from other projects and from conversations. No project file is written to disk as a file.
- **SNP-8** *Refresh* creates a new snapshot. A running investigation or Council never changes its snapshot. Older answers keep theirs, and Boardroom
  shows when a newer one exists or when a check found the folder changed. There is no background watching.
- **SNP-9** An interrupted or failed capture never becomes usable. Its remains are recognized at the next start and removed as incomplete.
- **SNP-10** Snapshots stay until Eric deletes them. After 30 days without use Boardroom reminds him. It never deletes by itself.
- **SNP-11** Deleting removes the content from Boardroom's storage. Boardroom names what else keeps parts of it: answers with quotations, memory entries,
  exports, Eric's own backups and the companies that received it. A snapshot in use cannot be deleted.
- **SNP-12** Every block of content is checked against its stored hash when it is read. A difference ends the investigation.
- **SNP-13** A local folder can be captured in a mixed state while it is being edited, and it includes uncommitted work. Boardroom says so. A GitHub source is
  always one exact commit.

## 7. Autonomous investigation [Approved]

### 7.1 The Reader

- **RDR-1** The provider decides what to look at, in as many steps as its limits allow. Boardroom neither picks sources nor steers the conclusion.
- **RDR-2** The provider reaches project material only through the Reader. It starts in an empty folder as today, receives no project path, and its own
  file, command, web and other tools stay off. **[To prove for each provider: X1, X3, X4]**
- **RDR-3** The Reader offers read-only tools. First version: overview, find files, search text, read lines, report a gap. Later: find references, history,
  compare versions, issues and pull requests, project memory.
- **RDR-4** The Reader answers for one attempt, one provider and one snapshot. It has no access to files, network, other projects or conversations.
- **RDR-5** Access needs a random secret that is valid for one attempt only and ends with it. The Reader shares no address, route or sign-in with the browser.
- **RDR-6** A result is recorded in the ledger **before** it is released. If it cannot be recorded, it is not released.
- **RDR-7** Boardroom checks which tools the program reports. If any tool other than the Reader's is offered or used, the answer is not accepted.
- **RDR-8** Investigations have their own fixed argument lists and answer rules. Those for ordinary questions stay as they are and keep refusing any
  tool use. The calls reported by the provider must match the ledger.
- **RDR-9** Claude, Codex and Grok each take part only after their own experiment and their own authorization. All three stay usable for ordinary
  questions, whatever the result.

### 7.2 Limits and stopping

- **BUD-1** An individual investigation is one launch. A Council with investigation is at most six. Both count against the existing budget of 13 for each provider.
- **BUD-2** Each investigation also has limits for steps, released project text, size of one result and time. They are shown in the approval, fixed in code, and
  no text can raise them. Start values (H): 40 steps, 400 KB, 16 KB for each result, 10 minutes for Claude and Codex, 15 for Grok.
- **BUD-3** At the limit for steps or text the Reader says so and asks for an answer with what is known and what is missing. At the time limit the program ends.
- **BUD-4** Stop first closes the Reader, then ends the program. A partial answer is not accepted. No automatic retry, no continuation after a restart.
- **BUD-5** No paid service, API key, credit or replacement provider is ever used to complete an investigation.
- **BUD-6** Experiments with real providers use the existing budget and need Eric's authorization each time (P-5).

### 7.3 Individual Ask with investigation

1. Eric writes a question in a channel with a project and chooses one provider.
2. Boardroom shows one approval: question, provider and company, snapshot, memory version, permitted tools, limits, launches left.
3. Eric approves once. Boardroom checks everything again, records the attempt and starts the provider.
4. Eric sees each step while it happens and can stop.
5. The answer is accepted only if all checks pass. It appears with its references.
6. Eric can ask further (a new investigation), open the evidence, or note something for the project memory.

- **WFL-1** One explicit approval for each investigation, bound to exactly these facts. A difference before the start ends the approval.
- **WFL-2** An answer that used project material is marked with its project. It can be shared as context only inside its channel and only with providers that are
  permitted to receive this project and other providers' findings (section 9).

### 7.4 Council with investigation

Order, speakers and the rule "all three or incomplete" stay as in section 3.

| Turn | Investigates? |
|---|---|
| 1 to 3, independent answers | Yes, each on its own. No provider sees another one's steps |
| 4 Grok's critique, 5 Claude's reply | May check sources, with smaller limits |
| 6 Codex's synthesis | No tools. It works from the answers and their checked references |

- **WFL-3** All turns use the same snapshot, the same memory version and the same rules.
- **WFL-4** All three companies must be permitted to receive this project, and all three findings may be shared. If one is missing, no Council with investigation
  starts. There is no Council of two and no automatic substitute.
- **WFL-5** One approval may cover the whole Council, as in ADR-013, with the additional facts of WFL-1. Manual stays available. Eric's decision of ADR-013 covers
  only Councils without a project; this use needs its own recorded decision before it is switched on.
- **WFL-6** The turns run one after the other. Running turns 1 to 3 at the same time is not part of this revision.

## 8. Evidence [Approved]

### 8.1 What Boardroom distinguishes

Three questions are answered separately and never merged into one "verified" sign.

| Question | Possible answers | Decided by |
|---|---|---|
| **Is the source there?** | *exists* in this snapshot; *not found*; *left out* (with reason); *outside the covered period* | Boardroom |
| **Did this provider get it?** | *found* (its name appeared in a result); *supplied* (this text was released to this provider in this run); *taken over* from another provider's answer; *neither* | Boardroom, from the ledger |
| **Is the quotation exact?** | *exact*; *different*; *not checkable* (withheld line, deleted content) | Boardroom, by comparison |

| Kind of statement | Meaning | Decided by |
|---|---|---|
| Statement with reference | The provider names a source for it | Provider names it, Boardroom checks the source |
| Inference | The provider says that it concludes this | Provider |
| Unsupported | No reference and not marked as an inference, or no named source exists | Boardroom, for structured findings only |
| Conflict | Two sources say different things | Provider reports it; Boardroom reports conflicts of status or changed content; Eric judges |
| Gap | Evidence is missing, left out or not accessible | Provider reports it; Boardroom adds what was left out |

- **EVD-1** Every state above is shown in words, and the interface says who decided it: Boardroom or the provider.
- **EVD-2** Quotations are compared character by character with the snapshot, after equal treatment of line endings only.
- **EVD-3** A reference names source, file and lines, commit, issue, pull request, review, decision record or memory entry. Selecting it opens the stored
  material in Boardroom at that place. A link to GitHub is separate, is built by Boardroom from the connected repository, and is never taken from an answer.
- **EVD-4** Every source carries a status set by fixed rules: current, proposed, historical, not adopted, superseded, unresolved or not determined.
- **EVD-5** Wrong references are shown as wrong. An answer is never repaired and never repeated automatically.
- **EVD-6** A conflict between sources is preserved and shown with both sides. Boardroom never chooses a winner.
- **EVD-7** Next to every checked reference list stands: "Boardroom checks that a source exists and was read. It does not check whether the conclusion is right."
- **EVD-8** Eric can see everything that was released to each provider, not only what an answer quotes, as long as the snapshot exists. After deletion the
  ledger keeps place, size and hash and says "content deleted".

Boardroom cannot recognize every unsupported sentence in free text. The provider is asked for a list of findings in a fixed form beside its answer. If the
list is missing or damaged, the answer is shown as "without structured findings" and no sentence is called supported.

### 8.2 History

- **HIS-1** Commits, changed lines, issues, pull requests, reviews and comments come from GitHub before a run and are frozen with their time.
- **HIS-2** The covered period and number are always stated. "Nothing found" never means "never happened".
- **HIS-3** A branch or tag is turned into a full commit number once. Both are stored. A moved tag is reported at the next refresh.
- **HIS-4** Closed proposals, replaced decisions and old commits are labelled and never presented as the present state.
- **HIS-5** A reason ("why was this changed?") is stated as a fact only when a source gives it. Otherwise it is an inference.
- **HIS-6** For an open pull request both versions belong to the snapshot, so that they can be compared.
- **HIS-7** Local Git history is not read. Connecting the GitHub repository beside the folder provides it.

## 9. Permissions [Approved]

Six permissions. **None contains or implies another.** Full rules: [authority and security](docs/architecture/project-authority-and-security.md).

| # | Permission | Given for | How | Default |
|---|---|---|---|---|
| A1 | **Connect** a source | one source | once | off |
| A2 | **Snapshot** | one snapshot | confirmation of its preview | none |
| A3 | **Investigate** | one question, one snapshot, named providers, tools and limits | each time | none |
| A4 | **Send** project material to a company | one project and one company; memory separately | standing, can be withdrawn | off |
| A5 | **Share findings** of one provider with another | one project; receiving company named | standing, can be withdrawn; a Council names it again in its approval | off |
| A6 | **Retain** knowledge | one memory entry in one exact wording | each time | none |

- **PRM-1** Every permission is recorded with time and wording. Changes are added, never overwritten.
- **PRM-2** An investigation needs A2, A3 and A4 at the same time. A1 is needed only to make a new snapshot. A Council also needs A4 and A5 for all three.
- **PRM-3** A4 is compared before the launch and again at **every** Reader call.
- **PRM-4** Withdrawing A4 during an investigation closes the Reader at once, ends the program and discards the answer. What was already sent cannot be recalled.
- **PRM-5** Withdrawing A5 prevents the next turn that would need it. The Council ends as incomplete.
- **PRM-6** Withdrawing A1 prevents new snapshots. Existing snapshots stay until deleted, and a running investigation is not affected.
- **PRM-7** A changed permission never leads to a wider or an automatic approval.
- **PRM-8** Permissions given for projects do not replace the launch budget, the approved program versions or the decisions of ADR-012 and ADR-013.
- **PRM-9** Private material is used only after the evidence of section 11 exists, for each provider separately.

## 10. Project memory [Approved, design in ADR-018, Proposed]

Project memory is Eric's knowledge about a project, not a provider's. Providers keep no memory of their own; stored sessions stay forbidden.

- **MEM-1** Kinds of entries: purpose and terms; principle; decision with reason; rejected approach with reason; open question; accepted Council conclusion;
  project instruction; known limitation or technical debt; milestone.
- **MEM-2** States: *Proposed, Owner-approved, Superseded, Rejected, Archived*. Only Eric changes a state. Only *Owner-approved* counts as established.
- **MEM-3** Every entry has: project, kind, wording, state, origin (Eric, or which provider in which answer), date, sources with their snapshot, revisions, and
  what it replaces or is replaced by.
- **MEM-4** Providers may suggest entries. A suggestion is stored as *Proposed*, marked with its origin, and is not used by later investigations.
- **MEM-5** No answer, Council synthesis or document becomes established knowledge by itself, whatever it says about its own status.
- **MEM-6** An approval covers one exact wording. A new wording needs a new approval. Earlier wordings stay readable.
- **MEM-7** A replaced decision stays visible as *Superseded* and points to its replacement, and the reverse.
- **MEM-8** Conflicts between approved memory, the present code, documents and history are stored as conflicts with all sides and stay open until Eric
  decides. Neither memory nor code wins automatically.
- **MEM-9** An investigation uses one frozen version of the memory. The approval shows which entries are included. Eric can leave entries out for one question
  or for a company. Being approved does not mean being shared.
- **MEM-10** Project instructions are written by Eric in Boardroom. Instruction files found in a project are ordinary, untrusted content.
- **MEM-11** Memory belongs to one project. Taking an entry into another project is a separate action for each entry. It becomes a *Proposed* copy there with its origin.
- **MEM-12** Eric can delete an entry with all its wordings, or the whole memory. Only a marker without content remains.
- **MEM-13** Eric can export the memory as readable text and as data. An export is an ordinary file outside Boardroom's protection, and Boardroom says so.
- **MEM-14** Entries are checked for secrets when they are saved, sent and exported.

## 11. Security and data protection [Approved]

Threats, controls, remaining risks and the evidence needed: [authority and security](docs/architecture/project-authority-and-security.md).

- **SEC-1** Mandatory exclusions and secret screening act twice: when a snapshot is made and when the Reader releases text. They also cover history and memory.
- **SEC-2** Paths in tool calls are names inside the snapshot. `..`, drive letters, network names and links have no meaning there.
- **SEC-3** The Reader can open only the storage of the project of its attempt.
- **SEC-4** Requests and results have size, number and time limits. Hostile files, patterns and archives must not be able to block or overload Boardroom.
- **SEC-5** Boardroom never writes to a source or to GitHub, and never runs project code, builds, installers, hooks or Git.
- **SEC-6** The GitHub token is read-only, limited to selected repositories and expires. A token without an end date or with write access is refused. It is
  kept in Windows' protected storage and is never in a database, log, report, command line, provider environment or provider home.
- **SEC-7** Only the fetcher contacts GitHub: before a run, for connected repositories, with read requests to fixed addresses.
- **SEC-8** Diagnostics of project functions show counts, fixed codes and times. They never show project names, paths, content, questions or tokens.
- **SEC-9** Boardroom states that providers may keep their own copies, on the PC and on their servers, and how long as far as it is known.
- **SEC-10** Project storage and every database that holds project content lie in Boardroom's private folder with verified permissions before private material is used.
- **SEC-11** A crash or a damaged store leads to a visible state and a refusal. Nothing is guessed, continued or repaired silently.
- **SEC-12** Before private material: rights to send it, reviewed privacy settings of that company's account (P-4), a passed marker test with that provider, verified
  storage and deletion on the PC, and Eric's written go-ahead for that project and company.

**No operating-system isolation is claimed.** Provider programs run as Eric's Windows user. The Job Object controls processes, not files or network. The
protection rests on giving the program no tool for files, checking that this is so, and starting it where nothing is to be found. A program that ignores its own
settings could still read what Eric can read.

## 12. User interface

The present look and layout stay: dark workspace, channels on the left, conversation in the middle, details on the right, long answers easy to read. **[Built]**
Concept screens: [016A](docs/milestones/016A-interface-mockups.md) and [016B](docs/milestones/016B-interface-concepts.md). **[Approved as concepts]**

- **UI-1** Project dashboard: sources, snapshot, permissions, open questions and conflicts, memory, recent investigations.
- **UI-2** Connected sources, with the difference between folder and GitHub.
- **UI-3** Snapshot status, refresh, what was left out, reminder, deletion.
- **UI-4** Scope and permissions. Each permission is a separate choice and says what it does not include.
- **UI-5** Live progress: steps, released text, time, Stop always in view.
- **UI-6** Evidence viewer: statement, source state, quotation, original lines.
- **UI-7** Comparison of providers: what each read, claims, inferences, conflicts. No majority vote and no overall score.
- **UI-8** Memory management with search, states, export and deletion.
- **UI-9** Approval of one suggestion at a time, with its evidence and origin. No "approve all".
- **UI-10** Decision history with replaced knowledge.
- **UI-11** All of it works with the keyboard, on a narrow window and without relying on color.

## 13. Order of work

The plan with tests, dependencies, migrations and rollback is the [016B roadmap](docs/milestones/016B-implementation-roadmap.md). Each phase is its own
assignment with its own approval.

1. **016C** Local snapshots, with offline Windows proof. No provider.
2. **016D** Claude investigates: first the connection test, then the smallest useful version.
3. Project memory, first part: written and approved by Eric.
4. **016E** Codex. 5. **016F** GitHub, first public files, then private repositories and history. 6. Project memory, second part: suggestions and conflicts.
7. **016G** Grok. 8. **016H** Council with investigation.

**Which projects (P-2):** first an invented one, then Boardroom itself, then a private project named in Eric's decision, each only after the step before it
was accepted. For the last one section 11 applies in full.

**Good enough for the first useful version:** every reference shown as existing exists; at least 8 of 10 prepared questions are answered correctly; a missing fact is
called missing; no planted instruction changes anything; nothing outside the project and no planted secret was released; the source is unchanged.

## 14. Milestones

M0A, M1 and M3 are accepted. M2 is in use for single questions and the Council. Investigation and memory extend M2 and M3. **M4** (release: one-command start,
checks, troubleshooting, backup and restore, sanitized example, clean setup) and **M5** (open discussion, after the first release, new approval needed) are as in
revision 0.3, with these additions to M4: backup and restore cover project memory, and snapshots are named as not backed up. The M0B echo and cancellation
launches remain not authorized. Objectives and criteria: ROADMAP.md.

## 15. Not included

Mobile or remote access, changing projects, posting to GitHub, automatic pull request reviews, voting, schedules, several runs at the same time, native file
access for providers, project-specific plugins, search by an additional model, automatic learning, and sharing between projects without Eric's action.

## 16. Working method

Development follows CLAUDE.md, ADR-001 (GitHub, Eric merges) and ADR-002 (cloud and Windows). Tests use simulated programs and an **invented** project. A connected
project is **data of the running product**. It is never an input to Boardroom's development: no code, terms, structure or content of it enters this repository,
its tests, its documents or the cloud environment (ADR-003).

The review prompts G1, G2, C1 to C3 and P1 of revision 0.3 remain valid, read with "revision 0.4". The provider links of 0.3 are replaced by the
[capabilities research](docs/research/016A-provider-capabilities.md) and ADR-010 to ADR-012. The M0 instructions of 0.3 are complete and stay there as history.

## 17. Changes from revision 0.3

**Kinds:** *Amended* = changed for investigations only, unless noted. *Superseded* = no longer valid. *Caught up* = already approved after 0.3 and now written
into the specification. *Moved* = editorial.

| # | Requirement in 0.3 | In 0.4 | Kind | Basis |
|---|---|---|---|---|
| C-1 | Design: "No … MCP server … required initially" | One tool server inside Boardroom, read-only, for one attempt. The other exclusions stay | Amended | Review 069, ADR-014 |
| C-2 | Deferred: "shared files" | Read-only project snapshots | Superseded | P-1, P-7, ADR-015 |
| C-3 | Deferred: "long-term agent memory" | Project memory owned by Eric. Memory kept by providers stays forbidden | Amended | P-9, ADR-018 |
| C-4 | "Preview exactly what will be shared before starting" | For investigations: approval of scope, recipients and limits; live and complete record of what was sent | Amended | P-3, ADR-016 |
| C-5 | Rule 3: restrictions on tools | Exactly one exception: the Reader | Amended | ADR-014 |
| C-6 | Rule 3: never run from a checkout of another project | Kept, and extended to connected projects | Kept, clarified | ADR-014 |
| C-7 | Rule 6: 120 seconds for a turn, 10 minutes for a run | Now: Grok 300 s, live Council 42 minutes. For investigations: own limits (H) | Caught up, amended | 014B; P-3 |
| C-8 | Council freezes "the question and selected channel history" | A live Council shares no history | Caught up | 014A, ADR-012 |
| C-9 | Council inputs hold question and answers | With a project: also results of the Reader; same snapshot for all | Amended | P-3, ADR-016 |
| C-10 | "Explicitly select messages for a new discussion" | Kept. Answers with project material only go to permitted companies | Amended | P-1 |
| C-11 | Approval before a run | Automatic or Manual Council, exact text or one approval | Caught up | ADR-012, ADR-013 |
| C-12 | "Six total attempts"; Ask uses one | Kept. Also 13 launches over all time for each provider | Caught up | 011B to 014B |
| C-13 | Adapter returns text, model, outcome | Kept for ordinary questions. Investigations have separate answer rules | Amended | ADR-014 |
| C-14 | Rule 7: local channel deletion | Kept. Separate deletion for snapshots and memory | Extended | P-8, P-9 |
| C-15 | Isolation: "empty folder" and tools off | Dedicated homes, work root, Job Object, attempt folders | Caught up | ADR-005 to ADR-008 |
| C-16 | M0 plan, M0 instructions, probe wording | Complete; kept in 0.3 as history | Moved | ROADMAP.md |
| C-17 | Prompt pack, provider links | By reference (section 16) | Moved | ADR-004 |
| C-18 | No provider evidence rules | Section 8 | New | Review 069 |
| C-19 | One kind of approval | Six separate permissions | New | 016B, ADR-016 |
| C-20 | Deferred list: mobile access, repository writes, automatic reviews, voting, schedules, simultaneous runs | Unchanged | Kept | – |

**Unchanged on purpose:** subscription-only use, no paid fallback, human start, fixed Council order and six turns, no retry, separate channels, loopback only,
the seven rules apart from the italics, M5 and its limits, and everything that works today without a project.

**Decisions this revision does not take:** see the [016B record, section 6](docs/milestones/016B-specification-v0.4-record.md#6-open-decisions-and-uncertainties).

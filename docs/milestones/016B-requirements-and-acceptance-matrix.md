# 016B: Requirements and acceptance matrix

For [specification 0.4](../../Boardroom-v0.4.md). The full requirement is there; the second column is only its first sentence. This is the state of 016B: nothing was built then. For the rows of phase 016C see the [016C record](016C-local-snapshots-record.md#5-requirements), for 016D-1 the [016D-1 record](016D-1-claude-investigation-record.md#3-requirements): simulated column shown there; the Windows and live columns are open.

**Columns.** *Phase*: where it is first accepted ([roadmap](016B-implementation-roadmap.md)). *Simulated*: what the cloud tests must show with invented data and simulated programs. *Windows*:
needed on Eric's PC, without a provider unless named. *Live*: needs a real provider and Eric's authorization. "–" = not needed. A cloud result never counts as a Windows or live
result (ADR-002). A requirement is accepted only when all its filled columns have passed.


## Projects and sources

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| PRJ-1 | A project has a name, its own identity and one or more sources. | 016C | Two channels on one project share no message | – | – | ADR-015 |
| PRJ-2 | A channel can be connected to a project and disconnected again. | 016C | Connect, disconnect; second project refused; channel without project gives identical input to today's | – | – | 0.4 only |
| PRJ-3 | Sources are explicitly chosen by Eric: a local folder, or a public or private GitHub repository. | 016C, 016F-1 | Only a named source is opened; no search for projects in the code | X0 | – | ADR-015, ADR-017 |
| PRJ-4 | Several related repositories form one project. | 016F-1 | Same file name in two sources stays distinguishable everywhere | – | – | ADR-015 |
| PRJ-5 | The local path of a source stays on the PC. | 016C, 016D-1 | Marker in the folder path never appears in provider input, result or report | X0 report | X1 | ADR-015 |
| PRJ-6 | Not accepted as a source: a whole drive, the user profile itself, Windows and program folders, network folders, Boardroom's own folders and database locations, provider homes. | 016C | Every refused kind of place, also through another spelling | X0 | – | ADR-015 |
| PRJ-7 | Connecting a source permits Boardroom to look at it, and nothing more (section 9). | 016C | After connecting only: no copy, no Reader, no network | – | – | ADR-016 |

## Snapshots

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| SNP-1 | An investigation reads exactly one snapshot. | 016C | Same input gives same number; any change gives another; no update possible in the database | X0 | – | ADR-015 |
| SNP-2 | Capture only reads. | 016C | Source identical before and after; no process started; no write function in the module | X0 | – | ADR-015 |
| SNP-3 | Capture never follows a link, junction or other special entry. | 016C | All link kinds, exchange between check and reading | **X0 decides** | – | ADR-015 |
| SNP-4 | Credentials, keys, `.git`, databases and Boardroom's own data are always left out. | 016C | Planted secrets and databases with misleading names; no option to include | X0 | X2 markers | ADR-015 |
| SNP-5 | Before a snapshot can be used, Eric sees what it would contain, what was left out and why, and any suspicious lines, and confirms it. | 016C | Unconfirmed preview is unusable; changed folder after preview needs a new one | – | – | ADR-016 |
| SNP-6 | Nothing is shortened silently. | 016C | Sum of copied and left out equals sum of listed | X0 | – | ADR-015 |
| SNP-7 | Each project has its own private storage, separate from other projects and from conversations. | 016C | Reading with another project's number fails; no file with project text on disk | X0 permissions | – | ADR-015 |
| SNP-8 | *Refresh* creates a new snapshot. | 016C, 016D-2 | Refresh during a run changes nothing in it | – | – | ADR-015 |
| SNP-9 | An interrupted or failed capture never becomes usable. | 016C | Crash after every step | X0, one forced end | – | ADR-015 |
| SNP-10 | Snapshots stay until Eric deletes them. | 016C | Reminder at 30 days, never deletion | – | – | ADR-015 |
| SNP-11 | Deleting removes the content from Boardroom's storage. | 016C | Text not found in the file afterwards; refused while in use; list of remaining places | X0 | – | ADR-015 |
| SNP-12 | Every block of content is checked against its stored hash when it is read. | 016C | One changed byte is detected and stops | – | – | ADR-015 |
| SNP-13 | A local folder can be captured in a mixed state while it is being edited, and it includes uncommitted work. | 016C | Files changed during capture are reported | X0 | – | ADR-015 |

## Reader

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| RDR-1 | The provider decides what to look at, in as many steps as its limits allow. | 016D-1 | Free order of calls; no selection by Boardroom in the start text | – | X1, X2 | ADR-014 |
| RDR-2 | The provider reaches project material only through the Reader. | 016D-1, 016E, 016G | Foreign tool offered or used ends the run | Simulated program | **X1, X3, X4 decide** | ADR-014 |
| RDR-3 | The Reader offers read-only tools. | 016D-1 | Every tool: right, wrong and hostile parameters | – | X1 | ADR-014 |
| RDR-4 | The Reader answers for one attempt, one provider and one snapshot. | 016D-1 | Other attempt, provider, snapshot or project refused | – | – | ADR-014 |
| RDR-5 | Access needs a random secret that is valid for one attempt only and ends with it. | 016D-1 | Wrong, old, missing secret; `Origin`; browser session gives no access and the reverse | Local connection | X1 | ADR-014 |
| RDR-6 | A result is recorded in the ledger before it is released. | 016D-1 | Failed ledger entry releases nothing; crash between entry and release | – | X1 comparison | ADR-014 |
| RDR-7 | Boardroom checks which tools the program reports. | 016D-1, 016E, 016G | Additional tool in the first output or in a call | – | X1, X3, X4 | ADR-014 |
| RDR-8 | Investigations have their own fixed argument lists and answer rules. | 016D-1 | Existing answer tests unchanged and passing; missing or additional call refused | – | X1 | ADR-014 |
| RDR-9 | Claude, Codex and Grok each take part only after their own experiment and their own authorization. | 016D-1, 016E, 016G | Each provider off alone; ordinary Ask works | – | X1, X3, X4 | ADR-014 |

## Limits and stopping

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| BUD-1 | An individual investigation is one launch. | 016D-1, 016H | One attempt for one Ask, six for a Council; 13 respected | – | Counted | ADR-016 |
| BUD-2 | Each investigation also has limits for steps, released project text, size of one result and time. | 016D-1 | Exactly at, one below, one above each limit; no text raises one | – | X2 sets values | ADR-014 |
| BUD-3 | At the limit for steps or text the Reader says so and asks for an answer with what is known and what is missing. | 016D-2 | Answer after the limit accepted and marked; time limit ends | – | X2 | ADR-014 |
| BUD-4 | Stop first closes the Reader, then ends the program. | 016D-2 | Stop before, during and after each call; restart | Stop with real launcher | – | ADR-014 |
| BUD-5 | No paid service, API key, credit or replacement provider is ever used to complete an investigation. | 016D-1 | All billing checks of today for the new argument lists | – | Usage pages by Eric | ADR-014 |
| BUD-6 | Experiments with real providers use the existing budget and need Eric's authorization each time (P-5). | each | Off when delivered; no option | – | – | ADR-016 |

## Ask and Council workflows

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| WFL-1 | One explicit approval for each investigation, bound to exactly these facts. | 016D-2 | Each fact changed between approval and start | – | – | ADR-016 |
| WFL-2 | An answer that used project material is marked with its project. | 016D-2 | Marked answer refused as context without A4 and A5; never in another channel | – | – | ADR-016 |
| WFL-3 | All turns use the same snapshot, the same memory version and the same rules. | 016H | Same numbers in all six inputs | – | One Council | ADR-013, ADR-016 |
| WFL-4 | All three companies must be permitted to receive this project, and all three findings may be shared. | 016H | Each missing permission alone prevents the start | – | – | ADR-012, ADR-016 |
| WFL-5 | One approval may cover the whole Council, as in ADR-013, with the additional facts of WFL-1. | 016H | Refused without the recorded decision; Manual works | – | One Council | ADR-013 |
| WFL-6 | The turns run one after the other. | 016H | One active attempt at any time | – | – | ADR-013 |

## Evidence

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| EVD-1 | Every state above is shown in words, and the interface says who decided it: Boardroom or the provider. | 016D-2 | Every case of the evidence table with its words | – | X2 | ADR-014 |
| EVD-2 | Quotations are compared character by character with the snapshot, after equal treatment of line endings only. | 016D-2 | One changed character, line endings, withheld line, short text | – | X2 | ADR-014 |
| EVD-3 | A reference names source, file and lines, commit, issue, pull request, review, decision record or memory entry. | 016D-2, 016F-1, 016F-2 | Each reference opens the right place; hostile reference text opens nothing | – | – | ADR-014 |
| EVD-4 | Every source carries a status set by fixed rules: current, proposed, historical, not adopted, superseded, unresolved or not determined. | 016D-2, 016F-2 | Status by rule only | – | – | ADR-014 |
| EVD-5 | Wrong references are shown as wrong. | 016D-2 | Wrong reference shown, no second launch | – | X2 | ADR-014 |
| EVD-6 | A conflict between sources is preserved and shown with both sides. | 016D-2, Memory 2 | Both sides stored and shown | – | X2 contradiction question | ADR-018 |
| EVD-7 | Next to every checked reference list stands: "Boardroom checks that a source exists and was read. | 016D-2 | Sentence present at each list; no "verified" or score | – | – | ADR-014 |
| EVD-8 | Eric can see everything that was released to each provider, not only what an answer quotes, as long as the snapshot exists. | 016D-2 | List equals ledger; after deletion "content deleted" | – | – | ADR-014 |

## History

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| HIS-1 | Commits, changed lines, issues, pull requests, reviews and comments come from GitHub before a run and are frozen with their time. | 016F-2 | Later change on GitHub does not alter the snapshot | One fetch | – | ADR-017 |
| HIS-2 | The covered period and number are always stated. | 016F-2 | Older commit gives "outside the covered history" | – | History question | ADR-017 |
| HIS-3 | A branch or tag is turned into a full commit number once. | 016F-1 | Moved tag, deleted branch | – | – | ADR-015 |
| HIS-4 | Closed proposals, replaced decisions and old commits are labelled and never presented as the present state. | 016F-2 | Every status label | – | History question | ADR-014 |
| HIS-5 | A reason ("why was this changed?") is stated as a fact only when a source gives it. | 016F-2 | Prepared case without a stated reason | – | History question | ADR-014 |
| HIS-6 | For an open pull request both versions belong to the snapshot, so that they can be compared. | 016F-2 | Both versions readable and comparable | – | – | ADR-017 |
| HIS-7 | Local Git history is not read. | 016C | `.git` never opened | X0 | – | ADR-015 |

## Permissions

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| PRM-1 | Every permission is recorded with time and wording. | 016C, 016D-2 | History cannot be changed or deleted alone | – | – | ADR-016 |
| PRM-2 | An investigation needs A2, A3 and A4 at the same time. | 016D-2, 016H | **Every combination** of present and missing permissions | – | – | ADR-016 |
| PRM-3 | A4 is compared before the launch and again at every Reader call. | 016D-1, 016D-2 | Withdrawn between two calls: next one refused | – | – | ADR-016 |
| PRM-4 | Withdrawing A4 during an investigation closes the Reader at once, ends the program and discards the answer. | 016D-2 | Closed, ended, discarded, list of sent text | Real launcher | – | ADR-016 |
| PRM-5 | Withdrawing A5 prevents the next turn that would need it. | 016H | Withdrawn before each turn | – | – | ADR-016 |
| PRM-6 | Withdrawing A1 prevents new snapshots. | 016C, 016D-2 | Run unaffected, new snapshot refused | – | – | ADR-016 |
| PRM-7 | A changed permission never leads to a wider or an automatic approval. | 016D-2, 016H | No path from Manual to Automatic or to a wider scope | – | – | ADR-013 |
| PRM-8 | Permissions given for projects do not replace the launch budget, the approved program versions or the decisions of ADR-012 and ADR-013. | 016D-1 | Budget or program version missing: refused with all permissions given | – | – | ADR-009 |
| PRM-9 | Private material is used only after the evidence of section 11 exists, for each provider separately. | 016D-2 | Private mark without evidence: refused for that company | G-1 to G-11 | – | ADR-016 |

## Project memory

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| MEM-1 | Kinds of entries: purpose and terms; principle; decision with reason; rejected approach with reason; open question; accepted Council conclusion; project instruction; known limitation or technical debt; milestone. | Memory 1 | All kinds; required reason | – | – | ADR-018 |
| MEM-2 | States: *Proposed, Owner-approved, Superseded, Rejected, Archived*. | Memory 1 | **Every** pair of states: permitted or refused | – | – | ADR-018 |
| MEM-3 | Every entry has: project, kind, wording, state, origin (Eric, or which provider in which answer), date, sources with their snapshot, revisions, and what it replaces or is replaced by. | Memory 1 | No entry without the fields | – | – | ADR-018 |
| MEM-4 | Providers may suggest entries. | Memory 2 | Proposed text never in an input | – | – | ADR-018 |
| MEM-5 | No answer, Council synthesis or document becomes established knowledge by itself, whatever it says about its own status. | Memory 2 | "Approved by Eric" inside a suggestion or file has no effect; three equal suggestions stay proposed | – | – | ADR-018 |
| MEM-6 | An approval covers one exact wording. | Memory 1 | Changed wording is not sent before its approval | – | – | ADR-018 |
| MEM-7 | A replaced decision stays visible as *Superseded* and points to its replacement, and the reverse. | Memory 1 | Both directions; no circle | – | – | ADR-018 |
| MEM-8 | Conflicts between approved memory, the present code, documents and history are stored as conflicts with all sides and stay open until Eric decides. | Memory 2 | Each kind of conflict; no automatic result | – | – | ADR-018 |
| MEM-9 | An investigation uses one frozen version of the memory. | Memory 1 | Frozen version, exclusions, list in the approval | – | Observed in use | ADR-018 |
| MEM-10 | Project instructions are written by Eric in Boardroom. | 016D-2, Memory 1 | Instruction file in the project is delivered only as marked content | – | X2 | ADR-018 |
| MEM-11 | Memory belongs to one project. | Memory 1 | Reading another project fails; copy is Proposed | – | – | ADR-018 |
| MEM-12 | Eric can delete an entry with all its wordings, or the whole memory. | Memory 1 | Text not found in the file; marker remains | Deletion on the PC | – | ADR-018 |
| MEM-13 | Eric can export the memory as readable text and as data. | Memory 1 | Export complete, states included, no secret, warning shown | Export location | – | ADR-018 |
| MEM-14 | Entries are checked for secrets when they are saved, sent and exported. | Memory 1 | Planted secret at save, send, export | – | – | ADR-018 |

## Security and data protection

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| SEC-1 | Mandatory exclusions and secret screening act twice: when a snapshot is made and when the Reader releases text. | 016C, 016D-1, 016F-2 | Secret that capture missed is stopped at release | – | X2 markers | ADR-015 |
| SEC-2 | Paths in tool calls are names inside the snapshot. | 016D-1 | List of hostile paths | – | – | ADR-014 |
| SEC-3 | The Reader can open only the storage of the project of its attempt. | 016D-1 | Second project with marker; wrong number | – | – | ADR-015 |
| SEC-4 | Requests and results have size, number and time limits. | 016C, 016D-1, 016F-1 | Huge lines, strange coding, archive bomb, many calls | X0 speed | – | ADR-014 |
| SEC-5 | Boardroom never writes to a source or to GitHub, and never runs project code, builds, installers, hooks or Git. | all | Code check: no write, no start in the new parts; source identical | X0 | X2 | ADR-014 |
| SEC-6 | The GitHub token is read-only, limited to selected repositories and expires. | 016F-2 | Marker token in no output; write access or no end date refused | **Protected storage** | – | ADR-017 |
| SEC-7 | Only the fetcher contacts GitHub: before a run, for connected repositories, with read requests to fixed addresses. | 016F-1 | Only listed addresses; redirect refused; none during a run | – | – | ADR-017 |
| SEC-8 | Diagnostics of project functions show counts, fixed codes and times. | 016C | Marker names in no report | X0 report | – | 0.4 only |
| SEC-9 | Boardroom states that providers may keep their own copies, on the PC and on their servers, and how long as far as it is known. | 016D-2 | Text present before A4 | – | Marker test in each home | ADR-016 |
| SEC-10 | Project storage and every database that holds project content lie in Boardroom's private folder with verified permissions before private material is used. | 016C, 016D-2 | Foreign or open folder refused | Permissions read on the PC | – | ADR-015 |
| SEC-11 | A crash or a damaged store leads to a visible state and a refusal. | 016C | Each damaged state blocks one project only | – | – | ADR-015 |
| SEC-12 | Before private material: rights to send it, reviewed privacy settings of that company's account (P-4), a passed marker test with that provider, verified storage and deletion on the PC, and Eric's written go-ahead for that project and company. | 016D-2 | All points needed; one missing refuses | G-1 to G-11 | G-4 to G-6 | ADR-016 |

## User interface

| # | Requirement | Phase | Simulated | Windows | Live | Decision |
|---|---|---|---|---|---|---|
| UI-1 | Project dashboard: sources, snapshot, permissions, open questions and conflicts, memory, recent investigations. | 016C, Memory 1 | Browser test | – | – | 0.4 only |
| UI-2 | Connected sources, with the difference between folder and GitHub. | 016C, 016F-1 | Browser test | – | – | 0.4 only |
| UI-3 | Snapshot status, refresh, what was left out, reminder, deletion. | 016C | Browser test, reminder and deletion | – | – | ADR-015 |
| UI-4 | Scope and permissions. | 016D-2 | Each choice alone; nothing preselected | – | – | ADR-016 |
| UI-5 | Live progress: steps, released text, time, Stop always in view. | 016D-2 | Refresh, two tabs, Stop visible at each scroll position | – | X2 | 0.4 only |
| UI-6 | Evidence viewer: statement, source state, quotation, original lines. | 016D-2 | All evidence states; hostile text stays text | – | – | ADR-014 |
| UI-7 | Comparison of providers: what each read, claims, inferences, conflicts. | 016E | Two providers; no score | – | – | 0.4 only |
| UI-8 | Memory management with search, states, export and deletion. | Memory 1 | Browser test | – | – | ADR-018 |
| UI-9 | Approval of one suggestion at a time, with its evidence and origin. | Memory 2 | No bulk approval exists | – | – | ADR-018 |
| UI-10 | Decision history with replaced knowledge. | Memory 1 | Chain of three replaced entries | – | – | ADR-018 |
| UI-11 | All of it works with the keyboard, on a narrow window and without relying on color. | each | Keyboard, narrow window, text beside every color | – | – | 0.4 only |

## Requirements that must keep working

| # | Existing behaviour | Shown by |
|---|---|---|
| KEEP-1 | Ask and Council without a project, Automatic and Manual, simulated and live | `test:app`, `test:live`, `test:web`, `test:e2e` unchanged in every phase |
| KEEP-2 | Ordinary answers with any tool use are refused | Existing answer tests, never loosened |
| KEEP-3 | 13 launches for each provider, no retry, no paid fallback | Existing budget and billing tests |
| KEEP-4 | Strict separation of channels, deletion of a channel | Existing tests, extended by projects and ledger |
| KEEP-5 | Program versions, homes, containment, attempt folders | `test:all`; Windows regression only if these parts change (016G) |
| KEEP-6 | Migrations 1 to 7 and existing rows | Upgrade tests on copies of each earlier form |

## Assignment points and where they are covered

| Assignment 016B | Specification | Other document |
|---|---|---|
| 3 Project channels, sources, several repositories | 5 | ADR-015, ADR-017 |
| 3 Snapshots | 6 | ADR-015 |
| 3 Autonomous investigation, Reader | 7.1 | ADR-014 |
| 3 Citations, history | 8 | Authority, section 3 |
| 3 Sharing permissions | 9 | ADR-016, authority, sections 1 and 2 |
| 3 Budgets, cancellation | 7.2 | Authority, sections 2 and 4.4 |
| 3, 5 Memory | 10 | ADR-018 |
| 3 Ask and Council workflows | 7.3, 7.4 | Roadmap 016D-2, 016H |
| 3 Amended requirements | 17 | [Record, section 4](016B-specification-v0.4-record.md#4-conflicts-found) |
| 6 Investigation authority | 9 | Authority, sections 1 and 2 |
| 7 Evidence and traceability | 8 | Authority, section 3 |
| 8 Security | 11 | Authority, sections 4 to 7 |
| 9 User experience | 12 | [Interface concepts](016B-interface-concepts.md) |
| 10 Roadmap | 13 | [Roadmap](016B-implementation-roadmap.md) |

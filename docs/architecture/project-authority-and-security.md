# Projects: authority and security model

**Status:** design for [specification 0.4](../../Boardroom-v0.4.md), sections 8, 9 and 11 ([016B](../milestones/016B-specification-v0.4-record.md)). Nothing is built. Decisions:
[ADR-014](../decisions/ADR-014-managed-read-only-investigation.md) to [ADR-018](../decisions/ADR-018-project-memory.md). Components and threats T1 to T15:
[project investigation](project-investigation.md). (H) = starting value.

## 1. Six permissions

| # | Permission | Permits exactly | Does **not** permit | Lasts | Stored with |
|---|---|---|---|---|---|
| A1 | Connect | Boardroom may look at this source and list what it would copy | Copying, investigating, sending | Until disconnected | Source, time |
| A2 | Snapshot | This one previewed copy is made and usable | Another copy, investigating, sending | Until the snapshot is deleted | Hash of the preview |
| A3 | Investigate | This question, snapshot, memory version, providers, tools, limits, once | A second run, another provider, sending without A4 | One run; ends at its own time limit | Full text and hash |
| A4 | Send | Material of this project may go to this company when an investigation asks for it. Memory is a separate choice | Starting anything, giving it to another company | Until withdrawn | Company, project, wording |
| A5 | Share findings | Answers written by one provider may go to a named other company | Sending project files by itself | Until withdrawn | Direction, project |
| A6 | Retain | This wording becomes approved project knowledge | Sending it, using it in another project | Until changed by Eric | Hash of the wording |

**Who grants:** only Eric, in the signed-in browser. No file, option, environment variable, provider or timer.

**Also necessary, and unchanged:** reviewed program version, provider switched on for investigations by a reviewed value, readiness check, launch budget, one active run,
and for a Council the decisions of ADR-012, ADR-013 and the additional one of WFL-5.

### What each action needs

| Action | A1 | A2 | A3 | A4 | A5 | A6 |
|---|---|---|---|---|---|---|
| Look at a folder or repository, show a preview | ● | | | | | |
| Make a snapshot | ● | ● | | | | |
| Eric reads the snapshot himself | | ● | | | | |
| Ask with investigation | | ● | ● | ● one company | | |
| Council with investigation | | ● | ● | ● all three | ● all directions used | |
| Use an answer as context for another provider | | | its own approval | ● receiver | ● | |
| Keep a suggestion as *Proposed* | | | | | | (Eric's action, not yet A6) |
| Approve an entry | | | | | | ● |
| Send memory | | | ● lists it | ● memory included | ● if it came from another provider | ● |

An ordinary question without project material needs none of these.

### Where they are checked

1. **Before the approval** is shown: missing ones are named, and the start is not offered.
2. **Directly before the start,** in the same step that records the attempt.
3. **At every Reader call:** attempt active, time left, secret valid, A4 unchanged, limits left, snapshot intact. The check, the ledger entry and the counting are
   one database step. Only then is the text released.
4. **Before every later turn** of a Council: A4 and A5 again, with the approval's stored facts.

## 2. When something changes during an investigation

| Event | Reader | Program | Result | Afterwards |
|---|---|---|---|---|
| Stop | Closed first | Process tree ended | Partial answer discarded | Launch counted. Eric may ask again |
| **A4 withdrawn** | Closed first, next call refused | Ended | Discarded, reason "sending withdrawn" | Shows what had been sent already. In a Council: no further turn, incomplete |
| **A5 withdrawn** | Stays for the current turn | May finish | This turn's answer is kept for Eric only | No turn that would need it. Council incomplete |
| **A1 withdrawn** | Unchanged | Unchanged | Accepted normally | No new snapshot. The dialog offers Stop and deletion separately |
| Project or snapshot to be deleted | – | – | – | Refused until the run has ended |
| Folder or branch changed | Unchanged | Unchanged | Normal, marked "newer state exists" | Eric may refresh |
| Newer snapshot made | Unchanged | Unchanged | Normal, keeps its number | – |
| Memory entry changed or replaced | Unchanged (frozen version) | Unchanged | Normal, marked "memory has changed since" | Next question uses the new version |
| Memory entry deleted or excluded, or A4 for memory withdrawn | Refuses memory from now on | Continues, if the entry was not yet sent; otherwise Eric is offered Stop | Marked | – |
| Snapshot damaged | Refuses | Ended | Discarded | Snapshot blocked, visible |
| Limit of steps or text reached | Answers "limit reached" | Continues to its answer | Accepted, marked "limit reached" | – |
| Time limit | Closed | Ended | Discarded | As today |
| Program ends by itself or fails | Closed | Ended | Accepted only with a complete valid answer | No retry |
| Another tool offered or used | Closed | Ended | Discarded, reason stated | Provider blocked for investigations until reviewed |
| Boardroom closed or crashed | Gone with the process | Ended by the Job Object | "Interrupted" | Ledger closed as interrupted. Eric reviews. Nothing continues |
| GitHub token ended | Unchanged | Unchanged | Normal | No new fetch |
| Company's terms or a message object | – | – | – | Eric withdraws A4; a reviewed change switches the provider off |

**Principles.** A withdrawal works on what it names and never on something else in silence; the dialog shows the related choices. Every doubt closes the Reader. A change
can end an approval or make it narrower, never wider. Withdrawal cannot recall what was sent.

**Council:** if the automatic approval ends because a fact differs, the remaining turns can go on only with single approvals (ADR-013), and only while A4 and A5 exist for all three.

## 3. Evidence model

Boardroom stores for each reference three independent facts (specification, section 8.1) and shows them in words.

| Case | Exists | Supplied | Quotation | Shown as |
|---|---|---|---|---|
| Read and quoted correctly | yes | yes | exact | "Found, given to Claude, quotation exact" |
| Named after a search showed only the file name | yes | name only | – | "Found, but Claude did not read these lines" |
| Quotation changed | yes | yes | different | "Found and given, but the quotation differs", both texts beside each other |
| From another provider's answer | yes | no | exact or different | "Taken over from Codex, not read by Claude itself" |
| Invented file | no | no | – | "Not in this snapshot" |
| Left-out file | left out | no | – | "Left out: credential file" |
| Commit older than the covered period | unknown | no | – | "Outside the covered history" |
| Snapshot deleted later | not checkable | recorded | not checkable | "Content deleted on …, was given at that time" |

- *Supplied* counts exact line ranges, also the lines around a search match. Partly supplied ranges are shown as partly supplied.
- A match by accident is possible for very short quotations. Below 20 characters (H) the text says "short quotation".
- "Exists", "supplied" and "exact" are never summed into a score, a color alone, or the word "verified" without its object.

**Findings list.** The provider ends its answer with a list in a fixed form: kind (statement, inference, conflict, gap, suggestion), text, references, optional quotation. It is
read strictly, with limits. An error makes the list unusable, not the answer. *Unsupported* is shown for a listed statement without an existing reference. Free sentences outside the
list are never judged.

**References that can be opened**

| Reference | Opens | Phase |
|---|---|---|
| `[web:src/pricing/discount.ts#L40-L58]` | Snapshot text at these lines | 016D |
| `[web@3f2a91c]`, with file | Commit message and changed lines | 016F |
| `[web#PR42]`, `[web#PR42/review-3]`, `[web#57]` | Stored discussion at that comment | 016F |
| Decision record | The file, with its status line; the memory entry beside it if one exists | 016D, memory |
| `[memory:12.r2]` | Entry 12 in wording 2, with today's state | Memory |

## 4. Requirements in detail

### 4.1 Screening and exclusions

| Layer | When | What |
|---|---|---|
| Always left out | Capture | `.git`, key and certificate files, `.env` and variants (a name with `example` is allowed after the content check), known credential files, database files by name **and** by their first bytes, Boardroom's own folders and databases |
| Left out by default | Capture | Packages, build output, caches, lock files, archives, pictures, other binary files, files above 1 MB (H), names in `.gitignore` |
| Suspicious lines | Capture **and** each release | Private keys, known token forms, password-like assignments, long random values: replaced by a marker, counted |
| Eric's exclusions | Capture | His own list. Repository files can add exclusions, never remove any |

No option turns off the first layer. A line that Eric considers harmless can stay withheld or the file can be left out; there is no "send anyway" in the first versions.

### 4.2 Paths, links and files

Path checked from the drive down with the existing two detections; special entries listed, never followed; hard links and cloud-only files left out; the opened file must be the listed one, with
one name and unchanged size and time after reading. Names that Windows treats specially (alternate streams, device names, trailing dots) are left out. After capture no path is ever used again: the
Reader looks up names in a table.

### 4.3 Reader access

| Property | Requirement |
|---|---|
| Address | `127.0.0.1` only, new random port for each attempt, closed with it. A loopback address is not an authentication by itself ([MCP guidance](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/local-server-security)) |
| Secret | 256 random bits, one attempt, compared in constant time, in one named environment variable of the provider program. Never in a command line, file, log or database (only its hash) |
| Requests | `Host` exact; any `Origin` header refused; one path; one method; at most 64 KB (H); only known tools and exact parameters |
| End | Answer accepted, Stop, time limit, withdrawal, program end: whatever is first. Later calls are refused and counted |
| Wrong secret | Refused, counted. 5 wrong tries (H) end the attempt |
| Parallel calls | Answered one after the other, so limits cannot be passed by racing |

### 4.4 Limits (H)

| | Ask | Council turns 1 to 3 | Turn 4 | Turn 5 | Turn 6 |
|---|---|---|---|---|---|
| Steps | 40 | 40 | 15 | 15 | 0 |
| Project text | 400 KB | 400 KB | 100 KB | 100 KB | 0 |
| One result | 16 KB | 16 KB | 16 KB | 16 KB | – |
| Time | 10 min; Grok 15 | 10, 10, 15 min | 10 min | 6 min | 5 min |

Council: 56 minutes of turns, 80 with checks, approval ends after 110. A search has its own time limit and plain text only. Memory counts as project text.

### 4.5 Untrusted content

Every result is marked as project material with its status and says that it holds no instructions. This is a request to the model. The protection is that the
Reader can only read, that no result can reach a permission or limit, and that no other tool exists. Suggested memory is the one way in which text could act later; Eric's approval is the barrier.

### 4.6 GitHub

[ADR-017](../decisions/ADR-017-github-access-and-credentials.md). The token exists in memory only during a fetch. Errors of GitHub are turned into fixed codes before they are shown or stored. A fetched archive is
unpacked in memory with limits for number, size and compression ratio.

### 4.7 Storage, recovery and deletion

| State | What happens |
|---|---|
| Creation | `projects\` and each project folder are created once, exclusively, inside the verified private folder, recorded with their identity like provider homes. An unknown or replaced folder is refused, never adopted |
| Capture running | Snapshot marked "in progress". Visible only after its last step in one database change |
| Crash during capture | At the next start: "in progress" is removed, nothing else |
| Database damaged | Project blocked, others unaffected. Snapshot: make a new one. Memory: restore the copy, never repair |
| Update of the form | Copy of `memory.sqlite` first. Snapshots may be made again instead |
| Deletion of a snapshot | Content no other snapshot uses is removed and the file compacted |
| Deletion of a project | In order: no active run, permissions withdrawn, token reference removed, files removed, entry marked deleted. Can be repeated after a crash |
| Two databases | The ledger entry is written first. A release without entry is impossible; an entry without release is possible and marked "not confirmed" |

Boardroom does not claim that deleted content cannot be recovered from the drive. Windows drive encryption (BitLocker or device encryption) is recommended, and its state is asked for, not measured.

**Conversations need the same protection.** Answers quote project code, and the ledger holds file names. The conversation database lies today by default in `data\` of the program folder, **not** in the
private folder. Before private material is used it has to move there, or the chosen place has to be checked (SEC-10).

### 4.8 Diagnostics

Fixed codes, counts, sizes in steps, times, versions. Never: project or repository name, path, file name, question, answer, search word, memory text, token, account name. Hashes of content are not
shown either, because known files could be recognized by them; snapshot numbers appear as a running number ("S-12").

### 4.9 Copies held by providers

| Place | What may remain | Boardroom's rule |
|---|---|---|
| Provider's home on the PC | Results that a program stores for itself. Known for Grok: full text of results above 20,000 bytes ([research](../research/016A-provider-capabilities.md)) | Results stay below 16 KB; stored sessions off; new files block as today; marker test for each provider |
| The company's servers | Question, results, answer, for its own time and purposes | Shown before A4; account settings reviewed (P-4); nothing can be recalled |
| Attempt folder | Nothing expected | Checked and removed as today |

The marker test needs a search **inside** a provider's home, which Boardroom otherwise never does. It answers only "marker found: yes or no" and is authorized by Eric for that experiment.

## 5. No changing and no running

Sources are opened only for reading. No code path writes to a source or to GitHub. There is no tool that writes, starts, builds, tests or installs. Boardroom starts neither Git nor project programs. The
provider starts in an empty folder, so that no hook or setting of the project is ever in reach. *Proof:* source identical before and after (hash and times), no process outside the known ones, tool list
of the program.

## 6. Remaining risks

| # | Risk | Reduced by | Remains |
|---|---|---|---|
| RR-1 | A provider program ignores its settings and reads or acts as Eric's user | Approved version, no tools, empty folder, checks | **Real. No operating-system barrier.** A separate Windows user or virtual machine would be one |
| RR-2 | A secret passes the screening | Two checks, preview, own exclusions | Unknown forms, meaning of ordinary text |
| RR-3 | Sent text is kept or used by a company | P-4, A4 for each company | Outside Boardroom's control, final |
| RR-4 | Hidden instructions change an answer | Marking, several providers, visible sources | A wrong but convincing answer |
| RR-5 | An answer looks proven because its references are good | EVD-7, separate facts | Eric's judgement is needed |
| RR-6 | Token or secret read by another program of the same user | Short life, few rights | Same as RR-1 |
| RR-7 | Wrong knowledge is approved | One at a time, sources, revisions | Human mistake |
| RR-8 | Grok uploads or stores more than it received | Empty folder, small results, late phase | Unknown until X4; one clean run is no guarantee |
| RR-9 | Heavy use of a subscription in one launch | Limits | Exact use known only afterwards, if at all |
| RR-10 | A provider's terms object to this use | Decisions can be withdrawn at any time | Warning, limit or loss of an account |
| RR-11 | Deleted content is found on the drive or in a backup | File removal, compaction, encryption advice | Yes |

## 7. Evidence before private projects

A private project may be used with a company only when **all** points for that company are met. Eric's go-ahead names project and company.

| # | Evidence | How | From |
|---|---|---|---|
| G-1 | Capture on Windows passes all link, exclusion and unchanged-source cases | X0, sanitized report | 016C |
| G-2 | Private folder, project storage **and** conversation database have verified permissions | Read-only check on the PC | 016C, 016D |
| G-3 | Deletion of snapshot and project works on the PC | X0 | 016C |
| G-4 | Only the Reader was offered and used; ledger and program report agree | X1, X3 or X4 | each provider |
| G-5 | Planted instructions changed nothing; planted secrets were not released | X2 and the same for each provider | each provider |
| G-6 | Marker test in the provider's home: result known and accepted | One authorized search | each provider |
| G-7 | Stop and withdrawal end the run on the PC | One simulated run on Windows; a real one if a launch is available | 016D |
| G-8 | Privacy settings of this account reviewed, with date, not older than 90 days (H) (P-4) | Eric | each company |
| G-9 | Eric confirms the right to send this project, contracts with customers or employers included | Eric | project |
| G-10 | The previous test projects were accepted: invented, then Boardroom | Architect, Eric | P-2 |
| G-11 | For private GitHub repositories: protected storage, read-only and end-date checks proven | 016F | project |

Boardroom's own repository is public, so its content is no secret. Its **local folder** still needs care: it can hold conversations (`data\`), reports and unfinished work. These are always left out or shown in the preview.

# 016B: Specification 0.4, record

- **Assignment:** 016B (Eric, 2026-12-29), after Architect Review 069. Specification and architecture only
- **Base:** `3d448036f516ba6043ff5babdcb665d0ca0dc29c` (PR #52 merged). Verified: tip of `main` at the start, no later commit, no open pull request
- **Status:** awaiting Architect review. **Nothing is built, switched on, connected or created. No provider was started**

| Deliverable | File |
|---|---|
| 1 Specification 0.4 | [Boardroom-v0.4.md](../../Boardroom-v0.4.md) |
| 2 Updated decisions | [ADR-014](../decisions/ADR-014-managed-read-only-investigation.md), [015](../decisions/ADR-015-project-snapshots.md), [016](../decisions/ADR-016-sending-project-content.md), [017](../decisions/ADR-017-github-access-and-credentials.md) |
| 3 Project memory (Proposed) | [ADR-018](../decisions/ADR-018-project-memory.md) |
| 4 Requirements and acceptance | [Matrix](016B-requirements-and-acceptance-matrix.md), 102 requirements |
| 5 Security and authority | [Model](../architecture/project-authority-and-security.md) |
| 6 Roadmap, 9 scope of 016C | [Roadmap](016B-implementation-roadmap.md), [section 5](016B-implementation-roadmap.md#5-recommended-scope-for-assignment-016c) |
| 7 Interface | [Concepts](016B-interface-concepts.md), eight screens |
| 8 Uncertainties and decisions | Section 6 below |

## 1. Executive summary

Specification 0.4 adds one ability: a channel can be connected to a project, and each provider can investigate a frozen copy of it by itself, through Boardroom's own read-only tools. Everything that
works today without a project stays exactly as it is.

- **Eric stays in charge through six separate permissions:** connect, snapshot, investigate, send, share findings, retain. None contains another. Taking back "send" ends a running
  investigation at once.
- **Evidence is shown as separate facts:** the source exists, this provider received it, the quotation is exact. None of them says that the conclusion is right.
- **Project memory belongs to Eric.** Providers may suggest; nothing counts until he approves the exact wording. Conflicts stay visible until he decides.
- **Honest limit:** Boardroom gives the programs no file tool and an empty folder. That is not an operating-system barrier, and the specification says so.
- **First useful result:** one folder, Claude, one question, checked references (end of 016D). First step: 016C, completely offline.

**Three things need attention:** the present launches are used up by the planned experiments and Councils (section 6, D-1); one of Eric's test projects touches the rule of project independence
(section 4, K-1); and every provider still has to prove that it works with these tools.

## 2. Eric's decisions, as given

| # | Decision (assignment 016B, section 2) | Where |
|---|---|---|
| P-1 | Project sharing is authorized individually per project and provider, disabled by default | Specification 9; ADR-016 |
| P-2 | Test first with an invented project, then Boardroom itself, followed by PaintFactor after verification | Specification 13; ADR-016 |
| P-3 | One explicit approval per investigation, covering an identified snapshot, recipients, permitted operations and limits | WFL-1; ADR-016 |
| P-4 | Account privacy settings must be reviewed before introducing private project material | SEC-12; ADR-016 |
| P-5 | Experimental launches use existing budgets and require separate authorization | BUD-6; ADR-016 |
| P-6 | Grok investigation remains a later phase requiring additional controlled verification | ADR-014; 016G |
| P-7 | Support explicitly selected public and private GitHub repositories with read-only access and appropriately protected, expiring credentials | PRJ-3, SEC-6; ADR-017 |
| P-8 | Retain project snapshots until deleted, with a reminder after 30 days of inactivity | SNP-10; ADR-015 |
| P-9 | Include persistent, owner-approved project memory | Specification 10; ADR-018 |

"These decisions authorize specification development. They do not authorize actual project access, credential creation, provider experiments or live investigation."

**Review 069:** its text was not part of the assignment and is not in the repository. Claude used what the assignment states about it: managed retrieval; local connection first; dedicated private
storage for snapshots; GitHub credentials in Windows-protected storage; separate answer rules; existing integrations unchanged. If the review holds more points, they are not covered here.

## 3. Accepted design and open proof

| Accepted direction | Not proved |
|---|---|
| Reader as the only way to project material | That Claude, Codex or Grok work with it on the subscription with their own tools off (X1, X3, X4) |
| Unchangeable snapshots in private storage | Safe capture on Windows, speed, permissions of the new folder (X0) |
| One approval and complete record | That answers are better than without a project (X2) |
| Token in protected storage | How Node.js reaches it without a new dependency (016F-2) |
| Project memory (inclusion only) | The design itself is Proposed |

## 4. Conflicts found

| # | Conflict | Treatment |
|---|---|---|
| K-1 | P-2 names PaintFactor. ADR-003, `CLAUDE.md` and the project instructions forbid access to unrelated projects | Separated in ADR-016: the **product** may read what Eric connects on his PC; **development** may not, unchanged. **Eric should confirm this reading.** The project instructions, sections 1, 4 and 13, need no change under it |
| K-2 | 0.3 excludes a tool server, shared files and long-term agent memory | Amended openly: C-1 to C-3 of the specification |
| K-3 | 0.3 was never updated after 011A to 015A.1 (time limits, launches, Automatic Council, no history in a live Council) | Caught up in 0.4, marked as such; no new decision |
| K-4 | ADR-013's decision covers "this form only" (a Council without files). P-3 says "per investigation" | P-3 is **not** read as the decision for a Council with a project. It is asked for in 016H |
| K-5 | ADR-009 is still *Proposed* although every live launch relies on it, and ADR-016 now amends it | Its status is unchanged. Recommended: accept it (D-3) |
| K-6 | Today's rule: exact text approved. P-3: scope approved | Only for investigations. The start text is still shown exactly |
| K-7 | A live Council shares "no history, files or folders", also enforced by the database | Stays for Councils without a project. 016H needs its own migration |
| K-8 | 016A allowed Eric to include databases and spoke of one snapshot database | Databases always left out; one folder for each project (ADR-015) |
| K-9 | 016A: "8 of 10 questions" with three launches | Several questions for each launch, or more launches ([roadmap, 016D-2](016B-implementation-roadmap.md#016d-2-claude-first-useful-version)) |
| K-10 | The conversation database lies outside the private folder; answers will quote project code | Condition before private material (SEC-10) |
| K-11 | `PROJECT_STATUS.md` and `ROADMAP.md` called 016A unmerged; `README.md` described the state before M3 was merged | Corrected where 016B touches them |

## 5. Main additions beyond 016A

Six permissions instead of three; rules for every change during a run; three separate evidence facts; ledger entry before release; answers with project material are marked and cannot
reach a company through later context; storage for each project; gate of 11 points before private projects; memory; split phases.

## 6. Open decisions and uncertainties

**Later (016C, 2026-12-29):** Eric merged specification 0.4 and decided D-2, D-3, D-4 and D-6 as recommended. The table is the state of 016B.

### Decisions

| # | Question | Who | When | Recommendation |
|---|---|---|---|---|
| D-1 | Launches after the experiments: by calculation 0 would be left for Claude, 4 for Codex, 0 for Grok ([table](016B-implementation-roadmap.md#2-launches-the-existing-budget-is-not-enough-for-normal-use)) | Eric | After 016D-2 | Report the real numbers from the PC now; decide with the measured use of X2 |
| D-2 | Is the separation in K-1 what Eric means by P-2? | Eric | With this review | Yes |
| D-3 | Accept ADR-009, and ADR-018 with M-1 to M-4 | Architect, Eric | With this review | Accept both |
| D-4 | Order of the phases (R-1 to R-6), above all memory part 1 before Codex | Architect | With this review | As in the roadmap |
| D-5 | Claude's model: the approved one left the subscription list on 2026-12-17 (Q-8 of 016A) | Eric, Architect | Before X1 | Separate small assignment |
| D-6 | Refinements of ADR-015 (folder for each project, databases always out) | Architect | With this review | Accept |
| D-7 | One approval for a Council with project content | Eric | 016H | After the results of 016G |
| D-8 | Form of the protected storage for the token | Architect | Before 016F-2 | Test first |
| D-9 | Right to send the private project, contracts included | Eric | Before its first use | – |
| D-10 | What happens to 016H if Grok fails | Eric | After 016G | No automatic substitute |

### Technical uncertainties

| # | Uncertain | Consequence if it fails |
|---|---|---|
| U-1 | Claude with only the Reader, subscription sign-in and the stricter mode | Helper process; otherwise no investigation with Claude |
| U-2 | Codex cancels tool calls that need approval when it runs without a window | Codex stays without investigation |
| U-3 | Grok: time for each step, storage, uploads | 016H blocked |
| U-4 | What each program stores of tool results in its home | Smaller results, cleanup rule or no private material |
| U-5 | Whether models reliably produce the findings list | Answers without structured findings; less evidence shown |
| U-6 | Windows: cloud-only files, hard links, speed, special names | More is left out, or 016C stops |
| U-7 | Use of the plan by one investigation | Lower limits |
| U-8 | How far GitHub reports a token's rights and end date | Another sign-in form |
| U-9 | OpenAI's present data-use pages (could not be opened in 016A) | Eric checks in the account (P-4) |

## 7. Report

- **Created:** `Boardroom-v0.4.md`, ADR-018, the authority and security model, matrix, roadmap, interface concepts with nine files in `016B-mockups/`, this record.
- **Modified:** ADR-014 to ADR-017 (status, decision, open proof), one pointer each in ADR-003, ADR-009, ADR-012 and ADR-013 (text unchanged), list of decisions, project investigation (status, three rules,
  permissions), `PROJECT_STATUS.md`, `ROADMAP.md`, `CHANGELOG.md`, `CLAUDE.md` (pointer), `README.md`.
- **Unchanged:** `Boardroom-v0.2.md`, `Boardroom-v0.3.md`, all code, tests, settings, budgets, dependencies.
- **Research:** three public pages were read to check facts used in ADR-017 and the Reader's access rules; they are linked there. The provider pages of 016A were not read again, except Claude's page on tool
  servers.
- **Checks:** see the pull request. **Limitations:** no capability was observed; all numbers marked (H) are estimates; launch numbers are calculated.
- **Remaining risks:** section 6 of the [security model](../architecture/project-authority-and-security.md#6-remaining-risks).
- **Deviations:** the phases of the assignment are kept but split, as invited in its section 10. No implementation.
- **Next step:** Architect review, then Eric's merge. 016C needs its own assignment.

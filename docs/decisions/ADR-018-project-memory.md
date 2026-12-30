# ADR-018: Persistent project memory, approved by the owner

- **Status:** **Accepted** (Eric D-3, Assignment 016C, 2026-12-29, with M-1 to M-4). Proposed in 016B; inclusion decided with P-9. Authorizes no implementation: memory 1 and 2 are own
  assignments
- **Date:** 2026-12-29
- **Amends:** specification 0.3, which defers "long-term agent memory"
- **Related:** [ADR-015](ADR-015-project-snapshots.md), [ADR-016](ADR-016-sending-project-content.md),
  [authority and security](../architecture/project-authority-and-security.md)

## 1. Context

Every investigation starts from nothing. Reasons, rejected ideas and agreed terms are lost between questions, or have to be typed again. Letting providers remember by themselves is
not acceptable: an early mistake, or an instruction hidden in a file, would become "known" and influence every later answer.

## 2. Decision

1. Boardroom keeps a memory for each project. **It belongs to Eric.** Providers have none of their own; stored sessions stay forbidden.
2. Providers may suggest entries. Only Eric changes a state. Nothing becomes established by repetition, agreement of three providers, a synthesis or time.
3. Every wording is kept with its origin. Nothing is overwritten.
4. Conflicts are preserved, not resolved by a rule.
5. Memory is separated by project and shared with a company only as listed in an approval.

## 3. Entries

| Kind | Example (invented bakery project) |
|---|---|
| Purpose and terms | "Order" means a confirmed customer order, not a draft |
| Development principle | Prices are calculated in one place only |
| Decision with reason | Discounts are applied one after the other, because the shop's receipts show it that way |
| Rejected approach with reason | Adding discounts was considered and not chosen |
| Open question | Must an old order keep its old price? |
| Accepted Council conclusion | The order workflow should be split. Accepted with the limit that the API stays |
| Project instruction | The web client is being replaced. Do not suggest improvements to it |
| Known limitation, technical debt | Import handles one supplier only |
| Milestone | Release 2 finished, online orders included |

**A "rejected approach" is approved knowledge about an idea that was turned down. A "Rejected" entry is a suggestion that Eric turned down.** The interface uses "Not adopted idea" for the first.

| Field | Content |
|---|---|
| Identity | Entry number, project, kind, title. Optional: the sources or folders it concerns |
| Wording | The text. Decisions and rejected approaches require a reason; "reason not known" is permitted and shown |
| State | One of five (section 4) |
| Origin | Eric; or provider, answer, investigation and snapshot of a suggestion; or a copy from another project |
| Dates | Created, decided, replaced |
| Sources | References with snapshot number and content hash. "None, Eric's own knowledge" is permitted and shown |
| Revisions | Every wording with number, time, author and hash |
| Relations | Replaces, replaced by, conflicts with, answers question |
| Sharing | May be left out for all or for named companies |

## 4. States

| From | To | Who and when |
|---|---|---|
| – | Proposed | A provider's suggestion, an import, a copy from another project |
| – | Owner-approved | Eric writes an entry and approves its wording in the same step |
| Proposed | Owner-approved | Eric approves this exact wording, possibly after changing it. The origin stays visible: "suggested by Claude, changed and approved by Eric" |
| Proposed | Rejected | Eric, with an optional reason. Final. The same idea needs a new suggestion, which shows the earlier rejection |
| Owner-approved | Superseded | Eric approves an entry that replaces it. Both point to each other |
| Owner-approved, Proposed | Archived | Eric: no longer useful, but not wrong |
| Archived | Its earlier state | Eric. An approved entry shows its age and changed sources before it returns |
| any | Deleted | Eric (section 8) |

**Changing an approved entry** creates a new revision with its own approval. Until then the approved wording stays valid. *Superseded* means "a different decision now"; a
revision means "the same decision, better worded". Boardroom asks which one it is.

A document in the project that says "Status: Accepted" can be the source of an entry. It is not Eric's approval of that entry.

## 5. Suggestions

- A provider suggests with a Reader tool during an investigation or in the fixed list of its answer: kind, wording, reason, references. At most 5 for each investigation (H).
- A suggestion first stays with its answer. It enters the memory as *Proposed* only if the answer was accepted and Eric chooses to keep it. It is marked as provider text and shown in a different form from approved entries.
- They are **not** available to later investigations, and other providers in a Council do not see them as memory.
- Eric decides one at a time, sees the original lines and whether the quotation is exact. There is no "approve all".
- A Council conclusion becomes an entry only through the same step. The disagreement stated in the synthesis is copied into the entry.

## 6. Conflicts

| Conflict | How it is noticed |
|---|---|
| Two approved entries | Eric or a provider reports it; same subject chosen by Eric |
| Entry and present code | A provider reports it with references. Boardroom itself only reports that a **source of the entry has changed** since approval |
| Entry and document, for example a replaced decision record | By the document's status line, or reported by a provider |
| Entry and history | Reported by a provider with commit or pull request |

A conflict stores all sides with their sources, who noticed it and when. It stays *open* until Eric chooses: entry replaced, entry confirmed ("the code is wrong"), not a conflict, or decide
later. Boardroom shows open conflicts on the dashboard and tells a provider that an entry is in dispute. **Boardroom cannot understand meaning, so conflicts that nobody reports stay
unnoticed.** The interface says "no conflicts reported", never "no conflicts".

## 7. Use in investigations and sharing

- The approved entries form a **memory version**, frozen for the investigation or the whole Council and named by its hash in the approval.
- Order of selection: project instructions, then purpose, terms and principles, then entries that concern the asked source, then the rest by title. Instructions and an index are part of the
  start text (up to 8 KB, H); the provider reads the other entries with the Reader. What does not fit is listed, never cut silently.
- *Superseded* entries can be read when a question concerns the past and are always labelled. *Proposed*, *Rejected* and *Archived* are never sent.
- Entries are given as "the owner's recorded decisions, possibly outdated". The provider is asked to report differences from the code.
- Sending needs the company's sending permission and the approval that lists memory. An entry that came from another provider's answer also needs the permission to share findings.
- In a Council an entry left out for one company is left out for all, because answers could quote it.
- An entry can guide the work of a provider. It can never change permissions, tools, limits or recipients.

## 8. Update, deletion, export

- **Exclude:** for one question, for one company, or by archiving.
- **Delete:** removes all wordings, sources and suggestions of the entry. A marker without content (number, date) remains, so that references do not point to something else. Answers that quoted
  it keep their text; Boardroom lists them. Copies already sent or exported are not affected.
- **Deleting a snapshot** keeps entries. Their references then say "content deleted" and can no longer be compared.
- **Deleting a channel** keeps entries. Their origin says "conversation deleted".
- **Deleting a project** removes its memory after a separate confirmation and an offer to export.
- **Export:** readable text and data (JSON), with states, origin and relations, after a secret check, to a place Eric chooses. Import creates only *Proposed* entries (later phase).
- **Backup:** memory is the only project data that cannot be produced again. It is copied before each change of its database form.

## 9. Storage

`projects\<project number>\memory.sqlite` in Boardroom's private folder. Revisions, state changes and relations are append-only, protected by database rules like today's
approvals. The Reader can read it for its own project only, and only the frozen version. Only a command from Eric's signed-in browser writes to it.

## 10. Risks

| Risk | Measure | What remains |
|---|---|---|
| A wrong suggestion is approved | One at a time, with original lines and origin | Eric's mistake |
| Text in a project steers a suggestion ("memory poisoning") | No use before approval, marked origin, no bulk approval | A plausible false sentence |
| Memory becomes outdated | Changed sources and age are shown | Unnoticed changes in meaning |
| Private knowledge reaches a company | Separate listing, exclusions, secret check | Eric's choice |
| Provider follows memory and overlooks the code | Request to report differences | Provider behaviour |

## 11. Alternatives not chosen

- **Memory of the providers' programs:** not visible, not separable, against the isolation rules.
- **Automatic learning with later correction:** false statements would work before anyone reads them.
- **Files in the project folder:** Boardroom never writes to a source. Export gives Eric the text if he wants it there.
- **Only the project's own decision records:** good sources, but they hold no Council conclusions, and not every project has them.

## 12. Decisions

All four accepted by Eric on 2026-12-29 as recommended.

| # | Question | Accepted |
|---|---|---|
| M-1 | Accept this design | Yes |
| M-2 | Eric's own entries may be written and approved in one step | Yes |
| M-3 | Build the first part (Eric's own entries) directly after 016D, suggestions after 016F | Yes ([roadmap](../milestones/016B-implementation-roadmap.md)) |
| M-4 | An entry left out for one company is left out for a whole Council | Yes |

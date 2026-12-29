# 016B: Conceptual interface additions

**Concepts only,** for [specification 0.4, section 12](../../Boardroom-v0.4.md#12-user-interface). Project, company, code, numbers and answers are invented; nothing here exists in the application. Look and
layout follow the present browser application and the [016A concepts](016A-interface-mockups.md), which stay valid. Source: [mockups.html](016B-mockups/mockups.html).

| Asked for | Requirement | Screen |
|---|---|---|
| Project dashboard | UI-1 | 1 |
| Connected sources | UI-2 | 2 |
| Snapshot status and refresh | UI-3 | 2 |
| Investigation scope and permissions | UI-4 | 3; approval of one run: 016A, screen 3 |
| Live investigation progress | UI-5 | 016A, screens 4 and 6, unchanged |
| Evidence viewer | UI-6 | 4 |
| Provider investigation comparison | UI-7 | 5 |
| Project memory management | UI-8 | 6 |
| Proposed memory approval | UI-9 | 7 |
| Decision history and superseded knowledge | UI-10 | 8 |

**Two changes to 016A:** its screen 2 showed sharing next to the scope; permissions now have their own page (3), so that making a snapshot and allowing a company cannot be confused. Its screen 5 showed
"found and read" as one sign; screen 4 below shows the three facts separately.

## 1. Project dashboard
![Project dashboard](016B-mockups/1-dashboard.png)

What needs Eric comes first. "Kind of project" (invented, own public, private) decides whether the evidence for private material is required.

## 2. Sources and snapshot
![Sources and snapshot](016B-mockups/2-sources.png)

## 3. Permissions
![Permissions](016B-mockups/3-permissions.png)

Nothing is selected in advance. The lower part says in plain words what the present choices allow. In the picture xAI was allowed earlier and withdrawn after the Council.

## 4. Evidence viewer
![Evidence viewer](016B-mockups/4-evidence.png)

The page says who decided each point. A changed quotation is shown beside the original.

## 5. Comparison of providers
![Comparison](016B-mockups/5-comparison.png)

"Different statements" lists what the providers wrote. Boardroom does not detect contradictions in meaning by itself.

## 6. Project memory
![Project memory](016B-mockups/6-memory.png)

"Not adopted idea" is approved knowledge about a rejected approach. "Rejected" is a suggestion that Eric turned down.

## 7. Approval of a suggestion
![Approval of a suggestion](016B-mockups/7-approval.png)

One at a time. In the example the reason has no source, so the screen does not take it over as a fact.

## 8. Decision history
![Decision history](016B-mockups/8-history.png)

## Points for review

- Words on the screen are shorter than in the specification: "Suggested" = Proposed, "Approved" = Owner-approved, "Replaced" = Superseded.
- The first version (016D-2) needs screens 2 and 4 in a small form, 3 for one company, and 016A screens 3 to 5. The dashboard starts with source and snapshot only.
- On a narrow window the right column moves below the content, as today.

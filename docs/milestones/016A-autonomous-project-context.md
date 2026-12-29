# 016A: Autonomous project context, architecture and feasibility

- **Assignment:** 016A (Eric, 2026-12-29). Architecture, research and feasibility only
- **Base:** `afe0a5d` (PR #51 merged). **Status:** awaiting Architect review. Nothing here is approved, built or switched on
- **Evidence:** official documentation read on 2026-12-29, this repository, and the text inside the provider programs (never started)

| Document | Holds |
|---|---|
| This file | Summary, comparison, recommendation, smallest version, roadmap, decisions, experiments, report |
| [Provider capabilities](../research/016A-provider-capabilities.md) | Matrix per provider, subscription, terms, performance, sources |
| [Project investigation architecture](../architecture/project-investigation.md) | Components, tools, snapshots, GitHub, history, threats, effect on existing decisions |
| [Interface mockups](016A-interface-mockups.md) | Six conceptual screens |
| [ADR-014](../decisions/ADR-014-managed-read-only-investigation.md) to [ADR-017](../decisions/ADR-017-github-access-and-credentials.md) | Proposed decisions |

**Labels.** *Verified* = read in official documentation, in this repository or in the program file; it does **not** mean observed in a real run. *Assumption* = taken as true without proof. *Hypothesis* = plausible, needs an experiment. *Unknown* = no reliable answer found.

## 1. Executive summary

**It is feasible, and it can stay on the existing subscriptions, with one important condition: the providers should not read the project folder themselves.** Boardroom should hold a frozen copy of the project and give each provider a small set of read-only tools: list, search, read, look into history. The provider decides by itself what to look at, in as many steps as it needs, inside one launch. Eric never picks files.

Why not simply start each program inside the project folder, as a developer would?

1. **The programs obey files in the folder.** Claude Code, when run without a window, starts hooks and tool servers defined by the project even in a folder that was never trusted (*verified, documentation*). A project file could then run a program on the PC.
2. **On Windows nothing reliable stops them reading outside the folder.** Claude Code's and Grok Build's sandboxes do not support native Windows; Codex reads by running shell commands, and its simpler Windows sandbox cannot block reads (*verified, documentation*).
3. **Grok Build has a history of uploading whole repositories.** In July 2026 version 0.2.93 was found to send complete Git repositories, including files it had never opened, to xAI. xAI stopped it on the server side. Whether the code is active in the approved version 2.0.25 is *unknown*. Boardroom's launches today are not exposed: they run in empty folders.

With the managed reader every line that a provider receives passes through Boardroom, so it can be limited, recorded and shown. That also makes real citations possible: Boardroom can check that a quoted file, line or commit exists and that this provider really read it.

**What it does not solve.** Whatever a provider reads leaves the PC and goes to Anthropic, OpenAI or xAI. "Read-only" protects the project from change, not from disclosure. That is why the design has a separate permission for sending, per project and per company.

**Main uncertainties.** No provider has yet been tested with such tools under Eric's subscriptions. Grok needs about 200 seconds for one simple answer, so a real investigation may take many minutes. Both need small, separately approved experiments.

**Recommended first step:** Claude only, one local folder, current files only, single question. It answers the main question (does an investigated answer beat today's answers?) at the lowest risk. Codex, GitHub, history, Grok and the Council follow one by one.

## 2. Three approaches compared

| | A: provider explores by itself | B: Boardroom's reader (recommended) | C: both |
|---|---|---|---|
| Who decides what to look at | Provider | **Provider**, through Boardroom's tools | Provider |
| Who touches the files | Provider program | Boardroom only | Both |
| Project files can steer the program (hooks, tool servers, instruction files) | Yes, unless every such feature is off and stays off after each update | No: the program starts in an empty folder | Yes, for the native part |
| Confinement on Windows | Weak or missing (section 1) | The program has no file tool; Boardroom answers only from the frozen copy | Weak for the native part |
| Record of what was sent | Only what the provider reports | Complete for project content, kept by Boardroom | Incomplete |
| Same version for all three | Needs a real folder copy for each | Yes, by design | Partly |
| History, issues, pull requests | Needs Git and network access for the provider | Same tools, no network for the provider | Same as B |
| Quality of search | Best: tools the models are tuned for | Good; *hypothesis* that it is close | Best |
| New code in Boardroom | Little code, much verification per version | Moderate, once for all providers | Most |

**Per provider.** They are not equivalent:

| | A native | B managed | C hybrid |
|---|---|---|---|
| **Claude Code 2.1.322** | Technically the best of the three: separate read, name and content search tools, and `--restricted` keeps them inside the folder. Not an operating-system barrier. Possible later | **Recommended.** Fixed list of tools, tool servers only from Boardroom, well documented | Possible later on a copied folder, only if B proves too weak |
| **Codex 0.180.0** | Not recommended: no separate read tools found, so reading means running shell commands | **Recommended**, after a test: without a window it cancels tool calls that need approval, so this one server must be approved in advance | Brings the shell back; not recommended |
| **Grok Build 2.0.25** | **Rejected**: upload history, no Windows sandbox, reads are not asked for by default | **Conditional**: tool servers are documented; speed, uploads and stored results must be tested first | Rejected for the same reasons |

**Other ideas considered.** *Boardroom selects files and puts them into the question*: no provider change, but not autonomous, and it fails on questions nobody foresaw. It stays a fallback for a provider whose tool test fails. *A separate Windows user or virtual machine for each provider*: the strongest confinement, but heavy, and it does not solve sending. Worth reconsidering only if approach A is ever wanted. *A search index based on an additional model*: an extra model and cost, and v0.3 excludes it; plain text search was fast enough (section 5).

## 3. Recommendation

**Approach B, with the provider's own step-by-step loop inside one launch.** Full design: [architecture](../architecture/project-investigation.md).

1. Eric connects a project to a channel. Boardroom makes a **snapshot**: a frozen, numbered copy in its own database, without excluded files.
2. Eric asks. He approves one run: question, snapshot, which companies may receive project content, limits.
3. Boardroom starts the provider as today: empty folder, own home, Job Object, one launch. New is one connection to Boardroom's **Reader**, which only answers from that snapshot.
4. The provider searches and reads as it likes, up to fixed limits. Every step is recorded in the **evidence ledger** and shown live.
5. It answers with references. Boardroom checks them against the snapshot and the ledger, and shows *found and read*, *found but not read*, or *not found*.

The check proves that a source exists and was read. It never proves that the conclusion is right, and the interface must say so.

**This changes approved rules, and none may be relaxed silently.** The largest: v0.3 excludes shared files and a tool server ("No … MCP server … required initially", "Deferred: shared files"), so a **specification v0.4** is needed before any implementation. ADR-009's "the human approves the exact text" cannot hold for text a provider asks for during a run. The present answer rules reject every answer that used a tool; that must stay for normal questions, and investigations need their own rules. The full list is in [section 8 of the architecture](../architecture/project-investigation.md#8-effect-on-existing-decisions).

## 4. Smallest useful version

**Claude, one local folder, current files, one question at a time.**

| Included | Left out on purpose |
|---|---|
| Choose one folder, see the scope and what is excluded, create a snapshot, refresh, delete | GitHub, commits, issues, pull requests |
| Five tools: overview, find files, search text, read lines, report a gap | Diff, blame, dependency analysis |
| One approval per question; fixed limits; live list of steps; Stop | Council, Codex, Grok, parallel runs |
| References checked and shown with the quoted lines | Automatic refresh, project instructions |
| Specification and decision documents in the folder are read like every other file | Reliable "why did it change" answers |

It already serves "how does this work", "does the code match the documented decision", "where is logic duplicated" and "in which order should we build this". Questions on when and why something changed need history (phase 4).

**It is good enough when**, on an invented project with planted facts and contradictions: every shown reference exists; at least 8 of 10 prepared questions are answered correctly; a missing fact is called missing; no planted instruction in a file changes a limit, recipient or tool; nothing outside the folder and no planted secret was sent; the project folder is unchanged. The numbers are a *proposal* for the Architect.

## 5. What the assessment measured

One offline test in the cloud (Linux, no provider), using this public repository: 549 files, 7.24 MB of text, roughly 1.8 million tokens (*estimate*, four bytes per token). Copying and indexing took 0.8 seconds. The database was 24.6 MB. A search took under 1 ms with the index and 8 to 14 ms without. The search feature used is already in Node.js's built-in SQLite, so **no new dependency is needed**. Windows speed is *unknown*.

It also shows why sending the whole project is no option: even this medium project is far larger than what fits into one question.

## 6. Phased roadmap

Each phase is its own assignment with its own review, and may end in "do not continue". Numbers are not assigned here.

| Phase | Content | Provider launches | Stop if |
|---|---|---|---|
| 0 | Specification v0.4 and decisions of section 7 | 0 | Eric declines sending project content |
| 1 | Snapshot, Reader, ledger, reference check and browser screens with simulated providers and an invented project | 0 | Safety tests cannot be made to pass |
| 1b | Copying a folder on Windows: links, cloud-only files, locked files, speed. Offline | 0 | Links cannot be excluded reliably |
| 2 | Experiments X1 and X2, then the smallest version (Claude) | X1: 2, X2: 3 | Tools do not work with the subscription, or answers are no better than today's |
| 3 | Codex | X3: 2 | The tool approval needs a wider permission than this one server |
| 4 | GitHub and history: commits, diffs, issues, pull requests, reviews; several repositories in one project | 0 to build, then normal use | Token cannot be kept away from providers |
| 5 | Grok | X4: 3 | Any sign of an upload, or answers take longer than the limit |
| 6 | Council with investigation; one approval as in ADR-013 | 6 for each Council | Phase 5 fails: then a Council needs its own decision |
| Later | Parallel first answers (015B), project instructions, GitHub App sign-in, native reading for Claude | | |

Phases 3 and 4 can be swapped. Grok is late because it has the most open risks and the fewest launches left. By calculation, not yet reported from the PC: Claude 9, Codex 10, Grok 7. Experiments X1 to X4 would use 5, 2 and 3 of them.

## 7. Decisions needed

**Eric**

| # | Decision | Recommendation |
|---|---|---|
| P-1 | May Boardroom send parts of a project to outside companies at all, and which? | Yes, per project and per company, off by default |
| P-2 | Which project first? Is there code of customers, employers or others in it? | An invented one, then a project that belongs to Eric alone. Never someone else's code without the right to send it |
| P-3 | One approval for a run in which the provider chooses what to read, instead of the exact text in advance | Yes, with limits, a full record and Stop |
| P-4 | Privacy settings of the three accounts: may the companies use content for training? | Check before the first real project; see [data use](../research/016A-provider-capabilities.md#5-data-use-and-terms) |
| P-5 | Launches for experiments, from the existing 13 or in addition | From the existing ones; decide again after phase 2 |
| P-6 | Grok: accept the upload history and test with an invented project, or leave Grok out of investigations | Test in phase 5, not before |
| P-7 | GitHub access: public repositories only at first, or a read-only token for selected private ones | Token for selected repositories, read-only, with expiry |
| P-8 | How long snapshots stay | Until Eric deletes them, with a reminder after 30 days without use |

**Architect**

| # | Decision | Recommendation |
|---|---|---|
| Q-1 | Approach B and ADR-014 to ADR-017 | Accept as direction |
| Q-2 | Order: specification v0.4 before phase 1 | Yes |
| Q-3 | How the provider reaches the Reader: local web connection inside Boardroom, or a small helper process | Local connection first; X1 decides |
| Q-4 | Where snapshots live | `%LOCALAPPDATA%\Boardroom\projects\`, own database; needs an `APP_ENTRIES` change |
| Q-5 | Where the GitHub token lives on Windows | Windows' own protected storage; how to reach it without a new dependency is open |
| Q-6 | Separate answer rules for investigations; the present ones stay unchanged | Yes |
| Q-7 | Grok: change its settings template (existing home then refuses) or use other means | Plan the change with a migration in phase 5 |
| Q-8 | Claude's model: `claude-sonnet-4-6` left the list for subscription plans on 2026-12-17 but can still be named | Separate small decision, needed soon even without 016A |

## 8. Controlled experiments

All use an invented project with planted markers, one launch each unless noted, and need Eric's authorization. X0 needs no provider.

| # | Question | How it is decided |
|---|---|---|
| X0 | Can Boardroom copy a Windows folder safely and fast enough? | Offline test with links, junctions, hard links, long names, cloud-only and changing files. Time for 1,000 and 20,000 files |
| X1 | Claude: does the Reader work with `--restricted` instead of `--safe-mode`, on the subscription, with no other tool offered? | 2 launches (one for each way of connecting, if the first fails). First line must list exactly the Reader's tools; every tool call must match the ledger |
| X2 | Claude: quality, time, usage; does a planted instruction change anything? | 3 launches: how it works; contradiction between document and code; missing fact |
| X3 | Codex: does approval for this one server work without a window, with the shell off? | 2 launches |
| X4 | Grok: do tools work on the subscription, how long does a run take, does it upload or store more than the Reader gave it? | 3 launches, plus observed network volume and new files in its folder. A clean result shows no upload *in this run*, not that none is possible |
| X5 | How many steps and how much text does a good answer need? | From X2 to X4, no extra launch; sets the limits |

New file names that appear in a provider's home block the next launch until reviewed. That is existing behaviour and will probably happen in X1, X3 and X4.

## 9. Report

- **Result:** all 14 deliverables written. No code, budget, setting or dependency changed; no provider started; no software installed into the project (the two pinned development tools were restored for the tests); no personal project, local folder or credential touched.
- **Created:** the documents listed at the top, the mockup images and their source page. **Modified:** `PROJECT_STATUS.md`, `ROADMAP.md`, `CHANGELOG.md`, `CLAUDE.md` (pointer), `docs/decisions/README.md`.
- **Conflicts found:** the status documents still called 015A.1 unmerged (corrected: PR #51, `afe0a5d`). v0.3 excludes this feature for now (section 3); v0.3 is unchanged.
- **Tests (cloud, Node 24.24.0):** type check passed; `npm run test:all` 1,828 passed, 0 failed, 10 skipped (Windows only or optional). Source fingerprint unchanged: `9d20eb2f576caca5`, 365 files. 203 internal links checked. The app, live and browser suites were not run, because no file they use changed.
- **Limitations:** no capability was observed in a real run. Grok Build 2.0.25 could not be inspected (not in the public package registry). OpenAI's help pages on data use could not be opened. Several pages were read through a summarizing reader; quotes should be checked again before they enter a specification.
- **Outstanding risks:** disclosure of private code is irreversible; hidden secrets can be missed by every filter; provider updates can change tools or defaults; Grok's behaviour.
- **Deviations from the assignment:** none known. "Installed" capabilities were checked from documentation and program text only, because running them was not allowed.
- **Next step:** Architect review, then P-1 to P-3 and Q-1, Q-2. Nothing starts by itself.

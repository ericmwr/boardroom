# boardroom
A multi-provider AI collaboration platform enabling structured conversations, independent analysis, debate and coordinated problem-solving between AI agents under human supervision.

> **Status: early development.** A local browser application runs with
> **simulated** providers. Live questions to Claude Code, Codex and Grok Build and a live
> Council work on the owner's PC, within a fixed number of launches approved by the owner.
> There is no installer yet. See
> [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Running the local application (Windows, simulated providers)

Requires Node.js 24. In a terminal in the repository folder:

1. `npm.cmd ci` (once)
2. `npm.cmd run boardroom:install` (once, and after updates; installs and
   builds the browser client in `web/`)
3. `npm.cmd run boardroom`
4. Open the **launch link** the terminal prints (once per browser). The
   application then lives at `http://127.0.0.1:4800/`.
5. Press Ctrl+C in the terminal to stop it.

Discussions are stored in `data/boardroom.sqlite`. Only this computer can
reach the application, and starting it never calls a provider.
`npm run demo` still runs the M1 terminal demonstration.

## Overview

Boardroom is a planned local application for one person on a Windows
PC. The user opens a private channel, posts a question, and watches
agents from three providers (OpenAI Codex, Anthropic Claude Code and
xAI Grok Build) answer, critique one another and summarize, with the
user able to pause, stop or intervene at any time. Conversations are
saved locally per channel.

Boardroom is designed to use the user's existing individual
subscriptions through each provider's official command-line client,
without enterprise plans or extra API spending.

## Product objectives

- **Ask** one selected agent a question.
- **Council**: independent answers from each enabled provider on the
  same frozen context, followed by critique, rebuttal and a summary
  for the user, within a fixed attempt budget.
- **Observe and intervene**: see who is speaking and what budget
  remains; pause, stop or redirect a run. Only the user starts work.
- **History**: separate channels with explicit, previewed context
  sharing and no cross-channel leakage.
- **Safety**: no unexpected billing, no automatic paid fallback, no
  credential extraction, no uncontrolled agent conversations.

Open discussion with agent-selected speakers is planned after the
first release (M5, post-MVP).

## Development status

| Item | State |
|---|---|
| Phase | M1 and M3 merged; live questions and the live Council in use (M2) |
| Current state | See [PROJECT_STATUS.md](PROJECT_STATUS.md), the authoritative status |
| Master specification | [Boardroom-v0.4.md](Boardroom-v0.4.md), approved baseline; [0.3](Boardroom-v0.3.md) and [0.2](Boardroom-v0.2.md) kept as history |
| Application | Local browser application; simulated providers by default, live ones only with `--work-root` and Eric's approval |
| Projects | Local snapshots of a folder: built in 016C, accepted on Windows. Investigation by Claude: built in 016D-1, switched off. GitHub and memory: specified only |

## Architecture

From the master specification. All of these exist. Of the project functions local snapshots exist (016C); investigation by Claude is built and switched off (016D-1).

| Component | Responsibility |
|---|---|
| Local web app (React + Vite) | Channels, transcript, composer, context preview, run controls |
| Coordinator (Node.js, TypeScript) | Turn order, input snapshots, deadlines, budgets, cancellation |
| Provider adapters | Probe, invoke and cancel one official client each; normalize errors |
| SQLite | Channels, messages, runs, attempts, events, migrations |
| Event stream (server-sent events) | Browser updates without triggering new work |

The server binds to loopback only and runs one active discussion at a
time.

## Documentation index

| Document | Purpose |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Operating instructions for Claude in this repository |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | Single authoritative project status |
| [ROADMAP.md](ROADMAP.md) | Milestones M0A–M5 with objectives and acceptance criteria |
| [CHANGELOG.md](CHANGELOG.md) | Record of repository changes |
| [Boardroom-v0.3.md](Boardroom-v0.3.md) | Master specification, revision 0.3 (historical, unchanged) |
| [Boardroom-v0.4.md](Boardroom-v0.4.md) | Master specification, revision 0.4 (approved baseline) |
| [docs/architecture/](docs/architecture/project-investigation.md) | Project investigation, authority and security (design) |
| [docs/milestones/](docs/milestones/M0-plan.md) | Milestone plans (M0 plan, M0A Windows verification guide) |
| [docs/reviews/M0/](docs/reviews/M0/README.md) | M0 review outcomes and evidence |
| [Boardroom-v0.2.md](Boardroom-v0.2.md) | Master specification, revision 0.2 (historical, unchanged) |
| [docs/decisions/](docs/decisions/README.md) | Architectural decision records |


## M0A tools (feasibility only)

Requires Node.js 24 LTS. No AI provider is started by any of these.

```
npm run diagnostics   # offline checks, sanitized reports in diagnostics-output/
npm ci                # install the two pinned development dependencies
npm test              # offline tests T1 to T32 with fake providers
npm run typecheck     # strict TypeScript check
npm run verify:windows  # all of the above in one run, with a consolidated sanitized summary
```

## Development workflow

- **Roles.** Eric is Product Owner and has final say and sole merge
  authority. ChatGPT is Architect and Project Manager. Claude is Lead
  Implementation Engineer. Grok is Independent Technical Critic.
- **Assignments.** Work is done in numbered assignments with an
  explicit scope. Each milestone goes through proposal, independent
  review, Eric's approval, implementation, testing, review,
  corrections and acceptance.
- **GitHub.** This repository is the source of truth. Claude works on
  assignment branches and opens pull requests; the Architect
  reviews them, and Claude merges the reviewed revision only after Eric's
  confirmation. See [ADR-001](docs/decisions/ADR-001-github-workflow-and-merge-authority.md)
  and [ADR-019](docs/decisions/ADR-019-merge-on-confirmation.md).
- **Environments.** Development and platform-independent tests happen
  in Claude cloud projects. Checks of installed provider clients,
  subscriptions, Windows processes and isolation run on Eric's Windows
  PC through single-command diagnostic utilities that produce
  sanitized reports. See [ADR-002](docs/decisions/ADR-002-cloud-development-and-windows-verification.md).

## Current limitations

- The application runs with simulated providers only; real provider
  integration (M2) is not implemented.
- Whether each provider permits personal scripted use of its client
  under an individual plan, and how each handles billing, is not yet
  verified.
- Windows behaviour (provider clients, process cleanup, isolation) has
  not been tested; the cloud environment cannot reach the Windows PC.
- The M0A diagnostic utility exists but has not yet been run on
  Windows.
- The first release will serve one user on one PC and will run only
  while the local server is running.

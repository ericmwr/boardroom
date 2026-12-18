# Changelog

All notable changes to this repository are recorded here. Entries
describe documents and decisions; planned application features are
listed only as plans until they are implemented.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Assignment 002 — M0A offline execution harness and diagnostics (pull request in review)

#### Added
- `package.json`, `package-lock.json`, `tsconfig.json`: Node.js 24 LTS
  target, strict TypeScript, native `node:test`; zero runtime
  dependencies; development dependencies `typescript` 6.0.3 and
  `@types/node` 24.19.5 (lockfile committed).
- `src/m0/`: offline execution harness — executable resolution,
  child-environment allowlist, billing guard, single launch path
  (`shell: false`), process-tree observation and termination (POSIX
  process groups; Windows `taskkill /T /F` with identity checks),
  attempt registry with journal, output parsers, redaction, and
  independent Council input snapshots.
- `test/fixtures/fake-provider.mjs`, `test/fixtures/crash-host.ts` and
  hand-written provider output fixtures (documented shapes; Grok
  provisional).
- `test/m0a/`: tests T1 to T24 plus diagnostic report tests.
- `tools/diagnostics/`: `npm run diagnostics` (offline checks;
  sanitized Markdown and JSON reports in `diagnostics-output/`) and
  `npm run test:report` (sanitized copy of the test output).
- `docs/milestones/M0-plan.md`: approved M0 plan (Assignment 001
  proposal preserved, with Assignment 002 decisions and review
  dispositions).
- `docs/milestones/M0A-windows-verification-guide.md`: step-by-step
  Windows verification guide.
- `docs/reviews/M0/`: review outcomes and cloud evidence.

#### Changed
- `PROJECT_STATUS.md`: PR #1 merged; Boardroom-v0.3.md approved
  baseline; v0.2 historical; Assignment 001 complete; Assignment 002
  active; M0A pending until cloud and Windows verification are
  accepted.
- `CLAUDE.md`: approved-baseline wording; M0A commands.
- `ROADMAP.md`: approved status; milestone state table; links to the
  M0 plan and Windows guide.
- `README.md`: status corrected (approved baseline; M0A tools exist;
  application still not implemented).
- `.gitignore`: `diagnostics-output/` (`node_modules/` was already
  ignored).

#### Unchanged
- `Boardroom-v0.2.md` and `Boardroom-v0.3.md` (historical
  specification texts are not edited).

#### Not implemented
- The Boardroom application (no server, database, UI, conversation
  engine or provider adapters), M0B live provider verification,
  provider version checks, ACP, and any Windows Job Object helper.

### Assignment 000.3 — repository baseline (merged in PR #1, 2026-12-18)

#### Added
- `CLAUDE.md`: repository operating instructions for Claude, based on
  the Boardroom Project Operating Instructions v1.0 and ADR-001 to
  ADR-004 (Assignment 000.3).
- `PROJECT_STATUS.md`: single authoritative project status; records
  the local Windows environment assessment as partial.
- `ROADMAP.md`: milestones M0A, M0B, M1–M4 (MVP) and M5 (post-MVP)
  with objectives, dependencies, deliverables and acceptance criteria.
- `docs/decisions/`: ADR-001 GitHub workflow and merge authority,
  ADR-002 cloud development and Windows verification, ADR-003 project
  independence, ADR-004 specification version management, plus an
  index.
- `Boardroom-v0.3.md`: master specification revision 0.3, status
  "Pending baseline review", incorporating ADR-001 to ADR-004 and a
  neutral acceptance scenario.
- This changelog.

#### Changed
- `README.md`: expanded with overview, objectives, status, proposed
  architecture, documentation index, workflow and limitations. States
  that the application is not implemented.

#### Unchanged
- `Boardroom-v0.2.md` is preserved as a historical document.

#### Not implemented
- No application code, diagnostic utilities, dependencies, frameworks
  or CI workflows exist.

## 2026-12-18 — Initial repository

### Added
- Initial commit with `README.md`.
- `Boardroom-v0.2.md`: master specification revision 0.2 ("Proposed
  revision 0.2").

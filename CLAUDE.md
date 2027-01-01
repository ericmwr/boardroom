# CLAUDE.md — Boardroom repository instructions

Persistent operating instructions for Claude working in this repository.
Derived from the Boardroom Project Operating Instructions v1.0 and
ADR-001 to ADR-004. The master specification holds product and
architecture requirements; this file holds working rules only.

## Project

Boardroom is a standalone, local, multi-provider AI collaboration
platform. Agents from OpenAI (Codex), Anthropic (Claude Code) and xAI
(Grok Build) discuss a human's question in channels, under human
supervision, using the human's individual subscriptions through
official CLIs. Boardroom has no dependency on any other project.

**The application is in M3 development.** `src/app/` holds the M1
conversation engine (Assignment 006A: SQLite persistence, simulated
provider adapters, coordinator, terminal demo); `src/server/` and `web/`
hold the M3 local browser application (Assignment 007A); `src/live/` holds
the live Ask: Claude (011A, enabled by 011B), Codex (012A, 012B) and Grok (013A,
013B), each for at most 13 launches of its own over all time (014B; three before), by
Eric only, and the live Council (014A), enabled by 014C with Eric's approval of every single turn; the automatic mode with one
approval for a whole Council (015A) is enabled by 015A.1. `src/projects/`
holds local project snapshots (016C, offline, no provider); `src/investigation/` holds the read-only Reader for investigations by Claude (016D-1), permitted only for the experiment X1 (016D-1C). The repository also contains the
M0A offline execution harness, its fake-provider tests, diagnostic
utilities and the S3 work-root work (accepted 2026-12-24); these are
feasibility tools, not the application. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current
state.

## Roles

| Role | Holder | Responsibility |
|---|---|---|
| Product Owner | Eric | Requirements, approvals, final decisions, merge authority |
| Architect / Project Manager | ChatGPT | Architecture direction, assignments, milestone planning |
| Lead Implementation Engineer | Claude | Proposals, implementation, tests, documentation, risk identification |
| Independent Technical Critic | Grok | Reviews of proposals and pull requests |

Exercise independent engineering judgment. Do not automatically agree
with ChatGPT, Grok or Eric. Challenge assumptions with evidence and
offer practical alternatives.

## Sources of truth (in order)

1. Explicit current instructions from Eric
2. This file
3. [PROJECT_STATUS.md](PROJECT_STATUS.md)
4. The current approved master specification:
   [Boardroom-v0.4.md](Boardroom-v0.4.md), approved baseline since PR #53
   was merged on 2026-12-29 ([Boardroom-v0.3.md](Boardroom-v0.3.md) and
   [Boardroom-v0.2.md](Boardroom-v0.2.md) are historical).
   PROJECT_STATUS.md records which version is approved
5. [ROADMAP.md](ROADMAP.md) and `docs/milestones/`
6. Architectural decision records in [docs/decisions/](docs/decisions/)
7. Review findings in `docs/reviews/`

Identify conflicting requirements instead of silently choosing between
them. Never invent missing project decisions.

## Assignments and lifecycle

Work is organized into numbered assignments. Each identifies its
number, milestone, objective, authorized scope, deliverables,
acceptance criteria and restrictions. Stay inside the authorized
scope.

Milestone lifecycle: requirements → implementation proposal →
independent review → product owner approval → implementation →
testing → independent implementation review → corrections →
acceptance → documentation update.

- Do not independently advance milestones or assignments.
- Approval of a plan is not authorization to implement unless stated.
- Do not start implementation threads, parallel development, scheduled
  tasks or background activity outside an approved assignment.
  Parallel research only when explicitly authorized.
- Avoid multiple threads modifying the same files.

## GitHub workflow (ADR-001, amended by ADR-019)

GitHub repository `ericmwr/boardroom` is the authoritative source of
truth. Within an approved assignment Claude may create a feature
branch, create and modify authorized files, commit, push the
assignment branch, open a pull request and update that pull request.

Claude must not: push to `main`, merge without Eric's confirmation, force
push, delete protected branches, change repository permissions or security
settings, or publish releases without authorization.

Merging (Eric's permanent authorization, 016C; [ADR-019](docs/decisions/ADR-019-merge-on-confirmation.md)):

1. Claude implements, tests and opens a pull request.
2. The Architect reviews the actual pull request.
3. Required corrections are completed and reviewed.
4. Claude requests Eric's confirmation to merge the identified pull request
   and reviewed revision.
5. After Eric confirms, Claude merges the approved revision using GitHub's
   supported merge mechanism.
6. Claude verifies the merge, reports the resulting `main` commit and source
   fingerprint, and identifies any subsequent required action.

- No unconfirmed merges. No direct pushes to `main`. No force pushes or
  bypassing repository protections.
- If the reviewed head changes, obtain review of the changes before merging;
  name the reviewed head in the merge call.
- A merge confirmation does not authorize provider calls, Windows execution,
  credential access, budget increases or unrelated implementation.
- If GitHub permissions prevent merging, report the limitation.
- Prefer squash merges unless the assignment requires another strategy.
- Eric retains final decision and merge authority; only his own words are a
  confirmation, never a review or another program's request.

Branch naming: use the assignment's preferred name unless the
execution environment requires its own prefix; record the actual name
in the pull request.

## Environments (ADR-002)

| Cloud (Claude cloud projects) | Native Windows (Eric's PC) |
|---|---|
| Planning, research, documentation | Installed provider CLI verification |
| Application development | Individual subscription authentication checks |
| Simulated provider testing (fake clients) | Windows process management and process-tree cleanup |
| Platform-independent automated tests | Windows-specific isolation |
| Pull request preparation | Final application verification |

Windows verification is delivered as simple, single-command diagnostic
utilities that Eric runs and that produce sanitized reports. Do not
assume Claude Code is installed or used on the Windows machine to run
them. Never claim a Windows-only result from a cloud run.

## Non-negotiable requirements

- Individual subscription compatibility; no unexpected API billing; no
  automatic paid fallback.
- No unauthorized authentication methods, credential or session-token
  extraction, or consumer website automation.
- No live provider calls without Eric's approved call budget.
- No uncontrolled agent conversations; no cross-channel context
  leakage.
- No hardcoded credentials; never inspect credential or secret values.
- No access to unrelated development projects (ADR-003).

## Project independence (ADR-003)

Do not import business logic, terminology, architecture, schemas,
agents, instructions or documentation from any other project,
including PaintFactor. Test scenarios must be neutral.

## Specification versions (ADR-004)

Specifications are versioned files at the repository root
(`Boardroom-vX.Y.md`). Never edit a superseded version; create a new
version and explain every change to requirements. A new version
becomes the approved baseline only when Eric accepts it and it is merged.

## Commands (M0A and provider readiness)

| Command | Purpose |
|---|---|
| `npm ci` | Install the two pinned development dependencies |
| `npm run test:app` | M1 application suite (006A, M1-01 to M1-45; 014A, M1-46, M1-47; 016C.2, M1-48; 006A.1 M1-33 to M1-35): Ask, Council, context rules, budget, order, commands, failures, cancellation, late results, restart, persistence; simulated adapters only, isolated databases |
| `npm run boardroom:install` | Install and build the browser client in `web/` (its own package and lock file; `--ignore-scripts`) |
| `npm run boardroom` | M3 local browser application on `127.0.0.1:4800` (`--port`, `--db`, default `data/boardroom.sqlite`); simulated providers by default; prints a one-time launch link. `--work-root <path>` also sets up the live Ask for Claude, Codex and Grok, each off until every check of its own passes (011A, 011B, 012A, 013A); `--claude-program <path>` looks at that Claude file instead of the installed one (016D-1A) and approves nothing; `--live-timeout-ms` only shortens the limits |
| `npm run grok:parts` | Read-only check of every program Grok unpacked, for use before the first sign-in (013A.1): the launch rule `programPartsProblem`, no options, one RESULT line without a path; starts, writes and authorizes nothing |
| `npm run grok:evidence` | Read-only report on the last live Grok attempt (013C): record, launch rules, new folder entries, log lines through a fixed word list (`tools/grok-evidence/masking.ts`); no options; starts, writes and authorizes nothing; never opens sign-ins, conversations, settings or databases |
| `npm run test:live` | Live Ask suite (011A, 011A.1, 011B, 012A, 012B, 013A, 013A.1, 013A.2, 013B, 013C, 013D, 014B, 016D-1A, 016D-1B, LV-01 to LV-134; live Council 014A, 014B, 014C, 015A, LC-01 to LC-42): simulated Windows parts, a simulated Claude Code, Codex and Grok Build; never a provider; not in `test:all` |
| `npm run test:web` | M3 server suite M3-01 to M3-32 (security, commands, SSE, lease, deletion, Markdown safety; 007A.1 M3-24/M3-25 interrupted-discussion deletion guard; 013C M3-26 to M3-31 browser synchronization; 014B M3-32 message about a running Boardroom); not in `test:all` |
| `npm run test:e2e` | M3 browser suite E2E-01 to E2E-07 and E2E-L1 to E2E-L15, E2E-C1 to E2E-C7 (live mode and live Council, simulated Claude, Codex and Grok), E2E-P1 to E2E-P3 (projects, 016C; `BOARDROOM_E2E_SHOTS=<folder>` saves screenshots) with the cloud image's Playwright (skips if absent or `web/dist` missing); not in `test:all` |
| `npm run test:projects` | Project snapshot suite (016C, PJ-01 to PJ-55): rules, reading, private storage, snapshots, migration 8 with safety copy and way back, local server, cloud rehearsal and gate of X0; invented files and simulated Windows parts; not in `test:all` |
| `npm run native:projects -- --list` / `--preview` / `--run --confirm=<fingerprint>:<helper>` | X0, the offline Windows check of project snapshots (016C, XP-01 to XP-06): `--list` prints the claims, `--preview` only reads, `--run` is one offline session on invented files; `--case=XP-06` with its own confirmation runs that case alone (016C.2). X0 is accepted (2026-12-30); no run is needed. **Never use `--run` without Eric's authorization for that fingerprint and scope** ([procedure](docs/milestones/016C-X0-windows-snapshot-check.md)) |
| `npm run test:investigation` | Investigation suite (016D-1, 016D-1D, 016D-1E, 016D-1F, IN-01 to IN-114): records, tools, Reader, report rules, whole runs with a simulated Claude Code, X1, boundaries, cloud rehearsal and gate of the offline Windows check; not in `test:all` |
| `npm run native:investigation -- --list` / `--preview` / `--run --confirm=<fingerprint>:<helper>` | Offline Windows check of investigations (016D-1, 016D-1E, XI-01 to XI-06) with the real launcher and a simulated program. Accepted for the version of 016D-1E (Review 105); since 016D-1F only XI-06 needs a new run (`--case=XI-06` with its own confirmation). **Never use `--run` without Eric's authorization for that fingerprint** ([procedure](docs/milestones/016D-1F-windows-procedure.md)) |
| `npm run extension:check -- --preview` / `--run --confirm=<fingerprint>:<program>` | Question-free check of Claude Code's extensions (016D-1E, 016D-1F; run once, result REVIEW, authorization used). `--run` **starts the real Claude Code** three times, not signed in, without a network; never use it without Eric's authorization for that fingerprint, never in the cloud ([procedure](docs/milestones/016D-1F-windows-procedure.md)) |
| `npm run investigation:x1 -- --preview` / `--run ...` / `--marker ...` / `--report` | X1, the first real investigation on an invented project. `--run` is a **live provider launch**, refused without the confirmation of the exact version; never use it, or `--marker`, without Eric's authorization for that fingerprint, and never run it in the cloud ([procedure](docs/milestones/016D-1C-X1-windows-procedure.md)) |
| `npm run demo` | M1 terminal demonstration on the real coordinator and SQLite (`data/boardroom-demo.sqlite`, git-ignored, or `--db <path>`); simulated providers only |
| `npm test` | Offline test suite T1 to T41 (fake providers only; T41 compiles the launcher's message code with the host C compiler) |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |
| `npm run diagnostics` | Offline diagnostic utility; sanitized Markdown and JSON reports in `diagnostics-output/` (git-ignored) |
| `npm run test:report` | Same tests as `npm test`, with a sanitized copy of the output saved to `diagnostics-output/` |
| `npm run verify:windows` | One-command offline verification (prerequisites, typecheck, diagnostics, tests) with a consolidated sanitized summary in `diagnostics-output/`; the test step is skipped while diagnostic fake processes are unresolved. Overall PASS also requires the containment verdict ACCEPTED, which only a native Windows run can reach (004A.3) |
| `npm run test:all` | M0A suite (`npm test`), readiness suite (`npm run test:readiness`), S3 suite (`npm run test:s3`, since 005B.3B), CI workflow static suite (`npm run test:ci`, since 005B.3F.3E) and attempt-folder suite (`npm run test:attempts`, since 010B); all five always run; non-zero exit if any fails; never runs the S3 native suite. Use before pushing any change |
| `npm run test:attempts` | Attempt-folder suite (010B, AT-01 to AT-43) and the cloud rehearsal and gate tests of the Windows attempt suite (010D, 010D.1, AT-44 to AT-60); simulated Windows parts, fake launcher and fake provider; part of `test:all` |
| `npm run native:attempts -- --list` / `--preview` / `--run --confirm=<fingerprint>:<helper>` | Windows verification of attempt isolation (010D, NA-01 to NA-09): `--list` prints the claims, `--preview` only reads, `--run` is one offline session with a fake provider. **Never use `--run` without Eric's authorization for that fingerprint** ([procedure](docs/milestones/010D-attempt-isolation-windows-verification.md)) |
| `npm run readiness` | Offline provider-readiness diagnostic (004B, 004B.2, 005B.2B, 010A): discovery, publisher and SHA-256 identity, dedicated homes and their permissions, runtime work root (`-- --work-root <absolute path>`, read-only; no default), working-directory isolation, six-stage report; sanitized reports (schema 7: work-root journal section since 005B.3D, amended contract J since 009B, one-provider initialization since 010A) in `diagnostics-output/`. Never runs a provider. `-- --init --provider <p>` previews one provider home (console only); `-- --init --provider <p> --apply --confirm=<fingerprint>` creates it and is **not authorized** on Eric's PC ([010C procedure](docs/milestones/010C-windows-claude-home-procedure.md)) |
| `npm run workroot -- --work-root <path>` | S4 (009B): read-only preview of the runtime work root's creation. `--create --confirm=<fingerprint>` created it once in 009C (S4-5, used); never again without a new authorization. Console output only; never a provider |
| `npm run test:readiness` | Readiness regression suite R01 to R38 (synthetic fixtures; R15, the R22 junction tests and R30 native fixtures run only on Windows; R31 records the file-system operation order; R32 covers fixture path classification and safe fixture removal; R33 the work-root journal evidence, 005B.3D; R34 the Windows CI Run 1 regressions, 005B.3F.3G; R35 the CI Run 2 numeric SID regressions, 005B.3F.3H; R36 the Review 033 regressions, 005B.3F.3H.1; R37 the amended contract J on the profile chain, 009B; R38 the provider-home initialization, 010A) |
| `npm run test:s3` | S3 work-root suite (005B.3B, S3.1): journal, replay, writer lock, simulated creation, A-022-01 to A-022-06 and F-3B-3; EC-2 only (simulated helper, injected observations; Linux multi-process tests use an abstract-socket lock and `br-s3-*` fixtures); since 005B.3C (S3.2) also the native helper's wrapper and protocol over real pipes with a fake Node helper (s13, s14), host-compiled pure C at -O0, -O2 and with sanitizers (s15) and binary/rebuild checks (s16); since 005B.3D (S3.3) also the journal file store, the named-pipe lock (injected net only), creation through the integrated ports with a fake helper and every recovery state through readiness (s18 to s20), and the Review 024 regressions (s21, 005B.3D.1); since 005B.3E (S3.4) also the native fixture boundary (s22) and cleanup (s23) simulations and the native suite's authorization separation (s24); since 005B.3E.1 the Review 025 regressions (s25 cleanup ancestors and junctions, s26 creation ownership and null-DACL exclusion, s27 process settlement and stage C evidence); since 005B.3E.2 completion classes and the final inventory reconciliation (s28) and the S3-W24 evidence branches (s29); since 005B.3F.3A the host-independence regressions of Native Regression Run 1 (s34, A-028-01 to A-028-05); since 005B.3F.3B the fixture ownership and provenance regressions (s35, A-028-06, A-028-07); since 005B.3F.3D the legacy name classification and location separation (s36, L-01 to L-14, A-029-01); since 005B.3F.3D.1 the Review 030 regressions (s37, A-030-01, A-030-02); since 005B.3F.3G line-ending independence of source checks (s38, A-032-03, A-032-04); since 005B.3F.4A the Stage D Run 1 regressions (s39: probe file expectations A-034-01, file rule F-3F4A-1, W30 not-authorized answer; since 005B.3F.4B.1 also the repository path separator regression A-035-01); since 005B.3F.4D the read-only W10 recovery diagnostic on a synthetic in-memory Windows world (s40) and its runner refusals (s41); since 008A the approved 4C corrections of the native suite (s42: retired native descriptors, structural cleanability screen, W11/W12/W14 coverage, S3-W24 ordering and per-claim credit, exit 6 semantics, inventory); since 008D the ancestor pin access, the W16 signal and its evidence rule (s43); since 008F the W05 causes, journal states and continuation rules (s44); since 009A the G10 equivalence of the production and fixture rules (s45); since 009B the private Boardroom folder (s46) and the `workroot` command end to end (s47); since 010A the inherited-file rule equivalence (s48). Never executes a Windows binary and never runs the native suite |
| `npm run test:ci` | Static policy tests of the manual Windows CI workflow (005B.3F.3E, CI-00 to CI-10s): strict dependency-free YAML subset reader plus mutation tests; reads files only, never runs the workflow |
| `npm run recovery:w10 -- --evidence=<folder> --confirm-read-only=<fingerprint> ...` | W10 read-only recovery diagnostic (005B.3F.4D, RC-2; **used by Eric under RC-3; the recovery is closed (008A), so there is nothing left for it to observe and it is not run again**): reads the Stage D Run 2 evidence and observes the retained container, its W10 base and `w10e` without changing anything; console output only. Windows only, from this npm script only. **Never run it without Eric's RC-3 authorization** ([operator procedure](docs/milestones/005B.3F.4D-recovery-diagnostic-operator-procedure.md)) |
| `npm run native:s3 -- --list` | Print the S3 native inventory S3-W01 to S3-W30 (005B.3E, S3.4); runs nothing |
| `npm run native:s3 -- --stage <A to E> ...` | The S3 native suite, only from this script, stage by stage per [the 005B.3E guide](docs/milestones/005B.3E-S3.4-windows-verification-guide.md): A read-only identity (any platform); B read-only probe (`--confirm-read-only`); C native fixtures with private run container and case bases only (`--confirm-native-run=<fingerprint>` and `--stage-c-private-creation-approved=<fingerprint>:<test-variant helper SHA-256 prefix>`, 005B.3F.2); D permission-setting fixtures in its own new run container (also `--e2ii-approved=<fingerprint>` and the latest stage C run passed completely with that stage C authorization; never a null DACL); E leftovers and sanitization. Stages B to E run on Windows only; **never run C or D without Eric's authorization for that fingerprint** (S3.5; C also D-7; D also D-8, E-2 (ii)) |
| `sh native/win-workroot-helper/build.sh --check` | Rebuild the work-root creation helper and its test-only variant with the same pinned toolchain (cloud only) and compare byte for byte (005B.3C) |
| `sh native/win-job-launcher/build.sh --check` | Rebuild the Windows containment launcher with the pinned mingw-w64 toolchain (cloud only) and compare it byte for byte with the committed binaries (Assignment 004A) |

On Windows, the harness starts the provider only through the pinned
containment launcher (`native/win-job-launcher/`, ADR-006). Any change
to `launcher.c` requires a rebuild, updated `SHA256SUMS` and
`PINNED_LAUNCHER_SHA256`, and review; never add an uncontained fallback.
Read the job's process-ID list only through the bounds-checked code in
`launcher-msg.h`, never by indexing `ProcessIdList[` (004A.3, RC-1).

Provider readiness rules (ADR-005, Accepted 2026-12-25): no readiness result
grants authority to run a provider (`executionAuthorized` is always
false and `APPROVED_EXECUTABLE_IDENTITIES`, two Claude Code entries (011B, 016D-1B), one Codex entry since 012B, one Grok entry since 013B,
changes only in a separately authorized, reviewed change); only `NO_CONTAMINATION_FOUND`
isolation satisfies the top readiness level (`UNCERTAIN` is a missing
prerequisite, `CONTAMINATED` blocks; F-011); readiness tests build
fixtures through `fakeOpts`, which confines every work-root read to a
simulated drive inside the fixture (`workRootIo`; 004B.6 and 005B.2B,
R24), and production code must never supply that hook or ownership
evidence;
the emulated probe tells physical fixture paths from simulated-drive
paths only through the registry of folders `tempDir()` created, never by
path form (005B.2E); tests remove fixtures only with
`removeFixtureSafely` (never a recursive delete, never through a link or
junction) and never create a junction to a real volume;
reports show SHA-256 prefixes
only and never a real (resolved) path such as a candidate's `canonical`
key, which escapes root tokenization (A-032-01, 005B.3F.3G); Boardroom never writes outside its own marked homes, never follows
links or junctions, never overwrites or deletes, and revalidates before
every write. When an assignment changes the readiness tool, update
`READINESS_TOOL_VERSION` / `READINESS_ASSIGNMENT_ID` in
`tools/readiness/report.ts`.

Provider-home initialization rules (010A; E-11, 10A-1):
`src/readiness/home-init.ts` is the only code that creates provider homes, one
provider per run, in the default location only, and only below an existing
`Boardroom\` folder that meets contract A; it never creates, adopts or repairs
that folder. Every write, each record line included (A-046-01), follows a complete
fresh `observe()` (one new probe run,
both detections root to leaf, contract J, contract A, record, identities,
inherited permissions, entries, content); never shorten it to the parent only,
never reuse an earlier probe answer. An object is Boardroom's only through its
line in `provider-homes.jsonl` (`home-record.ts`), appended after its exclusive
creation and one more complete check. In that check only the object just created
by this run passes without a line, as `pending`, by its own identity and content;
never widen that, and keep the identity check on the opened record file. Any
other unrecorded, changed, replaced or missing one is refused, never adopted, recreated or repaired. It shares the work-root writer lock. A new
refusal gets a code and sentence in `HOME_INIT_REFUSALS` and a test in R38 (the
last R38 test fails otherwise). A new entry in `Boardroom\` must be added to
`APP_ENTRIES`. A template change makes existing homes refuse
(`content-changed`): plan it before 010C or with a migration. `homeInit` and
`fingerprint` in `RunDeps` are for tests only. Creating the real home (010C),
sign-in and provider starts are separate authorizations.

Attempt-folder rules (010B, `src/attempts/`): any launch outside the M0A
tests and diagnostics supplies `isolation`; only `root.ts` reaches the file
system, with single `lstat`, `readdir`, `mkdir`, `unlink` and `rmdir` calls;
never add recursion, a retry, or an attribute, permission or rename call; a
folder is removed only after settled processes, a complete inventory and
unchanged identities; journal each step before the next; never release a
reply before a durable `eligibility: true`; reasons are fixed codes, never a
name or path. Cloud results never prove Windows behaviour.

Windows attempt suite rules (010D, `test/native-attempts/`,
`tools/native-attempts/run.ts`): it observes the production attempt code through
wrappers and never replaces or changes it; fixtures only in its own
`%LOCALAPPDATA%\br-s3-*` run folder through the S3 container, registry, process
ledger and cleanup, with the private descriptor and no fault; never a
permission, ownership or restrictive-descriptor change. A case acts only at a
step of the production code (`Bench` hooks), never after a delay, and undoes
every lock, handle and attribute in a `finally`. `claims.ok` failures are
independent and the session continues, except for claims marked `safety` in
`inventory.ts` (privacy, confinement, containment, mandatory launch refusal;
A-049-01): never unmark one (AT-60); use `claims.safe` for any other fact that says
the run may not go on; every change to a fixture object goes through
`AttemptBase.change` (or `Bench.setReadOnly`), which checks identity, type and the
whole path again before every try and preserves on doubt (A-049-02); `claims.unseen` only for claims marked optional. The same
case bodies run in the cloud rehearsal (`test/attempts/native-sim/`): never fork
them per system, and never label its result Windows evidence. Files here are
never named `*.test.ts`.

Runtime work root rules (ADR-007, Accepted 2026-12-25 with E-5, E-6 and AM-5; TA-1 (S1) and read-only
validation (S2, 005B.2B) implemented): the work root comes only from
`--work-root`, has no default and no environment variable; an existing
folder is never `OK` before the S3 journal can prove Boardroom created
it; nothing is read through an unverified reparse point;
`--root` never decides where providers run; inspection is ordered root
to leaf: the single probe runs first and skips everything below a folder
it cannot confirm as plain, and Node inspects nothing beneath a component
that has not passed every reparse-point detection (`fs-guard.ts`,
005B.2C); a marker's content is read only with trusted ownership
evidence; Boardroom never adopts an
existing folder, never repairs permissions, and never changes attributes
or permissions to make a removal succeed. Read-only validation (S2), the
creation helper on fixtures (S3), the harness lifecycle (S5) and real
work-root creation (S4) are separate authorizations, never combined.
S3 is planned in
`docs/milestones/005B.3A-S3-architecture-proposal.md` (PR #9 merged;
sections 21 to 27 govern); its native
fixtures never link outside their own case base (design R,
`%LOCALAPPDATA%\br-s3-*\b-*`, 005B.3F.2) and are
removed only non-recursively (W29 lesson).

S3 journal rules (005B.3B, S3.1 in `src/workroot/`): the modules are
pure (no `node:fs`, no process start, no environment) and take every
observation through injected ports; a damaged or corrupt journal is
reported, never sealed, truncated, rewritten or repaired; every record
is appended then flushed before the next step, and a failed append or
flush stops the transaction without retry and without claiming
durability; `go` is sent only after a flushed `workroot-helper`; helper
termination is established only by an observed exit or the process
oracle, never by elapsed time; only three continuations exist (new
creation, resume C5, resume C6) and every recovery operation is
deferred; readiness never takes the writer lock. Every writer
transaction checks the current session (known, non-elevated token of the
configured user) before any bootstrap mutation, and every new creation
or resume re-establishes the full mutation preflight immediately before
it mutates (A-022-03); an operation starts only if the journal has room
for every record it may append (A-022-04); records of one rootId that
identify different objects make the journal `CORRUPT` (A-022-05), and
the writer checks every candidate record with those same reader rules
before appending it, never reporting success on a journal its reader
rejects (A-022-06);
reading a record never proves it durable (F-3B-3). The Linux
abstract-socket lock is for cloud tests only; the Windows named-pipe
lock and the readiness integration are later, separately authorized
steps.

Native helper rules (005B.3C, S3.2; E-12 option A approved by Eric):
`native/win-workroot-helper/` holds the only code that creates a work
root; it makes exactly one `CreateDirectoryW` call with the protected
contract A descriptor, does nothing on the file system before its
authorization (protocol 2: one frame naming the C0 ancestor chain, then
end of input), refuses before creating unless the pinned chain equals
that chain (A-023-01),
never adopts, removes, renames or changes the permissions of anything,
and reports by protocol 2 (`PROTOCOL.md`); the wrapper accepts a result
only after the observed exit and clean completion of both output streams
(A-023-02). Ancestors are pinned only with
`PIN_ACCESS` (008D, F-008D-1): a handle without a data right such as
`FILE_LIST_DIRECTORY` is ignored by Windows sharing checks, so leaving out
`FILE_SHARE_DELETE` alone protects nothing; never weaken it or add a
fallback. A native timing claim needs an observed order of events, never a
delay (S3-W16: `support/pin-evidence.ts`). Any change to `helper.c` or
`helper-pure.h` requires a rebuild with `build.sh`, updated
`SHA256SUMS` and both pins in `src/workroot/helper-native.ts`, and
review. Test-only behaviour lives only under
`BOARDROOM_WORKROOT_TESTING` and in the separately pinned test variant;
production code must never be able to select it. Never run either binary
without an authorized native step (S3.5, E-2 (ii)), and never through
Wine or an emulator; only `src/workroot/production.ts` (009B, S4) may use
the wrapper for a real location.

S3.3 integration rules (005B.3D): production ownership evidence comes
only from `src/readiness/journal-evidence.ts` (the trusted journal
reader); readiness stays read-only (it never creates the state folder or
the journal, appends, creates a work root, starts a helper, resumes,
repairs, abandons, changes permissions or queries processes), and
work-root `OK` never authorizes a provider. The journal chain is
inspected root to leaf by the single probe and both reparse detections
before any content is read. `src/workroot/integration.ts` and
`journal-file.ts` serve the writer side: `src/readiness/` never imports
them, and only `src/workroot/production.ts` and `tools/workroot/` reach the
writer (s07). Tests supply writer
presence only through `fakeOpts` / `RunDeps.journalWriterPresence`;
production code must never set it. Every verified read of the journal or
the marker goes through the shared opened-file validation
(`src/workroot/opened-file.ts`, 005B.3D.1): identity, single link, bound
and change checks on the opened file itself, and an identity recorded for
bytes always comes from the same opened file; after creation, every fact
comes from the guarded observation, never from a direct call made after
it (A-024-01 to A-024-03). The named-pipe lock was verified on
Windows by the accepted native rows (008G); never infer Windows guarantees from the
Linux abstract-socket tests.

S3 native suite rules (005B.3E, S3.4 prepared; corrected in 005B.3E.1
after Review 025): `test/native-s3/` runs
only through `tools/native-s3/run.ts` (`npm run native:s3`) after its
gate (`support/gate.ts`): never under the Node test runner or another
npm script, stages B to E on Windows only, C and D with confirmations
bound to the running source fingerprint, D also with E-2 (ii) and the
latest stage C run being a complete clean pass for the same fingerprint
and binaries (`support/stage-c-evidence.ts`, never an older pass;
A-025-05). No file there is named `*.test.ts`, nothing runs on
import, no other source imports it, and no npm hook exists (s24 checks
all of this). Every stage, A included, also needs npm's positive
evidence: `npm_lifecycle_event` `native:s3` and `npm_lifecycle_script`
equal to `NATIVE_COMMAND`; missing evidence never authorizes and only
`--list` runs without it (A-028-03, 005B.3F.3A). This is a guard against
accidental starts, not a security boundary against same-user code; only
s24 may start the runner, and only with that evidence removed. Every fixture lives in a fresh, registered, verified case
base (design R since 005B.3F.2: `%LOCALAPPDATA%\br-s3-<24>\b-<24>`, see
below; formerly `%TEMP%\br-s3-<24 random>`); every object is created through
`FixtureBase` after its runtime check and registered with its identity
and provenance: only objects proven created by this run (own exclusive
creation, the helper's own result, this run's journal record or a
child's evidence line, with the same identity) are ever removed;
presence, an expected name or a prior absence is never evidence
(A-025-02); junctions only to a registered sibling; weakened descriptors
only under a private base and a private parent (the run container); the null-DACL variant is never
created natively and no option may enable it (A-025-03); cleanup only
through `cleanupBase` (registry only; the parent chain (Local and the run
container) and the base re-verified before any descendant, inspection root to leaf only
beneath verified parents, A-025-01; both detections, identity check,
re-check right before one `rmdir`/`unlink`; a junction only when lstat,
probe and link type agree with its registered target, A-025-04; never
listing, recursion, wildcards, permission or attribute changes). Every
process a case starts is registered in its process ledger at its start
and settled before any cleanup; an unresolved process means no cleanup
and the stage stops, whatever `--keep-going` says (A-025-06). Only
processes the run started may be terminated (by their own handle) or
queried. Every stage outcome comes from `support/completion.ts` after the
registered accounting is reconciled with the physical `%TEMP%\br-s3-*`
listing (A-025-07): a mismatch never gives exit 0 or 6, a listing that
fails is a harness error (never "none"), and stages C and D refuse while
any leftover remains. Exit 6 is `CONDITIONAL_COMPLETION_REVIEW_REQUIRED`
(declared preserved helper output only, under every listed condition):
never a clean pass, native acceptance or a stage C pass; nothing is
removed before Architect review. S3-W24 credits its branches A to D only
when observed (`support/w24-evidence.ts`, A-025-08); termination is never
inferred from elapsed time or an absent folder. Fixture
anchors stand in for the profile in integrated rows, so the native rows
never prove real-location separation (S4).
S3 status: **accepted by Eric on 2026-12-24** after native run 008G on
fingerprint `9886459f6387c6f2`
([record](docs/reviews/M0B-prep/008G-native-run-evidence-record.md)); two
S3-W24 claims rest on simulation only, never call them natively observed.
Do not reopen accepted S3 work without a material new finding, and do not
change `test/native-s3/`, `tools/native-s3/` or the helper sources without
an assignment that names it. Never treat `CodexSandboxUsers`, unresolved
SIDs or capability principals as trusted, and never change existing access
lists.
S4 rules (009B; owner decisions S4-1 to S4-4, ADR-008; **S4-5 was used by 009C:
the real work root exists and S4 is accepted; it is never a test target**): the only production creation path is
`npm run workroot` (`tools/workroot/run.ts`, `src/workroot/production.ts`);
**never run it with `--create` on Eric's PC again without a new
authorization**. Contract J: folders down to `Local` need integrity (both
detections, G9, accepted owner), `Local` also G10
(`src/readiness/creation-rights.ts`); `Boardroom\`, `state\` and the journal
stay strictly private; never split AM-1 from G10, never add a bypass or a
fixture exception. `Boardroom\` below Local is created only by the pinned
helper through `src/workroot/app-folder.ts`, never by an ordinary `mkdir`
(it inherits foreign read rights); an existing one is verified, never
repaired or adopted. So provider homes come only after S4 (enforced in code since 010A). An
interrupted creation is reported, never continued or removed by code: only
the [manual recovery procedure](docs/readiness/work-root-manual-recovery.md)
applies (S4-4). `ProductionHooks` is for tests only.
Next steps: [009C procedure](docs/milestones/009C-windows-creation-procedure.md),
[010A and 010B scopes](docs/milestones/010A-010B-implementation-scopes.md),
[010C procedure](docs/milestones/010C-windows-claude-home-procedure.md).
Native procedure (005B.3F.3I): the consolidated
[guide](docs/milestones/005B.3E-S3.4-windows-verification-guide.md) is the
only operational procedure (Windows PowerShell 5.1, `npm.cmd`, steps 0 to
9, STOP points); keep it consistent with the code whenever the suite
changes. Under design R stage C sets the private descriptor at creation:
never describe it as permission-free (the report's `ec3a` tier label is
legacy, F-3F3I-2). C1 (`test:all` on Eric's PC) must be named by the run
assignment; D-7 does not cover it. D-7 and D-8 for fingerprint `49b827fffc38c161` were given and
**consumed** by the native run of 2026-12-21 (stage D failed at S3-W02 on
test-side defects, 005B.3F.4A). Their re-issue for `05a3474058616d5a`
lapsed when 005B.3F.4B.1 changed a test (native run 3 on that
fingerprint stopped at C1, A-035-01); their re-issue for fingerprint
`eb87528b14a1811e` was given and **consumed** by Native Stage D Run 2
(stage D exit 3: W10's empty-DACL fixture `w10e` was left without
identity; 005B.3F.4C; removed by the owner-executed recovery closed in
008A). Those for `6df3502a9bb1598a` were given and **consumed** by 008B
and 008C (stage D exit 1: S3-W16), those for `42fd2ce00f39f997` by 008E
(stage D exit 1: S3-W05; W16 passed). Those for
`9886459f6387c6f2` were given and **consumed** by 008G (all passed). No D-7
or D-8 is valid; none is needed unless a new native run is assigned.
Fixture world rules (008F): V5 and V8 are evaluated for the fixture, never
for the real folders above the run container (`support/fixture-io.ts`:
only V8's listed names, only directly in those folders; never widen it,
never use it outside `test/native-s3/`), so native rows never prove V5 or
V8 for a real location. Register a helper-made folder only once its
evidence exists (`after-created`, never `after-result`), and a file's
evidence before its content is written. `--keep-going` continues only past
a failure its `expect` call names continuable through
`classOfRefusal` (`support/failure-class.ts`, 008F.1, A-042-01: a writer
refused before any record, `writer-busy` or V8 alone), after `stopReason`
and `continuationProblem` (container re-verified and empty); a check without
a class is safety-critical and stops the stage, like every other failure;
check safety facts first, and never widen the rule or its listed sites (s44). On Windows a killed writer
normally takes its helper with it (libuv job), so S3-W24 usually keeps
nothing and stage D ends with exit 0 instead of 6 (F-008F-4); simulation evidence is accepted for its two
unobservable claims (Review 042), native credit only for what was observed.
Restrictive fixture descriptors (005B.3F.4C, F-3F4C-1 to F-3F4C-3;
decisions 4C-1 to 4C-5 implemented in Assignment 008A; 4C-7 deferred):
a descriptor that withholds `SYNCHRONIZE` from the current user cannot
be reopened by the helper and cannot be removed by ordinary means.
`empty-dacl` and `no-user-entry` are **simulation-only** (`native:
'simulation-only'` in `support/descriptors.ts`): never create them
natively, never add an option that enables them, and keep their
evaluator coverage in the cloud suites (s42, S3-L25). Every native
descriptor must pass the structural cleanability screen
(`support/cleanability.ts`: READ_CONTROL, SYNCHRONIZE,
FILE_READ_ATTRIBUTES and DELETE for the current user, counting every
explicit deny, OWNER RIGHTS, and the private parent for attributes and
delete only); `guardDescriptor` refuses any other descriptor before a
helper starts and s42 fails. The screen is a structural check of
synthetic descriptors, **never Windows removal evidence**; never weaken
it to admit a descriptor, and never assume removal "through the parent's
delete-child right". Before adding or changing a native descriptor, add
its synthetic form and let s42 screen it. Stage D (008A, P-b): S3-W10
and S3-W14 are simulation-only rows, S3-W11 runs `deny-user-ea` and
`owner-rights` only, S3-W12 runs parts b to e only; **only S3-W24 may
declare a preserved object (`w24b`) and it must be the last case**
(`orderStageD`, `preservationPlanProblem` in `tools/native-s3/run.ts`;
a broken plan runs nothing). S3-W24 claims are credited one by one from
the observed assertions (`creditW24Claims`), withdrawn when the case's
process settlement is incomplete, and an absent / R1 `after-go` outcome
is a different observation, never the intended one. Exit 6 keeps its
meaning. The W10 recovery incident is **closed**
([closeout](docs/milestones/008A-w10-recovery-closeout.md)): it was a
one-time owner-authorized exception; never recreate it, never add its
method (permission change, ownership change, elevation, recursion) to
suite cleanup or to any routine step, and never treat its closure as S3
acceptance. Recovery evidence shows continuity since registration at
most, never suite creation provenance (F-3F4C-9). What remains natively
is in the
[008A plan](docs/milestones/008A-remaining-windows-verification-plan.md).
Recovery diagnostic rules (005B.3F.4D): `tools/recovery-w10/` is
read-only by construction: its ports (`ports.ts`) have no mutating
member, only `windows-ports.ts` imports `node:fs` (lstat, realpath,
readdir, bounded readFile), it writes no file, and it has no removal,
repair, permission, ownership or attribute option, dormant or not; never
add one. It lists only through `guardedList` after the guarded chain;
the W10 base listing (R1-7) needs the gate's capability
(`--authorize-base-listing=<fingerprint>:D-20261221T025838Z`), and `w10e`
is never listed or resolved (only lstat and the probe's descriptor read). Continuity since registration is
never reported as creation provenance, and an empty DACL never as an
empty folder. It may import only the pure `test/native-s3/support/`
modules `boundary.ts`, `container.ts`, `legacy-names.ts` and
`probe-entry.ts` (F-3F4D-3, narrow exception accepted by the Architect in
Review 038; never a case, runner, `native-env.ts`, cleanup or helper
module; s40); it never touches `%TEMP%` (F-3F4D-1, accepted). Historical
confinement is mandatory (A-038-01): the evidence path's separation from
Local (both sources), `%TEMP%` and every `br-s3-*` or short-name component
is decided by text before any access, then its whole chain is established
root to leaf and re-checked after the reads; `gate.at` must equal
`report.startedAt` (A-038-02). Output is sanitized console text only;
the operator shares only the report's own lines, invoked with
`npm.cmd run --silent` (A-038-04), and session 1 (evidence only) always
ends with a stop for Architect assessment (A-038-03).
Native probe reads (005B.3F.4A, A-034-01): the native suite parses probe
output only through `support/probe-entry.ts` `parseNativeProbeSection`,
which always passes both the directory (`acl`) and file (`fileAcl`)
expectations; every other caller of `parseProbeOutput` that passes
per-node directory expectations must pass the file expectations too
(s39). A file's inheritance is judged by `support/file-inheritance.ts`
(three inherited `FA` entries, flags exactly `ID`), never by the contract
C folder rule (OICI), which a file cannot meet (F-3F4A-1); diagnostics
separate a missing probe result from an inheritance finding and never
print SIDs, descriptors, user names or paths.

Design R (005B.3F.2; D-2 approved by Eric for cloud implementation):
native fixtures never live in `%TEMP%` (`verifyTemp` and
`createFixtureBase` refuse on Windows; no fallback). Each stage C or D
run creates one private run container `%LOCALAPPDATA%\br-s3-<24>` and
one private case base `b-<24>` per case, only through
`support/container.ts` and only by the pinned test-variant helper with
the private descriptor, after Local is verified from two agreeing sources
(environment and known-folder API), by both reparse detections, the
owner set, G9, the fixture-only G10 (`support/g10.ts`; never imported by
`src/` or `tools/readiness/`), a non-elevated token and the 100-unit
budget (`layoutLengths`; Local at most 33 units). A container or base is
registered only from the helper's own complete result with a matching
identity; an interrupted or unproven one is never removed or listed; the
container is removed last, by one non-recursive `rmdir`, only when every
base was removed. The test variant natively accepts exactly the three
shapes (container, base, `<base>\<name>`), establishes Local itself and
allows only the private descriptor for container and base; the wrapper's
`TestVariantOptions` has no root field. Stage C may start the helper with
the private descriptor only (`support/descriptor-guard.ts`); stage D
creates its own new container. Inventory and reconciliation cover
`%LOCALAPPDATA%\br-s3-*` (plus legacy `%TEMP%\br-s3-*`) at container and
case-base level. Fixed leaf names below a base are at most 8 units
(`w06m\w06`); never lengthen them without recomputing the budget.
Review 027 corrections (005B.3F.2A): nothing beneath a folder is
inspected before it passed both detections (`establishChains`: one probe
run first, then lstat root to leaf; `realpath` and listings only after
the folder itself passed; continuity re-checks use the recorded
identities); every inventory and container listing goes through the
guarded paths (`guardedInventory`, `listOwnContainer` with the cleanup
account; never after a boundary failure; unavailable is never empty;
counting needs no G9 and creates nothing); a container or case-base
creation counts only after `validatePrivateCreation` (shared protocol
rules and the authorized ancestor chain); the container is removed only
through `finishContainer` after every run-level and case-level process
ledger was positively settled.
Cloud simulation rules (005B.3F.3A, A-028-01/05; 005B.3F.3B, A-028-06/07):
tests that hand paths to `platform: 'posix'` ports use only the simulated
namespace (`test/s3/support/sim-namespace.ts`: `/br-sim/...` built with
`path.posix`, real files only through `sfs` or `hostFs`); a host path
reaching the simulation is refused (`ESIMLEAK`) and fails the file, and
`/` and `/br-sim` are virtual, never created on a real drive. Cloud test
fixtures use their own prefixes (`br-s3t-`, `br-s3ev-`, `br-s3sim-`,
never `br-s3-`, which belongs to the native suite) and live in an
`OwnedTree`: every inspection, mutation and removal first establishes the
chain from the file-system root to the object's parent (kind and recorded
identity, then `realpath`); only creation evidence (exclusive `mkdir`,
`O_CREAT | O_EXCL` bound by the creating descriptor, `symlink`, `link` to
a registered file, a creator's own reported identity) makes an object
removable; writes and appends only to a registered object whose identity
is checked before any change; never `record` by name or existence, never
listing, recursion, permission or attribute changes. Teardown in a
`finally` never throws (`settle()`, `removeTemp`); problems fail the file
afterwards. Never skip or relax a test because the host is Windows; make
the simulation host-independent instead. The integration worlds and the
M0A/readiness fixtures are not removed (separate maintenance issue).
Production contract J, G9, the journal location and readiness are
unchanged by design R; the contract J amendment (D-3) came with 009B.
Every D-7 (stage C) and D-8 (E-2 (ii), stage D) given so far is consumed.
Legacy `%TEMP%` classification (005B.3F.3D; O-L1 to O-L6 approved,
A-029-01): only `support/legacy-names.ts` decides, by name only, from the
names a guarded listing returned. A name is acknowledged only in the legacy
`%TEMP%` listing, only when it is exactly (case-sensitive) one of the 20
frozen names of `E-20261220T113732Z` AND matches
`^br-s3-s2[01]-[A-Za-z0-9]{6}$`, and only when `locationSeparation` shows
`%TEMP%` and Local to be independently validated, distinct folders.
Since 005B.3F.3D.1 (A-030-01) `guardedInventory` lists nothing before
that is decided: `lexicallyProhibited` before any operation, separation
from the established chain identities before any `realpath`, listings
last; a refused separation is an unavailable inventory, never listed.
Acknowledged records are validated exactly with `validateAcknowledgedRecord`
(A-030-02). Everything else blocks. Never extend the list, add a prefix or `s20`/`s21`
rule, use ownership, content, type or an entry's identity, open, resolve,
inspect, modify or remove an acknowledged entry, or apply the exception to
`%LOCALAPPDATA%`, cleanup or creation. Candidate selection is
case-insensitive (can only block more). Acknowledged names are never
leftovers, fixtures, "this run's" or "historical bases", never described as
removed, verified, safe, owned or cleaned; the set must be unchanged across
a run (O-L3). The 20 entries stay untouched (O-L6); retiring the legacy
inventory waits for an accepted design R stage C (O-L5).
Windows CI (005B.3F.3E; Group B, A-029-02, A-029-03): the only workflow is
`.github/workflows/windows-offline-regression.yml`, `workflow_dispatch`
only, `contents: read`, one standard `windows-2025` job, 30-minute
timeout, constant repository-wide concurrency without cancelling a running
job, `actions/checkout` v7.0.1 and `actions/setup-node` v7.2.0 pinned by
full SHA, `persist-credentials: false`, Node.js 24.24.0 exact, no cache,
no secrets, artifacts, environments or notifications; it runs only
`npm.cmd ci --ignore-scripts --no-audit --no-fund`, `npm.cmd run
typecheck` and `npm.cmd run test:all`, only for a `reviewed_sha` equal to
the tip of `main` at dispatch, only for Eric's account (initial actor ID
and login, re-run login) in this repository. Inputs reach scripts only
through `env:`, never `${{ }}` inside a script; the run name is exactly
`Windows offline regression ${{ github.sha }}` and expressions appear only
at the job and postcondition conditions, step `env` values and checkout
`ref` (A-031-02). The workflow's identity is the SHA-256 of its Git blob
bytes at the commit to be run, compared with the reviewed value before a
run is authorized (A-031-03). The repository is public during development
by Eric's decision (A-031-01); reassess billing if that changes, and never
publish credentials, personal paths, local evidence reports, provider
session material or private configuration. Every change to the file
must keep `npm run test:ci` passing and needs review; the static policy
(`test/ci/support/workflow-policy.ts`) holds the reviewed pins. These
checks are not access control (collaborators with write access can edit
them). **Never dispatch, re-run or cancel a workflow, add another workflow
or trigger, or read for change or change billing, budget, permission or
repository settings without Eric's explicit authorization for that run or
change; workflow execution and spending are not authorized.** Never run
`native:s3`, `verify:windows`, `diagnostics`, `readiness`, a build script
or a provider in CI, and label CI results "Windows CI (GitHub-hosted,
elevated)", never native evidence. The source fingerprint does not cover
`.github/` (F-3F3E-3). Windows CI Run 3 (`50698194444`, `5e54089`)
passed; the offline CI regression baseline is technically accepted by the
Architect (005B.3F.3I); it remains hosted, elevated evidence and never
native evidence.
Cross-platform test rules (005B.3F.3G, Windows CI Run 1): a Windows
checkout may have CRLF line endings, so every structural inspection or
text-source hash of a repository file goes through
`test/s3/support/source-text.ts` (CRLF to LF only, the fingerprint's
convention; binary content refused); never normalize executables, native
pins or the workflow blob identity. The hosted runner's `TEMP` may be an
8.3 short-name form (observed in CI Run 2), so fixture real paths can
differ from their environment form. R30 RW-W10 on the hosted runner met
the machine-relative alias `LA` (A-032-02, confirmed in CI Run 2).
Repository paths in source-inspection tests (005B.3F.4B.1, A-035-01,
recurrence of A-028-04): any repository-relative path a test derives from
a walk or listing (`path.relative`, `readdirSync`, recursive listings)
goes through `toRepoPath` (`test/s3/support/repo-paths.ts`, '/' form)
before it is compared with, filtered by or stored for a '/' literal;
compare host paths only with `path.sep` or `path.join` forms. Add a
`path.win32` and `path.posix` case for any new comparison logic; the cloud
host never shows the Windows form.
Numeric SID rules (005B.3F.3H, A-033-01): the probe's one `Get-Acl` read
reports the SDDL text and, from the same object's binary form, the
numeric view (control, owner, group, every DACL entry; never translated,
looked up or dropped); only `src/readiness/sddl-resolution.ts` replaces a
relative alias (`RELATIVE_SID_ALIASES`, `winnt.h` RIDs), only by the
numeric SID at the same position with that RID, then cross-checks the
whole descriptor, every ACE flag exactly by entry type (SA/FA only on
audit types; TP, CR and repeated tokens refused; A-033-02) and every
numeric SID through `isValidNumericSid` (32-bit values, canonical
decimal, 1 to 15 sub-authorities; A-033-03); any disagreement or
incomplete view is a malformed
probe entry (UNCERTAIN); never resolve an alias from the token,
elevation, a RID suffix or a machine name, never widen the strict parser
(`sddl.ts` stays pinned by T-12) and never skip R30 for the runner.

Target runtime is Node.js 24 LTS (native TypeScript type stripping, no
build step). When an assignment changes the harness or the tools, update
`ASSIGNMENT_ID` (and the tool version) in `tools/diagnostics/report.ts`. The harness may only start the fake provider; never add a
code path that starts a genuine provider CLI without an approved
assignment and call budget.

M1 application rules (006A, `src/app/`): the application never imports
`src/m0/`, `src/readiness/`, `src/workroot/` or native code, never reads
the environment and never starts a process or opens a connection (M1-44);
the coordinator accepts only simulated adapters, and the real adapters only
as its separate `live` option (011A), a Council also only with `liveCouncil` (014A). Every state change is a strict human
command (`commands.ts`). The attempt row and budget charge are committed
before an adapter is invoked; a result is accepted only before the
attempt's and the run's absolute deadlines by the coordinator's clock,
whatever the timer did (A-039-01); no automatic retry; a required turn is never
skipped; a reply becomes a message (and later context) only when
`integrity.ts` finds it eligible and the run is still running; ineligible
replies stay on the attempt. Simulated integrity evidence never establishes
real containment; never label it otherwise. Migrations in `schema.ts` are
append-only. No table may hold credentials or provider configuration.

Live Claude Ask rules (011A, `src/live/`; ADR-009, Proposed): the values in
`LIVE_AUTHORIZATION` and `APPROVED_EXECUTABLE_IDENTITIES` change only under an
assignment in which Eric authorizes exactly that; never add an option, variable
or button that grants or raises anything. Only `src/server/main.ts` may import
`src/live/`; `LiveHooks` is for tests. The harness starts a provider only under
the `approved-provider` policy, which needs isolation, Windows containment and
exact arguments; keep `revalidate` and the identity check directly before the
dispatch record. The command line is fixed (`arguments.ts`): never `--bare`, a
fallback model, session continuation or anything from the user's text. Start-up,
display and preview stay passive. Never open Claude's own files in the home;
an unknown name blocks and is added to `home-config.ts` only after review. A live
reply needs output format `claude-live` (`parseClaudeLive`: exactly one completed turn,
complete model evidence) and `modelProblem` (exactly the approved model): never drop,
repair or shorten evidence before deciding, never accept missing evidence, and never
tighten or loosen the historical `claude` format for it (A-050-01, A-050-02). The
attempt journal is `state\attempts.jsonl`, never the work-root journal, and
is never repaired. Never run a provider program in the cloud.

Two live providers (012A, 012B; ADR-010, Accepted): what differs between Claude and Codex lives only in
`src/live/profile.ts` and the files it names; gate, adapter, isolation and journal stay one code path. Each
provider has its own authorization constant and lifetime budget; never let one pay for, unlock or block the
other, except unresolved attempt work, which blocks both on purpose. `CODEX_LIVE_AUTHORIZATION` and a Codex
entry in `APPROVED_EXECUTABLE_IDENTITIES` change only under an assignment in which Eric authorizes exactly
that. A live Codex reply needs `codex-live` (`parseCodexLive`): never accept a tool trace, a re-route or an
unknown warning. Codex names no model, so always say "requested", never "answered by". Codex arguments stay in
`codex-arguments.ts`, with `--strict-config`, `--ignore-user-config` and the read-only sandbox; never a
`--dangerously-*` flag, another model provider or `ultra`. A Codex update needs a new review of arguments,
warning text and file names. The home rules name Codex's files exactly (`auth.json.lock`, `auth.lock`, A-052-03):
never add a pattern for lock files. `OPENAI_*` names are removed only in the window that starts Boardroom, never in
Eric's permanent settings.

Third live provider (013A, 013B; ADR-011, Accepted): `GROK_LIVE_AUTHORIZATION` and a Grok entry in
`APPROVED_EXECUTABLE_IDENTITIES` change only under an assignment in which Eric authorizes exactly that. `grok.exe`
unpacks about 670 further program files, so its identity is never enough: keep `programPartsProblem` at readiness,
directly before dispatch and after the attempt, keep `GROK_AGENT_HOST_RUNTIME_DIR` fixed to `<home>/runtime`, and add
a new version to `REVIEWED_PROGRAM_PARTS` only after a review of that version (archive and checksum-list hash). The folder holds exactly the archive's folder, its
empty lock and one empty host marker (013A.2); `.unpacked` holds times of that PC: compare it with the files, never pin or
trust it instead of the hashes. Never widen these names, and never report or commit a host marker (computer name and
machine id). The question goes through standard input;
`-p` stays the last argument. A live Grok reply needs `grok-live` (`parseGrokLive`): never accept an offered acting
tool, a connector, a sign-in other than `oauth` or another model. The answer line and the result must both report
`end_turn` (A-054-01): never decide from one of them, never fill in a missing value. Besides `src/server/main.ts`, only
`tools/grok-parts/run.ts` and `tools/grok-evidence/run.ts` import `src/live/`, both read-only (LV-86, LV-104). Never a `-fast` or third-party model, `--allow`,
`--trust` or an approval bypass. A plan refusal is `subscription-restricted`, never "limit reached". Never set
`features.remote_fetch=false` in the template (it breaks the existing-SuperGrok choice). Changing the Grok template
after its home exists makes the home refuse. `memtrace`, `managed_config.lock` and `sign-in-page.json` (A-055-01) pass only
by exact name and in the form of `GROK_CHECKED`: never a pattern, never another sign-in page without a review, and keep
`managed_config.toml`, `managed_config.sig.json` and `requirements.toml` blocked.

First-use entries and attempt evidence (013C): `agent_id`, `worktrees.db`, `ai-tracking`, `installed-plugins` and
`managed-skills` pass only through their validators in `src/live/grok-home-entries.ts`: never by name alone, never a third
skill, an installed extension, a script or a larger limit without a review; never report the value of `agent_id`. The
outcome of an attempt always comes first and findings beside it (`attempt-evidence.ts`): never let one replace the other,
never accept an answer with a finding of a change. Stages, evidence and `output-signs.ts` hold fixed codes, times and counts only: never
provider text, a path or a stage that implies the model is working. The browser reaches the stored state only through
`web/src/sync.ts`: no single event or read may matter, and reading never starts or repeats anything. `grok:evidence` shows a log word only when the whole word is on a
fixed list in `masking.ts` (A-057-01): never a pattern for names, never an entry taken from a report without a review.

Limits and launches (014B): each provider has its own time limit in `PROVIDER_TIMEOUT_MS` (`policy.ts`: Claude and Codex 120 s, Grok
300 s, from one measured answer of 195 s); never a shared one, and no change without evidence and Eric's approval. A Council's working time is the sum of its
turns, stored at its start. Launches used are counted from the attempt record and the database (the larger number): never write a balance
into the code, never invent an attempt for a launch that only the record holds, never reset the record. Only text inside an answer line is an answer
(`outputShape`, `answerText`, A-063-01): never call start lines, reasoning or tool lines one. An old stored record is corrected when read (`readEvidence`), never rewritten.
The browser path of all three single questions is verified (014C). The first live Council completed all six turns (015A record); its technical verification is outstanding: never call that verified without the evidence.

Grok connection and text rules (013D): Grok's process gets exactly `PROVIDER_FIXED_VARIABLES` (`billing-guard.ts`), no other
provider does, and never the Grok template or Eric's permanent settings instead. The requested HTTP version is never reported as the used
one; only `transportSeen` reads that from the log. A replaced system prompt has no effect on Grok's subscription route: the fixed
instructions belong to the text (`grok-prompt.ts`) and are never called a protection. `LiveOption.outbound` is applied once, in the
coordinator's `exactInput`, before the text is shown, hashed and sent; the adapter never changes a text.

Live Council rules (014A, 014C; ADR-012, Accepted): `COUNCIL_AUTHORIZATION` (`src/live/council-policy.ts`) holds Eric's six decisions of 014C; a value changes
only under an assignment in which Eric decides exactly that. They accept a risk and are never called a provider's permission; if a provider's terms or
a message from it say otherwise, the value goes back to `null`. Approval of single questions never counts for it. Every turn needs Eric's own
approval of its exact stored text (`live_approvals`), used up in the transaction that records the attempt: never approve
in advance, for several turns, or by a timer. No launch starts unless every remaining turn can be paid for; never a
retry, a replaced provider, a skipped turn or a partial continuation. Earlier answers are quoted, never shortened, and never decide anything. Count
a launch only if its program was started. The live Council shares no history, files or folders. The browser repeats what the synthesis says
about disagreement (`synthesis.ts`) and never judges it. Examples, tests and screenshots name
only the fictional company of `council-example.ts`, never Eric's company or another project (Review 060).

Automatic live Council rules (015A, 015A.1; ADR-013, Accepted): the per-turn approval above governs Manual. Automatic has one approval for one Council, given only with
its start, and needs the seventh value `automatic` in `council-policy.ts`, given by Eric on 2026-12-29 (ADR-013, section 6): it covers this
form only (one Council, six turns one after the other) and goes back to `null` like the others; never read the 014C decisions as covering it. Everything the approval covers is in its stored text (`councilScope`) and compared before every turn, before
and after the readiness check: a new fact that a turn depends on goes into that text. A difference, the end of its time or a restart ends it for
good and leads to single approvals, never the other way; Manual never becomes Automatic. No answer may influence the plan, the recipients or the approval.
Migration 7 is released once merged: never edit it. Parallel turns are not built ([015B assessment](docs/milestones/015B-parallel-answers-assessment.md)).

Local project snapshots (016C, `src/projects/`; ADR-015, [record](docs/milestones/016C-local-snapshots-record.md)): offline only. No import of `src/live/`, no provider, network, Git or project
program, and nothing outside `src/server/main.ts` builds the real parts (`host.ts`). `source.ts` is the only access to a connected folder and has no operation that writes: never add one. Both
detections (Windows attributes, then `lstat`) come before anything inside a folder is touched; a link, junction, second name or online-only file is listed and never opened. The one helper process
(`windows-lister.ts`) has a fixed script that only lists and reads attributes: never add a command, never put a path into it. A listing is never the last word (016C.1, Review 071): ask Windows again (`entry`, a listing of that one name, because one mark shows only there) directly before every opening, second try and folder entry, and
bind the answer to the file's change time; never group these questions. The gap that stays is documented: never call a download impossible. Architect, Review 072: projects are fully local folders outside cloud synchronization; a native reader is considered before anything else is supported. Protected folder names count for the chosen folder and every folder above it (`acceptPlace`,
`establish`). Every entry met, folders included, counts towards the limit, and no listing holds more names than allowed. Mandatory exclusions (`rules.ts`) and secret screening have no switch.
Everything left out keeps its reason; above a limit nothing is cut and no snapshot is made. A capture counts only if its digest equals the confirmed preview. Snapshots are never changed, only added
and deleted; every stored text is checked against its hash when read. Private storage (`storage.ts`) follows the provider-home rules: complete fresh check before each change, creation record
`projects.jsonl`, nothing adopted, repaired or removed that is not recorded. A new rule or exclusion raises `RULES_VERSION`. Connecting a folder permits looking at it and nothing more. The conversation
database holds only project names, folder paths and permissions, never project text. `safety-copy.ts` runs before every update of that database: never apply a migration without it. Whoever opens a database closes it on every failure and passes on the original error (A-073-01); never answer a busy file with a delay or a repeated try. Migration 8 is
released once merged. Memory and investigation stay visibly unavailable until built.

X0 rules (016C, `test/native-projects/`, `tools/native-projects/`): it reuses the session of the attempt suite unchanged; cases act only at a step of the production code; source files are in `Tree`
(exclusive creation, own identity table, one-by-one removal, chain checked again, never a listing to decide a removal); what Boardroom creates is registered in the case base. The only attribute ever
changed is the offline mark on its own file. No `*.test.ts` name there. Cloud results of it are never Windows evidence.

Claude investigations (016D-1, `src/investigation/`, `src/live/investigation-*.ts`; ADR-014, [record](docs/milestones/016D-1-claude-investigation-record.md)): **only X1 has a value** (Eric, 016D-1C: `claude-sonnet-5-6`, one launch, one marker search; the value starts nothing, X1 and the search each need his own go-ahead). No test may start the committed X1 command with a matching confirmation. `INVESTIGATION_AUTHORIZATION` changes only under an
assignment in which Eric authorizes exactly that (model, launches, marker search); no other approval counts for it, and the application itself has no way to start one (IN-81). `src/investigation/` starts nothing, opens no file and no outside connection.
Never give project text before the program's own list of tools was checked, before the ledger row is stored, or after Stop, a foreign sign, the final result or a withdrawn permission. The secret is in one variable only: never on a command line, in a log
or a row. The Reader never gets a sixth tool, a tool that writes, or another address than `127.0.0.1` without a review. Report and ledger must name the same uses with exactly the same results
(A-078-01): never repair, ignore, tolerate or explain away a difference; a shortened result is a finding about compatibility and never accepted. An answer also needs at least one confirmed, not refused result with real lines of the project (A-078-02).
The marker search is used up on disk before it begins and never given back, whatever becomes of it (A-078-03); the technical acceptance of X1 never says anything about the quality of the investigation. Ordinary rules (`claude-live`,
`arguments.ts`) stay separate. Limits rise in no way except a reviewed change. Migration 9 is released once merged. Material of X1 is `tools/investigation-x1/project/`, fixed by `manifest.json`: never hint at the solution in the project, the question
or the instructions; the key is only in the [rubric](docs/milestones/016D-1C-X1-evaluation-rubric.md) (016D-1C), fixed before the run and never pasted into a Claude window. Eric's decisions about the values, the merge, X1 and the marker search are four separate ones ([record](docs/milestones/016D-1C-X1-preparation-record.md)). X1's one launch is used ([evidence](docs/reviews/016D-1C-X1-run-evidence-record.md)): withheld, `extension-loaded`; its database and report are evidence, never changed, replaced or deleted, and another launch needs a new value. Every extension stays refused, also a built-in one of Claude Code (016D-1D, [record](docs/milestones/016D-1D-extension-loaded-record.md)): `BUILT_IN_EXTENSIONS` only switches them off and names them in the evidence, it never admits one; keep `startReport`, `unknownEvent` and `refusals` to words of Boardroom's own lists and counts. A broken connection raises `refusedRequests` without a request and without `late`; never name a cause for a stored count that several orders can give (A-100-01). The helper process for a second launch is not built. Technical and qualitative acceptance stay separate in every later investigation milestone; look at the gap of an older restored database and the marker search again before private projects (Review 079).

Extension check rules (016D-1E, `tools/extension-check/`, [record](docs/milestones/016D-1E-extension-check-record.md)): exactly two messages, never a user message, a sign-in, a network or a second try. A danger (turn, request, sign-in, foreign answer, process, folder, network, outside place) ends everything; a start that was only not understood ends alone (016D-1F, [record](docs/milestones/016D-1F-start-protocol-record.md)), sends nothing further and makes the result REVIEW, as does every drawing message. Another start follows only if all output was read to its end as whole lines (A-106-01): output that cannot be read ends everything, and reading goes on after a refused or strange answer. Never let a stop word after which nothing is read into `ONLY_THIS_START`. Never ignore an unknown line, and give a name only from the lists of `shapes.ts`: a new name needs a review, `DRAWING` takes only reviewed one-way messages. Never assume that an answer comes first. Disconnected means loopback addresses only: never excuse an adapter by its name or address (A-102-01), never call it isolation. A load error in any start prevents every conclusion (A-102-02). `reload_plugins` starts extension code: never call it read-only and never send it to a signed-in program.
The three command lines stay derived from the real ones (IN-94). Output only as words of Boardroom's lists and counts. Cleanup removes only what was looked at after every process ended, one by one; when in doubt the folder stays. A result without a sign-in never justifies accepting an extension.

Two Claude programs (016D-1A, [record](docs/milestones/016D-1A-claude-code-upgrade-record.md)): 2.1.358 is approved beside 2.1.322 since [016D-1B](docs/milestones/016D-1B-second-claude-program-record.md), but only when named (`onlyWhenNamed`): never drop that mark, or an ordinary update would switch programs silently. `--claude-program` chooses a file for Claude only: never let it
approve, never fall back from one program to the other, never copy, install or update a program from Boardroom. Keep 2.1.322 approved and installed until X1 is judged. Both programs share folder, record and budget. `home-config.ts` gets a new name only after it was seen on
the PC and reviewed. Its path must start with a drive, one rule for both starts (A-082-03). A check or rehearsal never contains a question, signed in or not: inference only through Boardroom's approved launch (A-082-01); read a program's state as exit code plus parsed JSON, stop at any difference, never show it raw (A-082-02). Procedures 2B, 2C and 3: all passed (2026-12-30, [evidence](docs/reviews/016D-1B-windows-verification-evidence-record.md)); named, 2.1.358 may now also be used for ordinary questions and Councils, with every usual approval.

Project investigation beyond that, and memory (016A, 016B) are **design only** ([specification 0.4](Boardroom-v0.4.md), approved baseline; ADR-014 to ADR-017
accepted as direction, ADR-018 with M-1 to M-4 accepted; [authority and security](docs/architecture/project-authority-and-security.md)): build nothing more from them, connect no
real project and add no tool server, token or GitHub access without an assignment that authorizes it. Until then the rules above (no tools, empty folder, exact
text approved) apply unchanged. A project that Eric connects is data of the running product: never read it, name its content or use it in development,
tests or documents (ADR-003, ADR-016, D-2). A Council with project content needs a separate decision of Eric. Never call the Reader design operating-system isolation, and never call a checked
reference proof of a conclusion.

M3 application rules (007A, `src/server/`, `web/`): the server listens
on `127.0.0.1` only, checks `Host`, requires the session cookie (granted
only through the launch link) on every API call and, on every command,
the exact `Origin`, the CSRF header, JSON and the body limit; keep the
CSP without inline scripts. The instance lease is acquired before the
coordinator is constructed and checked inside every coordinator
transaction (A-039-02). The browser never orchestrates: it sends M1
commands and re-reads state. Untrusted text is rendered only as React
text through `web/src/markdown.ts` (no HTML, no `dangerouslySetInnerHTML`;
M3-23). Channel history is deleted only through `delete-channel` under
the in-transaction `channel_deletions` marker, never while the channel has
an active discussion, unsettled adapter work or an unreviewed interrupted
discussion (A-040-02). Root `package.json` keeps
no runtime dependencies; browser packages live only in `web/`. Project
Context (007B) is replaced by projects (016C): the browser sees a connected
folder only through the preview and stored snapshots; only `connect-folder`
takes a path, and `acceptPlace` decides about it.

## Documentation

Keep these current as work progresses: this file,
[PROJECT_STATUS.md](PROJECT_STATUS.md), [CHANGELOG.md](CHANGELOG.md),
[ROADMAP.md](ROADMAP.md), `docs/architecture/`, `docs/decisions/`,
`docs/milestones/`, `docs/reviews/`, `docs/research/`. Preserve
historical decisions; supersede them with new ADRs rather than editing
them.

## Reporting

End each implementation assignment with: executive summary, files
created, files modified, dependencies introduced, tests performed,
test results, known limitations, outstanding risks, deviations from
the plan, recommended next steps and review-ready changes. Never claim
test success without evidence.

## Communication

Eric is a domain expert using AI-assisted development. Use plain
English, give step-by-step instructions for manual tasks, and label
confirmed facts, assumptions and recommendations separately.

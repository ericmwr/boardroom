# PR #3 review dispositions (Assignments 004B.1 to 004B.8)

| Item | Value |
|---|---|
| Pull request | #3, branch `claude/project-thread-uxz3ij` |
| Base for 004B.2 | `main` at `1f3a892` (M0A accepted and merged), merged into the branch (no rebase, no force push) |
| Reviews | 004B.1 assessment (Claude); Architect review and Grok Review 010 approving the 004B.1 integration plan with conditions, as relayed by Eric in Assignment 004B.2 |
| Review material not given to Claude | The full texts of the Architect review and Grok Review 010; the Architect and Grok reviews of 003B and 004B. Dispositions below follow the conditions as relayed. Nothing is assumed resolved beyond what the conditions state |

## C1 to C9 (004B.1 changes, approved in 004B.2)

| # | Condition | Disposition | Where |
|---|---|---|---|
| C1 | Merge approved `main` into PR #3; preserve M0A; report conflicts | **Done.** Merge commit `5d5c43a` (`git merge --no-ff origin/main`): no conflict, no unexpected baseline change. M0A sources, native launcher and binaries byte-identical to `main` | merge commit |
| C2 | `npm run readiness`, `test:readiness`, `test:all`; keep `npm test`, `verify:windows`, `test:report`; document in CLAUDE.md | **Done.** `test:all` runs both suites always and fails if either fails (`tools/test-all/run.ts`) | `package.json`, `CLAUDE.md`, R21 |
| C3 | Shared documentation | **Done.** M0A accepted and merged; 004B development; Windows discovery evidence; remaining gaps; M0B not authorized | `PROJECT_STATUS.md`, `CHANGELOG.md`, `ROADMAP.md`, `docs/reviews/M0B-prep/` |
| C4 | ADR-005 (Proposed) | **Done** | `docs/decisions/ADR-005-dedicated-provider-homes.md` |
| C5 | Six-stage reporting; environment names vs account billing; M0B NOT AUTHORIZED | **Done.** Per-provider `stages` in JSON and Markdown; stages 4 and 5 always `NOT_VERIFIED`, 6 always `NOT_AUTHORIZED` | `src/readiness/stages.ts`, report, R20 |
| C6 | Windows-native junction tests (root, home, ancestors, links after planning), disposable fixtures, no admin | **Done.** R22 (plus R09) use NTFS junctions on Windows and symlinks elsewhere. **Native Windows evidence pending** | R09, R22 |
| C7 | Full SHA-256, separate from publisher; 16-hex prefix in reports; full-hash comparison before execution; no self-approval; change/update/disappear/unreadable behaviour | **Done** | `src/readiness/identity.ts`, README section 12, R18 |
| C8 | Empty working directory; presence-only ancestor scan; report contamination, inaccessible and uncertain; no claim of proof | **Done.** `%LOCALAPPDATA%\Boardroom\work` | `src/readiness/isolation.ts`, README section 13, R19 |
| C9 | Readiness supersedes M0A executable-discovery findings for provider selection; preserve M0A evidence | **Done** (documentation) | README section 14; M0A evidence unchanged |

## Architect requirements F-008 to F-010

| # | Requirement | Disposition |
|---|---|---|
| F-008 | Marker strengthening: schema version, Boardroom and provider identity, template-set identity, required-field validation, malformed or conflicting detection; organizational safeguard only; refuse unmarked non-empty directories; never overwrite or delete | **Done.** Marker schema 2 with strict validation (`validateMarker`); states `malformed`, `conflicting`, `unsupported-version`, `template-set-mismatch`. R16 |
| F-009 | Revalidation before writes: parent identity and type, ancestor links and junctions, changes since inspection, unexpected entries, marker consistency, exclusive creation; fail closed; account for earlier steps; no unnecessary locking | **Done.** Plan preconditions, preflight (`revalidatePlan`) and per-step checks; first failure stops everything. No lock files. R17, R22 |
| F-010 | Keep discovery, publisher verification, content identity and execution authorization distinct; no readiness result grants execution | **Done.** `executionAuthorized` is the literal `false`; `APPROVED_EXECUTABLE_IDENTITIES` is empty; an approved identity is required for `READY_FOR_PROVIDER_COMMAND_CHECKS`, which still grants nothing. R18, R20 |

## Grok Review 010

Disposition: the conditions relayed in Assignment 004B.2 (C1 to C9,
F-008 to F-010, D1 to D9, rollback, testing) are implemented as listed
above. The review text itself was not available, so any finding in it
beyond those conditions is **not** dispositioned here and remains open
until the text is supplied.

## 004B.1 findings F-1 to F-9

| # | Finding | Disposition |
|---|---|---|
| F-1 | Windows junctions untested | Closed by C6 (native evidence pending) |
| F-2 | Marker-only ownership | Accepted limitation, documented in ADR-005 section 9; strengthened by F-008 |
| F-3 | No binary identity across steps | Closed by C7 (pre-execution check provided for future use) |
| F-4 | ADR-005 unwritten | Closed by C4 (Proposed) |
| F-5 | Plaintext credential stores | Documented trade-off, ADR-005 section 8 |
| F-6 | No working-directory guard | Closed by C8 |
| F-7 | M0A `PROV-*` vs readiness disagree | Closed by C9 |
| F-8 | D5 not on record | D5 recorded as a direction (`docs/milestones/M0B-provider-directions.md`); ADR-005 Proposed |
| F-9 | Stage labels | Closed by C5 |

## Judgement calls flagged for review

1. **Personal provider folders in the user profile are `UNCERTAIN`, not
   `CONTAMINATED`.** `%LOCALAPPDATA%` is inside the profile, so
   `%USERPROFILE%\.claude` is always a parent-folder entry on a PC where
   Eric uses Claude Code. Treating it as contamination would make the
   default location unusable. Instruction files (`CLAUDE.md`, ...) and
   `.git` in the profile are still `CONTAMINATED`. Alternative: a root
   outside the profile (ADR-005, alternatives).
2. **An approved execution identity is a readiness prerequisite.** No
   provider can reach `READY_FOR_PROVIDER_COMMAND_CHECKS` until a
   reviewed change approves its hash. This makes the readiness level
   unreachable today, which reflects F-010.
3. **Revalidation stops the whole initialization on the first change**,
   not only the affected provider (stricter than 004B).
4. **The M0A diagnostics `ASSIGNMENT_ID` stays `004A.3`.** The M0A
   harness and diagnostics are unchanged; the readiness tool carries its
   own identifiers (0.2.0, schema 2, `004B.2`). The source fingerprint
   covers both and changes with this assignment.
5. **Working directory name.** `%LOCALAPPDATA%\Boardroom\work` rather
   than the `work\empty` suggested in 004B.1, because an empty folder
   one level deeper adds nothing.

## Grok Review 011 and the Architect's implementation review (004B.3)

Recorded as the **Architect-supplied summary** of independent Grok
Review 011 (the review text itself was not given to Claude):

| # | Summary point | Disposition |
|---|---|---|
| 1 | C1 to C9 adequately implemented, except the F-011 classification omission | F-011 corrected in 004B.3 |
| 2 | F-008 to F-010 adequately addressed | No change |
| 3 | Directory protections appropriate for the single-user local application | No change |
| 4 | Executable identity design acceptable | No change |
| 5 | Full SHA-256 verification remains mandatory | Unchanged: `verifyIdentityBeforeExecution` accepts only a full 64-character hash |
| 6 | Six-stage reporting acceptable after F-011 | F-011 makes the overall classification consistent with stage 3 |
| 7 | Combined regression command and R01–R22 coverage acceptable | R23 added for F-011 |
| 8 | All five implementation judgement calls accepted | Recorded; judgement call 1 (personal folders = `UNCERTAIN`) kept, now with F-011's consequence |
| 9 | ADR-005 suitable for acceptance after F-011 clarification | ADR-005 updated (classification decision, review record); still Proposed, Eric accepts |
| 10 | F-011 required before merge | Done (below) |
| 11 | F-012 documentation correction accepted | Done (below) |
| 12 | No other material findings | Noted |
| 13 | Offline discovery appropriate | Noted |
| 14 | Actual provider initialization unauthorized | Respected: `--init --apply` not part of the verification steps |
| 15 | Provider installation unauthorized | Respected |
| 16 | M0B unauthorized | Respected |

The Architect's implementation review accepted the overall
implementation and approved the ADR-005 design subject to F-011 and
successful Windows evidence.

### F-011 — Uncertain isolation readiness classification (Medium, required before merge)

**Disposition: corrected in 004B.3.**

- `classifyProvider` (`src/readiness/assess.ts`): `UNCERTAIN` isolation
  adds the missing prerequisite "Resolved working-directory isolation",
  so it can no longer reach `READY_FOR_PROVIDER_COMMAND_CHECKS`; any
  state other than `NO_CONTAMINATION_FOUND` is treated the same way
  (defensive).
- `CONTAMINATED` isolation now makes the provider `BLOCKED` (it was
  `PREREQUISITES_MISSING`), matching stage 3 `BLOCKED`.
- Next actions explain `UNCERTAIN`, the future separately authorized,
  narrowly scoped isolation diagnostic (not implemented), and `--root`.
- Unchanged: `UNCERTAIN` vs `CONTAMINATED` distinction, `personal-home`
  classification, `executionAuthorized: false`, stages 4 to 6.
- No circular prerequisite: the future diagnostic is documented as
  needing its own authorization, not the top readiness level (ADR-005,
  README section 13).
- Tests: R23 (five required demonstrations plus a distinctness check
  and a state matrix); the scan is confined to the fixture with a test
  hook, so the result does not depend on the machine running the tests.

### F-012 — Windows verification documentation (Low, correct now)

**Disposition: corrected in 004B.3.** `docs/readiness/README.md`
section 8 now covers a fresh ZIP extraction, normal (non-administrator)
PowerShell, the folder containing `package.json`, `node --version`,
`npm.cmd ci`, `npm.cmd run typecheck`, `npm.cmd run test:all`,
`npm.cmd run readiness`, the optional `--init` preview as a separate
step, `--init --apply` explicitly excluded, and corrected file-system
effects (development dependencies, temporary fixtures and sanitized
reports are created; real homes, personal configuration, sign-in state
and installed provider software stay unchanged).

## Assignment 004B.5 investigation and Grok Review 013 (004B.6)

Windows readiness run 1 (004B.3 code) and its investigation are recorded
in [004B-windows-readiness-run-1-evidence.md](004B-windows-readiness-run-1-evidence.md).
The Architect and Grok Independent Review 013 approved the 004B.5
investigation and corrective approach. Grok Review 013's full text was
not supplied to Claude; the table records the Architect-supplied summary.

| # | Grok Review 013 point (summary) | Disposition (004B.6) |
|---|---|---|
| 1 | Root cause established | Accepted; recorded in the run 1 evidence |
| 2 | Default fixture confinement approved | Implemented: `fixtureOnlyLstat` in `test/readiness/helpers.ts`, default in `fakeOpts`; R01, R19, R20 and R23 use it; host-adaptive branches removed so the positive assertions always run |
| 3 | R24 regression approach approved | Implemented: R24 (production scan finds an instruction file above a fixture; confinement hides it; readiness command and report never supply the hook; contamination inside the fixture still detected) |
| 4 | O-1 recommended and accepted | Implemented in `classifyProvider` / `nextActionsFor`: `BLOCKED` and stage 3 `BLOCKED` unchanged; other outstanding prerequisites listed after the isolation item; next action calls it a protective refusal, does not ask for personal files to change, does not suggest `--root`, and defers `--init --apply`. R23 subtests 6 and 7 |
| 5 | Revised Windows acceptance matrix approved | Implemented: W-R1 to W-R15 in `docs/readiness/README.md` section 8; W-R7 conditional on isolation |
| 6 | Option B preferred | Recorded in ADR-005 section 1a and `docs/milestones/runtime-working-directory-direction.md`; not implemented |
| 7 | Future per-attempt working directories approved | Recorded as a requirement of the runtime-directory assignment |
| 8 | Separate runtime-directory assignment approved | Recorded; no runtime-directory code in PR #3 |
| 9 | No material findings blocking correction | Noted |
| 10 | PR #3 merge appropriate after successful corrected Windows verification | Noted; Windows readiness run 2 is the remaining evidence. Merge is Eric's |

### F-B5-1 — User-profile `CLAUDE.md` causes legitimate isolation contamination

**Disposition: accepted as correct, protective behaviour.** The readiness
tool keeps reporting `CONTAMINATED` and `BLOCKED`; nothing in Eric's
profile is read, moved, edited or deleted, and the next action says no
personal file needs to change. The runtime location is resolved in a
separate assignment **before** any initialization or provider execution.

## Grok Review 014 and Windows readiness run 2 (004B.8)

Grok Review 014's full text was not supplied to Claude. The table
records the Architect-supplied summary from Assignment 004B.8. The run 2
evidence is in [004B-windows-readiness-run-2-evidence.md](004B-windows-readiness-run-2-evidence.md).

| # | Grok Review 014 point (summary) | Disposition (004B.8) |
|---|---|---|
| 1 | Fixture confinement accepted | Recorded; confirmed natively (R01, R18 and R20 did not recur in run 2) |
| 2 | R24 mutation evidence accepted | Recorded; R24 passed natively in run 2 |
| 3 | O-1 reporting accepted | Recorded; run 2 listed the isolation item first, then the home, working-directory and identity items |
| 4 | Windows discovery accepted | Recorded; run 2 passed W-R1 to W-R15 |
| 5 | Supports merge after satisfactory native evidence | Noted. Run 2 supplies that evidence. The merge is Eric's decision |
| 6 | Agrees to remove the `--root` suggestion from the `UNCERTAIN` next action (non-blocking wording change) | **Tracked action TA-1**, deferred to Assignment 005A. No code change in 004B.8 |

### Tracked action TA-1 — `UNCERTAIN` next-action wording

- **Where:** `src/readiness/assess.ts`, `nextActionsFor`, the
  `UNCERTAIN` branch. It currently suggests "choosing a root whose
  parent folders hold no personal provider folders (--root)".
- **Why:** `--root` also moves the credential-bearing provider homes out
  of `%LOCALAPPDATA%`. Option B (ADR-005 section 1a) separates the
  working directory from the homes instead. The `CONTAMINATED` next
  action already dropped this suggestion in 004B.6 (O-1).
- **Change:** remove the `--root` suggestion and point to the separate
  runtime working-directory assignment. Add a regression assertion in
  the style of R23 subtest 6.
- **Status:** open, non-blocking for the PR #3 merge (Grok Review 014),
  scheduled for **Assignment 005A**. The code is unchanged at `b222080`.
- **Update (005B.1, 2026-12-19):** implemented in Assignment 005B.1 with
  the wording approved in the 005A proposal, section 3.6 (step S1), and
  regression R23 subtest 8 (RW-L26). **Pending independent review.**

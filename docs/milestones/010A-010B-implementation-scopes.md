# 010A and 010B: implementation-ready scopes

> **Status 2026-12-25.** Eric approved all six decisions named here (E-11,
> 10A-1, E-5, E-6, AM-5, ADR-007) and assigned both. 010A is implemented
> ([record](010A-provider-home-initialization-record.md)); 010B runs
> independently. The text below is the plan as it was approved.

Prepared in Assignment 009B. **Neither assignment is started or authorized.**
Both are cloud work with simulated parts only. Both should start from `main`
after 009B is merged, and can then run at the same time.

Facts below were checked in the code of the 009B branch; the rest is
**Claude's recommendation**.

## 010A: provider-home initialization and A-020-01

**Problem (fact).** `--init --apply` (`src/readiness/homes.ts`) makes its last
checks with `lstat` only, without the second reparse-point detection
(A-020-01). It would also create a missing `Boardroom\` folder with an ordinary
`mkdir`. That folder would inherit foreign read rights, and S4 would then
refuse it for good. So homes come after S4, in code and not only by
instruction.

**Scope**

1. `--init` needs an existing `%LOCALAPPDATA%\Boardroom` with contract A;
   otherwise the plan is blocked. Never create or repair that folder.
2. Before the first write and before each further write: a fresh probe run,
   both detections root to leaf, unchanged identities, expected entries.
3. `providers\`, each home and each file is created exclusively, then
   verified (contract D, identity) before anything is put inside it.
4. The first doubt stops everything. Nothing is removed or repaired. A
   second run continues only from Boardroom's own valid, unchanged files.
5. Choose the provider: Claude Code first, instead of always all three.
6. Tests: changed identities, links and permissions between every two
   writes, interruptions, foreign content, no provider start.

**Files:** `src/readiness/homes.ts`, `refreshHomes` in
`src/readiness/assess.ts`, `tools/readiness/run.ts`, the readiness version
constants, the readiness tests that use `applyInitialization`.

**Not included:** running `--init --apply` on the PC, sign-in, any provider
start, new template content.

**Owner decisions:** **E-11**, accept ADR-005 (recommended: yes, before the PC
run; the cloud work can start without it). New **10A-1**: initialize only
Claude Code first (recommended: yes).

## 010B: attempt folders, temporary folders, containment, cleanup

**Problem (fact).** `src/m0/spawn-attempt.ts` makes an `attempt-…` folder with
`mkdtemp` and never removes it. `src/m0/child-env.ts` passes the user's own
`TEMP` and `TMP` to the process.

**Scope**

1. A new module (`src/attempts/`): create `attempts\a-<id>` exclusively, only
   below a work root that is `OK` (R6) at that moment; verify inherited
   permissions; record its identity.
2. `TEMP` and `TMP` point to a folder inside the attempt folder (AM-5).
3. Run the existing fake provider through the existing Job Object launcher,
   with that folder as its working directory. No second containment path.
4. Release the folder only after all processes are proven to have ended.
   Then classify the contents (E-6) and remove or keep it (E-5). Removal is
   never recursive by name: only listed, identity-checked entries, never
   through a link.
5. A crash leaves the folder in quarantine; the next start reports it and
   starts nothing in it.
6. Tests: exit, stop, timeout, crash at each step, unresolved process, links
   and unexpected content, two attempts at once, budget unchanged.

**Files:** new `src/attempts/`, `src/m0/spawn-attempt.ts` (accept a prepared
folder), `src/m0/child-env.ts`, `ASSIGNMENT_ID` in
`tools/diagnostics/report.ts`, new tests. **Not included:** the browser
application, a real adapter (011A), any provider home, any PC run.

**Owner decisions:**

| Decision | Recommended |
|---|---|
| **E-5** keep attempt folders? | (a) remove each after its result is decided |
| **E-6** quarantine rules | (a) the severity table of ADR-007 section 12 |
| **AM-5** own `TEMP` per attempt | Yes |
| **ADR-007** accept | Yes, with ADR-008 |

AM-6 (Codex attempt permissions) is **not** needed for Claude Code.

## Conflicts between the assignments

| File | 009B | 010A | 010B | Rule |
|---|---|---|---|---|
| `src/readiness/homes.ts`, `assess.ts`, `tools/readiness/*` | `assess.ts`, `report.ts` changed | Changes | No | 010A after 009B is merged |
| `src/workroot/*` | Changes | Reads nothing new | Uses readiness results only | No conflict |
| `src/m0/*`, `tools/diagnostics/report.ts` | No | No | Changes | 010B only |
| `test/s3/s07` (import boundaries) | Changed | Only if imports change | Only if `src/attempts/` imports `src/workroot/` | The later PR merges `main` first |
| `package.json` test scripts | One new script | No | A new test folder needs one line and an entry in `tools/test-all/run.ts` | 010B only |
| `CLAUDE.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`, `ROADMAP.md` | Changed | Yes | Yes | **Real conflict.** 010A owns them; 010B puts its text in its own record and the later PR adds it |

There is no overlap in production code between 010A and 010B.

## Decisions later, before the first real Ask

D8 (terms), E-9 (stored sessions), the approved Claude executable identity
and the call budget. None is assumed here.

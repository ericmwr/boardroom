# Assignment 009B: production work-root creation (S4)

Cloud implementation and offline tests only. Base `99fd5d6`. **Nothing was
created on Eric's PC, no Windows binary was started, no provider was called.**

## 1. Owner decisions recorded (Eric, 2026-12-24)

| # | Decision | State |
|---|---|---|
| S4-1 | Contract J amendment D-3: AM-1 together with AM-4/G10 | Approved, implemented |
| S4-2 | Private creation of `Boardroom\` with the existing verified helper | Approved, implemented |
| S4-3 | `C:\BoardroomRuntime` as the intended location | Approved; stays an explicit argument |
| S4-4 | Written manual recovery for the first release | Approved; [procedure](../readiness/work-root-manual-recovery.md) |
| S4-5 | The one real creation on Eric's PC | **Not authorized** |

[ADR-008](../decisions/ADR-008-journal-trust-anchor-and-private-application-folder.md)
holds the lasting part. ADR-005 and ADR-007 stay Proposed.

## 2. What was built

| Part | Behaviour | Code |
|---|---|---|
| Journal permissions | Every folder down to `Local`: both link detections, G9, accepted owner. `Local` also G10. `Boardroom\`, `state\`, journal: strictly private, as before. Unknown is refused | `journal-location.ts`, `journal-evidence.ts`, new `creation-rights.ts` |
| Boardroom folder | Under the writer lock: absent means created by the pinned helper, private from the start, then observed again (identity, parents, exact permissions, empty) before `state\` is made. Existing means used only with exactly the private, inheritable permissions. Otherwise refused; never repaired | new `src/workroot/app-folder.ts` |
| Command | `npm run workroot -- --work-root <path>` previews. Creation needs `--create --confirm=<fingerprint>` | new `src/workroot/production.ts`, `tools/workroot/run.ts` |
| Readiness | The 009A preview section is gone; the amended rule is the rule. Schema 6, tool 0.6.0 | `assess.ts`, `environment.ts`, `types.ts`, `report.ts` |

The command checks platform, Node.js version, session (never elevated), source
fingerprint, helper hash, V1 to V12 without any fixture exception, the
journal, other writers, and the helper's path rules. It checks the
fingerprint again right before the first write, and the writer repeats its
full preflight before it creates. Success is reported only after a separate
readiness assessment says work root `OK`, state R6. The command prints to
the console only, without personal paths, account identifiers or journal
content. Exit codes: 0 possible, complete, or created and confirmed; 1 usage
error, or started but not finished or not confirmed; 2 output withheld;
3 refused.

**Choices made here, for review**

1. **An interrupted creation is not continued by the command**, although the
   writer could resume two states. S4-4 asks for a manual procedure, so the
   command stops and reports. This can be changed later without new native
   code.
2. An empty private `Boardroom\` left by a crash is used by the next run. Any
   other form is refused.
3. A short-name, redirected or `subst` form of `Local` is refused.

## 3. Changes to pins and boundaries

- T-12 (s30): `journal-location.ts` and `journal-evidence.ts` have new content
  pins; `sddl.ts` keeps its pin. The one named G10 exception for the 009A
  preview is removed.
- s07: only `src/workroot/production.ts` and `tools/workroot/` reach the
  writer; readiness still cannot. s38: the line-ending example uses the new
  hashes of the changed file.
- s45: the production G10 rule agrees with the fixture rule on every case.
- Removed: `src/readiness/s4-preview.ts` and its test.

**Executables and dependencies:** none changed. Helper and launcher sources,
binaries, `SHA256SUMS`, protocol 2 and both lock files are unchanged.

## 4. Does the accepted S3 native evidence still hold?

**Yes, for what it covered.** The helper, the wrapper's behaviour, the writer
transaction (`creation.ts`, byte for byte), the lock and `test/native-s3/` are
unchanged. A new full native run is not needed.

Three things changed that no native run has seen:

| Change | Covered by |
|---|---|
| Contract J on the real profile chain (native rows used fixture folders, which satisfy the old and the new rule) | 009C preview: a read-only check on the real chain |
| The helper creating `%LOCALAPPDATA%\Boardroom` (the same binary passed natively in fixture folders) | 009C creation, observed again right after the helper ends |
| The bootstrap option in `journal-file.ts` (fixtures keep the earlier path) | 009C creation |

## 5. Tests

New suites: R37 (approved and refused permission forms), s46 (Boardroom
folder), s47 (the command end to end). The complete results are in the pull
request.

| Required coverage | Where |
|---|---|
| Permission configurations, unsafe inheritance | R37, s46, S4-C5 |
| Missing and existing Boardroom folder | s46 |
| Changed identities, reparse points | R37, s46, S4-C5 |
| Unexpected existing work root, also between preview and creation | S4-C5, S4-C6 |
| Interruption at each of 15 boundaries, and in the bootstrap | S4-C7 |
| Damaged journal, duplicates, two creations at once | S4-C3, S4-C3b, S4-C9 |
| Preview changes nothing; fingerprint | S4-C2, S4-C4 |
| No path to a provider | S4-C10 |
| Readiness after a simulated creation | S4-C3 |
| The recovery cases, rehearsed on fixtures | S4-C11 |

## 6. Limits

- Cloud evidence only: the permissions, probe and helper process are
  simulated. Real behaviour is shown by 009C.
- Permissions on Eric's PC can have changed since the last recorded reading.
  The 009C preview decides, not this record.
- Each step reads permissions again, so a run can take a few minutes on
  Windows (an estimate, not measured).
- A crash while the helper makes `Boardroom\` leaves no journal entry, only an
  empty private folder.
- The marker and journal are guards against mistakes and other accounts, not
  against programs that run as Eric, SYSTEM or administrators.

## 7. Next

1. Architect review of this change; Eric merges.
2. **009C** ([procedure](009C-windows-creation-procedure.md)): preview first;
   creation only after S4-5.
3. **010A** and **010B** ([scopes and decisions](010A-010B-implementation-scopes.md)).
   Neither is started.

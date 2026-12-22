# 008A — W10 recovery incident: closeout record

| Item | Value |
|---|---|
| Assignment | 008A (recovery closeout part) |
| Status | **Recovery incident CLOSED.** The Architect independently verified the owner-executed recovery and accepts the evidence below as recovery closeout |
| Source of this record | The sanitized evidence supplied by the Architect in Assignment 008A. Claude did not run, observe or re-verify any part of the recovery; nothing here is a cloud result or a new native result |
| Scope limit | **Recovery closure does not establish S3 acceptance.** It only means the retained Stage D Run 2 objects are gone and the native sequence can start again from a clean state |

Background: Native Stage D Run 2 left the empty-DACL fixture `w10e`, its
case base and the run container in place
([investigation](005B.3F.4C-stage-d-run-2-w10-investigation.md),
[recovery package](005B.3F.4C-fixture-recovery-decision-package.md),
[read-only diagnostic](005B.3F.4D-read-only-recovery-diagnostic.md)).

## 1. Identities

| Item | Value |
|---|---|
| Historical tested revision (Stage D Run 2) | `fc4cd6017322fbdf761f4cbd029512bad8c2eef4` |
| Historical source fingerprint | `eb87528b14a1811e` |
| Recovery diagnostic revision | `2b831a861f269152a552dadb71ae1b6d5e0cf56d` |
| Recovery diagnostic fingerprint | `aaaeb501a3a5c344` |

## 2. Recovery steps and results

| Step | Result |
|---|---|
| RC-3 Session 1 (evidence only) | PASS |
| RC-3 Session 2 (retained objects, read-only) | 10 PASS, zero failures |
| RC-4 | Architect accepted |
| RC-5 | Owner exception approved |
| RC-6 | Completed |

## 3. Removal evidence

1. RM-1 (ordinary non-recursive removal) was **refused with `EPERM`**.
2. The initial RM-3 handle-based attempt was **refused with Win32 error
   5 before any permission modification**.
3. The owner-approved ICACLS alternative granted the intended rights. A
   separate inspection confirmed: the precise permission mask
   `0x110080`; the current user only; a protected DACL; one explicit
   entry. The auto-inherited descriptor flag was set.
4. The subsequent owner-approved, identity-checked, **non-recursive**
   removal succeeded for `w10e`, its base and its container.

`0x110080` is `DELETE`, `SYNCHRONIZE` and `FILE_READ_ATTRIBUTES`. The
refusals in items 1 and 2 are consistent with the structural analysis
of the investigation record (section 14): the empty DACL withheld
`SYNCHRONIZE`. They are the only native removal observations for this
descriptor.

## 4. Final verification (`E-20261222T030420Z`)

| Check | Result |
|---|---|
| S3-W18 | PASS; zero blocking fixtures; 20 acknowledged historical `%TEMP%` entries |
| S3-W19 | PASS; 14 expected historical shareable reports, 14 checked, zero sanitization findings |
| Stage E | PASS, exit 0 |
| Final Stage E report | Passed its own generation-time sanitization check |

## 5. What this closeout does and does not mean

- The recovery was a **one-time, owner-authorized exception** (RC-5).
  Its scripts are **not** part of the repository's routine suite
  cleanup and were not added to it by this assignment. The native suite
  still never changes permissions, takes ownership, elevates, removes
  recursively or adopts a fixture (s42 checks this).
- The recovery incident is not to be recreated: `empty-dacl` and
  `no-user-entry` are no longer created natively
  ([008A record](008A-s3-native-suite-corrections-record.md)).
- Recovery evidence shows continuity since registration at most, never
  suite creation provenance (F-3F4C-9, unchanged).
- The 20 acknowledged `%TEMP%` entries remain untouched (O-L6).
- No D-7 or D-8 is valid. Every native stage on the corrected code
  needs its own authorization
  ([remaining verification plan](008A-remaining-windows-verification-plan.md)).
- No personal path, user name or SID is recorded here; none was supplied
  and none may be added.

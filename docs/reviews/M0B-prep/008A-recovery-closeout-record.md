# W10 fixture recovery: closeout record

| Item | Value |
|---|---|
| Recorded in | Assignment 008A (2026-12-22) |
| Status | **CLOSED.** Performed by Eric on his PC; independently verified and accepted as recovery closeout by the Architect |
| Source | Architect-supplied sanitized evidence in the 008A assignment. Claude did not see the raw reports and ran nothing |
| Privacy | No personal path, user name, SID or random folder name is recorded here |
| **Not established** | **S3 acceptance.** Closing the recovery says nothing about the native rows that have not run |

## Identities

| Item | Value |
|---|---|
| Tested revision that left the fixture (Stage D Run 2) | `fc4cd6017322fbdf761f4cbd029512bad8c2eef4`, fingerprint `eb87528b14a1811e` |
| Recovery diagnostic revision | `2b831a861f269152a552dadb71ae1b6d5e0cf56d`, fingerprint `aaaeb501a3a5c344` |

## Steps

| Step | Result |
|---|---|
| RC-3 session 1 (evidence only) | PASS |
| RC-3 session 2 (read-only observation) | 10 PASS, 0 failures |
| RC-4 (assessment) | Accepted by the Architect |
| RC-5 (owner decision) | Owner exception approved |
| RC-6 (recovery) | Completed, as below |

RC-6 in order:

1. RM-1, plain non-recursive removal: refused with `EPERM`.
2. RM-3, first attempt through a handle: refused with Win32 error 5,
   before any permission was changed.
3. Owner-approved ICACLS alternative: granted the intended rights.
4. Separate inspection: mask exactly `0x110080` (DELETE, SYNCHRONIZE,
   FILE_READ_ATTRIBUTES), current user only, protected DACL, one explicit
   entry. The auto-inherited descriptor flag was set.
5. Owner-approved, identity-checked, non-recursive removal succeeded for
   `w10e`, its case base and its run container.

## Final verification: `E-20261222T030420Z`

| Check | Result |
|---|---|
| S3-W18 | PASS: 0 blocking fixtures; 20 acknowledged historical `%TEMP%` entries (untouched) |
| S3-W19 | PASS: 14 expected historical shareable reports, 14 checked, 0 findings |
| Stage E | PASS, exit 0; its own report passed its generation-time sanitization check |

## What the recovery confirmed

- F-3F4C-2, until now a prediction: Windows refuses the plain removal of
  an empty-DACL folder even though its parent grants the delete-child
  right. The parent supplies `DELETE`, never `SYNCHRONIZE`. This is why
  008A stops creating such folders natively.
- It does not identify which process created `w10e`; continuity since
  registration was shown, not creation provenance.

## Limits on reuse

The recovery was a one-time owner exception. Its commands are not
recorded here, are not part of the suite and must not be added to
cleanup. Cleanup still never changes a permission, owner or attribute and
never adopts an object. `npm run recovery:w10` observed one incident that
no longer exists; it has no further use.

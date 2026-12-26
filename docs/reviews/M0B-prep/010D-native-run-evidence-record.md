# 010D: Windows run of the attempt-isolation suite, evidence record

Source: Eric's statement in Assignment 011A.1 (2026-12-26). Claude did not inspect the
report. No personal file-system detail is recorded.

| Item | Result |
|---|---|
| Place | Eric's PC, `npm run native:attempts` |
| Revision | `ce74396e539e32560f92ecd861d1ec1e1e4d2d3f` (merge of PR #37) |
| Source fingerprint | `728f5f39703f83af` |
| Cases | 9 of 9 passed |
| Claims | All 48 observed, the four optional ones included |
| Objects | 300 created, 300 removed, none remaining |
| Exit | 0 |
| Decision | **Accepted by the Architect** |

The one authorized run is used up. The measured times were not part of the statement, so
the 240 seconds allowed for the Windows checks of a live question stay a proposal.

**What it proves.** Attempt folders, private `TEMP`, containment, cleanup and quarantine
work on Windows for the code of this fingerprint. 011A changes `src/m0/`, which that suite
runs, so one regression run follows on the merged revision
([procedure](../../milestones/011A-remaining-windows-procedure.md)). `src/attempts/`, the
suite itself and all native binaries are unchanged. It authorizes no provider.

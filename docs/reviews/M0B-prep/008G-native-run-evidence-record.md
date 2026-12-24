# 008G: final S3 native run and S3 acceptance record

| Item | Value |
|---|---|
| Recorded in | Assignment 009A (2026-12-24) |
| Run | 008G, on Eric's PC, 2026-12-24, normal non-elevated account |
| Tested revision | `main` at `6acb6f446aac64940f4b8cd6a6470c7069062a44` (PR #32), source fingerprint `9886459f6387c6f2` over 277 files (recomputed by Claude from that commit before any change) |
| Evidence class | Native Windows evidence, never mixed with "Windows CI (GitHub-hosted, elevated)" |
| Source | Supplied by Eric. The **Architect inspected the saved reports directly**; Claude did not see them and claims no direct observation |
| Decision | **S3 is accepted.** Eric formally approved it after this run and the Architect's evidence review |
| Authorizations | D-7 and D-8 for `9886459f6387c6f2` were given and are **consumed**. None is valid now |

## 1. Results as supplied

| Step | Result |
|---|---|
| Stage A `A-20261224T101522Z` | PASS |
| Stage B | Carried forward from 008B, as previously accepted (not run again) |
| C1 `test:all` | All four regression suites passed; inventory unchanged |
| Stage C `C-20261224T102056Z` | All four cases passed |
| Stage D `D-20261224T102124Z` | All 17 cases passed, exit 0 |
| Stage E `E-20261224T102428Z` | W18 and W19 passed, exit 0 |
| Leftovers | 0 fixtures, 0 unresolved processes |
| Sanitization | The six expected earlier shareable reports checked, 0 findings |

The three cases that decided the last corrections:

- **S3-W05**: exactly one creation, six complete journal records, a trusted
  journal and R6 readiness.
- **S3-W16**: ancestor pinning confirmed; the rename was refused with
  `EBUSY`.
- **S3-W24**: both helpers ended, both targets absent, and the following R1
  creation succeeded.

Stage D's exit 0 (instead of 6) is the outcome predicted by F-008F-4: on
Windows a killed writer takes its helper with it, so nothing is kept.

## 2. What the acceptance covers

S3 is accepted **under the coverage decisions already taken**:

| Item | Basis of acceptance |
|---|---|
| S3-W10, S3-W14, S3-W12 part a, descriptors `empty-dacl` and `no-user-entry` | Simulation only (decisions 4C-1 to 4C-5, 008A) |
| Two S3-W24 claims that Windows does not let the suite observe | Simulation evidence, accepted in Review 042. They **remain unobserved natively** and receive no native credit |
| Stage B | 008B result, carried forward |

The acceptance does **not** show or authorize: contract J on the real
profile chain (still refused, D-3), rules V5 and V8 for a real location
(evaluated for fixtures only), a real work root (S4), provider homes, or
running any provider.

## 3. Findings closed by this run

F-008F-1, F-008F-2, F-008F-3 and A-042-01 (W05 harness and continuation),
F-008D-1 and F-008D-2 (W16 pinning; first passed in 008E, confirmed here),
A-034-01 and F-3F4A-1 (probe file reads). The named-pipe writer lock and
the native helper are now verified on Windows by the accepted rows. The
earlier run records stay unchanged as history.

Still open, and none of them blocks S4: F-3F3G-2, F-3F3H-2, F-3F3H-3 (CI
and alias details), F-3F3I-2, F-3F3I-3, F-3F4A-2 (labels), F-3F3A-3,
F-3F3B-1 (temporary fixtures of other suites), F-008A-1 (`test:app` M1-43
on Windows). The 20 acknowledged `%TEMP%` names stay untouched (O-L6);
retiring that list is now possible (O-L5 is met) but is not proposed: it
would change accepted S3 code for no product benefit.

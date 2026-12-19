# Runtime working directory: approved direction (planning only)

- **Status:** Direction approved by the Architect and Grok Review 013
  (Assignment 004B.6). **Not implemented.** The actual location is
  **undecided**. Implementation needs a separate, authorized assignment
  and a proposed ADR (expected ADR-007), reviewed before any code.
- **Proposal:** Assignment 005A turned this direction into an
  implementation-ready proposal:
  [005A-runtime-working-directory-proposal.md](005A-runtime-working-directory-proposal.md)
  (under review; nothing implemented; location still undecided).
- **ADR:** formalized as
  [ADR-007](../decisions/ADR-007-runtime-work-root-and-attempt-isolation.md)
  (**Proposed**, Assignment 005B.2A). The proposal was accepted as a
  planning baseline (PR #5); step S1 (TA-1) is merged (PR #6); S2 to S6
  are not implemented; the location is still undecided.
- **Sources:** Assignment 004B.5 investigation (runtime-directory
  decision matrix, Options A to D); Windows readiness run 1 evidence
  ([docs/reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md](../reviews/M0B-prep/004B-windows-readiness-run-1-evidence.md));
  [ADR-005](../decisions/ADR-005-dedicated-provider-homes.md) section 1a.

## Problem

The readiness tool's default working directory,
`%LOCALAPPDATA%\Boardroom\work`, lies inside the user profile. On the
target PC the profile holds an unrelated instruction file
(`%USERPROFILE%\CLAUDE.md`) and personal provider folders, so the
working directory is `CONTAMINATED` and every provider is blocked
(correctly, F-B5-1). Changing Eric's own files is not the remedy.

## Options assessed in 004B.5

| Option | Summary | Outcome |
|---|---|---|
| A | Keep the working directory under `%LOCALAPPDATA%` | Blocked on the target PC; not viable without changing personal files |
| **B** | Working directory outside unrelated profiles and repositories; dedicated homes stay under `%LOCALAPPDATA%` | **Preferred** |
| C | Working directory and homes both outside the profile | Not preferred: sign-in material would leave the private `%LOCALAPPDATA%` |
| D | Alternatives (provider-side exclusion settings, a dedicated Windows account, a `subst` drive, `%ProgramData%`) | Not preferred as the remedy; provider settings remain defence in depth only once live-verified |

## Direction

- Dedicated provider homes remain under `%LOCALAPPDATA%\Boardroom\providers`,
  subject to appropriate access verification.
- Runtime working directories are **separately configurable** (an
  independent work-root setting, not derived from `--root`), outside
  unrelated user profiles and repositories.
- `C:\BoardroomRuntime\work` is an example only. A location must never
  be assumed writable or private: a folder a standard user creates
  directly under `C:\` inherits, by default, read access for Users and
  modify access for Authenticated Users on its contents [inference from
  the documented default `C:\` permissions; to be verified read-only on
  the target PC in the implementing assignment].

## Requirements the implementing assignment must address

1. **Independent work-root configuration** (for example `--work-root`),
   with no automatic location outside the profile until Eric approves one.
2. **Directory ownership and permissions**: owner must be the current
   user; no write access for other non-administrative principals; any
   permission change only with Eric's explicit authorization.
3. **Non-administrator operation**: no elevation at any step.
4. **Junction and ancestor verification**: no link or junction at any
   level; every parent folder scanned with the existing names; Git work
   trees and repositories refused.
5. **Per-attempt empty working directories** under the work root,
   rescanned before every launch (M1 must fail closed).
6. **Confidentiality and cleanup**: what may be written there, how long
   it is kept, and how it is removed without touching anything else.
7. **Recovery after interrupted execution**: leftover attempt folders
   detected, never reused, and cleaned up safely.

## Not authorized

Implementation, initialization (`--init --apply`), permission changes,
and any provider command remain unauthorized until a separate assignment
says otherwise. M0B is not authorized.

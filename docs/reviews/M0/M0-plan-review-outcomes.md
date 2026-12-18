# M0 plan: review outcomes and dispositions

| Item | Value |
|---|---|
| Reviewed document | M0 Technical Feasibility Proposal (Assignment 001, C1), preserved in [docs/milestones/M0-plan.md](../../milestones/M0-plan.md) |
| Architectural review (P1) | ChatGPT, Architect / Project Manager |
| Independent technical review (G1) | Grok, Independent Technical Critic |
| Outcome | **Both reviewers approved M0A development** |
| Product owner decision | Eric, Assignment 002 (2026-12-18): M0A implementation approved; M0B live provider verification remains unauthorized |

**Source and limits of this record.** This summary is taken from the
outcomes and conditions that Eric stated in Assignment 002 ("combined
ChatGPT and Grok review"). The full text of the two reviews was not
provided to Claude, so individual findings are not attributed to one
reviewer here and nothing beyond the stated outcomes is recorded. Eric
may add the original review texts to this folder.

## Conditions from the combined review, and how Assignment 002 applies them

| ID | Review condition | Disposition in Assignment 002 |
|---|---|---|
| A | Dedicated provider configuration directories approved as an integration strategy for subsequent verification; simulate directory isolation in M0A; no real provider authentication directories or sign-in flows | **Applied.** Provider-labelled launches require a dedicated (temporary, empty) home directory passed as `CODEX_HOME`, `CLAUDE_CONFIG_DIR` or `GROK_HOME`; the billing guard refuses launches without one (T10) and T19 checks each child sees only its own. No real directory is created and no sign-in is started. Recording the strategy as ADR-005 is a pending decision |
| B | Provider version checks deferred until separately authorized | **Applied.** No provider is executed. Versions are reported only when visible in the install path, otherwise UNKNOWN. The proposal's `--versions` flag is not implemented |
| C | Software cannot verify all account-side billing settings; keep eligibility and billing UNKNOWN until M0B | **Applied.** `BILL-*` diagnostic checks are FAIL (routing variable visible) or UNKNOWN, never PASS. Offline tests are not presented as evidence of provider billing behaviour |
| D | Grok Build: argument prompts acceptable only for future harmless, short verification phrases; production transmission unresolved; evaluate ACP stdio before production; no ACP now | **Applied.** No ACP code. The guard exempts only the value of Grok `-p`/`--single` from flag scanning. Production prompt transmission is listed as an open decision |
| E | Preserve the six-attempt Council budget; no recovery functionality | **Applied.** `COUNCIL_ATTEMPT_LIMIT = 6`; budgets are enforced per run; failed attempts consume budget; no retry or recovery path exists (T16, T18) |
| F | Verify input and process isolation with fake providers; do not claim provider session isolation | **Applied.** T19 (processes, directories, markers, simulated homes) and T24 (input snapshots) use fakes only and say so in their names and in the evidence |

## Disposition of the proposal's decisions

See [docs/milestones/M0-plan.md, section 1.3](../../milestones/M0-plan.md#13-disposition-of-proposal-decisions-d1-to-d12).

## Points Claude raises for the next review (G2 / P1 on the pull request)

These are Claude's own observations from implementation, offered for
the implementation review. They are not review findings.

1. **Unobserved breakaway processes.** A descendant that detaches
   before the harness ever observes it cannot be contained by tree
   walking or process groups. The harness does not claim it (coverage
   is "observed processes only") and the diagnostic reports it as FAIL.
   OS-level containment (Windows Job Object with kill-on-close; Linux
   cgroups) is the only robust fix. A focused, separately reviewed
   follow-up is recommended if the Windows run confirms the gap for
   real provider-like trees.
2. **Billing guard strictness.** Any provider-specific variable name
   (for example any `CLAUDE_CODE_*`) for the target provider blocks
   that provider. This is deliberately conservative and will block
   launches from a shell that itself runs inside a provider CLI. The
   reviewers may want to narrow this to an explicit list before M2.
3. **Windows identity checks cost about a second each** (PowerShell
   CIM). This makes the Windows test suite slower and makes descendant
   observation coarser (1 s polling). Acceptable for M0A; M2 may need a
   lighter mechanism.

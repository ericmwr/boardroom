# ADR-002 — Cloud development and Windows verification

- **Status:** Accepted
- **Date:** 2026-12-18
- **Source:** Decision 002, Assignment 000.3

## Context

Assignment 000 found that Claude runs in a remote Linux cloud
environment with no access to the provider CLIs or sign-ins on Eric's
Windows PC. Boardroom targets Windows, and M0 depends on Windows
process behaviour and on Eric's individual subscriptions. Copying
sign-ins to the cloud would violate the no-credential-extraction rule.

## Decision

Claude cloud projects are the primary development environment.

Cloud execution is used for: engineering planning, technical research,
application development, documentation, simulated provider testing,
platform-independent automated testing and pull request preparation.

Native Windows execution is required for: verification of actually
installed provider CLIs, individual subscription authentication
verification, Windows-specific process management, Windows-specific
isolation and final application verification.

Local verification is designed around simple, single-command
diagnostic utilities that produce sanitized reports. Running them must
not depend on Claude Code being installed or used locally.

## Consequences

- Each milestone must state which acceptance criteria are met in the
  cloud and which need a Windows run; a cloud result never satisfies a
  Windows-only criterion.
- M0A is split: fake-client tests run in the cloud; process-tree
  containment and Windows launcher behaviour need a Windows
  diagnostic run.
- M0B is performed entirely on Windows, with Eric running the
  utility and returning its sanitized report.
- Diagnostic utilities become deliverables of future approved
  assignments. They must never print credentials, tokens,
  environment values or raw prompts.
- Windows evidence arrives with a delay (Eric must run the utility),
  which lengthens M0 and M2/M4 verification loops.

## Alternatives considered

- **All development on Windows with local Claude Code.** Rejected as
  primary: ties development to one machine and was not chosen by Eric
  in Assignment 000.2.
- **Remote control of the Windows PC from the cloud.** Not adopted as
  a requirement; it may still be offered, but utilities must work
  without it.
- **Run provider CLIs in the cloud.** Rejected: would require moving
  sign-ins to the cloud and would not prove Windows behaviour.

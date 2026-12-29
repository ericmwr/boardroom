# ADR-017: Only Boardroom talks to GitHub, with read-only access kept away from providers

- **Status:** Proposed (016A). Not approved; authorizes no token and no request
- **Date:** 2026-12-29
- **Related:** [architecture, section 6](../architecture/project-investigation.md#6-github-and-history)

## Proposed decision

1. Boardroom's own fetcher gets files and history before a run. Providers have no GitHub tool, address or token, and a run causes no GitHub traffic.
2. First sign-in form: a fine-grained, read-only token with expiry for selected repositories. A GitHub App with device sign-in may replace it later.
3. Boardroom never uses the sign-in of `git`, `gh`, a browser or another program.
4. The token is kept in Windows' protected storage, never in a database, log, report, command line, provider environment or home.
5. Only fixed GitHub addresses, connected repositories and read requests; no redirects to other hosts; limits on size and number.
6. Issues, pull requests, reviews and commits are untrusted text, stored with their time and covered period.

## Open

How Node.js reaches Windows' protected storage without a new dependency. A provider program runs as the same Windows user, so storage separates the token from normal reach, not from a compromised program. Phase 4 needs an answer before private repositories are used.

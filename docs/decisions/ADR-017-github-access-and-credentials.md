# ADR-017: Only Boardroom talks to GitHub, with read-only access kept away from providers

- **Status:** **Accepted as design direction** (Eric P-7; Architect Review 069; recorded in 016B, takes effect with its merge). Proposed in 016A.
  Authorizes no token and no request
- **Date:** 2026-12-29
- **Related:** [architecture, section 6](../architecture/project-investigation.md#6-github-and-history)

## Decision

1. Boardroom's own fetcher gets files and history before a run. Providers have no GitHub tool, address or token, and a run causes no GitHub traffic.
2. Explicitly selected public and private repositories are supported. Public ones work without a token.
3. First sign-in form: a fine-grained, read-only token **with an end date** for selected repositories. GitHub also allows tokens without an end date and gives every
   fine-grained token read access to all public repositories ([GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)).
   Boardroom therefore refuses a token whose end date it cannot establish, and keeps its own list of connected repositories instead of relying on the token's reach. A
   GitHub App with device sign-in may replace it later.
4. Boardroom never uses the sign-in of `git`, `gh`, a browser or another program.
5. The token is kept in Windows' protected storage, never in a database, log, report, command line, provider environment or home. The database holds only a
   reference, the end date and the last check.
6. Only fixed GitHub addresses, connected repositories and read requests; no redirects to other hosts; limits on size and number.
7. Issues, pull requests, reviews and commits are untrusted text, stored with their time and covered period.
8. Seven days before the end date Boardroom reminds Eric. An ended token stops new fetches only; existing snapshots stay usable.

## Accepted, and still to be proved

| Accepted as design | Open |
|---|---|
| Windows' protected storage | How Node.js reaches it without a new dependency. Candidates: Windows' data protection through one fixed system command with the token on standard input, or a small own helper. To be decided with a test before a private repository is used |
| Kept away from providers | Windows protects it for the **user**, not for one program ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)). A compromised program of the same user could read it. Short life, read-only access and few repositories limit the damage |
| Read-only is checked | How far GitHub reports a token's permissions and end date. To be tested with a public repository and a token that Eric creates in that phase |

Until then only public repositories can be planned for (first half of 016F).

# 013B: accepted Windows evidence before the first live Grok question

Source: Eric's assignment 013B (2026-12-28). Claude did not inspect the PC, the account or any sign-in file. No
personal detail, machine identifier or content of a Grok file is recorded.

| Item | Result |
|---|---|
| Program | Grok Build 2.0.25, publisher X Corp. |
| SHA-256 approved by Eric | `A9DBC7D1083FAC53DAE9D4D9F3601B1622290FB2B86EF4468ADD647AC8BDF1D3`. Claude downloaded the published Windows program again and got the same value |
| Grok folder | Initialized; after the sign-in `ALREADY INITIALIZED`, exit 0 |
| Unpacked programs | All 670 files verified before the sign-in; afterwards `ALL UNPACKED PROGRAMS MATCH`, exit 0 |
| Sign-in | Completed by Eric in the dedicated folder |
| Plan | Unified Super, $100 per month |
| Eric's decisions | D8 for Grok, sign-in storage in the dedicated folder, Grok's own copies of conversations, billing safeguards confirmed |
| Live questions | None |

Top level of the Grok folder after the sign-in, 12 names: the 9 already known ones, and `memtrace` (folder),
`managed_config.lock` (0 bytes) and `sign-in-page.json` (17 bytes)
([assessment](../../milestones/013B-enable-live-grok-ask.md#3-a-055-01-the-three-new-entries)).

**Not verified:** that a question uses the subscription, that the real answer has the expected form, and how it is
billed.

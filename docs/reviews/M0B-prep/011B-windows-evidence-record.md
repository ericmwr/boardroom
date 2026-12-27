# 011B: accepted Windows evidence before the first live question

Source: Eric's assignment 011B (2026-12-27), which states that the Architect accepted these results.
Claude did not inspect the reports or the PC. No personal file-system detail is recorded.

## 1. Attempt isolation, final regression run (010D suite)

| Item | Result |
|---|---|
| Place | Eric's PC, `npm run native:attempts` |
| Run | `20261227T004030-649Z` |
| Revision | `61554d31a9ffa81e01de5a32c59afa063477ab86` (merge of PR #38) |
| Source fingerprint / fixture helper | `952a6ceaf5473b97` / `d3feebed9e15dec8` |
| Cases / claims | 9 of 9 passed / 48 of 48 observed, none failed or unobserved |
| Objects | 300 created, 300 removed, none remaining |
| Blocking inventory | 0 before, 0 after |
| Exit | 0 |
| Time added per attempt | typical 7,727 ms, worst 8,036 ms |
| Decision | **Accepted by the Architect** |

The measured overhead is far inside the 240 seconds allowed around Claude's own time. The run used a
fake provider. It proves nothing about Claude Code itself.

## 2. Work root (009C) and Claude's home (010C)

- `C:\BoardroomRuntime`: R6 verified, trusted journal with six records, private Boardroom and state folders.
- Dedicated Claude home: created and verified, private, Boardroom's files unchanged.

## 3. Claude Code program

| Item | Value |
|---|---|
| Version | 2.1.322.0 |
| Publisher / signature | Anthropic, PBC / Authenticode Valid |
| SHA-256 | `345996B4BDBAE21D817F750FAE2F34CBF8D81224A5444C78136091D121BEB298` |
| Inspected by | The Architect, on Eric's PC |

## 4. Sign-in

- **Confirmed by Eric:** browser sign-in with his subscription, using the dedicated folder; extra usage
  switched off in the account.
- **Afterwards:** offline check `ALREADY INITIALIZED`, exit 0. `boardroom-home.json` 507 bytes
  (`d0ca10a337ac37b8`) and `settings.json` 423 bytes (`a5851e6acfc9cb3f`) unchanged.
- **Not verified:** that a live question really uses the subscription, and how it is billed. No credential
  value was read or copied.

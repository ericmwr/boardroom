# 012B: accepted Windows evidence before the first live Codex question

Source: Eric's assignment 012B (2026-12-27), which states that the Architect accepted these results. Claude did
not inspect the PC or the reports. No personal detail and no content of a sign-in file is recorded.

| Item | Result | Basis |
|---|---|---|
| Codex CLI | 0.180.0, official npm distribution | Architect |
| Native program | Authenticode Valid, publisher OpenAI OpCo, LLC | Architect |
| SHA-256 approved by Eric | `1CED3037C27AB68BD7E53E7EF5801293FEA743EC7474B6318D2788C8D0BBF9A2` | Eric. Claude downloaded the published npm file again and got the same value |
| Dedicated Codex home | Created and confirmed | Architect |
| Claude home | Preserved, independently reverified | Architect |
| Billing environment names | Clear during readiness | Architect |
| Runtime work root | OK | Architect |
| Isolation | No contamination found | Architect |
| Sign-in | Official ChatGPT sign-in completed; `codex login status` confirmed ChatGPT | **Eric's report** |
| Check after the sign-in | `ALREADY INITIALIZED`, exit 0 | Architect |

Boardroom's own files were unchanged after the sign-in. The same sizes and hash prefixes were computed in the
cloud from the reviewed templates.

| File | Bytes | SHA-256 prefix |
|---|---:|---|
| `boardroom-home.json` | 498 | `ef7196e0b7a937ab` |
| `config.toml` | 411 | `eb07124aea9b0417` |

Names at the top level after the sign-in, as seen by Eric: `log`, `tmp`, `auth.json`, `auth.json.lock`,
`auth.lock`, `boardroom-home.json`, `config.toml`.

**Not verified:** that a question really uses the subscription, that the real output has the expected form, and how
it is billed. Two registry places for Codex policies are not named in the evidence; the
[procedure](../../milestones/012B-first-live-codex-procedure.md) looks at them.

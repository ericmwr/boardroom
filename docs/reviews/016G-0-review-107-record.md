# Architect Review 107: Grok 5 and model strategy (record)

| | |
|---|---|
| **Reviewed** | PR 64, head `8e8580db6839f5e322f3ea2da2f3c657a2ab8870`: accepted for merge (given by Eric, 2027-01-01) |
| **Merged** | 2027-01-01 by Claude after Eric's confirmation, as `7e3c6c74f3d2b3878f3b653862428d5a06d639f5`; same content as the reviewed head, source fingerprint `a3caa48143fe6cb3` unchanged |
| **Accepted** | The direction of the [research](../research/016G-0-grok-5-and-model-strategy.md). Grok 4.7 stays unchanged |
| **Not authorized** | Any implementation, program update, provider start, live question, investigation or change of a launch budget. Eric's product decisions (D-1 to D-4) remain his |

## Recommendations for later implementation

| # | Recommendation |
|---|---|
| 1 | A registry of approved models as an independent milestone for all three providers, after the current Claude investigation work |
| 2 | An approval is bound to the exact provider, use, model, reasoning effort, applicable program identity and relevant configuration |
| 3 | Requested and reported model are stored independently, also for failed attempts |
| 4 | Separate approval states for Ask, Council and investigations |
| 5 | Grok 5 Beta through Ask first, if the account is eligible, the program is compatible and the subscription behaves as needed, and only with a separately authorized test |
| 6 | Council role arrangement R-A as an independent later milestone: six turns, two launches for each provider; new sharing directions and the permission for the automatic mode are decided explicitly |
| 7 | A later architectural proposal replaces the lifetime launch caps of the development phase with lasting operational budgets controlled by the owner. Existing budgets do not change |
| 8 | Allowance periods may differ on older plans, and a token count estimated from a byte limit cannot guarantee a billing threshold |
| 9 | Earlier verification evidence and an authorization bound to a source fingerprint are two things. A new fingerprint needs an impact assessment and renewed applicable authorization; it does not by itself invalidate unrelated historical evidence |

## What this corrects in the research

- **Sections 1 and 2, allowance:** "weekly" holds for the present X Subscription plans. Older plans have a monthly allowance (recommendation 8).
- **Section 4, size of a question:** 256 KiB as "about 65,000 tokens" is an estimate. "So the double rate does not apply" is too strong: it is not expected, but not guaranteed (recommendation 8).
- **Section 9, step 2:** a code change does not make "every Windows approval" worthless. It needs an impact assessment and renewed authorization where applicable; accepted evidence stays evidence for its version (recommendation 9).

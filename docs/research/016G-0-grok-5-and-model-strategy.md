# 016G-0: Grok 5 compatibility and model strategy

Research of 2027-01-01 for [Assignment 016G-0](../milestones/016G-0-model-strategy-record.md). **Nothing is approved, changed or built by this document.**
Base: `8444b7d`. No provider program was started.

Labels: **V** verified (official page, program file or this repository), **R** report by a third party, **H** hypothesis, **U** unknown. "Verified" never means that
a real run was seen. xAI's pages now use the name SpaceXSI; Boardroom keeps saying xAI.

## 1. Answers in short

| # | Question | Answer |
|---|---|---|
| 1 | Is Grok 5 Beta available through the CLI and the subscription? | **For accounts with beta access only.** Ultra is reported to get it in waves; everyone else has to apply. Eric's plan is Super (013B), so it is **not included automatically**. No official page says in words that the command-line program offers it, but the shared allowance covers that program (V) |
| 2 | Identifier, effort, context, cost | `grok-5-beta`; low, medium (default), high, max; 256k standard and up to 576k; uses the included weekly allowance (V) |
| 2 | Minimum program version | **None published** (V: looked for and not found) |
| 3 | Can the approved Grok Build 2.0.25 do it without an update? | **Possible, not proven.** The list of models comes from xAI's service, and the newest version 2.0.31 does not mention Grok 5 either. **Boardroom itself refuses it today**, whatever the program can do |
| 4 | What has to change? | For a first single question: little code, one approval, one launch. For choosing between 4.7 and 5: a few real gaps first (section 5) |
| 5 | Where to use it? | Ask first. Council only after that. Investigations stay a separate decision after Grok's own experiment X4 |
| 6 | Registry | Recommended: one reviewed list of models, separate from the list of programs (section 7) |
| 8 | Configurable Council roles | Feasible in a small form that keeps six turns and two launches for each provider (section 8) |

**Recommendation:** keep `grok-4.7` as it is. Build the registry first, with today's three models and no change in behaviour, and only after the Claude investigation work is
finished. Try Grok 5 Beta afterwards, if Eric has access by then.

## 2. What is documented about Grok 5 Beta

| Item | Finding | Label | Source |
|---|---|---|---|
| Status | Closed beta since 2026-12-31. "Only accounts with beta access can select it" | V | [G1] |
| Who gets access | Individuals apply on xAI's beta page. Enterprise customers ask their contact | V | [G2], [G3] |
| Ultra ($200 a month) | Has access, or gets it "in waves" | R; the beta page's own text could not be read here | [T1], [T2], [T3] |
| Super, Premium, Plus, older SuperGrok | No promise and no date found | U | [G1], [G4], [T2] |
| Identifier | `grok-5-beta`, no other names and no dated version listed | V | [G5] |
| Effort | low, medium (default), high, max. `max` needs the larger context window. There is no `xhigh`, which 4.7 has | V | [G1], [G6] |
| Context | 256k standard, 576k at most, for input and output together. 1 million is announced for later | V | [G1], [G2], [G5] |
| Largest answer | 128,000 tokens, reasoning included | V | [G5] |
| Allowance | "For accounts with beta access, Grok 5 Beta draws from the weekly pool of included models." The pool is shared by Grok Build's window, its terminal program and the Grok apps | V | [G1], [G7] |
| More than 256k input tokens | Twice the rate | V | [G1] |
| Rate (beta, half price) | $1 input, $0.10 stored input, $3 output for a million tokens; 4.7: $2, $0.50, $6. Inside the allowance nothing is charged; **how fast each model uses it up is not published** | V / U | [G1], [G6] |
| Direct API | Selected enterprise teams only. Not relevant: Boardroom never uses an API key | V | [G5] |
| Use of questions and answers in the beta | The application asks for people willing to give feedback. Special data rules: not found | U | [G2], [T1] |

**One contradiction between xAI's pages:** "Usage and limits" [G8] lists the included models without Grok 5; "Models and pricing" [G7] includes it for beta accounts. [G7] is the more
specific page. The model page belongs to the *Agents Window* part of the manual, not to the terminal program.

### Can it cost extra money?

| Finding | Label |
|---|---|
| On today's plans (X Subscription) extra use needs credit bought beforehand. Automatic top-up is off until someone switches it on [G9], [G10] | V |
| Without credit, use stops when the weekly allowance is used up [G9] | V |
| With credit on the account, use beyond the allowance is paid from it. No further question to the user is described | V, from the same pages |
| Other companies' models inside Grok Build cost credit from the first use [G7] | V; Boardroom refuses them |

So Grok 5 needs no new billing arrangement. The protection stays the same as for 4.7: automatic top-up off and no credit on the account. Eric can see this on his billing page;
Boardroom cannot.

## 3. Does the approved program support it?

Two official Windows files were downloaded, hashed and searched as text, as in 013A and 013B. Neither was started.

| | 2.0.25 (approved) | 2.0.31 (newest on 2027-01-01) |
|---|---|---|
| SHA-256 | `a9dbc7d1…f1d3`, equal to the approved identity | `05e6f2b609831c107df3080af30abc94e72127b340158f7c35efe2a61218d872` (**not approved**) |
| `grok-5` anywhere, unpacked parts included | **No** | **No** |
| `grok-4.7` | Yes, as an example and for the program's own wording | Same |
| Effort `max` known | Yes | Yes |
| Changes concerning models in the [change list][G11] | | Combination of effort and "modes", waiting when a model is busy. Nothing on Grok 5 |

What speaks **for** 2.0.25:

- Its manual (inside the file) says that the model list is read from the service and refreshed, so "a model added while Grok runs shows in `/model` without a restart" (V).
- The model is a free value of `--model` (V). Nothing found that ties a model to a program version (V, as far as a text search shows).

What speaks **against** taking it for granted:

- The service can hide a model from older programs. OpenAI's catalogue does this: GPT-6.3 Astra names a minimum Codex version (R, [T4]). For Grok nothing like it is documented (U).
- The program has special wording for 4.5, 4.6 and 4.7 and none for 5 (V). The effect is unknown.
- One outside developer calls 2.0.31 "the minimum verified", but tested Grok 5 only against a simulated service, without access [T5]. **This is no evidence of a minimum.**

**Conclusion:** there is no evidence that an update is needed, and no evidence that the newest version would help. An update should therefore not be made for Grok 5 alone.

### If an update should become necessary

It would be the larger piece of work: a new approved identity, a review of about 670 unpacked files, of new names in Grok's folder, of the command line and of the output form, then the Windows
procedure. Two versions side by side, as for Claude, are **not possible today**: `programPartsProblem` accepts exactly one unpacked copy in Grok's folder. A way back would have to be built first.

## 4. What Boardroom does today

All from this repository at `8444b7d` (V).

| Place | Today | Meaning for Grok 5 |
|---|---|---|
| `GROK_MODEL_NAME` in `src/live/policy.ts` | Needs a version with a dot | **Refuses `grok-5-beta`.** Tested with the expression itself. It would accept the invented name `grok-5.0-beta`: a pattern is not an approval |
| `GROK_LIVE_AUTHORIZATION.model` | One model for each provider | Ask and Council cannot differ; changing it would replace 4.7 everywhere |
| `grokModelProblem`, `parseGrokLive` | Three places in the output must name exactly the requested model | Works for Grok 5 without change, and stops any silent replacement |
| Effort | Fixed `low` | Valid for both |
| Time limit | 300 s for Grok, from one measured answer of 195 s with 4.7 | Unknown for Grok 5. Keep 300 s and measure; no increase without evidence |
| Size of a question | At most 256 KiB, about 65,000 tokens (H: 4 bytes each) | Far below 256k tokens, so the double rate does not apply |
| Grok's settings file | `headless_retry_deadline_secs = 100`; a change makes the folder refuse | Did not stop the 195 s answer (014B). Watch it: the manual says silent thinking can end a run. Not to be changed for this |
| `INVESTIGATION_AUTHORIZATION` | Grok `null`, and the model is named separately | Already the right form |

### Found on the way: is 4.7 running in the "Fast" form?

xAI's page says of Grok 4.7: "Fast is the default speed tier on Premium and higher" [G6]; Fast costs twice as much beyond the allowance. Boardroom asks for plain `grok-4.7`. The manual in 2.0.25
shows `grok-4.7[fast=false]` for the standard form and also says that the built-in agent does not offer this setting. **So it is unknown which form Boardroom's questions used**, and whether the
allowance is used up faster. No extra charge follows from it, and no answer becomes invalid. No change is proposed now. It should be looked at in the same session as the first Grok 5 evidence. Grok 5 Beta has no
Fast form on its page.

## 5. What is missing for a choice between two models

Replacing the one value would need only the name rule and one approval. **Two models side by side** need these points first, for every provider:

| # | Gap | Why it matters |
|---|---|---|
| M-1 | The confirmation of a single question is the hash of its **text only**. The model is shown, but not part of what is compared. The same holds for the start and each turn of a Manual Council | With one fixed model this is harmless. With a choice, Eric could approve a text while another model is used. The confirmation must cover use, model, effort and program |
| M-2 | The database has a column for the **reported** model and none for the **requested** one | After a failure or a timeout it must still be clear which model was asked. Needs a migration; its number depends on 016D-2, which expects 10 |
| M-3 | The readiness check is made for each provider, with that provider's one model | It has to be made for the exact combination of use, model and program |
| M-4 | Effort and the name rule are constants for each provider | They belong to the model |
| M-5 | Grok can **ignore** an effort it does not know and continue with a message (V, program text); its result does not name the effort | Effort must always be shown as "requested", never as "used" |

The Automatic Council already includes the requested models in its approval (`councilScope`), so a changed model ends that approval. That behaviour is right and stays.

## 6. Ask, Council and investigation separately

| Use | Recommendation for Grok 5 Beta | Conditions |
|---|---|---|
| **Ask** | First and only use at the beginning. Chosen by Eric for each question; 4.7 stays the preselected model | Access confirmed, M-1 to M-4 done, one approved launch. A model name other than `grok-5-beta` in the output withholds the answer |
| **Council** | Not at first. Grok writes the critique, so a weak or interrupted answer stops the Council. A beta may change or end at any time | At least one accepted single answer, a measured time, Eric's own decision for this use. The model is fixed at the start and never changes during a Council |
| **Investigation** | No decision now. X4 decides whether Grok can investigate at all | Choose **one** model for X4 when it is prepared. The larger window is no argument: one run gets at most 400 KB of project text, about 100,000 tokens |

**Launches are the narrow point.** Five Grok launches were left on 2026-12-30. The roadmap plans three for X4 and two for the first Council with investigation. One test of Grok 5 already leaves one too
few. No increase is requested here; Eric decides this when the test is prepared. Models must share the budget of their provider: a new model never brings new launches.

## 7. Proposed registry of approved models

### Principle

Three questions are mixed today and should be answered in three places:

| Question | Where | Changes when |
|---|---|---|
| Which **program** may be started? | `APPROVED_EXECUTABLE_IDENTITIES`, unchanged | A program is updated |
| Which **model** is known and reviewed? | New: `MODEL_REGISTRY` | A provider releases a model |
| For which **use** did Eric approve it? | Part of the model's entry: one value each for Ask, Council and investigation | Eric decides |

### One entry

| Field | Example for today's Grok | Rule |
|---|---|---|
| `provider`, `model` | `grok`, `grok-4.7` | The exact full name. No alias, no pattern, no brackets |
| `programs` | the SHA-256 of 2.0.25 | Only approved programs; the combination must have been reviewed. Replaces the separate table of minimum versions for Claude |
| `reported` | `exact` | `exact`, `exact-or-dated` (Claude) or `not-reported` (Codex). Nothing looser |
| `effort` | `low` | One fixed value for each use. Never one that needs a larger window or starts further agents |
| `stage` | `released` | `beta` is always shown to Eric and is never preselected |
| `billing` | `included` | Any other value cannot be started |
| `evidence` | link to the record | Required |
| `ask`, `council` | Eric's sentence with date, or `null` | `null` means refused, as in `council-policy.ts` |
| `investigation` | reference to `INVESTIGATION_AUTHORIZATION` | Stays where it is, with its own launches and marker search |
| `retired` | `null` | A date refuses new launches; old discussions keep their stored names |

A second small table names the **preselected** model for each provider and use. It is never used as a replacement: if a chosen model is not ready, nothing starts.

### Rules that stay

1. The list is reviewed code. No setting, option, browser field or provider list can add to it. A model that appears in a provider's own list is only information.
2. Exact selection: provider, use and model are all named in the command, and the confirmation covers them (M-1).
3. Lifetime budgets and time limits stay with the provider. An entry may only make them smaller. One exception: a longer time limit for one model needs evidence and Eric's approval, as in 014B.
4. Every answer is checked against its own entry. Another, missing or mixed model withholds it. There is **no field for a fallback**, so none can be configured.
5. Codex names no model, so its entries always say "requested".
6. Arguments, output rules, folder rules and containment stay in the provider's own files. The registry holds facts, not behaviour.

### What a new model would cost afterwards

| Case | Example | Work |
|---|---|---|
| **A. Same program, same behaviour** | A new model that the approved program already accepts | One entry, its evidence, Eric's decision, one question on the PC. No change of structure |
| **B. Newer program needed** | Claude Sonnet 5.6 needed 2.1.354; possibly Grok 5 | A, plus the full review of the program as in 016D-1A and 016D-1B |
| **C. New behaviour** | Other output, new tools, another sign-in or a paid model | Its own assignment. The registry must not hide this |

For comparison: 016D-1B changed 28 files for one program. The registry makes case A cheap; it does **not** make B or C cheap, and it should not promise that.

**Alternatives considered.** *Only change the constant:* the smallest step, but it replaces 4.7 and cannot separate Ask from Council. Good only if Eric never wants both. *Read the models from the provider:* least
upkeep, but the provider would then decide what runs. Rejected. *A settings file:* could be edited without review. Rejected.

### Tests it needs

Today's three command lines stay identical byte for byte; an unknown, retired or wrongly used model starts nothing; each entry names an approved program; approval for Ask never counts for a Council; a changed choice
ends the confirmation; no source outside the registry holds a model name except `INVESTIGATION_AUTHORIZATION`; the budget is not multiplied by two models; databases of every earlier form are updated.

## 8. Configurable Council roles

Today the order is fixed in `plan.ts` and repeated by database triggers. Each provider has one independent answer and one further task: Grok critique, Claude rebuttal, Codex synthesis.

| Step | What Eric could choose | Feasible? | Consequences |
|---|---|---|---|
| **R-A. Assign the three tasks** | Which provider criticizes, which one answers the critique, which one summarizes | **Yes, recommended first form** | Exactly six arrangements. Always six turns and **two launches for each provider**; the sum of the time limits stays the same |
| **R-B. Choose the model of each provider** | For example Grok 5 as critic | Yes, after the registry | One approved model for each provider in one Council |
| **R-C. Two participants from one provider** | Grok 4.7 and Grok 5 in the same Council | Possible, later | "Speaker" means provider everywhere (database, budget, browser). Needs its own participant identity and uses more launches of one provider |
| **R-D. Free roles or number of turns** | Own instructions, more turns | Not recommended | Needs new limits and new approvals, and weakens the fixed procedure that makes the result comparable |

What R-A needs:

- **New decisions by Eric.** ADR-012 permits exact directions: turn 4 to xAI, turn 5 to Anthropic, turn 6 to OpenAI. Another arrangement gives other material to other companies, for example Codex's first answer directly to Claude. The
  automatic mode was also approved for the present plan. Neither may be read as covering a new arrangement.
- **A migration.** The triggers of the released migrations 1 and 6 hold the order; a new migration must replace them and store the arrangement with the discussion. Old discussions keep the old order.
- **The same rules otherwise:** the arrangement is chosen from a fixed list before the start, is part of the approval and never changes during a Council. No answer can influence it.
- The rebuttal refers to "your own answer (turn 2)", so the instruction and what each turn sees must follow the arrangement, not the provider.

Benefit (H): no provider is always the last voice. Whether the results get better is unknown; it can be compared only by using real Councils, at two launches of each provider for each one.

## 9. Proposed order, none of it authorized

| Step | Content | Launches | When |
|---|---|---:|---|
| 1 | Architect reviews this document; Eric decides section 10 | 0 | Now |
| 2 | Registry with today's three models, M-1 to M-4, nothing new selectable | 0 | After the Claude investigation work. **Not earlier:** a code change gives a new source fingerprint and makes every Windows approval for the old one worthless |
| 3 | Evidence of access: does Eric's account offer Grok 5 Beta, and does 2.0.25 list it? | 0 questions | After Eric has access. Listing models on the PC would start the real program and needs its own authorization |
| 4 | Entry for `grok-5-beta`, Ask only, and one question on the PC | 1 | If step 3 is positive |
| 5 | Council with Grok 5 | 2 | Eric's own decision |
| 6 | Role arrangements (R-A) | 0 to build | Independent of Grok 5 |

**Stop if:** the account has no access, the program needs an update, the output names another model, or xAI asks for credit. Then 4.7 simply stays.

**Numbering:** the roadmap already uses 016G for Grok's investigations. Steps 2 and 6 concern all providers, so a number of their own would be clearer. The Architect decides.

## 10. Decisions for Eric

Nothing is needed now, and nothing waits for these.

| # | Decision | Recommendation |
|---|---|---|
| D-1 | Apply for the beta with his own account? | Optional and free as far as documented. Read the conditions shown there first, above all on the use of questions. **No change to Ultra for this purpose** |
| D-2 | Registry as the direction for all three providers? | Yes, after the Claude investigation work |
| D-3 | Grok 5 first for Ask only? | Yes |
| D-4 | Role arrangements in the form R-A as a later feature? | Yes, separate from Grok 5 |

## 11. What could not be established

- Whether Eric's account has or will get access, and whether a Super plan is accepted.
- Whether 2.0.25 shows or accepts `grok-5-beta`; its speed; how much allowance one answer uses.
- The name after the beta and how long `grok-5-beta` stays usable.
- The text of xAI's beta page: only its title and description could be read.
- Whether the "Fast" form applies to today's questions with 4.7.

## 12. Sources

Official, read 2027-01-01 (some as copies of 2026-12-31): [G1 Grok 5 Beta in Grok Build][G1], [G2 announcement][G2], [G3 beta page][G3], [G4 plans][G4], [G5 Grok 5 Beta for developers][G5] and
[its model page](https://docs.grok.com/developers/models/grok-5-beta), [G6 Grok 4.7][G6], [G7 models and pricing][G7], [G8 usage and limits][G8], [G9 prepaid balance][G9], [G10 usage-based charges][G10],
[G11 change list][G11], [command reference](https://docs.grok.com/build/cli/reference), [settings](https://docs.grok.com/build/settings/reference), [Claude Code models](https://code.claude.com/docs/en/model-config).

Program files: `agent-host-2.0.25-windows-x86_64.exe` and `agent-host-2.0.31-windows-x86_64.exe` from xAI's public release storage; the manual quoted here is inside them.

Third parties: [T1 9to5Mac][T1], [T2 Nacionale][T2], [T3 The Daily Bot][T3], [T4 reports on Codex's minimum version][T4], [T5 Paradev][T5].

[G1]: https://docs.grok.com/build/agents-window/models/grok-5-beta
[G2]: https://spacexsi.com/news/grok-5
[G3]: https://grok.com/grok-5-beta
[G4]: https://docs.grok.com/x-subscription/pricing
[G5]: https://docs.grok.com/developers/grok-5-beta
[G6]: https://docs.grok.com/build/agents-window/models/grok-4-7
[G7]: https://docs.grok.com/build/agents-window/models-and-pricing
[G8]: https://docs.grok.com/build/agents-window/help/models-and-usage/usage-limits
[G9]: https://docs.grok.com/x-subscription/prepaid-balance
[G10]: https://docs.grok.com/build/agents-window/help/account-and-billing/overages
[G11]: https://grok.com/product/build/changelog
[T1]: https://9to5mac.com/2026/12/31/grok-5-beta-access/
[T2]: https://www.nacionale.com/en/articles/can-you-use-grok-5-yet-beta-how-to-apply-release-date-benchmarks
[T3]: https://buttondown.com/nyfe/archive/the-daily-bot-jan-1-grok-5-beta-is-official-apply/
[T4]: https://github.com/openai/codex/pull/67276
[T5]: https://github.com/ParadevAI/Paradev/pull/11796

# 014A: what a live Council still needs (planning only)

Written in 013B at Eric's request. **Implemented since in 014A, switched off:** see the [record](014A-live-council-record.md),
which governs where the two differ.

## 1. Reusable as it is

| Part | Where |
|---|---|
| The fixed six turns, their roles and what each turn may see | `src/app/plan.ts`; the database repeats the order |
| One attempt per turn, no skipped turn, no automatic retry, Stop, late results, restart | `src/app/coordinator.ts` |
| Only eligible answers reach later turns | `src/app/context.ts`, `src/app/integrity.ts` |
| Program checks, isolation, answer rules, attempt record and lifetime budgets, per provider | `src/live/`, `src/attempts/` |
| The browser view of a Council; preview and confirmation of a live question | `web/`; today simulated and Ask only |

## 2. What remains to be built

1. **Open the path for a Council.** The live adapter accepts only turn 1 of an Ask, the start command takes one
   provider, and a database rule allows only a live Ask (a new migration). Live text may contain no earlier messages;
   turns 4 to 6 need the answers of this Council, and nothing else.
2. **Fixed instructions per role.** Today they say that one question is answered. Critique, reply and summary need
   their own reviewed text, and answers of others must be marked as quoted material, never as instructions.
3. **A check of all three before the start:** every provider ready, two launches left each, no unresolved work. Each
   turn still repeats its own checks directly before its launch.
4. **Time.** A readiness check is good for ten minutes and one attempt. Six turns of up to 360 s need up to 36 minutes,
   so the check must be repeated per turn, and the whole Council needs its own limit.
5. **Browser:** show the six launches, the order, who receives what, and the budget of each provider before the start.
6. **Tests** with the three simulated programs, then one Windows run.

## 3. Budget

**Correction (013D, 2026-12-28):** Claude has **one** launch left, not two. A Council is therefore not possible within the
present budgets. The table below shows the state when this note was written.

One Council uses **two launches of each provider**: Codex turns 1 and 6, Claude turns 2 and 5, Grok turns 3 and 4.
Failed attempts count too.

| Provider | Left after the first Grok question | One Council | Reserve |
|---|---:|---:|---:|
| Claude | 2 | 2 | 0 |
| Codex | 2 | 2 | 0 |
| Grok | 2 | 2 | 0 |

It is exactly enough and any failure makes the Council impossible to complete. **Recommendation:** Eric decides on a
separate Council budget with 014A, for example two more launches per provider, instead of starting without a reserve.

## 4. Context and disclosure

- Each company would receive the answers of the others: xAI (and Cursor's service) those of Codex and Claude, Anthropic
  the critique, OpenAI all five. ADR-009 to ADR-011 do not cover this. **Owner decision needed**, with a look at the
  terms on using one provider's output with another.
- The text of turns 4 to 6 does not exist when Eric confirms the start. Two honest forms: confirm **each** of these
  turns with its exact text, or confirm once the question, the fixed instructions and the rule "eligible answers of
  this Council go to the named providers". **Recommendation:** confirm each turn in the first live Council, one
  confirmation later.

## 5. When something fails

| Case | Proposed behaviour |
|---|---|
| A provider is not ready before the start | The Council does not start; nothing is used |
| A turn fails, is withheld or hits a limit | Stop there. Received answers stay visible, the Council is **incomplete**. No replacement by another provider |
| Retry | Only by Eric, only if the budget still covers all remaining turns |
| Stop | Ends the running program; no further turn starts; unsettled work blocks new launches, as today |
| Restart in the middle | Marked interrupted, never continued by itself, as today |

### Added in 013C, after the Grok timeout

- **Reusable now for a Council:** the real steps per attempt, the outcome with separate findings, the timing record, and
  a browser that reaches the final state without a refresh. All three providers use the same code.
- **A timeout in the middle** (for example Grok in turn 3): turns 1 and 2 stay visible and keep their "accepted" mark. The
  failed turn shows its own outcome and findings. The Council ends as **incomplete**, names the missing turns and the
  launches used per provider, and shows no summary, because turn 6 would otherwise look like a verdict. Nothing is
  handed to another provider. The engine already works this way in simulation.
- **To be built in 014A:** "Continue from the failed turn", only by Eric, with the exact text again, and only if the
  budget covers all remaining turns. Otherwise the launches already used would be lost.
- **To be decided:** the limit per turn. One turn may take up to 120 s today; no answer from Grok has been timed yet.
- **Changed condition:** a successful live Grok question comes first. Each further Grok launch also lowers what is
  left for a Council: after the second one, Grok has 1 and a Council needs 2. **A Council budget is then required, not
  only recommended.**

## 6. Shortest defensible path

1. The first live Grok question succeeds and is reviewed. If it is withheld, that is corrected first.
2. Eric decides: disclosure between providers (section 4), confirmation form, Council budget.
3. **014A, one pull request:** section 2 with simulated providers, switched off.
4. Review, then a small pull request with the approved budget (or the values in 014A itself, if approved before).
5. One live Council on Eric's PC with a harmless question.

No new native code, no new isolation suite and no new dependency are expected.

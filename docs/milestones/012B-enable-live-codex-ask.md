# 012B: enabling the first live Codex Ask

- **Base:** `main` at `755428b084e49b8b7d12ef4fe0fe37b0d0f0cb93`, fingerprint `e17f7037656b3ca0`, both as named
  in the assignment; no drift. **Branch:** `claude/project-thread-7apw78`
- **Source fingerprint:** `30c7eda788f5d1f1` (338 files)
- **Zero provider calls were made. No provider program was started.** Cloud only, simulated Codex and Claude.
- Related: [Windows evidence](../reviews/M0B-prep/012B-windows-codex-evidence-record.md),
  [first question procedure](012B-first-live-codex-procedure.md), [012A record](012A-live-codex-ask-record.md)

## 1. Approved values

| Value | Before | Now |
|---|---|---|
| `CODEX_LIVE_AUTHORIZATION.callBudget` | 0 | 3, over all time |
| `CODEX_LIVE_AUTHORIZATION.signInConfirmed` | no | yes (confirmed by Eric) |
| `CODEX_LIVE_AUTHORIZATION.model` | none | `gpt-6.2-sol` |
| `APPROVED_EXECUTABLE_IDENTITIES` | Claude Code only | plus Codex 0.180.0, OpenAI OpCo, LLC, with the approved SHA-256 |

Already as approved and unchanged: effort `low`, 120 s for Codex, 360 s overall, no shared history, no project
files, no API key, no retry by Boardroom. The model is still shown as **requested**. Claude's program, model,
budget and past use are unchanged; each provider has its own constant and its own count. Council and Grok stay
simulated.

## 2. What else changed

Three source files besides the identity list: `policy.ts` (values), `home-config.ts` (two names, section 3) and
`gate.ts` (display, section 4). Also the version labels of the two diagnostic tools (0.7.3, 0.6.4). No native
binary, dependency, database, argument, answer rule or browser code changed.

## 3. A-052-03: the two lock files

**Finding confirmed.** Both names were unknown, so Codex would have been blocked.

| Name | Evidence |
|---|---|
| `auth.json.lock` | Seen by Eric directly after the sign-in. The approved program contains the text `json.lock` beside "credential lock has no parent", "credential commit lock timed out" and the source name `login\src\auth\storage_commit.rs`. That fits a lock named after `auth.json` while credentials are saved |
| `auth.lock` | Seen by Eric directly after the sign-in. The approved program contains exactly this name beside "Saved accounts require persistent storage", among its sign-in storage texts |

The published npm file was downloaded again, had the approved SHA-256, and was only searched as bytes, never
started. That the two locks belong to the sign-in is **a well-supported inference**: OpenAI's
[authentication page](https://learn.chatgpt.com/docs/auth) describes `auth.json` but no lock file.

**Correction:** exactly these two spellings are accepted as Codex's own, for Codex only. There is no pattern for
lock files. They are never opened, measured, hashed, changed or deleted. Every other name still blocks.

**Remaining limitation.** The program also contains names that may appear at the top level in other uses, such as
`daemon.lock`, `gateway_oauth.lock` and `organization-message-dismissals.json`. They were not seen on the PC and
are deliberately **not** accepted. If the first real answer creates a new name, Boardroom withholds the answer
("the Codex program or its settings changed") and one launch is used.

## 4. A-052-02: the budget display

**Cause:** the headline counted at every display, while the checklist line kept its text from the last readiness
check. **Correction:** the line is now written from the same count whenever the state is shown (`gate.ts`). The
count itself, and the check that refuses a launch, are unchanged. After the last launch the panel now says at once
that all calls are used, instead of asking for a new check.

## 5. Which Windows evidence carries forward

| Accepted evidence | Changed files it uses | Repeat? |
|---|---|---|
| S3 (008G), work root and S4 (009C) | None | No |
| Claude home (010C), Codex home | None: templates and creation code unchanged | No |
| Attempt isolation (010D and its regression) | The harness imports the comparison function of `identity.ts`. That function is unchanged, only the list grew; the suite does not read the list | No (accepted by the Architect in the assignment) |
| Both sign-ins | None | No |
| First live Claude Ask | Display line and the added Codex entry only | No question. One "Check readiness", which costs nothing |

**New on Windows:** the Codex readiness check with these values, and one real answer.

## 6. Tests

Linux, Node.js 24.24.0. Simulated providers only.

| Suite | Passed / failed / skipped |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | 195 / 0 / 1 |
| `npm run test:readiness` | 431 / 0 / 6 |
| `npm run test:s3` | 1054 / 1 / 3, then the failed test passed after its correction |
| `npm run test:ci`, `npm run test:attempts` | 14 / 0 / 0, 132 / 0 / 0 |
| `npm run test:app`, `npm run test:web` | 35 / 0 / 0, 25 / 0 / 0 |
| `npm run test:live` | 90 / 0 / 0 |
| `npm run test:e2e` | 15 / 0 / 0 |

The five suites of `test:all` were run separately, some at the same time. The one S3 failure was a test that
still expected the label `012A`; the label was corrected and only that file (5 tests) was run again. The skipped
tests need Windows or are skipped as before.

| Required coverage | Tests |
|---|---|
| Seven observed entries; unexpected lock, sign-in and configuration names | **LV-62** (new), LV-45 |
| Approved values pinned; independent budgets | LV-01, LV-43 (updated), LV-56, LV-57 |
| Three launches over all time, across restarts and new databases | **LV-63** (new, with the repository's own values and the seven entries), LV-41 for Claude |
| Unapproved program refused | **LV-64** (new), LV-42, LV-54, LV-60, R18 (updated: neither approval stands for the other) |
| Billing names; exact confirmation | LV-54, E2E-L7; LV-58, LV-61, E2E-L6 |
| Invalid, incomplete and tool-related output | LV-46 to LV-48, LV-51 |
| Budget display | **LV-65** (new), E2E-L6 (extended) |
| Claude unchanged; simulated start by default | LV-01 to LV-42; E2E-L1, E2E-L2 |

Changed because the approved values changed: LV-01, LV-43, LV-53 and R18 now state the new list, and the simulated
world says "nothing authorized for Codex" itself instead of borrowing it from the repository. No check was removed
or relaxed.

**Not covered:** real Windows, the real Codex, real output, subscription routing, billing.

## 7. Remaining risks

- **No genuine blocker for the first question is known.**
- The first good answer may still be withheld if the real output, a warning text or a new file name differs from
  what was expected ([012A record, section 7](012A-live-codex-ask-record.md#7-what-cannot-be-enforced), X-4). Two
  launches are in reserve; using one needs a review first.
- `gpt-6.2-sol` is listed for Plus "when available" ([models](https://learn.chatgpt.com/docs/models), read
  2026-12-27). If the account does not offer it, the attempt ends with a named reason and no other model is tried.
- Codex repeats its own network requests inside one launch (X-3) and can use account credits if there are any (X-8).

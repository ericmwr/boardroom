# 009A: S3 acceptance closeout and S4 readiness

| Item | Value |
|---|---|
| Assignment | 009A, base `main` `6acb6f4`, fingerprint `9886459f6387c6f2` (both verified before work) |
| Branch | `claude/project-thread-6ub9pw` |
| Result | S3 recorded as accepted ([008G record](../reviews/M0B-prep/008G-native-run-evidence-record.md)). Read-only S4 preview implemented and cloud-tested. Five S4 decisions prepared (section 3) |
| Not done | No work root, no provider home, no permission change, no native or CI run, no provider call, no merge. Refusal behaviour is unchanged |
| Status | Stopped for Architect review |

Labels: **[Fact]** checked in code or recorded evidence; **[Assumption]**
not yet verified; **[Recommendation]** Claude's proposal.

> **009B note (2026-12-24, text below unchanged).** PR #33 is merged
> (`99fd5d6`). Eric approved S4-1 to S4-4; S4-5 is not authorized. Section 4 is
> implemented in [009B](009B-s4-activation-record.md), which removed the
> advisory preview.

## 1. What blocks S4 today

**[Fact]** The accepted contract J requires the profile, `AppData` and
`Local` to be *private*. On Eric's PC they are not: SYSTEM owns the profile
and the Codex sandbox group may read the whole chain (stage B,
`B-20261220T041451Z`). Boardroom therefore refuses to trust any journal
there, and S4 cannot start. The refusal is correct for the rule as written.

**[Recommendation]** The rule asks for more than the journal needs. Another
account *reading* the names in `Local` cannot forge a journal. What matters
is that nobody else can delete, replace or plant a folder on the way, and
that Boardroom's own folder is private. That is D-3:

| Folder | Today | Proposed |
|---|---|---|
| Drive root and `Users` | Not a link; G9; accepted owner | Unchanged |
| Profile, `AppData`, `Local` | Private to the user | Not a link; G9; accepted owner (**AM-1**) |
| `Local`, additionally | | No other principal may create entries, G10 (**AM-4**) |
| `Boardroom\`, `state\`, journal | Private to the user | Unchanged |

AM-1 without AM-4 would be a weakening: someone could plant `Boardroom\`
first. They are one decision.

**[Fact]** Stage B's recorded entries show no foreign create, delete or
replace right on the profile, `AppData` or `Local`, so the proposed rules
should hold there. **[Assumption]** This still needs one fresh read-only
run, because sandbox tools can change these lists.

## 2. The six questions

**Which S3 parts can be reused directly?** All of the creation path,
unchanged: the pinned production helper (no rebuild), writer transaction,
journal and replay, named-pipe lock, opened-file validation, contracts A,
B and D, and the readiness evidence reader.

**Which production permission checks need amendment?** Only contract J, as
above (`journal-location.ts`, `journal-evidence.ts`). There is one
addition: **`Boardroom\` must be private from its first moment.**
**[Fact]** An ordinary `mkdir` in `Local` would inherit the Codex read
entry and fail contract J, and later contract D for the provider homes.
**[Recommendation]** Create that one folder with the *existing* production
helper, which already creates one folder exclusively with exactly the
private access list. `state\` and later `providers\` are then ordinary
folders that inherit privacy. This needs **no new native code** and replaces
the larger AM-2 idea. If a crash leaves the empty private folder behind, the
next run accepts it; any other pre-existing `Boardroom\` is refused, never
repaired. So S4 must come **before** provider-home initialization.

**How should the location be chosen?** By Eric, once, with `--work-root`.
There stays no default. **[Recommendation]** `C:\BoardroomRuntime`, directly
under the drive root: a folder deeper down would inherit broad rights from
its parent and fail G9 (F-S2-2).

**How are V5 and V8 met?** V5 (outside the profile, repository and system
folders) and V8 (no provider instruction files above) are met by the
location, not by code. The profile holds a `CLAUDE.md`, so any folder inside
it fails V8. **[Fact]** S2 native run 3 found none of the 14 checked names
at the root of `C:\`, and `C:\BoardroomRuntime` passed V1 to V9.

**Is a location outside the profile preferable and possible without
elevation?** Yes to both. It is required by V5. **[Fact]** Normal accounts
may create folders in `C:\` on Eric's PC (S2 run 3). Because that also holds
for the other local accounts, the private access list at creation is
essential; do not create the folder by hand.

**What remains before a provider CLI can be connected?** Section 5. In
short: S4, one initialized and signed-in provider home, the attempt-folder
lifecycle, a real adapter, an approved executable identity, Eric's terms
decision (D8) and a call budget.

## 3. Owner decisions for S4

| # | Decision | Recommended | Why | If declined |
|---|---|---|---|---|
| **S4-1** | Amend contract J (D-3: AM-1 **with** AM-4/G10) | **Approve both together** | Keeps every protection against replacement and planting; drops only the demand that nobody may read the names in `Local` | S4 stays impossible on this PC without changing Windows permissions |
| **S4-2** | Create `%LOCALAPPDATA%\Boardroom` with the existing helper (replaces AM-2; one new use of the E-12 helper) | **Approve** | Private at creation, no new native code, also solves privacy for the provider homes | `Boardroom\` would inherit the Codex read right and be refused |
| **S4-3** | Work-root location (E-1) | **`C:\BoardroomRuntime`** | Passed V1 to V9 in S2 run 3; no elevation | Another folder directly under a local NTFS drive root |
| **S4-4** | Recovery in the first release | **Written manual reset, no recovery code** (section 4) | The work root and journal hold nothing of value; recovery tools would be large and rarely used | Build abandon, re-verify and journal repair first (several assignments) |
| **S4-5** | Create the real work root once (E-2 (i)) | **Decide later**, after 009B is merged and its preview passes on the PC, for that exact fingerprint | It is the only decision that changes the PC | No work root |

**[Recommendation]** Record **ADR-007** as accepted, with these amendments,
in the same answer, so that it needs no separate round. S4-1 to S4-4 allow
cloud work only.

Decisions **not** needed for S4 (listed so nobody waits for them): ADR-005
and E-11 (homes); E-5, E-6, AM-5, AM-6 (attempts); D8, E-9, executable
identities, call budget (first real call); the grok prompt transport
(before the grok adapter).

## 4. Implementation-ready scope: 009B, S4 activation (cloud)

Can start when S4-1 to S4-4 are approved.

1. `journal-location.ts`, `journal-evidence.ts`: integrity role for the
   profile, `AppData` and `Local`; G10 on `Local`; move the G10 rule out of
   the preview; retire the preview's "proposed" column; renew the three
   T-12 content pins on purpose.
2. Writer: replace the ordinary creation of `Boardroom\` with the helper,
   under the writer lock, followed by a fresh contract J check. `state\`
   unchanged.
3. One command, `npm run workroot -- --work-root <path>`: a read-only
   preview by default; `--create --confirm=<fingerprint>` creates once.
   Update the s07 boundary that keeps the integration out of every command.
4. Written manual reset: stop Boardroom; confirm that no
   `boardroom-workroot.exe` runs; Eric removes the work root **and**
   `%LOCALAPPDATA%\Boardroom\state` in Explorer; run the preview; create
   again. Provider homes are outside `state\` and are kept.
5. Tests: the R37 cases on the production rule; crash between every two
   steps; pre-existing `Boardroom\` in every shape; second run refuses;
   no path from the command to a provider.

**[Recommendation]** No repeat of the S3 native suite: the helper binaries
stay byte-identical and the S4 run itself is the native evidence for the
amended rule. The Architect decides this in the 009B review.

**009C, S4 on Eric's PC** (one session, needs S4-5): read-only preview; stop
if it is not feasible; create; readiness must report the work root `OK`
(R6).

## 5. Shortest path to a real Council

**[Recommendation]** Go to the first real Ask with **one provider, Claude
Code**: its official executable is already installed and its publisher was
verified. Codex and Grok are not installed and are not needed until step 5.

| Step | Assignment | Where | Needs |
|---|---|---|---|
| 1. Work root created and verified | **009B** activation, then **009C** run | Cloud, then PC | S4-1 to S4-4; then S4-5 |
| 2. Provider-home readiness | **010A** home initialization: fix A-020-01 (revalidate with both detections before writing), then **010C** on the PC: initialize, approve the Claude identity, sign in by hand | Cloud, then PC | 009C for the PC part; ADR-005, E-11 |
| 3. Attempt folders and containment | **010B**: `attempts\a-<id>` lifecycle, per-attempt TEMP (AM-5), existing Job Object launcher, cleanup and quarantine; fake provider only | Cloud | E-5, E-6. Only its PC check needs 009C |
| 4. First real Ask | **011A** Claude adapter behind the M1 contract, disabled by default; **011B** on the PC: one echo, one cancel, then one Ask typed by Eric in the browser | Cloud, then PC | 010B for the adapter; 009C, 010C, D8, E-9 and a budget of 3 calls for the PC part |
| 5. Three-provider Council | **012**: Codex and Grok homes, sign-in and adapters; one echo and one cancel each; one short Council | Cloud, then PC | 011B; AM-6; Grok prompt transport; Council budget |

**Can run at the same time:** 009B, 010A and 010B touch different code
(`src/workroot/` and the journal evidence; `src/readiness/homes.ts`; the
harness in `src/m0/`). To respect "no two threads in the same files", 009B
owns the shared status documents and the readiness report while they
overlap. The 011A parser can be written against fake output during 010B.
Project and GitHub context (007B) is independent of all five steps and stays
planned.

**Real dependencies:** 009B before 009C; 009C before 010C (the private
`Boardroom\` folder must exist first); 009C, 010B, 010C and 011A before
011B. Three PC sessions reach the first real Ask: 009C, 010C and 011B.

**Product rules kept in every step:** official headless CLIs only; Eric's
individual subscriptions; every API-key route is a blocking error, never a
fallback; every discussion starts from an explicit command by Eric;
providers never start one another; existing browser interface and engine.

### Subscription facts checked on 2026-12-24

| Provider | Published today | Effect |
|---|---|---|
| Claude Code | With a Claude-plan sign-in, `claude -p` "still draws from your subscription limits". Monthly API credits exist but need an API key ([Anthropic](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)) | Fits. Do not use the API credits. Check again before 011B: the policy changed twice in 2026 |
| Grok Build | Headless `-p` with a cached `grok login`; `XAI_API_KEY` is the other route and its example prefers it when set. Standard input is not mentioned ([xAI](https://docs.grok.com/build/cli/headless-scripting)) | The variable must never reach the child (already the rule). Direction D6 assumed standard input: reopen it before 012 |
| Codex | A ChatGPT sign-in uses the plan's included credits; an API key is billed at API rates; `forced_login_method = "chatgpt"` enforces the first. The page recommends API keys for programmatic workflows such as CI ([OpenAI](https://learn.chatgpt.com/docs/auth.md)) | Fits in principle, but Eric should weigh that recommendation in D8. Codex must also be set not to buy extra credits |

These are documentation facts, not proof for Eric's account. D8 remains his
decision. `OPENAI_API_KEY` is set globally on the PC: Boardroom never
passes it on, and the billing guard refuses Codex while it is visible (D4).

## 6. What 009A implemented

`src/readiness/s4-preview.ts` answers, read-only: *would S4 work here if the
decisions were approved?* It evaluates the proposed contract J, G10 and the
`Boardroom\` folder from the access lists the readiness run already reads,
adds the existing S2 result for the work root, and reports
`FEASIBLE_IF_APPROVED`, `NOT_FEASIBLE` or `UNDETERMINED` with reasons.

- It reads no file content, lists no folder and starts nothing. No status,
  readiness class or journal trust uses it; `creationAuthorized` is always
  false.
- The accepted rules are byte-identical (`journal-location.ts`,
  `journal-evidence.ts`, `sddl.ts`; T-12 still checks this). The native
  suite and both helper binaries are unchanged.
- T-12 also said G10 may appear only in fixtures. It now has one named
  exception, this module, with one permitted consumer. **This is a
  deliberate change to a guard test and should be reviewed.**
- Readiness report: new section "S4 preview (advisory)"; schema 5, tool
  0.5.0.

Before S4-5 is decided, Eric can run the existing read-only command
`npm.cmd run readiness -- --work-root C:\BoardroomRuntime`. It is
**not requested now**: it is most useful once 009B is merged.

## 7. Tests

Cloud (Linux, Node.js 24.24.0), final code, fingerprint
`82adef509a764e4a` (280 files). The accepted S3 evidence stays bound to
`9886459f6387c6f2`.

| Check | Result (tests / passed / failed / skipped) |
|---|---|
| Typecheck | Clean |
| M0A | 196 / 195 / 0 / 1 |
| Readiness, with new R37 | 335 / 329 / 0 / 6 |
| S3, with new s45 | 970 / 967 / 0 / 3 |
| CI policy | 14 / 14 / 0 / 0 |
| M1 application, M3 server | 35 / 35 and 25 / 25 |

The four suites of `test:all` were run as separate commands. A first
`test:all` run had one failure: the G10 comparison sat in the readiness
suite, which may not import the native suite (s24). The comparison moved to
s45; the guard was not changed. The browser suite (`test:e2e`) was not run:
no browser or server code changed. The skips are tests that need
Windows, a non-root user or the cross compiler (the helper and launcher
rebuild checks did not run here; both sources and binaries are unchanged).

R37 covers the recorded profile shape (accepted rule refuses, proposed rule
holds, nothing created, no status raised); foreign create, delete and
permission rights; a foreign owner; a null or unreadable access list; a
link; an elevated run; an ordinary against a private `Boardroom\`; an
existing work root, a provider file above it and an existing journal; and
the sanitized report.

## 8. Limits and risks

- Everything in section 6 is cloud evidence with synthetic access lists; the
  shapes follow the recorded stage B evidence. No Windows claim is made.
- The probe reads the access lists once per run. S4 checks them again before
  every write, as S3 does.
- Another program may later change the access lists of `Local`. Boardroom
  then refuses again; it never repairs them.
- Administrators and SYSTEM are trusted, and so is every program running as
  Eric. A single-user desktop application cannot defend against those.
- The preview duplicates the small G10 rule of the fixture code so that the
  accepted suite stays unchanged; s45 checks that both agree.

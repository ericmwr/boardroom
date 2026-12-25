# 010B: attempt isolation and process containment, implementation record

Assignment 010B, base `455b60f` (merge of PR #34). Scope:
[010A and 010B scopes](010A-010B-implementation-scopes.md); rules:
[ADR-007](../decisions/ADR-007-runtime-work-root-and-attempt-isolation.md)
sections 9 to 12. **Cloud work with simulated Windows parts and the fake
provider only.** Nothing was run on Eric's PC.

Owner decisions used (Eric, given with this assignment; 010A records them in
the shared documents): **E-5** remove finished attempt folders, subject to
quarantine; **E-6** the quarantine rules of ADR-007 section 12; **AM-5** own
`TEMP` and `TMP` per attempt; **ADR-007** accepted with ADR-008.

## 1. Executive summary

Each attempt can now run in its own private folder,
`attempts\a-<attempt id>`, with its own `tmp` folder for `TEMP` and `TMP`.
Boardroom launches only when the work root is verified (R6) at that moment.
After the attempt it first establishes that every process has ended, then
lists and checks everything in the folder, and removes exactly those objects,
one at a time. Anything it cannot prove is left untouched, reported, and its
reply is withheld. A reply leaves the harness only after an `eligibility: true`
entry is on disk.

The existing Windows Job Object launcher, its pins and all native binaries are
unchanged. The application (browser, coordinator) does not use this yet.

## 2. What happens to one attempt

| Step | Action | When it cannot be proven |
|---|---|---|
| Start-up pass, once per process | Classify what earlier runs left; retry ordinary removal once; report | Nothing is launched until it has run |
| Admission | Work root `OK` from the trusted journal; no blocking folder; no unknown entry in `attempts\` | `blocked_isolation`; nothing reserved, no budget used |
| Reservation | Unchanged (budget, duplicates, pause, unresolved work) | Unchanged |
| Preparation | Journal the intent; exclusive `mkdir`; journal the identity; `tmp`; check location, both link detections, identity, contract C on both folders | `unsupported`, never dispatched, never retried, counted |
| Right before dispatch | Same objects, folder holds only an empty `tmp`, no stop request | As above, or `cancelled` |
| Run | Existing launcher; working directory and `TEMP`/`TMP` are the attempt's | Existing rules |
| Settlement | Job reported empty by the verified launcher, provider was in the job, no protocol violation, nothing unresolved | Folder kept: C4 (unresolved) or B5 (unproven) |
| Inventory | Level by level, attributes before anything else, never through a link | Class B or U; nothing is removed |
| Removal | Children first; the whole chain and the object are compared again before each single `unlink` or `rmdir` | Stops at once: A (ordinary failure) or B1 (change) |
| Release | `workdir-final`, then `eligibility`, both durable | Reply withheld |

Classes, reply and launches follow ADR-007 section 12 exactly:

| Class | Example | Reply | Launches |
|---|---|---|---|
| A | locked or read-only file | Released | Continue |
| U | more than 10,000 entries, deeper than 32, unreadable entry | Withheld | Continue |
| B | replaced folder, changed permissions, unknown reparse point, hard link, unproven containment | Withheld | Stop until removed by hand and acknowledged |
| C1 | interrupted before the launch | Withheld | Continue |
| C3 | unknown entry in `attempts\` | – | Stop until it is gone; counted, never named |
| C4 | processes not accounted for | Withheld | Stop until a person accounts for them |

More than 20 kept folders also stop launches.

**Interrupted runs.** On restart an old folder is never used again. An attempt
that was interrupted while running keeps its folder, even after its processes
were accounted for. Boardroom removes a leftover only when the attempt had
finished and its contents had a durable `verified` verdict, and proves
everything again first. That never changes the decision about the reply.

## 3. Files

**Created**

- `src/attempts/root.ts`: the verified work root, through the existing readiness rules (no second implementation); the only file-system calls
- `src/attempts/inventory.ts`: inventory and single-object removal
- `src/attempts/attempt-folders.ts`: the lifecycle, start-up pass, status, acknowledgement
- `test/attempts/`: `support.ts`, `a1-lifecycle`, `a2-contents`, `a3-restart`, `a4-boundaries`
- this record

**Modified**

- `src/m0/spawn-attempt.ts`: optional `isolation` port; settlement evidence; stop requests are honoured when no process exists yet
- `src/m0/child-env.ts`: `withAttemptTemp`
- `src/m0/attempt-registry.ts`, `src/m0/types.ts`: the ADR-007 section 10 journal entries, their order rules and result types; outcome `blocked_isolation`
- `tools/diagnostics/report.ts`: `ASSIGNMENT_ID` `010B`, tool 0.5.1
- `test/fixtures/fake-provider.mjs`: one new scenario, `work-files`
- `package.json`, `tools/test-all/run.ts`: `npm run test:attempts`, also part of `test:all`

**Shared test files changed (unavoidable).** Three tests assert the exact list
of suites in `test:all`. One expected value was changed in each:
`test/readiness/r19-r22-isolation-stages-links.test.ts`,
`test/s3/s24-native-gate.test.ts`, `test/ci/ci-workflow.test.ts`. If 010A also
edits the first one, the later PR merges `main` first.

**Dependencies introduced:** none.

## 4. Tests

Cloud, Linux, Node.js 24.24.0. Source fingerprint `74d052726a74e0f8` (294 files).

| Suite | Result |
|---|---|
| Type check | Passed |
| Attempt folders (`npm run test:attempts`, new) | 92 of 92 |
| M0A | 196 of 196 |
| Readiness | 329 of 335, 6 skipped (Windows only) |
| S3 | 1,056 of 1,056 |
| CI policy | 14 of 14 |
| M1 application | 35 of 35 |
| M3 server | 25 of 25 |

The first full run had two failures, both in source-inspection tests: the
suite list in `s24`, and a pattern in the new `a4` that matched a comment. Only
test files were corrected; both files were run again and pass. The browser
suite (`test:e2e`) was not run: nothing it uses changed.

| Required coverage | Tests |
|---|---|
| Successful completion | AT-01 |
| Cancellation, timeout, stop | AT-05, AT-06 |
| Unresolved processes | AT-18, AT-31 |
| Interruption at significant boundaries | AT-30 (before each of eight journal entries), AT-31, AT-32 |
| Identity replacement | AT-08, AT-15, AT-17, AT-33 |
| Unexpected files and links | AT-08, AT-10 to AT-14, AT-34 |
| Temporary folder isolation | AT-01, AT-02 |
| Two competing attempts | AT-07 |
| Cleanup failure and quarantine | AT-16, AT-19, AT-20, AT-33 |
| Budgets and late results | AT-03, AT-05 to AT-08, AT-18, AT-30; existing M0A and M1 suites |

These tests use an emulated probe, a simulated drive and a launcher that only
speaks the protocol. They prove Boardroom's decisions, **not** NTFS behaviour,
Windows permissions or real containment. On Windows the simulated tests are
skipped.

## 5. Remaining Windows verification

None of this is authorized. It needs its own assignment, on fixtures, before a
real provider runs:

1. A folder made by Node below `attempts\` inherits exactly contract C (RW-W09, W12).
2. Links and junctions are removed as names, their targets untouched (RW-W14).
3. A locked file, a delete-pending file and a read-only file give A1, A1 and A2, and Node never clears the read-only attribute on the way (RW-W18, W24). Boardroom never calls `unlink` on an entry it saw as read-only.
4. Hard links are counted correctly (RW-W23).
5. Replacement during removal is noticed (RW-W28).
6. A crash while running and during removal (RW-W13, W30), with the real launcher.
7. How long the probe runs take. Each attempt needs at least five PowerShell starts.

## 6. Known limitations and outstanding risks

- **Time.** The checks before and after the provider add several PowerShell runs per attempt (assumption: a few seconds; not measured on Windows). The provider's own deadline does not include them; 011A must.
- **One failed probe after an attempt stops launches.** It gives B5 (`work-root-unverified`), as ADR-007 requires, until the folder is removed by hand and acknowledged. If this happens in practice, one repeat of the read-only check would be a small, separate change.
- **Same-user programs.** Another program of the same user can change a folder between a check and the next call. The checks make this visible in most cases; they cannot exclude it.
- **The last permission check is not in the same instant as the launch.** Reading permissions needs a separate process. Identity and contents are checked again directly before dispatch; permissions a moment earlier.
- **Changed file times.** A file whose size or time changes between inventory and removal counts as replaced (B1). A virus scanner should not do this; item 5 above should confirm it.
- **Containment itself** is unchanged, with the limits recorded in ADR-006.

## 7. Deviations from the plan

| Point | Choice | Reason |
|---|---|---|
| Files | `attempt-registry.ts` and `types.ts` also changed | ADR-007 section 10 puts these entries in the attempt journal |
| 5c "synchronous, no `await`" | Full check first, then a synchronous identity and content check | The Windows probe is a separate process |
| "Zero entries" | The folder holds one entry, Boardroom's own `tmp` | AM-5 |
| Interrupted attempts | Kept even after they are accounted for | Requirement 11; stricter than the ADR |
| Crash between `close` and the settlement evidence | Treated as unresolved processes | The journal cannot show that they ended |
| Records of another work root | Not inspected and not counted | That root has its own manual procedure |

Without `isolation`, `runAttempt` behaves as before (M0A tests and
diagnostics). No production caller exists today.

## 8. Interface for 011A

```ts
const { registry } = AttemptRegistry.recover(journalPath);
const folders = new AttemptFolders({ workRoot, platform, env, homeDir, repoRoot, registry });
const report = await folders.startup();        // once, before the first launch
const result = await runAttempt(spec, { ...context, registry, containment, isolation: folders });
```

`report.blocker` is `null` or a reason code; `folders.status()` gives the same
at any time, with the kept folders. `folders.acknowledge(attemptId, note)`
follows a removal by hand.

What 011A must do:

1. **Always supply `isolation`.** `workRoot` in the harness context is then unused.
2. **Use a reply only when `result.accepted` is true.** `replyText` is absent otherwise, so a withheld reply cannot enter later context by accident.
3. **Map the evidence.** `result.workdir.eligible` with `result.accepted` allows `source: 'process'`, `containment: 'job-object-contained'`, `processTree: 'terminated'`. Everything else maps to an ineligible reply. The M1 rules (`integrity.ts`) stay in force on top.
4. **One attempt journal per work root, one process.** Its place is open (recommended: the private `state\` folder). The browser server's existing instance lease can guard it. A second journal would see the first one's folders as unknown and stop.
5. **Deadlines.** The provider deadline must be shorter than the coordinator's, with room for the checks.
6. **Stop.** Pass the coordinator's `AbortSignal`. It works before, during and after the provider runs.
7. **If `runAttempt` throws,** treat the attempt as failed without a reply. Launches then stay refused until Boardroom is restarted.
8. **Show** blocked states and kept folders to the user, by reason code.

## 9. Text for the shared documents

010A owns them. Proposed for `CLAUDE.md` (commands table and rules):

> `npm run test:attempts`: attempt-folder suite (010B, AT-01 to AT-43);
> simulated Windows parts, fake launcher and fake provider; part of `test:all`.
>
> Attempt-folder rules (010B, `src/attempts/`): any launch outside the M0A
> tests and diagnostics supplies `isolation`; only `root.ts` reaches the file
> system, with single `lstat`, `readdir`, `mkdir`, `unlink` and `rmdir` calls;
> never add recursion, a retry, or an attribute, permission or rename call; a
> folder is removed only after settled processes, a complete inventory and
> unchanged identities; journal each step before the next; never release a
> reply before a durable `eligibility: true`; reasons are fixed codes, never a
> name or path. Cloud results never prove Windows behaviour.

For `PROJECT_STATUS.md`, `CHANGELOG.md` and `ROADMAP.md`: 010B implemented,
cloud tests passed, stopped for Architect review; native verification of
section 5 open; 011A not started. The commands table should also say that
`test:all` has a fifth suite.

## 10. Recommended next steps

1. Architect review, then the independent review by Grok.
2. After 010A and 010B are merged: one short native fixture assignment for section 5.
3. 011A with the interface above.

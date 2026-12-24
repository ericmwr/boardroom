# 008A — Remaining S3 Windows verification: consolidated operator plan

> **Completed (009A, 2026-12-24).** Verified natively in run 008G and
> accepted by Eric: [008G record](../reviews/M0B-prep/008G-native-run-evidence-record.md).
> D-7 and D-8 are consumed. Text below unchanged.

> **Superseded (008D, then 008F).** Steps 1 to 7 ran in 008B; stage D ran
> in 008C and failed at S3-W16, and in 008E failed at S3-W05. Use the
> [008F record, section 8](008F-w05-correction-and-stage-d-consolidation.md#8-minimum-remaining-windows-verification)
> instead. Sections 4 to 6 stay valid as background. Text below unchanged.

| Item | Value |
|---|---|
| For | Eric, on the Windows PC, **only when a run assignment names the steps** |
| Status | **Prepared, not executed, approves nothing.** Written in Assignment 008A |
| Commands | The exact commands, expected lines and STOP texts are in the [guide](005B.3E-S3.4-windows-verification-guide.md) (the only operational procedure, updated in 008A). This plan is the one-page overview: what remains, in which order, with which authorization |
| Evidence class | Native Windows evidence from Eric's PC (normal, non-elevated account). Never replaced by cloud or hosted CI results |

## 1. Workspace and installation

| Item | Value |
|---|---|
| Revision | The `main` merge commit that contains Assignment 008A, named in full by the run assignment (a later documentation-only merge keeps the fingerprint) |
| Workspace | A **new, empty** folder outside any repository (for example `Documents\boardroom-native-008A`), ZIP of that revision extracted into it. Never reuse an earlier run's folder. Keep the folder until S3 acceptance: later stages read its `diagnostics-output` |
| Shell | Windows PowerShell 5.1, not elevated; Node.js 24; always `npm.cmd` |
| Installation | `npm.cmd ci --ignore-scripts --no-audit --no-fund` (3 packages). Nothing else is installed; no provider, no sign-in |

## 2. Identities stage A must print

| Identity | Value |
|---|---|
| Source fingerprint | **`6df3502a9bb1598a`** over 271 files (computed on the 008A branch; binding only if the run assignment repeats it for the merged revision) |
| Production work-root helper | SHA-256 `9cf14beee3a2f4ba24f0b167bccf2a484c3b447371ab30df1fce701f07ffdc76` (prefix `9cf14beee3a2f4ba`), unchanged |
| Test-variant helper | SHA-256 `7c2778fb97b23969b454d6a88fcfeb58ad70d6262b34327fc87a2ee767f9f4a3` (prefix `7c2778fb97b23969`), unchanged |
| Containment launcher | SHA-256 `85abf9ff63c85e26a24000ca05d5da261ecced9e2742c8a7dfa5d09fe4e30c09` (prefix `85abf9ff63c85e26`), unchanged |
| Native suite | `boardroom-s3-native-suite` 0.6.0, report schema 5, assignment label `008A` |

Any difference: **stop**; the reviewed code is not what is running.

## 3. Sequence, expected outcomes and authorizations

One session in one folder. Guide step numbers in brackets.

| # | Step | Expected outcome | Authorization needed |
|---|---|---|---|
| 1 | Prepare, download, check, install [0 to 2] | Folder OK; three hashes as above; `added 3 packages` | Run assignment |
| 2 | Stage A [3] | S3-W01 PASS, exit 0, identities of section 2 | Run assignment |
| 3 | Stage B [4] | S3-W21 PASS, exit 0; design R preflight PASS, longest length at most 100 | Run assignment (`--confirm-read-only`) |
| 4 | C1 `test:all` [5] | `Overall: PASS (all 4 suites passed)`, exit 0, `fail 0` in every suite; no new native report folder; no `br-s3-*` count change | Run assignment must **name C1** |
| 5 | Stage E baseline [6] | S3-W18 PASS (0 blocking, 20 acknowledged), S3-W19 PASS, exit 0 | Run assignment |
| — | **STOP POINT 1**: send evidence | Architect review | — |
| 6 | Stage C [7] | S3-W22, W23, W27, W30 PASS; nothing left; exit 0 | **New D-7** for `6df3502a9bb1598a` and helper prefix `7c2778fb97b23969` |
| 7 | Stage E after C [9] | As step 5 | The run it checks |
| — | **STOP POINT 2**: send evidence | Architect review | — |
| 8 | Stage D [8] | 17 cases, S3-W24 last. Every case PASS and **exit 6** (`CONDITIONAL_COMPLETION_REVIEW_REQUIRED`): `w24b`, its case folder and the run folder are kept, marked "declared by the case" | **New D-8 / E-2 (ii)** for `6df3502a9bb1598a`, after a complete stage C pass |
| 9 | Stage E after D [9] | S3-W18 **not** PASS: it lists the kept run folder as "declared preserved helper output (exit 6)". That is the expected evidence | The run it checks |
| — | **STOP POINT 3**: send evidence, remove nothing | Architect review of the exit 6 run and of the S3-W24 claims | — |
| 10 | Removal of the declared `w24b` folders (section 5) | Three non-recursive removals succeed | **Separate written owner authorization** naming each folder, after the Architect's review |
| 11 | Final stage E, same folder [9] | S3-W18 PASS (0 blocking, 20 acknowledged), S3-W19 PASS, exit 0 | Run assignment |

Not needed again: the W10 recovery (closed,
[closeout](008A-w10-recovery-closeout.md)); a native run of S3-W10,
S3-W14, S3-W11 `no-user-entry` or S3-W12 part a (simulation only since
008A).

Optional, never a replacement for any step: one Windows CI run of the
merged revision before the session (needs Eric's own dispatch
authorization).

### Stage D: what is new, what is a regression re-run

| Rows | Status before | In this stage D |
|---|---|---|
| S3-W02, W03, W04, W06, W07, W09 | PASS in Stage D Run 2, carried conditionally (E1; comparison in the [008A record, section 5](008A-s3-native-suite-corrections-record.md#5-e1-evidence-carry-forward-4c-5)) | Run again as regression (the runner has no selector). A contradicting result supersedes the carried evidence |
| S3-W11 (`deny-user-ea`, `owner-rights`), W16, W17 (optional), W05, W12 parts b to e, W13, W25, W26, W28, W29 | Never run natively | First native evidence. Removal is expected from the structural screen only; the run itself is the removal evidence |
| S3-W24 | Never run natively | Last. `w24a` expected fully removed; `w24b` kept (declared) |

## 4. Stop conditions

Stop, run stage E only, send the reports and remove nothing when:

- any identity differs; any exit code other than the expected one;
- exit 2 (gate refused), 4 or 5 (blocked), 1 or 3 (failure, undeclared
  leftover, unresolved process, mismatch with the folders present);
- **stage D exit 0** (S3-W24 kept nothing: the intended `w24b`
  observation was not made; report it, it is a finding, not a pass of
  that claim);
- stage D exit 6 with any kept object other than S3-W24's `w24b`, its
  case folder and the run folder;
- S3-W24 reports `BLOCKED` or an unresolved helper (branch C);
- any S3-W24 line starting `UNOBSERVED, NOT CREDITED` or `DIFFERENT
  OBSERVATION, NOT CREDITED` (the stage may still end with exit 6 or 0;
  the claim is not credited and goes to the Architect);
- Windows blocks a program (never turn a protection off);
- an acknowledged `%TEMP%` name appears or disappears.

Never: rerun a stage to see whether it passes, run stage C twice,
remove a folder to let a stage start, use `rmdir /s`, wildcards,
`takeown`, `icacls`, `attrib`, File Explorer delete or an elevated
window.

## 5. Declared S3-W24 preservation and its removal

- **Why it is kept.** In `w24b` the test helper may create the folder
  after its writer process was stopped, so the run has no creation proof
  and, by rule, never removes it. This is the only declared preservation
  left in the suite; it runs last so nothing else is blocked by it.
- **What is kept.** One folder `w24b` (private descriptor: the current
  user has full control), its case folder `b-…` and the run folder
  `br-s3-…` under `%LOCALAPPDATA%`. If the helper did not create it,
  nothing is kept and stage D ends with exit 0 (stop condition above).
- **Removal.** Only after the Architect has reviewed the exit 6 run and
  Eric has authorized the removal in writing, naming the run folder and
  case folder from the stage D report: [guide, Appendix
  A](005B.3E-S3.4-windows-verification-guide.md#appendix-a--manual-removal-only-after-the-architects-review-on-separate-written-instruction)
  (look first; three `rmdir` commands without `/s`, deepest first).
  Expected to succeed by ordinary means (structural expectation, not yet
  observed).
- **If a removal is refused** ("Access is denied", "not empty", an
  unexpected entry): stop and report. **No** permission change,
  ownership change, elevation or recursive removal follows from this
  plan; the W10 recovery method was a one-time exception and is not a
  routine step. A refusal needs a new Architect and owner decision.
- Removal grants no suite provenance and is not itself acceptance
  evidence.

## 6. Final report coverage accounting

For the Architect to credit complete sanitization evidence
([investigation record, section 20.3](005B.3F.4C-stage-d-run-2-w10-investigation.md#203-requirement-before-crediting-complete-sanitization-evidence)):

| Run folder (in order) | Shareable reports | Scanned by the final stage E's S3-W19? |
|---|---|---|
| A | `report.md`, `report.json` | Yes |
| B | 2 | Yes |
| E baseline | 2 | Yes |
| C | 2 | Yes |
| E after C | 2 | Yes |
| D | 2 | Yes |
| E after D | 2 | Yes |
| Final E | 2 | **No** (its own reports; checked at generation time only: a recorded gap for the Architect) |

Expected in the final S3-W19 note: **14 shareable reports checked, zero
findings**. Eric records each run folder name and exit code as he goes;
any report that is missing, unreadable or failed its generation-time
check is an evidence gap for review, never a pass. C1 produces console
text only (no shareable report; read it before sending, it can contain
a user name in a path).

Row accounting the final review needs: 30 inventory rows = 25 required
(23 fully native, 2 partly native: S3-W11, S3-W12) + 1 optional (S3-W17)
+ 3 simulation only (S3-W08, W10, W14) + 1 not testable (S3-W15). Native
cases: A 1, B 1, C 4 plus the C1 command (S3-W20), D 17, E 2. S3-W10
keeps one historical read-back observation; its removal is never
credited. S3-W24 is credited claim by claim, only as observed.

## 7. Operator work reduced

- Recovery steps RC-1 to RC-6 are complete and drop out.
- Stage D has 17 cases instead of 19 and can keep at most one declared
  object (three before), so at most one reviewed removal follows.
- One download, one install and one folder serve all eleven steps.

Possible further reductions, **not assumed, each needs the Architect's
decision** before a run assignment uses it:

| Option | Saving | What is given up |
|---|---|---|
| R-1: skip step 7 (stage E after C) | One command | Nothing as a gate (stage D itself refuses on any leftover and requires the complete stage C pass); the final S3-W19 then checks 12 reports. The stage C report is still scanned by the later stage E runs |
| R-2: give D-7 together with the run assignment | STOP POINT 1 becomes a self-check against the guide | The Architect's review of stages A, B, C1 and E before the first fixture creation |

D-8 cannot be merged the same way: it depends on the reviewed stage C
result.

## 8. Remaining owner authorizations

| Authorization | For |
|---|---|
| Merge of the 008A pull request | Fixes the revision and fingerprint |
| Run assignment naming steps 1 to 5 (C1 by name), 7, 9 and 11 | Read-only stages and C1 |
| D-7 for `6df3502a9bb1598a` / `7c2778fb97b23969` | Stage C |
| D-8 / E-2 (ii) for `6df3502a9bb1598a` | Stage D |
| Written removal instruction naming the folders | Step 10 |
| (Optional) Windows CI dispatch | Hosted regression run only |

After step 11 the evidence goes to the Architect. **S3 native
acceptance is the Architect's and Eric's decision; no step of this plan
grants it**, and none authorizes a real work root (S4) or a provider.

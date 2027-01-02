# 016D-1E: both Windows runs, evidence and reviews

**Source:** the evidence package given by Eric with Review 109 on 2027-01-01: Review 104, both original reports, both authorizations and the outcome of Review 105 (SHA-256 of the file `f053551bf7df1fb6417455576364dba10fb6dd792a7f3391829bfa6692fd23b8`). All values below were compared with it. This repository is public, so the facts are recorded here and the complete original stays in the project's private files. Before, this record rested on the summary in Review 105; that summary agrees with the originals.

| Event | Result |
|---|---|
| Review 103 | PR #62 accepted; order: part A, review, part B, review |
| Merge | Eric's confirmation 2026-12-31; `8444b7dbc38584d95ced24cf6f6582180a5d2e9c`, fingerprint `a3caa48143fe6cb3` |
| Part A, offline check XI-01 to XI-06 | **Passed: exit 0, 31 of 31 claims observed** |
| Review 104 | **Part A accepted.** Part B proposed for Eric's authorization |
| Part B, extension check | **Run once. Result `REVIEW`** |
| Review 105 | Part B inconclusive; 016D-1F assigned |

## Eric's two authorizations

Verbatim replies. The scope is that of the request directly before each; Eric did not type the longer texts proposed in the procedure.

| Part | Reply | Scope | State |
|---|---|---|---|
| A | "downloaded and approved" | One offline investigation check for fingerprint `a3caa48143fe6cb3` and fixture helper `d3feebed9e15dec8`, invented material only; part B separate | Used |
| B | "approved" | One execution of three planned starts of Claude Code 2.1.358 (`3aa9da6362ba934b`), not signed in and offline, fingerprint `a3caa48143fe6cb3`; no question, no X1, no marker search | Used. The run ended at the first start; **the two other starts do not carry forward** |

## Part A

| Item | Value |
|---|---|
| Time | 2026-12-31, 17:53:39 to 17:58:38 UTC (4:59) |
| Tool | boardroom-investigation-verification 0.2.0 (016D-1E); exit 0; not stopped early |
| Computer | Windows 10.0.26300, Node.js 24.20.0, PowerShell 5.1.26100.10248 |
| Pinned files | helper `b3c3bc096e9c416b`, fixture helper `d3feebed9e15dec8`, launcher `85abf9ff63c85e26` |
| Invented objects | 71 created, 71 removed, 0 left; run folder removed |
| Blocking fixtures | 0 before, 0 after |

| Case | Result | Time | Claims | Observed |
|---|---|---:|---:|---|
| XI-01 Complete investigation | PASS | 53 s | 10 | Job reported empty; 4 uses, 4 results equal by SHA-256; old address silent, old secret refused (403); the optional claim about another address of the PC observed too |
| XI-02 Stop | PASS | 49 s | 3 | The right secret: 200 before Stop, 403 after; stored as stopped, no answer |
| XI-03 Time limit | PASS | 61 s | 2 | Ended with every process; stored as timed out |
| XI-04 Foreign behaviour | PASS | 84 s | 6 | Withheld: `tools-offered`, `tool-requested`, `wrong-secret`, `ledger-call-not-reported`, `answer-missing`; ten uses at once answered |
| XI-05 Update of the database | PASS | 6 s | 4 | Form 8 to 9, 50 rows compared; older form refuses with `SchemaTooNewError`; way back works |
| XI-06 Extension check, simulated program | PASS | 38 s | 6 | Three starts ended; 0 variables differ; lists 2, 0, 0; one try of each group refused; one message before the end at a sign of a turn; every test folder removed |

**Seen in XI-06:** the number of other processes at the end was 0 in all three starts, in the cloud rehearsal it is 1. So the process that the simulated program leaves behind was already gone when Windows was asked; probably it ends with its parent there (the same was seen in F-008F-4; not examined). Shown is that every process had ended, not that one left behind had to be ended. The acceptance is not affected.

## Part B

| Item | Value |
|---|---|
| Time | 2027-01-01, 15:38:04 UTC |
| Starts | `default` only |
| Reached; stopped early; end | started; `unknown-line`; by Boardroom |
| Account; version; extensions | no answer; not named; no answer |
| Documented messages | none |
| Error output | 0 bytes |
| Tries through the proxy | all four groups 0 |
| Network directly before and after | only the PC itself |
| Every process ended; number of others | yes; not reported |
| Files made | own folder 4, user folders 0, temporary 1, working folder 0; known names `.claude.json`, `backups`, `sessions`; other names 0 |
| Test folder; watched places outside | removed; none changed |
| Question; launches | none; five Claude launches remain |

Review 105 adds that the network adapter of WSL was seen in use **later**. The report's own question directly after the end found only the PC itself. For the next session: look again directly before the run, as the procedure says, because such an adapter can come back by itself.

## What this shows, and what not

- Shown: the protections worked. The program started in the prepared environment, said something Boardroom did not know **before** it answered the first message, was ended, and its test folder was removed.
- Not shown: which message it was, what extensions 2.1.358 has, and whether the setting switches them off. The line was not kept, by design, and cannot be recovered.
- Nothing follows for X1: its evidence is unchanged, its cause stays "most probably built-in extensions".

## Review 109 (2027-01-01)

PR #63 at `4d781f0ee5520380333d56acb4e3b177e2c5f522`, fingerprint `41177cf7ef045d6f`: **technical corrections accepted, A-106-01 closed.** F-1 to F-4 stay as decided. XI-06 alone is repeated; the results of XI-01 to XI-05 stay valid. That an ordinary text line ends the session, and the targeted rerun after the timing correction, are accepted. Asked for: this evidence, then a brief check of the documents and Eric's confirmation to merge. Nothing else is authorized; all launch limits stay.

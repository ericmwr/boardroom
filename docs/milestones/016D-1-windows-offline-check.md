# 016D-1: Offline Windows check of investigations

**Status: run once on 2026-12-30, passed, accepted (Review 081; [evidence](../reviews/016D-1-native-investigation-evidence-record.md)). The authorization is used; no run is needed for that version.** The version of 016D-1E (XI-01 to XI-06) also passed and is accepted ([evidence](../reviews/016D-1E-windows-runs-evidence-record.md)). Next: XI-06 alone ([016D-1F](016D-1F-windows-procedure.md)), not authorized. The text below is the procedure as it was before. Rehearsed in the cloud with simulated Windows parts (IN-90 to IN-93). A rehearsal is never Windows evidence.

It answers one question before X1: do the Reader, the attempt folder, the launcher and the end of a run work together on Eric's PC? The real launcher starts a **simulated** program from this repository. No
provider, sign-in, installation, launch from the budget or real Boardroom data. The only connection is on the PC itself (`127.0.0.1`).

## 1. What it checks

| Case | Subject | Claims |
|---|---|---:|
| XI-01 | A complete investigation: program inside the Job Object, own empty folder, secret on no command line and in no record, same text as in the ledger (also `größe レシピ.md` and an emoji), old secret refused, port free, folder removed | 10 |
| XI-02 | **Stop:** the Reader refuses at once while the program still runs, then everything ends | 3 |
| XI-03 | **Time limit** (15 seconds here) | 2 |
| XI-04 | Further tool offered, foreign tool used, wrong secrets, ten uses at once, a use not reported, early end | 6 |
| XI-05 | An invented conversation database: checked copy, form 8 to 9, refusal by the older form, file free at once, way back | 4 |

`npm.cmd run --silent native:investigation -- --list` prints every claim. One claim is optional: the same port on another address of the PC. Without another network address it says "not observed".

Safety claims stop the run at once: a program outside the Job Object, a visible secret, text given to a program with foreign tools, a Reader that answers after Stop.

## 2. The session

**Only after** review and merge, and after Eric's authorization for one fingerprint and one helper (section 4). Same place, rules, exit codes and cleanup as X0
([sections 1 and 3](016C-X0-windows-snapshot-check.md#1-where-it-works)): one new private folder `%LOCALAPPDATA%\br-s3-<random>`, removed one noted object at a time.

1. Close Boardroom. Download the ZIP of the exact merged revision (`https://github.com/ericmwr/boardroom/archive/<full revision>.zip`) and extract it to a **new** folder. `npm ci` is not needed.
2. In a normal Windows PowerShell window (**not** as administrator), in the folder that contains `package.json`:

   ```
   npm.cmd run --silent native:investigation -- --preview
   ```

   Expected: fingerprint and helper of the authorization, `Earlier fixtures: 0 blocking`, `Ready.` and the command of step 3. **STOP** if anything differs, and send these lines.
3. Run the printed command once and let it end by itself (expected: a few minutes, not measured on Windows):

   ```
   npm.cmd run native:investigation -- --run --confirm=<fingerprint>:<helper>
   ```

   If Windows Firewall asks about Node.js, choose **Cancel** and mention it in the answer. Nothing here needs access from outside.
4. Send only `report.md` from the named folder below `diagnostics-output\native-investigation`. **STOP in every case:** no second run, nothing removed or renamed.

Passed means exit 0. The invented databases and the notes of the simulated program stay in the output folder on purpose.

## 3. What it cannot show

- Anything about Claude Code: whether it connects, which tools it reports, what it keeps. That is X1.
- The checks of the real program, its folder and the sign-in. Their Windows evidence comes from the live questions so far.
- That another program of the same Windows user could not read memory or environment of the simulated program. It could; see the [record, section 7](016D-1-claude-investigation-record.md#7-what-windows-can-and-cannot-guarantee).

## 4. Authorization needed from Eric

After review and merge, one sentence, for example: "I authorize one run of the offline investigation check for fingerprint `<16 characters>` and helper `<prefix>`, on invented material only." A merge
confirmation is not this authorization. Any code change makes the values invalid.

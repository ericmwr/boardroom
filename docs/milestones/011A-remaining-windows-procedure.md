# Remaining Windows steps before the first live question

> **Status (011B):** sitting 1 is done and accepted, and the code change is [011B](011B-first-live-ask-enablement.md).
> For sitting 2 use section 3 of that record.

**Proposal for review. Nothing here is authorized.** Two sittings on Eric's PC, with one small
reviewed code change between them. Not repeated: S3, the work root (009C), Claude's home (010C).

Use **Windows PowerShell**, opened normally (**not** "Run as administrator"), and always `npm.cmd`.
Run no other Boardroom command at the same time. At anything unexpected: **STOP**, change nothing,
and send what the step names.

## Sitting 1. Regression run, then sign-in

After pull request 38 is merged.

1. Download `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`, extract it to a new,
   empty folder and go to the folder that contains `package.json`:

   ```
   Set-Location -LiteralPath "<that folder>"
   npm.cmd run --silent native:attempts -- --preview
   ```

   Expected: fingerprint `952a6ceaf5473b97`, fixture helper `d3feebed9e15dec8`,
   `Earlier fixtures: 0 blocking`, `Local folder: verified`, `Ready.` The preview only reads.
2. Run the command the preview printed, once, and leave the window open until it ends:

   ```
   npm.cmd run native:attempts -- --run --confirm=952a6ceaf5473b97:d3feebed9e15dec8
   ```

   It starts only a fake provider. Send **only `report.md`** from the folder named in the last lines.
   **Expected: exit 0**, 9 of 9 cases. With any other exit code, **STOP**: do not repeat it and do not
   sign in. The meaning of each code is in the
   [010D record, section 5](010D-attempt-isolation-windows-verification.md#5-proposed-windows-session-one-sitting).
3. Only with exit 0 and a separate authorization: the
   [sign-in procedure](011A-windows-claude-sign-in-procedure.md), steps 1 to 8. Its step 3 shows the
   program's full SHA-256. Send that value; it is not secret.

## Between the sittings. One small code change

Claude prepares one pull request that fills in five reviewed values and nothing else: the accepted
regression run, the sign-in confirmation, the approved program (full SHA-256), the model name and the
call budget. **Decision for the Architect:** this changes the fingerprint again. Recommendation: no
further 010D run, because only the constants in `src/live/policy.ts` and `src/readiness/identity.ts`
change and the suite uses neither. The review confirms that from the diff.

## Sitting 2. The first live question

Needs that pull request merged and Eric's authorization of the call.

1. Download and extract the merged revision as before, then:

   ```
   npm.cmd ci
   npm.cmd run boardroom:install
   npm.cmd run boardroom -- --work-root C:\BoardroomRuntime
   ```

2. Open the printed link, press **Check readiness**. All fourteen lines must be fine; otherwise **STOP**
   and send the text of the failing line.
3. Choose **Live**, write the agreed neutral question, compare the exact text in the dialog, approve it
   and press **Send to Claude**. Do not send a second question.
4. Send the answer, or the complete message shown in its place, including the word in brackets.

## Authorization texts (proposals)

> **Regression run.** I authorize one run of `npm run native:attempts` on my PC at revision
> `<merge commit>`, fingerprint `952a6ceaf5473b97`, fixture helper `d3feebed9e15dec8`. It may create
> and remove its own private folders in `%LOCALAPPDATA%\br-s3-*`, start and end its own fake-provider
> processes, and set the read-only flag on one of its own files.

> **Sign-in.** The text at the end of the
> [sign-in procedure](011A-windows-claude-sign-in-procedure.md#authorization-text-proposal).

One use each, whatever the result.

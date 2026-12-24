# 009C: preview and single creation of the work root on Eric's PC

**Proposed procedure. Nothing here is authorized.** It has two parts with two
separate authorizations. Part 1 only reads. Part 2 makes the one permanent
change and needs decision **S4-5**, given for one exact fingerprint after the
Architect has seen the output of part 1.

| | Part 1: preview | Part 2: creation |
|---|---|---|
| Authorization | An assignment that names the revision | **S4-5**, naming the fingerprint that part 1 printed |
| Changes on the PC | One downloaded folder | `%LOCALAPPDATA%\Boardroom`, `state\` with the journal, and `C:\BoardroomRuntime` with its marker and an empty `attempts\` |
| Provider, sign-in, network | None | None |
| Existing permissions | Unchanged | Unchanged |

Use the built-in **Windows PowerShell**, opened normally (**not** "Run as
administrator"), and always `npm.cmd`. No `npm ci` is needed: the command uses
only Node.js itself. Each command may take a few minutes, because
permissions are read again before every step.

## Part 1. Preview

1. Download the ZIP of the exact revision the assignment names
   (`https://github.com/ericmwr/boardroom/archive/<full revision>.zip`) and
   extract it to a new, empty folder.
2. In PowerShell, go to the extracted folder that contains `package.json`:

   ```
   Set-Location -LiteralPath "<that folder>"
   node --version
   Get-FileHash -Algorithm SHA256 -LiteralPath .\native\win-workroot-helper\bin\boardroom-workroot.exe | ForEach-Object { $_.Hash.ToLower() }
   ```

   Expected: `v24.…` and
   `b3c3bc096e9c416b3ba1a7f62e850f5181f9e4c2d0e221f2b2d58f51f8ee4768`.
   **STOP** otherwise.
3. Run the preview:

   ```
   npm.cmd run --silent workroot -- --work-root C:\BoardroomRuntime
   ```

   Expected: every line `OK`, the fingerprint named in the assignment, and
   `RESULT: CAN BE CREATED. Nothing was changed.`
4. **STOP here in every case.** Send the complete output. Keep the folder
   unchanged.

If a line says `REFUSED` or `UNKNOWN`, do not create a folder by hand and do
not change a permission.

## Part 2. Creation (only with S4-5)

Same folder, same window type, nothing changed since part 1.

1. Run, with the fingerprint S4-5 names:

   ```
   npm.cmd run --silent workroot -- --work-root C:\BoardroomRuntime --create --confirm=<fingerprint>
   ```

2. Expected last lines:

   ```
   Readiness: work root OK, state R6.
   RESULT: CREATED AND CONFIRMED. This authorizes no provider.
   ```

3. Run the preview command of part 1 once more. Expected:
   `RESULT: ALREADY CREATED AND COMPLETE. Nothing was changed.`
4. Send both outputs.

**If anything else appears, STOP.** Do not run the creation again, and do not
rename or remove anything. Run the preview once, send both outputs, and wait.
The [manual recovery procedure](../readiness/work-root-manual-recovery.md)
is used only after that review.

S4-5 is used up by one creation run, whatever its result.

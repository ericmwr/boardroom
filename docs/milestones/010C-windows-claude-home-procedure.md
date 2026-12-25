# 010C: create Claude Code's dedicated home on Eric's PC

**Proposed procedure. Nothing here is authorized.** Part 1 only reads. Part 2
creates five objects and needs Eric's authorization for one exact fingerprint,
after the Architect has seen the output of part 1. No provider is started and
nobody signs in.

**Needed first:** 009C is finished with
`RESULT: CREATED AND CONFIRMED`. It made the private Boardroom folder. Without
it, part 1 answers `[app-folder-missing]`. If a manual recovery left
`state-set-aside` in that folder, finish the recovery's last step first.

Use the built-in **Windows PowerShell**, opened normally (**not** "Run as
administrator"). No `npm ci` is needed.

## Part 1. Preview

1. Download the ZIP of the exact revision the assignment names
   (`https://github.com/ericmwr/boardroom/archive/<full revision>.zip`),
   extract it to a new, empty folder and go to the folder that contains
   `package.json`:

   ```
   Set-Location -LiteralPath "<that folder>"
   node --version
   ```

   Expected: `v24.…`. **STOP** otherwise.
2. Run the preview:

   ```
   npm.cmd run --silent readiness -- --init --provider claude
   ```

   Expected: the fingerprint named in the assignment, five lines that begin
   with `create`, only `claude` as provider, and
   `RESULT: CAN BE INITIALIZED. Nothing was changed.`
3. **STOP here in every case.** Send the complete output.

## Part 2. Creation (only with authorization for that fingerprint)

1. In the same folder:

   ```
   npm.cmd run --silent readiness -- --init --provider claude --apply --confirm=<fingerprint> --work-root C:\BoardroomRuntime
   ```

   Expected last line:
   `RESULT: claude HOME CREATED AND CONFIRMED. No sign-in was made and no provider is authorized.`
2. Run the preview of part 1 again. Expected: `RESULT: ALREADY INITIALIZED.`
3. Send both outputs and the newest `boardroom-readiness-….md` from
   `diagnostics-output`.

**If anything else appears, STOP.** Do not repeat the creation, and do not
create, rename or remove anything. Run the preview once and send everything.

The authorization is used up by one run, whatever its result. An interrupted
run that the preview calls `CAN BE CONTINUED` needs a new one.

## After 010C: what is still missing before the first real Ask

Preparation only. **None of these steps is authorized or was carried out.**

| # | Needed | Who |
|---|---|---|
| 1 | 010B merged: attempt folder, own temporary folder, containment, cleanup | Eric, after review |
| 2 | **D8**: is personal, scripted use of the Claude subscription acceptable under Anthropic's current terms? | Eric |
| 3 | **E-9**: may Claude Code store its sessions in the dedicated home? | Eric |
| 4 | Approved identity of `claude.exe` (publisher and SHA-256 from a fresh readiness report), as a reviewed change | Architect, Eric |
| 5 | Sign-in procedure: in one window with `CLAUDE_CONFIG_DIR` set to the dedicated home, only Eric types, Boardroom never sees the sign-in. The exact command and what Claude Code writes into the home must first be confirmed from current official documentation | Own assignment |
| 6 | 011A: the Claude adapter, disabled by default | Cloud assignment |
| 7 | **Call budget** for one echo, one cancel and one Ask, and evidence that API billing is not used | Eric |

**To watch at step 5 (assumption, not verified):** if Claude Code itself
changes `settings.json` in the home, readiness reports the home as `MODIFIED`
and Boardroom will not repair it. The sign-in assignment must check this before
the first Ask.

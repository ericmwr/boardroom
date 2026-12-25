# Runtime work root: manual recovery (owner decision S4-4)

For the day a work-root creation was interrupted or the preview refuses an
existing work root. **Eric performs these steps by hand, and only after the
Architect has seen the preview output.** Boardroom has no recovery code and
never removes anything itself. This document authorizes nothing.

The work root and its journal hold nothing of value; they can be created
again. These are **never** part of a recovery:

| Keep | Where |
|---|---|
| Provider homes and sign-ins | `%LOCALAPPDATA%\Boardroom\providers` |
| The provider-home creation record | `%LOCALAPPDATA%\Boardroom\provider-homes.jsonl` |
| The Boardroom folder itself | `%LOCALAPPDATA%\Boardroom` |
| Conversation history | `data\` in the Boardroom application folder |
| Everything else in `C:\` and `%LOCALAPPDATA%` | |

**A folder's name is never proof.** That a folder is called
`C:\BoardroomRuntime` does not show that Boardroom made it.

## Step 1. Everything has stopped

1. Close the Boardroom browser application and its window, and every
   window in which `npm.cmd run workroot` was started.
2. In a normal Windows PowerShell window:

   ```
   Get-Process -Name boardroom-workroot -ErrorAction SilentlyContinue
   ```

   Expected: no output. If a process is listed, wait one minute and repeat.
   **STOP** if it is still there: do not end it, do not continue.
3. If you are not sure that no other `npm.cmd run workroot` is running,
   restart Windows and begin again.

## Step 2. Ask Boardroom what it can prove (changes nothing)

```
npm.cmd run --silent workroot -- --work-root C:\BoardroomRuntime
```

Copy the output into a text file. Use the same source version that made the
interrupted creation.

**First look at the journal. Damaged or untrusted evidence ends the
recovery, whatever else the output says**, also when a folder is present,
absent, or shown as matching (Architect Review 045). Continue to the second
table only when the check line `Journal` says `OK` and the section
`Ownership facts` has a line `journal TRUSTED` or `journal ABSENT`.

| The output says about the evidence | Go to |
|---|---|
| The check line `Journal` says `REFUSED` or `UNKNOWN` (also for inconsistent record times), or `Ownership facts` says `journal CORRUPT`, `TAIL_UNRESOLVED`, `UNTRUSTED`, `UNCERTAIN` or anything other than `TRUSTED` or `ABSENT` | **STOP**, send the output for review. Not case A, B or C |
| A finding that begins with `journal-` or is `inspection-uncertain` | **STOP**, as above |
| No `Ownership facts` at all, or any `REFUSED` or `UNKNOWN` for Session, Journal permissions, Boardroom folder, State folder or Other writer | **STOP**, as above |

A stop means: change nothing, rename nothing, remove nothing, create nothing,
also not at another location. Then use the first row that matches:

| The output says | Meaning | Go to |
|---|---|---|
| `ALREADY CREATED AND COMPLETE` | Nothing is wrong | Stop. Nothing to recover |
| `CAN BE CREATED` | The interruption left nothing in the way | Stop. A new creation needs its own authorization |
| `folder identity matches the journal: yes` | Boardroom's own record names exactly this folder | Case A |
| `folder identity matches the journal: NO` | Another folder now has this name | Case B |
| `folder present` and `not applicable` | A folder exists, but no record names it | Case B |
| `folder absent`, state `R7` or finding `creation-unresolved` | Only the journal is in the way | Case C |
| Anything else | Not covered here | **STOP**, send the output for review |

Every case below needs the check line `Journal` `OK` and `journal TRUSTED`
(case B: `TRUSTED` or `ABSENT`) **in the newest preview**. If a later preview shows anything else,
**STOP** at that point.

## Case A. The folder is proven to be Boardroom's

1. **Contents.** The preview must say `other entries 0`. Open the folder in
   Explorer. It may hold only `boardroom-work-root.json` and an **empty**
   folder `attempts` (either may be missing). **STOP** if there is anything
   else, including inside `attempts`.
2. Open `%LOCALAPPDATA%\Boardroom\state`. It must hold only
   `work-root.jsonl`. **STOP** otherwise.
3. Repeat step 1.2 and step 2 immediately before the next action. The answer
   must be the same.
4. **Rename, do not delete.** In Explorer rename `C:\BoardroomRuntime` to
   `C:\BoardroomRuntime-set-aside`, then
   `%LOCALAPPDATA%\Boardroom\state` to `state-set-aside`. **STOP** if
   Windows asks for administrator permission.
5. Run the preview again. Expected: `CAN BE CREATED`. Creating again needs a
   new authorization from Eric for that source fingerprint.
6. Remove the two `-set-aside` folders only after a new work root has been
   created and confirmed (`R6`), and only if their contents are still those of
   points 1 and 2. Until `state-set-aside` is gone from the Boardroom folder,
   the provider-home initialization (010A) refuses with `[unexpected-entry]`.

## Case B. The folder is not proven to be Boardroom's

**Do not rename, change or remove it**, even if it looks like Boardroom's.
Find out what it is (owner, creation time, contents). The safe way forward
is another location, for example `C:\BoardroomRuntime2`: run the preview with
that path. The old folder stays where it is.

## Case C. No folder, only an old record

1. Check in Explorer that `C:\BoardroomRuntime` does not exist. If you moved it
   yourself, put it back and start again at step 2.
2. Check the contents of `%LOCALAPPDATA%\Boardroom\state` as in case A,
   point 2, and rename only that folder to `state-set-aside`.
3. Continue with case A, point 5.

The set-aside journal is evidence. Keep it until the review is finished.

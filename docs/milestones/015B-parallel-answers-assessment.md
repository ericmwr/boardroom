# 015B preparation: running the first three answers at the same time

- **Assessment only.** No parallel execution is built in 015A. Read from the code of 015A; nothing was measured on Windows.
- Turns 1 to 3 (Codex, Claude, Grok) see only the question. Turns 4 to 6 depend on earlier answers and must stay in order.

## 1. Result in short

1. It is possible without weakening isolation. The three turns use three different providers, so no provider folder is shared.
2. **The gain is limited.** It can save at most the time of the two faster answers: never more than 4 minutes under today's limits, probably less.
   Grok's critique in turn 4 stays, and the largest delay of the first Council, Eric's approvals, is already removed by 015A.
3. **Recommendation:** first read the time of each turn from an existing Council. Build 015B only if Codex and Claude together took more than
   about 90 seconds in turns 1 and 2. Otherwise Grok's slowness is the better target.
4. It needs a new offline Windows test, because several contained processes have never run at once there.

## 2. What runs one after the other today

| Place | Today | Needed |
|---|---|---|
| `coordinator.ts`, `active` | one running attempt | a set of attempts of one group |
| `coordinator.ts`, `unsettled` | any unfinished attempt blocks every launch | attempts of the same group do not block each other; everything else still does |
| `runs.next_turn`, `attempts_used` | go up by one, compared before each change | a group step: turn 4 only after all three are settled and usable |
| Database rules | one open approval for a run, only for `next_turn` | new migration: up to three automatic releases, turns 1 to 3 only |
| `gate.ts`, `SharedAttempts.inOrder` | checks run one after the other | **keep** |
| Browser | one current turn | up to three |

## 3. Attempt journal

One file, one lock, one process, entries written and flushed one at a time, each with its attempt number. Entries of several attempts may
therefore already stand between each other, and the start-up review handles several open attempts. No format change is expected.
To prove: tests with all orders of three attempts, and a crash at every step with one, two and three open attempts.

An unresolved attempt blocks all providers. **Keep that:** if one turns bad, the ones not yet started must not start.

## 4. Processes and folders

- **Processes:** each attempt has its own launcher and its own Windows Job Object. Ending one must not touch another. This is designed so, but
  shown on Windows only for one at a time.
- **Folders:** each attempt has its own folder and private `TEMP`. The register of active folders already holds several.
- **To change:** `attempt-folders.ts` keeps one shared "last verified view" (`#last`) between the check and the creation of a folder. With two
  attempts, one could use the view of the other. Each attempt needs its own, or check and creation must be one step in the queue.
- **To review:** the last check before a launch lists the `attempts` folder while another attempt may be removing its own.
- **Provider folders:** Codex, Claude and Grok have separate ones. Two attempts of the **same** provider at once must stay forbidden.

## 5. Stop, Pause and settlement

| Event | Proposed rule |
|---|---|
| Stop | Ends all running attempts at once. The Council is over only when all are settled |
| Pause | Nothing new starts; the running ones finish. Up to three answers can still arrive |
| One answer fails | Nothing new starts. Those already running finish and stay readable, because their launches are used. The Council ends as incomplete, no retry |
| One attempt stays unresolved | As today: everything is blocked until reviewed |
| Boardroom closes | All attempts are ended; `stopAllAttempts` already does this |

Answers must be stored and quoted in the order of the turns, never in the order in which they arrive.

## 6. Launch accounting

Each provider has its own budget and none is used twice in the group, so the three cannot compete for a launch. All three must be ready, and all
six launches available, **before the first** one starts. Then each attempt is recorded on its own directly before its start, so that a turn
that never started is not counted. A late failure can now cost three launches where today the Council would have ended after one.

## 7. Cost of the readiness checks

Every turn runs two complete checks of its provider. They start a Windows metadata query each time and read several hundred program files for Grok.
**Their time on the PC is not known.** They should stay one after the other: they share the journal and the folder survey. Starts are then
staggered by the time of the checks, and only the waiting for the providers overlaps. Do not drop one of the two checks to save time.

## 8. Expected gain (estimates)

Measured so far: Grok 195 s and about 200 s for one short question each. For Codex and Claude no time is recorded in the repository.

| Case (turns 1 to 3, without checks) | One after the other | At the same time | Saved |
|---|---:|---:|---:|
| Example: Codex 30 s, Claude 30 s, Grok 200 s | 260 s | 200 s | 1 min |
| Example: Codex 60 s, Claude 60 s, Grok 200 s | 320 s | 200 s | 2 min |
| All at their limits (120, 120, 300 s) | 540 s | 300 s | 4 min (the most possible) |

The Codex and Claude times in the examples are assumptions. The 22 minutes of the first Council include approval time, so no percentage can be given.

## 9. Conflicts with 015A

| 015A | Conflict | Solution |
|---|---|---|
| The approval names six turns in order | Three at once is a different plan | Name it in the approval text and dialog. An approval of the old form never allows it |
| `automatic` decision (ADR-013) | Does not mention parallel launches or up to three launches lost by one failure | **A separate decision by Eric** |
| Scope and texts are checked before each turn | None: the texts of turns 1 to 3 are already fixed at the start | Reuse |
| Database rules of migration 7 | One release at a time | New migration, never an edit of the old one |
| Pause at the next turn | Up to three answers after Pause | Say so in the browser |
| Manual mode | One card at a time | Stays one after the other |

No conflict was found that would require changing the design of 015A.

## 10. Windows verification needed

1. **Offline, fake provider** (new cases in the 010D suite, with Eric's authorization): two and three attempts at once; separate jobs; stopping one
   leaves the others; stopping all; one fails while two run; folders and `TEMP` stay separate; removal of one while another is checked;
   sudden end of Boardroom with three open attempts; time of one readiness check.
2. **Live, after its acceptance:** one harmless Council, with the time of each turn compared with an earlier one.

## 11. Recommended plan

| Step | Content | Provider calls |
|---|---|---|
| 1 | Read the turn times of an existing Council from the PC; decide whether 015B is worth it | none |
| 2 | Group step in the engine, new migration, browser; simulated mode stays as it is | none |
| 3 | Live path: own verified view per attempt, checks in a queue, Stop for all, crash tests | none |
| 4 | Architect review, offline Windows test | none |
| 5 | Eric's decision on parallel launches, then one Council | two of each provider |

Steps 2 and 3 fit in one assignment. Any change of the attempt code makes a new Windows run necessary, which is the main cost of this feature.

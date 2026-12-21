# Assignment 007A — M3 browser application: implementation record

| Item | Value |
|---|---|
| Assignment | 007A, M3 user interface |
| Base | `main` `2e30fe7` (PR #27 merged) |
| Branch | `claude/project-thread-r8ncuy` |
| Environment | Cloud only; simulated providers only |
| State | Implemented; Review 040 accepted the architecture and section 7 decisions; 007A.1 corrections A-040-01/02 made; stopped for final Architect verification; not merged |

## 1. What was built

A local browser application on top of the accepted M1 engine. The
browser never orchestrates: every state change is an M1 command sent to
the local server, which runs the M1 coordinator on SQLite with the
simulated adapters.

| Part | Location | Notes |
|---|---|---|
| Local server | `src/server/` | `node:http`, loopback only, same origin, JSON commands, Server-Sent Events, static files from `web/dist` |
| Browser client | `web/` | React 19 + Vite 8, separate npm package with its own lock file |
| Engine additions | `src/app/` | Instance lease, channel rename and delete, start preview, background error hook, migration 2 |
| Tests | `test/web/`, `test/e2e/` | Server/security suite (25) and browser suite (7) |

Startup on Windows (Node.js 24):

```
npm.cmd ci
npm.cmd run boardroom:install
npm.cmd run boardroom
```

The server prints `http://127.0.0.1:4800/` and a one-time launch link;
open the launch link once per browser profile. Ctrl+C stops it.
Options: `--port`, `--db` (default `data/boardroom.sqlite`),
`--delay-ms`, `--turn-deadline-ms`. Launching never calls a provider.

## 2. Security model (local)

- Listens on `127.0.0.1` only. `Host` must be `127.0.0.1:<port>` or
  `localhost:<port>` (else 421), which blocks DNS rebinding.
- Session: a random 32-byte key in `data/boardroom-session.key`
  (created exclusively, mode 0600; a damaged file stops startup and is
  left unchanged). A browser gets the HttpOnly, SameSite=Lax cookie only
  through the launch link printed in the terminal (a new token each
  start). Every API call needs the cookie.
- Commands (`POST`): exact `Origin`, `Sec-Fetch-Site` not cross-site,
  `application/json`, a CSRF header derived from the key, and a body of
  at most 64 KB. The human actor is fixed by the server; a forged actor
  is refused.
- Responses carry a strict Content Security Policy (`script-src 'self'`,
  no inline scripts, `frame-ancestors 'none'`), `nosniff`, `DENY`
  framing and `no-referrer`.
- Rendering: a small Markdown subset parser builds React text nodes only.
  No HTML is interpreted, links and images stay literal text, and
  `dangerouslySetInnerHTML`, `eval` and similar APIs are absent (M3-23).

This protects against other web pages and other machines. It does not
protect against other programs running as the same Windows user, which
can read the key file (accepted local-trust boundary, as in M1).

## 3. A-039-02: instance lease

`src/app/instance-lease.ts` with the `app_instance` table (migration 2).
The server (and the demo) take the lease **before** the coordinator is
constructed, so restart recovery runs only after ownership is proven.

- A live lease held by another instance: startup refuses with a clear
  message and changes nothing.
- An expired lease (holder crashed): taken over; recovery then marks the
  old instance's running discussions interrupted, as in M1.
- Heartbeat every 5 s, TTL 15 s. Every coordinator transaction checks
  the lease inside the transaction (`instanceGuard`), so an instance that
  lost its lease can never write. A lost lease shuts the server down.
- Clean exit releases the lease; an immediate restart works.

## 4. Engine changes (needed for the UI)

- Commands `rename-channel` and `delete-channel` (exact name
  confirmation; refused while a discussion is active, adapter work is
  unsettled, or an interrupted discussion is unreviewed in that channel,
  A-040-02).
- `previewStart`: read-only preview using the same validation and
  blockers as start, including the exact turn-1 input. Nothing is
  committed.
- `onBackgroundError` option so background settlement failures (such as
  a lost lease) are reported, not left as unhandled rejections.
- Migration 2 (append-only): `app_instance`, `channel_deletions`, and
  delete triggers that allow history deletion only for a channel marked
  inside the deleting transaction; runs that are active and attempts
  still dispatched can never be deleted.

M1 behaviour is otherwise unchanged; `npm run test:app` is 35/35 (one M1
assertion now reads the migration list instead of a literal `[1]`).

## 5. Interface

Follows Eric's mockup: dark charcoal with a gold accent; left navigation
(brand, New discussion, channels with create, rename and delete, recent
discussions, local identity); centre workspace (title, Simulated badge,
speaker marks and colours, turn numbers, critique/rebuttal/summary
dividers, gold-bordered final synthesis, Markdown with copyable code
blocks, collapsible long replies, autoscroll with a "New activity" jump,
incomplete and interrupted states); composer (Ask/Council, provider for
Ask, attempt budget, selected history, keyboard submission, review before
start); collapsible inspector (mode, providers, six-step timeline,
remaining attempts, Pause/Resume/Stop, frozen context, selected history).
Stop stays reachable with the inspector collapsed and in the header.
"Project context" is shown only as a reserved, plainly labelled "not
available yet" area (007B); no file access exists. Layout adapts for
desktop, laptop, narrow and phone widths (drawers on narrow screens).

## 6. Tests

| Suite | Result | Covers |
|---|---|---|
| `npm run test:app` | 35/35 | M1 engine, unchanged behaviour |
| `npm run test:web` | 25/25 | M3-01..M3-25: loopback/Host, launch and cookie, Origin/CSRF/content type/size, forged actor, CSP headers, commands, preview, SSE, two clients, channel isolation, rename/delete, lease refusal/takeover/lost lease, Markdown safety |
| `npm run test:e2e` | 7/7 (cloud Chromium) | E2E-01..E2E-07: launch gate, Council with preview in two tabs, refresh/pause/resume/stop with collapsed inspector, restart and interrupted review, hostile/long/code content and copy, rename/delete, narrow screens |
| `npm run test:all` | PASS (4 suites) | Existing regressions unchanged |
| Typecheck | clean | root and `web/` |

`test:web` and `test:e2e` are not in `test:all`, which s24 and CI-10s
pin to exactly four suites. The browser suite uses the Playwright found in
the cloud image and skips with a reason where it is absent; Playwright is
not a dependency.

## 7. Decisions for Architect / owner review

1. **Separate `web/` package.** React and Vite live in `web/` with their
   own lock file, so the root keeps only its two pinned dev dependencies
   (s07) and the CI workflow is unchanged. Cost: a second install step
   (`boardroom:install`).
2. **Channel deletion is a hard delete** of the channel's discussions,
   messages and history, guarded by the in-transaction marker (migration
   2) and a typed-name confirmation. No undo.
3. **Session by launch link** with a persistent key file. Simpler than
   a password; any program running as Eric can read the key.
4. **Lease timing.** After a crash, a restart within about 15 s is
   refused until the old lease expires.
5. **Display name.** The app shows "Eric" (the M1 human label); the
   mockup's full name is not stored. Example channels are not seeded.
6. **Test placement.** New suites outside `test:all` and outside Windows
   CI until an assignment changes those pins.

## 8. Known limitations and deferred items

- Not run on Windows yet; startup instructions are untested on Eric's PC.
- Simulated replies are plain fixtures; Markdown rendering is exercised
  by tests, not by the demo content.
- No session key rotation command (delete the key file while stopped).
- The browser does not open automatically; no Vite dev-server proxy.
- Real providers, provider status probing and Project Context remain M2
  and 007B work.

## 9. Assignment 007A.1 — Review 040 closeout

- **A-040-01.** The start preview said a failed turn pauses the
  discussion; M1 ends it as incomplete. It now reads "Up to 6 attempts.
  If a required turn fails, the discussion ends as incomplete. No
  automatic retries." (Ask: "One attempt. If the reply fails, the
  question ends as incomplete. No automatic retries."); the composer's
  budget tooltip matches. No coordinator change.
- **A-040-02.** `delete-channel` is refused with `review_required` while
  the channel holds an unreviewed interrupted discussion (coordinator,
  after the typed-name check and the active-run check; unsettled-work
  check unchanged). The delete dialog explains why, disables deletion and
  offers "Review it"; after Mark reviewed, deletion is available again.
  Regressions M3-24 (coordinator: refusal, record untouched, unrelated
  channel unaffected, acknowledgement permits deletion) and M3-25 (same
  through the local API), plus E2E-04 browser steps.

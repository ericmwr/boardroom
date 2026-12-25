# Provider readiness: rollback (Assignment 004B.2, section 4)

Rollback is documented by category. **No destructive cleanup is
automated**: Boardroom never deletes anything, and every step below is a
manual action by Eric, taken only when he decides to.

Order when undoing everything: 4 (sign out) before 3 (remove homes),
then 5, then 1 and 2. Category 6 is never touched.

## 1. Boardroom application files (repository)

| Situation | Rollback |
|---|---|
| PR #3 not merged | Close the pull request, or check out `main`. Nothing on `main` changes |
| PR #3 merged | Eric reverts the merge commit on GitHub (a new commit; history is kept). No force push |
| Local reports | Delete `diagnostics-output\boardroom-readiness-*` (git-ignored) |

## 2. Boardroom-created configuration files

The only configuration files Boardroom ever creates are, per provider,
`boardroom-home.json` and one isolation template (`config.toml` or
`settings.json`) inside the dedicated home (README section 5). Nothing
is written anywhere else: not in `~/.claude`, `~/.claude.json`,
`~/.codex`, `~/.grok`, `%APPDATA%`, the registry or the environment.

Do not delete or edit single files in a home. Since 010A Boardroom keeps a
record of everything it created there and refuses a home in which one of
those files is missing, changed or replaced; it never writes them again.
To start over, set the whole home aside as described in section 3.

## 3. Dedicated provider homes and the working directory

`%LOCALAPPDATA%\Boardroom` holds `providers\codex`, `providers\claude`
and `providers\grok` (and `work` only if an initialization of the 004B
to 005B.1 code created it). Since 009B it can also hold `state\` with the
work-root journal, and since 010A `provider-homes.jsonl`, the creation record
of the homes. **Never remove the whole `Boardroom` folder**: that would
also destroy the journal that proves the work root is Boardroom's.

Since 005B.2B (step S2) the readiness tool creates no working directory:
the runtime work root is given with `--work-root`, is only **read**, and
is never created, changed or removed by the tool. Nothing needs rolling
back for it. Its creation is a later, separately authorized step (S4)
with its own [recovery procedure](work-root-manual-recovery.md). Before removing a provider's home, sign out of
that provider with its home set (category 4), because the home also
holds Boardroom's sign-in for that provider.

### An interrupted or refused home initialization (010A)

Run the preview first; it changes nothing:
`npm.cmd run --silent readiness -- --init --provider claude`.

| The preview says | What to do |
|---|---|
| `CAN BE CONTINUED` | Nothing by hand. The next authorized apply continues |
| `ALREADY INITIALIZED` | Nothing |
| `REFUSED` | **STOP.** Change nothing and send the output for review |

Only after that review, and **only if no provider was ever signed in to any
of the homes**, Eric may start over: in Explorer rename
`%LOCALAPPDATA%\Boardroom\providers` to `providers-set-aside` and
`provider-homes.jsonl` to `provider-homes-set-aside.jsonl`, then **move both**
out of the `Boardroom` folder to a new, empty folder (Boardroom refuses unknown
names inside its folder). Never touch `state`. The record covers all homes, so
one home cannot be set aside alone. Removing the set-aside copies is a later,
separate decision.

## 4. Provider authentication and session revocation

Not applicable yet: no Boardroom sign-in exists (authentication is not
authorized). When a later, authorized step signs a provider in to its
dedicated home, rollback is:

| Provider | Sign out (with that provider's home variable set for that window only) | Account side |
|---|---|---|
| Codex | `codex logout` with `CODEX_HOME` = Boardroom's codex home | Review signed-in devices or sessions in the ChatGPT account settings |
| Claude Code | `claude auth logout` with `CLAUDE_CONFIG_DIR` = Boardroom's claude home | Review sessions in the claude.ai account settings |
| Grok Build | `grok logout` with `GROK_HOME` = Boardroom's grok home | Review sessions in the xAI / Grok account settings |

Exact commands and account pages are to be confirmed in the authorized
step (003B unknowns). Eric's personal sign-ins use the personal homes
and are not affected (003B U11, to confirm empirically).

## 5. Software installed specifically for Boardroom

Nothing has been installed for Boardroom; the readiness tool never
installs. Per directions D2 and D3, a later authorized step may install:

| Software | Rollback |
|---|---|
| Codex (official installer, D2) | Uninstall by the method used; the official installer's uninstall procedure is undocumented (003B U7), so record what the installer did at install time |
| Grok Build (official installer, D3) | Remove `%USERPROFILE%\.grok\bin` and its User PATH entry; the installer's bundled Git side effect must be assessed before installing (003B U6) |
| Claude Code | Nothing: D1 reuses the existing signed native executable |

## 6. Pre-existing personal installations (never touched)

These stay exactly as they are in every rollback and every step:

- Eric's `claude` (npm global install, `claude.cmd` and `claude.exe`),
  and any later personal `codex` or `grok` installation.
- Personal homes and configuration: `~/.claude`, `~/.claude.json`,
  `~/.codex`, `~/.grok`, `%APPDATA%\Anthropic`, Claude managed settings.
- Global environment variables, including `OPENAI_API_KEY` (D4).
- Windows security settings, ACLs and Smart App Control.

If anything in this list ever appears changed, stop and report it: no
Boardroom code path is allowed to change it.

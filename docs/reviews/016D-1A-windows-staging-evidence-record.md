# Claude Code 2.1.358 on Eric's PC: evidence of procedures 1 and 2A

**Source:** Architect Reviews 085 and 086, given with Assignment 016D-1B on 2026-12-30. The outputs themselves did not reach Claude; only what the assignment states is recorded. The text of a Review 084 was not given to Claude.

**Result: both passed and accepted. No question was sent, no launch was used.** Merged revision `b10dfed` (PR #57, Review 083), source fingerprint `bd96953db0cecc20`, verified on the PC.

## Procedure 1: download and inspection

| Check | Observed |
|---|---|
| Installed Claude Code | 2.1.322, unchanged |
| Staged file | version 2.1.358.0, 328,540,832 bytes |
| SHA-256 | `3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454` |
| Windows signature check (Authenticode) | valid, publisher Anthropic, PBC |
| Boardroom's offline check | `NATIVE_VERIFIED`, and `BLOCKED` because it was not approved |

This closes the point "trust and revocation as Windows sees them" of the [016D-1A record](../milestones/016D-1A-claude-code-upgrade-record.md#2-exact-identity).

## Procedure 2A: rehearsal without sign-in

The exact reviewed block was verified before it ran.

| Moment | Names in the rehearsal folder | Program's answer |
|---|---|---|
| Before | `settings.json` | – |
| After `--version` | `settings.json` | 2.1.358 |
| After `auth status` | `.claude.json`, `backups`, `settings.json` | not signed in, method `none`, no API key, intended folder |

After each command the copied settings were unchanged and the checks of Boardroom's real Claude folder passed.

## What this shows and what it does not

- The new program starts on this PC, keeps to the folder it is given, and leaves Boardroom's settings alone during these two commands. The strict reading of its sign-in state works in Windows PowerShell 5.1 (uncertainty U-5 of 016D-1A, for the signed-out state).
- Asking for the sign-in state **writes** to the folder: `.claude.json` and `backups` appeared.
- Not shown: the existing sign-in, the real folder, and anything that happens only while answering.

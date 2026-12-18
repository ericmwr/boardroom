# Provider output fixtures (M0A)

These files are **hand-written** from the output shapes described in official
documentation (see section 3 of the M0 plan). None of them was captured from a
real provider CLI, and no real provider was run to create them. They contain
no credentials, account data or personal information.

`{{TEXT}}` is a placeholder that the fake provider replaces with a JSON-escaped
reply.

| File | Shape source | Status |
|---|---|---|
| `claude-*.json` | Claude Code `--output-format json`: `type`, `subtype`, `is_error`, `result`, `session_id` [DOC A1, A2] | Documented fields. `stop_reason: "refusal"` in `claude-refusal.json` is an **assumption** |
| `claude-truncated.json` | Deliberately malformed | Test input |
| `codex-*.jsonl` | Codex `exec --json` event types `thread.started`, `turn.started`, `item.completed`, `turn.completed`, `turn.failed`, `error` [DOC C1] | Event names documented. Item fields (`type: "agent_message"`, `text`) and error `message` fields are **assumptions** |
| `codex-noisy.jsonl` | Non-JSON line inside the stream | Test input (must be rejected) |
| `grok-*.json` | Grok `--output-format json` is "one object at the end" [DOC G2]; field names are **not documented** | **Provisional**; to be replaced with sanitized real output in M0B/M2 |

Parsers must be re-verified against sanitized real output during M0B before
any of these shapes is treated as fact.

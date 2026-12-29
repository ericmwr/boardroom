# ADR-016: Sending project content is a separate permission

- **Status:** Proposed (016A). Needs Eric's decisions P-1 to P-4
- **Date:** 2026-12-29
- **Would amend:** ADR-009 (approval of the exact text), ADR-012 and ADR-013, for investigations only

## Context

A provider that reads a file receives it: the text goes to its company. In an investigation nobody knows beforehand which lines it will ask for, so the exact text cannot be approved in advance.

## Proposed decision

1. Three permissions stay separate: **connect** a source, **share** a project with a named company, **investigate** one question.
2. Sharing is off by default, given for each project and company, and only for material Eric has the right to send.
3. The approval of a run names the question, snapshot, companies, tools, limits and time. It is stored with its hash and compared before each start; the Reader applies its limits to each call.
4. Every released text is recorded. Eric sees it during and after the run and can stop at any time.
5. A Council needs the sharing permission for all three companies, because answers quote content.
6. No project text, provider answer or tool result can change any permission, recipient or limit.
7. A difference ends the approval; it never leads to a wider one.

## Consequences

Eric accepts that he sees what was sent only when it is sent. Withdrawal works for the future only. If this is not acceptable, autonomous investigation is not possible; Boardroom could then only offer files selected in advance.

## Decisions

| Decision | Eric |
|---|---|
| Sending project content is permitted in principle | *open* |
| One approval for a run instead of exact text | *open* |
| Anthropic, OpenAI, xAI: each separately | *open* |
| A Council with project content under one approval | *open* |

---
id: T-094
status: planned
repo: server
backlog: [B235]
pr:
---
# T-094: Let debug lines reach the log

## Context

pino's transport targets default to info, so no debug line reaches the log whatever the logger's level. A level control needs this first, and the debug volume in production needs measuring.

### B235

- **B235** · P2 · **No debug line reaches the log.** pino 8 transport targets default to `level: 'info'` unless each target sets its own, so the logger's `level: 'debug'` has no effect. The T-008 manual check (2026-10-29) found 0 debug records in both sinks. Among the dropped lines are `uploadScript`'s `scripts:` and `msg:` (the `DEPLOY_SCRIPT` payload), which T-008's Verification planned to read. The QA plan reads the strings with a converter printer instead. `scripts:` also stringifies a `Map`, so it would print `{}`. Fix: set `level` on each target, after checking how much the debug volume (for example serial traffic) adds in production, and log `Object.fromEntries(messages)`.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

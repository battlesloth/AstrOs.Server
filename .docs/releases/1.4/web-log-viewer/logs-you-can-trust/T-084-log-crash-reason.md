---
id: T-084
status: planned
repo: server
backlog: [B165]
pr:
---
# T-084: Write a crash's reason to the log file

## Context

Crash paths reach only stderr, so a crash-restart loop (five boots in 7 s, once) leaves no cause in the log file.

### B165

- **B165** · P1 · 16:32 crash-restart loop (5 boots in 7 s) had no logged cause — crash paths only reach stderr/`docker logs`, never the log file (no `uncaughtException` handler; T-003's queue stack overflow inside a timer is another instance)
  - From T-001 pre-push review (2026-08-16)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

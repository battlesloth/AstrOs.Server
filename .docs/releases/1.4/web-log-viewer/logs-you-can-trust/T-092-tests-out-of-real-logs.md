---
id: T-092
status: planned
repo: server
backlog: [B298]
pr:
---
# T-092: Keep API test runs out of the real log directory

## Context

Every API test run writes to the real log directory, adding megabytes to the day's log file.

### B298

- **B298** · P3 · **API tests write to the real log directory.** `logger.ts` logs to `~/.config/astrosserver/logs` under vitest too, so every test run adds to the day's file (15.8 MB on 2026-11-23, mostly T-016's mutation runs).
  - From T-016 reviews (2026-11-22): two pre-existing issues in `initializeDatabase`, then T-016's deferred items

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

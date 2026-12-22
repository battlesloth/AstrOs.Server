---
id: T-090
status: planned
repo: server
backlog: [B335]
pr:
---
# T-090: Log each failed controller's reason in a firmware update

## Context

A FAILED row in a firmware update reaches the page with no server log line, so "check the server logs" leads nowhere.

### B335

- **B335** · P2 · **Server: log each FAILED row's reason.** `handleDeployDone` (`flash_orchestrator.ts`) sends FAILED results without a log line; only the FW_PROGRESS preview and the finalize timeout log, and raw serial is at debug. "Check the server logs" leads nowhere for a row failure. Add a `logger.warn` per FAILED row (jobId, controllerId, `JSON.stringify(error)`), and one for a blank error.
  - From T-044 review (2026-12-15)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

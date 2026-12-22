---
id: T-089
status: planned
repo: server
backlog: [B191, B241]
pr:
---
# T-089: Log the queue's drops and the uploaded script's id

## Context

The animation queue drops superseded and queued items without a log line, and the upload route's line doesn't name the script, so the log can't explain what ran and what didn't.

### B191

- **B191** · P3 · Queue silent drops: a pending replacement superseded by a later arrival, and queued interruptibles dropped by `addToBackOfQueue`, are not logged; no queue state transitions are logged (so post-fix "dispatching <old sub-track>" lines after an interrupt look unexplained)
  - From T-003 pre-push review (2026-09-28)

### B241

- **B241** · P3 · **`uploadScript` logs `uploading script` without the id** (`api_server.ts`). The converter's skip warnings name the script since T-008; the route's own line should too.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

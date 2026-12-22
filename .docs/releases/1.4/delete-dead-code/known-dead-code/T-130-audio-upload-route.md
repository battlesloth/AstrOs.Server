---
id: T-130
status: planned
repo: server
backlog: [B017]
pr:
---
# T-130: Delete or fix the unused audio upload route

## Context

`POST /api/audio/savefile` fails because the folder it writes to is never created, and no UI has called it since 2022. Whether to delete the route or fix it for a future audio UI is the seam session's call.

### B017

- **B017** · P3 · **The audio upload route fails: `<data>/files/` is never created** (regression issue 8; Jeff, 2026-12-14: Backlog). `POST /api/audio/savefile` answers 500 `ENOENT`, because `HandleFile` (`file_controller.ts`) moves the upload into a folder nothing creates. No UI calls the route; it dates from 2022. The fix, when audio gets a UI: create the folder at startup or before the move, and add a test. T-042's audio check stops at "reaches the API" because of this.
  - From 1.3.0-RC.1 release regression (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

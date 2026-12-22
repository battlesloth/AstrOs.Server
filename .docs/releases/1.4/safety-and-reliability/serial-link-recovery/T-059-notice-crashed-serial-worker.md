---
id: T-059
status: planned
repo: server
backlog: [B154]
pr:
---
# T-059: Notice a crashed serial worker instead of reporting success

## Context

When the serial worker thread dies, the API keeps answering Sync with success and posts every queued run to the dead worker, while the log still says it is dispatching. Nothing reaches the controllers, and nothing says so.

### B154

- **B154** · P1 · **A crashed serial worker leaves Sync answering success**: the worker's `exit` handler only logs, `serialWorker` stays set, so `withSerialGuard` never answers 503 and `postMessage` to the dead worker drops the message (pre-existing).
  - From T-014 pre-push review (2026-11-30; Jeff: Backlog)
  - Also logged as B192
  - B192: after the worker dies, every queued dispatch (`dispatchScriptFromQueue`) posts to the dead worker while the log still says "dispatching script", and its catch logs `${error}` only, with no stack, script or locations.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist

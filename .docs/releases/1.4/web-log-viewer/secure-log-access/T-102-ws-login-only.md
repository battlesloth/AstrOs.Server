---
id: T-102
status: planned
repo: server
backlog: [B011]
pr:
---
# T-102: Send WebSocket status only to logged-in clients

## Context

The WebSocket server checks no token, so a client on the login page receives status frames. Live logs will go over it too, so it needs a login check first.

### B011

- **B011** · P3 · **The WebSocket server sends status to clients that never logged in** (regression issue 47; Jeff, 2026-12-16: Backlog). A client on `/auth` connects and receives frames 9, 10 and 17: the WS server checks no token. Probably fine on the droid's own network; decide before the server is reachable from anywhere else. Pre-existing.
  - From 1.3.0-RC.2 release regression (2026-12-16)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
